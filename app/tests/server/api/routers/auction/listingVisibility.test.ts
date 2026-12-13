import { beforeEach, expect, it } from "bun:test";
import { auctionBid, auctionListing, item, userData, userItem } from "@/drizzle/schema";
import { auctionRouter } from "@/server/api/routers/auction";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/** A listing read by id shows only what the listing browser would show that player. */
describeWithDatabase("auction listing visibility by id", () => {
  beforeEach(async () => {
    await resetTables(auctionBid, auctionListing, userItem, item, userData);
    await insertUsers([
      { userId: "seller", level: 50 },
      { userId: "target", level: 10 },
      { userId: "in-band", level: 50 },
      { userId: "out-of-band", level: 10 },
      { userId: "former-bidder", level: 10 },
      { userId: "moderator", level: 10, role: "MODERATOR" },
    ]);
    await insertItems([{ id: "lot", name: "Auction lot", canBeTraded: true }]);
    await insertUserItems(
      ["banded", "direct"].map((id) => ({
        id: `${id}-instance`,
        itemId: "lot",
        userId: "seller",
        isInAuction: true,
      })),
    );
    const db = await getTestDatabase();
    const listing = {
      sellerId: "seller",
      itemId: "lot",
      quantity: 1,
      startingPrice: 10,
      currentPrice: 20,
      expiresAt: new Date(Date.now() + 3_600_000),
    };
    await db.insert(auctionListing).values([
      {
        ...listing,
        id: "banded",
        userItemId: "banded-instance",
        listingType: "AUCTION",
        bidderMinLevel: 40,
        bidderMaxLevel: 60,
      },
      {
        ...listing,
        id: "direct",
        userItemId: "direct-instance",
        listingType: "DIRECT",
        targetUserId: "target",
      },
    ]);
    await db.insert(auctionBid).values({
      id: "bid",
      auctionId: "banded",
      bidderId: "former-bidder",
      amount: 20,
    });
  });

  const visible = async (userId: string, auctionId: string) =>
    !!(await (await callerFor(auctionRouter, userId)).getAuctionListing({ auctionId }));

  it("hides a level-banded auction and its bids from players outside the band", async () => {
    expect(await visible("out-of-band", "banded")).toBe(false);
    expect(await visible("in-band", "banded")).toBe(true);
    expect(await visible("seller", "banded")).toBe(true);
    expect(await visible("former-bidder", "banded")).toBe(true);
    expect(await visible("moderator", "banded")).toBe(true);
  });

  it("shows a direct listing only to its parties and staff", async () => {
    expect(await visible("in-band", "direct")).toBe(false);
    expect(await visible("target", "direct")).toBe(true);
    expect(await visible("seller", "direct")).toBe(true);
    expect(await visible("moderator", "direct")).toBe(true);
  });
});
