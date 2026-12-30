/**
 * Database access for shrine; authorization and transaction scopes stay in callers.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  sum,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  SHRINE_AI_UNLOCK_COST,
  SHRINE_BOOST_COST,
  SHRINE_BOOST_REQUIRED_LEVEL,
  type SHRINE_BOOST_TYPE,
  SHRINE_UPGRADE_COST,
  SHRINE_WEEKLY_MAINTENANCE_COST,
} from "@/drizzle/constants";
import {
  mpvpBattleQueue,
  mpvpBattleUser,
  sector,
  userData,
  village,
  warParticipant,
} from "@/drizzle/schema";
import { withoutActivityReservation } from "@/queries/activityReservation";
import { insertValuesWhere } from "@/queries/concurrency";
import { userSummaryColumns } from "@/queries/userColumns";
import { warViewer } from "@/queries/war";
import {
  livingWorldWarParticipantWhere,
  lockActiveWorldWar,
  villageExists,
} from "@/queries/worldWar";
import type { DrizzleClient } from "@/server/db";
import {
  boostInactivePredicate,
  setActiveBoostExpression,
  setShrineSettingsKeyExpression,
  shrineLobbyFreshAfter,
  shrineSettingsKeyUnchangedPredicate,
  upsertActiveBoostsExpression,
} from "@/server/utils/shrine";

/** Load authored shrine defenders for any faction, with duty state for eligible village homes. */
export const findVillageForInitiateShrineBattle = (
  client: Pick<DrizzleClient, "query">,
  villageId: string,
) =>
  client.query.village.findFirst({
    where: eq(village.id, villageId),
    with: { structures: true, dutyShift: true },
  });

/** Build the viewer lookup for `getSectorShrine`: the fields that decide war sides and objective access. */
export const findUserDataForGetSectorShrine = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { ...warViewer.columns, sector: true, status: true },
    where: eq(userData.userId, userId),
    with: warViewer.with,
  });

/** Build the home-village lookup for `getSectorShrine`, selecting only whether one exists. */
export const findVillageIdForGetSectorShrine = (
  client: Pick<DrizzleClient, "query">,
  sectorNumber: number,
) =>
  client.query.village.findFirst({
    columns: { id: true },
    where: eq(village.sector, sectorNumber),
  });

/** Build the `sector` listing for `runShrineMaintenance`, using predicates on `nextMaintainanceDueDate`. */
export const listSectorForRunShrineMaintenance = (
  client: Pick<DrizzleClient, "query">,
  now: Date,
) =>
  client.query.sector.findMany({
    where: lte(sector.nextMaintainanceDueDate, now),
  });

/** Build the `sector` deletion for `runShrineMaintenance`, using predicates on `id`. */
export const deleteSectorForRunShrineMaintenance = (
  client: Pick<DrizzleClient, "delete">,
  s: { id: number },
) => client.delete(sector).where(eq(sector.id, s.id));

/**
 * Build the `sector` update for `runShrineMaintenance`, setting `shrineLevel` and
 * `nextMaintainanceDueDate`, using predicates on `id`.
 */
export const updateSectorForRunShrineMaintenance = (
  client: Pick<DrizzleClient, "update">,
  newLevel: number,
  nextMaintainanceDueDate: Date,
  s: { id: number },
) =>
  client
    .update(sector)
    .set({ shrineLevel: newLevel, nextMaintainanceDueDate })
    .where(eq(sector.id, s.id));

/** Build the `village` listing for `runShrineBoostTick`. */
export const listVillageForRunShrineBoostTick = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.village.findMany({
    columns: { id: true, shrineSettings: true, tokens: true },
  });

/** Build the `sector` selection for `runShrineBoostTick`, using predicates on `shrineLevel` and `boostLockedUntil`. */
export const selectSectorForRunShrineBoostTick = (
  client: Pick<DrizzleClient, "select">,
  now: Date,
) =>
  client
    .select({ villageId: sector.villageId })
    .from(sector)
    .where(boostEligibleShrineCondition(now));

