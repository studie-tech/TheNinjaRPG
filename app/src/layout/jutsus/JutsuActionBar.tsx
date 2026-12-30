"use client";

import type React from "react";
import { useState } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import { JutsuBarStatus } from "@/layout/jutsus/JutsuBarStatus";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuLimits } from "@/layout/jutsus/JutsuLimits";
import { JutsuFreePlace, JutsuSlot } from "@/layout/jutsus/JutsuSlot";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";

/**
 * The loadout at the window's foot: which one it is, how many places are taken and its
 * jutsu in their order, free places last, then what the loadout may hold of each kind. While a place is being chosen the slots are the
 * answers to the question in the first row.
 */
export function JutsuActionBar({
  equipped,
  loadout,
  training,
  choice,
  serverNow,
  locks,
  openId,
  onOpen,
  hotkeys,
  menuOf,
  loadoutSelector,
  menu,
}: {
  /** The equipped jutsu this player may see, in the order of the loadout. */
  equipped: UserJutsuWithRelations[];
  /** Counts every equipped jutsu, also hidden ones, which take a place as well. */
  loadout: JutsuLoadoutControl;
  training: Pick<JutsuTraining, "outcome">;
  choice: JutsuPlaceChoice;
  serverNow: number;
  locks: JutsuLocks | undefined;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** Battle keys by jutsu id. */
  hotkeys: Record<string, string>;
  /** The entries of a jutsu's right-click menu. */
  menuOf: (userJutsu: UserJutsuWithRelations) => JutsuMenu;
  /** Undefined where the page shows it in its title row. */
  loadoutSelector: React.ReactNode;
  menu: React.ReactNode;
}) {
  const [pinnedLimit, setPinnedLimit] = useState<string | null>(null);
  const [pointedLimit, setPointedLimit] = useState<string | null>(null);
  const markedLimit = pointedLimit ?? pinnedLimit;
  const markedIds = loadout.limits.find(({ key }) => key === markedLimit)?.jutsuIds;
  const freePlaces = loadout.equipped
    ? Math.max(0, loadout.maxEquip - loadout.equipped.length)
    : 0;
  return (
    <section
      aria-label="Equipped jutsu"
      data-jutsu-bar
      className="flex shrink-0 flex-col gap-[8px] p-[8px] @min-[600px]:px-[12px] @min-[600px]:pt-[9px] @min-[600px]:pb-[12px]"
    >
      {/* Two lines of text always fit, so a question never moves the slots under it. */}
      <div className="flex min-h-[max(36px,calc(32px*var(--font-scale,1)))] items-center gap-[8px] pointer-coarse:min-h-[max(44px,calc(32px*var(--font-scale,1)))]">
        {loadoutSelector && (
          // The menu and the rename button beside it stand on the frame.
          <div className="[&_input]:bg-card max-w-[260px] min-w-0 flex-1 empty:hidden [&_[role=combobox]]:border-current/25 [&_[role=combobox]]:bg-current/10 [&_[role=combobox]]:text-current [&_[role=combobox]_svg]:text-current [&_button_svg]:h-[17px] [&_button_svg]:w-[17px] [&_button:not([role=combobox])]:text-current [&_button:not([role=combobox]):hover]:bg-current/10">
            {loadoutSelector}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <JutsuBarStatus
            loadout={loadout}
            training={training}
            chosen={choice.row}
            targets={equipped}
            openId={openId}
          />
        </div>
        {choice.row ? (
          <button
            type="button"
            data-jutsu-choice-cancel
            onClick={choice.cancel}
            className="text-scaled-13 h-[36px] shrink-0 cursor-pointer rounded-[10px] px-[12px] font-semibold outline-none hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-current pointer-coarse:h-[44px]"
          >
            Cancel
          </button>
        ) : (
          menu
        )}
      </div>
      <ul
        className={cn(
          "grid grid-cols-[repeat(var(--slots),minmax(0,1fr))] gap-[4px] @min-[600px]:gap-[6px]",
          // The sector layout's wide window would grow the places at the cost of the list.
          "@min-[720px]:max-w-[700px]",
          // One row up to twelve places in wide windows, two rows of at most eight in narrow.
          // A window of 360px has 340px for the slots: six are 53px wide, eight 39px, which
          // on touch stay 44px high.
          equipped.length + freePlaces > ONE_ROW
            ? "[--slots:8] @min-[600px]:[--slots:10]"
            : "[--slots:6] @min-[600px]:[--slots:12]",
        )}
      >
        {equipped.map((userJutsu, index) => (
          <li key={userJutsu.jutsuId}>
            <JutsuSlot
              userJutsu={userJutsu}
              place={index + 1}
              level={getTrainedJutsuLevel(userJutsu, serverNow)}
              hotkey={hotkeys[userJutsu.jutsuId]?.toUpperCase()}
              lock={locks?.get(userJutsu.jutsuId)}
              isOpen={openId === userJutsu.jutsuId}
              onOpen={() => onOpen(userJutsu.jutsuId)}
              menu={menuOf(userJutsu)}
              isMarked={markedIds ? markedIds.includes(userJutsu.jutsuId) : null}
              choice={choice}
              loadout={loadout}
            />
          </li>
        ))}
        {Array.from({ length: freePlaces }, (_, index) => (
          <li key={`free-${index}`} aria-hidden={index > 0 || !choice.row}>
            <JutsuFreePlace isFirst={index === 0} choice={choice} loadout={loadout} />
          </li>
        ))}
      </ul>
      <JutsuLimits
        loadout={loadout}
        pinned={pinnedLimit}
        onPin={setPinnedLimit}
        onPoint={setPointedLimit}
      />
    </section>
  );
}

/** Places that fit in one row of a wide window. */
const ONE_ROW = 12;
