/**
 * Withdraws unsold reputation-for-ryo offers and returns their escrowed reputation points.
 */

import { getRyoOfferExpiryCutoff } from "@/libs/blackmarket";
import { deleteOpenRyoTrade, listExpiredRyoTrades } from "@/queries/blackmarket";
import { refundUserReputationPoints } from "@/queries/profile";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";

/** Expired offers returned per cleaner run; the rest follow on the next run. */
const EXPIRE_BATCH_SIZE = 500;

/**
 * Withdraw one unsold offer and return its reputation points to the seller. Delisting and
 * expiry both use this path. The guarded delete claims the offer, so a purchase, a delist or
 * another cleaner run that got there first leaves nothing to refund. MySQL cannot delete one
 * row and update another in a single statement, so the claim and the refund share a short
 * transaction: a failed refund must not leave the offer gone and the points lost.
 *
 * @returns whether this call withdrew the offer and refunded its points
 */
export const returnRyoOffer = async (
  client: DrizzleClient,
  offer: { id: string; creatorUserId: string; repsForSale: number },
) =>
  retryOnDeadlock(() =>
    client.transaction(async (tx) => {
      const claimed = await deleteOpenRyoTrade(tx, offer.id);
      if (claimed.rowsAffected === 0) return false;
      const refunded = await refundUserReputationPoints(
        tx,
        offer.repsForSale,
        offer.creatorUserId,
      );
      // Roll back the deletion if a seller rename made the selected ownership stale.
      if (refunded.rowsAffected === 0) {
        throw new Error("Offer seller changed; please try again");
      }
      return true;
    }),
  );

/**
 * Return every unsold offer listed for longer than RYO_FOR_REP_DAYS_LISTED. Offers are
 * returned one after the other, never concurrently, because PlanetScale serializes the
 * statements of each transaction; a repeated or overlapping run finds nothing left to return.
 */
export const expireRyoOffers = async (client: DrizzleClient, now = new Date()) => {
  const offers = await listExpiredRyoTrades(
    client,
    getRyoOfferExpiryCutoff(now),
    EXPIRE_BATCH_SIZE,
  );
  let returned = 0;
  for (const offer of offers) {
    if (await returnRyoOffer(client, offer)) returned += 1;
  }
  return { returned };
};
