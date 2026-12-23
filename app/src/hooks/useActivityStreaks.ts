import { api } from "@/app/_trpc/client";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { nextUtcDayAt } from "@/utils/time";

/**
 * Share the streak cache and refresh at 00:00 UTC, the only time claim eligibility,
 * continuity and elapsed streak days change.
 */
export const useActivityStreaks = (enabled = true, timeDiff = 0) => {
  const query = api.activityStreak.getUserStreaks.useQuery(undefined, {
    enabled,
    staleTime: 300_000,
  });
  useRefreshAt(
    [nextUtcDayAt(new Date(Date.now() - timeDiff))],
    () => {
      void query.refetch({ cancelRefetch: false });
    },
    timeDiff,
    enabled,
  );
  return query;
};
