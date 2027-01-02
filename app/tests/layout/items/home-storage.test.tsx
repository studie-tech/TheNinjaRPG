import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as bulkSell from "@/hooks/useBulkSellItems";
import * as favorite from "@/hooks/useFavoriteItem";
import * as homeMove from "@/hooks/useHomeStorageMove";
import * as itemActions from "@/hooks/useItemActions";
import * as splitBeforeSale from "@/hooks/useSplitBeforeSale";
import * as contentImage from "@/layout/ContentImage";
import * as hotkeyControls from "@/layout/HotkeyControls";
import * as image from "@/layout/Image";
import * as inspector from "@/layout/items/ItemInspector";
import { type ItemsPlace, ItemsWorkspace } from "@/layout/items/ItemsWorkspace";
import * as mastery from "@/libs/mastery";
import * as skills from "@/libs/skillRequirements";
import * as toast from "@/libs/toast";
import { DEFAULT_CARD_DATA } from "@/validators/itemCard";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockCosmetics } from "../../setup/cosmetics";
import { mockItemsWorkspaceExtras } from "../../setup/itemsWorkspace";

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
let moveItems: ReturnType<typeof vi.fn>;
let finishMove: (result: {
  success: boolean;
  refused: { userItemId: string }[];
  movedUserItemIds?: string[];
}) => void;
let containerWidth = 1000;
let inspectorProps: Parameters<typeof inspector.ItemInspector>[0] | undefined;

