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
 * worth reading; the others only speak up when they are refused.
 * @param userJutsus - every owned jutsu, to tell which one is forgotten
 */
export const useJutsuActions = (
  userJutsus: readonly { id: string; jutsuId: string }[] | undefined,
) => {
  const utils = api.useUtils();
  const feedback = useMutationFeedback();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { prepareJutsuUpdate, updateJutsuRows } = useJutsuCacheUpdate();
  const slotFlight = useSingleFlight();

  /** Reskins change the names and pictures in every list, which the answers do not hold. */
  const refreshReskins = () =>
    Promise.all([
      utils.jutsu.getUserJutsus.invalidate(),
      utils.jutsu.getUserReskins.invalidate(),
    ]);

  const unequipAll = api.jutsu.unequipAll.useMutation({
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
  });

  const forget = api.jutsu.forget.useMutation({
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
  });

  const buySlot = api.blackmarket.buyJutsuSlot.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success)
        await updateUser(undefined, { revision, delta: data.userDelta });
    },
    onSettled: () => slotFlight.release(),
  });

  const transferLevel = api.jutsu.transferLevel.useMutation({
    onMutate: () => ({ jutsus: prepareJutsuUpdate(), user: prepareUserUpdate() }),
    onSuccess: async (data, _variables, context) => {
      feedback.report(data);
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
  });

  const reskin = api.jutsu.createReskin.useMutation({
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
  });

  const removeReskin = api.jutsu.removeReskin.useMutation({
    onSuccess: async (data) => {
      showMutationToast(data, { hideSuccess: true });
      if (data.success) await refreshReskins();
    },
  });

  const evolve = api.jutsu.evolveJutsu.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _variables, revision) => {
      feedback.report(data);
      if (data.success) {
        await Promise.all([
          utils.jutsu.getUserJutsus.invalidate(),
          utils.jutsu.getEvolutions.invalidate(),
          utils.jutsu.getLoadouts.invalidate(),
          updateUser(data, { revision }),
        ]);
      }
    },
  });

  return {
    unequipAll,
    forget,
    /** `onBought` runs once the slot is there; a second press while buying does nothing. */
    buySlot: {
      isPending: buySlot.isPending,
      buy: (onBought: () => void) => {
        if (!slotFlight.claim()) return;
        buySlot.mutate(undefined, {
          onSuccess: (data) => {
            if (data.success) onBought();
          },
        });
      },
    },
    transferLevel,
    reskin,
    removeReskin,
    evolve,
    feedback: feedback.feedback,
    clearFeedback: feedback.clear,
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

export type JutsuActions = ReturnType<typeof useJutsuActions>;
