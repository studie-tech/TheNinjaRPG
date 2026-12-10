import { beforeEach, expect, it } from "bun:test";
import { eq, isNotNull } from "drizzle-orm";
import {
  bounty,
  bountySignup,
  clan,
  item,
  paypalSubscription,
  staffApplication,
  staffApplicationApproval,
  staffAudit,
  storeUserIdAlias,
  stripePayment,
  userData,
  userItem,
  village,
  villageStructure,
  warehouseDepositLedger,
  warehouseLog,
  warehouseMember,
  warehouseStock,
} from "@/drizzle/schema";
import { updateBountyForCollect } from "@/queries/bounty";
import {
  executeResultForToBank,
  insertClanBenefitAuditIntents,
  updateClanForPurchaseBoost,
} from "@/queries/clan";
import { renameStaffAuditUser } from "@/queries/staffAudit";
import {
  depositFromStack,
  ensureDepositLedger,
  ensureWarehouseMember,
  setWarehouseApprovalWithAudit,
} from "@/queries/warehouse";
import { applicationsRouter } from "@/server/api/routers/applications";
import { paypalRouter } from "@/server/api/routers/paypal";
import { warehouseRouter } from "@/server/api/routers/warehouse";
import { updateSubscription } from "@/server/utils/paypal/fulfillment";
import { preparePurchaseStaffAudit } from "@/server/utils/purchases/audit";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { grantStripeReceipt } from "@/server/utils/stripe/fulfillment";
import { depositStackWhere } from "@/server/utils/warehouse";
import {
  insertClans,
  insertItems,
  insertUserItems,
  insertUsers,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  beforeStatements,
  inTransactions,
  oneStatementPerTransaction,
} from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

