import {
  RYO_CAP,
  RYO_FOR_REP_DAYS_FROZEN,
  RYO_FOR_REP_DAYS_LISTED,
} from "@/drizzle/constants";
import { DAY_S, secondsFromDate } from "@/utils/time";

/** When a reputation-for-ryo offer leaves its freeze window and its creator may delist it. */
export const getRyoOfferUnfreezeDate = (createdAt: Date) =>
  secondsFromDate(RYO_FOR_REP_DAYS_FROZEN * DAY_S, createdAt);

/** When an unsold reputation-for-ryo offer expires and its reputation points return to the seller. */
export const getRyoOfferExpiryDate = (createdAt: Date) =>
  secondsFromDate(RYO_FOR_REP_DAYS_LISTED * DAY_S, createdAt);

/** Listing time below which an offer counts as expired: offers created before it are returned. */
export const getRyoOfferExpiryCutoff = (now: Date) =>
  secondsFromDate(-RYO_FOR_REP_DAYS_LISTED * DAY_S, now);

/** Whole days left before an offer expires, rounded up; 0 once it is due. */
export const getRyoOfferDaysLeft = (createdAt: Date, now: Date) =>
  Math.max(
    Math.ceil(
      (getRyoOfferExpiryDate(createdAt).getTime() - now.getTime()) / 1000 / DAY_S,
    ),
    0,
  );

/**
 * Whether a price is above RYO_CAP. The seller's bank receives the price and cannot hold more
 * than RYO_CAP, so such an offer can never be bought.
 */
export const isRyoOfferAboveCap = (requestedRyo: number) => requestedRyo > RYO_CAP;

/** Message shown when an offer's price exceeds what any seller's bank can receive. */
export const ryoOfferAboveCapMessage = `The price cannot exceed ${RYO_CAP.toLocaleString("en-US")} ryo, the most a bank can hold`;
