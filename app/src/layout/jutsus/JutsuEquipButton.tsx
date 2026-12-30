"use client";

import { Lock } from "lucide-react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useFocusAfterPending } from "@/hooks/useFocusAfterPending";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import { MAIN_ACTION } from "@/layout/items/controls";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { cn } from "@/libs/shadui";

/**
 * Equips or unequips the opened jutsu. Its second line says beforehand what a press does or
 * why it cannot: the place it takes, that another one has to leave, or what is missing.
 */
export function JutsuEquipButton({
  userJutsu,
  lock,
  loadout,
  choice,
  isMain,
  headingRef,
}: {
  userJutsu: UserJutsuWithRelations;
  lock: JutsuRequirementFailure | undefined;
  loadout: JutsuLoadoutControl;
  choice: JutsuPlaceChoice;
  /** The first thing to do with a jutsu in this list. */
  isMain: boolean;
  headingRef: RefObject<HTMLElement | null>;
}) {
  const { jutsuId } = userJutsu;
  const state = getJutsuEquipState({ userJutsu, lock, loadout });
  const { kind, label, detail } = state;
  const { ref, expect } = useFocusAfterPending(loadout.isPending, headingRef);
  const isFilled = isMain && kind !== "unequip" && !state.isBlocked && !lock;
  const isAsking = kind === "replace" && !!choice.row;
  return (
    <Button
      ref={ref}
      variant={isFilled ? "default" : "outline"}
      aria-label={state.isBlocked ? `${label}: ${detail}` : label}
      className={cn(
        MAIN_ACTION,
        "h-auto min-h-[48px] flex-1 px-[6px] whitespace-normal pointer-coarse:h-auto",
        !isFilled && "bg-card",
        // Not faded, as its words say what is missing.
        state.isBlocked && "bg-muted text-muted-foreground border-dashed opacity-100!",
      )}
      loading={loadout.isPending}
      disabled={!loadout.isReady || loadout.isBusy || state.isBlocked}
      data-jutsu-choice-start={kind === "replace" ? "" : undefined}
      aria-pressed={kind === "replace" ? isAsking : undefined}
      onClick={() => {
        if (isAsking) choice.cancel();
        else if (kind === "replace") choice.start();
        else {
          expect();
          void loadout.submit({
            type: kind === "unequip" ? "remove" : "place",
            jutsuId,
          });
        }
      }}
    >
      <span className="flex flex-col items-center text-center">
        <span className="flex items-center gap-[5px]">
          {state.isBlocked && <Lock className="h-[13px] w-[13px]" aria-hidden />}
          {label}
        </span>
        <span className="text-scaled-12/16 min-h-[1.34em] font-normal tabular-nums">
          {detail}
        </span>
      </span>
    </Button>
  );
}

/** What equipping means for a jutsu now, in the words of its button and its menu. */
export const getJutsuEquipState = ({
  userJutsu: { jutsuId, equipped },
  lock,
  loadout,
}: {
  userJutsu: Pick<UserJutsuWithRelations, "jutsuId" | "equipped">;
  lock: JutsuRequirementFailure | undefined;
  loadout: Pick<
    JutsuLoadoutControl,
    "room" | "preview" | "shownJutsuIds" | "maxEquip" | "equipped"
  >;
}): JutsuEquipState => {
  const { room, maxEquip } = loadout;
  if (equipped)
    return {
      kind: "unequip",
      label: "Unequip",
      detail: `In slot ${loadout.shownJutsuIds.indexOf(jutsuId) + 1} of ${maxEquip}`,
    };
  const refusal = loadout.preview({ type: "place", jutsuId })?.refusal;
  if (refusal && !refusal.isLimit)
    return {
      kind: "equip",
      label: "Cannot equip",
      detail: refusal.reason,
      isBlocked: true,
    };
  if (room === "over")
    return {
      kind: "equip",
      label: "Cannot equip",
      detail: "Unequip other first",
      isBlocked: true,
    };
  // Only a missing weapon still lets a jutsu into the loadout.
  const label = lock ? "Equip anyway" : "Equip";
  if (room === "full")
    return { kind: "replace", label, detail: lock?.short ?? "Choose one to replace" };
  if (refusal) return { kind: "replace", label: "Replace one", detail: refusal.reason };
  return {
    kind: "equip",
    label,
    detail:
      lock?.short ?? `In slot ${(loadout.equipped?.length ?? 0) + 1} of ${maxEquip}`,
  };
};

type JutsuEquipState = {
  /** `replace` first asks which equipped jutsu leaves. */
  kind: "equip" | "replace" | "unequip";
  label: string;
  /** What a press does, or what is in the way. */
  detail: string;
  isBlocked?: boolean;
};
