/**
 * Database statements for N-sided Free-For-All World Wars.
 * Authorization, orchestration and transaction scopes stay in callers.
 */
import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  IMG_AVATAR_DEFAULT,
  OBJECTIVE_WAR_DEFAULTS,
  VILLAGE_SYNDICATE_ID,
  WAR_CAMP_SCORE_PER_WIN,
  WAR_ESPIONAGE_TARGET,
  WAR_VICTORY_STRUCTURE_BOOST_LEVELS,
  WAR_WINNING_BOOST_REGEN_PERC,
  WAR_WINNING_BOOST_TRAINING_PERC,
} from "@/drizzle/constants";
import {
  actionLog,
  gameSetting,
  mpvpBattleQueue,
  mpvpBattleUser,
  userData,
  userRequest,
  village,
  villageElderVote,
  villageStructure,
  war,
  warActionReceipt,
  warAlly,
  warCamp,
  warCampScore,
  warCypherHunt,
  warCypherHuntParticipant,
  warMercenary,
  warObjective,
  warParticipant,
} from "@/drizzle/schema";

import { insertValuesWhere } from "@/queries/concurrency";
import type { DrizzleClient } from "@/server/db";
import {
  defaultWorldWarRules,
  type WarObjectiveState,
  type WarRules,
  type WarSettlement,
  type WorldWarRules,
} from "@/validators/war";

/** List saved `WORLD_WAR_*` GameSetting overrides. */
export const listGameSettingForFetchWorldWarRules = (
  client: Pick<DrizzleClient, "query">,
) =>
  client.query.gameSetting.findMany({
    where: inArray(gameSetting.name, [
      ...Object.keys(defaultWorldWarRules).map((key) => `WORLD_WAR_${key}`),
      "OBJECTIVE_WAR_objectiveDamage",
    ]),
  });

/** Leave inherited damage unset and existing overrides intact unless the value changes. */
export const insertGameSettingForSetWorldWarRules = (
  client: Pick<DrizzleClient, "insert">,
  input: WorldWarRules,
  current: WorldWarRules,
) =>
  client
    .insert(gameSetting)
    .values(
      Object.entries(input)
        .filter(
          ([key, value]) =>
            key !== "objectiveDamage" || value !== current.objectiveDamage,
        )
        .map(([key, value]) => ({
          id: `WORLD_WAR_${key}`,
          name: `WORLD_WAR_${key}`,
          value,
          time: new Date(),
        })),
    )
    .onDuplicateKeyUpdate({
      set: { value: sql`VALUES(value)`, time: sql`VALUES(time)` },
    });

/** Match a World War that is active and has no end time. */
export const activeWorldWarWhere = () =>
  and(eq(war.type, "WORLD_WAR"), eq(war.status, "ACTIVE"), isNull(war.endedAt));

/** Match isLivingWorldWarParticipant even before a zero-health elimination is recorded. */
export const livingWorldWarParticipantWhere = () =>
  and(isNull(warParticipant.eliminatedAt), gt(warParticipant.warHealth, 0));

/** Find any currently active World War (lightweight guard check). */
export const findActiveWorldWar = (client: Pick<DrizzleClient, "query">) =>
  client.query.war.findFirst({
    where: activeWorldWarWhere(),
    columns: { id: true, status: true, startedAt: true },
  });

/**
 * The World War trigger locks all villages before inserting the war. Hold a shared
 * village lock from the check through the membership or diplomacy write.
 */
export const villageNotFrozenByWorldWar = (
  client: Pick<DrizzleClient, "select">,
  villageId: string | typeof userData.villageId,
) =>
  exists(
    client
      .select({ id: village.id })
      .from(village)
      .leftJoin(war, activeWorldWarWhere())
      .where(and(eq(village.id, villageId), isNull(war.id)))
      .for("share"),
  );

/** Send a diplomacy or faction request only while the village is outside a World War. */
export const insertRequestOutsideWorldWar = (
  client: Pick<DrizzleClient, "execute" | "select">,
  senderId: string,
  receiverId: string,
  type: "ALLIANCE" | "SURRENDER" | "CLAN",
  villageId: string,
) =>
  insertValuesWhere(
    client,
    userRequest,
    { id: nanoid(), senderId, receiverId, status: "PENDING", type, value: null },
    villageNotFrozenByWorldWar(client, villageId),
  );

/** Serialize a protected membership or diplomacy write with the World War trigger. */
export const lockVillageForWorldWarFreeze = (
  client: Pick<DrizzleClient, "select">,
  villageId: string,
) =>
  client
    .select({ id: village.id })
    .from(village)
    .where(eq(village.id, villageId))
    .for("update");

/** Preview and trigger use the same eligibility fields and reserve every home sector. */
export const listVillagesForWorldWar = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      id: village.id,
      name: village.name,
      type: village.type,
      sector: village.sector,
      allianceSystem: village.allianceSystem,
      pvpDisabled: village.pvpDisabled,
    })
    .from(village)
    .orderBy(asc(village.id));

/** Lock all villages in sorted ID order inside a World War trigger transaction. */
export const selectAllVillagesForUpdate = (client: Pick<DrizzleClient, "select">) =>
  listVillagesForWorldWar(client).for("update");

