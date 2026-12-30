"use client";

import { api } from "@/app/_trpc/client";
import {
  getForgottenJutsuProfilePatch,
  getForgottenJutsus,
  getTransferredJutsus,
  getUnequippedJutsus,
} from "@/deltas/jutsu";
import { useJutsuCacheUpdate } from "@/hooks/useJutsuCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserInfo } from "@/utils/UserContext";

/**
 * What a player can do with owned jutsu besides arranging the loadout, each with its cache
 * handling. `feedback` holds the last outcome of a transfer or evolution, whose result is
 * worth reading, `evolved` that of an evolution that was done; the others only speak up when
 * they are refused. Only one of them runs at a time: pressing again before it is done does
 * nothing. What they touch is read again when one gets no answer, before the next can run.
 * @param userJutsus - every owned jutsu, to tell which one is forgotten
 */
export const useJutsuActions = (
  userJutsus: readonly { id: string; jutsuId: string }[] | undefined,
) => {
  const utils = api.useUtils();
  const feedback = useMutationFeedback();
  const evolution = useMutationFeedback();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { prepareJutsuUpdate, updateJutsuRows } = useJutsuCacheUpdate();
  const flight = useSingleFlight();
  // A second press in the same moment would be refused by the server, which would hide
  // that the first one went through.
  const once =
    <Args extends unknown[]>(mutate: (...args: Args) => void) =>
    (...args: Args) => {
      if (flight.claim()) mutate(...args);
    };
  const onSettled = async (_result: unknown, error: unknown) => {
    if (error) await readAgain();
    flight.release();
  };

  /** Without an answer it may have been done all the same. */
  const readAgain = async () => {
    const isReached = await utils.jutsu.getUserJutsus
      .invalidate(undefined, undefined, { throwOnError: true })
      .then(
        () => true,
        () => false,
      );
    // Each read that fails says so, and one is enough: the others are left for later.
    const refetch = { refetchType: isReached ? "active" : "none" } as const;
    await Promise.all([
      utils.jutsu.getLoadouts.invalidate(undefined, refetch),
      utils.jutsu.getEvolutions.invalidate(undefined, refetch),
      utils.jutsu.getRecentTransfers.invalidate(undefined, refetch),
      utils.jutsu.getUserReskins.invalidate(undefined, refetch),
      isReached && updateUser(undefined, { revision: undefined }),
    ]);
  };

  /** Reskins change the names and pictures in every list, which the answers do not hold. */
  const refreshReskins = () =>
    Promise.all([
      utils.jutsu.getUserJutsus.invalidate(),
      utils.jutsu.getUserReskins.invalidate(),
    ]);

  const unequipAll = api.jutsu.unequipAll.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: () => ({ jutsus: prepareJutsuUpdate(), user: prepareUserUpdate() }),
    onSuccess: async (data, _variables, context) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        await Promise.all([
          updateUser(data, { revision: context.user }),
          updateJutsuRows(getUnequippedJutsus, context.jutsus),
          // Selection can change in another tab before the server clears its live pointer.
          utils.jutsu.getLoadouts.invalidate(),
        ]);
      }
    },
    onSettled,
  });

  const forget = api.jutsu.forget.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: ({ id }) => ({
      jutsus: prepareJutsuUpdate(),
      user: prepareUserUpdate(),
      owned: userJutsus?.find((row) => row.id === id),
    }),
    onSuccess: async (data, { id }, context) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        await Promise.all([
          updateJutsuRows(
            (rows, input) => getForgottenJutsus(rows, id, input),
            context.jutsus,
          ),
          updateUser(
            (current) => getForgottenJutsuProfilePatch(current, context.owned, id),
            { revision: context.user },
          ),
        ]);
      }
    },
    onSettled,
  });

  const buySlot = api.blackmarket.buyJutsuSlot.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success)
        await updateUser(undefined, { revision, delta: data.userDelta });
    },
    onSettled,
  });

  const transferLevel = api.jutsu.transferLevel.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: () => ({ jutsus: prepareJutsuUpdate(), user: prepareUserUpdate() }),
    onSuccess: async (data, _variables, context) => {
      feedback.report(data);
      // A refusal can come from a price that is not the one shown.
      if (!data.success) await utils.jutsu.getRecentTransfers.invalidate();
      if (data.success) {
        await Promise.all([
          updateJutsuRows(
            (rows, input) => getTransferredJutsus(rows, data.transfer, input),
            context.jutsus,
          ),
          // The transfer log decides the remaining free transfers.
          utils.jutsu.getRecentTransfers.invalidate(),
          updateUser(undefined, { revision: context.user, delta: data.userDelta }),
        ]);
      }
    },
    onSettled,
  });

  const reskin = api.jutsu.createReskin.useMutation({
    ...MUTATION_OPTIONS,
    onSuccess: async (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) {
        await Promise.all([
          refreshReskins(),
          // A first reskin costs reputation, which the answer does not hold either.
          updateUser(undefined, { revision: undefined }),
        ]);
      }
    },
    onSettled,
  });

  const removeReskin = api.jutsu.removeReskin.useMutation({
    ...MUTATION_OPTIONS,
    onSuccess: async (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) await refreshReskins();
    },
    onSettled,
  });

  const evolve = api.jutsu.evolveJutsu.useMutation({
    ...MUTATION_OPTIONS,
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      (data.success ? evolution : feedback).report(data);
      if (data.success) {
        await Promise.all([
          utils.jutsu.getUserJutsus.invalidate(),
          utils.jutsu.getEvolutions.invalidate(),
          utils.jutsu.getLoadouts.invalidate(),
          updateUser(data, { revision }),
        ]);
      }
    },
    onSettled,
  });

  return {
    unequipAll: { isPending: unequipAll.isPending, mutate: once(unequipAll.mutate) },
    forget: { isPending: forget.isPending, mutate: once(forget.mutate) },
    /** `onBought` runs once the slot is there. */
    buySlot: {
      isPending: buySlot.isPending,
      buy: once((onBought: () => void) =>
        buySlot.mutate(undefined, {
          onSuccess: (data) => {
            if (data.success) onBought();
          },
        }),
      ),
    },
    transferLevel: {
      isPending: transferLevel.isPending,
      mutate: once(transferLevel.mutate),
    },
    reskin: { isPending: reskin.isPending, mutate: once(reskin.mutate) },
    removeReskin: {
      isPending: removeReskin.isPending,
      mutate: once(removeReskin.mutate),
    },
    evolve: { isPending: evolve.isPending, mutate: once(evolve.mutate) },
    feedback: feedback.feedback,
    /** An evolution that was done, whose jutsu is gone with its details. */
    evolved: evolution.feedback,
    clearFeedback: () => {
      feedback.clear();
      evolution.clear();
    },
    /** One of them is saving; the loadout and the other actions wait for it. */
    isPending: [
      unequipAll,
      forget,
      buySlot,
      transferLevel,
      reskin,
      removeReskin,
      evolve,
    ].some((mutation) => mutation.isPending),
  };
};

/** Spent, forgotten or moved after a reconnect, it would surprise the player. */
const MUTATION_OPTIONS = { networkMode: "always" } as const;

export type JutsuActions = ReturnType<typeof useJutsuActions>;