/**
 * Build the `village` update for `runShrineBoostTick`, setting `shrineSettings` and
 * `tokens`, using predicates on `id` and `tokens`.
 */
export const updateVillageForRunShrineBoostTick = (
  client: Pick<DrizzleClient, "update">,
  upserts: {
    boostType: SHRINE_BOOST_TYPE;
    endAt: string;
  }[],
  totalCost: number,
  villageId: string,
  nowIso: string,
) =>
  client
    .update(village)
    .set({
      shrineSettings: upsertActiveBoostsExpression(upserts),
      tokens: sql`${village.tokens} - ${totalCost}`,
    })
    .where(
      and(
        eq(village.id, villageId),
        gte(village.tokens, totalCost),
        ...upserts.map((u) => boostInactivePredicate(u.boostType, nowIso)),
      ),
    );

/**
 * Build the `mpvpBattleQueue` selection for `runStaleShrineLobbyCleanup`, using
 * predicates on `battleType`, `battleId`, `createdAt`.
 */
export const selectMpvpBattleQueueForRunStaleShrineLobbyCleanup = (
  client: Pick<DrizzleClient, "select">,
  cutoff: Date,
) =>
  client
    .select({ id: mpvpBattleQueue.id })
    .from(mpvpBattleQueue)
    .where(
      and(
        eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
        isNull(mpvpBattleQueue.battleId),
        lt(mpvpBattleQueue.createdAt, cutoff),
      ),
    );

/**
 * Build the `mpvpBattleQueue` selection for `runStaleShrineLobbyCleanup`, using
 * predicates on `id`, `battleId`, `createdAt`.
 */
export const selectMpvpBattleQueueForRunStaleShrineLobbyCleanup2 = (
  client: Pick<DrizzleClient, "select">,
  deletedQueueIds: string[],
  cutoff: Date,
) =>
  client
    .select({ id: mpvpBattleQueue.id })
    .from(mpvpBattleQueue)
    .where(
      and(
        inArray(mpvpBattleQueue.id, deletedQueueIds),
        isNull(mpvpBattleQueue.battleId),
        lt(mpvpBattleQueue.createdAt, cutoff),
      ),
    );

/** Build the `mpvpBattleUser` selection for `runStaleShrineLobbyCleanup`, using predicates on `clanBattleId`. */
export const selectMpvpBattleUserForRunStaleShrineLobbyCleanup = (
  client: Pick<DrizzleClient, "select">,
  unclaimedSubquery: ReturnType<
    typeof selectMpvpBattleQueueForRunStaleShrineLobbyCleanup2
  >,
) =>
  client
    .select({ userId: mpvpBattleUser.userId })
    .from(mpvpBattleUser)
    .where(inArray(mpvpBattleUser.clanBattleId, unclaimedSubquery));

/**
 * Build the `userData` update for `runStaleShrineLobbyCleanup`, setting `status`,
 * using predicates on `userId` and `status`.
 */
export const updateUserDataForRunStaleShrineLobbyCleanup = (
  client: Pick<DrizzleClient, "update">,
  unclaimedUsersSubquery: ReturnType<
    typeof selectMpvpBattleUserForRunStaleShrineLobbyCleanup
  >,
) =>
  client
    .update(userData)
    .set({ status: "AWAKE" })
    .where(
      and(
        inArray(userData.userId, unclaimedUsersSubquery),
        eq(userData.status, "QUEUED"),
        withoutActivityReservation(),
      ),
    );

/** Build the `mpvpBattleUser` deletion for `runStaleShrineLobbyCleanup`, using predicates on `clanBattleId`. */
export const deleteMpvpBattleUserForRunStaleShrineLobbyCleanup = (
  client: Pick<DrizzleClient, "delete">,
  unclaimedSubquery: ReturnType<
    typeof selectMpvpBattleQueueForRunStaleShrineLobbyCleanup2
  >,
) =>
  client
    .delete(mpvpBattleUser)
    .where(inArray(mpvpBattleUser.clanBattleId, unclaimedSubquery));

/**
 * Build the `mpvpBattleQueue` deletion for `runStaleShrineLobbyCleanup`, including
 * predicates on `id`, `battleType`, `battleId`.
 */
