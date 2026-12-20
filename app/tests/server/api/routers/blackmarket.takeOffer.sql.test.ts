import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  REP_TRADE_MIN_LEVEL,
  RYO_CAP,
  RYO_FOR_REP_DAYS_LISTED,
} from "@/drizzle/constants";
import { actionLog, ryoTrade, userData } from "@/drizzle/schema";
import { blackMarketRouter } from "@/server/api/routers/blackmarket";
import { DAY_S, secondsFromNow } from "@/utils/time";
import { insertUsers } from "../../../setup/factories";
import { beforeStatements, overrideQuery } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const BUYER = "ryo-buyer";
const SELLER = "ryo-seller";
const RIVAL = "ryo-rival";
const OFFER = "ryo-offer";
const REPS = 10;
const RYO = 5_000;

const balances = async () => {
  const database = await getTestDatabase();
  const rows = await database
    .select({
      userId: userData.userId,
      money: userData.money,
      bank: userData.bank,
      reputationPoints: userData.reputationPoints,
    })
    .from(userData);
  return Object.fromEntries(rows.map(({ userId, ...row }) => [userId, row]));
};

const purchaser = async () =>
  (
    await (
      await getTestDatabase()
    ).query.ryoTrade.findFirst({ where: eq(ryoTrade.id, OFFER) })
  )?.purchaserUserId;

const logs = async () =>
  (await (await getTestDatabase()).select().from(actionLog)).map(
    (log) => log.relatedMsg,
  );

/** Buy the offer through a client that runs `race` just before the first write touching RyoTrade. */
const takeOfferAfter = async (race?: () => Promise<unknown>) => {
  const database = await getTestDatabase();
  const client = race ? beforeStatements(database, ryoTrade, [race]) : database;
  return callerForDatabase(blackMarketRouter, BUYER, client).takeOffer({
    offerId: OFFER,
  });
};

