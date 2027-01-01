import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import type { UserData } from "@/drizzle/schema";

/** Recheck gathering eligibility on confirmed profile changes, including recovery reads. */
export const useFieldSiteEligibility = (
  user: Pick<UserData, "level" | "rank" | "villageId"> | undefined,
) => {
  const utils = api.useUtils();
  const previous = useRef(user);
  useEffect(() => {
    const before = previous.current;
    previous.current = user;
    if (
      user &&
      before &&
      (user.level !== before.level ||
        user.rank !== before.rank ||
        user.villageId !== before.villageId)
    )
      void resetFieldSites(utils);
  }, [user, utils]);
};

/**
 * Contracts and harvests can remove deposits or open previously empty sectors.
 * Discard unfinished reads too. Only an observed map will fetch immediately.
 */
export const resetFieldSites = (utils: ReturnType<typeof api.useUtils>) =>
  utils.gathering.sources.reset();