export const deleteMpvpBattleQueueForRunStaleShrineLobbyCleanup = (
  client: Pick<DrizzleClient, "delete">,
  deletedQueueIds: string[],
  cutoff: Date,
) =>
  client
    .delete(mpvpBattleQueue)
    .where(
      and(
        inArray(mpvpBattleQueue.id, deletedQueueIds),
        eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
        isNull(mpvpBattleQueue.battleId),
        lt(mpvpBattleQueue.createdAt, cutoff),
      ),
    );

/** Build the `userData` listing for `getShrineAis`, using predicates on `isAi` and `inShrines`. */
export const listUserDataForGetShrineAis = (client: Pick<DrizzleClient, "query">) =>
  client.query.userData.findMany({
    where: and(eq(userData.isAi, true), eq(userData.inShrines, true)),
    with: {
      jutsus: {
        columns: {
          level: true,
        },
        with: {
          jutsu: {
            columns: {
              name: true,
            },
          },
        },
      },
    },
    columns: userSummaryColumns,
    orderBy: asc(userData.level),
  });

/** Build the `sector` listing for `getCapturedSectors`, using predicates on `villageId` and `shrineLevel`. */
export const listSectorForGetCapturedSectors = (
  client: Pick<DrizzleClient, "query">,
  input: { villageId: string },
) =>
  client.query.sector.findMany({
    where: and(eq(sector.villageId, input.villageId), gt(sector.shrineLevel, 0)),
  });

/** Build a sector lookup by its map number. */
export const findSectorByNumber = (
  client: Pick<DrizzleClient, "query">,
  sectorNumber: number,
) =>
  client.query.sector.findFirst({
    where: eq(sector.sector, sectorNumber),
  });

/** Load the user and village fields the Kage shrine upgrade checks. */
export const findUserDataForUpgradeShrine = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { userId: true, villageId: true },
    with: { village: { columns: { id: true, kageId: true, tokens: true } } },
    where: eq(userData.userId, userId),
  });

/**
 * Execute a shrine upgrade as one statement: the village pays `SHRINE_UPGRADE_COST` and
 * its shrine rises one level only while the caller is still Kage, the village can afford
 * it and still owns the sector at the expected level. The live user must still belong to
 * the village and remain eligible under the profile's negative-prestige expulsion rule.
 * Both rows change (2 rows affected) or neither does.
 */
export const executeUpgradeShrine = (
  client: Pick<DrizzleClient, "execute">,
  upgrade: {
    villageId: string;
    kageId: string;
    sectorNumber: number;
    shrineLevel: number;
  },
) =>
  client.execute(sql`
      UPDATE ${village}
      INNER JOIN ${sector} ON ${sector.villageId} = ${village.id}
      INNER JOIN ${userData} ON ${userData.userId} = ${village.kageId}
        AND ${userData.villageId} = ${village.id}
      SET ${village.tokens} = ${village.tokens} - ${SHRINE_UPGRADE_COST},
          ${sector.shrineLevel} = ${upgrade.shrineLevel + 1}
      WHERE ${village.id} = ${upgrade.villageId}
        AND ${village.kageId} = ${upgrade.kageId}
        AND (${userData.isOutlaw} = TRUE OR ${userData.villagePrestige} >= 0 OR ${village.type} != 'VILLAGE')
        AND ${village.tokens} >= ${SHRINE_UPGRADE_COST}
        AND ${sector.sector} = ${upgrade.sectorNumber}
        AND ${sector.shrineLevel} = ${upgrade.shrineLevel}
    `);

/**
 * Build the `village` update for `activateBoost`, setting `tokens` and
 * `shrineSettings`, using predicates on `id` and `tokens`.
 */
