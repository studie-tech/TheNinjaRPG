/**
 * Database access for travel; authorization and transaction scopes stay in callers.
 */
import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import { ROBBING_IMMUNITY_DURATION } from "@/drizzle/constants";
import {
  actionLog,
  battle,
  clan,
  questHistory,
  type UserData,
  userData,
  userItem,
  userSkill,
  village,
  war,
  warObjective,
} from "@/drizzle/schema";
import { questAvailabilityUserColumns } from "@/libs/quest/availability";
import { SECTOR_BATTLE_STALE_SECONDS, SECTOR_PRESENCE_STATUSES } from "@/libs/travel";
import { npcEquipmentRelations, spriteUserRelations } from "@/queries/characterSprites";
import { publicBattle } from "@/queries/combat";
import { interruptFieldWork } from "@/queries/fieldResources";
import { hasMinigameProtection } from "@/queries/minigame";
import { isolatedPyramidSql, structureRevisionRelation } from "@/queries/profile";
import type { questRevisionRelation } from "@/queries/questRevisions";
import { fetchSector } from "@/queries/village";
import { listVillageDutyPatrols } from "@/queries/villageDuty";
import { warSideRelations, warViewer } from "@/queries/war";
import type { DrizzleClient } from "@/server/db";
import { scopedRead } from "@/server/requestScope";
import {
  completedQuestHistoryRelation,
  userQuestHistoryRelation,
} from "@/server/utils/achievementObjectives";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { fetchOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import { buildSectorWindowLayout } from "@/server/utils/sectorMap";
import { secondsFromNow } from "@/utils/time";

/** Public sector-map fields of another player, shared by the sector snapshot and arrivals. */
const sectorUserColumns = {
  userId: true,
  username: true,
  gender: true,
  spriteWardrobe: true,
  longitude: true,
  latitude: true,
  location: true,
  curHealth: true,
  maxHealth: true,
  sector: true,
  status: true,
  avatar: true,
  avatarLight: true,
  level: true,
  experience: true,
  rank: true,
  isElder: true,
  isOutlaw: true,
  isBanned: true,
  immunityUntil: true,
  robImmunityUntil: true,
  updatedAt: true,
  villageId: true,
  battleId: true,
  anbuId: true,
  stealthActive: true,
  stealthActivatedAt: true,
  stealth: true,
} as const;

/** Sprite and ANBU relations a sector-map player needs for viewer-specific art and disguises. */
const sectorUserRelations = {
  ...spriteUserRelations,
  anbuSquad: { columns: { id: true, name: true, image: true, villageId: true } },
} as const;

/** Other players the sector map shows: active, human and unbanned. */
const sectorPresenceWhere = (sector: number) =>
  and(
    eq(userData.sector, sector),
    eq(userData.isAi, false),
    inArray(userData.status, [...SECTOR_PRESENCE_STATUSES]),
    eq(userData.isBanned, false),
    gte(userData.updatedAt, secondsFromNow(-36000)),
  );

/** Read the sector window without depending on the viewer's profile. */
export const fetchSectorWindowData = (
  client: DrizzleClient,
  userId: string,
  sector: number,
) =>
  Promise.all([
    client.query.userData.findMany({
      columns: sectorUserColumns,
      extras: (fields) => ({
        minigameProtected: hasMinigameProtection(fields).as("minigameProtected"),
      }),
      where: and(sectorPresenceWhere(sector), ne(userData.userId, userId)),
      with: sectorUserRelations,
    }),
    // Structures arrive as revisions; the router resolves them from cached definitions.
    findSectorVillageRevisions(client, sector),
    fetchSector(client, sector),
    fetchOverworldSectorPlacements(client).then((placements) => {
      const window = new Set(
        buildSectorWindowLayout(sector).map((entry) => entry.sector),
      );
      // Copies of multi-spawn and biome placements can land anywhere, so those always stay.
      return placements.filter(
        (placement) =>
          window.has(placement.sector) ||
          placement.spawnCount > 1 ||
          placement.sectorType === "biome",
      );
    }),
    listVillageDutyPatrols(client, sector),
  ]);

/**
 * Build the `userData` update for `robPlayer`, setting `money` and `robImmunityUntil`,
 * including predicates on `userId`, `money`, `robImmunityUntil`.
 */
export const updateUserDataForRobPlayer = (
  client: Pick<DrizzleClient, "update">,
  stolenAmount: number,
  target: { userId: string },
  now: Date,
  input: { sector: number; longitude: number; latitude: number },
) =>
  client
    .update(userData)
    .set({
      money: sql`${userData.money} - ${stolenAmount}`,
      robImmunityUntil: secondsFromNow(ROBBING_IMMUNITY_DURATION),
    })
    .where(
      and(
        eq(userData.userId, target.userId),
        gte(userData.money, stolenAmount),
        or(isNull(userData.robImmunityUntil), lte(userData.robImmunityUntil, now)),
        or(isNull(userData.immunityUntil), lte(userData.immunityUntil, now)),
        eq(userData.status, "AWAKE"),
        sql`NOT ${hasMinigameProtection()}`,
        eq(userData.isBanned, false),
        eq(userData.sector, input.sector),
        eq(userData.longitude, input.longitude),
        eq(userData.latitude, input.latitude),
      ),
    );

/** Build the `userData` update for `robPlayer`, setting `money` and `villagePrestige`, using predicates on `userId`. */
export const updateUserDataForRobPlayer2 = (
  client: Pick<DrizzleClient, "update">,
  stolenAmount: number,
  prestigeGain: number,
  ctx: { userId: string },
  now: Date,
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      immunityUntil: now,
      money: sql`${userData.money} + ${stolenAmount}`,
      villagePrestige: sql`${userData.villagePrestige} + ${prestigeGain}`,
    })
    .where(and(eq(userData.userId, ctx.userId), readiness?.where));

