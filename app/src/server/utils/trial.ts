import type { CombatResult, CompleteBattle } from "@/libs/combat/types";
import { isTrialEnded, trialLevelKey } from "@/libs/trial";
import { deleteBattleIfVersionMatches } from "@/queries/combat";
import { insertTrialClearReceipt, upsertTrialVictoryProgress } from "@/queries/trial";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";

/**
 * Claim and settle a Trial battle exactly once using only preloaded battle state.
 * MySQL cannot DELETE Battle, INSERT TrialClearReceipt, UPSERT UserTrialProgress,
 * and persist player recovery in one statement; the transaction prevents partial
 * settlement while keeping combat free of intermediate reads.
 */
export const settleTrialBattle = async (
  client: DrizzleClient,
  current: CompleteBattle,
  result: CombatResult,
  fetchedVersion: number,
  settlePlayer: (
    tx: DrizzleClient,
    current: CompleteBattle,
    result: CombatResult,
  ) => Promise<unknown>,
) => {
  const meta = current.extraState.trial;
  if (!meta) return false;

  const committed = await retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      // Deadlock retries must start from an unmodified battle and result snapshot.
      const playerBattle = structuredClone(current);
      const playerResult = structuredClone(result);
      const claim = await deleteBattleIfVersionMatches(tx, current, fetchedVersion);
      if (claim.rowsAffected !== 1) return false;

      if (result.outcome === "Won") {
        const now = new Date();
        const startedAt =
          current.createdAt instanceof Date
            ? current.createdAt
            : new Date(current.createdAt);
        const elapsedMs = Math.max(0, now.getTime() - startedAt.getTime());

        await insertTrialClearReceipt(tx, {
          battleId: current.id,
          trialId: meta.trialId,
          userId: meta.userId,
          bossIndex: meta.bossIndex,
          level: meta.level,
          isFinalBoss: meta.isFinalBoss,
          trialRevision: meta.trialRevision,
          startedAt,
          completedAt: now,
          elapsedMs,
        });

        await upsertTrialVictoryProgress(tx, {
          trialId: meta.trialId,
          userId: meta.userId,
          bossIndex: meta.bossIndex,
          level: meta.level,
          bossCount: meta.bossCount,
          isFinalBoss: meta.isFinalBoss,
          recordLeaderboard:
            meta.isFinalBoss &&
            meta.level === 10 &&
            !isTrialEnded({ endsAt: meta.endsAt }, now),
          elapsedMs,
          now,
          levelKey: trialLevelKey(meta.bossIndex, meta.level),
        });
      }

      await settlePlayer(tx, playerBattle, playerResult);
      return playerResult;
    }),
  );

  if (committed) Object.assign(result, committed);
  return !!committed;
};
