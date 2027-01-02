"use client";

import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import type { TRPC_ERROR_CODE_KEY } from "@trpc/server/rpc";
import type { RefObject } from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import {
  getFarmBulkMutationUpdate,
  getFarmMutationUpdate,
  syncFarmNotifications,
} from "@/deltas/farming";
import { FARM_MAX_CROP_SELL_QUANTITY } from "@/drizzle/constants";
import { useNow } from "@/hooks/useNow";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { summarizeFarmPlots } from "@/libs/farming";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type {
  FarmEffect,
  FarmMutationResponse,
  FarmPlotState,
  FarmShopEntryState,
} from "@/validators/farming";

type FarmWork = {
  /** Actions whose result is not on the page yet. */
  actions: Set<Promise<unknown>>;
  profileRead: Promise<unknown> | null;
  /** The last profile read failed, and a profile in that state takes no changes. */
  isProfileUnread: boolean;
};
/** Kept beside the cache they change, as both outlive a farm that is closed and reopened. */
const farmWork = new WeakMap<QueryClient, FarmWork>();
const getFarmWork = (client: QueryClient) => {
  const work = farmWork.get(client) ?? {
    actions: new Set(),
    profileRead: null,
    isProfileUnread: false,
  };
  farmWork.set(client, work);
  return work;
};

