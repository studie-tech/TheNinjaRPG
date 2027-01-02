import { afterEach, beforeAll, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import { useEffect } from "react";
import * as client from "@/app/_trpc/client";
import * as contentBox from "@/layout/ContentBox";
import * as itemsMenu from "@/layout/items/ItemsMenu";
import * as itemsWorkspace from "@/layout/items/ItemsWorkspace";
import type { MyItemsScreen as MyItemsScreenComponent } from "@/screens/items/MyItemsScreen";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let query = "";
let sector = 1;
let homeType = "NONE";
let owned: unknown[] = [];
let menu: Parameters<typeof itemsMenu.ItemsMenu>[0] | undefined;
/** The mode each opened workspace started in; a new entry means it opened anew. */
let openedIn: string[] = [];
const Opened = ({ mode }: { mode: string }) => {
  // Once per opening: a workspace that stays and gets another mode adds nothing.
  useEffect(() => void openedIn.push(mode), []);
  return null;
};
let home: Parameters<typeof itemsWorkspace.ItemsWorkspace>[0]["home"];
let MyItemsScreen: typeof MyItemsScreenComponent;

beforeAll(async () => {
  // Repairs keep the kit procedures they find when they load, so other suites rendering
  // them after this one need stubs there.
  const procedure = { useMutation: () => ({ mutate: vi.fn(), isPending: false }) };
  const spy = vi.spyOn(client, "api" as never);
  Object.assign(spy, {
    item: { useRepairAll: procedure, useRepairItem: procedure },
  });
  ({ MyItemsScreen } = await import("@/screens/items/MyItemsScreen"));
  vi.restoreAllMocks();
});

beforeEach(() => {
  installBrowserGlobals();
  query = "";
  sector = 1;
  homeType = "NONE";
  owned = [];
  menu = undefined;
  openedIn = [];
  vi.spyOn(navigation, "useSearchParams").mockImplementation(
    () => new URLSearchParams(query) as never,
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    item: testApi.item,
    blackmarket: testApi.blackmarket,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(
    () =>
      ({
        data: {
          userId: "items-view-user",
          homeType,
          status: "AWAKE",
          sector,
          village: { sector: 1 },
          reputationPoints: 0,
        },
        timeDiff: 0,
      }) as never,
  );
  vi.spyOn(contentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(itemsMenu, "ItemsMenu").mockImplementation((props) => {
    menu = props;
    return null;
  });
  vi.spyOn(itemsWorkspace, "ItemsWorkspace").mockImplementation(
    ({ initialMode = "gear", renderMenu, ...props }) => {
      home = props.home;
      return (
        <div>
          <Opened mode={initialMode} />
          {renderMenu?.(initialMode)}
          <p data-testid="storage-note">{props.home?.note}</p>
        </div>
      );
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
  window.localStorage.clear();
});

const mount = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const trpcClient = fakeTrpcClient((path) => {
    if (path === "item.getUserItemsWithVariants") return owned;
    throw new Error(`Unexpected procedure ${path}`);
  });
  const page = () => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <MyItemsScreen />
    </TrpcTestProviders>
  );
  const view = render(page());
  return { queryClient, rerender: () => view.rerender(page()) };
};

it("opens on storage from its link and on the gear otherwise", async () => {
  query = "view=home";
  const { queryClient, rerender } = mount();
  try {
    await waitFor(() => expect(openedIn.at(-1)).toBe("home"));
    expect(menu).toMatchObject({ mode: "home", canReachStorage: true });
    // Selecting in storage makes it the active list, which must not outlast its view.
    act(() => home?.onPlaceChange("home"));
    expect(home?.place).toBe("home");
    query = "";
    rerender();
    await waitFor(() => expect(openedIn.at(-1)).toBe("gear"));
    expect(home?.place).toBe("backpack");
  } finally {
    queryClient.clear();
  }
});

it("still opens on storage away from home, where nothing stored can merge", async () => {
  query = "view=home";
  sector = 2;
  const { queryClient } = mount();
  try {
    await waitFor(() => expect(openedIn.at(-1)).toBe("home"));
    expect(menu).toMatchObject({ mode: "home", canReachStorage: false });
  } finally {
    queryClient.clear();
  }
});

/** A stack kept at home. */
const stored = (itemType: string) => ({
  id: `stored-${itemType}`,
  itemId: itemType,
  quantity: 1,
  storedAtHome: true,
  equipped: "NONE",
  craftingFinishedAt: null,
  imbuements: [],
  item: { id: itemType, name: itemType, itemType, slot: "NONE", stackSize: 1 },
});

it("says where stored furniture is, with a link while the player is home", async () => {
  owned = [stored("FURNITURE")];
  const { queryClient, rerender } = mount();
  try {
    const note = await screen.findByTestId("storage-note");
    expect(note.textContent).toBe(
      "Your furniture is on the Home page, under Decorate.",
    );
    expect(note.querySelector("a")?.getAttribute("href")).toBe("/home");
    // Away from the home village the Home page lists no furniture.
    sector = 2;
    rerender();
    await waitFor(() => expect(note.querySelector("a")).toBeNull());
    expect(note.textContent).toContain("Your furniture is on the Home page");
  } finally {
    queryClient.clear();
  }
});

it("offers the room of a new home as soon as the profile knows it", async () => {
  const carried = { ...stored("WEAPON"), id: "carried", storedAtHome: false };
  owned = [
    ...Array.from({ length: 15 }, (_, index) => ({
      ...stored("WEAPON"),
      id: `sword-${index}`,
    })),
    carried,
  ];
  const { queryClient, rerender } = mount();
  try {
    await waitFor(() => expect(home?.count).toBe(15));
    expect(home?.blockReason(carried.id, true)).toBeTruthy();
    const tentCapacity = home!.capacity;
    homeType = "STUDIO_APARTMENT";
    rerender();
    expect(home!.capacity).toBeGreaterThan(tentCapacity);
    expect(home?.blockReason(carried.id, true)).toBeNull();
    expect(home?.planMove([carried.id], true, 10).userItemIds).toEqual([carried.id]);
  } finally {
    queryClient.clear();
  }
});

it("leaves the furniture note out while no furniture is stored", async () => {
  owned = [stored("MATERIAL")];
  const { queryClient } = mount();
  try {
    expect((await screen.findByTestId("storage-note")).textContent).toBe("");
  } finally {
    queryClient.clear();
  }
});
