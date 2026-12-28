import { and, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  WAR_ESPIONAGE_TARGET,
  WAR_VICTORY_STRUCTURE_BOOST_DAYS,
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
import { userData, war } from "@/drizzle/schema";
import type { CompleteBattle } from "@/libs/combat/types";
import {
  getLivingWorldWarParticipants,
  isWorldWarEligibleVillage,
  selectWorldWarCypherHuntSectors,
  selectWorldWarObjectives,
} from "@/libs/objectiveWar";
import {
  clearWarMissionsForWars,
  deleteMpvpBattleQueueForFinishWarSettlement,
  deleteWarAllyForAdminEndWar,
  deleteWarForAdminEndWar,
  deleteWarKillForAdminEndWar,
  executeRowsForFinishWarSettlement5,
  executeRowsForFinishWarSettlement6,
  fetchSettlementWar,
  insertGameSettingForFinishWarSettlement,
  insertNotificationForFinishWarSettlement,
  insertWarActionReceiptForApplyObjectiveWarAction,
  insertWarKillForApplyObjectiveWarAction,
  listWarCampForSettleObjectiveWarSchedule,
  updateUserDataForFinishWarSettlement2,
  updateWarForFinishWarSettlement,
  updateWarMercenaryForFinishWarSettlement,
  upsertWarContributionDeltas,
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
  damageWorldWarParticipant,
  damageWorldWarParticipantsExcept,
  deductWorldWarCypherBossHp,
  deleteWarCampScoresByCampIds,
  deleteWarCampsByWarId,
  deleteWarCypherHuntParticipantsByHuntIds,
  deleteWarCypherHuntsByWarId,
  deleteWarObjectivesByWarId,
  deleteWarParticipantsByWarId,
  deliverWorldWarVictoryBoosts,
  deliverWorldWarVictoryStructures,
  findActiveWorldWar,
  findEligibleWorldWarActor,
  findOpenWarCampForUpdate,
  healWorldWarCypherEnemyBoss,
  incrementUnreadNotificationsForVillages,
  insertActionLogForWorldWar,
  insertWarObjectives,
  insertWarParticipants,
  insertWorldWarCypherHunt,
  insertWorldWarCypherHuntParticipants,
  insertWorldWarNotification,
  insertWorldWarRow,
  listAllSectorsForWorldWar,
  listCampIdsByWarId,
  listCypherHuntIdsByWarIds,
  listGameSettingForFetchWorldWarRules,
  listLivingWarCampScores,
  listPendingWarDeclarationVotes,
  listUnclaimedQueuesForEliminatedVillage,
  listUnclaimedQueuesForWarCleanup,
  listWarParticipants,
  lockActiveWarsForWorldWarCancellation,
  markWorldWarNotified,
  rejectPendingWarDeclarationVotes,
  resolveWarCampsForCancelledWars,
  resolveWarCypherHuntsForCancelledWars,
  resolveWorldWarCypherHuntWinner,
  selectActiveWorldWarForUpdate,
  selectAllLivingWarParticipantsForUpdate,
  selectAllVillagesForUpdate,
  selectDailyWarKillsByVillage,
  selectTotalWarKillsByVillage,
  selectWarObjectiveForUpdate,
  selectWarParticipantsForUpdate,
  selectWorldWarCypherBossForUpdate,
  updateActingWorldWarParticipant,
  updateWorldWarActionReceipt,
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
import { DAY_S, periodStart, secondsFromDate } from "@/utils/time";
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
  queues: { id: string }[],
  cutoff?: Date,
) => {
  if (!queues.length) return;
  // Waking players and deleting seats must commit together to retain a retry path.
  await retryOnDeadlock(() =>
    client.transaction((tx) => teardownQueuesInTransaction(tx, queues, cutoff)),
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
  await executeRowsForFinishWarSettlement5(tx, and(match, isNull(userData.battleId)));
  await executeRowsForFinishWarSettlement6(tx, match);
  await deleteMpvpBattleQueueForFinishWarSettlement(tx, match);
};

const announceWorldWar = async (
  client: DrizzleClient,
  villageIds: string[],
  content: string,
) => {
  const announcement = await insertWorldWarNotification(client, content);
  await retryOnDeadlock(() =>
    incrementUnreadNotificationsForVillages(
      client,
      villageIds,
      Number(announcement.insertId),
    ),
  );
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
      const pendingVotes = await listPendingWarDeclarationVotes(tx);

      if (cancelledWarIds.length > 0) {
        await cancelWarsForWorldWar(tx, cancelledWarIds, now);
        await closeWarAlliesForCancelledWars(tx, cancelledWarIds, now);
        await closeWarMercenariesForCancelledWars(tx, cancelledWarIds, now);
        await resolveWarCampsForCancelledWars(tx, cancelledWarIds, now);
        await resolveWarCypherHuntsForCancelledWars(tx, cancelledWarIds, now);
        await clearWarMissionsForWars(tx, cancelledWarIds);
      }
      await cancelPendingAllianceAndWarAllyRequests(tx);
      if (pendingVotes.length > 0) {
        await rejectPendingWarDeclarationVotes(
          tx,
          pendingVotes.map((v) => v.id),
          now,
        );
      }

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

  // Post-commit cleanup and broadcasts (safe to fail without rolling back the committed World War).
  try {
    const huntIds = outcome.cancelledWarIds.length
      ? (await listCypherHuntIdsByWarIds(client, outcome.cancelledWarIds)).map(
          (h) => h.id,
        )
      : [];
    const staleQueues = await listUnclaimedQueuesForWarCleanup(client, {
      huntIds,
      villageIds: outcome.participantIds,
    });
    await teardownUnclaimedQueues(client, staleQueues);

    const announcement = `WORLD WAR HAS BEGUN! All ${outcome.participantCount} villages and factions are now locked in free-for-all combat with ${frozenRules.townhallHp.toLocaleString()} townhall HP and ${outcome.shrinesPerSide} temporary shrines each!`;
    await Promise.all([
      insertActionLogForWorldWar(client, adminUserId, warId, "Triggered World War", [
        `Triggered World War (${outcome.participantCount} participants, ${outcome.cancelledWarIds.length} active wars cancelled, ${outcome.objectiveCount} objectives)`,
      ]),
      announceWorldWar(client, outcome.participantIds, announcement),
    ]);
    notifyWarVillages(client, outcome.participantIds, warId);
  } catch (error) {
    logError(error, "Post-commit World War trigger cleanup/notification failed", {
      warId,
    });
  }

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
  activeWar: { id: string; participants?: { villageId: string }[] },
) => {
  // Queue wakes, dependent deletes and the audit insert cannot share one statement.
  // Elimination penalties already delivered to settlements retain their original expiry.
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const [locked] = await selectActiveWorldWarForUpdate(tx, activeWar.id);
      if (!locked) return false;
      const camps = await listCampIdsByWarId(tx, activeWar.id);
      const hunts = await listCypherHuntIdsByWarIds(tx, [activeWar.id]);
      const huntIds = hunts.map((hunt) => hunt.id);
      const queues = await listUnclaimedQueuesForWarCleanup(tx, {
        huntIds,
        villageIds: activeWar.participants?.map((p) => p.villageId) ?? [],
      });
      await teardownQueuesInTransaction(tx, queues);
      await deleteWarCampScoresByCampIds(
        tx,
        camps.map((camp) => camp.id),
      );
      await deleteWarCypherHuntParticipantsByHuntIds(tx, huntIds);
      await deleteWarCampsByWarId(tx, activeWar.id);
      await deleteWarCypherHuntsByWarId(tx, activeWar.id);
      await deleteWarObjectivesByWarId(tx, activeWar.id);
      await deleteWarParticipantsByWarId(tx, activeWar.id);
      await deleteWarKillForAdminEndWar(tx, { warId: activeWar.id });
      await deleteWarAllyForAdminEndWar(tx, { warId: activeWar.id });
      await updateWarMercenaryForFinishWarSettlement(tx, new Date(), activeWar);
      await clearWarMissionsForWars(tx, [activeWar.id]);
      await deleteWarForAdminEndWar(tx, { warId: activeWar.id });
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
  action: {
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
    cypherHuntId?: string;
    cypherProgress?: number;
    cypherEnemyBossHealPercent?: number;
    kills?: (typeof warKill.$inferInsert)[];
    claim?: (tx: DrizzleClient) => Promise<boolean>;
  },
) => {
  if (!activeWar.rules) return false;
  const rules = resolveWorldWarRules(activeWar.rules);
  const rejected = new Error("World War action prerequisites changed");

  const result = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      if (action.claim && !(await action.claim(tx))) return null;

      const receiptInsert = await insertWarActionReceiptForApplyObjectiveWarAction(
        tx,
        action,
        activeWar,
      );
      if (receiptInsert.rowsAffected === 0) throw rejected;

      const [warRow] = await selectActiveWorldWarForUpdate(tx, activeWar.id);
      if (!warRow || !warRow.combatStartedAt || warRow.combatStartedAt > new Date()) {
        throw rejected;
      }

      const [actor] = await findEligibleWorldWarActor(
        tx,
        action.userId,
        action.sideVillageId,
      );
      if (!actor) throw rejected;

      let lockedObjective: WarObjective | undefined;
      if (action.objectiveSector !== undefined) {
        const [obj] = await selectWarObjectiveForUpdate(
          tx,
          activeWar.id,
          action.objectiveSector,
        );
        lockedObjective = obj;
      }

      const lockIds = [action.sideVillageId];
      if (action.targetVillageId) lockIds.push(action.targetVillageId);
      if (lockedObjective && lockedObjective.villageId !== action.sideVillageId) {
        lockIds.push(lockedObjective.villageId);
      }
      const lockedParticipants = await selectWarParticipantsForUpdate(
        tx,
        activeWar.id,
        lockIds,
      );
      const actingParticipant = lockedParticipants.find(
        (p) => p.villageId === action.sideVillageId,
      );
      if (
        !actingParticipant ||
        actingParticipant.eliminatedAt ||
        actingParticipant.warHealth <= 0
      ) {
        throw rejected;
      }

      const targetParticipant = action.targetVillageId
        ? lockedParticipants.find((p) => p.villageId === action.targetVillageId)
        : undefined;
      if (
        action.targetVillageId &&
        (!targetParticipant ||
          targetParticipant.eliminatedAt ||
          targetParticipant.warHealth <= 0)
      ) {
        throw rejected;
      }

      if (action.camp) {
        const [openCamp] = await findOpenWarCampForUpdate(
          tx,
          action.camp.id,
          activeWar.id,
        );
        if (!openCamp) throw rejected;
      }

      // Check shrine damage eligibility
      let canDamageShrine = false;
      let objectiveOwnerParticipant: WarParticipant | undefined;
      if (lockedObjective && action.shrineDamage) {
        objectiveOwnerParticipant = lockedParticipants.find(
          (p) => p.villageId === lockedObjective!.villageId,
        );
        const ownerAlive = Boolean(
          objectiveOwnerParticipant &&
            !objectiveOwnerParticipant.eliminatedAt &&
            objectiveOwnerParticipant.warHealth > 0,
        );
        const revealed = actingParticipant.espionage >= WAR_ESPIONAGE_TARGET;
        canDamageShrine =
          lockedObjective.isTemporary &&
          revealed &&
          ownerAlive &&
          lockedObjective.villageId !== action.sideVillageId &&
          !lockedObjective.destroyed &&
          lockedObjective.hp > 0;
      }
      if (
        action.objectiveSector !== undefined &&
        action.damage === undefined &&
        !canDamageShrine
      ) {
        throw rejected;
      }

      const appliedShrineDamage =
        canDamageShrine && lockedObjective && action.shrineDamage
          ? Math.min(lockedObjective.hp, action.shrineDamage)
          : 0;
      const willDestroy =
        canDamageShrine &&
        Boolean(
          lockedObjective &&
            action.shrineDamage &&
            lockedObjective.hp <= action.shrineDamage,
        );

      // Compute clamped HP deltas per affected target participant.
      let pvpDamageApplied = 0;
      let objectiveDamageApplied = 0;
      const newlyZeroVillageIds: string[] = [];

      if (targetParticipant && action.damage && action.damage > 0) {
        pvpDamageApplied = Math.min(targetParticipant.warHealth, action.damage);
      }
      if (willDestroy && objectiveOwnerParticipant) {
        const remainingAfterPvp =
          objectiveOwnerParticipant.villageId === targetParticipant?.villageId
            ? Math.max(0, objectiveOwnerParticipant.warHealth - pvpDamageApplied)
            : objectiveOwnerParticipant.warHealth;
        objectiveDamageApplied = Math.min(remainingAfterPvp, rules.objectiveDamage);
      }

      const totalDamageApplied = pvpDamageApplied + objectiveDamageApplied;
      const clampedRecovery = Math.min(
        actingParticipant.warHealthMax - actingParticipant.warHealth,
        action.recovery ?? 0,
      );

      await updateWorldWarActionReceipt(tx, action.id, {
        damage: totalDamageApplied,
        recovery: clampedRecovery,
        shrineDamage: appliedShrineDamage,
        captured: willDestroy,
        actingVillageId: action.sideVillageId,
        targetVillageId:
          action.targetVillageId ?? objectiveOwnerParticipant?.villageId ?? null,
      });

      await upsertWarContributionDeltas(tx, [
        {
          warId: activeWar.id,
          userId: action.userId,
          damage: totalDamageApplied,
          recovery: clampedRecovery,
        },
      ]);

      if (clampedRecovery > 0 || (action.espionage ?? 0) > 0) {
        await updateActingWorldWarParticipant(
          tx,
          activeWar.id,
          action.sideVillageId,
          clampedRecovery,
          action.espionage ?? 0,
        );
      }

      if (targetParticipant && pvpDamageApplied > 0) {
        await damageWorldWarParticipant(
          tx,
          activeWar.id,
          targetParticipant.villageId,
          pvpDamageApplied,
        );
        if (targetParticipant.warHealth - pvpDamageApplied <= 0) {
          newlyZeroVillageIds.push(targetParticipant.villageId);
        }
      }

      if (lockedObjective && appliedShrineDamage > 0) {
        await updateWorldWarObjectiveHp(
          tx,
          activeWar.id,
          lockedObjective.sector,
          appliedShrineDamage,
          willDestroy,
        );
        if (willDestroy && objectiveOwnerParticipant && objectiveDamageApplied > 0) {
          await damageWorldWarParticipant(
            tx,
            activeWar.id,
            objectiveOwnerParticipant.villageId,
            objectiveDamageApplied,
          );
          const remaining =
            objectiveOwnerParticipant.villageId === targetParticipant?.villageId
              ? objectiveOwnerParticipant.warHealth -
                pvpDamageApplied -
                objectiveDamageApplied
              : objectiveOwnerParticipant.warHealth - objectiveDamageApplied;
          if (remaining <= 0) {
            newlyZeroVillageIds.push(objectiveOwnerParticipant.villageId);
          }
        }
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

      if (action.kills?.length) {
        await insertWarKillForApplyObjectiveWarAction(tx, { kills: action.kills });
      }

      return { newlyZeroVillageIds: [...new Set(newlyZeroVillageIds)] };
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
      new Date(),
    );
  }
  return true;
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
  // Personal war points stay capped at 1x cypherHuntDamage rather than multiplying by rival count.
  const creditDamage = willKill ? rules.cypherHuntDamage : 0;
  const clampedRecovery = willKill
    ? Math.min(row.ownWarHealthMax - row.ownWarHealth, rules.cypherHuntHealing)
    : 0;

  const claimed = await updateWorldWarActionReceipt(tx, receiptId, {
    damage: creditDamage,
    recovery: clampedRecovery,
    shrineDamage: 0,
    captured: willKill,
    actingVillageId: cypherBoss.sideVillageId,
    targetVillageId: null,
  });

  if (!claimed.rowsAffected)
    throw new Error("World War Cypher receipt was not claimed");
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
    const living = await selectAllLivingWarParticipantsForUpdate(tx, cypherBoss.warId);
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
    await damageWorldWarParticipantsExcept(
      tx,
      cypherBoss.warId,
      cypherBoss.sideVillageId,
      rules.cypherHuntDamage,
    );
    newlyZeroVillageIds = living
      .filter(
        (p) =>
          p.villageId !== cypherBoss.sideVillageId &&
          p.warHealth - rules.cypherHuntDamage <= 0,
      )
      .map((p) => p.villageId);
  }
  return {
    captured: willKill,
    damage: creditDamage,
    recovery: clampedRecovery,
    newlyZeroVillageIds,
  };
};

