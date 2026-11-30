import { lockWithWeeklyTimer, runClaimedCron } from "@/libs/gamesettings";
import { drizzleDB } from "@/server/db";
import { authenticateCronRequest } from "@/server/utils/cron";
import { settleSilentBladeVillageWeek } from "@/server/utils/silentBladeVillagePrize";
import { addDays, getUtcWeekKey } from "@/utils/time";

const ENDPOINT_NAME = "weekly-silent-blade";

/** Pay the Silent Blade village prize for the week that just ended. */
export async function GET(request: Request) {
  const authError = authenticateCronRequest(request);
  if (authError) return authError;

  const timerCheck = await lockWithWeeklyTimer(drizzleDB, ENDPOINT_NAME);

  return runClaimedCron(timerCheck, "/api/weekly-silent-blade", async () => {
    const lastWeek = getUtcWeekKey(addDays(new Date(), -7));
    const settled = await settleSilentBladeVillageWeek(drizzleDB, lastWeek);
    return Response.json(
      `OK - ${settled.week}: ${settled.winners.map((winner) => winner.name).join(", ") || "no winner"}, ${settled.members} members paid`,
    );
  });
}