/** List all claimed sectors so temporary World War shrines avoid normal owned sectors. */
export const listAllSectorsForWorldWar = (client: Pick<DrizzleClient, "query">) =>
  client.query.sector.findMany({
    columns: { sector: true },
  });

/** Preview cancellations or lock the same active wars while starting a World War. */
export const listActiveWarsForWorldWarCancellation = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({
      id: war.id,
      type: war.type,
      attackerVillageId: war.attackerVillageId,
      defenderVillageId: war.defenderVillageId,
    })
    .from(war)
    .where(eq(war.status, "ACTIVE"));

/** Wait for pending mission admissions before starting the cancellation snapshot. */
export const lockActiveWarsForWorldWarCancellation = (
  client: Pick<DrizzleClient, "select">,
) => listActiveWarsForWorldWarCancellation(client).for("update");

/** Mark all superseded active wars CANCELLED without settlement payouts or penalties. */
export const cancelWarsForWorldWar = (
  client: Pick<DrizzleClient, "update">,
  warIds: string[],
  now: Date,
) =>
  client
    .update(war)
    .set({ status: "CANCELLED", endedAt: now, settlementPending: false })
    .where(and(inArray(war.id, warIds), eq(war.status, "ACTIVE")));

/** Close all unended war allies for cancelled wars. */
export const closeWarAlliesForCancelledWars = (
  client: Pick<DrizzleClient, "update">,
  warIds: string[],
  now: Date,
) =>
  client
    .update(warAlly)
    .set({ endedAt: now })
    .where(and(inArray(warAlly.warId, warIds), isNull(warAlly.endedAt)));

/** Close all unended war mercenaries for cancelled wars. */
export const closeWarMercenariesForCancelledWars = (
  client: Pick<DrizzleClient, "update">,
  warIds: string[],
  now: Date,
) =>
  client
    .update(warMercenary)
    .set({ endedAt: now })
    .where(and(inArray(warMercenary.warId, warIds), isNull(warMercenary.endedAt)));

/** Mark unresolved War Camps closed for cancelled wars. */
export const resolveWarCampsForCancelledWars = (
  client: Pick<DrizzleClient, "update">,
  warIds: string[],
  now: Date,
) =>
  client
    .update(warCamp)
    .set({ resolvedAt: now })
    .where(and(inArray(warCamp.warId, warIds), isNull(warCamp.resolvedAt)));

/** Mark unresolved Cypher Hunts closed for cancelled wars. */
export const resolveWarCypherHuntsForCancelledWars = (
  client: Pick<DrizzleClient, "update">,
  warIds: string[],
  now: Date,
) =>
  client
    .update(warCypherHunt)
    .set({ resolvedAt: now })
    .where(and(inArray(warCypherHunt.warId, warIds), isNull(warCypherHunt.resolvedAt)));

/** Cancel all pending WAR_ALLY and ALLIANCE requests when a World War starts. */
export const cancelPendingAllianceAndWarAllyRequests = (
  client: Pick<DrizzleClient, "update">,
) =>
  client
    .update(userRequest)
    .set({ status: "CANCELLED" })
    .where(
      and(
        eq(userRequest.status, "PENDING"),
        inArray(userRequest.type, ["WAR_ALLY", "ALLIANCE"]),
      ),
    );

/** Reject pending WAR_DECLARATION elder votes superseded by a World War. */
export const rejectPendingWarDeclarationVotes = (
  client: Pick<DrizzleClient, "update">,
  now: Date,
) =>
  client
    .update(villageElderVote)
    .set({ status: "REJECTED", endsAt: now })
    .where(
      and(
        eq(villageElderVote.type, "WAR_DECLARATION"),
        eq(villageElderVote.status, "PENDING"),
      ),
    );

/** Insert the parent World War row with frozen WorldWarRules snapshot. */
export const insertWorldWarRow = (
  client: Pick<DrizzleClient, "insert">,
  params: {
    warId: string;
    rules: WarRules;
    startedAt: Date;
    lastResetAt: Date;
  },
) =>
  client.insert(war).values({
    id: params.warId,
    attackerVillageId: "",
    defenderVillageId: "",
    winnerVillageId: null,
    startedAt: params.startedAt,
    combatStartedAt: params.startedAt,
    lastTokenReductionAt: params.lastResetAt,
    status: "ACTIVE",
    type: "WORLD_WAR",
    rules: params.rules,
    objectiveState: null,
    targetStructureRoute: "/townhall",
    attackerWarHealth: params.rules.townhallHp,
    defenderWarHealth: params.rules.townhallHp,
    attackerWarHealthMax: params.rules.townhallHp,
    defenderWarHealthMax: params.rules.townhallHp,
    attackerShrineHp: 0,
    attackerShrineMaxHp: 0,
    attackerShrineStatus: "ACTIVE",
    defenderShrineHp: 0,
    defenderShrineMaxHp: 0,
    defenderShrineStatus: "ACTIVE",
  });

/** Bulk insert all participating villages, factions and Syndicate for a World War. */
export const insertWarParticipants = (
  client: Pick<DrizzleClient, "insert">,
  warId: string,
  villageIds: string[],
  townhallHp: number,
) =>
  client.insert(warParticipant).values(
    villageIds.map((villageId) => ({
      id: nanoid(),
      warId,
      villageId,
      warHealth: townhallHp,
      warHealthMax: townhallHp,
      espionage: 0,
    })),
  );

