import { lockWithHourlyTimer, runClaimedCron } from "@/libs/gamesettings";
import { drizzleDB } from "@/server/db";
import { authenticateCronRequest } from "@/server/utils/cron";
import { archiveSecret } from "@/server/utils/pvpArchive/snapshot";
import { privateStorage } from "@/server/utils/pvpArchive/storage";
import { archivePvp } from "@/server/utils/pvpArchive/worker";

export const maxDuration = 300;
export async function GET(request: Request) {
  const authError = authenticateCronRequest(request);
  if (authError) return authError;
  const secret = archiveSecret();
  if (!secret) return Response.json({ skipped: true });
  const timer = await lockWithHourlyTimer(drizzleDB, "pvp-archive");
  return runClaimedCron(timer, "/api/pvp-archive", async () =>
    Response.json(await archivePvp(drizzleDB, secret, privateStorage())),
  );
}
