import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import Occupations from "@/app/[shell]/occupation/page";
import {
  CRAFTING_REQUIRED_EXP,
  CRAFTING_TIMES_MINS,
  OCCUPATION_SWITCH_DELAY_HOURS,
} from "@/drizzle/constants";
import * as AuctionBidCache from "@/hooks/useAuctionBidCacheUpdate";
import * as CombatActions from "@/layout/CombatActions";
import * as Catalog from "@/layout/CraftingCatalog";
import * as serviceLayout from "@/layout/CraftingServices";
import * as ItemDetails from "@/layout/ItemWithEffects";
import * as Modal from "@/layout/Modal";
import * as pagination from "@/libs/pagination";
import { AuctionDetailsDialog } from "@/screens/auctionhouse/ListingDetailsDialog";
import { AuctionOffers } from "@/screens/auctionhouse/Offers";
import { stubCraftingCache } from "../layout/helpers/craftingCatalog";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { mockUserContextValue } from "../setup/userContext";

const procedure = {
  useQuery: () => ({ data: undefined, isPending: false }),
  useInfiniteQuery: () => ({ data: undefined, isPending: false }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
};
/** Router whose procedures are idle unless a test overrides them. */
const router = (overrides: object = {}) =>
  new Proxy(overrides, {
    get: (target, name) =>
      (target as Record<string | symbol, unknown>)[name] ?? procedure,
  });

const imbuedRow = {
  id: "sword-row",
  itemId: "sword",
  quantity: 1,
  durability: 10,
  level: 3,
  experience: 40,
  equipped: "NONE",
  isInAuction: false,
  item: {
    id: "sword",
    name: "Sword",
    image: "/sword.webp",
    itemType: "WEAPON",
    rarity: "COMMON",
    maxDurability: 100,
  },
  imbuements: [
    {
      id: "done",
      craftingFinishedAt: new Date(Date.now() - 60_000),
      item: { name: "Finished Crystal" },
    },
    {
      id: "busy",
      craftingFinishedAt: new Date(Date.now() + 60_000),
      item: { name: "Unfinished Crystal" },
    },
  ],
};

/** Install the tRPC stub with the auction procedures a surface reads. */
const stubApi = (
  auction: object = {},
  rows: object[] = [imbuedRow],
  occupation: object = {},
  item: object = {},
) =>
  Object.assign(vi.spyOn(client, "api" as never), {
    item: router({
      getUserItems: { useQuery: () => ({ data: rows, isPending: false }) },
      ...item,
    }),
    auction: router(auction),
    occupation: router(occupation),
    kessen: router(),
    profile: router(),
    useUtils: () => router(),
  });

const stubCraftingUser = (data: object = {}, timeDiff = 0) =>
  mockUserContextValue({
    data: {
      userId: "viewer",
      occupation: "CRAFTING",
      level: 1,
      bank: 0,
      reputationPoints: 0,
      money: 0,
      role: "USER",
      ...data,
    },
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(),
    timeDiff,
  } as never);

beforeEach(() => {
  // Keep relative fixture timestamps fresh after shared SQL setup.
  const now = Date.now();
  for (const imbuement of imbuedRow.imbuements) {
    imbuement.craftingFinishedAt = new Date(
      now + (imbuement.id === "done" ? -60_000 : 60_000),
    );
  }
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  stubCraftingCache();
  vi.spyOn(AuctionBidCache, "useAuctionBidCacheUpdate").mockReturnValue({
    prepareBidUpdate: vi.fn(),
    updateBid: vi.fn(async () => {}),
  } as never);
  stubCraftingUser();
  vi.spyOn(ItemDetails, "default").mockImplementation((({
    item,
  }: {
    item: { imbuements?: { name: string }[] };
  }) => (
    <p data-testid="imbuements">{item.imbuements?.map((entry) => entry.name).join()}</p>
  )) as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const renderCrafting = () =>
  render(
    <AppRouterContext.Provider value={{} as never}>
      <Occupations />
    </AppRouterContext.Provider>,
  );

const expectOnlyFinishedCrystal = () =>
  expect(screen.getAllByTestId("imbuements")[0]?.textContent).toBe("Finished Crystal");

it("shows only finished imbuements on an auction listing", () => {
  stubApi({
    getAuctionListing: {
      useQuery: () => ({
        isLoading: false,
        data: {
          id: "listing",
          sellerId: "seller",
          status: "ACTIVE",
          listingType: "BUYOUT",
          currencyType: "MONEY",
          currentPrice: 10,
          expiresAt: new Date(Date.now() + 60_000),
          bids: [],
          seller: { userId: "seller", username: "Seller", avatar: "/seller.webp" },
          item: imbuedRow.item,
          quantity: 1,
          userItem: imbuedRow,
        },
      }),
    },
  });
  render(<AuctionDetailsDialog auctionId="listing" isOpen setIsOpen={vi.fn()} />);
  expectOnlyFinishedCrystal();
});

it("shows only finished imbuements on an offered item", () => {
  stubApi({
    getAuctionOffers: {
      useInfiniteQuery: () => ({
        isLoading: false,
        data: {
          pages: [
            {
              data: [
                {
                  id: "offer",
                  ownerId: "owner",
                  offerType: "TRADE",
                  status: "ACTIVE",
                  requestedQuantity: 1,
                  requestedItem: { name: "Ore", image: "/ore.webp" },
                  offeredQuantity: 1,
                  offeredUserItem: imbuedRow,
                  expiresAt: new Date(Date.now() + 60_000),
                  owner: { userId: "owner", username: "Owner", avatar: "/owner.webp" },
                },
              ],
            },
          ],
        },
      }),
    },
  });
  render(<AuctionOffers offerType="TRADE" status="ACTIVE" />);
  expectOnlyFinishedCrystal();
});

it("shows only finished imbuements on an item awaiting repair", () => {
  stubApi();
  renderCrafting();
  expect(screen.getByRole("heading", { name: "Crafting", level: 2 })).toBeTruthy();
  const repair = screen.getByRole("button", { name: "Repair Items" });
  expect(repair.getAttribute("aria-expanded")).toBe("true");
  const repairDetails = screen.getAllByTestId("imbuements").at(-1);
  expect(repairDetails?.textContent).toBe("Finished Crystal");

  fireEvent.click(repair);
  expect(repair.getAttribute("aria-expanded")).toBe("false");
  for (const name of ["Catalog / Queue", "Imbue"]) {
    expect(screen.getByRole("button", { name }).getAttribute("aria-expanded")).toBe(
      "true",
    );
  }
});

/** The details rendered inside the card with this heading. */
const cardDetails = (heading: string) =>
  within(
    screen.getByText(heading).closest(".rounded-xl") as HTMLElement,
  ).getAllByTestId("imbuements");

/** Render modals inline, with a proceed button, so a test can read and accept them. */
const stubModals = () =>
  vi.spyOn(Modal, "default").mockImplementation((({
    isOpen,
    title,
    proceed_label,
    onAccept,
    children,
  }: {
    isOpen: boolean;
    title: string;
    proceed_label?: string;
    onAccept?: () => void;
    children: ReactNode;
  }) =>
    isOpen ? (
      <section aria-label={title}>
        {children}
        <button
          type="button"
          onClick={() => onAccept?.()}
        >{`Confirm ${proceed_label}`}</button>
      </section>
    ) : null) as never);

/** A row with two finished imbuements and no craft running, so the imbue card is available. */
const settledRow = {
  ...imbuedRow,
  item: { ...imbuedRow.item, canBeImbued: true, maxImbueNumber: 3 },
  imbuements: [
    {
      id: "done",
      imbuementItemId: "a",
      craftingFinishedAt: null,
      item: { name: "Finished Crystal" },
    },
    {
      id: "second",
      imbuementItemId: "b",
      craftingFinishedAt: null,
      item: { name: "Second Crystal" },
    },
  ],
};

it("uses server time for personal work, queue timers and finished imbuements", () => {
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now);
  const craftingFinishedAt = new Date(now - 60_000);
  stubCraftingUser({}, 120_000);
  stubApi({}, [
    { ...imbuedRow, id: "crafting-row", craftingFinishedAt, imbuements: [] },
    {
      ...imbuedRow,
      imbuements: [
        { ...imbuedRow.imbuements[0], craftingFinishedAt: null },
        { ...imbuedRow.imbuements[1], craftingFinishedAt },
      ],
    },
  ]);
  renderCrafting();
  for (const label of ["Currently Crafting", "Currently Imbuing", "Ends in"]) {
    expect(screen.getByText(label).textContent).toContain("1 min, 0 secs");
  }
  expect(screen.queryByText("Finished!")).toBeNull();
  expect(cardDetails("Manage Existing Imbuements")[0]?.textContent).toBe(
    "Finished Crystal",
  );
  expect(cardDetails("Currently Imbuing")[0]?.textContent).toBe(
    "Finished Crystal,Unfinished Crystal",
  );
});

it("refreshes the inventory when an imbuement finishes with Imbue closed", async () => {
  const invalidate = vi.fn();
  const trpc = stubApi({}, [
    {
      ...imbuedRow,
      imbuements: [
        { ...imbuedRow.imbuements[1], craftingFinishedAt: new Date(Date.now() + 750) },
      ],
    },
  ]);
  trpc.useUtils = () => ({ item: { getUserItems: { invalidate } } });
  renderCrafting();
  const imbue = screen.getByRole("button", { name: "Imbue" });
  fireEvent.click(imbue);
  expect(imbue.getAttribute("aria-expanded")).toBe("false");
  expect(imbue.textContent).toContain("Imbuing Sword");
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1), { timeout: 2000 });
});

it("enables Change Job when the cooldown expires without a refresh", async () => {
  stubApi({}, [settledRow], {});
  stubCraftingUser({
    rank: "CHUNIN",
    occupationSignupAt: new Date(
      Date.now() - OCCUPATION_SWITCH_DELAY_HOURS * 3_600_000 + 800,
    ),
  });
  stubModals();
  renderCrafting();
  const button = screen.getByRole("button", { name: "Change Job" });
  expect(screen.getByText(/Choose gathering, hunting or crafting/)).toBeTruthy();
  expect(button.getAttribute("aria-describedby")).toBe("job-switch-delay");
  expect(screen.getByText(/Change available in/)).toBeTruthy();
  expect(button.hasAttribute("disabled")).toBe(true);
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false), {
    timeout: 3000,
  });
  expect(screen.queryByText(/Change available in/)).toBeNull();
});