/** Bulk insert temporary shrine objectives for a World War. */
export const insertWarObjectives = (
  client: Pick<DrizzleClient, "insert">,
  warId: string,
  objectives: WarObjectiveState[],
) =>
  objectives.length === 0
    ? Promise.resolve()
    : client.insert(warObjective).values(
        objectives.map((o) => ({
          warId,
          sector: o.sector,
          villageId: o.villageId,
          hp: o.hp,
          maxHp: o.maxHp,
          isReserve: o.isReserve,
          isTemporary: Boolean(o.isTemporary),
          destroyed: o.destroyed,
        })),
      );

/** List unclaimed lobbies for cancellation, settlement or one eliminated side. */
export const listUnclaimedQueuesForWarCleanup = (
  client: Pick<DrizzleClient, "select">,
  params: {
    warIds: string[];
    villageIds: string[];
    cypherVillageId?: string;
    cleanupCutoff?: Date;
  },
) =>
  client
    .select({ id: mpvpBattleQueue.id })
    .from(mpvpBattleQueue)
    .where(
      and(
        isNull(mpvpBattleQueue.battleId),
        or(
          and(
            eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
            inArray(
              mpvpBattleQueue.attackerEntityId,
              listCypherHuntIdsByWarIds(client, params.warIds),
            ),
            params.cypherVillageId !== undefined
              ? eq(mpvpBattleQueue.defenderEntityId, params.cypherVillageId)
              : undefined,
          ),
          and(
            eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
            params.cleanupCutoff
              ? lte(mpvpBattleQueue.createdAt, params.cleanupCutoff)
              : undefined,
            or(
              inArray(mpvpBattleQueue.attackerEntityId, params.villageIds),
              inArray(mpvpBattleQueue.defenderEntityId, params.villageIds),
              // A shrine's challenger can be joined by attackers from other villages.
              exists(
                client
                  .select({ id: mpvpBattleUser.id })
                  .from(mpvpBattleUser)
                  .innerJoin(userData, eq(userData.userId, mpvpBattleUser.userId))
                  .where(
                    and(
                      eq(mpvpBattleUser.clanBattleId, mpvpBattleQueue.id),
                      inArray(userData.villageId, params.villageIds),
                    ),
                  ),
              ),
            ),
          ),
        ),
      ),
    );

/** Include resolved hunts so a retry can release any remaining lobbies. */
export const listCypherHuntIdsByWarIds = (
  client: Pick<DrizzleClient, "select">,
  warIds: string[],
) =>
  client
    .select({ id: warCypherHunt.id })
    .from(warCypherHunt)
    .where(inArray(warCypherHunt.warId, warIds));

/** Restrict each cleanup write to the same unclaimed queues, even on delayed delivery. */
export const worldWarQueueMatch = (queueIds: string[], cutoff?: Date) =>
  and(
    inArray(mpvpBattleQueue.id, queueIds),
    isNull(mpvpBattleQueue.battleId),
    cutoff
      ? or(
          eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
          lte(mpvpBattleQueue.createdAt, cutoff),
        )
      : undefined,
  );

/** Insert an ActionLog audit entry when an admin/owner triggers or ends a World War. */
export const insertActionLogForWorldWar = (
  client: Pick<DrizzleClient, "insert">,
  userId: string,
  warId: string,
  message: string,
  changes: string[],
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId,
    tableName: "war",
    changes,
    relatedId: warId,
    relatedMsg: message,
    relatedImage: IMG_AVATAR_DEFAULT,
  });

// =============================================
// World War Admin End Cleanup
// =============================================

/** Remove the cancelled World War's standings without touching historical contributions. */
export const deleteWarParticipantsByWarId = (
  client: Pick<DrizzleClient, "delete">,
  warId: string,
) => client.delete(warParticipant).where(eq(warParticipant.warId, warId));

/** Discard temporary World War shrines while preserving permanent sector shrines. */
export const deleteWarObjectivesByWarId = (
  client: Pick<DrizzleClient, "delete">,
  warId: string,
) => client.delete(warObjective).where(eq(warObjective.warId, warId));

/** Remove all camps for this war, including camps without scores. */
export const deleteWarCampsByWarId = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
) =>
  client.execute(sql`
    DELETE ${warCamp}, ${warCampScore} FROM ${warCamp}
    LEFT JOIN ${warCampScore} ON ${eq(warCampScore.campId, warCamp.id)}
    WHERE ${eq(warCamp.warId, warId)}
  `);

/** Remove all hunts for this war, including hunts without participants. */
export const deleteWarCypherHuntsByWarId = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
) =>
  client.execute(sql`
    DELETE ${warCypherHunt}, ${warCypherHuntParticipant} FROM ${warCypherHunt}
    LEFT JOIN ${warCypherHuntParticipant} ON ${eq(warCypherHuntParticipant.huntId, warCypherHunt.id)}
    WHERE ${eq(warCypherHunt.warId, warId)}
  `);

// =============================================
// World War Combat, Shrine, Camp & Cypher Actions
// =============================================