export const updateVillageForActivateBoost = (
  client: Pick<DrizzleClient, "update">,
  input: { boostType: SHRINE_BOOST_TYPE },
  boostExpiry: Date,
  user: { villageId: string },
  now: Date,
) =>
  client
    .update(village)
    .set({
      tokens: sql`${village.tokens} - ${SHRINE_BOOST_COST}`,
      shrineSettings: setActiveBoostExpression(
        input.boostType,
        boostExpiry.toISOString(),
      ),
    })
    .where(
      and(
        eq(village.id, user.villageId),
        gte(village.tokens, SHRINE_BOOST_COST),
        boostInactivePredicate(input.boostType, now.toISOString()),
      ),
    );

/**
 * Build the `village` update for `unlockAiDefender`, setting `tokens` and
 * `shrineSettings`, using predicates on `id`, `kageId`, `tokens` and the unlock list the
 * write was built from.
 */
export const updateVillageForUnlockAiDefender = (
  client: Pick<DrizzleClient, "update">,
  currentUnlocks: string[],
  updatedUnlocks: string[],
  user: { villageId: string; userId: string },
) =>
  client
    .update(village)
    .set({
      tokens: sql`${village.tokens} - ${SHRINE_AI_UNLOCK_COST}`,
      shrineSettings: setShrineSettingsKeyExpression("unlockedAiIds", updatedUnlocks),
    })
    .where(
      and(
        eq(village.id, user.villageId),
        eq(village.kageId, user.userId),
        gte(village.tokens, SHRINE_AI_UNLOCK_COST),
        shrineSettingsKeyUnchangedPredicate("unlockedAiIds", currentUnlocks),
      ),
    );

/**
 * Build the `village` update for `toggleVillageAiDefender`, setting `shrineSettings`,
 * using predicates on `id`, `kageId` and the stored assignment list.
 */
export const updateVillageForToggleVillageAiDefender = (
  client: Pick<DrizzleClient, "update">,
  currentAssigns: string[],
  newAssigns: string[],
  user: { villageId: string; userId: string },
) =>
  client
    .update(village)
    .set({
      shrineSettings: setShrineSettingsKeyExpression("activeAiIds", newAssigns),
    })
    .where(
      and(
        eq(village.id, user.villageId),
        eq(village.kageId, user.userId),
        shrineSettingsKeyUnchangedPredicate("activeAiIds", currentAssigns),
      ),
    );

/** Build the `sector` lookup for `payWeeklyMaintenance`, using predicates on `id`. */
export const findSectorForPayWeeklyMaintenance = (
  client: Pick<DrizzleClient, "query">,
  input: { sectorId: number },
) =>
  client.query.sector.findFirst({
    where: eq(sector.id, input.sectorId),
    with: { village: true },
  });

/** Build the `village` update for `payWeeklyMaintenance`, setting `tokens`, using predicates on `id` and `tokens`. */
export const updateVillageForPayWeeklyMaintenance = (
  client: Pick<DrizzleClient, "update">,
  user: { villageId: string },
) =>
  client
    .update(village)
    .set({ tokens: sql`${village.tokens} - ${SHRINE_WEEKLY_MAINTENANCE_COST}` })
    .where(
      and(
        eq(village.id, user.villageId),
        gte(village.tokens, SHRINE_WEEKLY_MAINTENANCE_COST),
      ),
    );

/**
 * Build the `sector` update for `payWeeklyMaintenance`, setting
 * `nextMaintainanceDueDate`, including predicates on `id`, `villageId`, `shrineLevel`.
 */
export const updateSectorForPayWeeklyMaintenance = (
  client: Pick<DrizzleClient, "update">,
  nextNextMaintainanceDueDate: Date,
  input: { sectorId: number },
  user: { villageId: string },
  targetSector: { nextMaintainanceDueDate: null | Date },
) =>
  client
    .update(sector)
    .set({ nextMaintainanceDueDate: nextNextMaintainanceDueDate })
    .where(
      and(
        eq(sector.id, input.sectorId),
        eq(sector.villageId, user.villageId),
        gt(sector.shrineLevel, 0),
        targetSector.nextMaintainanceDueDate === null
          ? isNull(sector.nextMaintainanceDueDate)
          : eq(sector.nextMaintainanceDueDate, targetSector.nextMaintainanceDueDate),
      ),
    );

