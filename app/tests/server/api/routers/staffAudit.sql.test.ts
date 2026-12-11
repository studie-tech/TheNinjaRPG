import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { BLOODLINE_SWAP_FREE_DAYS, UserRoles } from "@/drizzle/constants";
import {
  actionLog,
  auctionBid,
  auctionListing,
  auctionOffer,
  bankTransfers,
  paypalSubscription,
  paypalTransaction,
  recruitmentRewards,
  recruitRankMilestone,
  ryoTrade,
  staffApplication,
  storePurchase,
  storePurchaseTransfer,
  stripePayment,
  userData,
  userRewards,
  warehouseLog,
  webStoreOrder,
} from "@/drizzle/schema";
import { insertActionLogForSwapBloodline } from "@/queries/bloodline";
import { staffAuditRouter } from "@/server/api/routers/staffAudit";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const at = new Date("2026-12-08T10:00:00Z");
const input = { participantId: "staff" };
const caller = async (id = "viewer") =>
  callerForDatabase(staffAuditRouter, id, await getTestDatabase());

describeWithDatabase("existing staff audit records", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      actionLog,
      auctionBid,
      auctionListing,
      auctionOffer,
      bankTransfers,
      paypalSubscription,
      paypalTransaction,
      recruitmentRewards,
      recruitRankMilestone,
      ryoTrade,
      staffApplication,
      storePurchase,
      storePurchaseTransfer,
      stripePayment,
      userRewards,
      warehouseLog,
      webStoreOrder,
      userData,
    );
    await insertUsers([
      { userId: "viewer", username: "Viewer", role: "OWNER" },
      { userId: "staff", username: "StaffMember", role: "CONTENT" },
      { userId: "player", username: "Player", role: "USER" },
      { userId: "designated", username: "Designated", staffAccount: true },
    ]);
  });

  it("rejects anonymous viewers and USER roles even on designated staff accounts", async () => {
    for (const id of ["", "player", "designated"]) {
      const client = await caller(id);
      await expect(client.getSubjects()).rejects.toMatchObject({
        code: id ? "FORBIDDEN" : "UNAUTHORIZED",
      });
      await expect(client.getEvents(input)).rejects.toMatchObject({
        code: id ? "FORBIDDEN" : "UNAUTHORIZED",
      });
    }
  });
  it.each(UserRoles.filter((role) => role !== "USER"))(
    "authorizes current %s and immediately revokes access after demotion",
    async (role) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ role }).where(eq(userData.userId, "viewer"));
      const client = await caller();
      expect(await client.getSubjects()).toHaveLength(3);
      expect((await client.getEvents(input)).data).toEqual([]);
      await db
        .update(userData)
        .set({ role: "USER" })
        .where(eq(userData.userId, "viewer"));
      await expect(client.getEvents(input)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    },
  );
  it("lists zero-event staff, designated accounts and verifiable former appointees", async () => {
    const db = await getTestDatabase();
    await db.insert(staffApplication).values({
      id: "approval",
      conversationId: "conversation",
      applicantUserId: "player",
      targetRole: "CONTENT",
      state: "APPROVED",
    });
    expect((await (await caller()).getSubjects()).map((row) => row.userId)).toEqual([
      "designated",
      "player",
      "staff",
      "viewer",
    ]);
    expect(
      (await (await caller()).getEvents({ participantId: "missing" })).data,
    ).toEqual([]);
  });
  it("merges incoming and outgoing sources and preserves indistinguishable transfer counts", async () => {
    const db = await getTestDatabase();
    await db.insert(bankTransfers).values([
      { senderId: "player", receiverId: "staff", amount: 10, createdAt: at },
      { senderId: "player", receiverId: "staff", amount: 10, createdAt: at },
      { senderId: "staff", receiverId: "player", amount: 20, createdAt: at },
    ]);
    await db.insert(userRewards).values({
      id: "reward",
      awardedById: "player",
      receiverId: "staff",
      reputationAmount: 5,
      moneyAmount: 7,
      reason: "PRIVATE SUPPORT REASON",
      createdAt: at,
    });
    await db.insert(warehouseLog).values({
      id: "warehouse",
      userId: "staff",
      villageId: "village",
      itemId: "item",
      type: "RESERVE",
      quantity: 3,
      createdAt: at,
    });
    const data = (await (await caller()).getEvents(input)).data;
    expect(data).toHaveLength(4);
    expect(
      data.find((row) => row.source === "BankTransfers" && row.actorId === "player")
        ?.details,
    ).toContainEqual({ label: "Identical records", value: "2" });
    expect(data.find((row) => row.source === "WarehouseLog")?.status).toBe("RESERVE");
    expect(JSON.stringify(data)).not.toContain("PRIVATE SUPPORT REASON");
    expect(data.find((row) => row.source === "UserRewards")?.targetName).toBe(
      "StaffMember",
    );
  });
  it.each(["newest", "oldest"] as const)(
    "paginates tied timestamps across sources and bank tuple keys without repeats (%s)",
    async (order) => {
      const db = await getTestDatabase();
      await db.insert(actionLog).values(
        ["A2", "a1", "B"].map((id) => ({
          id,
          userId: "staff",
          tableName: "user",
          changes: [],
          createdAt: at,
        })),
      );
      await db.insert(bankTransfers).values(
        [1, 2, 3].map((amount) => ({
          senderId: "staff",
          receiverId: "player",
          amount,
          createdAt: at,
        })),
      );
      await db.insert(userRewards).values({
        id: "reward",
        awardedById: "staff",
        receiverId: "player",
        reason: "private",
        createdAt: at,
      });
      const client = await caller();
      const ids: string[] = [];
      let cursor: Awaited<ReturnType<typeof client.getEvents>>["nextCursor"] = null;
      do {
        const page = await client.getEvents({ ...input, order, limit: 2, cursor });
        ids.push(...page.data.map((row) => row.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(ids).toHaveLength(7);
      expect(new Set(ids).size).toBe(7);
      expect(ids.slice(0, 3)).toEqual(
        order === "oldest"
          ? ["ActionLog:A2", "ActionLog:B", "ActionLog:a1"]
          : ["ActionLog:a1", "ActionLog:B", "ActionLog:A2"],
      );
    },
  );
  it.each(["newest", "oldest"] as const)(
    "pages across distinct timestamps in %s order",
    async (order) => {
      const db = await getTestDatabase();
      await db.insert(actionLog).values(
        [0, 1, 2].map((n) => ({
          id: "time-" + n,
          userId: "staff",
          tableName: "user",
          changes: [],
          createdAt: new Date(at.getTime() + n * 1000),
        })),
      );
      const client = await caller();
      const first = await client.getEvents({ ...input, order, limit: 1 });
      const second = await client.getEvents({
        ...input,
        order,
        limit: 1,
        cursor: first.nextCursor,
      });
      expect(first.data[0]?.sourceId).toBe(order === "oldest" ? "time-0" : "time-2");
      expect(second.data[0]?.sourceId).toBe("time-1");
      expect(second.nextCursor).not.toBeNull();
    },
  );
  it("filters literal record IDs and inclusive UTC dates without probing private reasons", async () => {
    const db = await getTestDatabase();
    await db.insert(actionLog).values([
      {
        id: "audit_one",
        userId: "staff",
        changes: ['Updated: {"role":"CONTENT","email":"SECRET"}'],
        relatedMsg: "HIDDEN_REVIEW_REASON",
        createdAt: at,
      },
      { id: "auditXone", userId: "staff", changes: [], createdAt: at },
    ]);
    const client = await caller();
    const filtered = await client.getEvents({
      ...input,
      search: "audit_one",
      startDate: "2026-12-08",
      endDate: "2026-12-08",
    });
    expect(filtered.data.map((row) => row.sourceId)).toEqual(["audit_one"]);
    expect(JSON.stringify(filtered)).not.toContain("SECRET");
    expect(
      (await client.getEvents({ ...input, search: "HIDDEN_REVIEW_REASON" })).data,
    ).toEqual([]);
    expect(
      (await client.getEvents({ ...input, startDate: "2026-12-09" })).data,
    ).toEqual([]);
    await expect(
      client.getEvents({ ...input, startDate: "2026-12-10", endDate: "2026-12-08" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("retains recorded game references without publishing private evidence references", async () => {
    const db = await getTestDatabase();
    await insertActionLogForSwapBloodline(
      db,
      { userId: "staff" },
      "SILVER",
      { id: "known-game-bloodline" },
      { avatarLight: null },
    );
    await db.insert(actionLog).values({
      id: "private-evidence",
      userId: "staff",
      tableName: "accountSecurity",
      relatedId: "PRIVATE_EVIDENCE_REFERENCE",
      changes: [],
    });
    const client = await caller();
    const bloodline = await client.getEvents({
      ...input,
      search: "known-game-bloodline",
    });
    expect(bloodline.data[0]?.details).toEqual([
      { label: "Entity", value: "bloodlineSwap" },
      { label: "Related record", value: "known-game-bloodline" },
      {
        label: "Recorded action",
        value: `Bloodline swap (free SILVER - ${BLOODLINE_SWAP_FREE_DAYS} days)`,
      },
    ]);
    expect(JSON.stringify(await client.getEvents(input))).not.toContain(
      "PRIVATE_EVIDENCE_REFERENCE",
    );
  });
  it("shows reputation offer creation separately from linked completed purchase evidence", async () => {
    const db = await getTestDatabase();
    await db.insert(ryoTrade).values([
      {
        id: "offer",
        creatorUserId: "staff",
        repsForSale: 2,
        requestedRyo: 100,
        ryoPerRep: 50,
        createdAt: at,
      },
      {
        id: "sold",
        creatorUserId: "staff",
        purchaserUserId: "player",
        repsForSale: 2,
        requestedRyo: 100,
        ryoPerRep: 50,
        createdAt: at,
      },
    ]);
    await db.insert(actionLog).values({
      id: "purchase",
      userId: "player",
      relatedId: "sold",
      tableName: "ryoTrade",
      changes: ["Purchased 2 reputation for 100 ryo", "Seller: staff"],
      createdAt: new Date("2026-12-09T10:00:00Z"),
    });
    const rows = (
      await (await caller()).getEvents({ ...input, kind: "REPUTATION_TRADE" })
    ).data;
    expect(rows.map((row) => row.sourceId)).toEqual(["purchase", "offer"]);
    expect(rows[0]?.at).toEqual(new Date("2026-12-09T10:00:00Z"));
    expect(rows[1]?.status).toBe("OFFER");
  });
  it("distinguishes granted receipt markers and hides payment identifiers and payloads", async () => {
    const db = await getTestDatabase();
    await db.insert(stripePayment).values({
      id: "pi_PRIVATE",
      checkoutId: "cs_PRIVATE",
      createdById: "staff",
      affectedUserId: "player",
      amountCents: 500,
      reputationPoints: 5,
      purchasedAt: at,
    });
    await db.insert(paypalTransaction).values({
      id: "paypal-private",
      transactionId: "provider-private",
      transactionUpdatedDate: "provider-time",
      createdById: "player",
      affectedUserId: "staff",
      amount: 5,
      status: "COMPLETED",
      rawData: { email: "secret" },
      createdAt: at,
    });
    await db.insert(storePurchase).values({
      id: "store-private",
      userId: "staff",
      originalUserId: "player",
      transactionId: "native-private",
      productId: "product",
      store: "APPLE",
      purchasedAt: at,
      grantedAt: at,
      rawData: { email: "secret" },
    });
    const rows = (await (await caller()).getEvents({ ...input, kind: "PAYMENT" })).data;
    expect(rows).toHaveLength(3);
    expect(rows.find((row) => row.source === "StripePayment")?.status).toBe(
      "NOT_GRANTED",
    );
    expect(rows.find((row) => row.source === "StorePurchase")?.status).toBe("GRANTED");
    expect(JSON.stringify(rows)).not.toMatch(/PRIVATE|private|secret|product/);
    expect(
      (
        await (
          await caller()
        ).getEvents({ ...input, kind: "PAYMENT", search: "pi_PRIVATE" })
      ).data,
    ).toEqual([]);
  });
  it("includes paid recruitment facts without revealing eligibility reasons", async () => {
    const db = await getTestDatabase();
    await db.insert(recruitmentRewards).values({
      id: "recruit-reward",
      userId: "staff",
      recruitedUserId: "player",
      type: "REPUTATION",
      amount: 2,
      createdAt: at,
    });
    await db.insert(recruitRankMilestone).values([
      {
        recruitUserId: "player",
        recruiterId: "staff",
        rank: "GENIN",
        status: "PAID",
        reputationAwarded: 3,
        reachedAt: at,
      },
      {
        recruitUserId: "player",
        recruiterId: "staff",
        rank: "CHUNIN",
        status: "INELIGIBLE",
        reachedAt: at,
      },
    ]);
    const data = (await (await caller()).getEvents({ ...input, kind: "RECRUITMENT" }))
      .data;
    expect(data).toHaveLength(2);
    expect(data.some((row) => row.status === "PAID")).toBe(true);
    expect(JSON.stringify(data)).not.toContain("INELIGIBLE");
  });
  it("keeps separate transfer times and reads large legacy JSON outside the SQL sort", async () => {
    const db = await getTestDatabase();
    await db.insert(bankTransfers).values([
      { senderId: "staff", receiverId: "player", amount: 5, createdAt: at },
      {
        senderId: "staff",
        receiverId: "player",
        amount: 5,
        createdAt: new Date("2026-12-07T10:00:00Z"),
      },
    ]);
    await db.insert(actionLog).values(
      Array.from({ length: 8 }, (_, index) => ({
        id: `wide-${index}`,
        userId: "staff",
        changes: ["x".repeat(200_000)],
        createdAt: at,
      })),
    );
    const client = await caller();
    const transfers = (await client.getEvents({ ...input, kind: "BANK_TRANSFER" }))
      .data;
    expect(transfers).toHaveLength(2);
    expect(new Set(transfers.map((row) => row.id)).size).toBe(2);
    const logs = await client.getEvents({ ...input, kind: "ACTION_LOG", limit: 2 });
    expect(logs.data).toHaveLength(2);
    expect(logs.nextCursor).not.toBeNull();
    expect(logs.data.every((row) => row.details.length === 0)).toBe(true);
  });
  it.each(["newest", "oldest"] as const)(
    "paginates overlapping actor, target and seller associations including null actors (%s)",
    async (order) => {
      const db = await getTestDatabase();
      await db.insert(ryoTrade).values({
        id: "staff-sale",
        creatorUserId: "staff",
        purchaserUserId: "player",
        repsForSale: 1,
        requestedRyo: 5,
        ryoPerRep: 5,
      });
      const records = Array.from({ length: 15 }, (_, index) => ({
        id: `association-${String(index).padStart(2, "0")}`,
        userId: index % 3 === 0 ? "staff" : index % 2 ? null : "player",
        tableName: index % 3 === 2 ? "ryoTrade" : "user",
        relatedId: index % 3 === 2 ? "staff-sale" : "staff",
        changes: [],
        createdAt: at,
      }));
      await db.insert(actionLog).values(records);
      const client = await caller();
      for (const kind of [undefined, "ACTION_LOG", "REPUTATION_TRADE"] as const) {
        let page = await client.getEvents({ ...input, order, kind, limit: 3 });
        const ids = page.data.map((row) => row.sourceId);
        while (page.nextCursor && ids.length <= records.length) {
          page = await client.getEvents({
            ...input,
            order,
            kind,
            limit: 3,
            cursor: page.nextCursor,
          });
          ids.push(...page.data.map((row) => row.sourceId));
        }
        const expected = records
          .filter((row) =>
            kind === "ACTION_LOG"
              ? row.tableName !== "ryoTrade"
              : kind === "REPUTATION_TRADE"
                ? row.tableName === "ryoTrade"
                : true,
          )
          .map((row) => row.id)
          .sort();
        if (order === "newest") expected.reverse();
        expect(ids).toEqual(expected);
        expect(page.nextCursor).toBeNull();
      }
    },
  );
  it("exposes auction snapshots without implying active escrow completed a sale", async () => {
    const db = await getTestDatabase();
    await db.insert(auctionListing).values({
      id: "listing",
      sellerId: "staff",
      userItemId: "copy",
      itemId: "item",
      quantity: 2,
      listingType: "DIRECT",
      startingPrice: 10,
      currentPrice: 10,
      expiresAt: at,
      updatedAt: at,
    });
    await db.insert(auctionOffer).values({
      id: "offer",
      ownerId: "player",
      accepterId: "staff",
      offerType: "REQUEST",
      requestedItemId: "item",
      requestedQuantity: 2,
      status: "SOLD",
      updatedAt: at,
    });
    const data = (await (await caller()).getEvents(input)).data;
    expect(data.find((row) => row.source === "AuctionListing")).toMatchObject({
      status: "ACTIVE",
      summary: "Auction listing state",
    });
    expect(data.find((row) => row.source === "AuctionOffer")).toMatchObject({
      status: "SOLD",
      targetId: "staff",
    });
  });
  it("reads archived applied facts for their actor and target using existing ActionLog associations", async () => {
    const db = await getTestDatabase();
    await db.insert(actionLog).values({
      id: "staff-audit:archive",
      userId: "player",
      relatedId: "staff",
      tableName: "staffAudit",
      changes: {
        staffAudit: {
          kind: "SILVER_ADJUSTMENT",
          changes: [{ field: "seichiSilver", effect: "delta", before: null, after: 5 }],
          privateReason: "hidden security evidence",
        },
      },
      createdAt: at,
    });
    const data = (await (await caller()).getEvents(input)).data;
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      actorId: "player",
      targetId: "staff",
      source: "ActionLog",
    });
    expect(JSON.stringify(data)).not.toContain("hidden security evidence");
    expect(
      data[0]?.details.some((detail) => detail.value.includes("SILVER_ADJUSTMENT")),
    ).toBe(true);
  });
  it("records native ownership epochs and subscription snapshots without exposing provider keys", async () => {
    const db = await getTestDatabase();
    await db.insert(storePurchaseTransfer).values([
      {
        id: "transfer-private-1",
        eventId: "provider-private-1",
        sourceUserId: "staff",
        destinationUserId: "player",
        store: "APPLE",
        transferredAt: at,
      },
      {
        id: "transfer-private-2",
        eventId: "provider-private-2",
        sourceUserId: "player",
        destinationUserId: "staff",
        store: "GOOGLE",
        isSandbox: true,
        transferredAt: at,
      },
    ]);
    await db.insert(paypalSubscription).values({
      id: "subscription-private",
      subscriptionId: "provider-private-subscription",
      orderId: "provider-private-order",
      createdById: "player",
      affectedUserId: "staff",
      status: "ACTIVE",
      federalStatus: "GOLD",
      updatedAt: at,
    });
    const client = await caller();
    const data = (await client.getEvents({ ...input, kind: "PAYMENT" })).data;
    expect(data).toHaveLength(3);
    expect(
      data
        .filter((row) => row.source === "StorePurchaseTransfer")
        .map((row) => [row.actorId, row.targetId]),
    ).toContainEqual(["staff", "player"]);
    expect(
      data
        .filter((row) => row.source === "StorePurchaseTransfer")
        .map((row) => [row.actorId, row.targetId]),
    ).toContainEqual(["player", "staff"]);
    expect(data.find((row) => row.source === "PaypalSubscription")).toMatchObject({
      at,
      status: "ACTIVE",
      summary: "PayPal subscription status snapshot (not renewal history)",
    });
    expect(JSON.stringify(data)).not.toContain("private");
    expect(
      (await client.getEvents({ ...input, search: "provider-private" })).data,
    ).toEqual([]);
  });
  it("shows quoted and delivered gift benefits and deduplicates only their exact completed capture", async () => {
    const db = await getTestDatabase();
    const delivered = new Date("2026-12-09T10:00:00Z");
    await db.insert(webStoreOrder).values([
      {
        id: "order-private",
        buyerId: "player",
        recipientId: "staff",
        name: "Private customer quote name",
        priceCents: 500,
        contents: {
          reputationPoints: 5,
          money: 7,
          items: [{ id: "item", quantity: 2 }],
        },
        createdAt: at,
        expiresAt: delivered,
        grantedAt: delivered,
        captureId: "capture-private",
      },
      {
        id: "quote-private",
        buyerId: "staff",
        recipientId: "player",
        name: "Undelivered",
        priceCents: 100,
        contents: { reputationPoints: 1, money: 0, items: [] },
        createdAt: at,
        expiresAt: delivered,
      },
    ]);
    await db.insert(paypalTransaction).values([
      {
        id: "matched-private",
        createdById: "player",
        affectedUserId: "staff",
        invoiceId: "order-private",
        transactionId: "capture-private",
        transactionUpdatedDate: delivered.toISOString(),
        amount: 5,
        status: "COMPLETED",
        rawData: { secret: true },
        createdAt: delivered,
      },
      {
        id: "unmatched-private",
        createdById: "player",
        affectedUserId: "staff",
        invoiceId: "order-private",
        transactionId: "different-private-capture",
        transactionUpdatedDate: delivered.toISOString(),
        amount: 5,
        status: "COMPLETED",
        rawData: {},
        createdAt: delivered,
      },
      {
        id: "refund-private",
        createdById: "player",
        affectedUserId: "staff",
        invoiceId: "order-private",
        transactionId: "capture-private",
        transactionUpdatedDate: delivered.toISOString(),
        amount: 5,
        status: "REFUNDED",
        rawData: {},
        createdAt: delivered,
      },
    ]);
    const data = (await (await caller()).getEvents({ ...input, kind: "PAYMENT" })).data;
    expect(data).toHaveLength(4);
    expect(data.filter((row) => row.source === "PaypalTransaction")).toHaveLength(2);
    const order = data.find(
      (row) => row.source === "WebStoreOrder" && row.status === "GRANTED",
    );
    expect(order).toMatchObject({
      at: delivered,
      actorId: "player",
      targetId: "staff",
      summary: "Web store order delivered",
    });
    expect(order?.details).toContainEqual({
      label: "Recorded item",
      value: "item × 2",
    });
    expect(order?.details).toContainEqual({ label: "Recorded ryo", value: "7" });
    expect(
      data.find((row) => row.source === "WebStoreOrder" && row.status === "QUOTE"),
    ).toMatchObject({ at, summary: "Web store quote (delivery not recorded)" });
    expect(JSON.stringify(data)).not.toMatch(/private|Private|priceCents|secret/);
  });
  it("shows current bid amount and state at the initial bid time without inventing bid history", async () => {
    const db = await getTestDatabase();
    await db.insert(auctionBid).values([
      {
        id: "active-bid",
        bidderId: "staff",
        auctionId: "auction",
        amount: 10,
        createdAt: at,
      },
      {
        id: "refund-bid",
        bidderId: "staff",
        auctionId: "auction",
        amount: 20,
        status: "REFUNDED",
        createdAt: at,
      },
      {
        id: "won-bid",
        bidderId: "staff",
        auctionId: "auction",
        amount: 30,
        status: "WON",
        createdAt: at,
      },
    ]);
    await db
      .update(auctionBid)
      .set({ amount: 15 })
      .where(eq(auctionBid.id, "active-bid"));
    const data = (await (await caller()).getEvents({ ...input, kind: "AUCTION_BID" }))
      .data;
    expect(data).toHaveLength(3);
    expect(data.map((row) => row.status).sort()).toEqual(["ACTIVE", "REFUNDED", "WON"]);
    expect(
      data.every(
        (row) =>
          row.at.getTime() === at.getTime() &&
          row.summary.includes("initial bid creation"),
      ),
    ).toBe(true);
    expect(data.find((row) => row.sourceId === "active-bid")?.details).toContainEqual({
      label: "Current recorded amount",
      value: "15",
    });
  });
  it("paginates hashed ownership, subscription and order records with tied timestamps", async () => {
    const db = await getTestDatabase();
    await db.insert(storePurchaseTransfer).values({
      id: "transfer",
      eventId: "provider",
      sourceUserId: "player",
      destinationUserId: "staff",
      store: "APPLE",
      transferredAt: at,
    });
    await db.insert(paypalSubscription).values({
      id: "subscription",
      subscriptionId: "provider",
      createdById: "staff",
      affectedUserId: "player",
      status: "ACTIVE",
      federalStatus: "GOLD",
      updatedAt: at,
    });
    await db.insert(webStoreOrder).values({
      id: "order",
      buyerId: "staff",
      recipientId: "player",
      name: "Quote",
      priceCents: 100,
      contents: { reputationPoints: 1, money: 0, items: [] },
      createdAt: at,
      expiresAt: at,
    });
    const client = await caller();
    const first = await client.getEvents({ ...input, kind: "PAYMENT", limit: 1 });
    const second = await client.getEvents({
      ...input,
      kind: "PAYMENT",
      limit: 1,
      cursor: first.nextCursor,
    });
    const third = await client.getEvents({
      ...input,
      kind: "PAYMENT",
      limit: 1,
      cursor: second.nextCursor,
    });
    expect(
      new Set([...first.data, ...second.data, ...third.data].map((row) => row.id)).size,
    ).toBe(3);
    expect(third.nextCursor).toBeNull();
  });
});