/** After locking the war, check the actor and lock affected participants in village ID order. */
export const selectWarParticipantsForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  villageIds: string[],
  action: { userId: string; sideVillageId: string },
) =>
  client
    .select({
      villageId: warParticipant.villageId,
      warHealth: warParticipant.warHealth,
      warHealthMax: warParticipant.warHealthMax,
      espionage: warParticipant.espionage,
      eliminatedAt: warParticipant.eliminatedAt,
    })
    .from(warParticipant)
    .where(
      and(
        eq(warParticipant.warId, warId),
        inArray(warParticipant.villageId, [...new Set(villageIds)].sort()),
        exists(findEligibleWorldWarActor(client, action.userId, action.sideVillageId)),
      ),
    )
    .orderBy(asc(warParticipant.villageId))
    .for("update");

/** A shrine's owner can disband between the battle snapshot and settlement. */
export const selectWarObjectiveForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  sectorNum: number,
) =>
  client
    .select()
    .from(warObjective)
    .where(
      and(
        eq(warObjective.warId, warId),
        eq(warObjective.sector, sectorNum),
        exists(
          client
            .select({ id: village.id })
            .from(village)
            .where(eq(village.id, warObjective.villageId)),
        ),
      ),
    )
    .for("update");

/** Hold the active war open while locking the rows affected by a strategic action. */
export const lockActiveWorldWar = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  strength: "share" | "update",
) =>
  client
    .select({
      id: war.id,
      status: war.status,
      endedAt: war.endedAt,
      combatStartedAt: war.combatStartedAt,
      lastTokenReductionAt: war.lastTokenReductionAt,
      rules: war.rules,
    })
    .from(war)
    .where(and(eq(war.id, warId), activeWorldWarWhere()))
    .for(strength);

/** Verify the acting player is a live, unbanned human member of the acting settlement. */
const findEligibleWorldWarActor = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
  sideVillageId: string,
) =>
  client
    .select({ userId: userData.userId })
    .from(userData)
    .where(
      and(
        eq(userData.userId, userId),
        eq(userData.villageId, sideVillageId),
        eq(userData.isAi, false),
        eq(userData.isBanned, false),
      ),
    )
    .limit(1);

/** A shared lock blocks resolution while villages update their scores independently. */
export const lockOpenWarCamp = (
  client: Pick<DrizzleClient, "select">,
  campId: string,
  warId: string,
) =>
  client
    .select({ id: warCamp.id })
    .from(warCamp)
    .where(
      and(
        eq(warCamp.id, campId),
        eq(warCamp.warId, warId),
        isNull(warCamp.resolvedAt),
        sql`${warCamp.startsAt} <= SYSDATE(3) AND ${warCamp.endsAt} > SYSDATE(3)`,
      ),
    )
    .for("share");

const scorePath = (day: string) => `$."${day}"`;

/** Read one settlement's score for a UTC date without loading its history. */
export const worldWarDayKills = (day: string) =>
  sql<number>`COALESCE(CAST(JSON_EXTRACT(${warParticipant.killsByDay}, ${scorePath(day)}) AS UNSIGNED), 0)`;

/** Apply recovery, espionage and UTC kill counts to the locked acting settlement. */
export const updateActingWorldWarParticipant = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  villageId: string,
  recovery: number,
  espionage: number,
  killsByDay: Record<string, number> = {},
) => {
  const increments = Object.entries(killsByDay).map(
    ([day, count]) => sql`${scorePath(day)}, ${worldWarDayKills(day)} + ${count}`,
  );
  return client
    .update(warParticipant)
    .set({
      killsByDay: increments.length
        ? sql`JSON_SET(${warParticipant.killsByDay}, ${sql.join(increments, sql`, `)})`
        : undefined,
      ...(recovery > 0
        ? {
            warHealth: sql`LEAST(${warParticipant.warHealth} + ${recovery}, ${warParticipant.warHealthMax})`,
          }
        : {}),
      ...(espionage > 0
        ? {
            espionage: sql`LEAST(${WAR_ESPIONAGE_TARGET}, ${warParticipant.espionage} + ${espionage})`,
          }
        : {}),
    })
    .where(
      and(eq(warParticipant.warId, warId), eq(warParticipant.villageId, villageId)),
    );
};

/** Deduct shrine HP on a World War objective and mark destroyed when HP reaches 0. */
export const updateWorldWarObjectiveHp = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  sectorNum: number,
  shrineDamage: number,
  destroyed: boolean,
) =>
  client
    .update(warObjective)
    .set({
      hp: sql`GREATEST(${warObjective.hp} - ${shrineDamage}, 0)`,
      ...(destroyed ? { destroyed: true } : {}),
    })
    .where(and(eq(warObjective.warId, warId), eq(warObjective.sector, sectorNum)));

/** Increment a settlement's score in a World War camp. */
export const upsertWarCampScore = (
  client: Pick<DrizzleClient, "insert">,
  campId: string,
  villageId: string,
) =>
  client
    .insert(warCampScore)
    .values({ campId, villageId, score: WAR_CAMP_SCORE_PER_WIN })
    .onDuplicateKeyUpdate({
      set: { score: sql`${warCampScore.score} + ${WAR_CAMP_SCORE_PER_WIN}` },
    });

/** Check the unresolved hunt window against the database clock, including after lock waits. */
export const activeCypherHuntSql = () =>
  sql`${warCypherHunt.resolvedAt} IS NULL AND ${warCypherHunt.startsAt} <= SYSDATE(3) AND ${warCypherHunt.endsAt} > SYSDATE(3)`;

