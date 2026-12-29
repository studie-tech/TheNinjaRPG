import { and, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  TERR_BOT_ID,
  WAR_ESPIONAGE_TARGET,
  WAR_VICTORY_STRUCTURE_BOOST_DAYS,
  WAR_VICTORY_STRUCTURE_BOOST_LEVELS,
  WAR_VICTORY_TOKEN_BONUS,
  WAR_WINNING_BOOST_DAYS,
  WAR_WINNING_BOOST_REGEN_PERC,
  WAR_WINNING_BOOST_TRAINING_PERC,
} from "@/drizzle/constants";
import type {
  SectorType,
  War,
  WarCamp,
  WarObjective,
  WarParticipant,
  warKill,
} from "@/drizzle/schema";
import { userData } from "@/drizzle/schema";
import type { CompleteBattle } from "@/libs/combat/types";
import {
  describeWorldWarDefeat,
  getLivingWorldWarParticipants,
  isWorldWarEligibleVillage,
  selectWorldWarCypherHuntSectors,
  selectWorldWarObjectives,
} from "@/libs/objectiveWar";
import { insertNotificationForSubmitNotification } from "@/queries/misc";
import {
  clearWarMissionsForWars,
  deleteUnfinishedWarQuests,
  deleteWarForAdminEndWar,
  deleteWarKillForAdminEndWar,
  deleteWarQueuesAndSeats,
  fetchActiveWar,
  fetchSettlementWar,
  findWarAnnouncementRangeEnd,
  incrementUnreadNotificationsForVillages,
  insertGameSettingForFinishWarSettlement,
  insertNotificationForFinishWarSettlement,
  insertWarActionReceiptForApplyObjectiveWarAction,
  insertWarKillForApplyObjectiveWarAction,
  insertWorldWarCypherHunt,
  listWarCampForSettleObjectiveWarSchedule,
  markWarSettlementNotified,
  updateUserDataForFinishWarSettlement2,
  updateWarForFinishWarSettlement,
  upsertWarContributionDeltas,
  wakeWarQueueUsers,
} from "@/queries/war";
import {
  advanceWorldWarCypherProgress,
  advanceWorldWarResetTimestamp,
  applyWorldWarDefeatCooldown,
  applyWorldWarDefeatStructureCap,
  cancelPendingAllianceAndWarAllyRequests,
  cancelWarsForWorldWar,
  claimWorldWarCampResolution,
  claimWorldWarParticipantElimination,
  claimWorldWarSettlement,
  clearEliminatedParticipantUserState,
  closeWarAlliesForCancelledWars,
  closeWarMercenariesForCancelledWars,
  deductWorldWarCypherBossHp,
  deleteWarCampsByWarId,
  deleteWarCypherHuntsByWarId,
  deleteWarObjectivesByWarId,
  deleteWarParticipantsByWarId,
  deliverWorldWarVictoryBoosts,
  deliverWorldWarVictoryStructures,
  healWorldWarCypherEnemyBoss,
  insertActionLogForWorldWar,
  insertWarObjectives,
  insertWarParticipants,
  insertWorldWarCypherHuntParticipants,
  insertWorldWarResetForActiveHunt,
  insertWorldWarRow,
  listAllSectorsForWorldWar,
  listGameSettingForFetchWorldWarRules,
  listUnclaimedQueuesForWarCleanup,
  lockActiveWarsForWorldWarCancellation,
  lockActiveWorldWar,
  lockOpenWarCamp,
  rejectPendingWarDeclarationVotes,
  resolveWarCampsForCancelledWars,
  resolveWarCypherHuntsForCancelledWars,
  resolveWorldWarCypherHuntWinner,
  selectAllLivingWarParticipantsForUpdate,
  selectAllVillagesForUpdate,
  selectWarObjectiveForUpdate,
  selectWarParticipantsForUpdate,
  selectWorldWarCypherBossForUpdate,
  updateActingWorldWarParticipant,
  updateWorldWarObjectiveHp,
  updateWorldWarParticipantsHealthBatch,
  upsertWarCampScore,
  worldWarQueueMatch,
} from "@/queries/worldWar";
import type { FetchActiveWarsReturnType } from "@/server/api/routers/war";
import type { DrizzleClient, DrizzleTransaction } from "@/server/db";
import { invalidateGameSettings } from "@/server/utils/caches/gameSettings";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { notifyWarVillages } from "@/server/utils/push/war";
import { logError } from "@/server/utils/sentry";
import { getRandomElement } from "@/utils/array";
import {
  DAY_S,
  getUtcDayKey,
  nextUtcDayAt,
  periodStart,
  secondsFromDate,
} from "@/utils/time";
import {
  defaultWorldWarRules,
  resolveWorldWarRules,
  type WarRules,
  type WarSettlement,
  type WorldWarRules,
  worldWarRulesSchema,
} from "@/validators/war";

/**
 * Overlay saved `WORLD_WAR_*` Battle Config settings on defaults.
 * When `WORLD_WAR_objectiveDamage` is not explicitly configured, default to half
 * of the saved regular objective war `objectiveDamage` (or half its default).
 */
export const fetchWorldWarRules = async (
  client: DrizzleClient,
): Promise<WorldWarRules> => {
  const rows = await listGameSettingForFetchWorldWarRules(client);
  const rules = { ...defaultWorldWarRules };
  let hasWorldWarObjectiveDamage = false;
  let regularObjectiveDamage: number | undefined;
  for (const row of rows) {
    if (row.name === "OBJECTIVE_WAR_objectiveDamage") {
      regularObjectiveDamage = row.value;
      continue;
    }
    const key = row.name.replace("WORLD_WAR_", "");
    if (key in rules) {
      if (key === "objectiveDamage") hasWorldWarObjectiveDamage = true;
      Object.assign(rules, { [key]: row.value });
    }
  }
  if (!hasWorldWarObjectiveDamage && regularObjectiveDamage !== undefined) {
    rules.objectiveDamage = Math.floor(regularObjectiveDamage / 2);
  }
  return worldWarRulesSchema.parse(rules);
};

