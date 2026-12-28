import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  economyDaily,
  paypalSubscription,
  storePurchase,
  stripeCheckout,
  stripePayment,
  userData,
} from "@/drizzle/schema";
import {
  reconcileFederalStatuses,
  setFederalStatusWithStoreFloor,
} from "@/server/utils/purchases/federalStatus";
import {
  grantStripeReceipt,
  type StripeReceipt,
  settleStripePayments,
  upgradeStripeFederalWithReps,
} from "@/server/utils/stripe/fulfillment";
import { secondsFromNow } from "@/utils/time";
import { insertUsers } from "../../setup/factories";
import {
  beforeTransaction,
  failStatements,
  inTransactions,
} from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const USER = "stripe-recipient";
const receipt = (overrides: Partial<StripeReceipt> = {}): StripeReceipt => ({
  id: "pi_test",
  checkoutId: "checkout-test",
  createdById: USER,
  affectedUserId: USER,
  amountCents: 1000,
  reputationPoints: 20,
  federalStatus: "NONE",
  // Paid fixtures are already active despite small process/database clock differences.
  purchasedAt: secondsFromNow(-60),
  ...overrides,
});
const user = async () =>
  (await getTestDatabase()).query.userData.findFirst({
    where: eq(userData.userId, USER),
  });