it("lets content staff change jobs during the cooldown", () => {
  stubApi({}, [settledRow], {});
  stubCraftingUser({ role: "CONTENT", occupationSignupAt: new Date() });
  stubModals();
  renderCrafting();
  const button = screen.getByRole("button", { name: "Change Job" });
  expect(button.hasAttribute("disabled")).toBe(false);
  expect(screen.queryByText(/Change available in/)).toBeNull();
  expect(screen.getByText("No job change cooldown for content staff")).toBeTruthy();
  fireEvent.click(button);
  expect(
    screen.getByText(/As content staff you can switch jobs at any time/),
  ).toBeTruthy();
});

it("closes the job picker and reconciles the profile after a stale choice", async () => {
  const rejection = { success: false, message: "This is already your occupation." };
  const updateUser = vi.fn(async () => false);
  mockUserContextValue({
    data: { userId: "viewer", occupation: "CRAFTING", role: "USER", money: 0 },
    prepareUserUpdate: () => 3,
    updateUser,
    timeDiff: 0,
  });
  stubApi({}, [settledRow], {
    selectOccupation: {
      useMutation: ({
        onMutate,
        onSuccess,
      }: {
        onMutate: () => number;
        onSuccess: (...args: unknown[]) => void;
      }) => ({
        mutate: (input: unknown) => onSuccess(rejection, input, onMutate()),
        isPending: false,
      }),
    },
  });
  stubModals();
  renderCrafting();
  fireEvent.click(screen.getByRole("button", { name: "Change Job" }));
  fireEvent.click(screen.getByRole("button", { name: /Hunter/ }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm Change" }));
  const confirm = within(screen.getByRole("region", { name: "Change Occupation" }));
  fireEvent.click(confirm.getByRole("button", { name: "Confirm Change" }));
  expect(updateUser).toHaveBeenCalledWith(rejection, { revision: 3 });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps confirmed bulk repair accessible below the occupation navigation immediately after a job change", () => {
  const mutate = vi.fn();
  stubApi(
    {},
    [settledRow],
    {},
    {
      repairAll: { useMutation: () => ({ mutate, isPending: false }) },
    },
  );
  stubCraftingUser({ occupationSignupAt: new Date(), money: 1e9 });
  stubModals();
  renderCrafting();
  expect(
    screen.getByRole("button", { name: "Change Job" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getByText(/Change available in/).textContent).toMatch(
    /Change available in 2d 23h/,
  );
  const repair = screen.getByRole("button", { name: "Repair All" });
  expect(repair.closest("[data-content-box-inner]")).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: "Service Requests" })
      .closest("[data-content-box-header]"),
  ).toBeTruthy();
  fireEvent.click(repair);
  expect(mutate).not.toHaveBeenCalled();
  const dialog = within(screen.getByRole("region", { name: "Repair All Items" }));
  expect(dialog.getByText(/^Repair all 1 item for/)).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Confirm Repair All" }));
  expect(mutate).toHaveBeenCalledTimes(1);
});

it("drops a removed imbuement from the card before the inventory refreshes", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Removed" }));
  stubApi({}, [settledRow], {
    removeImbuement: { useMutation: () => ({ mutateAsync, isPending: false }) },
  });
  stubModals();
  renderCrafting();
  expect(cardDetails("Manage Existing Imbuements")[0]?.textContent).toBe(
    "Finished Crystal,Second Crystal",
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
  fireEvent.click(screen.getByRole("button", { name: "Confirm Remove" }));
  await waitFor(() =>
    expect(mutateAsync).toHaveBeenCalledWith({ userItemImbuementId: "done" }),
  );
  await waitFor(() =>
    expect(cardDetails("Manage Existing Imbuements")[0]?.textContent).toBe(
      "Second Crystal",
    ),
  );
});

it("leaves a removed imbuement off the imbue confirmation of an item selected earlier", async () => {
  const mutateAsync = vi.fn(async () => ({ success: true, message: "Removed" }));
  const crystal = {
    id: "crystal-row",
    itemId: "crystal",
    quantity: 1,
    isInAuction: false,
    equipped: "NONE",
    imbuements: [],
    item: {
      id: "crystal",
      name: "Fresh Crystal",
      image: "/crystal.webp",
      itemType: "CRYSTAL",
    },
  };
  stubApi({}, [settledRow, crystal], {
    removeImbuement: { useMutation: () => ({ mutateAsync, isPending: false }) },
  });
  mockUserContextValue({
    data: {
      userId: "viewer",
      occupation: "CRAFTING",
      level: 1,
      bank: 0,
      reputationPoints: 0,
      money: 0,
      role: "USER",
      craftingExperience: 1e9,
    },
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(),
    timeDiff: 0,
  } as never);
  vi.spyOn(CombatActions, "ActionSelector").mockImplementation((({
    items,
    onClick,
  }: {
    items?: { id: string; name: string }[];
    onClick: (id: string) => void;
  }) =>
    items?.map((item) => (
      <button key={item.id} type="button" onClick={() => onClick(item.id)}>
        {item.name}
      </button>
    ))) as never);
  stubModals();
  renderCrafting();
  fireEvent.click(screen.getByRole("button", { name: "Sword (2/3 crystals)" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[0] as HTMLElement);
  fireEvent.click(screen.getByRole("button", { name: "Confirm Remove" }));
  await waitFor(() =>
    expect(cardDetails("Manage Existing Imbuements")[0]?.textContent).toBe(
      "Second Crystal",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Fresh Crystal" }));
  const dialog = within(screen.getByRole("region", { name: "Imbue Item" }));
  expect(dialog.getAllByTestId("imbuements")[0]?.textContent).toBe("Second Crystal");
});

it("lists each crafting rank's experience range and craftable rarity times", () => {
  stubApi();
  renderCrafting();
  const card = screen
    .getByText("Crafting Information")
    .closest(".rounded-xl") as HTMLElement;
  const ranks = [...card.querySelectorAll(".md\\:grid-cols-2 > div")].map((rank) => [
    rank.querySelector(".mb-2")?.textContent,
    [...rank.querySelectorAll("li")].map((item) => item.textContent),
  ]);
  const times = CRAFTING_TIMES_MINS;
  const exp = CRAFTING_REQUIRED_EXP;
  expect(ranks).toEqual([
    [
      `Novice (0-${(exp.APPRENTICE - 1).toLocaleString()} exp)`,
      [`• Common: ${times.NOVICE.COMMON} minutes`],
    ],
    [
      `Apprentice (${exp.APPRENTICE.toLocaleString()}-${(exp.MASTER - 1).toLocaleString()} exp)`,
      [
        `• Common: ${times.APPRENTICE.COMMON} minutes`,
        `• Rare: ${times.APPRENTICE.RARE} minutes`,
      ],
    ],
    [
      `Master (${exp.MASTER.toLocaleString()}-${(exp.FORGEMASTER - 1).toLocaleString()} exp)`,
      [
        `• Common: ${times.MASTER.COMMON} minutes`,
        `• Rare: ${times.MASTER.RARE} minutes`,
        `• Epic: ${times.MASTER.EPIC} minutes`,
      ],
    ],
    [
      `Forgemaster (${exp.FORGEMASTER.toLocaleString()}+ exp)`,
      [
        `• Common: ${times.FORGEMASTER.COMMON} minutes`,
        `• Rare: ${times.FORGEMASTER.RARE} minutes`,
        `• Epic: ${times.FORGEMASTER.EPIC} minutes`,
        `• Legendary: ${times.FORGEMASTER.LEGENDARY} minutes`,
      ],
    ],
  ]);
  for (const badge of card.querySelectorAll(".md\\:grid-cols-2 > div > .mb-2")) {
    expect(badge.className).toContain("mb-2");
  }
  for (const list of card.querySelectorAll(".md\\:grid-cols-2 ul")) {
    expect(list.className).toBe("space-y-1 text-muted-foreground");
  }
});

const activeService = (
  service: "CRAFT" | "IMBUE" | "DISIMBUE",
  finishesAt = new Date(Date.now() + 60_000),
) => ({
  id: `service-${service}`,
  service,
  status: "ACTIVE",
  finishesAt,
  itemName: `${service} Blade`,
});

it.each(["IMBUE", "DISIMBUE"] as const)(
  "shows %s service work on the imbuing slot beside craft work",
  (service) => {
    stubApi({}, []);
    // The client is two minutes ahead, with a minute of server work remaining.
    const finishesAt = new Date(Date.now() - 60_000);
    stubCraftingUser(
      {
        serviceCraftUntil: finishesAt,
        serviceRequests: [
          activeService("CRAFT", finishesAt),
          activeService(service, finishesAt),
        ],
      },
      120_000,
    );
    renderCrafting();
    expect(screen.getByText("Crafting slot · CRAFT Blade")).toBeTruthy();
    const item =
      service === "DISIMBUE"
        ? "Removing crystal from DISIMBUE Blade"
        : "Adding crystal to IMBUE Blade";
    const row = screen.getByText(`Imbuing slot · ${item}`).parentElement;
    expect(row?.textContent).toMatch(/(1m|\d+s)$/);
    expect(screen.getByTestId("imbue-blocked-message").textContent).toBe(
      "You can imbue items when the service request finishes.",
    );
  },
);

it.each(["IMBUE", "DISIMBUE"] as const)(
  "shows a single notice when a %s service holds both slots",
  (service) => {
    stubApi({}, []);
    const request = activeService(service);
    stubCraftingUser({
      serviceCraftUntil: request.finishesAt,
      serviceRequests: [request],
    });
    renderCrafting();
    expect(screen.getByText(/Blade$/).textContent).toContain(
      "Crafting and imbuing slots",
    );
  },
);

it.each([
  [60_000, 0, true],
  [-60_000, 0, false],
  [-60_000, 120_000, true],
  [60_000, -120_000, false],
])(
  "matches the crafting slot %i ms away with %i ms clock skew",
  (offset, timeDiff, isServing) => {
    const catalog = vi.spyOn(Catalog, "default").mockReturnValue(null as never);
    stubApi({}, [], { getCraftableItems: { useQuery: () => ({ data: [] }) } });
    stubCraftingUser({ serviceCraftUntil: new Date(Date.now() + offset) }, timeDiff);
    renderCrafting();
    expect(catalog.mock.lastCall?.[0]).toMatchObject({
      isQueueFull: false,
      isCraftSlotServing: isServing,
    });
    expect(
      screen.getByText(
        isServing
          ? /start or queue crafts when the service request finishes/
          : /Pick a recipe/,
      ),
    ).toBeTruthy();
  },
);

it("leaves imbuing open during craft service work", () => {
  stubApi({}, []);
  stubCraftingUser({
    serviceRequests: [
      activeService("CRAFT"),
      { ...activeService("IMBUE"), status: "PENDING", finishesAt: null },
    ],
  });
  renderCrafting();
  expect(screen.queryByText(/IMBUE Blade/)).toBeNull();
  expect(screen.getByTestId("imbue-blocked-message").textContent).not.toContain(
    "service request",
  );
});

it("keeps occupation navigation in the URL while preserving unrelated parameters and fragments", () => {
  stubApi();
  vi.spyOn(serviceLayout, "CraftingServices").mockImplementation(({ navigation }) => (
    <section aria-label="Service Requests">{navigation}</section>
  ));
  const previousUrl = window.location.href;
  const page = () => (
    <AppRouterContext.Provider value={{} as never}>
      <SearchParamsContext.Provider value={new URLSearchParams(window.location.search)}>
        <Occupations />
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>
  );
  try {
    window.history.replaceState(
      null,
      "",
      "/occupation?tab=services&filter=kept#requests",
    );
    const view = render(page());
    expect(screen.getByRole("region", { name: "Service Requests" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Occupation" }));
    expect(window.location.search).toBe("?filter=kept");
    expect(window.location.hash).toBe("#requests");
    view.rerender(page());
    expect(screen.queryByRole("region", { name: "Service Requests" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Service Requests" }));
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("services");
    expect(new URLSearchParams(window.location.search).get("filter")).toBe("kept");
    expect(window.location.hash).toBe("#requests");
    view.rerender(page());
    expect(screen.getByRole("region", { name: "Service Requests" })).toBeTruthy();
    window.history.replaceState(null, "", "/occupation?filter=kept#requests");
    view.rerender(page());
    expect(screen.queryByRole("region", { name: "Service Requests" })).toBeNull();
  } finally {
    window.history.replaceState(null, "", previousUrl);
  }
});