describeWithDatabase("blackmarket.takeOffer", () => {
  beforeEach(async () => {
    await resetTables(actionLog, ryoTrade, userData);
    await insertUsers([
      {
        userId: BUYER,
        username: "Buyer",
        avatar: "buyer.jpg",
        level: REP_TRADE_MIN_LEVEL,
        money: RYO,
        reputationPoints: 0,
      },
      {
        userId: SELLER,
        username: "Seller",
        avatar: "seller.jpg",
        level: REP_TRADE_MIN_LEVEL,
        bank: 100,
        reputationPoints: 0,
      },
      { userId: RIVAL, username: "Rival", level: REP_TRADE_MIN_LEVEL, money: RYO },
    ]);
    await (await getTestDatabase()).insert(ryoTrade).values({
      id: OFFER,
      creatorUserId: SELLER,
      repsForSale: REPS,
      requestedRyo: RYO,
      ryoPerRep: RYO / REPS,
    });
  });

  it("publishes a weighted price only after ten purchases logged in the last 28 days", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(blackMarketRouter, BUYER, db);
    const cutoff = secondsFromNow(-28 * DAY_S);
    const inside = new Date(cutoff.getTime() + 60000);
    const outside = new Date(cutoff.getTime() - 60000);
    const sales = Array.from({ length: 12 }, (_, i) => ({
      id: `public-${i}`,
      creatorUserId: SELLER,
      purchaserUserId: BUYER,
      createdAt:
        i === 0 || i === 10 ? secondsFromNow(-29 * DAY_S) : secondsFromNow(-DAY_S),
      repsForSale: i === 9 ? 90 : 10,
      requestedRyo: i === 9 ? 27000 : 1000,
      ryoPerRep: i === 9 ? 300 : 100,
    }));
    await db.insert(ryoTrade).values(sales);
    const log = (index: number, createdAt: Date) => ({
      id: `sale-${index}`,
      userId: BUYER,
      relatedId: `public-${index}`,
      tableName: "ryoTrade",
      changes: [],
      createdAt,
    });
    // One older fill and one unlogged sale must both stay outside the sample.
    await db
      .insert(actionLog)
      .values([
        ...sales.slice(0, 9).map((_, i) => log(i, i === 0 ? inside : new Date())),
        log(10, outside),
      ]);
    expect(await caller.publicMarket()).toMatchObject({
      count: 9,
      units: 90,
      rate: null,
    });
    await db.insert(actionLog).values(log(9, new Date()));
    expect(await caller.publicMarket()).toMatchObject({
      count: 10,
      units: 180,
      rate: 200,
    });
  });
  it("counts only logged public sales and suppresses thin prices", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(blackMarketRouter, BUYER, db);
    await takeOfferAfter();
    const publicRows = await caller.getRyoOffers({
      activeToggle: false,
      audience: "Public",
    });
    expect(publicRows.data[0]).toMatchObject({
      creatorUserId: "",
      purchaserUsername: null,
    });
    expect(
      (await caller.getRyoOffers({ activeToggle: false, audience: "Directed" })).data,
    ).toHaveLength(0);
    expect(await caller.publicMarket()).toMatchObject({
      count: 1,
      units: REPS,
      rate: null,
    });
    await db
      .update(ryoTrade)
      .set({ allowedPurchaserId: BUYER })
      .where(eq(ryoTrade.id, OFFER));
    expect(await caller.publicMarket()).toMatchObject({
      count: 0,
      units: 0,
      rate: null,
    });
  });

  it("starts unfiltered sales while the viewer role is pending", async () => {
    await takeOfferAfter();
    const reads: string[] = [];
    const db = overrideQuery(await getTestDatabase(), "userData", {
      findFirst: async (read, ...args) => {
        const viewer = await read(...args);
        reads.push("role resolved");
        return viewer;
      },
    });
    const observed = beforeStatements(
      db,
      ryoTrade,
      [() => reads.push("sales started")],
      {
        operations: ["select"],
      },
    );
    const player = callerForDatabase(blackMarketRouter, BUYER, observed);
    const sales = await player.getRyoOffers({ audience: "Public", anonymous: false });
    expect(reads).toEqual(["sales started", "role resolved"]);
    expect(sales.data[0]).toMatchObject({
      creatorUsername: "",
      purchaserUsername: null,
    });
  });

  it.each(["Public", "Directed"] as const)(
    "allows only staff to see and filter names in the %s ledger",
    async (audience) => {
      const db = await getTestDatabase();
      if (audience === "Directed") {
        await db
          .update(ryoTrade)
          .set({ allowedPurchaserId: BUYER })
          .where(eq(ryoTrade.id, OFFER));
      }
      await takeOfferAfter();
      await db
        .update(userData)
        .set({ role: "MODERATOR" })
        .where(eq(userData.userId, RIVAL));
      const staff = callerForDatabase(blackMarketRouter, RIVAL, db);
      const player = callerForDatabase(blackMarketRouter, BUYER, db);
      const ledger = { activeToggle: false, audience };
      const identities = {
        creatorUserId: SELLER,
        creatorUsername: "Seller",
        creatorAvatar: "seller.jpg",
        purchaserUsername: "Buyer",
        purchaserAvatar: "buyer.jpg",
        allowedUsername: audience === "Directed" ? "Buyer" : null,
        allowedAvatar: audience === "Directed" ? "buyer.jpg" : null,
      };
      expect((await staff.getRyoOffers(ledger)).data[0]).toMatchObject(identities);
      const matching = await staff.getRyoOffers({
        ...ledger,
        creator: "Seller",
        buyer: "Buyer",
      });
      expect(matching.data[0]).toMatchObject(identities);
      const anonymous = await staff.getRyoOffers({ ...ledger, anonymous: true });
      expect(anonymous.data[0]).toMatchObject({
        creatorUsername: "",
        purchaserUsername: null,
      });
      for (const viewer of [staff, player]) {
        const all = await viewer.getRyoOffers({ activeToggle: false, audience: "All" });
        expect(all.data[0]).toMatchObject(identities);
      }

      // Each mismatched name must exclude the sale for staff and reveal nothing to players.
      for (const filter of [{ creator: "Rival" }, { buyer: "Rival" }]) {
        const input = { ...ledger, ...filter, anonymous: false };
        expect((await staff.getRyoOffers(input)).data).toHaveLength(0);
        const rows = await player.getRyoOffers(input);
        expect(rows.data).toHaveLength(1);
        expect(rows.data[0]).toMatchObject({
          creatorUserId: "",
          creatorUsername: "",
          creatorAvatar: "",
          purchaserUsername: null,
          purchaserAvatar: null,
          allowedUsername: null,
          allowedAvatar: null,
        });
      }
    },
  );

  it("moves the ryo and reputation and claims the offer", async () => {
    const before = await balances();
    const result = await takeOfferAfter();
    expect(result).toMatchObject({
      success: true,
      message: `Bought ${REPS} reputation points for ${RYO} ryo.`,
    });
    expect(await balances()).toEqual({
      ...before,
      [BUYER]: { ...before[BUYER]!, money: 0, reputationPoints: REPS },
      [SELLER]: { ...before[SELLER]!, bank: 100 + RYO },
    });
    expect(await purchaser()).toBe(BUYER);
    expect(await logs()).toEqual([`Trade completed: ${RYO} ryo`]);
  });

  it("rejects before writing when the seller's bank cannot hold the payment", async () => {
    await (await getTestDatabase())
      .update(userData)
      .set({ bank: RYO_CAP })
      .where(eq(userData.userId, SELLER));
    const before = await balances();
    const result = await takeOfferAfter();
    expect(result).toEqual({
      success: false,
      message: "Seller's bank is at capacity - trade cannot proceed",
    });
    expect(await balances()).toEqual(before);
    expect(await purchaser()).toBeNull();
  });

  it("rejects an offer past its listing window", async () => {
    await (await getTestDatabase())
      .update(ryoTrade)
      .set({
        createdAt: new Date(Date.now() - (RYO_FOR_REP_DAYS_LISTED + 1) * 86_400_000),
      })
      .where(eq(ryoTrade.id, OFFER));
    const before = await balances();
    expect(await takeOfferAfter()).toEqual({
      success: false,
      message: "Offer has expired",
    });
    expect(await balances()).toEqual(before);
    expect(await purchaser()).toBeNull();
  });

  it("moves nothing when the offer expires before the trade", async () => {
    const before = await balances();
    const result = await takeOfferAfter(() =>
      getTestDatabase().then((database) =>
        database
          .update(ryoTrade)
          .set({
            createdAt: new Date(
              Date.now() - (RYO_FOR_REP_DAYS_LISTED + 1) * 86_400_000,
            ),
          })
          .where(eq(ryoTrade.id, OFFER)),
      ),
    );
    expect(result).toMatchObject({ success: false });
    expect(await balances()).toEqual(before);
    expect(await purchaser()).toBeNull();
  });

  it("rejects before writing when the seller's account is gone", async () => {
    await (await getTestDatabase()).delete(userData).where(eq(userData.userId, SELLER));
    const before = await balances();
    const result = await takeOfferAfter();
    expect(result).toEqual({
      success: false,
      message: "Seller account no longer exists",
    });
    expect(await balances()).toEqual(before);
    expect(await purchaser()).toBeNull();
  });

  it("moves nothing when another buyer claims the offer first", async () => {
    const database = await getTestDatabase();
    const before = await balances();
    const result = await takeOfferAfter(() =>
      database
        .update(ryoTrade)
        .set({ purchaserUserId: RIVAL })
        .where(eq(ryoTrade.id, OFFER)),
    );
    expect(result).toEqual({
      success: false,
      message: "The offer was taken or a balance changed. Please try again",
    });
    expect(await balances()).toEqual(before);
    expect(await purchaser()).toBe(RIVAL);
    expect(await logs()).toEqual([]);
  });

  it("moves nothing when the buyer's pocket drains before the trade", async () => {
    const database = await getTestDatabase();
    const before = await balances();
    const result = await takeOfferAfter(() =>
      database
        .update(userData)
        .set({ money: RYO - 1 })
        .where(eq(userData.userId, BUYER)),
    );
    const after = await balances();
    expect(result).toEqual({
      success: false,
      message: "The offer was taken or a balance changed. Please try again",
    });
    expect(after).toEqual({
      ...before,
      [BUYER]: { ...before[BUYER]!, money: RYO - 1 },
    });
    expect(await purchaser()).toBeNull();
    expect(await logs()).toEqual([]);
  });

  it("moves nothing when the seller's bank fills before the trade", async () => {
    const database = await getTestDatabase();
    const before = await balances();
    const result = await takeOfferAfter(() =>
      database
        .update(userData)
        .set({ bank: RYO_CAP - RYO + 1 })
        .where(eq(userData.userId, SELLER)),
    );
    const after = await balances();
    expect(result).toEqual({
      success: false,
      message: "The offer was taken or a balance changed. Please try again",
    });
    expect(after).toEqual({
      ...before,
      [SELLER]: { ...before[SELLER]!, bank: RYO_CAP - RYO + 1 },
    });
    expect(await purchaser()).toBeNull();
    expect(await logs()).toEqual([]);
  });
});
