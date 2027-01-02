"use client";

import {
  BedDouble,
  Check,
  ChefHat,
  ChevronLeft,
  type LucideIcon,
  Maximize,
  Minus,
  Moon,
  Package,
  PawPrint,
  Plus,
  Sprout,
  Sun,
  X,
} from "lucide-react";
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
} from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import Image from "@/layout/Image";
import type { FarmTasks } from "@/libs/farming";
import { cn } from "@/libs/shadui";
import { openOverlays } from "@/utils/dom";

/**
 * Controls laid over the home like a game's own screen: everything the page offers sits on
 * the picture, at its edges, so the house itself is the window.
 */

/** A round-cornered icon with its name below; `isLarge` for the dock's main actions. */
export const HudButton = ({
  icon: Icon,
  label,
  isLarge,
  badge,
  badgeTone = "plain",
  className,
  ...props
}: ComponentProps<"button"> & {
  icon: LucideIcon;
  label: string;
  isLarge?: boolean;
  /** A short state worth knowing before opening it. */
  badge?: string;
  badgeTone?: keyof typeof BADGE_TONES;
}) => (
  <button
    type="button"
    // Without a pause the badge would be read as part of the word.
    aria-label={badge && `${label}, ${badge}`}
    {...props}
    className={cn(
      PLATE,
      LIVELY,
      "relative flex flex-col items-center justify-center gap-[2px] rounded-[14px] font-semibold",
      isLarge
        ? "text-scaled-12/16 min-h-[58px] w-[72px] @max-[340px]:w-[66px]"
        : "text-scaled-11/11 min-h-[50px] min-w-[58px] px-[2px]",
      className,
    )}
  >
    <Icon className={isLarge ? "h-[22px] w-[22px]" : "h-[18px] w-[18px]"} aria-hidden />
    {label}
    {badge && (
      <span
        className={cn(
          "text-scaled-11/15 absolute -right-[5px] bottom-[calc(100%-11px)] rounded-full border border-stone-950/60 px-[7px] py-[1px] font-bold whitespace-nowrap",
          BADGE_TONES[badgeTone],
        )}
      >
        {badge}
      </span>
    )}
  </button>
);

/** Whose home this is, the way back, and the door to its upgrades. */
export const HomePlate = ({
  title,
  subtitle,
  isAsleep,
  onBack,
  onOpen,
}: {
  title: string;
  subtitle: string;
  isAsleep: boolean;
  onBack: () => void;
  onOpen?: (trigger: HTMLButtonElement) => void;
}) => (
  // Its greatest width makes a long name end before the buttons beside the plate.
  <div
    className={cn(PLATE, "flex min-h-[50px] max-w-full items-stretch rounded-[14px]")}
  >
    <button
      type="button"
      aria-label="Back"
      className={cn(
        BARE,
        "flex w-[40px] items-center justify-center rounded-l-[13px] pointer-coarse:w-[44px]",
      )}
      onClick={onBack}
    >
      <ChevronLeft className="h-[20px] w-[20px]" aria-hidden />
    </button>
    <button
      type="button"
      disabled={!onOpen}
      aria-label={`${title}, ${subtitle}${onOpen ? ". Manage home" : ""}`}
      className={cn(
        BARE,
        "flex min-w-0 flex-col justify-center rounded-r-[13px] border-l border-amber-200/20 pr-[14px] pl-[10px] text-left disabled:cursor-default disabled:opacity-100",
      )}
      onClick={(event) => onOpen?.(event.currentTarget)}
    >
      <span className="text-scaled-15/18 truncate font-bold">{title}</span>
      <span
        className={cn(
          "text-scaled-11/14 flex items-center gap-[4px]",
          isAsleep ? "font-semibold text-amber-300" : "text-amber-100/75",
        )}
      >
        {isAsleep && <Moon className="h-[11px] w-[11px] shrink-0" aria-hidden />}
        <span className="truncate">{subtitle}</span>
      </span>
    </button>
  </div>
);

