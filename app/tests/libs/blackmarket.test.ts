import { describe, expect, it } from "bun:test";
import { RYO_CAP, RYO_FOR_REP_DAYS_LISTED } from "@/drizzle/constants";
import {
  getRyoOfferDaysLeft,
  getRyoOfferExpiryCutoff,
  getRyoOfferExpiryDate,
  isRyoOfferAboveCap,
} from "@/libs/blackmarket";
import { blackMarketOfferSchema } from "@/validators/blackmarket";

const DAY_MS = 86_400_000;
const NOW = new Date("2026-12-05T12:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

describe("ryo offer expiry", () => {
  it("expires an offer RYO_FOR_REP_DAYS_LISTED days after listing", () => {
    expect(getRyoOfferExpiryDate(daysAgo(0)).getTime()).toBe(
      NOW.getTime() + RYO_FOR_REP_DAYS_LISTED * DAY_MS,
    );
    expect(getRyoOfferExpiryCutoff(NOW)).toEqual(daysAgo(RYO_FOR_REP_DAYS_LISTED));
  });

  it("counts whole days left, rounded up, and never below zero", () => {
    expect(getRyoOfferDaysLeft(daysAgo(0), NOW)).toBe(RYO_FOR_REP_DAYS_LISTED);
    expect(getRyoOfferDaysLeft(daysAgo(0.5), NOW)).toBe(RYO_FOR_REP_DAYS_LISTED);
    expect(getRyoOfferDaysLeft(daysAgo(RYO_FOR_REP_DAYS_LISTED - 0.5), NOW)).toBe(1);
    expect(getRyoOfferDaysLeft(daysAgo(RYO_FOR_REP_DAYS_LISTED), NOW)).toBe(0);
    expect(getRyoOfferDaysLeft(daysAgo(730), NOW)).toBe(0);
  });
});

describe("ryo offer price cap", () => {
  it("marks only prices above RYO_CAP", () => {
    expect(isRyoOfferAboveCap(RYO_CAP)).toBe(false);
    expect(isRyoOfferAboveCap(RYO_CAP + 1)).toBe(true);
  });

  it("rejects an offer form priced above RYO_CAP", () => {
    expect(blackMarketOfferSchema.safeParse({ reps: 10, ryo: RYO_CAP }).success).toBe(
      true,
    );
    expect(
      blackMarketOfferSchema.safeParse({ reps: 10, ryo: RYO_CAP + 1 }).success,
    ).toBe(false);
  });
});
