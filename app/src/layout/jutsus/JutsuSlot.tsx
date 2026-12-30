"use client";

import { Lock } from "lucide-react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useJutsuDrag } from "@/hooks/useJutsuDrag";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import Image from "@/layout/Image";
import { TileMenu } from "@/layout/items/ItemContextMenu";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuTooltip } from "@/layout/jutsus/JutsuTooltip";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { cn } from "@/libs/shadui";

/**
 * One equipped jutsu in its place. A press opens it, or picks its place while one is being
 * chosen; a right-click opens its menu. It can be dragged, and dropped on.
 */
export function JutsuSlot({
  userJutsu: { jutsuId, jutsu },
  place,
  level,
  hotkey,
  lock,
  isOpen,
  onOpen,
  menu,
  isMarked,
  choice,
  loadout,
}: {
  userJutsu: UserJutsuWithRelations;
  /** Its number, from one. */
  place: number;
  level: number;
  hotkey: string | undefined;
  lock: JutsuRequirementFailure | undefined;
  /** Its details are shown. */
  isOpen: boolean;
  onOpen: () => void;
  /** The entries of its right-click menu. */
  menu: JutsuMenu;
  /** Whether it counts toward the limit being looked at; null while none is. */
  isMarked: boolean | null;
  choice: JutsuPlaceChoice;
  loadout: Pick<JutsuLoadoutControl, "preview" | "isChanging">;
}) {
  const isDragged = useJutsuDrag((drag) => drag.jutsuId === jutsuId);
  const incomingId = useJutsuDrag((drag) =>
    drag.place === "slot" && drag.targetId === jutsuId ? drag.jutsuId : null,
  );
  const placeHere = (id: string) =>
    ({ type: "place", jutsuId: id, targetJutsuId: jutsuId }) as const;
  const drop = incomingId ? loadout.preview(placeHere(incomingId)) : undefined;

  const chosen = choice.row;
  const isMoving = chosen?.jutsuId === jutsuId;
  const change = chosen && !isMoving ? placeHere(chosen.jutsuId) : undefined;
  const refusal = change && loadout.preview(change)?.refusal;
  const name = change
    ? [
        `${chosen?.equipped ? "Change places with" : "Replace"} ${jutsu.name}`,
        refusal && `not possible: ${refusal.reason}`,
      ]
    : isMoving
      ? [`${jutsu.name}, choose its new place`]
      : [
          `Place ${place}: ${jutsu.name}`,
          `level ${level}`,
          hotkey && `key ${hotkey}`,
          lock && `cannot be used now: ${lock.warning}`,
        ];
  return (
    // On touch a long press drags.
    <TileMenu entries={menu} isMouseOnly>
      <JutsuTooltip
        jutsu={jutsu}
        level={level}
        lock={lock}
        isOff={isOpen && !choice.row}
        side="top"
      >
        <button
          type="button"
          data-jutsu-slot={jutsuId}
          data-jutsu-choice={change ? "" : undefined}
          aria-label={name.filter(Boolean).join(", ")}
          aria-pressed={chosen ? undefined : isOpen}
          aria-disabled={isMoving || (change && (!!refusal || loadout.isChanging))}
          onClick={() => {
            if (change) void choice.choose(change);
            else if (!isMoving) onOpen();
          }}
          className={cn(
            "relative block w-full cursor-pointer overflow-hidden rounded-[9px] bg-current/10 outline-none hover:ring-2 hover:ring-current/60 focus-visible:ring-2 focus-visible:ring-current",
            SLOT_SIZE,
            // A long press starts a drag, not a selection or the picture's own menu.
            "select-none [-webkit-touch-callout:none]",
            isOpen && !chosen && "ring-2 ring-current",
            isMarked === false && "opacity-30",
            isMarked && "ring-warning ring-[3px]",
            isMoving && "cursor-default opacity-60 ring-2 ring-current/60",
            change &&
              (refusal
                ? "cursor-not-allowed opacity-40"
                : "ring-success hover:ring-success focus-visible:ring-success ring-2 hover:ring-[3px] focus-visible:ring-[4px]"),
            isDragged && "opacity-35",
            drop && (drop.refusal ? DROP_REFUSED : DROP_HERE),
          )}
        >
          <Image
            src={jutsu.image}
            alt=""
            width={96}
            height={96}
            draggable={false}
            className={cn("h-full w-full object-cover", lock && "grayscale")}
          />
          {lock && (
            <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
              <Lock className="h-[18px] w-[18px]" aria-hidden />
            </span>
          )}
          {hotkey && (
            <kbd
              aria-hidden
              className="text-scaled-11/16 absolute top-[3px] left-[3px] min-w-[16px] rounded-[5px] bg-white/90 px-[3px] text-center font-mono font-bold text-black not-any-pointer-fine:hidden"
            >
              {hotkey}
            </kbd>
          )}
        </button>
      </JutsuTooltip>
    </TileMenu>
  );
}

/**
 * A place without a jutsu. Free places are always the last ones, so all of them mean the
 * end of the loadout: each takes a drop or a press, and the first speaks for the others.
 */
export function JutsuFreePlace({
  isFirst,
  choice,
  loadout,
}: {
  isFirst: boolean;
  choice: JutsuPlaceChoice;
  loadout: Pick<JutsuLoadoutControl, "preview" | "isChanging">;
}) {
  const incomingId = useJutsuDrag((drag) =>
    isFirst && drag.place === "free" ? drag.jutsuId : null,
  );
  const drop = incomingId
    ? loadout.preview({ type: "place", jutsuId: incomingId })
    : undefined;
  const change = choice.row
    ? ({ type: "place", jutsuId: choice.row.jutsuId } as const)
    : undefined;
  const look = cn(
    "block w-full rounded-[9px] border border-dashed border-current/40",
    SLOT_SIZE,
    drop && (drop.refusal ? DROP_REFUSED : DROP_HERE),
  );
  // The last jutsu is at the end already.
  if (!change || !loadout.preview(change))
    return <span data-jutsu-free aria-hidden className={look} />;
  return (
    <button
      type="button"
      data-jutsu-free
      data-jutsu-choice=""
      aria-label="Move to the end"
      tabIndex={isFirst ? 0 : -1}
      aria-disabled={loadout.isChanging}
      onClick={() => void choice.choose(change)}
      className={cn(
        look,
        "ring-success/70 cursor-pointer border-solid border-transparent ring-2 outline-none hover:ring-[3px] focus-visible:ring-[4px]",
      )}
    />
  );
}

/** Square, and never lower than a fingertip where many stand in a row. */
const SLOT_SIZE = "aspect-square pointer-coarse:min-h-[44px]";

const DROP_HERE = "opacity-100 ring-[4px] ring-success hover:ring-success";
const DROP_REFUSED = "opacity-100 ring-[4px] ring-destructive hover:ring-destructive";
