/**
 * Database access for village; authorization and transaction scopes stay in callers.
 */
import {
  and,
  count,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  ALLIANCEHALL_LAT,
  ALLIANCEHALL_LONG,
  FACTION_MIN_MEMBERS_FOR_STRONGHOLD,
  IMG_AVATAR_DEFAULT,
  KAGE_KICK_COOLDOWN_DAYS,
  KAGE_WAR_DECLARE_COST,
  TUTORIAL_STEPS_COUNT,
  USER_RANK_ORDER,
  VILLAGE_KICK_REJOIN_DAYS,
  VILLAGE_LEAVE_REQUIRED_RANK,
  VILLAGE_SYNDICATE_ID,
  WAR_FUNDS_COST,
} from "@/drizzle/constants";
import type { UserRank, UserRequest, VillageAlliance } from "@/drizzle/schema";
import {
  actionLog,
  kageDefendedChallenges,
  notification,
  sector,
  userData,
  userRequest,
  village,
  villageAlliance,
  villageStructure,
  war,
  warObjective,
} from "@/drizzle/schema";
import { hasRequiredRank } from "@/libs/rank";
import { announcementDeliverySet } from "@/queries/notifications";
import { activeWarAllyWhere } from "@/queries/war";
import { villageNotFrozenByWorldWar } from "@/queries/worldWar";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";
import { addDays } from "@/utils/time";
import { type BoostStructure, sortVillageStructures } from "@/utils/village";

/** Read expulsion authority and cooldown with the actor's home village in one query. */
export const findVillageKickActor = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: {
      userId: true,
      villageId: true,
      isOutlaw: true,
      isBanned: true,
      lastKageKickAt: true,
    },
    with: {
      village: { columns: { id: true, name: true, type: true, kageId: true } },
    },
  });

/**
 * Build the `villageStructure` update for `clearExpiredStructureBonuses`, setting
 * `temporaryLevelBonus` and `temporaryLevelBonusExpiresAt`, using predicates on
 * `temporaryLevelBonusExpiresAt`.
 */
export const updateVillageStructureForClearExpiredStructureBonuses = (
  client: Pick<DrizzleClient, "update">,
  now: Date,
) =>
  client
    .update(villageStructure)
    .set({
      temporaryLevelBonus: 0,
      temporaryLevelCap: null,
      temporaryLevelBonusExpiresAt: null,
    })
    .where(
      and(
        isNotNull(villageStructure.temporaryLevelBonusExpiresAt),
        lt(villageStructure.temporaryLevelBonusExpiresAt, now),
      ),
    );

/** Build the `village` update for `syncStrongholdMembership`, using predicates on `type` and `id`. */
export const updateVillageForSyncStrongholdMembership = (
  client: Pick<DrizzleClient, "update">,
  expired: SQL<unknown>,
  count: SQL<unknown>,
  villageId: undefined | string,
) =>
  client
    .update(village)
    .set({
      wasDowngraded: sql`CASE WHEN ${expired} THEN 1 ELSE ${village.wasDowngraded} END`,
      type: sql`CASE WHEN ${expired} THEN 'HIDEOUT' ELSE ${village.type} END`,
      belowMemberMinimumSince: sql`CASE WHEN ${count} >= ${FACTION_MIN_MEMBERS_FOR_STRONGHOLD} THEN NULL ELSE COALESCE(${village.belowMemberMinimumSince}, NOW(3)) END`,
    })
    .where(
      and(
        eq(village.type, "STRONGHOLD"),
        villageId ? eq(village.id, villageId) : undefined,
      ),
    );

/**
 * Build the `village` listing for `accrueVillageStructureMaintenance`, selecting row
 * fields `id` and `structureMaintenanceMonth`, using predicates on `type`.
 */
export const listVillageForAccrueVillageStructureMaintenance = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.village.findMany({
    columns: { id: true, structureMaintenanceMonth: true },
    with: { structures: { columns: { route: true, level: true } } },
    where: eq(village.type, "VILLAGE"),
  });

/**
 * Build the `village` update for `accrueVillageStructureMaintenance`, setting
 * `structureMaintenanceDue` and `structureMaintenanceMonth`, using predicates on `id`
 * and `structureMaintenanceMonth`.
 */
