import { sql } from "drizzle-orm";
import { WAR_ESPIONAGE_TARGET } from "@/drizzle/constants";
import {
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
import {
  deleteCypherQueueMembersByQueueIds,
  deleteUnclaimedCypherQueuesByIds,
  executeApplyCypherBossBattleResult,
  executeClaimCypherBossBattleResult,
  executeClaimedForApplyObjectiveWarAction,
  executeRowsForApplyObjectiveWarAction,
  executeRowsForApplyObjectiveWarAction2,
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
  listUnclaimedCypherQueuesForHunt,
  listVillageSectorsForSyncWarEvents,
  listWarCampAiUserIds,
  listWarCampForSettleObjectiveWarSchedule,
  listWarCampForSyncWarCamps,
  listWarCypherHuntForSync,
  updateWarForApplyObjectiveWarDecay,
  upsertWarContributionDelta,
  wakeQueuedUsersByIds,
} from "@/queries/war";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import {
  applyWorldWarAction,
  applyWorldWarCypherBossBattleResult,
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
  huntId: string,
) => {
  const queues = await listUnclaimedCypherQueuesForHunt(client, huntId);
  if (!queues.length) return;
  const queueIds = queues.map((q) => q.id);
  const queuedUserIds = [
    ...new Set(queues.flatMap((q) => q.queue.map((m) => m.userId))),
  ];
  await deleteCypherQueueMembersByQueueIds(client, queueIds);
  await Promise.all([
    deleteUnclaimedCypherQueuesByIds(client, queueIds),
    ...(queuedUserIds.length ? [wakeQueuedUsersByIds(client, queuedUserIds)] : []),
  ]);
};

/**
 * Persist a finished Cypher Boss RAID battle's damage against the side's boss HP once.
 * Uses a transaction because MySQL cannot both claim the clamped killing-blow reward and
 * update War, WarCypherHunt and WarContribution with guaranteed cross-table assignment order.
 */
export const applyCypherBossBattleResult = async (
  client: DrizzleClient,
  battle: CompleteBattle,
) => {
  const cypherBoss = battle.extraState.cypherBoss;
  if (!cypherBoss || battle.battleType !== "RAID") return false;
  if (cypherBoss.isWorldWar) {
    return applyWorldWarCypherBossBattleResult(client, battle);
  }
  const boss = battle.usersState.find((u) => u.isAi && !u.isSummon);
  const attackers = battle.usersState.filter((u) => !u.isAi && !u.isSummon);
  if (!boss || attackers.length === 0 || cypherBoss.initialBossHp <= 0) return false;
  const hpLost = Math.max(0, cypherBoss.initialBossHp - Math.max(0, boss.curHealth));
  const attackerDamage = attackers.reduce((sum, u) => sum + (u.damageDealt ?? 0), 0);
  const totalDamage = Math.floor(Math.min(hpLost, attackerDamage));
  if (totalDamage <= 0) return false;

  const receiptId = `cypher-boss:${battle.id}`;
  const rejected = new Error("Cypher boss battle result rejected");
  const outcome = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const inserted = await insertWarActionReceiptForApplyObjectiveWarAction(
        tx,
        { id: receiptId },
        { id: cypherBoss.warId },
      );
      if (inserted.rowsAffected === 0) throw rejected;
      const claimed = await executeClaimCypherBossBattleResult(
        tx,
        receiptId,
        cypherBoss.huntId,
        cypherBoss.warId,
        cypherBoss.isAttacker,
        totalDamage,
      );
      if (!claimed.rowsAffected) throw rejected;
      await executeApplyCypherBossBattleResult(
        tx,
        receiptId,
        cypherBoss.huntId,
        cypherBoss.warId,
        cypherBoss.sideVillageId,
        cypherBoss.isAttacker,
        totalDamage,
      );
      const receipt = await findWarActionReceiptById(tx, receiptId);
      const killed = Boolean(receipt?.captured);
      if (killed && receipt) {
        const count = attackers.length;
        const baseDamage = Math.floor(receipt.damage / count);
        const remDamage = receipt.damage - baseDamage * count;
        const baseRecovery = Math.floor(receipt.recovery / count);
        const remRecovery = receipt.recovery - baseRecovery * count;
        for (let i = 0; i < attackers.length; i++) {
          const member = attackers[i];
          if (!member) continue;
          const damageShare = baseDamage + (i === 0 ? remDamage : 0);
          const recoveryShare = baseRecovery + (i === 0 ? remRecovery : 0);
          if (damageShare > 0 || recoveryShare > 0) {
            await upsertWarContributionDelta(
              tx,
              cypherBoss.warId,
              member.userId,
              damageShare,
              recoveryShare,
            );
          }
        }
      }
      return { applied: true, killed };
    }),
  ).catch((error: unknown) => {
    if (error === rejected) return { applied: false, killed: false };
    throw error;
  });

  if (outcome.killed) {
    await cleanupCypherHuntQueues(client, cypherBoss.huntId);
  }
  return outcome.applied;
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
  const [
    camps,
    cypherHunts,
    sectors,
    villageSectors,
    guardians,
    cypherBosses,
    latestCampEnds,
    latestCypherEnds,
  ] = await Promise.all([
    listWarCampForSyncWarCamps(client),
    listWarCypherHuntForSync(client),
    listSectorForSyncWarCamps(client),
    listVillageSectorsForSyncWarEvents(client),
    listWarCampAiUserIds(client),
    listCypherBossAis(client),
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
  const homeSectors = villageSectors.map((v) => v.sector);
  await Promise.all(
    wars
      .filter((w) => isObjectiveWarActive(w, now))
      .map(async (w) => {
        const combatStartedAt = w.combatStartedAt;
        if (!combatStartedAt) return;
        const rules = resolveWarRules(w.rules);
        const intervalMs = rules.campIntervalHours * 3600000;
        const lastCampEnd = latestCampEnds.find((l) => l.warId === w.id)?.endsAt;
        const lastCypherEnd = latestCypherEnds.find((l) => l.warId === w.id)?.endsAt;
        let lastEnd: Date | undefined;
        let preferredType: "WAR_CAMP" | "CYPHER_HUNT" = "WAR_CAMP";
        if (
          lastCypherEnd &&
          (!lastCampEnd || lastCypherEnd.getTime() > lastCampEnd.getTime())
        ) {
          lastEnd = lastCypherEnd;
          preferredType = "WAR_CAMP";
        } else if (lastCampEnd) {
          lastEnd = lastCampEnd;
          preferredType = "CYPHER_HUNT";
        }
        const dueAt = lastEnd
          ? new Date(lastEnd.getTime() + intervalMs)
          : combatStartedAt;
        if (now < dueAt) return;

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
          const selectedSector = selectWarCampSector(sectors, homeSectors, warringIds);
          const guardianId = getRandomElement(guardians)?.userId;
          if (selectedSector === null || !guardianId) return false;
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
              homeSectors,
              cypherBosses,
              startsAt,
              endsAt,
              dueAt,
            );
          }
          const pickedSectors = selectCypherHuntSectors(sectors, homeSectors, [
            w.attackerVillageId,
            w.defenderVillageId,
          ]);
          if (!pickedSectors) return false;
          const attackerBoss = getRandomElement(cypherBosses);
          const defenderBoss = getRandomElement(cypherBosses);
          if (!attackerBoss || !defenderBoss) return false;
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

        const order =
          preferredType === "WAR_CAMP"
            ? [trySpawnWarCamp, trySpawnCypherHunt]
            : [trySpawnCypherHunt, trySpawnWarCamp];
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
      .filter((hunt) => hunt.endsAt <= now)
      .map(async (hunt) => {
        await retryOnDeadlock(() => executeRowsForResolveDueCypherHunts(client, hunt));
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
