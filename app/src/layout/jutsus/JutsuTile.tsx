"use client";

import { Lock, Palette, Star } from "lucide-react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import ElementImage from "@/layout/ElementImage";
import Image from "@/layout/Image";
import { getJutsuElements } from "@/libs/jutsu";
import { getJutsuShortLine } from "@/libs/jutsuDisplay";
import { getJutsuMaxLevel, getJutsuXpToLevel } from "@/libs/jutsuProgression";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { cn } from "@/libs/shadui";

/**
 * One owned jutsu of the list, which can be dragged into the loadout: its whole picture with
 * element, star and level, then what it does (or why it cannot be used), its name and how far
 * the next level is. The name comes after everything of a fixed height, so pictures stand in
 * line whatever their names.
 */
export function JutsuTile({
  userJutsu,
  level,
  lock,
  isFavorite,
  isOpen,
  onOpen,
}: {
  userJutsu: UserJutsuWithRelations;
  /** The level reached, without one still in training. */
  level: number;
  lock: JutsuRequirementFailure | undefined;
  isFavorite: boolean;
  /** Its details are shown. */
  isOpen: boolean;
  onOpen: (jutsuId: string) => void;
}) {
  const { jutsu, jutsuId, equipped, activeReskin, experience } = userJutsu;
  const [element] = getJutsuElements(jutsu);
  const isMaxed = level >= getJutsuMaxLevel(jutsu);
  const share = isMaxed ? 1 : experience / getJutsuXpToLevel(jutsu, level);
  const name = [
    jutsu.name,
    `level ${level}`,
    isFavorite && "favorite",
    activeReskin && "reskinned",
    equipped && "equipped",
    lock && `cannot be used now: ${lock.warning}`,
  ];
  return (
    <button
      type="button"
      data-jutsu-tile={jutsuId}
      aria-label={name.filter(Boolean).join(", ")}
      aria-pressed={isOpen}
      onClick={() => onOpen(jutsuId)}
      // A long press starts a drag, not a selection or the picture's own menu.
      className="group flex w-full min-w-0 cursor-pointer flex-col text-left outline-none select-none [-webkit-touch-callout:none]"
    >
      <span
        className={cn(
          "bg-muted group-hover:ring-ring group-focus-visible:ring-ring relative block aspect-square w-full overflow-hidden rounded-[10px] shadow-sm group-hover:ring-2 group-focus-visible:ring-4",
          equipped && "ring-ring/60 ring-2",
          isOpen && "ring-ring ring-4",
        )}
      >
        <Image
          src={jutsu.image}
          alt=""
          width={128}
          height={128}
          draggable={false}
          className={cn("h-full w-full object-contain", lock && "grayscale")}
        />
        {lock && (
          <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
            <Lock className="h-[22px] w-[22px]" aria-hidden />
          </span>
        )}
        {element && (
          <span className="absolute top-[4px] left-[4px] drop-shadow">
            <ElementImage element={element} decorative className="h-[21px] w-[21px]" />
          </span>
        )}
        {isFavorite && (
          <Star
            className="absolute top-[5px] right-[5px] h-[15px] w-[15px] fill-amber-400 text-amber-400 drop-shadow"
            aria-hidden
          />
        )}
        {activeReskin && (
          <Palette
            className="absolute bottom-[4px] left-[4px] h-[15px] w-[15px] text-white drop-shadow"
            aria-hidden
          />
        )}
        <span className="text-scaled-12/15 absolute right-0 bottom-0 rounded-tl-[8px] bg-black/75 px-[6px] py-[2px] font-bold text-white tabular-nums">
          {level}
        </span>
      </span>
      <span className="text-muted-foreground text-scaled-12/14 mt-[5px] block h-[1.17em] truncate">
        {lock?.short ?? getJutsuShortLine(jutsu)}
      </span>
      <span className="text-scaled-12/14 mt-px line-clamp-2 h-[2.34em] font-bold break-words">
        {jutsu.name}
      </span>
      <span className="bg-muted-foreground/25 mt-[3px] block h-[5px] overflow-hidden rounded-full">
        <span
          className={cn(
            "block h-full rounded-full",
            isMaxed ? "bg-success" : "bg-link",
          )}
          style={{ width: `${Math.min(1, share) * 100}%` }}
        />
      </span>
    </button>
  );
}
