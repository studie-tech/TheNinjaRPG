import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as inventoryCache from "@/hooks/useInventoryCacheUpdate";
import * as loadoutCache from "@/hooks/useItemLoadoutCacheUpdate";
import * as itemLoadout from "@/layout/ItemLoadoutSelector";
import { GearActions } from "@/layout/items/GearActions";
import { ItemsMenu } from "@/layout/items/ItemsMenu";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

type Options = {
  onMutate: () => unknown;
  onSuccess: (data: unknown, variables: unknown, snapshot: unknown) => Promise<void>;
};
const captured: Record<string, Options> = {};
const mutation = (name?: string) => ({
  useMutation: (options: Options) => {
    if (name) captured[name] = options;
    return { mutate: vi.fn(), isPending: false };
  },
});
const invalidate = vi.fn();
const updateInventory = vi.fn(async () => undefined);
const updateUser = vi.fn(async () => undefined);
const updateClearedLoadout = vi.fn(async () => undefined);

const mockClient = () =>
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ item: { getUserItemsWithVariants: { invalidate } } }),
    item: {
      autoEquipOptimal: mutation("autoEquipOptimal"),
      mergeAllStacks: mutation(),
      useRepairAll: mutation("useRepairAll"),
      repairAll: mutation(),
      unequipAllItems: mutation("unequipAllItems"),
    },
  });

