"use client";

import {
  ArrowRight,
  Check,
  Crosshair,
  Crown,
  Dog,
  Eye,
  EyeOff,
  Flame,
  Gem,
  Heart,
  Loader2,
  type LucideIcon,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  ScrollText,
  Share2,
  Shield,
  Star,
  Sunrise,
  Swords,
  Target,
  Timer,
  Trophy,
  Unlock,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SB_CONTRACTS_PER_REGION } from "@/drizzle/constants";
import type {
  SilentBladeAnnouncement,
  SilentBladeHud,
  SilentBladeOutcome,
} from "@/hooks/useSilentBladeRun";
import { ArenaStatus, MinigamePlayerContext } from "@/layout/ArenaStatus";
import Link from "@/layout/Link";
import { cn } from "@/libs/shadui";
import {
  SB_HEAT_LEVELS,
  SB_MODIFIER_INFO,
  SB_REGION_INFO,
  SB_REGIONS,
  SB_STARS,
  type SbGuardKind,
  type SbModifier,
  type SbStar,
} from "@/libs/silentBlade/content";
import { type SbLevelRef, sbLevelKey } from "@/libs/silentBlade/level";
import { formatClockTime } from "@/utils/time";

/** mm:ss for a count of seconds. */
export const formatSbClock = (seconds: number) =>
  formatClockTime(Math.max(0, Math.floor(seconds)) * 1000);

/** What each star asks for. */
export const SB_STAR_INFO: Record<
  SbStar,
  { label: string; hint: (par: number) => string }
> = {
  cleared: { label: "Cleared", hint: () => "Take down every target" },
  ghost: { label: "Ghost", hint: () => "Never raise the alarm" },
  swift: { label: "Swift", hint: (par) => `Finish within ${formatSbClock(par)}` },
};

/** Each outlaw kind's icon. */
export const SB_GUARD_ICONS: Record<SbGuardKind, LucideIcon> = {
  watchman: Swords,
  sentry: Shield,
  hound: Dog,
  captain: Crown,
};

/** A contract's three stars, earned ones filled. */
export const SbStars = (props: {
  stars: readonly SbStar[];
  className?: string;
  size?: "sm" | "lg";
}) => (
  <span
    className={cn("flex items-center gap-0.5", props.className)}
    role="img"
    aria-label={`${props.stars.length} of 3 stars`}
  >
    {SB_STARS.map((star) => (
      <Star
        key={star}
        className={cn(
          props.size === "lg" ? "h-9 w-9" : "h-4 w-4",
          props.stars.includes(star)
            ? "fill-amber-400 text-amber-500"
            : "fill-transparent text-current opacity-35",
        )}
      />
    ))}
  </span>
);

/** The contract's name: its region and number or heat level, or its day or week. */
export const sbContractName = (level: SbLevelRef) => {
  switch (level.kind) {
    case "daily":
      return `Daily contract\u00a0·\u00a0${level.day}`;
    case "elusive":
      return `Elusive contract\u00a0·\u00a0Week of ${level.week}`;
    case "heat":
      return `${SB_REGION_INFO[level.region].name}\u00a0·\u00a0Heat ${level.heat}`;
    case "contract":
      return `${SB_REGION_INFO[level.region].name}\u00a0·\u00a0Contract ${level.index + 1}${level.index === SB_CONTRACTS_PER_REGION - 1 ? ": the captain" : ""}`;
  }
};

/**
 * What a rule does, with the dawn deadline's actual time when the camp is known.
 */
const sbModifierSummary = (modifier: SbModifier, deadline?: number | null) =>
  modifier === "dawn" && deadline
    ? `The camp wakes at dawn: the contract fails at ${formatSbClock(deadline)}.`
    : SB_MODIFIER_INFO[modifier].summary;

/**
 * A heat level's or elusive contract's rules spelled out, one per line under a heading,
 * for the panel beside the camp.
 */
