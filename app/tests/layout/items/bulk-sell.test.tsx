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
import { KESSEN_COPY_LIMITS, MAX_BULK_SELL_ITEMS } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as bulkSell from "@/hooks/useBulkSellItems";
import * as homeMove from "@/hooks/useHomeStorageMove";
import * as itemActions from "@/hooks/useItemActions";
import * as splitBeforeSale from "@/hooks/useSplitBeforeSale";
import * as contentImage from "@/layout/ContentImage";
import * as hotkeyControls from "@/layout/HotkeyControls";
import * as image from "@/layout/Image";
import * as inspector from "@/layout/items/ItemInspector";
import { ItemsWorkspace } from "@/layout/items/ItemsWorkspace";
import * as mastery from "@/libs/mastery";
import * as skills from "@/libs/skillRequirements";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockCosmetics } from "../../setup/cosmetics";
import { mockItemsWorkspaceExtras } from "../../setup/itemsWorkspace";
import { stopClocks, waitOutSecondPress } from "../../setup/secondPress";

const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
let sellMany: ReturnType<typeof vi.fn>;
let isSelling = false;
let finish: (result: {
  soldUserItemIds: string[];
  refused: { userItemId: string }[];
}) => void;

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
  sellMany = vi.fn();
  isSelling = false;
  vi.spyOn(bulkSell, "useBulkSellItems").mockImplementation((({
    onSold,
    onSettled,
  }) => {
    finish = (result) => {
      onSold(result as never);
      onSettled();
    };
    return { sellMany, isSelling };
  }) as typeof bulkSell.useBulkSellItems);
  vi.spyOn(itemActions, "useItemActions").mockReturnValue({
    equip: vi.fn(),
    merge: vi.fn(),
    isEquipping: false,
    isPending: false,
  } as never);
  vi.spyOn(homeMove, "useHomeStorageMove").mockReturnValue({
    moveItems: vi.fn(() => true),
    isMoving: false,
  });
  installBrowserGlobals({
    resizeObserver: class {
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe() {
        this.callback([{ contentRect: { width: 1000 } }]);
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
  vi.spyOn(inspector, "ItemInspector").mockImplementation(({ userItem }) => (
    <section aria-label={`Inspecting ${userItem.item.name}`} />
  ));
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

const stack = (
  name: string,
  rarity: string,
  extra: { cost?: number; quantity?: number; isEventItem?: boolean } = {},
) =>
  ({
    id: name,
    itemId: `item-${name}`,
    quantity: extra.quantity ?? 1,
    level: 1,
    durability: 0,
    equipped: "NONE",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: {
      id: `item-${name}`,
      name,
      image: null,
      rarity,
      itemType: "CONSUMABLE",
      slot: "ITEM",
      maxDurability: 0,
      hidden: false,
      effects: [],
      inShop: true,
      cost: extra.cost ?? 100,
      isEventItem: extra.isEventItem ?? false,
      isFarmSeed: false,
      farmSellValue: 0,
    },
  }) as unknown as UserItemWithRelations;

const pill = stack("Chakra Pill", "COMMON", { quantity: 3 });
const scroll = stack("Old Scroll", "COMMON");
const token = stack("Festival Token", "COMMON", { isEventItem: true });
const blade = stack("Storm Blade", "RARE", { cost: 1_000 });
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

const renderWorkspace = (bagItems = [pill, scroll, token, blade]) => {
  const tree = (items: UserItemWithRelations[]) => (
    <ItemsWorkspace userData={player} userItems={items} bagItems={items} bag="normal" />
  );
  const view = render(tree(bagItems));
  return {
    view,
    rerender: (items: UserItemWithRelations[]) => view.rerender(tree(items)),
  };
};

const card = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`) });
const startSelecting = () =>
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
const bar = () => screen.getByRole("region", { name: "Selected items" });
const tick = (group: string) => within(bar()).getByRole("checkbox", { name: group });
const press = (name: string | RegExp) =>
  act(() => fireEvent.click(within(bar()).getByRole("button", { name })));
/** Ticks a rarity, or everything shown, in the select panel. */
const tickGroup = (group: RegExp) =>
  act(() => fireEvent.click(within(bar()).getByRole("checkbox", { name: group })));
const openReview = () => {
  act(() => fireEvent.click(within(bar()).getByRole("button", { name: SELL_OPENER })));
  waitOutSecondPress();
};
const inReview = (name: string | RegExp) =>
  within(screen.getByRole("dialog")).getByRole("button", { name });
/** From the review on to the Rare or better stacks. */
const continueToRare = () => {
  act(() => fireEvent.click(inReview("Continue")));
  waitOutSecondPress();
};

it("ticks cards instead of opening the inspector while selecting", () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("region", { name: "Inspecting Chakra Pill" })).toBeNull();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("false");
}, 20_000);

it("ticks a rarity among the stacks shown and unticks it on a second press", () => {
  renderWorkspace();
  startSelecting();
  expect(tick("Common, 3").getAttribute("aria-checked")).toBe("false");
  expect(
    (within(bar()).getByRole("checkbox", { name: "Epic, 0" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  tickGroup(/^Common/);
  for (const name of ["Chakra Pill", "Old Scroll", "Festival Token"]) {
    expect(card(name).getAttribute("aria-pressed")).toBe("true");
  }
  expect(card("Storm Blade").getAttribute("aria-pressed")).toBe("false");
  expect(within(bar()).getByText("3 selected")).toBeDefined();
  expect(tick("Common, 3 of 3").getAttribute("aria-checked")).toBe("true");
  // One of them unticked by hand leaves the rarity partly ticked; a press fills it again.
  act(() => fireEvent.click(card("Old Scroll")));
  expect(tick("Common, 2 of 3").getAttribute("aria-checked")).toBe("mixed");
  tickGroup(/^Common/);
  expect(within(bar()).getByText("3 selected")).toBeDefined();
  tickGroup(/^Common/);
  expect(within(bar()).getByText("0 selected")).toBeDefined();
});

it("ticks a favorite by hand, while ticks by rarity leave favorites out", () => {
  const starred = {
    ...stack("Lucky Charm", "COMMON"),
    isFavorite: true,
  } as UserItemWithRelations;
  renderWorkspace([pill, starred]);
  startSelecting();
  expect((card("Lucky Charm") as HTMLButtonElement).disabled).toBe(false);
  tickGroup(/^Common/);
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("true");
  expect(card("Lucky Charm").getAttribute("aria-pressed")).toBe("false");
  // With the favorite left out the rarity still reads as ticked.
  expect(tick("Common, 1 of 2").getAttribute("aria-checked")).toBe("true");
  act(() => fireEvent.click(card("Lucky Charm")));
  expect(card("Lucky Charm").getAttribute("aria-pressed")).toBe("true");
  expect(within(bar()).getByText("2 selected")).toBeDefined();
  press("Clear selection");
  expect(within(bar()).getByText("0 selected")).toBeDefined();
});

it("says how many stacks sell or drop and for how much", () => {
  renderWorkspace();
  startSelecting();
  expect(
    (within(bar()).getByRole("button", { name: "Sell or drop" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  tickGroup(/^Common/);
  // 3 pills (60 ryo) and a scroll (20 ryo) sell; the event token drops.
  expect(
    within(bar()).getByRole("button", { name: "Sell or drop 3 for 80 ryo" }),
  ).toBeDefined();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  expect(within(bar()).getByRole("button", { name: "Drop 1" })).toBeDefined();
  // Without a home there is nowhere to store.
  expect(within(bar()).queryByRole("button", { name: /^Store/ })).toBeNull();
});

it("ends selecting with Done", () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(screen.getByRole("button", { name: "Done" })));
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("false");
});

it("leaves a stack that cannot be sold out of the sale, naming why", () => {
  const { rerender } = renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  rerender([pill, { ...scroll, isInAuction: true }, token, blade]);
  expect(within(bar()).getByText("2 selected")).toBeDefined();
  expect(
    within(bar()).getByText("1 can't be sold: Old Scroll is in auction"),
  ).toBeDefined();
  openReview();
  const review = screen.getByRole("dialog", { name: "Sell 1 item?" });
  expect(within(review).queryByRole("listitem", { name: "Old Scroll" })).toBeNull();
  act(() => fireEvent.click(within(review).getByRole("button", { name: SELL_SUBMIT })));
  expect(sellMany).toHaveBeenCalledWith(["Chakra Pill"]);
});

it("lists art, name and quantity in the review window, where unticking updates the totals and the backpack", () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  openReview();
  const review = screen.getByRole("dialog", { name: "Sell 2 items?" });
  const row = within(review).getByRole("listitem", { name: "Chakra Pill" });
  expect(within(row).getByText("Chakra Pill art")).toBeDefined();
  expect(row.textContent).toContain("×3");
  expect(row.textContent).toContain("Sells for 60 ryo");
  expect(within(review).getByText("2 Common")).toBeDefined();
  act(() =>
    fireEvent.click(
      within(row).getByRole("checkbox", { name: "Keep selling Chakra Pill" }),
    ),
  );
  expect(within(review).getByRole("listitem", { name: "Chakra Pill" })).toBeDefined();
  expect(review.textContent).toContain("1 sells for");
  expect(review.textContent).toContain("20 ryo");
  expect(screen.getByRole("dialog", { name: "Sell 1 item?" })).toBe(review);
  act(() => fireEvent.keyDown(review, { key: "Escape" }));
  expect(card("Chakra Pill").getAttribute("aria-pressed")).toBe("false");
  expect(card("Old Scroll").getAttribute("aria-pressed")).toBe("true");
});

it("ticks and unticks a card's surplus stacks together, so an unticked card is kept", () => {
  const copies = (id: string, quantity: number, day: number) => {
    const base = stack("Shadow Lord", "COMMON", { quantity });
    return {
      ...base,
      id,
      createdAt: new Date(`2026-01-0${day}T00:00:00Z`),
      item: { ...base.item, itemType: "CARD", slot: "NONE", canStack: true },
    } as unknown as UserItemWithRelations;
  };
  // The oldest stack holds the deck's copies; both later ones are surplus.
  renderWorkspace([
    copies("deck", KESSEN_COPY_LIMITS.COMMON, 1),
    copies("spare-1", 2, 2),
    copies("spare-2", 3, 3),
    scroll,
  ]);
  startSelecting();
  tickGroup(/^Common/);
  openReview();
  const review = screen.getByRole("dialog");
  const box = () =>
    within(review).getByRole("checkbox", { name: "Keep selling Shadow Lord" });
  expect(box().getAttribute("aria-checked")).toBe("true");
  act(() => fireEvent.click(box()));
  expect(box().getAttribute("aria-checked")).toBe("false");
  expect(review.textContent).toContain("1 sells for");
  act(() => fireEvent.click(box()));
  expect(review.textContent).toContain("3 sell for");
  act(() => fireEvent.click(box()));
  act(() => fireEvent.click(within(review).getByRole("button", { name: SELL_SUBMIT })));
  expect(sellMany).toHaveBeenCalledWith(["Old Scroll"]);
});

it("sells straight from the review window when nothing rare is ticked", () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  openReview();
  act(() =>
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: SELL_SUBMIT }),
    ),
  );
  expect(sellMany).toHaveBeenCalledWith(["Chakra Pill"]);
});

it.each(["Back", "Close", "Escape"])(
  "returns focus to the sell opener after %s",
  async (action) => {
    renderWorkspace();
    startSelecting();
    act(() => fireEvent.click(card("Chakra Pill")));
    const opener = within(bar()).getByRole("button", { name: SELL_OPENER });
    opener.focus();
    openReview();
    const review = screen.getByRole("dialog");
    act(() => {
      if (action === "Escape") fireEvent.keyDown(review, { key: "Escape" });
      else fireEvent.click(within(review).getByRole("button", { name: action }));
    });
    await waitFor(() => expect(document.activeElement === opener).toBe(true));
  },
);

it("returns focus to Select after a completed sale removes the opener", async () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  openReview();
  act(() =>
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: SELL_SUBMIT }),
    ),
  );
  act(() => finish({ soldUserItemIds: ["Chakra Pill"], refused: [] }));
  await waitFor(() =>
    expect(
      document.activeElement === screen.getByRole("button", { name: "Select" }),
    ).toBe(true),
  );
});

it("returns focus to the Select tool, now Done, after unticking every stack disables the opener", async () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  openReview();
  const review = screen.getByRole("dialog");
  act(() => fireEvent.click(within(review).getByRole("checkbox")));
  act(() => fireEvent.click(within(review).getByRole("button", { name: "Back" })));
  await waitFor(() =>
    expect(
      document.activeElement === screen.getByRole("button", { name: "Done" }),
    ).toBe(true),
  );
});

it.each([false, true])(
  "freezes the selection and controls while selling with rare step %s",
  (rare) => {
    const { rerender } = renderWorkspace();
    startSelecting();
    act(() => fireEvent.click(card("Chakra Pill")));
    if (rare) act(() => fireEvent.click(card("Storm Blade")));
    openReview();
    if (rare) continueToRare();
    const review = screen.getByRole("dialog");
    const submitName = rare ? "Confirm" : "Sell";
    act(() =>
      fireEvent.click(
        within(review).getByRole("button", { name: new RegExp(`^${submitName}`) }),
      ),
    );
    isSelling = true;
    rerender([pill, scroll, token, blade]);
    const summary = review.textContent;
    for (const checkbox of within(review).getAllByRole("checkbox")) {
      expect((checkbox as HTMLButtonElement).disabled).toBe(true);
      act(() => fireEvent.click(checkbox));
      expect(checkbox.getAttribute("aria-checked")).toBe("true");
    }
    for (const name of ["Back", "Close", submitName]) {
      const button = within(review).getByRole("button", {
        name: new RegExp(`^${name}`),
      });
      expect((button as HTMLButtonElement).disabled).toBe(true);
      act(() => fireEvent.click(button));
    }
    act(() => fireEvent.keyDown(review, { key: "Escape" }));
    expect(screen.getByRole("dialog") === review).toBe(true);
    expect(review.textContent).toBe(summary);
    expect(sellMany).toHaveBeenCalledTimes(1);
    isSelling = false;
    rerender([pill, scroll, token, blade]);
    expect(
      (within(review).getByRole("button", { name: "Back" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    const checkbox = within(review).getAllByRole("checkbox")[0]!;
    expect((checkbox as HTMLButtonElement).disabled).toBe(false);
    act(() => fireEvent.click(checkbox));
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
  },
);

it("asks again for rare items, where unticking one keeps it", () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Storm Blade")));
  openReview();
  continueToRare();
  const rare = screen.getByRole("dialog", { name: "These are Rare or better" });
  expect(within(rare).queryByRole("listitem", { name: "Chakra Pill" })).toBeNull();
  const bladeRow = within(rare).getByRole("listitem", { name: "Storm Blade" });
  expect(within(bladeRow).getByText("Storm Blade art")).toBeDefined();
  act(() =>
    fireEvent.click(
      within(bladeRow).getByRole("checkbox", { name: "Keep selling Storm Blade" }),
    ),
  );
  act(() => fireEvent.click(within(rare).getByRole("button", { name: "Confirm" })));
  expect(sellMany).toHaveBeenCalledWith(["Chakra Pill"]);
});

it("confirms exactly the ticked rare and common items", () => {
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Storm Blade")));
  openReview();
  continueToRare();
  act(() =>
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Confirm" }),
    ),
  );
  expect(sellMany.mock.calls[0]?.[0].sort()).toEqual(["Chakra Pill", "Storm Blade"]);
});

it("sells nothing on the second half of a double tap or a held Enter", () => {
  stopClocks();
  renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Storm Blade")));
  const tap = (name: string | RegExp) => act(() => fireEvent.click(inReview(name)));
  const isOnRareStep = () =>
    !!screen.queryByRole("dialog", { name: "These are Rare or better" });
  openReview();
  tap("Continue");
  tap("Confirm");
  expect(isOnRareStep()).toBe(true);
  // A held Enter goes on for as long as it is held; preventing the key prevents its click.
  waitOutSecondPress();
  const repeat = { key: "Enter", repeat: true };
  expect(fireEvent.keyDown(inReview("Confirm"), repeat)).toBe(false);
  // Going back and on again, or closing and opening anew, starts over.
  tap("Back");
  waitOutSecondPress();
  tap("Continue");
  tap("Confirm");
  expect(isOnRareStep()).toBe(true);
  act(() => fireEvent.click(inReview("Close")));
  act(() => fireEvent.click(card("Storm Blade")));
  act(() => fireEvent.click(within(bar()).getByRole("button", { name: SELL_OPENER })));
  tap(SELL_SUBMIT);
  expect(sellMany).not.toHaveBeenCalled();
  waitOutSecondPress();
  expect(fireEvent.keyDown(inReview(SELL_SUBMIT), { key: "Enter" })).toBe(true);
  tap(SELL_SUBMIT);
  expect(sellMany.mock.calls).toEqual([[["Chakra Pill"]]]);
});

it("drops ids that leave the bag from the selection", () => {
  const { rerender } = renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  rerender([scroll, token, blade]);
  expect(bar().textContent).toContain("1 selected");
});

it("keeps refused items selected after a partial result", () => {
  const { rerender } = renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Old Scroll")));
  openReview();
  act(() =>
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: SELL_SUBMIT }),
    ),
  );
  act(() =>
    finish({
      soldUserItemIds: ["Chakra Pill"],
      refused: [{ userItemId: "Old Scroll" }],
    }),
  );
  rerender([scroll, token, blade]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(card("Old Scroll").getAttribute("aria-pressed")).toBe("true");
  expect(bar().textContent).toContain("1 selected");
}, 20_000);

it("lets a ticked stack that can no longer be sold be unticked", () => {
  const { rerender } = renderWorkspace();
  startSelecting();
  act(() => fireEvent.click(card("Old Scroll")));
  rerender([pill, { ...scroll, isInAuction: true }, token, blade]);
  expect((card("Old Scroll") as HTMLButtonElement).disabled).toBe(false);
  // The reason shows on the card, where touch screens have no tooltip.
  expect(card("Old Scroll").textContent).toContain("Is in auction");
  act(() => fireEvent.click(card("Old Scroll")));
  expect(card("Old Scroll").getAttribute("aria-pressed")).toBe("false");
  expect((card("Old Scroll") as HTMLButtonElement).disabled).toBe(true);
});

it("never ticks more than one request takes, and says so", () => {
  renderWorkspace(
    Array.from({ length: MAX_BULK_SELL_ITEMS + 2 }, (_, index) =>
      stack(`Pebble ${index}`, "COMMON"),
    ),
  );
  // Read from the DOM: a role query works out the name of every tile, again and again.
  const tiles = (isTicked: boolean) => [
    ...document.querySelectorAll<HTMLElement>(
      `[data-user-item-id][aria-pressed="${isTicked}"]`,
    ),
  ];
  const click = (element: Element) => act(() => fireEvent.click(element));
  click(document.querySelector("[data-select-tool]")!);
  const panel = document.querySelector('[aria-label="Selected items"]')!;
  const limitNote = `${MAX_BULK_SELL_ITEMS} is the most at a time`;
  click(panel.querySelector('[role="checkbox"][aria-label^="All"]')!);
  expect(tiles(true)).toHaveLength(MAX_BULK_SELL_ITEMS);
  expect(panel.textContent).toContain(`${MAX_BULK_SELL_ITEMS} selected`);
  expect(panel.textContent).toContain(limitNote);
  // A full selection takes no more by hand either, until one is unticked.
  const [unticked] = tiles(false);
  click(unticked!);
  expect(unticked?.getAttribute("aria-pressed")).toBe("false");
  expect(tiles(true)).toHaveLength(MAX_BULK_SELL_ITEMS);
  click(tiles(true)[0]!);
  expect(panel.textContent).not.toContain(limitNote);
  click(unticked!);
  expect(unticked?.getAttribute("aria-pressed")).toBe("true");
  expect(panel.textContent).toContain(`${MAX_BULK_SELL_ITEMS} selected`);
}, 20_000);

/** The bulk sale opener counts its stacks; both say "drop" only when a stack drops. */
const SELL_OPENER = /^(Sell|Drop)( or drop)? \d+/;
const SELL_SUBMIT = /^(Sell|Drop)( or drop)?$/;

it("stars favorites in both steps of the review", () => {
  renderWorkspace([pill, { ...blade, isFavorite: true }]);
  startSelecting();
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => fireEvent.click(card("Storm Blade")));
  openReview();
  const isStarred = (name: string) =>
    !!within(screen.getByRole("listitem", { name })).queryByRole("img", {
      name: "Favorite",
    });
  expect([isStarred("Chakra Pill"), isStarred("Storm Blade")]).toEqual([false, true]);
  continueToRare();
  expect(isStarred("Storm Blade")).toBe(true);
});
