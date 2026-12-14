import { beforeEach, expect, it } from "bun:test";
import {
  notification,
  paypalSubscription,
  paypalTransaction,
  userData,
} from "@/drizzle/schema";
import { listNotificationForGetPreviousNotifications } from "@/queries/misc";
import {
  listPaypalSubscriptionForGetPaypalSubscriptions,
  listPaypalTransactionForGetPaypalTransactions,
} from "@/queries/paypal";
import { insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../setup/testDatabase";

const PUBLIC_IDENTITY = { username: expect.any(String), avatar: expect.any(String) };

describeWithDatabase("other players named in shared listings", () => {
  beforeEach(async () => {
    await resetTables(notification, paypalSubscription, paypalTransaction, userData);
    await insertUsers(
      ["author", "buyer", "recipient"].map((userId) => ({
        userId,
        username: userId,
        avatar: `https://example.test/${userId}.png`,
        lastIp: "203.0.113.9",
        movedTooFastCount: 4,
        deletionAt: new Date("2030-01-01T00:00:00.000Z"),
      })),
    );
    const db = await getTestDatabase();
    await db.insert(notification).values({ userId: "author", content: "News" });
    await db.insert(paypalTransaction).values({
      id: "gift",
      createdById: "buyer",
      affectedUserId: "recipient",
      transactionId: "capture-gift",
      transactionUpdatedDate: new Date().toISOString(),
      invoiceId: "invoice-gift",
      amount: 12.5,
      reputationPoints: 100,
      status: "COMPLETED",
      type: "REP_PURCHASE",
      rawData: {},
    });
    await db.insert(paypalSubscription).values({
      id: "gift-subscription",
      subscriptionId: "I-GIFT",
      createdById: "buyer",
      affectedUserId: "recipient",
      federalStatus: "GOLD",
      status: "ACTIVE",
    });
  });

  it("names an announcement's author by public identity only", async () => {
    const [entry] = await listNotificationForGetPreviousNotifications(
      await getTestDatabase(),
      0,
      { limit: 10 },
    );
    expect(entry?.user).toEqual({ userId: "author", ...PUBLIC_IDENTITY });
  });

  it("names a gift's recipient in the buyer's history by public identity only", async () => {
    const [entry] = await listPaypalTransactionForGetPaypalTransactions(
      await getTestDatabase(),
      0,
      { limit: 10 },
      "buyer",
    );
    expect(entry?.affectedUser).toEqual({ userId: "recipient", ...PUBLIC_IDENTITY });
  });

  it("names both sides of a gifted subscription by public identity only", async () => {
    const [entry] = await listPaypalSubscriptionForGetPaypalSubscriptions(
      await getTestDatabase(),
      { userId: "recipient" },
    );
    expect(entry?.affectedUser).toEqual({ userId: "recipient", ...PUBLIC_IDENTITY });
    expect(entry?.createdBy).toEqual({ userId: "buyer", ...PUBLIC_IDENTITY });
  });
});