export const SbModifierList = (props: {
  title: string;
  modifiers: readonly SbModifier[];
  deadline?: number | null;
}) =>
  props.modifiers.length === 0 ? null : (
    <div className="space-y-0.5">
      <p className="flex items-center gap-1 font-bold text-orange-700 dark:text-orange-300">
        <Flame className="h-4 w-4 shrink-0" />
        {props.title}
      </p>
      <ul className="space-y-0.5">
        {props.modifiers.map((modifier) => (
          <li key={modifier}>
            <span className="font-semibold">{SB_MODIFIER_INFO[modifier].name}</span>
            <span className="text-muted-foreground">
              {" "}
              · {sbModifierSummary(modifier, props.deadline)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );

/** A heat level's or elusive contract's rules, as small labelled chips. */
export const SbModifierChips = (props: {
  modifiers: readonly SbModifier[];
  className?: string;
}) =>
  props.modifiers.length === 0 ? null : (
    <ul className={cn("flex flex-wrap gap-1", props.className)}>
      {props.modifiers.map((modifier) => (
        <li
          key={modifier}
          title={SB_MODIFIER_INFO[modifier].summary}
          className="rounded-md border border-orange-400/60 bg-orange-500/15 px-1.5 py-0.5 text-sm leading-tight"
        >
          <span className="font-bold">{SB_MODIFIER_INFO[modifier].name}</span>
        </li>
      ))}
    </ul>
  );

/** The meters, banners and buttons laid over the camp while a contract is on. */
export const SilentBladeOverlay = (props: {
  hud: SilentBladeHud;
  paused: boolean;
  soundOn: boolean;
  isFullscreen: boolean;
  announcement: SilentBladeAnnouncement | null;
  onPause: (paused: boolean) => void;
  onSound?: (on: boolean) => void;
  onFullscreen?: () => void;
}) => {
  const player = useContext(MinigamePlayerContext);
  const { hud } = props;
  const hearts = (
    <span
      className="flex items-center gap-0.5"
      role="img"
      aria-label={`${hud.hearts} of ${hud.maxHearts} hearts`}
    >
      {Array.from({ length: hud.maxHearts }, (_, index) => (
        <Heart
          key={index}
          className={cn(
            "h-6 w-6 drop-shadow",
            index < hud.hearts
              ? "fill-red-500 text-red-200"
              : "fill-black/50 text-white/40",
          )}
        />
      ))}
    </span>
  );
  const overPar = hud.seconds > hud.par;
  const spotted = hud.hunters > 0;
  return (
    <>
      {/* While outlaws hunt the infiltrator, the camp's edge burns red. */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 z-[6] transition-opacity duration-300",
          hud.hunters > 0 ? "opacity-100" : "opacity-0",
        )}
        style={{ boxShadow: "inset 0 0 36px 6px rgba(200,0,0,0.45)" }}
      />
      <div
        data-arena-hud="blade"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 space-y-1 p-1.5 text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]"
      >
        <div className="arena-header grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2">
          <div className="min-w-0 space-y-1">
            {player ? <ArenaStatus player={player}>{hearts}</ArenaStatus> : hearts}
            {hud.substitutions > 0 && (
              <span className="block text-sm leading-tight font-semibold text-amber-200">
                Substitution ready
              </span>
            )}
          </div>
          {/* Targets, the clock against par and whether anyone has seen you, on one small,
              see-through plate, so outlaws behind it still show. */}
          <div
            data-blade-clock
            className="flex flex-col items-center gap-0.5 rounded-xl bg-black/40 px-2.5 py-0.5 leading-tight"
          >
            <span
              className="flex items-center gap-1.5 text-xl font-black tabular-nums"
              title="Targets taken down"
            >
              <Crosshair className="h-5 w-5 shrink-0 text-red-400" />
              <span className="blade-goal">Targets</span>
              {hud.targets - hud.targetsLeft}/{hud.targets}
              {hud.alarms > 0 && (
                <span className="text-sm font-bold text-red-200">
                  {hud.alarms} {hud.alarms === 1 ? "alarm" : "alarms"}
                </span>
              )}
            </span>
            <span className="flex items-center gap-1.5">
              <span
                className={cn(
                  "flex items-center gap-1 text-sm font-bold tabular-nums",
                  overPar ? "text-white/70" : "text-amber-200",
                )}
                title={`Par ${formatSbClock(hud.par)} for the swift star`}
              >
                <Timer className="h-4 w-4 shrink-0" />
                {formatSbClock(hud.seconds)}
                <span className="font-semibold text-white/70">
                  /{formatSbClock(hud.par)}
                </span>
              </span>
              <span
                className={cn(
                  "flex items-center gap-1 rounded-full px-1.5 text-sm font-bold whitespace-nowrap text-white",
                  spotted
                    ? "bg-red-600/90"
                    : hud.hidden
                      ? "bg-sky-600/90"
                      : hud.suspicion > 0
                        ? "bg-amber-700"
                        : "bg-emerald-700",
                )}
              >
                {spotted ? (
                  <Eye className="h-3.5 w-3.5" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" />
                )}
                {spotted
                  ? "Spotted"
                  : hud.hidden
                    ? "Hidden"
                    : hud.suspicion > 0
                      ? "Searching"
                      : hud.alarms > 0
                        ? "Clear"
                        : "Unseen"}
              </span>
            </span>
            <div className="blade-awareness" title="Guard awareness">
              <span
                className={spotted ? "bg-red-400" : "bg-amber-300"}
                style={{ width: spotted ? "100%" : `${hud.suspicion * 100}%` }}
              />
            </div>
            {hud.deadline !== null && (
              <span
                className={cn(
                  "flex items-center gap-1 text-sm font-bold tabular-nums",
                  hud.deadline - hud.seconds <= 10 ? "text-red-300" : "text-orange-200",
                )}
                title="The contract fails at dawn"
              >
                <Sunrise className="h-4 w-4 shrink-0" />
                Dawn in {formatSbClock(Math.ceil(hud.deadline - hud.seconds))}
              </span>
            )}
          </div>
          <div className="pointer-events-auto flex min-w-0 flex-wrap items-center justify-end gap-1">
            {props.onSound && (
              <OverlayButton
                label={props.soundOn ? "Mute sound" : "Turn sound on"}
                onClick={() => props.onSound?.(!props.soundOn)}
              >
                {props.soundOn ? <Volume2 /> : <VolumeX />}
              </OverlayButton>
            )}
            <OverlayButton
              label={props.paused ? "Resume" : "Pause (P)"}
              onClick={() => props.onPause(!props.paused)}
            >
              {props.paused ? <Play /> : <Pause />}
            </OverlayButton>
            {props.onFullscreen && (
              <OverlayButton
                label={props.isFullscreen ? "Leave full screen" : "Full screen"}
                onClick={props.onFullscreen}
              >
                {props.isFullscreen ? <Minimize /> : <Maximize />}
              </OverlayButton>
            )}
          </div>
        </div>
      </div>
      {/* Banners sit low, so they never hide the outlaws near the top of the view. */}
      {props.announcement && !props.paused && (
        <div
          data-blade-announcement
          className="pointer-events-none absolute inset-x-0 bottom-12 z-10 px-20 text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)]"
        >
          <Announcement announcement={props.announcement} />
        </div>
      )}
    </>
  );
};

/** The smoke bomb, under the thumb on phones and on the space bar on keyboards. */
export const SmokeButton = (props: { count: number; onSmoke: () => void }) => {
  const { count, onSmoke } = props;
  useEffect(() => {
    // Space itself can make a clicked button match :focus-visible. Check on focus,
    // and release it when a steering drag keeps the old button focused.
    const focusedControl = () =>
      document.activeElement?.matches(
        ":is(button, a, summary, [role=button]):focus-visible",
      )
        ? document.activeElement
        : null;
    let control = focusedControl();
    const onFocus = () => {
      control = focusedControl();
    };
    const onPointer = () => {
      control = null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key !== " " ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target === control ||
          target.isContentEditable ||
          target.matches("input, textarea, select"))
      )
        return;
      event.preventDefault();
      if (!event.repeat) onSmoke();
    };
    window.addEventListener("focusin", onFocus);
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onSmoke]);
  return (
    <button
      type="button"
      disabled={count <= 0}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onSmoke}
      aria-label={`Throw a smoke bomb (Space), ${count} left`}
      data-blade-smoke
      title="Throw a smoke bomb (Space)"
      className="absolute right-3 bottom-3 z-10 flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-white/50 bg-slate-900/70 text-white shadow-lg transition active:scale-95 disabled:bg-slate-900/90 disabled:[&>*]:opacity-35"
    >
      <Wind className="h-7 w-7" />
      <span className="blade-goal">Smoke</span>
      <span className="smoke-key">Space</span>
      <span className="text-sm leading-none font-black tabular-nums">{count}</span>
    </button>
  );
};

