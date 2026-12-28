/**
 * Database statements for N-sided Free-For-All World Wars.
 * Authorization, orchestration and transaction scopes stay in callers.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  IMG_AVATAR_DEFAULT,
  OBJECTIVE_WAR_DEFAULTS,
  TERR_BOT_ID,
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
  notification,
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
  warKill,
  warMercenary,
  warObjective,
  warParticipant,
} from "@/drizzle/schema";

import { announcementDeliverySet } from "@/queries/notifications";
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

/** Find any currently active World War (lightweight guard check). */
export const findActiveWorldWar = (client: Pick<DrizzleClient, "query">) =>
  client.query.war.findFirst({
    where: and(
      eq(war.type, "WORLD_WAR"),
      eq(war.status, "ACTIVE"),
      isNull(war.endedAt),
    ),
    columns: { id: true, status: true, startedAt: true },
  });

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

/** Lock all villages in sorted ID order inside a World War trigger transaction. */
export const selectAllVillagesForUpdate = (client: Pick<DrizzleClient, "select">) =>
  client.select().from(village).orderBy(asc(village.id)).for("update");

/** List all claimed sectors so temporary World War shrines avoid normal owned sectors. */
export const listAllSectorsForWorldWar = (client: Pick<DrizzleClient, "query">) =>
  client.query.sector.findMany({
    columns: { sector: true, villageId: true, shrineLevel: true },
  });

/** Preview cancellations or lock the same active wars while starting a World War. */
export const listActiveWarsForWorldWarCancellation = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({ id: war.id, type: war.type })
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

/** List pending WAR_DECLARATION elder votes to cancel when a World War triggers. */
export const listPendingWarDeclarationVotes = (client: Pick<DrizzleClient, "query">) =>
  client.query.villageElderVote.findMany({
    where: and(
      eq(villageElderVote.type, "WAR_DECLARATION"),
      eq(villageElderVote.status, "PENDING"),
    ),
    columns: { id: true, initiatedByUserId: true, targetId: true },
  });