beforeEach(() => {
  installBrowserGlobals();
  invalidate.mockClear();
  for (const fn of [updateInventory, updateUser, updateClearedLoadout]) fn.mockClear();
  mockClient();
  mockUserContextValue({
    prepareUserUpdate: vi.fn(() => 7),
    updateUser,
  } as never);
  vi.spyOn(inventoryCache, "useInventoryCacheUpdate").mockImplementation(
    () => ({ prepareInventoryUpdate: () => "inventory", updateInventory }) as never,
  );
  vi.spyOn(loadoutCache, "useItemLoadoutCacheUpdate").mockImplementation(
    () => ({ prepareLoadoutUpdate: () => "loadouts", updateClearedLoadout }) as never,
  );
  vi.spyOn(itemLoadout, "default").mockImplementation((() => (
    <p>Item loadout</p>
  )) as never);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const sword = (durability: number) =>
  ({
    id: `sword-${durability}`,
    itemId: "sword",
    quantity: 1,
    durability,
    equipped: "HAND_1",
    storedAtHome: false,
    isInAuction: false,
    imbuements: [],
    item: {
      id: "sword",
      name: "Sword",
      itemType: "WEAPON",
      maxDurability: 100,
      cost: 1000,
      effects: [],
    },
  }) as unknown as UserItemWithRelations;

const player = (occupation: string) =>
  ({ userId: "user-1", occupation, money: 1_000_000, federalStatus: "NONE" }) as never;

/** Confirm wraps its trigger in a second element with the button role; keep the real ones. */
const buttons = (scope: Pick<typeof screen, "queryAllByRole">, name: string | RegExp) =>
  scope
    .queryAllByRole("button", { name })
    .filter((element) => element.tagName === "BUTTON");

/** The actions under ⋯, opened if they are not yet. */
const moreActions = () => {
  const toggle = screen.getByRole("button", { name: /^More item actions/ });
  if (toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
  const group = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
  expect(group).not.toBeNull();
  return within(group!);
};

const kunai = (id: string, quantity: number) =>
  ({
    id,
    itemId: "kunai",
    quantity,
    durability: 100,
    level: 1,
    equipped: "NONE",
    activeVariantId: null,
    craftingFinishedAt: null,
    storedAtHome: false,
    isInAuction: false,
    imbuements: [],
    item: {
      id: "kunai",
      name: "Kunai",
      itemType: "CONSUMABLE",
      stackSize: 10,
      maxDurability: 100,
      cost: 100,
      effects: [],
    },
  }) as unknown as UserItemWithRelations;

it("offers merge stacks under more actions while carried stacks can merge", () => {
  render(
    <ItemsMenu
      mode="gear"
      userItems={[sword(100), kunai("kunai-1", 3), kunai("kunai-2", 4)]}
    />,
  );
  const merge = buttons(moreActions(), "Merge all stacks (1)");
  expect(merge).toHaveLength(1);
  expect(merge[0]?.textContent).toBe("Merge stacks (1)");
  expect(buttons(moreActions(), "Unequip all")).toHaveLength(1);
});

it("counts the items whose stacks can merge on the menu button", () => {
  const { rerender } = render(
    <ItemsMenu mode="gear" userItems={[kunai("kunai-1", 3), kunai("kunai-2", 4)]} />,
  );
  const toggle = screen.getByRole("button", {
    name: "More item actions, stacks of 1 item can merge",
  });
  expect(toggle.textContent).toBe("1");
  rerender(<ItemsMenu mode="gear" userItems={[kunai("kunai-1", 10)]} />);
  expect(screen.getByRole("button", { name: "More item actions" }).textContent).toBe(
    "",
  );
});

it("hides merge stacks while every stack is packed", () => {
  render(
    <ItemsMenu
      mode="gear"
      userItems={[sword(100), kunai("kunai-1", 10), kunai("kunai-2", 4)]}
    />,
  );
  expect(buttons(moreActions(), /^Merge all stacks/)).toHaveLength(0);
  expect(buttons(screen, /^Merge all stacks/)).toHaveLength(0);
});

it("keeps only bag actions under ⋯ in Home", () => {
  render(
    <ItemsMenu
      mode="home"
      userItems={[sword(40), kunai("kunai-1", 3), kunai("kunai-2", 4)]}
      onBuyItemSlot={vi.fn()}
    />,
  );
  expect(buttons(moreActions(), "Unequip all")).toHaveLength(0);
  expect(buttons(moreActions(), "Merge all stacks (1)")).toHaveLength(1);
  expect(buttons(moreActions(), /Buy an extra Gear bag slot/)).toHaveLength(1);
});

it("merges stored stacks apart from carried ones while Home's storage is in reach", () => {
  const stored = (id: string, quantity: number) => ({
    ...kunai(id, quantity),
    storedAtHome: true,
  });
  const userItems = [
    kunai("kunai-1", 3),
    kunai("kunai-2", 4),
    stored("stored-1", 2),
    stored("stored-2", 5),
  ];
  const labels = () =>
    buttons(moreActions(), /^Merge/).map((button) => button.textContent);
  const view = render(<ItemsMenu mode="home" canReachStorage userItems={userItems} />);
  expect(labels()).toEqual([
    "Merge stacks in Storage (1)",
    "Merge stacks in Backpack (1)",
  ]);
  // The button counts both merges, also when only stored stacks can merge.
  const toggle = () => screen.getByRole("button", { name: /^More item actions/ });
  expect(toggle().textContent).toBe("2");
  view.rerender(
    <ItemsMenu mode="home" canReachStorage userItems={userItems.slice(2)} />,
  );
  expect(toggle().getAttribute("aria-label")).toBe(
    "More item actions, stacks of 1 item can merge",
  );
  // Cards are never merged, wherever they are.
  const storedCard = (id: string) => {
    const row = stored(id, 1);
    return { ...row, itemId: "card", item: { ...row.item, itemType: "CARD" as const } };
  };
  view.rerender(
    <ItemsMenu
      mode="home"
      canReachStorage
      userItems={[storedCard("card-1"), storedCard("card-2")]}
    />,
  );
  expect(labels()).toEqual([]);
  // Packed stored stacks have nothing to merge.
  view.rerender(
    <ItemsMenu mode="home" canReachStorage userItems={userItems.slice(0, 3)} />,
  );
  expect(labels()).toEqual(["Merge stacks in Backpack (1)"]);
  // Away from home, and with the character in view, only the backpack merges.
  view.rerender(<ItemsMenu mode="home" userItems={userItems} />);
  expect(labels()).toEqual(["Merge stacks (1)"]);
  view.rerender(<ItemsMenu mode="gear" canReachStorage userItems={userItems} />);
  expect(labels()).toEqual(["Merge stacks (1)"]);
});

it("has no ⋯ in Look, where nothing of it applies", () => {
  render(
    <ItemsMenu
      mode="look"
      userItems={[kunai("kunai-1", 3), kunai("kunai-2", 4)]}
      onBuyItemSlot={vi.fn()}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
});

it.each(["panel", "row"] as const)(
  "shows repair all with its count and auto equip in the %s",
  (place) => {
    render(
      <GearActions
        place={place}
        userData={player("CRAFTING")}
        userItems={[sword(40)]}
      />,
    );
    const repairs = buttons(screen, "Repair all 1 damaged items");
    expect(repairs).toHaveLength(1);
    expect(repairs[0]?.textContent).toBe("Repair all1");
    expect(buttons(screen, "Auto equip")).toHaveLength(1);
  },
);

it("rests repair all while nothing is damaged", () => {
  render(
    <GearActions
      place="panel"
      userData={player("CRAFTING")}
      userItems={[sword(100)]}
    />,
  );
  const [repair] = buttons(screen, "Repair all");
  expect(repair?.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(repair!);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(buttons(screen, "Auto equip")).toHaveLength(1);
});

it("says what is missing when damaged gear cannot be repaired here", () => {
  // Without kits only crafters repair from this page.
  render(
    <GearActions place="panel" userData={player("NONE")} userItems={[sword(40)]} />,
  );
  fireEvent.click(buttons(screen, /^Repair all/)[0]!);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/You don't have any repair kits/)).toBeDefined();
  expect(dialog.queryByRole("button", { name: /^Repair with/ })).toBeNull();
});

it("heads the panel with the loadout and the toggle, and the row with the loadout", () => {
  const props = {
    toggle: <button type="button">Hide</button>,
    userData: player("NONE"),
    userItems: [],
  };
  const view = render(<GearActions {...props} place="panel" />);
  expect(screen.getByText("Item loadout")).toBeDefined();
  expect(screen.getByRole("button", { name: "Hide" })).toBeDefined();
  view.rerender(<GearActions {...props} place="row" />);
  expect(screen.getByText("Item loadout")).toBeDefined();
});

it("leaves the strip of slots the loadout and the toggle alone", () => {
  render(
    <GearActions
      place="strip"
      toggle={<button type="button">Show</button>}
      userData={player("CRAFTING")}
      userItems={[sword(40)]}
    />,
  );
  expect(screen.getByText("Item loadout")).toBeDefined();
  expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
    "Show",
  ]);
});

it("keeps an open auto equip confirmation when damage changes the repair action", () => {
  const view = render(
    <GearActions
      place="panel"
      userData={player("CRAFTING")}
      userItems={[sword(100)]}
    />,
  );
  fireEvent.click(buttons(screen, "Auto equip")[0]!);
  expect(screen.getByRole("dialog")).toBeDefined();

  view.rerender(
    <GearActions place="panel" userData={player("CRAFTING")} userItems={[sword(40)]} />,
  );

  expect(
    within(screen.getByRole("dialog")).getByText(/Equip the best available/),
  ).toBeDefined();
});

it("closes the repair confirmation when inventory leaves nothing to repair", () => {
  const view = render(
    <GearActions place="panel" userData={player("CRAFTING")} userItems={[sword(40)]} />,
  );
  fireEvent.click(buttons(screen, /^Repair all/)[0]!);
  expect(screen.getByRole("dialog")).toBeDefined();

  view.rerender(
    <GearActions
      place="panel"
      userData={player("CRAFTING")}
      userItems={[sword(100)]}
    />,
  );

  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each([
  ["depleted despite a larger preview", true, [{ id: "kit", quantity: 0 }], true],
  ["partly used", true, [{ id: "kit", quantity: 1 }], false],
  ["another kit depleted", true, [{ id: "other", quantity: 0 }], false],
  ["rejected", false, undefined, false],
] as const)(
  "keeps the pouch layout only for a consumed Repair all kit (%s)",
  async (_, success, inventoryChanges, keepsPlace) => {
    const kit = kunai("kit", 2);
    kit.equipped = "ITEM_3";
    kit.item.destroyOnUse = true;
    kit.item.effects = [{ type: "repair", power: 100 }] as typeof kit.item.effects;
    const keepPlace = vi.fn(() => expect(invalidate).not.toHaveBeenCalled());
    const prepareGearChange = vi.fn(() => keepPlace);
    render(
      <GearActions
        place="panel"
        userData={player("NONE")}
        userItems={[sword(40), kit]}
        prepareGearChange={prepareGearChange}
      />,
    );
    const options = captured.useRepairAll!;
    const snapshot = options.onMutate();
    if (keepsPlace)
      expect(prepareGearChange).toHaveBeenCalledWith({ userItemId: "kit" });
    expect(keepPlace).not.toHaveBeenCalled();
    await act(() =>
      options.onSuccess(
        { success, message: "Repair", inventoryChanges },
        undefined,
        snapshot,
      ),
    );
    expect(keepPlace).toHaveBeenCalledTimes(keepsPlace ? 1 : 0);
    expect(invalidate).toHaveBeenCalledTimes(success ? 1 : 0);
  },
);

it("places auto-equipped gear from the confirmed slots without reading the inventory", async () => {
  render(<GearActions place="panel" userData={player("NONE")} userItems={[]} />);
  const options = captured.autoEquipOptimal!;
  const changes = [{ id: "boots", equipped: "FEET", beforeEquipped: "NONE" }];
  await options.onSuccess(
    { success: true, message: "Equipped", equipmentChanges: changes },
    undefined,
    options.onMutate(),
  );
  const [update, snapshot] = updateInventory.mock.calls[0] as unknown as [
    (rows: { id: string; equipped: string }[]) => unknown,
    unknown,
  ];
  expect(snapshot).toBe("inventory");
  expect(update([{ id: "boots", equipped: "NONE" }])).toEqual([
    { id: "boots", equipped: "FEET" },
  ]);
});

it("applies a confirmed unequip-all to the inventory, profile and cleared loadout", async () => {
  render(<ItemsMenu mode="gear" userItems={[]} />);
  const options = captured.unequipAllItems!;
  const data = {
    success: true,
    message: "Unequipped",
    equipmentChanges: [{ id: "helmet", equipped: "NONE", beforeEquipped: "HEAD" }],
    clearedLoadoutId: "main",
  };
  await options.onSuccess(data, undefined, options.onMutate());
  expect(updateInventory).toHaveBeenCalledWith(expect.any(Function), "inventory");
  expect(updateUser).toHaveBeenCalledWith(data, { revision: 7 });
  expect(updateClearedLoadout).toHaveBeenCalledWith("main", "loadouts");
});

it("reconciles the inventory and profile when a failed unequip-all saved some rows", async () => {
  render(<ItemsMenu mode="gear" userItems={[]} />);
  const options = captured.unequipAllItems!;
  const data = { success: false, message: "Inventory changed", isPartiallySaved: true };
  await options.onSuccess(data, undefined, options.onMutate());
  expect(updateInventory).toHaveBeenCalledWith(undefined, "inventory");
  expect(updateUser).toHaveBeenCalledWith(data, { revision: 7 });
  expect(updateClearedLoadout).not.toHaveBeenCalled();
});

it("leaves the caches alone when a failed unequip-all saved nothing", async () => {
  render(<ItemsMenu mode="gear" userItems={[]} />);
  const options = captured.unequipAllItems!;
  await options.onSuccess(
    { success: false, message: "Inventory changed", isPartiallySaved: false },
    undefined,
    options.onMutate(),
  );
  expect(updateInventory).not.toHaveBeenCalled();
  expect(updateUser).not.toHaveBeenCalled();
});
