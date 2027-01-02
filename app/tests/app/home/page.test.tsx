import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setDefaultTimeout,
  vi,
} from "bun:test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import type { ComponentProps } from "react";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import HomePage from "@/app/[shell]/home/page";
import * as dialogComponents from "@/components/ui/dialog";
import {
  HomeTypeDetails,
  IMG_HOME_KITCHEN,
  MAP_WAKE_ISLAND_SECTOR,
} from "@/drizzle/constants";
import * as characterSprites from "@/hooks/characterSprites";
import * as gameScene from "@/hooks/game-scene";
import * as sleep from "@/hooks/sleep";
import * as ContentBox from "@/layout/ContentBox";
import * as Kitchen from "@/layout/Kitchen";
import * as Link from "@/layout/Link";
import * as Farm from "@/layout/OccupationFarming";
import * as SystemIntroBanner from "@/layout/SystemIntroBanner";
import { getFarmNotifications } from "@/libs/farming";
import { getHomePieceBounds, type HomeFurniture } from "@/libs/home";
import * as toast from "@/libs/toast";
import * as UserContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";
import { stubSceneImages } from "../../setup/homeScene";
import {
  clickAfterPause,
  passTime,
  pressBesideDialog,
  waitOutSecondPress,
} from "../../setup/secondPress";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

// Real dialogs, focus and query refreshes need an integration-test budget.
setDefaultTimeout(20_000);

type Home = NonNullable<RouterOutputs["home"]["getUserHome"]>;
type Items = RouterOutputs["item"]["getUserItems"];
type Draft = RouterInputs["home"]["saveFurnitureLayout"];

const furniture: HomeFurniture[] = [
  {
    id: "owned-bed",
    itemId: "home-bed",
    name: "Bed",
    image: "/images/home/furniture/bed.webp",
    width: 34,
    groundAnchor: 91.1,
    action: "sleep",
    isFloor: false,
    quantity: 1,
    views: {},
  },
  {
    id: "owned-armory",
    itemId: "home-armory",
    name: "Armory",
    image: "/images/home/furniture/armory.webp",
    width: 24,
    groundAnchor: 95.8,
    action: "storage",
    isFloor: false,
    quantity: 1,
    views: {},
  },
  {
    id: "owned-kitchen",
    itemId: "home-kitchen",
    name: "Kitchen",
    image: "/images/home/furniture/kitchen.webp",
    width: 32,
    groundAnchor: 89.1,
    action: "kitchen",
    isFloor: false,
    quantity: 1,
    views: {},
  },
];
/** Free ground in every home these tests use, so opening the editor moves nothing. */
const layout = [
  { id: "owned-bed", x: 30, y: 25, rotation: 0 as const },
  { id: "owned-armory", x: 78, y: 20, rotation: 0 as const },
  { id: "owned-kitchen", x: 50, y: 57, rotation: 0 as const },
];
const rug: HomeFurniture = {
  id: "owned-rug",
  itemId: "custom-rug",
  name: "Woven Rug",
  image: "/custom-rug.webp",
  width: 25,
  groundAnchor: 88.5,
  action: null,
  isFloor: true,
  quantity: 1,
  views: {},
};

const basics = furniture.map((piece, index) => ({
  ...piece,
  itemId: ["home-sleeping-mat", "home-storage-box", "home-kitchen-utensils"][index]!,
  name: ["Sleeping Mat", "Storage Box", "Kitchen Utensils"][index]!,
}));
const ownedItems = basics.map((piece) => ({
  id: piece.id,
  itemId: piece.itemId,
  quantity: 1,
  level: 1,
  storedAtHome: true,
  equipped: "NONE",
  item: {
    id: piece.itemId,
    name: piece.name,
    image: piece.image,
    itemType: "FURNITURE",
    slot: "NONE",
    rarity: "COMMON",
    hidden: false,
  },
})) as unknown as Items;
const essentialHome: Home = {
  homeType: "NONE",
  biome: "ground",
  regen: HomeTypeDetails.NONE.regen,
  storage: HomeTypeDetails.NONE.storage,
  furniture: basics,
  furnitureRevision: 3,
  styles: [],
  isPublic: false,
  layout: [...layout],
};

/** An inventory row for a piece the player carries. */
const carriedRow = (piece: HomeFurniture) =>
  ({
    ...ownedItems[0]!,
    id: piece.id,
    itemId: piece.itemId,
    storedAtHome: false,
    item: {
      ...ownedItems[0]!.item,
      id: piece.itemId,
      name: piece.name,
      image: piece.image,
    },
  }) as Items[number];
const pippin = { id: "pippin", name: "Pippin", avatar: "/pippin.webp" };
const miso = { id: "miso", name: "Miso", avatar: "/miso.webp" };
const homeKey = getQueryKey(testApi.home.getUserHome, undefined, "query");
const itemKey = getQueryKey(testApi.item.getUserItems, undefined, "query");

/** The page keeps the first window it loaded, so the stubs of earlier tests stay in use. */
const kitchens: { mockImplementation: (stub: typeof Kitchen.default) => unknown }[] =
  [];
const farms: { mockImplementation: (stub: typeof Farm.default) => unknown }[] = [];

/** What the server says about an ordinary home, by procedure. */
const ordinaryAnswers: Record<string, unknown> = {
  "home.getUserHome": essentialHome,
  "home.getAvailableUpgrades": [],
  "home.getHomeRequests": [],
  "item.getUserItems": ownedItems,
  "pets.getCollection": { pets: [], activePetId: null },
  // Names for the details of an item.
  "bloodline.getAllNames": [],
  "sageMode.getAllNames": [],
};

let searchParams: URLSearchParams;
let replaceRoute: ReturnType<typeof vi.fn>;
let pushRoute: ReturnType<typeof vi.fn>;
let toggleSleep: ReturnType<typeof vi.fn>;
let queryClient: QueryClient;
let unexpected: string[];
/** Who is at home, and whether it is theirs. */
let residence: {
  userData: Record<string, unknown>;
  access: boolean;
  ownVillage: boolean;
};

beforeEach(() => {
  installBrowserGlobals({
    // A frame that takes time lets a fake clock pass the scene's endless frame loop.
    animationFrame: (callback) =>
      Number(setTimeout(() => callback(performance.now()), 16)),
  });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  unexpected = [];
  residence = {
    userData: {
      userId: "home-test-user",
      homeType: "NONE",
      status: "AWAKE",
      autoWakeUp: false,
      battleId: null,
      money: 1000,
      sector: 1,
      village: { sector: 1 },
    },
    access: true,
    ownVillage: true,
  };
  searchParams = new URLSearchParams();
  replaceRoute = vi.fn((href: string) => {
    searchParams = new URLSearchParams(href.split("?")[1]);
  });
  pushRoute = vi.fn();
  toggleSleep = vi.fn();
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    replace: replaceRoute,
    push: pushRoute,
  } as never);
  vi.spyOn(navigation, "useSearchParams").mockImplementation(
    () => searchParams as never,
  );
  // Fresh tRPC hooks preserve real mutation lifecycles despite other suites' shared API mocks.
  Object.assign(vi.spyOn(client, "api" as never), {
    home: testApi.home,
    item: testApi.item,
    pets: testApi.pets,
    farming: testApi.farming,
    bloodline: testApi.bloodline,
    sageMode: testApi.sageMode,
    jutsu: testApi.jutsu,
    skillTree: testApi.skillTree,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(UserContext, "useRequireInVillage").mockImplementation(
    () => residence as never,
  );
  // Storage controls require the authenticated profile independently of village access.
  mockUserContextValue({ data: { userId: "home-test-user", role: "USER" } } as never);
  vi.spyOn(sleep, "useSleepToggle").mockReturnValue({
    toggleSleep,
    isTogglingSleep: false,
  } as never);
  // The test browser has no WebGL to draw the figure with.
  vi.spyOn(characterSprites, "useCharacterCatalogLoader").mockReturnValue((() =>
    Promise.resolve({})) as never);
  vi.spyOn(gameScene, "useGameScene").mockReturnValue({
    scene: { current: null },
    error: false,
    isReady: false,
  });
  // The page is under test, not its one-time intro banner and its profile mutation.
  vi.spyOn(SystemIntroBanner, "SystemIntroBanner").mockImplementation(() => null);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  stubSceneImages();
  vi.spyOn(Link, "default").mockImplementation(({ children, href }) => (
    <a href={String(href)}>{children}</a>
  ));
  kitchens.push(vi.spyOn(Kitchen, "default"));
  farms.push(vi.spyOn(Farm, "default"));
  for (const kitchen of kitchens)
    kitchen.mockImplementation(({ image }) => <p>Kitchen recipes on {image}</p>);
  for (const farm of farms) farm.mockImplementation(() => <p>Farm plots</p>);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.useRealTimers();
  cleanup();
  await flushRadixFocus();
  queryClient.clear();
  onlineManager.setOnline(true);
  window.history.replaceState(null, "", window.location.pathname);
  restoreBrowserGlobals();
  vi.restoreAllMocks();
  // A forgotten answer would otherwise only look like a failed request.
  expect(unexpected).toEqual([]);
});

/**
 * Render the residence with its ordinary answers, or the given ones: a value, or a function
 * that gets the input and how often it was asked, and may wait or throw.
 */
const mountHome = (answers: Record<string, unknown> = {}) => {
  const asked: string[] = [];
  /** How often a procedure was called. */
  const count = (path: string) => asked.filter((other) => other === path).length;
  const known = { ...ordinaryAnswers, ...answers };
  const trpcClient = fakeTrpcClient((path, input) => {
    asked.push(path);
    if (!(path in known)) unexpected.push(path);
    const answer = known[path];
    return typeof answer === "function" ? answer(input, count(path)) : answer;
  });
  const page = () => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <HomePage />
    </TrpcTestProviders>
  );
  const view = render(page());
  const button = (name: string | RegExp) =>
    view.getByRole("button", { name }) as HTMLButtonElement;
  return {
    view,
    button,
    press: (name: string | RegExp) => fireEvent.click(button(name)),
    /** The controls along the lower edge, apart from furniture with the same function. */
    dock: (name: string) =>
      within(view.getByRole("group", { name: "Home actions" })).getByRole("button", {
        name: new RegExp(`^${name}`),
      }) as HTMLButtonElement,
    count,
    asked,
    rerender: () => view.rerender(page()),
  };
};
type Mounted = ReturnType<typeof mountHome>;

const decorate = async ({ view }: Mounted) => {
  fireEvent.click(await view.findByRole("button", { name: "Decorate" }));
  await view.findByRole("button", { name: SAVE });
};
/** The list of furniture opens from the editor's drawer. */
const openFurniture = async (home: Mounted) => {
  await decorate(home);
  home.press("To backpack");
  return within(home.view.getByRole("dialog", { name: "Your furniture" }));
};
const closeDialog = (dialog: ReturnType<typeof within>) =>
  clickAfterPause(dialog.getAllByRole("button", { name: "Close" })[0]!);

/** Compared outside the matcher, which would print the whole page for each early look. */
const expectFocus = (control: HTMLElement) =>
  waitFor(() => expect(document.activeElement === control).toBe(true));

const SAVE = /save layout/i;
const MANAGE = /manage home/i;
/** A furniture tile by its name, apart from the piece's controls in the scene. */
const tileOf = (name: string) => new RegExp(`${name}\\s*Common`);
const position = ({ style }: HTMLElement) => [style.left, style.top];

