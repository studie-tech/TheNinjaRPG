"use client";

import { GraduationCap } from "lucide-react";
import type React from "react";
import type { RefObject } from "react";
import { Button } from "@/components/ui/button";
import { useFocusAfterPending } from "@/hooks/useFocusAfterPending";
import type { JutsuTrainingOffer } from "@/hooks/useJutsuTrainingOffer";
import { BIG_ACTION, SHEET_END } from "@/layout/items/controls";
import { JutsuStepper } from "@/layout/jutsus/JutsuStepper";
import { cn } from "@/libs/shadui";

/**
 * Trains or learns the opened jutsu in the lists that are for it: the level, its time and
 * price or a reason against it, and how many levels, then one button.
 */
export function JutsuTrainingFoot({
  id,
  offer,
  refusal,
  headingRef,
}: JutsuTrainingProps) {
  return (
    <>
      <TrainingRow offer={offer} refusal={refusal} />
      <StartButton id={id} offer={offer} headingRef={headingRef}>
        {offer.isLearning ? "Learn" : "Train"}
      </StartButton>
    </>
  );
}

/**
 * The same as a dark bar over the buttons of an owned jutsu, for the time the player looks
 * at training. It is there all along, so that the foot has one height.
 */
export function JutsuTrainingBar({
  ref,
  htmlId,
  id,
  offer,
  refusal,
  headingRef,
  isOpen,
  onClose,
  onStarted,
}: JutsuTrainingProps & {
  ref: RefObject<HTMLDivElement | null>;
  /** For the button that opens it. */
  htmlId: string;
  isOpen: boolean;
  onClose: () => void;
  onStarted: () => void;
}) {
  return (
    <div
      ref={ref}
      id={htmlId}
      inert={!isOpen}
      aria-hidden={!isOpen}
      className={cn(
        "bg-primary text-primary-foreground z-10 flex flex-col justify-between gap-[10px] px-[16px] pt-[11px] [grid-area:1/1]",
        SHEET_END,
        isOpen
          ? "motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:duration-300"
          : "invisible",
      )}
    >
      <TrainingRow offer={offer} refusal={isOpen && refusal} isOnDark />
      <div className="grid grid-cols-2 gap-[9px]">
        <Button
          variant="ghost"
          onClick={onClose}
          className={cn(
            BIG_ACTION,
            "border border-current/40 bg-current/10 text-current hover:bg-current/20 hover:text-current focus-visible:ring-current",
          )}
        >
          Cancel
        </Button>
        <StartButton
          id={isOpen ? id : undefined}
          offer={offer}
          headingRef={headingRef}
          onStarted={onStarted}
          className={cn(
            "bg-primary-foreground text-primary hover:bg-primary-foreground/90 focus-visible:ring-current",
            isOpen &&
              offer.canStart &&
              "motion-safe:animate-[jutsu-start_0.55s_ease-in-out_0.3s]",
          )}
        >
          <GraduationCap className="mr-[8px] h-[19px] w-[19px] shrink-0" aria-hidden />
          Start training
        </StartButton>
      </div>
    </div>
  );
}

/** What the next levels take, or what is in the way, and how many of them. */
function TrainingRow({
  offer,
  refusal,
  isOnDark = false,
}: Pick<JutsuTrainingProps, "offer" | "refusal"> & { isOnDark?: boolean }) {
  const { detail, note, toLevel } = offer;
  return (
    <div className="flex flex-col gap-[6px]">
      {[note, refusal].map(
        (message) =>
          message && (
            <p
              key={message}
              role={message === refusal ? "alert" : undefined}
              className={cn(
                "text-scaled-13/17 font-semibold",
                !isOnDark &&
                  (message === refusal
                    ? "text-destructive dark:text-red-400"
                    : "text-warning"),
              )}
            >
              {message}
            </p>
          ),
      )}
      <div className="flex min-h-[44px] items-center gap-[10px]">
        <p className="min-w-0 flex-1">
          {toLevel !== undefined && (
            <b className="text-scaled-14/18 block">
              {isOnDark
                ? offer.label
                : toLevel === 1
                  ? "Learn it"
                  : `To level ${toLevel}`}
            </b>
          )}
          {/* The line keeps its place while time and price are being read. */}
          <span
            className={cn(
              "text-scaled-13/17 block min-h-[1.31em] tabular-nums",
              offer.isRefused ? "font-semibold" : !isOnDark && "text-muted-foreground",
            )}
          >
            {detail}
          </span>
        </p>
        {offer.maxLevels > 1 && (
          <JutsuStepper
            label="Levels at once"
            value={offer.levels}
            max={offer.maxLevels}
            isDisabled={offer.isStarting}
            isFramed
            onChange={offer.setLevels}
          />
        )}
      </div>
    </div>
  );
}

function StartButton({
  id,
  offer,
  headingRef,
  onStarted,
  className,
  children,
}: Pick<JutsuTrainingProps, "id" | "offer" | "headingRef"> & {
  onStarted?: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const { ref, expect } = useFocusAfterPending(offer.isStarting, headingRef);
  const name = [offer.label, offer.detail].filter(Boolean).join(", ");
  return (
    <Button
      ref={ref}
      id={id}
      aria-label={onStarted ? `Start training: ${name}` : name}
      className={cn(BIG_ACTION, className)}
      loading={offer.isStarting}
      disabled={!offer.canStart}
      onClick={() => {
        expect();
        void offer.start().then((isStarted) => {
          if (isStarted) onStarted?.();
        });
      }}
    >
      {children}
    </Button>
  );
}

interface JutsuTrainingProps {
  /** What the lesson points at. */
  id: string | undefined;
  offer: JutsuTrainingOffer;
  /** Why the server did not start the last one. */
  refusal: string | false | null | undefined;
  /** Has the focus when nothing more can be trained. */
  headingRef: RefObject<HTMLElement | null>;
}
