import { findUserReportWithUsers } from "@/queries/reports";
import type { DrizzleClient } from "@/server/db";
import { isAutomatedReport } from "@/utils/permissions";

/**
 * Load a report or return null; hide both reporter identity fields from its subject.
 * Callers remain responsible for authorizing report access.
 */
export const fetchUserReport = async (
  client: DrizzleClient,
  userReportId: string,
  fetcherUserId: string,
) => {
  const entry = await findUserReportWithUsers(client, userReportId);
  if (!entry) return null;
  const isAutomated = isAutomatedReport(entry);
  if (fetcherUserId === entry.reportedUserId) {
    entry.reporterUser = null;
    entry.reporterUserId = null;
  }
  return { ...entry, isAutomated };
};