/** Reject pending WAR_DECLARATION elder votes superseded by a World War. */
export const rejectPendingWarDeclarationVotes = (
  client: Pick<DrizzleClient, "update">,
  voteIds: string[],
  now: Date,
) =>
  client
    .update(villageElderVote)
    .set({ status: "REJECTED", endsAt: now })
    .where(
      and(
        inArray(villageElderVote.id, voteIds),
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

/** List unclaimed SHRINE_BATTLE and CYPHER_HUNT lobbies to tear down on war cancellation/end. */
export const listUnclaimedQueuesForWarCleanup = (
  client: Pick<DrizzleClient, "query">,
  params: {
    huntIds?: string[];
    villageIds?: string[];
    cleanupCutoff?: Date;
  },
) => {
  const filters: SQL<unknown>[] = [];
  if (params.huntIds?.length) {
    filters.push(
      and(
        eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
        inArray(mpvpBattleQueue.attackerEntityId, params.huntIds),
      )!,
    );
  }
  if (params.villageIds?.length) {
    filters.push(
      and(
        eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
        params.cleanupCutoff
          ? lte(mpvpBattleQueue.createdAt, params.cleanupCutoff)
          : undefined,
        or(
          inArray(mpvpBattleQueue.attackerEntityId, params.villageIds),
          inArray(mpvpBattleQueue.defenderEntityId, params.villageIds),
        ),
      )!,
    );
  }
  if (!filters.length) return Promise.resolve([]);
  return client.query.mpvpBattleQueue.findMany({
    where: and(isNull(mpvpBattleQueue.battleId), or(...filters)),
    columns: { id: true },
  });
};

/** List all Cypher Hunt IDs belonging to the given war IDs. */
export const listCypherHuntIdsByWarIds = (
  client: Pick<DrizzleClient, "query">,
  warIds: string[],
) =>
  warIds.length === 0
    ? Promise.resolve([])
    : client.query.warCypherHunt.findMany({
        where: inArray(warCypherHunt.warId, warIds),
        columns: { id: true },
      });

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

/** Insert a global World War announcement notification authored by TERR_BOT_ID. */
export const insertWorldWarNotification = (
  client: Pick<DrizzleClient, "insert">,
  content: string,
) =>
  client.insert(notification).values({
    userId: TERR_BOT_ID,
    content,
  });

/** Increment unread notifications for all players in the given settlements. */
export const incrementUnreadNotificationsForVillages = (
  client: Pick<DrizzleClient, "update">,
  villageIds: string[],
  notificationId: number,
) =>
  client
    .update(userData)
    .set(announcementDeliverySet(notificationId))
    .where(inArray(userData.villageId, villageIds));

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

/** Remove village scores before deleting the corresponding War Camps. */
export const deleteWarCampScoresByCampIds = (
  client: Pick<DrizzleClient, "delete">,
  campIds: string[],
) =>
  campIds.length === 0
    ? Promise.resolve()
    : client.delete(warCampScore).where(inArray(warCampScore.campId, campIds));

/** Remove all scheduled and resolved camps for an administratively ended World War. */
export const deleteWarCampsByWarId = (
  client: Pick<DrizzleClient, "delete">,
  warId: string,
) => client.delete(warCamp).where(eq(warCamp.warId, warId));

/** Discard each village's boss state before deleting its Cypher Hunt. */
export const deleteWarCypherHuntParticipantsByHuntIds = (
  client: Pick<DrizzleClient, "delete">,
  huntIds: string[],
) =>
  huntIds.length === 0
    ? Promise.resolve()
    : client
        .delete(warCypherHuntParticipant)
        .where(inArray(warCypherHuntParticipant.huntId, huntIds));

/** Remove all Cypher Hunts for an administratively ended World War. */
export const deleteWarCypherHuntsByWarId = (
  client: Pick<DrizzleClient, "delete">,
  warId: string,
) => client.delete(warCypherHunt).where(eq(warCypherHunt.warId, warId));

/** Identify camps whose village scores must be removed during World War cleanup. */
export const listCampIdsByWarId = (
  client: Pick<DrizzleClient, "query">,
  warId: string,
) =>
  client.query.warCamp.findMany({
    where: eq(warCamp.warId, warId),
    columns: { id: true },
  });

// =============================================
// World War Combat, Shrine, Camp & Cypher Actions
// =============================================

/** Lock one or two WarParticipant rows in sorted villageId order inside an action transaction. */
export const selectWarParticipantsForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  villageIds: string[],
) =>
  client
    .select()
    .from(warParticipant)
    .where(
      and(
        eq(warParticipant.warId, warId),
        inArray(warParticipant.villageId, [...new Set(villageIds)].sort()),
      ),
    )
    .orderBy(asc(warParticipant.villageId))
    .for("update");

/** Lock a specific World War shrine objective row inside an action transaction. */
export const selectWarObjectiveForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  sectorNum: number,
) =>
  client
    .select()
    .from(warObjective)
    .where(and(eq(warObjective.warId, warId), eq(warObjective.sector, sectorNum)))
    .for("update");

/** Lock the War row to verify it is still ACTIVE and unended. */
export const selectActiveWorldWarForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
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
    .where(
      and(
        eq(war.id, warId),
        eq(war.type, "WORLD_WAR"),
        eq(war.status, "ACTIVE"),
        isNull(war.endedAt),
      ),
    )
    .for("update");