/** Tear down unclaimed MPVP lobbies and wake their queued players safely. */
const teardownUnclaimedQueues = async (
  client: DrizzleClient,
  params: Parameters<typeof listUnclaimedQueuesForWarCleanup>[1],
) => {
  const queues = await listUnclaimedQueuesForWarCleanup(client, params);
  if (!queues.length) return;
  // Waking players and deleting seats must commit together to retain a retry path.
  await retryOnDeadlock(() =>
    client.transaction((tx) =>
      teardownQueuesInTransaction(tx, queues, params.cleanupCutoff),
    ),
  );
};

const teardownQueuesInTransaction = async (
  tx: DrizzleTransaction,
  queues: { id: string }[],
  cutoff?: Date,
) => {
  if (!queues.length) return;
  const match = worldWarQueueMatch(
    queues.map((q) => q.id),
    cutoff,
  );
  await wakeWarQueueUsers(tx, and(match, isNull(userData.battleId)));
  await deleteWarQueuesAndSeats(tx, match);
};

/**
 * World-wide announcements use consecutive primary-key ranges so each autocommit
 * releases its locks without sending large IN lists. Eliminations target one indexed village.
 */
const deliverWorldWarAnnouncement = async (
  client: DrizzleClient,
  villageIds: string[],
  announcement:
    | { notificationId: number }
    | { warId: string; notificationCursor?: string },
) => {
  let afterUserId =
    "warId" in announcement ? announcement.notificationCursor : undefined;
  for (;;) {
    const [end] =
      villageIds.length > 1
        ? await findWarAnnouncementRangeEnd(client, afterUserId)
        : [];
    const range = { afterUserId, throughUserId: end?.userId };
    const result = await retryOnDeadlock(() =>
      "warId" in announcement
        ? markWarSettlementNotified(client, announcement.warId, villageIds, range)
        : incrementUnreadNotificationsForVillages(
            client,
            announcement.notificationId,
            villageIds,
            range,
          ),
    );
    // Another worker advanced the receipt. Only the worker delivering the final range may finish cleanup.
    if ("warId" in announcement && !result.rowsAffected) return false;
    if (!end) return true;
    afterUserId = end.userId;
  }
};

const announceWorldWar = async (
  client: DrizzleClient,
  villageIds: string[],
  content: string,
) => {
  const announcement = await insertNotificationForSubmitNotification(
    client,
    { userId: TERR_BOT_ID },
    { content },
  );
  await deliverWorldWarAnnouncement(client, villageIds, {
    notificationId: Number(announcement.insertId),
  });
};

// Each follow-up must run even when another fails after the war change commits.
const worldWarFollowUp =
  (message: string, context: { warId: string; villageId?: string }) =>
  async (step: string, run: () => unknown) => {
    try {
      await run();
    } catch (error) {
      logError(error, message, { ...context, step });
    }
  };

/**
 * Cancel all active wars and trigger an immediate N-sided World War across every
 * eligible village, Hideout/Stronghold faction, and Syndicate.
 * Cancellation updates and participant and shrine inserts must commit together.
 * Village locks keep a concurrent declaration from escaping cancellation.
 */
export const startWorldWar = async (
  client: DrizzleClient,
  adminUserId: string,
  now = new Date(),
) => {
  const worldWarRules = await fetchWorldWarRules(client);
  const frozenRules: WarRules = {
    enabled: true,
    declarationCost: 0,
    noticeHours: 0,
    durationDays: 30,
    ...worldWarRules,
  };
  const warId = nanoid();
  const lastResetAt = periodStart("daily", now);

  const outcome = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      // Lock all villages in sorted ID order to serialize against startDeclaredWar / startSectorWar.
      const allVillages = await selectAllVillagesForUpdate(tx);
      // Mission admission takes a shared war lock. Finish waiting for those writes
      // before the first plain read establishes the mission cleanup snapshot.
      const activeWars = await lockActiveWarsForWorldWarCancellation(tx);
      if (activeWars.some((w) => w.type === "WORLD_WAR")) {
        return { error: "A World War is already active" as const };
      }
      const eligible = allVillages.filter(isWorldWarEligibleVillage);
      if (eligible.length < 2) {
        return {
          error:
            "At least two eligible villages or factions are required to start a World War" as const,
        };
      }
      const allSectors = await listAllSectorsForWorldWar(tx);
      const objectives = selectWorldWarObjectives(
        allSectors,
        eligible,
        allVillages.map((v) => v.sector),
        frozenRules,
      );

      const cancelledWarIds = activeWars.map((w) => w.id);

      if (cancelledWarIds.length > 0) {
        await cancelWarsForWorldWar(tx, cancelledWarIds, now);
        // Include accepted allies before their memberships close.
        await deleteUnfinishedWarQuests(tx, {
          villageIds: activeWars.flatMap((w) => [
            w.attackerVillageId,
            w.defenderVillageId,
          ]),
          includeActiveAlliesOf: cancelledWarIds,
        });
        await closeWarAlliesForCancelledWars(tx, cancelledWarIds, now);
        await closeWarMercenariesForCancelledWars(tx, cancelledWarIds, now);
        await resolveWarCampsForCancelledWars(tx, cancelledWarIds, now);
        await resolveWarCypherHuntsForCancelledWars(tx, cancelledWarIds, now);
        await clearWarMissionsForWars(tx, cancelledWarIds);
      }
      await cancelPendingAllianceAndWarAllyRequests(tx);
      await rejectPendingWarDeclarationVotes(tx, now);

      await insertWorldWarRow(tx, {
        warId,
        rules: frozenRules,
        startedAt: now,
        lastResetAt,
      });
      await insertWarParticipants(
        tx,
        warId,
        eligible.map((v) => v.id),
        frozenRules.townhallHp,
      );
      await insertWarObjectives(tx, warId, objectives);

      return {
        error: null,
        warId,
        cancelledWarIds,
        participantIds: eligible.map((v) => v.id),
        participantCount: eligible.length,
        objectiveCount: objectives.length,
        shrinesPerSide: Math.floor(objectives.length / eligible.length),
      };
    }),
  );

  if (outcome.error) {
    return { success: false as const, message: outcome.error };
  }

  const runAfterCommit = worldWarFollowUp("World War start follow-up failed", {
    warId,
  });
  const announcement = `WORLD WAR HAS BEGUN! All ${outcome.participantCount} villages and factions are now locked in free-for-all combat with ${frozenRules.townhallHp.toLocaleString()} townhall HP and ${outcome.shrinesPerSide} temporary shrines each!`;
  await Promise.all([
    runAfterCommit("queue cleanup", () =>
      teardownUnclaimedQueues(client, {
        warIds: outcome.cancelledWarIds,
        villageIds: outcome.participantIds,
      }),
    ),
    runAfterCommit("audit", () =>
      insertActionLogForWorldWar(client, adminUserId, warId, "Triggered World War", [
        `Triggered World War (${outcome.participantCount} participants, ${outcome.cancelledWarIds.length} active wars cancelled, ${outcome.objectiveCount} objectives)`,
      ]),
    ),
    runAfterCommit("announcement", () =>
      announceWorldWar(client, outcome.participantIds, announcement),
    ),
    runAfterCommit("push", () =>
      notifyWarVillages(client, outcome.participantIds, warId),
    ),
  ]);

  return {
    success: true as const,
    warId,
    message: `World War triggered with ${outcome.participantCount} participants (${outcome.cancelledWarIds.length} active wars cancelled).`,
  };
};

