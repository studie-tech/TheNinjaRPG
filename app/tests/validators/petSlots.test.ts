import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  AllTags,
  IncreasePetSlots,
  ItemValidator,
  SuperRefinePassiveEffects,
} from "@/validators/combat";
import { validItemInput } from "../setup/items";

const scroll = validItemInput({
  itemType: "CONSUMABLE",
  destroyOnUse: true,
  preventBattleUsage: true,
  effects: [IncreasePetSlots.parse({ power: 1 })],
});

describe("IncreasePetSlots", () => {
  it("registers a permanent static self-only integer grant", () => {
    expect(AllTags.parse({ type: "increasepetslots" })).toMatchObject({
      power: 1,
      powerPerLevel: 0,
      target: "SELF",
      calculation: "static",
    });
    expect(IncreasePetSlots.safeParse({ power: 2 }).success).toBe(true);
  });
  it("rejects invalid quantities, scaling and combat duration", () => {
    for (const patch of [
      { power: 0 },
      { power: -1 },
      { power: 1.5 },
      { power: 6 },
      { power: Infinity },
      { power: NaN },
      { calculation: "percentage" },
      { powerPerLevel: 1 },
      { rounds: 3 },
      { target: "INHERIT" },
    ]) {
      expect(IncreasePetSlots.safeParse(patch).success).toBe(false);
    }
  });
  it("accepts only an appropriately configured consumable", () => {
    expect(ItemValidator.parse(scroll)).toMatchObject({ effects: scroll.effects });
    for (const patch of [
      { itemType: "ARMOR" },
      { itemType: "MEAL" },
      { preventBattleUsage: false },
      { destroyOnUse: false },
      { target: "CHARACTER" },
      { method: "AOE_CIRCLE" },
    ])
      expect(ItemValidator.safeParse({ ...scroll, ...patch }).success).toBe(false);
    expect(
      z.array(AllTags).superRefine(SuperRefinePassiveEffects).safeParse(scroll.effects)
        .success,
    ).toBe(false);
  });
  it("bounds the combined grant across every tag on one item", () => {
    expect(
      ItemValidator.safeParse({
        ...scroll,
        effects: [
          IncreasePetSlots.parse({ power: 1 }),
          IncreasePetSlots.parse({ power: 1 }),
        ],
      }).success,
    ).toBe(true);
    expect(
      ItemValidator.safeParse({
        ...scroll,
        effects: [
          IncreasePetSlots.parse({ power: 5 }),
          IncreasePetSlots.parse({ power: 1 }),
        ],
      }).success,
    ).toBe(false);
  });
});