/** Cap progress and gate decryption at the same target from the war's rules. */
export const cypherHuntTargetSql = () =>
  sql`COALESCE(CAST(JSON_EXTRACT(${war.rules}, '$.cypherHuntTarget') AS UNSIGNED), ${OBJECTIVE_WAR_DEFAULTS.cypherHuntTarget})`;

/**
 * Advance a World War settlement's Cypher Hunt encryption progress on PvP kill.
 * Auto-decrypts Syndicate immediately when encryption reaches the target.
 */
export const advanceWorldWarCypherProgress = (
  client: Pick<DrizzleClient, "execute">,
  huntId: string,
  warId: string,
  villageId: string,
  points: number,
  cypherTarget: number,
) => {
  const autoDecrypt = villageId === VILLAGE_SYNDICATE_ID;
  return client.execute(sql`
    UPDATE ${warCypherHuntParticipant}
    INNER JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${warCypherHuntParticipant.huntId}
    SET ${warCypherHuntParticipant.progress} = LEAST(${cypherTarget}, ${warCypherHuntParticipant.progress} + ${points})
        ${
          autoDecrypt
            ? sql`, ${warCypherHuntParticipant.decryptedAt} = CASE WHEN ${warCypherHuntParticipant.progress} >= ${cypherTarget} THEN COALESCE(${warCypherHuntParticipant.decryptedAt}, SYSDATE(3)) ELSE ${warCypherHuntParticipant.decryptedAt} END`
            : sql``
        }
    WHERE ${warCypherHuntParticipant.huntId} = ${huntId}
      AND ${warCypherHuntParticipant.villageId} = ${villageId}
      AND ${warCypherHunt.warId} = ${warId}
      AND ${activeCypherHuntSql()}
      AND ${warCypherHuntParticipant.decryptedAt} IS NULL
  `);
};

/** Heal the victim settlement's unveiled Cypher Boss HP on a World War PvP kill. */
export const healWorldWarCypherEnemyBoss = (
  client: Pick<DrizzleClient, "execute">,
  huntId: string,
  warId: string,
  victimVillageId: string,
  healPercent: number,
) =>
  client.execute(sql`
    UPDATE ${warCypherHuntParticipant}
    INNER JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${warCypherHuntParticipant.huntId}
    SET ${warCypherHuntParticipant.bossCurrentHealth} = LEAST(
          ${warCypherHuntParticipant.bossMaxHealth},
          ${warCypherHuntParticipant.bossCurrentHealth} + CEIL(${warCypherHuntParticipant.bossMaxHealth} * ${healPercent} / 100)
        )
    WHERE ${warCypherHuntParticipant.huntId} = ${huntId}
      AND ${warCypherHuntParticipant.villageId} = ${victimVillageId}
      AND ${warCypherHunt.warId} = ${warId}
      AND ${activeCypherHuntSql()}
      AND ${warCypherHuntParticipant.decryptedAt} IS NOT NULL
      AND ${warCypherHuntParticipant.bossCurrentHealth} > 0
  `);

/** Atomically claim resolution of an expired World War camp. */
export const claimWorldWarCampResolution = (
  client: Pick<DrizzleClient, "update">,
  campId: string,
) =>
  client
    .update(warCamp)
    .set({ resolvedAt: sql`SYSDATE(3)` })
    .where(
      and(
        eq(warCamp.id, campId),
        isNull(warCamp.resolvedAt),
        sql`${warCamp.endsAt} <= SYSDATE(3)`,
      ),
    );

/** Deduct townhall HP from every living World War participant except the winning settlement. */
export const damageWorldWarParticipantsExcept = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  winnerVillageId: string,
  damage: number,
) =>
  client
    .update(warParticipant)
    .set({
      warHealth: sql`GREATEST(${warParticipant.warHealth} - ${damage}, 0)`,
    })
    .where(
      and(
        eq(warParticipant.warId, warId),
        ne(warParticipant.villageId, winnerVillageId),
        livingWorldWarParticipantWhere(),
      ),
    );

/** Bulk insert per-participant Cypher Hunt rows for a newly created World War hunt. */
export const insertWorldWarCypherHuntParticipants = (
  client: Pick<DrizzleClient, "insert">,
  rows: {
    huntId: string;
    villageId: string;
    sector: number;
    bossId: string;
    bossMaxHealth: number;
  }[],
) =>
  rows.length === 0
    ? Promise.resolve()
    : client.insert(warCypherHuntParticipant).values(
        rows.map((r) => ({
          huntId: r.huntId,
          villageId: r.villageId,
          sector: r.sector,
          bossId: r.bossId,
          bossMaxHealth: r.bossMaxHealth,
          bossCurrentHealth: r.bossMaxHealth,
          progress: 0,
        })),
      );

