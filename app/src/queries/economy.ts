import { eq, gte, lt, sql } from "drizzle-orm";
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

/** Use a single statement for balances and escrow. Keep the first snapshot on cron retries. */
export const captureStock = (db: DrizzleClient, day: string) =>
  db.execute(sql`
INSERT INTO EconomyDaily (day,source,userId,reps,silver,events)
SELECT ${day}, 'Opening', '', coalesce(sum(${u.reputationPoints}),0),
coalesce(sum(${u.seichiSilver}),0),count(*) FROM ${u} WHERE ${u.isAi}=false
UNION ALL SELECT ${day}, 'Escrow', '', coalesce(sum(${trade.repsForSale}),0),0,count(*) FROM ${trade} WHERE ${trade.purchaserUserId} IS NULL
ON DUPLICATE KEY UPDATE events=EconomyDaily.events`);
export const pruneFlows = (db: DrizzleClient, day: string) =>
  db.delete(daily).where(lt(daily.day, day));
export const listFlows = (db: DrizzleClient, day: string) =>
  db
    .select({
      day: daily.day,
      source: daily.source,
      events: sql<number>`sum(${daily.events})`.mapWith(Number),
      accounts: sql<number>`count(distinct ${daily.userId})`.mapWith(Number),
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
    .where(gte(daily.day, day))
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
export const deleteFlows = (db: Pick<DrizzleClient, "delete">, id: string) =>
  db.delete(daily).where(eq(daily.userId, id));

export const currentStock = (db: DrizzleClient) =>
  db
    .select({
      accounts: sql<number>`count(*)`.mapWith(Number),
      reps: sql<number>`coalesce(sum(${u.reputationPoints}),0)`.mapWith(Number),
      silver: sql<number>`coalesce(sum(${u.seichiSilver}),0)`.mapWith(Number),
      escrow:
        sql<number>`(select coalesce(sum(${trade.repsForSale}),0) from ${trade} where ${trade.purchaserUserId} is null)`.mapWith(
          Number,
        ),
    })
    .from(u)
    .where(eq(u.isAi, false));
