import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { WAR_ESPIONAGE_TARGET } from "@/drizzle/constants";
import {
  mpvpBattleQueue,
  mpvpBattleUser,
  sector,
  userData,
  type War,
  type WarCamp,
  type WarCypherHunt,
  war,
  type warKill,
} from "@/drizzle/schema";
import type { CompleteBattle } from "@/libs/combat/types";
import {
  getLivingWorldWarParticipants,
  getObjectiveWarDeadline,
  isObjectiveWarActive,
  isWorldWar,
  selectCypherHuntSectors,
  selectWarCampSector,
} from "@/libs/objectiveWar";
import { deleteEmptyQueueById, releaseBattleQueueClaim } from "@/queries/raids";
import {
  cypherHuntQueueMatch,
  deleteMpvpBattleQueueForFinishWarSettlement,
  deleteUnappliedCypherReceipt,
  executeApplyCypherBossBattleResult,
  executeClaimCypherBossBattleResult,
  executeClaimedForApplyObjectiveWarAction,
  executeRowsForApplyObjectiveWarAction,
  executeRowsForApplyObjectiveWarAction2,
  executeRowsForFinishWarSettlement5,
  executeRowsForFinishWarSettlement6,
  executeRowsForResolveDueCypherHunts,
  executeRowsForResolveDueWarCamps,
  executeRowsForSyncWarCamps,
  executeRowsForSyncWarCypherHunts,
  findWarActionReceiptById,
  insertWarActionReceiptForApplyObjectiveWarAction,
  insertWarContributionForApplyObjectiveWarAction,
  insertWarKillForApplyObjectiveWarAction,
  listCypherBossAis,
  listGameSettingForFetchWarRules,
  listLatestWarCampEnds,
  listLatestWarCypherHuntEnds,
  listSectorForSyncWarCamps,
  listUnclaimedCypherQueuesForHunts,
  listVillageSectorsForSyncWarEvents,
  listWarCampAiUserIds,
  listWarCampForSettleObjectiveWarSchedule,
  listWarCampForSyncWarCamps,
  listWarCypherHuntForSync,
  updateWarForApplyObjectiveWarDecay,
  upsertWarContributionDeltas,
} from "@/queries/war";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import {
  applyWorldWarAction,
  applyWorldWarCypherBossBattleResult,
  processWorldWarEliminationsAndCheckEnd,
  settleWorldWarSchedule,
  spawnWorldWarCypherHunt,
} from "@/server/utils/worldWar";
import { getRandomElement } from "@/utils/array";
import {
  defaultWarRules,
  resolveWarRules,
  type WarRules,
  warRulesSchema,
} from "@/validators/war";

/** Overlay saved staff settings on defaults; declarations persist the validated snapshot. */
export const fetchWarRules = async (client: DrizzleClient): Promise<WarRules> => {
  const rows = await listGameSettingForFetchWarRules(client);
  const rules = { ...defaultWarRules };
  for (const row of rows) {
    const key = row.name.replace("OBJECTIVE_WAR_", "");
    if (key === "enabled") rules.enabled = row.value === 1;
    else if (key in rules) Object.assign(rules, { [key]: row.value });
  }
  return warRulesSchema.parse(rules);
};

/** Add paused combat time once; callers clear the pause in the same guarded user update. */
export const resumeBracketImmunitySql = () => sql`CASE
  WHEN ${userData.bracketImmunityPausedAt} IS NOT NULL THEN
    TIMESTAMPADD(MICROSECOND, GREATEST(TIMESTAMPDIFF(MICROSECOND, ${userData.bracketImmunityPausedAt}, SYSDATE(3)), 0), ${userData.bracketImmunityLiftedUntil})
  ELSE ${userData.bracketImmunityLiftedUntil} END`;

/**
 * Commit a unique receipt and its actual, clamped strategic deltas without a read.
 * The transaction holds the war/sector locks between measuring and applying deltas:
 * MySQL does not guarantee assignment order across tables in a joined UPDATE.
 * Destroyed ordinary shrines are deleted under those locks so ownership and
 * strategic credit cannot diverge. MySQL cannot combine UPDATE and DELETE.
 * Optional mission consumption must commit with those writes, never before them.
 */