/** Laid over the camp overview until the first step: the contract and how to begin. */
export const SilentBladeBriefing = (props: { hud: SilentBladeHud }) => {
  const { hud } = props;
  return (
    <div
      data-blade-briefing
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/65 to-transparent px-3 pt-8 pb-3 text-center text-balance text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]"
    >
      <p className="text-sm font-semibold tracking-wide text-white/75 uppercase">
        {sbContractName(hud.config.level)}
      </p>
      <p className="text-xl leading-tight font-black">
        {hud.config.level.kind === "elusive"
          ? "Take down the elusive captain unseen"
          : `Take down ${hud.targets} marked ${hud.targets === 1 ? "target" : "targets"}`}
        {hud.challenge?.ghost ? " without being seen" : ""}
      </p>
      {hud.modifiers.length > 0 ? (
        <SbModifierChips
          modifiers={hud.modifiers}
          className="mx-auto mt-1.5 max-w-2xl justify-center [text-shadow:none]"
        />
      ) : (
        <p className="mx-auto mt-1 flex max-w-xl flex-wrap justify-center gap-x-3 text-sm font-semibold text-white/85">
          <span>Stay out of the cones</span>
          <span>Hide still in bushes</span>
          <span>Strike from behind</span>
        </p>
      )}
      <p className="mt-2 text-lg font-black text-amber-200">
        <span className="[@media(pointer:coarse)]:hidden">
          WASD, arrows or drag to begin
          <br />
          <span className="text-sm font-semibold text-white/85">
            Right-drag or Q/E to turn · Scroll to zoom
          </span>
        </span>
        <span className="hidden [@media(pointer:coarse)]:inline">
          Drag to begin
          <br />
          <span className="text-sm font-semibold text-white/85">
            Two fingers to turn or pinch to zoom
          </span>
        </span>
      </p>
    </div>
  );
};

