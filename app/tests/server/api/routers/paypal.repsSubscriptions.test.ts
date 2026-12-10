import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  paypalSubscription,
  quest,
  questHistory,
  staffAudit,
  userData,
} from "@/drizzle/schema";
import { paypalRouter } from "@/server/api/routers/paypal";
import {
  calcFedUgradeCost,
  DIAMOND_NO_REPS_MESSAGE,
  fedStatusRepsCost,
} from "@/utils/paypal";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";
import { readUser } from "../../../setup/userReads";

/** Reputation-funded subscriptions charge once per entitlement, even under concurrent requests. */
const BUYER = "reps-buyer";
const GIFTEE = "reps-giftee";
const ATTEMPTS = 5;

const readSubscriptions = async () =>
  (await getTestDatabase()).query.paypalSubscription.findMany();

describeWithDatabase("reputation-funded subscriptions", () => {
  beforeEach(async () => {
    await resetTables(staffAudit, paypalSubscription, questHistory, quest, userData);
  });

  it("charges a single purchase when concurrent requests buy the same entitlement", async () => {
    const cost = fedStatusRepsCost("GOLD");
    await insertUsers([
      { userId: BUYER, username: BUYER, reputationPoints: cost * ATTEMPTS },
    ]);
    const caller = await callerFor(paypalRouter, BUYER);
    const results = await Promise.all(
      Array.from({ length: ATTEMPTS }, () =>
        caller.subscribeWithReps({
          expectedUserId: BUYER,
          userId: BUYER,
          status: "GOLD",
        }),
      ),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => result.success)).toMatchObject({
      userDelta: { reputationPoints: -cost },
      userPatch: { federalStatus: "GOLD" },
    });
    expect(await readUser(BUYER)).toMatchObject({
      federalStatus: "GOLD",
      reputationPoints: cost * (ATTEMPTS - 1),
    });
    expect(await readSubscriptions()).toHaveLength(1);
  });

  it("never overdraws reputation when concurrent gifts exceed the balance", async () => {
    const cost = fedStatusRepsCost("NORMAL");
    const giftees = Array.from(
      { length: ATTEMPTS },
      (_, index) => `${GIFTEE}-${index}`,
    );
    await insertUsers([
      { userId: BUYER, username: BUYER, reputationPoints: cost },
      ...giftees.map((userId) => ({ userId, username: userId })),
    ]);
    const caller = await callerFor(paypalRouter, BUYER);
    const results = await Promise.all(
      giftees.map((userId) =>
        caller.subscribeWithReps({ expectedUserId: BUYER, userId, status: "NORMAL" }),
      ),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => result.success)).toMatchObject({
      userDelta: { reputationPoints: -cost },
      userPatch: {},
    });
    expect(await readUser(BUYER)).toMatchObject({ reputationPoints: 0 });
    const subscriptions = await readSubscriptions();
    expect(subscriptions).toHaveLength(1);
    const granted = await Promise.all(giftees.map((userId) => readUser(userId)));
    expect(granted.filter((user) => user?.federalStatus === "NORMAL")).toHaveLength(1);
    expect(granted.find((user) => user?.federalStatus === "NORMAL")?.userId).toBe(
      subscriptions[0]?.affectedUserId,
    );
  });

  it("rolls back the charge when the target already holds a subscription", async () => {
    const cost = fedStatusRepsCost("SILVER");
    await insertUsers([
      { userId: BUYER, username: BUYER, reputationPoints: cost },
      { userId: GIFTEE, username: GIFTEE, federalStatus: "NONE" },
    ]);
    // Only the write's guard can refuse this: the procedure never reads the giftee
    const database = await getTestDatabase();
    await database
      .update(userData)
      .set({ federalStatus: "NORMAL" })
      .where(eq(userData.userId, GIFTEE));
    const caller = callerForDatabase(paypalRouter, BUYER, database);
    const result = await caller.subscribeWithReps({
      expectedUserId: BUYER,
      userId: GIFTEE,
      status: "SILVER",
    });
    expect(result.success).toBe(false);
    expect(await readUser(BUYER)).toMatchObject({ reputationPoints: cost });
    expect(await readSubscriptions()).toHaveLength(0);
  });

  it("charges one upgrade when concurrent requests upgrade the same subscription", async () => {
    const cost = calcFedUgradeCost("NORMAL", "GOLD") ?? 0;
    await insertUsers([
      {
        userId: BUYER,
        username: BUYER,
        federalStatus: "NORMAL",
        reputationPoints: cost * ATTEMPTS,
        reputationPointsTotal: cost * ATTEMPTS,
      },
    ]);
    await (await getTestDatabase()).insert(paypalSubscription).values({
      id: "reps-subscription",
      createdById: BUYER,
      affectedUserId: BUYER,
      federalStatus: "NORMAL",
      subscriptionId: "reps-subscription",
      status: "ACTIVE",
    });
    const caller = await callerFor(paypalRouter, BUYER);
    const results = await Promise.all(
      Array.from({ length: ATTEMPTS }, () =>
        caller.upgradeSubscription({ userId: BUYER, plan: "GOLD" }),
      ),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => result.success)).toMatchObject({
      userPatch: { federalStatus: "GOLD" },
      userDelta: { reputationPoints: -cost, reputationPointsTotal: -cost },
    });
    expect(await readUser(BUYER)).toMatchObject({
      federalStatus: "GOLD",
      reputationPoints: cost * (ATTEMPTS - 1),
      reputationPointsTotal: cost * (ATTEMPTS - 1),
    });
    expect(await readSubscriptions()).toEqual([
      expect.objectContaining({ federalStatus: "GOLD" }),
    ]);
  });

  it("rejects an upgrade without debiting when the balance is short", async () => {
    const cost = calcFedUgradeCost("SILVER", "GOLD") ?? 0;
    await insertUsers([
      {
        userId: BUYER,
        username: BUYER,
        federalStatus: "SILVER",
        reputationPoints: cost - 1,
      },
    ]);
    await (await getTestDatabase()).insert(paypalSubscription).values({
      id: "reps-subscription",
      createdById: BUYER,
      affectedUserId: BUYER,
      federalStatus: "SILVER",
      subscriptionId: "reps-subscription",
      status: "ACTIVE",
    });
    const caller = await callerFor(paypalRouter, BUYER);
    const result = await caller.upgradeSubscription({ userId: BUYER, plan: "GOLD" });
    expect(result.success).toBe(false);
    expect(await readUser(BUYER)).toMatchObject({
      federalStatus: "SILVER",
      reputationPoints: cost - 1,
    });
    expect(await readSubscriptions()).toEqual([
      expect.objectContaining({ federalStatus: "SILVER" }),
    ]);
  });

  it("never sells or upgrades into Diamond for reputation points", async () => {
    await insertUsers([
      {
        userId: BUYER,
        username: BUYER,
        federalStatus: "GOLD",
        reputationPoints: 10_000,
        reputationPointsTotal: 10_000,
      },
      { userId: GIFTEE, username: GIFTEE, reputationPoints: 10_000 },
    ]);
    await (await getTestDatabase()).insert(paypalSubscription).values({
      id: "reps-subscription",
      createdById: BUYER,
      affectedUserId: BUYER,
      federalStatus: "GOLD",
      subscriptionId: "reps-subscription",
      status: "ACTIVE",
    });
    const buyer = await callerFor(paypalRouter, BUYER);
    const giftee = await callerFor(paypalRouter, GIFTEE);
    for (const result of [
      await giftee.subscribeWithReps({
        expectedUserId: GIFTEE,
        userId: GIFTEE,
        status: "DIAMOND",
      }),
      await buyer.subscribeWithReps({
        expectedUserId: BUYER,
        userId: GIFTEE,
        status: "DIAMOND",
      }),
      await buyer.upgradeSubscription({ userId: BUYER, plan: "DIAMOND" }),
    ])
      expect(result).toMatchObject({
        success: false,
        message: DIAMOND_NO_REPS_MESSAGE,
      });
    expect(await readUser(BUYER)).toMatchObject({
      federalStatus: "GOLD",
      reputationPoints: 10_000,
    });
    expect(await readUser(GIFTEE)).toMatchObject({
      federalStatus: "NONE",
      reputationPoints: 10_000,
    });
    expect(await readSubscriptions()).toEqual([
      expect.objectContaining({ federalStatus: "GOLD" }),
    ]);
  });
});