export const applyObjectiveWarAction = async (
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
    objectiveIndex?: number;
    objectiveSector?: number;
    shrineDamage?: number;
    camp?: WarCamp;
    /** Active Cypher Hunt ID preloaded at combat start for PvP progress & enemy boss healing. */
    cypherHuntId?: string;
    cypherProgress?: number;
    cypherEnemyBossHealPercent?: number;
    /** Persist PvP outcomes with the same receipt as their strategic contribution. */
    kills?: (typeof warKill.$inferInsert)[];
    /** Mercenary allegiance frozen at combat initiation survives mid-battle dismissal. */
    hasMercenarySnapshot?: boolean;
    /** Consume a mission with its own CAS on the same transaction as strategic delivery. */
    claim?: (tx: DrizzleClient) => Promise<boolean>;
  },
) => {
  if (isWorldWar(activeWar)) {
    return applyWorldWarAction(client, activeWar, action);
  }
  const rules = activeWar.rules;
  if (!rules || !activeWar.objectiveState) return false;
  const isAttacker = action.sideVillageId === activeWar.attackerVillageId;
  const ownHp = isAttacker ? war.attackerWarHealth : war.defenderWarHealth;
  const enemyHp = isAttacker ? war.defenderWarHealth : war.attackerWarHealth;
  const ownMax = isAttacker ? war.attackerWarHealthMax : war.defenderWarHealthMax;
  const spyPath = isAttacker ? "$.attackerEspionage" : "$.defenderEspionage";
  const objective =
    action.objectiveIndex === undefined
      ? undefined
      : activeWar.objectiveState.objectives[action.objectiveIndex];
  const path = `$.objectives[${action.objectiveIndex ?? 0}]`;
  const hp = sql`CAST(JSON_EXTRACT(${war.objectiveState}, ${`${path}.hp`}) AS SIGNED)`;
  const destroyed = sql`JSON_UNQUOTE(JSON_EXTRACT(${war.objectiveState}, ${`${path}.destroyed`})) = 'true'`;
  const revealed = sql`CAST(JSON_EXTRACT(${war.objectiveState}, ${spyPath}) AS UNSIGNED) >= ${WAR_ESPIONAGE_TARGET}`;
  const canDamageShrine = sql`(${revealed} AND NOT (${destroyed}) AND ${hp} > 0 AND ${sector.sector} IS NOT NULL)`;
  const willDestroy =
    objective && action.shrineDamage
      ? sql`(${canDamageShrine} AND ${hp} <= ${action.shrineDamage})`
      : sql`FALSE`;
  const damage = sql`LEAST(${enemyHp}, ${action.damage ?? 0} + CASE WHEN ${willDestroy} THEN ${rules.objectiveDamage} ELSE 0 END)`;
  const recovery = sql`LEAST(${ownMax} - ${ownHp}, ${action.recovery ?? 0})`;
  const rejected = new Error("War action prerequisites changed");
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      if (action.claim && !(await action.claim(tx))) return false;
      const receipt = await insertWarActionReceiptForApplyObjectiveWarAction(
        tx,
        action,
        activeWar,
      );
      if (receipt.rowsAffected === 0) throw rejected;
      await insertWarContributionForApplyObjectiveWarAction(tx, activeWar, action);
      // Freeze actual clamped deltas while acquiring the war lock. No data is fetched.
      // Multi-table SET expressions cannot rely on assignment order across tables.
      const claimed = await executeClaimedForApplyObjectiveWarAction(
        tx,
        action,
        objective,
        damage,
        recovery,
        willDestroy,
        canDamageShrine,
        hp,
        activeWar,
        rules,
      );
      if (!claimed.rowsAffected) throw rejected;
      await executeRowsForApplyObjectiveWarAction(
        tx,
        action,
        objective,
        enemyHp,
        ownHp,
        ownMax,
        path,
        hp,
        spyPath,
        isAttacker,
        activeWar,
      );
      // A destroyed ordinary objective is gone for good: its owner loses the sector and
      // shrine, and nobody inherits it, so the sector is free to be claimed again.
      if (objective && !objective.isReserve) {
        await executeRowsForApplyObjectiveWarAction2(tx, action, objective);
      }
      if (action.kills?.length)
        await insertWarKillForApplyObjectiveWarAction(tx, { kills: action.kills });
      // A concurrent espionage completion can already have saturated the counter.
      // The guarded receipt still proves this attempt completed successfully.
      return true;
    }),
  ).catch((error: unknown) => {
    // Roll back the consumed attempt and receipt together when strategic guards reject it.
    if (error === rejected) return false;
    throw error;
  });
};