/** Administratively end and remove a World War, waking any queued players. */
export const adminEndWorldWar = async (
  client: DrizzleClient,
  adminUserId: string,
  activeWar: { id: string; participants: { villageId: string }[] },
) => {
  // Queue wakes, dependent deletes and the audit insert cannot share one statement.
  // Elimination penalties already delivered to settlements retain their original expiry.
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const [locked] = await lockActiveWorldWar(tx, activeWar.id, "update");
      if (!locked) return false;
      const villageIds = activeWar.participants.map((p) => p.villageId);
      const queues = await listUnclaimedQueuesForWarCleanup(tx, {
        warIds: [activeWar.id],
        villageIds,
      });
      await teardownQueuesInTransaction(tx, queues);
      await deleteWarCampsByWarId(tx, activeWar.id);
      await deleteWarCypherHuntsByWarId(tx, activeWar.id);
      await deleteWarObjectivesByWarId(tx, activeWar.id);
      await deleteWarParticipantsByWarId(tx, activeWar.id);
      await deleteWarKillForAdminEndWar(tx, { warId: activeWar.id });
      await deleteUnfinishedWarQuests(tx, { villageIds });
      await clearWarMissionsForWars(tx, [activeWar.id]);
      await deleteWarForAdminEndWar(tx, { warId: activeWar.id });
      await updateUserDataForFinishWarSettlement2(tx, { villageIds });
      await insertActionLogForWorldWar(
        tx,
        adminUserId,
        activeWar.id,
        "Ended World War",
        [
          `Administratively ended World War ${activeWar.id}. Existing elimination penalties retain their expiry.`,
        ],
      );
      return true;
    }),
  );
};

export type WorldWarAction = {
  id: string;
  userId: string;
  sideVillageId: string;
  targetVillageId?: string;
  damage?: number;
  recovery?: number;
  espionage?: number;
  objectiveSector?: number;
  shrineDamage?: number;
  camp?: WarCamp;
  /** Active Cypher Hunt ID preloaded at combat start for PvP progress & enemy boss healing. */
  cypherHuntId?: string;
  cypherProgress?: number;
  cypherEnemyBossHealPercent?: number;
  /** Persist PvP outcomes with the same receipt as their strategic contribution. */
  kills?: (typeof warKill.$inferInsert)[];
  /** Consume a mission with its own CAS on the same transaction as strategic delivery. */
  claim?: (tx: DrizzleClient) => Promise<boolean>;
};

/** A battle snapshot can predate midnight. Replay due events before claiming its result. */
export const settleWorldWarBeforeAction = async (
  client: DrizzleClient,
  activeWar: War,
  at: Date,
  cypherHuntId?: string,
) => {
  // Persisted battle JSON holds the reset cursor as an ISO string.
  const lastTokenReductionAt = new Date(activeWar.lastTokenReductionAt);
  const resetAt = nextUtcDayAt(lastTokenReductionAt);
  if (at < resetAt) return;
  // The scheduler settles camps before opening a hunt. A live hunt cannot
  // overlap a camp or span more than one midnight, so no combat read is needed.
  if (cypherHuntId) {
    return applyWorldWarDailyReset(
      client,
      activeWar,
      lastTokenReductionAt,
      resetAt,
      cypherHuntId,
    );
  }
  await settleWorldWarSchedule(client, { ...activeWar, lastTokenReductionAt }, at);
};

/**
 * Commit an atomic, receipt-guarded World War strategic action (PvP kill, shrine hit,
 * espionage mission, sabotage mission, or War Camp win).
 * The action receipt insert must commit with its health changes and any kills.
 * Lock WarParticipant rows in sorted villageId order to prevent deadlocks across
 * simultaneous mutual kills.
 */
