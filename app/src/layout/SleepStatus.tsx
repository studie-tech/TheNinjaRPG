import { Moon, Sun } from "lucide-react";
import { useSleepToggle } from "@/hooks/sleep";
import { cn } from "@/libs/shadui";

type SleepState = "AWAKE" | "ASLEEP";

/** The home scene provides its own bed interaction. */
export function SleepStatus({ status }: { status: SleepState }) {
  const isAsleep = status === "ASLEEP";
  const Icon = isAsleep ? Moon : Sun;
  return (
    <span
      data-sleep-status={status}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-sm leading-tight font-semibold whitespace-nowrap",
        isAsleep
          ? "border-indigo-300 bg-indigo-50 text-indigo-950 dark:border-indigo-500 dark:bg-indigo-950 dark:text-indigo-100"
          : "border-border bg-muted text-foreground",
      )}
    >
      <Icon className="size-4" aria-hidden />
      {isAsleep ? "Asleep" : "Awake"}
    </span>
  );
}

/** Send the displayed state so a stale click cannot reverse a newer change. */
export function SleepToggle({
  status,
  iconClassName,
}: {
  status: SleepState;
  iconClassName?: string;
}) {
  const { toggleSleep, isTogglingSleep } = useSleepToggle();
  const asleep = status === "ASLEEP";
  const Icon = asleep ? Moon : Sun;
  const label = asleep ? "Asleep · Wake up" : "Awake · Go to sleep";
  return (
    <button
      type="button"
      data-sleep-toggle={status}
      title={label}
      aria-label={label}
      aria-busy={isTogglingSleep}
      disabled={isTogglingSleep}
      onClick={() => toggleSleep(status)}
      className={cn(
        "cursor-pointer rounded-md focus-visible:outline-2 disabled:cursor-wait disabled:opacity-60",
        iconClassName
          ? "relative -top-2 flex min-h-[44px] min-w-0 justify-center"
          : "inline-flex align-middle hover:brightness-110",
      )}
    >
      {iconClassName ? (
        <Icon
          aria-hidden
          className={cn(iconClassName, "max-w-full", asleep && "fill-current")}
        />
      ) : (
        <SleepStatus status={status} />
      )}
    </button>
  );
}
