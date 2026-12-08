import { nanoid } from "nanoid";
import { z } from "zod";
import {
  getAuctionOfferCreditUserUpdate,
  getCreateAuctionOfferUserUpdate,
} from "@/deltas/auctionOffers";
import {
  AUCTION_HOUSE_MIN_LEVEL,
  AUCTION_LISTING_STATES,
  AUCTION_OFFER_TYPES,
  auctionHouseLevelMessage,
} from "@/drizzle/constants";
import type { UserData, UserItemWithRelations } from "@/drizzle/schema";
import { isEquippableUserItem, isImbuing } from "@/libs/item";
import { getAuctionPriceError, isOfferTradeableItem } from "@/libs/itemEconomy";
import {
  fetchOfferItem,
  findAuctionOfferForAcceptAuctionOffer,
  findAuctionOfferForCancelAuctionOffer,
  insertAuctionOfferForCreateAuctionOffer,
  insertUserItemForMoveOfferItem,
  listAuctionOfferForGetAuctionOffers,
  listItemForGetAuctionOfferItems,
  logOffer,
  updateAuctionOfferForAcceptAuctionOffer,
  updateAuctionOfferForCancelAuctionOffer,
  updateUserDataForAcceptAuctionOffer,
  updateUserDataForClaimOfferUser,
  updateUserDataForCreateAuctionOffer,
  updateUserItemForCancelAuctionOffer,
  updateUserItemForMoveOfferItem,
} from "@/queries/auctionOffers";
import { fetchItem } from "@/queries/item";
import { findUserById } from "@/queries/profile";
import { completeStaffAudit } from "@/queries/staffAudit";
import { errorResponse, protectedProcedure } from "@/server/api/trpc";
import type { DrizzleClient, DrizzleTransaction } from "@/server/db";
import { mergeUserItemStacks, ownerOutOfBattle } from "@/server/utils/itemStacks";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { deferPushToUsers } from "@/server/utils/push/defer";
import { tradeUpdate } from "@/server/utils/push/messages";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { createAuctionOfferSchema } from "@/validators/auction";
import type { StaffAuditAssets } from "@/validators/staffAudit";
import {
  type UserDeltaResponse,
  userDeltaResponseSchema,
} from "@/validators/userCache";

const getAuctionOffersSchema = z.object({
  offerType: z.enum(AUCTION_OFFER_TYPES),
  status: z.enum(AUCTION_LISTING_STATES).default("ACTIVE"),
  onlyMine: z.boolean().default(false),
  search: z.string().max(100).default(""),
  limit: z.int().min(1).max(100).default(10),
  cursor: z.int().min(0).nullish(),
});

const auctionOfferIdSchema = z.object({ offerId: z.string().min(1) });

const acceptAuctionOfferSchema = auctionOfferIdSchema.extend({
  userItemId: z.string().min(1),
});