describeWithDatabase("Stripe receipt delivery and federal provider coexistence", () => {
  beforeEach(async () => {
    await resetTables(
      economyDaily,
      stripePayment,
      stripeCheckout,
      paypalSubscription,
      storePurchase,
      userData,
    );
    await insertUsers([
      {
        userId: USER,
        username: USER,
        reputationPoints: 0,
        reputationPointsTotal: 0,
        federalStatus: "NONE",
      },
    ]);
  });
  it("credits one receipt once under concurrent webhook and redirect deliveries", async () => {
    const db = await getTestDatabase();
    await Promise.all(
      Array.from({ length: 8 }, () => grantStripeReceipt(db, receipt())),
    );
    expect((await user())?.reputationPoints).toBe(20);
    expect((await user())?.reputationPointsTotal).toBe(20);
    expect(await db.query.stripePayment.findMany()).toHaveLength(1);
    expect(await db.query.economyDaily.findMany()).toMatchObject([
      { userId: USER, source: "Stripe", reps: 20, events: 1 },
    ]);
  });
  it("attributes a gift to the recipient renamed between ID resolution and delivery", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "buyer", username: "Buyer" }]);
    const client = beforeTransaction(db, async () => {
      await db
        .update(userData)
        .set({ userId: "renamed" })
        .where(eq(userData.userId, USER));
      await db
        .update(stripePayment)
        .set({ affectedUserId: "renamed" })
        .where(eq(stripePayment.affectedUserId, USER));
    });
    await grantStripeReceipt(client, receipt({ createdById: "buyer" }));
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "renamed") }),
    ).toMatchObject({ reputationPoints: 20 });
    expect(await db.query.economyDaily.findMany()).toMatchObject([
      { userId: "renamed", source: "Stripe", reps: 20, events: 1 },
    ]);
  });
  it("recovers when delivery fails after recording a receipt", async () => {
    const db = await getTestDatabase();
    await expect(
      grantStripeReceipt(
        inTransactions(db, (tx) => failStatements(tx, userData)),
        receipt(),
      ),
    ).rejects.toThrow();
    expect((await user())?.reputationPoints).toBe(0);
    await grantStripeReceipt(db, receipt());
    expect((await user())?.reputationPoints).toBe(20);
  });
  it("recovers reconciliation failure after claiming without double credit", async () => {
    const db = await getTestDatabase();
    const faulty = failStatements(db, userData);
    await expect(grantStripeReceipt(faulty, receipt())).rejects.toThrow(
      "Statement failed on purpose",
    );
    expect((await user())?.reputationPoints).toBe(20);
    await grantStripeReceipt(db, receipt());
    expect((await user())?.reputationPoints).toBe(20);
  });
  it("rejects a replay with different paid terms", async () => {
    const db = await getTestDatabase();
    await grantStripeReceipt(db, receipt());
    await expect(
      grantStripeReceipt(db, receipt({ reputationPoints: 200 })),
    ).rejects.toThrow("terms changed");
    expect((await user())?.reputationPoints).toBe(20);
    await expect(grantStripeReceipt(db, receipt({ isSandbox: true }))).rejects.toThrow(
      "terms changed",
    );
  });
  it("keeps Stripe GOLD through a PayPal downgrade and restores it from NONE", async () => {
    const db = await getTestDatabase();
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_gold",
        reputationPoints: 0,
        federalStatus: "GOLD",
        expiresAt: new Date(Date.now() + 86400000),
      }),
    );
    await setFederalStatusWithStoreFloor(db, USER, "NORMAL");
    expect((await user())?.federalStatus).toBe("GOLD");
    await db
      .update(userData)
      .set({ federalStatus: "NONE" })
      .where(eq(userData.userId, USER));
    await reconcileFederalStatuses(db);
    expect((await user())?.federalStatus).toBe("GOLD");
  });
  it("falls back to paid PayPal SILVER when a Stripe GOLD period expires", async () => {
    const db = await getTestDatabase();
    await db.insert(paypalSubscription).values({
      id: "paypal",
      subscriptionId: "paypal",
      createdById: USER,
      affectedUserId: USER,
      status: "ACTIVE",
      federalStatus: "SILVER",
    });
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_gold",
        reputationPoints: 0,
        federalStatus: "GOLD",
        expiresAt: new Date(Date.now() + 86400000),
      }),
    );
    await db
      .update(stripePayment)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(stripePayment.id, "in_gold"));
    await reconcileFederalStatuses(db);
    expect((await user())?.federalStatus).toBe("SILVER");
  });
  it("an old invoice arriving after a new period cannot downgrade current coverage", async () => {
    const db = await getTestDatabase();
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_new",
        reputationPoints: 0,
        federalStatus: "GOLD",
        expiresAt: new Date(Date.now() + 86400000),
      }),
    );
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_old",
        reputationPoints: 0,
        federalStatus: "NORMAL",
        expiresAt: new Date(Date.now() - 1000),
      }),
    );
    expect((await user())?.federalStatus).toBe("GOLD");
  });
  it("does not trust an unclaimed or expired invoice to provide federal support", async () => {
    const db = await getTestDatabase();
    await db.insert(stripePayment).values(
      receipt({
        reputationPoints: 0,
        federalStatus: "GOLD",
        expiresAt: new Date(Date.now() + 86400000),
      }),
    );
    await reconcileFederalStatuses(db);
    expect((await user())?.federalStatus).toBe("NONE");
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_expired",
        reputationPoints: 0,
        federalStatus: "GOLD",
        expiresAt: new Date(Date.now() - 1000),
      }),
    );
    expect((await user())?.federalStatus).toBe("NONE");
  });
  it("does not grant or upgrade future paid coverage", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ reputationPoints: 100, federalStatus: "NORMAL" })
      .where(eq(userData.userId, USER));
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_future",
        reputationPoints: 0,
        federalStatus: "NORMAL",
        purchasedAt: new Date(Date.now() + 86400000),
        expiresAt: new Date(Date.now() + 172800000),
      }),
    );
    expect((await user())?.federalStatus).toBe("NONE");
    expect(
      (await upgradeStripeFederalWithReps(db, USER, "NORMAL", "SILVER")).success,
    ).toBe(false);
    expect((await user())?.reputationPoints).toBe(100);
  });
  it("charges a concurrent reputation upgrade once and keeps it through provider reconciliation", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ reputationPoints: 100, reputationPointsTotal: 100 })
      .where(eq(userData.userId, USER));
    const original = receipt({
      id: "in_normal",
      reputationPoints: 0,
      federalStatus: "NORMAL",
      expiresAt: new Date(Date.now() + 86400000),
    });
    await grantStripeReceipt(db, original);
    const outcomes = await Promise.all([
      upgradeStripeFederalWithReps(db, USER, "NORMAL", "SILVER"),
      upgradeStripeFederalWithReps(db, USER, "NORMAL", "SILVER"),
    ]);
    expect(outcomes.filter((outcome) => outcome.success)).toHaveLength(1);
    expect((await user())?.reputationPoints).toBe(80);
    await grantStripeReceipt(db, original);
    await reconcileFederalStatuses(db);
    expect((await user())?.federalStatus).toBe("SILVER");
  });
  it("does not debit an expired period or another person's gifted subscription", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ reputationPoints: 100 })
      .where(eq(userData.userId, USER));
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_gift",
        createdById: "someone-else",
        reputationPoints: 0,
        federalStatus: "NORMAL",
        expiresAt: new Date(Date.now() + 86400000),
      }),
    );
    expect(
      (await upgradeStripeFederalWithReps(db, USER, "NORMAL", "SILVER")).success,
    ).toBe(false);
    expect((await user())?.reputationPoints).toBe(100);
  });
  it("leaves a failed receipt pending while settlement continues and can retry later", async () => {
    const db = await getTestDatabase();
    await db
      .insert(stripePayment)
      .values([receipt({ id: "pi_first" }), receipt({ id: "pi_second" })]);
    let failFirst = true;
    const faulty = inTransactions(db, (tx) => {
      if (!failFirst) return tx;
      failFirst = false;
      return failStatements(tx, userData);
    });
    await settleStripePayments(faulty, USER);
    const rows = await db.query.stripePayment.findMany();
    expect(rows.filter((row) => row.grantedAt)).toHaveLength(1);
    expect((await user())?.reputationPoints).toBe(20);
    await settleStripePayments(db, USER);
    expect((await user())?.reputationPoints).toBe(40);
    expect(
      (await db.query.stripePayment.findMany()).every((row) => row.grantedAt),
    ).toBe(true);
  });
  it("does not interrupt character setup when the derived federal reconciliation fails", async () => {
    const db = await getTestDatabase();
    await expect(
      settleStripePayments(failStatements(db, userData), USER),
    ).resolves.toBeUndefined();
    await settleStripePayments(db, USER);
    expect((await user())?.federalStatus).toBe("NONE");
  });
  it("restores federal coverage when a character returns without delivering old points twice", async () => {
    const db = await getTestDatabase();
    await grantStripeReceipt(db, receipt());
    await grantStripeReceipt(
      db,
      receipt({
        id: "in_silver",
        reputationPoints: 0,
        federalStatus: "SILVER",
        expiresAt: new Date(Date.now() + 86400000),
      }),
    );
    await db.delete(userData).where(eq(userData.userId, USER));
    await insertUsers([
      { userId: USER, username: USER, reputationPoints: 0, federalStatus: "NONE" },
    ]);
    await settleStripePayments(db, USER);
    expect((await user())?.reputationPoints).toBe(0);
    expect((await user())?.federalStatus).toBe("SILVER");
  });
});