/** Build the `clan` update for `robPlayer`, setting `points` and `activityPoints`, using predicates on `id`. */
export const updateClanForRobPlayer = (
  client: Pick<DrizzleClient, "update">,
  user: { clanId: string },
) =>
  client
    .update(clan)
    .set({
      points: sql`${clan.points} + 1`,
      activityPoints: sql`${clan.activityPoints} + 1`,
    })
    .where(eq(clan.id, user.clanId));

/** Build the `actionLog` insert for `robPlayer`. */
export const insertActionLogForRobPlayer = (
  client: Pick<DrizzleClient, "insert">,
  user: { userId: string; username: string; avatarLight: null | string },
  stolenAmount: number,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: user.userId,
    tableName: "user",
    changes: [`Was robbed for ${stolenAmount} ryo by ${user.username}`],
    relatedId: user.userId,
    relatedMsg: `Was robbed by ${user.username}`,
    relatedImage: user.avatarLight,
  });

/** List AI portraits and outfit inputs for the Academy Trials' map scenes. */
export const listStoryCast = (
  client: Pick<DrizzleClient, "query">,
  aiIds: readonly string[],
) =>
  client.query.userData.findMany({
    where: and(eq(userData.isAi, true), inArray(userData.userId, [...aiIds])),
    columns: { userId: true, avatar: true, avatarLight: true, spriteWardrobe: true },
    with: npcEquipmentRelations,
  });

/**
 * The viewer fields `getSectorData` reads: the viewer's own sector entry, visibility and
 * war checks, and the quest availability that decides which NPC placements it sees.
 */
const sectorViewerColumns = {
  ...sectorUserColumns,
  ...questAvailabilityUserColumns,
  isAi: true,
  questData: true,
  petTask: true,
} as const;

/** Build the `userData` lookup for `getSectorData`, using predicates on `userId`. */
export const findUserDataForGetSectorData = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userData.findFirst({
    columns: sectorViewerColumns,
    where: eq(userData.userId, ctx.userId),
    with: {
      ...spriteUserRelations,
      anbuSquad: {
        columns: { id: true, name: true, image: true, villageId: true },
      },
      ...warViewer.with,
      questParty: {
        columns: {
          id: true,
          questId: true,
          memberIds: true,
          tracker: true,
          createdAt: true,
        },
        with: { quest: true },
      },
    },
  });

/** Build the viewer lookup for `getSectorUsers`, projecting the fields that decide visibility. */
export const findUserDataForGetSectorUsers = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userData.findFirst({
    columns: { userId: true, villageId: true, sector: true, status: true },
    where: eq(userData.userId, ctx.userId),
  });

/** Build the `userData` listing for `getSectorUsers`: the requested other players the sector map shows. */
export const listUserDataForGetSectorUsers = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  sector: number,
  userIds: string[],
) =>
  client.query.userData.findMany({
    columns: sectorUserColumns,
    extras: (fields) => ({
      minigameProtected: hasMinigameProtection(fields).as("minigameProtected"),
    }),
    where: and(
      sectorPresenceWhere(sector),
      inArray(userData.userId, userIds),
      ne(userData.userId, ctx.userId),
    ),
    with: sectorUserRelations,
  });

