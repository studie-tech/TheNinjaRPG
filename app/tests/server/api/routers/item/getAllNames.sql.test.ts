import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { item, userData } from "@/drizzle/schema";
import { isRestrictedCacheReward, isWeightedCacheEffect } from "@/libs/weightedCache";
import { itemRouter } from "@/server/api/routers/item";
import {
  NonCombatConsumeRewardTag,
  RollRandomBloodline,
  UnlockItemVariantTag,
  type ZodAllTags,
} from "@/validators/combat";
import { insertItems, insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

// Only the reward mode marks a cache here; its draft content does not matter to the listing.
const weightedCache = {
  ...NonCombatConsumeRewardTag.parse({}),
  rewardMode: "weightedCache" as const,
};
const reputationReward = NonCombatConsumeRewardTag.parse({ reward_reputation: 5 });
const bloodlineReward = NonCombatConsumeRewardTag.parse({ reward_bloodlines: ["b"] });
const moneyReward = NonCombatConsumeRewardTag.parse({ reward_money: 100 });

/** Items whose listing facts come from their effects, keyed by id. */
const catalogue: { id: string; effects: ZodAllTags[]; bloodlineId?: string }[] = [
  { id: "plain", effects: [] },
  { id: "cache", effects: [weightedCache] },
  { id: "cache-with-reputation", effects: [weightedCache, reputationReward] },
  { id: "bloodline-reward", effects: [bloodlineReward] },
  { id: "money-reward", effects: [moneyReward] },
  { id: "roll", effects: [RollRandomBloodline.parse({})] },
  { id: "bloodline-item", effects: [], bloodlineId: "bloodline" },
  {
    id: "token",
    effects: [
      UnlockItemVariantTag.parse({ variantId: "red" }),
      UnlockItemVariantTag.parse({ variantId: "blue" }),
    ],
  },
];

describeWithDatabase("item names for content selectors", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(item, userData);
    await insertUsers([
      { userId: "player", role: "USER" },
      { userId: "staff", role: "CONTENT" },
    ]);
    await insertItems([
      ...catalogue.map((entry) => ({ ...entry, name: entry.id })),
      { id: "secret", name: "secret", hidden: true },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("derives the effect facts the content selectors read", async () => {
    const names = await (await callerFor(itemRouter, "player")).getAllNames();
    expect(names.map((entry) => entry.id).sort()).toEqual(
      catalogue.map((entry) => entry.id).sort(),
    );
    for (const entry of catalogue) {
      expect(names.find((name) => name.id === entry.id)).toMatchObject({
        isCache: entry.effects.some(isWeightedCacheEffect),
        isRestrictedCacheReward: isRestrictedCacheReward(entry),
        unlockVariantIds: entry.effects.flatMap((effect) =>
          effect.type === "unlockitemvariant" ? [effect.variantId] : [],
        ),
      });
    }
  });

  it("lists hidden items for content staff only", async () => {
    const staff = await (await callerFor(itemRouter, "staff")).getAllNames();
    expect(staff.some((entry) => entry.id === "secret")).toBe(true);
    expect(staff[0]).not.toHaveProperty("hidden");
  });
});