/** Atomically unveil a World War participant's Cypher Boss once encryption hits target. */
export const executeDecryptWorldWarCypherHunt = (
  client: Pick<DrizzleClient, "execute">,
  huntId: string,
  warId: string,
  villageId: string,
) =>
  client.execute(sql`
    UPDATE ${warCypherHuntParticipant}
    INNER JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${warCypherHuntParticipant.huntId}
    INNER JOIN ${war} ON ${war.id} = ${warCypherHunt.warId}
    INNER JOIN ${warParticipant} ON ${warParticipant.warId} = ${war.id} AND ${warParticipant.villageId} = ${warCypherHuntParticipant.villageId}
    SET ${warCypherHuntParticipant.decryptedAt} = SYSDATE(3)
    WHERE ${warCypherHuntParticipant.huntId} = ${huntId}
      AND ${warCypherHuntParticipant.villageId} = ${villageId}
      AND ${war.id} = ${warId}
      AND ${war.status} = 'ACTIVE' AND ${war.endedAt} IS NULL
      AND ${livingWorldWarParticipantWhere()}
      AND ${activeCypherHuntSql()}
      AND ${warCypherHuntParticipant.progress} >= ${cypherHuntTargetSql()}
      AND ${warCypherHuntParticipant.decryptedAt} IS NULL
  `);

/** Lock the World War Cypher Hunt + participant row for applying persistent boss damage. */
export const selectWorldWarCypherBossForUpdate = (
  client: Pick<DrizzleClient, "select">,
  huntId: string,
  warId: string,
  sideVillageId: string,
) =>
  client
    .select({
      huntResolvedAt: warCypherHunt.resolvedAt,
      huntStartsAt: warCypherHunt.startsAt,
      huntEndsAt: warCypherHunt.endsAt,
      bossCurrentHealth: warCypherHuntParticipant.bossCurrentHealth,
      decryptedAt: warCypherHuntParticipant.decryptedAt,
      rules: war.rules,
      ownWarHealth: warParticipant.warHealth,
      ownWarHealthMax: warParticipant.warHealthMax,
      ownEliminatedAt: warParticipant.eliminatedAt,
    })
    .from(warCypherHuntParticipant)
    .innerJoin(
      warCypherHunt,
      and(
        eq(warCypherHunt.id, warCypherHuntParticipant.huntId),
        eq(warCypherHunt.warId, warId),
      ),
    )
    .innerJoin(war, eq(war.id, warCypherHunt.warId))
    .innerJoin(
      warParticipant,
      and(
        eq(warParticipant.warId, war.id),
        eq(warParticipant.villageId, warCypherHuntParticipant.villageId),
      ),
    )
    .where(
      and(
        eq(warCypherHuntParticipant.huntId, huntId),
        eq(warCypherHuntParticipant.villageId, sideVillageId),
        eq(war.status, "ACTIVE"),
        isNull(war.endedAt),
      ),
    )
    .for("update");

/** Deduct damage from a World War participant's Cypher Boss HP. */
export const deductWorldWarCypherBossHp = (
  client: Pick<DrizzleClient, "update">,
  huntId: string,
  sideVillageId: string,
  totalDamage: number,
) =>
  client
    .update(warCypherHuntParticipant)
    .set({
      bossCurrentHealth: sql`GREATEST(${warCypherHuntParticipant.bossCurrentHealth} - ${totalDamage}, 0)`,
    })
    .where(
      and(
        eq(warCypherHuntParticipant.huntId, huntId),
        eq(warCypherHuntParticipant.villageId, sideVillageId),
      ),
    );

/** Mark a World War Cypher Hunt won by `winnerVillageId`. */
export const resolveWorldWarCypherHuntWinner = (
  client: Pick<DrizzleClient, "update">,
  huntId: string,
  winnerVillageId: string,
) =>
  client
    .update(warCypherHunt)
    .set({ winnerVillageId, resolvedAt: sql`SYSDATE(3)` })
    .where(and(eq(warCypherHunt.id, huntId), isNull(warCypherHunt.resolvedAt)));

// =============================================
// Daily Reset Drain & Kill Quota
// =============================================

/** A late raid cannot advance the reset past a camp scheduled after the hunt closed. */
export const insertWorldWarResetForActiveHunt = (
  client: Pick<DrizzleClient, "execute">,
  receiptId: string,
  warId: string,
  huntId: string,
) =>
  client.execute(sql`
    INSERT IGNORE INTO ${warActionReceipt} (id, warId)
    SELECT ${receiptId}, ${warCypherHunt.warId} FROM ${warCypherHunt}
    WHERE ${warCypherHunt.id} = ${huntId} AND ${warCypherHunt.warId} = ${warId}
      AND ${activeCypherHuntSql()}
  `);

/** The camp claim excludes score writers. A scalar lookup keeps FOR UPDATE off missing score keys. */
const participantCampScore = (client: Pick<DrizzleClient, "select">, campId: string) =>
  client
    .select({ score: warCampScore.score })
    .from(warCampScore)
    .where(
      and(
        eq(warCampScore.campId, campId),
        eq(warCampScore.villageId, warParticipant.villageId),
      ),
    );

/** Lock living settlements in village ID order, including unscored damage targets. */
export const selectAllLivingWarParticipantsForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  { includeDailyKills, campId }: { includeDailyKills?: boolean; campId?: string } = {},
) =>
  client
    .select({
      villageId: warParticipant.villageId,
      warHealth: warParticipant.warHealth,
      ...(includeDailyKills ? { killsByDay: warParticipant.killsByDay } : {}),
      ...(campId
        ? { score: sql<number | null>`(${participantCampScore(client, campId)})` }
        : {}),
    })
    .from(warParticipant)
    .where(and(eq(warParticipant.warId, warId), livingWorldWarParticipantWhere()))
    .orderBy(asc(warParticipant.villageId))
    .for("update");

