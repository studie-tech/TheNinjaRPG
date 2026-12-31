import { useState } from "react";
import type { OpenedJutsu } from "@/hooks/useOpenedJutsu";

/**
 * The way from the opened jutsu to the ones beside it, round and round: through the loadout
 * when it was opened from a slot, else through the list as it is shown.
 */
export const useJutsuSteps = ({
  opened: { openId, from, step },
  listedIds,
  slotIds,
  hasMore,
  readMore,
}: {
  opened: Pick<OpenedJutsu, "openId" | "from" | "step">;
  listedIds: string[];
  slotIds: string[];
  /** The list goes on after what is loaded of it. */
  hasMore: boolean;
  /** Undefined while there is nothing to read, or it is being read. */
  readMore: (() => void) | undefined;
}) => {
  const isInSlots = from === "slot";
  const ids = isInSlots ? slotIds : listedIds;
  // One that leaves them while it is open, as by equipping it, keeps its place among them.
  const [last, setLast] = useState<string[]>([]);
  const isThere = !!openId && ids.includes(openId);
  const known = isThere ? ids : openId ? last : [];
  if (known !== last && known.join() !== last.join()) setLast(known);

  const index = openId ? known.indexOf(openId) : -1;
  const count = index < 0 ? 0 : known.length;
  const isOpenEnded = !isInSlots && hasMore;
  return {
    /** From one; 0 for a jutsu that stands in none of them. */
    place: index + 1,
    count,
    isOpenEnded,
    go: (by: 1 | -1) => {
      if (count < 2) return;
      const next = index + by;
      if (isOpenEnded && next >= count - READ_AHEAD) readMore?.();
      // The end is not known yet, so it does not lead back to the start.
      if (isOpenEnded && next === count) return;
      const jutsuId = known[(next + count) % count];
      if (jutsuId) step(jutsuId);
    },
  };
};

export type JutsuSteps = ReturnType<typeof useJutsuSteps>;

/** How many loaded jutsu before the end more of them are read. */
const READ_AHEAD = 5;
