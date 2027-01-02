"use client";

import { ChevronDown, CircleHelp, Loader2, MousePointerClick } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogueVoice } from "@/layout/DialogueVoice";
import { getSpotlightKeepRects } from "@/layout/tutorial/Spotlight";
import { cn } from "@/libs/shadui";

export type WorldLessonCue =
  | "marker"
  | "hint"
  | { speaker: string; line: string; lessonId: string };

/**
 * A tutorial lesson card: an eyebrow and title, a step progress bar, scrolling text
 * above the call to action and the controls that answer it, beside an optional
 * portrait column for the coach. The Activity dock shows every tutorial step in it,
 * the main tutorial's and a guided lesson's alike. On a narrow dock the text folds to two
 * lines when the player turns to the page while the open lesson stands in its way (see
 * `isLeadInTheWay`), leaving the call to action and more of the page in view; "Show all"
 * opens it again.
 */
export const CoachCard = ({
  title,
  compact,
  worldCue,
  eyebrow,
  progress,
  action,
  onAction,
  nudge,
  lead,
  children,
  footer,
  onDismiss,
  dismissLabel = "Skip tutorial",
  portrait,
  isBusy = false,
  errorMessage,
  foldKey,
  startFolded = false,
}: {
  title: string;
  /** Keep chapter details and exit controls in reach without covering the world. */
  compact?: "world" | "combat";
  worldCue?: WorldLessonCue;
  eyebrow?: string;
  progress?: { position: number; total: number };
  /** The call to action, in the amber callout. */
  action?: string;
  /** Shows the control the call to action names, for a player who taps its words. */
  onAction?: () => void;
  /**
   * Why the player's last press did nothing, shown in the callout above the call to action
   * (or alone, for a step without one), which shakes for it. A new `key` shakes it again.
   */
  nudge?: { key: number; text: string };
  /** What the coach says, shown above the call to action. */
  lead?: ReactNode;
  children?: ReactNode;
  /** Controls that answer the step, kept in view under the scrolling text. */
  footer?: ReactNode;
  /** Shows the quiet text button that ends the guidance. */
  onDismiss?: () => void;
  /** The text of that button. */
  dismissLabel?: string;
  /** The coach's column down the card's left side; the text stays above it. */
  portrait?: ReactNode;
  isBusy?: boolean;
  errorMessage?: string;
  /**
   * The lesson's key. When the player taps the page outside the dock while the open lesson
   * stands in the page's way, its lead folds to two lines on a narrow dock until the key
   * changes. Omit it to keep the lead open.
   */
  foldKey?: string;
  /** Opens with the lead folded, for a target the open lesson would cover. */
  startFolded?: boolean;
}) => {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const condensed = compact && (!!worldCue || (!!progress && !!action));
  const showDetails = !condensed || detailsOpen;
  // A highlighted combat action needs only its prompt. Help reveals the
  // explanation, and a missed input immediately brings the guidance back.
  const showLead = showDetails || compact !== "combat" || !!nudge;
  const cardRef = useRef<HTMLDivElement>(null);
  const leadRef = useRef<HTMLDivElement>(null);
  const [foldedKey, setFoldedKey] = useState<string | null>(null);
  // Only a card whose callout keeps the instruction in view may fold its text.
  const canFold =
    (!worldCue || detailsOpen) && foldKey !== undefined && !!action && !!lead;
  // The lesson whose lead the player unfolded again.
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const isFolded =
    canFold && (foldedKey === foldKey || (startFolded && openedKey !== foldKey));
  useEffect(() => {
    if (!canFold || isFolded) return;
    const fold = (event: Event) => {
      const dock = cardRef.current?.closest("[data-activity-dock]") ?? cardRef.current;
      if (!dock || !leadRef.current) return;
      if (event.target instanceof Node && dock.contains(event.target)) return;
      if (!isLeadInTheWay(dock, leadRef.current)) return;
      setFoldedKey(foldKey);
    };
    document.addEventListener("pointerdown", fold, true);
    return () => document.removeEventListener("pointerdown", fold, true);
  }, [canFold, foldKey, isFolded]);
  if (worldCue && !detailsOpen && !isBusy && !errorMessage) {
    const guidance = !nudge && typeof worldCue === "object" ? worldCue : undefined;
    const hint =
      nudge?.text ?? guidance?.line ?? (worldCue === "hint" ? action : undefined);
    return (
      <button
        type="button"
        data-world-lesson
        aria-label={`Tutorial help and options: ${hint || action || title}`}
        aria-expanded={false}
        onClick={() => setDetailsOpen(true)}
        className={cn(
          "world-glass flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full hover:brightness-125 focus-visible:outline-2 focus-visible:outline-amber-300",
          hint &&
            "max-w-[min(24rem,75vw)] rounded-xl px-3 py-2 text-left text-sm font-medium",
        )}
      >
        <CircleHelp className="size-6 shrink-0" aria-hidden="true" />
        <span className={hint ? undefined : "sr-only"}>
          {guidance && (
            <>
              <DialogueVoice
                layer="lesson"
                lessonId={guidance.lessonId}
                line={guidance.line}
                delayMs={300}
              />
              <strong className="text-amber-200">{guidance.speaker} · </strong>
            </>
          )}
          {hint || action || title}
        </span>
      </button>
    );
  }
  // Named in words rather than a close cross, which under the dock's own collapse control
  // would read as "hide this card" and end the guidance by mistake. It sits at the end of
  // the progress bar, away from the step's own controls, and in the header without one.
  const dismissButton = onDismiss && (
    <Button
      variant="ghost"
      size="sm"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      }}
      disabled={isBusy}
      className="text-muted-foreground hover:text-foreground -my-1 -mr-2 h-auto shrink-0 px-2 py-1 text-sm font-normal underline underline-offset-2 @max-[34rem]/dock:text-base"
    >
      {isBusy ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Disabling
        </>
      ) : (
        dismissLabel
      )}
    </Button>
  );
  return (
    <div
      ref={cardRef}
      className="bg-card relative z-10 flex rounded-b-xl"
      aria-busy={isBusy}
    >
      {portrait}
      {/* Above the portrait, whose hand reaches under the lesson text. */}
      <div className="relative z-[1] min-w-0 flex-1">
        <header className="flex items-center gap-2 px-4 pt-3 md:px-5 @max-[34rem]/dock:pt-2">
          <div className="min-w-0 flex-1">
            {showDetails && eyebrow && (
              <p
                className={cn(
                  "text-muted-foreground truncate text-xs font-semibold tracking-wider uppercase @max-[34rem]/dock:text-sm @max-[34rem]/dock:tracking-normal @max-[34rem]/dock:whitespace-normal",
                  isFolded && "@max-[34rem]/dock:hidden",
                )}
              >
                {eyebrow}
              </p>
            )}
            {/* The dark theme's primary is a deep brown meant for filled buttons; as text on its
            navy card it falls below AA contrast, so dark mode lights it to amber. */}
            <h2 className="text-primary text-lg leading-tight font-bold @max-[34rem]/dock:text-xl dark:text-amber-300">
              {title}
            </h2>
          </div>
          {condensed && (
            <button
              type="button"
              aria-label="Tutorial help and options"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen(!detailsOpen)}
              className="text-primary hover:bg-muted -my-2 flex min-h-11 items-center gap-1.5 rounded px-2 text-sm font-medium dark:text-amber-100 dark:hover:bg-white/10"
            >
              <CircleHelp className="size-5" aria-hidden="true" />
              {detailsOpen ? "Less" : "Help"}
            </button>
          )}
          {!progress && dismissButton}
        </header>
        {progress && showDetails && (
          <div className="flex items-center gap-3 px-4 pt-2 md:px-5 @max-[34rem]/dock:pt-1.5">
            <div
              className="flex flex-1 gap-1"
              role="progressbar"
              aria-label="Chapter progress"
              aria-valuemin={1}
              aria-valuemax={progress.total}
              aria-valuenow={progress.position}
            >
              {Array.from({ length: progress.total }, (_, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1.5 flex-1 rounded-full",
                    i < progress.position
                      ? "bg-primary dark:bg-amber-400"
                      : "bg-primary/20 dark:bg-amber-400/25",
                  )}
                />
              ))}
            </div>
            {dismissButton}
          </div>
        )}
        {/* A strip along the foot of the screen (from 44rem, 528px) keeps the controls
        beside the text, so it stays low. */}
        <div className="@min-[44rem]/dock:flex">
          {/* Lesson text arrives styled for the wide dock (text-base, text-sm); a narrow
        dock is a phone held at reading distance, where it reads a step larger. */}
          <div
            className={cn(
              !showLead && !isBusy && !errorMessage && "has-[>fieldset:empty]:hidden",
              "min-w-0 flex-1 max-h-[min(40dvh,420px,calc(100dvh-22rem))] space-y-3 overflow-y-auto overscroll-contain px-4 py-3 md:px-5 @max-[34rem]/dock:max-h-[min(30dvh,420px,calc(100dvh-22rem))] @max-[34rem]/dock:space-y-2 @max-[34rem]/dock:py-2",
              "@max-[34rem]/dock:[&_.text-base]:text-lg @max-[34rem]/dock:[&_.text-base]:leading-normal @max-[34rem]/dock:[&_.text-sm]:text-base",
            )}
          >
            {isBusy && (
              <div
                role="status"
                aria-live="polite"
                className="text-muted-foreground flex items-center gap-2 text-base font-medium"
              >
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Disabling
              </div>
            )}
            {errorMessage && !isBusy && (
              <p role="alert" className="text-destructive text-base">
                {errorMessage}
              </p>
            )}
            <fieldset disabled={isBusy} className="contents">
              {lead && showLead && (
                <div
                  ref={leadRef}
                  data-lead-folded={isFolded || undefined}
                  className={cn(
                    // Two lines of the narrow dock's text-lg leading-normal lead, fading out
                    // (FOLDED_LEAD_REM).
                    isFolded &&
                      "@max-[34rem]/dock:max-h-[3.375rem] @max-[34rem]/dock:overflow-hidden @max-[34rem]/dock:[mask-image:linear-gradient(to_bottom,black_55%,transparent)]",
                  )}
                >
                  {lead}
                </div>
              )}
              {isFolded && showLead && (
                <button
                  type="button"
                  aria-expanded={false}
                  onClick={() => {
                    setFoldedKey(null);
                    setOpenedKey(foldKey ?? null);
                  }}
                  className="text-primary hidden items-center gap-1 text-sm font-semibold @max-[34rem]/dock:inline-flex dark:text-amber-300"
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  Show all
                </button>
              )}
              {children}
            </fieldset>
          </div>
          {(action || nudge || footer) && (
            <fieldset
              disabled={isBusy}
              className={cn(
                !compact && "border-t border-border",
                "bg-card space-y-3 rounded-b-xl px-4 py-3 md:px-5 @max-[34rem]/dock:space-y-2 @max-[34rem]/dock:py-2 @min-[44rem]/dock:max-w-72 @min-[44rem]/dock:shrink-0 @min-[44rem]/dock:self-end @min-[44rem]/dock:border-t-0",
              )}
            >
              {(action || nudge) &&
                (action && onAction ? (
                  <button
                    key={nudge?.key}
                    type="button"
                    data-sidebar-keep-open="true"
                    data-coach-instruction=""
                    onClick={onAction}
                    className={cn(
                      ACTION_CALLOUT,
                      "w-full cursor-pointer items-center text-left hover:bg-amber-500/25",
                      nudge && NUDGED_CALLOUT,
                    )}
                  >
                    <ActionCalloutContent
                      action={action}
                      nudge={nudge?.text}
                      showsControl
                    />
                    <span
                      aria-hidden="true"
                      className="ml-auto shrink-0 rounded border border-amber-500/40 px-2 py-1 text-sm"
                    >
                      Show me
                    </span>
                  </button>
                ) : (
                  <p
                    key={nudge?.key}
                    className={cn(ACTION_CALLOUT, nudge && NUDGED_CALLOUT)}
                  >
                    <ActionCalloutContent action={action} nudge={nudge?.text} />
                  </p>
                ))}
              {footer}
            </fieldset>
          )}
        </div>
      </div>
    </div>
  );
};