/** Apply health values calculated from locked participants in one update. */
export const updateWorldWarParticipantsHealthBatch = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  updates: { villageId: string; newHealth: number }[],
) => {
  if (updates.length === 0) return Promise.resolve();
  const cases = sql.join(
    updates.map(
      (u) => sql`WHEN ${warParticipant.villageId} = ${u.villageId} THEN ${u.newHealth}`,
    ),
    sql` `,
  );
  return client.execute(sql`
    UPDATE ${warParticipant}
    SET ${warParticipant.warHealth} = CASE ${cases} ELSE ${warParticipant.warHealth} END
    WHERE ${warParticipant.warId} = ${warId}
      AND ${inArray(
        warParticipant.villageId,
        updates.map((u) => u.villageId),
      )}
  `);
};

/** Advance War.lastTokenReductionAt guarded by its previous timestamp. */
export const advanceWorldWarResetTimestamp = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  previousResetAt: Date,
  nextResetAt: Date,
  winnerVillageId: string | null,
) =>
  client
    .update(war)
    .set({ lastTokenReductionAt: nextResetAt, winnerVillageId })
    .where(
      and(
        eq(war.id, warId),
        isNull(war.endedAt),
        eq(war.lastTokenReductionAt, previousResetAt),
      ),
    );

// =============================================
// Elimination & Victory Settlement
// =============================================

/** Idempotently claim elimination and penalty delivery for a defeated or disbanded participant. */
export const claimWorldWarParticipantElimination = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  villageId: string,
  at: Date,
  placement: number,
) =>
  client
    .update(warParticipant)
    .set({
      warHealth: 0,
      eliminatedAt: sql`COALESCE(${warParticipant.eliminatedAt}, ${at})`,
      penaltyAppliedAt: at,
      placement,
    })
    .where(
      and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, villageId),
        isNull(warParticipant.penaltyAppliedAt),
      ),
    );

/** Apply the upgrade-proof temporary structure level cap (default Level 1) to an eliminated settlement. */
export const applyWorldWarDefeatStructureCap = (
  client: Pick<DrizzleClient, "execute">,
  villageId: string,
  levelCap: number,
  at: Date,
  penaltyEnd: Date,
) =>
  client.execute(sql`
    UPDATE ${villageStructure}
    INNER JOIN ${village} ON ${village.id} = ${villageStructure.villageId}
    SET ${villageStructure.temporaryLevelBonus} = 0,
        ${villageStructure.temporaryLevelCap} = ${levelCap},
        ${villageStructure.temporaryLevelBonusExpiresAt} = ${penaltyEnd}
    WHERE ${villageStructure.villageId} = ${villageId}
      AND (${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${at})
  `);

/** Apply regular objective-war defeat exhaustion cooldown to an eliminated settlement. */
export const applyWorldWarDefeatCooldown = (
  client: Pick<DrizzleClient, "update">,
  villageId: string,
  at: Date,
  cooldownEnd: Date,
) =>
  client
    .update(village)
    .set({
      warExhaustionEndedAt: sql`GREATEST(COALESCE(${village.warExhaustionEndedAt}, ${cooldownEnd}), ${cooldownEnd})`,
      lastWarEndedAt: sql`GREATEST(COALESCE(${village.lastWarEndedAt}, ${at}), ${at})`,
    })
    .where(eq(village.id, villageId));

/** A mission can outlast the participation timer and still needs clearing on elimination. */
export const clearEliminatedParticipantUserState = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  villageId: string,
) => {
  const onWar = sql`JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.warId')) = ${warId}`;
  return client
    .update(userData)
    .set({
      warMission: sql`CASE WHEN ${onWar} THEN NULL ELSE ${userData.warMission} END`,
      warParticipantUntil: new Date(0),
    })
    .where(
      and(
        eq(userData.villageId, villageId),
        or(gt(userData.warParticipantUntil, sql`NOW(3)`), onWar),
      ),
    );
};

/**
 * Atomically close the World War, mark winner placement, pay scaled victory tokens,
 * and set the winner's cooldown in one guarded multi-table UPDATE.
 */
export const claimWorldWarSettlement = (
  client: Pick<DrizzleClient, "execute">,
  params: {
    warId: string;
    status: "COMPLETED" | "DRAW";
    winnerVillageId: string | null;
    winnerTokens: number;
    winnerCooldown: Date;
    endedAt: Date;
    settlement: WarSettlement;
  },
) =>
  params.winnerVillageId
    ? client.execute(sql`
        UPDATE ${war}
        INNER JOIN ${village} ON ${village.id} = ${params.winnerVillageId}
        INNER JOIN ${warParticipant} ON ${warParticipant.warId} = ${war.id} AND ${warParticipant.villageId} = ${params.winnerVillageId}
        SET ${war.status} = ${params.status},
            ${war.winnerVillageId} = ${params.winnerVillageId},
            ${war.endedAt} = ${params.endedAt},
            ${war.settlement} = JSON_SET(${JSON.stringify(params.settlement)}, '$.cleanupCutoff', CAST(UNIX_TIMESTAMP(SYSDATE(3)) * 1000 AS UNSIGNED)),
            ${war.settlementPending} = TRUE,
            ${village.tokens} = ${village.tokens} + ${params.winnerTokens},
            ${village.warExhaustionEndedAt} = GREATEST(COALESCE(${village.warExhaustionEndedAt}, ${params.winnerCooldown}), ${params.winnerCooldown}),
            ${village.lastWarEndedAt} = GREATEST(COALESCE(${village.lastWarEndedAt}, ${params.endedAt}), ${params.endedAt}),
            ${warParticipant.placement} = 1
        WHERE ${war.id} = ${params.warId}
          AND ${war.status} = 'ACTIVE'
          AND ${war.endedAt} IS NULL
      `)
    : client.execute(sql`
        UPDATE ${war}
        SET ${war.status} = ${params.status},
            ${war.winnerVillageId} = NULL,
            ${war.endedAt} = ${params.endedAt},
            ${war.settlement} = JSON_SET(${JSON.stringify(params.settlement)}, '$.cleanupCutoff', CAST(UNIX_TIMESTAMP(SYSDATE(3)) * 1000 AS UNSIGNED)),
            ${war.settlementPending} = TRUE
        WHERE ${war.id} = ${params.warId}
          AND ${war.status} = 'ACTIVE'
          AND ${war.endedAt} IS NULL
      `);