export const updateVillageForAccrueVillageStructureMaintenance = (
  client: Pick<DrizzleClient, "update">,
  fee: number,
  month: string,
  entry: { id: string },
  previous: null | string,
) =>
  client
    .update(village)
    .set({
      structureMaintenanceDue: sql`${village.structureMaintenanceDue} + ${fee}`,
      structureMaintenanceMonth: month,
    })
    .where(
      and(
        eq(village.id, entry.id),
        previous
          ? eq(village.structureMaintenanceMonth, previous)
          : isNull(village.structureMaintenanceMonth),
      ),
    );

/**
 * Build the `village` update for `accrueVillageStructureMaintenance`, setting `tokens`
 * and `structureMaintenanceDue`, using predicates on `type`,
 * `structureMaintenanceDue`, `tokens`.
 */
export const updateVillageForAccrueVillageStructureMaintenance2 = (
  client: Pick<DrizzleClient, "update">,
) =>
  client
    .update(village)
    .set({
      tokens: sql`${village.tokens} - ${village.structureMaintenanceDue}`,
      structureMaintenanceDue: 0,
    })
    .where(
      and(
        eq(village.type, "VILLAGE"),
        gt(village.structureMaintenanceDue, 0),
        gte(village.tokens, village.structureMaintenanceDue),
      ),
    );

/**
 * Fetches all alliances from the database.
 *
 * @param client - The DrizzleClient instance used to query the database.
 * @returns A promise that resolves to an array of alliance objects.
 */
export const fetchAlliances = async (client: DrizzleClient) => {
  const villageA = alias(village, "villageA");
  const villageB = alias(village, "villageB");
  return await client
    .select(getTableColumns(villageAlliance))
    .from(villageAlliance)
    .innerJoin(villageA, eq(villageA.id, villageAlliance.villageIdA))
    .innerJoin(villageB, eq(villageB.id, villageAlliance.villageIdB))
    .where(and(eq(villageA.allianceSystem, true), eq(villageB.allianceSystem, true)));
};

/**
 * Fetches a village from the database.
 *
 * @param client - The DrizzleClient instance used to query the database.
 * @param villageId - The ID of the village to fetch.
 * @returns A Promise that resolves to the fetched village.
 */
export const fetchVillage = async (client: DrizzleClient, villageId: string) => {
  const result = await client.query.village.findFirst({
    where: eq(village.id, villageId),
    with: villageRelations,
  });
  return result && withSortedStructures(result);
};

/** Build the lookup of a village's current Kage and the start of their tenure. */
export const findVillageLeadership = (
  client: Pick<DrizzleClient, "query">,
  villageId: string,
) =>
  client.query.village.findFirst({
    where: eq(village.id, villageId),
    columns: { id: true, kageId: true, leaderUpdatedAt: true },
  });

/**
 * Fetches a sector village from the database.
 *
 * @param client - The DrizzleClient instance used to query the database.
 * @param sector - The sector number of the village to fetch.
 * @returns A Promise that resolves to the fetched village.
 */
export const fetchSectorVillage = async (
  client: DrizzleClient,
  sector: number,
  isOutlaw = false,
) => {
  const result = await client.query.village.findFirst({
    where: !isOutlaw
      ? eq(village.sector, sector)
      : or(
          and(
            eq(village.sector, sector),
            inArray(village.type, ["SAFEZONE", "HIDEOUT", "STRONGHOLD"]),
          ),
          eq(village.type, "OUTLAW"),
        ),
    orderBy: (villages) =>
      sql`FIELD(${villages.type}, 'SAFEZONE', 'HIDEOUT', 'STRONGHOLD', 'OUTLAW')`,
    with: villageRelations,
  });
  return result ? withSortedStructures(result) : null;
};

/**
 * Fetch what `canAccessStructure` reads of the village in a user's current sector,
 * resolving the sector inside the statement.
 */
export const fetchUserSectorVillageAccess = async (
  client: DrizzleClient,
  userId: string,
) => {
  const result = await client.query.village.findFirst({
    columns: { id: true, sector: true, type: true },
    where: inArray(
      village.sector,
      client
        .select({ sector: userData.sector })
        .from(userData)
        .where(eq(userData.userId, userId)),
    ),
    with: {
      relationshipA: true,
      relationshipB: true,
      structures: { columns: { route: true, allyAccess: true } },
    },
  });
  return result || null;
};

