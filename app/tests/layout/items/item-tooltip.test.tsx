import { afterEach, beforeEach, expect, it } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { ItemTooltip } from "@/layout/items/ItemTooltip";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => installBrowserGlobals());

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  restoreBrowserGlobals();
});

const blade = (name: string, equipped: string, crystals: string[]) =>
  ({
    id: name,
    itemId: name,
    quantity: 1,
    level: 1,
    experience: 0,
    durability: 50,
    equipped,
    imbuements: crystals.map((crystal) => ({
      craftingFinishedAt: null,
      item: {
        name: crystal,
        effects: [{ type: "damage", power: 15, elements: ["Fire"] }],
      },
    })),
    item: {
      id: name,
      name,
      image: "",
      description: "",
      rarity: "EPIC",
      itemType: "WEAPON",
      slot: "THROWN",
      target: "OPPONENT",
      maxDurability: 50,
      canBeTraded: true,
      canBeImbued: true,
      effects: [{ type: "damage", power: 20 }],
      variants: [],
      actionCostPerc: 40,
      range: 2,
      cooldown: 0,
      chakraCost: 0,
      staminaCost: 0,
      healthCost: 0,
      chakraCostReducePerLvl: 0,
      staminaCostReducePerLvl: 0,
      healthCostReducePerLvl: 0,
    },
  }) as unknown as UserItemWithRelations;

it("counts the finished imbuements of both items, as battles do", () => {
  const plain = blade("Plain Kunai", "NONE", []);
  const worn = blade("Worn Kunai", "THROWN", ["Ember Shard"]);
  const { container } = render(
    <ItemTooltip userItem={plain} carried={[plain, worn]} />,
  );
  expect(container.textContent).not.toContain("The same stats");
  expect(container.textContent).toMatch(/15 Fire.*None/);
});

it("names the crystals an item holds", () => {
  render(
    <ItemTooltip userItem={blade("Kunai", "NONE", ["Ember Shard"])} carried={[]} />,
  );
  expect(screen.getByText("Imbued with Ember Shard")).toBeDefined();
});

const summaryOf = (fields: Record<string, unknown>) => {
  const base = blade("Item", "NONE", []);
  const userItem = { ...base, item: { ...base.item, slot: "ITEM", ...fields } };
  const { container } = render(
    <ItemTooltip userItem={userItem as never} carried={[]} />,
  );
  return container.textContent;
};

it("sums a meal up like its card: no battle rounds, no place and no full durability", () => {
  const text = summaryOf({
    itemType: "MEAL",
    effects: [{ type: "increasedamagegiven", power: 3, rounds: 10 }],
  });
  expect(text).toContain("Damage given+3");
  expect(text).not.toMatch(/round|Pouch|Durability/);
});

it("names a place only for an item that can be equipped", () => {
  const scroll = { itemType: "CONSUMABLE", effects: [] };
  expect(summaryOf({ ...scroll, maxEquips: 1 })).toContain("Pouch");
  expect(summaryOf({ ...scroll, maxEquips: 0 })).not.toContain("Pouch");
});

it("says once that an accessory is one", () => {
  const text = summaryOf({ itemType: "ACCESSORY", effects: [], maxEquips: 1 });
  expect(text?.match(/Accessory/g)).toHaveLength(1);
  expect(text).not.toContain("Pouch");
});

it("calls a card pack by its name on the card", () => {
  const text = summaryOf({ id: KESSEN_PACK_IDS.paper, itemType: "CONSUMABLE" });
  expect(text).toContain("Card pack");
  expect(text).not.toMatch(/Damage|Durability/);
});