/** Advance each due day with a timestamp CAS; overlapping jobs cannot repeat decay. */
export const applyObjectiveWarDecay = async (
  client: DrizzleClient,
  activeWar: War,
  now = new Date(),
) => {
  if (
    !activeWar.rules ||
    !activeWar.combatStartedAt ||
    activeWar.endedAt ||
    activeWar.status !== "ACTIVE" ||
    activeWar.combatStartedAt > now
  )
    return;
  const deadline = getObjectiveWarDeadline(activeWar.combatStartedAt, activeWar.rules);
  const intervals = Math.floor(
    (Math.min(now.getTime(), deadline) - activeWar.lastTokenReductionAt.getTime()) /
      86400000,
  );
  if (intervals <= 0) return;
  const decay = activeWar.rules.dailyDecay;
  for (let interval = 1; interval <= intervals; interval++) {
    const previous = new Date(
      activeWar.lastTokenReductionAt.getTime() + (interval - 1) * 86400000,
    );
    await retryOnDeadlock(() =>
      updateWarForApplyObjectiveWarDecay(client, decay, activeWar, interval, previous),
    );
  }
};

/** Replay scheduled effects in time order; health guards preserve the first defeat. */
export const settleObjectiveWarSchedule = async (
  client: DrizzleClient,
  activeWar: War,
  now = new Date(),
  preloadedCamps?: WarCamp[],
) => {
  if (isWorldWar(activeWar)) {
    return settleWorldWarSchedule(client, activeWar, now, preloadedCamps);
  }
  if (!activeWar.rules || !activeWar.combatStartedAt || activeWar.endedAt) return;
  const deadline = getObjectiveWarDeadline(activeWar.combatStartedAt, activeWar.rules);
  const cutoff = Math.min(now.getTime(), deadline);
  const camps =
    preloadedCamps ??
    (await listWarCampForSettleObjectiveWarSchedule(client, activeWar, cutoff));
  const events: { at: Date; camp?: WarCamp }[] = camps
    .filter((c) => c.endsAt.getTime() <= cutoff)
    .map((camp) => ({ at: camp.endsAt, camp }));
  for (
    let at = activeWar.lastTokenReductionAt.getTime() + 86400000;
    at <= cutoff;
    at += 86400000
  )
    events.push({ at: new Date(at) });
  events.sort((a, b) => a.at.getTime() - b.at.getTime());
  let previous = activeWar.lastTokenReductionAt;
  for (const event of events) {
    if (event.camp) await resolveDueWarCamps(client, [event.camp], now);
    else {
      await applyObjectiveWarDecay(
        client,
        { ...activeWar, lastTokenReductionAt: previous },
        event.at,
      );
      previous = event.at;
    }
  }
};

/** Delete unclaimed Cypher Hunt lobbies and wake queued players back to AWAKE. */
export const cleanupCypherHuntQueues = async (
  client: DrizzleClient,
  hunts: string | string[],
) => {
  const huntIds = typeof hunts === "string" ? [hunts] : hunts;
  if (!huntIds.length) return;
  const queues = await listUnclaimedCypherQueuesForHunts(client, huntIds);
  if (!queues.length) return;
  const match = cypherHuntQueueMatch(
    huntIds,
    queues.map((q) => q.id),
  );
  // A single statement cannot wake players and delete their seats. Hold the
  // matched queues through both operations so a failed wake leaves a retry path.
  await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      await executeRowsForFinishWarSettlement5(
        tx,
        and(match, isNull(userData.battleId)),
      );
      await executeRowsForFinishWarSettlement6(tx, match);
      await deleteMpvpBattleQueueForFinishWarSettlement(tx, match);
    }),
  );
};