/**
 * Fetches villages from the server.
 * @param client - The DrizzleClient instance used for querying the server.
 * @returns A promise that resolves to an array of villages, including the associated kage information.
 */
export const fetchVillages = async (client: DrizzleClient) => {
  return await client.query.village.findMany({
    with: { kage: { columns: { username: true, userId: true, avatar: true } } },
  });
};

/** Build the selection of the villages a new Genin may join, with what the chooser shows. */
export const listJoinableVillages = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      id: village.id,
      name: village.name,
      villageGraphic: village.villageGraphic,
      hexColor: village.hexColor,
    })
    .from(village)
    .where(and(eq(village.type, "VILLAGE"), eq(village.joinable, true)));

/** Build the count of players active since `since`, per village. */
export const countActivePlayersByVillage = (
  client: Pick<DrizzleClient, "select">,
  since: Date,
) =>
  client
    .select({ villageId: userData.villageId, players: count() })
    .from(userData)
    .where(and(eq(userData.isAi, false), gte(userData.lastActiveAt, since)))
    .groupBy(userData.villageId);

/**
 * Fetches structures for a given village.
 * @param client - The DrizzleClient instance used for querying.
 * @param villageId - The ID of the village to fetch structures for.
 * @returns A promise that resolves to an array of structures.
 */
export const fetchStructures = async (
  client: DrizzleClient,
  villageId?: string | null,
) => {
  return await client.query.villageStructure.findMany({
    where: eq(villageStructure.villageId, villageId ?? VILLAGE_SYNDICATE_ID),
  });
};

/** Build the village structure selection of the columns boost calculations read (`BoostStructure`). */
export const listBoostStructures = (
  client: Pick<DrizzleClient, "select">,
  villageId?: string | null,
) =>
  client
    .select(boostStructureColumns)
    .from(villageStructure)
    .where(eq(villageStructure.villageId, villageId ?? VILLAGE_SYNDICATE_ID));

const boostStructureColumns = Object.fromEntries(
  Object.entries(getTableColumns(villageStructure)).filter(
    ([key]) =>
      key.endsWith("PerLvl") ||
      key === "level" ||
      key === "temporaryLevelBonus" ||
      key === "temporaryLevelCap" ||
      key === "temporaryLevelBonusExpiresAt" ||
      key === "raidBoostExpiresAt",
  ),
) as { [Key in keyof BoostStructure]: (typeof villageStructure)[Key] };

/**
 * Counts the number of sectors a village has.
 * @param client - The DrizzleClient instance used to query the database.
 * @param villageId - The ID of the village to count sectors for.
 * @returns The number of sectors a village has.
 */
export const countVillageSectors = async (
  client: DrizzleClient,
  villageId: string | null,
) => {
  if (!villageId) return 0;
  const counts = await client
    .select({ count: count() })
    .from(sector)
    .where(eq(sector.villageId, villageId));
  return counts?.[0]?.count || 0;
};

/**
 * Fetches a sector from the database.
 * @param client - The DrizzleClient instance used to query the database.
 * @param sectorId - The ID of the sector to fetch.
 * @returns A Promise that resolves to the fetched sector.
 */
export const fetchSector = async (client: DrizzleClient, sectorId: number) => {
  return await client.query.sector.findFirst({
    columns: {
      sector: true,
      villageId: true,
      shrineLevel: true,
      capturedAt: true,
    },
    with: { village: { columns: { name: true, id: true } } },
    where: eq(sector.sector, sectorId),
  });
};

/** Build the `village` listing for `getAllNames`, selecting only `id` and `name`, using predicates on `type`. */
export const listVillageForGetAllNames = (client: Pick<DrizzleClient, "query">) =>
  client.query.village.findMany({
    columns: { id: true, name: true },
    where: inArray(village.type, ["VILLAGE", "OUTLAW", "SAFEZONE"]),
    orderBy: (table, { asc }) => [asc(table.name)],
  });

/** Build the `villageStructure` update for `restoreStructurePoints`, setting `curSp`, using predicates on `id`. */
export const updateVillageStructureForRestoreStructurePoints = (
  client: Pick<DrizzleClient, "update">,
  input: { structureId: string },
) =>
  client
    .update(villageStructure)
    .set({ curSp: sql`${villageStructure.maxSp}` })
    .where(eq(villageStructure.id, input.structureId));

