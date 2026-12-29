"use client";

import { Lock } from "lucide-react";
import type React from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import Image from "@/layout/Image";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { canSetHotkeys } from "@/libs/combat/hotkeys";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";

/**
 * The loadout at the window's foot: which one it is, how many places are taken and its
 * jutsu in their order, free places last. A press on a jutsu opens it; a right-click asks
 * for its battle key.
 */
export function JutsuActionBar({
  equipped,
  maxEquip,
  equippedCount,
  serverNow,
  locks,
  openId,
  onOpen,
  hotkeys,
  onSetKey,
  onSelecting,
  isLoadoutDisabled,
  menu,
}: {
  /** The equipped jutsu this player may see, in the order of the loadout. */
  equipped: UserJutsuWithRelations[];
  maxEquip: number;
  /**
   * Every equipped jutsu, also hidden ones, which take a place as well; undefined until
   * they are read.
   */
  equippedCount: number | undefined;
  serverNow: number;
  locks: JutsuLocks | undefined;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** Battle keys by jutsu id. */
  hotkeys: Record<string, string>;
  onSetKey: (userJutsu: UserJutsuWithRelations) => void;
  onSelecting: (isSelecting: boolean) => void;
  isLoadoutDisabled: boolean;
  menu: React.ReactNode;
}) {
  const freePlaces =
    equippedCount === undefined ? 0 : Math.max(0, maxEquip - equippedCount);
  return (
    <section
      aria-label="Equipped jutsu"
      className="flex shrink-0 flex-col gap-[8px] p-[8px] @min-[600px]:px-[12px] @min-[600px]:pt-[9px] @min-[600px]:pb-[12px]"
    >
      <div className="flex items-center gap-[8px]">
        {/* The rename button beside the menu stands on the dark frame. */}
        <div className="max-w-[260px] min-w-0 flex-1 empty:hidden [&_button:not([role=combobox])]:text-current [&_button:not([role=combobox]):hover]:bg-white/10">
          <JutsuLoadoutSelector
            variant="dropdown"
            size="large"
            renamable
            disabled={isLoadoutDisabled}
            onSelecting={onSelecting}
          />
        </div>
        <p
          aria-live="polite"
          className="text-scaled-13/16 min-w-0 shrink-0 text-white/75 tabular-nums"
        >
          {equippedCount === undefined
            ? `Room for ${maxEquip} jutsu`
            : `${equippedCount} of ${maxEquip} equipped`}
        </p>
        <span className="flex-1" />
        {menu}
      </div>
      <ul
        className={cn(
          "grid grid-cols-[repeat(var(--slots),minmax(0,1fr))] gap-[4px] @min-[600px]:gap-[6px]",
          // One row up to twelve places in wide windows, two rows of at most eight in narrow.
          equipped.length + freePlaces > ONE_ROW
            ? "[--slots:8] @min-[600px]:[--slots:10]"
            : "[--slots:6] @min-[600px]:[--slots:12]",
        )}
      >
        {equipped.map((userJutsu, index) => {
          const { jutsuId, jutsu } = userJutsu;
          const hotkey = hotkeys[jutsuId]?.toUpperCase();
          const lock = locks?.get(jutsuId);
          const name = [
            `Place ${index + 1}: ${jutsu.name}`,
            `level ${getTrainedJutsuLevel(userJutsu, serverNow)}`,
            hotkey && `key ${hotkey}`,
            lock && `cannot be used now: ${lock.warning}`,
          ];
          return (
            <li key={jutsuId}>
              <button
                type="button"
                data-jutsu-slot={jutsuId}
                title={jutsu.name}
                aria-label={name.filter(Boolean).join(", ")}
                aria-pressed={openId === jutsuId}
                onClick={() => onOpen(jutsuId)}
                onContextMenu={(event) => {
                  // A long press on a touch screen also opens the context menu.
                  if (!canSetHotkeys(event)) return;
                  event.preventDefault();
                  onSetKey(userJutsu);
                }}
                className={cn(
                  "relative block aspect-square w-full cursor-pointer overflow-hidden rounded-[9px] bg-white/10 outline-none hover:ring-2 hover:ring-white/60 focus-visible:ring-2 focus-visible:ring-current",
                  openId === jutsuId && "ring-2 ring-current",
                )}
              >
                <Image
                  src={jutsu.image}
                  alt=""
                  width={96}
                  height={96}
                  className={cn("h-full w-full object-contain", lock && "grayscale")}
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
            </li>
          );
        })}
        {Array.from({ length: freePlaces }, (_, index) => (
          <li
            key={`free-${index}`}
            aria-hidden
            className="aspect-square rounded-[9px] border border-dashed border-white/30"
          />
        ))}
      </ul>
    </section>
  );
}

/** Places that fit in one row of a wide window. */
const ONE_ROW = 12;