/** Remove ineligible seats without disturbing teammates or a replacement group's claim. */
export const releaseInvalidCypherSeats = async (
  client: DrizzleClient,
  teamId: string,
  claimId: string,
  seatIds: string[],
) => {
  const match = and(
    eq(mpvpBattleQueue.id, teamId),
    eq(mpvpBattleQueue.battleId, claimId),
    inArray(mpvpBattleUser.id, seatIds),
  );
  // MySQL cannot wake players and delete their seats in one statement. Keep the
  // group claimed until both writes commit so valid teammates can retry together.
  await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      await executeRowsForFinishWarSettlement5(
        tx,
        and(match, isNull(userData.battleId)),
      );
      await executeRowsForFinishWarSettlement6(tx, match);
      const released = await releaseBattleQueueClaim(tx, teamId, claimId);
      if (released.rowsAffected) await deleteEmptyQueueById(tx, teamId);
    }),
  );
};

/** Only raids with credited boss damage need a receipt alongside the battle delete. */
export const getCypherBossBattleResult = (battle: CompleteBattle) => {
  const cypherBoss = battle.extraState.cypherBoss;
  if (!cypherBoss || battle.battleType !== "RAID") return;
  const boss = battle.usersState.find((u) => u.isAi && !u.isSummon);
  const attackers = battle.usersState.filter((u) => !u.isAi && !u.isSummon);
  if (!boss || attackers.length === 0 || cypherBoss.initialBossHp <= 0) return;
  const hpLost = Math.max(0, cypherBoss.initialBossHp - Math.max(0, boss.curHealth));
  const attackerDamage = attackers.reduce((sum, u) => sum + (u.damageDealt ?? 0), 0);
  const totalDamage = Math.floor(Math.min(hpLost, attackerDamage));
  if (totalDamage <= 0) return;

  return { cypherBoss, attackers, totalDamage, receiptId: `cypher-boss:${battle.id}` };
};

/** Apply damage and contributions in the battle claim transaction. Return only post-commit work. */
export const applyCypherBossBattleResult = async (
  tx: DrizzleClient,
  result: NonNullable<ReturnType<typeof getCypherBossBattleResult>>,
) => {
  const { cypherBoss, attackers, totalDamage, receiptId } = result;
  const inserted = await insertWarActionReceiptForApplyObjectiveWarAction(
    tx,
    { id: receiptId },
    { id: cypherBoss.warId },
  );
  if (!inserted.rowsAffected) return;

  const receipt = cypherBoss.isWorldWar
    ? await applyWorldWarCypherBossBattleResult(tx, cypherBoss, receiptId, totalDamage)
    : await applyTwoSidedCypherBossResult(tx, cypherBoss, receiptId, totalDamage);
  if (!receipt) {
    // An expired or already resolved hunt still lets this raid end without a payout.
    await deleteUnappliedCypherReceipt(tx, receiptId);
    return;
  }
  if (!receipt.captured) return;

  const count = attackers.length;
  const baseDamage = Math.floor(receipt.damage / count);
  const remDamage = receipt.damage - baseDamage * count;
  const baseRecovery = Math.floor(receipt.recovery / count);
  const remRecovery = receipt.recovery - baseRecovery * count;
  const shares = attackers
    .map(({ userId }, i) => ({
      warId: cypherBoss.warId,
      userId,
      damage: baseDamage + (i === 0 ? remDamage : 0),
      recovery: baseRecovery + (i === 0 ? remRecovery : 0),
    }))
    .filter(({ damage, recovery }) => damage > 0 || recovery > 0);
  if (shares.length) await upsertWarContributionDeltas(tx, shares);

  return async (client: DrizzleClient) => {
    await cleanupCypherHuntQueues(client, cypherBoss.huntId);
    if (receipt.newlyZeroVillageIds.length) {
      await processWorldWarEliminationsAndCheckEnd(
        client,
        cypherBoss.warId,
        receipt.newlyZeroVillageIds,
        new Date(),
      );
    }
  };
};

