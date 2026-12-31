"use client";

import type React from "react";
import { useState } from "react";
import Image from "@/layout/Image";
import { cn } from "@/libs/shadui";

/**
 * A picture in a border that closes until the training is done. The browser moves the border
 * by itself; without animations it stands at the share reached when it appeared. Mount it
 * with the finish time in its key.
 */
export function JutsuTrainingRing({
  image,
  startedAt,
  finishesAt,
  timeDiff,
  isRound = false,
  className,
}: {
  image: string;
  startedAt: Date;
  finishesAt: Date;
  /** Server clock offset, as passed to Countdown. */
  timeDiff: number;
  /** A circle instead of a square with rounded corners. */
  isRound?: boolean;
  className?: string;
}) {
  const [shownAt] = useState(() => Date.now() - timeDiff);
  const duration = Math.max(1, finishesAt.getTime() - startedAt.getTime());
  const elapsed = Math.max(0, shownAt - startedAt.getTime());
  const style: React.CSSProperties = {
    animationDuration: `${duration}ms`,
    animationDelay: `${-elapsed}ms`,
    // Seen where nothing animates: some layouts remove every animation on request.
    strokeDashoffset: 1 - Math.min(1, elapsed / duration),
  };
  const outline = isRound ? CIRCLE : SQUARE;
  return (
    <span
      className={cn(
        "relative block shrink-0 p-[4px]",
        isRound ? "rounded-full" : "rounded-[13px]",
        className,
      )}
    >
      <Image
        src={image}
        alt=""
        width={96}
        height={96}
        draggable={false}
        className={cn(
          "h-full w-full object-cover",
          isRound ? "rounded-full" : "rounded-[9px]",
        )}
      />
      <svg
        viewBox="0 0 56 56"
        className="absolute inset-0 h-full w-full fill-none stroke-[4]"
        aria-hidden
      >
        <path d={outline} className="stroke-amber-500 opacity-30" />
        <path
          d={outline}
          pathLength={1}
          strokeDasharray={1}
          style={style}
          className="stroke-amber-500 [animation-fill-mode:both] [animation-name:jutsu-training-ring] [animation-timing-function:linear] motion-reduce:[animation-name:none]"
        />
      </svg>
    </span>
  );
}

/** Both start at the middle of the top edge and go round with the clock. */
const SQUARE =
  "M28 2H43A11 11 0 0 1 54 13V43A11 11 0 0 1 43 54H13A11 11 0 0 1 2 43V13A11 11 0 0 1 13 2Z";
const CIRCLE = "M28 2A26 26 0 0 1 28 54A26 26 0 0 1 28 2Z";
