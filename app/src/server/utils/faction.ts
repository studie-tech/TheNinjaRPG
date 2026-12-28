import { sql } from "drizzle-orm";
import {
  FACTION_MIN_MEMBERS_FOR_STRONGHOLD,
  STRONGHOLD_MEMBER_GRACE_HOURS,
} from "@/drizzle/constants";
import { clan, userData, village } from "@/drizzle/schema";
import { updateVillageForSyncStrongholdMembership } from "@/queries/village";
import type { DrizzleClient } from "@/server/db";
import { isTransactionClient } from "@/server/utils/battleAdmission";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";

/** Stamp departures immediately, reset on recovery, and downgrade after an uninterrupted grace period. */
export const syncStrongholdMembership = async (
  client: DrizzleClient,
  villageId?: string,
) => {
  const count = sql`(SELECT COUNT(*) FROM ${userData} INNER JOIN ${clan} ON ${clan.id} = ${userData.clanId} WHERE ${clan.villageId} = ${village.id} AND ${userData.isAi} = 0)`;
  const expired = sql`${count} < ${FACTION_MIN_MEMBERS_FOR_STRONGHOLD} AND ${village.belowMemberMinimumSince} <= NOW(3) - INTERVAL ${STRONGHOLD_MEMBER_GRACE_HOURS} HOUR`;
  const sync = () =>
    updateVillageForSyncStrongholdMembership(client, expired, count, villageId);
  // A deadlock rolls back the entire transaction, so its caller must retry all writes.
  if (isTransactionClient(client)) await sync();
  else await retryOnDeadlock(sync);
};
