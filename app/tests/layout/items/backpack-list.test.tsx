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
import { createRef } from "react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as contentImage from "@/layout/ContentImage";
import { BackpackList } from "@/layout/items/BackpackList";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
  window.localStorage.clear();
  // Canvas-drawn art is irrelevant to the list's behaviour.
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => (
    <span>{alt} art</span>
  ));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  window.localStorage.clear();
  restoreBrowserGlobals();
});

type Fixture = {
  id: string;
  itemType?: string;
  slot?: string;
  rarity?: string;
  hidden?: boolean;
  durability?: number;
  maxDurability?: number;
};

const userItem = ({
  id,
  itemType = "WEAPON",
  slot = "HAND",
  rarity = "COMMON",
  hidden = false,
  durability = 0,
  maxDurability = 0,
}: Fixture) =>
  ({
    id,
    itemId: `item-${id}`,
    quantity: 1,
    level: 1,
    durability,
    equipped: "NONE",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: {
      id: `item-${id}`,
      name: id,
      image: null,
      rarity,
      itemType,
      slot,
      maxDurability,
      hidden,
    },
  }) as unknown as UserItemWithRelations;

const items = [
  userItem({ id: "Storm Shuriken", slot: "THROWN", rarity: "RARE" }),
  userItem({ id: "Healing Salve", itemType: "CONSUMABLE", slot: "ITEM" }),
  userItem({
    id: "Worn Vest",
    itemType: "ARMOR",
    slot: "CHEST",
    durability: 10,
    maxDurability: 50,
  }),
  userItem({ id: "Secret Blade", hidden: true }),
];

const player = { userId: "user-1", role: "USER" } as never;

const renderList = (props: Partial<Parameters<typeof BackpackList>[0]> = {}) =>
  render(
    <BackpackList
      items={items}
      userData={player}
      selectedId={undefined}
      onSelect={vi.fn()}
      {...props}
    />,
  );

const cardNames = () =>
  within(screen.getByRole("list", { name: "Backpack items" }))
    .queryAllByRole("button")
    .map((button) => button.getAttribute("data-item-name"));

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => act(() => fireEvent.click(button(name)));
/** Opens the search field when it is closed, and types. */
const search = (value: string) => {
  if (!screen.queryByLabelText("Search items")) press("Search");
  act(() => {
    fireEvent.change(screen.getByLabelText("Search items"), { target: { value } });
  });
};

it("opens a search field that takes the cursor and clears itself when closed", () => {
  renderList();
  expect(screen.queryByRole("searchbox")).toBeNull();
  search("salve");
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  expect(cardNames()).toEqual(["Healing Salve"]);
  press("Close search");
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(cardNames()).toHaveLength(3);
});

it("has the cursor in the search field before the page scrolls to it", () => {
  const focused = vi.fn();
  renderList({
    pin: {
      ref: createRef<HTMLDivElement>(),
      isSticky: true,
      onNewList: vi.fn(),
      onSearch: () => focused(document.activeElement?.getAttribute("type")),
      onSearchEnd: vi.fn(),
    },
  });
  press("Search");
  expect(focused.mock.calls).toEqual([["search"]]);
});

const filterTool = () => button(/^Filter and sort/);
const openFilter = () => press(/^Filter and sort/);
const inFilter = () => within(screen.getByRole("dialog", { name: "Filter and sort" }));
const pickInFilter = (name: string | RegExp) =>
  act(() => fireEvent.click(inFilter().getByRole("button", { name })));
const chooseSort = (name: string) => {
  openFilter();
  pickInFilter(name);
  pickInFilter(/^Show \d/);
};

it("scrolls to the start for another filter or sort and stays put for item updates", () => {
  const view = renderList();
  const scroller = screen.getByRole("list", { name: "Backpack items" }).parentElement!;
  scroller.scrollTop = 700;
  view.rerender(
    <BackpackList
      items={items.map((item) => ({ ...item, quantity: 2 }))}
      userData={player}
      selectedId={undefined}
      onSelect={vi.fn()}
    />,
  );
  expect(scroller.scrollTop).toBe(700);
  press(/^Weapons/);
  expect(scroller.scrollTop).toBe(0);
  scroller.scrollTop = 200;
  chooseSort("Name");
  expect(scroller.scrollTop).toBe(0);
});

it("filters by type from the strip and names the filter above the items", () => {
  renderList();
  press(/^Weapons/);
  expect(button("Weapons, 1").getAttribute("aria-pressed")).toBe("true");
  expect(cardNames()).toEqual(["Storm Shuriken"]);
  expect(filterTool().getAttribute("aria-label")).toBe("Filter and sort, 1 on");
  press(/^Needs repair/);
  expect(cardNames()).toEqual(["Worn Vest"]);
  press("Remove filter Needs repair");
  expect(cardNames()).toHaveLength(3);
  expect(filterTool().getAttribute("aria-label")).toBe("Filter and sort");
});

