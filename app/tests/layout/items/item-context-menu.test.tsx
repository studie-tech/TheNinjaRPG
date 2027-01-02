import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import type { HotkeyTarget } from "@/layout/HotkeyControls";
import { HotkeyCaptureDialog } from "@/layout/HotkeyControls";
import { ItemContextMenu as ItemContextMenuPart } from "@/layout/items/ItemContextMenu";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { withItemSlots } from "../../setup/itemSlots";

const ItemContextMenu = withItemSlots(
  ItemContextMenuPart,
  (props) => props.allUserItems,
);

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");

const setFinePointer = (fine: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query === "(any-pointer: fine)" && fine,
      addEventListener() {},
      removeEventListener() {},
    }),
  });

beforeEach(() => {
  installBrowserGlobals();
  setFinePointer(true);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  if (originalMatchMedia)
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  else Reflect.deleteProperty(window, "matchMedia");
  restoreBrowserGlobals();
});

type Fixture = {
  id: string;
  itemType?: string;
  slot?: string;
  equipped?: ItemSlot;
  quantity?: number;
  canStack?: boolean;
  durability?: number;
  variants?: unknown[];
  cost?: number;
};

const userItem = ({
  id,
  itemType = "CONSUMABLE",
  slot = "ITEM",
  equipped = "NONE",
  quantity = 1,
  canStack = false,
  durability = 50,
  variants = [],
  cost = 100,
}: Fixture) =>
  ({
    id,
    itemId: `item-${id}`,
    quantity,
    level: 1,
    durability,
    equipped,
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: {
      id: `item-${id}`,
      name: id,
      rarity: "RARE",
      itemType,
      slot,
      maxDurability: 50,
      canStack,
      variants,
      effects: [],
      isEventItem: false,
      cost,
    },
  }) as unknown as UserItemWithRelations;

const salve = userItem({
  id: "Healing Salve",
  quantity: 5,
  canStack: true,
  variants: [{ id: "v" }],
});
const worn = [userItem({ id: "Chakra Pill", equipped: "ITEM_1" })];
const player = { userId: "user-1", status: "AWAKE", battleId: null } as never;

const renderMenu = (
  target: UserItemWithRelations,
  props: Partial<Parameters<typeof ItemContextMenu>[0]> = {},
) => {
  const handlers = {
    onInspect: vi.fn(),
    onEquip: vi.fn(),
    onUnequip: vi.fn(),
    onMerge: vi.fn(),
    onSetHotkey: vi.fn(),
    onSelect: vi.fn(),
  };
  render(
    <ItemContextMenu
      userItem={target}
      allUserItems={[target, ...worn]}
      userData={player}
      getBlockedReason={() => null}
      onInspect={handlers.onInspect}
      onEquip={handlers.onEquip}
      onUnequip={handlers.onUnequip}
      onMerge={handlers.onMerge}
      onSetHotkey={handlers.onSetHotkey}
      {...props}
    >
      <button type="button" onClick={() => handlers.onSelect(target.id)}>
        {target.item.name} card
      </button>
    </ItemContextMenu>,
  );
  return handlers;
};

const openMenu = (name: string) =>
  act(() => {
    fireEvent.contextMenu(screen.getByRole("button", { name: `${name} card` }), {
      clientX: 10,
      clientY: 10,
    });
  });

const menuItems = () =>
  screen.getAllByRole("menuitem").map((item) => item.textContent?.trim());

it("offers the backpack actions an item supports", () => {
  renderMenu(salve);
  openMenu("Healing Salve");
  expect(menuItems()).toEqual([
    "Inspect",
    "Pouch 1 Replaces",
    "Pouch 2 Empty",
    "Pouch 3 Empty",
    "Pouch 4 Empty",
    "Pouch 5 Empty",
    "Merge stacks",
    "Split stack…",
    "Variants…",
    "Sell…",
  ]);
});

it.each(["NONE", "ITEM_2"] as const)(
  "names the %s item's menu with its displayed variant name",
  (equipped) => {
    const target = {
      ...userItem({
        id: "Base Salve",
        equipped,
        quantity: 5,
        variants: [{ id: "blue", image: "/blue.webp", name: "Blue Salve" }],
      }),
      activeVariantId: "blue",
    } as UserItemWithRelations;
    renderMenu(target);
    openMenu("Base Salve");
    expect(
      screen.getByText(equipped === "NONE" ? "Blue Salve ×5" : "Blue Salve"),
    ).toBeDefined();
  },
);

it("equip in a chosen slot calls equip with that slot", () => {
  const { onEquip } = renderMenu(salve);
  openMenu("Healing Salve");
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Pouch 2 Empty" }));
  });
  expect(onEquip).toHaveBeenCalledWith("Healing Salve", "ITEM_2");
});

