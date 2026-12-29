"use client";

import type React from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useJutsuDrag, useJutsuDropChange } from "@/hooks/useJutsuDrag";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import { effectLabel } from "@/libs/itemStats";
import type { JutsuEquipLimitCount } from "@/libs/jutsuLoadout";
import { cn } from "@/libs/shadui";

/**
 * The words in the action bar's first row: how many places are taken, the question while a
 * place is chosen, what became of a change or a training, or the limits a drag would fill.
 */
export function JutsuBarStatus({
  loadout,
  training,
  chosen,
  targets,
  openId,
}: {
  loadout: JutsuLoadoutControl;
  training: Pick<JutsuTraining, "outcome">;
  /** The jutsu a place is being chosen for. */
  chosen: UserJutsuWithRelations | undefined;
  /** The jutsu in the slots. */
  targets: UserJutsuWithRelations[];
  /** The opened jutsu, whose details explain its refusals themselves. */
  openId: string | null;
}) {
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  const change = useJutsuDropChange();
  if (isDragging) {
    const limits = (change && loadout.preview(change)?.limits) ?? loadout.limits;
    if (limits.length > 0) return <LimitChips limits={limits} />;
  }
  const { refusal, equipped, maxEquip } = loadout;
  if (refusal && !chosen && refusal.change.jutsuId !== openId)
    return (
      <p role="alert" className="text-scaled-13/16 font-semibold text-red-300">
        {refusal.message}
      </p>
    );
  const { outcome } = training;
  if (outcome && !chosen && (outcome.success || outcome.jutsuId !== openId))
    return outcome.success ? (
      // The window's own status line speaks it.
      <p aria-hidden className="text-scaled-13/16 line-clamp-2">
        {outcome.message}
      </p>
    ) : (
      <p
        role="alert"
        className="text-scaled-13/16 line-clamp-2 font-semibold text-red-300"
      >
        {outcome.message}
      </p>
    );
  return (
    <StatusText isQuestion={!!chosen}>
      {chosen
        ? askForPlace(chosen, targets, loadout)
        : equipped
          ? `${equipped.length} of ${maxEquip} equipped`
          : `Room for ${maxEquip} jutsu`}
    </StatusText>
  );
}

function StatusText({
  isQuestion,
  children,
}: {
  isQuestion: boolean;
  children: React.ReactNode;
}) {
  return (
    <p
      aria-live="polite"
      className={cn(
        "text-scaled-13/16 line-clamp-2 tabular-nums",
        isQuestion ? "font-semibold text-green-300" : "text-white/75",
      )}
    >
      {children}
    </p>
  );
}

/** One line of limits, those the drag touches first; what does not fit wraps out of sight. */
function LimitChips({ limits }: { limits: JutsuEquipLimitCount[] }) {
  const sorted = [...limits].sort((a, b) => Number(b.isTouched) - Number(a.isTouched));
  return (
    // The label at the pointer names a broken limit, and only a pointer drags.
    <ul
      aria-hidden
      data-jutsu-limits
      className="flex h-[calc(24px*var(--font-scale,1))] flex-wrap gap-x-[6px] gap-y-[8px] overflow-hidden"
    >
      {sorted.map(({ key, count, max, isExceeded }) => (
        <li
          key={key}
          className={cn(
            "text-scaled-12/24 rounded-[7px] bg-white/10 px-[8px] whitespace-nowrap tabular-nums",
            count >= max && "font-bold text-amber-300",
            isExceeded && "bg-red-400/20 text-red-300",
          )}
        >
          {effectLabel(key)} {count} of {max}
        </li>
      ))}
    </ul>
  );
}

/** The question the slots answer, or that none of them can. */
const askForPlace = (
  { jutsuId, jutsu, equipped }: UserJutsuWithRelations,
  targets: UserJutsuWithRelations[],
  { preview }: Pick<JutsuLoadoutControl, "preview">,
) => {
  if (equipped) return `Which one does ${jutsu.name} change places with?`;
  const reasons = targets.map(
    (target) =>
      preview({ type: "place", jutsuId, targetJutsuId: target.jutsuId })?.refusal
        ?.reason,
  );
  if (reasons.length === 0 || reasons.some((reason) => !reason))
    return `Which one does ${jutsu.name} replace?`;
  const isSame = reasons.every((reason) => reason === reasons[0]);
  return `${jutsu.name} cannot replace any of these${isSame ? `. ${reasons[0]}` : ""}`;
};
