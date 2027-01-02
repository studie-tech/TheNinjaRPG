"use client";

import { useAtomValue, useSetAtom } from "jotai";
import { ListChecks } from "lucide-react";
import { activityDockRequestAtom, activityDockStateAtom } from "@/libs/activityDock";
import { cn } from "@/libs/shadui";

/** Open the mounted Activity panel from a layout's navigation surface. */
export function ActivityDockButton({
  className,
  iconClassName,
  label,
  onSelect,
}: {
  className?: string;
  iconClassName?: string;
  label?: string;
  onSelect?: () => void;
}) {
  const activity = useAtomValue(activityDockStateAtom);
  const requestActivity = useSetAtom(activityDockRequestAtom);
  return (
    <button
      type="button"
      data-mobile-activity-trigger
      aria-label={activity.hasNews ? "Activity, story news" : "Activity"}
      aria-expanded={activity.open}
      aria-controls={activity.panelId ?? undefined}
      disabled={!activity.panelId}
      title="Tutorial & quests"
      className={cn(
        "focus-visible:outline-ring relative rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50",
        className,
      )}
      onClick={() => {
        onSelect?.();
        requestActivity((current) => ({
          sequence: current.sequence + 1,
          userId: activity.userId,
          open: !activity.open,
        }));
      }}
    >
      <ListChecks className={cn("size-5", iconClassName)} aria-hidden />
      {label && <span>{label}</span>}
      {activity.hasNews && (
        <span
          aria-hidden
          className="absolute top-0 right-0 h-2.5 w-2.5 rounded-full bg-amber-500"
        />
      )}
    </button>
  );
}
