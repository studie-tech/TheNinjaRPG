import { eq, gte, lt, sql } from "drizzle-orm";
import {
  economyDaily as daily,
  ryoTrade as trade,
  userData as u,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { getUtcDayKey } from "@/utils/time";

/** The guarded payment or claim owns deduplication. Never retry a counter independently. */
export const recordFlow = async (
  db: Pick<DrizzleClient, "insert">,
  userId: string,
  source:
    | "Votes"
    | "Streaks"
    | "Quests"
    | "Other rewards"
    | "Market transfer"
    | "Swaps"
    | "Removals"
    | "Skill resets"
    | "Store"
    | "PayPal"
    | "Web store"
    | "Staff grants"
    | "Combat"
    | "PvP"
    | "Stripe",
  reps = 0,
  silver = 0,
) => {
  if (!reps && !silver) return;
  try {
    await db
      .insert(daily)
      .values({ day: getUtcDayKey(), userId, source, reps, silver })
      .onDuplicateKeyUpdate({
        set: {
          events: sql`${daily.events}+1`,
          reps: sql`${daily.reps}+${reps}`,
          silver: sql`${daily.silver}+${silver}`,
        },
      });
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
export const renameFlows = (
  db: DrizzleClient,
  input: { userId: string; newUserId: string },
) =>
  db
    .update(daily)
    .set({ userId: input.newUserId })
    .where(eq(daily.userId, input.userId));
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