beforeEach(() => {
  mockCosmetics();
  mockItemsWorkspaceExtras();
  vi.spyOn(splitBeforeSale, "useSplitBeforeSale").mockReturnValue({
    keepOnStack: vi.fn(async () => ({ success: true, message: "" })),
    isSplitting: false,
    refreshInventory: vi.fn(async () => {}),
  } as never);
  window.localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  moveItems = vi.fn(() => true);
  containerWidth = 1000;
  inspectorProps = undefined;
  vi.spyOn(homeMove, "useHomeStorageMove").mockImplementation((({ onMoved } = {}) => {
    finishMove = (result) => onMoved?.(result as never);
    return { moveItems, isMoving: false };
  }) as typeof homeMove.useHomeStorageMove);
  vi.spyOn(bulkSell, "useBulkSellItems").mockReturnValue({
    sellMany: vi.fn(),
    isSelling: false,
  });
  vi.spyOn(itemActions, "useItemActions").mockReturnValue({
    equip: vi.fn(),
    merge: vi.fn(),
    isEquipping: false,
    isPending: false,
  } as never);
  installBrowserGlobals({
    resizeObserver: class {
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe() {
        this.callback([{ contentRect: { width: containerWidth } }]);
      }
      unobserve() {}
      disconnect() {}
    },
  });
  vi.spyOn(hotkeyControls, "useHotkeyAssignment").mockReturnValue({
    hotkeys: { byAction: {} },
    assign: vi.fn(),
    dialog: null,
  } as never);
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => (
    <span>{alt} art</span>
  ));
  // biome-ignore lint/performance/noImgElement: isolated silhouette fixture
  vi.spyOn(image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(mastery, "gearMissingMastery").mockReturnValue(null as never);
  vi.spyOn(skills, "hasRequiredSkill").mockReturnValue(true);
  vi.spyOn(inspector, "ItemInspector").mockImplementation((props) => {
    inspectorProps = props;
    return <section aria-label={`Inspecting ${props.userItem.item.name}`} />;
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  window.localStorage.clear();
  if (originalMatchMedia)
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  else Reflect.deleteProperty(window, "matchMedia");
  restoreBrowserGlobals();
});

const stack = (name: string, storedAtHome = false) =>
  ({
    id: name,
    itemId: `item-${name}`,
    quantity: 1,
    level: 1,
    durability: 0,
    equipped: "NONE",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    storedAtHome,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: {
      id: `item-${name}`,
      name,
      image: null,
      rarity: "COMMON",
      itemType: "CONSUMABLE",
      slot: "ITEM",
      maxDurability: 0,
      hidden: false,
      effects: [],
      inShop: true,
      cost: 100,
      isEventItem: false,
      isFarmSeed: false,
      farmSellValue: 0,
    },
  }) as unknown as UserItemWithRelations;

const pill = stack("Chakra Pill");
const scroll = stack("Old Scroll");
const ore = stack("Iron Ore", true);
const herb = stack("Dried Herb", true);
const player = {
  userId: "user-1",
  role: "USER",
  status: "AWAKE",
  battleId: null,
  items: [],
  anbuId: null,
  farmCurrency: 0,
  village: null,
} as never;

const renderWorkspace = ({
  place: initialPlace = "backpack" as ItemsPlace,
  onPlaceChange = vi.fn(),
  blockReason = (_id: string, _toHome: boolean): string | null => null,
  planMove = (userItemIds: string[], _toHome: boolean, limit: number) => ({
    userItemIds: userItemIds.slice(0, limit),
    staying: [] as { userItemId: string; reason: string }[],
  }),
  withHome = true,
  unreachableReason = null as string | null,
  carried = [pill, scroll],
  stored = [ore, herb],
  lastVisit = null as Date | null,
  initialMode = undefined as "home" | undefined,
  note = undefined as string | undefined,
} = {}) => {
  // The Items page owns which inventory is active for selection.
  function Page(lists: {
    carried: UserItemWithRelations[];
    stored: UserItemWithRelations[];
    bucket?: string;
  }) {
    const [place, setPlace] = useState(initialPlace);
    return (
      <ItemsWorkspace
        userData={player}
        userItems={lists.carried}
        bagItems={lists.carried.filter((ui) => ui.equipped === "NONE")}
        bag="all"
        lastVisit={lastVisit}
        initialMode={initialMode}
        renderMenu={(mode) => <p>Menu in {mode}</p>}
        home={
          withHome
            ? {
                place,
                onPlaceChange: (next) => {
                  onPlaceChange(next);
                  setPlace(next);
                },
                bucket: lists.bucket ?? "all",
                items: lists.stored,
                count: 2,
                capacity: 15,
                unreachableReason,
                note,
                blockReason,
                planMove,
                bagTabs: <p>Home bags</p>,
              }
            : undefined
        }
      />
    );
  }
  const view = render(<Page carried={carried} stored={stored} />);
  return {
    onPlaceChange,
    rerender: (
      carried: UserItemWithRelations[],
      stored: UserItemWithRelations[],
      bucket?: string,
    ) => view.rerender(<Page carried={carried} stored={stored} bucket={bucket} />),
  };
};

const card = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`) });
const bar = () => screen.getByRole("region", { name: "Selected items" });
const startSelecting = () =>
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
const homeToggle = () => screen.getByRole("button", { name: "Home" });
const openStorage = () => act(() => fireEvent.click(homeToggle()));
const storage = () => within(screen.getByRole("region", { name: "Storage" }));
const backpack = () => within(screen.getByRole("region", { name: "Backpack" }));
const selectIn = (panel: () => { getByRole: typeof screen.getByRole }) =>
  act(() => fireEvent.click(panel().getByRole("button", { name: "Select" })));
const tickAll = () =>
  act(() => fireEvent.click(within(bar()).getByRole("checkbox", { name: /^All/ })));
const press = (name: string | RegExp) =>
  act(() => fireEvent.click(within(bar()).getByRole("button", { name })));
const isDisabled = (name: string | RegExp) =>
  (within(bar()).getByRole("button", { name }) as HTMLButtonElement).disabled;

it("stores selected backpack stacks and keeps the ones that stayed selected", () => {
  renderWorkspace();
  startSelecting();
  expect(within(bar()).getByText("0 selected")).toBeDefined();
  expect(isDisabled("Store")).toBe(true);
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  press("Store 2");
  expect(moveItems).toHaveBeenCalledWith(["Chakra Pill", "Old Scroll"], true);
  // A refused request moves nothing, so the whole selection stays for a retry.
  act(() => finishMove({ success: false, refused: [] }));
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("true");
  expect(card("Old Scroll").getAttribute("aria-pressed")).toBe("true");
  act(() => finishMove({ success: true, refused: [{ userItemId: "Old Scroll" }] }));
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("false");
  expect(card("Old Scroll").getAttribute("aria-pressed")).toBe("true");
  act(() => finishMove({ success: true, refused: [] }));
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
});

it("offers the inspector a move home with the reason a stack cannot go", () => {
  const blockReason = vi.fn((_id: string, toHome: boolean) =>
    toHome ? "Does not fit" : null,
  );
  renderWorkspace({ blockReason });
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(inspectorProps?.homeMove?.blockedReason).toBe("Does not fit");
  expect(blockReason).toHaveBeenCalledWith("Chakra Pill", true);
  act(() => inspectorProps?.homeMove?.onMove());
  expect(moveItems).toHaveBeenCalledWith(["Chakra Pill"], true);
});

it("inspects a stored stack with taking it out as its move", () => {
  renderWorkspace();
  openStorage();
  act(() => fireEvent.click(card("Iron Ore")));
  expect(screen.getByRole("region", { name: "Inspecting Iron Ore" })).toBeDefined();
  act(() => inspectorProps?.homeMove?.onMove());
  expect(moveItems).toHaveBeenCalledWith(["Iron Ore"], false);
});

it("stores farm-market seeds without replacement coins while keeping sale restrictions", () => {
  const seed = {
    ...pill,
    id: "seed",
    item: {
      ...pill.item,
      name: "Market Seed",
      isFarmSeed: true,
      inShop: false,
      farmSellValue: 100,
    },
  };
  renderWorkspace({ carried: [seed, pill] });
  startSelecting();
  expect(card("Market Seed").hasAttribute("disabled")).toBe(false);
  act(() => fireEvent.click(card("Market Seed")));
  expect(isDisabled("Sell or drop")).toBe(true);
  expect(
    within(bar()).getByText(/^1 can't be sold: Market Seed needs 100/),
  ).toBeDefined();
  press("Store 1");
  expect(moveItems).toHaveBeenCalledWith(["seed"], true);
  act(() => fireEvent.click(card("Chakra Pill")));
  // The seed stays out of the sale without holding the other stack back.
  expect(isDisabled(/^Sell 1 for/)).toBe(false);
  expect(isDisabled("Store 2")).toBe(false);
});

it("closes a stored stack's inspector when it moves into the backpack", () => {
  const { rerender } = renderWorkspace();
  openStorage();
  act(() => fireEvent.click(card("Iron Ore")));
  expect(screen.queryByRole("region", { name: "Inspecting Iron Ore" })).not.toBeNull();
  act(() => rerender([pill, scroll, { ...ore, storedAtHome: false }], [herb]));
  expect(screen.queryByRole("region", { name: "Inspecting Iron Ore" })).toBeNull();
});

it("inspects a carried candidate at home and closes it when stored", () => {
  const sword = {
    ...pill,
    id: "sword",
    item: {
      ...pill.item,
      name: "Spare Sword",
      slot: "HAND",
      itemType: "WEAPON",
      maxEquips: 1,
    },
  } as UserItemWithRelations;
  const { rerender } = renderWorkspace({ place: "home", carried: [sword] });
  act(() =>
    fireEvent.click(document.querySelector<HTMLButtonElement>('[data-slot="HAND_1"]')!),
  );
  act(() =>
    fireEvent.click(screen.getByRole("button", { name: "Details of Spare Sword" })),
  );
  expect(
    screen.queryByRole("region", { name: "Inspecting Spare Sword" }),
  ).not.toBeNull();
  act(() => rerender([], [ore, herb, { ...sword, storedAtHome: true }]));
  expect(screen.queryByRole("region", { name: "Inspecting Spare Sword" })).toBeNull();
});

it("offers only the sale of surplus card stacks, never storing them at home", () => {
  const cardStack = (id: string, quantity: number) =>
    ({
      ...stack(id),
      itemId: "kessen-moonprowler",
      quantity,
      item: {
        ...stack(id).item,
        id: "kessen-moonprowler",
        name: id,
        itemType: "CARD",
        slot: "NONE",
        cardData: DEFAULT_CARD_DATA,
      },
    }) as unknown as UserItemWithRelations;
  const kept = cardStack("Moonprowler kept", 3);
  const surplus = cardStack("Moonprowler surplus", 2);
  renderWorkspace({ carried: [kept, surplus] });
  startSelecting();
  expect(card("Moonprowler kept").textContent).toContain("Deck copies");
  act(() => fireEvent.click(card("Moonprowler surplus")));
  expect(card("Moonprowler surplus").getAttribute("aria-pressed")).toBe("true");
  expect(within(bar()).queryByRole("button", { name: /^Store/ })).toBeNull();
  expect(isDisabled(/^(Sell|Drop) 1/)).toBe(false);
});

it("marks stacks received since the last visit as New in the backpack only", () => {
  const lastVisit = new Date("2026-02-01T00:00:00Z");
  const received = (ui: UserItemWithRelations) => ({
    ...ui,
    receivedAt: new Date("2026-02-15T00:00:00Z"),
  });
  const cardStack = (id: string, quantity: number) =>
    received({
      ...stack(id),
      itemId: "kessen-moonprowler",
      quantity,
      item: {
        ...stack(id).item,
        id: "kessen-moonprowler",
        name: id,
        itemType: "CARD",
        slot: "NONE",
        cardData: DEFAULT_CARD_DATA,
      },
    } as unknown as UserItemWithRelations);
  // Created on this visit by a split, but received long ago: not new.
  const split = {
    ...stack("Split Pill"),
    createdAt: new Date("2026-03-01T00:00:00Z"),
    receivedAt: new Date("2026-01-01T00:00:00Z"),
  };
  renderWorkspace({
    lastVisit,
    carried: [
      received(pill),
      { ...scroll, receivedAt: new Date("2026-01-01T00:00:00Z") },
      split,
      cardStack("Moonprowler kept", 3),
      cardStack("Moonprowler surplus", 2),
    ],
  });
  const tag = (name: string) => within(card(name)).queryByText("New");
  expect(tag("Chakra Pill")).not.toBeNull();
  expect(tag("Old Scroll")).toBeNull();
  expect(tag("Split Pill")).toBeNull();
  expect(tag("Moonprowler kept")).not.toBeNull();
  // A card's surplus note takes the tag's place.
  expect(tag("Moonprowler surplus")).toBeNull();
  expect(card("Moonprowler surplus").textContent).toContain("Surplus");
  cleanup();
  renderWorkspace({ lastVisit, stored: [received(ore), herb] });
  openStorage();
  expect(within(card("Iron Ore")).queryByText("New")).toBeNull();
});

it("offers no home storage without a home", () => {
  renderWorkspace({ withHome: false });
  expect(screen.queryByRole("button", { name: "Home" })).toBeNull();
});

it("opens on home storage when asked to, with the way back to the gear", () => {
  renderWorkspace({ initialMode: "home" });
  expect(homeToggle().getAttribute("aria-pressed")).toBe("true");
  expect(storage().getByRole("button", { name: /^Iron Ore/ })).toBeDefined();
  expect(backpack().getByRole("button", { name: /^Chakra Pill/ })).toBeDefined();
  expect(screen.getByText("Menu in home")).toBeDefined();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Gear" })));
  expect(screen.queryByRole("region", { name: "Storage" })).toBeNull();
});

it("says in Storage where the pieces it leaves out are", () => {
  renderWorkspace({ initialMode: "home", stored: [], note: "Furniture is elsewhere" });
  expect(storage().getByText("Furniture is elsewhere")).toBeDefined();
  expect(backpack().queryByText("Furniture is elsewhere")).toBeNull();
});

it("swaps home storage in for the character and keeps the backpack beside it", () => {
  renderWorkspace();
  expect(homeToggle().getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByRole("region", { name: "Storage" })).toBeNull();
  openStorage();
  expect(homeToggle().getAttribute("aria-pressed")).toBe("true");
  // Home storage takes the character's place, with its own count, buckets and search.
  expect(screen.queryByRole("region", { name: "Equipped" })).toBeNull();
  expect(storage().getByRole("heading", { name: /^Storage/ })).toBeDefined();
  expect(storage().getByText("2/15").className).not.toContain("text-destructive");
  expect(storage().getByText("Home bags")).toBeDefined();
  expect(storage().getByRole("button", { name: /^Iron Ore/ })).toBeDefined();
  expect(storage().queryByRole("button", { name: /^Chakra Pill/ })).toBeNull();
  act(() => fireEvent.click(storage().getByRole("button", { name: "Search" })));
  act(() => {
    fireEvent.change(storage().getByLabelText("Search storage"), {
      target: { value: "herb" },
    });
  });
  expect(storage().queryByRole("button", { name: /^Iron Ore/ })).toBeNull();
  // The backpack stays, searched on its own; the switch and the menus keep their place.
  expect(backpack().getByRole("button", { name: /^Chakra Pill/ })).toBeDefined();
  expect(screen.getByText("Menu in home")).toBeDefined();
  // Each side selects on its own.
  expect(backpack().getByRole("button", { name: "Select" })).toBeDefined();
  expect(storage().getByRole("button", { name: "Select" })).toBeDefined();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Gear" })));
  expect(screen.queryByRole("region", { name: "Storage" })).toBeNull();
  expect(screen.getByRole("region", { name: "Equipped" })).toBeDefined();
  expect(screen.getByText("Menu in gear")).toBeDefined();
});

it("takes out picked stacks, marking those without room, and says what moved", () => {
  const planMove = vi.fn((userItemIds: string[], toHome: boolean) =>
    toHome
      ? {
          userItemIds: [],
          staying: userItemIds.map((userItemId) => ({
            userItemId,
            reason: "Your home materials storage is full",
          })),
        }
      : {
          userItemIds: userItemIds.slice(0, 1),
          staying: userItemIds
            .slice(1)
            .map((userItemId) => ({ userItemId, reason: "Gear bag is full" })),
        },
  );
  const toastSpy = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  const { onPlaceChange } = renderWorkspace({ planMove });
  openStorage();
  selectIn(storage);
  expect(onPlaceChange).toHaveBeenLastCalledWith("home");
  expect(isDisabled("Take out")).toBe(true);
  tickAll();
  expect(within(bar()).getByText("2 selected")).toBeDefined();
  // The stack without room is marked on its tile, and the bar says why in plain words.
  expect(within(card("Dried Herb")).getByText("No room")).toBeDefined();
  expect(within(card("Iron Ore")).queryByText("No room")).toBeNull();
  expect(within(bar()).getByText("Gear bag is full: 1 stays at home")).toBeDefined();
  // Stored stacks are only taken out; their sale stays with the carried bag.
  expect(within(bar()).queryByRole("button", { name: /^Sell/ })).toBeNull();
  press("Take out 1");
  expect(moveItems).toHaveBeenLastCalledWith(["Iron Ore"], false);
  act(() =>
    finishMove({ success: true, refused: [], movedUserItemIds: ["Iron Ore"] } as never),
  );
  expect(toastSpy).toHaveBeenLastCalledWith({
    success: true,
    message: "Took out 1: Iron Ore. 1 stayed at home (Gear bag is full): Dried Herb.",
  });
  // The stack left behind stays ticked, and selecting goes on with it.
  expect(card("Iron Ore").getAttribute("aria-pressed")).toBe("false");
  expect(card("Dried Herb").getAttribute("aria-pressed")).toBe("true");
  expect(within(bar()).getByText("1 selected")).toBeDefined();
  // The backpack selects the other way, where the same stacks can also be sold.
  selectIn(backpack);
  expect(onPlaceChange).toHaveBeenLastCalledWith("backpack");
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(
    within(bar()).getByText("Your home materials storage is full: 1 stays in your bag"),
  ).toBeDefined();
  expect(isDisabled("Store")).toBe(true);
  expect(isDisabled(/^Sell 1 for/)).toBe(false);
});

it("counts in the backpack only the stacks that really fit at home", () => {
  const planMove = vi.fn((userItemIds: string[]) => ({
    userItemIds: userItemIds.slice(0, 1),
    staying: userItemIds
      .slice(1)
      .map((userItemId) => ({ userItemId, reason: "Your home storage is full" })),
  }));
  renderWorkspace({ planMove });
  startSelecting();
  tickAll();
  expect(within(bar()).getByText("2 selected")).toBeDefined();
  expect(
    within(bar()).getByText("Your home storage is full: 1 stays in your bag"),
  ).toBeDefined();
  expect(isDisabled(/^Sell 2 for/)).toBe(false);
  press("Store 1");
  expect(moveItems).toHaveBeenCalledWith(["Chakra Pill"], true);
});

it("ticks the stacks the search shows and unticks them again", () => {
  const planMove = vi.fn((userItemIds: string[]) => ({
    userItemIds,
    staying: [],
  }));
  renderWorkspace({ planMove });
  openStorage();
  selectIn(storage);
  const search = (value: string) =>
    act(() => {
      fireEvent.change(storage().getByLabelText("Search storage"), {
        target: { value },
      });
    });
  const all = () => within(bar()).getByRole("checkbox", { name: /^All/ });
  act(() => fireEvent.click(storage().getByRole("button", { name: "Search" })));
  search("ore");
  tickAll();
  expect(within(bar()).getByText("1 selected")).toBeDefined();
  expect(all().getAttribute("aria-checked")).toBe("true");
  // Widening the search leaves the earlier tick; All adds what is now shown.
  search("");
  expect(all().getAttribute("aria-checked")).toBe("mixed");
  tickAll();
  expect(within(bar()).getByText("2 selected")).toBeDefined();
  tickAll();
  expect(within(bar()).getByText("0 selected")).toBeDefined();
});

it("shows one side of Home at a time on a phone and stops selecting on a switch", () => {
  containerWidth = 390;
  renderWorkspace();
  openStorage();
  const side = (name: RegExp) =>
    within(screen.getByRole("group", { name: "Storage or backpack" })).getByRole(
      "button",
      { name },
    );
  expect(side(/^Storage/).getAttribute("aria-pressed")).toBe("true");
  expect(side(/^Storage/).textContent).toContain("2/15");
  expect(screen.queryByRole("region", { name: "Backpack" })).toBeNull();
  selectIn(storage);
  act(() => fireEvent.click(card("Iron Ore")));
  act(() => fireEvent.click(side(/^Backpack/)));
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Storage" })).toBeNull();
  selectIn(backpack);
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(within(bar()).getByText("1 selected")).toBeDefined();
  expect(isDisabled("Store 1")).toBe(false);
  act(() => fireEvent.click(side(/^Storage/)));
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  expect(card("Iron Ore").getAttribute("aria-pressed")).toBe("false");
});

it("still sells away from home; only Home offers storing there, disabled with its reason", () => {
  const reason = "Return to your own village to use your home storage";
  renderWorkspace({ unreachableReason: reason, blockReason: () => reason });
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(within(bar()).queryByRole("button", { name: "Store" })).toBeNull();
  expect(within(bar()).queryByText(/^Store:/)).toBeNull();
  expect(isDisabled(/^Sell 1 for/)).toBe(false);
  openStorage();
  selectIn(backpack);
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(isDisabled("Store")).toBe(true);
  expect(within(bar()).getByText(`Store: ${reason}`)).toBeDefined();
  expect(isDisabled(/^Sell 1 for/)).toBe(false);
});

it("lets the player look at home storage away from home, without moving anything", () => {
  renderWorkspace({
    unreachableReason: "Return to your own village to use your home storage",
  });
  openStorage();
  expect(
    storage().getByText(
      "View only: Return to your own village to use your home storage.",
    ),
  ).toBeDefined();
  expect(storage().queryByRole("button", { name: "Select" })).toBeNull();
  // The backpack can still be sold from.
  expect(backpack().getByRole("button", { name: "Select" })).toBeDefined();
});

it("leaves the focus on the other list's tile when Escape ends selecting", () => {
  renderWorkspace();
  openStorage();
  selectIn(storage);
  act(() => card("Chakra Pill").focus());
  act(() => void fireEvent.keyDown(document, { key: "Escape" }));
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  expect(document.activeElement === card("Chakra Pill")).toBe(true);
});

it("inspects a carried stack at home after picking stored stacks", () => {
  renderWorkspace();
  openStorage();
  selectIn(storage);
  act(() => fireEvent.click(card("Iron Ore")));
  act(() => fireEvent.click(storage().getByRole("button", { name: "Done" })));
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(screen.getByRole("region", { name: "Inspecting Chakra Pill" })).toBeDefined();
  act(() => inspectorProps?.homeMove?.onMove());
  expect(moveItems).toHaveBeenCalledWith(["Chakra Pill"], true);
});

it("opens a card beside the list its item came from", () => {
  renderWorkspace();
  openStorage();
  const cardPanel = () => document.querySelector<HTMLElement>("[data-items-panel]");
  const isIn = (name: string) =>
    screen.getByRole("region", { name }).contains(cardPanel());
  act(() => fireEvent.click(card("Iron Ore")));
  expect(isIn("Backpack")).toBe(true);
  expect(card("Iron Ore").getAttribute("aria-pressed")).toBe("true");
  // The covered list keeps its place but is out of reach.
  expect(screen.getByRole("region", { name: "Backpack" }).className).toContain(
    "invisible",
  );
  expect(screen.getByRole("region", { name: "Storage" }).className).not.toContain(
    "invisible",
  );
  act(() => fireEvent.click(card("Iron Ore")));
  expect(cardPanel()).toBeNull();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(isIn("Storage")).toBe(true);
  expect(isIn("Backpack")).toBe(false);
});

it("keeps both lists in place on Select and restarts only the changed storage bucket", () => {
  const { rerender } = renderWorkspace();
  openStorage();
  const carried = backpack().getByRole("list", { name: "Backpack items" })
    .parentElement!;
  const stored = storage().getByRole("list", { name: "Stored items" }).parentElement!;
  carried.scrollTop = 929;
  stored.scrollTop = 769;
  selectIn(storage);
  expect(carried.scrollTop).toBe(929);
  expect(stored.scrollTop).toBe(769);
  rerender([pill, scroll], [ore], "materials");
  expect(stored.scrollTop).toBe(0);
  expect(carried.scrollTop).toBe(929);
});

it("holds the scroll of both lists while a star is saving", () => {
  vi.spyOn(favorite, "useFavoriteItem").mockReturnValue({
    setFavorite: vi.fn(),
    pendingIds: [ore.id],
  });
  renderWorkspace();
  openStorage();
  for (const name of ["Stored items", "Backpack items"])
    expect(
      screen.getByRole("list", { name }).style.getPropertyValue("overflow-anchor"),
    ).toBe("none");
});

it("reports a move by key as itself, not as the bulk move before it", () => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query === "(any-pointer: fine)",
      addEventListener() {},
      removeEventListener() {},
    }),
  });
  const shown = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  renderWorkspace({
    planMove: (userItemIds, _toHome, limit) => ({
      userItemIds: userItemIds.slice(0, 1).slice(0, limit),
      staying: userItemIds
        .slice(1)
        .map((userItemId) => ({ userItemId, reason: "Home storage is full" })),
    }),
  });
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  press("Store 1");
  act(() =>
    finishMove({ success: true, refused: [], movedUserItemIds: ["Chakra Pill"] }),
  );
  expect(shown).toHaveBeenCalledTimes(1);
  openStorage();
  act(() => card("Iron Ore").focus());
  const pressT = (repeat = false) =>
    act(() => fireEvent.keyDown(document.activeElement!, { key: "t", repeat }));
  // Holding the key does not go on with the next stack.
  pressT(true);
  expect(moveItems).toHaveBeenCalledTimes(1);
  pressT();
  expect(moveItems).toHaveBeenLastCalledWith(["Iron Ore"], false);
  act(() => finishMove({ success: true, refused: [], movedUserItemIds: ["Iron Ore"] }));
  expect(shown).toHaveBeenCalledTimes(1);
});

const withKeys = () =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query === "(any-pointer: fine)",
      addEventListener() {},
      removeEventListener() {},
    }),
  });
const pressKey = (key: string) =>
  act(() => void fireEvent.keyDown(document.activeElement!, { key }));

it("searches only the list beside an open Home card", () => {
  withKeys();
  renderWorkspace();
  openStorage();
  act(() => fireEvent.click(card("Chakra Pill")));
  pressKey("/");
  expect(document.activeElement).toBe(backpack().getByLabelText("Search items"));
  expect(storage().queryByRole("searchbox")).toBeNull();

  // An open field behind the next card must not take focus either.
  act(() => card("Chakra Pill").focus());
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Iron Ore")));
  pressKey("/");
  expect(document.activeElement).toBe(storage().getByLabelText("Search storage"));
});

it("keeps selecting and the other ticks when an open card's stack moves", () => {
  withKeys();
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  renderWorkspace();
  openStorage();
  selectIn(storage);
  tickAll();
  // A tile's key moves nothing while tiles are ticked, in neither list.
  for (const name of ["Iron Ore", "Chakra Pill"]) {
    act(() => card(name).focus());
    pressKey("t");
  }
  expect(moveItems).not.toHaveBeenCalled();
  act(() => fireEvent.click(card("Chakra Pill")));
  pressKey("t");
  expect(moveItems.mock.calls).toEqual([[["Chakra Pill"], true]]);
  act(() =>
    finishMove({ success: true, refused: [], movedUserItemIds: ["Chakra Pill"] }),
  );
  expect(within(bar()).getByText("2 selected")).toBeDefined();
});

it("takes only its own tick along when one ticked stack moves", () => {
  renderWorkspace();
  openStorage();
  selectIn(storage);
  tickAll();
  // A card leads to another stack, here to a ticked one.
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => inspectorProps?.onInspectStack?.("Iron Ore"));
  act(() => inspectorProps?.homeMove?.onMove());
  expect(moveItems.mock.calls).toEqual([[["Iron Ore"], false]]);
  act(() => finishMove({ success: true, refused: [], movedUserItemIds: ["Iron Ore"] }));
  expect(within(bar()).getByText("1 selected")).toBeDefined();
  expect(card("Dried Herb").getAttribute("aria-pressed")).toBe("true");
});

it("says that a stack went home wherever the home's list is out of sight", () => {
  withKeys();
  const said = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  const store = () => {
    act(() => card("Chakra Pill").focus());
    pressKey("t");
    act(() =>
      finishMove({ success: true, refused: [], movedUserItemIds: ["Chakra Pill"] }),
    );
  };
  renderWorkspace();
  store();
  expect(said.mock.calls).toEqual([
    [{ success: true, message: "Stored 1: Chakra Pill." }],
  ]);
  openStorage();
  store();
  expect(said).toHaveBeenCalledTimes(1);
  cleanup();
  containerWidth = 390;
  renderWorkspace();
  openStorage();
  act(() => fireEvent.click(screen.getByRole("button", { name: /^Backpack/ })));
  store();
  expect(said).toHaveBeenCalledTimes(2);
});

it("offers storing away from home only in Home, which says why it cannot", () => {
  renderWorkspace({ unreachableReason: "Go home", blockReason: () => "Go home" });
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(inspectorProps?.homeMove).toBeUndefined();
  openStorage();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(inspectorProps?.homeMove).toMatchObject({
    blockedReason: "Go home",
    isUnreachable: true,
  });
});

it("tells about the move that was sent, not about one pressed while it ran", () => {
  const toastSpy = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  renderWorkspace();
  openStorage();
  act(() => fireEvent.click(card("Iron Ore")));
  act(() => inspectorProps?.homeMove?.onMove());
  moveItems.mockReturnValue(false);
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => inspectorProps?.homeMove?.onMove());
  expect(moveItems).toHaveBeenLastCalledWith(["Chakra Pill"], true);
  act(() =>
    finishMove({ success: true, refused: [], movedUserItemIds: ["a", "b"] } as never),
  );
  expect(toastSpy.mock.calls.at(-1)?.[0].message).toStartWith("Took out 2");
});