/** Build the `actionLog` insert for `restoreStructurePoints`. */
export const insertActionLogForRestoreStructurePoints = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { structureId: string },
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: ctx.userId,
    tableName: "war",
    changes: [`Restored structure points for ${input.structureId}`],
    relatedId: input.structureId,
  });

/** Build the `kageDefendedChallenges` listing for `get`, including predicates on `villageId`, `status`, `didWin`. */
export const listKageDefendedChallengesForGet = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.kageDefendedChallenges.findMany({
    with: {
      user: {
        columns: {
          username: true,
          userId: true,
          avatar: true,
        },
      },
    },
    where: and(
      eq(kageDefendedChallenges.villageId, input.id),
      eq(kageDefendedChallenges.status, "COMPLETED"),
      isNotNull(kageDefendedChallenges.didWin),
      isNotNull(kageDefendedChallenges.rounds),
    ),
    limit: 8,
    orderBy: (table, { desc }) => [desc(table.resolvedAt)],
  });

/**
 * Build the `sector` listing for `getSectorOwnerships`, selecting only `sector` and
 * `villageId`, using predicates on `villageId`.
 */
export const listSectorForGetSectorOwnerships = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.sector.findMany({
    columns: {
      sector: true,
      villageId: true,
    },
    where: ne(sector.villageId, VILLAGE_SYNDICATE_ID),
  });

/** Build the `village` listing for `getSectorOwnerships`. */
export const listVillageForGetSectorOwnerships = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.village.findMany({
    columns: {
      id: true,
      name: true,
      mapName: true,
      hexColor: true,
      sector: true,
    },
  });

/** Build the `war` listing for `getSectorOwnerships`, using predicates on `status` and `type`. */
export const listWarForGetSectorOwnerships = (client: Pick<DrizzleClient, "query">) =>
  client.query.war.findMany({
    columns: {
      sector: true,
      attackerVillageId: true,
      defenderVillageId: true,
    },
    with: {
      warAllies: {
        where: activeWarAllyWhere(),
        columns: {
          villageId: true,
        },
      },
    },
    where: and(eq(war.status, "ACTIVE"), eq(war.type, "SECTOR_WAR")),
  });

/** Build the `userData` update for `buyFood`, using predicates on `userId`, `status`, `money`. */
export const updateUserDataForBuyFood = (
  client: Pick<DrizzleClient, "update">,
  cost: number,
  newStamina: number,
  newChakra: number,
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      money: sql`${userData.money} - ${cost}`,
      curStamina: newStamina,
      curChakra: newChakra,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
        gte(userData.money, cost),
      ),
    );

/** Leave a village only while membership changes are open and the user is ready. */
export const updateUserDataForLeaveVillage = (
  client: Pick<DrizzleClient, "update" | "select">,
  user: { villagePrestige: number; rank: UserRank },
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      villageId: VILLAGE_SYNDICATE_ID,
      villagePrestige: Math.abs(user.villagePrestige), // Converted to notoriety
      isOutlaw: true,
      joinedVillageAt: new Date(),
      ...villageChangeFields(user),
      villagePenaltyExempt: sql`${userData.villagePenaltyWaivers} > 0`,
      villagePenaltyWaivers: sql`GREATEST(1, ${userData.villagePenaltyWaivers}) - 1`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        eq(userData.isOutlaw, false),
        villageNotFrozenByWorldWar(client, userData.villageId),
        readiness?.where ?? eq(userData.status, "AWAKE"),
      ),
    );

/** Join a village only while membership changes are open and no rejoin ban applies. */
export const updateUserDataForJoinVillage = (
  client: Pick<DrizzleClient, "update" | "select">,
  village: { id: string },
  user: { rank: UserRank },
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      villageId: village.id,
      villagePrestige: 0,
      isOutlaw: false,
      joinedVillageAt: new Date(),
      ...villageChangeFields(user),
      villagePenaltyExempt: sql`${userData.villagePenaltyWaivers} > 0`,
      villagePenaltyWaivers: sql`GREATEST(1, ${userData.villagePenaltyWaivers}) - 1`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        eq(userData.isOutlaw, true),
        villageRejoinAllowed(village.id),
        villageNotFrozenByWorldWar(client, village.id),
        readiness?.where ?? eq(userData.status, "AWAKE"),
      ),
    );