export const auctionOfferProcedures = {
  getAuctionOfferItems: protectedProcedure.query(({ ctx }) =>
    listItemForGetAuctionOfferItems(ctx.drizzle),
  ),

  getAuctionOffers: protectedProcedure
    .input(getAuctionOffersSchema)
    .query(async ({ ctx, input }) => {
      const rows = await listAuctionOfferForGetAuctionOffers(ctx.drizzle, input, ctx);
      return {
        data: rows.slice(0, input.limit),
        nextCursor: rows.length > input.limit ? (input.cursor ?? 0) + 1 : null,
      };
    }),

  createAuctionOffer: protectedProcedure
    .input(createAuctionOfferSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [user, requested, offered] = await Promise.all([
        findUserById(ctx.drizzle, ctx.userId),
        fetchItem(ctx.drizzle, input.requestedItemId),
        input.offerType === "TRADE"
          ? fetchOfferItem(ctx.drizzle, input.offeredUserItemId, ctx.userId)
          : Promise.resolve(undefined),
      ]);
      const userError = offerUserError(user);
      if (userError) return errorResponse(userError);
      if (!requested || !isOfferTradeableItem(requested) || requested.hidden)
        return errorResponse("Requested item is not tradable");
      if (input.offerType === "REQUEST" && requested.itemType !== "MATERIAL")
        return errorResponse("Ryo requests are for materials");
      if (!requested.canStack && input.requestedQuantity !== 1)
        return errorResponse("Non-stackable items must have quantity 1");
      if (input.offerType === "REQUEST") {
        const priceError = getAuctionPriceError(
          requested,
          "AUCTION",
          input.ryo,
          input.requestedQuantity,
          "MONEY",
        );
        if (priceError) return errorResponse(priceError);
      } else {
        const itemError = offerItemError(offered, input.offeredQuantity);
        if (itemError) return errorResponse(itemError);
      }
      const id = nanoid();
      return runOfferMutation(ctx.drizzle, async (tx) => {
        let offeredUserItemId: string | null = null;
        if (input.offerType === "REQUEST") {
          const debit = await updateUserDataForCreateAuctionOffer(
            tx,
            input,

            ctx,
          );
          requireOfferWrite(
            debit.rowsAffected,
            "Insufficient funds in bank or trading access changed",
          );
        } else if (offered) {
          await claimOfferUser(tx, ctx.userId);
          offeredUserItemId = await moveOfferItem(
            tx,
            offered,
            input.offeredQuantity,
            ctx.userId,
            true,
          );
        }
        await insertAuctionOfferForCreateAuctionOffer(
          tx,
          id,
          ctx,
          input,
          offeredUserItemId,
          offered?.itemId ?? null,
        );
        await logOffer(tx, ctx.userId, id, "CREATE", input);
        return {
          success: true,
          message: "Offer posted; your payment is reserved until accepted or cancelled",
          ...getCreateAuctionOfferUserUpdate({ input }),
        };
      });
    }),

  acceptAuctionOffer: protectedProcedure
    .input(acceptAuctionOfferSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const [offer, accepter, supplied] = await Promise.all([
        findAuctionOfferForAcceptAuctionOffer(ctx.drizzle, input),
        findUserById(ctx.drizzle, ctx.userId),
        fetchOfferItem(ctx.drizzle, input.userItemId, ctx.userId),
      ]);
      if (offer?.status !== "ACTIVE") return errorResponse("Offer is no longer active");
      if (offer.ownerId === ctx.userId)
        return errorResponse("You cannot accept your own offer");
      const userError = offerUserError(accepter) ?? offerUserError(offer.owner);
      if (userError) return errorResponse(userError);
      if (
        !offer.requestedItem ||
        !isOfferTradeableItem(offer.requestedItem) ||
        supplied?.itemId !== offer.requestedItemId
      )
        return errorResponse("Choose the requested item from your inventory");
      const itemError = offerItemError(supplied, offer.requestedQuantity);
      if (itemError) return errorResponse(itemError);
      if (
        offer.offerType === "TRADE" &&
        (!offer.offeredUserItem ||
          !isOfferTradeableItem(offer.offeredUserItem.item) ||
          !offer.offeredUserItem.isInAuction ||
          offer.offeredUserItem.userId !== offer.ownerId ||
          offer.offeredUserItem.quantity !== offer.offeredQuantity)
      )
        return errorResponse("Offered item is no longer available");
      if (
        offer.offeredUserItem &&
        (offer.offeredUserItem.storedAtHome ||
          offer.offeredUserItem.equipped !== "NONE")
      )
        return errorResponse(
          "The seller's offered item is currently unavailable; ask them to retrieve it or cancel the offer",
        );
      if (!supplied) return errorResponse("Item is unavailable");
      const result = await runOfferMutation(ctx.drizzle, async (tx) => {
        // Claim the offer before either side moves. Every subsequent write rolls back on conflict.
        const claim = await updateAuctionOfferForAcceptAuctionOffer(tx, ctx, offer);
        requireOfferWrite(
          claim.rowsAffected,
          "Offer was accepted or cancelled; please refresh",
        );
        // Stable account order keeps concurrent exchanges from taking opposite user-row locks.
        for (const id of [ctx.userId, offer.ownerId].sort())
          await claimOfferUser(tx, id);
        const suppliedCopyId = await moveOfferItem(
          tx,
          supplied,
          offer.requestedQuantity,
          offer.ownerId,
          false,
        );
        const assets: StaffAuditAssets = [
          {
            type: "item",
            operation: "transfer",
            definitionId: supplied.itemId,
            name: supplied.item.name,
            definitionVersion: supplied.item.updatedAt.toISOString(),
            instanceId: suppliedCopyId,
            sourceInstanceId: supplied.id,
            quantity: offer.requestedQuantity,
            party: "target",
          },
        ];
        if (offer.offerType === "REQUEST") {
          const payment = await updateUserDataForAcceptAuctionOffer(tx, offer, ctx);
          requireOfferWrite(payment.rowsAffected, "Recipient account is unavailable");
        } else if (offer.offeredUserItem) {
          const offeredCopyId = await moveOfferItem(
            tx,
            offer.offeredUserItem,
            offer.offeredQuantity ?? 0,
            ctx.userId,
            false,
            true,
          );
          assets.push({
            type: "item",
            operation: "transfer",
            definitionId: offer.offeredUserItem.itemId,
            name: offer.offeredUserItem.item.name,
            definitionVersion: offer.offeredUserItem.item.updatedAt.toISOString(),
            instanceId: offeredCopyId,
            sourceInstanceId: offer.offeredUserItem.id,
            quantity: offer.offeredQuantity ?? 0,
            party: "actor",
          });
        }
        const receiptId = await prepareStaffAudit(tx, {
          actorId: ctx.userId,
          targetId: offer.ownerId,
          kind: "ITEM_EXCHANGE",
          sourceId: offer.id,
          changes:
            offer.offerType === "REQUEST"
              ? [
                  {
                    field: "bank",
                    effect: "delta",
                    party: "actor",
                    before: null,
                    after: offer.ryo ?? 0,
                  },
                ]
              : [],
          assets,
        });
        if (!receiptId)
          throw Object.assign(new Error("Exchange participant changed"), {
            name: "AuctionOfferConflict",
          });
        requireOfferWrite(
          (await completeStaffAudit(tx, receiptId)).rowsAffected,
          "Exchange receipt changed",
        );
        await logOffer(tx, ctx.userId, offer.id, "ACCEPT", {
          ownerId: offer.ownerId,
          userItemId: supplied.id,
          requestedQuantity: offer.requestedQuantity,
          ryo: offer.ryo,
          offeredUserItemId: offer.offeredUserItemId,
        });
        return {
          success: true,
          message: "Offer accepted; items and payment delivered",
          ...getAuctionOfferCreditUserUpdate({
            offerOfferType: offer.offerType,
            offerRyo: offer.ryo,
          }),
        };
      });
      if (result.success) {
        deferPushToUsers(ctx.drizzle, [offer.ownerId], tradeUpdate(offer.id));
        // Each side's delivery joins the stack that player already carries.
        await Promise.all([
          mergeUserItemStacks(
            ctx.drizzle,
            offer.ownerId,
            [offer.requestedItemId],
            false,
            ownerOutOfBattle(),
          ),
          offer.offeredUserItem &&
            mergeUserItemStacks(
              ctx.drizzle,
              ctx.userId,
              [offer.offeredUserItem.itemId],
              false,
              ownerOutOfBattle(),
            ),
        ]);
      }
      return result;
    }),

  cancelAuctionOffer: protectedProcedure
    .input(auctionOfferIdSchema)
    .output(userDeltaResponseSchema)
    .mutation(async ({ ctx, input }) => {
      const offer = await findAuctionOfferForCancelAuctionOffer(
        ctx.drizzle,
        input,
        ctx,
      );
      if (offer?.status !== "ACTIVE") return errorResponse("Offer is no longer active");
      const result = await runOfferMutation(ctx.drizzle, async (tx) => {
        const claim = await updateAuctionOfferForCancelAuctionOffer(tx, offer, ctx);
        requireOfferWrite(
          claim.rowsAffected,
          "Offer was accepted or cancelled; please refresh",
        );
        if (offer.offerType === "REQUEST") {
          const refund = await updateUserDataForAcceptAuctionOffer(tx, offer, ctx);
          requireOfferWrite(refund.rowsAffected, "Account is unavailable");
        } else {
          // Cancellation reclaims the owner's row even if an in-flight grant changed its quantity.
          const release = await updateUserItemForCancelAuctionOffer(tx, offer, ctx);
          requireOfferWrite(release.rowsAffected, "Reserved item is unavailable");
        }
        await logOffer(tx, ctx.userId, offer.id, "CANCEL", {
          ryo: offer.ryo,
          offeredUserItemId: offer.offeredUserItemId,
        });
        return {
          success: true,
          message: "Offer cancelled; reserved payment returned",
          ...getAuctionOfferCreditUserUpdate({
            offerOfferType: offer.offerType,
            offerRyo: offer.ryo,
          }),
        };
      });
      // The released item joins the stack its owner already carries.
      if (result.success && offer.offeredUserItem)
        await mergeUserItemStacks(
          ctx.drizzle,
          ctx.userId,
          [offer.offeredUserItem.itemId],
          false,
          ownerOutOfBattle(),
        );
      return result;
    }),
};

