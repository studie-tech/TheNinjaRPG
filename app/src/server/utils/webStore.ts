import { nanoid } from "nanoid";
import { STORE_ORDER_RESERVATION_MINUTES } from "@/drizzle/constants";
import type { userData, userItem } from "@/drizzle/schema";
import { getEffectiveStackSize, splitIntoStacks } from "@/libs/item";
import { insertUserItems } from "@/queries/item";
import {
  findUserDataForAuthorize,
  findWebStoreBundleForCheckBundlePurchaseLimit,
  findWebStoreOrderById,
  insertPaypalTransactionForDeliverStoreOrder,
  insertWebStoreOrderForReserve,
  listCheckoutUserIdAliases,
  listItemForAuthorize,
  listItemForDeliverStoreOrder,
  lockStoreParticipants,
  selectUserDataForDeliverStoreOrder,
  selectUserDataForReserve,
  selectWebStoreOrderForCheckBundlePurchaseLimit,
  updateUserDataForDeliverStoreOrder,
  updateWebStoreOrderForAuthorize,
  updateWebStoreOrderForDeliverStoreOrder,
  updateWebStoreOrderForReserve,
} from "@/queries/paypal";
import { completeStaffAudit } from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";
import { queryInTransaction } from "@/server/utils/concurrency";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { reputationAllowanceUsed } from "@/server/utils/purchases/allowance";
import { preparePurchaseStaffAudit } from "@/server/utils/purchases/audit";
import { isDeletedStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { requireStaffAuditWrite } from "@/server/utils/staffAudit";
import { dynamicMonthlyRepCap, getStoreBundleMinimumPriceCents } from "@/utils/paypal";
import { type StoreContents, storeContentsSchema } from "@/validators/points";
import type { StaffAuditChanges } from "@/validators/staffAudit";

/** Delivery failures that are safe to show the buyer; retries re-run the same delivery. */
export const STORE_DELIVERY_ERRORS = {
  snapshotMissing:
    "Checkout snapshot not found. Contact support with your payment receipt.",
  paymentMismatch:
    "Payment does not match this checkout. Contact support with your payment receipt.",
  itemUnavailable:
    "A purchased item is unavailable. Contact support; your payment can be retried.",
  recipientUnavailable:
    "Recipient unavailable. Contact support with your payment receipt.",
} as const;

/** Whether a provider amount and invoice are exactly what the checkout snapshot quoted. */
export const storePaymentMatches = (
  order: { id: string; priceCents: number },
  payment: { currency?: string; value?: string; invoiceId?: string },
) =>
  payment.currency === "USD" &&
  !!payment.value &&
  /^\d+(?:\.\d{1,2})?$/.test(payment.value) &&
  Math.round(Number(payment.value) * 100) === order.priceCents &&
  payment.invoiceId === order.id;

/** Distinguish snapshot-backed purchases from legacy PayPal custom IDs during recovery. */
export const readStoreCustomId = (value?: string) =>
  value?.startsWith("store:") ? value.slice(6) : undefined;

/**
 * Save a server-priced quote and reserve the buyer's allowance and bundle slot.
 * Bundle capacity belongs to the recipient; reputation allowance belongs to the payer.
 */
export const reserveStoreOrder = async (
  client: DrizzleClient,
  buyerId: string,
  recipientId: string,
  offer: {
    name: string;
    priceCents: number;
    contents: StoreContents;
    bundleId?: string;
  },
) => {
  const needsBuyerLock = offer.contents.reputationPoints > 0 || !!offer.bundleId;
  const reserve = async (db: DrizzleClient) => {
    const buyerQuery = selectUserDataForReserve(db, buyerId);
    const participants = await (needsBuyerLock
      ? lockStoreParticipants(db, offer.bundleId ? [buyerId, recipientId] : [buyerId])
      : buyerQuery);
    const buyer = participants.find((user) => user.userId === buyerId);
    if (!buyer || buyer.isBanned)
      return {
        success: false as const,
        message: "This account cannot make purchases",
      };
    // A retry replaces the buyer's own unstarted quote for this offer instead of being
    // blocked by it: a closed PayPal window must not hold a one-time bundle for minutes.
    await updateWebStoreOrderForReserve(db, buyerId, recipientId, offer.bundleId);
    const bundleError = offer.bundleId
      ? await checkBundlePurchaseLimit(db, recipientId, offer.bundleId)
      : null;
    if (bundleError) return { success: false as const, message: bundleError };
    const allowanceError = await checkStoreAllowance(
      db,
      buyer,
      offer.contents.reputationPoints,
    );
    if (allowanceError) return { success: false as const, message: allowanceError };
    const order = {
      id: nanoid(),
      buyerId,
      recipientId,
      bundleId: offer.bundleId,
      name: offer.name,
      priceCents: offer.priceCents,
      contents: offer.contents,
      expiresAt: new Date(Date.now() + STORE_ORDER_RESERVATION_MINUTES * 60_000),
    };
    await insertWebStoreOrderForReserve(db, order);
    return { success: true as const, message: "Checkout ready", order };
  };
  // Capacity is a SUM/COUNT over other orders, not a remaining-balance row that a
  // single WHERE/CAS can decrement. Different checkout IDs share the payer and recipient
  // locks in stable ID order across that read and INSERT, or both can reserve the same capacity.
  // Unlimited bundles participate because staff can enable a limit during checkout;
  // zero-reputation custom offers stay outside the transaction.
  return retryOnDeadlock(() =>
    needsBuyerLock ? client.transaction(reserve) : reserve(client),
  );
};

/**
 * Deliver a verified capture once from its immutable checkout snapshot.
 * Paid recovery honors that snapshot even if the offer or its limit has changed;
 * its claim, receipt and rewards commit together to prevent partial delivery.
 */
export const deliverStoreOrder = async (
  client: DrizzleClient,
  input: {
    snapshotId: string;
    captureId: string;
    orderId: string;
    currency: string;
    value: string;
    invoiceId?: string;
    raw: unknown;
  },
) => {
  const order = await findWebStoreOrderById(client, input.snapshotId);
  if (!order) throw new Error(STORE_DELIVERY_ERRORS.snapshotMissing);
  if (!storePaymentMatches(order, input))
    throw new Error(STORE_DELIVERY_ERRORS.paymentMismatch);
  if (order.grantedAt) return { success: true, message: "Purchase already delivered" };
  const contents = storeContentsSchema.parse(order.contents);
  const items = contents.items.length
    ? await listItemForDeliverStoreOrder(client, contents)
    : [];
  const grants: (typeof userItem.$inferInsert)[] = [];
  for (const reward of contents.items) {
    const definition = items.find((i) => i.id === reward.id);
    if (!definition) throw new Error(STORE_DELIVERY_ERRORS.itemUnavailable);
    const stacks = splitIntoStacks(reward.quantity, getEffectiveStackSize(definition));
    for (const quantity of stacks)
      grants.push({
        id: nanoid(),
        userId: order.recipientId,
        itemId: reward.id,
        quantity,
      });
  }
  // Capture uniqueness lives on the order; its claim must commit with the allowance
  // receipt and rewards so retries and account cleanup see the same delivery state.
  // A guarded multi-table UPDATE cannot also INSERT the new receipt/inventory rows.
  return retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const claim = await updateWebStoreOrderForDeliverStoreOrder(tx, input, order);
      if (claim.rowsAffected !== 1) {
        const current = await findWebStoreOrderById(tx, order.id);
        return current?.grantedAt
          ? { success: true, message: "Purchase already delivered" }
          : {
              success: false,
              message:
                "The checkout account changed. Retry delivery using Lookup Transaction.",
            };
      }
      // Public receipts contain game value only, never provider references or cash amounts.
      const auditId = await preparePurchaseStaffAudit(tx, {
        actorId: order.buyerId,
        targetId: order.recipientId,
        kind: "PURCHASE_GIFT",
        changes: (
          [
            {
              field: "money",
              effect: "delta",
              party: "target",
              before: null,
              after: contents.money,
            },
            {
              field: "reputationPoints",
              effect: "delta",
              party: "target",
              before: null,
              after: contents.reputationPoints,
            },
          ] satisfies StaffAuditChanges
        ).filter((change) => change.after !== 0),
        assets: grants.map((row) => ({
          type: "item",
          operation: "grant",
          definitionId: row.itemId,
          name: items.find((item) => item.id === row.itemId)?.name,
          definitionVersion: items
            .find((item) => item.id === row.itemId)
            ?.updatedAt.toISOString(),
          instanceId: row.id ?? null,
          quantity: row.quantity ?? 1,
          party: "target",
        })),
      });
      if (!auditId) throw new Error(STORE_DELIVERY_ERRORS.recipientUnavailable);
      // Item-only offers still require a recipient, but must not interpret a no-op +0 as absence.
      if (contents.reputationPoints === 0 && contents.money === 0) {
        const [recipient] = await selectUserDataForDeliverStoreOrder(tx, order);
        if (!recipient) throw new Error(STORE_DELIVERY_ERRORS.recipientUnavailable);
      } else {
        const credited = await updateUserDataForDeliverStoreOrder(tx, contents, order);
        if (credited.rowsAffected !== 1)
          throw new Error(STORE_DELIVERY_ERRORS.recipientUnavailable);
      }
      if (grants.length) await insertUserItems(tx, grants);
      await insertPaypalTransactionForDeliverStoreOrder(tx, order, input, contents);
      requireStaffAuditWrite((await completeStaffAudit(tx, auditId)).rowsAffected, 1);
      return {
        success: true,
        message: `${order.name} delivered`,
        delivery: { recipientId: order.recipientId, contents },
        purchase: {
          transactionId: input.captureId,
          name: order.name,
          value: order.priceCents / 100,
          currency: "USD" as const,
          snapshotId: order.id,
        },
      };
    }),
  );
};