it("names the accessory's empty place for a potion whose pouch is full", () => {
  const pouch = ([1, 2, 3, 4, 5] as const).map((place) =>
    userItem({ id: `Pill ${place}`, equipped: `ITEM_${place}` }),
  );
  const { onEquip } = renderMenu(salve, { allUserItems: [salve, ...pouch] });
  openMenu("Healing Salve");
  expect(menuItems()).toContain("Pouch 5 Replaces");
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Empty accessory slot" }));
  });
  expect(onEquip).toHaveBeenCalledWith("Healing Salve", "ITEM_6");
});

it("offers an accessory its one place, taken or not", () => {
  const ring = userItem({ id: "Ring", itemType: "ACCESSORY" });
  const { onEquip } = renderMenu(ring);
  openMenu("Ring");
  expect(screen.getByText("Equip as")).toBeDefined();
  expect(menuItems()).toEqual(["Inspect", "Accessory Empty", "Sell…"]);
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Accessory Empty" }));
  });
  expect(onEquip).toHaveBeenCalledWith("Ring", "ITEM_6");
  cleanup();
  const necklace = userItem({
    id: "Necklace",
    itemType: "ACCESSORY",
    equipped: "ITEM_4",
  });
  renderMenu(ring, {
    allUserItems: [ring, necklace, ...worn],
    getBlockedReason: () => "Unequip Necklace first",
  });
  openMenu("Ring");
  const entry = screen.getByRole("menuitem", {
    name: "Accessory Unequip Necklace first",
  });
  expect(within(entry).getByText("Unequip Necklace first")).toBeDefined();
  expect(entry.getAttribute("aria-disabled")).toBe("true");
});

it.each([
  ["Favorite", "NONE", false],
  ["Remove favorite", "NONE", true],
  ["Favorite", "ITEM_1", false],
] as const)("offers %s for a stack in %s", (entry, equipped, isFavorite) => {
  const onFavorite = vi.fn();
  const target = { ...userItem({ id: "Smoke Bomb", equipped }), isFavorite };
  renderMenu(target, { onFavorite });
  openMenu("Smoke Bomb");
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: entry }));
  });
  expect(onFavorite).toHaveBeenCalledWith(target);
});

it("disables slots the server would refuse", () => {
  renderMenu(salve, {
    getBlockedReason: (_ui, slot) => (slot === "ITEM_3" ? "Needs 500 Ninjutsu" : null),
  });
  openMenu("Healing Salve");
  expect(
    screen.getByRole("menuitem", { name: /Pouch 3/ }).getAttribute("aria-disabled"),
  ).toBe("true");
});

it.each([
  ["Sell…", "sell"],
  ["Split stack…", "split"],
  ["Variants…", "variants"],
])("opens the card with the dialog of %s", async (entry, action) => {
  const { onInspect } = renderMenu(salve);
  openMenu("Healing Salve");
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: entry }));
  });
  await waitFor(() =>
    expect(onInspect).toHaveBeenCalledWith(
      "Healing Salve",
      screen.getByRole("button", { name: "Healing Salve card" }),
      action,
    ),
  );
});

it("opens the drop confirmation for Drop…, not just the card", async () => {
  const relic = userItem({ id: "Old Relic", cost: 0 });
  const { onInspect } = renderMenu(relic);
  openMenu("Old Relic");
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Drop…" }));
  });
  await waitFor(() =>
    expect(onInspect).toHaveBeenCalledWith(
      "Old Relic",
      screen.getByRole("button", { name: "Old Relic card" }),
      "sell",
    ),
  );
});

it("follows home storage: move, favorite and sale, without equip or repair", () => {
  const onMove = vi.fn();
  const onFavorite = vi.fn();
  const sword = userItem({
    id: "Worn Sword",
    itemType: "WEAPON",
    slot: "HAND",
    durability: 10,
  });
  renderMenu(sword, {
    storage: {
      destination: "Main storage 25/60",
      blockReason: () => null,
      isUnreachable: false,
      onMove,
    },
    onFavorite,
  });
  openMenu("Worn Sword");
  expect(menuItems()).toEqual([
    "Inspect",
    "Store at homeMain storage 25/60",
    "Favorite",
    "Sell…",
  ]);
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: /Store at home/ }));
  });
  expect(onMove).toHaveBeenCalledTimes(1);
});