/** Village identities shared by the sector map and shrine screen. */
const sectorWarVillage = {
  columns: { name: true, id: true, villageGraphic: true, sector: true, kageId: true },
} as const;

/** Sector presence needs living sides, without the World War shrine locations. */
export const listWarForGetSectorData = (client: Pick<DrizzleClient, "query">) =>
  client.query.war.findMany({
    where: eq(war.status, "ACTIVE"),
    with: {
      ...warSideRelations(),
      attackerVillage: sectorWarVillage,
      defenderVillage: sectorWarVillage,
    },
  });

/** The shrine page also shows the local World War objective and its owner's name. */
export const listWarForGetSectorShrine = (
  client: Pick<DrizzleClient, "query">,
  sector: number,
) => {
  const sides = warSideRelations();
  return client.query.war.findMany({
    where: eq(war.status, "ACTIVE"),
    with: {
      ...sides,
      attackerVillage: sectorWarVillage,
      defenderVillage: sectorWarVillage,
      participants: {
        ...sides.participants,
        with: { village: { columns: { name: true } } },
      },
      warObjectives: { where: eq(warObjective.sector, sector) },
    },
  });
};

/** Build the `battle` selection for `getSectorData`, using predicates on `updatedAt`. */
export const selectBattleForGetSectorData = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({ id: battle.id })
    .from(battle)
    .where(
      and(
        gte(battle.updatedAt, secondsFromNow(-SECTOR_BATTLE_STALE_SECONDS)),
        publicBattle,
      ),
    );

/**
 * Build the `questHistory` listing of open attempts for `getSectorData`, using
 * predicates on `userId`, `completed`, `endAt`. `questRevisionRelation` reads each
 * quest's revision for `withQuestDefinitions`; `true` joins the definitions.
 */
export const listQuestHistoryForGetSectorData = <
  QuestRelation extends true | typeof questRevisionRelation,
>(
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
  questRelation: QuestRelation,
) =>
  client.query.questHistory.findMany({
    where: and(
      eq(questHistory.userId, ctx.userId),
      eq(questHistory.completed, 0),
      isNull(questHistory.endAt),
    ),
    with: { quest: questRelation },
  });

/** Build the `questHistory` listing for `getSectorData`, using predicates on `userId`, `completed`, `previousCompletes`. */
export const listQuestHistoryForGetSectorData2 = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.questHistory.findMany({
    columns: { id: true, questId: true, completed: true },
    where: and(
      eq(questHistory.userId, ctx.userId),
      or(gte(questHistory.completed, 1), gt(questHistory.previousCompletes, 0)),
    ),
  });

