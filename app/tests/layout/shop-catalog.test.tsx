import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import * as client from "@/app/_trpc/client";
import { EXPRESS_TRIALS_SHURIKEN, TUTORIAL_ITEM_ID } from "@/drizzle/constants";
import * as tutorial from "@/hooks/tutorial";
import * as mediaQuery from "@/hooks/useMediaQuery";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentImage from "@/layout/ContentImage";
import * as Image from "@/layout/Image";
import * as ItemShopFiltering from "@/layout/ItemShopFiltering";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import * as Modal from "@/layout/Modal";
import Shop from "@/layout/Shop";
import { MobileShop } from "@/layout/shop/MobileShop";
import { getSpotlightPanel } from "@/layout/tutorial/Spotlight";
import * as pagination from "@/libs/pagination";
import * as shop from "@/libs/shop";
import * as toast from "@/libs/toast";
import type { UserWithRelations } from "@/server/api/routers/profile";
import * as routing from "@/utils/routing";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { mockUserContextValue } from "../setup/userContext";

// Kept from before the tests replace them.
const { ItemShopFiltering: RealShopFiltering, useShopFiltering: useRealShopFiltering } =
  { ...ItemShopFiltering };
const actualModal = Modal.default;

const noOptions = { useQuery: () => ({ data: undefined }) };

type Purchase = { itemId: string; stack: number; villageId?: string | null };
type PurchaseResult = { success: boolean; message: string };
type PurchaseOptions = {
  onSuccess: (result: PurchaseResult, input: Purchase, revision: unknown) => void;
  onSettled?: () => void;
};

const item = (overrides: Record<string, unknown>) => ({
  id: "x",
  name: "X",
  image: "/x.webp",
  itemType: "WEAPON",
  rarity: "COMMON",
  slot: "HAND",
  effects: [],
  cost: 0,
  repsCost: 0,
  seichiSilverCost: 0,
  canStack: false,
  stackSize: 1,
  expireFromStoreAt: null,
  description: "",
  ...overrides,
});
const catalog = [
  item({ id: "bow", name: "Bow", rarity: "RARE", cost: 300 }),
  item({ id: "axe", name: "Axe", rarity: "LEGENDARY", cost: 9_000 }),
  item({
    id: "pill",
    name: "Pill",
    itemType: "CONSUMABLE",
    slot: "ITEM",
    cost: 20,
    canStack: true,
    stackSize: 50,
    description: "Restores a little chakra.",
  }),
  item({
    id: "coat",
    name: "Coat",
    itemType: "ARMOR",
    slot: "CHEST",
    rarity: "RARE",
    cost: 200,
  }),
];

let pageItems = catalog;
let purchaseOptions: PurchaseOptions;
let purchaseResult: PurchaseResult;
let remaining: number | null = null;
let isAllowanceError = false;
const refetchAllowance = vi.fn();
const invalidateAllowance = vi.fn();
let period = "DAILY";
let hasNextPage = false;
let isFetchNextPageError = false;
let tutorialStep: { id: string; page: string } | null = null;
const fetchNextPage = vi.fn();
const catalogQuery = vi.fn((_input: Record<string, unknown>, _options?: unknown) => ({
  data: { pages: [{ data: pageItems }] },
  isFetching: false,
  hasNextPage,
  isFetchNextPageError,
  fetchNextPage,
}));
const completeTutorialAction = vi.fn(async () => {});
const purchase = vi.fn((input: Purchase) => {
  purchaseOptions.onSuccess(purchaseResult, input, undefined);
  purchaseOptions.onSettled?.();
});

const user = {
  userId: "player",
  level: 50,
  money: 1_000,
  reputationPoints: 0,
  seichiSilver: 0,
  villageId: "village",
  village: { structures: [] },
} as unknown as NonNullable<UserWithRelations>;

const renderShop = (props: Partial<Parameters<typeof Shop>[0]> = {}) =>
  render(<MobileShop userData={user} defaultType="WEAPON" {...props} />);
