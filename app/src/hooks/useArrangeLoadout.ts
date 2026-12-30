"use client";

import { useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { getArrangedLoadoutUserUpdate } from "@/deltas/jutsu";
import { useLoadoutJutsusCacheUpdate } from "@/hooks/useJutsuCacheUpdate";
import { useJutsuLoadoutCacheUpdate } from "@/hooks/useJutsuLoadoutCacheUpdate";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { arrangeJutsuLoadout, type JutsuLoadoutState } from "@/libs/jutsuLoadout";
import { formatTrpcErrorMessage, isRetryableTrpcError } from "@/utils/error";
import { useUserDataSelector } from "@/utils/UserContext";
import type { JutsuLoadoutChange } from "@/validators/jutsu";

/**
 * Change the active jutsu loadout one step at a time. `shown` is the loadout as the player
 * sees it: its stored order and the equipped jutsu, which the server compares with its own.
 * A change shows at once in the loadouts, the jutsu lists and the profile; a refused or
 * failed one puts the old state back and is explained by `refusal` until the next try.
 */
export const useArrangeLoadout = (
  shown: (JutsuLoadoutState & { loadoutId: string }) | undefined,
) => {
  const utils = api.useUtils();
  const {
    data: profile,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector((user) => ({
    loadout: user.loadout,
    jutsus: user.jutsus,
  }));
  const { prepareLoadoutUpdate, updateLoadoutOrder } = useJutsuLoadoutCacheUpdate();
  const { prepareLoadoutJutsusUpdate, showLoadoutJutsus, updateLoadoutJutsus } =
    useLoadoutJutsusCacheUpdate();
  const flight = useSingleFlight<JutsuLoadoutChange>();
  const [refusal, setRefusal] = useState<JutsuLoadoutRefusal | null>(null);

  const prepare = () => ({
    loadouts: prepareLoadoutUpdate(),
    jutsus: prepareLoadoutJutsusUpdate(),
    user: prepareUserUpdate(),
  });

  /**
   * An active loadout beyond the player's allowance is missing from the list, which can only
   * be told once that was read.
   */
  const isListed = (loadoutId: string) =>
    utils.jutsu.getLoadouts.getData()?.some(({ id }) => id === loadoutId) ?? true;

  /**
   * Show an unconfirmed state over the caches as `at` captured them. A cache that was being
   * read then, or that has changed since, is left to its read. Resolves to whether every
   * list of jutsu shows it.
   */
  const show = async (
    { loadoutId, jutsuIds, equippedJutsuIds }: NonNullable<typeof shown>,
    user: ProfileLoadout,
    at: ReturnType<typeof prepare>,
  ) => {
    const [, lists] = await Promise.all([
      at.loadouts.revision === undefined || !isListed(loadoutId)
        ? undefined
        : updateLoadoutOrder(loadoutId, jutsuIds, at.loadouts),
      showLoadoutJutsus(equippedJutsuIds, at.jutsus),
      updateUser((current) => (current.jutsuLoadout === loadoutId ? user : undefined), {
        revision: at.user,
        refetch: false,
      }),
    ]);
    return lists.every(Boolean);
  };

  /** Read every view of the loadout again when the cached one is not the stored one. */
  const refresh = () => {
    void utils.jutsu.getLoadouts.invalidate();
    void utils.jutsu.getUserJutsus.invalidate();
    void updateUser(undefined, { revision: undefined });
  };

  const { mutateAsync } = api.jutsu.arrangeLoadout.useMutation({
    // A change saved after a reconnect would surprise the player, so it fails offline.
    networkMode: "always",
    // The refusal explains a lost connection beside the loadout.
    meta: { handlesTransportError: true },
    onMutate: async (input) => {
      const before = getSeenState(input);
      const arrangement = arrangeJutsuLoadout(before, input.change);
      if (arrangement) {
        await show(
          { ...arrangement, loadoutId: input.loadoutId },
          getArrangedLoadoutUserUpdate(arrangement).userPatch,
          prepare(),
        );
      }
      return { before, profile, shown: prepare() };
    },
    // Without a local onError, the shared handler still reports session and server failures.
    onSettled: async (result, _error, input, context) => {
      // The request was rejected before it started, so nothing was shown or sent.
      if (!context) return;
      const { loadoutId } = input;
      if (result?.success && result.data) {
        const { jutsuIds, equippedJutsuIds } = result.data;
        if (isListed(loadoutId))
          void updateLoadoutOrder(loadoutId, jutsuIds, context.shown.loadouts);
        void updateLoadoutJutsus(equippedJutsuIds, context.shown.jutsus);
        void updateUser(
          (current) =>
            current.jutsuLoadout === loadoutId ? result.userPatch : undefined,
          { revision: context.shown.user },
        );
        return;
      }
      const isTakenBack = await show(
        { ...context.before, loadoutId },
        { loadout: context.profile?.loadout, jutsus: context.profile?.jutsus },
        context.shown,
      );
      // A failed request may still have saved the change, and what another change touched
      // meanwhile did not get its old state back.
      if (!result || result.isLoadoutStale || !isTakenBack) refresh();
    },
  });

  /**
   * Apply one change. Resolves to its outcome, or to undefined without a request while
   * another change is saving or when this one would change nothing.
   */
  const arrange = async (
    change: JutsuLoadoutChange,
  ): Promise<{ success: boolean; message: string } | undefined> => {
    if (!shown || !arrangeJutsuLoadout(shown, change)) return undefined;
    return flight.run(change, async () => {
      setRefusal(null);
      const outcome = await mutateAsync({
        loadoutId: shown.loadoutId,
        change,
        expectedJutsuIds: shown.jutsuIds,
        expectedEquippedIds: shown.equippedJutsuIds,
      }).then(
        ({ success, message }) => ({ success, message }),
        (error: Error) => ({ success: false, message: getFailureMessage(error) }),
      );
      if (!outcome.success) setRefusal({ change, message: outcome.message });
      return outcome;
    });
  };

  return {
    arrange,
    isPending: flight.isPending,
    refusal,
    /** Explain a change that is not worth sending as if the server had refused it. */
    refuse: (change: JutsuLoadoutChange, message: string) =>
      setRefusal({ change, message }),
    clearRefusal: () => setRefusal(null),
  };
};

/** The loadout a request was made from. */
const getSeenState = (
  input: RouterInputs["jutsu"]["arrangeLoadout"],
): JutsuLoadoutState => ({
  jutsuIds: input.expectedJutsuIds,
  equippedJutsuIds: input.expectedEquippedIds,
});

const getFailureMessage = (error: Error) =>
  isRetryableTrpcError(error)
    ? "Could not confirm whether this change was saved. Check your loadout and try again."
    : formatTrpcErrorMessage(error);

/** The change that was not made and why, in words for the player. */
export type JutsuLoadoutRefusal = { change: JutsuLoadoutChange; message: string };

type ProfileLoadout = {
  loadout?: { jutsuIds: string[] } | null;
  jutsus?: { jutsuId: string }[];
};