/** One pet's portrait at the edge of the picture. */
export const PetPortrait = ({
  name,
  image,
  isActive,
  isOpen,
  className,
  ...props
}: Omit<ComponentProps<"button">, "name"> & {
  name: string;
  image: string | null;
  isActive: boolean;
  isOpen: boolean;
}) => (
  <button
    type="button"
    {...props}
    aria-label={isActive ? `${name}, with you` : name}
    aria-expanded={isOpen}
    title={name}
    className={cn(
      PLATE,
      LIVELY,
      "relative h-[46px] w-[46px] overflow-hidden rounded-full p-[3px]",
      isActive && "border-2 border-amber-300",
      isOpen && cn(CHOSEN, "ring-2 ring-amber-200"),
      className,
    )}
  >
    {image ? (
      <Image
        src={image}
        alt=""
        width={80}
        height={80}
        className="h-full w-full object-contain"
      />
    ) : (
      <PawPrint className="h-full w-full p-[8px]" aria-hidden />
    )}
  </button>
);

/**
 * A confirmation over the picture that leaves after a moment. Its region stays without one:
 * screen readers announce only what changes inside a region they already know.
 */
export const HudNotice = ({
  notice,
}: {
  /** A new id shows it anew for the whole time. */
  notice?: { id: number; message: string; onOver: () => void };
}) => {
  const over = useRef(notice?.onOver);
  useEffect(() => {
    over.current = notice?.onOver;
  });
  const id = notice?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(() => over.current?.(), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [id]);
  return (
    <div
      role="status"
      className="pointer-events-none absolute top-[66px] left-1/2 z-10 w-max max-w-[80%] -translate-x-1/2"
    >
      {notice && (
        <p
          key={notice.id}
          className={cn(
            PLATE,
            "text-scaled-13/20 flex min-h-[36px] items-center gap-[6px] rounded-full px-[14px] font-semibold",
            "fade-in slide-in-from-top-2 animate-in duration-200 motion-reduce:animate-none",
          )}
        >
          <Check className="h-[15px] w-[15px] shrink-0 text-emerald-300" aria-hidden />
          {notice.message}
        </p>
      )}
    </div>
  );
};

/**
 * Escape closes a sheet or card over the picture (`data-home-sheet`), one at a time: a menu
 * or dialog goes first, then the sheet with the focus.
 */
export const useCloseOnEscape = (
  ref: RefObject<HTMLElement | null>,
  onClose: () => void,
  isOpen = true,
) =>
  useEscapeKey(() => {
    const focused = document.activeElement?.closest("[data-home-sheet]");
    if (openOverlays(ref.current).length || (focused && focused !== ref.current))
      return false;
    onClose();
    return true;
  }, isOpen);

