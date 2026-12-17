import { and, asc, eq, inArray, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { QUICK_PVP_SETTING, VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  gameSetting,
  quickPvpQueue,
  userData,
  villageAlliance,
} from "@/drizzle/schema";
import { actionReadinessSqlSet } from "@/queries/actionReadiness";
import {
  withoutCaravanEscort,
  withoutDungeonReservation,
} from "@/queries/activityReservation";
import type { DrizzleClient } from "@/server/db";
import type { ActionReadinessWrite } from "@/server/utils/actionReadiness";

const queue = quickPvpQueue;
const live = and(eq(queue.hasClaimed, true), eq(userData.status, "QUEUED"));
const fresh = sql`${queue.createdAt} >= CURRENT_TIMESTAMP(3) - INTERVAL 1 DAY`;
const enabled = and(eq(gameSetting.id, QUICK_PVP_SETTING), eq(gameSetting.value, 1));

/** Read the character's queue/battle status and shared daily PvP Silver counters. */
export const quickPlayer = (client: DrizzleClient, userId: string) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: { status: true, battleId: true, pvpSilverDay: true, dailyPvpSilver: true },
  });

/** Return the caller's claim even after expiry, so it can still be released. */
export const quickEntries = (client: DrizzleClient, userId: string) =>
  client
    .select({
      id: queue.id,
      createdAt: queue.createdAt,
      expired: sql<number>`NOT (${fresh})`.mapWith(Number),
    })
    .from(queue)
    .innerJoin(userData, eq(userData.userId, queue.userId))
    .where(and(live, eq(queue.userId, userId)))
    .limit(1);

const seeker = alias(userData, "quickSeeker");

const effectiveVillage = (
  column: typeof userData.villageId | typeof seeker.villageId,
) => sql`COALESCE(NULLIF(${column}, ''), ${VILLAGE_SYNDICATE_ID})`;

const opponentVillage = effectiveVillage(userData.villageId);
const seekerVillage = effectiveVillage(seeker.villageId);

/**
 * Quick PvP settles under open-world rules, where a village member who defeats someone
 * from their own or an allied village pays FRIENDLY_PRESTIGE_COST. Pair only opposing
 * villages (normalizing missing villages to Syndicate, as in battle initiation), unless
 * both fighters are outlaws, who earn notoriety instead.
 */
const eligiblePair = (client: DrizzleClient) =>
  or(
    and(eq(userData.isOutlaw, true), eq(seeker.isOutlaw, true)),
    and(
      ne(opponentVillage, seekerVillage),
      notExists(
        client
          .select({ one: sql`1` })
          .from(villageAlliance)
          .where(
            and(
              eq(villageAlliance.status, "ALLY"),
              or(
                and(
                  eq(villageAlliance.villageIdA, seekerVillage),
                  eq(villageAlliance.villageIdB, opponentVillage),
                ),
                and(
                  eq(villageAlliance.villageIdA, opponentVillage),
                  eq(villageAlliance.villageIdB, seekerVillage),
                ),
              ),
            ),
          ),
      ),
    ),
  );

/** Find the oldest unexpired claimed, unbanned opponent who is not a village-mate or ally. */
export const oldestQuickOpponent = (client: DrizzleClient, userId: string) =>
  client
    .select({ id: queue.id, userId: queue.userId, createdAt: queue.createdAt })
    .from(queue)
    .innerJoin(userData, eq(userData.userId, queue.userId))
    .innerJoin(seeker, eq(seeker.userId, userId))
    .where(
      and(
        live,
        fresh,
        ne(queue.userId, userId),
        eq(userData.isBanned, false),
        eligiblePair(client),
      ),
    )
    .orderBy(asc(queue.createdAt), asc(queue.id))
    .limit(1);

/** Count unexpired claimed entries whose characters still have QUEUED status. */
export const quickPopulation = (client: DrizzleClient) =>
  client.$count(
    queue,
    and(
      eq(queue.hasClaimed, true),
      fresh,
      sql`EXISTS (SELECT 1 FROM ${userData} WHERE ${userData.userId}=${queue.userId} AND ${userData.status}='QUEUED')`,
    ),
  );