type WarSettlementStep =
  | "boostsDelivered"
  | "structuresDelivered"
  | "warehouseDelivered"
  | "notified";

/** Limit a delivery to an explicitly pending step of the claimed war. */
export const pendingWarStep = (warId: string, key: WarSettlementStep) => sql`
  ${war.id} = ${warId} AND ${war.settlementPending} = TRUE
  AND JSON_UNQUOTE(JSON_EXTRACT(${war.settlement}, ${`$.${key}`})) = 'false'`;

/** Mark one settlement delivery step in the same statement that publishes its effects. */
export const stepReceipt = (key: WarSettlementStep) =>
  sql`JSON_SET(${war.settlement}, ${`$.${key}`}, CAST('true' AS JSON))`;

/** Apply the World War victory multiplier to the winner's regeneration and training boosts. */
export const deliverWorldWarVictoryBoosts = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  boostNames: string[],
  trainBoostNames: string[],
  rewardMultiplier: number,
  boostEnd: Date,
) => {
  const trainVal = WAR_WINNING_BOOST_TRAINING_PERC * rewardMultiplier;
  const regenVal = WAR_WINNING_BOOST_REGEN_PERC * rewardMultiplier;
  return client.execute(sql`
    UPDATE ${war}
    LEFT JOIN ${gameSetting} ON ${inArray(gameSetting.name, boostNames)}
    SET ${gameSetting.value} = CASE
          WHEN ${gameSetting.time} < ${boostEnd}
            OR (${gameSetting.time} >= SYSDATE(3) AND ${gameSetting.value} < CASE WHEN ${inArray(gameSetting.name, trainBoostNames)} THEN ${trainVal} ELSE ${regenVal} END)
          THEN CASE WHEN ${inArray(gameSetting.name, trainBoostNames)} THEN ${trainVal} ELSE ${regenVal} END
          ELSE ${gameSetting.value} END,
        ${gameSetting.time} = GREATEST(${gameSetting.time}, ${boostEnd}),
        ${war.settlement} = ${stepReceipt("boostsDelivered")}
    WHERE ${pendingWarStep(warId, "boostsDelivered")}
  `);
};

/** Scale the winner's temporary structure levels by the World War victory multiplier. */
export const deliverWorldWarVictoryStructures = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  winnerId: string,
  rewardMultiplier: number,
  endedAt: Date,
  structureEnd: Date,
) => {
  const boostLevels = WAR_VICTORY_STRUCTURE_BOOST_LEVELS * rewardMultiplier;
  return client.execute(sql`
    UPDATE ${war}
    LEFT JOIN ${villageStructure} ON ${villageStructure.villageId} = ${winnerId}
    LEFT JOIN ${village} ON ${village.id} = ${villageStructure.villageId}
    SET ${villageStructure.temporaryLevelBonus} = CASE
          WHEN ${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${endedAt}
          THEN ${boostLevels}
          ELSE ${villageStructure.temporaryLevelBonus} END,
        ${villageStructure.temporaryLevelCap} = CASE
          WHEN ${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${endedAt}
          THEN NULL
          ELSE ${villageStructure.temporaryLevelCap} END,
        ${villageStructure.temporaryLevelBonusExpiresAt} = CASE
          WHEN ${village.lastWarEndedAt} IS NULL OR ${village.lastWarEndedAt} <= ${endedAt}
          THEN ${structureEnd}
          ELSE ${villageStructure.temporaryLevelBonusExpiresAt} END,
        ${war.settlement} = ${stepReceipt("structuresDelivered")}
    WHERE ${pendingWarStep(warId, "structuresDelivered")}
  `);
};

/** Heal a living World War participant's townhall from quest/silo war healing rewards. */
export const healWorldWarParticipantHealth = (
  client: Pick<DrizzleClient, "update" | "select">,
  warId: string,
  villageId: string,
  healing: number,
) =>
  client
    .update(warParticipant)
    .set({
      warHealth: sql`LEAST(${warParticipant.warHealth} + ${healing}, ${warParticipant.warHealthMax})`,
    })
    .where(
      and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, villageId),
        livingWorldWarParticipantWhere(),
        notExists(
          client
            .select({ id: war.id })
            .from(war)
            .where(and(eq(war.id, warId), isNotNull(war.endedAt))),
        ),
      ),
    );
