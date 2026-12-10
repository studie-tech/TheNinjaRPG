import { Moon, Sun } from "lucide-react";
import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";

/** Show the character's sleep state, with a route to the bed when available. */
export function SleepStatus({
  status,
  linkHome = false,
}: {
  status: "AWAKE" | "ASLEEP";
  linkHome?: boolean;
}) {
  const isAsleep = status === "ASLEEP";
  const Icon = isAsleep ? Moon : Sun;
  const badge = (
    <span
      data-sleep-status={status}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-tight font-semibold whitespace-nowrap",
        isAsleep
          ? "border-indigo-300 bg-indigo-50 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950 dark:text-indigo-100"
          : "border-border bg-muted text-foreground",
      )}
    >
      <Icon className="size-[12px]" aria-hidden />
      {isAsleep ? "Asleep" : "Awake"}
    </span>
  );
  return linkHome ? (
    <Link
      href="/home"
      className="focus-visible:outline-ring inline-flex min-h-[44px] items-center rounded-md hover:underline focus-visible:outline-2"
    >
      {badge}
    </Link>
  ) : (
    badge
  );
}