/** The amber call to action: what to tap, after the pointer icon and any nudge. */
const ActionCalloutContent = ({
  action,
  nudge,
  showsControl = false,
}: {
  action?: string;
  nudge?: string;
  /** Tells a screen reader that the words point the control out rather than press it. */
  showsControl?: boolean;
}) => (
  <>
    <MousePointerClick
      className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
      aria-hidden="true"
    />
    <span className="min-w-0">
      {nudge && (
        <span
          data-coach-nudge=""
          className="block font-bold text-amber-800 dark:text-amber-200"
        >
          {nudge}
        </span>
      )}
      {showsControl && <span className="sr-only">Show me where: </span>}
      {action && <span className={cn(nudge && "font-medium")}>{action}</span>}
    </span>
  </>
);

/**
 * Whether the open lesson stands in the page's way, so a tap on the page folds its lead:
 * the lead runs past the two lines it folds to, and the dock either covers what the
 * spotlight keeps in view (the highlighted control, its pointer, marked elements) or takes
 * more than half the screen's height. A dock beside the page with room for its text, as on
 * a desktop, keeps it open.
 */
export const isLeadInTheWay = (dock: Element, lead: HTMLElement) => {
  const rootFontPx =
    Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 12;
  if (lead.scrollHeight <= FOLDED_LEAD_REM * rootFontPx + 1) return false;
  const area = dock.getBoundingClientRect();
  if (area.height > window.innerHeight * MAX_OPEN_DOCK_SHARE) return true;
  return getSpotlightKeepRects().some(
    (rect) =>
      rect.left < area.right &&
      rect.right > area.left &&
      rect.top < area.bottom &&
      rect.bottom > area.top,
  );
};

/** The quote-style border distinguishes instructions from game controls. */
const ACTION_CALLOUT =
  "flex items-start gap-2 border-l-4 border-amber-500/70 bg-amber-500/15 px-3 py-2 text-base font-semibold @max-[34rem]/dock:py-1.5 @max-[34rem]/dock:text-lg @max-[34rem]/dock:leading-snug";
/** Height of a folded lead, in rem: the `max-h` of its folded class. */
const FOLDED_LEAD_REM = 3.375;
/** A callout answering a press: it shakes and glows, unless motion is reduced. */
const NUDGED_CALLOUT =
  "border-amber-500 bg-amber-500/25 motion-safe:animate-tutorial-nudge";
/** Share of the screen's height an open lesson may take before a tap on the page folds it. */
const MAX_OPEN_DOCK_SHARE = 0.5;
