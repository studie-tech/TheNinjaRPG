"use client";

import { Clock, Lock, Palette, Star } from "lucide-react";
import type { Jutsu, UserJutsuWithRelations } from "@/drizzle/schema";
import ElementImage from "@/layout/ElementImage";
import Image from "@/layout/Image";
import { TileMenu } from "@/layout/items/ItemContextMenu";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JUTSU_MARK_ICONS } from "@/layout/jutsus/jutsuIcons";
import { getJutsuElements } from "@/libs/jutsu";
import { getJutsuSummary } from "@/libs/jutsuDisplay";
import { getJutsuMaxLevel, getJutsuXpToLevel } from "@/libs/jutsuProgression";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { cn } from "@/libs/shadui";

/**
 * One jutsu of the list: its whole picture with element, star and level, then a small line,
 * its name and how far the next level is. The small line says what it does, why it cannot be
 * used, or how long its next level trains. An owned one can be dragged into the loadout; one
 * that is not learned has no level. The name comes after everything of a fixed height, so
 * pictures stand in line whatever their names.
 */
export function JutsuTile({
  jutsu,
  owned,
  lock,
  trainTime,
  trainingNote,
  isFavorite,
  isMarked = false,
  isOpen,
  onOpen,
  menu,
}: {
  jutsu: Jutsu;
  /** `level` is the one reached, without one still in training. */
  owned?: Pick<UserJutsuWithRelations, "equipped" | "activeReskin" | "experience"> & {
    level: number;
  };
  lock?: JutsuRequirementFailure;
  /** Time its next level takes, in the lists for training. */
  trainTime?: string;
  /** That it trains or waits to, for its name. */
  trainingNote?: string;
  isFavorite: boolean;
  /** The one a lesson asks for. */
  isMarked?: boolean;
  /** Its details are shown. */
  isOpen: boolean;
  onOpen: (jutsuId: string) => void;
  /** The entries of its right-click menu. */
  menu: JutsuMenu;
}) {
  const [element] = getJutsuElements(jutsu);
  const isMaxed = !!owned && owned.level >= getJutsuMaxLevel(jutsu);
  const share = !owned
    ? 0
    : isMaxed
      ? 1
      : owned.experience / getJutsuXpToLevel(jutsu, owned.level);
  const name = [
    jutsu.name,
    owned && `level ${owned.level}`,
    isFavorite && "favorite",
    owned?.activeReskin && "reskinned",
    owned?.equipped && "equipped",
    lock && `cannot be used now: ${lock.warning}`,
    trainingNote,
    trainTime && `next level takes ${trainTime}`,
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
            "bg-muted group-hover:ring-ring group-focus-visible:ring-ring relative block aspect-square w-full overflow-hidden rounded-[10px] shadow-sm group-hover:ring-2 group-focus-visible:ring-4",
            owned?.equipped && "ring-ring/60 ring-2",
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
            className={cn("h-full w-full object-cover", lock && "grayscale")}
          />
          {lock && (
            <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
              <Lock className="h-[22px] w-[22px]" aria-hidden />
            </span>
          )}
          {element && (
            <span className="absolute top-[4px] left-[4px] drop-shadow">
              <ElementImage
                element={element}
                decorative
                className="h-[21px] w-[21px]"
              />
            </span>
          )}
          {isFavorite && (
            <Star
              className="absolute top-[5px] right-[5px] h-[15px] w-[15px] fill-amber-400 text-amber-400 drop-shadow"
              aria-hidden
            />
          )}
          {owned?.activeReskin && (
            <Palette
              className="absolute bottom-[4px] left-[4px] h-[15px] w-[15px] text-white drop-shadow"
              aria-hidden
            />
          )}
          {owned && (
            <span className="text-scaled-12/15 absolute right-0 bottom-0 rounded-tl-[8px] bg-black/75 px-[6px] py-[2px] font-bold text-white tabular-nums">
              {owned.level}
            </span>
          )}
        </span>
        <span className="text-muted-foreground text-scaled-12/14 mt-[5px] block h-[1.17em] truncate">
          {trainTime ? (
            <>
              <Clock
                className="mr-[4px] inline h-[12px] w-[12px] align-[-2px]"
                aria-hidden
              />
              {trainTime}
            </>
          ) : (
            (lock?.short ?? <TileSummary jutsu={jutsu} />)
          )}
        </span>
        <span className="text-scaled-12/14 mt-px line-clamp-2 h-[2.34em] font-bold break-words">
          {jutsu.name}
        </span>
        {owned && (
          <span className="bg-muted-foreground/25 mt-[3px] block h-[5px] overflow-hidden rounded-full">
            <span
              className={cn(
                "block h-full rounded-full",
                isMaxed ? "bg-success" : "bg-link",
              )}
              style={{ width: `${Math.min(1, share) * 100}%` }}
            />
          </span>
        )}
      </button>
    </TileMenu>
  );
}

/** The main effect with its icon and word, then an icon for each other kind of effect. */
function TileSummary({ jutsu }: { jutsu: Jutsu }) {
  const summary = getJutsuSummary(jutsu);
  if (!summary) return "No effect";
  const { mark, word, others } = summary;
  const Icon = JUTSU_MARK_ICONS[mark];
  return (
    <span className="flex items-center gap-[4px]" title={[word, ...others].join(", ")}>
      <Icon className="h-[12px] w-[12px] shrink-0" aria-hidden />
      <span className="truncate">{word}</span>
      {others.map((other) => {
        const OtherIcon = JUTSU_MARK_ICONS[other];
        return (
          <OtherIcon key={other} className="h-[12px] w-[12px] shrink-0" aria-hidden />
        );
      })}
    </span>
  );
}