/** A banner across the camp. */
const Announcement = (props: { announcement: SilentBladeAnnouncement }) => {
  const { announcement } = props;
  return (
    <div
      key={announcement.id}
      role="status"
      className={cn(
        "animate-in fade-in zoom-in-95 slide-in-from-bottom-2 mx-auto w-fit max-w-[92%] rounded-lg border px-4 py-1.5 text-center duration-300",
        announcement.tone === "danger" && "border-red-400/60 bg-red-950/80",
        announcement.tone === "reward" && "border-amber-300/70 bg-amber-950/80",
        announcement.tone === "info" && "border-sky-300/60 bg-sky-950/80",
      )}
    >
      <div className="text-xl leading-tight font-black tracking-wide uppercase">
        {announcement.title}
      </div>
      {announcement.detail && (
        <div className="text-sm font-semibold text-white/85">{announcement.detail}</div>
      )}
    </div>
  );
};

const OverlayButton = (props: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <Button
    size="icon"
    variant="ghost"
    aria-label={props.label}
    title={props.label}
    className="h-9 w-9 rounded-full bg-black/45 text-white hover:bg-black/70 hover:text-white [&_svg]:h-5 [&_svg]:w-5"
    onClick={props.onClick}
  >
    {props.children}
  </Button>
);

/** The pause menu, which leaving mid-contract also opens. */
export const SilentBladePaused = (props: {
  hud: SilentBladeHud;
  onGiveUp: () => void;
  onResume: () => void;
}) => (
  <div className="absolute inset-0 z-20 flex items-center-safe justify-center overflow-y-auto bg-black/70 p-2">
    <div
      data-run-summary
      className="bg-background animate-in fade-in zoom-in-95 w-full max-w-sm space-y-3 rounded-xl border p-5 text-center shadow-xl duration-200"
    >
      <h3 className="text-2xl font-black">Paused</h3>
      <p className="text-base font-semibold text-balance">
        {props.hud.targetsLeft} {props.hud.targetsLeft === 1 ? "target" : "targets"}{" "}
        still standing in {SB_REGION_INFO[props.hud.region].name}.
      </p>
      <p className="text-muted-foreground text-sm">
        {props.hud.config.level.kind === "elusive"
          ? "Giving up lets the elusive target escape until next week."
          : "Giving up ends the contract without its stars."}
      </p>
      <div className="flex justify-center gap-2">
        <Button variant="outline" onClick={props.onGiveUp}>
          Give up
        </Button>
        <Button onClick={props.onResume}>
          <Play className="mr-1.5 h-4 w-4" />
          Resume
        </Button>
      </div>
    </div>
  </div>
);