it("hands the focus of a closed search or removed filter to its tool", () => {
  renderList();
  search("vest");
  act(() => button("Close search").focus());
  press("Close search");
  expect(document.activeElement === button("Search")).toBe(true);
  for (const name of ["Remove filter Weapons", "Clear filters"]) {
    press(/^Weapons/);
    act(() => button(name).focus());
    press(name);
    expect(document.activeElement === filterTool()).toBe(true);
  }
  // Focus the player has put elsewhere stays there.
  press("Search");
  act(() => filterTool().focus());
  press("Search");
  expect(document.activeElement === filterTool()).toBe(true);
});

it("remembers sort and type per player", () => {
  const first = renderList();
  chooseSort("Name");
  expect(cardNames()).toEqual(["Healing Salve", "Storm Shuriken", "Worn Vest"]);
  press(/^Armor/);
  first.unmount();
  renderList();
  expect(cardNames()).toEqual(["Worn Vest"]);
  openFilter();
  expect(
    inFilter().getByRole("button", { name: "Name" }).getAttribute("aria-pressed"),
  ).toBe("true");
  expect(window.localStorage.getItem("items:sort:user-1")).toContain("name");
});

it("filters by rarity and type in one window, on top of the search", () => {
  renderList();
  openFilter();
  // Only what the player has is offered, each with its count.
  expect(inFilter().getByRole("button", { name: "All types, 3" })).toBeDefined();
  expect(inFilter().queryByRole("button", { name: /^Meals/ })).toBeNull();
  expect(
    (inFilter().getByRole("button", { name: "Epic, 0" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  pickInFilter("Common, 2");
  expect(inFilter().getByRole("button", { name: "Show 2 items" })).toBeDefined();
  // Another type moves the rarities' counts along.
  pickInFilter("Weapons, 1");
  expect(inFilter().getByRole("button", { name: "No items match" })).toBeDefined();
  expect(inFilter().getByRole("button", { name: "Rare, 1" })).toBeDefined();
  pickInFilter("Armor, 1");
  pickInFilter("Show 1 item");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(cardNames()).toEqual(["Worn Vest"]);
  // Each filter has a chip of its own, taken off one at a time.
  expect(filterTool().getAttribute("aria-label")).toBe("Filter and sort, 2 on");
  press("Remove filter Armor");
  expect(cardNames().sort()).toEqual(["Healing Salve", "Worn Vest"]);
  search("vest");
  expect(cardNames()).toEqual(["Worn Vest"]);
});

it("clears the chosen type by choosing it again, and marks choices without moving them", () => {
  renderList();
  openFilter();
  const choice = (name: string) => inFilter().getByRole("button", { name });
  const isPressed = (name: string) => choice(name).getAttribute("aria-pressed");
  // What could move a label or resize its button; colours and shadow cannot.
  const measures = (name: string) =>
    choice(name)
      .className.split(" ")
      .filter((entry) =>
        /^(-?m|p|w-|h-|gap|flex|leading|font|text-\[|border-\d)/.test(entry),
      );
  for (const name of ["Weapons, 1", "Rare, 1"]) {
    const before = measures(name);
    const content = choice(name).innerHTML;
    pickInFilter(name);
    expect(isPressed(name)).toBe("true");
    expect(measures(name)).toEqual(before);
    expect(choice(name).innerHTML).toBe(content);
    expect(choice(name).className).toContain("border-ring");
  }
  expect(isPressed("All types, 3")).toBe("false");
  pickInFilter("Weapons, 1");
  expect(isPressed("Weapons, 1")).toBe("false");
  expect(isPressed("All types, 3")).toBe("true");
  // Everything has nothing to clear.
  pickInFilter("All types, 3");
  expect(isPressed("All types, 3")).toBe("true");
});

it("marks a type in the strip by colour and outline alone", () => {
  renderList();
  const classes = () => button("Weapons, 1").className.split(" ");
  const before = classes();
  press("Weapons, 1");
  const isMark = (entry: string) =>
    /^(ring-|bg-|text-foreground|text-muted)/.test(entry);
  const added = classes().filter((entry) => !before.includes(entry));
  expect(added.length).toBeGreaterThan(0);
  expect(added.every(isMark)).toBe(true);
  expect(before.filter((entry) => !classes().includes(entry)).every(isMark)).toBe(true);
});

it("clears every filter from the window and from the chips", () => {
  renderList();
  openFilter();
  pickInFilter("Rare, 1");
  pickInFilter("Clear");
  expect(inFilter().getByRole("button", { name: "Show 3 items" })).toBeDefined();
  pickInFilter("Rare, 1");
  pickInFilter("Show 1 item");
  expect(cardNames()).toEqual(["Storm Shuriken"]);
  press("Clear filters");
  expect(cardNames()).toHaveLength(3);
  expect(screen.queryByRole("group", { name: "Filters on" })).toBeNull();
});

it("returns focus to the Filter tool when the window closes", async () => {
  renderList();
  openFilter();
  act(() => {
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  });
  await waitFor(() => expect(document.activeElement === filterTool()).toBe(true));
});

it("shows active variant names in Name order with matching art labels", () => {
  const swords = ["Alpha Blade", "Zebra Blade"].map((id, index) => {
    const base = userItem({ id });
    return {
      ...base,
      activeVariantId: "active",
      item: {
        ...base.item,
        variants: [
          {
            id: "active",
            image: "/blade.webp",
            name: index === 0 ? "Zebra Blade" : "Alpha Blade",
          },
        ],
      },
    } as UserItemWithRelations;
  });
  renderList({ items: swords });
  chooseSort("Name");
  const cards = within(
    screen.getByRole("list", { name: "Backpack items" }),
  ).getAllByRole("button");
  expect(within(cards[0]!).getByText("Alpha Blade")).toBeDefined();
  expect(within(cards[1]!).getByText("Zebra Blade")).toBeDefined();
  expect(within(cards[0]!).getByText("Alpha Blade art")).toBeDefined();
});

it("hides hidden items from players but not content staff", () => {
  const view = renderList();
  expect(cardNames()).not.toContain("Secret Blade");
  view.unmount();
  renderList({ userData: { userId: "user-2", role: "CONTENT" } as never });
  expect(cardNames()).toContain("Secret Blade");
});

it("shows an empty state for no matches", () => {
  renderList();
  search("kunai");
  expect(cardNames()).toEqual([]);
  expect(screen.getByText("No items match")).toBeDefined();
  // Filters stay usable so the player can widen the search again.
  expect(screen.getByRole("button", { name: /^All/ })).toBeDefined();
});

it("selects a card with a click, as a real button", () => {
  const onSelect = vi.fn();
  renderList({ onSelect });
  const card = screen.getByRole("button", { name: /Healing Salve/ });
  expect(card.tagName).toBe("BUTTON");
  fireEvent.click(card);
  expect(onSelect).toHaveBeenCalledWith("Healing Salve");
});

it("shows the tile whose card is open as pressed", () => {
  renderList({ selectedId: "Worn Vest" });
  const pressed = screen.getAllByRole("button", { pressed: true });
  expect(pressed.map((tile) => tile.dataset.itemName)).toContain("Worn Vest");
});

it("keeps a tile's button when its star comes and goes", () => {
  const list = (isFavorite: boolean, onFavorite?: () => void) => (
    <BackpackList
      items={[{ ...userItem({ id: "Storm Shuriken" }), isFavorite }]}
      userData={player}
      selectedId={undefined}
      onSelect={vi.fn()}
      onFavorite={onFavorite}
    />
  );
  const tile = () => button(/^Storm Shuriken/);
  const { rerender } = render(list(false));
  const first = tile();
  for (const next of [list(true), list(false, vi.fn()), list(false)]) {
    rerender(next);
    expect(tile() === first).toBe(true);
  }
});

it("holds the scroll still while a star moves its tile, and back when it is refused", () => {
  const blades = ["Aaa Blade", "Zzz Blade"].map((id) => userItem({ id }));
  const starred = blades.map((ui) => ({ ...ui, isFavorite: ui.id === "Zzz Blade" }));
  const list = (items: UserItemWithRelations[], ...favoritePendingIds: string[]) => (
    <BackpackList
      items={items}
      userData={player}
      selectedId={undefined}
      onSelect={vi.fn()}
      favoritePendingIds={favoritePendingIds}
    />
  );
  const grid = () => screen.getByRole("list", { name: "Backpack items" });
  const holds = () => grid().style.getPropertyValue("overflow-anchor") === "none";
  const { rerender } = render(list(blades));
  expect(holds()).toBe(false);
  rerender(list(starred, "Zzz Blade", "Aaa Blade"));
  expect(holds()).toBe(true);
  // It lets go only as the last of several stars is saved.
  rerender(list(starred, "Zzz Blade"));
  expect(holds()).toBe(true);
  // The browser lays the old order out while the scroll is still held.
  const laidOut: [string, boolean][] = [];
  vi.spyOn(grid(), "getBoundingClientRect").mockImplementation(() => {
    laidOut.push([within(grid()).getAllByRole("button")[0]!.textContent, holds()]);
    return new DOMRect();
  });
  rerender(list(blades));
  expect(laidOut).toEqual([[expect.stringContaining("Aaa Blade"), true]]);
  // Elsewhere the browser keeps the items in place while the panel changes its width.
  expect(holds()).toBe(false);
});

it("shows the level on the art and the slot under the name", () => {
  renderList();
  const card = screen.getByRole("button", { name: /Worn Vest/ });
  expect(within(card).getByText("Lv 1")).toBeDefined();
  expect(within(card).getByText("Chest")).toBeDefined();
  // The frame colour shows the rarity; screen readers hear it named.
  expect(within(card).getByText("Common,").className).toContain("sr-only");
  // Items without levels carry no level badge.
  expect(
    screen.getByRole("button", { name: /Healing Salve/ }).textContent,
  ).not.toContain("Lv");
});

it("shows a stack's size on the art", () => {
  renderList({ items: [{ ...items[1]!, quantity: 12 } as UserItemWithRelations] });
  expect(
    within(screen.getByRole("button", { name: /Healing Salve/ })).getByText("×12"),
  ).toBeDefined();
});

it("shows wear only once an item has lost durability", () => {
  const fresh = userItem({
    id: "Fresh Vest",
    itemType: "ARMOR",
    slot: "CHEST",
    durability: 50,
    maxDurability: 50,
  });
  renderList({ items: [items[2]!, fresh] });
  const wornStrip = screen
    .getByRole("button", { name: /Worn Vest/ })
    .querySelector('[style*="width: 20%"]');
  expect(wornStrip).not.toBeNull();
  // The strip has no words, so screen readers hear the wear in the card's name.
  expect(
    screen.getByRole("button", { name: /Worn Vest.*20% durability/ }),
  ).toBeDefined();
  expect(
    screen
      .getByRole("button", { name: /Fresh Vest/ })
      .querySelector('[style*="width"]'),
  ).toBeNull();
});

it("heads the list with its title, bags and tools, the item types in a strip", () => {
  const onToggle = vi.fn();
  renderList({
    title: <h2>Backpack</h2>,
    bagNav: <button type="button">Gear bag</button>,
    selectTool: { isSelecting: false, onToggle },
  });
  const types = within(screen.getByRole("navigation", { name: "Item types" }));
  // The strip holds types only, and none the player has nothing of.
  expect(types.getAllByRole("button").map((entry) => entry.textContent)).toEqual([
    "All",
    "1",
    "1",
    "1",
    "1",
  ]);
  expect(types.queryByRole("button", { name: "Gear bag" })).toBeNull();
  press("Select");
  expect(onToggle).toHaveBeenCalledTimes(1);
});

it("calls the Select tool Done while selecting", () => {
  renderList({ selectTool: { isSelecting: true, onToggle: vi.fn() } });
  expect(button("Done")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
});

it("keeps a Forbidden card's marker and its Leader kind on the tile", () => {
  const base = userItem({ id: "Shadow Lord", itemType: "CARD", slot: "NONE" });
  const card = {
    ...base,
    item: { ...base.item, cardData: { kind: "LEADER", variant: "FORBIDDEN" } },
  } as unknown as UserItemWithRelations;
  renderList({ items: [card] });
  const tile = screen.getByRole("button", { name: /Shadow Lord/ });
  expect(within(tile).getByText("Forbidden")).toBeDefined();
  expect(within(tile).getByText("Leader").className).toContain("font-bold");
});

it("names where pouch gear and accessories go, and the type of consumables", () => {
  const blade = userItem({ id: "Pouch Blade", slot: "ITEM" });
  const potion = userItem({ id: "Potion", itemType: "CONSUMABLE", slot: "ITEM" });
  const ring = userItem({ id: "Moon Ring", itemType: "ACCESSORY", slot: "ITEM" });
  const crest = userItem({ id: "Storm Crest", itemType: "ARMOR", slot: "ITEM" });
  renderList({ items: [blade, potion, ring, crest] });
  for (const [name, place] of [
    [/Moon Ring/, "Accessory"],
    [/Storm Crest/, "Pouch"],
  ] as const)
    expect(within(screen.getByRole("button", { name })).getByText(place)).toBeDefined();
  expect(
    within(screen.getByRole("button", { name: /Pouch Blade/ })).getByText("Pouch"),
  ).toBeDefined();
  expect(
    within(screen.getByRole("button", { name: /^Potion/ })).getByText("Consumable"),
  ).toBeDefined();
});