/** Build the `village` update for `payWeeklyMaintenance`, setting `tokens`, using predicates on `id`. */
export const updateVillageForPayWeeklyMaintenance2 = (
  client: Pick<DrizzleClient, "update">,
  user: { villageId: string },
) =>
  client
    .update(village)
    .set({ tokens: sql`${village.tokens} + ${SHRINE_WEEKLY_MAINTENANCE_COST}` })
    .where(eq(village.id, user.villageId));

/** Build the `village` lookup for `getBoostTemplate`, selecting only `id` and `shrineSettings`, using predicates on `id`. */
export const findVillageForGetBoostTemplate = (
  client: Pick<DrizzleClient, "query">,
  input: { villageId: string },
) =>
  client.query.village.findFirst({
    where: eq(village.id, input.villageId),
    columns: { id: true, shrineSettings: true },
  });

/** Build the `village` update for `setBoostTemplate`, setting `shrineSettings`, using predicates on `id`. */
export const updateVillageForSetBoostTemplate = (
  client: Pick<DrizzleClient, "update">,
  input: {
    template: import("@/validators/shrine").BoostTemplateEntry[];
    villageId: string;
  },
  user: { username: string },
  templateUpdatedAt: string,
) =>
  client
    .update(village)
    .set({
      shrineSettings: sql`JSON_SET(
            ${village.shrineSettings},
            '$.boostTemplate', CAST(${JSON.stringify(input.template)} AS JSON),
            '$.boostTemplateUpdatedBy', ${user.username},
            '$.boostTemplateUpdatedAt', ${templateUpdatedAt}
          )`,
    })
    .where(eq(village.id, input.villageId));

/**
 * Build the `mpvpBattleQueue` listing for `getShrineBattles`, including predicates on
 * `battleType`, `sector`, `battleId`.
 */
export const listMpvpBattleQueueForGetShrineBattles = (
  client: Pick<DrizzleClient, "query">,
  input: { sectorNumber: number },
  shrineLobbyStaleBefore: Date,
) =>
  client.query.mpvpBattleQueue.findMany({
    where: and(
      eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
      eq(mpvpBattleQueue.sector, input.sectorNumber),
      isNull(mpvpBattleQueue.battleId),
      gt(mpvpBattleQueue.createdAt, shrineLobbyStaleBefore),
    ),
    with: {
      queue: {
        columns: {
          userId: true,
          side: true,
          slot: true,
          createdAt: true,
        },
        with: {
          user: {
            columns: {
              username: true,
              level: true,
              rank: true,
              isElder: true,
              avatar: true,
              villageId: true,
            },
          },
        },
      },
    },
    orderBy: asc(mpvpBattleQueue.createdAt), // FIFO ordering - oldest first
  });

/** Build the `mpvpBattleQueue` deletion for `getShrineBattles`, using predicates on `id` and `battleId`. */
export const deleteMpvpBattleQueueForGetShrineBattles = (
  client: Pick<DrizzleClient, "delete">,
  emptyBattleIds: string[],
) =>
  client
    .delete(mpvpBattleQueue)
    .where(
      and(
        inArray(mpvpBattleQueue.id, emptyBattleIds),
        isNull(mpvpBattleQueue.battleId),
      ),
    );

/**
 * Build the `mpvpBattleUser` selection for `getUserQueuedShrineBattle`, including
 * predicates on `userId`, `battleType`, `battleId`.
 */
export const selectMpvpBattleUserForGetUserQueuedShrineBattle = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  shrineLobbyStaleBefore: Date,
) =>
  client
    .select({ battleId: mpvpBattleQueue.id, sector: mpvpBattleQueue.sector })
    .from(mpvpBattleUser)
    .innerJoin(mpvpBattleQueue, eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id))
    .where(
      and(
        eq(mpvpBattleUser.userId, ctx.userId),
        eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
        isNull(mpvpBattleQueue.battleId),
        gt(mpvpBattleQueue.createdAt, shrineLobbyStaleBefore),
      ),
    )
    .orderBy(desc(mpvpBattleUser.createdAt))
    .limit(1);