/** Queue teardown and settlement of eliminated villages require a committed hunt winner. */
export const finishWorldWarCypherHunt = async (
  client: DrizzleClient,
  cypherBoss: NonNullable<CompleteBattle["extraState"]["cypherBoss"]>,
  newlyZeroVillageIds: string[],
) => {
  const staleQueues = await listUnclaimedQueuesForWarCleanup(client, {
    huntIds: [cypherBoss.huntId],
  });
  await teardownUnclaimedQueues(client, staleQueues);
  if (newlyZeroVillageIds.length > 0) {
    await processWorldWarEliminationsAndCheckEnd(
      client,
      cypherBoss.warId,
      newlyZeroVillageIds,
      new Date(),
    );
  }
};

/** Resolve an expired World War camp: unique highest living scorer damages all other living sides. */
export const resolveWorldWarCamp = async (client: DrizzleClient, camp: WarCamp) => {
  // Keep the claim, winner selection and damage together. Elimination needs the
  // pre-hit health of exactly the living sides that took damage.
  const outcome = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const claimed = await claimWorldWarCampResolution(tx, camp.id);
      if (claimed.rowsAffected === 0) return { newlyZeroVillageIds: [] as string[] };

      const [warRow] = await selectActiveWorldWarForUpdate(tx, camp.warId);
      if (!warRow) return { newlyZeroVillageIds: [] as string[] };
      const rules = resolveWorldWarRules(warRow.rules);
      const living = await selectAllLivingWarParticipantsForUpdate(tx, camp.warId);
      if (living.length < 2) return { newlyZeroVillageIds: [] as string[] };

      const scores = await listLivingWarCampScores(tx, camp.id, camp.warId);
      const top = scores[0];
      const second = scores[1];
      if (!top || top.score <= 0 || (second && second.score === top.score)) {
        return { newlyZeroVillageIds: [] as string[] };
      }

      await damageWorldWarParticipantsExcept(
        tx,
        camp.warId,
        top.villageId,
        rules.campDamage,
      );
      const newlyZeroVillageIds = living
        .filter(
          (p) => p.villageId !== top.villageId && p.warHealth - rules.campDamage <= 0,
        )
        .map((p) => p.villageId);
      return { newlyZeroVillageIds };
    }),
  );

  if (outcome.newlyZeroVillageIds.length > 0) {
    await processWorldWarEliminationsAndCheckEnd(
      client,
      camp.warId,
      outcome.newlyZeroVillageIds,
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
  const receiptId = `world-war-reset:${activeWar.id}:${resetAt.toISOString().slice(0, 10)}`;

  const killRows = isPartialFirstDay
    ? []
    : await selectDailyWarKillsByVillage(
        client,
        activeWar.id,
        previousMidnight,
        resetAt,
      );
  const killsByVillage = new Map(killRows.map((r) => [r.villageId, r.kills]));

  // The receipt insert and the health and reset-time updates must commit together
  // so a retry can neither skip a day nor charge a second drain.
  const outcome = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const receipt = await insertWarActionReceiptForApplyObjectiveWarAction(
        tx,
        { id: receiptId },
        activeWar,
      );
      if (receipt.rowsAffected === 0) return null;

      const [warRow] = await selectActiveWorldWarForUpdate(tx, activeWar.id);
      if (
        !warRow ||
        warRow.lastTokenReductionAt.getTime() !== previousResetAt.getTime()
      ) {
        return null;
      }

      const living = await selectAllLivingWarParticipantsForUpdate(tx, activeWar.id);
      if (living.length < 2) return null;

      const updates = living.map((p) => {
        const kills = killsByVillage.get(p.villageId) ?? 0;
        const drain = isPartialFirstDay
          ? rules.dailyDecay
          : kills >= rules.dailyKillQuota
            ? rules.dailyDecay
            : rules.dailyInactivityDecay;
        return {
          villageId: p.villageId,
          preDrainHealth: p.warHealth,
          newHealth: Math.max(0, p.warHealth - drain),
        };
      });

      await updateWorldWarParticipantsHealthBatch(tx, activeWar.id, updates);
      // Persist the tie-break before losing the pre-drain standings. A retry
      // can finish settlement using only the committed war and participant rows.
      let winnerId: string | null = null;
      if (updates.every((u) => u.newHealth === 0)) {
        const sortedByHp = [...updates].sort(
          (a, b) => b.preDrainHealth - a.preDrainHealth,
        );
        const maxHp = sortedByHp[0]!.preDrainHealth;
        const hpTied = sortedByHp.filter((s) => s.preDrainHealth === maxHp);
        if (hpTied.length === 1) {
          winnerId = hpTied[0]!.villageId;
        } else {
          const totalKills = await selectTotalWarKillsByVillage(tx, activeWar.id);
          const killMap = new Map(totalKills.map((k) => [k.villageId, k.kills]));
          const sortedByKills = hpTied
            .map((s) => ({ ...s, kills: killMap.get(s.villageId) ?? 0 }))
            .sort((a, b) => b.kills - a.kills);
          if (
            sortedByKills.length >= 2 &&
            sortedByKills[0]!.kills > sortedByKills[1]!.kills
          ) {
            winnerId = sortedByKills[0]!.villageId;
          }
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
  const survivors = outcome.updates.filter((u) => u.newHealth > 0);
  if (survivors.length === 0) {
    // Simultaneous wipe on the same reset: tie-break winner by pre-drain HP, then total kills, else DRAW.
    await handleWorldWarEndById(client, activeWar.id, resetAt);
  } else if (zeroed.length > 0) {
    await processWorldWarEliminationsAndCheckEnd(client, activeWar.id, zeroed, resetAt);
  }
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
  const camps =
    preloadedCamps ??
    (await listWarCampForSettleObjectiveWarSchedule(client, activeWar, cutoff));
  const events: { at: Date; camp?: WarCamp }[] = camps
    .filter((c) => c.endsAt.getTime() <= cutoff)
    .map((camp) => ({ at: camp.endsAt, camp }));

  // Enumerate every UTC 00:00 boundary strictly after lastTokenReductionAt and <= now.
  const startMidnight = periodStart("daily", activeWar.lastTokenReductionAt).getTime();
  for (let at = startMidnight + DAY_S * 1000; at <= cutoff; at += DAY_S * 1000) {
    if (at > activeWar.lastTokenReductionAt.getTime()) {
      events.push({ at: new Date(at) });
    }
  }
  events.sort((a, b) => a.at.getTime() - b.at.getTime());

  let previousResetAt = activeWar.lastTokenReductionAt;
  for (const event of events) {
    if (event.camp) {
      await resolveWorldWarCamp(client, event.camp);
    } else {
      await applyWorldWarDailyReset(client, activeWar, previousResetAt, event.at);
      previousResetAt = event.at;
    }
  }
};

/** Idempotently eliminate a defeated or disbanded World War participant, applying its level-1 cap and cooldown immediately. */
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
      return true;
    }),
  );
  if (!delivered) return false;
  try {
    const hunts = await listCypherHuntIdsByWarIds(client, [warId]);
    const queues = await listUnclaimedQueuesForEliminatedVillage(
      client,
      hunts.map((h) => h.id),
      villageId,
    );
    await teardownUnclaimedQueues(client, queues);
    if (villageName) {
      await announceWorldWar(
        client,
        [villageId],
        `${villageName} has been eliminated from the World War! Their buildings are reduced to level ${rules.defeatPenaltyLevelCap} for ${rules.defeatPenaltyDays} days.`,
      );
    }
  } catch (error) {
    logError(error, "Failed to clean up eliminated World War participant", {
      warId,
      villageId,
    });
  }
  return true;
};