/**
 * Revalidate a quote and claim its attempt immediately before capturing payment.
 * Returns null when capture may proceed, otherwise a recoverable user-facing error.
 * The caller retains the attempt token to release only its own confirmed decline.
 */
export const authorizeStoreCapture = async (
  client: DrizzleClient,
  snapshotId: string,
  buyerId: string,
  captureAttemptId = nanoid(),
) => {
  const snapshot = await findWebStoreOrderById(client, snapshotId);
  if (!snapshot) return "This checkout is not available for your account";
  const needsBuyerLock = snapshot.contents.reputationPoints > 0 || !!snapshot.bundleId;
  const authorize = async (db: DrizzleClient) => {
    const buyerQuery = selectUserDataForReserve(db, buyerId);
    // Acquire the lock before consistent reads so queued captures see prior refreshes.
    const participants = await (needsBuyerLock
      ? lockStoreParticipants(
          db,
          snapshot.bundleId ? [buyerId, snapshot.recipientId] : [buyerId],
        )
      : buyerQuery);
    const buyer = participants.find((user) => user.userId === buyerId);
    if (!buyer || buyer.isBanned || snapshot.buyerId !== buyerId)
      return "This checkout is not available for your account";
    if (snapshot.grantedAt) return null;
    const bundleError = snapshot.bundleId
      ? await checkBundlePurchaseLimit(
          db,
          snapshot.recipientId,
          snapshot.bundleId,
          snapshot.id,
        )
      : null;
    if (bundleError) return bundleError;
    if (isDeletedStoreUserId(snapshot.recipientId))
      return "The recipient account was deleted. No payment was captured.";
    const recipientQuery = findUserDataForAuthorize(db, snapshot);
    const aliasesQuery = listCheckoutUserIdAliases(db, buyerId, snapshot.recipientId);
    const itemsQuery = snapshot.contents.items.length
      ? listItemForAuthorize(db, snapshot)
      : [];
    const [recipient, aliases, items] = needsBuyerLock
      ? await queryInTransaction([recipientQuery, aliasesQuery, itemsQuery])
      : await Promise.all([recipientQuery, aliasesQuery, itemsQuery]);
    if (
      !recipient ||
      recipient.isBanned ||
      recipient.isAi ||
      aliases.some((alias) => isDeletedStoreUserId(alias.newUserId))
    )
      return "The recipient account is no longer available. No payment was captured.";
    if (items.length !== snapshot.contents.items.length)
      return "An item in this checkout is no longer available. No payment was captured.";
    // Stop unpaid quotes that became too cheap; completed captures bypass this preflight.
    if (snapshot.priceCents < getStoreBundleMinimumPriceCents(snapshot.contents, items))
      return "This checkout's price needs updating. Start a new checkout. No payment was captured.";
    const error = await checkStoreAllowance(
      db,
      buyer,
      snapshot.contents.reputationPoints,
      snapshot.id,
    );
    if (error) return error;
    // Snapshot contents stay fixed; guard identities changed by account repair/deletion.
    const refreshed = await updateWebStoreOrderForAuthorize(
      db,
      captureAttemptId,
      snapshot,
      buyerId,
    );
    if (refreshed.rowsAffected !== 1) {
      const current = await findWebStoreOrderById(db, snapshot.id);
      return current?.buyerId === buyerId && current.grantedAt
        ? null
        : "The checkout account changed. Retry checkout. No payment was captured.";
    }
    return null;
  };
  // A CAS on this order alone cannot serialize competing expired orders that both
  // observe a free allowance/bundle slot. Hold the payer and recipient locks through the
  // aggregate check and refresh. Its scope matches reservation creation above;
  // recheck live quotes too, since paid history and staff limits can change.
  return retryOnDeadlock(() =>
    needsBuyerLock ? client.transaction(authorize) : authorize(client),
  );
};

