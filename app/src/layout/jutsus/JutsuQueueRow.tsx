"use client";

import { CircleHelp, X } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFocusAfterLeaving } from "@/hooks/useFocusAfterLeaving";
import type { JutsuTraining, JutsuWaitingLevel } from "@/hooks/useJutsuTraining";
import { QUEUE_FAILED } from "@/hooks/useJutsuTrainingOffer";
import Confirm from "@/layout/Confirm";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import { JutsuNews } from "@/layout/jutsus/JutsuBarStatus";
import { JutsuTrainingRing } from "@/layout/jutsus/JutsuTrainingRing";
import { QueryError } from "@/layout/QueryError";
import { cn } from "@/libs/shadui";
import { formatAmount } from "@/utils/string";

/**
 * The training queue above the list: what trains now, the levels waiting behind it with the
 * time each is done, and the free places. A picture opens its jutsu. The cross at a waiting
 * level takes it out for its ryo; the red one gives up the running level, once confirmed.
 * What came of either stands under it.
 */
export function JutsuQueueRow({
  id,
  training,
  openId,
  onOpen,
  isBusy,
  news,
}: {
  /** What a lesson points at. */
  id?: string;
  training: JutsuTraining;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** The queue, the loadout or a jutsu is being changed. */
  isBusy: boolean;
  /** What came of taking a level out or giving it up, unless that is told elsewhere. */
  news: JutsuTraining["outcome"];
}) {
  const { status, running, waiting, capacity, timeDiff, outcome, pending } = training;
  const rowRef = useRef<HTMLElement>(null);
  const runningKey = running && `${running.jutsuId}-${running.finishesAt.getTime()}`;
  /** The running level that was tried to be stopped since its question opened. */
  const [triedStop, setTriedStop] = useState<string>();
  const stopRefusal =
    !!runningKey &&
    triedStop === runningKey &&
    outcome?.action === "stop" &&
    !outcome.success &&
    outcome.message;
  // The running level comes last, so the others keep the places of their crosses. No cross
  // is at its own place, which leaves the focus at the queue.
  const leaving = useFocusAfterLeaving(
    [...waiting.map(({ id }) => id), ...(runningKey ? [runningKey] : [])],
    (index) => {
      const crosses = rowRef.current?.querySelectorAll<HTMLElement>(
        "[data-jutsu-queue-remove]",
      );
      (crosses?.[index] ?? rowRef.current)?.focus({ preventScroll: true });
    },
  );
  const remove = async (job: JutsuWaitingLevel) => {
    if (isBusy) return;
    leaving.expect(job.id);
    if (!(await training.cancel(job))) leaving.forget();
  };
  // The first place is the one that trains.
  const freePlaces = Math.max(0, capacity - 1 - waiting.length);
  return (
    <section
      ref={rowRef}
      id={id}
      aria-label="Training queue"
      aria-busy={status === "pending"}
      tabIndex={-1}
      className="border-input/60 @container mx-[12px] shrink-0 border-b py-[13px] outline-none in-data-radix-popper-content-wrapper:border-b-0 @min-[600px]:mx-[14px]"
    >
      {/* Without a mouse the explanation stands beside the running level instead. */}
      <h2 className="text-foreground text-scaled-15/20 mb-[13px] flex items-center gap-[8px] font-bold pointer-coarse:hidden">
        Training queue
        {status === "ready" && (
          <span className="text-muted-foreground text-scaled-12 font-normal tabular-nums">
            {waiting.length + (running ? 1 : 0)} of {capacity}
          </span>
        )}
        <Tooltip>
          <TooltipTrigger
            type="button"
            aria-label="About the training queue"
            // A press does not take the explanation away.
            onPointerDown={(event) => event.preventDefault()}
            onClick={(event) => event.preventDefault()}
            className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -my-[3px] grid h-[26px] w-[26px] place-items-center rounded-full outline-none focus-visible:ring-2"
          >
            <CircleHelp className="h-[17px] w-[17px]" aria-hidden />
          </TooltipTrigger>
          <TooltipContent
            side="bottom"
            collisionPadding={8}
            onPointerDownOutside={(event) => event.preventDefault()}
            className="text-scaled-13/18 max-w-[310px] px-[13px] py-[10px] font-normal"
          >
            {HELP}
          </TooltipContent>
        </Tooltip>
      </h2>
      {/* Five places fit into the narrowest pages by shrinking, the running one with them.
          In one row the waiting ones are a little smaller, which leaves the name more room. */}
      <div className="flex flex-col gap-[17px] [--place:min(56px,calc((100cqw-32px)/5))] @min-[450px]:pointer-fine:flex-row @min-[450px]:pointer-fine:items-center @min-[450px]:pointer-fine:gap-[14px]">
        <div className="flex min-w-0 flex-1 items-center gap-[4px]">
          {status === "failed" ? (
            <QueryError
              message={QUEUE_FAILED}
              className="text-scaled-13/16 flex min-h-[56px] flex-1 items-center gap-[8px]"
              retryVariant="outline"
              onRetry={training.retry}
              isRetrying={training.isRetrying}
            />
          ) : running ? (
            <div key={runningKey} className="relative min-w-0 flex-1">
              <button
                type="button"
                data-jutsu-queue={running.jutsuId}
                aria-label={`${running.name}, in training to level ${running.level}, done at ${running.doneAt}`}
                aria-pressed={openId === running.jutsuId}
                onClick={() => onOpen(running.jutsuId)}
                className="focus-visible:ring-ring flex w-full min-w-0 cursor-pointer items-center gap-[14px] rounded-[13px] text-left outline-none focus-visible:ring-2"
              >
                <JutsuTrainingRing
                  {...running}
                  timeDiff={timeDiff}
                  className={cn(
                    PLACE,
                    openId === running.jutsuId && "ring-ring ring-3",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <b className="text-scaled-14/18 line-clamp-2 break-words">
                    {running.name}
                  </b>
                  <span className="text-muted-foreground text-scaled-13/16 mt-[2px] block tabular-nums">
                    Level {running.level} at {running.doneAt}
                  </span>
                </span>
              </button>
              <Confirm
                title="Stop jutsu training"
                disabled={isBusy}
                button={
                  <button
                    type="button"
                    data-jutsu-queue-stop
                    // The level can end by itself with its question open.
                    onClick={() => !isBusy && leaving.expect(`${runningKey}`)}
                    className={cn(CROSS, "left-[calc(var(--place)-16px)]")}
                  >
                    <CrossFace className="bg-destructive text-destructive-foreground" />
                  </button>
                }
                triggerLabel={`Stop training ${running.name} to level ${running.level}`}
                tone="destructive"
                proceed_label="Stop training"
                proceed_loading_label="Stopping"
                isLoading={pending?.action === "stop"}
                keepOpenOnAccept
                onClose={() => {
                  leaving.forget();
                  setTriedStop(undefined);
                  // Read in the question, it is told nowhere else.
                  if (stopRefusal) training.clearRefusal();
                }}
                onAccept={(_event, { close }) => {
                  setTriedStop(runningKey);
                  void training.stop(running).then((isStopped) => {
                    if (isStopped) close();
                  });
                }}
              >
                <p className="text-scaled-14/20">
                  Stop training {running.name} to level {running.level}? It has{" "}
                  <Countdown targetDate={running.finishesAt} timeDiff={timeDiff} />{" "}
                  left. The level is not gained, and the ryo paid for it is not
                  refunded.
                </p>
                {stopRefusal && (
                  <p
                    role="alert"
                    className="text-destructive text-scaled-14/20 pt-2 font-semibold dark:text-red-400"
                  >
                    {stopRefusal}
                  </p>
                )}
              </Confirm>
            </div>
          ) : (
            <>
              <span aria-hidden className={cn(PLACE, FREE)} />
              <span className="text-muted-foreground text-scaled-13/16 min-w-0 flex-1 pl-[10px]">
                {status === "pending" ? "Loading your training" : "Nothing in training"}
              </span>
            </>
          )}
          <Popover>
            <PopoverTrigger
              aria-label="About the training queue"
              className="text-muted-foreground focus-visible:ring-ring hidden h-[44px] w-[44px] shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 pointer-coarse:grid"
            >
              <CircleHelp className="h-[19px] w-[19px]" aria-hidden />
            </PopoverTrigger>
            <PopoverContent
              collisionPadding={8}
              className="text-scaled-13/18 max-h-(--radix-popover-content-available-height) max-w-72 overflow-y-auto"
            >
              {HELP}
            </PopoverContent>
          </Popover>
        </div>
        <ul className="flex min-h-[calc(var(--place)+3px+16px*var(--font-scale,1))] shrink-0 gap-[clamp(8px,calc((100cqw-280px)/4),24px)] @min-[450px]:pointer-fine:gap-[10px] @min-[450px]:pointer-fine:[--place:48px]">
          {waiting.map((job) => (
            <li key={job.id} className="relative w-[var(--place)]">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-jutsu-queue={job.jutsuId}
                    aria-label={`${job.name}, level ${job.level}, done at ${job.doneAt}`}
                    aria-pressed={openId === job.jutsuId}
                    onClick={() => onOpen(job.jutsuId)}
                    className="group flex w-full cursor-pointer flex-col items-center outline-none"
                  >
                    <span
                      className={cn(
                        PLACE,
                        "bg-muted group-hover:ring-ring group-focus-visible:ring-ring relative overflow-hidden shadow-sm group-hover:ring-2 group-focus-visible:ring-3",
                        openId === job.jutsuId && "ring-ring ring-3",
                      )}
                    >
                      {job.image && (
                        <Image
                          src={job.image}
                          alt=""
                          width={96}
                          height={96}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <b className="text-scaled-12/15 absolute inset-x-0 bottom-0 bg-black/80 pt-px pb-[2px] text-center whitespace-nowrap text-white tabular-nums">
                        Lv {job.level}
                      </b>
                    </span>
                    <PlaceText>{job.doneAt}</PlaceText>
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {job.name}, level {job.level}. Remove it to get{" "}
                  {formatAmount(job.reservedRyo)} ryo back.
                </TooltipContent>
              </Tooltip>
              <button
                type="button"
                data-jutsu-queue-remove={job.id}
                aria-label={`Remove ${job.name}, level ${job.level}, from the queue, ${formatAmount(job.reservedRyo)} ryo back`}
                aria-disabled={isBusy}
                onClick={() => void remove(job)}
                className={cn(
                  CROSS,
                  "left-[calc(var(--place)-16px)] cursor-pointer aria-disabled:cursor-default aria-disabled:opacity-50",
                )}
              >
                <CrossFace className="bg-primary text-primary-foreground" />
              </button>
            </li>
          ))}
          {Array.from({ length: freePlaces }, (_, index) => (
            <li
              key={`free-${index}`}
              aria-hidden
              className="flex w-[var(--place)] flex-col items-center"
            >
              <span className={cn(PLACE, FREE)} />
              <PlaceText>free</PlaceText>
            </li>
          ))}
          {status === "ready" && (
            <li className="sr-only">
              {freePlaces === 1 ? "1 waiting place" : `${freePlaces} waiting places`}{" "}
              free
            </li>
          )}
        </ul>
      </div>
      {news && !stopRefusal && (
        <div className="mt-[10px]">
          <JutsuNews refusal={null} outcome={news} />
        </div>
      )}
    </section>
  );
}

/** Under a picture; the weekday of another day may reach into the gaps. */
function PlaceText({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-muted-foreground text-scaled-12/16 mt-[3px] whitespace-nowrap tabular-nums">
      {children}
    </span>
  );
}

function CrossFace({ className }: { className: string }) {
  return (
    <span
      className={cn(
        "border-card group-focus-visible:ring-ring grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full border-2 group-focus-visible:ring-3",
        className,
      )}
    >
      <X className="h-[13px] w-[13px]" aria-hidden />
    </span>
  );
}

const HELP =
  "Train a jutsu while another is in training to queue its next level. You pay when you queue it and get the ryo back if you remove it before it starts. Levels train one after another, also while you are offline.";

/** A picture or free place of the queue. */
const PLACE = "block h-[var(--place)] w-[var(--place)] shrink-0 rounded-[13px]";

const FREE = "border-muted-foreground/50 border border-dashed";

/**
 * Over the top right corner of a picture. On touch it reaches further: up, to the side and
 * down over the corner, though not over the middle of the picture.
 */
const CROSS =
  "group absolute top-[-10px] flex h-[26px] w-[26px] outline-none pointer-coarse:-mt-[4px] pointer-coarse:-ml-[6px] pointer-coarse:h-[44px] pointer-coarse:w-[44px] pointer-coarse:pt-[4px] pointer-coarse:pl-[6px]";
