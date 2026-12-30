"use client";

import type React from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import { cn } from "@/libs/shadui";

/**
 * The words in the action bar's first row: how many places are taken, the question while a
 * place is chosen, or what became of a change or a training.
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
  const { refusal, equipped, maxEquip } = loadout;
  // While a place is chosen the player looks here, not at the details.
  if (refusal && (chosen || refusal.change.jutsuId !== openId))
    return (
      <p
        role="alert"
        className="text-scaled-13/16 font-semibold text-red-900 dark:text-red-300"
      >
        {refusal.message}
      </p>
    );
  const { outcome } = training;
  if (outcome && !chosen && isToldOutside(outcome, openId))
    return <TrainingOutcome outcome={outcome} />;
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

/** The foot of a window without a loadout: a rim, and what became of a training. */
export function JutsuTrainingFoot({
  outcome,
  openId,
}: {
  outcome: JutsuTraining["outcome"];
  openId: string | null;
}) {
  return (
    <div className="shrink-0 px-[12px] py-[4px]">
      {outcome && isToldOutside(outcome, openId) && (
        <div className="py-[5px]">
          <TrainingOutcome outcome={outcome} />
        </div>
      )}
    </div>
  );
}

/** The opened jutsu explains its refusals itself. */
const isToldOutside = (
  { success, jutsuId }: NonNullable<JutsuTraining["outcome"]>,
  openId: string | null,
) => success || jutsuId !== openId;

function TrainingOutcome({
  outcome: { success, message },
}: {
  outcome: NonNullable<JutsuTraining["outcome"]>;
}) {
  return success ? (
    // The window's own status line speaks it.
    <p aria-hidden className="text-scaled-13/16 line-clamp-2">
      {message}
    </p>
  ) : (
    <p
      role="alert"
      className="text-scaled-13/16 line-clamp-2 font-semibold text-red-900 dark:text-red-300"
    >
      {message}
    </p>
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
        isQuestion ? "text-success font-semibold" : "dark:text-current/80",
      )}
    >
      {children}
    </p>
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