/** Create an unpublished entry; claimQuickEntry must acquire its character's queue status. */
export const provisionQuickEntry = (
  client: DrizzleClient,
  userId: string,
  id: string,
) => client.insert(queue).values({ userId, id });

/** The status claim publishes this entry and retires stale claims left by interrupted cleanup. */
export const claimQuickEntry = (
  client: DrizzleClient,
  userId: string,
  id: string,
  readiness: ActionReadinessWrite,
) =>
  client.execute(sql`UPDATE ${userData}
 INNER JOIN ${queue} ON ${queue.userId} = ${userData.userId}
 INNER JOIN ${gameSetting} ON ${enabled}
 LEFT JOIN ${queue} stale ON stale.userId = ${userData.userId} AND stale.hasClaimed = true
 SET ${actionReadinessSqlSet(readiness)} ${userData.status} = 'QUEUED', ${queue.hasClaimed} = true, stale.hasClaimed=false
 WHERE ${userData.userId} = ${userId} AND ${readiness.where ?? eq(userData.status, "AWAKE")}
 AND ${userData.isBanned}=false AND ${withoutCaravanEscort()} AND ${withoutDungeonReservation()}
 AND ${queue.id} = ${id} AND ${queue.hasClaimed} = false`);

/** Delete specific entries, optionally limiting admission/exit cleanup to unclaimed rows. */
export const deleteQuickEntries = (
  client: DrizzleClient,
  ids: string[],
  provisional = false,
) =>
  client
    .delete(queue)
    .where(
      and(
        inArray(queue.id, ids),
        provisional ? eq(queue.hasClaimed, false) : undefined,
      ),
    );

/** Remove all provisional and claimed queue rows during account deletion. */
export const deleteQuickQueueForUser = (client: DrizzleClient, userId: string) =>
  client.delete(queue).where(eq(queue.userId, userId));

/** Wake the character only while this exact claimed entry still owns its QUEUED status. */
export const releaseQuickEntry = (client: DrizzleClient, userId: string, id: string) =>
  client.execute(sql`UPDATE ${userData} INNER JOIN ${queue} ON ${queue.userId} = ${userData.userId}
 SET ${userData.status} = 'AWAKE', ${queue.hasClaimed} = false
 WHERE ${userData.userId} = ${userId} AND ${queue.id} = ${id} AND ${live}`);

/**
 * Serialize admission and shutdown through one setting key. Shutdown wakes queued
 * claim owners and retires claims atomically so a battle rollback cannot requeue them.
 */
export const setQuickEnabled = (client: DrizzleClient, isEnabled: boolean) =>
  isEnabled
    ? client
        .insert(gameSetting)
        .values({
          id: QUICK_PVP_SETTING,
          name: QUICK_PVP_SETTING,
          value: 1,
          time: new Date(),
        })
        .onDuplicateKeyUpdate({ set: { value: 1, time: new Date() } })
    : client.execute(sql`UPDATE ${gameSetting}
 LEFT JOIN ${queue} ON ${queue.hasClaimed} = true
 LEFT JOIN ${userData} ON ${userData.userId} = ${queue.userId} AND ${userData.status} = 'QUEUED'
 SET ${gameSetting.value} = 0, ${gameSetting.time} = CURRENT_TIMESTAMP(3),
 ${queue.hasClaimed} = false, ${userData.status} = 'AWAKE'
 WHERE ${gameSetting.id} = ${QUICK_PVP_SETTING}`);

/** Remove day-old entries and claimed rows without a character still queued or in battle. */
export const cleanQuickQueue = (client: DrizzleClient) =>
  client.execute(sql`DELETE q FROM ${queue} q LEFT JOIN ${userData} u ON u.userId = q.userId
 WHERE q.createdAt < CURRENT_TIMESTAMP(3) - INTERVAL 1 DAY
 OR (q.hasClaimed = true AND (u.userId IS NULL OR u.status NOT IN ('QUEUED','BATTLE')))`);