/** A sheet inside the house window: beside the picture when wide, from below on a phone. */
export const HudPanel = ({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  // Reading and tabbing go on inside the sheet, which can cover what opened it.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  useCloseOnEscape(ref, onClose);
  return (
    <section
      ref={ref}
      data-home-sheet
      data-home-control="panel"
      tabIndex={-1}
      aria-label={title}
      className={cn(
        // `PANEL_SPACE` is the width with its margin.
        "bg-background text-foreground absolute z-20 flex flex-col overflow-hidden rounded-[16px] border-2 border-stone-900/70 shadow-xl outline-none",
        "pointer-coarse:[&_:is(a,input,button:not([role=switch]))]:min-h-[44px]",
        "inset-x-[8px] bottom-[8px] max-h-[70%] @min-[560px]:inset-x-auto @min-[560px]:top-[8px] @min-[560px]:right-[8px] @min-[560px]:bottom-[8px] @min-[560px]:max-h-none @min-[560px]:w-[330px] [@media(max-height:500px)]:max-h-[calc(100%-16px)]",
      )}
    >
      <header className="flex shrink-0 items-center justify-between border-b pl-[14px]">
        <h2 className="text-scaled-16/24 font-bold">{title}</h2>
        <button
          type="button"
          aria-label={`Close ${title}`}
          className="hover:bg-muted focus-visible:bg-muted flex h-[48px] w-[48px] cursor-pointer items-center justify-center outline-none"
          onClick={onClose}
        >
          <X className="h-[20px] w-[20px]" aria-hidden />
        </button>
      </header>
      <div className="[&_:is(a,button)]:text-scaled-12/18 min-h-0 overflow-y-auto overscroll-contain p-[14px]">
        {children}
      </div>
    </section>
  );
};

/** The home's main actions along the lower edge. */
export const HomeDock = ({
  isAsleep,
  isTogglingSleep,
  sleepLabel,
  canToggleSleep,
  isGuest,
  isKitchenNew,
  storage,
  farm,
  freeSpace = Number.POSITIVE_INFINITY,
  onSleep,
  onStorage,
  onKitchen,
  onFarm,
}: {
  isAsleep: boolean;
  isTogglingSleep: boolean;
  /** What the bed and the menu call it too. */
  sleepLabel: string;
  canToggleSleep: boolean;
  isGuest: boolean;
  /** Unlocked, and never opened so far. */
  isKitchenNew?: boolean;
  /** Stored stacks and room for them. */
  storage?: { used: number; size: number };
  /** What waits there; ripe crops come before thirsty plants. */
  farm?: FarmTasks;
  /** Pixels from the dock's middle to a sheet that lies over the rest of it. */
  freeSpace?: number;
  onSleep: (event: React.MouseEvent) => void;
  onStorage: () => void;
  onKitchen: (trigger: HTMLButtonElement) => void;
  onFarm: (trigger: HTMLButtonElement) => void;
}) => (
  <fieldset
    aria-label="Home actions"
    className="pointer-events-none absolute bottom-[8px] left-1/2 z-10 flex -translate-x-1/2 gap-[6px]"
  >
    <HudButton
      isLarge
      icon={isAsleep ? Sun : BedDouble}
      label={sleepLabel}
      disabled={!canToggleSleep}
      // Not disabled while it waits, which would take the focus away.
      aria-disabled={isTogglingSleep || undefined}
      onClick={isTogglingSleep ? undefined : onSleep}
    />
    <HudButton
      isLarge
      icon={Package}
      label="Storage"
      badge={storage && `${storage.used}/${storage.size}`}
      badgeTone={storage && storage.used >= storage.size ? "urgent" : "plain"}
      disabled={isGuest}
      onClick={onStorage}
    />
    <HudButton
      isLarge
      icon={ChefHat}
      label="Kitchen"
      badge={isKitchenNew ? "New" : undefined}
      badgeTone="urgent"
      // The Tab key has no business behind a sheet.
      inert={freeSpace <= KITCHEN_START}
      onClick={(event) => onKitchen(event.currentTarget)}
    />
    <HudButton
      isLarge
      icon={Sprout}
      label="Farm"
      badge={
        farm?.ripe
          ? `${farm.ripe} ripe`
          : farm?.thirsty
            ? `${farm.thirsty} to water`
            : undefined
      }
      badgeTone={farm?.ripe ? "urgent" : "water"}
      inert={freeSpace <= FARM_START}
      onClick={(event) => onFarm(event.currentTarget)}
    />
  </fieldset>
);

/** Camera steps at the edge of the window; fingers pinch instead of zooming in steps. */
export const HomeZoom = ({
  className,
  onZoom,
  onWholeHouse,
}: {
  className: string;
  onZoom: (factor: number) => void;
  onWholeHouse: () => void;
}) => (
  <fieldset
    aria-label="Property navigation"
    className={cn(
      "pointer-events-none absolute z-10 flex flex-col gap-[4px]",
      className,
    )}
  >
    {[
      { label: "Zoom in", Icon: Plus, isMouse: true, onClick: () => onZoom(1.25) },
      { label: "Zoom out", Icon: Minus, isMouse: true, onClick: () => onZoom(0.8) },
      { label: "Show the whole house", Icon: Maximize, onClick: onWholeHouse },
    ].map(({ label, Icon, isMouse, onClick }) => (
      <button
        key={label}
        type="button"
        aria-label={label}
        title={label}
        className={cn(
          PLATE,
          LIVELY,
          "flex h-[36px] w-[36px] items-center justify-center rounded-[10px] pointer-coarse:h-[46px] pointer-coarse:w-[46px]",
          isMouse && "pointer-coarse:hidden",
        )}
        onClick={onClick}
      >
        <Icon className="h-[17px] w-[17px]" aria-hidden />
      </button>
    ))}
  </fieldset>
);

/** How people and pets behave at home, the way to a new home, and the keys. */
export const HomeSettings = ({
  hasPets,
  isWalking,
  isPetsMoving,
  onWalkingChange,
  onPetsMovingChange,
  onManage,
}: {
  hasPets: boolean;
  isWalking: boolean;
  isPetsMoving: boolean;
  onWalkingChange: (isOn: boolean) => void;
  onPetsMovingChange: (isOn: boolean) => void;
  onManage?: (trigger: HTMLButtonElement) => void;
}) => (
  <div className="space-y-[10px]">
    <HudSetting
      label="Walk to furniture"
      description="Run there first. Off: it opens at once."
      isOn={isWalking}
      onChange={onWalkingChange}
    />
    {hasPets && (
      <HudSetting
        label="Pets move about"
        description="Off: they stay where they are until called."
        isOn={isPetsMoving}
        onChange={onPetsMovingChange}
      />
    )}
    {onManage && (
      <Button
        variant="outline"
        className="h-auto min-h-[44px] w-full"
        onClick={(event) => onManage(event.currentTarget)}
      >
        Manage home
      </Button>
    )}
    <dl className="text-scaled-12/18 grid grid-cols-[auto_1fr] gap-x-[12px] gap-y-[4px] border-t pt-[10px] pointer-coarse:hidden">
      <dt className="font-semibold">W A S D</dt>
      <dd>Walk</dd>
      <dt className="font-semibold">E</dt>
      <dd>Use what is near</dd>
      <dt className="font-semibold">Right click</dt>
      <dd>More about anything</dd>
      <dt className="font-semibold">Drag, wheel</dt>
      <dd>Look around, zoom</dd>
    </dl>
  </div>
);

/** A named choice with one line on what it does. */
const HudSetting = ({
  label,
  description,
  isOn,
  onChange,
}: {
  label: string;
  description: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: The switch inside is the control.
  <label className="flex min-h-[48px] cursor-pointer items-center justify-between gap-[12px]">
    <span>
      <span className="text-scaled-14/21 block font-semibold">{label}</span>
      <span className="text-muted-foreground text-scaled-12/18 block">
        {description}
      </span>
    </span>
    <Switch checked={isOn} onCheckedChange={onChange} aria-label={label} />
  </label>
);

/**
 * How controls over the picture answer the pointer, alike for all of them. They take presses
 * themselves, as what holds them together lets presses through to the home. Tailwind applies
 * hover only where a pointer can hover, and focus looks as clear as hover.
 */
const POINTED =
  "pointer-events-auto cursor-pointer outline-none transition-[background-color,border-color,color,box-shadow,transform,translate,scale] duration-150 focus-visible:ring-2 focus-visible:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50";
/** A plate of its own: gold edge, lighter face, a small lift. */
export const LIVELY = cn(
  POINTED,
  "enabled:hover:border-amber-300 enabled:hover:bg-stone-700 enabled:hover:text-amber-200 enabled:hover:shadow-[0_7px_16px_rgba(0,0,0,0.6)] enabled:active:translate-y-0 enabled:active:scale-95 motion-safe:enabled:hover:-translate-y-[2px]",
  "focus-visible:border-amber-300 focus-visible:bg-stone-700 focus-visible:text-amber-200",
  "aria-disabled:translate-y-0! aria-disabled:scale-100! aria-disabled:shadow-none!",
);
/** A part of a plate, which lights up in place. */
export const BARE = cn(
  POINTED,
  "focus-visible:bg-amber-100/20 focus-visible:text-amber-200 enabled:hover:bg-amber-100/20 enabled:hover:text-amber-200",
);
/** What is switched on or picked, in gold; it answers by brightening. */
export const CHOSEN =
  "border-amber-300 bg-amber-200 text-stone-950 enabled:hover:border-white enabled:hover:bg-amber-100 enabled:hover:text-stone-950 focus-visible:border-white focus-visible:bg-amber-100 focus-visible:text-stone-950";

/** The dark, lightly gilded surface every control over the picture shares. */
export const PLATE =
  "border border-amber-200/35 bg-stone-900/90 text-amber-50 shadow-[0_2px_8px_rgba(0,0,0,0.45)] outline-none focus-visible:ring-2 focus-visible:ring-amber-200";

/** Reading text on a dark card over the picture. */
export const PANEL_TEXT = "text-scaled-12/17";

/** Looks of a badge: a plain state, something to do, plants to water. */
const BADGE_TONES = {
  plain: "bg-stone-700 text-amber-50",
  urgent: "bg-amber-300 text-stone-950",
  water: "bg-sky-700 text-white",
};

const NOTICE_MS = 2200;
/** Pixels that a sheet beside the picture takes from the right edge of the window. */
export const PANEL_SPACE = 338;
/** Where the dock's right half begins, counted from the middle: 72 wide, 6 between them. */
const KITCHEN_START = 3;
const FARM_START = 81;
