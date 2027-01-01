import { Equal, TrendingUp } from "lucide-react";
import type { JutsuTrainingSign as Sign } from "@/libs/jutsuSections";
import { cn } from "@/libs/shadui";

/** What training does for a jutsu, as a small round sign; words beside it say the same. */
export function JutsuTrainingSign({
  sign,
  className,
}: {
  sign: Sign;
  className?: string;
}) {
  const Icon = sign === "up" ? TrendingUp : Equal;
  return (
    <span
      aria-hidden
      data-jutsu-sign={sign}
      className={cn(
        "grid h-[24px] w-[24px] shrink-0 place-items-center rounded-full text-white",
        sign === "up" ? "bg-green-700" : "bg-stone-500",
        className,
      )}
    >
      <Icon className="h-[15px] w-[15px]" />
    </span>
  );
}