/** Build the `userData` update for `startGlobalMove`, including predicates on `userId`, `status`, `sector`. */
export const updateUserDataForStartGlobalMove = (
  client: Pick<DrizzleClient, "update">,
  input: { sector: number },
  destination: { x: number; y: number },
  endTime: Date,
  ctx: { userId: string },
  departureSector: number,
  user: Pick<UserData, "updatedAt"> &
    Partial<Pick<UserData, "occupation" | "questData">>,
  readiness?: ActionReadinessWrite,
) => {
  const work = interruptFieldWork(user, readiness?.set.questData);
  return client
    .update(userData)
    .set({
      ...readiness?.set,
      ...work.set,
      warMission: null,
      sector: input.sector,
      longitude: destination.x,
      latitude: destination.y,
      status: "TRAVEL",
      travelFinishAt: endTime,
    })
    .where(
      and(
        work.where,
        eq(userData.userId, ctx.userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        eq(userData.sector, departureSector),
        eq(userData.updatedAt, user.updatedAt),
      ),
    );
};

/** Build the `sector` listing for `getAllSectors`, selecting only `sector` and `villageId`. */
export const listSectorForGetAllSectors = (client: Pick<DrizzleClient, "query">) =>
  client.query.sector.findMany({
    columns: {
      sector: true,
      villageId: true,
    },
  });

/** Build the `userData` update for `moveInSector`, including predicates on `userId`, `status`, `sector`. */
export const updateUserDataForMoveInSector = (
  client: Pick<DrizzleClient, "update">,
  targetSector: number,
  originalUser: Pick<UserData, "sector"> &
    Partial<Pick<UserData, "occupation" | "questData" | "updatedAt">>,
  destination: { x: number; y: number },
  location: string,
  userId: string,
  sector: number,
  input: { curLongitude: number; curLatitude: number },
  villageId: undefined | null | string,
  readiness?: ActionReadinessWrite,
) => {
  const work = interruptFieldWork(originalUser, readiness?.set.questData);
  return client
    .update(userData)
    .set({
      ...readiness?.set,
      ...work.set,
      ...(targetSector !== originalUser.sector ? { warMission: null } : {}),
      sector: targetSector,
      longitude: destination.x,
      latitude: destination.y,
      location,
    })
    .where(
      and(
        work.where,
        eq(userData.userId, userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        eq(userData.sector, sector),
        // Ordinary walking only claims position and availability. Quest/profile writes may
        // change updatedAt without affecting the move; recovery supplies its own snapshot guard.
        // Guard on the player's ACTUAL stored position (the raw input),
        // not the snapped walkable coordinate — otherwise a snapped move
        // never matches the row and the player is soft-locked.
        eq(userData.longitude, input.curLongitude),
        eq(userData.latitude, input.curLatitude),
        villageId ? eq(userData.villageId, villageId) : isNull(userData.villageId),
      ),
    );
};

/** Read a sector's village with its structures, duty shift and diplomacy. */
export const findSectorVillage = (
  client: Pick<DrizzleClient, "query">,
  sector: number,
) => findSectorVillageWith(client, sector, true);

/**
 * Read a sector's village with structure revisions once per request, so the sector snapshot
 * and the structure read batched beside it share one statement.
 */
export const findSectorVillageRevisions = (
  client: Pick<DrizzleClient, "query">,
  sector: number,
) =>
  scopedRead(`sectorVillageRevisions:${sector}`, () =>
    findSectorVillageWith(client, sector, structureRevisionRelation),
  );

/** Build the sector village read, with whole structure rows or their revisions. */
const findSectorVillageWith = <
  StructureRelation extends true | typeof structureRevisionRelation,
>(
  client: Pick<DrizzleClient, "query">,
  sector: number,
  structures: StructureRelation,
) =>
  client.query.village.findFirst({
    where: eq(village.sector, sector),
    with: {
      structures,
      dutyShift: true,
      relationshipA: true,
      relationshipB: true,
    },
  });

/**
 * Build the `userData` listing for `completeExpiredGlobalTravel`, using predicates on
 * `equipped`, `quantity`, `activated`.
 */
export const listUserDataForCompleteExpiredGlobalTravel = (
  client: Pick<DrizzleClient, "query">,
  expiredTravel: undefined | SQL<unknown>,
  hasQueue: SQL<unknown>,
) =>
  client.query.userData.findMany({
    where: and(expiredTravel, hasQueue),
    with: {
      bloodline: true,
      raidBuffs: true,
      clan: true,
      village: { with: { structures: true } },
      items: {
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
        with: { item: true, imbuements: { with: { item: true } } },
      },
      titles: true,
      userSkills: { where: eq(userSkill.activated, true), with: { skill: true } },
    },
  });

/**
 * Build the `userData` update for `completeExpiredGlobalTravel`, setting `status` and
 * `travelFinishAt`, using the configured predicates.
 */
export const updateUserDataForCompleteExpiredGlobalTravel = (
  client: Pick<DrizzleClient, "update">,
  expiredTravel: undefined | SQL<unknown>,
  hasQueue: SQL<unknown>,
) =>
  client
    .update(userData)
    .set({ status: "AWAKE", travelFinishAt: null })
    .where(and(expiredTravel, not(hasQueue)));

/** Arrival evaluates quest targets and collection bonuses from one relation read. */
export const findUserForGlobalTravelFinish = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    with: {
      userQuests: userQuestHistoryRelation,
      completedQuests: completedQuestHistoryRelation,
      bloodline: true,
      village: true,
      clan: true,
      titles: true,
      userSkills: { where: eq(userSkill.activated, true), with: { skill: true } },
      items: {
        where: and(ne(userItem.equipped, "NONE"), gt(userItem.quantity, 0)),
        with: { item: true, imbuements: { with: { item: true } } },
      },
    },
  });

/** Return isolation even when the reported tile is stale or the player is in combat. */
export const findFootingOwner = (
  client: DrizzleClient,
  userId: string,
  cell: { sector: number; col: number; row: number },
) =>
  client.query.userData.findFirst({
    columns: { stealth: true, stealthActive: true, stealthActivatedAt: true },
    where: eq(userData.userId, userId),
    extras: (table) => ({
      hasIsolatedPyramid: isolatedPyramidSql(table.userId).as("hasIsolatedPyramid"),
      ownsCell: sql<number | string>`${and(
        eq(table.status, "AWAKE"),
        isNull(table.battleId),
        eq(table.sector, cell.sector),
        eq(table.longitude, cell.col),
        eq(table.latitude, cell.row),
      )}`.as("ownsCell"),
    }),
  });
