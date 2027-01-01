"use client";

import type React from "react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { PopoverClose, PopoverContent } from "@/components/ui/popover";
import {
  BasicElementName,
  type ElementName,
  ElementNames,
  LetterRanks,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import ElementImage from "@/layout/ElementImage";
import {
  CHOICE,
  FLAT,
  GROUP_TITLE,
  RAISED,
  TRAY,
  WINDOW_BODY,
  WINDOW_FOOT,
} from "@/layout/items/controls";
import {
  type JutsuFilterField,
  JutsuFilterFields,
  type JutsuFilteringState,
} from "@/layout/JutsuFiltering";
import { getJutsuElements } from "@/libs/jutsu";
import { cn } from "@/libs/shadui";

/**
 * Every filter of the jutsu list that its categories do not offer, unfolded at its tool: what
 * players look for most as choices with the number of jutsu behind each, then the rest as
 * fields. Each changes the list behind it at once, and a chosen one clears itself again.
 */
export function JutsuFilterPopover({
  state,
  jutsus,
  onClear,
  shownCount,
  hasMore,
  hasEquippedMatch,
}: {
  state: JutsuFilteringState;
  /** What the choices count; undefined for a list that is read page by page. */
  jutsus: Jutsu[] | undefined;
  onClear: () => void;
  shownCount: number;
  /** Further jutsu are still to be loaded. */
  hasMore: boolean;
  /** Nothing narrows the list, which then leaves equipped jutsu to the bar. */
  hasEquippedMatch: boolean;
}) {
  const { values, setters } = state.cf;
  const count = (matches: (jutsu: Jutsu) => boolean) => jutsus?.filter(matches).length;
  const present = new Set(jutsus?.flatMap(getJutsuElements));
  // Rare elements are offered once a jutsu has one, and stay while they are chosen.
  const elements = ElementNames.filter(
    (name) =>
      (BasicElementName as readonly string[]).includes(name) ||
      present.has(name) ||
      values.element.includes(name),
  ).filter((name) => name !== "None");
  return (
    <PopoverContent
      aria-label="Filter"
      align="end"
      collisionPadding={8}
      className="bg-card text-card-foreground flex max-h-[min(640px,var(--radix-popover-content-available-height))] w-[min(380px,calc(100vw-16px))] flex-col overflow-hidden rounded-[16px] p-[16px] pt-0 md:w-[620px]"
      // It takes the focus itself, so no choice opens with a focus ring.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement | null)?.focus();
      }}
    >
      <div className={cn(WINDOW_BODY, "relative pb-[14px]")}>
        <Choices
          title="Element"
          className="grid grid-cols-[repeat(auto-fit,minmax(calc(62px*var(--font-scale,1)),1fr))] gap-[2px]"
        >
          {elements.map((name) => {
            const isOn = values.element.includes(name);
            return (
              <ElementChoice
                key={name}
                name={name}
                count={count((jutsu) => getJutsuElements(jutsu).includes(name))}
                isOn={isOn}
                onPress={() =>
                  setters.element(
                    isOn
                      ? values.element.filter((entry) => entry !== name)
                      : [...values.element, name],
                  )
                }
              />
            );
          })}
        </Choices>
        <div className="md:grid md:grid-cols-2 md:gap-x-[14px]">
          <div>
            <Choices title="Jutsu rank" className="flex">
              {LetterRanks.map((name) => (
                <Choice
                  key={name}
                  label={name}
                  count={count((jutsu) => jutsu.jutsuRank === name)}
                  isOn={values.rarity === name}
                  onPress={() => setters.rarity(values.rarity === name ? "ALL" : name)}
                />
              ))}
            </Choices>
          </div>
          <div>
            <Choices title="Works in" className="flex">
              {USAGES.map(({ value, label }) => (
                <Choice
                  key={value}
                  label={label}
                  count={count((jutsu) => jutsu.battleUsageType === value)}
                  isOn={values.battleUsageType === value}
                  onPress={() =>
                    setters.battleUsageType(
                      values.battleUsageType === value ? "None" : value,
                    )
                  }
                />
              ))}
            </Choices>
          </div>
        </div>
        <div className="[&_label]:text-muted-foreground [&_label]:text-scaled-12/16 [&_[role=combobox]]:border-input [&_[role=combobox]]:bg-card [&_input]:border-input [&_input]:bg-card mt-[14px] [&_[role=combobox]]:min-h-[40px] [&_[role=combobox]]:rounded-[10px] [&_[role=combobox]]:ring-offset-0! [&_[role=combobox]]:ring-inset! [&_input]:h-[40px] [&_input]:rounded-[10px] [&_input]:ring-offset-0! [&_input]:ring-inset! [&_label]:mb-[5px] [&_label]:block [&_label]:font-semibold [&>div:first-child]:grid-cols-2! [&>div:first-child]:gap-y-[8px] md:[&>div:first-child]:grid-cols-3!">
          <JutsuFilterFields state={state} without={CHOSEN_ABOVE} />
        </div>
      </div>
      <div className={WINDOW_FOOT}>
        <Button variant="outline" className="bg-card" onClick={onClear}>
          Clear
        </Button>
        <PopoverClose asChild>
          <Button>
            <span aria-live="polite">
              {shownCount > 0
                ? `Show ${shownCount}${hasMore ? "+" : ""} jutsu`
                : hasMore
                  ? "Show jutsu"
                  : hasEquippedMatch
                    ? "All are equipped"
                    : "No jutsu match"}
            </span>
          </Button>
        </PopoverClose>
      </div>
    </PopoverContent>
  );
}