/** Build the `userData` update releasing a member's genin students when the member changes village. */
export const updateUserDataForDetachFromVillageRelations = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({ senseiId: null })
    .where(and(eq(userData.senseiId, ctx.userId), eq(userData.rank, "GENIN")));

/** Build the `userData` update for `swapVillage`, using predicates on `userId`, `reputationPoints`, `status`. */
export const updateUserDataForSwapVillage = (
  client: Pick<DrizzleClient, "update">,
  village: {
    id: string;
    type: "VILLAGE" | "OUTLAW" | "SAFEZONE" | "HIDEOUT" | "STRONGHOLD";
    sector: number;
  },
  user: { rank: UserRank },
  cost: number,
  ctx: { userId: string },
  readiness?: ActionReadinessWrite,
) =>
  client
    .update(userData)
    .set({
      ...readiness?.set,
      villageId: village.id,
      reputationPoints: sql`${userData.reputationPoints} - ${cost}`,
      isOutlaw: village.type === "OUTLAW",
      sector: village.sector,
      longitude: ALLIANCEHALL_LONG,
      latitude: ALLIANCEHALL_LAT,
      ...villageChangeFields(user),
      villagePenaltyExempt: sql`${userData.villagePenaltyWaivers} > 0`,
      villagePenaltyWaivers: sql`GREATEST(1, ${userData.villagePenaltyWaivers}) - 1`,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        gte(userData.reputationPoints, cost),
        villageRejoinAllowed(village.id),
        readiness?.where ?? eq(userData.status, "AWAKE"),
      ),
    );

/** Execute the database statement for `releaseSector`. */
export const executeReleasedForReleaseSector = (
  client: Pick<DrizzleClient, "execute">,
  input: { sector: number },
  villageId: string,
  ctx: { userId: string },
) =>
  client.execute(sql`
          DELETE ${sector} FROM ${sector}
          INNER JOIN ${village} ON ${village.id} = ${sector.villageId}
          WHERE ${sector.sector} = ${input.sector}
            AND ${village.id} = ${villageId} AND ${village.kageId} = ${ctx.userId}
            AND NOT EXISTS (
              SELECT 1 FROM ${war}
              WHERE ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
                AND (${war.attackerVillageId} = ${village.id} OR ${war.defenderVillageId} = ${village.id})
                AND ${war.rules} IS NOT NULL
                AND JSON_CONTAINS(${war.objectiveState}, JSON_OBJECT(
                  'sector', ${sector.sector}, 'villageId', ${village.id}, 'destroyed', CAST('false' AS JSON)
                ), '$.objectives')
            )
            AND NOT EXISTS (
              SELECT 1 FROM ${warObjective}
              INNER JOIN ${war} ON ${war.id} = ${warObjective.warId}
              WHERE ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
                AND ${warObjective.sector} = ${sector.sector}
                AND ${warObjective.villageId} = ${village.id}
                AND ${warObjective.isTemporary} = FALSE
                AND ${warObjective.destroyed} = FALSE
            )
        `);

/** Build the action log entry for releasing a village sector. */
export const insertSectorReleaseLog = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  sectorNumber: number,
  villageName: string,
  villageId: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: userId,
    tableName: "war",
    changes: [`Released sector ${sectorNumber} from ${villageName}`],
    relatedId: villageId,
    relatedMsg: `Released sector ${sectorNumber}`,
    relatedImage: IMG_AVATAR_DEFAULT,
  });

/** Build the `notification` insert for `declareEnemy`. */
export const insertNotificationForDeclareEnemy = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  userVillage: { name: string },
  target: { name: string },
) =>
  client.insert(notification).values({
    userId: ctx.userId,
    content: `${userVillage.name} has declared war on ${target.name}`,
  });

/**
 * Build the `userData` update for `declareEnemy`, setting `unreadNotifications`, using
 * predicates on `villageId` and `userId`.
 */
export const updateUserDataForDeclareEnemy = (
  client: Pick<DrizzleClient, "update">,
  notificationId: number,
  villageId: string,
  targetId: string,
  user: { userId: string },
) =>
  client
    .update(userData)
    .set(announcementDeliverySet(notificationId))
    // Include the declaring kage even if their village membership changes in flight.
    .where(
      or(
        inArray(userData.villageId, [villageId, targetId]),
        eq(userData.userId, user.userId),
      ),
    );

