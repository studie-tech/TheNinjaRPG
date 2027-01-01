"use client";

import { sendGTMEvent } from "@next/third-parties/google";
import { useEffect, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getSettledJutsuTrainingQueue } from "@/deltas/jutsu";
import { TUTORIAL_JUTSU_ID } from "@/drizzle/constants";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import { useJutsuLoadoutCacheUpdate } from "@/hooks/useJutsuLoadoutCacheUpdate";
import { useJutsuTrainingCacheUpdate } from "@/hooks/useJutsuTrainingCacheUpdate";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { scheduleWaitingJutsu } from "@/libs/jutsuTraining";
import { getTerritoryWarBoostUntil } from "@/libs/territoryWar";
import { showMutationToast } from "@/libs/toast";
import { findJutsuInTraining, inferJutsuTrainingStartedAt } from "@/libs/train";
import type { UserWithRelations } from "@/routers/profile";
import { formatTrpcErrorMessage, isRetryableTrpcError } from "@/utils/error";
import { formatTimeOfDay } from "@/utils/time";
import { useRequiredUserInfo } from "@/utils/UserContext";

/**
 * The jutsu training queue with everything that changes it, one request at a time. What
 * came of the last one is kept in `outcome`: a refusal until the next try, a success for a
 * few seconds. It also holds the clock the window tells levels, prices and times by, which
 * moves when the owned jutsu change, when a training ends, after which the next waiting
 * level starts, and when a territory war's bonus begins or ends.
 * @param userJutsus - every owned jutsu, one of which may be in training
 * @param ownedAt - when they were read, in epoch ms
 */