export const applyWorldWarAction = async (
  client: DrizzleClient,
  activeWar: War,
  action: WorldWarAction,
  at = new Date(),
) => {
  if (!activeWar.rules) return false;
  await settleWorldWarBeforeAction(client, activeWar, at);
  const rejected = new Error("World War action prerequisites changed");

  const result = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      if (action.claim && !(await action.claim(tx))) return null;

      // Hold off settlement while disjoint attacks update their own participants.
      const [warRow] = await lockActiveWorldWar(tx, activeWar.id, "share");
      if (
        !warRow?.combatStartedAt ||
        warRow.combatStartedAt > at ||
        at >= nextUtcDayAt(warRow.lastTokenReductionAt)
      ) {
        throw rejected;
      }

      const rules = resolveWorldWarRules(warRow.rules);
      const [lockedObjective] =
        action.objectiveSector === undefined
          ? []
          : await selectWarObjectiveForUpdate(tx, activeWar.id, action.objectiveSector);

      const lockIds = [action.sideVillageId];
      if (action.targetVillageId) lockIds.push(action.targetVillageId);
      if (lockedObjective && lockedObjective.villageId !== action.sideVillageId) {
        lockIds.push(lockedObjective.villageId);
      }
      const lockedParticipants = await selectWarParticipantsForUpdate(
        tx,
        activeWar.id,
        lockIds,
        action,
      );
      const living = getLivingWorldWarParticipants({
        participants: lockedParticipants,
      });
      const actingParticipant = living.find(
        (p) => p.villageId === action.sideVillageId,
      );
      const targetParticipant = living.find(
        (p) => p.villageId === action.targetVillageId,
      );
      if (!actingParticipant || (action.targetVillageId && !targetParticipant)) {
        throw rejected;
      }

      if (action.camp) {
        const [openCamp] = await lockOpenWarCamp(tx, action.camp.id, activeWar.id);
        if (!openCamp) throw rejected;
      }

      const objectiveOwnerParticipant = living.find(
        (p) => p.villageId === lockedObjective?.villageId,
      );
      const appliedShrineDamage =
        action.shrineDamage &&
        lockedObjective?.isTemporary &&
        !lockedObjective.destroyed &&
        lockedObjective.hp > 0 &&
        objectiveOwnerParticipant &&
        objectiveOwnerParticipant !== actingParticipant &&
        actingParticipant.espionage >= WAR_ESPIONAGE_TARGET
          ? Math.min(lockedObjective.hp, action.shrineDamage)
          : 0;
      if (
        action.objectiveSector !== undefined &&
        action.damage === undefined &&
        appliedShrineDamage === 0
      ) {
        throw rejected;
      }
      const willDestroy =
        appliedShrineDamage > 0 && appliedShrineDamage === lockedObjective?.hp;

      // A defeated player and the destroyed shrine may belong to the same village.
      const healthUpdates = [];
      const newlyZeroVillageIds: string[] = [];
      let totalDamageApplied = 0;
      for (const participant of living) {
        const { villageId, warHealth } = participant;
        const pvpDamage =
          participant === targetParticipant ? Math.max(0, action.damage ?? 0) : 0;
        const shrineDamage =
          willDestroy && participant === objectiveOwnerParticipant
            ? rules.objectiveDamage
            : 0;
        const damage = Math.min(warHealth, pvpDamage + shrineDamage);
        if (damage <= 0) continue;
        const newHealth = warHealth - damage;
        healthUpdates.push({ villageId, newHealth });
        totalDamageApplied += damage;
        if (newHealth === 0) newlyZeroVillageIds.push(villageId);
      }
      const clampedRecovery = Math.min(
        actingParticipant.warHealthMax - actingParticipant.warHealth,
        action.recovery ?? 0,
      );

      const receipt = await insertWarActionReceiptForApplyObjectiveWarAction(
        tx,
        action,
        activeWar,
        {
          applied: true,
          damage: totalDamageApplied,
          recovery: clampedRecovery,
          shrineDamage: appliedShrineDamage,
          captured: willDestroy,
          actingVillageId: action.sideVillageId,
          targetVillageId:
            action.targetVillageId ?? objectiveOwnerParticipant?.villageId ?? null,
        },
      );
      if (receipt.rowsAffected === 0) throw rejected;

      await upsertWarContributionDeltas(tx, [
        {
          warId: activeWar.id,
          userId: action.userId,
          damage: totalDamageApplied,
          recovery: clampedRecovery,
        },
      ]);

      await updateWorldWarParticipantsHealthBatch(tx, activeWar.id, healthUpdates);
      // Keep the score, history and elimination on the action's UTC day across retries.
      const kills = action.kills?.map((kill) => ({
        ...kill,
        killedAt: kill.killedAt ?? at,
      }));
      if (clampedRecovery > 0 || (action.espionage ?? 0) > 0 || kills?.length) {
        const killsByDay: Record<string, number> = {};
        for (const kill of kills ?? []) {
          const day = getUtcDayKey(kill.killedAt);
          killsByDay[day] = (killsByDay[day] ?? 0) + 1;
        }
        const updated = await updateActingWorldWarParticipant(
          tx,
          activeWar.id,
          action.sideVillageId,
          clampedRecovery,
          action.espionage ?? 0,
          killsByDay,
        );
        if (kills?.length && !updated.rowsAffected) throw rejected;
      }

      if (lockedObjective && appliedShrineDamage > 0) {
        await updateWorldWarObjectiveHp(
          tx,
          activeWar.id,
          lockedObjective.sector,
          appliedShrineDamage,
          willDestroy,
        );
      }

      if (action.camp) {
        await upsertWarCampScore(tx, action.camp.id, action.sideVillageId);
      }

      if (action.cypherHuntId && action.cypherProgress) {
        await advanceWorldWarCypherProgress(
          tx,
          action.cypherHuntId,
          activeWar.id,
          action.sideVillageId,
          action.cypherProgress,
          rules.cypherHuntTarget,
        );
      }
      if (
        action.cypherHuntId &&
        action.cypherEnemyBossHealPercent &&
        action.targetVillageId
      ) {
        await healWorldWarCypherEnemyBoss(
          tx,
          action.cypherHuntId,
          activeWar.id,
          action.targetVillageId,
          action.cypherEnemyBossHealPercent,
        );
      }

      if (kills?.length) {
        await insertWarKillForApplyObjectiveWarAction(tx, { kills });
      }

      return { newlyZeroVillageIds };
    }),
  ).catch((error: unknown) => {
    if (error === rejected) return null;
    throw error;
  });

  if (!result) return false;

  if (result.newlyZeroVillageIds.length > 0) {
    await processWorldWarEliminationsAndCheckEnd(
      client,
      activeWar.id,
      result.newlyZeroVillageIds,
      at,
    );
  }
  return true;
};

