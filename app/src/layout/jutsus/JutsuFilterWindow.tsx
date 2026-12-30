"use client";

import type { LucideIcon } from "lucide-react";
import { ChevronDown, HandFist, Sparkles, Sword, Wind, X } from "lucide-react";
import type React from "react";
import { type RefObject, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BasicElementName,
  type ElementName,
  ElementNames,
  LetterRanks,
  type StatType,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import ElementImage from "@/layout/ElementImage";
import {
  CHOICE,
  FLAT,
  GROUP_TITLE,
  RAISED,
  TRAY,
  WINDOW,
  WINDOW_BODY,
  WINDOW_FOOT,
} from "@/layout/items/controls";
import {
  type JutsuFilterField,
  JutsuFilterFields,
  type JutsuFilteringState,
} from "@/layout/JutsuFiltering";
import { JUTSU_MARK_ICONS } from "@/layout/jutsus/jutsuIcons";
import { getJutsuElements } from "@/libs/jutsu";
import {
  getJutsuEffectGroups,
  JUTSU_EFFECT_GROUPS,
  type JutsuEffectGroup,
} from "@/libs/jutsuDisplay";
import { cn } from "@/libs/shadui";

/**
 * Every filter of the jutsu list in one window: what players look for most as choices with
 * icons and the number of jutsu behind each, everything else as fields under More. Each
 * choice changes the list at once, and a chosen one clears itself again.
 */
export function JutsuFilterWindow({
  state,
  group,
  onGroup,
  jutsus,
  filterCount,
  onClear,
  shownCount,
  hasMore,
  onClose,
  returnFocusRef,
}: {
  state: JutsuFilteringState;
  group: JutsuEffectGroup | null;
  onGroup: (group: JutsuEffectGroup | null) => void;
  /** What the choices count; undefined for a list that is read page by page. */
  jutsus: Jutsu[] | undefined;
  /** How many filters are set in this window. */
  filterCount: number;
  onClear: () => void;
  shownCount: number;
  /** Further jutsu are still to be loaded. */
  hasMore: boolean;
  onClose: () => void;
  /** Has the focus again once the window is closed. */
  returnFocusRef: RefObject<HTMLElement | null>;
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
  const chosenHere = [
    group,
    values.name,
    values.classification !== "None",
    values.rarity !== "ALL" && values.rarity !== "None",
    values.element.length > 0,
    values.battleUsageType !== "None",
  ].filter(Boolean).length;
  const moreCount = Math.max(0, filterCount - chosenHere + (values.name ? 1 : 0));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(WINDOW, "sm:max-w-[500px] md:max-w-[500px]")}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.focus();
        }}
        // The window itself takes the focus, so no choice opens with a focus ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
      >
        <div className="flex h-[32px] shrink-0 items-center">
          <DialogTitle className="text-scaled-18/22 font-bold tracking-normal">
            Filter
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close"
              className="text-foreground -mr-[12px] ml-auto h-[44px] w-[44px] rounded-[12px]"
            >
              <X className="h-[20px] w-[20px]" aria-hidden />
            </Button>
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">
          Choices change the list at once.
        </DialogDescription>
        <div className={cn(WINDOW_BODY, "pb-[14px]")}>
          <Choices title="What it does" isFirst className="grid grid-cols-2 gap-[2px]">
            {JUTSU_EFFECT_GROUPS.map((name) => (
              <Choice
                key={name}
                icon={JUTSU_MARK_ICONS[name]}
                label={name}
                count={count((jutsu) => getJutsuEffectGroups(jutsu).includes(name))}
                isOn={group === name}
                onPress={() => onGroup(group === name ? null : name)}
              />
            ))}
          </Choices>
          <Choices title="Class" className="grid grid-cols-2 gap-[2px]">
            {CLASSES.map(({ name, icon }) => (
              <Choice
                key={name}
                icon={icon}
                label={name}
                count={count((jutsu) => jutsu.statClassification === name)}
                isOn={values.classification === name}
                onPress={() =>
                  setters.classification(values.classification === name ? "None" : name)
                }
              />
            ))}
          </Choices>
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
          <Choices title="Jutsu rank" className="flex">
            {LetterRanks.map((name) => (
              <Choice
                key={name}
                label={name}
                count={count((jutsu) => jutsu.jutsuRank === name)}
                isStacked
                isOn={values.rarity === name}
                onPress={() => setters.rarity(values.rarity === name ? "ALL" : name)}
              />
            ))}
          </Choices>
          <Choices title="Works in" className="flex">
            {USAGES.map(({ value, label }) => (
              <Choice
                key={value}
                label={label}
                count={count((jutsu) => jutsu.battleUsageType === value)}
                isStacked
                isOn={values.battleUsageType === value}
                onPress={() =>
                  setters.battleUsageType(
                    values.battleUsageType === value ? "None" : value,
                  )
                }
              />
            ))}
          </Choices>
          <MoreFilters state={state} count={moreCount} />
        </div>
        <div className={WINDOW_FOOT}>
          <Button variant="outline" className="bg-card" onClick={onClear}>
            Clear
          </Button>
          <Button onClick={onClose}>
            <span aria-live="polite">
              {shownCount > 0
                ? `Show ${shownCount}${hasMore ? "+" : ""} jutsu`
                : hasMore
                  ? "Show jutsu"
                  : "No jutsu match"}
            </span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One question of the window with its choices on a tray. */
