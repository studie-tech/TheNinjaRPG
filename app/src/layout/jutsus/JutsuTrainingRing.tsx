"use client";

import type React from "react";
import { useState } from "react";
import Image from "@/layout/Image";
import { cn } from "@/libs/shadui";

/**
 * A round picture in a ring that closes until the training is done. The browser moves the
 * ring by itself; without animations it stands at the share reached when it appeared.
 * Mount it with the finish time in its key.
 */
export function JutsuTrainingRing({
  image,
  startedAt,
  finishesAt,
  timeDiff,
  className,
}: {
  image: string;
  startedAt: Date;
  finishesAt: Date;
  /** Server clock offset, as passed to Countdown. */
  timeDiff: number;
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
  return (
    <span className={cn("relative block shrink-0 rounded-full p-[4px]", className)}>
      <Image
        src={image}
        alt=""
        width={96}
        height={96}
        draggable={false}
        className="h-full w-full rounded-full object-contain"
      />
      <svg
        viewBox="0 0 100 100"
        className="absolute inset-0 h-full w-full -rotate-90 fill-none stroke-[8]"
        aria-hidden
      >
        <circle cx="50" cy="50" r="46" className="stroke-current opacity-25" />
        <circle
          cx="50"
          cy="50"
          r="46"
          pathLength={1}
          strokeDasharray={1}
          style={style}
          className="stroke-amber-500 [animation-fill-mode:both] [animation-name:jutsu-training-ring] [animation-timing-function:linear] motion-reduce:[animation-name:none]"
        />
      </svg>
    </span>
  );
}