/** The desktop layout's Card Master cache binding needs a query client. */
const renderResponsiveShop = (props: Partial<Parameters<typeof Shop>[0]> = {}) => {
  const queryClient = new QueryClient();
  return render(<Shop userData={user} defaultType="WEAPON" {...props} />, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
};
const names = (view: ReturnType<typeof render>) =>
  within(view.getByRole("list", { name: "Shop items" }))
    .queryAllByRole("button")
    .map((button) => button.getAttribute("data-item-name"));
const chip = (view: ReturnType<typeof render>, name: RegExp) =>
  view.getByRole("button", { name });

/** Hold the original mutation callbacks while the catalog or layout changes. */
const startBowPurchase = (view: ReturnType<typeof render>, mobile = true) => {
  vi.spyOn(Modal, "default").mockImplementation(actualModal);
  purchase.mockImplementationOnce(() => {});
  fireEvent.click(view.getByRole("button", { name: /Bow/ }));
  const buy = () =>
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
  if (mobile) {
    buy();
    waitOutSecondPress();
  }
  buy();
  const options = purchaseOptions;
  const [input] = purchase.mock.calls[0]!;
  return (result: PurchaseResult) => {
    act(() => options.onSuccess(result, input, undefined));
  };
};

beforeEach(() => {
  installBrowserGlobals();
  vi.clearAllMocks();
  purchaseResult = { success: true, message: "Purchased" };
  remaining = null;
  isAllowanceError = false;
  period = "DAILY";
  hasNextPage = false;
  isFetchNextPageError = false;
  tutorialStep = null;
  pageItems = catalog;
  localStorage.clear();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      item: {
        getUserItems: { invalidate: vi.fn() },
        getPurchaseAllowance: { invalidate: invalidateAllowance },
      },
      home: { getUserHome: { invalidate: vi.fn() } },
    }),
    // The filter popover's option lists.
    bloodline: { getAllNames: noOptions },
    misc: { getAllGameAssetNames: noOptions },
    village: { getAllNames: noOptions },
    data: { getReferralSources: noOptions, getVisitorUtmSources: noOptions },
    kessen: {
      getHub: {
        useQuery: () => ({ data: undefined }),
        _def: () => ({ path: ["kessen", "getHub"] }),
      },
    },
    item: {
      get: {
        useQuery: () => ({
          data: tutorialStep
            ? item({
                id: TUTORIAL_ITEM_ID,
                name: "Shuriken",
                cost: 45,
                canStack: true,
                stackSize: 50,
                range: 4,
                destroyOnUse: true,
              })
            : undefined,
        }),
      },
      getAll: { useInfiniteQuery: catalogQuery },
      getBloodlineRollOdds: { useQuery: () => ({}) },
      getPurchaseAllowance: {
        useQuery: () => ({
          data: {
            remaining,
            period,
            purchased: 0,
            limit: remaining === null ? null : 1,
          },
          isError: isAllowanceError,
          refetch: refetchAllowance,
        }),
      },
      getPurchaseAllowances: { useQuery: () => ({ data: undefined }) },
      buy: {
        useMutation: (options: PurchaseOptions) => {
          purchaseOptions = options;
          return { mutate: purchase, isPending: false };
        },
      },
    },
  });
  mockUserContextValue({
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(),
  } as never);
  vi.spyOn(routing, "useAwake").mockReturnValue(true);
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/itemshop");
  vi.spyOn(tutorial, "useTutorialStep").mockImplementation(
    () => ({ currentStep: tutorialStep, completeTutorialAction }) as never,
  );
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(ContentImage, "default").mockImplementation(() => null);
  vi.spyOn(Image, "default").mockImplementation(() => null);
  vi.spyOn(ItemWithEffects, "default").mockImplementation(() => null);
  vi.spyOn(Modal, "default").mockImplementation(
    ({
      children,
      isOpen,
      setIsOpen,
      onClose,
      onAccept,
      proceedDisabled,
      proceed_label,
      id,
    }) =>
      isOpen ? (
        <div role="dialog">
          {children}
          <button
            type="button"
            onClick={() => {
              onClose?.();
              setIsOpen(false);
            }}
          >
            Close
          </button>
          <button
            type="button"
            id={id ? `${id}-proceed` : undefined}
            disabled={proceedDisabled}
            onClick={(event) => onAccept?.(event as never)}
          >
            {proceed_label}
          </button>
        </div>
      ) : null,
  );
  vi.spyOn(ItemShopFiltering, "ItemShopFiltering").mockImplementation(() => null);
  vi.spyOn(ItemShopFiltering, "useShopFiltering").mockImplementation((defaultType) => {
    const [name, setName] = useState("");
    return { name, setName, itemType: defaultType } as never;
  });
  vi.spyOn(ItemShopFiltering, "getShopFilter").mockImplementation((state) => ({
    name: state.name,
    itemType: "WEAPON",
  }));
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("shop catalog", () => {
  it("filters names locally without changing the catalog query", () => {
    const view = renderShop();
    fireEvent.change(view.getByRole("searchbox"), { target: { value: "bow" } });
    expect(names(view)).toEqual(["Bow"]);
    expect(
      catalogQuery.mock.calls.every(
        ([input]) =>
          !("name" in (input as object)) && !("itemType" in (input as object)),
      ),
    ).toBe(true);
    expect(chip(view, /^All 4$/)).toBeTruthy();
  });

  it("distinguishes an empty shop from a filter that matched nothing", () => {
    pageItems = [];
    const view = renderShop();
    expect(view.getByText("Nothing for sale here right now.")).toBeTruthy();
    vi.spyOn(ItemShopFiltering, "getShopFilter").mockReturnValue({
      itemRarity: "RARE",
    });
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(view.getByText(/No items match.*filters/)).toBeTruthy();
  });

  it("labels an exhausted purchase allowance", () => {
    remaining = 0;
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    const buy = view.getByRole("button", {
      name: "Limit reached",
    }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
    // The player chose no quantity, so none is reported as wrong.
    expect(within(view.getByRole("region", { name: "Bow" })).queryByRole("alert")).toBe(
      null,
    );
  });

  it("says why a reviewed purchase stops when the allowance runs out", () => {
    remaining = 1;
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    remaining = 0;
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    const dialog = view.getByRole("dialog", { name: "" });
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "You have reached the purchase limit.",
    );
  });

  it("explains a removed item in the confirmation and the purchase sheet", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    vi.spyOn(client.api.item.getPurchaseAllowance, "useQuery").mockReturnValue({
      data: null,
    } as never);
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    const dialog = within(view.getByRole("dialog", { name: "" }));
    const message = "This item is no longer available.";
    expect(dialog.getByRole("alert").textContent).toBe(message);
    fireEvent.click(dialog.getByRole("button", { name: "Close" }));
    expect(view.getByRole("alert").textContent).toBe(message);
  });

  it("lets the player retry a failed limit check inside the confirmation", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    isAllowanceError = true;
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    const dialog = within(view.getByRole("dialog", { name: "" }));
    expect(dialog.getByRole("alert").textContent).toContain(
      "Could not load purchase limits.",
    );
    const buy = dialog.getByRole("button", {
      name: "Buy for 300 ryo",
    }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
    fireEvent.click(dialog.getByRole("button", { name: "Retry" }));
    expect(refetchAllowance).toHaveBeenCalledTimes(1);
    isAllowanceError = false;
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(buy.disabled).toBe(false);
  });

  it("lets the player retry unavailable bloodline odds inside the confirmation", () => {
    pageItems = [
      item({ name: "Roll", cost: 300, effects: [{ type: "rollbloodline" }] }),
    ];
    const outcomes = [{ id: "a", name: "Storm", chance: 100 }];
    const roll = { rank: "A", successChance: 100, outcomes };
    const odds = { data: [roll], isError: false, refetch: vi.fn() };
    vi.spyOn(client.api.item.getBloodlineRollOdds, "useQuery").mockImplementation(
      () => odds as never,
    );
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Roll/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    const dialog = within(view.getByRole("dialog", { name: "" }));
    const buy = dialog.getByRole<HTMLButtonElement>("button", {
      name: "Buy for 300 ryo",
    });
    expect(dialog.queryByText("Storm")).toBeNull();
    odds.isError = true;
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(buy.disabled).toBe(true);
    expect(dialog.getByRole("alert").textContent).toContain(
      "Could not load bloodline odds.",
    );
    fireEvent.click(dialog.getByRole("button", { name: "Retry" }));
    expect(odds.refetch).toHaveBeenCalledTimes(1);
    odds.isError = false;
    roll.outcomes = [];
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(buy.disabled).toBe(true);
    expect(dialog.getByRole("alert").textContent).toContain(
      "No bloodlines are currently available",
    );
    roll.outcomes = outcomes;
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(dialog.queryByRole("alert")).toBeNull();
    expect(buy.disabled).toBe(false);
  });

  it("shows a shortfall if the balance drops during confirmation", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    view.rerender(
      <MobileShop userData={{ ...user, money: 250 }} defaultType="WEAPON" />,
    );
    const dialog = within(view.getByRole("dialog", { name: "" }));
    expect(dialog.getByRole("alert").textContent).toBe("Need 50 ryo more");
    expect(dialog.queryByText(/You will have/)).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "Buy for 300 ryo" }));
    expect(purchase).not.toHaveBeenCalled();
  });

  it("leaves the header to the shop's own controls and filters from the toolbar", () => {
    vi.spyOn(ItemShopFiltering, "ItemShopFiltering").mockImplementation(
      ({ iconOnly, filterTriggerId }) => (
        <button type="button" id={filterTriggerId} data-icon-only={iconOnly}>
          Filters
        </button>
      ),
    );
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ children, topRightContent }) => (
        <div>
          <header>{topRightContent}</header>
          {children}
        </div>
      ),
    );
    const view = renderShop({
      catalog: { headerExtra: <span>Currency tabs</span>, filterTriggerId: "rep" },
    });
    expect(view.baseElement.querySelector("header")?.textContent).toBe("Currency tabs");
    const filter = view.getByRole("button", { name: "Filters" });
    expect(filter.id).toBe("rep");
    expect(filter.getAttribute("data-icon-only")).toBe("true");
  });

  it("gives touch players full-size controls in the toolbar and the item sheet", () => {
    vi.spyOn(ItemShopFiltering, "useShopFiltering").mockImplementation(
      useRealShopFiltering,
    );
    vi.spyOn(ItemShopFiltering, "ItemShopFiltering").mockImplementation(
      RealShopFiltering,
    );
    const view = renderShop();
    const filter = view.getByRole("button", { name: "Filter" });
    expect(filter.className).toContain("pointer-coarse:h-[44px]");
    expect(filter.className).toContain("pointer-coarse:w-[44px]");
    for (const control of [
      view.getByRole("searchbox").closest("label"),
      view.getByRole("combobox"),
      chip(view, /^All 4$/),
      chip(view, /^Affordable/),
    ])
      expect(control?.className).toContain("pointer-coarse:h-[44px]");

    fireEvent.click(chip(view, /^All 4$/));
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const inspector = within(view.getByRole("region", { name: "Pill" }));
    for (const control of [
      inspector.getByRole("button", { name: "Close item" }),
      inspector.getByRole("button", { name: "One less" }),
      inspector.getByRole("spinbutton"),
      inspector.getByRole("button", { name: "One more" }),
      inspector.getByRole("button", { name: /^Buy for/ }),
    ])
      expect(control.className).toContain("pointer-coarse:h-[44px]");
  });

  it("says when a limited-time item leaves the shop", () => {
    pageItems = [
      item({ id: "fan", name: "Fan", expireFromStoreAt: "2999-12-31" }),
      item({ id: "bow", name: "Bow" }),
    ];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Fan/ }));
    expect(view.getByRole("region", { name: "Fan" }).textContent).toContain(
      "Leaves the shop on 2999-12-31 (UTC)",
    );
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("region", { name: "Bow" }).textContent).not.toContain(
      "Leaves the shop",
    );
  });

  it("links an item's details to its statistics and editor", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    const details = (
      ItemWithEffects.default as unknown as {
        mock: { calls: [{ showStatistic?: string; showEdit?: string }][] };
      }
    ).mock.calls.at(-1)?.[0];
    expect(details?.showStatistic).toBe("item");
    expect(details?.showEdit).toBe("item");
  });

  it("counts every item and each type in stock, and opens on the shop's own type", () => {
    const view = renderShop();
    expect(chip(view, /^All 4$/)).toBeTruthy();
    expect(chip(view, /^Weapons 2$/).getAttribute("aria-pressed")).toBe("true");
    expect(chip(view, /^Consumables 1$/)).toBeTruthy();
    expect(chip(view, /^Armor 1$/)).toBeTruthy();
    expect(names(view)).toEqual(["Axe", "Bow"]);
    fireEvent.click(chip(view, /^All 4$/));
    expect(names(view)).toEqual(["Axe", "Coat", "Bow", "Pill"]);
  });

  it("sorts by price, name or type, and remembers the choice", () => {
    const view = renderShop({ defaultType: "OTHER" });
    fireEvent.change(view.getByRole("combobox"), { target: { value: "price" } });
    expect(names(view)).toEqual(["Pill", "Coat", "Bow", "Axe"]);
    fireEvent.change(view.getByRole("combobox"), { target: { value: "name" } });
    expect(names(view)).toEqual(["Axe", "Bow", "Coat", "Pill"]);
    cleanup();
    expect(names(renderShop({ defaultType: "OTHER" }))).toEqual([
      "Axe",
      "Bow",
      "Coat",
      "Pill",
    ]);
  });

  it("shows only what the player can pay for under Affordable", () => {
    const view = renderShop();
    fireEvent.click(chip(view, /^Affordable 3$/));
    expect(names(view)).toEqual(["Coat", "Bow", "Pill"]);
  });

  it("says what is missing and does not offer to buy it", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Axe/ }));
    const buy = view.getByRole("button", {
      name: "Need 8,000 ryo more",
    }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
  });

  it("requires a nonnegative ryo balance even for a reputation-only item", () => {
    pageItems = [item({ id: "bow", name: "Bow", repsCost: 5 })];
    const view = renderShop({
      userData: { ...user, money: -50, reputationPoints: 5 },
      minRepsCost: 1,
    });
    expect(chip(view, /^Affordable 0$/)).toBeTruthy();
    const card = view.getByRole("button", { name: /Bow/ });
    expect(card.textContent).toContain("Need 50 ryo more");
    fireEvent.click(card);
    const buy = view.getByRole("button", {
      name: "Need 50 ryo more",
    }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
  });

  it("asks for confirmation, then buys and closes the item", async () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    const dialog = view.getByRole("dialog", { name: "" });
    expect(dialog.textContent).toContain("You will have 700 ryo left");
    await act(async () =>
      fireEvent.click(within(dialog).getByRole("button", { name: "Buy for 300 ryo" })),
    );
    expect(purchase).toHaveBeenCalledWith({
      itemId: "bow",
      stack: 1,
      villageId: "village",
    });
    expect(invalidateAllowance).not.toHaveBeenCalled();
    expect(view.queryByRole("region", { name: "Bow" })).toBeNull();
  });

  it("keeps the sheet closed when a filtered-out item returns to the catalog", () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("dialog", { name: "Bow" })).toBeTruthy();
    pageItems = catalog.filter((row) => row.id !== "bow");
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(view.queryByRole("dialog")).toBeNull();
    pageItems = catalog;
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it("keeps a new selection when a purchase from the previous catalog succeeds", async () => {
    remaining = 1;
    const view = renderShop();
    const finish = startBowPurchase(view);
    pageItems = catalog.filter((row) => row.id !== "bow");
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    await act(flushRadixFocus);
    fireEvent.click(view.getByRole("button", { name: /Axe/ }));
    finish(purchaseResult);
    expect(invalidateAllowance).toHaveBeenCalledWith({ id: "bow" });
    expect(view.getByRole("region", { name: "Axe" })).toBeTruthy();
  });

  it.each(["mobile", "desktop"])(
    "toasts a refusal after leaving the %s layout",
    (layout) => {
      const mobile = layout === "mobile";
      vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
      const isMobile = vi.spyOn(mediaQuery, "useMediaQuery").mockReturnValue(mobile);
      const view = renderResponsiveShop();
      const finish = startBowPurchase(view, mobile);
      // Transport failures must still reach the provider after the layout unmounts.
      expect(purchaseOptions).not.toHaveProperty("onError");
      isMobile.mockReturnValue(!mobile);
      view.rerender(<Shop userData={user} defaultType="WEAPON" />);
      const refusal = { success: false, message: "Inventory is full" };
      finish(refusal);
      expect(toast.showMutationToast).toHaveBeenCalledWith(refusal, {
        hideError: false,
      });
    },
  );

  it("keeps the dialog open with the server's message when a purchase is refused", async () => {
    purchaseResult = { success: false, message: "Inventory is full" };
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("dialog", { name: "" })).getByRole("button", {
          name: "Buy for 300 ryo",
        }),
      ),
    );
    expect(
      within(view.getByRole("dialog", { name: "" })).getByRole("alert").textContent,
    ).toBe("Inventory is full");
    expect(refetchAllowance).toHaveBeenCalledTimes(1);
    // The message stays beside the controls, so no toast repeats it.
    expect(toast.showMutationToast).toHaveBeenCalledWith(purchaseResult, {
      hideError: true,
    });
  });

  it("buys several of a stackable item at once", async () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 60 ryo" }));
    await act(async () =>
      fireEvent.click(
        within(view.getByRole("dialog", { name: "" })).getByRole("button", {
          name: "Buy for 60 ryo",
        }),
      ),
    );
    expect(purchase).toHaveBeenCalledWith({
      itemId: "pill",
      stack: 3,
      villageId: "village",
    });
  });

  it("keeps the reviewed quantity and blocks buying when the allowance drops", () => {
    remaining = 3;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 60 ryo" }));

    remaining = 1;
    view.rerender(<MobileShop userData={user} defaultType="CONSUMABLE" />);
    const dialog = view.getByRole("dialog", { name: "" });
    expect(dialog.textContent).toContain("3× Pill");
    expect(within(dialog).getByRole("alert").textContent).toBe(
      "Quantity exceeds the current limit of 1.",
    );
    const confirm = within(dialog).getByRole("button", {
      name: "Buy for 60 ryo",
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(purchase).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    const inspector = view.getByRole("region", { name: "Pill" });
    expect(within(inspector).getByRole("alert").textContent).toBe(
      "Quantity exceeds the current limit of 1.",
    );
    expect(
      (view.getByRole("spinbutton", { name: "How many to buy" }) as HTMLInputElement)
        .value,
    ).toBe("3");
    fireEvent.click(view.getByRole("button", { name: "One less" }));
    fireEvent.click(view.getByRole("button", { name: "One less" }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 20 ryo" }));
    fireEvent.click(
      within(view.getByRole("dialog", { name: "" })).getByRole("button", {
        name: "Buy for 20 ryo",
      }),
    );
    expect(purchase).toHaveBeenCalledWith({
      itemId: "pill",
      stack: 1,
      villageId: "village",
    });
  });

  it("rechecks a typed quantity when the purchase allowance resets", () => {
    remaining = 1;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const quantity = view.getByRole("spinbutton", {
      name: "How many to buy",
    }) as HTMLInputElement;
    fireEvent.input(quantity, { target: { value: "2" } });
    const buy = view.getByRole("button", { name: /^Buy for/ }) as HTMLButtonElement;
    expect(buy.disabled).toBe(true);
    expect(view.getByRole("alert").textContent).toBe(
      "Quantity exceeds the current limit of 1.",
    );

    remaining = 3;
    view.rerender(<MobileShop userData={user} defaultType="CONSUMABLE" />);
    expect(quantity.value).toBe("2");
    expect(view.queryByRole("alert")).toBeNull();
    expect(buy.disabled).toBe(false);
    expect(buy.textContent).toBe("Buy for 40 ryo");
    fireEvent.click(buy);
    const dialog = view.getByRole("dialog", { name: "" });
    expect(dialog.textContent).toContain("2× Pill");
    fireEvent.click(within(dialog).getByRole("button", { name: "Buy for 40 ryo" }));
    expect(purchase).toHaveBeenCalledWith({
      itemId: "pill",
      stack: 2,
      villageId: "village",
    });
  });

  it("keeps a blank quantity repairable when the allowance drops to one", () => {
    remaining = 2;
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.input(view.getByRole("spinbutton", { name: "How many to buy" }), {
      target: { value: "" },
    });

    remaining = 1;
    view.rerender(<MobileShop userData={user} defaultType="CONSUMABLE" />);
    const quantity = view.getByRole("spinbutton", {
      name: "How many to buy",
    }) as HTMLInputElement;
    const buy = view.getByRole("button", { name: "Buy" }) as HTMLButtonElement;
    expect(quantity.value).toBe("");
    expect(view.getByRole("alert").textContent).toBe("Enter 1 to buy this item.");
    expect(buy.disabled).toBe(true);
    expect(
      (view.getByRole("button", { name: "One more" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.input(quantity, { target: { value: "1" } });
    expect(quantity.value).toBe("1");
    expect(buy.disabled).toBe(false);
    fireEvent.click(buy);
    expect(view.getByRole("dialog", { name: "" }).textContent).toContain(
      "Buy Pill for 20 ryo?",
    );
  });

  it("clears a refused purchase when closing before reviewing a new quantity", () => {
    purchaseResult = { success: false, message: "Inventory is full" };
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 20 ryo" }));
    const dialog = view.getByRole("dialog", { name: "" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Buy for 20 ryo" }));
    expect(within(dialog).getByRole("alert").textContent).toBe("Inventory is full");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(view.queryByText("Inventory is full")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "One more" }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 40 ryo" }));
    const reopened = view.getByRole("dialog", { name: "" });
    expect(reopened.textContent).toContain("2× Pill");
    expect(within(reopened).queryByRole("alert")).toBeNull();
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("loads the rest of the catalog so the chips cover every item", () => {
    hasNextPage = true;
    renderShop();
    expect(fetchNextPage).toHaveBeenCalled();
  });

  it("stops loading after a failed page and offers to try again", () => {
    hasNextPage = true;
    isFetchNextPageError = true;
    const view = renderShop();
    expect(fetchNextPage).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("shows the picked item's full details straight away", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const inspector = view.getByRole("region", { name: "Pill" });
    expect(within(inspector).getByRole("region", { name: "Details" })).toBeDefined();
    expect(within(inspector).queryByText("All details")).toBeNull();
    expect(within(inspector).getByText("Restores a little chakra.")).toBeDefined();
    expect(inspector.textContent).toContain("fits Pouch");
    // The header already shows the description, so the details start with the stats.
    const details = (
      ItemWithEffects.default as unknown as {
        mock: { calls: [{ item: { description: string } }][] };
      }
    ).mock.calls.at(-1)?.[0];
    expect(details?.item.description).toBe("");
  });

  it("keeps every paragraph of a long description readable in the inspector", () => {
    pageItems = [
      item({
        id: "manual",
        name: "Manual",
        description:
          "<p>First instruction.</p><p>Second instruction.</p><p>Third instruction.</p><p>Final instruction.</p>",
      }),
    ];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Manual/ }));
    const description = view
      .getByRole("region", { name: "Manual" })
      .querySelector("[data-reading-text]");
    expect(description?.querySelectorAll("p")).toHaveLength(4);
    expect(description?.className).not.toContain("line-clamp");
  });

  it("restores focus to the last selected card when the sheet finishes closing", async () => {
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    await act(flushRadixFocus);
    const card = view.getByRole("button", { name: /Axe/ });
    fireEvent.click(card);
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    await act(flushRadixFocus);
    expect(document.activeElement).toBe(card);
  });

  it("returns focus to the catalog when a purchase removes the card from Affordable", async () => {
    const view = renderShop({ userData: { ...user, money: 300 } });
    fireEvent.click(chip(view, /^Affordable/));
    const finish = startBowPurchase(view);
    view.rerender(<MobileShop userData={{ ...user, money: 0 }} defaultType="WEAPON" />);
    finish(purchaseResult);
    await act(flushRadixFocus);
    expect(document.activeElement).toBe(view.getByRole("list", { name: "Shop items" }));
  });

  it("keeps invalid drafts editable and replaces the total with the allowed range", () => {
    const view = renderShop({ defaultType: "CONSUMABLE" });
    fireEvent.click(view.getByRole("button", { name: /Pill/ }));
    const quantity = view.getByRole("spinbutton", {
      name: "How many to buy",
    }) as HTMLInputElement;
    const inspector = view.getByRole("region", { name: "Pill" });
    const less = view.getByRole("button", { name: "One less" }) as HTMLButtonElement;
    const more = view.getByRole("button", { name: "One more" }) as HTMLButtonElement;
    for (const value of ["51", "1.5", ""]) {
      fireEvent.input(quantity, { target: { value } });
      expect(quantity.value).toBe(value);
      expect(less.disabled).toBe(true);
      expect(more.disabled).toBe(true);
      expect(view.getByRole("alert").textContent).toBe(
        "Enter a whole number from 1 to 50.",
      );
      expect(inspector.textContent).not.toContain("NaN");
      expect(inspector.textContent).not.toContain("20 ryo");
      expect(
        (view.getByRole("button", { name: "Buy" }) as HTMLButtonElement).disabled,
      ).toBe(true);
    }
    fireEvent.input(quantity, { target: { value: "3" } });
    expect(less.disabled).toBe(false);
    expect(more.disabled).toBe(false);
    fireEvent.click(more);
    expect(quantity.value).toBe("4");
    expect(inspector.textContent).toContain("Buy for 80 ryo");
  });

  it("keeps the Shuriken lesson off other items' purchase controls", () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.baseElement.querySelector("#tutorial-itemshop-buy")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    expect(view.getByRole("dialog", { name: "" }).textContent).toContain("Buy Bow");
    expect(
      view.baseElement.querySelector("#tutorial-itemshop-confirmPurchase-proceed"),
    ).toBeNull();
    expect(
      view.baseElement.querySelector("#tutorial-itemshop-item")?.textContent,
    ).toContain("Shuriken");
  });

  it("leads with the tutorial's item and completes the step once it is bought", async () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    const view = renderShop();
    expect(names(view)[0]).toBe("Shuriken");
    expect(
      view.baseElement.querySelector("#tutorial-itemshop-item")?.textContent,
    ).toContain("Shuriken");
    fireEvent.click(view.getByRole("button", { name: /Shuriken/ }));
    fireEvent.click(
      view.baseElement.querySelector("#tutorial-itemshop-buy") as HTMLElement,
    );
    await act(async () =>
      fireEvent.click(
        view.baseElement.querySelector(
          "#tutorial-itemshop-confirmPurchase-proceed",
        ) as HTMLElement,
      ),
    );
    expect(completeTutorialAction).toHaveBeenCalledWith("buyItem");
  });

  it("leads the starter purchase with its summary and quantity, hosted off its route", async () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
    const onBack = vi.fn();
    const view = renderShop({ tutorialPage: "/itemshop", onBack });
    expect(routing.useAwake).toHaveBeenCalledWith(user, { onUnavailable: onBack });
    expect(
      (ContentBox.default as unknown as { mock: { calls: [{ onBack?: unknown }][] } })
        .mock.calls[0]?.[0].onBack,
    ).toBe(onBack);
    expect(view.baseElement.querySelector("#tutorial-itemshop")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: /Shuriken/ }));
    const inspector = view.getByRole("region", { name: "Shuriken" });
    expect(within(inspector).getByText("45 ryo each")).toBeTruthy();
    expect(within(inspector).getByText("Range: 4 tiles.")).toBeTruthy();
    expect(
      within(inspector).getByText("One is used up each time you throw it."),
    ).toBeTruthy();
    expect(
      within(inspector).getByText("Advanced item details").closest("details")?.open,
    ).toBe(false);
    fireEvent.click(
      view.baseElement.querySelector("#tutorial-itemshop-buy") as HTMLElement,
    );
    await act(async () =>
      fireEvent.click(
        view.baseElement.querySelector(
          "#tutorial-itemshop-confirmPurchase-proceed",
        ) as HTMLElement,
      ),
    );
    expect(purchase).toHaveBeenCalledWith({
      itemId: TUTORIAL_ITEM_ID,
      stack: EXPRESS_TRIALS_SHURIKEN,
      villageId: "village",
    });
    expect(completeTutorialAction).toHaveBeenCalledWith("buyItem");
  });

  it("keeps the price, balance and quantity lit around the tutorial's Buy", () => {
    tutorialStep = { id: "tools-buy-shuriken", page: "/itemshop" };
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Shuriken/ }));
    const buy = view.baseElement.querySelector("#tutorial-itemshop-buy") as HTMLElement;
    const inspector = view.getByRole("region", { name: "Shuriken" });
    const place = (element: Element, height: number) => {
      element.getBoundingClientRect = () =>
        new DOMRect(16, 100, window.innerWidth - 32, height);
    };
    const purchaseArea = buy.closest("[data-spotlight-panel]") as HTMLElement;
    expect(within(purchaseArea).getByText("45 ryo each")).toBeTruthy();
    expect(within(purchaseArea).getByText(/^You have .* ryo\.$/)).toBeTruthy();
    expect(within(purchaseArea).getByLabelText("How many to buy")).toBeTruthy();
    place(purchaseArea, window.innerHeight * 0.4);
    // The whole item is lit while it leaves enough of the screen dimmed.
    place(inspector, window.innerHeight * 0.5);
    expect(getSpotlightPanel(buy)?.height).toBe(window.innerHeight * 0.5 + 12);
    // On a small phone, or with the details unfolded, what the purchase needs stays lit.
    place(inspector, window.innerHeight * 1.5);
    expect(getSpotlightPanel(buy)?.height).toBe(window.innerHeight * 0.4 + 12);
  });

  it("sorts the Black Market by price in the currency it sells for", () => {
    pageItems = [
      item({ id: "a", name: "A", cost: 100, repsCost: 50 }),
      item({ id: "b", name: "B", cost: 10, repsCost: 90 }),
      item({ id: "c", name: "C", cost: 50, repsCost: 10 }),
    ];
    const view = renderShop({ minRepsCost: 1 });
    fireEvent.change(view.getByRole("combobox"), { target: { value: "price" } });
    expect(names(view)).toEqual(["C", "A", "B"]);
  });

  it("shows the ryo discount the price actually gets", () => {
    vi.spyOn(shop, "getShopDiscounts").mockReturnValue([
      { label: "village structures", value: 60 },
      { label: "ANBU membership", value: 50 },
    ]);
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    const inspector = view.getByRole("region", { name: "Bow" });
    expect(inspector.textContent).toContain("Ryo discount −95%");
    expect(inspector.textContent).toContain("Buy for 15 ryo");
  });

  it("ignores a double tap or held Enter, then sends one confirmed purchase", () => {
    vi.spyOn(Modal, "default").mockImplementation(actualModal);
    stopClocks();
    purchase.mockImplementationOnce(() => {});
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    fireEvent.click(view.getByRole("button", { name: "Buy for 300 ryo" }));
    const confirm = view.getByRole("button", {
      name: "Buy for 300 ryo",
    });
    fireEvent.click(confirm);
    expect(purchase).not.toHaveBeenCalled();
    waitOutSecondPress();
    expect(fireEvent.keyDown(confirm, { key: "Enter", repeat: true })).toBe(false);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(purchase).toHaveBeenCalledTimes(1);
  });

  it("keeps the mobile purchase sheet accessible when the player wakes up", () => {
    const awake = vi.spyOn(routing, "useAwake").mockReturnValue(false);
    const view = renderShop();
    awake.mockReturnValue(true);
    view.rerender(<MobileShop userData={user} defaultType="WEAPON" />);
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("dialog", { name: "Bow" })).toBeTruthy();
  });

  it("uses the mobile catalog only below the phone breakpoint", () => {
    const isMobile = vi.spyOn(mediaQuery, "useMediaQuery").mockReturnValue(true);
    const view = renderResponsiveShop();
    expect(isMobile).toHaveBeenCalledWith("(max-width: 599px)");
    expect(view.getByRole("list", { name: "Shop items" })).toBeTruthy();
    vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
    isMobile.mockReturnValue(false);
    view.rerender(<Shop userData={user} defaultType="WEAPON" />);
    expect(view.queryByRole("list", { name: "Shop items" })).toBeNull();
  });

  it("keeps the Card Master stall in its own layout on phones", () => {
    vi.spyOn(mediaQuery, "useMediaQuery").mockReturnValue(true);
    vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
    const view = renderResponsiveShop({
      cardStall: true,
      title: "Card Master",
      defaultType: "CONSUMABLE",
      restrictTypes: ["CONSUMABLE", "CARD"],
    });
    expect(view.getByRole("region", { name: "Card Master" })).toBeTruthy();
    expect(view.getByRole("tab", { name: "Packs" })).toBeTruthy();
    expect(view.queryByRole("list", { name: "Shop items" })).toBeNull();
    expect(catalogQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ kessenGoods: "only" }),
      expect.anything(),
    );
  });

  it("leaves Kessen cards and packs to the Card Master stall", () => {
    renderShop();
    expect(catalogQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ onlyInShop: true, kessenGoods: "exclude" }),
      expect.anything(),
    );
  });

  it("offers to try on gear from its details", () => {
    vi.spyOn(ItemWithEffects, "default").mockImplementation(({ notice }) => (
      <>{notice}</>
    ));
    pageItems = [item({ id: "sword", name: "Sword", characterProfile: "katana" })];
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Sword/ }));
    expect(view.getByRole("button", { name: "Try on Sword" })).toBeTruthy();
  });

  it("shows how to earn silver in the catalog and with an item the player is short for", () => {
    pageItems = [
      item({ id: "cheap", name: "Charm", seichiSilverCost: 5 }),
      item({ id: "dear", name: "Relic", seichiSilverCost: 50 }),
    ];
    const view = renderShop({
      userData: { ...user, seichiSilver: 10 },
      minSeichiSilverCost: 1,
      catalog: { silverLabel: "silver", silverRoutes: <p>How to earn silver</p> },
    });
    expect(view.getAllByText("How to earn silver")).toHaveLength(1);
    fireEvent.click(view.getByRole("button", { name: /Relic/ }));
    expect(
      within(view.getByRole("region", { name: "Relic" })).getByText(
        "How to earn silver",
      ),
    ).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Close item" }));
    fireEvent.click(view.getByRole("button", { name: /Charm/ }));
    expect(
      within(view.getByRole("region", { name: "Charm" })).queryByText(
        "How to earn silver",
      ),
    ).toBeNull();
  });

  it("names the month for a monthly purchase limit", () => {
    remaining = 1;
    period = "MONTHLY";
    const view = renderShop();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("region", { name: "Bow" }).textContent).toContain(
      "this month · resets on the 1st (UTC)",
    );
  });

  it("opens the item in a bottom sheet", () => {
    const view = renderShop();
    expect(view.queryByRole("complementary", { name: "Item" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /Bow/ }));
    expect(view.getByRole("dialog", { name: "Bow" })).toBeTruthy();
  });
});