it("names why a stored stack cannot be taken out", () => {
  const stored = {
    ...userItem({ id: "Iron Ore" }),
    storedAtHome: true,
  } as UserItemWithRelations;
  const blockReason = vi.fn(() => "Does not fit: Gear bag is full");
  renderMenu(stored, {
    storage: {
      destination: "Gear bag 63/60",
      blockReason,
      isUnreachable: false,
      onMove: vi.fn(),
    },
    onFavorite: vi.fn(),
  });
  // Every tile has a menu, so the reason is worked out only once one opens.
  expect(blockReason).not.toHaveBeenCalled();
  openMenu("Iron Ore");
  const takeOut = screen.getByRole("menuitem", { name: /Take out/ });
  expect(takeOut.getAttribute("aria-disabled")).toBe("true");
  // The reason stays readable beside the faded move, and wraps instead of widening the menu.
  const reason = within(takeOut).getByText("Does not fit: Gear bag is full");
  expect(takeOut.className).toContain("data-[disabled]:opacity-100");
  expect(reason.className).toContain("w-0 min-w-full");
  expect(within(takeOut).getByText("Take out").className).toContain("opacity-50");
});

it("offers no sale of a stored stack while home is out of reach", () => {
  const storage = {
    blockReason: () => "Go home",
    isUnreachable: true,
    onMove: vi.fn(),
  };
  const stored = { ...userItem({ id: "Iron Ore" }), storedAtHome: true };
  renderMenu(stored as UserItemWithRelations, { storage });
  openMenu("Iron Ore");
  expect(menuItems()).toEqual(["Inspect", "Take outGo home"]);
});

it("returns focus to its card when Escape dismisses the menu", async () => {
  const { onInspect } = renderMenu(salve);
  const trigger = screen.getByRole("button", { name: "Healing Salve card" });
  act(() => trigger.focus());
  openMenu("Healing Salve");
  const inspect = screen.getByRole("menuitem", { name: "Inspect" });
  act(() => inspect.focus());
  act(() => fireEvent.keyDown(inspect, { key: "Escape" }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  expect(onInspect).not.toHaveBeenCalled();
});

it("offers set hotkey only for equipped items, and not on touch-only devices", () => {
  const worn = userItem({ id: "Smoke Bomb", equipped: "ITEM_1" });
  renderMenu(worn);
  openMenu("Smoke Bomb");
  expect(menuItems()).toContain("Set hotkey…");
  cleanup();
  setFinePointer(false);
  renderMenu(worn);
  openMenu("Smoke Bomb");
  expect(menuItems()).not.toContain("Set hotkey…");
});

it.each(["Escape", "k"])(
  "returns focus to the equipped item after closing its hotkey dialog with %s",
  async (key) => {
    const onAssign = vi.fn(() => true);
    const content = (target: HotkeyTarget | null) => (
      <HotkeyCaptureDialog
        target={target}
        currentKey="b"
        onAssign={onAssign}
        onClose={() => show(null)}
      />
    );
    const view = render(content(null));
    const show = (target: HotkeyTarget | null) => view.rerender(content(target));
    renderMenu(userItem({ id: "Smoke Bomb", equipped: "ITEM_1" }), {
      onSetHotkey: (target) =>
        show({ id: target.itemId, name: target.item.name, kind: "item" }),
    });
    const trigger = screen.getByRole("button", { name: "Smoke Bomb card" });
    act(() => trigger.focus());
    openMenu("Smoke Bomb");
    const hotkey = screen.getByRole("menuitem", { name: "Set hotkey…" });
    act(() => hotkey.focus());
    fireEvent.click(hotkey);

    await waitFor(() =>
      expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true),
    );
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.keyDown(document.activeElement!, { key });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
    expect(onAssign).toHaveBeenCalledTimes(key === "Escape" ? 0 : 1);
    if (key !== "Escape") expect(onAssign).toHaveBeenCalledWith(key);
  },
);

it("offers unequip and inspect for equipped items", () => {
  const { onUnequip } = renderMenu(
    userItem({
      id: "Worn Vest",
      itemType: "ARMOR",
      slot: "CHEST",
      equipped: "CHEST",
      durability: 10,
    }),
  );
  openMenu("Worn Vest");
  expect(menuItems()).toEqual(["Unequip", "Inspect", "Repair…"]);
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Unequip" }));
  });
  expect(onUnequip).toHaveBeenCalledWith("Worn Vest", "CHEST");
});

it("long press opens the menu without selecting", () => {
  const { onSelect } = renderMenu(salve);
  openMenu("Healing Salve");
  // The finger lifting after a long press is delivered as a click on the card.
  fireEvent.click(
    screen.getByRole("button", { name: "Healing Salve card", hidden: true }),
  );
  expect(onSelect).not.toHaveBeenCalled();
});

it("offers Sell on a valuable stack of hunted pelts outside the shop", () => {
  const material = userItem({
    id: "Rust Ferret Pelt",
    itemType: "MATERIAL",
    quantity: 20,
    cost: 1,
  });
  material.item.canBeHunted = true;
  material.item.inShop = false;
  renderMenu(material);
  openMenu(material.item.name);
  expect(menuItems()).toContain("Sell…");
  expect(menuItems()).not.toContain("Drop…");
});
