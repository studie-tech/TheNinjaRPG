import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { PAYPAL_PAID_PERIOD_DAYS } from "@/drizzle/constants";
import {
  paypalSubscription,
  staffAudit,
  storeEntitlementRevocation,
  storeEntitlementState,
  storePurchase,
  storePurchaseTransfer,
  storeUserIdAlias,
  stripePayment,
  userData,
} from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import { paypalRouter } from "@/server/api/routers/paypal";
import { reconcileFederalStatuses } from "@/server/utils/purchases/federalStatus";
import {
  extendStoreSubscription,
  grantStorePurchase,
  revokeFederalStatus,
  settleRecordedLedger,
  transferStorePurchases,
} from "@/server/utils/purchases/grant";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { upgradeStripeFederalWithReps } from "@/server/utils/stripe/fulfillment";
import { insertUsers } from "../../setup/factories";
import {
  aroundStatements,
  beforeStatements,
  failStatements,
} from "../../setup/statements";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("purchase benefit audit", () => {
  const id = "purchase-audit-staff";
  const committed = async () =>
    (await (await getTestDatabase()).query.staffAudit.findMany()).filter(
      (row) => row.appliedAt,
    );

  beforeEach(async () => {
    await resetTables(
      staffAudit,
      storePurchaseTransfer,
      storeEntitlementState,
      storeEntitlementRevocation,
      storeUserIdAlias,
      storePurchase,
      paypalSubscription,
      stripePayment,
      userData,
    );
    await insertUsers([
      {
        userId: id,
        username: id,
        role: "CONTENT",
        staffAuditTracked: true,
        federalStatus: "NORMAL",
        reputationPoints: 100,
        reputationPointsTotal: 100,
      },
    ]);
  });
  for (const store of ["APPLE", "GOOGLE"] as const) {
    it(`${store} rep grant credits staff with committed audit facts`, async () => {
      const db = await getTestDatabase();
      const grant = {
        userId: id,
        transactionId: `private-${store}-reps`,
        productId: "tnr_reps_tier1",
        store,
        isSandbox: false,
        purchasedAt: new Date(),
        raw: {},
      };
      expect(await grantStorePurchase(db, grant)).toEqual({ status: "granted" });
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
          ?.reputationPoints,
      ).toBe(108);
      expect(await committed()).not.toHaveLength(0);
      expect(await grantStorePurchase(db, grant)).toEqual({ status: "duplicate" });
      expect(await committed()).toEqual([
        expect.objectContaining({
          kind: "PURCHASE_BENEFIT",
          actorId: null,
          actorName: "Game system",
          targetId: id,
          isPublic: true,
          changes: [
            { field: "reputationPoints", effect: "delta", before: null, after: 8 },
          ],
        }),
      ]);
      expect(JSON.stringify(await committed())).not.toContain(`private-${store}`);
    });
    it(`${store} subscription grant gives staff GOLD with committed audit facts`, async () => {
      const db = await getTestDatabase();
      const grant = {
        userId: id,
        transactionId: `private-${store}-federal`,
        productId: store === "APPLE" ? "tnr_federal_gold" : "tnr_federal_gold:monthly",
        store,
        isSandbox: false,
        purchasedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
        raw: {},
      };
      expect(await grantStorePurchase(db, grant)).toEqual({ status: "granted" });
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
          ?.federalStatus,
      ).toBe("GOLD");
      expect(await committed()).not.toHaveLength(0);
    });
  }
  it("PayPal subscription upgrade debits and promotes staff with committed audit facts", async () => {
    const db = await getTestDatabase();
    await db.insert(paypalSubscription).values({
      id: "paypal-upgrade",
      subscriptionId: "private-paypal",
      createdById: id,
      affectedUserId: id,
      federalStatus: "NORMAL",
      status: "ACTIVE",
    });
    expect(
      (
        await (
          await callerFor(paypalRouter, id)
        ).upgradeSubscription({ userId: id, plan: "SILVER" })
      ).success,
    ).toBe(true);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("SILVER");
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.reputationPoints,
    ).toBe(80);
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "PURCHASE_BENEFIT",
      actorId: id,
      targetId: id,
      isPublic: true,
    });
    expect(rows[0]?.changes).toEqual(
      expect.arrayContaining([
        {
          field: "reputationPoints",
          party: "actor",
          effect: "price",
          before: null,
          after: 20,
        },
        { field: "federalStatus", party: "target", before: "NORMAL", after: "SILVER" },
      ]),
    );
    expect(JSON.stringify(rows)).not.toContain("private-");
    const period = await db.query.paypalSubscription.findFirst();
    expect(
      rows[0]?.changes.find((change) => change.field === "supportExpiresAt")?.after,
    ).toBe(
      new Date(
        period!.updatedAt.getTime() + PAYPAL_PAID_PERIOD_DAYS * 86400000,
      ).toISOString(),
    );
  });
  it("Stripe subscription upgrade debits and promotes staff with committed audit facts", async () => {
    const db = await getTestDatabase();
    await db.insert(stripePayment).values({
      id: "private-stripe",
      checkoutId: "private-checkout",
      createdById: id,
      affectedUserId: id,
      federalStatus: "NORMAL",
      amountCents: 500,
      reputationPoints: 0,
      purchasedAt: new Date(),
      grantedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
    });
    expect(
      (await upgradeStripeFederalWithReps(db, id, "NORMAL", "SILVER")).success,
    ).toBe(true);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("SILVER");
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.reputationPoints,
    ).toBe(80);
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "PURCHASE_BENEFIT",
      actorId: id,
      targetId: id,
      isPublic: true,
    });
    expect(rows[0]?.changes).toEqual(
      expect.arrayContaining([
        {
          field: "reputationPoints",
          party: "actor",
          effect: "price",
          before: null,
          after: 20,
        },
        { field: "federalStatus", party: "target", before: "NORMAL", after: "SILVER" },
      ]),
    );
    expect(JSON.stringify(rows)).not.toContain("private-");
  });

  it("native extension increases coverage with committed audit facts", async () => {
    const db = await getTestDatabase();
    const purchasedAt = new Date();
    const expiresAt = new Date(Date.now() + 86400000);
    await grantStorePurchase(db, {
      userId: id,
      transactionId: "private-extension",
      productId: "tnr_federal_gold",
      store: "APPLE",
      isSandbox: false,
      purchasedAt,
      expiresAt,
      raw: {},
    });
    const nextExpiry = new Date(Date.now() + 3 * 86400000);
    await extendStoreSubscription(db, {
      userId: id,
      store: "APPLE",
      productId: "tnr_federal_gold",
      expirationAt: nextExpiry,
      transactionId: "private-extension",
      isSandbox: false,
    });
    expect((await db.query.storePurchase.findFirst())?.expiresAt?.getTime()).toBe(
      nextExpiry.getTime(),
    );
    expect(await committed()).toHaveLength(3);
    await extendStoreSubscription(db, {
      userId: id,
      store: "APPLE",
      productId: "tnr_federal_gold",
      expirationAt: nextExpiry,
      transactionId: "private-extension",
      isSandbox: false,
    });
    expect(await committed()).toHaveLength(3);
    expect(
      (await committed()).filter((row) =>
        row.changes.some(
          (change) =>
            change.field === "supportExpiresAt" &&
            change.after === nextExpiry.toISOString(),
        ),
      ),
    ).toHaveLength(1);
  });
  it("native ownership transfer gives another staff account GOLD with committed audit facts", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "source", username: "source", federalStatus: "NONE" },
    ]);
    await grantStorePurchase(db, {
      userId: "source",
      transactionId: "private-transferred",
      productId: "tnr_federal_gold",
      store: "APPLE",
      isSandbox: false,
      purchasedAt: new Date(Date.now() - 60000),
      expiresAt: new Date(Date.now() + 86400000),
      raw: {},
    });
    expect(
      (
        await transferStorePurchases(db, {
          eventId: "private-transfer-event",
          fromUserIds: ["source"],
          toUserIds: [id],
          store: "APPLE",
          isSandbox: false,
          occurredAt: new Date(),
        })
      ).rowsAffected,
    ).toBe(1);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("GOLD");
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "source") }))
        ?.federalStatus,
    ).toBe("NONE");
    expect((await db.query.storePurchase.findFirst())?.userId).toBe(id);
    expect(
      (await committed()).filter(
        (row) => row.actorId === "source" && row.targetId === id,
      ),
    ).toEqual([
      expect.objectContaining({
        changes: [
          {
            field: "subscriptionStatus",
            party: "actor",
            before: "OWNED",
            after: "TRANSFERRED",
          },
          {
            field: "subscriptionStatus",
            party: "target",
            before: null,
            after: "OWNED",
          },
        ],
      }),
    ]);
    expect(JSON.stringify(await committed())).not.toContain("private-");
    const count = (await committed()).length;
    await transferStorePurchases(db, {
      eventId: "private-transfer-event",
      fromUserIds: ["source"],
      toUserIds: [id],
      store: "APPLE",
      isSandbox: false,
      occurredAt: new Date(),
    });
    expect(await committed()).toHaveLength(count);
  });
  for (const granted of [false, true])
    it(`registration ledger restores ${granted ? "already delivered" : "pending"} native coverage with committed audit facts`, async () => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ federalStatus: "NONE" })
        .where(eq(userData.userId, id));
      await db.insert(storePurchase).values({
        id: "retained-ledger",
        userId: id,
        originalUserId: id,
        transactionId: "private-returning",
        productId: "tnr_federal_gold",
        store: "APPLE",
        reputationPoints: 0,
        federalStatus: "GOLD",
        isSandbox: false,
        acceptedAt: new Date(),
        grantedAt: granted ? new Date() : null,
        purchasedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
        rawData: {},
      });
      await settleRecordedLedger(db, id);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
          ?.federalStatus,
      ).toBe("GOLD");
      expect((await db.query.storePurchase.findFirst())?.grantedAt).not.toBeNull();
      expect(await committed()).toHaveLength(granted ? 1 : 2);
      await settleRecordedLedger(db, id);
      expect(await committed()).toHaveLength(granted ? 1 : 2);
    });

  const repGrant = () => ({
    userId: id,
    transactionId: "private-rep-claim",
    productId: "tnr_reps_tier1",
    store: "APPLE" as const,
    isSandbox: false,
    purchasedAt: new Date(),
    raw: { proof: "private-proof" },
  });
  const federalGrant = () => ({
    ...repGrant(),
    productId: "tnr_federal_gold",
    expiresAt: new Date(Date.now() + 86400000),
  });

  it("publishes a parallel reputation claim exactly once", async () => {
    const db = await getTestDatabase();
    const grant = repGrant();
    const results = await Promise.all([
      grantStorePurchase(db, grant),
      grantStorePurchase(db, grant),
    ]);
    expect(results.map((row) => row.status).sort()).toEqual(["duplicate", "granted"]);
    expect(await committed()).toHaveLength(1);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.reputationPoints,
    ).toBe(108);
  });
  it("leaves failed reputation grants unpublished and finishes them on retry", async () => {
    const db = await getTestDatabase();
    const grant = repGrant();
    await expect(
      grantStorePurchase(
        failStatements(db, storePurchase, 1, { operations: ["execute"] }),
        grant,
      ),
    ).rejects.toThrow();
    expect(await committed()).toHaveLength(0);
    expect((await db.query.storePurchase.findFirst())?.grantedAt).toBeNull();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.reputationPoints,
    ).toBe(100);
    expect(await grantStorePurchase(db, grant)).toEqual({ status: "granted" });
    expect(await committed()).toHaveLength(1);
  });
  it("rolls benefit publication back with an enclosing transaction", async () => {
    const db = await getTestDatabase();
    await expect(
      db.transaction(async (tx) => {
        await grantStorePurchase(tx, repGrant());
        throw new Error("rollback");
      }),
    ).rejects.toThrow("rollback");
    expect(await committed()).toHaveLength(0);
    expect(await db.query.storePurchase.findMany()).toHaveLength(0);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.reputationPoints,
    ).toBe(100);
  });
  it("records renewal coverage without inventing another effective tier change", async () => {
    const db = await getTestDatabase();
    const first = federalGrant();
    await grantStorePurchase(db, first);
    await grantStorePurchase(db, {
      ...first,
      transactionId: "private-renewal",
      expiresAt: new Date(Date.now() + 2 * 86400000),
    });
    expect(await committed()).toHaveLength(3);
    expect(
      (await committed())
        .flatMap((row) => row.changes)
        .filter((change) => change.field === "federalStatus"),
    ).toEqual([{ field: "federalStatus", before: "NORMAL", after: "GOLD" }]);
  });
  it("records a native expiry's actual downgrade and deduplicates replay", async () => {
    const db = await getTestDatabase();
    const grant = federalGrant();
    await grantStorePurchase(db, grant);
    const scope = {
      eventId: "private-expiration",
      store: "APPLE" as const,
      isSandbox: false,
      transactionId: grant.transactionId,
      occurredAt: new Date(),
    };
    await revokeFederalStatus(db, id, scope);
    await revokeFederalStatus(db, id, scope);
    expect(
      (await committed())
        .flatMap((row) => row.changes)
        .filter((change) => change.field === "federalStatus"),
    ).toEqual(
      expect.arrayContaining([
        { field: "federalStatus", before: "NORMAL", after: "GOLD" },
        { field: "federalStatus", before: "GOLD", after: "NONE" },
      ]),
    );
  });
  it("does not publish unaccepted sandbox benefits", async () => {
    const db = await getTestDatabase();
    const saved = env.STORE_SANDBOX_USER_IDS;
    env.STORE_SANDBOX_USER_IDS = "";
    try {
      expect(
        (await grantStorePurchase(db, { ...federalGrant(), isSandbox: true })).status,
      ).toBe("ignored");
      expect(await committed()).toHaveLength(0);
    } finally {
      env.STORE_SANDBOX_USER_IDS = saved;
    }
  });
  it("keeps receipts durable for a retired identity without claiming live benefits", async () => {
    const db = await getTestDatabase();
    await retireStoreUserId(db, id);
    await db.delete(userData).where(eq(userData.userId, id));
    expect((await grantStorePurchase(db, repGrant())).status).toBe("ignored");
    expect(await db.query.storePurchase.findMany()).toHaveLength(1);
    expect(await committed()).toHaveLength(0);
  });
  it("rejects publication when retirement races the guarded claim", async () => {
    const db = await getTestDatabase();
    const racing = beforeStatements(
      db,
      storePurchase,
      [
        async () => {
          await retireStoreUserId(db, id);
        },
      ],
      { operations: ["execute"] },
    );
    await expect(grantStorePurchase(racing, repGrant())).rejects.toThrow();
    expect(await committed()).toHaveLength(0);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.reputationPoints,
    ).toBe(100);
    expect((await db.query.storePurchase.findFirst())?.grantedAt).toBeNull();
  });
  it("captures staff designation committed immediately before admission", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "USER", staffAuditTracked: false })
      .where(eq(userData.userId, id));
    const racing = beforeStatements(
      db,
      staffAudit,
      [
        async () => {
          await db
            .update(userData)
            .set({ role: "CONTENT", staffAuditTracked: true })
            .where(eq(userData.userId, id));
        },
      ],
      { operations: ["execute"] },
    );
    await grantStorePurchase(racing, repGrant());
    expect(await committed()).toEqual([
      expect.objectContaining({ targetRole: "CONTENT", isPublic: true }),
    ]);
  });
  it("does not report identity canonicalization as an ownership transfer", async () => {
    const db = await getTestDatabase();
    const grant = federalGrant();
    await grantStorePurchase(db, grant);
    const count = (await committed()).length;
    await db
      .insert(storeUserIdAlias)
      .values({ oldUserId: "renamed-id", newUserId: id });
    await db
      .update(storePurchase)
      .set({ userId: "renamed-id", originalUserId: "renamed-id" });
    await grantStorePurchase(db, { ...grant, userId: "renamed-id" });
    expect((await db.query.storePurchase.findFirst())?.userId).toBe(id);
    expect(await committed()).toHaveLength(count);
  });
  it("rechecks the strongest paid floor before publishing a tier change", async () => {
    const db = await getTestDatabase();
    const racing = beforeStatements(
      db,
      userData,
      [
        async () => {
          await db.insert(paypalSubscription).values({
            id: "stronger-period",
            subscriptionId: "private-stronger",
            createdById: id,
            affectedUserId: id,
            federalStatus: "DIAMOND",
            status: "ACTIVE",
          });
        },
      ],
      { operations: ["execute"] },
    );
    await grantStorePurchase(racing, federalGrant());
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("DIAMOND");
    expect(
      (await committed())
        .flatMap((row) => row.changes)
        .filter((change) => change.field === "federalStatus"),
    ).toEqual([{ field: "federalStatus", before: "NORMAL", after: "DIAMOND" }]);
  });
  it("retries expiry extension when a live recipient's admitted receipt disappears", async () => {
    const db = await getTestDatabase();
    const grant = federalGrant();
    await grantStorePurchase(db, grant);
    const extension = {
      userId: id,
      store: "APPLE" as const,
      productId: grant.productId,
      transactionId: grant.transactionId,
      isSandbox: false,
      expirationAt: new Date(Date.now() + 3 * 86400000),
    };
    const racing = beforeStatements(
      db,
      storePurchase,
      [
        async () => {
          await db.delete(staffAudit);
        },
      ],
      { operations: ["execute"] },
    );
    await expect(extendStoreSubscription(racing, extension)).rejects.toThrow();
    expect((await db.query.storePurchase.findFirst())?.expiresAt).toEqual(
      grant.expiresAt,
    );
    expect(await committed()).toHaveLength(0);
    await extendStoreSubscription(db, extension);
    expect((await db.query.storePurchase.findFirst())?.expiresAt).toEqual(
      extension.expirationAt,
    );
    expect(await committed()).toHaveLength(1);
  });
  for (const retireSource of [false, true])
    it(`requires ownership publication for a live recipient already at a higher tier (retired source=${retireSource})`, async () => {
      const db = await getTestDatabase();
      await insertUsers([{ userId: "source", username: "source" }]);
      await grantStorePurchase(db, {
        ...federalGrant(),
        userId: "source",
        purchasedAt: new Date(Date.now() - 10000),
      });
      await db
        .update(userData)
        .set({ federalStatus: "DIAMOND" })
        .where(eq(userData.userId, id));
      await db.insert(paypalSubscription).values({
        id: "destination-paid-floor",
        subscriptionId: "private-destination-floor",
        createdById: id,
        affectedUserId: id,
        federalStatus: "DIAMOND",
        status: "ACTIVE",
      });
      if (retireSource) {
        await retireStoreUserId(db, "source");
        await db.delete(userData).where(eq(userData.userId, "source"));
      }
      await db.delete(staffAudit);
      let checkedLostReceipt = false;
      const racing = aroundStatements(
        db,
        storePurchase,
        async (run) => {
          if (checkedLostReceipt) return await run();
          checkedLostReceipt = true;
          await db.delete(staffAudit);
          const result = await run();
          expect((await db.query.storePurchase.findFirst())?.userId).toBe("source");
          return result;
        },
        { operations: ["execute"] },
      );
      await transferStorePurchases(racing, {
        eventId: "private-ownership-transfer",
        fromUserIds: ["source"],
        toUserIds: [id],
        store: "APPLE",
        isSandbox: false,
        occurredAt: new Date(),
      });
      expect(checkedLostReceipt).toBe(true);
      expect((await db.query.storePurchase.findFirst())?.userId).toBe(id);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
          ?.federalStatus,
      ).toBe("DIAMOND");
      const received = (await committed()).filter((row) => row.targetId === id);
      expect(received).toHaveLength(1);
      expect(received[0]).toMatchObject({
        actorId: retireSource ? null : "source",
        actorName: retireSource ? "Game system" : "source",
        changes: expect.arrayContaining([
          {
            field: "subscriptionStatus",
            party: "target",
            before: null,
            after: "OWNED",
          },
        ]),
      });
      expect(
        received
          .flatMap((row) => row.changes)
          .some((change) => change.field === "federalStatus"),
      ).toBe(false);
      expect(JSON.stringify(received)).not.toContain("private-");
    });
  it("keeps ownership moves durable when the receiving character is retired", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "source", username: "source" }]);
    await grantStorePurchase(db, {
      ...federalGrant(),
      userId: "source",
      purchasedAt: new Date(Date.now() - 10000),
    });
    await retireStoreUserId(db, id);
    await db.delete(userData).where(eq(userData.userId, id));
    await db.delete(staffAudit);
    await transferStorePurchases(db, {
      eventId: "private-retired-destination",
      fromUserIds: ["source"],
      toUserIds: [id],
      store: "APPLE",
      isSandbox: false,
      occurredAt: new Date(),
    });
    expect((await db.query.storePurchase.findFirst())?.userId).toBe(id);
    expect((await committed()).filter((row) => row.targetId === id)).toHaveLength(0);
  });
  it("publishes a bulk restoration from an interrupted native grant", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ federalStatus: "NONE" })
      .where(eq(userData.userId, id));
    await expect(
      grantStorePurchase(failStatements(db, staffAudit), federalGrant()),
    ).rejects.toThrow("Statement failed on purpose");
    expect((await db.query.storePurchase.findFirst())?.acceptedAt).not.toBeNull();
    expect((await db.query.storePurchase.findFirst())?.grantedAt).toBeNull();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("NONE");
    expect(await committed()).toHaveLength(0);
    await reconcileFederalStatuses(db);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("GOLD");
    expect(await committed()).toEqual([
      expect.objectContaining({
        kind: "PURCHASE_BENEFIT",
        actorName: "Game system",
        targetId: id,
        isPublic: true,
        changes: [{ field: "federalStatus", before: "NONE", after: "GOLD" }],
      }),
    ]);
    expect((await db.query.storePurchase.findFirst())?.grantedAt).toBeNull();
    await reconcileFederalStatuses(db);
    expect(await committed()).toHaveLength(1);
  });
  it("audits an ordinary candidate designated as staff before the bulk mutation", async () => {
    const db = await getTestDatabase();
    await grantStorePurchase(db, federalGrant());
    await db
      .update(userData)
      .set({ federalStatus: "NONE", role: "USER", staffAuditTracked: false })
      .where(eq(userData.userId, id));
    await db.delete(staffAudit);
    const racing = beforeStatements(
      db,
      userData,
      [
        async () => {
          await db
            .update(userData)
            .set({ role: "CONTENT", staffAuditTracked: true })
            .where(eq(userData.userId, id));
        },
      ],
      { operations: ["execute"] },
    );
    await reconcileFederalStatuses(racing);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, id) }))
        ?.federalStatus,
    ).toBe("GOLD");
    expect(await committed()).toEqual([
      expect.objectContaining({
        targetId: id,
        targetRole: "CONTENT",
        isPublic: true,
        changes: [{ field: "federalStatus", before: "NONE", after: "GOLD" }],
      }),
    ]);
  });
  it("keeps unchanged staff subscriptions in bounded bulk queries without preparing intents", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ federalStatus: "NONE" })
      .where(eq(userData.userId, id));
    const subscribers = Array.from({ length: 50 }, (_, index) => ({
      userId: `unchanged-staff-${index}`,
      username: `unchanged-staff-${index}`,
      role: "CONTENT" as const,
      staffAuditTracked: true,
      federalStatus: "GOLD" as const,
    }));
    await insertUsers(subscribers);
    await db.insert(storePurchase).values(
      subscribers.map((subscriber, index) => ({
        id: `unchanged-receipt-${index}`,
        userId: subscriber.userId,
        originalUserId: subscriber.userId,
        transactionId: `private-unchanged-${index}`,
        productId: "tnr_federal_gold",
        store: "APPLE" as const,
        isSandbox: false,
        reputationPoints: 0,
        federalStatus: "GOLD" as const,
        acceptedAt: new Date(),
        grantedAt: new Date(),
        purchasedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
        rawData: {},
      })),
    );
    let reads = 0;
    let admissions = 0;
    const counting = aroundStatements(
      aroundStatements(
        db,
        userData,
        async (run) => {
          reads++;
          return await run();
        },
        { operations: ["select"] },
      ),
      staffAudit,
      async (run) => {
        admissions++;
        return await run();
      },
      { operations: ["execute"] },
    );
    await reconcileFederalStatuses(counting);
    expect(reads).toBe(2);
    expect(admissions).toBe(0);
    expect(await committed()).toHaveLength(0);
  });
});
