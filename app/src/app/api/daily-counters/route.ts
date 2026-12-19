import { lockWithDailyTimer, runClaimedCron } from "@/libs/gamesettings";
import { captureStock, pruneFlows } from "@/queries/economy";
import {
  dailyCountersPendingWhere,
  updateUserDataForDailyCounters,
} from "@/queries/profile";
import { drizzleDB } from "@/server/db";
import { updateUserDataCandidates } from "@/server/utils/cleaner";
import { authenticateCronRequest } from "@/server/utils/cron";
import { DAY_S, getUtcDayKey, periodStart, secondsFromNow } from "@/utils/time";

const ENDPOINT_NAME = "daily-counters";

/** Reset daily activity counters and grant the daily prestige increment under the cron timer. */
export async function GET(request: Request) {
  const authError = authenticateCronRequest(request);
  if (authError) return authError;

  // Check timer
  const timerCheck = await lockWithDailyTimer(drizzleDB, ENDPOINT_NAME);

  return runClaimedCron(timerCheck, "/api/daily-counters", async () => {
    // Players are reset in primary-key batches, each guarded by its own reset day, so a
    // retry after a partial failure finishes the rest without a second prestige grant.
    const dayStart = periodStart("daily", new Date());
    const results = await Promise.allSettled([
      captureStock(drizzleDB, getUtcDayKey(dayStart)),
      pruneFlows(drizzleDB, getUtcDayKey(secondsFromNow(-30 * DAY_S))),
      updateUserDataCandidates(
        drizzleDB,
        dailyCountersPendingWhere(dayStart),
        (batch) => updateUserDataForDailyCounters(drizzleDB, dayStart, batch),
      ),
    ]);
    // Finish the guarded resets even if reporting fails, then release the daily claim for retry.
    for (const result of results) if (result.status === "rejected") throw result.reason;

    return Response.json(`OK`);
  });
}