describe("furniture list", () => {
  it.each([false, true])(
    "reads the inventory again when it missed newly granted furniture (cached before: %s)",
    async (hasCachedInventory) => {
      const homeReady = deferred();
      const inventoryReady = deferred();
      const pregrantRead = deferred();
      if (hasCachedInventory) {
        queryClient.setQueryData(itemKey, []);
        await queryClient.invalidateQueries({ queryKey: itemKey });
      }
      let reads = 0;
      const home = mountHome({
        "home.getUserHome": async () => {
          await homeReady.promise;
          return essentialHome;
        },
        "item.getUserItems": async () => {
          if (++reads === 1) {
            if (hasCachedInventory) await pregrantRead.promise;
            return [];
          }
          await inventoryReady.promise;
          return ownedItems;
        },
      });
      await waitFor(() => expect(queryClient.getQueryData<Items>(itemKey)).toEqual([]));
      expect(reads).toBe(1);
      await act(async () => homeReady.resolve());
      await waitFor(() => expect(reads).toBe(2));
      const furnitureWindow = await openFurniture(home);
      expect(furnitureWindow.getByText("Loading your furniture")).toBeTruthy();
      expect(furnitureWindow.queryByRole("list", { name: "Furniture" })).toBeNull();
      await act(async () => inventoryReady.resolve());
      const list = within(
        await furnitureWindow.findByRole("list", { name: "Furniture" }),
      );
      for (const piece of basics)
        expect(list.getByRole("button", { name: tileOf(piece.name) })).toBeTruthy();
      expect(furnitureWindow.getByText("3 at home")).toBeTruthy();
      // The answer from before the grant arrives last and must not win.
      await act(async () => pregrantRead.resolve());
      expect(queryClient.getQueryData<Items>(itemKey)).toEqual(ownedItems);
      expect(reads).toBe(2);
      expect(home.count("home.getUserHome")).toBe(1);
    },
  );

  it.each([false, true])(
    "reads each list no more than needed (furniture stays missing: %p)",
    async (isMissing) => {
      const home = mountHome({
        "item.getUserItems": (_input: unknown, nth: number) =>
          isMissing && nth <= 2 ? [] : ownedItems,
      });
      const furnitureWindow = await openFurniture(home);
      if (isMissing) {
        expect((await furnitureWindow.findByRole("alert")).textContent).toContain(
          "Unable to load your furniture.",
        );
        expect(furnitureWindow.queryByRole("list", { name: "Furniture" })).toBeNull();
      } else expect(await furnitureWindow.findByText("3 at home")).toBeTruthy();
      // New result objects and furniture ordering must not restart the same missing-ID refresh.
      await act(async () => {
        queryClient.setQueryData(homeKey, {
          ...essentialHome,
          furniture: [...basics].reverse(),
        });
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      });
      expect(home.count("item.getUserItems")).toBe(isMissing ? 2 : 1);
      expect(home.count("home.getUserHome")).toBe(1);
      if (!isMissing) return;
      clickAfterPause(furnitureWindow.getByRole("button", { name: "Try again" }));
      expect(await furnitureWindow.findByText("3 at home")).toBeTruthy();
      expect(home.count("item.getUserItems")).toBe(3);
      expect(home.count("home.getUserHome")).toBe(2);
    },
  );

  it("lists only furniture, says where each piece is and stores a carried one", async () => {
    const chair = { ...rug, id: "owned-chair", itemId: "chair", name: "Red Chair" };
    const chairRow = carriedRow(chair);
    const scroll = carriedRow({ ...rug, id: "scroll", name: "Travel Scroll" });
    let isRefused = true;
    const toggled: unknown[] = [];
    const home = mountHome({
      "home.getUserHome": { ...essentialHome, furniture: [...basics, chair] },
      "item.getUserItems": [
        ...ownedItems,
        // The inventory names the base piece; the home knows the look chosen for it.
        {
          ...chairRow,
          item: {
            ...chairRow.item,
            name: "Chair",
            furnitureData: { action: "sleep", isFloor: false },
            requiredLevel: 7,
            canBeTraded: true,
          },
        },
        { ...scroll, item: { ...scroll.item, itemType: "CONSUMABLE" } },
      ],
      "home.toggleStoreItem": (input: unknown) => {
        toggled.push(input);
        return isRefused
          ? { success: false, message: "Your home furniture storage is full" }
          : {
              success: true,
              message: "Item stored in your home.",
              storedAtHome: true,
              movedUserItemIds: [chair.id],
              inventoryChanges: [],
            };
      },
    });
    const { view } = home;
    const furnitureWindow = await openFurniture(home);
    const list = within(
      await furnitureWindow.findByRole("list", { name: "Furniture" }),
    );
    expect(furnitureWindow.getByText("3 at home, 1 carried")).toBeTruthy();
    expect(list.getAllByRole("listitem")).toHaveLength(4);
    expect(list.queryByRole("button", { name: tileOf("Travel Scroll") })).toBeNull();
    expect(list.getAllByText("Placed")).toHaveLength(3);
    const tile = list.getByRole("button", { name: tileOf("Red Chair") });
    expect(within(tile).getByText("Carried")).toBeTruthy();

    waitOutSecondPress();
    fireEvent.click(tile);
    const dialog = within(view.getByRole("dialog", { name: "Red Chair" }));
    // The second tap of a double tap on the tile moves nothing and does not close the piece.
    fireEvent.click(dialog.getByRole("button", { name: "Put away" }));
    expect(toggled).toEqual([]);
    await pressBesideDialog();
    expect(view.getByRole("dialog", { name: "Red Chair" })).toBeTruthy();
    waitOutSecondPress();
    expect(dialog.getByText("In your backpack")).toBeTruthy();
    // What the piece does and whether it can be traded show before it is moved.
    const details = dialog.getByRole("region", { name: "Item details" });
    expect(details.textContent).toContain("Home action: Sleep");
    expect(details.textContent).toContain("Required Level: 7");
    expect(details.textContent).toContain("Can be Traded: yes");
    // The window names the piece, so its details need no heading line of their own.
    expect(details.querySelector("h3, hr")).toBeNull();
    expect(within(details).queryByRole("link")).toBeNull();
    await act(async () => {
      fireEvent.click(dialog.getByRole("button", { name: "Put away" }));
    });
    // A refusal keeps the piece open for another try.
    await waitFor(() => expect(toast.showMutationToast).toHaveBeenCalled());
    expect(view.getByRole("dialog", { name: "Red Chair" })).toBeTruthy();
    isRefused = false;
    await waitFor(() =>
      expect(dialog.getByRole("button", { name: "Put away" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
    fireEvent.click(dialog.getByRole("button", { name: "Put away" }));
    await waitFor(() =>
      expect(view.queryByRole("dialog", { name: "Red Chair" })).toBeNull(),
    );
    expect(toggled).toEqual([{ userItemId: chair.id }, { userItemId: chair.id }]);
    expect(await furnitureWindow.findByText("4 at home")).toBeTruthy();
    const moved = furnitureWindow.getByRole("button", { name: tileOf("Red Chair") });
    await expectFocus(moved);

    clickAfterPause(
      furnitureWindow.getByRole("button", { name: tileOf("Sleeping Mat") }),
    );
    const mat = within(view.getByRole("dialog", { name: "Sleeping Mat" }));
    expect(mat.getByText("Placed in a room")).toBeTruthy();
  });

  it("leaves out furniture that is still being crafted", async () => {
    const crafted = (name: string, finishedIn: number) => ({
      ...carriedRow({ ...rug, id: name, itemId: name, name }),
      craftingFinishedAt: new Date(Date.now() + finishedIn),
    });
    const home = mountHome({
      "item.getUserItems": [
        ...ownedItems,
        crafted("Finished Chair", -60_000),
        crafted("Unfinished Chair", 60_000),
      ],
    });
    const furnitureWindow = await openFurniture(home);
    expect(
      await furnitureWindow.findByRole("button", { name: tileOf("Finished Chair") }),
    ).toBeTruthy();
    expect(
      furnitureWindow.queryByRole("button", { name: tileOf("Unfinished Chair") }),
    ).toBeNull();
    expect(furnitureWindow.getByText("3 at home, 1 carried")).toBeTruthy();
  });

  it("tags a piece that is carried but keeps its spot as carried", async () => {
    const home = mountHome({
      "item.getUserItems": [
        { ...ownedItems[0]!, storedAtHome: false },
        ...ownedItems.slice(1),
      ],
    });
    const furnitureWindow = await openFurniture(home);
    const tile = await furnitureWindow.findByRole("button", {
      name: tileOf("Sleeping Mat"),
    });
    expect(within(tile).getByText("Carried")).toBeTruthy();
    expect(within(tile).queryByText("Placed")).toBeNull();
  });

  it("says why a piece reserved in a trade cannot be stored", async () => {
    const home = mountHome({
      "item.getUserItems": [
        { ...ownedItems[0]!, storedAtHome: false, isInAuction: true },
        ...ownedItems.slice(1),
      ],
    });
    const furnitureWindow = await openFurniture(home);
    clickAfterPause(
      await furnitureWindow.findByRole("button", { name: tileOf("Sleeping Mat") }),
    );
    const dialog = within(home.view.getByRole("dialog", { name: "Sleeping Mat" }));
    expect(dialog.getByText("Reserved in an auction or trade offer")).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Put away" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("shows a carried piece as stored after a downgrade removed its room", async () => {
    let current: Home = {
      ...essentialHome,
      homeType: "TOWN_HOUSE",
      furniture: [...basics, rug],
      layout: [...layout, { id: rug.id, x: 50, y: 50, rotation: 0, room: "room-1" }],
    };
    let items: Items = [...ownedItems, carriedRow(rug)];
    const bought: unknown[] = [];
    const home = mountHome({
      "home.getUserHome": () => current,
      "item.getUserItems": () => items,
      "home.getAvailableUpgrades": [
        {
          type: "TWO_BED_HOUSE",
          ...HomeTypeDetails.TWO_BED_HOUSE,
          isUpgrade: false,
          upgradeCost: 0,
          downgradeRefund: 100,
        },
      ],
      "home.upgradeHome": (input: unknown) => {
        bought.push(input);
        current = {
          ...current,
          homeType: "TWO_BED_HOUSE",
          layout: [...layout],
          furnitureRevision: 4,
        };
        items = [...ownedItems, { ...carriedRow(rug), storedAtHome: true }];
        return { success: true, message: "Downgraded" };
      },
    });
    fireEvent.click(await home.view.findByRole("button", { name: MANAGE }));
    const management = within(
      home.view.getByRole("dialog", { name: "Home Management" }),
    );
    await act(async () => {
      fireEvent.mouseDown(management.getByRole("tab", { name: "Downgrades" }), {
        button: 0,
      });
    });
    clickAfterPause(management.getByRole("button", { name: "Downgrade" }));
    await waitFor(() => expect(home.count("item.getUserItems")).toBe(2));
    expect(bought).toEqual([{ homeType: "TWO_BED_HOUSE" }]);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    closeDialog(management);
    const furnitureWindow = await openFurniture(home);
    expect(furnitureWindow.getByText("4 at home")).toBeTruthy();
    const tile = furnitureWindow.getByRole("button", { name: tileOf(rug.name) });
    expect(within(tile).queryByText("Carried")).toBeNull();
    expect(within(tile).queryByText("Placed")).toBeNull();
  });
});

describe("doors to other pages", () => {
  it("opens storage on the Items page from the piece and from the dock", async () => {
    const { view, dock } = mountHome();
    fireEvent.click(
      await view.findByRole("button", { name: "Storage Box: Open storage" }),
    );
    fireEvent.click(dock("Storage"));
    expect(pushRoute.mock.calls).toEqual([["/items?view=home"], ["/items?view=home"]]);
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it.each([true, false])(
    "sends the storage deep link to the Items page once access is known (own village: %s)",
    async (ownVillage) => {
      searchParams = new URLSearchParams("panel=storage");
      residence = { ...residence, access: false, ownVillage };
      const { rerender } = mountHome();
      expect(replaceRoute).not.toHaveBeenCalled();
      residence = { ...residence, access: true };
      rerender();
      // Replacing keeps the link itself out of the history, so going back leaves storage.
      await waitFor(() =>
        expect(replaceRoute.mock.calls).toEqual([["/items?view=home"]]),
      );
      expect(pushRoute).not.toHaveBeenCalled();
    },
  );

  it("leads back to the village without an earlier page of the game", async () => {
    const { view, press } = mountHome();
    await view.findByRole("button", { name: "Decorate" });
    press("Back");
    expect(pushRoute.mock.calls).toEqual([["/village"]]);
  });

  it("shows every pet, says which one is with the player and leads to its own page", async () => {
    const { view, press } = mountHome({
      "pets.getCollection": { pets: [pippin, miso], activePetId: "pippin" },
      "pets.getPet": () => ({ pets: [], feedMeals: [], canFeed: false }),
    });
    const portraits = within(await view.findByRole("list", { name: "Your pets" }));
    expect(portraits.getAllByRole("button")).toHaveLength(2);
    for (const [pet, isWithPlayer] of [
      [pippin, true],
      [miso, false],
    ] as const) {
      fireEvent.click(
        portraits.getByRole("button", { name: new RegExp(`^${pet.name}`) }),
      );
      const card = within(view.getByRole("region", { name: pet.name }));
      expect(!!card.queryByText("With you")).toBe(isWithPlayer);
      expect(!!card.queryByRole("button", { name: "Take along" })).toBe(!isWithPlayer);
      press("Train and more");
      expect(pushRoute).toHaveBeenLastCalledWith(`/profile?tab=pet&petId=${pet.id}`);
    }
  });

  it.each([
    { status: "AWAKE", travel: true },
    { status: "ASLEEP", autoWakeUp: true, travel: true },
    { status: "HOSPITALIZED", autoWakeUp: true, travel: true },
    { status: "ASLEEP", travel: false },
    { status: "AWAKE", battleId: "battle", travel: false },
    { status: "AWAKE", sector: MAP_WAKE_ISLAND_SECTOR, sanctuary: true },
  ])("leads a player without a pet to the sanctuary: %o", async (state) => {
    const { travel = false, sanctuary = false, ...user } = state;
    residence.userData = { ...residence.userData, ...user };
    const { view } = mountHome();
    fireEvent.click(await view.findByRole("button", { name: "Get a pet" }));
    const hint = within(view.getByRole("region", { name: "Get a pet" }));
    expect(
      hint.getByText(
        /Meet your first companion at the Bondkeeper Sanctuary on Wake Island/,
      ),
    ).toBeTruthy();
    expect(
      hint.queryAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(
      sanctuary
        ? ["/pets"]
        : travel
          ? [`/travel?sector=${MAP_WAKE_ISLAND_SECTOR}`]
          : [],
    );
    expect(!!hint.queryByText("You must be awake and out of battle to travel.")).toBe(
      !travel && !sanctuary,
    );
  });

  it("says that pets are loading, and why they are missing, with another try", async () => {
    const answered = deferred();
    let isBroken = true;
    const { view, press } = mountHome({
      "pets.getCollection": async () => {
        await answered.promise;
        if (isBroken) throw new Error("The kennel is closed.");
        return { pets: [miso], activePetId: null };
      },
    });
    expect(await view.findByText("Loading your pets")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Get a pet" })).toBeNull();
    await act(async () => answered.resolve());
    fireEvent.click(await view.findByRole("button", { name: /^Your pets/ }));
    expect(view.getByRole("alert").textContent).toBe("The kennel is closed.");
    // Whoever already has pets is not sent off to get a first one.
    expect(view.queryByText(/first companion/)).toBeNull();
    isBroken = false;
    press("Try again");
    const portraits = within(await view.findByRole("list", { name: "Your pets" }));
    expect(portraits.getByRole("button", { name: /^Miso/ })).toBeTruthy();
    expect(view.queryByRole("alert")).toBeNull();
  });
});

it.each(["their home", "a failed read of it", "nothing"])(
  "asks for nothing of the owner's and shows none of it to a guest, with %s remembered",
  async (remembered) => {
    residence = {
      ...residence,
      userData: { ...residence.userData, sector: 2 },
      ownVillage: false,
    };
    if (remembered === "a failed read of it")
      await queryClient
        .fetchQuery({ queryKey: homeKey, queryFn: () => Promise.reject(new Error()) })
        .catch(() => undefined);
    if (remembered === "their home") {
      queryClient.setQueryData(homeKey, essentialHome);
      queryClient.setQueryData(itemKey, []);
      queryClient.setQueryData(
        getQueryKey(testApi.pets.getCollection, undefined, "query"),
        { pets: [pippin], activePetId: "pippin" },
      );
    }
    const { view, button, dock, asked } = mountHome();
    expect(await view.findByText("Your storage is in your own village.")).toBeTruthy();
    expect(asked).toEqual([]);
    for (const name of [
      MANAGE,
      "Decorate",
      /^Visitors/,
      /Pippin/,
      "Get a pet",
      /^Storage Box/,
      "Retry",
    ])
      expect(view.queryByRole("button", { name })).toBeNull();
    // Its name would go on with how full the storage is.
    expect(button("Storage").disabled).toBe(true);
    fireEvent.click(dock("Sleep"));
    expect(toggleSleep.mock.calls).toEqual([["AWAKE"]]);
  },
);

it.each([
  { status: "AWAKE", label: "Sleep", isAble: true },
  { status: "ASLEEP", label: "Wake up", isAble: true },
  { status: "HOSPITALIZED", label: "Sleep", isAble: false },
])("offers $label to a player who is $status: $isAble", async (state) => {
  residence.userData = { ...residence.userData, status: state.status };
  const { view, dock } = mountHome();
  const bed = (await view.findByRole("button", {
    name: /^Sleeping Mat/,
  })) as HTMLButtonElement;
  for (const control of [dock(state.label), bed]) {
    expect(control.disabled).toBe(!state.isAble);
    fireEvent.click(control);
  }
  expect(toggleSleep.mock.calls).toEqual(
    state.isAble ? [[state.status], [state.status]] : [],
  );
});

describe("the page's own numbers", () => {
  const structures = [{ level: 5, sleepRegenPerLvl: 1 }];

  it.each([
    { homeType: "NONE", status: "AWAKE", text: "Normal regen sleeping" },
    { homeType: "NONE", status: "ASLEEP", text: "Asleep" },
    { homeType: "NONE", structures, status: "AWAKE", text: "+5% regen sleeping" },
    { homeType: "PALACE", status: "AWAKE", text: "+300 regen sleeping" },
    {
      homeType: "PALACE",
      structures,
      status: "ASLEEP",
      text: "Asleep, +300, +5% regen",
    },
  ] as const)("tells what sleeping here adds: $text", async (state) => {
    residence.userData = {
      ...residence.userData,
      homeType: state.homeType,
      status: state.status,
      village: {
        sector: 1,
        structures: "structures" in state ? state.structures : [],
      },
    };
    const { view } = mountHome({
      "home.getUserHome": { ...essentialHome, homeType: state.homeType },
    });
    expect(await view.findByText(state.text)).toBeTruthy();
  });

  it("counts everything the Items page counts in home storage", async () => {
    const stored = (id: string, itemType: string) => ({
      ...ownedItems[0]!,
      id,
      item: { ...ownedItems[0]!.item, id, name: id, itemType },
    });
    const { view, dock } = mountHome({
      "item.getUserItems": [
        ...ownedItems,
        stored("sword", "WEAPON"),
        stored("ore", "MATERIAL"),
        stored("stew", "MEAL"),
        { ...stored("shield", "ARMOR"), storedAtHome: false },
      ],
    });
    await view.findByRole("button", { name: "Decorate" });
    await waitFor(() => expect(dock("Storage").textContent).toContain("3/25"));
  });

  it.each([
    { rank: "JONIN", seenIntros: [], isNew: true },
    { rank: "JONIN", seenIntros: ["kitchen"], isNew: false },
    // The story has not opened the kitchen to a student yet.
    { rank: "STUDENT", seenIntros: [], isNew: false },
  ])("marks an open kitchen the player has not seen: %o", async (state) => {
    const { isNew, ...profile } = state;
    mockUserContextValue({
      data: { userId: "home-test-user", role: "USER", ...profile },
    } as never);
    const { view, dock } = mountHome();
    await view.findByRole("button", { name: "Decorate" });
    expect(dock("Kitchen").textContent?.includes("New")).toBe(isNew);
  });
});

it("shows the look chosen for a piece when the player comes back", async () => {
  let image = "/base-chair.webp";
  const chair = { ...rug, id: "owned-chair", itemId: "chair", isFloor: false };
  const answers = {
    "home.getUserHome": () => ({
      ...essentialHome,
      furniture: [{ ...chair, image }],
      layout: [{ id: chair.id, x: 50, y: 50, rotation: 0 }],
    }),
    "item.getUserItems": [carriedRow(chair)],
  };
  const shows = ({ view }: Mounted, src: string) =>
    !!view.container.querySelector(`img[src="${src}"]`);
  const first = mountHome(answers);
  await waitFor(() => expect(shows(first, "/base-chair.webp")).toBe(true));
  first.view.unmount();
  image = "/red-chair.webp";
  const second = mountHome(answers);
  await waitFor(() => expect(shows(second, "/red-chair.webp")).toBe(true));
  expect(shows(second, "/base-chair.webp")).toBe(false);
});

describe("decorating", () => {
  /** A home whose save can be refused, and whose next reads wait for `refreshed`. */
  const editableHome = (overrides: Partial<Home> = {}) => {
    const refreshed = deferred();
    const server = {
      home: { ...essentialHome, furniture, ...overrides } as Home,
      /** What the server says to the next save; accepted without one. */
      refusal: null as string | null,
      saved: [] as Draft[],
    };
    const answers = {
      "home.getUserHome": async (_input: unknown, nth: number) => {
        if (nth > 1) await refreshed.promise;
        return server.home;
      },
      "home.saveFurnitureLayout": (draft: Draft) => {
        server.saved.push(draft);
        if (server.refusal) return { success: false, message: server.refusal };
        server.home = {
          ...server.home,
          layout: draft.placements,
          furnitureRevision: server.home.furnitureRevision + 1,
        };
        return { success: true, message: "Saved" };
      },
    };
    return { home: mountHome(answers), server, refreshed };
  };
  /** The browser's own words for a request that got no answer. */
  const noAnswer = () => new Error("Failed to fetch");
  const bedIn = ({ button }: Mounted) => button("Move Bed");
  const nudge = (home: Mounted) =>
    fireEvent.keyDown(bedIn(home), { key: "ArrowRight" });

  it.each(["accepted", "refused"])(
    "stays locked until the home is read again after an %s save",
    async (outcome) => {
      const { home, server, refreshed } = editableHome();
      const { view, button, press } = home;
      if (outcome === "refused") server.refusal = "Travel home to decorate.";
      await decorate(home);
      const before = position(bedIn(home));
      nudge(home);
      const moved = position(bedIn(home));
      expect(moved).not.toEqual(before);
      press(SAVE);
      await waitFor(() => expect(home.count("home.getUserHome")).toBe(2));
      expect(
        ((await view.findByRole("button", { name: "Saving…" })) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      for (const name of ["Undo", "Cancel", "Move Bed"])
        expect(button(name).disabled).toBe(true);
      nudge(home);
      press("Cancel");
      expect(position(bedIn(home))).toEqual(moved);
      expect(server.saved).toHaveLength(1);
      expect(server.saved[0]).toMatchObject({
        homeType: "NONE",
        revision: 3,
        styles: [],
      });
      expect(server.saved[0]!.placements).toEqual([
        { id: "owned-bed", x: 32, y: 25, rotation: 0 },
        ...layout.slice(1),
      ]);
      await act(async () => refreshed.resolve());
      if (outcome === "accepted") {
        await waitFor(() =>
          expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull(),
        );
        expect(position(button("Bed: Sleep"))).toEqual(moved);
        return;
      }
      await waitFor(() => expect(button(SAVE).disabled).toBe(false));
      expect(view.getByRole("alert").textContent).toBe("Travel home to decorate.");
      expect(position(bedIn(home))).toEqual(moved);
      nudge(home);
      expect(position(bedIn(home))).not.toEqual(moved);
    },
  );

  it("says why an outdated draft is refused, keeps it, and starts afresh when reopened", async () => {
    const { home, server, refreshed } = editableHome();
    const { view, button, press } = home;
    refreshed.resolve();
    await decorate(home);
    nudge(home);
    const drafted = position(bedIn(home));
    // Another tab has saved meanwhile.
    server.refusal = "Your home changed. Refresh and try again";
    server.home = {
      ...server.home,
      furnitureRevision: 4,
      layout: [{ id: "owned-bed", x: 60, y: 60, rotation: 0 }],
    };
    press(SAVE);
    expect((await view.findByRole("alert")).textContent).toMatch(/home changed/);
    await waitFor(() => expect(button("Cancel").disabled).toBe(false));
    expect(view.getByRole("alert").textContent).toMatch(/home changed/);
    expect(position(bedIn(home))).toEqual(drafted);
    expect(button("Move Kitchen")).toBeTruthy();
    // The same draft would only be refused again.
    expect(button(SAVE).disabled).toBe(true);
    press("Cancel");
    clickAfterPause(button("Discard"));
    await decorate(home);
    expect(view.queryByRole("alert")).toBeNull();
    expect(view.queryByRole("button", { name: "Move Kitchen" })).toBeNull();
    server.refusal = null;
    press(SAVE);
    await waitFor(() =>
      expect(server.saved.map(({ revision }) => revision)).toEqual([3, 4]),
    );
    expect(server.saved[1]!.placements).toEqual([
      { id: "owned-bed", x: 60, y: 60, rotation: 0 },
    ]);
  });

  it("keeps the draft and the reason when the server turns a save away", async () => {
    const home = mountHome({
      "home.getUserHome": { ...essentialHome, furniture },
      "home.saveFurnitureLayout": () => {
        throw new TRPCClientError("Too many saves. Wait a moment.", {
          result: { error: { data: { code: "TOO_MANY_REQUESTS" } } } as never,
        });
      },
    });
    await decorate(home);
    nudge(home);
    const drafted = position(bedIn(home));
    home.press(SAVE);
    expect((await home.view.findByRole("alert")).textContent).toBe(
      "Too many saves. Wait a moment.",
    );
    await waitFor(() => expect(home.button("Cancel").disabled).toBe(false));
    expect(position(bedIn(home))).toEqual(drafted);
    expect(home.view.queryByText("Saved")).toBeNull();
  });

  /** A home whose saves get no answer; they arrive or not, and reads can fail too. */
  const unreliableHome = () => {
    const server = {
      home: { ...essentialHome, furniture } as Home,
      isArriving: true,
      isReadable: true,
      saves: 0,
    };
    const home = mountHome({
      "home.getUserHome": () => {
        if (!server.isReadable) throw noAnswer();
        return server.home;
      },
      "home.saveFurnitureLayout": (draft: Draft) => {
        server.saves++;
        if (server.isArriving)
          server.home = {
            ...server.home,
            layout: draft.placements,
            styles: draft.styles ?? [],
            furnitureRevision: draft.revision + 1,
          };
        throw noAnswer();
      },
    });
    return { home, server };
  };
  const LOST = /connection was lost\. Your changes are still here/;

  it("knows a save that arrived although its answer did not", async () => {
    const { home, server } = unreliableHome();
    await decorate(home);
    nudge(home);
    home.press(SAVE);
    expect(await home.view.findByText("Saved")).toBeTruthy();
    expect(home.view.queryByRole("button", { name: SAVE })).toBeNull();
    expect(home.view.queryByRole("alert")).toBeNull();
    expect(server.saves).toBe(1);
    expect(server.home.layout[0]).toMatchObject({ id: "owned-bed", x: 32 });
  });

  it("says in plain words that a save got lost and can send it again", async () => {
    const { home, server } = unreliableHome();
    server.isArriving = false;
    await decorate(home);
    nudge(home);
    const drafted = position(bedIn(home));
    home.press(SAVE);
    expect((await home.view.findByRole("alert")).textContent).toMatch(LOST);
    await waitFor(() => expect(home.button(SAVE).disabled).toBe(false));
    expect(position(bedIn(home))).toEqual(drafted);
    // The next change makes it old news, and it does not come back.
    home.press("Undo");
    expect(home.view.queryByRole("alert")).toBeNull();
    nudge(home);
    expect(home.view.queryByRole("alert")).toBeNull();
    server.isArriving = true;
    home.press(SAVE);
    expect(await home.view.findByText("Saved")).toBeTruthy();
    expect(server.saves).toBe(2);
  });

  it.each([true, false])(
    "settles a lost save once the home can be read again (arrived: %p)",
    async (isArriving) => {
      const { home, server } = unreliableHome();
      const { view, button, press } = home;
      server.isArriving = isArriving;
      await decorate(home);
      nudge(home);
      const drafted = position(bedIn(home));
      server.isReadable = false;
      press(SAVE);
      const retry = await view.findByRole("button", { name: "Retry" });
      expect(
        view.getByText(/could not be read\. Your changes are still here/),
      ).toBeTruthy();
      expect(position(bedIn(home))).toEqual(drafted);
      server.isReadable = true;
      fireEvent.click(retry);
      if (isArriving) {
        expect(await view.findByText("Saved")).toBeTruthy();
        expect(view.queryByRole("button", { name: SAVE })).toBeNull();
        expect(view.queryByRole("alert")).toBeNull();
        return;
      }
      expect(await view.findByText(LOST)).toBeTruthy();
      await waitFor(() => expect(button(SAVE).disabled).toBe(false));
      expect(position(bedIn(home))).toEqual(drafted);
      expect(view.queryByText("Saved")).toBeNull();
    },
  );

  it.each([true, false])(
    "says at once that a save got lost offline and settles it afterwards (arrived: %p)",
    async (isArriving) => {
      const { home, server } = unreliableHome();
      const { view, button, press } = home;
      server.isArriving = isArriving;
      await decorate(home);
      nudge(home);
      const drafted = position(bedIn(home));
      onlineManager.setOnline(false);
      press(SAVE);
      expect((await view.findByRole("alert")).textContent).toMatch(LOST);
      expect(button("Cancel").disabled).toBe(false);
      // The page still shows the home from before the save, which proves nothing.
      expect(button(SAVE).disabled).toBe(true);
      expect(button("To backpack").disabled).toBe(true);
      expect(position(bedIn(home))).toEqual(drafted);
      expect(home.count("home.getUserHome")).toBe(1);
      await act(async () => onlineManager.setOnline(true));
      if (isArriving) {
        expect(await view.findByText("Saved")).toBeTruthy();
        expect(view.queryByRole("button", { name: SAVE })).toBeNull();
        expect(view.queryByRole("alert")).toBeNull();
        return;
      }
      await waitFor(() => expect(button(SAVE).disabled).toBe(false));
      expect(view.getByRole("alert").textContent).toMatch(/Press Done/);
      expect(position(bedIn(home))).toEqual(drafted);
      server.isArriving = true;
      press(SAVE);
      expect(await view.findByText("Saved")).toBeTruthy();
      expect(server.saves).toBe(2);
    },
  );

  it("can be left while a lost save is not settled", async () => {
    const { home } = unreliableHome();
    await decorate(home);
    nudge(home);
    onlineManager.setOnline(false);
    home.press(SAVE);
    await home.view.findByRole("alert");
    home.press("Cancel");
    clickAfterPause(home.button("Discard"));
    expect(await home.view.findByRole("button", { name: "Decorate" })).toBeTruthy();
    expect(home.view.queryByRole("alert")).toBeNull();
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(home.count("home.getUserHome")).toBe(2));
    expect(home.view.queryByRole("button", { name: SAVE })).toBeNull();
  });

  it("does not wait for the connection after an accepted save either", async () => {
    const { home, server, refreshed } = editableHome();
    const { view, button, press } = home;
    refreshed.resolve();
    await decorate(home);
    nudge(home);
    const drafted = position(bedIn(home));
    onlineManager.setOnline(false);
    press(SAVE);
    expect((await view.findByRole("alert")).textContent).toMatch(LOST);
    expect(button("Cancel").disabled).toBe(false);
    expect(position(bedIn(home))).toEqual(drafted);
    await act(async () => onlineManager.setOnline(true));
    expect(await view.findByText("Saved")).toBeTruthy();
    expect(position(button("Bed: Sleep"))).toEqual(drafted);
    expect(server.saved).toHaveLength(1);
  });

  describe("when a lost save lands only after the home was read again", () => {
    /** The first save gets lost; `land` lets it take effect on the server. */
    const lateHome = async () => {
      let current: Home = { ...essentialHome, furniture };
      const sent: Draft[] = [];
      const server = { isReadable: true };
      const take = (draft: Draft) => {
        current = {
          ...current,
          layout: draft.placements,
          furnitureRevision: draft.revision + 1,
        };
      };
      const home = mountHome({
        "home.getUserHome": () => {
          if (!server.isReadable) throw noAnswer();
          return current;
        },
        "home.saveFurnitureLayout": (draft: Draft) => {
          sent.push(draft);
          if (sent.length === 1) throw noAnswer();
          if (draft.revision !== current.furnitureRevision)
            return {
              success: false,
              message: "Your home changed. Refresh and try again",
            };
          take(draft);
          return { success: true, message: "Saved" };
        },
      });
      await decorate(home);
      nudge(home);
      home.press(SAVE);
      expect((await home.view.findByRole("alert")).textContent).toMatch(LOST);
      await waitFor(() => expect(home.button(SAVE).disabled).toBe(false));
      return { home, sent, server, land: () => take(sent[0]!) };
    };

    it("knows it as the player's own when the next one is refused", async () => {
      const { home, sent, land } = await lateHome();
      land();
      home.press(SAVE);
      expect(await home.view.findByText("Saved")).toBeTruthy();
      expect(home.view.queryByRole("button", { name: SAVE })).toBeNull();
      expect(home.view.queryByRole("alert")).toBeNull();
      expect(sent).toHaveLength(2);
    });

    it.each(["the refusal", "a read in between", "a read after the refusal"])(
      "keeps what was changed since and saves it on top, told by %s",
      async (teller) => {
        const { home, sent, server, land } = await lateHome();
        const { view, button, press } = home;
        nudge(home);
        const drafted = position(bedIn(home));
        land();
        if (teller === "the refusal") press(SAVE);
        else if (teller === "a read in between")
          await act(() => queryClient.invalidateQueries({ queryKey: homeKey }));
        else {
          server.isReadable = false;
          press(SAVE);
          const retry = await view.findByRole("button", { name: "Retry" });
          server.isReadable = true;
          fireEvent.click(retry);
        }
        const reads = teller === "a read after the refusal" ? 4 : 3;
        await waitFor(() => expect(home.count("home.getUserHome")).toBe(reads));
        await waitFor(() => expect(button(SAVE).disabled).toBe(false));
        // Without a second try there is nothing to say: the nudge took the first message away.
        if (teller === "a read in between")
          expect(view.queryByRole("alert")).toBeNull();
        else expect(view.getByRole("alert").textContent).toMatch(LOST);
        expect(position(bedIn(home))).toEqual(drafted);
        press(SAVE);
        expect(await view.findByText("Saved")).toBeTruthy();
        expect(sent.at(-1)).toMatchObject({ revision: 4 });
        expect(sent.at(-1)!.placements[0]).toMatchObject({ id: "owned-bed", x: 34 });
      },
    );
  });

  it("does not take another arrangement for the lost save", async () => {
    const { home, server } = unreliableHome();
    server.isArriving = false;
    await decorate(home);
    nudge(home);
    // Another tab saves in the same moment.
    server.home = { ...server.home, layout: layout.slice(1), furnitureRevision: 4 };
    home.press(SAVE);
    expect((await home.view.findByRole("alert")).textContent).toMatch(
      /changed in the meantime/,
    );
    expect(home.view.queryByText("Saved")).toBeNull();
    expect(home.button("Move Bed")).toBeTruthy();
  });

  it("shows no old confirmation after a second edit is dropped", async () => {
    const { home, refreshed } = editableHome();
    refreshed.resolve();
    await decorate(home);
    nudge(home);
    home.press(SAVE);
    expect(await home.view.findByText("Saved")).toBeTruthy();
    await decorate(home);
    nudge(home);
    home.press("Cancel");
    clickAfterPause(home.button("Discard"));
    expect(await home.view.findByRole("button", { name: "Decorate" })).toBeTruthy();
    expect(home.view.queryByText("Saved")).toBeNull();
  });

  it("names the reason inside the window when the home cannot be read, and keeps the draft", async () => {
    let isReadable = true;
    const home = mountHome({
      "home.getUserHome": () => {
        if (!isReadable) throw noAnswer();
        return { ...essentialHome, furniture };
      },
    });
    const { view, button } = home;
    await decorate(home);
    nudge(home);
    const drafted = position(bedIn(home));
    isReadable = false;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: homeKey });
    });
    expect(
      await view.findByText(/could not be read\. Your changes are still here/),
    ).toBeTruthy();
    expect(button(SAVE).disabled).toBe(true);
    isReadable = true;
    const retry = button("Retry");
    // Above the picture, where a phone shows it without scrolling.
    expect(
      retry.compareDocumentPosition(view.getByRole("group", { name: "Home scene" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(retry);
    await waitFor(() => expect(button(SAVE).disabled).toBe(false));
    expect(view.queryByRole("alert")).toBeNull();
    expect(position(bedIn(home))).toEqual(drafted);
  });

  it.each(["NONE", "TOWN_HOUSE"] as const)(
    "keeps the draft while the player is a guest elsewhere for a moment, %s",
    async (homeType) => {
      residence.userData = { ...residence.userData, homeType };
      const { home, server, refreshed } = editableHome({ homeType });
      refreshed.resolve();
      await decorate(home);
      nudge(home);
      const drafted = position(bedIn(home));
      for (const ownVillage of [false, true]) {
        residence = { ...residence, ownVillage };
        await act(async () => home.rerender());
        expect(home.view.queryByRole("alert")).toBeNull();
      }
      await waitFor(() => expect(home.button(SAVE).disabled).toBe(false));
      expect(position(bedIn(home))).toEqual(drafted);
      home.press(SAVE);
      await waitFor(() => expect(server.saved).toHaveLength(1));
      expect(server.saved[0]!.placements).toEqual([
        { id: "owned-bed", x: 32, y: 25, rotation: 0 },
        ...layout.slice(1),
      ]);
    },
  );

  /** A home whose furniture can be moved in and out, with or without an answer. */
  const movableHome = (items: Items = ownedItems) => {
    const server = {
      items,
      isAnswering: true,
      /** What the server says to the next move; accepted without one. */
      refusal: null as string | null,
      /** Holds back the answer to a move the server has already made. */
      held: undefined as Promise<void> | undefined,
      /** What becomes of the next save on its way there. */
      saveError: null as Error | null,
      saved: [] as Draft[],
    };
    const home = mountHome({
      "item.getUserItems": () => server.items,
      "home.toggleStoreItem": async ({ userItemId }: { userItemId: string }) => {
        if (server.refusal) {
          await server.held;
          return { success: false, message: server.refusal };
        }
        const storedAtHome = !server.items.find(({ id }) => id === userItemId)
          ?.storedAtHome;
        server.items = server.items.map((owned) =>
          owned.id === userItemId ? { ...owned, storedAtHome } : owned,
        );
        await server.held;
        if (!server.isAnswering) throw noAnswer();
        return {
          success: true,
          message: "Moved.",
          storedAtHome,
          movedUserItemIds: [userItemId],
          inventoryChanges: [],
        };
      },
      "home.saveFurnitureLayout": (draft: Draft) => {
        if (server.saveError) throw server.saveError;
        server.saved.push(draft);
        return { success: true, message: "Saved" };
      },
    });
    return { home, server };
  };
  /** The page reads the inventory again and shows it. */
  const readItems = () =>
    act(async () => {
      await queryClient.invalidateQueries({ queryKey: itemKey });
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
  /** Open a piece in the list of furniture and press its one button. */
  const movePiece = async (
    { view }: Mounted,
    furnitureWindow: ReturnType<typeof within>,
    name: string,
    action: "Take out" | "Put away",
  ) => {
    clickAfterPause(await furnitureWindow.findByRole("button", { name: tileOf(name) }));
    const dialog = within(view.getByRole("dialog", { name }));
    waitOutSecondPress();
    fireEvent.click(dialog.getByRole("button", { name: action }));
    return dialog;
  };

  it("takes a piece moved to the backpack out of the draft, and Done leaves it there", async () => {
    const { home, server } = movableHome();
    const { view, button, press } = home;
    const furnitureWindow = await openFurniture(home);
    await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    expect(await furnitureWindow.findByText("2 at home, 1 carried")).toBeTruthy();
    closeDialog(furnitureWindow);
    expect(view.queryByRole("button", { name: "Move Sleeping Mat" })).toBeNull();
    expect(button("Move Storage Box")).toBeTruthy();
    press(SAVE);
    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(server.saved[0]!.placements).toEqual(layout.slice(1));
  });

  it("takes it out as well when the answer got lost, or it was taken out elsewhere", async () => {
    const { home, server } = movableHome();
    const furnitureWindow = await openFurniture(home);
    server.isAnswering = false;
    const dialog = await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    expect(await dialog.findByText("In your backpack")).toBeTruthy();
    closeDialog(dialog);
    closeDialog(furnitureWindow);
    expect(home.view.queryByRole("button", { name: "Move Sleeping Mat" })).toBeNull();
    server.items = server.items.map((owned) =>
      owned.id === "owned-armory" ? { ...owned, storedAtHome: false } : owned,
    );
    await readItems();
    expect(home.view.queryByRole("button", { name: "Move Storage Box" })).toBeNull();
    home.press(SAVE);
    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(server.saved[0]!.placements).toEqual(layout.slice(2));
  });

  it("leaves carried pieces where they stand, from the start or placed on purpose", async () => {
    const [mat, ...others] = ownedItems;
    const { home, server } = movableHome([{ ...mat!, storedAtHome: false }, ...others]);
    const furnitureWindow = await openFurniture(home);
    await movePiece(home, furnitureWindow, "Storage Box", "Take out");
    expect(await furnitureWindow.findByText("1 at home, 2 carried")).toBeTruthy();
    closeDialog(furnitureWindow);
    home.press("Storage Box, not placed");
    await readItems();
    home.press(SAVE);
    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(server.saved[0]!.placements.map(({ id }) => id).sort()).toEqual([
      "owned-armory",
      "owned-bed",
      "owned-kitchen",
    ]);
  });

  it("lets the player go on while a move waits for the connection", async () => {
    const { home, server } = movableHome();
    const { view, button, press } = home;
    const furnitureWindow = await openFurniture(home);
    onlineManager.setOnline(false);
    const dialog = await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    await waitFor(() =>
      expect(
        (dialog.getByRole("button", { name: "Take out" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    closeDialog(dialog);
    expect(view.queryByRole("dialog", { name: "Sleeping Mat" })).toBeNull();
    closeDialog(furnitureWindow);
    expect(view.queryByRole("dialog")).toBeNull();
    // The draft is as it was, and a second press on the same piece would only turn it back.
    expect(button("Move Sleeping Mat")).toBeTruthy();
    press("To backpack");
    const again = within(view.getByRole("dialog", { name: "Your furniture" }));
    const waiting = await movePiece(home, again, "Sleeping Mat", "Take out");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() =>
      expect(view.queryByRole("dialog", { name: "Sleeping Mat" })).toBeNull(),
    );
    expect(waiting).toBeTruthy();
    // Another piece the player looks at stays open when the first one arrives.
    clickAfterPause(again.getByRole("button", { name: tileOf("Storage Box") }));
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(home.count("home.toggleStoreItem")).toBe(1));
    expect(await again.findByText("2 at home, 1 carried")).toBeTruthy();
    const box = within(view.getByRole("dialog", { name: "Storage Box" }));
    closeDialog(box);
    closeDialog(again);
    expect(view.queryByRole("button", { name: "Move Sleeping Mat" })).toBeNull();
    press(SAVE);
    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(server.saved[0]!.placements).toEqual(layout.slice(1));
    expect(home.count("home.toggleStoreItem")).toBe(1);
  });

  it.each([
    { action: "Take out", outcome: "accepted", isPlaced: false },
    { action: "Take out", outcome: "refused", isPlaced: true },
    { action: "Take out", outcome: "lost", isPlaced: false },
    { action: "Put away", outcome: "accepted", isPlaced: true },
  ] as const)(
    "Done waits with the focus for a piece under way ($action, $outcome)",
    async ({ action, outcome, isPlaced }) => {
      const [mat, ...others] = ownedItems;
      const { home, server } = movableHome([
        { ...mat!, storedAtHome: action === "Take out" },
        ...others,
      ]);
      const { view, button } = home;
      const answered = deferred();
      server.held = answered.promise;
      server.isAnswering = outcome !== "lost";
      if (outcome === "refused") server.refusal = "Your backpack is full";
      const furnitureWindow = await openFurniture(home);
      closeDialog(await movePiece(home, furnitureWindow, "Sleeping Mat", action));
      closeDialog(furnitureWindow);
      const done = (await view.findByRole("button", {
        name: "Moving…",
      })) as HTMLButtonElement;
      expect(done.disabled).toBe(false);
      expect(done.getAttribute("aria-disabled")).toBe("true");
      act(() => done.focus());
      fireEvent.click(done);
      expect(view.queryByRole("button", { name: "Saving…" })).toBeNull();
      // The player goes on decorating, and may leave.
      const box = () => position(button("Move Storage Box"));
      const before = box();
      fireEvent.keyDown(button("Move Storage Box"), { key: "ArrowRight" });
      expect(box()).not.toEqual(before);
      home.press("Undo");
      expect(box()).toEqual(before);
      expect(button("Cancel").disabled).toBe(false);
      act(() => done.focus());

      await act(async () => answered.resolve());
      await waitFor(() => expect(button(SAVE)).toBe(done));
      expect(done.hasAttribute("aria-disabled")).toBe(false);
      expect(document.activeElement).toBe(done);
      expect(server.saved).toEqual([]);
      home.press(SAVE);
      await waitFor(() => expect(server.saved).toHaveLength(1));
      expect(server.saved[0]!.placements).toEqual(isPlaced ? layout : layout.slice(1));
    },
  );

  it("says at once that the connection is gone while a piece waits for it, and then lets it go first", async () => {
    const { home, server } = movableHome();
    const { view, button, press } = home;
    const furnitureWindow = await openFurniture(home);
    onlineManager.setOnline(false);
    closeDialog(await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out"));
    closeDialog(furnitureWindow);
    expect(button(SAVE).hasAttribute("aria-disabled")).toBe(false);
    const answered = deferred();
    server.held = answered.promise;
    await act(async () => onlineManager.setOnline(true));
    await view.findByRole("button", { name: "Moving…" });
    press("Moving…");
    // The connection goes again before the answer: there is nothing to wait for.
    await act(async () => onlineManager.setOnline(false));
    server.saveError = noAnswer();
    press(SAVE);
    expect((await view.findByRole("alert")).textContent).toContain(
      "The connection was lost.",
    );
    server.saveError = null;
    await act(async () => {
      onlineManager.setOnline(true);
      answered.resolve();
    });
    await waitFor(() => {
      expect(button(SAVE).disabled).toBe(false);
      expect(button(SAVE).hasAttribute("aria-disabled")).toBe(false);
    });
    expect(server.saved).toEqual([]);
    press(SAVE);
    await waitFor(() => expect(server.saved).toHaveLength(1));
    expect(server.saved[0]!.placements).toEqual(layout.slice(1));
  });

  it("does not take a second press on Take out for Put away once that is what the button says", async () => {
    const { home, server } = movableHome();
    const furnitureWindow = await openFurniture(home);
    server.isAnswering = false;
    const dialog = await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    const putAway = await dialog.findByRole<HTMLButtonElement>("button", {
      name: "Put away",
    });
    await waitFor(() => expect(putAway.disabled).toBe(false));
    fireEvent.click(putAway);
    server.isAnswering = true;
    await readItems();
    expect(home.count("home.toggleStoreItem")).toBe(1);
    clickAfterPause(putAway);
    await waitFor(() => expect(home.count("home.toggleStoreItem")).toBe(2));
  });

  it("holds back the second half of a double press on a tile when its window draws slowly", async () => {
    const { home } = movableHome();
    const furnitureWindow = await openFurniture(home);
    const tile = await furnitureWindow.findByRole("button", {
      name: tileOf("Sleeping Mat"),
    });
    waitOutSecondPress();
    // The window stands in the page 700 ms after the press that opens it.
    const { DialogDescription } = dialogComponents;
    const lateDescription = (props: ComponentProps<typeof DialogDescription>) => {
      passTime(700);
      return <DialogDescription {...props} />;
    };
    vi.spyOn(dialogComponents, "DialogDescription").mockImplementationOnce(
      Object.assign(lateDescription, { displayName: DialogDescription.displayName }),
    );
    const pressedAt = performance.now();
    fireEvent.click(tile);
    expect(performance.now() - pressedAt).toBeCloseTo(700);
    const mat = () => home.view.queryByRole("dialog", { name: "Sleeping Mat" });
    const takeOut = within(mat()!).getByRole("button", { name: "Take out" });
    passTime(200);
    fireEvent.click(takeOut);
    await pressBesideDialog();
    expect(mat()).toBeTruthy();
    expect(home.count("home.toggleStoreItem")).toBe(0);
    passTime(400);
    fireEvent.click(takeOut);
    await waitFor(() => expect(mat()).toBeNull());
    expect(home.count("home.toggleStoreItem")).toBe(1);
  });

  it("holds back the second half of a double press on Take out from the list behind", async () => {
    const { home } = movableHome();
    const furnitureWindow = await openFurniture(home);
    const isOpen = (name: string) => !!home.view.queryByRole("dialog", { name });
    const box = furnitureWindow.getByRole("button", { name: tileOf("Storage Box") });
    await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    await waitFor(() => expect(isOpen("Sleeping Mat")).toBe(false));
    fireEvent.click(box);
    passTime(450);
    fireEvent.click(box);
    expect(isOpen("Storage Box")).toBe(false);
    passTime(100);
    fireEvent.click(box);
    expect(isOpen("Storage Box")).toBe(true);
    expect(home.count("home.toggleStoreItem")).toBe(1);
  });

  it("takes the first press on a tile as soon as the list shows, also long after its window", async () => {
    const inventory = deferred();
    const home = mountHome({
      "item.getUserItems": async () => {
        await inventory.promise;
        return ownedItems;
      },
    });
    const furnitureWindow = await openFurniture(home);
    expect(furnitureWindow.getByText("Loading your furniture")).toBeTruthy();
    // The window's own moment is over when the list comes.
    waitOutSecondPress();
    await act(async () => inventory.resolve());
    fireEvent.click(
      await furnitureWindow.findByRole("button", { name: tileOf("Storage Box") }),
    );
    expect(home.view.getByRole("dialog", { name: "Storage Box" })).toBeTruthy();
  });

  it("takes a press on the next tile right after the player closed a piece, also when its move arrives", async () => {
    const { home, server } = movableHome();
    const answered = deferred();
    server.held = answered.promise;
    const furnitureWindow = await openFurniture(home);
    const isOpen = (name: string) => !!home.view.queryByRole("dialog", { name });
    const box = furnitureWindow.getByRole("button", { name: tileOf("Storage Box") });
    const mat = await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    passTime(600);
    fireEvent.click(mat.getAllByRole("button", { name: "Close" })[0]!);
    fireEvent.click(box);
    expect(isOpen("Storage Box")).toBe(true);
    closeDialog(within(home.view.getByRole("dialog", { name: "Storage Box" })));
    await act(async () => answered.resolve());
    expect(await furnitureWindow.findByText("2 at home, 1 carried")).toBeTruthy();
    fireEvent.click(box);
    expect(isOpen("Storage Box")).toBe(true);
  });

  it("knows the piece under way again after both windows were closed and opened", async () => {
    const { home, server } = movableHome();
    const answered = deferred();
    server.held = answered.promise;
    const furnitureWindow = await openFurniture(home);
    closeDialog(await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out"));
    closeDialog(furnitureWindow);
    home.press("To backpack");
    const again = within(home.view.getByRole("dialog", { name: "Your furniture" }));
    clickAfterPause(again.getByRole("button", { name: tileOf("Sleeping Mat") }));
    const mat = within(home.view.getByRole("dialog", { name: "Sleeping Mat" }));
    const takeOut = mat.getByRole<HTMLButtonElement>("button", { name: "Take out" });
    expect(takeOut.disabled).toBe(true);
    expect(takeOut.getAttribute("aria-busy")).toBe("true");
    await act(async () => answered.resolve());
    expect(await again.findByText("2 at home, 1 carried")).toBeTruthy();
    expect(home.count("home.toggleStoreItem")).toBe(1);
  });

  it("shows the wheel only at the piece that moves and tells the others why they wait", async () => {
    const { home } = movableHome();
    const furnitureWindow = await openFurniture(home);
    onlineManager.setOnline(false);
    const mat = await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    const takeOut = (dialog: ReturnType<typeof within>) =>
      dialog.getByRole("button", { name: "Take out" }) as HTMLButtonElement;
    const reason = "Another piece is still being moved.";
    await waitFor(() => expect(takeOut(mat).getAttribute("aria-busy")).toBe("true"));
    expect(takeOut(mat).disabled).toBe(true);
    expect(mat.queryByText(reason)).toBeNull();
    closeDialog(mat);
    clickAfterPause(
      furnitureWindow.getByRole("button", { name: tileOf("Storage Box") }),
    );
    const boxWindow = home.view.getByRole("dialog", { name: "Storage Box" });
    const box = within(boxWindow);
    expect(takeOut(box).disabled).toBe(true);
    expect(takeOut(box).getAttribute("aria-busy")).not.toBe("true");
    expect(boxWindow.getAttribute("aria-busy")).not.toBe("true");
    expect(takeOut(box).getAttribute("aria-describedby")).toBe(
      box.getByText(reason).id,
    );
    await act(async () => onlineManager.setOnline(true));
    await waitFor(() => expect(takeOut(box).disabled).toBe(false));
    expect(box.queryByText(reason)).toBeNull();
  });

  it("tells in the window what stands in the draft", async () => {
    const { home } = movableHome();
    const furnitureWindow = await openFurniture(home);
    const isPlaced = (name: string) =>
      !!within(home.button(tileOf(name))).queryByText("Placed");
    await movePiece(home, furnitureWindow, "Sleeping Mat", "Take out");
    await furnitureWindow.findByText("2 at home, 1 carried");
    await movePiece(home, furnitureWindow, "Sleeping Mat", "Put away");
    await furnitureWindow.findByText("3 at home");
    expect(isPlaced("Sleeping Mat")).toBe(false);
    expect(isPlaced("Storage Box")).toBe(true);
    clickAfterPause(
      furnitureWindow.getByRole("button", { name: tileOf("Sleeping Mat") }),
    );
    const dialog = within(home.view.getByRole("dialog", { name: "Sleeping Mat" }));
    expect(dialog.getByText("Not placed")).toBeTruthy();
    closeDialog(dialog);
    closeDialog(furnitureWindow);
    // Placed in the draft only, before anything is saved.
    home.press("Sleeping Mat, not placed");
    home.press("To backpack");
    expect(isPlaced("Sleeping Mat")).toBe(true);
  });

  it("keeps the furniture window shut while a save runs", async () => {
    const { home, refreshed } = editableHome();
    await decorate(home);
    nudge(home);
    expect(home.button("To backpack").disabled).toBe(false);
    home.press(SAVE);
    await home.view.findByRole("button", { name: "Saving…" });
    expect(home.button("To backpack").disabled).toBe(true);
    await act(async () => refreshed.resolve());
    await home.view.findByRole("button", { name: "Decorate" });
  });

  it("says a save worked and takes the word away again by itself", async () => {
    const { home, refreshed } = editableHome();
    refreshed.resolve();
    await decorate(home);
    nudge(home);
    expect(home.view.queryByText("Saved")).toBeNull();
    vi.useFakeTimers();
    const advance = (milliseconds: number) =>
      act(async () => {
        vi.advanceTimersByTime(milliseconds);
      });
    home.press(SAVE);
    let shownAt = Date.now();
    for (let step = 0; step < 50 && !home.view.queryByText("Saved"); step++) {
      await advance(1);
      shownAt = Date.now();
    }
    expect(home.view.getByText("Saved")).toBeTruthy();
    await advance(shownAt + 2199 - Date.now());
    expect(home.view.getByText("Saved")).toBeTruthy();
    await advance(1);
    expect(home.view.queryByText("Saved")).toBeNull();
  });

  it("stores a carried piece by placing it and waits for its inventory", async () => {
    let current: Home = { ...essentialHome, furniture: [...basics, rug] };
    let items: Items = [...ownedItems, carriedRow(rug)];
    const inventoryReady = deferred();
    const home = mountHome({
      "home.getUserHome": () => current,
      "item.getUserItems": async (_input: unknown, nth: number) => {
        if (nth > 1) await inventoryReady.promise;
        return items;
      },
      "home.saveFurnitureLayout": (draft: Draft) => {
        current = { ...current, layout: draft.placements, furnitureRevision: 4 };
        items = [...ownedItems, { ...carriedRow(rug), storedAtHome: true }];
        return { success: true, message: "Saved" };
      },
    });
    const { view, button, press } = home;
    await decorate(home);
    press("Woven Rug, not placed");
    expect(button("Woven Rug, placed in Main room")).toBeTruthy();
    press(SAVE);
    await waitFor(() => expect(home.count("item.getUserItems")).toBe(2));
    expect(
      ((await view.findByRole("button", { name: "Saving…" })) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await act(async () => inventoryReady.resolve());
    await waitFor(() => expect(view.queryByRole("button", { name: SAVE })).toBeNull());
    const furnitureWindow = await openFurniture(home);
    expect(furnitureWindow.getByText("4 at home")).toBeTruthy();
    const tile = furnitureWindow.getByRole("button", { name: tileOf(rug.name) });
    expect(within(tile).getByText("Placed")).toBeTruthy();
  });

  it("waits for furniture bought meanwhile before a draft begins", async () => {
    const { home, server, refreshed } = editableHome();
    const { view, button, press } = home;
    await view.findByRole("button", { name: "Decorate" });
    server.home = {
      ...server.home,
      furniture: [...furniture, rug],
      furnitureRevision: 4,
    };
    // Ordinary item purchases invalidate this query.
    act(() => void queryClient.invalidateQueries({ queryKey: homeKey }));
    await waitFor(() => expect(home.count("home.getUserHome")).toBe(2));
    press("Decorate");
    expect(view.queryByRole("button", { name: SAVE })).toBeNull();
    expect(view.queryByRole("button", { name: "Move Bed" })).toBeNull();
    await act(async () => refreshed.resolve());
    expect(
      await view.findByRole("button", { name: "Woven Rug, not placed" }),
    ).toBeTruthy();
    expect(button("Move Bed").disabled).toBe(false);
    press(SAVE);
    await waitFor(() => expect(server.saved[0]?.revision).toBe(4));
  });

  it("keeps a draft across a change of the home itself but does not save it over the new one", async () => {
    const saved: Draft[] = [];
    const town: Home = { ...essentialHome, furniture, homeType: "TOWN_HOUSE" };
    const home = mountHome({
      "home.getUserHome": town,
      "home.saveFurnitureLayout": (draft: Draft) => {
        saved.push(draft);
        return { success: false, message: "Retained" };
      },
    });
    const { view, button, press } = home;
    const isChosen = (name: string) => button(name).getAttribute("aria-pressed");
    await decorate(home);
    nudge(home);
    press("Walls");
    press("Sage");
    press("Next room");
    press("Rose");
    await act(async () => {
      queryClient.setQueryData(homeKey, {
        ...town,
        homeType: "MANSION",
        furnitureRevision: 4,
      });
    });
    expect((await view.findByRole("alert")).textContent).toMatch(
      /changed in the meantime/,
    );
    expect(button(SAVE).disabled).toBe(true);
    // The bed keeps its place in its room, wherever the new house has that room.
    const { art } = getHomePieceBounds(
      furniture[0]!,
      { id: "owned-bed", x: 32, y: 25, rotation: 0 },
      "MANSION",
    )!;
    const [left, top] = position(bedIn(home));
    expect(Number.parseFloat(left!)).toBeCloseTo(art.x, 2);
    expect(Number.parseFloat(top!)).toBeCloseTo(art.y, 2);
    nudge(home);
    expect(position(bedIn(home))).toEqual([left!, top!]);
    expect(isChosen("Sage")).toBe("true");
    press("Next room");
    expect(isChosen("Rose")).toBe("true");
    press(SAVE);
    expect(saved).toEqual([]);
    press("Cancel");
    clickAfterPause(button("Discard"));
    await decorate(home);
    expect(view.queryByRole("alert")).toBeNull();
    press("Walls");
    expect(isChosen("Original")).toBe("true");
    press(SAVE);
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      homeType: "MANSION",
      revision: 4,
      placements: layout,
      styles: [],
    });
  });
});

describe("moving to another home", () => {
  const userKey = getQueryKey(testApi.profile.getUser, undefined, "query");
  const moves = {
    up: { homeType: "STUDIO_APARTMENT", money: 400, press: "Buy" },
    down: { homeType: "NONE", money: 1600, press: "Downgrade" },
  } as const;
  type Way = keyof typeof moves;

  /**
   * A player in the One Bedroom Apartment, or the Tent on the way up, with a real profile
   * cache whose reads are counted.
   */
  const movingPlayer = (
    way: Way,
    upgradeHome: (server: { homeType: string; money: number }) => unknown,
  ) => {
    const { homeType, press } = moves[way];
    const from = way === "up" ? "NONE" : "ONE_BED_APARTMENT";
    /** What the database holds. */
    const server = { homeType: from as string, money: 1000 };
    residence.userData = { ...residence.userData, homeType: from };
    const answer = () => ({ userData: { ...residence.userData, ...server } });
    const state = { reads: 0, read: async (): Promise<unknown> => answer() };
    queryClient.setQueryData(userKey, answer());
    const stopReading = new QueryObserver(queryClient, {
      queryKey: userKey,
      staleTime: Infinity,
      queryFn: () => {
        state.reads++;
        return state.read();
      },
    }).subscribe(() => undefined);
    mockUserContextValue({
      data: { userId: "home-test-user", role: "USER" },
      prepareUserUpdate: () => prepareUserUpdate(queryClient, userKey),
      updateUser: (patch, mutation) =>
        updateUserCache(queryClient, userKey, patch, mutation),
      refreshUser: async () => {
        await queryClient.refetchQueries({ queryKey: userKey });
        return true;
      },
    });
    const home = mountHome({
      "home.getUserHome": () => ({ ...essentialHome, homeType: server.homeType }),
      "home.getAvailableUpgrades": () => [
        {
          type: homeType,
          ...HomeTypeDetails[homeType],
          isUpgrade: way === "up",
          upgradeCost: way === "up" ? 600 : 0,
          downgradeRefund: way === "up" ? 0 : 600,
        },
      ],
      "home.upgradeHome": () => upgradeHome(server),
    });
    const move = async () => {
      fireEvent.click(await home.view.findByRole("button", { name: MANAGE }));
      const management = within(
        home.view.getByRole("dialog", { name: "Home Management" }),
      );
      if (way === "down")
        await act(async () => {
          fireEvent.mouseDown(management.getByRole("tab", { name: "Downgrades" }), {
            button: 0,
          });
        });
      clickAfterPause(await management.findByRole("button", { name: press }));
    };
    const cached = () => {
      const { homeType, money } = queryClient.getQueryData<{
        userData: { homeType: string; money: number };
      }>(userKey)!.userData;
      return { homeType, money };
    };
    return { home, server, state, answer, move, cached, stopReading };
  };
  /** The server moves the player and says what that changed. */
  const accept = (way: Way) => (server: { homeType: string; money: number }) => {
    const { homeType, money } = moves[way];
    const userExpected = { homeType: server.homeType };
    const userDelta = { money: money - 1000 };
    server.homeType = homeType;
    server.money += userDelta.money;
    return {
      success: true,
      message: "Moved",
      userPatch: { homeType },
      userDelta,
      userExpected,
    };
  };

  it.each(["up", "down"] as const)(
    "tells the profile the new home and the ryo at once (%s)",
    async (way) => {
      const { move, cached, state, stopReading } = movingPlayer(way, accept(way));
      await move();
      const { homeType, money } = moves[way];
      await waitFor(() => expect(cached()).toEqual({ homeType, money }));
      expect(state.reads).toBe(0);
      stopReading();
    },
  );

  it("leaves the profile alone when the move is refused", async () => {
    const { home, move, cached, state, stopReading } = movingPlayer("up", () => ({
      success: false,
      message: "Not enough Ryo",
    }));
    await move();
    await waitFor(() => expect(toast.showMutationToast).toHaveBeenCalled());
    expect(cached()).toEqual({ homeType: "NONE", money: 1000 });
    expect(state.reads).toBe(0);
    expect(home.count("home.getUserHome")).toBe(1);
    stopReading();
  });

  it("reads the profile and the home again when the answer got lost", async () => {
    const { home, move, cached, state, stopReading } = movingPlayer("up", (server) => {
      accept("up")(server);
      throw new Error("Failed to fetch");
    });
    await move();
    await waitFor(() =>
      expect(cached()).toEqual({ homeType: "STUDIO_APARTMENT", money: 400 }),
    );
    expect(state.reads).toBe(1);
    await waitFor(() => expect(home.count("home.getUserHome")).toBe(2));
    expect(await home.view.findByText("Current Home: Studio Apartment")).toBeTruthy();
    stopReading();
  });

  it("keeps the button locked after a lost answer until the profile was read", async () => {
    const { home, state, move, stopReading } = movingPlayer("up", (server) => {
      accept("up")(server);
      throw new Error("Failed to fetch");
    });
    const read = deferred();
    const answer = state.read;
    state.read = async () => {
      await read.promise;
      return answer();
    };
    await move();
    await waitFor(() => expect(home.count("home.getUserHome")).toBe(2));
    expect(state.reads).toBe(1);
    await home.view.findByText("Current Home: Studio Apartment");
    const again = home.view.getByRole("button", {
      name: moves.up.press,
    }) as HTMLButtonElement;
    expect(again.disabled).toBe(true);
    await act(async () => read.resolve());
    await waitFor(() => expect(again.disabled).toBe(false));
    expect(home.count("home.upgradeHome")).toBe(1);
    stopReading();
  });

  it.each(["up", "down"] as const)(
    "never keeps a move for later without a connection (%s)",
    async (way) => {
      let isConnected = false;
      const { home, server, state, move, cached, stopReading } = movingPlayer(
        way,
        (server) => {
          if (!isConnected) throw new Error("Failed to fetch");
          return accept(way)(server);
        },
      );
      const failed = vi.fn();
      queryClient.setDefaultOptions({ mutations: { onError: failed } });
      await home.view.findByRole("button", { name: MANAGE });
      onlineManager.setOnline(false);
      await move();
      await waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
      const { press, homeType, money } = moves[way];
      const again = home.view.getByRole("button", { name: press }) as HTMLButtonElement;
      await waitFor(() => expect(again.disabled).toBe(false));

      isConnected = true;
      await act(async () => onlineManager.setOnline(true));
      await waitFor(() => expect(state.reads).toBe(1));
      expect(home.count("home.upgradeHome")).toBe(1);
      expect(server.money).toBe(1000);
      clickAfterPause(again);
      await waitFor(() => expect(cached()).toEqual({ homeType, money }));
      stopReading();
    },
  );

  it("does not let a profile read from before the move win", async () => {
    const early = deferred();
    const player = movingPlayer("up", accept("up"));
    const before = player.answer();
    player.state.read = async () => {
      await early.promise;
      return before;
    };
    void queryClient.invalidateQueries({ queryKey: userKey });
    await waitFor(() => expect(player.state.reads).toBe(1));
    player.state.read = async () => player.answer();
    await player.move();
    await waitFor(() =>
      expect(player.cached()).toEqual({ homeType: "STUDIO_APARTMENT", money: 400 }),
    );
    await act(async () => early.resolve());
    expect(player.cached()).toEqual({ homeType: "STUDIO_APARTMENT", money: 400 });
    player.stopReading();
  });

  it.each([
    { change: "ryo won during the move", homeType: "NONE", money: 1250 },
    { change: "a home bought in another tab before", homeType: "PALACE", money: 1000 },
  ])("reads the profile again after $change", async ({ change, homeType, money }) => {
    const answered = deferred();
    const isDuring = change.includes("during");
    const player = movingPlayer("down", async (server) => {
      await answered.promise;
      return accept("down")(server);
    });
    player.server.money = money;
    if (!isDuring)
      queryClient.setQueryData(userKey, {
        userData: { ...residence.userData, homeType, money: 1000 },
      });
    await player.move();
    if (isDuring)
      await act(async () => {
        await updateUserCache(queryClient, userKey, { money });
      });
    await act(async () => answered.resolve());
    await waitFor(() =>
      expect(player.cached()).toEqual({ homeType: "NONE", money: money + 600 }),
    );
    expect(player.state.reads).toBe(1);
    player.stopReading();
  });
});

describe("windows", () => {
  it.each([
    { opener: "Kitchen", title: "Kitchen" },
    { opener: "Farm", title: "Your Farm" },
    { opener: "Manage", title: "Home Management" },
    { opener: "To backpack", title: "Your furniture" },
  ])("keeps $title open for the second half of a double press", async (state) => {
    const home = mountHome();
    await home.view.findByRole("button", { name: "Decorate" });
    if (state.opener === "To backpack") await decorate(home);
    waitOutSecondPress();
    fireEvent.click(
      state.opener === "Manage"
        ? home.button(MANAGE)
        : state.opener === "To backpack"
          ? home.button("To backpack")
          : home.dock(state.opener),
    );
    const shown = () => home.view.queryByRole("dialog", { name: state.title });
    await pressBesideDialog();
    expect(shown()).toBeTruthy();
    fireEvent.click(within(shown()!).getAllByRole("button", { name: "Close" })[0]!);
    expect(shown()).toBeTruthy();
    waitOutSecondPress();
    await pressBesideDialog();
    expect(shown()).toBeNull();
  });

  it.each([
    { opener: "Kitchen", title: "Kitchen" },
    { opener: "Farm", title: "Your Farm" },
    { opener: "Manage", title: "Home Management" },
  ])("lets the home wait behind $title", async ({ opener, title }) => {
    const setPaused = vi.fn();
    vi.spyOn(gameScene, "useGameScene").mockReturnValue({
      scene: { current: { setPaused, pose: vi.fn() } },
      error: false,
      isReady: true,
    } as never);
    const { view, button, dock } = mountHome();
    await view.findByRole("button", { name: "Decorate" });
    expect(setPaused.mock.lastCall).toEqual([false]);
    fireEvent.click(opener === "Manage" ? button(MANAGE) : dock(opener));
    const shown = within(view.getByRole("dialog", { name: title }));
    expect(setPaused.mock.lastCall).toEqual([true]);
    closeDialog(shown);
    await waitFor(() => expect(setPaused.mock.lastCall).toEqual([false]));
  });

  it("shows the prices of the home the player lives in now, not of the one before", async () => {
    const mansionFor = (upgradeCost: number) => [
      {
        type: "MANSION",
        ...HomeTypeDetails.MANSION,
        isUpgrade: true,
        upgradeCost,
        downgradeRefund: 0,
      },
    ];
    // Read on an earlier visit in this tab; another device moved the player since.
    queryClient.setQueryData(
      getQueryKey(testApi.home.getAvailableUpgrades, undefined, "query"),
      mansionFor(65_000_000),
    );
    const home = mountHome({ "home.getAvailableUpgrades": mansionFor(97_000_000) });
    fireEvent.click(await home.view.findByRole("button", { name: MANAGE }));
    const management = within(
      home.view.getByRole("dialog", { name: "Home Management" }),
    );
    expect(await management.findByText(/97,000,000/)).toBeTruthy();
    expect(management.queryByText(/65,000,000/)).toBeNull();
    expect(home.count("home.getAvailableUpgrades")).toBe(1);
  });

  it("opens home management from the plate and from the settings, and gives the focus back", async () => {
    const { view, button, press } = mountHome();
    await view.findByRole("button", { name: "Decorate" });
    press("Settings");
    for (const trigger of [
      button(/^Tent.*manage home/i),
      within(view.getByRole("region", { name: "Settings" })).getByRole("button", {
        name: MANAGE,
      }),
    ]) {
      fireEvent.click(trigger);
      const management = within(view.getByRole("dialog", { name: "Home Management" }));
      expect(await management.findByText(/^Current Home:/)).toBeTruthy();
      closeDialog(management);
      await expectFocus(trigger);
      expect(view.queryByRole("dialog")).toBeNull();
    }
  });

  it("opens the kitchen once from an owner's deep link and keeps the rest of the address", async () => {
    searchParams = new URLSearchParams("panel=kitchen&from=companion");
    residence = { ...residence, access: false };
    const { view, rerender } = mountHome();
    expect(view.queryByRole("dialog")).toBeNull();
    expect(replaceRoute).not.toHaveBeenCalled();
    residence = { ...residence, access: true, ownVillage: false };
    rerender();
    expect(view.queryByRole("dialog")).toBeNull();
    expect(replaceRoute).not.toHaveBeenCalled();
    residence = { ...residence, ownVillage: true };
    rerender();
    const kitchen = within(await view.findByRole("dialog", { name: "Kitchen" }));
    expect(await kitchen.findByText(/^Kitchen recipes/)).toBeTruthy();
    expect(replaceRoute.mock.calls).toEqual([
      ["/home?from=companion", { scroll: false }],
    ]);
    closeDialog(kitchen);
    rerender();
    expect(view.queryByRole("dialog")).toBeNull();
    expect(replaceRoute).toHaveBeenCalledTimes(1);
  });

  it.each([{ hasStove: true }, { hasStove: false }])(
    "opens the kitchen from the scene with the player's own stove on top: %o",
    async ({ hasStove }) => {
      const { view, dock, button } = mountHome({
        "home.getUserHome": hasStove
          ? essentialHome
          : { ...essentialHome, furniture: [], layout: [] },
      });
      await view.findByRole("button", { name: "Decorate" });
      for (const trigger of [
        dock("Kitchen"),
        ...(hasStove ? [button("Kitchen Utensils: Open kitchen")] : []),
      ]) {
        fireEvent.click(trigger);
        const kitchen = within(view.getByRole("dialog", { name: "Kitchen" }));
        expect(
          await kitchen.findByText(
            `Kitchen recipes on ${hasStove ? basics[2]!.image : IMG_HOME_KITCHEN}`,
          ),
        ).toBeTruthy();
        closeDialog(kitchen);
        await expectFocus(trigger);
      }
    },
  );

  it("offers a meal to the pet as soon as it is cooked", async () => {
    const pet = { id: "miso", name: "Miso", rank: 1, species: { name: "Fox" } };
    let feedMeals: object[] = [];
    const { view, press } = mountHome({
      "pets.getCollection": { pets: [miso], activePetId: "miso" },
      "pets.getPet": () => ({ pet, pets: [pet], feedMeals, canFeed: true }),
    });
    const portraits = within(await view.findByRole("list", { name: "Your pets" }));
    fireEvent.click(portraits.getByRole("button", { name: /^Miso/ }));
    await view.findByText("Hungry");
    press("Feed");
    press("Cook one");
    const kitchen = within(view.getByRole("dialog", { name: "Kitchen" }));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    feedMeals = [{ id: "meal", name: "Rice", quantity: 1, experience: 500 }];
    closeDialog(kitchen);
    expect(await view.findByRole("button", { name: /Rice ×1/ })).toBeTruthy();
  });

  it("counts on the farm button what the profile says waits there", async () => {
    let notifications = getFarmNotifications(2, 1);
    mockUserContextValue(() => ({
      data: { userId: "home-test-user", role: "USER" },
      notifications,
    }));
    const { view, dock, count, rerender } = mountHome();
    await view.findByRole("button", { name: "Decorate" });
    expect(dock("Farm").ariaLabel).toBe("Farm, 2 ripe");
    // The farm window updates the notices with each harvest.
    notifications = getFarmNotifications(0, 1);
    rerender();
    expect(dock("Farm").ariaLabel).toBe("Farm, 1 to water");
    notifications = [];
    rerender();
    expect(dock("Farm").textContent).toBe("Farm");
    expect(count("farming.getFarmState")).toBe(0);
  });

  it("opens the farm and gives the focus back", async () => {
    const { view, dock } = mountHome();
    await view.findByRole("button", { name: "Decorate" });
    const trigger = dock("Farm");
    fireEvent.click(trigger);
    const farm = within(view.getByRole("dialog", { name: "Your Farm" }));
    expect(await farm.findByText("Farm plots")).toBeTruthy();
    closeDialog(farm);
    await expectFocus(trigger);
    expect(view.queryByText("Farm plots")).toBeNull();
  });

  it("counts invitations waiting for the player and opens them by their link each time", async () => {
    const player = (username: string) => ({
      username,
      level: 50,
      rank: "JONIN",
      village: { name: "Konoki" },
    });
    const invitation = (
      id: string,
      senderId: string,
      status: string,
      createdAt = new Date(),
    ) => ({
      id,
      senderId,
      receiverId: senderId === "home-test-user" ? "friend" : "home-test-user",
      type: "HOME",
      status,
      value: 0,
      createdAt,
      sender: player(`${id} host`),
      receiver: player(`${id} guest`),
    });
    const aDay = 24 * 3600 * 1000;
    // The router keeps its own state in the entry; passing it on would restore the link.
    window.history.replaceState({ __NA: true }, "", "#home-invitations");
    const { view, press } = mountHome({
      "home.getHomeRequests": [
        invitation("first", "neighbour", "PENDING"),
        invitation("second", "cousin", "PENDING"),
        invitation("answered", "rival", "ACCEPTED"),
        invitation("sent", "home-test-user", "PENDING"),
        invitation("expired", "aunt", "PENDING", new Date(Date.now() - aDay - 1000)),
      ],
    });
    const visitors = within(await view.findByRole("region", { name: "Visitors" }));
    expect(await visitors.findByText(/first host/)).toBeTruthy();
    expect(view.getByRole("button", { name: /^Visitors/ }).textContent).toBe(
      "Visitors2",
    );
    expect(window.location.hash).toBe("");
    expect(window.history.state).toBeNull();
    press("Close Visitors");
    expect(view.queryByRole("region", { name: "Visitors" })).toBeNull();
    // The next notice leads there again while the player is still at home.
    window.location.hash = "#home-invitations";
    expect(await view.findByRole("region", { name: "Visitors" })).toBeTruthy();
    expect(window.location.hash).toBe("");
  });
});