const applyTwoSidedCypherBossResult = async (
  tx: DrizzleClient,
  cypherBoss: NonNullable<CompleteBattle["extraState"]["cypherBoss"]>,
  receiptId: string,
  totalDamage: number,
) => {
  const claimed = await executeClaimCypherBossBattleResult(
    tx,
    receiptId,
    cypherBoss.huntId,
    cypherBoss.warId,
    cypherBoss.isAttacker,
    totalDamage,
  );
  if (!claimed.rowsAffected) return null;
  const applied = await executeApplyCypherBossBattleResult(
    tx,
    receiptId,
    cypherBoss.huntId,
    cypherBoss.warId,
    cypherBoss.sideVillageId,
    cypherBoss.isAttacker,
    totalDamage,
  );
  if (!applied.rowsAffected) throw new Error("Cypher boss damage was not applied");
  const receipt = await findWarActionReceiptById(tx, receiptId);

  if (!receipt) throw new Error("Missing claimed Cypher boss receipt");
  return { ...receipt, newlyZeroVillageIds: [] as string[] };
};

/**
 * Settle overdue events, then open each active war's next rotating camp or Cypher Hunt:
 * the first when combat starts, each later one `campIntervalHours` after the previous
 * event closed. The event ID names that due time, so concurrent runs create it once.
 */
