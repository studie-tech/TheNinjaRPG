import { hashKey } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import {
  getJutsuTrainingTimers,
  getTrainingJutsus,
  getUnchangedJutsuTrainingQueue,
} from "@/deltas/jutsu";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";

/** Bind confirmed single-level training to ownership, waiting jobs and sidebar timers. */
export const useJutsuTrainingCacheUpdate = () => {
  const utils = api.useUtils();
  const owned = useQueryCacheUpdate<RouterOutputs["jutsu"]["getUserJutsus"]>(
    getQueryKey(api.jutsu.getUserJutsus, {}, "query"),
  );
  const queue = useQueryCacheUpdate<RouterOutputs["jutsu"]["getTrainingQueue"]>(
    getQueryKey(api.jutsu.getTrainingQueue, undefined, "query"),
  );
  const timers = useQueryCacheUpdate<RouterOutputs["profile"]["getSidebarTimers"]>(
    getQueryKey(api.profile.getSidebarTimers, undefined, "query"),
  );
  /** Capture all three query revisions before starting training. */
  const prepareTrainingUpdate = () => ({
    owned: owned.prepareUpdate(),
    queue: queue.prepareUpdate(),
    timers: timers.prepareUpdate(),
  });
  /** Settle successors before refreshing ownership and timers. */
  const refreshTraining = async (onLearned?: () => Promise<boolean>) => {
    const trainingQueue = utils.jutsu.getTrainingQueue;
    const waiting = onLearned && trainingQueue.getData()?.waiting;
    // serial-invalidation-ok: the queue read starts successors before dependent recovery.
    await trainingQueue.invalidate();
    const remaining = trainingQueue.getData()?.waiting;
    // A queued first level can advance quests or refund ryo. Another timer may have
    // settled it, so the queue response alone cannot reconstruct the profile change.
    const leftQueue = waiting?.some(
      (job) => job.level === 1 && !remaining?.some((next) => next.id === job.id),
    );
    await Promise.all([
      leftQueue && onLearned?.(),
      utils.jutsu.getUserJutsus.invalidate(),
      utils.profile.getSidebarTimers.invalidate(),
      // A newly learned jutsu joins the owned block and shifts later offset pages. Loaded
      // rows re-sort locally, so the catalogue rereads on its next mount, not now.
      utils.jutsu.getAll.invalidate({ ownedFirst: true }, { refetchType: "none" }),
    ]);
  };
  /** Preserve queue settlement ordering when learned jutsus, successors or uncertain writes require reads. */
  const updateTraining = async (
    result: RouterOutputs["jutsu"]["startTraining"] | undefined,
    snapshot: ReturnType<typeof prepareTrainingUpdate>,
  ) => {
    const update = result?.success ? result.trainingUpdate : undefined;
    if (!update) {
      await refreshTraining();
      return;
    }
    void utils.jutsu.getUserJutsus.invalidate(undefined, {
      predicate: (query) => hashKey(query.queryKey) !== hashKey(snapshot.owned.key),
    });
    // A queue recovery can start a successor; its dependent views must then read afterwards.
    const queueApplied = await queue.updateCache(
      getUnchangedJutsuTrainingQueue,
      snapshot.queue,
    );
    const ownedApplied = await owned.updateCache(
      queueApplied ? (rows) => getTrainingJutsus(rows, update) : undefined,
      snapshot.owned,
    );
    await timers.updateCache(
      queueApplied && ownedApplied
        ? (current) => getJutsuTrainingTimers(current, update)
        : undefined,
      snapshot.timers,
    );
  };
  return { prepareTrainingUpdate, updateTraining, refreshTraining };
};