function Choices({
  title,
  isFirst = false,
  className,
  children,
}: {
  title: string;
  isFirst?: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <>
      <h3 id={id} className={cn(GROUP_TITLE, isFirst && "mt-[8px]")}>
        {title}
      </h3>
      <fieldset aria-labelledby={id} className={cn(TRAY, className)}>
        {children}
      </fieldset>
    </>
  );
}

/** One choice: icon, word and count in a row, or stacked where many share one. */
function Choice({
  icon: Icon,
  label,
  count,
  isStacked = false,
  isOn,
  onPress,
}: {
  icon?: LucideIcon;
  label: string;
  count: number | undefined;
  isStacked?: boolean;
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
        "disabled:cursor-default disabled:opacity-45",
        isStacked
          ? "leading-scaled-15 flex-1 flex-col justify-center px-[4px]"
          : "gap-[8px] px-[10px] text-left",
        isOn ? RAISED : FLAT,
      )}
    >
      {Icon && <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />}
      <span className="min-w-0 truncate">{label}</span>
      {count !== undefined && (
        <span
          className={cn(
            "tabular-nums",
            isStacked ? "text-scaled-11/13 font-medium" : "text-scaled-12 ml-auto",
          )}
        >
          {count}
        </span>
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
        "text-scaled-12/14 h-auto min-h-[62px] flex-col justify-center gap-[3px] px-[4px] py-[6px] disabled:cursor-default disabled:opacity-45 pointer-coarse:h-auto",
        isOn ? RAISED : FLAT,
      )}
    >
      <ElementImage element={name} decorative className="h-[26px] w-[26px]" />
      <span className="max-w-full truncate">{name}</span>
      {count !== undefined && (
        <span className="text-scaled-11/13 font-medium tabular-nums">{count}</span>
      )}
    </button>
  );
}

/** The filters few players need, folded until they are asked for or in use. */
function MoreFilters({ state, count }: { state: JutsuFilteringState; count: number }) {
  const [isOpen, setIsOpen] = useState(count > 0);
  const contentId = useId();
  return (
    <div className="border-input/60 mt-[16px] border-t">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={contentId}
        onClick={() => setIsOpen((open) => !open)}
        className="focus-visible:ring-ring text-scaled-13 flex h-[44px] w-full cursor-pointer items-center gap-[8px] rounded-[8px] font-bold outline-none focus-visible:ring-2"
      >
        More filters
        {count > 0 && (
          <span className="bg-primary text-primary-foreground text-scaled-11/18 min-w-[18px] rounded-full px-[5px] tabular-nums">
            {count}
          </span>
        )}
        <ChevronDown
          className={cn(
            "ml-auto h-[16px] w-[16px] transition-transform motion-reduce:transition-none",
            isOpen && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {isOpen && (
        <div
          id={contentId}
          // A chosen field's ring stays inside its border, clear of the label above it.
          className="[&_label]:text-muted-foreground [&_label]:text-scaled-12/16 [&_[role=combobox]]:border-input [&_[role=combobox]]:bg-card [&_input]:border-input [&_input]:bg-card [&_[role=combobox]]:min-h-[40px] [&_[role=combobox]]:rounded-[10px] [&_[role=combobox]]:ring-offset-0! [&_[role=combobox]]:ring-inset! [&_input]:h-[40px] [&_input]:rounded-[10px] [&_input]:ring-offset-0! [&_input]:ring-inset! [&_label]:mb-[5px] [&_label]:block [&_label]:font-semibold [&>div:first-child]:gap-y-[8px]"
        >
          <JutsuFilterFields state={state} without={CHOSEN_ABOVE} />
        </div>
      )}
    </div>
  );
}

/** The fields the window offers as choices; names are searched in the list's header. */
const CHOSEN_ABOVE: readonly JutsuFilterField[] = [
  "name",
  "classification",
  "rarity",
  "element",
  "battleUsageType",
];

const CLASSES: { name: Exclude<StatType, "None">; icon: LucideIcon }[] = [
  { name: "Ninjutsu", icon: Wind },
  { name: "Genjutsu", icon: Sparkles },
  { name: "Taijutsu", icon: HandFist },
  { name: "Bukijutsu", icon: Sword },
];

const USAGES = [
  { value: "BOTH", label: "All battles" },
  { value: "PVP", label: "PVP only" },
  { value: "PVE", label: "PVE only" },
] as const;