export const syncWarCamps = async (
  client: DrizzleClient,
  wars: (War & {
    participants?: {
      villageId: string;
      warHealth: number;
      eliminatedAt: Date | null;
    }[];
    warObjectives?: { sector: number; destroyed: boolean }[];
  })[],
  now = new Date(),
) => {
  const warIds = wars.map((w) => w.id);
  const [camps, cypherHunts, latestCampEnds, latestCypherEnds] = await Promise.all([
    listWarCampForSyncWarCamps(client),
    listWarCypherHuntForSync(client),
    warIds.length ? listLatestWarCampEnds(client, warIds) : [],
    warIds.length ? listLatestWarCypherHuntEnds(client, warIds) : [],
  ]);
  await Promise.all([
    ...wars.map((w) =>
      settleObjectiveWarSchedule(
        client,
        w,
        now,
        camps.filter((c) => c.warId === w.id),
      ),
    ),
    resolveDueCypherHunts(client, cypherHunts, now),
  ]);
  await resolveDueWarCamps(
    client,
    camps.filter((c) => !wars.some((w) => w.id === c.warId)),
    now,
  );
  const dueEvents = wars.flatMap((w) => {
    if (!isObjectiveWarActive(w, now) || !w.combatStartedAt) return [];
    const rules = resolveWarRules(w.rules);
    const campEnd = latestCampEnds.find((l) => l.warId === w.id)?.endsAt;
    const huntEnd = latestCypherEnds.find((l) => l.warId === w.id)?.endsAt;
    const wasCamp = !!campEnd && (!huntEnd || campEnd >= huntEnd);
    const lastEnd = wasCamp ? campEnd : huntEnd;
    const dueAt = lastEnd
      ? new Date(lastEnd.getTime() + rules.campIntervalHours * 3600000)
      : w.combatStartedAt;
    return now < dueAt ? [] : [{ w, rules, dueAt, wasCamp }];
  });
  if (!dueEvents.length) return;

  const [sectors, villageSectors, guardians, cypherBosses] = await Promise.all([
    listSectorForSyncWarCamps(client),
    listVillageSectorsForSyncWarEvents(client),
    listWarCampAiUserIds(client),
    listCypherBossAis(client),
  ]);
  // Travel requires membership in every war at a destination. Reserve both boss
  // sectors before decryption and each new pick before yielding to the insert.
  const excludedSectors = villageSectors.map((v) => v.sector);
  for (const camp of camps) {
    if (camp.endsAt > now) excludedSectors.push(camp.sector);
  }
  for (const hunt of cypherHunts) {
    if (!hunt.resolvedAt && hunt.endsAt > now) {
      excludedSectors.push(hunt.attackerSector, hunt.defenderSector);
    }
  }
  await Promise.all(
    dueEvents.map(async ({ w, rules, dueAt, wasCamp }) => {
      const openWindow = (durationHours: number) => {
        const durationMs = durationHours * 3600000;
        // An event that could not open during its whole window (e.g. no eligible sector) opens late.
        const startsAt = now.getTime() < dueAt.getTime() + durationMs ? dueAt : now;
        return { startsAt, endsAt: new Date(startsAt.getTime() + durationMs) };
      };

      const trySpawnWarCamp = async () => {
        if (!guardians.length) return false;
        const warringIds = isWorldWar(w)
          ? getLivingWorldWarParticipants(w).map((p) => p.villageId)
          : [w.attackerVillageId, w.defenderVillageId];
        const selectedSector = selectWarCampSector(
          sectors,
          excludedSectors,
          warringIds,
        );
        const guardianId = getRandomElement(guardians)?.userId;
        if (selectedSector === null || !guardianId) return false;
        excludedSectors.push(selectedSector);
        const { startsAt, endsAt } = openWindow(rules.campDurationHours);
        // Replay can have ended combat since preload; guard insertion against current health.
        await retryOnDeadlock(() =>
          executeRowsForSyncWarCamps(
            client,
            w,
            dueAt,
            selectedSector,
            guardianId,
            startsAt,
            endsAt,
          ),
        );
        return true;
      };

      const trySpawnCypherHunt = async () => {
        if (!cypherBosses.length) return false;
        if (isWorldWar(w)) {
          const { startsAt, endsAt } = openWindow(rules.cypherHuntDurationHours);
          return spawnWorldWarCypherHunt(
            client,
            w,
            sectors,
            excludedSectors,
            cypherBosses,
            startsAt,
            endsAt,
            dueAt,
          );
        }
        const pickedSectors = selectCypherHuntSectors(sectors, excludedSectors, [
          w.attackerVillageId,
          w.defenderVillageId,
        ]);
        if (!pickedSectors) return false;
        const attackerBoss = getRandomElement(cypherBosses);
        const defenderBoss = getRandomElement(cypherBosses);
        if (!attackerBoss || !defenderBoss) return false;
        excludedSectors.push(
          pickedSectors.attackerSector,
          pickedSectors.defenderSector,
        );
        const { startsAt, endsAt } = openWindow(rules.cypherHuntDurationHours);
        await retryOnDeadlock(() =>
          executeRowsForSyncWarCypherHunts(
            client,
            w,
            dueAt,
            pickedSectors.attackerSector,
            pickedSectors.defenderSector,
            attackerBoss,
            defenderBoss,
            startsAt,
            endsAt,
          ),
        );
        return true;
      };

      const order = wasCamp
        ? [trySpawnCypherHunt, trySpawnWarCamp]
        : [trySpawnWarCamp, trySpawnCypherHunt];
      for (const attempt of order) {
        if (await attempt()) return;
      }
    }),
  );
};

/** Resolve expired Cypher Hunts and release any unclaimed group lobbies back to AWAKE. */
const resolveDueCypherHunts = async (
  client: DrizzleClient,
  hunts: WarCypherHunt[],
  now: Date,
) => {
  await Promise.all(
    hunts
      .filter((hunt) => hunt.resolvedAt || hunt.endsAt <= now)
      .map(async (hunt) => {
        if (!hunt.resolvedAt)
          await retryOnDeadlock(() =>
            executeRowsForResolveDueCypherHunts(client, hunt),
          );
        await cleanupCypherHuntQueues(client, hunt.id);
      }),
  );
};

/** Atomically mark each camp resolved and damage its losing side; ties deal no damage. */
const resolveDueWarCamps = async (
  client: DrizzleClient,
  camps: WarCamp[],
  now: Date,
) => {
  await Promise.all(
    camps
      .filter((camp) => camp.endsAt <= now)
      .map((camp) =>
        retryOnDeadlock(() => executeRowsForResolveDueWarCamps(client, camp)),
      ),
  );
};
