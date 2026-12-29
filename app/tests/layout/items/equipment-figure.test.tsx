import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as contentImage from "@/layout/ContentImage";
import * as image from "@/layout/Image";
import { EquipmentFigure as EquipmentFigurePart } from "@/layout/items/EquipmentFigure";
import { USER_ITEM_DRAG_TYPE } from "@/layout/items/ItemCard";
import { withItemSlots } from "../../setup/itemSlots";

const EquipmentFigure = withItemSlots(EquipmentFigurePart, (props) => props.userItems);

beforeEach(() => {
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => (
    <span>{alt} art</span>
  ));
  // biome-ignore lint/performance/noImgElement: isolated silhouette fixture
  vi.spyOn(image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const worn = (id: string, equipped: ItemSlot, extra: Record<string, unknown> = {}) =>
  ({
    id,
    itemId: `item-${id}`,
    quantity: 1,
    level: 1,
    durability: 40,
    equipped,
    imbuements: [],
    item: {
      id: `item-${id}`,
      name: id,
      image: null,
      rarity: "EPIC",
      itemType: "WEAPON",
      slot: "HAND",
      maxDurability: 50,
      hidden: false,
    },
    ...extra,
  }) as unknown as UserItemWithRelations;

const items = [worn("Shadowsteel Katana", "HAND_1"), worn("Jade Keystone", "KEYSTONE")];

const renderFigure = (props: Partial<Parameters<typeof EquipmentFigure>[0]> = {}) =>
  render(
    <EquipmentFigure
      userItems={items}
      activeSlot={undefined}
      dropTargets={undefined}
      masteryWarning={() => undefined}
      onSlotClick={vi.fn()}
      onDropItem={vi.fn()}
      {...props}
    />,
  );

const slotOf = (slot: ItemSlot) =>
  document.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)!;

it("renders 15 labelled slots in reading order", () => {
  renderFigure();
  const order = [...document.querySelectorAll("[data-slot]")].map((el) =>
    el.getAttribute("data-slot"),
  );
  expect(order).toEqual([
    "HEAD",
    "CHEST",
    "WAIST",
    "LEGS",
    "FEET",
    "HAND_1",
    "HAND_2",
    "THROWN",
    "KEYSTONE",
    "ITEM_6",
    "ITEM_1",
    "ITEM_2",
    "ITEM_3",
    "ITEM_4",
    "ITEM_5",
  ]);

  expect(
    screen.getByRole("button", { name: "Hand 1: Shadowsteel Katana" }),
  ).toBeDefined();
  expect(screen.getByRole("button", { name: "Head slot, empty" })).toBeDefined();
});

it.each(["doll", "board"] as const)(
  "outlines and names the missing item of every empty slot in the %s",
  (layout) => {
    renderFigure({ layout, userItems: [] });
    const slots = [...document.querySelectorAll<HTMLElement>("[data-slot]")];
    expect(slots).toHaveLength(15);
    for (const slot of slots) {
      expect(slot.getAttribute("aria-label")).toMatch(/ slot, empty$/);
      const outline = slot.querySelector("[data-slot-outline]");
      expect(outline?.getAttribute("data-slot-outline")).toBe(slot.dataset.slot!);
      // A shape of its own, not an empty drawing.
      expect(outline?.childElementCount).toBeGreaterThan(0);
    }
    // Names in view: the nine beside the character, the pouch's inside its slots.
    for (const name of [
      "Head",
      "Waist",
      "Hand 2",
      "Keystone",
      "Accessory",
      "Pouch 1",
      "Pouch 5",
    ])
      expect(screen.getByText(name)).toBeDefined();
  },
);

it("keeps the live character while its layout changes", () => {
  const character = <output>Live character</output>;
  const props = {
    userItems: items,
    activeSlot: undefined,
    dropTargets: undefined,
    masteryWarning: () => undefined,
    onSlotClick: vi.fn(),
    onDropItem: vi.fn(),
    character,
  };
  const view = render(<EquipmentFigure {...props} layout="doll" />);
  const live = screen.getByText("Live character");
  view.rerender(<EquipmentFigure {...props} layout="board" />);
  expect(screen.getByText("Live character") === live).toBe(true);
});

it("shows the nine named slots alone in the strip, without the pouch", () => {
  renderFigure({ layout: "strip" });
  expect(document.querySelectorAll("[data-slot]")).toHaveLength(9);
  expect(screen.getByText("Hand 2")).toBeDefined();
  expect(screen.queryByRole("region", { name: "Battle pouch" })).toBeNull();
});

it("opens a slot on click, filled or empty", () => {
  const onSlotClick = vi.fn();
  renderFigure({ onSlotClick });
  fireEvent.click(slotOf("HAND_1"));
  fireEvent.click(slotOf("WAIST"));
  expect(onSlotClick.mock.calls).toEqual([["HAND_1"], ["WAIST"]]);
});

it("names equipped variant art and its slot with the displayed variant name", () => {
  const base = items[0]!;
  const sword = {
    ...base,
    activeVariantId: "blue",
    item: {
      ...base.item,
      variants: [{ id: "blue", image: "/blue.webp", name: "Blue Katana" }],
    },
  } as UserItemWithRelations;
  renderFigure({ userItems: [sword] });
  expect(screen.getByRole("button", { name: "Hand 1: Blue Katana" })).toBeDefined();
  expect(screen.getByText("Blue Katana art")).toBeDefined();
});

it("marks the active slot", () => {
  renderFigure({ activeSlot: "HAND_1" });
  expect(slotOf("HAND_1").getAttribute("aria-current")).toBe("true");
  expect(slotOf("HEAD").getAttribute("aria-current")).toBeNull();
});

it("shows the mastery warning on a blocked equipped item", () => {
  renderFigure({
    masteryWarning: (ui) =>
      ui.id === "Shadowsteel Katana"
        ? "Unusable in battle: requires 500 Taijutsu (you have 120)"
        : undefined,
  });
  expect(
    screen.getByTitle("Unusable in battle: requires 500 Taijutsu (you have 120)"),
  ).toBeDefined();
});

it("shows the hotkey of an equipped item", () => {
  renderFigure({ hotkeys: { "item-Shadowsteel Katana": "r" } });
  const key = slotOf("HAND_1").querySelector("kbd");
  expect(key?.textContent).toBe("R");
  expect(key?.className).toContain("not-any-pointer-fine:hidden");
});

it("dragover is accepted only on drop targets", () => {
  renderFigure({ dropTargets: ["HAND_1", "HAND_2"] });
  // fireEvent returns false when the handler accepted the drop by preventing the default.
  expect(fireEvent.dragOver(slotOf("HAND_2"))).toBe(false);
  expect(fireEvent.dragOver(slotOf("HEAD"))).toBe(true);
  expect(slotOf("HEAD").className).toContain("opacity-40");
  expect(slotOf("HAND_2").className).not.toContain("opacity-40");
});

it("drop calls onDropItem with the slot", () => {
  const onDropItem = vi.fn();
  renderFigure({ dropTargets: ["HAND_2"], onDropItem });
  fireEvent.drop(slotOf("HAND_2"), {
    dataTransfer: {
      getData: (type: string) => (type === USER_ITEM_DRAG_TYPE ? "Raijin Tanto" : ""),
    },
  });
  fireEvent.drop(slotOf("HEAD"), { dataTransfer: { getData: () => "Raijin Tanto" } });
  expect(onDropItem.mock.calls).toEqual([["Raijin Tanto", "HAND_2"]]);
});

it.each(["doll", "board", "rail"] as const)(
  "offers worn items as drag sources in the %s only where the page takes them",
  (layout) => {
    const view = renderFigure({ layout });
    expect(slotOf("HAND_1").getAttribute("draggable")).not.toBe("true");
    view.unmount();
    const onDragItem = vi.fn();
    renderFigure({ layout, onDragItem });
    expect(slotOf("HAND_1").getAttribute("draggable")).toBe("true");
    expect(slotOf("HEAD").getAttribute("draggable")).not.toBe("true");
    const setData = vi.fn();
    fireEvent.dragStart(slotOf("HAND_1"), {
      dataTransfer: { setData, effectAllowed: "" },
    });
    expect(setData).toHaveBeenCalledWith(USER_ITEM_DRAG_TYPE, "Shadowsteel Katana");
    fireEvent.dragEnd(slotOf("HAND_1"));
    expect(onDragItem.mock.calls).toEqual([[items[0]], [null]]);
  },
);

it("shows stack size, level and wear the way the mockup does", () => {
  const shuriken = worn("Storm Shuriken", "THROWN", {
    quantity: 24,
    item: {
      ...worn("x", "THROWN").item,
      name: "Storm Shuriken",
      itemType: "CONSUMABLE",
      slot: "THROWN",
      maxDurability: 0,
    },
  });
  const sandals = worn("Wind Sandals", "FEET", {
    durability: 20,
    item: {
      ...worn("x", "FEET").item,
      name: "Wind Sandals",
      itemType: "ARMOR",
      slot: "FEET",
    },
  });
  renderFigure({ userItems: [...items, shuriken, sandals] });
  expect(slotOf("THROWN").textContent).toContain("24");
  // Worn below half: an orange mark and a bottom bar at its share.
  expect(screen.getByTitle("Durability 40%: repair soon")).toBeDefined();
  expect(
    slotOf("FEET").querySelector<HTMLElement>("[data-durability]")?.style.width,
  ).toBe("40%");
  expect(slotOf("HAND_1").textContent).toContain("Lv 1");
});

it("shows the wear of a stack, which battles wear down too", () => {
  const stack = worn("Storm Shuriken", "THROWN", { quantity: 24, durability: 10 });
  renderFigure({ userItems: [stack] });
  const slot = slotOf("THROWN");
  expect(slot.querySelector<HTMLElement>("[data-durability]")?.style.width).toBe("20%");
  expect(slot.getAttribute("aria-label")).toContain("durability 20%");
});

it("shows the pouch alone in the strip's place and can leave it off the board", () => {
  const view = renderFigure({ layout: "pouch" });
  const slots = () =>
    [...document.querySelectorAll<HTMLElement>("[data-slot]")].map(
      (slot) => slot.dataset.slot,
    );
  expect(slots()).toHaveLength(6);
  expect(slots().every((slot) => slot?.startsWith("ITEM_"))).toBe(true);
  view.unmount();
  renderFigure({ layout: "board", hasPouch: false });
  expect(slots()).toHaveLength(9);
});

const potion = (equipped: ItemSlot) => {
  const base = worn(`Potion ${equipped}`, equipped);
  return { ...base, item: { ...base.item, itemType: "CONSUMABLE", slot: "ITEM" } };
};
const ringIn = (equipped: ItemSlot, extra: Record<string, unknown> = {}) => {
  const base = worn("Moon Ring", equipped, extra);
  return {
    ...base,
    item: { ...base.item, itemType: "ACCESSORY", slot: "ITEM" },
  } as UserItemWithRelations;
};
const pouchTiles = () =>
  [
    ...screen
      .getByRole("region", { name: "Battle pouch" })
      .querySelectorAll<HTMLElement>("[data-slot]"),
  ].map((slot) => slot.dataset.slot);
const marked = () =>
  [...document.querySelectorAll("[data-accessory-mark]")].map(
    (mark) => mark.closest<HTMLElement>("[data-slot]")?.dataset.slot,
  );

it.each(["doll", "board", "pouch"] as const)(
  "puts the worn accessory first in the %s's pouch and marks it, wherever it lies",
  (layout) => {
    const userItems = [potion("ITEM_1"), ringIn("ITEM_4"), potion("ITEM_5")];
    renderFigure({ layout, userItems: userItems as UserItemWithRelations[] });
    expect(pouchTiles()).toEqual([
      "ITEM_4",
      "ITEM_1",
      "ITEM_2",
      "ITEM_3",
      "ITEM_5",
      "ITEM_6",
    ]);
    expect(marked()).toEqual(["ITEM_4"]);
    expect(slotOf("ITEM_4").getAttribute("aria-label")).toBe("Accessory: Moon Ring");
    expect(slotOf("ITEM_5").getAttribute("aria-label")).toStartWith("Pouch 4: Potion");
  },
);

it("shows six other items as six pouch places, and keeps every slot in the rail", () => {
  const six = ([1, 2, 3, 4, 5, 6] as const).map((place) => potion(`ITEM_${place}`));
  const view = renderFigure({ userItems: six as UserItemWithRelations[] });
  expect(pouchTiles()).toHaveLength(6);
  expect(marked()).toEqual([]);
  expect(slotOf("ITEM_1").getAttribute("aria-label")).toStartWith("Pouch 1: Potion");
  expect(slotOf("ITEM_6").getAttribute("aria-label")).toStartWith("Pouch 6: Potion");
  view.unmount();
  for (const userItems of [[], six, [ringIn("ITEM_4")]]) {
    const rail = renderFigure({
      layout: "rail",
      userItems: userItems as UserItemWithRelations[],
    });
    expect(document.querySelectorAll("[data-slot]")).toHaveLength(15);
    rail.unmount();
  }
});

it("leaves the accessory's mark out where a stack size needs the rail's room", () => {
  for (const [layout, quantity, marks] of [
    ["rail", 1, ["ITEM_4"]],
    ["rail", 12, []],
    ["pouch", 12, ["ITEM_4"]],
  ] as const) {
    const view = renderFigure({ layout, userItems: [ringIn("ITEM_4", { quantity })] });
    expect(marked()).toEqual([...marks]);
    view.unmount();
  }
});

it("marks the slot the open card fills among those that fit", () => {
  renderFigure({ fitSlots: ["HAND_1", "HAND_2"], targetSlot: "HAND_2" });
  expect(slotOf("HAND_2").getAttribute("aria-current")).toBe("true");
  expect(slotOf("HAND_2").className).toContain("ring-[3px]");
  expect(slotOf("HAND_1").getAttribute("aria-current")).toBeNull();
  expect(slotOf("HAND_1").className).toContain("ring-green-600/60");
});

it("marks a cosmetic saved while its slot has no gear to show it over", () => {
  const fox = { name: "Fox Ears", image: null, rarity: "RARE" as const };
  const look = {
    slots: ["HEAD", "HAND_1"] as ItemSlot[],
    cosmeticFor: () => fox,
    isLoaded: true,
    below: null,
  };
  renderFigure({ look });
  expect(slotOf("HEAD").getAttribute("aria-label")).toBe(
    "Head: Fox Ears, cosmetic saved, no gear worn",
  );
  expect(slotOf("HEAD").textContent).toContain("Saved");
  expect(slotOf("HAND_1").getAttribute("aria-label")).toBe(
    "Hand 1: Fox Ears, cosmetic over Shadowsteel Katana",
  );
  expect(slotOf("HAND_1").textContent).not.toContain("Saved");
});