/** Apply event damage and identify defeats from the same locked roster. */
const damageWorldWarRivals = async (
  tx: DrizzleClient,
  warId: string,
  living: Pick<WarParticipant, "villageId" | "warHealth">[],
  winnerVillageId: string,
  damage: number,
) => {
  const updates = living
    .filter((p) => p.villageId !== winnerVillageId)
    .map(({ villageId, warHealth }) => ({
      villageId,
      newHealth: Math.max(0, warHealth - damage),
    }));
  await updateWorldWarParticipantsHealthBatch(tx, warId, updates);
  return updates.filter((u) => u.newHealth === 0).map((u) => u.villageId);
};

/** Resolve the locked World War hunt inside the terminal battle claim. */
export const applyWorldWarCypherBossBattleResult = async (
  tx: DrizzleClient,
  cypherBoss: NonNullable<CompleteBattle["extraState"]["cypherBoss"]>,
  receiptId: string,
  totalDamage: number,
) => {
  const [row] = await selectWorldWarCypherBossForUpdate(
    tx,
    cypherBoss.huntId,
    cypherBoss.warId,
    cypherBoss.sideVillageId,
  );
  const now = new Date();
  if (
    !row ||
    row.huntResolvedAt ||
    row.huntStartsAt > now ||
    row.huntEndsAt <= now ||
    !row.decryptedAt ||
    row.bossCurrentHealth <= 0 ||
    row.ownEliminatedAt ||
    row.ownWarHealth <= 0
  ) {
    return null;
  }

  const rules = resolveWorldWarRules(row.rules);
  const willKill = row.bossCurrentHealth <= totalDamage;
  // The attacker can disband or its last rival can fall before the raid ends.
  const living = willKill
    ? await selectAllLivingWarParticipantsForUpdate(tx, cypherBoss.warId)
    : [];
  if (
    willKill &&
    (living.length < 2 || !living.some((p) => p.villageId === cypherBoss.sideVillageId))
  ) {
    return null;
  }

  // Personal war points stay capped at 1x cypherHuntDamage rather than multiplying by rival count.
  const creditDamage = willKill ? rules.cypherHuntDamage : 0;
  const clampedRecovery = willKill
    ? Math.min(row.ownWarHealthMax - row.ownWarHealth, rules.cypherHuntHealing)
    : 0;

  const claimed = await insertWarActionReceiptForApplyObjectiveWarAction(
    tx,
    { id: receiptId },
    { id: cypherBoss.warId },
    {
      applied: true,
      damage: creditDamage,
      recovery: clampedRecovery,
      captured: willKill,
      actingVillageId: cypherBoss.sideVillageId,
    },
  );
  if (!claimed.rowsAffected) return null;

  const deducted = await deductWorldWarCypherBossHp(
    tx,
    cypherBoss.huntId,
    cypherBoss.sideVillageId,
    totalDamage,
  );

  if (!deducted.rowsAffected)
    throw new Error("World War Cypher boss damage was not applied");
  let newlyZeroVillageIds: string[] = [];
  if (willKill) {
    const resolved = await resolveWorldWarCypherHuntWinner(
      tx,
      cypherBoss.huntId,
      cypherBoss.sideVillageId,
    );
    if (!resolved.rowsAffected)
      throw new Error("World War Cypher winner was not recorded");
    if (clampedRecovery > 0) {
      await updateActingWorldWarParticipant(
        tx,
        cypherBoss.warId,
        cypherBoss.sideVillageId,
        clampedRecovery,
        0,
      );
    }
    newlyZeroVillageIds = await damageWorldWarRivals(
      tx,
      cypherBoss.warId,
      living,
      cypherBoss.sideVillageId,
      rules.cypherHuntDamage,
    );
  }
  return {
    captured: willKill,
    damage: creditDamage,
    recovery: clampedRecovery,
    newlyZeroVillageIds,
  };
};

/** Resolve an expired World War camp: unique highest living scorer damages all other living sides. */
export const resolveWorldWarCamp = async (client: DrizzleClient, camp: WarCamp) => {
  // Keep the claim, winner selection and damage together. Elimination needs the
  // pre-hit health of exactly the living sides that took damage.
  const newlyZeroVillageIds = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const claimed = await claimWorldWarCampResolution(tx, camp.id);
      if (claimed.rowsAffected === 0) return [];

      const [warRow] = await lockActiveWorldWar(tx, camp.warId, "update");
      if (!warRow) return [];
      const rules = resolveWorldWarRules(warRow.rules);
      const living = await selectAllLivingWarParticipantsForUpdate(tx, camp.warId, {
        campId: camp.id,
      });
      if (living.length < 2) return [];

      const highScore = Math.max(...living.map((p) => p.score ?? 0));
      const [top, tied] = living.filter((p) => p.score === highScore);
      if (!top || tied || highScore <= 0) return [];

      return damageWorldWarRivals(
        tx,
        camp.warId,
        living,
        top.villageId,
        rules.campDamage,
      );
    }),
  );

  if (newlyZeroVillageIds.length > 0) {
    await processWorldWarEliminationsAndCheckEnd(
      client,
      camp.warId,
      newlyZeroVillageIds,
      camp.endsAt,
    );
  }
};

/** Spawn a World War Cypher Hunt across all currently living participants with one shared boss template. */
export const spawnWorldWarCypherHunt = async (
  client: DrizzleClient,
  activeWar: War & {
    participants?: Pick<WarParticipant, "villageId" | "warHealth" | "eliminatedAt">[];
    warObjectives?: Pick<WarObjective, "sector" | "destroyed">[];
  },
  sectors: Pick<SectorType, "sector" | "villageId">[],
  homeSectors: number[],
  cypherBosses: { userId: string; maxHealth: number }[],
  startsAt: Date,
  endsAt: Date,
  dueAt = startsAt,
): Promise<boolean> => {
  const living = getLivingWorldWarParticipants(activeWar);
  if (living.length < 2 || !cypherBosses.length) return false;
  const objectiveSectors = (activeWar.warObjectives ?? [])
    .filter((o) => !o.destroyed)
    .map((o) => o.sector);
  const pickedSectors = selectWorldWarCypherHuntSectors(
    sectors,
    homeSectors,
    living.map((p) => p.villageId),
    living.length,
    objectiveSectors,
  );
  if (!pickedSectors || pickedSectors.length < living.length) return false;
  const boss = getRandomElement(cypherBosses);
  if (!boss) return false;
  const bossHp = Math.max(1, Math.round(boss.maxHealth));
  const huntId = `${activeWar.id}:${dueAt.getTime()}`;

  // The scheduler must never see a hunt without its participant rows. MySQL
  // cannot insert into both tables with one statement.
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const inserted = await insertWorldWarCypherHunt(
        tx,
        activeWar.id,
        startsAt,
        endsAt,
        dueAt,
      );
      if (inserted.rowsAffected === 0) return false;
      await insertWorldWarCypherHuntParticipants(
        tx,
        living.map((p, idx) => ({
          huntId,
          villageId: p.villageId,
          sector: pickedSectors[idx]!,
          bossId: boss.userId,
          bossMaxHealth: bossHp,
        })),
      );
      return true;
    }),
  );
};