/**
 * Reject unavailable offers or exhausted lifetime usage on the recipient's account.
 * The caller must hold the recipient lock until its reservation INSERT/refresh finishes.
 * Exclude the current quote when refreshing its own slot; paid or in-flight captures
 * retain capacity beyond quote expiry, while an unstarted abandoned quote can expire.
 */
const checkBundlePurchaseLimit = async (
  client: DrizzleClient,
  recipientId: string,
  bundleId: string,
  excludeOrderId?: string,
) => {
  const bundle = await findWebStoreBundleForCheckBundlePurchaseLimit(client, bundleId);
  if (!bundle?.isActive)
    return "This bundle is no longer available. No payment was captured.";
  if (bundle.purchaseLimit === 0) return null;
  const [usage] = await selectWebStoreOrderForCheckBundlePurchaseLimit(
    client,
    recipientId,
    bundleId,
    excludeOrderId,
  );
  return (usage?.count ?? 0) >= bundle.purchaseLimit
    ? "The recipient has reached this bundle's purchase limit, including other open checkouts. No payment was captured."
    : null;
};

/** Count paid reputation and live reservations; positive reservations hold the buyer lock. */
const checkStoreAllowance = async (
  client: DrizzleClient,
  buyer: typeof userData.$inferSelect,
  points: number,
  excludeOrderId?: string,
) => {
  const used = await reputationAllowanceUsed(client, buyer.userId, {
    excludeStoreOrderId: excludeOrderId,
  });
  return used + points > dynamicMonthlyRepCap(buyer)
    ? "This exceeds your monthly reputation allowance, including other open checkouts. No payment was captured."
    : null;
};
