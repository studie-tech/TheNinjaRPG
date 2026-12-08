import { compactStreakRewards } from "@/libs/activityStreak";
import { listActiveStreakConfigs } from "@/queries/activityStreak";
import type { DrizzleClient } from "@/server/db";
import { createRuntimeCache } from "@/server/utils/caches/runtimeCache";

// Every shell mount lists the player's streaks against the active configurations, while
// configurations change only through the activity streak editor's create, update and delete
// mutations, which invalidate this cache. Day rewards are stored with every field filled in,
// so the cache keeps only the fields that differ from their defaults: a month of rewards
// fits one Runtime Cache unit. Event pass dates are compared with the current time on every
// read. Instances check the shared version once a minute, so an edit can reach players
// served by another instance up to a minute late; claims read the configuration itself.
const activeStreakConfigs = createRuntimeCache({
  name: "active-streak-configs",
  ttlSeconds: 10 * 60,
  memorySeconds: 60,
  cloneReads: false,
  load: async (client: Pick<DrizzleClient, "query">) =>
    (await listActiveStreakConfigs(client)).map((config) => ({
      ...config,
      rewards: config.rewards.map((reward) => ({
        ...reward,
        rewards: compactStreakRewards(reward.rewards),
      })),
    })),
});

/** Active streak configurations with their day rewards in day order; never mutate them. */
export const fetchActiveStreakConfigs = activeStreakConfigs.read;

/** Make every instance list active configurations again; await after editor writes. */
export const invalidateActiveStreakConfigs = activeStreakConfigs.invalidate;
