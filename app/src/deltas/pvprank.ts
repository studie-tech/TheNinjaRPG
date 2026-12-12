import { RANKED_ENTRY_COST, RANKED_ENTRY_LP } from "@/drizzle/constants";

/** Publish ranked or Quick PvP admission; withhold the patch when selection changes need reconciliation. */
export const getPvpQueueUserUpdate = (changedSelections: boolean) => ({
  userPatch: changedSelections ? undefined : { status: "QUEUED" as const },
});

/** Publish the PvP queue exit only when its guarded wake confirmed the resulting status. */
export const getLeavePvpQueueUserUpdate = (hasWoken: boolean) => ({
  userPatch: hasWoken ? { status: "AWAKE" as const } : undefined,
});

/** Set the ranked season's starting LP and debit the configured village-prestige entry cost. */
export const getEnterRankedSeasonUserUpdate = () => ({
  userPatch: { rankedLp: RANKED_ENTRY_LP },
  userDelta: { villagePrestige: -RANKED_ENTRY_COST },
});

/** Queue size published after a committed queue write, read at server time `at`. */
export type RankedQueueCountPush = { count: number; at: number };

/**
 * Accept a pushed queue size only when it is well formed and read after the last applied
 * push, so late deliveries of concurrent writes cannot replace a newer count. Undefined
 * leaves the cache to an authoritative read.
 */
export const getRankedQueueCountPush = (
  payload: unknown,
  lastAppliedAt: number,
): RankedQueueCountPush | undefined => {
  if (!payload || typeof payload !== "object") return undefined;
  const { count, at } = payload as Partial<RankedQueueCountPush>;
  if (typeof count !== "number" || typeof at !== "number" || count < 0)
    return undefined;
  return at > lastAppliedAt ? { count, at } : undefined;
};

/**
 * Project a match check's confirmed queue membership onto the cached queue status. Only an
 * exit is projected: a check that leaves the caller queued carries no newer start time.
 */
export const getRankedQueueStatusUpdate =
  (inQueue: boolean) =>
  <T extends { inQueue: boolean; createdAt?: Date }>(current: T): T =>
    inQueue || !current.inQueue
      ? current
      : { ...current, inQueue: false, createdAt: undefined };
