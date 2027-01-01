"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { useJutsuDrag, useJutsuDropChange } from "@/hooks/useJutsuDrag";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { effectLabel } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";

/**
 * How many jutsu of each limited kind the loadout holds and may hold; those nothing counts
 * toward are folded away. Pointing at or pressing a limit shows which jutsu count toward it;
 * during a drag the limits stand as they would after letting go.
 */
export function JutsuLimits({
  loadout: { limits, preview },
  pinned,
  pointed,
  onPin,
  onPoint,
}: {
  loadout: Pick<JutsuLoadoutControl, "limits" | "preview">;
  /** The limit that was pressed to keep its jutsu marked. */
  pinned: string | null;
  /** The limit under the mouse. */
  pointed: string | null;
  onPin: (key: string | null) => void;
  onPoint: (key: string | null) => void;
}) {
  const [isUnusedShown, setIsUnusedShown] = useState(false);
  const draggedId = useJutsuDrag((drag) => drag.jutsuId);
  const change = useJutsuDropChange();
  const changed = draggedId && change ? preview(change)?.limits : undefined;
  // Those of the dragged jutsu are there for the whole drag, wherever it is held, as a row
  // that came and went with the place under the pointer would move the places.
  const own =
    (draggedId && preview({ type: "place", jutsuId: draggedId })?.limits) || [];
  const shown = limits.filter(
    ({ key, jutsuIds }) =>
      isUnusedShown ||
      jutsuIds.length > 0 ||
      key === pinned ||
      own.some((limit) => limit.key === key && limit.isTouched),
  );
  // One that is folded away under the mouse is never left by it.
  const isPointedGone = !!pointed && !shown.some(({ key }) => key === pointed);
  const endPointing = useEffectEvent(() => onPoint(null));
  useEffect(() => {
    if (isPointedGone) endPointing();
  }, [isPointedGone]);
  if (limits.length === 0) return null;
  const unusedCount = limits.length - shown.length;
  return (
    <section
      aria-label="Limits of this loadout"
      className="flex flex-wrap items-center gap-[6px]"
    >
      <span
        aria-hidden
        className="text-scaled-12/16 mr-[2px] @max-[600px]:w-full @max-[600px]:font-bold dark:text-current/80"
      >
        Limits
      </span>
      <ul data-jutsu-limits className="contents">
        {shown.map(({ key, max, jutsuIds }) => {
          const next = changed?.find((limit) => limit.key === key);
          const count = next?.count ?? jutsuIds.length;
          const name = effectLabel(key);
          return (
            <li key={key}>
              <button
                type="button"
                aria-label={`${name}: ${count} of ${max}. Show which`}
                aria-pressed={pinned === key}
                onClick={() => onPin(pinned === key ? null : key)}
                onPointerEnter={({ pointerType }) => {
                  if (pointerType === "mouse" && !draggedId) onPoint(key);
                }}
                onPointerLeave={({ pointerType }) => {
                  if (pointerType === "mouse") onPoint(null);
                }}
                className={cn(
                  LIMIT,
                  "gap-[4px] border-transparent bg-current/10 tabular-nums",
                  (pinned === key || next?.isTouched) && "border-current/60",
                  count >= max &&
                    "dark:border-warning/50 dark:text-warning border-orange-900/50 font-bold text-orange-900",
                  count > max &&
                    "border-destructive bg-destructive/15 text-red-900 dark:text-red-300",
                )}
              >
                {name}
                <b>
                  {count}
                  <span className="font-normal dark:opacity-80">/{max}</span>
                </b>
              </button>
            </li>
          );
        })}
      </ul>
      {(isUnusedShown || unusedCount > 0) && (
        <button
          type="button"
          aria-expanded={isUnusedShown}
          onClick={() => setIsUnusedShown((isShown) => !isShown)}
          className={cn(LIMIT, "border-dashed border-current/60 font-bold")}
        >
          {isUnusedShown ? "Hide unused" : `+${unusedCount} unused`}
        </button>
      )}
    </section>
  );
}

const LIMIT =
  "flex min-h-[28px] cursor-pointer items-center whitespace-nowrap rounded-[9px] border px-[9px] text-scaled-12/16 outline-none hover:bg-current/15 focus-visible:ring-2 focus-visible:ring-current pointer-coarse:min-h-[44px] pointer-coarse:px-[11px]";
