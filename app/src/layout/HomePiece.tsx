"use client";

import { HomeFurnitureImage } from "@/layout/HomeFurnitureImage";
import { HomeSleepLetters } from "@/layout/HomeSleepLetters";
import type { HomeFurniture } from "@/libs/home";
import type { HomeWalkRect } from "@/libs/homeWalk";
import { cn } from "@/libs/shadui";
import type { HomePlacement } from "@/validators/home";

/** One placed piece of furniture: something to use, something to move, or part of the picture. */
export const HomePiece = ({
  piece,
  placement,
  art,
  depth,
  label,
  use,
  isEditing,
  isDisabled,
  isWaiting,
  isBusy,
  isGlowing,
  isSelected,
  isCarried,
  isLeaving,
  isStorageTarget,
  isSleptIn,
  onPress,
  onGrab,
  onNudge,
}: {
  piece: HomeFurniture;
  placement: HomePlacement;
  /** Its art in the property's coordinates. */
  art: HomeWalkRect;
  depth: number;
  label: string;
  /** `button` answers a press, `menu` only the context menu, `none` is there to look at. */
  use: "button" | "menu" | "none";
  isEditing: boolean;
  isDisabled: boolean;
  /** Its own request runs: a press does nothing, and the focus stays. */
  isWaiting: boolean;
  /** Disabled only until a request ends, so it keeps its looks. */
  isBusy: boolean;
  /** Something waits there, to be seen from afar. */
  isGlowing: boolean;
  isSelected: boolean;
  isCarried: boolean;
  /** Carried to where it would be put away. */
  isLeaving: boolean;
  isStorageTarget: boolean;
  isSleptIn: boolean;
  onPress: (event: React.MouseEvent<HTMLButtonElement>) => void;
  onGrab: (event: React.PointerEvent<HTMLElement>) => void;
  onNudge: (dx: number, dy: number) => void;
}) => {
  const style = {
    left: `${art.x}%`,
    top: `${art.y}%`,
    width: `${art.width}%`,
    height: `${art.height}%`,
    zIndex: piece.isFloor ? 1 : homePieceLayer(depth),
  };
  const image = (
    <HomeFurnitureImage furniture={piece} rotation={placement.rotation} isInScene />
  );
  if (use !== "button")
    return (
      <div
        {...(use === "none" ? { role: "img", "aria-label": label } : {})}
        data-home-piece={use === "menu" ? placement.id : undefined}
        className={cn("absolute", use === "none" && "pointer-events-none")}
        style={style}
      >
        {image}
      </div>
    );
  return (
    <button
      type="button"
      data-home-piece={placement.id}
      data-glowing={isGlowing || undefined}
      data-home-control={`piece:${placement.id}`}
      aria-label={label}
      aria-pressed={isEditing ? isSelected : undefined}
      aria-description={
        isEditing && piece.action === "storage"
          ? "Drop furniture here to put it away"
          : undefined
      }
      disabled={isDisabled}
      aria-disabled={isWaiting || undefined}
      className={cn(
        // A dark line around the white one shows on light floors and snow too.
        "group absolute rounded-sm focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950",
        isEditing
          ? "cursor-grab touch-none active:cursor-grabbing"
          : "cursor-pointer transition-[filter] focus-visible:drop-shadow-[0_0_4px_#fde68a] enabled:hover:brightness-115",
        isGlowing &&
          "before:pointer-events-none before:absolute before:-inset-x-[7%] before:-inset-y-[25%] before:-z-10 before:rounded-[40%] before:bg-amber-300/70 before:blur-[calc(8px/var(--home-zoom,1))]",
        "enabled:hover:drop-shadow-[0_0_4px_#fde68a] aria-disabled:cursor-progress",
        isSelected && "drop-shadow-[0_0_3px_#fbbf24]",
        isCarried && "-translate-y-[7%] drop-shadow-[0_10px_6px_rgba(0,0,0,0.5)]",
        isLeaving && "opacity-40",
        isStorageTarget && "ring-4 ring-emerald-400",
        isBusy
          ? "disabled:cursor-progress"
          : "disabled:cursor-not-allowed disabled:opacity-60",
      )}
      style={style}
      onClick={isWaiting ? undefined : onPress}
      onPointerDown={onGrab}
      onKeyDown={(event) => {
        const direction = isEditing && NUDGES[event.key as keyof typeof NUDGES];
        if (!direction) return;
        event.preventDefault();
        onNudge(direction[0], direction[1]);
      }}
    >
      {image}
      {isSleptIn && (
        // A decorative cue follows the bed's painted bounds.
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-full left-1/2 flex -translate-x-1/2 items-end text-xl font-bold text-amber-100 drop-shadow-[0_2px_2px_rgba(0,0,0,0.8)] sm:text-2xl"
        >
          <HomeSleepLetters />
        </span>
      )}
    </button>
  );
};

/** The place of a standing piece among what stands in the painting, as a z-index. */
export const homePieceLayer = (depth: number) => Math.round(depth * 10) + 2;

/** Keyboard users retain precise movement without a second visible movement toolbar. */
export const NUDGES = {
  ArrowLeft: [-2, 0],
  ArrowUp: [0, -2],
  ArrowDown: [0, 2],
  ArrowRight: [2, 0],
} as const;