/**
 * Apply one UTC 00:00 daily reset drain for a World War.
 * - First partial UTC day (`combatStartedAt > resetAt - 24h`): flat `rules.dailyDecay` (400) grace.
 * - Every full UTC day: `rules.dailyDecay` (400) if `>= rules.dailyKillQuota` (10) PvP kills,
 *   otherwise `rules.dailyInactivityDecay` (3,000).
 * Idempotent per UTC day via `WarActionReceipt(id = "world-war-reset:${warId}:${dayIso}")`.
 */
export const applyWorldWarDailyReset = async (
  client: DrizzleClient,
  activeWar: War,
  previousResetAt: Date,
  resetAt: Date,
  cypherHuntId?: string,
) => {
  if (
    activeWar.type !== "WORLD_WAR" ||
    !activeWar.rules ||
    !activeWar.combatStartedAt ||
    activeWar.endedAt ||
    activeWar.status !== "ACTIVE"
  ) {
    return;
  }
  const rules = resolveWorldWarRules(activeWar.rules);
  const previousMidnight = new Date(resetAt.getTime() - DAY_S * 1000);
  const isPartialFirstDay =
    new Date(activeWar.combatStartedAt).getTime() > previousMidnight.getTime();
  const receiptId = `world-war-reset:${activeWar.id}:${getUtcDayKey(resetAt)}`;

  // The receipt insert and the health and reset-time updates must commit together
  // so a retry can neither skip a day nor charge a second drain.
  const outcome = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const receipt = cypherHuntId
        ? await insertWorldWarResetForActiveHunt(
            tx,
            receiptId,
            activeWar.id,
            cypherHuntId,
          )
        : await insertWarActionReceiptForApplyObjectiveWarAction(
            tx,
            { id: receiptId },
            activeWar,
          );
      if (receipt.rowsAffected === 0) return null;

      const [warRow] = await lockActiveWorldWar(tx, activeWar.id, "update");
      if (
        !warRow ||
        warRow.lastTokenReductionAt.getTime() !== previousResetAt.getTime()
      ) {
        return null;
      }

      const living = await selectAllLivingWarParticipantsForUpdate(tx, activeWar.id, {
        includeDailyKills: true,
      });
      if (living.length < 2) return null;

      const day = getUtcDayKey(previousMidnight);
      const updates = living.map((p) => {
        const kills = p.killsByDay?.[day] ?? 0;
        const drain =
          isPartialFirstDay || kills >= rules.dailyKillQuota
            ? rules.dailyDecay
            : rules.dailyInactivityDecay;
        return {
          villageId: p.villageId,
          newHealth: Math.max(0, p.warHealth - drain),
        };
      });

      await updateWorldWarParticipantsHealthBatch(tx, activeWar.id, updates);
      // Persist the tie-break before losing the pre-drain standings. A retry
      // can finish settlement using only the committed war and participant rows.
      let winnerId: string | null = null;
      if (updates.every((u) => u.newHealth === 0)) {
        const maxHp = Math.max(...living.map((p) => p.warHealth));
        const leaders = living.filter((p) => p.warHealth === maxHp);
        if (leaders.length > 1) {
          const [first, second] = leaders
            .map((p) => ({
              villageId: p.villageId,
              kills: Object.values(p.killsByDay ?? {}).reduce(
                (sum, count) => sum + count,
                0,
              ),
            }))
            .sort((a, b) => b.kills - a.kills);
          if (first && first.kills !== second?.kills) winnerId = first.villageId;
        } else {
          winnerId = leaders[0]?.villageId ?? null;
        }
      }
      const advanced = await advanceWorldWarResetTimestamp(
        tx,
        activeWar.id,
        previousResetAt,
        resetAt,
        winnerId,
      );
      if (!advanced.rowsAffected) throw new Error("World War reset timestamp changed");
      return { updates };
    }),
  );

  if (!outcome) return;

  const zeroed = outcome.updates
    .filter((u) => u.newHealth <= 0)
    .map((u) => u.villageId);
  if (zeroed.length > 0) {
    await processWorldWarEliminationsAndCheckEnd(client, activeWar.id, zeroed, resetAt);
  }
};

/** Stable sorting keeps camp outcomes ahead of a reset at the same instant. */
export const fetchDueWarEvents = async (
  client: DrizzleClient,
  activeWar: War,
  cutoff: number,
  preloadedCamps?: WarCamp[],
) => {
  const camps =
    preloadedCamps ??
    (await listWarCampForSettleObjectiveWarSchedule(client, activeWar, cutoff));
  const events: ({ at: Date; camp: WarCamp } | { at: Date; previousResetAt: Date })[] =
    [];
  for (const camp of camps) {
    if (camp.endsAt.getTime() <= cutoff) events.push({ at: camp.endsAt, camp });
  }
  let previousResetAt = activeWar.lastTokenReductionAt;
  let at =
    activeWar.type === "WORLD_WAR"
      ? nextUtcDayAt(previousResetAt)
      : secondsFromDate(DAY_S, previousResetAt);
  while (at.getTime() <= cutoff) {
    events.push({ at, previousResetAt });
    previousResetAt = at;
    at = secondsFromDate(DAY_S, at);
  }
  return events.sort((a, b) => a.at.getTime() - b.at.getTime());
};