/** One question with its choices on a tray. */
function Choices({
  title,
  className,
  children,
}: {
  title: string;
  className: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <>
      <h3 id={id} className={GROUP_TITLE}>
        {title}
      </h3>
      <fieldset aria-labelledby={id} className={cn(TRAY, className)}>
        {children}
      </fieldset>
    </>
  );
}

/** One choice: its word above the count. */
function Choice({
  label,
  count,
  isOn,
  onPress,
}: {
  label: string;
  count: number | undefined;
  isOn: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      aria-label={count === undefined ? label : `${label}, ${count}`}
      // What no jutsu has can only be taken off again.
      disabled={count === 0 && !isOn}
      onClick={onPress}
      className={cn(
        CHOICE,
        "leading-scaled-15 flex-1 flex-col justify-center px-[4px] disabled:cursor-default disabled:opacity-45",
        isOn ? RAISED : FLAT,
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      {count !== undefined && (
        <span className="text-scaled-11/13 font-medium tabular-nums">{count}</span>
      )}
    </button>
  );
}

function ElementChoice({
  name,
  count,
  isOn,
  onPress,
}: {
  name: ElementName;
  count: number | undefined;
  isOn: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isOn}
      aria-label={count === undefined ? name : `${name}, ${count}`}
      disabled={count === 0 && !isOn}
      onClick={onPress}
      className={cn(
        CHOICE,
        "text-scaled-12/14 h-auto min-h-[62px] flex-col justify-center gap-[3px] px-px py-[6px] disabled:cursor-default disabled:opacity-45 pointer-coarse:h-auto",
        isOn ? RAISED : FLAT,
      )}
    >
      <ElementImage element={name} decorative className="h-[26px] w-[26px]" />
      <span className="text-scaled-11/14 max-w-full truncate tracking-tight">
        {name}
      </span>
      {count !== undefined && (
        <span className="text-scaled-11/13 font-medium tabular-nums">{count}</span>
      )}
    </button>
  );
}

/** Offered as choices, as the list's categories or, for the name, in its header. */
const CHOSEN_ABOVE: readonly JutsuFilterField[] = [
  "name",
  "classification",
  "rarity",
  "element",
  "battleUsageType",
];

const USAGES = [
  { value: "BOTH", label: "All battles" },
  { value: "PVP", label: "PVP only" },
  { value: "PVE", label: "PVE only" },
] as const;