export const useJutsuTraining = ({
  userData,
  timeDiff,
  userJutsus,
  ownedAt,
  onLessonDone,
}: {
  userData: NonNullable<UserWithRelations>;
  timeDiff: number;
  userJutsus: UserJutsuWithRelations[] | undefined;
  ownedAt: number;
  /** The lesson's jutsu is in training. */
  onLessonDone: () => void;
}) => {
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { prepareTrainingUpdate, updateTraining, refreshTraining } =
    useJutsuTrainingCacheUpdate();
  const { prepareLoadoutUpdate, updateEquippedLoadout } = useJutsuLoadoutCacheUpdate();
  const flight = useSingleFlight<JutsuTrainingRequest>();
  const [outcome, setOutcome] = useState<JutsuTrainingOutcome | null>(null);
  // finishTraining is a server timestamp, so it is compared on the server clock.
  const [clientNow, setClientNow] = useState(() => Date.now());
  const serverNow = clientNow - timeDiff;

  const queue = api.jutsu.getTrainingQueue.useQuery();
  const students = api.sensei.getStudents.useQuery({ userId: userData.userId });

  const boostUntil = getTerritoryWarBoostUntil(userData)?.getTime();
  useEffect(() => {
    setClientNow(Date.now());
  }, [userJutsus, boostUntil]);
  useRefreshAt([boostUntil], () => setClientNow(Date.now()), timeDiff);
  useRefreshAt(
    (userJutsus ?? []).map((row) => row.finishTraining),
    () => {
      setClientNow(Date.now());
      void refreshTraining();
    },
    timeDiff,
    !!userJutsus,
    // A training can also have ended since a page visited before read it.
    queue.data && new Date(Math.min(ownedAt, queue.dataUpdatedAt) - timeDiff),
  );

  const running = findJutsuInTraining(userJutsus, serverNow);
  // The stored level counts the one in training, and a waiting one is above it. Of a jutsu that
  // is not in training it tells nothing: a battle can raise that to a level that still waits.
  const isRunningNow = ({ jutsuId, level }: { jutsuId: string; level: number }) =>
    !!running && running.jutsuId === jutsuId && level <= running.level;

  // A level that starts leaves the queue before it shows at its jutsu, whichever read or
  // device started it. Until the jutsu are read as well the list stays as it was, or the level
  // would be nowhere. One that runs at its jutsu already is gone from it, and so is one the
  // player took out, also while the queue cannot be read again.
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const isStillIn = ({ id }: { id: string }) => !removedIds.includes(id);
  const [lastWaiting, setLastWaiting] = useState(queue.data?.waiting);
  const kept = lastWaiting?.filter((job) => isStillIn(job) && !isRunningNow(job));
  const hasOwned = !!userJutsus;
  const isOwnedBehind =
    hasOwned &&
    queue.dataUpdatedAt >= ownedAt &&
    !!kept?.some(({ id }) => !queue.data?.waiting.some((job) => job.id === id));
  if (!isOwnedBehind && queue.data && queue.data.waiting !== lastWaiting)
    setLastWaiting(queue.data.waiting);

  // Nor may the jutsu read together with the queue show a level that this read started.
  const startedAt = queue.data?.hasStarted || isOwnedBehind ? queue.dataUpdatedAt : 0;
  useEffect(() => {
    // A first read still under way may be older than the start, so it is waited for.
    if (!startedAt || !hasOwned) return;
    // A refresh that is already under way reads them after the queue.
    const options = { cancelRefetch: false };
    void utils.jutsu.getUserJutsus.invalidate(undefined, undefined, options);
    void utils.profile.getSidebarTimers.invalidate(undefined, undefined, options);
    // Another page with the queue has nothing to read again for it.
    utils.jutsu.getTrainingQueue.setData(
      undefined,
      (current) => current && getSettledJutsuTrainingQueue(current),
      { updatedAt: startedAt },
    );
  }, [startedAt, hasOwned, utils]);

  // The server numbers waiting levels from the stored one. A battle can raise that, and then
  // the queue lists a level the jutsu has already, which may still wait under a higher number
  // and price. Only a newer read can tell, asked for once per read of the jutsu.
  const isQueueBehind = queue.dataUpdatedAt < ownedAt;
  const isReached = ({ jutsuId, level }: { jutsuId: string; level: number }) =>
    !!userJutsus?.some((row) => row.jutsuId === jutsuId && level <= row.level);
  const doubtedAt = isQueueBehind && queue.data?.waiting.some(isReached) ? ownedAt : 0;
  useEffect(() => {
    if (!doubtedAt) return;
    const options = { cancelRefetch: false };
    void utils.jutsu.getTrainingQueue.invalidate(undefined, undefined, options);
  }, [doubtedAt, utils]);

  const isSuccess = !!outcome?.success;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(() => setOutcome(null), SUCCESS_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [isSuccess]);

  /**
   * Keep the answer to the running request; notices that came with it show as toasts. One that
   * was done only in part is told like a refusal, as the player has to know of the rest.
   */
  const report = (result: {
    success: boolean;
    isPartial?: boolean;
    message: string;
  }) => {
    const request = flight.current();
    if (request)
      setOutcome({
        ...request,
        success: result.success && !result.isPartial,
        message: result.message,
      });
    showMutationToast(result, { hideSuccess: true, hideError: true });
  };
  /** Without an answer the ryo, the queue and the levels are all unknown. */
  const recover = async () => {
    if (await refreshTraining()) void updateUser(undefined, { revision: undefined });
  };

  const { mutateAsync: train } = api.jutsu.startTraining.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: () => ({
      revision: prepareUserUpdate(),
      training: prepareTrainingUpdate(),
      loadouts: prepareLoadoutUpdate(),
    }),
    onSuccess: async (result, variables, context) => {
      report(result);
      if (!result.success && result.userRecovery)
        await updateUser(result, { revision: context.revision, refetch: false });
      if (result.success && result.data) {
        sendGTMEvent({ event: "jutsu_training" });
        await Promise.allSettled([
          updateUser(result, { revision: context.revision, refetch: false }),
          // An auto-equipped jutsu joined the active loadout.
          result.equip && updateEquippedLoadout(result.equip, context.loadouts),
        ]);
        if (variables.jutsuId === TUTORIAL_JUTSU_ID) onLessonDone();
      }
      await updateTraining(result, context.training);
    },
    onSettled: async (_result, error, _variables, context) => {
      if (error && context) await recover();
    },
  });

  const { mutateAsync: stopRunning } = api.jutsu.stopTraining.useMutation({
    ...MUTATION_OPTIONS,
    onSuccess: async (result) => {
      report(result);
      await refreshTraining();
    },
    onSettled: async (_result, error) => {
      if (error) await recover();
    },
  });

  const { mutateAsync: cancelQueued } = api.jutsu.cancelQueuedTraining.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: prepareUserUpdate,
    onSuccess: async (result, { queueId }, revision) => {
      report(result);
      if (result.success) setRemovedIds((ids) => [...ids, queueId]);
      await refreshTraining();
      if (result.success)
        await updateUser(undefined, { revision, delta: result.userDelta });
    },
    onSettled: async (_result, error) => {
      if (error) await recover();
    },
  });

  /** Resolves to whether it was done; a second request meanwhile is not sent. */
  const request = async (
    wanted: JutsuTrainingRequest,
    send: () => Promise<{ success: boolean }>,
  ) => {
    const isDone = await flight.run(wanted, () => {
      setOutcome(null);
      return send().then(
        ({ success }) => success,
        (error: Error) => {
          setOutcome({ ...wanted, success: false, message: getFailureMessage(error) });
          return false;
        },
      );
    });
    return !!isDone;
  };

  const activeFinish = running?.finishTraining ?? null;
  const waiting = scheduleWaitingJutsu(
    ((isOwnedBehind || isQueueBehind) && kept) ||
      queue.data?.waiting.filter(isStillIn) ||
      [],
    activeFinish,
    new Date(serverNow),
  );
  const doneAt = (finish: Date) =>
    formatTimeOfDay(new Date(finish.getTime() + timeDiff), new Date(clientNow));
  const capacity = queue.data?.capacity ?? 1;

  return {
    /** The server's clock in epoch ms. */
    serverNow,
    timeDiff,
    status: queue.data ? "ready" : queue.isError ? "failed" : "pending",
    retry: () => void queue.refetch(),
    isRetrying: queue.isFetching,
    /** Students make training cheaper, so prices wait for them. */
    isPriceKnown: !students.isPending,
    students: students.data,
    capacity,
    running:
      running && activeFinish
        ? {
            jutsuId: running.jutsuId,
            name: running.jutsu.name,
            image: running.jutsu.image,
            level: running.level,
            finishesAt: activeFinish,
            doneAt: doneAt(activeFinish),
            startedAt:
              running.trainingStartedAt ??
              inferJutsuTrainingStartedAt(
                activeFinish,
                running.jutsu,
                running.level,
                userData,
              ),
          }
        : undefined,
    waiting: waiting.map((job): JutsuWaitingLevel => {
      // The owned one wears its reskin.
      const owned = userJutsus?.find((row) => row.jutsuId === job.jutsuId)?.jutsu;
      return {
        ...job,
        name: owned?.name ?? job.name,
        image: owned?.image ?? job.image,
        doneAt: doneAt(job.finishesAt),
      };
    }),
    start: ({ id: jutsuId, name }: Pick<Jutsu, "id" | "name">, levels: number) =>
      request({ action: "start", jutsuId, name }, () => train({ jutsuId, levels })),
    /** Takes a waiting level out of the queue, with its ryo back. */
    cancel: ({
      id,
      jutsuId,
      name,
    }: Pick<JutsuWaitingLevel, "id" | "jutsuId" | "name">) =>
      request({ action: "cancel", jutsuId, name, queueId: id }, () =>
        cancelQueued({ queueId: id }),
      ),
    /** Gives up the running training without its ryo. */
    stop: ({ jutsuId, name }: { jutsuId: string; name: string }) =>
      request({ action: "stop", jutsuId, name }, () => stopRunning()),
    /** The request being answered. */
    pending: flight.pending,
    isPending: flight.isPending,
    outcome,
    clearOutcome: () => setOutcome(null),
    /** Forgets a refusal and lets a success be read to its end. */
    clearRefusal: () => setOutcome((last) => (last?.success ? last : null)),
  } as const;
};

/** How long a success stays to be read. */
const SUCCESS_SHOWN_MS = 6000;

const MUTATION_OPTIONS = {
  // A training started or given up after a reconnect would surprise the player.
  networkMode: "always",
  // The outcome explains a lost connection beside the jutsu.
  meta: { handlesTransportError: true },
} as const;

const getFailureMessage = (error: Error) =>
  isRetryableTrpcError(error)
    ? "Could not confirm whether this was saved. Check your training queue and try again."
    : formatTrpcErrorMessage(error);

export type JutsuTraining = ReturnType<typeof useJutsuTraining>;

/** A level waiting for its turn, as the queue shows it. */
export type JutsuWaitingLevel =
  RouterOutputs["jutsu"]["getTrainingQueue"]["waiting"][number] & {
    /** Time of day it is done, on the player's clock. */
    doneAt: string;
  };

/** With the name its jutsu had then, as the answer can come after that has left every list. */
type JutsuTrainingRequest = { jutsuId: string; name: string } & (
  | { action: "start" | "stop" }
  | { action: "cancel"; queueId: string }
);

type JutsuTrainingOutcome = JutsuTrainingRequest & {
  /** Everything asked for was done. */
  success: boolean;
  message: string;
};
