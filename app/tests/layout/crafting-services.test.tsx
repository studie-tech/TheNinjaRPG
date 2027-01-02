import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import * as nextNavigation from "next/navigation";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import Occupations from "@/app/[shell]/occupation/page";
import * as serviceCache from "@/hooks/useCraftingServices";
import * as contentBox from "@/layout/ContentBox";
import { REVEAL_CONTENT_BOX_CONTROLS } from "@/layout/ContentBoxHeaderActions";
import * as filtering from "@/layout/ContentFiltering";
import { CraftForMe, CraftingServices } from "@/layout/CraftingServices";
import * as occupationCrafting from "@/layout/OccupationCrafting";
import * as SystemIntroBanner from "@/layout/SystemIntroBanner";
import * as userContext from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { trackerQuest, trackerUser } from "../setup/quest";
import { mockUserContextValue } from "../setup/userContext";

const save = vi.fn();
const retry = vi.fn();
const refreshOffer = vi.fn(async () => {});
let query: {
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  data?: {
    prices: { service: string; rarity: string; fee: number; enabled: boolean }[];
    crafter?: { rank: string; occupation: string; username: string };
  };
  refetch: typeof retry;
};
beforeEach(() => {
  installBrowserGlobals({
    resizeObserver: true,
    scrollIntoView: true,
    animationFrame: true,
  });
  save.mockClear();
  retry.mockClear();
  refreshOffer.mockReset().mockResolvedValue(undefined);
  query = {
    isPending: false,
    isError: false,
    isFetching: false,
    data: { prices: [] },
    refetch: retry,
  };
  vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
    data: { userId: "crafter", occupation: "CRAFTING" },
  } as never);
  vi.spyOn(serviceCache, "useServiceRequests").mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
  } as never);
  // The page is under test, not its one-time intro banner and its profile mutation.
  vi.spyOn(SystemIntroBanner, "SystemIntroBanner").mockImplementation(() => null);
  vi.spyOn(serviceCache, "useCraftingServiceCache").mockReturnValue({
    prepareServiceUpdate: vi.fn(),
    updateService: vi.fn(async () => {}),
    refreshServiceOffer: refreshOffer,
  } as never);
  vi.spyOn(serviceCache, "useCraftingServicePriceCache").mockReturnValue({
    prepareUpdate: vi.fn(),
    updateCache: vi.fn(async () => {}),
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    occupation: {
      respondToServiceRequest: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
      getServicePrices: { useQuery: () => query },
      setServicePrice: { useMutation: () => ({ mutate: save, isPending: false }) },
      getCraftableItems: { useQuery: () => ({ data: [] }) },
      getRecipeBook: { useQuery: () => ({ data: [] }) },
      submitServiceRequest: { useMutation: () => ({ mutate: save, isPending: false }) },
    },
    item: {
      getFortifyEligibility: { useQuery: () => ({ data: [], isError: false }) },
      getUserItems: {
        useQuery: () => ({
          data: [
            {
              id: "sword",
              itemId: "sword-item",
              quantity: 1,
              equipped: "NONE",
              isInAuction: false,
              storedAtHome: false,
              durability: 50,
              item: {
                name: "Service Sword",
                rarity: "COMMON",
                maxDurability: 100,
                canBeImbued: true,
                maxImbueNumber: 3,
              },
              imbuements: [
                {
                  id: "imb",
                  imbuementItemId: "bound-crystal",
                  craftingFinishedAt: new Date(0),
                  item: { name: "Bound Crystal", rarity: "COMMON" },
                },
              ],
            },
            {
              id: "gem",
              itemId: "crystal-item",
              quantity: 1,
              item: { name: "Service Crystal", rarity: "COMMON", itemType: "CRYSTAL" },
            },
          ],
        }),
      },
    },
  });
  vi.spyOn(contentBox, "default").mockImplementation(
    ({ children }: ComponentProps<typeof contentBox.default>) => (
      <section>{children}</section>
    ),
  );
});
afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});
const renderPrices = () => {
  const view = render(<CraftingServices />);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Service Prices" }), {
    button: 0,
    ctrlKey: false,
  });
  return view;
};