/** Exercise public benefit receipts against the same guarded SQL that delivers their value. */
describeWithDatabase("staff audit economic settlements", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      staffAudit,
      staffApplicationApproval,
      staffApplication,
      storeUserIdAlias,
      stripePayment,
      paypalSubscription,
      villageStructure,
      warehouseLog,
      warehouseDepositLedger,
      warehouseMember,
      warehouseStock,
      bountySignup,
      bounty,
      userItem,
      item,
      clan,
      village,
      userData,
    );
    await insertUsers([
      {
        userId: "staff",
        username: "Staff",
        role: "OWNER",
        clanId: "clan",
        villageId: "village",
        reputationPoints: 100,
      },
      {
        userId: "player",
        username: "Player",
        role: "USER",
        clanId: "clan",
        villageId: "village",
        money: 1000,
        reputationPoints: 100,
      },
    ]);
  });

  const committed = async () =>
    (await getTestDatabase())
      .select()
      .from(staffAudit)
      .where(isNotNull(staffAudit.appliedAt));

  it.each(["PENDING", "APPROVED"] as const)(
    "keeps rejection consistent with application state %s",
    async (state) => {
      const db = await getTestDatabase();
      await db.insert(staffApplication).values({
        id: "application",
        applicantUserId: "player",
        targetRole: "CONTENT",
        state,
        conversationId: "conversation",
      });
      const result = await (await callerFor(applicationsRouter, "staff")).reject({
        id: "application",
      });
      expect(result.success).toBe(state === "PENDING");
      expect((await db.query.staffApplication.findFirst())?.state).toBe(
        state === "PENDING" ? "REJECTED" : "APPROVED",
      );
      expect(await db.query.staffApplicationApproval.findMany()).toHaveLength(
        state === "PENDING" ? 1 : 0,
      );
    },
  );

  it("rejects a clan charge when another staff beneficiary joins after admission", async () => {
    const db = await getTestDatabase();
    await insertClans([{ id: "clan", leaderId: "player", bank: 100 }]);
    await insertClanBenefitAuditIntents(db, {
      actorId: "player",
      clanId: "clan",
      correlationId: "membership-race",
      kind: "CLAN_DEPOSIT",
      changes: [{ field: "clanBank", effect: "delta", before: null, after: 50 }],
    });
    await insertUsers([
      { userId: "new-staff", username: "NewStaff", role: "MODERATOR", clanId: "clan" },
    ]);
    expect(
      (
        await executeResultForToBank(
          db,
          { clanId: "clan", amount: 50 },
          { userId: "player" },
          "membership-race",
        )
      ).rowsAffected,
    ).toBe(0);
    expect((await db.query.clan.findFirst())?.bank).toBe(100);
    expect(await committed()).toHaveLength(0);
  });

  it("does not publish an access revocation without a saved approval", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "village", name: "AuditVillage", kageId: "staff" });
    await ensureWarehouseMember(db, "player");
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "player",
      kind: "WAREHOUSE_ACCESS",
      changes: [],
    });
    expect(
      (
        await setWarehouseApprovalWithAudit(db, id!, {
          userId: "player",
          villageId: "village",
          actorId: "staff",
          approve: false,
          warId: null,
          now: new Date(),
        })
      ).rowsAffected,
    ).toBe(0);
    expect(await committed()).toHaveLength(0);
  });

  it("acknowledges a Stripe renewal for a retired recipient without granting it", async () => {
    const db = await getTestDatabase();
    await retireStoreUserId(db, "staff");
    await db.delete(userData).where(eq(userData.userId, "staff"));
    await grantStripeReceipt(db, {
      id: "retired-renewal",
      checkoutId: "checkout",
      createdById: "player",
      affectedUserId: "staff",
      amountCents: 500,
      reputationPoints: 0,
      federalStatus: "NORMAL",
      purchasedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400_000),
    });
    expect((await db.query.stripePayment.findFirst())?.grantedAt).toBeNull();
    expect(await committed()).toHaveLength(0);
  });

  it("publishes a new PayPal period with a system receipt when its buyer retires", async () => {
    const db = await getTestDatabase();
    const client = inTransactions(db, (tx) =>
      beforeStatements(tx, paypalSubscription, [
        async () => {
          await retireStoreUserId(db, "player");
          await db.delete(userData).where(eq(userData.userId, "player"));
        },
      ]),
    );
    expect(
      (
        await updateSubscription({
          client,
          createdById: "player",
          affectedUserId: "staff",
          subscriptionId: "I-new-buyer-race",
          federalStatus: "GOLD",
          status: "ACTIVE",
          lastPayment: new Date(),
        })
      ).success,
    ).toBe(true);
    expect((await db.query.paypalSubscription.findFirst())?.federalStatus).toBe("GOLD");
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.actorName).toBe("Game system");
  });

  it("retries a PayPal renewal with a system receipt when its buyer retires", async () => {
    const db = await getTestDatabase();
    const paidAt = new Date(Date.now() - 1000);
    await db.insert(paypalSubscription).values({
      id: "buyer-race",
      subscriptionId: "I-buyer-race",
      createdById: "player",
      affectedUserId: "staff",
      federalStatus: "NORMAL",
      status: "ACTIVE",
      updatedAt: new Date(paidAt.getTime() - 40 * 86400_000),
    });
    const client = beforeStatements(db, paypalSubscription, [
      async () => {
        await retireStoreUserId(db, "player");
        await db.delete(userData).where(eq(userData.userId, "player"));
      },
    ]);
    expect(
      (
        await updateSubscription({
          client,
          createdById: "player",
          affectedUserId: "staff",
          subscriptionId: "I-buyer-race",
          federalStatus: "GOLD",
          status: "ACTIVE",
          lastPayment: paidAt,
        })
      ).success,
    ).toBe(true);
    expect((await db.query.paypalSubscription.findFirst())?.federalStatus).toBe("GOLD");
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.actorName).toBe("Game system");
  });

  it("credits a bounty and its public receipt exactly once", async () => {
    const db = await getTestDatabase();
    await db.insert(bounty).values({
      id: "bounty",
      targetUserId: "player",
      creatorUserId: "player",
      claimedByUserId: "staff",
      status: "CLAIMED",
      amountRyo: 500,
      originalAmountRyo: 500,
    });
    await db
      .insert(bountySignup)
      .values({ id: "signup", bountyId: "bounty", hunterUserId: "staff" });
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "staff",
      kind: "BOUNTY_PAYOUT",
      sourceId: "bounty",
      changes: [{ field: "money", effect: "delta", before: null, after: 500 }],
    });
    expect(id).not.toBeNull();
    const before = (await db.query.userData.findFirst({
      where: eq(userData.userId, "staff"),
    }))!.money;
    expect(
      (await updateBountyForCollect(db, "bounty", "staff", new Date(), id!, 500))
        .rowsAffected,
    ).toBeGreaterThan(0);
    expect(
      (await updateBountyForCollect(db, "bounty", "staff", new Date(), id!, 500))
        .rowsAffected,
    ).toBe(0);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "staff") }))
        ?.money,
    ).toBe(before + 500);
    expect(await committed()).toHaveLength(1);
  });

  it("leaves both payout and receipt unapplied when bounty value changed", async () => {
    const db = await getTestDatabase();
    await db.insert(bounty).values({
      id: "bounty",
      targetUserId: "player",
      creatorUserId: "player",
      claimedByUserId: "staff",
      status: "CLAIMED",
      amountRyo: 600,
      originalAmountRyo: 600,
    });
    await db
      .insert(bountySignup)
      .values({ id: "signup", bountyId: "bounty", hunterUserId: "staff" });
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "staff",
      kind: "BOUNTY_PAYOUT",
      changes: [],
    });
    expect(
      (await updateBountyForCollect(db, "bounty", "staff", new Date(), id!, 500))
        .rowsAffected,
    ).toBe(0);
    expect(await committed()).toHaveLength(0);
    expect((await db.query.bounty.findFirst())?.collectedAt).toBeNull();
  });

  it("records a Warehouse deposit in the same statement as stock and copy changes", async () => {
    const db = await getTestDatabase();
    await insertItems([{ id: "material" }]);
    await insertUserItems([
      { id: "copy", userId: "staff", itemId: "material", quantity: 20 },
    ]);
    await db
      .insert(warehouseStock)
      .values({ villageId: "village", itemId: "material", quantity: 0 });
    await ensureDepositLedger(db, "staff", "material");
    const now = new Date();
    const id = await prepareStaffAudit(db, {
      actorId: "staff",
      targetId: "staff",
      kind: "WAREHOUSE_DEPOSIT",
      sourceId: "village",
      changes: [],
      assets: [
        {
          type: "item",
          operation: "remove",
          definitionId: "material",
          instanceId: "copy",
          quantity: 10,
        },
      ],
    });
    const input = {
      auditId: id!,
      userId: "staff",
      itemId: "material",
      villageId: "village",
      userItemId: "copy",
      nextQuantity: 10,
      credited: 12,
      now,
      cooldownStart: new Date(0),
      expected: { withdrawnUnits: 0, bonusCarry: 0 },
      next: { withdrawnUnits: 0, bonusCarry: 0 },
      stackWhere: depositStackWhere({
        userId: "staff",
        userItemId: "copy",
        expectedQuantity: 20,
        now,
      }),
    };
    expect((await depositFromStack(db, input)).rowsAffected).toBeGreaterThan(0);
    expect((await depositFromStack(db, input)).rowsAffected).toBe(0);
    expect((await db.query.warehouseStock.findFirst())?.quantity).toBe(12);
    expect((await db.query.userItem.findFirst())?.quantity).toBe(10);
    expect(await committed()).toHaveLength(1);
  });

  it("publishes actual staff Warehouse delivery copies and their granted quantities", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "village", name: "Village", sector: 1, kageId: "player" });
    await db.insert(villageStructure).values({
      id: "warehouse",
      villageId: "village",
      name: "Warehouse",
      route: "/warehouse",
      image: "warehouse.png",
      level: 1,
    });
    await db.update(userData).set({ sector: 1 }).where(eq(userData.userId, "staff"));
    await insertItems([
      {
        id: "material",
        name: "Iron",
        canStack: true,
        warehouseItem: true,
        villageId: "village",
        stackSize: 100,
      },
    ]);
    await insertUserItems([
      { id: "existing", userId: "staff", itemId: "material", quantity: 5 },
    ]);
    await db
      .insert(warehouseStock)
      .values({ villageId: "village", itemId: "material", quantity: 100 });
    const serial = oneStatementPerTransaction(db);
    const result = await callerForDatabase(
      warehouseRouter,
      "staff",
      serial.client,
    ).withdraw({
      itemId: "material",
      quantity: 2,
    });
    expect(serial.overlaps).toEqual([]);
    expect(result.success).toBe(true);
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "WAREHOUSE_WITHDRAWAL", isPublic: true });
    expect(rows[0]?.assets).toContainEqual(
      expect.objectContaining({
        instanceId: "existing",
        definitionId: "material",
        operation: "grant",
        quantity: 2,
      }),
    );
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "existing") }))
        ?.quantity,
    ).toBe(7);
  });

  it("guards Warehouse access against leadership changing before the write", async () => {
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "village", name: "Village", sector: 1, kageId: "player" });
    await ensureWarehouseMember(db, "staff");
    const id = await prepareStaffAudit(db, {
      actorId: "player",
      targetId: "staff",
      kind: "WAREHOUSE_ACCESS",
      changes: [{ field: "warehouseAccess", before: null, after: "approved" }],
    });
    await db.update(village).set({ kageId: "staff" }).where(eq(village.id, "village"));
    expect(
      (
        await setWarehouseApprovalWithAudit(db, id!, {
          userId: "staff",
          villageId: "village",
          actorId: "player",
          approve: true,
          warId: null,
          now: new Date(),
        })
      ).rowsAffected,
    ).toBe(0);
    expect((await db.query.warehouseMember.findFirst())?.approvedAt).toBeNull();
    expect(await committed()).toHaveLength(0);
  });

  it("makes an ordinary member's shared clan deposit visible to staff beneficiaries", async () => {
    const db = await getTestDatabase();
    await insertClans([{ id: "clan", leaderId: "player", bank: 100 }]);
    await insertClanBenefitAuditIntents(db, {
      actorId: "player",
      clanId: "clan",
      correlationId: "deposit",
      kind: "CLAN_DEPOSIT",
      changes: [{ field: "clanBank", effect: "delta", before: null, after: 50 }],
    });
    expect(
      (
        await executeResultForToBank(
          db,
          { clanId: "clan", amount: 50 },
          { userId: "player" },
          "deposit",
        )
      ).rowsAffected,
    ).toBeGreaterThan(0);
    const rows = await committed();
    expect(rows.find((row) => row.targetId === "staff")).toMatchObject({
      isPublic: true,
      sourceId: "clan",
    });
    expect((await db.query.clan.findFirst())?.bank).toBe(150);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "player") }))
        ?.money,
    ).toBe(950);
  });

  it("records shared boost benefits and refuses a repeat spend", async () => {
    const db = await getTestDatabase();
    await insertClans([{ id: "clan", leaderId: "player", bank: 1000 }]);
    await insertClanBenefitAuditIntents(db, {
      actorId: "player",
      clanId: "clan",
      correlationId: "boost",
      kind: "CLAN_BOOST",
      changes: [{ field: "clanBoost", before: null, after: "trainingBoost" }],
    });
    const run = () =>
      updateClanForPurchaseBoost(
        db,
        { boostType: "trainingBoost" },
        100,
        { id: "clan" },
        0,
        "player",
        "boost",
      );
    expect((await run()).rowsAffected).toBeGreaterThan(0);
    expect((await run()).rowsAffected).toBe(0);
    expect((await committed()).find((row) => row.targetId === "staff")?.isPublic).toBe(
      true,
    );
    expect((await db.query.clan.findFirst())?.bank).toBe(900);
  });

  it("records reputation-funded subscription gifts without exposing payment metadata", async () => {
    const result = await (await callerFor(paypalRouter, "player")).subscribeWithReps({
      expectedUserId: "player",
      userId: "staff",
      status: "NORMAL",
    });
    expect(result.success).toBe(true);
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorId: "player",
      targetId: "staff",
      kind: "PURCHASE_GIFT",
      isPublic: true,
      sourceId: null,
    });
    expect(rows[0]?.changes).toContainEqual({
      field: "federalStatus",
      party: "target",
      before: "NONE",
      after: "NORMAL",
    });
  });

  it("publishes a Stripe benefit only once across duplicate confirmed deliveries", async () => {
    const db = await getTestDatabase();
    const receipt = {
      id: "pi_private_provider_reference",
      checkoutId: "checkout_private_reference",
      createdById: "player",
      affectedUserId: "staff",
      amountCents: 500,
      reputationPoints: 0,
      federalStatus: "NORMAL" as const,
      purchasedAt: new Date(),
      expiresAt: new Date(Date.now() + 86400_000),
    };
    await grantStripeReceipt(db, receipt);
    await grantStripeReceipt(db, receipt);
    const rows = await committed();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.kind).toBe("PURCHASE_GIFT");
    expect(JSON.stringify(rows)).not.toContain("private_provider_reference");
    expect(JSON.stringify(rows)).not.toContain("private_reference");
  });

  it("records each changed PayPal paid period once and leaves duplicate reconciliation quiet", async () => {
    const db = await getTestDatabase();
    const input = {
      client: db,
      createdById: "player",
      affectedUserId: "staff",
      subscriptionId: "I-private-provider-reference",
      federalStatus: "NORMAL" as const,
      status: "ACTIVE",
      lastPayment: new Date(),
    };
    expect((await updateSubscription(input)).success).toBe(true);
    expect((await updateSubscription(input)).success).toBe(true);
    expect(await committed()).toHaveLength(1);
    const rows = await committed();
    expect(JSON.stringify(rows)).not.toContain("private-provider-reference");
  });

  it.each([false, true])(
    "retains confirmed PayPal coverage for a retired recipient (existing period=%s)",
    async (existing) => {
      const db = await getTestDatabase();
      const paidAt = new Date(Date.now() - 1000);
      if (existing)
        await db.insert(paypalSubscription).values({
          id: "retired-period",
          subscriptionId: "I-retired-recipient",
          createdById: "player",
          affectedUserId: "staff",
          federalStatus: "NORMAL",
          status: "ACTIVE",
          updatedAt: new Date(paidAt.getTime() - 40 * 86400_000),
        });
      await retireStoreUserId(db, "staff");
      await db.delete(userData).where(eq(userData.userId, "staff"));
      const input = {
        client: db,
        createdById: "player",
        affectedUserId: "staff",
        subscriptionId: "I-retired-recipient",
        federalStatus: "GOLD" as const,
        status: "ACTIVE",
        lastPayment: paidAt,
      };
      expect((await updateSubscription(input)).success).toBe(true);
      expect((await updateSubscription(input)).success).toBe(true);
      expect(await db.query.paypalSubscription.findMany()).toEqual([
        expect.objectContaining({
          createdById: "player",
          affectedUserId: "staff",
          federalStatus: "GOLD",
          updatedAt: paidAt,
        }),
      ]);
      expect(await committed()).toHaveLength(0);
    },
  );

  it("retains paid coverage while its recipient has not created a character", async () => {
    const db = await getTestDatabase();
    const paidAt = new Date(Date.now() - 1000);
    expect(
      (
        await updateSubscription({
          client: db,
          createdById: "player",
          affectedUserId: "not-created",
          subscriptionId: "I-before-registration",
          federalStatus: "SILVER",
          status: "ACTIVE",
          lastPayment: paidAt,
        })
      ).success,
    ).toBe(true);
    expect(await db.query.paypalSubscription.findFirst()).toMatchObject({
      affectedUserId: "not-created",
      federalStatus: "SILVER",
      updatedAt: paidAt,
    });
    expect(await committed()).toHaveLength(0);
  });

  it.each([false, true])(
    "keeps paid terms when recipient retirement races audit admission (existing period=%s)",
    async (existing) => {
      const db = await getTestDatabase();
      const paidAt = new Date(Date.now() - 1000);
      if (existing)
        await db.insert(paypalSubscription).values({
          id: "race-period",
          subscriptionId: "I-retirement-race",
          createdById: "player",
          affectedUserId: "staff",
          federalStatus: "NORMAL",
          status: "ACTIVE",
          updatedAt: new Date(paidAt.getTime() - 40 * 86400_000),
        });
      const retire = async () => {
        await retireStoreUserId(db, "staff");
        await db.delete(userData).where(eq(userData.userId, "staff"));
      };
      const client = existing
        ? beforeStatements(db, paypalSubscription, [retire])
        : inTransactions(db, (tx) =>
            beforeStatements(tx, paypalSubscription, [retire]),
          );
      const input = {
        client,
        createdById: "player",
        affectedUserId: "staff",
        subscriptionId: "I-retirement-race",
        federalStatus: "GOLD" as const,
        status: "ACTIVE",
        lastPayment: paidAt,
      };
      expect((await updateSubscription(input)).success).toBe(true);
      expect(await db.query.paypalSubscription.findMany()).toEqual([
        expect.objectContaining({ federalStatus: "GOLD", updatedAt: paidAt }),
      ]);
      expect(await committed()).toHaveLength(0);
      expect((await updateSubscription({ ...input, client: db })).success).toBe(true);
      expect(await committed()).toHaveLength(0);
    },
  );

  it("preserves renamed ownership after admission and lets the canonical retry publish once", async () => {
    const db = await getTestDatabase();
    const previousPaidAt = new Date(Date.now() - 40 * 86400_000);
    await db.insert(paypalSubscription).values({
      id: "rename-period",
      subscriptionId: "I-rename-race",
      createdById: "player",
      affectedUserId: "staff",
      federalStatus: "NORMAL",
      status: "ACTIVE",
      updatedAt: previousPaidAt,
    });
    const client = beforeStatements(db, paypalSubscription, [
      async () => {
        await db
          .insert(storeUserIdAlias)
          .values({ oldUserId: "staff", newUserId: "renamed-staff" });
        await db
          .update(userData)
          .set({ userId: "renamed-staff" })
          .where(eq(userData.userId, "staff"));
        await db
          .update(paypalSubscription)
          .set({ affectedUserId: "renamed-staff" })
          .where(eq(paypalSubscription.id, "rename-period"));
        await renameStaffAuditUser(db, "staff", "renamed-staff");
      },
    ]);
    const input = {
      client,
      createdById: "player",
      affectedUserId: "staff",
      subscriptionId: "I-rename-race",
      federalStatus: "GOLD" as const,
      status: "ACTIVE",
      lastPayment: new Date(Date.now() - 1000),
    };
    expect((await updateSubscription(input)).success).toBe(false);
    expect(await db.query.paypalSubscription.findFirst()).toMatchObject({
      affectedUserId: "renamed-staff",
      federalStatus: "NORMAL",
      updatedAt: previousPaidAt,
    });
    expect(await committed()).toHaveLength(0);
    expect(
      (
        await updateSubscription({
          ...input,
          client: db,
          affectedUserId: "renamed-staff",
        })
      ).success,
    ).toBe(true);
    expect(await committed()).toHaveLength(1);
    expect((await committed())[0]?.targetId).toBe("renamed-staff");
  });

  it("does not swallow an unexpected missing audit receipt for a live paid recipient", async () => {
    const db = await getTestDatabase();
    const client = inTransactions(db, (tx) =>
      beforeStatements(tx, staffAudit, [
        async () => {
          await db.delete(staffAudit);
        },
      ]),
    );
    await expect(
      updateSubscription({
        client,
        createdById: "player",
        affectedUserId: "staff",
        subscriptionId: "I-audit-mismatch",
        federalStatus: "GOLD",
        status: "ACTIVE",
        lastPayment: new Date(Date.now() - 1000),
      }),
    ).rejects.toThrow("receipt did not match");
    expect(await db.query.paypalSubscription.findMany()).toHaveLength(0);
    expect(await committed()).toHaveLength(0);
  });

  it("uses an explicit system receipt when a confirmed gift's buyer has retired", async () => {
    const db = await getTestDatabase();
    const id = await preparePurchaseStaffAudit(db, {
      actorId: "deleted-buyer",
      targetId: "staff",
      kind: "PURCHASE_GIFT",
      changes: [
        { field: "reputationPoints", effect: "delta", before: null, after: 10 },
      ],
    });
    expect(id).not.toBeNull();
    expect(
      await db.query.staffAudit.findFirst({ where: eq(staffAudit.id, id!) }),
    ).toMatchObject({ actorId: null, actorName: "Game system", targetId: "staff" });
  });
});
