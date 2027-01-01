import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";

/** Recheck level bounds on the confirmed profile, including grants recovered by a read. */
export const useFieldSiteLevel = (level: number | undefined) => {
  const utils = api.useUtils();
  const previous = useRef(level);
  useEffect(() => {
    const before = previous.current;
    previous.current = level;
    if (level !== undefined && before !== undefined && level !== before)
      void resetFieldSites(utils);
  }, [level, utils]);
};

/**
 * Contracts and harvests can remove deposits or open previously empty sectors.
 * Discard unfinished reads too. Only an observed map will fetch immediately.
 */
export const resetFieldSites = (utils: ReturnType<typeof api.useUtils>) =>
  utils.gathering.sources.reset();