const offerUserError = (user: UserData | undefined | null) => {
  if (!user) return "Account not found";
  if (user.isBanned || user.isTradeBanned) return "Account is banned from trading";
  if (user.level < AUCTION_HOUSE_MIN_LEVEL) return auctionHouseLevelMessage;
  return null;
};

const claimOfferUser = async (tx: DrizzleTransaction, id: string) => {
  const result = await updateUserDataForClaimOfferUser(tx, id);
  requireOfferWrite(result.rowsAffected, "Trading access changed; please refresh");
};

const offerItemError = (row: UserItemWithRelations | undefined, quantity: number) => {
  if (
    !row ||
    !isOfferTradeableItem(row.item) ||
    row.quantity < quantity ||
    row.equipped !== "NONE" ||
    !isEquippableUserItem(row) ||
    isImbuing(row)
  )
    return "Item is not available for trading";
  if (!row.item.canStack && quantity !== 1)
    return "Non-stackable items must have quantity 1";
  if (quantity < row.quantity && row.imbuements.length > 0)
    return "Cannot split items with imbuements";
  return null;
};

/** Unlike standalone splitting, this split must roll back with the offer and both payments. */
const moveOfferItem = async (
  tx: DrizzleTransaction,
  row: UserItemWithRelations,
  quantity: number,
  recipientId: string,
  reserve: boolean,
  wasReserved = false,
) => {
  const { item: _item, imbuements: _imbuements, ...snapshot } = row;
  const isPartial = quantity < row.quantity;
  const destinationId = isPartial ? nanoid() : row.id;
  const result = await updateUserItemForMoveOfferItem(
    tx,
    isPartial,
    quantity,
    recipientId,
    reserve,
    row,
    wasReserved,
  );
  requireOfferWrite(
    result.rowsAffected,
    "Inventory changed; please refresh and try again",
  );
  if (isPartial)
    await insertUserItemForMoveOfferItem(
      tx,
      snapshot,
      destinationId,
      recipientId,
      quantity,
      reserve,
      row,
    );
  return destinationId;
};

const requireOfferWrite = (rowsAffected: number, message: string) => {
  if (rowsAffected !== 1)
    throw Object.assign(new Error(message), { name: "AuctionOfferConflict" });
};

const runOfferMutation = async (
  database: DrizzleClient,
  work: (tx: DrizzleTransaction) => Promise<UserDeltaResponse>,
) => {
  try {
    // These cross-user exchanges need multiple rows to commit together; a lone guarded update
    // cannot couple an offer claim, a split inventory row and delivery to the other account.
    return await retryOnDeadlock(() => database.transaction(work));
  } catch (error) {
    if (error instanceof Error && error.name === "AuctionOfferConflict")
      return errorResponse(error.message);
    throw error;
  }
};
