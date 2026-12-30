"use client";

import type React from "react";
import { Button } from "@/components/ui/button";
import {
  ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER,
  JUTSU_LEVEL_CAP,
  MAX_JUTSU_TRAIN_TIME_MS,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { useFocusAfterLeaving } from "@/hooks/useFocusAfterLeaving";
import { useFocusAfterPending } from "@/hooks/useFocusAfterPending";
import type { JutsuTraining, JutsuWaitingLevel } from "@/hooks/useJutsuTraining";
import type { JutsuTrainingOffer } from "@/hooks/useJutsuTrainingOffer";
import Confirm from "@/layout/Confirm";
import Countdown from "@/layout/Countdown";
import { MAIN_ACTION } from "@/layout/items/controls";
import { JutsuStepper } from "@/layout/jutsus/JutsuStepper";
import { cn } from "@/libs/shadui";
import { formatAmount } from "@/utils/string";

/** Trains or learns the opened jutsu: the level it reaches, then time and price or a reason. */
export function JutsuTrainButton({
  id,
  jutsuId,
  offer,
  training: { pending },
  isMain,
  headingRef,
}: {
  id: string | undefined;
  jutsuId: string;
  offer: JutsuTrainingOffer;
  training: Pick<JutsuTraining, "pending">;
  /** The first thing to do with a jutsu in this list. */
  isMain: boolean;
  /** Has the focus when nothing more can be trained. */
  headingRef: React.RefObject<HTMLElement | null>;
}) {
  const isStarting = pending?.action === "start" && pending.jutsuId === jutsuId;
  const { ref, expect } = useFocusAfterPending(isStarting, headingRef);
  return (
    <Button
      ref={ref}
      id={id}
      variant={isMain ? "default" : "outline"}
      aria-label={[offer.label, offer.detail].filter(Boolean).join(", ")}
      className={cn(
        MAIN_ACTION,
        "h-auto min-h-[48px] flex-1 px-[6px] whitespace-normal pointer-coarse:h-auto",
        !isMain && "bg-card",
        // Not faded, as its words say what is missing.
        offer.isRefused &&
          "border-input bg-muted text-muted-foreground border border-dashed opacity-100!",
      )}
      loading={isStarting}
      disabled={!offer.canStart}
      onClick={() => {
        expect();
        void offer.start();
      }}
    >
      <span className="flex flex-col items-center text-center">
        {offer.label}
        {/* The line keeps its place while time and price are being read. */}
        <span className="text-scaled-12/16 min-h-[1.34em] font-normal tabular-nums">
          {offer.detail}
        </span>
      </span>
    </Button>
  );
}

/** Under the buttons: why training was refused or cannot start here, and how many levels. */
export function JutsuTrainingNotes({
  jutsu,
  offer,
  training: { outcome },
}: {
  jutsu: Jutsu;
  offer: JutsuTrainingOffer;
  training: Pick<JutsuTraining, "outcome">;
}) {
  const eliteHours =
    (MAX_JUTSU_TRAIN_TIME_MS * ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER) / 3_600_000;
  return (
    <div className="text-muted-foreground text-scaled-12/16 flex flex-col gap-[4px]">
      {outcome && !outcome.success && outcome.jutsuId === jutsu.id && (
        <p
          role="alert"
          className="text-destructive text-scaled-13/17 font-semibold dark:text-red-400"
        >
          {outcome.message}
        </p>
      )}
      {offer.isOffered && (
        <>
          {offer.note && (
            <p className="text-warning text-scaled-13/17 font-semibold">{offer.note}</p>
          )}
          {offer.maxLevels > 1 && (
            <JutsuStepper
              label="Levels at once"
              value={offer.levels}
              max={offer.maxLevels}
              onChange={offer.setLevels}
            />
          )}
          {jutsu.requiredRank === "ELITE JONIN" && (
            <p>
              Elite Jonin jutsu take {ELITE_JONIN_JUTSU_TRAIN_TIME_MULTIPLIER}× as long
              to train, up to {eliteHours} hours per level. Training Grounds cap: level{" "}
              {JUTSU_LEVEL_CAP}.
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** The levels of the opened jutsu that train or wait, each with its way out. */
export function JutsuTrainingJobs({
  jutsu,
  training,
  isBusy,
  headingRef,
}: {
  jutsu: Jutsu;
  training: JutsuTraining;
  /** The queue, the loadout or a jutsu is being changed. */
  isBusy: boolean;
  /** Has the focus once a level is gone. */
  headingRef: React.RefObject<HTMLElement | null>;
}) {
  const { outcome, pending } = training;
  const running = training.running?.jutsuId === jutsu.id ? training.running : undefined;
  const waiting = training.waiting.filter((job) => job.jutsuId === jutsu.id);
  const leaving = useFocusAfterLeaving(
    [...(running ? [RUNNING] : []), ...waiting.map(({ id }) => id)],
    () => headingRef.current?.focus({ preventScroll: true }),
  );
  const remove = async (job: JutsuWaitingLevel) => {
    if (isBusy) return;
    leaving.expect(job.id);
    if (!(await training.cancel(job))) leaving.forget();
  };
  return (
    <>
      {running && (
        <Job
          text={`Training to level ${running.level}`}
          detail={`Done at ${running.doneAt}`}
        >
          <Confirm
            title="Stop jutsu training"
            disabled={isBusy}
            button={
              <Button variant="outline" className={JOB_BUTTON}>
                Stop training
              </Button>
            }
            tone="destructive"
            proceed_label="Stop training"
            proceed_loading_label="Stopping"
            isLoading={pending?.action === "stop"}
            keepOpenOnAccept
            onAccept={(_event, { close }) => {
              leaving.expect(RUNNING);
              void training.stop(jutsu.id).then((isStopped) => {
                if (isStopped) close();
                else leaving.forget();
              });
            }}
          >
            <p>
              Stop training {running.name} to level {running.level}? It has{" "}
              <Countdown targetDate={running.finishesAt} timeDiff={training.timeDiff} />{" "}
              left. The level is not gained, and the ryo paid for it is not refunded.
            </p>
            {outcome?.action === "stop" && !outcome.success && (
              <p role="alert" className="text-destructive pt-2 dark:text-red-400">
                {outcome.message}
              </p>
            )}
          </Confirm>
        </Job>
      )}
      {waiting.map((job) => (
        <Job
          key={job.id}
          text={`Waiting for level ${job.level}`}
          detail={`Done at ${job.doneAt}, full refund ${formatAmount(job.reservedRyo)} ryo`}
        >
          <Button
            variant="outline"
            aria-label={`Remove level ${job.level} from the queue, ${formatAmount(job.reservedRyo)} ryo back`}
            aria-disabled={isBusy}
            className={cn(JOB_BUTTON, "aria-disabled:opacity-50")}
            onClick={() => void remove(job)}
          >
            Remove from queue
          </Button>
        </Job>
      ))}
    </>
  );
}

function Job({
  text,
  detail,
  children,
}: {
  text: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-input bg-card text-scaled-13/17 flex items-center gap-[8px] rounded-[12px] border px-[10px] py-[8px]">
      <p className="min-w-0 flex-1">
        <b className="block">{text}</b>
        <span className="text-muted-foreground tabular-nums">{detail}</span>
      </p>
      {children}
    </div>
  );
}

/** Stands for the running level among the ids of the waiting ones. */
const RUNNING = "running";

/** Beside the list its words take two lines, which leaves the text next to it more room. */
const JOB_BUTTON = cn(
  MAIN_ACTION,
  "border-input shrink-0 px-[10px] @min-[600px]:h-auto @min-[600px]:min-h-[36px] @min-[600px]:max-w-[calc(104px*var(--font-scale,1))] @min-[600px]:py-[4px] @min-[600px]:leading-[1.25] @min-[600px]:whitespace-normal @min-[600px]:pointer-coarse:h-auto @min-[600px]:pointer-coarse:min-h-[44px]",
);
