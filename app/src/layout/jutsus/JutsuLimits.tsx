"use client";

import { useJutsuDrag, useJutsuDropChange } from "@/hooks/useJutsuDrag";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { effectLabel } from "@/libs/itemStats";
import { cn } from "@/libs/shadui";

/**
 * How many jutsu of each limited kind the loadout holds and may hold. Pointing at or
 * pressing a limit shows which jutsu count toward it; during a drag the limits stand as
 * they would after letting go.
 */
export function JutsuLimits({
  loadout: { limits, preview },
  marked,
  onMark,
}: {
  loadout: Pick<JutsuLoadoutControl, "limits" | "preview">;
  /** The limit whose jutsu are marked in the slots. */
  marked: string | null;
  onMark: (key: string | null) => void;
}) {
  const isDragging = useJutsuDrag((drag) => !!drag.jutsuId);
  const change = useJutsuDropChange();
  const changed = isDragging && change ? preview(change)?.limits : undefined;
  if (limits.length === 0) return null;
  return (
    <section
      aria-label="Limits of this loadout"
      className="flex items-center gap-[8px] @max-[600px]:-mx-[8px] @max-[600px]:px-[8px]"
    >
      <span aria-hidden className="text-scaled-11.5/16 shrink-0 text-current/80">
        Limits
      </span>
      <ul
        data-jutsu-limits
        className="flex min-w-0 flex-1 [scrollbar-width:none] gap-[4px] overflow-x-auto @min-[600px]:flex-wrap [&::-webkit-scrollbar]:hidden"
      >
        {limits.map(({ key, max, jutsuIds }) => {
          const next = changed?.find((limit) => limit.key === key);
          const count = next?.count ?? jutsuIds.length;
          const name = effectLabel(key);
          return (
            <li
              key={key}
              // Narrow windows show the first few, so those in use come first there.
              className={cn("shrink-0", count === 0 && "@max-[600px]:order-1")}
            >
              <button
                type="button"
                aria-label={`${name}: ${count} of ${max}. Show which`}
                aria-pressed={marked === key}
                onClick={() => onMark(marked === key ? null : key)}
                onPointerEnter={({ pointerType }) => {
                  if (pointerType === "mouse" && !isDragging) onMark(key);
                }}
                onPointerLeave={({ pointerType }) => {
                  if (pointerType === "mouse") onMark(null);
                }}
                className={cn(
                  "text-scaled-11.5/16 flex cursor-pointer items-center gap-[4px] rounded-[8px] border border-transparent bg-current/8 px-[6px] py-[3px] whitespace-nowrap tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-current pointer-coarse:min-h-[34px] pointer-coarse:px-[10px]",
                  marked === key && "border-current/60",
                  next?.isTouched && "border-current/60",
                  count >= max && "text-warning border-warning/50 font-bold",
                  count > max &&
                    "border-destructive bg-destructive/15 text-destructive dark:text-red-300",
                )}
              >
                {name}
                <b>
                  {count}
                  <span className="font-normal opacity-80">/{max}</span>
                </b>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
