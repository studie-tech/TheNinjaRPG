"use client";

import { Check, Minus } from "lucide-react";
import type React from "react";
import { Button } from "@/components/ui/button";
import type { ItemRarity } from "@/drizzle/constants";
import { ItemRarities, MAX_BULK_SELL_ITEMS } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { rarityFrameClass, rarityLabel } from "@/layout/items/ItemCard";
import { RyoAmount } from "@/layout/items/RyoAmount";
import { type TickGroup, tickState, toggleTickGroup } from "@/libs/itemSelection";
import { cn } from "@/libs/shadui";

/**
 * The foot of a list whose stacks are being selected: one tick per rarity and one for
 * everything shown, how many stacks are ticked, and what to do with them. Each action
 * counts the stacks it really takes; `notes` say why others stay.
 */
export function SelectPanel({
  shown,
  selectedIds,
  blockReason,
  onSelect,
  notes,
  className,
  children,
}: {
  /** The stacks the list shows with its search and filters, in order. */
  shown: UserItemWithRelations[];
  selectedIds: string[];
  /** Why a stack cannot be ticked, if it cannot. */
  blockReason: (userItem: UserItemWithRelations) => string | null;
  onSelect: (userItemIds: string[]) => void;
  notes: (string | null | undefined)[];
  className?: string;
  /** The actions, as `SelectAction` buttons. */
  children: React.ReactNode;
}) {
  const isFull = selectedIds.length >= MAX_BULK_SELL_ITEMS;
  const lines = [
    isFull ? `${MAX_BULK_SELL_ITEMS} is the most at a time` : null,
    ...notes,
  ].filter((note) => !!note);
  return (
    <section
      aria-label="Selected items"
      data-select-panel
      className={cn(
        "border-input bg-card text-card-foreground flex shrink-0 flex-col border-t px-[14px] pt-[4px] pb-[20px] shadow-[0_-8px_22px_rgb(0_0_0/0.16)] @min-[600px]:px-[11px] @min-[600px]:pb-[12px]",
        className,
      )}
    >
      <div className="text-scaled-13 flex min-h-[36px] flex-wrap items-center gap-x-[6px] whitespace-nowrap">
        {/* Large text puts the hint under the title, and on narrow phones both on a line of
            their own. */}
        <div className="flex flex-1 flex-wrap items-center gap-x-[6px] @max-[19.5rem]:basis-full">
          <h3 className="font-bold">Tick by rarity</h3>
          <span className="text-muted-foreground text-scaled-12">skips favorites</span>
        </div>
        <span className="ml-auto font-bold tabular-nums" aria-live="polite">
          {selectedIds.length} selected
        </span>
        <button
          type="button"
          aria-label="Clear selection"
          disabled={selectedIds.length === 0}
          onClick={() => onSelect([])}
          className="text-foreground focus-visible:ring-ring -mr-[8px] h-[36px] cursor-pointer rounded-[8px] px-[8px] font-bold outline-none hover:underline focus-visible:ring-2 disabled:cursor-default disabled:no-underline disabled:opacity-50 pointer-coarse:-my-[4px] pointer-coarse:h-[44px]"
        >
          Clear
        </button>
      </div>
      <fieldset
        aria-label="Tick by rarity"
        // One row on phones, where height is short; beside a second panel, and where the text
        // is large for the screen, the ticks take two rows, so none is squeezed.
        className="grid grid-cols-3 gap-x-[12px] @max-[345px]:-mx-[7px] @min-[24.1rem]:@max-[600px]:flex @min-[24.1rem]:@max-[600px]:flex-wrap @min-[24.1rem]:@max-[600px]:justify-between @min-[24.1rem]:@max-[600px]:gap-x-[2px]"
      >
        {TICKS.map((group) => {
          const { state, ticked, total } = tickState(
            shown,
            selectedIds,
            blockReason,
            group,
          );
          const isAll = group === "ALL";
          // Everything shown reads as ticked once no more can be; until then the
          // rarities say how far it is.
          const look = isAll ? (state === "all" || isFull ? "all" : "none") : state;
          const label = isAll ? "All" : rarityLabel[group];
          const count = isAll
            ? `max ${MAX_BULK_SELL_ITEMS}`
            : ticked > 0
              ? `${ticked}/${total}`
              : `${total}`;
          return (
            // biome-ignore lint/a11y/useSemanticElements: a tick with a mixed state and two lines of text
            <button
              key={group}
              type="button"
              role="checkbox"
              aria-checked={state === "some" ? "mixed" : state === "all"}
              aria-label={`${label}, ${isAll || ticked === 0 ? count : `${ticked} of ${total}`}`}
              disabled={total === 0}
              onClick={() =>
                onSelect(
                  toggleTickGroup(
                    shown,
                    selectedIds,
                    blockReason,
                    group,
                    MAX_BULK_SELL_ITEMS,
                  ),
                )
              }
              className="focus-visible:ring-ring grid h-[44px] cursor-pointer grid-cols-[16px_auto] content-center items-center justify-start gap-x-[4px] rounded-[8px] text-left whitespace-nowrap outline-none focus-visible:ring-2 disabled:cursor-default disabled:opacity-50 @min-[600px]:gap-x-[7px]"
            >
              <TickBox state={look} rarity={isAll ? undefined : group} />
              <span
                className={cn(
                  // Small type keeps five ticks in one row; two rows leave room for more.
                  "text-scaled-11.5/14 @max-[28.75rem]:text-scaled-11/14 @min-[600px]:text-scaled-12.5/15 tracking-[-0.15px] @max-[28.75rem]:tracking-[-0.25px] @min-[600px]:tracking-normal",
                  look === "none" ? "font-semibold" : "font-bold",
                )}
              >
                {label}
              </span>
              <span className="text-muted-foreground text-scaled-11/13 tracking-[-0.1px] tabular-nums">
                {count}
              </span>
            </button>
          );
        })}
      </fieldset>
      {lines.length > 0 && (
        <p
          className="text-warning text-scaled-12/16 mt-[4px] font-semibold"
          aria-live="polite"
        >
          {lines.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </p>
      )}
      <div className="mt-[8px] flex gap-[8px]">{children}</div>
    </section>
  );
}

/** One action of the select panel, with the ryo it brings below its name. */
export function SelectAction({
  ref,
  label,
  ryo = 0,
  ...props
}: {
  ref?: React.Ref<HTMLButtonElement>;
  label: string;
  ryo?: number;
} & Pick<
  React.ComponentProps<typeof Button>,
  "variant" | "disabled" | "onClick" | "aria-busy"
>) {
  return (
    <Button
      ref={ref}
      className={cn(
        "text-scaled-13/16 h-auto min-h-[48px] min-w-0 flex-1 flex-col gap-[2px] rounded-[12px] px-[6px] py-[2px] font-bold whitespace-normal",
        props.variant === "outline" && "bg-card",
      )}
      aria-label={ryo > 0 ? `${label} for ${ryo.toLocaleString()} ryo` : label}
      {...props}
    >
      {label}
      {ryo > 0 && (
        <RyoAmount
          amount={ryo}
          className="text-scaled-11/13 gap-[4px] font-medium"
          isSmall
        />
      )}
    </Button>
  );
}

/** A square tick in its rarity's colour: empty, a dash for some, or a check. */
function TickBox({
  state,
  rarity,
}: {
  state: "none" | "some" | "all";
  rarity?: ItemRarity;
}) {
  const Icon = state === "some" ? Minus : Check;
  return (
    <span
      aria-hidden
      className={cn(
        "row-span-2 flex h-[16px] w-[16px] items-center justify-center rounded-[4px] border-2",
        state === "none"
          ? rarity
            ? rarityFrameClass[rarity]
            : "border-muted-foreground/75"
          : "border-primary bg-primary text-primary-foreground dark:border-ring",
      )}
    >
      {state !== "none" && <Icon className="h-[11px] w-[11px]" strokeWidth={3.5} />}
    </span>
  );
}

const TICKS: TickGroup[] = ["ALL", ...ItemRarities];
