import { lockWithWeeklyTimer, runClaimedCron } from "@/libs/gamesettings";
import { drizzleDB } from "@/server/db";
import { authenticateCronRequest } from "@/server/utils/cron";
import { areSilentBladeClaimsEnabled } from "@/server/utils/silentBladeClaims";
import { settleSilentBladeVillageWeek } from "@/server/utils/silentBladeVillagePrize";
import { getUtcWeekKey, periodStart, WEEK_S } from "@/utils/time";

const ENDPOINT_NAME = "weekly-silent-blade";

/** Pay the Silent Blade village prize for the week that just ended. */
export async function GET(request: Request) {
  const authError = authenticateCronRequest(request);
  if (authError) return authError;

  const timerCheck = await lockWithWeeklyTimer(drizzleDB, ENDPOINT_NAME);

  return runClaimedCron(timerCheck, "/api/weekly-silent-blade", async () => {
    // While claims are paused nothing new was verified, so there is no prize to pay.
    if (!areSilentBladeClaimsEnabled())
      return Response.json("OK - Silent Blade rewards are paused");
    const lastWeek = getUtcWeekKey(
      new Date(periodStart("weekly", new Date()).getTime() - WEEK_S * 1000),
    );
    const settled = await settleSilentBladeVillageWeek(drizzleDB, lastWeek);
    return Response.json(
      `OK - ${settled.week}: ${settled.winners.map((winner) => winner.name).join(", ") || "no winner"}, ${settled.members} members paid`,
    );
  });
}
