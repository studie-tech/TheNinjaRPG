import { describe, expect, it } from "bun:test";
import { KESSEN_FIRST_BUNDLE_ITEM_ID, MAX_BULK_SELL_ITEMS } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { UNSELLABLE_CARD_REASON } from "@/libs/item";
import { toggleTickGroup } from "@/libs/itemSelection";
import {
  bulkSellBlockReason,
  bulkSellMessage,
  bulkSellTotals,
  bulkSellVerb,
  warnedItems,
} from "@/libs/itemsPage";
import { DEFAULT_CARD_DATA } from "@/validators/itemCard";

const NOW = new Date("2026-11-05T12:00:00Z");

const row = (
  id: string,
  overrides: Partial<UserItemWithRelations> = {},
  item: Partial<UserItemWithRelations["item"]> = {},
) =>
  ({
    id,
    quantity: 1,
    equipped: "NONE",
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    ...overrides,
    item: {
      name: id,
      rarity: "COMMON",
      cost: 100,
      isEventItem: false,
      inShop: true,
      hidden: false,
      isFarmSeed: false,
      farmSellValue: 0,
      effects: [],
      ...item,
    },
  }) as unknown as UserItemWithRelations;

const user = { anbuId: null } as never;

describe("bulkSellBlockReason", () => {
  it("lets a favorite ticked by hand sell", () => {
    expect(bulkSellBlockReason(row("a", { isFavorite: true }), 0, NOW)).toBeNull();
  });

  it("blocks equipped, home, auction, crafting and unaffordable farm seeds", () => {
    expect(bulkSellBlockReason(row("a"), 0, NOW)).toBeNull();
    expect(bulkSellBlockReason(row("a", { equipped: "HAND_1" }), 0, NOW)).toBe(
      "is equipped",
    );
    expect(bulkSellBlockReason(row("a", { storedAtHome: true }), 0, NOW)).toBe(
      "is stored at home",
    );
    expect(bulkSellBlockReason(row("a", { isInAuction: true }), 0, NOW)).toBe(
      "is in auction",
    );
    expect(
      bulkSellBlockReason(
        row("a", { craftingFinishedAt: new Date("2026-11-06") }),
        0,
        NOW,
      ),
    ).toBe("is being crafted");
    const seed = row(
      "seed",
      {},
      { isFarmSeed: true, inShop: false, farmSellValue: 50 },
    );
    expect(bulkSellBlockReason(seed, 10, NOW)).toBe("needs 50 farm coins to buy back");
    expect(bulkSellBlockReason(seed, 50, NOW)).toBeNull();
  });
});

describe("unsellable Kessen goods", () => {
  const card = (id: string, cardData: Partial<typeof DEFAULT_CARD_DATA>) =>
    row(id, {}, { itemType: "CARD", cardData: { ...DEFAULT_CARD_DATA, ...cardData } });

  it("blocks leaders, Forbidden variants and the First Bundle, also from Select all", () => {
    const leader = card("leader", { kind: "LEADER", row: null });
    const forbidden = card("forbidden", {
      variant: "FORBIDDEN",
      baseCardId: "kessen-moonprowler",
    });
    const bundle = row(
      "bundle",
      {},
      { id: KESSEN_FIRST_BUNDLE_ITEM_ID, itemType: "CONSUMABLE", cost: 0 },
    );
    for (const ui of [leader, forbidden, bundle]) {
      expect(bulkSellBlockReason(ui, 0, NOW)).toBe(UNSELLABLE_CARD_REASON);
    }
    const deckCard = card("deck-card", {});
    expect(bulkSellBlockReason(deckCard, 0, NOW)).toBeNull();
    const sellable = (ui: UserItemWithRelations) => bulkSellBlockReason(ui, 0, NOW);
    expect(
      toggleTickGroup(
        [leader, forbidden, bundle, deckCard],
        [],
        sellable,
        "ALL",
        MAX_BULK_SELL_ITEMS,
      ),
    ).toEqual(["deck-card"]);
  });
});

