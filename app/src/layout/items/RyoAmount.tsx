import { cn } from "@/libs/shadui";

/** An amount of ryo as a gold 両 coin and the number, read out as "N ryo". */
export function RyoAmount({
  amount,
  label,
  isSmall = false,
  className,
}: {
  amount: number;
  /** What the amount is, read before it, such as "Sells for". */
  label?: string;
  /** A coin as high as a line of small text. */
  isSmall?: boolean;
  className?: string;
}) {
  const text = Math.floor(amount).toLocaleString();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-[6px] font-bold tabular-nums",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex items-center justify-center rounded-full border border-amber-800 bg-[radial-gradient(circle_at_35%_30%,#ffe08a_0%,#d9a21b_70%,#a8740a_100%)] leading-none font-bold text-amber-950",
          isSmall
            ? "text-scaled-9 h-[15px] w-[15px]"
            : "text-scaled-12 h-[22px] w-[22px]",
        )}
      >
        両
      </span>
      <span className="sr-only">{label ? `${label} ` : ""}</span>
      {text}
      <span className="sr-only"> ryo</span>
    </span>
  );
}
