/**
 * Database access for Silent Blade; authorization and replay stay in callers.
 */
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  silentBladeClaimReceipt,
  silentBladeProgress,
  silentBladeVillageWeek,
  userData,
  village,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Build the caller's marks, Shadow Den levels, contract records and active run. */
export const findSilentBladeProgress = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.silentBladeProgress.findFirst({
    where: eq(silentBladeProgress.userId, ctx.userId),
  });

/**
 * Build the condition that the caller's run `nonce` is still their active one, for a
 * guarded write on their profile row.
 */
export const silentBladeRunIsActive = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
  nonce: string,
) =>
  exists(
    client
      .select({ userId: silentBladeProgress.userId })
      .from(silentBladeProgress)
      .where(
        and(
          eq(silentBladeProgress.userId, ctx.userId),
          eq(silentBladeProgress.activeRun, nonce),
        ),
      ),
  );

/** Build the claimant's level and village, which the daily report pays by. */
export const findSilentBladeClaimant = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userData.findFirst({
    columns: { level: true, villageId: true },
    where: eq(userData.userId, ctx.userId),
  });

/**
 * Build the start of a run: the nonce becomes the caller's only claimable run, creating
 * the progress row on a first run.
 */
export const upsertSilentBladeProgressForStartRun = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  nonce: string,
) =>
  client
    .insert(silentBladeProgress)
    .values({ userId: ctx.userId, training: {}, contracts: {}, activeRun: nonce })
    .onDuplicateKeyUpdate({ set: { activeRun: nonce } });

/**
 * Build the payout of a verified claim: marks and elusive targets added in SQL, the
 * contract records the caller computed from its snapshot, and the run retired. It applies
 * only while the run is still the caller's active one, so each run pays out once.
 */
export const updateSilentBladeProgressForClaimRun = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  claim: {
    nonce: string;
    marks: number;
    elusiveTargets: number;
    contracts: (typeof silentBladeProgress.$inferSelect)["contracts"];
  },
) =>
  client
    .update(silentBladeProgress)
    .set({
      marks: sql`${silentBladeProgress.marks} + ${claim.marks}`,
      elusiveTally: sql`${silentBladeProgress.elusiveTally} + ${claim.elusiveTargets}`,
      contracts: claim.contracts,
      activeRun: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(silentBladeProgress.userId, ctx.userId),
        eq(silentBladeProgress.activeRun, claim.nonce),
      ),
    );

/** Build a Shadow Den purchase: marks spent, guarded on the balance covering it. */
export const updateSilentBladeProgressForTrain = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  purchase: {
    cost: number;
    training: (typeof silentBladeProgress.$inferSelect)["training"];
  },
) =>
  client
    .update(silentBladeProgress)
    .set({
      marks: sql`${silentBladeProgress.marks} - ${purchase.cost}`,
      training: purchase.training,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(silentBladeProgress.userId, ctx.userId),
        sql`${silentBladeProgress.marks} >= ${purchase.cost}`,
      ),
    );

/**
 * Build the daily Shadow Den report payout, guarded on the last payout falling before
 * `dayStart`, so it pays at most once per UTC day.
 */
export const updateUserDataForSilentBladeDuty = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  duty: { ryo: number; prestige: number; paidAt: Date; dayStart: Date },
) =>
  client
    .update(userData)
    .set({
      money: sql`${userData.money} + ${duty.ryo}`,
      villagePrestige: sql`${userData.villagePrestige} + ${duty.prestige}`,
      silentBladeDutyAt: duty.paidAt,
    })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        or(
          isNull(userData.silentBladeDutyAt),
          lt(userData.silentBladeDutyAt, duty.dayStart),
        ),
      ),
    );

/**
 * Build the start of the week's elusive contract, guarded on the caller's last one falling
 * before `weekStart`, so each player gets one attempt a week.
 */
export const updateUserDataForSilentBladeElusive = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  attempt: { at: Date; weekStart: Date },
) =>
  client
    .update(userData)
    .set({ silentBladeElusiveAt: attempt.at })
    .where(
      and(
        eq(userData.userId, ctx.userId),
        or(
          isNull(userData.silentBladeElusiveAt),
          lt(userData.silentBladeElusiveAt, attempt.weekStart),
        ),
      ),
    );

/**
 * Build the elusive bounty payout. The caller pays it only after retiring the elusive
 * run, which can start once a week, so it needs no guard of its own.
 */
export const updateUserDataForSilentBladeBounty = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
  bounty: { ryo: number; prestige: number },
) =>
  client
    .update(userData)
    .set({
      money: sql`${userData.money} + ${bounty.ryo}`,
      villagePrestige: sql`${userData.villagePrestige} + ${bounty.prestige}`,
    })
    .where(eq(userData.userId, ctx.userId));

/** Build the receipt lookup that answers a repeated claim without replaying it. */
export const findSilentBladeClaimReceipt = (
  client: Pick<DrizzleClient, "query">,
  claimKey: string,
) =>
  client.query.silentBladeClaimReceipt.findFirst({
    where: eq(silentBladeClaimReceipt.claimKey, claimKey),
  });

/** Build the claim receipt that answers a claim retried after its response was lost. */
export const insertSilentBladeClaimReceipt = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  claim: {
    claimKey: string;
    villageId: string | null;
    contract: string;
    won: boolean;
    stars: number;
    ticks: number;
    takedowns: number;
    alarms: number;
    marks: number;
  },
) =>
  client.insert(silentBladeClaimReceipt).values({
    id: nanoid(),
    claimKey: claim.claimKey,
    userId: ctx.userId,
    villageId: claim.villageId,
    contract: claim.contract,
    won: claim.won,
    stars: claim.stars,
    ticks: claim.ticks,
    takedowns: claim.takedowns,
    alarms: claim.alarms,
    marksEarned: claim.marks,
  });

