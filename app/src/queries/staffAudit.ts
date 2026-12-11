import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  type SQLWrapper,
  sql,
} from "drizzle-orm";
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
import { compareStaffAuditEvents, decodeStaffAuditChanges } from "@/libs/staffAudit";
import type { DrizzleClient } from "@/server/db";
import type {
  StaffAuditCursor,
  StaffAuditEvent,
  StaffAuditKind,
  StaffAuditSource,
} from "@/validators/staffAudit";

const staffSubjectWhere = (client: Pick<DrizzleClient, "select">) =>
  or(
    ne(userData.role, "USER"),
    eq(userData.staffAccount, true),
    exists(
      client
        .select({ id: staffApplication.id })
        .from(staffApplication)
        .where(
          and(
            eq(staffApplication.applicantUserId, userData.userId),
            eq(staffApplication.state, "APPROVED"),
            ne(staffApplication.targetRole, "USER"),
          ),
        ),
    ),
  );

/** Current staff, designated accounts and verifiable approved appointees need no audit activity. */
export const listPublicStaffAuditSubjects = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      userId: userData.userId,
      username: userData.username,
      role: userData.role,
      staffAccount: userData.staffAccount,
    })
    .from(userData)
    .where(staffSubjectWhere(client))
    .orderBy(userData.username, userData.userId);

