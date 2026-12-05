import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { RYO_FOR_REP_DAYS_LISTED } from "@/drizzle/constants";
import { ryoTrade, userData } from "@/drizzle/schema";
import { expireRyoOffers } from "@/server/utils/ryoOffers";
import { insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const DAY_MS = 86_400_000;
const NOW = new Date("2026-12-05T12:00:00.000Z");

const listOffer = async (
  id: string,
  ageDays: number,
  options: {
    creatorUserId?: string;
    purchaserUserId?: string;
    repsForSale?: number;
  } = {},
) =>
  (await getTestDatabase()).insert(ryoTrade).values({
    id,
    creatorUserId: options.creatorUserId ?? "seller",
    repsForSale: options.repsForSale ?? 10,
    requestedRyo: 100,
    ryoPerRep: 10,
    purchaserUserId: options.purchaserUserId ?? null,
    createdAt: new Date(NOW.getTime() - ageDays * DAY_MS),
  });

const reputationOf = async (userId: string) =>
  (
    await (
      await getTestDatabase()
    ).query.userData.findFirst({ where: eq(userData.userId, userId) })
  )?.reputationPoints;

const offerIds = async () =>
  (await (await getTestDatabase()).select({ id: ryoTrade.id }).from(ryoTrade))
    .map((offer) => offer.id)
    .sort();

/** Unsold offers past RYO_FOR_REP_DAYS_LISTED leave the market and their points go home. */
describeWithDatabase("expireRyoOffers", () => {
  beforeEach(async () => {
    await resetTables(ryoTrade, userData);
    await insertUsers([
      { userId: "seller", username: "Seller", reputationPoints: 0 },
      { userId: "other", username: "Other", reputationPoints: 5 },
      { userId: "buyer", username: "Buyer", reputationPoints: 0 },
    ]);
  });

  it("returns the reputation of expired offers and keeps fresh and sold ones", async () => {
    await listOffer("expired", RYO_FOR_REP_DAYS_LISTED + 1, { repsForSale: 10 });
    await listOffer("ancient", 730, { repsForSale: 25 });
    await listOffer("other-expired", RYO_FOR_REP_DAYS_LISTED + 0.01, {
      creatorUserId: "other",
      repsForSale: 7,
    });
    await listOffer("fresh", RYO_FOR_REP_DAYS_LISTED - 0.01);
    await listOffer("sold", 400, { purchaserUserId: "buyer" });

    expect(await expireRyoOffers(await getTestDatabase(), NOW)).toEqual({
      returned: 3,
    });
    expect(await offerIds()).toEqual(["fresh", "sold"]);
    expect(await reputationOf("seller")).toBe(35);
    expect(await reputationOf("other")).toBe(12);
  });

  it("returns nothing on a second run", async () => {
    await listOffer("expired", RYO_FOR_REP_DAYS_LISTED + 1);
    const database = await getTestDatabase();
    expect(await expireRyoOffers(database, NOW)).toEqual({ returned: 1 });
    expect(await expireRyoOffers(database, NOW)).toEqual({ returned: 0 });
    expect(await reputationOf("seller")).toBe(10);
  });

  it("refunds each offer once when two runs overlap", async () => {
    await listOffer("a", RYO_FOR_REP_DAYS_LISTED + 2);
    await listOffer("b", RYO_FOR_REP_DAYS_LISTED + 1);
    const database = await getTestDatabase();
    const runs = await Promise.all([
      expireRyoOffers(database, NOW),
      expireRyoOffers(database, NOW),
    ]);
    expect(runs.reduce((sum, run) => sum + run.returned, 0)).toBe(2);
    expect(await offerIds()).toEqual([]);
    expect(await reputationOf("seller")).toBe(20);
  });
});