/** Eliminate newly zeroed participants and settle the World War if <= 1 survivor remains. */
export const processWorldWarEliminationsAndCheckEnd = async (
  client: DrizzleClient,
  warId: string,
  candidateVillageIds: string[],
  at: Date,
) => {
  const saved = await fetchSettlementWar(client, warId);
  if (!saved || saved.type !== "WORLD_WAR" || saved.status !== "ACTIVE") return;
  const rules = resolveWorldWarRules(saved.rules);
  const participants = saved.participants ?? [];
  const living = participants.filter((p) => !p.eliminatedAt && p.warHealth > 0);
  if (!living.length || participants.some((p) => !p.village && !p.penaltyAppliedAt)) {
    await handleWorldWarEnd(saved, client, { endedAt: at });
    return;
  }
  const toEliminate = participants.filter(
    (p) =>
      candidateVillageIds.includes(p.villageId) &&
      p.warHealth <= 0 &&
      !p.penaltyAppliedAt,
  );
  // Placement for newly eliminated settlements equals living count + remaining uneliminated zeroed count.
  const placement = Math.max(2, living.length + toEliminate.length);
  await Promise.all(
    toEliminate.map((p) =>
      eliminateWorldWarParticipant(
        client,
        warId,
        p.villageId,
        rules,
        at,
        placement,
        p.village?.name,
      ),
    ),
  );
  if (living.length <= 1) {
    await handleWorldWarEndById(client, warId, at);
  }
};