it.each(["ACTIVE", "COMPLETED"] as const)(
  "shows a Fortify outcome only after confirmed delivery (%s)",
  (status) => {
    vi.spyOn(serviceCache, "useServiceRequests").mockReturnValue({
      isLoading: false,
      isError: false,
      data: [
        {
          id: "fortify-request",
          service: "FORTIFY",
          status,
          crafterId: "crafter",
          requesterId: "requester",
          fee: 50,
          itemName: "Sword",
          materials: [],
          finishesAt: new Date(0),
          fortify: { succeeded: true, cost: 1_000_000 },
          settlementError: status === "ACTIVE" ? "Delivery is pending" : undefined,
        },
      ],
    } as never);
    render(<CraftingServices />);
    if (status === "COMPLETED") {
      expect(screen.getByText(/Fortify succeeded/)).toBeTruthy();
      expect(screen.getByText(/The selected tag gained \+1 power/)).toBeTruthy();
    } else {
      expect(screen.queryByText(/Fortify succeeded/)).toBeNull();
      expect(screen.queryByText(/The selected tag gained \+1 power/)).toBeNull();
      expect(screen.getByText("Delivery is pending")).toBeTruthy();
    }
  },
);

const fortifyEquipment = (level = 0, failures = 0) => ({
  id: "sword",
  itemId: "sword-item",
  quantity: 1,
  equipped: "NONE",
  durability: 50,
  imbuements: [],
  fortification: { damage: { type: "damage", level, failures } },
  item: {
    name: "Fortify Sword",
    rarity: "COMMON",
    maxDurability: 100,
    itemType: "WEAPON",
    canBeEnhanced: true,
    effects: ["damage", "heal"].map((type) => ({
      type,
      power: 10,
      fortifyId: type,
      fortifyEnabled: true,
    })),
  },
});
const openFortify = () => {
  fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
  fireEvent.click(screen.getByRole("button", { name: "Fortify" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
  fireEvent.click(screen.getByRole("option", { name: /Fortify Sword/ }));
  fireEvent.click(screen.getByRole("combobox", { name: "Base tag" }));
  fireEvent.click(screen.getByRole("option", { name: /damage/ }));
};

it("explains maximum fortification while allowing another tag to be selected", () => {
  query.data = {
    prices: [{ service: "FORTIFY", rarity: "COMMON", fee: 50, enabled: true }],
    crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
  };
  Object.assign(client.api.item.getUserItems, {
    useQuery: () => ({ data: [fortifyEquipment(5)] }),
  });
  render(<CraftForMe crafterId="crafter" />);
  openFortify();
  expect(screen.getByText(/maximum Fortify level \(\+5\)/)).toBeTruthy();
  expect(screen.queryByText(/Attempt cost:/)).toBeNull();
  expect(screen.queryByText(/→ \+6/)).toBeNull();
  expect(
    (screen.getByRole("button", { name: "Fortify now" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("combobox", { name: "Base tag" }));
  fireEvent.click(screen.getByRole("option", { name: /heal/ }));
  expect(screen.getByText(/Fortify \+0 → \+1/)).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Fortify now" }) as HTMLButtonElement).disabled,
  ).toBe(false);
});

it.each(["fortification", "evolution"])(
  "requires a successful offer refresh and reconciles changed %s before retrying",
  async (change) => {
    query.data = {
      prices: [{ service: "FORTIFY", rarity: "COMMON", fee: 50, enabled: true }],
      crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
    };
    let inventory = { data: [fortifyEquipment()], isError: false };
    let children: string[] = [];
    Object.assign(client.api.item.getUserItems, { useQuery: () => inventory });
    Object.assign(client.api.item.getFortifyEligibility, {
      useQuery: () => ({ data: children }),
    });
    Object.assign(client.api.occupation.submitServiceRequest, {
      useMutation: (options: object) =>
        useMutation({
          ...options,
          mutationFn: async (input: unknown) => {
            save(input);
            return { success: false, message: "The item changed. Refresh and retry." };
          },
        }),
    });
    const cache = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const view = render(
      <QueryClientProvider client={cache}>
        <CraftForMe crafterId="crafter" />
      </QueryClientProvider>,
    );
    openFortify();
    fireEvent.click(screen.getByRole("button", { name: "Fortify now" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("The item changed"),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Refresh offer" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    const pending = deferred();
    refreshOffer.mockImplementationOnce(() => pending.promise);
    fireEvent.click(screen.getByRole("button", { name: "Refresh offer" }));
    expect(refreshOffer).toHaveBeenCalledWith("crafter", "FORTIFY");
    expect(
      (screen.getByRole("button", { name: "Refresh offer" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", { name: "Fortify now" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await act(async () => {
      inventory = { ...inventory, isError: true };
      pending.reject(new Error("offline"));
    });
    expect(screen.getByRole("status").textContent).toContain("Could not refresh");
    expect(
      (screen.getByRole("button", { name: "Fortify now" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    refreshOffer.mockImplementationOnce(async () => {
      inventory = { data: [fortifyEquipment(1, 2)], isError: false };
      children = change === "evolution" ? ["sword-item"] : [];
    });
    fireEvent.click(screen.getByRole("button", { name: "Refresh offer" }));
    await waitFor(() => expect(screen.queryByRole("status") === null).toBe(true));
    const submit = screen.getByRole("button", {
      name: "Fortify now",
    }) as HTMLButtonElement;
    expect(submit.disabled).toBe(change === "evolution");
    if (change === "fortification") {
      expect(screen.getByText(/Fortify \+1 → \+2: 81%/)).toBeTruthy();
      fireEvent.click(submit);
      await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
      expect(save.mock.lastCall?.[0]).toMatchObject({
        expectedFortifyLevel: 1,
        expectedFortifyFailures: 2,
      });
    } else
      expect(screen.getByRole("combobox", { name: "Your item" }).textContent).toContain(
        "Select your item",
      );
    view.unmount();
    cache.clear();
  },
);
it("shows loading and retry feedback before any saved price can be edited", () => {
  query = { ...query, isPending: true, data: undefined, isFetching: true };
  const view = renderPrices();
  expect(screen.getByText("Loading service prices")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Save price" })).toBeNull();
  query = { ...query, isPending: false, isError: true, isFetching: false };
  view.rerender(<CraftingServices />);
  expect(screen.getByRole("alert").textContent).toContain(
    "Could not load service prices",
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry prices" }));
  expect(retry).toHaveBeenCalledTimes(1);
  query = {
    ...query,
    isError: false,
    data: { prices: [{ service: "CRAFT", rarity: "COMMON", fee: 300, enabled: true }] },
  };
  view.rerender(<CraftingServices />);
  expect(
    (screen.getByRole("spinbutton", { name: "Fee in ryo" }) as HTMLInputElement).value,
  ).toBe("300");
});
it("resets drafts between unset price pairs while preserving edits to the selected pair", () => {
  const view = renderPrices();
  fireEvent.input(screen.getByRole("spinbutton", { name: "Fee in ryo" }), {
    target: { value: "125" },
  });
  query = { ...query, data: { prices: [] } };
  view.rerender(<CraftingServices />);
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("125");
  fireEvent.click(screen.getByRole("combobox", { name: "Rarity" }));
  fireEvent.click(screen.getByRole("option", { name: /^RARE$/ }));
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("0");
  fireEvent.input(screen.getByRole("spinbutton"), { target: { value: "250" } });
  fireEvent.click(screen.getByRole("combobox", { name: "Service" }));
  fireEvent.click(screen.getByRole("option", { name: "Repair my Items" }));
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("0");
  fireEvent.click(screen.getByRole("button", { name: "Save price" }));
  expect(save).toHaveBeenCalledWith({
    service: "REPAIR",
    rarity: "RARE",
    fee: 0,
    enabled: true,
  });
});

it.each([undefined, 80])(
  "preserves the fee and availability draft when reselecting the current pair with saved fee %s",
  (savedFee) => {
    if (savedFee !== undefined)
      query.data = {
        prices: [{ service: "CRAFT", rarity: "COMMON", fee: savedFee, enabled: true }],
      };
    renderPrices();
    fireEvent.input(screen.getByRole("spinbutton", { name: "Fee in ryo" }), {
      target: { value: "125" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Offer this service" }));
    for (const [label, option] of [
      ["Service", "Craft an Item"],
      ["Rarity", "COMMON"],
    ]) {
      fireEvent.click(screen.getByRole("combobox", { name: label }));
      fireEvent.click(screen.getByRole("option", { name: option }));
      expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("125");
      expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    }
    fireEvent.click(screen.getByRole("button", { name: "Save price" }));
    expect(save).toHaveBeenCalledWith({
      service: "CRAFT",
      rarity: "COMMON",
      fee: 125,
      enabled: false,
    });
  },
);

it.each(["IMBUE", "DISIMBUE"] as const)(
  "waits for the %s crystal selection before reporting price availability",
  (service) => {
    query.data = {
      prices: [],
      crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
    };
    const view = render(<CraftForMe crafterId="crafter" />);
    fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
    fireEvent.click(
      screen.getByRole("button", {
        name: service === "IMBUE" ? "Imbue" : "Disimbue",
      }),
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
    fireEvent.click(screen.getByRole("option", { name: /Service Sword/ }));
    expect(screen.queryByText(/has not enabled a price/)).toBeNull();
    const label = service === "IMBUE" ? "Crystal" : "Imbuement";
    expect(screen.getByRole("combobox", { name: label }).textContent).toContain(
      service === "IMBUE" ? "Select your crystal" : "Select the crystal to return",
    );
    fireEvent.click(screen.getByRole("combobox", { name: label }));
    fireEvent.click(
      screen.getByRole("option", {
        name: service === "IMBUE" ? /Service Crystal/ : "Bound Crystal",
      }),
    );
    expect(screen.getByText(/has not enabled a price/)).toBeTruthy();
    query.data = {
      ...query.data,
      prices: [{ service, rarity: "COMMON", fee: 50, enabled: true }],
    };
    view.rerender(<CraftForMe crafterId="crafter" />);
    expect(screen.getByText("Service fee: 50 ryo")).toBeTruthy();
    expect(screen.queryByText(/has not enabled a price/)).toBeNull();
  },
);

it("opens saved price pairs for editing and keeps a draft when selecting the same row", () => {
  query.data = {
    prices: [{ service: "REPAIR", rarity: "RARE", fee: 175, enabled: false }],
  };
  renderPrices();
  const edit = screen.getByRole("button", { name: "Edit Repair my Items RARE price" });
  fireEvent.click(edit);
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("175");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  fireEvent.input(screen.getByRole("spinbutton"), { target: { value: "200" } });
  fireEvent.click(edit);
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("200");
  fireEvent.click(screen.getByRole("button", { name: "Save price" }));
  expect(save).toHaveBeenCalledWith({
    service: "REPAIR",
    rarity: "RARE",
    fee: 200,
    enabled: false,
  });
});

it("keeps pending actions visible and terminal receipts in expandable history", () => {
  vi.spyOn(serviceCache, "useServiceRequests").mockReturnValue({
    data: ["PENDING", "COMPLETED"].map((status) => ({
      id: status,
      status,
      service: "CRAFT",
      itemName: `${status} Sword`,
      fee: 80,
      crafterId: "crafter",
      requesterId: "requester",
      requester: { username: "Requester" },
      materials: [],
    })),
    isLoading: false,
    isError: false,
  } as never);
  render(<CraftingServices />);
  const pending = screen.getByRole("button", { name: "Accept" });
  expect(pending.closest("details")?.open).toBe(true);
  const history = screen.getByText("COMPLETED Sword").closest("details");
  expect(history?.open).toBe(false);
  fireEvent.click(screen.getByText("Request history (1)"));
  expect(history?.open).toBe(true);
});

it("shows one explanatory empty state when there are no service requests", () => {
  render(<CraftingServices />);
  expect(screen.getByText("No incoming service requests")).toBeTruthy();
  expect(screen.queryByText("No open incoming requests.")).toBeNull();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Outgoing" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(screen.getByText("No outgoing service requests")).toBeTruthy();
  expect(screen.queryByText("No open outgoing requests.")).toBeNull();
});

it("shows the no-open message only for the direction with historical receipts", () => {
  vi.spyOn(serviceCache, "useServiceRequests").mockReturnValue({
    data: [
      {
        id: "completed",
        status: "COMPLETED",
        service: "CRAFT",
        itemName: "Sword",
        fee: 80,
        crafterId: "crafter",
        requesterId: "requester",
        materials: [],
      },
    ],
    isLoading: false,
    isError: false,
  } as never);
  render(<CraftingServices />);
  expect(screen.getByText("No open incoming requests.")).toBeTruthy();
  expect(screen.queryByText("No incoming service requests")).toBeNull();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Outgoing" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(screen.getByText("No outgoing service requests")).toBeTruthy();
  expect(screen.queryByText("No open outgoing requests.")).toBeNull();
});

it("uses the server clock offset for active service countdowns", () => {
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now);
  vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
    data: { userId: "crafter", occupation: "CRAFTING" },
    timeDiff: 3_600_000,
  } as never);
  vi.spyOn(serviceCache, "useServiceRequests").mockReturnValue({
    data: [
      {
        id: "active",
        status: "ACTIVE",
        service: "CRAFT",
        itemName: "Sword",
        fee: 80,
        crafterId: "crafter",
        requesterId: "requester",
        materials: [],
        finishesAt: new Date(now - 3_000_000),
      },
    ],
    isLoading: false,
    isError: false,
    refetch: retry,
  } as never);
  render(<CraftingServices />);
  expect(screen.getByText(/10 mins/)).toBeTruthy();
  expect(retry).not.toHaveBeenCalled();
});

it("excludes installed crystals and clears only a newly incompatible selection on target changes", () => {
  query.data = {
    prices: [{ service: "IMBUE", rarity: "COMMON", fee: 50, enabled: true }],
    crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
  };
  const equipment = (id: string, name: string, imbuements: object[] = []) => ({
    id,
    itemId: id,
    quantity: 1,
    equipped: "NONE",
    durability: 50,
    item: {
      name,
      rarity: "COMMON",
      maxDurability: 100,
      maxImbueNumber: 3,
      canBeImbued: true,
    },
    imbuements,
  });
  const rows = [
    equipment("clean", "Clean Sword"),
    equipment("other", "Other Sword"),
    equipment("bound", "Bound Sword", [
      {
        id: "installed",
        imbuementItemId: "crystal-a",
        craftingFinishedAt: new Date(0),
        item: { name: "Crystal A" },
      },
    ]),
    ...["a", "b"].map((id) => ({
      id: `crystal-${id}`,
      itemId: `crystal-${id}`,
      quantity: 1,
      item: {
        id: `crystal-${id}`,
        name: `Crystal ${id.toUpperCase()}`,
        rarity: "COMMON",
        itemType: "CRYSTAL",
      },
    })),
  ];
  Object.assign(client.api.item.getUserItems, { useQuery: () => ({ data: rows }) });
  render(<CraftForMe crafterId="crafter" />);
  fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
  fireEvent.click(screen.getByRole("button", { name: "Imbue" }));
  const chooseTarget = (name: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
    fireEvent.click(screen.getByRole("option", { name: new RegExp(name) }));
  };
  chooseTarget("Clean Sword");
  fireEvent.click(screen.getByRole("combobox", { name: "Crystal" }));
  fireEvent.click(screen.getByRole("option", { name: "Crystal A (COMMON)" }));
  chooseTarget("Other Sword");
  expect(screen.getByRole("combobox", { name: "Crystal" }).textContent).toContain(
    "Crystal A",
  );
  chooseTarget("Bound Sword");
  expect(screen.getByRole("combobox", { name: "Crystal" }).textContent).toContain(
    "Select your crystal",
  );
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(screen.queryByText(/Service fee:/)).toBeNull();
  fireEvent.click(screen.getByRole("combobox", { name: "Crystal" }));
  expect(screen.queryByRole("option", { name: "Crystal A (COMMON)" })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: "Crystal B (COMMON)" }));
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
  expect(save).toHaveBeenCalledWith({
    crafterId: "crafter",
    service: "IMBUE",
    expectedFee: 50,
    userItemId: "bound",
    userCrystalItemId: "crystal-b",
  });
});

it("refreshes a cached disabled offer when the requester reopens the dialog", async () => {
  const cached = {
    prices: [{ service: "REPAIR", rarity: "COMMON", fee: 50, enabled: false }],
    crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
  };
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const key = ["service-prices", "crafter"];
  cache.setQueryData(key, cached);
  const remote = vi.fn(async () => cached);
  Object.assign(client.api.occupation.getServicePrices, {
    useQuery: (_input: unknown, options: object) =>
      useQuery({ queryKey: key, queryFn: remote, ...options }),
  });
  const view = render(
    <QueryClientProvider client={cache}>
      <CraftForMe crafterId="crafter" />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
  await waitFor(() => expect(remote).toHaveBeenCalledTimes(1));
  await act(async () => {
    await cache.cancelQueries();
  });
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  remote.mockImplementation(async () => ({
    ...cached,
    prices: [{ ...cached.prices[0]!, enabled: true }],
  }));
  fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
  fireEvent.click(screen.getByRole("button", { name: "Repair" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
  fireEvent.click(screen.getByRole("option", { name: /Service Sword/ }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Repair now" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  expect(remote).toHaveBeenCalledTimes(2);
  view.unmount();
  cache.clear();
});

it.each(["respondToServiceRequest", "submitServiceRequest"] as const)(
  "keeps the default mutation error handler and inline feedback for %s",
  async (endpoint) => {
    const defaultError = vi.fn();
    const cache = new QueryClient({
      defaultOptions: { mutations: { retry: false, onError: defaultError } },
    });
    Object.assign(client.api.occupation[endpoint], {
      useMutation: (options: object) =>
        useMutation({
          ...options,
          mutationFn: async () => {
            throw new Error("Reload required");
          },
        }),
    });
    query.data = {
      prices: [{ service: "REPAIR", rarity: "COMMON", fee: 50, enabled: true }],
      crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
    };
    vi.spyOn(serviceCache, "useServiceRequests").mockReturnValue({
      data: [
        {
          id: "pending",
          status: "PENDING",
          service: "CRAFT",
          itemName: "Sword",
          fee: 50,
          crafterId: "crafter",
          requesterId: "requester",
          materials: [],
        },
      ],
      isLoading: false,
      isError: false,
    } as never);
    const view = render(
      <QueryClientProvider client={cache}>
        {endpoint === "respondToServiceRequest" ? (
          <CraftingServices />
        ) : (
          <CraftForMe crafterId="crafter" />
        )}
      </QueryClientProvider>,
    );
    if (endpoint === "respondToServiceRequest")
      fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    else {
      fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
      fireEvent.click(screen.getByRole("button", { name: "Repair" }));
      fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
      fireEvent.click(screen.getByRole("option", { name: /Service Sword/ }));
      fireEvent.click(screen.getByRole("button", { name: "Repair now" }));
    }
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Reload required"),
    );
    expect(defaultError).toHaveBeenCalledTimes(1);
    expect(
      (
        screen.getByRole("button", {
          name: endpoint === "respondToServiceRequest" ? "Accept" : "Repair now",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    view.unmount();
    cache.clear();
  },
);

it("hides incompatible crystals and invalidates a selection when its target changes", () => {
  query.data = {
    prices: [{ service: "IMBUE", rarity: "COMMON", fee: 50, enabled: true }],
    crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
  };
  const equipment = (id: string, itemType: string) => ({
    id,
    itemId: id,
    quantity: 1,
    equipped: "NONE",
    durability: 40,
    item: {
      name: id,
      rarity: "COMMON",
      maxDurability: 100,
      maxImbueNumber: 2,
      canBeImbued: true,
      itemType,
      battleUsageType: "ALL",
    },
    imbuements: [],
  });
  const gem = (id: string, extra: object = {}) => ({
    id,
    itemId: id,
    quantity: 1,
    item: { name: id, rarity: "COMMON", itemType: "CRYSTAL", ...extra },
  });
  const rows = [
    equipment("Armor", "ARMOR"),
    equipment("Weapon", "WEAPON"),
    gem("Armor Gem", { crystalTargetTypes: "ARMOR" }),
    gem("PvE Gem", { battleUsageType: "PVE" }),
    gem("Legendary Gem", { rarity: "LEGENDARY" }),
  ];
  Object.assign(client.api.item.getUserItems, { useQuery: () => ({ data: rows }) });
  const view = render(<CraftForMe crafterId="crafter" />);
  fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
  fireEvent.click(screen.getByRole("button", { name: "Imbue" }));
  const choose = (name: string) => {
    fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
    fireEvent.click(screen.getByRole("option", { name: new RegExp(`^${name} `) }));
  };
  choose("Armor");
  fireEvent.click(screen.getByRole("combobox", { name: "Crystal" }));
  expect(screen.queryByRole("option", { name: /PvE Gem/ })).toBeNull();
  expect(screen.queryByRole("option", { name: /Legendary Gem/ })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: /Armor Gem/ }));
  rows[2]!.quantity = 0;
  view.rerender(<CraftForMe crafterId="crafter" />);
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(screen.queryByText(/Service fee:/)).toBeNull();
  rows[2]!.quantity = 1;
  view.rerender(<CraftForMe crafterId="crafter" />);
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  choose("Weapon");
  expect(screen.getByRole("combobox", { name: "Crystal" }).textContent).toContain(
    "Select your crystal",
  );
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("combobox", { name: "Crystal" }));
  expect(screen.queryByRole("option", { name: /Armor Gem/ })).toBeNull();
  view.unmount();
});

it.each(["repaired", "equipped", "stored", "auctioned", "crafting"])(
  "invalidates selected equipment when it becomes %s",
  (change) => {
    query.data = {
      prices: [{ service: "REPAIR", rarity: "COMMON", fee: 50, enabled: true }],
      crafter: { rank: "MASTER", occupation: "CRAFTING", username: "Crafter" },
    };
    let row = {
      id: "weapon",
      itemId: "weapon-item",
      quantity: 1,
      equipped: "NONE",
      storedAtHome: false,
      isInAuction: false,
      craftingFinishedAt: null as Date | null,
      durability: 40,
      item: { name: "Weapon", rarity: "COMMON", maxDurability: 100 },
      imbuements: [],
    };
    Object.assign(client.api.item.getUserItems, { useQuery: () => ({ data: [row] }) });
    const view = render(<CraftForMe crafterId="crafter" />);
    fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
    fireEvent.click(screen.getByRole("button", { name: "Repair" }));
    fireEvent.click(screen.getByRole("combobox", { name: "Your item" }));
    fireEvent.click(screen.getByRole("option", { name: /Weapon/ }));
    row = {
      ...row,
      ...(change === "repaired"
        ? { durability: 100 }
        : change === "equipped"
          ? { equipped: "WEAPON" }
          : change === "stored"
            ? { storedAtHome: true }
            : change === "auctioned"
              ? { isInAuction: true }
              : { craftingFinishedAt: new Date(Date.now() + 60_000) }),
    };
    view.rerender(<CraftForMe crafterId="crafter" />);
    expect(screen.getByRole("combobox", { name: "Your item" }).textContent).toContain(
      "Select your item",
    );
    expect(
      (screen.getByRole("button", { name: "Repair now" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.queryByText(/Service fee:/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Repair now" }));
    expect(save).not.toHaveBeenCalled();
  },
);

it.each([
  { active: true, success: true, applied: true, reads: 1 },
  { active: false, success: true, applied: true, reads: 0 },
  { active: true, success: false, applied: false, reads: 0 },
  { active: true, success: true, applied: false, reads: 0 },
])(
  "refreshes only an open job step after a confirmed choice %j",
  async ({ active, success, applied, reads }) => {
    const updateUser = vi.fn(async () => applied);
    const refreshUser = vi.fn(async () => true);
    mockUserContextValue({
      data: { occupation: null, role: "USER" },
      updateUser,
      refreshUser,
    } as never);
    vi.spyOn(nextNavigation, "useSearchParams").mockReturnValue(
      new URLSearchParams() as never,
    );
    const chapter = trackerQuest(
      "job",
      [{ id: "trade", task: "choose_occupation", value: 1 }],
      "starter",
      { consecutiveObjectives: true },
    );
    const profile = trackerUser(active ? [chapter] : [], [{ id: "job", goals: [] }], {
      occupation: "GATHERING",
      craftingExperience: 500,
    });
    const getProfile = vi.fn(() => ({ userData: profile }));
    Object.assign(client.api, {
      useUtils: () => ({ profile: { getUser: { getData: getProfile } } }),
    });
    let confirm!: (
      data: { success: boolean },
      input: { occupation: string },
      revision: number,
    ) => Promise<void>;
    Object.assign(client.api.occupation, {
      selectOccupation: {
        useMutation: ({ onSuccess }: { onSuccess: typeof confirm }) => {
          confirm = onSuccess;
          return { mutate: vi.fn(), isPending: false };
        },
      },
    });
    vi.spyOn(contentBox, "default").mockImplementation(({ children }) => (
      <section>{children}</section>
    ));
    render(<Occupations />);
    await act(async () => confirm({ success }, { occupation: "GATHERING" }, 56));
    expect(updateUser).toHaveBeenCalledWith({ success }, { revision: 56 });
    expect(refreshUser).toHaveBeenCalledTimes(reads);
    expect(getProfile).toHaveBeenCalledTimes(success && applied ? 1 : 0);
  },
);

it("restores focus after a user switches occupation panes and reveals overflow controls", async () => {
  let params = new URLSearchParams();
  vi.spyOn(nextNavigation, "useSearchParams").mockImplementation(() => params as never);
  vi.spyOn(userContext, "useRequiredUserDataSelector").mockReturnValue({
    data: { occupation: null, role: "USER" },
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(),
  } as never);
  Object.assign(client.api.occupation, {
    selectOccupation: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
  });
  const reveal = vi.fn();
  vi.spyOn(contentBox, "default").mockImplementation(
    ({ children, topRightContent }: ComponentProps<typeof contentBox.default>) => (
      <section
        ref={(node) => {
          node?.addEventListener(REVEAL_CONTENT_BOX_CONTROLS, reveal);
        }}
      >
        {topRightContent}
        {children}
      </section>
    ),
  );
  const view = render(<Occupations />);
  expect(screen.queryByRole("button", { name: "Recipe Book" })).toBeNull();
  const old = screen.getByRole("button", { name: "Service Requests" });
  old.focus();
  fireEvent.click(old);
  params = new URLSearchParams("tab=services");
  view.rerender(<Occupations />);
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Service Requests" }),
    ),
  );
  expect(document.activeElement).not.toBe(old);
  expect(reveal).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Service Requests" }));
  view.rerender(<Occupations />);
  expect(reveal).toHaveBeenCalledTimes(1);
  const unrelated = document.createElement("button");
  document.body.append(unrelated);
  unrelated.focus();
  params = new URLSearchParams();
  view.rerender(<Occupations />);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
  });
  expect(document.activeElement).toBe(unrelated);
  expect(reveal).toHaveBeenCalledTimes(1);
  unrelated.remove();
});

const mockCrafterTab = (tab: string) => {
  vi.spyOn(filtering, "ContentFiltering").mockImplementation(() => <></>);
  vi.spyOn(userContext, "useRequiredUserDataSelector").mockReturnValue({
    data: { occupation: "CRAFTING" },
  } as never);
  const params = vi.spyOn(nextNavigation, "useSearchParams");
  const selectTab = (name: string) =>
    params.mockReturnValue(new URLSearchParams(name ? { tab: name } : {}) as never);
  selectTab(tab);
  return selectTab;
};

it("opens the recipe book beside services and restores focus for crafters", async () => {
  const selectTab = mockCrafterTab("services");
  vi.spyOn(contentBox, "default").mockImplementation(
    ({ children, topRightContent }: ComponentProps<typeof contentBox.default>) => (
      <section>
        {topRightContent}
        {children}
      </section>
    ),
  );
  const view = render(<Occupations />);
  const tab = screen.getByRole("button", { name: "Recipe Book" });
  tab.focus();
  fireEvent.click(tab);
  selectTab("recipes");
  view.rerender(<Occupations />);
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Recipe Book" }),
    ),
  );
  expect(screen.getByText(/learn your first recipe/)).toBeDefined();
});

it("shares the book across Jobs tabs and refreshes in place on reentry and focus", async () => {
  const selectTab = mockCrafterTab("services");
  vi.spyOn(occupationCrafting, "default").mockImplementation(({ recipes }) =>
    recipes.data ? <p>Catalog loaded</p> : null,
  );
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const remote = vi.fn(async () => []);
  Object.assign(client.api.occupation, {
    selectOccupation: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    getRecipeBook: {
      useQuery: (_input: unknown, options: object) =>
        useQuery({ queryKey: ["book"], queryFn: remote, ...options }),
    },
  });
  const jobs = () => (
    <QueryClientProvider client={cache}>
      <Occupations />
    </QueryClientProvider>
  );
  const view = render(jobs());
  expect(remote).not.toHaveBeenCalled();
  selectTab("");
  view.rerender(jobs());
  await screen.findByText("Catalog loaded");
  for (const tab of ["recipes", "occupation", "services", "recipes"]) {
    selectTab(tab);
    view.rerender(jobs());
    expect(remote).toHaveBeenCalledTimes(1);
    if (tab === "services") continue;
    expect(
      screen.getByText(
        tab === "recipes" ? /learn your first recipe/ : "Catalog loaded",
      ),
    ).toBeTruthy();
  }
  view.unmount();
  const next = render(jobs());
  expect(remote).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/learn your first recipe/)).toBeTruthy();
  await waitFor(() => expect(cache.isFetching()).toBe(0));
  await act(async () => cache.getQueryCache().onFocus());
  expect(remote).toHaveBeenCalledTimes(3);
  next.unmount();
  cache.clear();
});

it("keeps learned recipes, output, rank and materials visible during refresh", () => {
  mockCrafterTab("recipes");
  const recipe = {
    id: "sword",
    name: "Sword",
    rarity: "COMMON",
    itemType: "WEAPON",
    requiresRecipe: true,
    craftingOutputQuantity: 2,
    craftingRequirements: [
      { id: "iron", quantity: 3, requirementItem: { name: "Iron" } },
    ],
  };
  Object.assign(client.api.occupation, {
    getRecipeBook: { useQuery: () => ({ data: [recipe], isFetching: true }) },
  });
  vi.spyOn(contentBox, "default").mockImplementation(
    ({ children, subtitle, defaultBackHref }) => (
      <section>
        {defaultBackHref}
        {subtitle}
        {children}
      </section>
    ),
  );
  render(<Occupations />);
  expect(screen.getByText(/\/profile/)).toBeDefined();
  expect(screen.getByText("1 crafting recipe")).toBeDefined();
  expect(screen.getByRole("heading", { name: "Sword" })).toBeDefined();
  expect(screen.getByText("Learned")).toBeDefined();
  expect(screen.getByText(/Output: 2 per batch · Rank: Novice/)).toBeDefined();
  expect(screen.getByText("3x Iron")).toBeDefined();
});

it("invalidates a selected recipe when the crafter's rank no longer qualifies", () => {
  query.data = {
    prices: [{ service: "CRAFT", rarity: "RARE", fee: 50, enabled: true }],
    crafter: { rank: "APPRENTICE", occupation: "CRAFTING", username: "Crafter" },
  };
  Object.assign(client.api.occupation.getCraftableItems, {
    useQuery: () => ({
      data: [
        {
          id: "rare-sword",
          name: "Rare Sword",
          rarity: "RARE",
          itemType: "WEAPON",
          craftingOutputQuantity: 1,
          craftingRequirements: [
            { id: "iron", quantity: 1, requirementItem: { name: "Iron" } },
          ],
        },
      ],
    }),
  });
  const view = render(<CraftForMe crafterId="crafter" />);
  fireEvent.click(screen.getByRole("button", { name: "Craft for Me" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Recipe" }));
  fireEvent.click(screen.getByRole("option", { name: /Rare Sword/ }));
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  query.data.crafter!.rank = "NOVICE";
  view.rerender(<CraftForMe crafterId="crafter" />);
  expect(
    (screen.getByRole("button", { name: "Submit request" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(screen.queryByText(/Service fee:/)).toBeNull();
  expect(screen.getByRole("combobox", { name: "Recipe" }).textContent).toContain(
    "Search the recipe book",
  );
});
