"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import {
  onJutsuDragMove,
  useJutsuDrag,
  useJutsuDropChange,
} from "@/hooks/useJutsuDrag";
import type { JutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { DragFollower, FOLLOWER_FADE_MS, placeFollower } from "@/layout/DragFollower";
import Image from "@/layout/Image";

/** The dragged jutsu at the pointer, with what letting go here does or why it cannot. */
export function JutsuDragFollower({
  userJutsus,
  preview,
}: {
  userJutsus: UserJutsuWithRelations[] | undefined;
  preview: JutsuLoadoutControl["preview"];
}) {
  const jutsuId = useJutsuDrag((drag) => drag.jutsuId);
  const isTouch = useJutsuDrag((drag) => drag.isTouch);
  const change = useJutsuDropChange();
  const followerRef = useRef<HTMLDivElement>(null);
  const pointRef = useRef({ x: 0, y: 0 });
  // What the follower last showed, kept while it fades out.
  const [shown, setShown] = useState<Shown | null>(null);
  const row = jutsuId ? userJutsus?.find((entry) => entry.jutsuId === jutsuId) : null;
  const view = change ? preview(change) : undefined;
  const effect = view?.refusal?.reason ?? view?.label ?? null;
  const isRefused = !!view?.refusal;
  if (
    row &&
    (shown?.row !== row ||
      shown.effect !== effect ||
      shown.isRefused !== isRefused ||
      shown.isTouch !== isTouch)
  ) {
    setShown({ row, effect, isRefused, isTouch });
  }

  useLayoutEffect(() => {
    if (!jutsuId) return;
    return onJutsuDragMove((point) => {
      pointRef.current = point;
      placeFollower(followerRef.current, point, isTouch);
    });
  }, [jutsuId, isTouch]);

  // Again whenever the label changes its size.
  useLayoutEffect(() => {
    if (shown) placeFollower(followerRef.current, pointRef.current, shown.isTouch);
  }, [shown]);

  const isFading = !row && !!shown;
  useEffect(() => {
    if (!isFading) return;
    const timer = setTimeout(() => setShown(null), FOLLOWER_FADE_MS);
    return () => clearTimeout(timer);
  }, [isFading]);

  if (!shown) return null;
  const { jutsu } = shown.row;
  return (
    <DragFollower
      ref={followerRef}
      data-jutsu-drag={isFading ? "ending" : "active"}
      name={jutsu.name}
      effect={shown.effect}
      isRefused={shown.isRefused}
      isFading={isFading}
    >
      <Image
        src={jutsu.image}
        alt=""
        width={96}
        height={96}
        className="bg-card ml-[4px] h-[64px] w-[64px] -rotate-4 rounded-[12px] object-cover shadow-[0_10px_22px_rgb(0_0_0/0.45)] motion-reduce:rotate-0"
      />
    </DragFollower>
  );
}

/**
 * A frame around the place it stands in, for as long as that takes a jutsu out of the
 * loadout.
 */
export function JutsuListDrop() {
  const isOffered = useJutsuDrag((drag) => drag.from === "slot");
  const isOver = useJutsuDrag((drag) => drag.place === "list");
  if (!isOffered) return null;
  return (
    <div
      aria-hidden
      data-jutsu-list-drop={isOver ? "over" : ""}
      className={
        isOver
          ? "border-success bg-success/15 pointer-events-none absolute inset-0 z-30 rounded-[10px] border-[4px]"
          : "border-success/60 pointer-events-none absolute inset-0 z-30 rounded-[10px] border-[3px] border-dashed"
      }
    />
  );
}

type Shown = {
  row: UserJutsuWithRelations;
  effect: string | null;
  isRefused: boolean;
  isTouch: boolean;
};