/** Build a sector lookup including its village. */
export const findSectorWithVillage = (
  client: Pick<DrizzleClient, "query">,
  sectorNumber: number,
) =>
  client.query.sector.findFirst({
    where: eq(sector.sector, sectorNumber),
    with: {
      village: true,
    },
  });

/** Keep elimination from scanning for lobbies before this admission is visible. */
const livingShrineParticipants = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  villageIds: string[],
) =>
  exists(
    client
      .select({ living: count() })
      .from(warParticipant)
      .where(
        and(
          eq(warParticipant.warId, warId),
          inArray(warParticipant.villageId, villageIds),
          livingWorldWarParticipantWhere(),
          villageExists(client, warParticipant.villageId),
        ),
      )
      .having(eq(count(), villageIds.length))
      .for("share"),
  );

/** Hold the active World War and both villages through creation of a temporary shrine lobby. */
export const insertMpvpBattleQueueForChallengeShrine = (
  client: Pick<DrizzleClient, "insert" | "select" | "execute">,
  shrineBattleId: string,
  attackerSide: string,
  targetSector: { villageId: string },
  input: { sectorNumber: number },
  createdAt: Date,
  worldWarId?: string,
) => {
  const values = {
    id: shrineBattleId,
    createdAt,
    battleType: "SHRINE_BATTLE" as const,
    attackerEntityId: attackerSide,
    defenderEntityId: targetSector.villageId,
    sector: input.sectorNumber,
  };
  return worldWarId
    ? insertValuesWhere(
        client,
        mpvpBattleQueue,
        values,
        and(
          exists(lockActiveWorldWar(client, worldWarId, "share")),
          livingShrineParticipants(client, worldWarId, [
            attackerSide,
            targetSector.villageId,
          ]),
        ),
      )
    : client.insert(mpvpBattleQueue).values(values);
};

/** Build the `mpvpBattleQueue` lookup for `joinShrineBattle`, using predicates on `id`, `battleType`, `createdAt`. */
export const findMpvpBattleQueueForJoinShrineBattle = (
  client: Pick<DrizzleClient, "query">,
  input: { shrineBattleId: string },
  shrineLobbyStaleBefore: Date,
) =>
  client.query.mpvpBattleQueue.findFirst({
    where: and(
      eq(mpvpBattleQueue.id, input.shrineBattleId),
      eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
      gt(mpvpBattleQueue.createdAt, shrineLobbyStaleBefore),
    ),
    with: {
      queue: {
        with: {
          user: {
            columns: {
              username: true,
              villageId: true,
              sector: true,
            },
          },
        },
      },
    },
  });

/** A third village becomes visible to elimination cleanup only once its seat commits. */
export const insertMpvpBattleUserForJoinShrineBattle = (
  client: Pick<DrizzleClient, "execute" | "select">,
  user: { userId: string },
  input: { shrineBattleId: string; side: "ATTACKER" | "DEFENDER" },
  availableSlot: number,
  worldWar?: { id: string; side: string },
) =>
  insertValuesWhere(
    client,
    mpvpBattleUser,
    {
      id: nanoid(),
      userId: user.userId,
      clanBattleId: input.shrineBattleId,
      side: input.side,
      slot: availableSlot,
    },
    and(
      worldWar
        ? livingShrineParticipants(client, worldWar.id, [worldWar.side])
        : undefined,
      exists(selectOpenShrineBattle(client, input, shrineLobbyFreshAfter())),
    ),
  );

/** Build the `userData` lookup for `joinShrineBattle`, selecting only `status`, using predicates on `userId`. */
export const findUserDataForJoinShrineBattle = (
  client: Pick<DrizzleClient, "query">,
  user: { userId: string },
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, user.userId),
    columns: { status: true },
  });

/** Build the `mpvpBattleUser` lookup for `joinShrineBattle`, using predicates on `userId` and `clanBattleId`. */
export const findMpvpBattleUserForJoinShrineBattle = (
  client: Pick<DrizzleClient, "query">,
  user: { userId: string },
  input: { shrineBattleId: string },
) =>
  client.query.mpvpBattleUser.findFirst({
    where: and(
      eq(mpvpBattleUser.userId, user.userId),
      eq(mpvpBattleUser.clanBattleId, input.shrineBattleId),
    ),
  });