/** Verify the acting player is a live, unbanned human member of the acting settlement. */
export const findEligibleWorldWarActor = (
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

/** Verify an open World War camp is active and unresolved inside an action transaction. */
export const findOpenWarCampForUpdate = (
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
    .for("update");

/** Record clamped deltas on a World War action receipt. */
export const updateWorldWarActionReceipt = (
  client: Pick<DrizzleClient, "update">,
  receiptId: string,
  values: {
    damage: number;
    recovery: number;
    shrineDamage: number;
    captured: boolean;
    actingVillageId: string;
    targetVillageId: string | null;
  },
) =>
  client
    .update(warActionReceipt)
    .set({
      applied: true,
      damage: values.damage,
      recovery: values.recovery,
      shrineDamage: values.shrineDamage,
      captured: values.captured,
      actingVillageId: values.actingVillageId,
      targetVillageId: values.targetVillageId,
    })
    .where(
      and(eq(warActionReceipt.id, receiptId), eq(warActionReceipt.applied, false)),
    );

/** Apply clamped recovery and espionage to the acting World War participant. */
export const updateActingWorldWarParticipant = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  villageId: string,
  recovery: number,
  espionage: number,
) =>
  client
    .update(warParticipant)
    .set({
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

/** Apply clamped townhall damage to a targeted World War participant. */
export const damageWorldWarParticipant = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  villageId: string,
  damage: number,
) =>
  client
    .update(warParticipant)
    .set({
      warHealth: sql`GREATEST(${warParticipant.warHealth} - ${damage}, 0)`,
    })
    .where(
      and(eq(warParticipant.warId, warId), eq(warParticipant.villageId, villageId)),
    );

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
) => {
  const cypherTarget = sql`COALESCE(CAST(JSON_EXTRACT(${war.rules}, '$.cypherHuntTarget') AS UNSIGNED), ${OBJECTIVE_WAR_DEFAULTS.cypherHuntTarget})`;
  const autoDecrypt = villageId === VILLAGE_SYNDICATE_ID;
  return client.execute(sql`
    UPDATE ${warCypherHuntParticipant}
    INNER JOIN ${warCypherHunt} ON ${warCypherHunt.id} = ${warCypherHuntParticipant.huntId}
    INNER JOIN ${war} ON ${war.id} = ${warCypherHunt.warId}
    SET ${warCypherHuntParticipant.progress} = LEAST(${cypherTarget}, ${warCypherHuntParticipant.progress} + ${points})
        ${
          autoDecrypt
            ? sql`, ${warCypherHuntParticipant.decryptedAt} = CASE WHEN ${warCypherHuntParticipant.progress} >= ${cypherTarget} THEN COALESCE(${warCypherHuntParticipant.decryptedAt}, SYSDATE(3)) ELSE ${warCypherHuntParticipant.decryptedAt} END`
            : sql``
        }
    WHERE ${warCypherHuntParticipant.huntId} = ${huntId}
      AND ${warCypherHuntParticipant.villageId} = ${villageId}
      AND ${war.id} = ${warId}
      AND ${warCypherHunt.resolvedAt} IS NULL
      AND ${warCypherHunt.startsAt} <= SYSDATE(3)
      AND ${warCypherHunt.endsAt} > SYSDATE(3)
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
      AND ${warCypherHunt.resolvedAt} IS NULL
      AND ${warCypherHunt.startsAt} <= SYSDATE(3)
      AND ${warCypherHunt.endsAt} > SYSDATE(3)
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

/** List WarCampScore rows for living participants in a World War camp, sorted highest first. */
export const listLivingWarCampScores = (
  client: Pick<DrizzleClient, "select">,
  campId: string,
  warId: string,
) =>
  client
    .select({
      villageId: warCampScore.villageId,
      score: warCampScore.score,
    })
    .from(warCampScore)
    .innerJoin(
      warParticipant,
      and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, warCampScore.villageId),
        isNull(warParticipant.eliminatedAt),
        gt(warParticipant.warHealth, 0),
      ),
    )
    .where(eq(warCampScore.campId, campId))
    .orderBy(desc(warCampScore.score));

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
        isNull(warParticipant.eliminatedAt),
        gt(warParticipant.warHealth, 0),
      ),
    );

/** Insert a World War Cypher Hunt shell row if no overlapping event exists for the due time. */
export const insertWorldWarCypherHunt = (
  client: Pick<DrizzleClient, "execute">,
  warId: string,
  startsAt: Date,
  endsAt: Date,
  dueAt = startsAt,
) =>
  client.execute(sql`
    INSERT IGNORE INTO ${warCypherHunt} (id, warId, startsAt, endsAt)
    SELECT ${`${warId}:${dueAt.getTime()}`}, ${war.id}, ${startsAt}, ${endsAt}
    FROM ${war}
    WHERE ${war.id} = ${warId}
      AND ${war.type} = 'WORLD_WAR'
      AND ${war.status} = 'ACTIVE'
      AND ${war.endedAt} IS NULL
      AND (SELECT COUNT(*) FROM ${warParticipant} wp WHERE wp.warId = ${war.id} AND wp.eliminatedAt IS NULL AND wp.warHealth > 0) >= 2
      AND NOT EXISTS (
        SELECT 1 FROM ${warCamp} existingCamp
        WHERE existingCamp.warId = ${war.id}
          AND existingCamp.startsAt < ${endsAt}
          AND existingCamp.endsAt > ${startsAt}
      )
      AND NOT EXISTS (
        SELECT 1 FROM ${warCypherHunt} existingCypher
        WHERE existingCypher.warId = ${war.id}
          AND existingCypher.startsAt < ${endsAt}
          AND existingCypher.endsAt > ${startsAt}
      )
  `);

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
      AND ${warParticipant.eliminatedAt} IS NULL AND ${warParticipant.warHealth} > 0
      AND ${warCypherHunt.resolvedAt} IS NULL
      AND ${warCypherHunt.startsAt} <= SYSDATE(3)
      AND ${warCypherHunt.endsAt} > SYSDATE(3)
      AND ${warCypherHuntParticipant.progress} >= COALESCE(CAST(JSON_EXTRACT(${war.rules}, '$.cypherHuntTarget') AS UNSIGNED), ${OBJECTIVE_WAR_DEFAULTS.cypherHuntTarget})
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

/** Aggregate PvP kills per settlement within `[windowStart, windowEnd)` for reset quota checks. */
export const selectDailyWarKillsByVillage = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
  windowStart: Date,
  windowEnd: Date,
) =>
  client
    .select({
      villageId: warKill.killerVillageId,
      kills: count(),
    })
    .from(warKill)
    .where(
      and(
        eq(warKill.warId, warId),
        gte(warKill.killedAt, windowStart),
        lt(warKill.killedAt, windowEnd),
      ),
    )
    .groupBy(warKill.killerVillageId);

/** Aggregate total WarKill counts across the entire World War for simultaneous-wipe tie-breaking. */
export const selectTotalWarKillsByVillage = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
) =>
  client
    .select({
      villageId: warKill.killerVillageId,
      kills: count(),
    })
    .from(warKill)
    .where(eq(warKill.warId, warId))
    .groupBy(warKill.killerVillageId);

/** Lock all living participants of a World War in sorted villageId order for daily reset or settlement. */
export const selectAllLivingWarParticipantsForUpdate = (
  client: Pick<DrizzleClient, "select">,
  warId: string,
) =>
  client
    .select()
    .from(warParticipant)
    .where(
      and(
        eq(warParticipant.warId, warId),
        isNull(warParticipant.eliminatedAt),
        gt(warParticipant.warHealth, 0),
      ),
    )
    .orderBy(asc(warParticipant.villageId))
    .for("update");

/** List all participants (living and eliminated) of a World War. */
export const listWarParticipants = (
  client: Pick<DrizzleClient, "query">,
  warId: string,
) =>
  client.query.warParticipant.findMany({
    where: eq(warParticipant.warId, warId),
    with: { village: true },
  });

/** Apply computed reset HP values across all living participants in a single batched UPDATE. */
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

/** Clear active war missions and warParticipantUntil for an eliminated World War settlement. */
export const clearEliminatedParticipantUserState = (
  client: Pick<DrizzleClient, "update">,
  warId: string,
  villageId: string,
) =>
  client
    .update(userData)
    .set({
      warMission: sql`CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(${userData.warMission}, '$.warId')) = ${warId} THEN NULL ELSE ${userData.warMission} END`,
      warParticipantUntil: new Date(0),
    })
    .where(eq(userData.villageId, villageId));

/** List unclaimed SHRINE_BATTLE and CYPHER_HUNT lobbies involving an eliminated settlement. */
export const listUnclaimedQueuesForEliminatedVillage = (
  client: Pick<DrizzleClient, "query">,
  huntIds: string[],
  villageId: string,
) =>
  client.query.mpvpBattleQueue.findMany({
    where: and(
      isNull(mpvpBattleQueue.battleId),
      or(
        and(
          eq(mpvpBattleQueue.battleType, "SHRINE_BATTLE"),
          or(
            eq(mpvpBattleQueue.attackerEntityId, villageId),
            eq(mpvpBattleQueue.defenderEntityId, villageId),
          ),
        ),
        ...(huntIds.length
          ? [
              and(
                eq(mpvpBattleQueue.battleType, "CYPHER_HUNT"),
                inArray(mpvpBattleQueue.attackerEntityId, huntIds),
                eq(mpvpBattleQueue.defenderEntityId, villageId),
              ),
            ]
          : []),
      ),
    ),
    columns: { id: true },
  });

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

/** Deliver scaled (2x) regen & training boosts for a World War winner, overriding weaker boosts. */
export const deliverWorldWarVictoryBoosts = (
  client: Pick<DrizzleClient, "execute">,
  boostNames: string[],
  trainBoostNames: string[],
  rewardMultiplier: number,
  boostEnd: Date,
  stepGuard: (key: "boostsDelivered") => SQL<unknown>,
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
        ${war.settlement} = JSON_SET(${war.settlement}, '$.boostsDelivered', CAST('true' AS JSON))
    WHERE ${stepGuard("boostsDelivered")}
  `);
};

