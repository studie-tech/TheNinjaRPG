import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import { COST_EXTRA_ITEM_SLOT, INVENTORY_BASE_SLOTS } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as lastVisit from "@/hooks/useItemsLastVisit";
import * as contentBox from "@/layout/ContentBox";
import * as itemsMenu from "@/layout/items/ItemsMenu";
import * as workspace from "@/layout/items/ItemsWorkspace";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { mockUserContextValue } from "../setup/userContext";

const buyItemSlot = vi.fn();
let rows: UserItemWithRelations[] = [];
let shown: Parameters<typeof workspace.ItemsWorkspace>[0];

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  buyItemSlot.mockClear();
  rows = [];
  mockUserContextValue({
    data: {
      userId: "viewer",
      homeType: "NONE",
      extraItemSlots: 0,
      federalStatus: "NONE",
      status: "AWAKE",
      sector: 1,
      village: { sector: 1, structures: [] },
      reputationPoints: COST_EXTRA_ITEM_SLOT,
    },
    timeDiff: 0,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    item: {
      getUserItemsWithVariants: {
        useQuery: () => ({ data: rows, dataUpdatedAt: 0, isPending: false }),
      },
    },
    blackmarket: {
      buyItemSlot: { useMutation: () => ({ mutate: buyItemSlot, isPending: false }) },
    },
  });
  vi.spyOn(navigation, "useSearchParams").mockImplementation(
    () => new URLSearchParams() as never,
  );
  vi.spyOn(lastVisit, "useItemsLastVisit").mockReturnValue(null);
  vi.spyOn(contentBox, "default").mockImplementation(({ children }) => (
    <main>{children}</main>
  ));
  vi.spyOn(workspace, "ItemsWorkspace").mockImplementation((props) => {
    shown = props;
    return <>{props.renderMenu?.("gear")}</>;
  });
  vi.spyOn(itemsMenu, "ItemsMenu").mockImplementation(({ onBuyItemSlot }) => (
    <button type="button" onClick={onBuyItemSlot}>
      Buy item slot
    </button>
  ));
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("shows item shortcuts in Gear and Home and hides them in Look", async () => {
  const { MyItemsScreen } = await import("@/screens/items/MyItemsScreen");
  const view = render(<MyItemsScreen />);
  const shortcuts = () => screen.queryByRole("button", { name: "Shortcuts and tips" });
  expect(shortcuts()).not.toBeNull();
  view.rerender(shown.renderMenu?.("look"));
  expect(shortcuts()).toBeNull();
  view.rerender(shown.renderMenu?.("home"));
  expect(shortcuts()).not.toBeNull();
});

it("buys an item slot once, and not with the double tap that opened the question", async () => {
  // Loaded here, as its modules read the client when they load.
  const { MyItemsScreen } = await import("@/screens/items/MyItemsScreen");
  stopClocks();
  render(<MyItemsScreen />);
  fireEvent.click(screen.getByRole("button", { name: "Buy item slot" }));
  const purchase = screen.getByRole("button", {
    name: `Purchase for ${COST_EXTRA_ITEM_SLOT} reps`,
  });
  fireEvent.click(purchase);
  expect(fireEvent.keyDown(purchase, { key: "Enter", repeat: true })).toBe(false);
  expect(buyItemSlot).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(purchase);
  fireEvent.click(purchase);
  expect(buyItemSlot).toHaveBeenCalledTimes(1);
});

const stacksOf = (count: number, itemType: string, fields: object = {}) =>
  Array.from({ length: count }, (_, index) => ({
    id: `${itemType}-${index}`,
    itemId: `${itemType}-${index}`,
    quantity: 1,
    level: 1,
    equipped: "NONE",
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: { name: itemType, itemType, isEventItem: false, canStack: false },
    ...fields,
  })) as unknown as UserItemWithRelations[];

it("names the bags over their limit and the stacks that use space unseen", async () => {
  const { MyItemsScreen } = await import("@/screens/items/MyItemsScreen");
  const max = INVENTORY_BASE_SLOTS;
  rows = [
    ...stacksOf(max + 1, "WEAPON"),
    ...stacksOf(1, "ARMOR", { craftingFinishedAt: new Date("2999-01-01T00:00:00Z") }),
  ];
  const view = render(<MyItemsScreen />);
  expect(shown.backpackNote).toBe(
    "Gear bag is 2 over the limit. Until it is back under it, you cannot buy items for it or bring any there from your home. Also using space: 1 being crafted.",
  );
  expect(shown.bagUsage?.over).toBe(true);
  expect(shown.bagItems).toHaveLength(max + 1);
  expect(shown.home?.note).toBeNull();
  rows = stacksOf(1, "WEAPON");
  view.rerender(<MyItemsScreen />);
  expect(shown.backpackNote).toBe("");
});

it("names a full bag in its refusals as its tab does", async () => {
  const { MyItemsScreen } = await import("@/screens/items/MyItemsScreen");
  rows = [
    ...stacksOf(INVENTORY_BASE_SLOTS, "WEAPON"),
    ...stacksOf(1, "ARMOR", { storedAtHome: true }),
  ];
  render(<MyItemsScreen />);
  expect(shown.home?.blockReason("ARMOR-0", false)).toBe(
    "Does not fit: Gear bag is full",
  );
  expect(shown.home?.planMove(["ARMOR-0"], false, 10).staying).toEqual([
    { userItemId: "ARMOR-0", reason: "Gear bag is full" },
  ]);
});

it("says where a stack goes at home and back, and which storage is over its limit", async () => {
  const { MyItemsScreen } = await import("@/screens/items/MyItemsScreen");
  const [ore] = stacksOf(1, "MATERIAL");
  const [blade] = stacksOf(1, "WEAPON");
  rows = [
    ...stacksOf(2, "MATERIAL"),
    ...stacksOf(16, "CONSUMABLE", { storedAtHome: true }),
    ...stacksOf(3, "FURNITURE", { storedAtHome: true }),
  ];
  render(<MyItemsScreen />);
  const to = (userItem: UserItemWithRelations | undefined, toHome: boolean) =>
    shown.home?.destinationOf?.(userItem!, toHome);
  // A tent holds 15 stacks; furniture has a place of its own.
  expect(to(blade, true)).toEqual({ label: "Main storage", used: 16, max: 15 });
  expect(to(ore, true)).toMatchObject({ label: "Materials storage", used: 0 });
  expect(to(ore, false)).toMatchObject({ label: "Materials bag", used: 2 });
  expect(shown.home?.count).toBe(16);
  // The limit comes first, then where the furniture is.
  expect(render(<p>{shown.home?.note}</p>).container.textContent).toBe(
    "Main storage is 1 over the limit. Until it is back under it, you cannot store more there.Your furniture is on the Home page, under Decorate.",
  );
  expect(shown.backpackNote).toBe("");
});
