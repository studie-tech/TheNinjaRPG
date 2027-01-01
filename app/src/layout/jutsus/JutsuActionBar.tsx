"use client";

import { X } from "lucide-react";
import type React from "react";
import { useState } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import type { JutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import { JutsuBarStatus } from "@/layout/jutsus/JutsuBarStatus";
import type { JutsuMenu } from "@/layout/jutsus/JutsuContextMenu";
import { JutsuLimits } from "@/layout/jutsus/JutsuLimits";
import { JutsuFreePlace, JutsuSlot } from "@/layout/jutsus/JutsuSlot";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";

/**
 * The loadout, at the foot of a wide window and in the sheet of a narrow one: which one it
 * is, how many places are taken and its jutsu in their order, free places last, then what
 * the loadout may hold of each kind. While a place is being chosen the slots are the answers
 * to the question in the first row.
 */
export function JutsuActionBar({
  equipped,
  loadout,
  refusal,
  outcome,
  choice,
  serverNow,
  locks,
  openId,
  onOpen,
  hotkeys,
  menuOf,
  loadoutSelector,
  menu,
  onClose,
}: {
  /** The equipped jutsu this player may see, in the order of the loadout. */
  equipped: UserJutsuWithRelations[];
  /** Counts every equipped jutsu, also hidden ones, which take a place as well. */
  loadout: JutsuLoadoutControl;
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
  /** Closes the sheet it stands in. */
  onClose: (() => void) | undefined;
} & Pick<React.ComponentProps<typeof JutsuBarStatus>, "refusal" | "outcome">) {
  const [pinnedLimit, setPinnedLimit] = useState<string | null>(null);
  const [pointedLimit, setPointedLimit] = useState<string | null>(null);
  const markedLimit = pointedLimit ?? pinnedLimit;
  // While a place is chosen the slots only say which of them can be taken.
  const markedIds = choice.row
    ? undefined
    : loadout.limits.find(({ key }) => key === markedLimit)?.jutsuIds;
  const freePlaces = loadout.equipped
    ? Math.max(0, loadout.maxEquip - loadout.equipped.length)
    : 0;
  return (
    <section
      aria-label="Equipped jutsu"
      data-jutsu-bar
      className="flex shrink-0 flex-col gap-[8px] p-[8px] @max-[600px]:gap-[10px] @max-[600px]:px-[12px] @max-[600px]:pb-[14px]"
    >
      {/* Two lines of text always fit, so in a wide window a question never moves the slots
          under it. In the sheet, below its handle, the row stays in view while the slots
          scroll. */}
      <div
        data-sheet-head
        className="@max-[600px]:bg-card flex min-h-[max(36px,calc(32px*var(--font-scale,1)))] items-center gap-[8px] @max-[600px]:sticky @max-[600px]:top-0 @max-[600px]:z-10 @max-[600px]:-mx-[12px] @max-[600px]:-mt-[8px] @max-[600px]:box-content @max-[600px]:px-[12px] @max-[600px]:pt-[16px] pointer-coarse:min-h-[max(44px,calc(32px*var(--font-scale,1)))]"
      >
        {loadoutSelector && (
          // The menu and the rename button beside it stand on the frame.
          <div className="[&_[role=combobox]]:bg-card [&_[role=combobox]]:text-card-foreground [&_input]:bg-card max-w-[260px] min-w-0 flex-1 empty:hidden [&_[role=combobox]]:border-current/25 [&_[role=combobox]_svg]:text-current [&_button_svg]:h-[17px] [&_button_svg]:w-[17px] [&_button:not([role=combobox])]:text-current [&_button:not([role=combobox]):hover]:bg-current/10">
            {loadoutSelector}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <JutsuBarStatus
            loadout={loadout}
            refusal={refusal}
            outcome={outcome}
            chosen={choice.row}
            targets={equipped}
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
        {onClose && !choice.row && (
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-ml-[8px] flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[12px] outline-none hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-current"
          >
            <X className="h-[20px] w-[20px]" aria-hidden />
          </button>
        )}
      </div>
      <ul
        className={cn(
          "grid grid-cols-[repeat(var(--slots),minmax(0,1fr))] gap-[8px] @min-[600px]:gap-[6px]",
          // Ten in a row of the classic column. Eleven or twelve still share one, and so many
          // stand in the sector layout's wider window, whose places would grow at the cost of
          // the list.
          "[--slots:5] @min-[600px]:[--slots:10] @min-[760px]:[--slots:12]",
          [11, 12].includes(equipped.length + freePlaces) &&
            "@min-[600px]:[--slots:12]",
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
        pointed={pointedLimit}
        onPin={setPinnedLimit}
        onPoint={setPointedLimit}
      />
    </section>
  );
}