/** Build the `village` token debit for `declareEnemy`, guarded by the village's balance. */
export const updateVillageForDeclareEnemy = (
  client: Pick<DrizzleClient, "update">,
  villageId: string,
) =>
  client
    .update(village)
    .set({ tokens: sql`${village.tokens} - ${WAR_FUNDS_COST}` })
    .where(and(eq(village.id, villageId), gte(village.tokens, WAR_FUNDS_COST)));

/**
 * Build the declaring kage's prestige debit independently of announcement delivery.
 */
export const updateUserDataForDeclareEnemy2 = (
  client: Pick<DrizzleClient, "update">,
  user: { userId: string },
) =>
  client
    .update(userData)
    .set({
      villagePrestige: sql`${userData.villagePrestige} - ${KAGE_WAR_DECLARE_COST}`,
    })
    .where(eq(userData.userId, user.userId));

/** Claim a pending diplomacy request only while the same relationship can change with it. */
export const executeAcceptAllianceRequest = (
  client: Pick<DrizzleClient, "execute" | "select">,
  request: Pick<UserRequest, "id" | "type" | "senderId" | "receiverId">,
  alliance: VillageAlliance,
  receiverVillageId: string,
  status: "ALLY" | "NEUTRAL",
) =>
  client.execute(sql`
    UPDATE ${userRequest}
    INNER JOIN ${villageAlliance} ON ${villageAlliance.id} = ${alliance.id}
    SET ${userRequest.status} = 'ACCEPTED', ${villageAlliance.status} = ${status}
    WHERE ${userRequest.id} = ${request.id}
      AND ${userRequest.type} = ${request.type}
      AND ${userRequest.status} = 'PENDING'
      AND ${userRequest.senderId} = ${request.senderId}
      AND ${userRequest.receiverId} = ${request.receiverId}
      AND ${villageAlliance.villageIdA} = ${alliance.villageIdA}
      AND ${villageAlliance.villageIdB} = ${alliance.villageIdB}
      AND ${villageAlliance.status} = ${alliance.status}
      AND ${villageNotFrozenByWorldWar(client, receiverVillageId)}
  `);

/** Build the `villageAlliance` update for `upsertAllianceStatus`, setting `status`, using predicates on `id`. */
export const updateVillageAllianceForUpsertAllianceStatus = (
  client: Pick<DrizzleClient, "update">,
  status: "ALLY" | "NEUTRAL" | "ENEMY",
  alliance: { id: string },
) =>
  client
    .update(villageAlliance)
    .set({ status })
    .where(eq(villageAlliance.id, alliance.id));

/** Build the `villageAlliance` insert for `upsertAllianceStatus`. */
export const insertVillageAllianceForUpsertAllianceStatus = (
  client: Pick<DrizzleClient, "insert">,
  villageIdA: string,
  villageIdB: string,
  status: "ALLY" | "NEUTRAL" | "ENEMY",
) =>
  client
    .insert(villageAlliance)
    .values({ id: nanoid(), villageIdA, villageIdB, status });

/** Build a village lookup by ID. */
export const findVillageById = (
  client: Pick<DrizzleClient, "query">,
  villageId: string,
) => client.query.village.findFirst({ where: eq(village.id, villageId) });

/** Build the `village` listing. */
export const listVillagesWithStructures = (client: Pick<DrizzleClient, "query">) =>
  client.query.village.findMany({
    with: { structures: true },
  });

/** Build the village lookup for a map sector. */
export const findVillageBySector = (
  client: Pick<DrizzleClient, "query">,
  sector: number,
) =>
  client.query.village.findFirst({
    where: eq(village.sector, sector),
  });

/** Build deletion of sector ownership by sector number; callers decide when the sector may be released. */
export const deleteSectorByNumber = (
  client: Pick<DrizzleClient, "delete">,
  sectorNum: number,
) => client.delete(sector).where(eq(sector.sector, sectorNum));

/** Build a village token increment by village ID; reward eligibility stays in callers. */
export const incrementVillageTokens = (
  client: Pick<DrizzleClient, "update">,
  amount: number,
  villageId: string,
) =>
  client
    .update(village)
    .set({ tokens: sql`${village.tokens} + ${amount}` })
    .where(eq(village.id, villageId));

