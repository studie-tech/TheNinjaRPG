"use client";

import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import Countdown from "@/layout/Countdown";
import Image from "@/layout/Image";
import { JutsuTrainingRing } from "@/layout/jutsus/JutsuTrainingRing";
import { cn } from "@/libs/shadui";
import { formatMinutes } from "@/utils/time";

/**
 * What is in training, in small: the pictures of the first three, the time left and how
 * many wait. It opens the list with the whole queue; without any training there is none.
 */
export function JutsuTrainingChip({
  id,
  training: { running, waiting, timeDiff },
  hasWords,
  onOpen,
}: {
  /** What a lesson points at while the queue itself is not shown. */
  id: string | undefined;
  training: Pick<JutsuTraining, "running" | "waiting" | "timeDiff">;
  /** False where only the pictures fit. */
  hasWords: boolean;
  onOpen: () => void;
}) {
  if (!running && waiting.length === 0) return null;
  const name = [
    running && `${running.name} to level ${running.level}, done at ${running.doneAt}`,
    waiting.length > 0 && `${waiting.length} waiting`,
  ];
  return (
    <button
      id={id}
      type="button"
      aria-label={`In training: ${name.filter(Boolean).join(", ")}`}
      onClick={onOpen}
      className="flex h-[44px] shrink-0 cursor-pointer items-center gap-[6px] rounded-[10px] px-[3px] text-left outline-none focus-visible:ring-2 focus-visible:ring-current"
    >
      <span className="flex shrink-0">
        {running && (
          <JutsuTrainingRing
            key={`${running.jutsuId}-${running.finishesAt.getTime()}`}
            {...running}
            timeDiff={timeDiff}
            className="z-10 h-[32px] w-[32px] p-[3px]"
          />
        )}
        {waiting.slice(0, running ? 2 : 3).map((job, index) => (
          <span
            key={job.id}
            className={cn(
              "bg-muted my-[3px] block h-[26px] w-[26px] shrink-0 overflow-hidden rounded-full shadow-sm",
              (running || index > 0) && "-ml-[12px]",
              // They leave the title row of a phone to the loadout's name: a 390px one has
              // room for two pictures beside title and loadout, a 360px one for the first.
              (running || index > 0) && "max-[379px]:hidden",
              index === (running ? 1 : 2) && "max-[429px]:hidden",
            )}
          >
            {job.image && (
              <Image
                src={job.image}
                alt=""
                width={96}
                height={96}
                className="h-full w-full object-contain"
              />
            )}
          </span>
        ))}
      </span>
      {hasWords && (
        <span className="text-scaled-12/14 flex flex-col whitespace-nowrap tabular-nums">
          {running && (
            <b>
              <Countdown
                targetDate={running.finishesAt}
                timeDiff={timeDiff}
                format={(msLeft) => `${formatMinutes(msLeft)} left`}
              />
            </b>
          )}
          {waiting.length > 0 && (
            <span className="opacity-75">{waiting.length} waiting</span>
          )}
        </span>
      )}
    </button>
  );
}
