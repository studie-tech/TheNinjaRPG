import type { ComparedStat } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";

/**
 * A changed stat in the colour of what it does for the player: green with ▲ when it helps,
 * red with ▼ when it harms, plain where neither is certain. The marks and the words for
 * screen readers say the same without colour.
 */
export function StatTone({
  tone,
  isOnDark = false,
  children,
}: {
  tone: ComparedStat["tone"];
  /** On the hover summary's dark surface, which is dark in every theme. */
  isOnDark?: boolean;
  children: React.ReactNode;
}) {
  if (!tone) return children;
  const isBetter = tone === "better";
  return (
    <span
      className={cn(
        isBetter ? "text-success" : "text-destructive dark:text-red-400",
        isOnDark && (isBetter ? "text-green-300" : "text-red-300 dark:text-red-300"),
      )}
    >
      <span aria-hidden className="mr-[3px] text-[0.8em]">
        {isBetter ? "▲" : "▼"}
      </span>
      <span className="sr-only">{isBetter ? "better: " : "worse: "}</span>
      {children}
    </span>
  );
}