/**
 * Build a week's village standings for the joinable villages and the Syndicate: each member's
 * best clear of every daily contract and of the elusive contract scores `points` per
 * star, for the village the member claimed it for.
 */
export const listSilentBladeVillageStandings = (
  client: Pick<DrizzleClient, "select">,
  input: {
    dailies: string[];
    elusive: string;
    points: { daily: number; elusive: number };
  },
) => {
  const receipt = silentBladeClaimReceipt;
  const best = client
    .select({
      villageId: receipt.villageId,
      userId: receipt.userId,
      points:
        sql<number>`MAX(${receipt.stars}) * IF(${receipt.contract} = ${input.elusive}, ${input.points.elusive}, ${input.points.daily})`.as(
          "points",
        ),
    })
    .from(receipt)
    .where(
      and(
        inArray(receipt.contract, [...input.dailies, input.elusive]),
        eq(receipt.won, true),
        isNotNull(receipt.villageId),
      ),
    )
    .groupBy(receipt.villageId, receipt.userId, receipt.contract)
    .as("best");
  const points = sql<number>`COALESCE(SUM(${best.points}), 0)`.mapWith(Number);
  return client
    .select({
      id: village.id,
      name: village.name,
      hexColor: village.hexColor,
      villageLogo: village.villageLogo,
      points,
      agents: sql<number>`COUNT(DISTINCT ${best.userId})`.mapWith(Number),
    })
    .from(village)
    .leftJoin(best, eq(best.villageId, village.id))
    .where(
      or(
        and(eq(village.type, "VILLAGE"), eq(village.joinable, true)),
        eq(village.id, VILLAGE_SYNDICATE_ID),
      ),
    )
    .groupBy(village.id)
    .orderBy(desc(points), asc(village.name));
};

/** Build the members who scored for any of `villageIds` with a clear among `contracts`. */
export const listSilentBladeVillageScorers = (
  client: Pick<DrizzleClient, "selectDistinct">,
  input: { contracts: string[]; villageIds: string[] },
) =>
  client
    .selectDistinct({ userId: silentBladeClaimReceipt.userId })
    .from(silentBladeClaimReceipt)
    .where(
      and(
        inArray(silentBladeClaimReceipt.contract, input.contracts),
        eq(silentBladeClaimReceipt.won, true),
        inArray(silentBladeClaimReceipt.villageId, input.villageIds),
      ),
    );

/** Build the settlement of a week's village standings, or none before it settles. */
export const findSilentBladeVillageWeek = (
  client: Pick<DrizzleClient, "query">,
  week: string,
) =>
  client.query.silentBladeVillageWeek.findFirst({
    where: eq(silentBladeVillageWeek.week, week),
  });

/**
 * Build the claim of a week's village payout: the row's primary key is the week, so the
 * insert affects no rows once the week has settled.
 */
export const insertSilentBladeVillageWeek = (
  client: Pick<DrizzleClient, "insert">,
  row: typeof silentBladeVillageWeek.$inferInsert,
) => client.insert(silentBladeVillageWeek).ignore().values(row);

/** Build the village prize's prestige for the members who scored for a winning village. */
export const updateUserDataForSilentBladeVillagePrize = (
  client: Pick<DrizzleClient, "update">,
  prize: { userIds: string[]; prestige: number },
) =>
  client
    .update(userData)
    .set({ villagePrestige: sql`${userData.villagePrestige} + ${prize.prestige}` })
    .where(inArray(userData.userId, prize.userIds));

/** Build the village prize's marks for the members who scored for a winning village. */
export const updateSilentBladeProgressForVillagePrize = (
  client: Pick<DrizzleClient, "update">,
  prize: { userIds: string[]; marks: number },
) =>
  client
    .update(silentBladeProgress)
    .set({ marks: sql`${silentBladeProgress.marks} + ${prize.marks}` })
    .where(inArray(silentBladeProgress.userId, prize.userIds));

/**
 * Build a daily or elusive contract's leaderboard: each player's best clear, most stars
 * first, then the quickest, then the earliest to set it.
 */
export const listSilentBladeReceiptForGetLeaderboard = (
  client: Pick<DrizzleClient, "query" | "select">,
  input: { limit: number; contract: string },
) => {
  const better = alias(silentBladeClaimReceipt, "betterReceipt");
  return client.query.silentBladeClaimReceipt.findMany({
    columns: {
      id: true,
      stars: true,
      ticks: true,
      takedowns: true,
      alarms: true,
      createdAt: true,
    },
    where: (receipt) =>
      and(
        eq(receipt.contract, input.contract),
        eq(receipt.won, true),
        notExists(
          client
            .select({ id: better.id })
            .from(better)
            .where(
              and(
                eq(better.userId, receipt.userId),
                eq(better.contract, input.contract),
                eq(better.won, true),
                or(
                  gt(better.stars, receipt.stars),
                  and(eq(better.stars, receipt.stars), lt(better.ticks, receipt.ticks)),
                  and(
                    eq(better.stars, receipt.stars),
                    eq(better.ticks, receipt.ticks),
                    or(
                      lt(better.createdAt, receipt.createdAt),
                      and(
                        eq(better.createdAt, receipt.createdAt),
                        lt(better.id, receipt.id),
                      ),
                    ),
                  ),
                ),
              ),
            ),
        ),
      ),
    orderBy: [
      desc(silentBladeClaimReceipt.stars),
      asc(silentBladeClaimReceipt.ticks),
      asc(silentBladeClaimReceipt.createdAt),
    ],
    limit: input.limit,
    with: { user: { columns: { username: true, avatar: true, rank: true } } },
  });
};
