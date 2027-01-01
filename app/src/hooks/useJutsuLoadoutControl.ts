"use client";

import { useState } from "react";
import { api } from "@/app/_trpc/client";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useArrangeLoadout } from "@/hooks/useArrangeLoadout";
import { buildJutsuEquipCaps } from "@/libs/jutsu";
import {
  describeJutsuLoadoutChange,
  getShownJutsuOrder,
  listJutsuEquipLimits,
} from "@/libs/jutsuLoadout";
import { calcJutsuEquipLimit } from "@/libs/jutsuRequirements";
import type { UserWithRelations } from "@/routers/profile";
import type { JutsuLoadoutChange } from "@/validators/jutsu";

/**
 * The active loadout as the jutsu window shows and changes it. Every way to change it goes
 * through `submit`, which keeps back what the rules known here refuse and explains it as a
 * refusal of the server would be; `preview` tells the same beforehand.
 */
export const useJutsuLoadoutControl = ({
  userData,
  userJutsus,
  loadout,
  isBusy,
  onSubmit,
}: {
  userData: NonNullable<UserWithRelations>;
  /** Every owned jutsu; undefined until they are read. */
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** The active loadout with its stored order. */
  loadout: { loadoutId: string; jutsuIds: string[] } | undefined;
  /** Something else is changing the loadout or a jutsu. */
  isBusy: boolean;
  /** A change is about to be tried, so what was said before is over. */
  onSubmit?: () => void;
}) => {
  const { data: limits } = api.misc.getJutsuEquipLimits.useQuery();
  const [done, setDone] = useState("");
  /** What the jutsu of the last change was called then, as it can be forgotten elsewhere. */
  const [askedName, setAskedName] = useState("");

  // The loadout counts every equipped jutsu, as the server does.
  const equipped = userJutsus?.filter((row) => row.equipped);
  const shown = loadout &&
    equipped && {
      ...loadout,
      equippedJutsuIds: equipped.map((row) => row.jutsuId),
    };
  const { arrange, isPending, refusal, refuse, clearRefusal } =
    useArrangeLoadout(shown);
  const caps = limits && buildJutsuEquipCaps(limits, "unranked");
  const maxEquip = calcJutsuEquipLimit(userData);
  const count = equipped?.length ?? 0;
  const room: "free" | "full" | "over" =
    count < maxEquip ? "free" : count === maxEquip ? "full" : "over";
  const isChanging = isPending || isBusy;

  const preview = (change: JutsuLoadoutChange) =>
    shown &&
    userJutsus &&
    describeJutsuLoadoutChange({
      change,
      state: shown,
      owned: userJutsus,
      maxEquip,
      caps,
      // Requirements count worn gear and skills, which the profile sums up on the server.
      user: userData.effectiveMasteries && userData,
    });

  /** Resolves to whether the change was made. */
  const submit = async (change: JutsuLoadoutChange) => {
    const planned = isChanging ? undefined : preview(change);
    if (!planned) return false;
    setDone("");
    const asked = userJutsus?.find(({ jutsuId }) => jutsuId === change.jutsuId);
    setAskedName(asked?.jutsu.name ?? "");
    onSubmit?.();
    if (planned.refusal) {
      refuse(change, planned.refusal.message);
      return false;
    }
    const outcome = await arrange(change);
    if (outcome?.success) setDone(planned.done);
    return !!outcome?.success;
  };

  return {
    /** The active loadout is known, so a change can name what the player saw. */
    isReady: !!shown,
    loadoutId: loadout?.loadoutId,
    equipped,
    /** The ids of the equipped jutsu in the order of their places. */
    shownJutsuIds: shown ? getShownJutsuOrder(shown) : [],
    maxEquip,
    /** Whether another jutsu fits, has to replace one, or cannot be equipped at all. */
    room,
    preview,
    submit,
    /** A change of the loadout is being saved. */
    isPending,
    isBusy,
    /** Nothing about the loadout can be changed now. */
    isChanging,
    refusal: refusal && { ...refusal, name: askedName },
    /** Forgets what became of the last change. */
    clearRefusal: () => {
      setDone("");
      clearRefusal();
    },
    /** What the last change did, for screen readers. */
    done,
    /** Every category limit as it stands. */
    limits: equipped && caps ? listJutsuEquipLimits(equipped, caps) : [],
  };
};

export type JutsuLoadoutControl = ReturnType<typeof useJutsuLoadoutControl>;