/** Read bounded source projections for one staff identity; no writes or reconstructed balances. */
export const listPublicStaffAudit = async (
  client: Pick<DrizzleClient, "select">,
  input: {
    participantId: string;
    order?: "newest" | "oldest";
    search?: string;
    kind?: StaffAuditKind;
    start?: Date;
    end?: Date;
    cursor?: StaffAuditCursor;
    limit: number;
  },
) => {
  const subject = await client
    .select({ userId: userData.userId })
    .from(userData)
    .where(and(eq(userData.userId, input.participantId), staffSubjectWhere(client)))
    .limit(1);
  if (!subject.length) return { data: [], nextCursor: null };
  const oldest = input.order === "oldest";
  const chronological = oldest ? asc : desc;
  const before = oldest ? gt : lt;
  const orderBy = (at: SQLWrapper, id: SQLWrapper) =>
    [
      chronological(at),
      oldest ? sql`BINARY ${id} ASC` : sql`BINARY ${id} DESC`,
    ] as const;
  const window = input.limit;
  const take = window + 1;
  const participant = input.participantId;
  const enabled = (kind: StaffAuditKind) => !input.kind || input.kind === kind;
  const searchPattern = input.search
    ? `%${input.search.replace(/[\\%_]/g, "\\$&")}%`
    : undefined;
  const where = (
    source: StaffAuditSource,
    at: SQLWrapper,
    id: SQLWrapper,
    related: SQLWrapper[] = [],
  ) =>
    and(
      searchPattern
        ? or(...[id, ...related].map((field) => sql`${field} LIKE ${searchPattern}`))
        : undefined,
      input.start ? gte(at, input.start) : undefined,
      input.end ? lt(at, input.end) : undefined,
      input.cursor
        ? or(
            before(at, new Date(input.cursor.at)),
            and(
              eq(at, new Date(input.cursor.at)),
              source > input.cursor.source
                ? sql`true`
                : source < input.cursor.source
                  ? sql`false`
                  : oldest
                    ? sql`BINARY ${id} > BINARY ${input.cursor.id}`
                    : sql`BINARY ${id} < BINARY ${input.cursor.id}`,
            ),
          )
        : undefined,
    );
  const base = (
    source: StaffAuditSource,
    kind: StaffAuditKind,
    sourceId: string,
    at: Date,
    actorId: string | null,
    targetId: string | null,
    status: string,
    summary: string,
    facts: Record<string, string | number | null>,
  ): StaffAuditEvent => ({
    id: `${source}:${sourceId}`,
    source,
    sourceId,
    at,
    kind,
    actorId,
    targetId,
    actorName: null,
    targetName: null,
    status,
    summary,
    details: Object.entries(facts).flatMap(([label, value]) =>
      value === null ? [] : [{ label, value: String(value) }],
    ),
  });
  // The key describes an indistinguishable group, not a fictional row id. COUNT preserves
  // duplicate legacy transfers, including ties on every stored column.
  const bankKey = sql<string>`CONCAT(DATE_FORMAT(${bankTransfers.createdAt}, '%Y-%m-%dT%H:%i:%s.%fZ'), '|', HEX(${bankTransfers.senderId}), '|', HEX(${bankTransfers.receiverId}), '|', ${bankTransfers.amount}, '|', ${bankTransfers.type})`;
  const paymentKey = (id: SQLWrapper) => sql<string>`SHA2(${id}, 256)`;
  const stripeKey = paymentKey(stripePayment.id);
  const paypalKey = paymentKey(paypalTransaction.id);
  const storeKey = paymentKey(storePurchase.id);
  const transferKey = paymentKey(storePurchaseTransfer.id);
  const orderKey = paymentKey(webStoreOrder.id);
  const subscriptionKey = paymentKey(paypalSubscription.id);
  const orderAt =
    sql<Date>`COALESCE(${webStoreOrder.grantedAt}, ${webStoreOrder.createdAt})`.mapWith(
      webStoreOrder.createdAt,
    );
  const milestoneKey = sql<string>`LPAD(${recruitRankMilestone.id}, 12, '0')`;
  // Bound each indexed association before merging. UNION removes self-directed records
  // that match both actor and target without scanning unrelated action history.
  const actionKeysFor = (association: SQLWrapper | undefined) =>
    client
      .select({ id: actionLog.id, at: actionLog.createdAt })
      .from(actionLog)
      .where(
        and(
          association,
          input.kind === "REPUTATION_TRADE"
            ? eq(actionLog.tableName, "ryoTrade")
            : input.kind === "ACTION_LOG"
              ? or(isNull(actionLog.tableName), ne(actionLog.tableName, "ryoTrade"))
              : undefined,
          where("ActionLog", actionLog.createdAt, actionLog.id, [actionLog.relatedId]),
        ),
      )
      .orderBy(...orderBy(actionLog.createdAt, actionLog.id))
      .limit(take);

  const [
    actionKeys,
    banks,
    trades,
    listings,
    offers,
    warehouses,
    rewards,
    recruitments,
    milestones,
    stripes,
    paypals,
    stores,
    transfers,
    orderKeys,
    subscriptions,
    bids,
  ] = await Promise.all([
    enabled("ACTION_LOG") || enabled("REPUTATION_TRADE")
      ? actionKeysFor(eq(actionLog.userId, participant))
          .union(
            actionKeysFor(
              and(
                inArray(actionLog.tableName, ["user", "staffAudit"]),
                eq(actionLog.relatedId, participant),
              ),
            ),
          )
          .union(
            actionKeysFor(
              and(
                eq(actionLog.tableName, "ryoTrade"),
                inArray(
                  actionLog.relatedId,
                  client
                    .select({ id: ryoTrade.id })
                    .from(ryoTrade)
                    .where(eq(ryoTrade.creatorUserId, participant)),
                ),
              ),
            ),
          )
          .orderBy(...orderBy(actionLog.createdAt, actionLog.id))
          .limit(take)
      : [],
    enabled("BANK_TRANSFER")
      ? client
          .select({
            sourceId: bankKey,
            at: bankTransfers.createdAt,
            actorId: bankTransfers.senderId,
            targetId: bankTransfers.receiverId,
            amount: bankTransfers.amount,
            type: bankTransfers.type,
            count: sql<number>`COUNT(*)`.mapWith(Number),
          })
          .from(bankTransfers)
          .where(
            and(
              or(
                eq(bankTransfers.senderId, participant),
                eq(bankTransfers.receiverId, participant),
              ),
              where("BankTransfers", bankTransfers.createdAt, bankKey, [
                bankTransfers.senderId,
                bankTransfers.receiverId,
              ]),
            ),
          )
          .groupBy(
            bankTransfers.createdAt,
            bankTransfers.senderId,
            bankTransfers.receiverId,
            bankTransfers.amount,
            bankTransfers.type,
          )
          .orderBy(...orderBy(bankTransfers.createdAt, bankKey))
          .limit(take)
      : [],
    enabled("REPUTATION_TRADE")
      ? client
          .select({
            id: ryoTrade.id,
            at: ryoTrade.createdAt,
            actorId: ryoTrade.creatorUserId,
            targetId: ryoTrade.purchaserUserId,
            reps: ryoTrade.repsForSale,
            ryo: ryoTrade.requestedRyo,
          })
          .from(ryoTrade)
          .where(
            and(
              or(
                eq(ryoTrade.creatorUserId, participant),
                eq(ryoTrade.purchaserUserId, participant),
              ),
              where("RyoTrade", ryoTrade.createdAt, ryoTrade.id, [
                ryoTrade.creatorUserId,
                ryoTrade.purchaserUserId,
              ]),
              // A linked purchase log records completion time; keep that fact instead of presenting
              // the offer's creation time as a second completed trade.
              notExists(
                client
                  .select({ id: actionLog.id })
                  .from(actionLog)
                  .where(
                    and(
                      eq(actionLog.tableName, "ryoTrade"),
                      eq(actionLog.relatedId, ryoTrade.id),
                      eq(actionLog.userId, ryoTrade.purchaserUserId),
                    ),
                  ),
              ),
            ),
          )
          .orderBy(...orderBy(ryoTrade.createdAt, ryoTrade.id))
          .limit(take)
      : [],
    enabled("AUCTION_LISTING")
      ? client
          .select({
            id: auctionListing.id,
            at: auctionListing.updatedAt,
            actorId: auctionListing.sellerId,
            targetId: auctionListing.buyerId,
            status: auctionListing.status,
            itemId: auctionListing.itemId,
            copyId: auctionListing.userItemId,
            quantity: auctionListing.quantity,
            currency: auctionListing.currencyType,
            price: auctionListing.currentPrice,
          })
          .from(auctionListing)
          .where(
            and(
              or(
                eq(auctionListing.sellerId, participant),
                eq(auctionListing.buyerId, participant),
                eq(auctionListing.targetUserId, participant),
              ),
              where("AuctionListing", auctionListing.updatedAt, auctionListing.id, [
                auctionListing.itemId,
                auctionListing.userItemId,
                auctionListing.sellerId,
                auctionListing.buyerId,
              ]),
            ),
          )
          .orderBy(...orderBy(auctionListing.updatedAt, auctionListing.id))
          .limit(take)
      : [],
    enabled("AUCTION_OFFER")
      ? client
          .select({
            id: auctionOffer.id,
            at: auctionOffer.updatedAt,
            actorId: auctionOffer.ownerId,
            targetId: auctionOffer.accepterId,
            status: auctionOffer.status,
            requestedItemId: auctionOffer.requestedItemId,
            requestedQuantity: auctionOffer.requestedQuantity,
            offeredItemId: auctionOffer.offeredItemId,
            offeredQuantity: auctionOffer.offeredQuantity,
            ryo: auctionOffer.ryo,
          })
          .from(auctionOffer)
          .where(
            and(
              or(
                eq(auctionOffer.ownerId, participant),
                eq(auctionOffer.accepterId, participant),
              ),
              where("AuctionOffer", auctionOffer.updatedAt, auctionOffer.id, [
                auctionOffer.requestedItemId,
                auctionOffer.offeredItemId,
                auctionOffer.ownerId,
                auctionOffer.accepterId,
              ]),
            ),
          )
          .orderBy(...orderBy(auctionOffer.updatedAt, auctionOffer.id))
          .limit(take)
      : [],
    enabled("WAREHOUSE")
      ? client
          .select({
            id: warehouseLog.id,
            at: warehouseLog.createdAt,
            actorId: warehouseLog.userId,
            type: warehouseLog.type,
            itemId: warehouseLog.itemId,
            villageId: warehouseLog.villageId,
            quantity: warehouseLog.quantity,
          })
          .from(warehouseLog)
          .where(
            and(
              eq(warehouseLog.userId, participant),
              where("WarehouseLog", warehouseLog.createdAt, warehouseLog.id, [
                warehouseLog.itemId,
                warehouseLog.villageId,
              ]),
            ),
          )
          .orderBy(...orderBy(warehouseLog.createdAt, warehouseLog.id))
          .limit(take)
      : [],
    enabled("USER_REWARD")
      ? client
          .select({
            id: userRewards.id,
            at: userRewards.createdAt,
            actorId: userRewards.awardedById,
            targetId: userRewards.receiverId,
            reputation: userRewards.reputationAmount,
            money: userRewards.moneyAmount,
          })
          .from(userRewards)
          .where(
            and(
              or(
                eq(userRewards.awardedById, participant),
                eq(userRewards.receiverId, participant),
              ),
              where("UserRewards", userRewards.createdAt, userRewards.id, [
                userRewards.awardedById,
                userRewards.receiverId,
              ]),
            ),
          )
          .orderBy(...orderBy(userRewards.createdAt, userRewards.id))
          .limit(take)
      : [],
    enabled("RECRUITMENT")
      ? client
          .select({
            id: recruitmentRewards.id,
            at: recruitmentRewards.createdAt,
            actorId: recruitmentRewards.recruitedUserId,
            targetId: recruitmentRewards.userId,
            type: recruitmentRewards.type,
            amount: recruitmentRewards.amount,
          })
          .from(recruitmentRewards)
          .where(
            and(
              or(
                eq(recruitmentRewards.userId, participant),
                eq(recruitmentRewards.recruitedUserId, participant),
              ),
              where(
                "RecruitmentRewards",
                recruitmentRewards.createdAt,
                recruitmentRewards.id,
                [recruitmentRewards.recruitedUserId, recruitmentRewards.userId],
              ),
            ),
          )
          .orderBy(...orderBy(recruitmentRewards.createdAt, recruitmentRewards.id))
          .limit(take)
      : [],
    enabled("RECRUITMENT")
      ? client
          .select({
            id: milestoneKey,
            at: recruitRankMilestone.reachedAt,
            actorId: recruitRankMilestone.recruitUserId,
            targetId: recruitRankMilestone.recruiterId,
            rank: recruitRankMilestone.rank,
            amount: recruitRankMilestone.reputationAwarded,
          })
          .from(recruitRankMilestone)
          .where(
            and(
              eq(recruitRankMilestone.status, "PAID"),
              or(
                eq(recruitRankMilestone.recruitUserId, participant),
                eq(recruitRankMilestone.recruiterId, participant),
              ),
              where(
                "RecruitRankMilestone",
                recruitRankMilestone.reachedAt,
                milestoneKey,
                [recruitRankMilestone.recruitUserId, recruitRankMilestone.recruiterId],
              ),
            ),
          )
          .orderBy(...orderBy(recruitRankMilestone.reachedAt, milestoneKey))
          .limit(take)
      : [],
    enabled("PAYMENT")
      ? client
          .select({
            id: stripeKey,
            at: stripePayment.purchasedAt,
            actorId: stripePayment.createdById,
            targetId: stripePayment.affectedUserId,
            grantedAt: stripePayment.grantedAt,
            review: stripePayment.reviewRequired,
            reputation: stripePayment.reputationPoints,
            tier: stripePayment.federalStatus,
          })
          .from(stripePayment)
          .where(
            and(
              or(
                eq(stripePayment.createdById, participant),
                eq(stripePayment.affectedUserId, participant),
              ),
              where("StripePayment", stripePayment.purchasedAt, stripeKey, [
                stripePayment.createdById,
                stripePayment.affectedUserId,
              ]),
            ),
          )
          .orderBy(...orderBy(stripePayment.purchasedAt, stripeKey))
          .limit(take)
      : [],
    enabled("PAYMENT")
      ? client
          .select({
            id: paypalKey,
            at: paypalTransaction.createdAt,
            actorId: paypalTransaction.createdById,
            targetId: paypalTransaction.affectedUserId,
            status: paypalTransaction.status,
            reputation: paypalTransaction.reputationPoints,
            type: paypalTransaction.type,
          })
          .from(paypalTransaction)
          .where(
            and(
              or(
                eq(paypalTransaction.createdById, participant),
                eq(paypalTransaction.affectedUserId, participant),
              ),
              // This exact completed capture is represented by its delivered order benefits.
              // Changed payment statuses remain separate facts, even when an order was granted.
              or(
                ne(paypalTransaction.status, "COMPLETED"),
                notExists(
                  client
                    .select({ id: webStoreOrder.id })
                    .from(webStoreOrder)
                    .where(
                      and(
                        eq(webStoreOrder.id, paypalTransaction.invoiceId),
                        eq(webStoreOrder.captureId, paypalTransaction.transactionId),
                        eq(webStoreOrder.buyerId, paypalTransaction.createdById),
                        eq(webStoreOrder.recipientId, paypalTransaction.affectedUserId),
                        isNotNull(webStoreOrder.grantedAt),
                      ),
                    ),
                ),
              ),
              where("PaypalTransaction", paypalTransaction.createdAt, paypalKey, [
                paypalTransaction.createdById,
                paypalTransaction.affectedUserId,
              ]),
            ),
          )
          .orderBy(...orderBy(paypalTransaction.createdAt, paypalKey))
          .limit(take)
      : [],
    enabled("PAYMENT")
      ? client
          .select({
            id: storeKey,
            at: storePurchase.purchasedAt,
            actorId: storePurchase.originalUserId,
            targetId: storePurchase.userId,
            grantedAt: storePurchase.grantedAt,
            acceptedAt: storePurchase.acceptedAt,
            revokedAt: storePurchase.revokedAt,
            reputation: storePurchase.reputationPoints,
            tier: storePurchase.federalStatus,
          })
          .from(storePurchase)
          .where(
            and(
              or(
                eq(storePurchase.userId, participant),
                eq(storePurchase.originalUserId, participant),
              ),
              where("StorePurchase", storePurchase.purchasedAt, storeKey, [
                storePurchase.userId,
                storePurchase.originalUserId,
              ]),
            ),
          )
          .orderBy(...orderBy(storePurchase.purchasedAt, storeKey))
          .limit(take)
      : [],
    enabled("PAYMENT")
      ? client
          .select({
            id: transferKey,
            at: storePurchaseTransfer.transferredAt,
            actorId: storePurchaseTransfer.sourceUserId,
            targetId: storePurchaseTransfer.destinationUserId,
            store: storePurchaseTransfer.store,
            sandbox: storePurchaseTransfer.isSandbox,
          })
          .from(storePurchaseTransfer)
          .where(
            and(
              or(
                eq(storePurchaseTransfer.sourceUserId, participant),
                eq(storePurchaseTransfer.destinationUserId, participant),
              ),
              where(
                "StorePurchaseTransfer",
                storePurchaseTransfer.transferredAt,
                transferKey,
                [
                  storePurchaseTransfer.sourceUserId,
                  storePurchaseTransfer.destinationUserId,
                ],
              ),
            ),
          )
          .orderBy(...orderBy(storePurchaseTransfer.transferredAt, transferKey))
          .limit(take)
      : [],
    enabled("PAYMENT")
      ? client
          .select({ id: webStoreOrder.id, sourceId: orderKey, at: orderAt })
          .from(webStoreOrder)
          .where(
            and(
              or(
                eq(webStoreOrder.buyerId, participant),
                eq(webStoreOrder.recipientId, participant),
              ),
              where("WebStoreOrder", orderAt, orderKey, [
                webStoreOrder.buyerId,
                webStoreOrder.recipientId,
              ]),
            ),
          )
          .orderBy(...orderBy(orderAt, orderKey))
          .limit(take)
      : [],
    enabled("PAYMENT")
      ? client
          .select({
            id: subscriptionKey,
            at: paypalSubscription.updatedAt,
            actorId: paypalSubscription.createdById,
            targetId: paypalSubscription.affectedUserId,
            status: paypalSubscription.status,
            tier: paypalSubscription.federalStatus,
          })
          .from(paypalSubscription)
          .where(
            and(
              or(
                eq(paypalSubscription.createdById, participant),
                eq(paypalSubscription.affectedUserId, participant),
              ),
              where(
                "PaypalSubscription",
                paypalSubscription.updatedAt,
                subscriptionKey,
                [paypalSubscription.createdById, paypalSubscription.affectedUserId],
              ),
            ),
          )
          .orderBy(...orderBy(paypalSubscription.updatedAt, subscriptionKey))
          .limit(take)
      : [],
    enabled("AUCTION_BID")
      ? client
          .select({
            id: auctionBid.id,
            at: auctionBid.createdAt,
            actorId: auctionBid.bidderId,
            status: auctionBid.status,
            amount: auctionBid.amount,
            auctionId: auctionBid.auctionId,
          })
          .from(auctionBid)
          .where(
            and(
              eq(auctionBid.bidderId, participant),
              where("AuctionBid", auctionBid.createdAt, auctionBid.id, [
                auctionBid.auctionId,
              ]),
            ),
          )
          .orderBy(...orderBy(auctionBid.createdAt, auctionBid.id))
          .limit(take)
      : [],
  ]);
  // Only a bounded key page loads wide ActionLog JSON, keeping it outside MySQL filesorts.
  const [actions, orders] = await Promise.all([
    actionKeys.length
      ? client
          .select({
            id: actionLog.id,
            at: actionLog.createdAt,
            actorId: actionLog.userId,
            table: actionLog.tableName,
            relatedId: actionLog.relatedId,
            changes: actionLog.changes,
            tradeSellerId: ryoTrade.creatorUserId,
          })
          .from(actionLog)
          .leftJoin(
            ryoTrade,
            and(
              eq(actionLog.tableName, "ryoTrade"),
              eq(actionLog.relatedId, ryoTrade.id),
            ),
          )
          .where(
            inArray(
              actionLog.id,
              actionKeys.map((row) => row.id),
            ),
          )
      : [],
    orderKeys.length
      ? client
          .select({
            id: webStoreOrder.id,
            actorId: webStoreOrder.buyerId,
            targetId: webStoreOrder.recipientId,
            createdAt: webStoreOrder.createdAt,
            grantedAt: webStoreOrder.grantedAt,
            contents: webStoreOrder.contents,
          })
          .from(webStoreOrder)
          .where(
            inArray(
              webStoreOrder.id,
              orderKeys.map((row) => row.id),
            ),
          )
      : [],
  ]);
  const orderFactsById = new Map(orders.map((row) => [row.id, row]));
  const events: StaffAuditEvent[] = [
    ...actions.map((row) => {
      const event = base(
        "ActionLog",
        row.table === "ryoTrade" ? "REPUTATION_TRADE" : "ACTION_LOG",
        row.id,
        row.at,
        row.actorId,
        row.table === "user" || row.table === "staffAudit"
          ? row.relatedId
          : row.table === "ryoTrade"
            ? row.tradeSellerId
            : null,
        "RECORDED",
        "Recorded action; outcome is not independently confirmed",
        // Only game-record categories expose references; other logs may name private evidence.
        row.table &&
          [
            "bloodlineSwap",
            "bloodline",
            "item",
            "jutsu",
            "badge",
            "userItem",
            "userJutsu",
            "ryoTrade",
          ].includes(row.table)
          ? { Entity: row.table, "Related record": row.relatedId }
          : {},
      );
      return {
        ...event,
        details: [...event.details, ...decodeStaffAuditChanges(row.changes)],
      };
    }),
    ...banks.map((row) =>
      base(
        "BankTransfers",
        "BANK_TRANSFER",
        row.sourceId,
        row.at,
        row.actorId,
        row.targetId,
        "RECORDED",
        "Bank transfer recorded",
        { Amount: row.amount, Type: row.type, "Identical records": row.count },
      ),
    ),
    ...trades.map((row) =>
      base(
        "RyoTrade",
        "REPUTATION_TRADE",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.targetId ? "PURCHASED" : "OFFER",
        "Reputation offer (timestamp is offer creation)",
        {
          Reputation: row.reps,
          Ryo: row.ryo,
          "Completion time": row.targetId ? "Not recorded by this source" : null,
        },
      ),
    ),
    ...listings.map((row) =>
      base(
        "AuctionListing",
        "AUCTION_LISTING",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.status,
        "Auction listing state",
        {
          Item: row.itemId || "Not recorded",
          "Owned copy": row.copyId,
          Quantity: row.quantity || "Not recorded",
          "Recorded price": row.price,
          Currency: row.currency,
        },
      ),
    ),
    ...offers.map((row) =>
      base(
        "AuctionOffer",
        "AUCTION_OFFER",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.status,
        "Auction offer state",
        {
          "Requested item": row.requestedItemId,
          "Requested quantity": row.requestedQuantity,
          "Offered item": row.offeredItemId,
          "Offered quantity": row.offeredQuantity,
          "Offered ryo": row.ryo,
        },
      ),
    ),
    ...warehouses.map((row) =>
      base(
        "WarehouseLog",
        "WAREHOUSE",
        row.id,
        row.at,
        row.actorId,
        null,
        row.type,
        "Warehouse entry recorded",
        { Item: row.itemId, Village: row.villageId, Quantity: row.quantity },
      ),
    ),
    ...rewards.map((row) =>
      base(
        "UserRewards",
        "USER_REWARD",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        "RECORDED",
        "Currency award recorded",
        { Reputation: row.reputation, Money: row.money },
      ),
    ),
    ...recruitments.map((row) =>
      base(
        "RecruitmentRewards",
        "RECRUITMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        "RECORDED",
        "Recruitment reward recorded",
        { Type: row.type, Amount: row.amount },
      ),
    ),
    ...milestones.map((row) =>
      base(
        "RecruitRankMilestone",
        "RECRUITMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        "PAID",
        "Recruit rank reward paid",
        { Rank: row.rank, Reputation: row.amount },
      ),
    ),
    ...stripes.map((row) =>
      base(
        "StripePayment",
        "PAYMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.grantedAt ? "GRANTED" : row.review ? "REVIEW_REQUIRED" : "NOT_GRANTED",
        "Stripe payment receipt",
        {
          "Recorded reputation": row.reputation,
          "Recorded tier": row.tier,
          "Granted at": row.grantedAt?.toISOString() ?? null,
        },
      ),
    ),
    ...paypals.map((row) =>
      base(
        "PaypalTransaction",
        "PAYMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.status,
        "PayPal transaction (timestamp is record creation)",
        { Type: row.type, "Recorded reputation": row.reputation },
      ),
    ),
    ...stores.map((row) =>
      base(
        "StorePurchase",
        "PAYMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.revokedAt ? "REVOKED" : row.grantedAt ? "GRANTED" : "NOT_GRANTED",
        "Store purchase receipt",
        {
          "Recorded reputation": row.reputation,
          "Recorded tier": row.tier,
          "Granted at": row.grantedAt?.toISOString() ?? null,
          "Accepted at": row.acceptedAt?.toISOString() ?? null,
        },
      ),
    ),
    ...transfers.map((row) =>
      base(
        "StorePurchaseTransfer",
        "PAYMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        "RECORDED",
        "Store purchase ownership redirect recorded",
        { Store: row.store, Environment: row.sandbox ? "Sandbox" : "Production" },
      ),
    ),
    ...orderKeys.flatMap((key) => {
      const row = orderFactsById.get(key.id);
      if (!row) return [];
      const contents = row.contents;
      const event = base(
        "WebStoreOrder",
        "PAYMENT",
        key.sourceId,
        key.at,
        row.actorId,
        row.targetId,
        row.grantedAt ? "GRANTED" : "QUOTE",
        row.grantedAt
          ? "Web store order delivered"
          : "Web store quote (delivery not recorded)",
        {
          "Quote created at": row.createdAt.toISOString(),
          "Granted at": row.grantedAt?.toISOString() ?? null,
          "Recorded reputation":
            typeof contents?.reputationPoints === "number" &&
            Number.isFinite(contents.reputationPoints)
              ? contents.reputationPoints
              : null,
          "Recorded ryo":
            typeof contents?.money === "number" && Number.isFinite(contents.money)
              ? contents.money
              : null,
        },
      );
      if (Array.isArray(contents?.items))
        for (const item of contents.items.slice(0, 100)) {
          if (
            typeof item?.id === "string" &&
            /^[A-Za-z0-9_-]{1,191}$/.test(item.id) &&
            typeof item.quantity === "number" &&
            Number.isFinite(item.quantity)
          )
            event.details.push({
              label: "Recorded item",
              value: `${item.id} × ${item.quantity}`,
            });
        }
      return [event];
    }),
    ...subscriptions.map((row) =>
      base(
        "PaypalSubscription",
        "PAYMENT",
        row.id,
        row.at,
        row.actorId,
        row.targetId,
        row.status,
        "PayPal subscription status snapshot (not renewal history)",
        { "Recorded tier": row.tier },
      ),
    ),
    ...bids.map((row) =>
      base(
        "AuctionBid",
        "AUCTION_BID",
        row.id,
        row.at,
        row.actorId,
        null,
        row.status,
        "Auction bid snapshot (timestamp is initial bid creation)",
        {
          Auction: row.auctionId,
          "Current recorded amount": row.amount,
          "Amount and status history": "Not retained by this source",
        },
      ),
    ),
  ].sort((a, b) =>
    oldest
      ? a.at.getTime() - b.at.getTime() ||
        (a.source < b.source ? -1 : a.source > b.source ? 1 : 0) ||
        (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : 0)
      : compareStaffAuditEvents(a, b),
  );
  const candidates = events.slice(0, window);
  const ids = [
    ...new Set(
      candidates.flatMap((row) =>
        [row.actorId, row.targetId].filter((id): id is string => !!id),
      ),
    ),
  ];
  const names = ids.length
    ? await client
        .select({ id: userData.userId, name: userData.username })
        .from(userData)
        .where(inArray(userData.userId, ids))
    : [];
  const byId = new Map(names.map((row) => [row.id, row.name]));
  const matches = candidates.map((row) => ({
    ...row,
    actorName: row.actorId ? (byId.get(row.actorId) ?? null) : null,
    targetName: row.targetId ? (byId.get(row.targetId) ?? null) : null,
  }));
  const data = matches.slice(0, input.limit);
  const last = data.at(-1);
  const more = events.length > window;
  return {
    data,
    nextCursor:
      more && last
        ? { at: last.at.toISOString(), source: last.source, id: last.sourceId }
        : null,
  };
};
