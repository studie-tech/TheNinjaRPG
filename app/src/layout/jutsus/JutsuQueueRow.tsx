"use client";

import { CircleHelp, X } from "lucide-react";
import type React from "react";
import { useRef } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFocusAfterLeaving } from "@/hooks/useFocusAfterLeaving";
import type { JutsuTraining, JutsuWaitingLevel } from "@/hooks/useJutsuTraining";
import { QUEUE_FAILED } from "@/hooks/useJutsuTrainingOffer";
import Image from "@/layout/Image";
import { JutsuTrainingRing } from "@/layout/jutsus/JutsuTrainingRing";
import { QueryError } from "@/layout/QueryError";
import { cn } from "@/libs/shadui";
import { formatAmount } from "@/utils/string";

/**
 * The training queue above the list: what trains now, the levels waiting behind it with the
 * time each is done, and the free places. A picture opens its jutsu; the small cross takes a
 * waiting level out.
 */
export function JutsuQueueRow({
  training,
  openId,
  onOpen,
  isBusy,
}: {
  training: JutsuTraining;
  openId: string | null;
  onOpen: (jutsuId: string) => void;
  /** The queue, the loadout or a jutsu is being changed. */
  isBusy: boolean;
}) {
  const { status, running, waiting, capacity, timeDiff } = training;
  const rowRef = useRef<HTMLElement>(null);
  const leaving = useFocusAfterLeaving(
    waiting.map(({ id }) => id),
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
      id="tutorial-jutsu-queue"
      aria-label="Training queue"
      aria-busy={status === "pending"}
      tabIndex={-1}
      className={cn(
        "bg-muted/50 border-input/60 flex shrink-0 flex-col gap-[16px] border-b px-[12px] py-[10px] outline-none @min-[600px]:pointer-fine:flex-row @min-[600px]:pointer-fine:items-center @min-[600px]:pointer-fine:gap-[10px]",
        // Narrow details lie over it.
        openId && "invisible @min-[600px]:visible",
      )}
    >
      <div className="flex min-h-[52px] min-w-0 flex-1 items-center gap-[6px]">
        {status === "failed" ? (
          <QueryError
            message={QUEUE_FAILED}
            className="text-scaled-13/16 flex flex-1 items-center gap-[8px]"
            retryVariant="outline"
            onRetry={training.retry}
            isRetrying={training.isRetrying}
          />
        ) : running ? (
          <button
            type="button"
            data-jutsu-queue={running.jutsuId}
            aria-label={`${running.name}, in training to level ${running.level}, done at ${running.doneAt}`}
            aria-pressed={openId === running.jutsuId}
            onClick={() => onOpen(running.jutsuId)}
            className="focus-visible:ring-ring flex min-w-0 flex-1 cursor-pointer items-center gap-[10px] rounded-[10px] text-left outline-none focus-visible:ring-2"
          >
            <JutsuTrainingRing
              key={`${running.jutsuId}-${running.finishesAt.getTime()}`}
              {...running}
              timeDiff={timeDiff}
              className={cn(
                "h-[52px] w-[52px]",
                openId === running.jutsuId && "ring-ring ring-3",
              )}
            />
            <span className="min-w-0 flex-1">
              <b className="text-scaled-14/18 line-clamp-2 break-words">
                {running.name}
              </b>
              <span className="text-muted-foreground text-scaled-13/16 block tabular-nums">
                Level {running.level} at {running.doneAt}
              </span>
            </span>
          </button>
        ) : (
          <>
            <span
              aria-hidden
              className="border-muted-foreground/50 h-[52px] w-[52px] shrink-0 rounded-full border border-dashed"
            />
            <span className="text-muted-foreground text-scaled-13/16 min-w-0 flex-1 pl-[4px]">
              {status === "pending" ? "Loading your training" : "Nothing in training"}
            </span>
          </>
        )}
        <QueueHelp />
      </div>
      {/* On touch the crosses reach into the gaps, never over the next picture: 68px from
          one to the next, so five fit the 316px of a 360px phone. */}
      <ul className="flex min-h-[calc(46px+16px*var(--font-scale,1))] shrink-0 gap-[12px] pointer-coarse:gap-[24px]">
        {waiting.map((job) => (
          <li key={job.id} className="relative w-[44px]">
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
                      "bg-muted group-hover:ring-ring group-focus-visible:ring-ring overflow-hidden shadow-sm group-hover:ring-2 group-focus-visible:ring-3",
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
                  </span>
                  <PlaceText>{job.doneAt}</PlaceText>
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {job.name}, level {job.level}
              </TooltipContent>
            </Tooltip>
            <button
              type="button"
              data-jutsu-queue-remove={job.id}
              aria-label={`Remove ${job.name}, level ${job.level}, from the queue, ${formatAmount(job.reservedRyo)} ryo back`}
              aria-disabled={isBusy}
              onClick={() => void remove(job)}
              className="group absolute -top-[8px] -right-[8px] flex h-[24px] w-[24px] cursor-pointer items-start justify-end outline-none aria-disabled:cursor-default aria-disabled:opacity-50 pointer-coarse:-top-[14px] pointer-coarse:-right-[24px] pointer-coarse:h-[44px] pointer-coarse:w-[44px] pointer-coarse:pt-[6px] pointer-coarse:pr-[16px]"
            >
              <span className="bg-foreground text-background group-focus-visible:ring-ring grid h-[20px] w-[20px] place-items-center rounded-full group-focus-visible:ring-3">
                <X className="h-[13px] w-[13px]" aria-hidden />
              </span>
            </button>
          </li>
        ))}
        {Array.from({ length: freePlaces }, (_, index) => (
          <li
            key={`free-${index}`}
            aria-hidden
            className="flex w-[44px] flex-col items-center"
          >
            <span
              className={cn(PLACE, "border-muted-foreground/50 border border-dashed")}
            />
            <PlaceText>free</PlaceText>
          </li>
        ))}
        {status === "ready" && (
          <li className="sr-only">
            {freePlaces === 1 ? "1 waiting place" : `${freePlaces} waiting places`} free
          </li>
        )}
      </ul>
    </section>
  );
}

/** Under a picture; the weekday of another day may reach into the gaps. */
function PlaceText({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-muted-foreground text-scaled-11/16 mt-[2px] whitespace-nowrap tabular-nums">
      {children}
    </span>
  );
}

function QueueHelp() {
  return (
    <Popover>
      <PopoverTrigger
        aria-label="About the training queue"
        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-[28px] w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
      >
        <CircleHelp className="h-[17px] w-[17px]" aria-hidden />
      </PopoverTrigger>
      <PopoverContent className="text-scaled-13/18 max-w-72" collisionPadding={8}>
        Train a jutsu while another is in training to queue its next level. Its ryo is
        paid when queued and refunded if you remove it before it starts. Queued levels
        start one after another, also while you are offline; a level that became cheaper
        by then refunds the difference.
      </PopoverContent>
    </Popover>
  );
}

/** A picture or free place of the queue. */
const PLACE = "block h-[44px] w-[44px] rounded-[9px]";
