import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as contentImage from "@/layout/ContentImage";
import { SlotPicker as SlotPickerPart } from "@/layout/items/SlotPicker";
import { withItemSlots } from "../../setup/itemSlots";

const SlotPicker = withItemSlots(SlotPickerPart, (props) => props.userItems);

beforeEach(() => {
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => (
    <span>{alt} art</span>
  ));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const gear = (
  id: string,
  rarity: string,
  durability: number,
  equipped: ItemSlot = "NONE",
) =>
  ({
    id,
    itemId: `item-${id}`,
    quantity: 1,
    level: 1,
    durability,
    equipped,
    imbuements: [],
    item: {
      id: `item-${id}`,
      name: id,
      image: null,
      rarity,
      itemType: "WEAPON",
      slot: "HAND",
      maxDurability: 50,
      hidden: false,
    },
  }) as unknown as UserItemWithRelations;

const items = [
  gear("Shadowsteel Katana", "EPIC", 41, "HAND_1"),
  gear("Oak Staff", "COMMON", 15),
  gear("Twin Fang Blade", "EPIC", 32),
  gear("Raijin Tanto", "LEGENDARY", 50),
  gear("Storm Halberd", "LEGENDARY", 50),
  gear("Off Hand Kunai", "RARE", 50, "HAND_2"),
];

const renderPicker = (props: Partial<Parameters<typeof SlotPicker>[0]> = {}) => {
  const handlers = {
    onEquip: vi.fn(),
    onUnequip: vi.fn(),
    onInspect: vi.fn(),
    onClose: vi.fn(),
  };
  const view = render(
    <SlotPicker
      slot="HAND_1"
      userItems={items}
      getBlockedReason={(ui) =>
        ui.id === "Storm Halberd" ? "Needs 500 Bukijutsu" : null
      }
      {...handlers}
      {...props}
    />,
  );
  return { view, ...handlers };
};

const rowNames = () =>
  within(screen.getByRole("list", { name: "Items that fit" }))
    .getAllByRole("listitem")
    .map((row) => row.getAttribute("data-item-name"));

it("lists backpack candidates by rarity and durability, then the other hand's weapon", () => {
  renderPicker();
  expect(screen.getByRole("heading", { name: "Change Hand 1" })).toBeDefined();
  expect(rowNames()).toEqual([
    "Raijin Tanto",
    "Twin Fang Blade",
    "Oak Staff",
    "Off Hand Kunai",
    "Storm Halberd",
  ]);
  expect(screen.getByText("5 items fit")).toBeDefined();
  expect(screen.getByText("Worn in Hand 2")).toBeDefined();
  expect(screen.getByRole("button", { name: "Equip Off Hand Kunai" }).textContent).toBe(
    "Move here",
  );
  expect(screen.getByRole("button", { name: "Equip Raijin Tanto" }).textContent).toBe(
    "Equip",
  );
});

it("names finished imbuements, which its comparison counts", () => {
  const imbued = (id: string, canBeImbued: boolean, equipped?: ItemSlot) => {
    const ui = gear(id, "EPIC", 50, equipped);
    return {
      ...ui,
      item: { ...ui.item, canBeImbued, effects: [] },
      imbuements: [
        { craftingFinishedAt: null, item: { name: `${id} Crystal`, effects: [] } },
      ],
    } as unknown as UserItemWithRelations;
  };
  renderPicker({
    userItems: [
      imbued("Worn Blade", true, "HAND_1"),
      imbued("Ember Blade", true),
      imbued("Plain Blade", false),
      imbued("Other Blade", true, "HAND_2"),
    ],
  });
  expect(screen.getByText("Imbued with Worn Blade Crystal")).toBeDefined();
  expect(screen.getByText("Imbued with Ember Blade Crystal")).toBeDefined();
  // Battles skip the imbuements of an item that no longer allows them.
  expect(screen.queryByText("Imbued with Plain Blade Crystal")).toBeNull();
  // Both hands keep what they have when they swap, so nothing is counted.
  expect(screen.getByText("Swaps the two hands")).toBeDefined();
  expect(screen.queryByText("Imbued with Other Blade Crystal")).toBeNull();
});

it("disables blocked rows with the mastery reason", () => {
  renderPicker();
  const blocked = screen.getByRole("button", {
    name: "Equip Storm Halberd",
  }) as HTMLButtonElement;
  expect(blocked.disabled).toBe(true);
  expect(screen.getByText("Needs 500 Bukijutsu")).toBeDefined();
  expect(
    (screen.getByRole("button", { name: "Equip Raijin Tanto" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

it("equips into the picked slot", () => {
  const { onEquip } = renderPicker();
  fireEvent.click(screen.getByRole("button", { name: "Equip Twin Fang Blade" }));
  expect(onEquip).toHaveBeenCalledWith("Twin Fang Blade", "HAND_1");
});

it("opens a fitting item's details from its row", () => {
  const { onInspect, onEquip } = renderPicker();
  fireEvent.click(screen.getByRole("button", { name: "Details of Twin Fang Blade" }));
  expect(onInspect).toHaveBeenCalledWith("Twin Fang Blade");
  expect(onEquip).not.toHaveBeenCalled();
});

it("marks the row whose card is open", () => {
  renderPicker({ openedId: "Raijin Tanto" });
  const marked = document.querySelectorAll("[aria-current]");
  expect([...marked].map((row) => row.getAttribute("aria-label"))).toEqual([
    "Details of Raijin Tanto",
  ]);
});

it("unequips and inspects the current item", () => {
  const { onUnequip, onInspect } = renderPicker();
  const current = screen.getByRole("region", { name: "Wearing now" });
  expect(within(current).getByText("Shadowsteel Katana")).toBeDefined();
  fireEvent.click(within(current).getByRole("button", { name: "Unequip" }));
  fireEvent.click(
    within(current).getByRole("button", { name: "Details of Shadowsteel Katana" }),
  );
  expect(onUnequip).toHaveBeenCalledWith("Shadowsteel Katana", "HAND_1");
  expect(onInspect).toHaveBeenCalledWith("Shadowsteel Katana");
});

it("labels current and candidate gear with their active variant names while equipping by id", () => {
  const variantItems = [items[0]!, items[1]!].map((base, index) => ({
    ...base,
    activeVariantId: "blue",
    item: {
      ...base.item,
      variants: [
        {
          id: "blue",
          image: "/blue.webp",
          name: index === 0 ? "Blue Katana" : "Blue Staff",
        },
      ],
    },
  })) as UserItemWithRelations[];
  const { onEquip } = renderPicker({ userItems: variantItems });
  const current = screen.getByRole("region", { name: "Wearing now" });
  expect(within(current).getByText("Blue Katana")).toBeDefined();
  expect(within(current).getByText("Blue Katana art")).toBeDefined();
  expect(screen.getByText("Blue Staff")).toBeDefined();
  expect(screen.getByText("Blue Staff art")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Equip Blue Staff" }));
  expect(onEquip).toHaveBeenCalledWith("Oak Staff", "HAND_1");
});

it("shows an empty slot without an equipped card", () => {
  renderPicker({
    slot: "HAND_2",
    userItems: items.filter((ui) => ui.id !== "Off Hand Kunai"),
  });
  expect(screen.queryByRole("region", { name: "Wearing now" })).toBeNull();
});

it("says when nothing fits", () => {
  renderPicker({ slot: "HEAD" });
  expect(screen.getByRole("heading", { name: "Change Head" })).toBeDefined();
  expect(screen.getByText("Nothing in your bags fits this slot")).toBeDefined();
  expect(screen.queryByRole("list", { name: "Items that fit" })).toBeNull();
});

it("closes from its close button", () => {
  const { onClose } = renderPicker();
  fireEvent.click(screen.getByRole("button", { name: "Close Change item" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("disables equip and unequip while a change is saving", () => {
  renderPicker({ isPending: true });
  expect(
    (screen.getByRole("button", { name: "Equip Raijin Tanto" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    (screen.getByRole("button", { name: "Unequip" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(
    screen.getByRole("region", { name: "Change Hand 1" }).getAttribute("aria-busy"),
  ).toBe("true");
});

it("keeps each row's art inside its box", () => {
  renderPicker();
  // Item art positions itself absolutely; its box must be the containing block.
  const art = screen.getByText("Raijin Tanto art").closest(".relative");
  expect(art?.className).toContain("h-[60px]");
});

const effect = (type: string, power: number, calculation = "percentage") => ({
  type,
  power,
  powerPerLevel: 0,
  calculation,
});

const withEffects = (userItem: UserItemWithRelations, effects: unknown[]) =>
  ({ ...userItem, item: { ...userItem.item, effects } }) as UserItemWithRelations;

const rowText = (name: string) =>
  screen.getByRole("button", { name: `Details of ${name}` }).textContent;

it("names each item's changes and how they turn out, losses included", () => {
  renderPicker({
    userItems: [
      withEffects(items[0]!, [
        effect("damage", 25, "formula"),
        effect("increasepoolcost", 60),
      ]),
      withEffects(items[2]!, [
        effect("damage", 27, "formula"),
        effect("afterburn", 15),
        effect("lifesteal", 10),
        effect("absorb", 10),
      ]),
    ],
  });
  expect(rowText("Shadowsteel Katana")).toContain("Wearing now, weapon");
  expect(rowText("Shadowsteel Katana")).toContain("Damage 25");
  const text = rowText("Twin Fang Blade");
  expect(text).toContain("Damage 25 to ▲better: 27");
  expect(text).toContain("Adds afterburn 15%");
  expect(text).toContain("Loses pool cost +60%");
  expect(text).toContain("2 more changes");
});

it("names a gained change by itself, a lost one by its loss", () => {
  const reduction = { ...effect("decreasedamagetaken", 5), rounds: 10 };
  renderPicker({
    userItems: [
      items[0]!,
      withEffects(items[2]!, [reduction, effect("afterburn", 15)]),
    ],
  });
  const text = rowText("Twin Fang Blade");
  expect(text).toContain("Damage taken −5%, 10 rounds");
  expect(text).not.toContain("Adds damage taken");
  expect(text).toContain("Adds afterburn 15%");
});

it("says what items do for an empty slot and marks new ones and favorites", () => {
  const blade = {
    ...withEffects(items[2]!, [effect("damage", 27, "formula")]),
    isFavorite: true,
  } as UserItemWithRelations;
  renderPicker({ userItems: [blade], isNew: () => true });
  expect(screen.getByText("1 item fits")).toBeDefined();
  expect(rowText("Twin Fang Blade")).toContain("Damage 27");
  expect(screen.getByRole("img", { name: "Favorite" })).toBeDefined();
  expect(screen.getByText("New")).toBeDefined();
});

it("lists the potions a pouch slot takes with what they do", () => {
  const potion = (id: string, equipped: ItemSlot, power: number) => {
    const base = gear(id, "RARE", 50, equipped);
    return {
      ...base,
      quantity: 8,
      item: {
        ...base.item,
        itemType: "CONSUMABLE",
        slot: "ITEM",
        maxDurability: 0,
        effects: [effect("heal", power)],
      },
    } as unknown as UserItemWithRelations;
  };
  const { onEquip } = renderPicker({
    slot: "ITEM_3",
    userItems: [
      potion("Small Potion", "ITEM_3", 20),
      potion("Full Potion", "NONE", 50),
    ],
  });
  expect(screen.getByRole("heading", { name: "Change Pouch 3" })).toBeDefined();
  expect(rowText("Full Potion")).toContain("Heal 50%");
  fireEvent.click(screen.getByRole("button", { name: "Equip Full Potion" }));
  expect(onEquip).toHaveBeenCalledWith("Full Potion", "ITEM_3");
});

const inPouch = (id: string, itemType: string, equipped: ItemSlot = "NONE") => {
  const base = gear(id, "RARE", 50, equipped);
  return {
    ...base,
    item: { ...base.item, itemType, slot: "ITEM" },
  } as UserItemWithRelations;
};

it("explains how to use the last free place from the backpack when a pouch item fits", () => {
  const pouch = ([1, 2, 3, 4, 5] as const).map((place) =>
    inPouch(`Pill ${place}`, "CONSUMABLE", `ITEM_${place}`),
  );
  const userItems = [...pouch, inPouch("Potion", "CONSUMABLE")];
  renderPicker({ slot: "ITEM_6", userItems });
  expect(screen.getByText(/No accessories in your bags/)).toBeDefined();
  expect(screen.getByText(/equip a pouch item here from your backpack/)).toBeDefined();
  expect(screen.queryByText("0 items fit")).toBeNull();
  expect(screen.queryByRole("list")).toBeNull();
  cleanup();
  renderPicker({ slot: "ITEM_6", userItems, getBlockedReason: () => "Needs a skill" });
  expect(screen.getByText("No accessories in your bags.")).toBeDefined();
  expect(screen.queryByText(/pouch item/)).toBeNull();
});

it("lists only accessories in the accessory's place, wherever that lies", () => {
  const userItems = [
    inPouch("Moon Ring", "ACCESSORY", "ITEM_4"),
    inPouch("Sun Ring", "ACCESSORY"),
    inPouch("Pill", "CONSUMABLE"),
  ];
  renderPicker({ slot: "ITEM_4", userItems });
  expect(screen.getByRole("heading", { name: "Change Accessory" })).toBeDefined();
  expect(screen.getByRole("button", { name: "Unequip" })).toBeDefined();
  expect(screen.getByText("1 item fits")).toBeDefined();
  expect(screen.getByRole("button", { name: "Equip Sun Ring" })).toBeDefined();
  cleanup();
  renderPicker({ slot: "ITEM_5", userItems });
  expect(screen.getByRole("heading", { name: "Change Pouch 4" })).toBeDefined();
  expect(screen.getByText("1 item fits")).toBeDefined();
  expect(screen.getByRole("button", { name: "Equip Pill" })).toBeDefined();
});