/** Deliver scaled (2x) temporary structure level boost (+6 levels) to all structures of a World War winner. */
export const deliverWorldWarVictoryStructures = (
  client: Pick<DrizzleClient, "execute">,
  winnerId: string,
  rewardMultiplier: number,
  endedAt: Date,
  structureEnd: Date,
  stepGuard: (key: "structuresDelivered") => SQL<unknown>,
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
        ${war.settlement} = JSON_SET(${war.settlement}, '$.structuresDelivered', CAST('true' AS JSON))
    WHERE ${stepGuard("structuresDelivered")}
  `);
};

/** Increment unread notifications across all World War participants once via settlement receipt. */
export const markWorldWarNotified = (
  client: Pick<DrizzleClient, "execute">,
  villageIds: string[],
  stepGuard: (key: "notified") => SQL<unknown>,
) =>
  client.execute(sql`
    UPDATE ${war}
    INNER JOIN ${notification} ON ${notification.warId} = ${war.id}
    LEFT JOIN ${userData} ON ${inArray(userData.villageId, villageIds)}
    SET ${userData.unreadNotifications} = ${userData.unreadNotifications} + 1,
        ${userData.unreadNotificationIds} = JSON_ARRAY_APPEND(${userData.unreadNotificationIds}, '$', ${notification.id}),
        ${war.settlement} = JSON_SET(${war.settlement}, '$.notified', CAST('true' AS JSON))
    WHERE ${stepGuard("notified")}
  `);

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
        isNull(warParticipant.eliminatedAt),
        gt(warParticipant.warHealth, 0),
        notExists(
          client
            .select({ id: war.id })
            .from(war)
            .where(and(eq(war.id, warId), isNotNull(war.endedAt))),
        ),
      ),
    );