const openShrineBattle = (input: { shrineBattleId: string }, freshAfter: Date) =>
  and(
    eq(mpvpBattleQueue.id, input.shrineBattleId),
    eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
    isNull(mpvpBattleQueue.battleId),
    gt(mpvpBattleQueue.createdAt, freshAfter),
  );

/** Hold the lobby open until a join or leave finishes changing its seats. */
export const selectOpenShrineBattle = (
  client: Pick<DrizzleClient, "select">,
  input: { shrineBattleId: string },
  shrineLobbyStaleBefore: Date,
) =>
  client
    .select({ id: mpvpBattleQueue.id })
    .from(mpvpBattleQueue)
    .where(openShrineBattle(input, shrineLobbyStaleBefore))
    .for("share");

/** Claim only the exact seats used to validate both teams and choose any AI defenders. */
export const claimShrineBattle = (
  client: Pick<DrizzleClient, "update" | "select">,
  input: { shrineBattleId: string },
  claimId: string,
  seatIds: string[],
) =>
  client
    .update(mpvpBattleQueue)
    .set({ battleId: claimId })
    .where(
      and(
        openShrineBattle(input, shrineLobbyFreshAfter()),
        exists(
          client
            .select({ seats: count() })
            .from(mpvpBattleUser)
            .where(eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id))
            // A replacement in the same slot gets a new seat ID but keeps the count.
            .having(
              and(
                eq(count(), seatIds.length),
                eq(count(), sum(inArray(mpvpBattleUser.id, seatIds))),
              ),
            )
            .for("share"),
        ),
      ),
    );

/** Build the `mpvpBattleUser` deletion for `leaveShrineBattle`, using predicates on `userId` and `clanBattleId`. */
export const deleteMpvpBattleUserForLeaveShrineBattle = (
  client: Pick<DrizzleClient, "delete">,
  user: { userId: string },
  activeQueueSubquery: ReturnType<typeof selectOpenShrineBattle>,
) =>
  client
    .delete(mpvpBattleUser)
    .where(
      and(
        eq(mpvpBattleUser.userId, user.userId),
        inArray(mpvpBattleUser.clanBattleId, activeQueueSubquery),
      ),
    );

/**
 * Build the `mpvpBattleQueue` lookup for `leaveShrineBattle`, selecting only
 * `battleId` and `createdAt`, using predicates on `id`.
 */
export const findMpvpBattleQueueForLeaveShrineBattle = (
  client: Pick<DrizzleClient, "query">,
  input: { shrineBattleId: string },
) =>
  client.query.mpvpBattleQueue.findFirst({
    where: eq(mpvpBattleQueue.id, input.shrineBattleId),
    columns: { battleId: true, createdAt: true },
  });

/**
 * Build the `sector` selection for `hasLevel3Shrine`, using predicates on `villageId`,
 * `shrineLevel`, `boostLockedUntil`.
 */
export const selectSectorForHasLevel3Shrine = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
) =>
  client
    .select({ id: sector.id })
    .from(sector)
    .where(
      and(eq(sector.villageId, villageId), boostEligibleShrineCondition(new Date())),
    )
    .limit(1);

/** A shrine at the required level counts for boosts unless a boost lock is still running. */
const boostEligibleShrineCondition = (now: Date) =>
  and(
    eq(sector.shrineLevel, SHRINE_BOOST_REQUIRED_LEVEL),
    or(isNull(sector.boostLockedUntil), lte(sector.boostLockedUntil, now)),
  );

/** Scope lobby polls to the viewer's sector and identify their war side. */
export const findUserDataForGetShrineBattles = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, ctx.userId),
    columns: { villageId: true, sector: true },
  });

/** Build the viewer lookup for `getBoostTemplate`: village membership and staff role. */
export const findUserDataForGetBoostTemplate = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, ctx.userId),
    columns: { villageId: true, role: true, playsAsPlayer: true },
  });
