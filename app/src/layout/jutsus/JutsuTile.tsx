"use client";

import { Star } from "lucide-react";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import Image from "@/layout/Image";
import { TileMenu } from "@/layout/items/ItemContextMenu";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuTrainingSign } from "@/layout/jutsus/JutsuTrainingSign";
import { getJutsuMaxLevel } from "@/libs/jutsuProgression";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import type { JutsuTrainingSign as Sign } from "@/libs/jutsuSections";
import { cn } from "@/libs/shadui";

/**
 * One jutsu of the list: its picture with level and star, and its name, on phones without the
 * release or style it may begin with, as only two short lines fit there. Why it cannot be used
 * and what training it takes stand in its details; what it does is also told while the mouse
 * rests on it. An owned one can be dragged into the loadout; one that is not learned has no
 * level.
 */
export function JutsuTile({
  jutsu,
  owned,
  lock,
  trainingNote,
  sign,
  isFavorite,
  isMarked = false,
  isOpen,
  onOpen,
  menu,
}: {
  jutsu: Jutsu;
  /** `level` is the one reached, without one still in training. */
  owned?: Pick<UserJutsuWithRelations, "equipped" | "activeReskin"> & {
    level: number;
  };
  lock?: JutsuRequirementFailure;
  /** That it trains or waits to, for its name. */
  trainingNote?: string;
  /** What training does for it, where no heading says it. */
  sign?: Sign;
  isFavorite: boolean;
  /** The one a lesson asks for. */
  isMarked?: boolean;
  /** Its details are shown. */
  isOpen: boolean;
  onOpen: (jutsuId: string) => void;
  /** The entries of its right-click menu. */
  menu: JutsuMenu;
}) {
  const release = RELEASE.exec(jutsu.name)?.[0] ?? "";
  const ownName = jutsu.name.slice(release.length);
  const isMaxed = !!owned && owned.level >= getJutsuMaxLevel(jutsu);
  const name = [
    jutsu.name,
    owned && `level ${owned.level}`,
    isFavorite && "favorite",
    owned?.activeReskin && "reskinned",
    owned?.equipped && "equipped",
    lock && `cannot be used now: ${lock.warning}`,
    trainingNote,
    sign && (sign === "up" ? "gets stronger" : "does not get stronger"),
  ];
  return (
    // On touch a long press drags.
    <TileMenu entries={menu} isMouseOnly>
      <button
        type="button"
        id={isMarked ? `tutorial-combat-action-${jutsu.id}` : undefined}
        data-jutsu-tile={jutsu.id}
        aria-label={name.filter(Boolean).join(", ")}
        aria-pressed={isOpen}
        onClick={() => onOpen(jutsu.id)}
        // A long press starts a drag, not a selection or the picture's own menu.
        className="group flex w-full min-w-0 cursor-pointer flex-col text-left outline-none select-none [-webkit-touch-callout:none]"
      >
        <span
          className={cn(
            "bg-muted group-hover:ring-ring group-focus-visible:ring-ring relative block aspect-square w-full overflow-hidden rounded-[12px] group-hover:ring-[3px] group-focus-visible:ring-4",
            isMarked && "ring-4 ring-amber-500",
            isOpen && "ring-ring ring-4",
          )}
        >
          <Image
            src={jutsu.image}
            alt=""
            width={128}
            height={128}
            draggable={false}
            className={cn("h-full w-full object-cover", lock && "opacity-60 grayscale")}
          />
          {sign && (
            <JutsuTrainingSign
              sign={sign}
              className="ring-card absolute top-[4px] left-[4px] ring-2"
            />
          )}
          {isFavorite && (
            <Star
              className="absolute top-[5px] right-[5px] h-[17px] w-[17px] fill-amber-400 text-amber-400 drop-shadow-[0_1px_1px_black]"
              aria-hidden
            />
          )}
          {owned && (
            <span
              className={cn(
                "text-scaled-13/18 absolute right-0 bottom-0 rounded-tl-[10px] px-[7px] py-[1px] font-bold tabular-nums",
                isMaxed ? MAX_LEVEL : "bg-black/80 text-white",
              )}
            >
              {isMaxed ? "Max" : owned.level}
            </span>
          )}
        </span>
        <span
          className={cn(
            "text-scaled-13/16 mt-[6px] line-clamp-2 font-bold break-words",
            LONG_WORD.test(ownName) &&
              "@max-[600px]:text-scaled-11/16 @max-[600px]:tracking-tight",
          )}
        >
          {release && <span className="@max-[600px]:hidden">{release}</span>}
          {ownName}
        </span>
      </button>
    </TileMenu>
  );
}

/** "Fire Release: " or "Eight Fist Style: ", with the rest of the name behind it. */
const RELEASE = /^(?:[^\s:]+ )+(?:Release|Style): *(?=\S)/;

/** A word that would break in the middle at the usual size, on a phone with four in a row. */
const LONG_WORD = /[\p{L}']{11,}/u;

/** The gold of the highest level a jutsu can reach. */
const MAX_LEVEL = "bg-linear-to-br from-amber-200 to-amber-500 text-amber-950";