/** Replay due World War camps and UTC 00:00 daily resets in exact chronological order. */
export const settleWorldWarSchedule = async (
  client: DrizzleClient,
  activeWar: War,
  now = new Date(),
  preloadedCamps?: WarCamp[],
) => {
  if (
    activeWar.type !== "WORLD_WAR" ||
    !activeWar.rules ||
    !activeWar.combatStartedAt ||
    activeWar.endedAt ||
    activeWar.status !== "ACTIVE"
  ) {
    return;
  }
  const cutoff = now.getTime();
  const events = await fetchDueWarEvents(client, activeWar, cutoff, preloadedCamps);
  for (const event of events) {
    if ("camp" in event) {
      await resolveWorldWarCamp(client, event.camp);
    } else {
      await applyWorldWarDailyReset(client, activeWar, event.previousResetAt, event.at);
    }
  }
};

/** Idempotently eliminate a defeated or disbanded World War participant, applying its structure cap and cooldown immediately. */
export const eliminateWorldWarParticipant = async (
  client: DrizzleClient,
  warId: string,
  villageId: string,
  rules: WorldWarRules,
  at: Date,
  placement: number,
  villageName?: string,
) => {
  const penaltyEnd = secondsFromDate(rules.defeatPenaltyDays * DAY_S, at);
  const cooldownEnd = secondsFromDate(rules.defeatCooldownDays * DAY_S, at);
  // Structure and player rows may be absent. The delivery marker must commit
  // with every applicable penalty even when one of the updates matches no rows.
  const delivered = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const claimed = await claimWorldWarParticipantElimination(
        tx,
        warId,
        villageId,
        at,
        placement,
      );
      if (!claimed.rowsAffected) return false;
      await applyWorldWarDefeatStructureCap(
        tx,
        villageId,
        rules.defeatPenaltyLevelCap,
        at,
        penaltyEnd,
      );
      await applyWorldWarDefeatCooldown(tx, villageId, at, cooldownEnd);
      await clearEliminatedParticipantUserState(tx, warId, villageId);
      await deleteUnfinishedWarQuests(tx, { villageIds: [villageId] });
      return true;
    }),
  );
  if (!delivered) return false;
  const runAfterCommit = worldWarFollowUp("World War elimination follow-up failed", {
    warId,
    villageId,
  });
  await Promise.all([
    runAfterCommit("queue cleanup", () =>
      teardownUnclaimedQueues(client, {
        warIds: [warId],
        villageIds: [villageId],
        cypherVillageId: villageId,
      }),
    ),
    villageName &&
      runAfterCommit("announcement", () =>
        announceWorldWar(
          client,
          [villageId],
          `${villageName} has been eliminated from the World War! ${describeWorldWarDefeat(rules)}`,
        ),
      ),
  ]);
  return true;
};

/** Eliminate newly zeroed participants and settle the World War if <= 1 survivor remains. */
export const processWorldWarEliminationsAndCheckEnd = async (
  client: DrizzleClient,
  warId: string,
  candidateVillageIds: string[],
  at: Date,
) => {
  const saved = await fetchActiveWar(client, warId);
  if (saved?.type !== "WORLD_WAR") return;
  await handleWorldWarEnd(saved, client, { endedAt: at, candidateVillageIds });
};

/** Close a World War with at most one survivor and record the configured rewards for delivery. */
export const handleWorldWarEnd = async (
  activeWar: FetchActiveWarsReturnType,
  client: DrizzleClient,
  options: { endedAt?: Date; candidateVillageIds?: string[] } = {},
): Promise<FetchActiveWarsReturnType> => {
  let current = activeWar;
  // Settle an elimination at its event time without replaying later resets.
  if (
    !options.endedAt &&
    current.status === "ACTIVE" &&
    !current.endedAt &&
    current.combatStartedAt &&
    Date.now() >= nextUtcDayAt(current.lastTokenReductionAt).getTime()
  ) {
    await settleWorldWarSchedule(client, current);
    current = ((await fetchSettlementWar(client, current.id)) ??
      current) as FetchActiveWarsReturnType;
  }

  if (current.status !== "ACTIVE" || current.endedAt) {
    await finishWorldWarSettlement(client, current);
    return current;
  }

  const rules = resolveWorldWarRules(current.rules);
  const participants = current.participants ?? [];
  // Account deletion can disband the last member's faction during a war.
  // Keep its placement, but a missing village cannot receive a victory payout.
  const living = getLivingWorldWarParticipants(current).filter((p) => p.village);
  const endedAt = options.endedAt ?? new Date();

  const unpenalized = participants.filter((p) => !p.penaltyAppliedAt);
  const eliminate = (losers: typeof participants, placement: number) =>
    Promise.all(
      losers.map((p) =>
        eliminateWorldWarParticipant(
          client,
          current.id,
          p.villageId,
          rules,
          endedAt,
          placement,
          p.village?.name,
        ),
      ),
    );

  if (living.length >= 2) {
    // Concurrent attacks settle their own defeats. A disbandment requires a full sweep.
    const hasDisbandedFaction = unpenalized.some((p) => !p.village);
    const candidates = hasDisbandedFaction ? undefined : options.candidateVillageIds;
    const defeated = unpenalized.filter(
      (p) =>
        (!p.village || p.warHealth <= 0) &&
        (!candidates || candidates.includes(p.villageId)),
    );
    if (!defeated.length) return current;
    await eliminate(defeated, living.length + defeated.length);
    if (hasDisbandedFaction) {
      return (await fetchSettlementWar(client, current.id)) ?? current;
    }
    return current;
  }

  // A pre-drain tie-break is payable only while the winner still exists.
  const winner =
    living[0] ??
    participants.find((p) => p.villageId === current.winnerVillageId && p.village);
  const winnerId = winner?.villageId ?? null;

  const losers = unpenalized.filter((p) => p.villageId !== winnerId);
  await eliminate(losers, winnerId ? 2 : 1);

  const isDraw = !winnerId;
  const status: "COMPLETED" | "DRAW" = isDraw ? "DRAW" : "COMPLETED";
  const rewardMultiplier = rules.rewardMultiplier;
  const winnerTokens = isDraw ? 0 : WAR_VICTORY_TOKEN_BONUS * rewardMultiplier;
  const winnerCooldown = secondsFromDate(rules.winnerCooldownDays * DAY_S, endedAt);
  const villageIds = participants.map((p) => p.villageId);
  const winnerName = winner?.village?.name ?? "Unknown";

  const settlement: WarSettlement = {
    villageIds,
    winningVillageIds: winnerId ? [winnerId] : [],
    warIds: [current.id],
    winnerVillageId: winnerId,
    rewardMultiplier,
    notificationContent: isDraw
      ? "World War has ended in a draw."
      : `World War has ended! ${winnerName} is victorious and receives ${winnerTokens.toLocaleString()} tokens, +${WAR_WINNING_BOOST_REGEN_PERC * rewardMultiplier}% regen, +${WAR_WINNING_BOOST_TRAINING_PERC * rewardMultiplier}% training, and +${WAR_VICTORY_STRUCTURE_BOOST_LEVELS * rewardMultiplier} structure levels!`,
    boostsDelivered: isDraw,
    structuresDelivered: isDraw,
    warehouseDelivered: true,
    notified: false,
  };

  const claimed = await retryOnDeadlock(() =>
    claimWorldWarSettlement(client, {
      warId: current.id,
      status,
      winnerVillageId: winnerId,
      winnerTokens,
      winnerCooldown,
      endedAt,
      settlement,
    }),
  );

  if (claimed.rowsAffected > 0) {
    current = {
      ...current,
      status,
      winnerVillageId: winnerId,
      endedAt,
      settlement,
      settlementPending: true,
    };
    notifyWarVillages(client, villageIds, current.id);
    const saved = await fetchSettlementWar(client, current.id).catch((error) => {
      logError(error, "Failed to load World War settlement receipt", {
        warId: current.id,
      });
    });
    if (saved) {
      current = saved as FetchActiveWarsReturnType;
      await finishWorldWarSettlement(client, current);
    }
    return current;
  }

  const saved = await fetchSettlementWar(client, current.id);
  if (saved) {
    current = saved as FetchActiveWarsReturnType;
    await finishWorldWarSettlement(client, current);
  }
  return current;
};

