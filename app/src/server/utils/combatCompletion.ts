import * as Sentry from "@sentry/nextjs";
import { Redis } from "@upstash/redis";
import superjson from "superjson";
import type { BattleType } from "@/drizzle/constants";
import type { CombatResult, ReturnedBattle } from "@/libs/combat/types";

const COMPLETION_TTL_SECONDS = 600;
const PENDING_TTL_SECONDS = 30;
type Completion = { battle: ReturnedBattle; result: CombatResult };
const completionKey = (userId: string, battleId: string) =>
  `combat-completion:${JSON.stringify([userId, battleId])}`;
const pendingKey = (battleId: string) =>
  `combat-completion-pending:${JSON.stringify(battleId)}`;

/** Battle types whose finished results are kept as display receipts. */
const storesReceipts = (battleType: BattleType) =>
  battleType === "ARENA" || battleType === "TRAINING";

/**
 * Private display receipts let another tab recover an arena result without settling rewards
 * again. A finishing claim marks its battle pending while the receipt is on its way, so a
 * read that finds the battle gone waits only for battles that will store one.
 */
export const createCombatCompletionStore = (
  redis: Pick<Redis, "get" | "set" | "mget">,
) => ({
  /** Mark a finishing battle whose receipt follows the response; run it alongside the claim. */
  async expect(battle: { id: string; battleType: BattleType }, result: unknown) {
    if (!result || !storesReceipts(battle.battleType)) return;
    try {
      await redis.set(pendingKey(battle.id), 1, { ex: PENDING_TTL_SECONDS });
    } catch (error) {
      // Without the marker a racing tab misses the receipt and keeps its return controls.
      Sentry.captureException(error, { tags: { source: "combatCompletionPending" } });
    }
  },
  async save(userId: string, battle: ReturnedBattle, result: CombatResult | null) {
    if (!result || !storesReceipts(battle.battleType)) return;
    try {
      await redis.set(
        completionKey(userId, battle.id),
        superjson.serialize({ battle, result }),
        {
          ex: COMPLETION_TTL_SECONDS,
        },
      );
    } catch (error) {
      // The action response still displays committed rewards when optional receipt storage is unavailable.
      Sentry.captureException(error, { tags: { source: "combatCompletionSave" } });
    }
  },
  async recover(userId: string, battleId: string): Promise<Completion | null> {
    try {
      // The winning request deletes the battle before its parallel settlement writes finish.
      // Only missing-row recovery reads this cache, and it waits only while the finishing
      // claim's pending marker says a receipt is on its way.
      for (const delay of [0, 100, 200, 400, 800]) {
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
        const [saved, pending] = await redis.mget<
          [ReturnType<typeof superjson.serialize> | null, unknown]
        >(completionKey(userId, battleId), pendingKey(battleId));
        if (!saved) {
          if (!pending) return null;
          continue;
        }
        const completion = superjson.deserialize<Completion>(saved);
        return completion.battle.id === battleId && completion.result
          ? completion
          : null;
      }
    } catch (error) {
      // Combat keeps its return/retry controls when result recovery cannot reach the cache.
      Sentry.captureException(error, { tags: { source: "combatCompletionRead" } });
    }
    return null;
  },
});

let store: ReturnType<typeof createCombatCompletionStore> | undefined;
/** Share expiring receipts across server instances; keys always include the authenticated player. */
export const combatCompletionStore = () =>
  (store ??= createCombatCompletionStore(Redis.fromEnv()));