/** Coordinate farm actions and keep controls pending until confirmed changes are reconciled. */
export function useFarmController() {
  const utils = api.useUtils();
  const queryClient = useQueryClient();
  const farmKey = useMemo(
    () => getQueryKey(api.farming.getFarmState, undefined, "query"),
    [],
  );
  const farmCache =
    useQueryCacheUpdate<RouterOutputs["farming"]["getFarmState"]>(farmKey);
  const {
    data: meal,
    timeDiff,
    prepareUserUpdate,
    updateUser,
    refreshUser,
    updateNotifications,
  } = useRequiredUserDataSelector(
    (user) => user.raidBuffs?.find((buff) => buff.itemId) ?? null,
  );
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number | null>(null);
  const [pendingPlotSlots, setPendingPlotSlots] = useState<Set<number>>(new Set());
  const pendingPlotSlotsRef = useRef<Set<number>>(new Set());
  const [pendingInventoryKeys, setPendingInventoryKeys] = useState<Set<string>>(
    new Set(),
  );
  const [pendingBulkAction, setPendingBulkAction] = useState<string | null>(null);
  const pendingBulkActionRef = useRef<string | null>(null);
  const pendingInventoryKeysRef = useRef<Set<string>>(new Set());
  const [announcement, setAnnouncement] = useState("");
  const [announcementSuccess, setAnnouncementSuccess] = useState(true);
  const clockNow = useNow(5_000);
  const [effectEvent, setEffectEvent] = useState<{
    id: number;
    slotIndex: number;
    effect: FarmEffect;
  } | null>(null);

  const query = api.farming.getFarmState.useQuery(undefined, {
    refetchInterval: 30_000,
  });
  const { refetch: refetchFarm } = query;
  // A new meal can replace a farming bonus while the cached farm is closed.
  useRefreshAt(
    [
      meal?.createdAt,
      meal?.effects.some((effect) => effect.type === "decreasefarmingtime")
        ? meal.expiresAt
        : undefined,
    ],
    () => void query.refetch({ cancelRefetch: false }),
    timeDiff,
    !!query.data,
    new Date(query.dataUpdatedAt - timeDiff),
  );
  const mutationOptions = {
    onMutate: prepareUserUpdate,
    onSuccess: async (
      result: FarmMutationResponse,
      _input: unknown,
      revision: number | undefined,
    ) => {
      if (result.success || result.userRecovery || result.userDelta !== undefined)
        await updateUser(result, { revision, refetch: false });
    },
  };
  const plantMutation = api.farming.plantSeed.useMutation(mutationOptions);
  const waterMutation = api.farming.waterPlot.useMutation(mutationOptions);
  const fertilizeMutation = api.farming.applyFertilizer.useMutation(mutationOptions);
  const harvestMutation = api.farming.harvestPlot.useMutation(mutationOptions);
  const plantAllMutation = api.farming.plantAllEmpty.useMutation(mutationOptions);
  const waterAllMutation = api.farming.waterAll.useMutation(mutationOptions);
  const fertilizeAllMutation = api.farming.fertilizeAll.useMutation(mutationOptions);
  const harvestAllMutation = api.farming.harvestAll.useMutation(mutationOptions);
  const buyMutation = api.farming.buyShopItem.useMutation(mutationOptions);
  const sellMutation = api.farming.sellCrop.useMutation(mutationOptions);
  const extractMutation = api.farming.extractSeeds.useMutation(mutationOptions);

  const farmState = query.data ?? null;
  const now = useMemo(() => new Date(clockNow - timeDiff), [clockNow, timeDiff]);
  const selectedPlot = useMemo(
    () =>
      selectedSlotIndex === null
        ? null
        : (farmState?.plots.find((plot) => plot.slotIndex === selectedSlotIndex) ??
          null),
    [farmState, selectedSlotIndex],
  );
  const summary = useMemo(
    () => summarizeFarmPlots(farmState?.plots ?? [], now),
    [farmState?.plots, now],
  );

  const setPendingPlot = useCallback((slotIndex: number, pending: boolean) => {
    togglePending(pendingPlotSlotsRef, setPendingPlotSlots, slotIndex, pending);
  }, []);

  const setPendingInventoryKey = useCallback((key: string, pending: boolean) => {
    togglePending(pendingInventoryKeysRef, setPendingInventoryKeys, key, pending);
  }, []);

  const showResult = useCallback((result: FarmMutationResponse) => {
    showMutationToast(result, { hideSuccess: true, hideError: true });
    setAnnouncementSuccess(result.success);
    setAnnouncement(result.message);
  }, []);

  /** Clear farm notices the confirmed plots no longer warrant, from the latest profile list. */
  const syncNotifications = useCallback(async () => {
    const isOutdated = () => queryClient.getQueryState(farmKey)?.isInvalidated;
    // Offline or with the farm closed, outdated plots are only marked and not read yet.
    if (isOutdated()) await refetchFarm({ cancelRefetch: false });
    if (isOutdated()) return;
    await updateNotifications((current) => {
      const plots = utils.farming.getFarmState.getData()?.plots;
      return plots
        ? syncFarmNotifications(current, plots, new Date(Date.now() - timeDiff))
        : current;
    });
  }, [utils, timeDiff, updateNotifications, queryClient, farmKey, refetchFarm]);

  const waitForActions = useCallback(async () => {
    const { actions } = getFarmWork(queryClient);
    while (actions.size) await Promise.allSettled(actions);
  }, [queryClient]);

  /**
   * Read what an action without an answer may have changed. The profile brings the XP, coins
   * and notices, also with the farm closed; when only the farm could be read, its plots
   * correct the notices. Offline this waits for the connection.
   */
  const readUnknownOutcome = useCallback(async () => {
    const work = getFarmWork(queryClient);
    const read = async () => {
      await waitForActions();
      const [farm, isProfileRead] = await Promise.all([refetchFarm(), refreshUser()]);
      work.isProfileUnread = !isProfileRead;
      if (!isProfileRead && farm.isSuccess) await syncNotifications();
    };
    // Taken before the wait, so that no further action starts between the two.
    work.profileRead ??= read().finally(() => {
      work.profileRead = null;
    });
    await work.profileRead;
  }, [queryClient, waitForActions, refetchFarm, refreshUser, syncNotifications]);

  /**
   * Run an action until its result is on the page. A profile read replaces what an action
   * adds to the profile meanwhile, so neither starts while the other is under way.
   */
  const runAction = useCallback(
    async <T>(action: () => Promise<T>) => {
      const work = getFarmWork(queryClient);
      while (work.profileRead) await work.profileRead;
      const running = action();
      work.actions.add(running);
      const result = await running.finally(() => work.actions.delete(running));
      // With an answer the connection is back, so make up for the read that failed.
      if (work.isProfileUnread) await readUnknownOutcome();
      return result;
    },
    [queryClient, readUnknownOutcome],
  );

  /** Correct the notices after a refusal, once the farm is marked for reading again. */
  const settleRefusal = useCallback(async () => {
    await waitForActions();
    // Changing the notices would cancel a running profile read, which corrects them itself.
    const { profileRead } = getFarmWork(queryClient);
    if (profileRead) await profileRead;
    else await syncNotifications();
  }, [queryClient, waitForActions, syncNotifications]);

  /** Read again what an action that threw may have changed, and no more than that. */
  const settleError = useCallback(
    async (error: unknown) => {
      if (!isTurnedAway(error)) return await readUnknownOutcome();
      await utils.farming.getFarmState.invalidate();
      await settleRefusal();
    },
    [utils, readUnknownOutcome, settleRefusal],
  );

  /** Report a failed request, reconciling what it may or may not have changed. */
  const recoverFailure = useCallback(
    async (error: unknown, fallback: string) => {
      const message = error instanceof Error ? error.message : fallback;
      setAnnouncement(message);
      showMutationToast({ success: false, message }, { hideError: true });
      setAnnouncementSuccess(false);
      await settleError(error);
    },
    [settleError],
  );

  /** Prevent overlapping plot actions and reconcile the revision captured before each write. */
  const runPlotAction = useCallback(
    async (
      plot: FarmPlotState,
      effect: FarmEffect,
      request: () => Promise<FarmMutationResponse>,
      userItemId?: string,
    ) => {
      if (pendingPlotSlotsRef.current.has(plot.slotIndex)) return;
      setPendingPlot(plot.slotIndex, true);
      try {
        const isAccepted = await runAction(async () => {
          const snapshot = farmCache.prepareUpdate();
          const result = await request();
          showResult(result);
          await farmCache.updateCache(
            // After a refusal the plot is not what the player saw, so read it again.
            (current) =>
              current && result.success
                ? getFarmMutationUpdate(current, result, effect, userItemId)
                : undefined,
            snapshot,
          );
          if (result.success) await syncNotifications();
          return result.success;
        });
        if (isAccepted) {
          setEffectEvent({ id: Date.now(), slotIndex: plot.slotIndex, effect });
          return;
        }
        await settleRefusal();
      } catch (error) {
        await recoverFailure(error, "Farm action failed");
      } finally {
        setPendingPlot(plot.slotIndex, false);
      }
    },
    [
      setPendingPlot,
      farmCache,
      recoverFailure,
      runAction,
      settleRefusal,
      showResult,
      syncNotifications,
    ],
  );

  const plant = useCallback(
    (plot: FarmPlotState, seedItemId: string) => {
      void runPlotAction(plot, "plant", () =>
        plantMutation.mutateAsync({ plotId: plot.id, seedItemId }),
      );
    },
    [plantMutation, runPlotAction],
  );
  const water = useCallback(
    (plot: FarmPlotState) => {
      void runPlotAction(plot, "water", () =>
        waterMutation.mutateAsync({ plotId: plot.id }),
      );
    },
    [waterMutation, runPlotAction],
  );
  const fertilize = useCallback(
    (plot: FarmPlotState, userItemId: string) => {
      void runPlotAction(
        plot,
        "fertilize",
        () => fertilizeMutation.mutateAsync({ plotId: plot.id, userItemId }),
        userItemId,
      );
    },
    [fertilizeMutation, runPlotAction],
  );
  const harvest = useCallback(
    (plot: FarmPlotState) => {
      void runPlotAction(plot, "harvest", () =>
        harvestMutation.mutateAsync({ plotId: plot.id }),
      );
    },
    [harvestMutation, runPlotAction],
  );

  const runBulkAction = useCallback(
    async (key: string, request: () => Promise<FarmMutationResponse>) => {
      if (pendingBulkActionRef.current) return false;
      pendingBulkActionRef.current = key;
      setPendingBulkAction(key);
      try {
        return await runAction(async () => {
          const snapshot = farmCache.prepareUpdate();
          const result = await request();
          showResult(result);
          // Partial bulk failures may already have changed plots or granted crops.
          await farmCache.updateCache(
            (current) =>
              current ? getFarmBulkMutationUpdate(current, result, key) : undefined,
            snapshot,
          );
          await syncNotifications();
          return result.success;
        });
      } catch (error) {
        await recoverFailure(error, "Bulk farm action failed");
        return false;
      } finally {
        pendingBulkActionRef.current = null;
        setPendingBulkAction(null);
      }
    },
    [farmCache, recoverFailure, runAction, showResult, syncNotifications],
  );

  const plantAll = useCallback(
    (seedItemId: string) =>
      runBulkAction("plant", () => plantAllMutation.mutateAsync({ seedItemId })),
    [plantAllMutation, runBulkAction],
  );
  const waterAll = useCallback(
    () => runBulkAction("water", () => waterAllMutation.mutateAsync()),
    [runBulkAction, waterAllMutation],
  );
  const fertilizeAll = useCallback(
    (userItemId: string) =>
      runBulkAction("fertilize", () =>
        fertilizeAllMutation.mutateAsync({ userItemId }),
      ),
    [fertilizeAllMutation, runBulkAction],
  );
  const harvestAll = useCallback(
    () => runBulkAction("harvest", () => harvestAllMutation.mutateAsync()),
    [harvestAllMutation, runBulkAction],
  );

  /** Reconcile inventory actions without restoring snapshots that could undo another action. */
  const runInventoryAction = useCallback(
    async (
      key: string,
      request: () => Promise<FarmMutationResponse>,
      userItemId?: string,
    ) => {
      if (pendingInventoryKeysRef.current.has(key)) return false;
      setPendingInventoryKey(key, true);
      try {
        return await runAction(async () => {
          const snapshot = farmCache.prepareUpdate();
          const result = await request();
          showResult(result);
          if (!result.success) {
            if (result.userRecovery || result.userDelta !== undefined)
              await farmCache.updateCache(undefined, snapshot);
            return false;
          }
          await farmCache.updateCache(
            (current) =>
              current
                ? getFarmMutationUpdate(
                    current,
                    result,
                    key.split(":")[0] ?? "",
                    userItemId,
                  )
                : undefined,
            snapshot,
          );
          return true;
        });
      } catch (error) {
        await recoverFailure(error, "Transaction failed");
        return false;
      } finally {
        setPendingInventoryKey(key, false);
      }
    },
    [farmCache, setPendingInventoryKey, recoverFailure, runAction, showResult],
  );

  const buy = useCallback(
    async (entry: FarmShopEntryState, quantity: number) => {
      const succeeded = await runInventoryAction(
        `buy:${entry.type}:${entry.itemId ?? "upgrade"}`,
        () =>
          buyMutation.mutateAsync({
            type: entry.type,
            itemId: entry.itemId,
            quantity,
          }),
      );
      if (succeeded && entry.type === "PLOT" && farmState) {
        setEffectEvent({
          id: Date.now(),
          slotIndex: farmState.totalPlots,
          effect: "expand",
        });
      }
      return succeeded;
    },
    [buyMutation, farmState, runInventoryAction],
  );

  const sell = useCallback(
    (userItemId: string, quantity: number) =>
      runInventoryAction(
        `sell:${userItemId}`,
        () => sellMutation.mutateAsync({ userItemId, quantity }),
        userItemId,
      ),
    [runInventoryAction, sellMutation],
  );
  /**
   * Sells every listed crop stack through the per-stack sale, in chunks of the sale
   * limit, stopping at the first rejection; reports one summary instead of a toast per sale.
   */
  const sellAll = useCallback(
    async (crops: { userItemId: string; quantity: number; sellValue: number }[]) => {
      const key = "sell:all";
      if (pendingInventoryKeysRef.current.has(key)) return false;
      setPendingInventoryKey(key, true);
      let sold = 0;
      let earned = 0;
      let failure: string | null = null;
      let thrown: { error: unknown } | null = null;
      try {
        for (const crop of crops) {
          let remaining = crop.quantity;
          while (remaining > 0 && !failure) {
            const quantity = Math.min(FARM_MAX_CROP_SELL_QUANTITY, remaining);
            const result = await runAction(async () => {
              const snapshot = farmCache.prepareUpdate();
              const answer = await sellMutation.mutateAsync({
                userItemId: crop.userItemId,
                quantity,
              });
              if (answer.success)
                await farmCache.updateCache(
                  (current) =>
                    current
                      ? getFarmMutationUpdate(current, answer, "sell", crop.userItemId)
                      : undefined,
                  snapshot,
                );
              return answer;
            });
            if (!result.success) {
              failure = result.message;
              break;
            }
            remaining -= quantity;
            sold += quantity;
            earned += quantity * crop.sellValue;
          }
          if (failure) break;
        }
      } catch (error) {
        failure = error instanceof Error ? error.message : "Transaction failed";
        thrown = { error };
      }
      const summary = `Sold ${sold} ${sold === 1 ? "crop" : "crops"} for ${earned.toLocaleString()} farm coins`;
      const message = failure
        ? sold > 0
          ? `${summary}. ${failure}`
          : failure
        : summary;
      showMutationToast(
        { success: !failure, message },
        { hideSuccess: true, hideError: true },
      );
      setAnnouncementSuccess(!failure);
      setAnnouncement(message);
      if (thrown) await settleError(thrown.error);
      else if (failure) await utils.farming.getFarmState.invalidate();
      setPendingInventoryKey(key, false);
      return !failure;
    },
    [sellMutation, farmCache, utils, runAction, setPendingInventoryKey, settleError],
  );
  const extract = useCallback(
    (extractorSlot: number, userItemId: string, quantity: number) =>
      runInventoryAction(`extract:${extractorSlot}:${userItemId}`, () =>
        extractMutation.mutateAsync({ extractorSlot, userItemId, quantity }),
      ),
    [extractMutation, runInventoryAction],
  );

  return {
    query,
    farmState,
    selectedSlotIndex,
    selectedPlot,
    setSelectedSlotIndex,
    summary,
    now,
    pendingPlotSlots,
    pendingInventoryKeys,
    pendingBulkAction,
    announcement,
    announcementSuccess,
    effectEvent,
    timeDiff,
    plant,
    water,
    fertilize,
    harvest,
    plantAll,
    waterAll,
    fertilizeAll,
    harvestAll,
    buy,
    sell,
    sellAll,
    extract,
  };
}

/** Answers that leave open whether the action took effect, just like no answer at all. */
const UNKNOWN_OUTCOME_CODES: readonly TRPC_ERROR_CODE_KEY[] = [
  "INTERNAL_SERVER_ERROR",
  "TIMEOUT",
  "CLIENT_CLOSED_REQUEST",
  "BAD_GATEWAY",
  "SERVICE_UNAVAILABLE",
  "GATEWAY_TIMEOUT",
];

/**
 * Whether the server answered an action with an error that changed nothing. A cut
 * connection or a gateway's own error page carries no code.
 */
const isTurnedAway = (error: unknown) => {
  const code =
    error instanceof TRPCClientError
      ? (error.data as { code?: TRPC_ERROR_CODE_KEY } | undefined)?.code
      : undefined;
  return !!code && !UNKNOWN_OUTCOME_CODES.includes(code);
};

/** Replace a pending set so its ref and rendered state always hold the same members. */
const togglePending = <T>(
  pendingRef: RefObject<Set<T>>,
  setPending: (next: Set<T>) => void,
  key: T,
  pending: boolean,
) => {
  const next = new Set(pendingRef.current);
  if (pending) next.add(key);
  else next.delete(key);
  pendingRef.current = next;
  setPending(next);
};