/** Resume pending victory boosts, cleanup and notifications from the World War settlement receipt. */
export const finishWorldWarSettlement = async (
  client: DrizzleClient,
  endedWar: War,
) => {
  const receipt = endedWar.settlement;
  if (!receipt || !endedWar.endedAt || !endedWar.settlementPending) return;
  const endedAt = endedWar.endedAt;
  const cutoff = new Date(receipt.cleanupCutoff ?? endedAt.getTime());
  const winnerId = receipt.winnerVillageId ?? endedWar.winnerVillageId ?? null;
  const rewardMultiplier =
    receipt.rewardMultiplier ?? resolveWorldWarRules(endedWar.rules).rewardMultiplier;
  const trainBoostNames = winnerId ? [`war-${winnerId}-train`] : [];
  const boostNames = winnerId ? [`war-${winnerId}-regen`, `war-${winnerId}-train`] : [];
  const boostEnd = secondsFromDate(WAR_WINNING_BOOST_DAYS * DAY_S, endedAt);
  const structureEnd = secondsFromDate(
    WAR_VICTORY_STRUCTURE_BOOST_DAYS * DAY_S,
    endedAt,
  );

  try {
    if (!receipt.boostsDelivered && boostNames.length > 0) {
      await retryOnDeadlock(() =>
        insertGameSettingForFinishWarSettlement(client, boostNames),
      );
    }

    // The first committed range certifies that active-war admissions closed,
    // events and missions were cleared and the feed entry was published.
    const announcementStarted =
      receipt.boostsDelivered &&
      receipt.structuresDelivered &&
      (receipt.notificationCursor !== undefined || receipt.notified);
    const writes = await Promise.allSettled([
      ...(announcementStarted
        ? []
        : [
            resolveWarCampsForCancelledWars(client, [endedWar.id], endedAt),
            resolveWarCypherHuntsForCancelledWars(client, [endedWar.id], endedAt),
            retryOnDeadlock(() => clearWarMissionsForWars(client, [endedWar.id])),
            retryOnDeadlock(() =>
              insertNotificationForFinishWarSettlement(client, endedWar, receipt),
            ),
          ]),
      // Mission Hall stamps attempts before writing them without a war lock.
      retryOnDeadlock(() => deleteUnfinishedWarQuests(client, receipt, cutoff)),
      !receipt.boostsDelivered && winnerId
        ? retryOnDeadlock(() =>
            deliverWorldWarVictoryBoosts(
              client,
              endedWar.id,
              boostNames,
              trainBoostNames,
              rewardMultiplier,
              boostEnd,
            ),
          ).then(() =>
            // Victory boosts have committed. The 30-second TTL bounds stale settings.
            invalidateGameSettings().catch(() => undefined),
          )
        : Promise.resolve(),
      !receipt.structuresDelivered && winnerId
        ? retryOnDeadlock(() =>
            deliverWorldWarVictoryStructures(
              client,
              endedWar.id,
              winnerId,
              rewardMultiplier,
              endedAt,
              structureEnd,
            ),
          )
        : Promise.resolve(),
    ]);
    const failed = writes.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;

    if (!receipt.notified) {
      const delivered = await deliverWorldWarAnnouncement(client, receipt.villageIds, {
        warId: endedWar.id,
        notificationCursor: receipt.notificationCursor,
      });
      if (!delivered) return;
    }

    await Promise.all([
      retryOnDeadlock(() => updateUserDataForFinishWarSettlement2(client, receipt)),
      teardownUnclaimedQueues(client, {
        warIds: [endedWar.id],
        villageIds: receipt.villageIds,
        cleanupCutoff: cutoff,
      }),
    ]);
    await retryOnDeadlock(() => updateWarForFinishWarSettlement(client, endedWar));
    endedWar.settlementPending = false;
  } catch (error) {
    logError(error, "Failed to finish World War settlement delivery", {
      warId: endedWar.id,
    });
  }
};
