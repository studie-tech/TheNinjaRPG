"use client";

import { Check, GraduationCap } from "lucide-react";
import type React from "react";
import { type RefObject, useEffect, useState } from "react";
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
export function JutsuTrainingFoot({ id, offer, headingRef }: JutsuTrainingProps) {
  return (
    <>
      <TrainingRow offer={offer} />
      <StartButton id={id} offer={offer} headingRef={headingRef}>
        {offer.isLearning ? "Learn" : "Train"}
      </StartButton>
    </>
  );
}

/**
 * The same as a dark bar over the buttons of an owned jutsu, for the time the player looks
 * at training. It is there all along, so the foot is never lower than it. Its parts stand at
 * its end, so a second line of text or a refusal above them moves neither button nor stepper.
 */
export function JutsuTrainingBar({
  ref,
  htmlId,
  id,
  offer,
  notices,
  headingRef,
  isOpen,
  onClose,
  onStarted,
}: JutsuTrainingProps & {
  ref: RefObject<HTMLDivElement | null>;
  /** For the button that opens it. */
  htmlId: string;
  /** What came of the last action, as the bar covers the place where it stands otherwise. */
  notices: React.ReactNode;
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
        "bg-primary text-primary-foreground z-10 flex flex-col justify-end gap-[10px] px-[16px] pt-[11px] [grid-area:1/1]",
        SHEET_END,
        isOpen
          ? "motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:duration-300"
          : "invisible",
      )}
    >
      {notices}
      <TrainingRow offer={offer} isOnDark />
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
  isOnDark = false,
}: Pick<JutsuTrainingProps, "offer"> & { isOnDark?: boolean }) {
  const { detail, note, toLevel } = offer;
  return (
    <div className="flex flex-col gap-[6px]">
      {note && (
        <p
          className={cn("text-scaled-13/17 font-semibold", !isOnDark && "text-warning")}
        >
          {note}
        </p>
      )}
      <div className="flex min-h-[44px] items-end gap-[10px]">
        <p className="min-w-0 flex-1 self-center">
          {toLevel !== undefined && (
            <b className="text-scaled-14/18 block">
              {isOnDark
                ? offer.label
                : toLevel === 1
                  ? "Learn at level 1"
                  : offer.isLearning
                    ? offer.label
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

/**
 * Starts the training. Where it stays afterwards it says for a moment that it did, and takes
 * no press in that time, so a second one does not buy further levels by mistake.
 */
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
  const [success, setSuccess] = useState<string | null>(null);
  useEffect(() => {
    if (!success) return;
    const timer = setTimeout(() => setSuccess(null), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [success]);
  return (
    <Button
      ref={ref}
      id={id}
      aria-label={success ?? (onStarted ? `Start training: ${name}` : name)}
      aria-disabled={!!success}
      className={cn(BIG_ACTION, className)}
      loading={offer.isStarting}
      disabled={!offer.canStart}
      onClick={() => {
        if (success) return;
        expect();
        const message = offer.isQueueing ? "Added to the queue" : "Training started";
        void offer.start().then((isStarted) => {
          if (!isStarted) return;
          if (onStarted) onStarted();
          else setSuccess(message);
        });
      }}
    >
      {success ? (
        <>
          <Check className="mr-[8px] h-[19px] w-[19px] shrink-0" aria-hidden />
          {success}
        </>
      ) : (
        children
      )}
    </Button>
  );
}

interface JutsuTrainingProps {
  /** What the lesson points at. */
  id: string | undefined;
  offer: JutsuTrainingOffer;
  /** Has the focus when nothing more can be trained. */
  headingRef: RefObject<HTMLElement | null>;
}

/** As long as a second press by mistake can follow. */
const SUCCESS_MS = 2000;
