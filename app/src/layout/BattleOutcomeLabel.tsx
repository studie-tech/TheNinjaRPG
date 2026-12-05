import type { BattleOutcome } from "@/drizzle/constants";
import { cn } from "@/libs/shadui";

/** A battle result, coloured by outcome; battles from before results were recorded show a dash. */
export const BattleOutcomeLabel = ({ outcome }: { outcome: BattleOutcome | null }) =>
  outcome ? (
    <span
      className={cn(
        "font-semibold",
        outcome === "Won" && "text-green-600 dark:text-green-400",
        outcome === "Lost" && "text-red-600 dark:text-red-400",
        (outcome === "Draw" || outcome === "Fled") && "text-muted-foreground",
      )}
    >
      {outcome}
    </span>
  ) : (
    <span className="text-muted-foreground" title="Result not recorded">
      <span aria-hidden>—</span>
      <span className="sr-only">Not recorded</span>
    </span>
  );