/**
 * The contract that follows a cleared one: the region's next contract or heat level, the
 * next region after its captain, or null after the last of them.
 */
const nextSbContract = (level: SbLevelRef): SbLevelRef | null => {
  if (level.kind === "daily" || level.kind === "elusive") return null;
  if (level.kind === "heat")
    return level.heat < SB_HEAT_LEVELS ? { ...level, heat: level.heat + 1 } : null;
  if (level.index < SB_CONTRACTS_PER_REGION - 1)
    return { kind: "contract", region: level.region, index: level.index + 1 };
  const region = SB_REGIONS[SB_REGIONS.indexOf(level.region) + 1];
  return region ? { kind: "contract", region, index: 0 } : null;
};

/** The end of a contract: its stars, what it paid and where to go next. */
export const SilentBladeResults = (props: {
  outcome: SilentBladeOutcome;
  footer?: React.ReactNode;
  onAgain: () => void;
  onNext: (level: SbLevelRef) => void;
  onLeave: () => void;
  onRetry: () => void;
}) => {
  const { outcome } = props;
  const verifying = outcome.claim === "pending";
  // A clear the claim did not record has not opened the next contract.
  const next =
    outcome.won && !outcome.challenge && outcome.claim !== "failed"
      ? nextSbContract(outcome.level)
      : null;
  const daily = outcome.level.kind === "daily";
  const elusive = outcome.level.kind === "elusive";
  const ranked = daily || elusive;
  return (
    <div className="absolute inset-0 z-30 flex items-center-safe justify-center overflow-y-auto bg-black/70 p-2">
      <div
        data-run-summary
        className="bg-background animate-in fade-in zoom-in-95 w-full max-w-md space-y-3 rounded-xl border p-5 text-center shadow-xl duration-300"
      >
        <div>
          <p className="text-muted-foreground text-sm font-semibold tracking-wide uppercase">
            {sbContractName(outcome.level)}
          </p>
          <h3 className="text-2xl font-black">
            {outcome.won
              ? elusive
                ? "Elusive target eliminated!"
                : outcome.alarms === 0
                  ? "Contract cleared unseen!"
                  : "Contract cleared!"
              : elusive
                ? "The target escaped"
                : outcome.cause === "abandoned"
                  ? "Contract abandoned"
                  : outcome.cause === "timeout"
                    ? "Out of time"
                    : outcome.cause === "dawn"
                      ? "Dawn broke"
                      : outcome.cause === "seen"
                        ? "The camp saw you"
                        : "Caught!"}
          </h3>
          {!outcome.won && (
            <p className="text-muted-foreground text-sm text-balance">
              {elusive
                ? outcome.alarms > 0
                  ? "The alarm sent the captain running. A new elusive target arrives on Monday."
                  : "An elusive target gives one chance. A new one arrives on Monday."
                : outcome.cause === "caught"
                  ? "The outlaws' kunai found you. Break their line of sight behind a hut, or smoke them and slip away."
                  : outcome.cause === "timeout"
                    ? "The camp's guard changed before you were done. Strike sooner."
                    : outcome.cause === "dawn"
                      ? "The camp woke before you were done. Pick the shortest way to the targets."
                      : outcome.cause === "seen"
                        ? "This objective allows no alarm. Strike only where no cone can see you."
                        : outcome.alarms > 0
                          ? "Raised alarms send the whole camp searching. Wait in a bush until they give up."
                          : "Watch each cone's sweep, and move when its back is turned."}
            </p>
          )}
        </div>
        <div className="flex justify-center">
          <SbStars stars={outcome.stars} size="lg" className="text-muted-foreground" />
        </div>
        <ul className="grid grid-cols-3 gap-1.5 text-sm">
          {SB_STARS.map((star) => (
            <li
              key={star}
              className={cn(
                "flex flex-col items-center rounded-lg border p-1.5",
                outcome.stars.includes(star)
                  ? "border-amber-400/70 bg-amber-500/10"
                  : "opacity-70",
              )}
            >
              <span className="flex items-center gap-1 font-bold">
                {outcome.stars.includes(star) && (
                  <Check className="h-4 w-4 text-amber-600" />
                )}
                {SB_STAR_INFO[star].label}
              </span>
              <span className="text-muted-foreground leading-tight">
                {SB_STAR_INFO[star].hint(outcome.par)}
              </span>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Time" value={formatSbClock(outcome.seconds)} />
          <Stat
            label={outcome.takedowns === 1 ? "Takedown" : "Takedowns"}
            value={String(outcome.takedowns)}
          />
          <Stat
            label={outcome.alarms === 1 ? "Alarm" : "Alarms"}
            value={String(outcome.alarms)}
          />
        </div>
        {verifying ? (
          <div className="flex items-center justify-center gap-2 rounded-lg border p-2 text-base font-semibold">
            <Loader2 className="h-5 w-5 animate-spin" />
            Verifying your contract...
          </div>
        ) : outcome.claim === "failed" ? (
          <div className="space-y-1.5 rounded-lg border border-red-400/60 bg-red-500/10 p-2 text-base text-balance">
            <p className="font-bold">Rewards not confirmed</p>
            <p>{outcome.message}</p>
            {outcome.retryable && (
              <Button size="sm" variant="outline" onClick={props.onRetry}>
                <RotateCcw className="mr-1.5 h-4 w-4" />
                Retry verification
              </Button>
            )}
          </div>
        ) : outcome.challenge ? (
          <p className="text-base">{outcome.message}</p>
        ) : (
          outcome.won && (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-violet-400/50 bg-violet-500/10 p-2 text-base font-bold">
              <Gem className="h-5 w-5 shrink-0 text-violet-500" />+
              {outcome.marks.toLocaleString()} marks for the Shadow Den
            </div>
          )
        )}
        {outcome.dailyReward && (
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-amber-400/70 bg-amber-500/10 p-2 text-base font-bold">
            <ScrollText className="h-5 w-5 shrink-0 text-amber-600" />
            Daily report delivered: +{outcome.dailyReward.ryo.toLocaleString()} ryo, +
            {outcome.dailyReward.prestige} prestige
          </div>
        )}
        {outcome.bounty && (
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-lg border border-rose-400/70 bg-rose-500/10 p-2 text-base font-bold">
            <Target className="h-5 w-5 shrink-0 text-rose-600" />
            Elusive bounty paid: +{outcome.bounty.ryo.toLocaleString()} ryo, +
            {outcome.bounty.prestige} prestige
          </div>
        )}
        {outcome.unlocked && (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-emerald-400/60 bg-emerald-500/10 p-2 text-base font-bold">
            <Unlock className="h-5 w-5 shrink-0 text-emerald-600" />
            {SB_REGION_INFO[outcome.unlocked].name} is open
          </div>
        )}
        {ranked && outcome.won && <ShareResult outcome={outcome} />}
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            variant={elusive ? "default" : "outline"}
            disabled={verifying}
            onClick={props.onLeave}
          >
            Leave
          </Button>
          {!elusive && (
            <Button
              variant={next ? "outline" : "default"}
              disabled={verifying}
              onClick={props.onAgain}
            >
              <RotateCcw className="mr-1.5 h-4 w-4" />
              {outcome.won ? "Play again" : "Try again"}
            </Button>
          )}
          {next && (
            <Button disabled={verifying} onClick={() => props.onNext(next)}>
              Next contract
              <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          )}
        </div>
        {/* Leaving before the claim settles would drop its verification and retry. */}
        {ranked && !verifying && (
          <Link
            href={
              outcome.level.kind === "daily"
                ? `/silentBlade/leaderboard?day=${outcome.level.day}#sb-daily-board`
                : "/silentBlade/leaderboard#sb-elusive-board"
            }
            className="text-muted-foreground inline-flex items-center gap-1 text-sm font-semibold hover:underline"
          >
            <Trophy className="h-4 w-4" />
            {daily ? "See today's leaderboard" : "See this week's elusive leaderboard"}
          </Link>
        )}
        {props.footer}
      </div>
    </div>
  );
};

const Stat = (props: { label: string; value: string }) => (
  <div className="rounded-lg border p-1.5">
    <div className="text-lg font-black tabular-nums">{props.value}</div>
    <div className="text-muted-foreground text-sm">{props.label}</div>
  </div>
);

/** The day's result as a short text with stars, to share like a daily puzzle. */
const sbShareText = (
  outcome: Pick<
    SilentBladeOutcome,
    "level" | "stars" | "seconds" | "alarms" | "takedowns"
  >,
  url: string,
) => {
  const title =
    outcome.level.kind === "daily"
      ? `Daily ${outcome.level.day}`
      : outcome.level.kind === "elusive"
        ? `Elusive target, week of ${outcome.level.week}`
        : sbLevelKey(outcome.level);
  const stars = SB_STARS.map((star) =>
    outcome.stars.includes(star) ? "⭐" : "▫️",
  ).join("");
  return [
    `Silent Blade · ${title}`,
    `${stars} ${formatSbClock(outcome.seconds)} · ${outcome.alarms === 0 ? "👻 unseen" : `🚨 ${outcome.alarms}`} · 🗡️ ${outcome.takedowns}`,
    url,
  ].join("\n");
};

const ShareResult = (props: { outcome: SilentBladeOutcome }) => {
  const [copied, setCopied] = useState(false);
  const onShare = () =>
    void shareResult(
      sbShareText(props.outcome, `${window.location.origin}/silentBlade`),
    ).then((result) => {
      if (result !== "copied") return;
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  return (
    <Button variant="secondary" className="w-full" onClick={onShare}>
      {copied ? (
        <Check className="mr-1.5 h-4 w-4" />
      ) : (
        <Share2 className="mr-1.5 h-4 w-4" />
      )}
      {copied ? "Result copied" : "Share your result"}
    </Button>
  );
};

/**
 * Share a result: the system share sheet on touch devices, the clipboard elsewhere. A
 * dismissed sheet or a blocked clipboard leaves the result on screen.
 */
const shareResult = async (text: string): Promise<"shared" | "copied" | "failed"> => {
  try {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ text });
      return "shared";
    }
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
};

/** Link to the Silent Blade leaderboards and village standings. */
export const LeaderboardButton = (props: {
  size?: "sm" | "default";
  variant?: "default" | "outline";
}) => (
  <Button asChild variant={props.variant ?? "outline"} size={props.size}>
    <Link href="/silentBlade/leaderboard">
      <Trophy className="mr-1.5 h-4 w-4" />
      Leaderboard
    </Link>
  </Button>
);
