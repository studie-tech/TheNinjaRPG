import { and, count, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import {
  economyDaily as daily,
  storePurchase,
  stripePayment,
  ryoTrade as trade,
  userData as u,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { getUtcDayKey } from "@/utils/time";

/** The guarded payment or claim owns deduplication. Never retry a counter independently. */
export const recordFlow = async (
  db: Pick<DrizzleClient, "insert">,
  recipients: string | string[],
  source:
    | "Votes"
    | "Streaks"
    | "Quests"
    | "Other rewards"
    | "Market transfer"
    | "Swaps"
    | "Removals"
    | "Skill resets"
    | "Bloodline purchases"
    | "Bloodright purchases"
    | "Bloodright refunds"
    | "Sandbox"
    | "PayPal"
    | "Web store"
    | "Staff grants"
    | "Combat"
    | "PvP",
  reps = 0,
  silver = 0,
) => {
  const userIds = Array.isArray(recipients) ? recipients : [recipients];
  if (!userIds.length || (!reps && !silver)) return;
  // Group rewards by each currency's direction so deductions cannot offset gains
  // before reconciliation sums gross movement. A mixed reward remains one event.
  let counter: string = source;
  if (source === "Quests" || source === "Streaks" || source === "Other rewards") {
    if (reps < 0) counter += " (−reps)";
    if (silver < 0) counter += " (−silver)";
  }
  const day = getUtcDayKey();
  try {
    await mergeFlows(
      db,
      userIds.map((userId) => ({
        day,
        userId,
        source: counter,
        reps,
        silver,
        events: 1,
      })),
    );
  } catch (error) {
    // A failed transactional statement may already have rolled back the guarded credit.
    if ("rollback" in db) throw error;
    console.error("Economy counter unavailable", source, error);
  }
};

/** Read player balances and open offers in one consistent, nonlocking snapshot. */
export const currentStock = (db: DrizzleClient) => {
  const players = db
    .select({
      accounts: count().as("accounts"),
      reps: sql`coalesce(sum(${u.reputationPoints}),0)`.mapWith(Number).as("reps"),
      silver: sql`coalesce(sum(${u.seichiSilver}),0)`.mapWith(Number).as("silver"),
    })
    .from(u)
    .where(eq(u.isAi, false))
    .as("players");
  const market = db
    .select({
      offers: count().as("offers"),
      escrow: sql`coalesce(sum(${trade.repsForSale}),0)`.mapWith(Number).as("escrow"),
    })
    .from(trade)
    .where(isNull(trade.purchaserUserId))
    .as("market");
  return db.select().from(players).innerJoin(market, sql`true`);
};

/** Save both totals together and preserve the first snapshot on cron retries. */
export const insertStock = (
  db: DrizzleClient,
  day: string,
  { players, market }: Awaited<ReturnType<typeof currentStock>>[number],
) =>
  db
    .insert(daily)
    .values([
      {
        day,
        userId: "",
        source: "Opening",
        reps: players.reps,
        silver: players.silver,
        events: players.accounts,
      },
      {
        day,
        userId: "",
        source: "Escrow",
        reps: market.escrow,
        silver: 0,
        events: market.offers,
      },
    ])
    .onDuplicateKeyUpdate({ set: { events: sql`${daily.events}` } });

/** Drop counters and snapshots before the retention window. */
export const pruneFlows = (db: DrizzleClient, day: string) =>
  db.delete(daily).where(lt(daily.day, day));

/** Group each day and source by player level and account age. */
export const listFlows = (db: DrizzleClient, day: string) =>
  db
    .select({
      day: daily.day,
      source: daily.source,
      events: sql<number>`sum(${daily.events})`.mapWith(Number),
      // The primary key already has one row per day, source and player.
      accounts: count(),
      reps: sql<number>`sum(${daily.reps})`.mapWith(Number),
      silver: sql<number>`sum(${daily.silver})`.mapWith(Number),
      level:
        sql<string>`case when ${u.level}<=10 then '1–10' when ${u.level}<=50 then '11–50' else '51+' end`.as(
          "levelBand",
        ),
      age: sql<string>`if(datediff(${daily.day},${u.createdAt})<30,'Under 30 days','30+ days')`.as(
        "ageBand",
      ),
    })
    .from(daily)
    .leftJoin(u, eq(daily.userId, u.userId))
    // Exclude AI recipients consistently with stock while keeping snapshots without a user.
    .where(and(gte(daily.day, day), or(isNull(u.userId), eq(u.isAi, false))))
    .groupBy(daily.day, daily.source, sql`levelBand`, sql`ageBand`)
    .orderBy(daily.day, daily.source);

/**
 * Follow the delivered receipt's owner across ID repairs. Granted sandbox points
 * affect player balances but belong outside paid purchase totals.
 */
export const recordReceiptFlow = (
  db: Pick<DrizzleClient, "execute">,
  source: "Store" | "Stripe",
  receiptId: string,
) => {
  const receipt = source === "Store" ? storePurchase : stripePayment;
  const recipient =
    source === "Store" ? storePurchase.userId : stripePayment.affectedUserId;
  return db.execute(sql`
INSERT INTO EconomyDaily (day,source,userId,reps,silver,events)
SELECT DATE(${receipt.grantedAt}), IF(${receipt.isSandbox}, 'Sandbox', ${source}), ${recipient}, ${receipt.reputationPoints}, 0, 1
FROM ${receipt}
WHERE ${receipt.id}=${receiptId} AND ${receipt.grantedAt} IS NOT NULL
  AND ${receipt.reputationPoints}>0
ON DUPLICATE KEY UPDATE reps=EconomyDaily.reps+VALUES(reps), events=EconomyDaily.events+1`);
};

/** Lock the bounded source rows until both the merge and removal commit. */
export const lockFlows = (db: Pick<DrizzleClient, "select">, userId: string) =>
  db.select().from(daily).where(eq(daily.userId, userId)).for("update");

/** Add amounts and event counts to each matching daily counter. */
export const mergeFlows = (
  db: Pick<DrizzleClient, "insert">,
  rows: (typeof daily.$inferInsert)[],
) =>
  db
    .insert(daily)
    .values(rows)
    .onDuplicateKeyUpdate({
      set: {
        reps: sql`${daily.reps}+VALUES(reps)`,
        silver: sql`${daily.silver}+VALUES(silver)`,
        events: sql`${daily.events}+VALUES(events)`,
      },
    });

/** Remove the old owner’s counters after merging them into the destination ID. */
export const deleteFlows = (db: Pick<DrizzleClient, "delete">, id: string) =>
  db.delete(daily).where(eq(daily.userId, id));