/** Reload a World War and run `handleWorldWarEnd`. */
const handleWorldWarEndById = async (
  client: DrizzleClient,
  warId: string,
  at: Date,
) => {
  const current = await fetchSettlementWar(client, warId);
  if (!current) return;
  await handleWorldWarEnd(current as FetchActiveWarsReturnType, client, {
    endedAt: at,
  });
};

/** Close a World War when <= 1 survivor remains and deliver 2x victory rewards via durable receipts. */
export const handleWorldWarEnd = async (
  activeWar: FetchActiveWarsReturnType,
  client: DrizzleClient,
  options: { endedAt?: Date } = {},
): Promise<FetchActiveWarsReturnType> => {
  let current = activeWar;
  if (
    current.status === "ACTIVE" &&
    !current.endedAt &&
    current.combatStartedAt &&
    Date.now() >=
      periodStart("daily", current.lastTokenReductionAt).getTime() + DAY_S * 1000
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
  const living = participants.filter(
    (p) => p.village && !p.eliminatedAt && p.warHealth > 0,
  );
  const endedAt = options.endedAt ?? new Date();

  if (living.length >= 2) {
    const defeated = participants.filter(
      (p) => (!p.village || p.warHealth <= 0) && !p.penaltyAppliedAt,
    );
    if (defeated.length > 0) {
      const placement = living.length + defeated.length;
      await Promise.all(
        defeated.map((p) =>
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
      if (defeated.some((p) => !p.village)) {
        return (await fetchSettlementWar(client, current.id)) ?? current;
      }
    }
    return current;
  }

  // A pre-drain tie-break is payable only while the winner still exists.
  const winner =
    living[0] ??
    participants.find((p) => p.villageId === current.winnerVillageId && p.village);
  const winnerId = winner?.villageId ?? null;

  // Eliminate any remaining non-winning participants that haven't received their defeat penalty yet.
  const unpenalizedLosers = participants.filter(
    (p) => p.villageId !== winnerId && !p.penaltyAppliedAt,
  );
  await Promise.all(
    unpenalizedLosers.map((p) =>
      eliminateWorldWarParticipant(
        client,
        current.id,
        p.villageId,
        rules,
        endedAt,
        winnerId ? 2 : 1,
        p.village?.name,
      ),
    ),
  );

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
      : `World War has ended! ${winnerName} is victorious and receives ${winnerTokens.toLocaleString()} tokens, +${WAR_WINNING_BOOST_REGEN_PERC * rewardMultiplier}% regen, +${WAR_WINNING_BOOST_TRAINING_PERC * rewardMultiplier}% training, and +${3 * rewardMultiplier} structure levels!`,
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

/** Idempotently deliver 2x World War victory boosts, 2x structure boosts, cleanup and notifications. */
export const finishWorldWarSettlement = async (
  client: DrizzleClient,
  endedWar: War,
) => {
  const receipt = endedWar.settlement;
  if (!receipt || !endedWar.endedAt || !endedWar.settlementPending) return;
  const endedAt = endedWar.endedAt;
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
  const stepGuard = (
    key: "boostsDelivered" | "structuresDelivered" | "notified",
  ) => sql`
    ${war.id} = ${endedWar.id} AND ${war.settlementPending} = TRUE
    AND JSON_UNQUOTE(JSON_EXTRACT(${war.settlement}, ${`$.${key}`})) = 'false'`;

  try {
    if (!receipt.boostsDelivered && boostNames.length > 0) {
      await retryOnDeadlock(() =>
        insertGameSettingForFinishWarSettlement(client, boostNames),
      );
    }

    const writes = await Promise.allSettled([
      resolveWarCampsForCancelledWars(client, [endedWar.id], endedAt),
      resolveWarCypherHuntsForCancelledWars(client, [endedWar.id], endedAt),
      clearWarMissionsForWars(client, [endedWar.id]),
      !receipt.boostsDelivered && winnerId
        ? retryOnDeadlock(() =>
            deliverWorldWarVictoryBoosts(
              client,
              boostNames,
              trainBoostNames,
              rewardMultiplier,
              boostEnd,
              stepGuard,
            ),
          ).then(invalidateGameSettings)
        : Promise.resolve(),
      !receipt.structuresDelivered && winnerId
        ? retryOnDeadlock(() =>
            deliverWorldWarVictoryStructures(
              client,
              winnerId,
              rewardMultiplier,
              endedAt,
              structureEnd,
              stepGuard,
            ),
          )
        : Promise.resolve(),
      retryOnDeadlock(() =>
        insertNotificationForFinishWarSettlement(client, endedWar, receipt),
      ),
    ]);
    const failed = writes.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;

    if (!receipt.notified && receipt.villageIds.length > 0) {
      await retryOnDeadlock(() =>
        markWorldWarNotified(client, receipt.villageIds, stepGuard),
      );
    }

    const cutoff = new Date(receipt.cleanupCutoff ?? endedAt.getTime());
    const hunts = await listCypherHuntIdsByWarIds(client, [endedWar.id]);
    const staleQueues = await listUnclaimedQueuesForWarCleanup(client, {
      huntIds: hunts.map((h) => h.id),
      villageIds: receipt.villageIds,
      cleanupCutoff: cutoff,
    });
    await Promise.all([
      retryOnDeadlock(() => updateUserDataForFinishWarSettlement2(client, receipt)),
      teardownUnclaimedQueues(client, staleQueues, cutoff),
    ]);
    await retryOnDeadlock(() => updateWarForFinishWarSettlement(client, endedWar));
    endedWar.settlementPending = false;
  } catch (error) {
    logError(error, "Failed to finish World War settlement delivery", {
      warId: endedWar.id,
    });
  }
};

export { findActiveWorldWar, listWarParticipants };