describe("bulkSellTotals", () => {
  it("sums ryo once per stack and counts zero-price items as drops", () => {
    const totals = bulkSellTotals(
      [
        row("shop", { quantity: 3 }, { cost: 100 }),
        row("event", {}, { isEventItem: true, cost: 900 }),
        row("rare-loot", {}, { inShop: false, cost: 50 }),
        row("free", {}, { cost: 0 }),
      ],
      user,
      undefined,
    );
    // Selling pays 20% of the cost for each stack, rounded down.
    expect(totals).toEqual({ ryo: 60 + 10, sellCount: 2, dropCount: 2 });
  });
});

describe("warnedItems", () => {
  it("warns for rare, epic and legendary only", () => {
    const items = ["COMMON", "RARE", "EPIC", "LEGENDARY"].map((rarity) =>
      row(rarity, {}, { rarity: rarity as never }),
    );
    expect(warnedItems(items).map((item) => item.id)).toEqual([
      "RARE",
      "EPIC",
      "LEGENDARY",
    ]);
  });
});

describe("bulkSellMessage", () => {
  it("separates unknown sale outcomes from confirmed refusals and proceeds", () => {
    expect(bulkSellMessage([], [], [{ name: "Blade" }])).toBe(
      "No sales were confirmed. Could not confirm Blade. Your inventory and ryo will be refreshed.",
    );
    expect(
      bulkSellMessage(
        [60],
        [{ name: "Seed", reason: "is equipped" }],
        [{ name: "Blade" }],
      ),
    ).toBe(
      "Sold 1 item for 60 ryo. 1 stayed: Seed is equipped. Could not confirm Blade. Your inventory and ryo will be refreshed.",
    );
  });
  it("says what sold, what dropped and what stayed", () => {
    expect(bulkSellMessage([60, 200, 0], [])).toBe(
      "Sold 2 items for 260 ryo and dropped 1.",
    );
    expect(bulkSellMessage([0], [])).toBe("Dropped 1 item.");
    expect(bulkSellMessage([60], [{ name: "Blade", reason: "is equipped" }])).toBe(
      "Sold 1 item for 60 ryo. 1 stayed: Blade is equipped.",
    );
    expect(
      bulkSellMessage(
        [],
        [
          { name: "Blade", reason: "is in auction" },
          { name: "Seed", reason: "needs 50 farm coins to buy back" },
        ],
      ),
    ).toBe(
      "Nothing was sold. 2 stayed: Blade is in auction; Seed needs 50 farm coins to buy back.",
    );
  });
});

describe("bulkSellVerb", () => {
  it("says drop only when a stack brings nothing", () => {
    expect(bulkSellVerb({ sellCount: 2, dropCount: 0 })).toBe("Sell");
    expect(bulkSellVerb({ sellCount: 2, dropCount: 1 })).toBe("Sell or drop");
    expect(bulkSellVerb({ sellCount: 0, dropCount: 1 })).toBe("Drop");
  });
});

it("uses the field stack's rounded quote including village discounts", () => {
  const hall = [
    {
      level: 5,
      temporaryLevelBonus: 0,
      temporaryLevelBonusExpiresAt: null,
      raidBoostExpiresAt: null,
      itemDiscountPerLvl: 3,
    },
  ] as unknown as NonNullable<Parameters<typeof bulkSellTotals>[2]>;
  const herbs = row(
    "Sunroot",
    { quantity: 5 },
    { itemType: "MATERIAL", canBeGathered: true, inShop: false, cost: 1 },
  );
  expect(bulkSellTotals([herbs], user, undefined).sellCount).toBe(1);
  expect(bulkSellTotals([herbs], user, hall).dropCount).toBe(1);
  const stack = { ...herbs, quantity: 20 };
  expect(bulkSellTotals([herbs, stack], user, hall)).toEqual({
    ryo: 1,
    sellCount: 1,
    dropCount: 1,
  });
  expect(
    bulkSellTotals(
      [{ ...stack, item: { ...stack.item, isEventItem: true } }],
      user,
      hall,
    ).dropCount,
  ).toBe(1);
});
