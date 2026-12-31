"use client";

import type React from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import { cn } from "@/libs/shadui";

/**
 * The words in the loadout's first row: how many places are taken, the question while a
 * place is chosen, or what came of a change of the loadout or a training.
 */
export function JutsuBarStatus({
  loadout,
  refusal,
  outcome,
  chosen,
  targets,
}: {
  loadout: JutsuLoadoutControl;
  /** The jutsu a place is being chosen for. */
  chosen: UserJutsuWithRelations | undefined;
  /** The jutsu in the slots. */
  targets: UserJutsuWithRelations[];
} & JutsuNewsProps) {
  const { equipped, maxEquip } = loadout;
  if (refusal || (outcome && !chosen))
    return <JutsuNews refusal={refusal} outcome={outcome} />;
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

/**
 * What came of a change of the loadout or of a training, for where the loadout with its own
 * words is not in view; nothing while there is nothing to tell.
 */
export function JutsuNews({ refusal, outcome }: JutsuNewsProps) {
  if (refusal) return <Refusal>{refusal}</Refusal>;
  if (!outcome) return null;
  return outcome.success ? (
    // The window's own status line speaks it.
    <p aria-hidden className="text-scaled-13/16">
      {outcome.message}
    </p>
  ) : (
    <Refusal>{outcome.message}</Refusal>
  );
}

function Refusal({ children }: { children: React.ReactNode }) {
  return (
    <p
      role="alert"
      className="text-scaled-13/16 font-semibold text-red-900 dark:text-red-300"
    >
      {children}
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
        "text-scaled-13/16 @max-[600px]:text-scaled-16/20 line-clamp-2 tabular-nums @max-[600px]:font-bold",
        // In the narrowest sheets the name of a jutsu alone can take two lines.
        isQuestion
          ? "text-success font-semibold @max-[600px]:line-clamp-3"
          : "dark:text-current/80",
      )}
    >
      {children}
    </p>
  );
}

interface JutsuNewsProps {
  /** Why the loadout was not changed, unless that is told elsewhere; see placeJutsuNews. */
  refusal: string | null;
  /** What came of a training, unless that is told elsewhere. */
  outcome: JutsuTraining["outcome"];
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