/** Relations of a full village read, shared by the id and sector lookups. */
const villageRelations = {
  notice: true,
  relationshipA: true,
  relationshipB: true,
  structures: true,
  kage: { columns: { username: true, userId: true, avatar: true } },
} as const;

/** Put a village's structures in the shared display order, so counterparts share a slot. */
const withSortedStructures = <
  T extends { structures: { route: string; name: string }[] },
>(
  row: T,
): T => ({
  ...row,
  structures: sortVillageStructures(row.structures),
});

/** Changing membership ends village offices and duty, and removes a genin's sensei. */
const villageChangeFields = (user: { rank: UserRank }) => ({
  villageDutyVillageId: null,
  villageDutyStartedAt: null,
  ...(user.rank === "GENIN" && { senseiId: null }),
  isElder: false,
});

/** Guard membership entry paths against active expulsion bans. */
const villageRejoinAllowed = (villageId: string) => sql`(
  JSON_EXTRACT(${userData.villageRejoinBans}, ${`$.${JSON.stringify(villageId)}`}) IS NULL
  OR JSON_UNQUOTE(JSON_EXTRACT(${userData.villageRejoinBans}, ${`$.${JSON.stringify(villageId)}`})) <= ${new Date().toISOString()}
)`;

/**
 * Check the village before the World War row so the trigger cannot interleave with
 * expelling the member and consuming the acting Kage's cooldown.
 */
export const kickVillageMember = (
  client: Pick<DrizzleClient, "execute">,
  actorId: string,
  targetId: string,
  villageId: string,
  now: Date,
  reason: string,
) =>
  client.execute(sql`
  UPDATE ${village} AS home
  STRAIGHT_JOIN ${userData} AS target ON home.id = target.villageId
  STRAIGHT_JOIN ${userData} AS actor ON actor.userId = home.kageId
  LEFT JOIN ${war} ON ${war.type} = 'WORLD_WAR' AND ${war.status} = 'ACTIVE'
    AND ${war.endedAt} IS NULL
  SET target.villageId = ${VILLAGE_SYNDICATE_ID},
      target.isOutlaw = true,
      target.villagePrestige = ABS(target.villagePrestige),
      target.joinedVillageAt = ${now},
      target.villagePenaltyExempt = true,
      target.villagePenaltyWaivers = 2,
      target.villageKickReason = ${reason},
      target.villageRejoinBans = JSON_SET(COALESCE(target.villageRejoinBans, JSON_OBJECT()),
        ${`$.${JSON.stringify(villageId)}`}, ${addDays(now, VILLAGE_KICK_REJOIN_DAYS).toISOString()}),
      target.villageDutyVillageId = NULL,
      target.villageDutyStartedAt = NULL,
      target.senseiId = NULL,
      actor.lastKageKickAt = ${now}
  WHERE actor.userId = ${actorId} AND target.userId = ${targetId}
    AND ${war.id} IS NULL
    AND actor.userId <> target.userId AND home.id = ${villageId} AND home.type = 'VILLAGE'
    AND actor.villageId = home.id AND actor.isOutlaw = false AND actor.isBanned = false
    AND target.isOutlaw = false AND target.isAi = false
    AND target.clanId IS NULL AND target.anbuId IS NULL
    AND target.isElder = false
    AND ${inArray(
      sql`target.rank`,
      USER_RANK_ORDER.filter((rank) =>
        hasRequiredRank(rank, VILLAGE_LEAVE_REQUIRED_RANK),
      ),
    )}
    AND (target.tutorialOn = false OR target.tutorialStep >= ${TUTORIAL_STEPS_COUNT})
    AND target.status NOT IN ('BATTLE', 'QUEUED')
    AND (actor.lastKageKickAt IS NULL OR actor.lastKageKickAt <= ${addDays(now, -KAGE_KICK_COOLDOWN_DAYS)})
`);

/** Record the required expulsion reason for staff review. */
export const insertVillageKickLog = (
  client: Pick<DrizzleClient, "insert">,
  actorId: string,
  targetId: string,
  reason: string,
  villageId: string,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: actorId,
    tableName: "user",
    changes: [`Expelled from village ${villageId}: ${reason}`],
    relatedId: targetId,
    relatedMsg: "Village expulsion",
    relatedImage: IMG_AVATAR_DEFAULT,
  });
