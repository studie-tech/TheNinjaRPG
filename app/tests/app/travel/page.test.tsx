import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  renderHook,
  render as renderUi,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import * as navigation from "next/navigation";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import TravelPage from "@/app/[shell]/travel/page";
import { SectorDock } from "@/components/layout/SectorDock";
import { WorldShortcutsProvider } from "@/components/layout/WorldShortcuts";
import type { UserUpdate, UserUpdateOptions } from "@/deltas/profile";
import { BLACKSTEEL_CHAPTERS, TUTORIAL_STEPS_COUNT } from "@/drizzle/constants";
import * as gameScene from "@/hooks/game-scene";
import * as map from "@/hooks/map";
import * as tutorial from "@/hooks/tutorial";
import { useGameMenu } from "@/hooks/useGameMenu";
import * as itemCache from "@/hooks/useItemConsumptionCacheUpdate";
import * as assetLibrary from "@/hooks/useMapAssetLibrary";
import * as sectorCache from "@/hooks/useSectorCacheUpdate";
import * as sectorVillage from "@/hooks/useSectorVillage";
import { useTravelSession } from "@/hooks/useTravelSession";
import * as ContentBox from "@/layout/ContentBox";
import * as ItemLoadoutSelector from "@/layout/ItemLoadoutSelector";
import * as JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { TravelMinimap } from "@/layout/map/TravelMinimap";
import type * as StoryDock from "@/layout/StoryDock";
import * as TravelPosition from "@/layout/TravelPositionLabel";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { DEFAULT_MOBILE_NAV_CONFIG } from "@/libs/mobileNavConfig";
import { missionEncounterAtom, selectMissionAtom } from "@/libs/quest/missionEncounter";
import { packSectorMap } from "@/libs/sector-map/packing";
import { getStoryDockItem } from "@/libs/storyGuidance";
import { getStoryGuides } from "@/libs/storyObjectiveGuide";
import {
  TravelNavigationContext,
  useTravelNavigation,
} from "@/screens/travel/TravelNavigationContext";
import { TravelScreen } from "@/screens/travel/TravelScreen";
import { TravelView } from "@/screens/travel/TravelView";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as UserContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import type { BaseServerResponse } from "@/validators/base";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { sectorMap } from "../../setup/sectorMap";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";

let cache: QueryClient;
let actor: NonNullable<UserWithRelations>;

const render = (ui: ReactNode) => {
  const trpcClient = fakeTrpcClient((path, input) => {
    if (path !== "worldMap.getPackedSectorWindow") throw new Error(path);
    const { sector } = input as { sector: number };
    const map = packSectorMap(sectorMap(11, 11, undefined, { sector }));
    return {
      center: sector,
      windowLayouts: [{ center: sector, entries: [{ sector, dx: 0, dy: 0 }] }],
      sectors: [{ sector, dx: 0, dy: 0, map }],
    };
  });
  return renderUi(ui, {
    wrapper: ({ children }) => (
      <TrpcTestProviders client={trpcClient} queryClient={cache}>
        {children}
      </TrpcTestProviders>
    ),
  });
};

const query = { data: undefined, isLoading: false, isFetching: false };
const mutation = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const stableUtils = new Proxy(
  {},
  {
    get: () =>
      new Proxy(
        {},
        {
          get: () => ({
            fetch: async () => ({}),
            getData: () => undefined,
            prefetch: async () => {},
            invalidate: async () => {},
          }),
        },
      ),
  },
);
const villageData = [
  {
    id: "destination",
    name: "Home village",
    mapName: "Home village",
    type: "VILLAGE",
    sector: 1539,
    hexColor: "#00ff00",
  },
];
const userRef = { current: undefined as NonNullable<UserWithRelations> | undefined };
const push = vi.fn();
const RealContentBox = ContentBox.default;
beforeEach(() => {
  cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mutation.mutate.mockClear();
  mutation.isPending = false;
  installBrowserGlobals({ resizeObserver: true });
  vi.spyOn(gameScene, "useGameScene").mockReturnValue({
    scene: { current: null },
    error: false,
    isReady: false,
  });
  actor = {
    userId: "actor",
    status: "AWAKE",
    autoWakeUp: true,
    sector: 1538,
    longitude: 10,
    latitude: 10,
    rank: "JONIN",
    isOutlaw: false,
    questData: [],
    userQuests: [],
    tutorialOn: false,
    villageId: "village",
    village: {
      id: "village",
      sector: 1538,
      type: "VILLAGE",
      structures: [],
      relationshipA: [],
      relationshipB: [],
    },
  } as never;
  userRef.current = actor;
  vi.spyOn(navigation, "usePathname").mockReturnValue("/travel");
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    push,
    replace: vi.fn(),
  } as never);
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams() as never,
  );
  vi.spyOn(UserContext, "useRequiredUserDataSelector").mockImplementation(
    () =>
      ({
        data: actor,
        timeDiff: 0,
        prepareUserUpdate: () => 1,
        updateUser: async () => {},
        refreshUser: async () => true,
      }) as never,
  );
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select(actor) }) as never,
  );
  vi.spyOn(UserContext, "useUserInfo").mockReturnValue({ notifications: [] } as never);
  vi.spyOn(UserContext, "useUserDataRef").mockReturnValue(userRef as never);
  vi.spyOn(sectorVillage, "useSectorVillage").mockReturnValue({
    sectorVillage: actor.village,
    isLoading: false,
  } as never);
  vi.spyOn(map, "useMap").mockReturnValue({
    globe: { tiles: {} },
    mapError: undefined,
  } as never);
  vi.spyOn(assetLibrary, "useMapAssetLibrary").mockReturnValue(query as never);
  vi.spyOn(sectorCache, "useSectorCacheUpdate").mockReturnValue({
    prepareSectorUpdate: () => 1,
    updateSector: async () => {},
  } as never);
  vi.spyOn(itemCache, "useItemConsumptionCacheUpdate").mockReturnValue({
    prepareItemConsume: () => 1,
    updateItemConsume: async () => {},
  } as never);
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({
    currentStep: undefined,
    completeTutorialAction: vi.fn(),
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent, topRightItems }) => (
      <div>
        {topRightContent}
        {topRightItems?.map((item) => (
          <div key={item.key} data-header-item={item.key} data-priority={item.priority}>
            {item.node}
          </div>
        ))}
        {children}
      </div>
    ),
  );
  vi.spyOn(TravelPosition, "TravelPositionLabel").mockReturnValue(
    <span>Position</span>,
  );
  const endpoint = { useQuery: () => query, useMutation: () => mutation };
  const router = new Proxy({}, { get: () => endpoint });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => stableUtils,
    village: new Proxy(
      {},
      {
        get: (_target, key) =>
          key === "getAll"
            ? { useQuery: () => ({ ...query, data: villageData }) }
            : endpoint,
      },
    ),
    travel: router,
    mapTerrain: router,
    worldMap: testApi.worldMap,
    bounty: router,
    item: router,
    combat: router,
    clan: router,
    stealth: router,
    hunting: router,
    war: router,
  });
});
afterEach(async () => {
  cleanup();
  cache.clear();
  getDefaultStore().set(selectMissionAtom, undefined);
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});
for (const [status, autoWakeUp, expected] of [
  ["AWAKE", true, true],
  ["ASLEEP", true, true],
  ["HOSPITALIZED", true, true],
  ["ASLEEP", false, false],
  ["BATTLE", true, false],
] as const) {
  it(`normal travel menu ${status} enabled=${autoWakeUp} has recoverable destination`, () => {
    Object.assign(actor, { status, autoWakeUp });
    const { result } = renderHook(useGameMenu);
    const travel = result.current.systems.find(
      (entry) => entry.id === "tutorial-travel",
    )!;
    expect(travel.href).toBe(
      expected ? "/travel" : status === "ASLEEP" ? "/home" : "/combat",
    );
  });
  it(`Quick Travel ${status} enabled=${autoWakeUp} admits explicit destination`, async () => {
    Object.assign(actor, { status, autoWakeUp });
    const view = render(<TravelPage />);
    await act(async () =>
      fireEvent.click(view.getByRole("button", { name: "Quick Travel" })),
    );
    const button = view.getByRole("button", {
      name: /Home village/,
    }) as HTMLButtonElement;
    await act(async () =>
      fireEvent.input(view.getByPlaceholderText(/Sector ID/), {
        target: { value: "1539" },
      }),
    );
    const numericButton = view.getByRole("button", {
      name: "Travel to Sector 1539",
    }) as HTMLButtonElement;
    expect({
      villageDisabled: button.disabled,
      numericDisabled: numericButton.disabled,
    }).toEqual({ villageDisabled: !expected, numericDisabled: !expected });
  });
}

it("updates the Travel destination when the saved automatic-wake preference changes", () => {
  actor.status = "ASLEEP";
  actor.autoWakeUp = true;
  const { result, rerender } = renderHook(useGameMenu);
  expect(
    result.current.systems.find((entry) => entry.id === "tutorial-travel")?.href,
  ).toBe("/travel");
  actor.autoWakeUp = false;
  rerender();
  expect(
    result.current.systems.find((entry) => entry.id === "tutorial-travel")?.href,
  ).toBe("/home");
});

it("keeps the standard Sector and Global tabs visible during the tutorial", () => {
  actor = { ...actor, tutorialOn: true, tutorialStep: 0 } as never;
  userRef.current = actor;
  const view = render(<TravelScreen />);
  expect(view.getByRole("button", { name: "Sector" })).toBeTruthy();
  expect(view.getByRole("button", { name: "Global" })).toBeTruthy();
  expect(
    view
      .getByRole("button", { name: "Sector" })
      .closest('[data-header-item="tabs"]')
      ?.getAttribute("data-priority"),
  ).toBe("0");
});

it("keeps a single guided globe shortcut as the minimap hides and reopens", () => {
  const view = render(
    <TravelNavigationHarness>
      <TravelScreen immersive />
      <TravelMinimap
        userId={actor.userId}
        sector={actor.sector}
        goals={[]}
        attach={vi.fn()}
        onOpenWorldMap={vi.fn()}
      />
    </TravelNavigationHarness>,
  );
  const target = () => view.container.querySelectorAll("#tutorial-Global");
  const dockGlobe = () => view.queryByRole("button", { name: "Show global map" });
  expect(dockGlobe()).toBeNull();
  expect(target()).toHaveLength(1);
  expect(
    view.getByRole("button", { name: /Open world map/ }).contains(target()[0]!),
  ).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Hide map" }));
  expect(target()).toHaveLength(1);
  expect(view.getByRole("button", { name: "Show global map" }).id).toBe(
    "tutorial-Global",
  );
  fireEvent.click(view.getByRole("button", { name: "Show minimap" }));
  expect(dockGlobe()).toBeNull();
});

it("keeps the map controls beside both dock buttons on narrow phones", () => {
  const view = render(
    <TravelNavigationHarness>
      <TravelScreen immersive />
    </TravelNavigationHarness>,
  );
  const controls = view.getByRole("button", { name: "Map controls" });
  expect(controls.classList.contains("size-[44px]")).toBe(true);
  expect(controls.closest(".world-tools > .sector-nav-map-controls")).toBeTruthy();
  const css = readFileSync(
    new URL("../../../src/styles/layout-sector.css", import.meta.url),
    "utf8",
  );
  const grid = css.match(
    /@media \(max-width: 365px\)\s*\{\s*\.world-tools:has\(> \.sector-nav-view:not\(:empty\)\)\s*\{([^}]*)/,
  );
  expect(grid?.[1]).toContain("grid-template-columns: 44px 32px;");
  expect(grid?.[1]).toMatch(/> \.sector-nav-map-controls\s*\{\s*grid-row: span 2;/);
});

it("switches the retained tutorial map from the bottom bar and pauses its controls with a building", async () => {
  actor = { ...actor, tutorialOn: true, tutorialStep: 0 } as never;
  userRef.current = actor;
  const renderView = (isInteractive: boolean) => (
    <TravelNavigationHarness>
      <TravelScreen immersive isInteractive={isInteractive} />
    </TravelNavigationHarness>
  );
  const view = render(renderView(true));
  const menu = view.getByRole("button", { name: "Map controls" });
  const toggle = view.getByRole("button", { name: "Show global map" });
  fireEvent.click(toggle);
  expect(view.getByRole("button", { name: "Show sector map" })).toBe(toggle);
  expect(view.getByRole("link", { name: "Village" }).id).toBe("tutorial-village");
  fireEvent.click(toggle);
  expect(view.getByRole("button", { name: "Show global map" })).toBe(toggle);
  expect(view.getByRole("button", { name: "Map controls" })).toBe(menu);
  view.rerender(renderView(false));
  expect(toggle.hasAttribute("disabled")).toBe(true);
  expect(menu.closest("[inert]")).toBeTruthy();
  view.rerender(renderView(true));
  expect(toggle.hasAttribute("disabled")).toBe(false);
  expect(menu.closest("[inert]")).toBeNull();
  expect(mutation.mutate).not.toHaveBeenCalled();
});

it.each(["Shortcut wheel", "R"])(
  "returns focus to the opener after cancelling %s",
  async (name) => {
    const view = render(<TravelNavigationHarness>{null}</TravelNavigationHarness>);
    const opener =
      name === "R"
        ? view.getByRole("link", { name: "Village" })
        : view.getByRole("button", { name });
    opener.focus();
    if (name === "R") fireEvent.keyDown(opener, { key: "r" });
    else fireEvent.click(opener);
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
    await flushRadixFocus();
    expect(document.activeElement === opener).toBe(true);
  },
);

it.each(["bank", "profile"])("keeps focus on Shortcut 8 when assigning %s", (value) => {
  const view = render(<TravelNavigationHarness>{null}</TravelNavigationHarness>);
  fireEvent.click(view.getByRole("button", { name: "Shortcut wheel" }));
  fireEvent.click(view.getByRole("button", { name: "Edit pins" }));
  const slot = view.getByLabelText("Shortcut 8");
  slot.focus();
  fireEvent.change(slot, { target: { value } });
  const updated = view.getByLabelText("Shortcut 8") as HTMLSelectElement;
  expect(document.activeElement === updated).toBe(true);
  expect(updated.value).toBe(value);
});

it("leaves focus with the destination when the wheel opens search", async () => {
  const view = render(<TravelNavigationHarness>{null}</TravelNavigationHarness>);
  const opener = view.getByRole("button", { name: "Shortcut wheel" });
  opener.focus();
  fireEvent.click(opener);
  fireEvent.click(view.getByRole("button", { name: "Search" }));
  await flushRadixFocus();
  expect(document.activeElement === opener).toBe(false);
});

it.each(["errands_total", "bank_deposit"])(
  "keeps Village and the map toggle available on the globe while guiding %s",
  async (task) => {
    // The tutorial assistant suite mocks StoryDock for the life of its Bun process.
    const realStoryDockPath = "../../../src/layout/StoryDock.tsx?real";
    const { StorySpotlight } = (await import(realStoryDockPath)) as typeof StoryDock;
    const { questId, level } = BLACKSTEEL_CHAPTERS[0];
    actor = {
      ...actor,
      rank: "GENIN",
      level,
      experience: 0,
      tutorialStep: TUTORIAL_STEPS_COUNT,
      userQuests: [
        {
          questId,
          quest: {
            id: questId,
            questType: "starter",
            content: { objectives: [{ id: "c1", task }] },
          },
        },
      ],
      questData: [{ id: questId, goals: [] }],
    } as never;
    userRef.current = actor;
    const screen = () => (
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <TravelNavigationHarness>
          <TravelScreen immersive />
          {actor.tutorialOn && (
            <StorySpotlight
              {...getStoryGuides(actor, getStoryDockItem(actor), "/travel", {
                isWorldCentric: true,
              })}
              isHidden={false}
            />
          )}
        </TravelNavigationHarness>
      </LayoutContextProvider>
    );
    const view = render(screen());
    fireEvent.click(view.getByRole("button", { name: "Show global map" }));
    expect(view.getByRole("button", { name: "Sector" })).toBeTruthy();
    actor.tutorialOn = true;
    view.rerender(screen());
    expect(view.getByRole("link", { name: "Village" }).id).toBe("tutorial-village");
    fireEvent.click(view.getByRole("button", { name: "Show sector map" }));
    expect(view.getByRole("button", { name: "Show global map" })).toBeTruthy();
  },
);

it.each(["ALLY", "ENEMY", "NEUTRAL"] as const)(
  "keeps the globe shortcut in a visited %s village and restores the home gate",
  (status) => {
    actor.sector = 1539;
    if (actor.village && status !== "NEUTRAL") {
      actor.village.relationshipB = [
        {
          id: "pact",
          villageIdA: "destination",
          villageIdB: actor.village.id,
          status,
          createdAt: null,
          updatedAt: null,
        },
      ];
    }
    const screen = () => (
      <TravelNavigationHarness>
        <TravelScreen immersive />
      </TravelNavigationHarness>
    );
    const view = render(screen());
    const globe = view.getByRole("link", { name: /Open global map/ });
    expect(globe.getAttribute("href")).toBe("/travel?view=global");
    expect(globe.getAttribute("data-relation")).toBe(status);
    expect(globe.textContent?.toUpperCase()).toBe(status);
    actor.sector = 1538;
    view.rerender(screen());
    expect(view.getByRole("link", { name: "Village" })).toBeTruthy();
  },
);

it("returns from the globe with the center shortcut and restores Village without moving", () => {
  const view = render(
    <TravelNavigationHarness>
      <TravelScreen immersive />
    </TravelNavigationHarness>,
  );
  const globe = view.getByRole("button", { name: "Show global map" });
  fireEvent.click(globe);
  expect(view.queryByRole("link", { name: "Village" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Sector" }));
  expect(view.getByRole("link", { name: "Village" }).id).toBe("tutorial-village");
  fireEvent.click(globe);
  fireEvent.keyDown(document.body, { key: "v" });
  expect(view.getByRole("button", { name: "Show global map" })).toBe(globe);
  expect(mutation.mutate).not.toHaveBeenCalled();
});

it("opens the sector to resume a route and allows the globe while walking", () => {
  const view = render(
    <TravelNavigationHarness>
      <TravelScreen immersive />
    </TravelNavigationHarness>,
  );
  const store = getDefaultStore();
  const globe = view.getByRole("button", { name: "Show global map" });
  fireEvent.click(globe);
  act(() => store.set(missionEncounterAtom, "resume"));
  expect(view.getByRole("button", { name: "Show global map" })).toBe(globe);
  act(() => store.set(missionEncounterAtom, "walking"));
  fireEvent.click(globe);
  expect(view.getByRole("button", { name: "Show sector map" })).toBe(globe);
  expect(store.get(missionEncounterAtom)).toBe("walking");
  act(() => store.set(missionEncounterAtom, "interact"));
  expect(view.getByRole("button", { name: "Show global map" })).toBe(globe);
});

it("reveals a resident walk once and returns to the sector for the conversation", () => {
  const view = render(
    <TravelNavigationHarness>
      <TravelScreen immersive />
    </TravelNavigationHarness>,
  );
  const store = getDefaultStore();
  const globe = view.getByRole("button", { name: "Show global map" });
  const visit = { post: "hall", selection: { questId: "quest", attempt: "ending" } };
  const walk = { ...visit, walking: true } as const;
  fireEvent.click(globe);
  act(() => store.set(missionEncounterAtom, walk));
  expect(view.getByRole("button", { name: "Show global map" })).toBe(globe);
  fireEvent.click(globe);
  expect(view.getByRole("button", { name: "Show sector map" })).toBe(globe);
  expect(store.get(missionEncounterAtom)).toBe(walk);
  act(() => store.set(missionEncounterAtom, visit));
  expect(view.getByRole("button", { name: "Show global map" })).toBe(globe);
});

it("reveals each local field walk once when the logbook closes", () => {
  const screen = (isInteractive: boolean) => (
    <TravelNavigationHarness>
      <TravelScreen immersive isInteractive={isInteractive} />
    </TravelNavigationHarness>
  );
  const view = render(screen(true));
  const store = getDefaultStore();
  const globe = view.getByRole("button", { name: "Show global map" });
  fireEvent.click(globe);
  act(() => store.set(selectMissionAtom, "quest", null, "guard"));
  expect(view.getByRole("button", { name: "Show sector map" })).toBe(globe);
  for (let request = 0; request < 2; request++) {
    view.rerender(screen(false));
    act(() => store.set(selectMissionAtom, "quest", "fieldWalk", "guard"));
    view.rerender(screen(true));
    expect(view.getByRole("button", { name: "Show global map" })).toBe(globe);
    expect(store.get(missionEncounterAtom)).toBeNull();
    fireEvent.click(globe);
    expect(view.getByRole("button", { name: "Show sector map" })).toBe(globe);
  }
});

it("keeps the global view during an active journey", () => {
  actor.status = "TRAVEL";
  actor.travelFinishAt = new Date(Date.now() + 60_000);
  const view = render(
    <TravelNavigationHarness>
      <TravelScreen immersive />
    </TravelNavigationHarness>,
  );
  expect(view.queryByRole("button", { name: "Sector" })).toBeNull();
  expect(
    view.getByRole("button", { name: "Show sector map" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(mutation.mutate).not.toHaveBeenCalled();
});

it.each(["controls=open", "view=global"])(
  "consumes a bottom-navigation request from an ordinary page (%s)",
  async (request) => {
    vi.spyOn(navigation, "useSearchParams").mockReturnValue(
      new URLSearchParams(`${request}&keep=value`) as never,
    );
    const replace = vi.fn();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ push, replace } as never);
    const view = render(
      <TravelNavigationHarness>
        <TravelScreen immersive />
      </TravelNavigationHarness>,
    );
    if (request === "controls=open")
      expect(
        view
          .getByRole("button", { name: "Map controls" })
          .getAttribute("aria-expanded"),
      ).toBe("true");
    else expect(view.getByRole("button", { name: "Show sector map" })).toBeTruthy();
    expect(replace).toHaveBeenCalledWith("/travel?keep=value", { scroll: false });
  },
);

it("keeps Quick Travel disabled for the current sector", async () => {
  actor.status = "ASLEEP";
  actor.sector = 1539;
  const view = render(<TravelPage />);
  await act(async () =>
    fireEvent.click(view.getByRole("button", { name: "Quick Travel" })),
  );
  expect(
    (view.getByRole("button", { name: /Home village/ }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(mutation.mutate).not.toHaveBeenCalled();
});

for (const procedure of ["activateStealth", "useSensory"] as const)
  it.each([true, false])(
    `projects confirmed recovery for ${procedure} without action data (success=%p)`,
    async (success) => {
      const key = ["profile", "actor"];
      actor.status = "ASLEEP";
      const initial = {
        userData: { ...actor, curHealth: 5, curChakra: 6, curStamina: 7 },
      };
      cache.setQueryData(key, initial);
      const read = vi.fn(async () => initial);
      const observer = new QueryObserver(cache, {
        queryKey: key,
        queryFn: read,
        staleTime: Infinity,
      });
      const unsubscribe = observer.subscribe(() => {});
      vi.spyOn(UserContext, "useRequiredUserDataSelector").mockReturnValue({
        data: actor,
        timeDiff: 0,
        prepareUserUpdate: () => prepareUserUpdate(cache, key),
        updateUser: (patch: UserUpdate | undefined, options?: UserUpdateOptions) =>
          updateUserCache(cache, key, patch, options),
      } as never);
      let callbacks: {
        onMutate: () => number | undefined;
        onSuccess: (
          result: BaseServerResponse,
          input: undefined,
          revision: number | undefined,
        ) => void | Promise<void>;
      };
      Object.assign(client.api, {
        stealth: new Proxy(
          {},
          {
            get: (_target, name) => ({
              useMutation: (options: typeof callbacks) => {
                if (name === procedure) callbacks = options;
                return mutation;
              },
            }),
          },
        ),
      });
      try {
        render(<TravelPage />);
        await act(async () => {
          await callbacks.onSuccess(
            {
              success,
              message: "Recovery confirmed",
              userRecovery: {
                userId: String(actor.userId),
                activity: { status: "AWAKE" },
                userPatch: {
                  status: "AWAKE",
                  curHealth: 100,
                  curChakra: 100,
                  curStamina: 100,
                },
              },
            },
            undefined,
            callbacks.onMutate(),
          );
        });
        expect(cache.getQueryData(key)).toMatchObject({
          userData: {
            status: "AWAKE",
            curHealth: 5,
            curChakra: 6,
            curStamina: 7,
          },
        });
        expect(read).not.toHaveBeenCalled();
        expect(cache.getQueryState(key)?.isInvalidated).toBe(false);
      } finally {
        unsubscribe();
      }
    },
  );

for (const outcome of ["transport error", "success", "rejected"] as const)
  it.each([
    "ASLEEP",
    "HOSPITALIZED",
    "missing snapshot",
    "pre-travel refresh",
    "failed recovery read",
    "missing revision",
    "superseded snapshot",
  ] as const)(
    `reconciles global journey ${outcome} from %s without leaving successful admission on a stale profile`,
    async (initialStatus) => {
      const key = ["profile", "actor"];
      actor.status = initialStatus === "HOSPITALIZED" ? "HOSPITALIZED" : "ASLEEP";
      actor.travelFinishAt = null;
      const initial = {
        userData: { ...actor, curHealth: 5, curChakra: 6, curStamina: 7 },
        notifications:
          initialStatus === "HOSPITALIZED"
            ? [{ color: "red", href: "/hospital", name: "In hospital" }]
            : [],
      };
      const canonical = {
        ...initial,
        notifications: [],
        userData: {
          ...initial.userData,
          status: "TRAVEL" as const,
          sector: 1539,
          travelFinishAt: new Date(Date.now() + 10000),
          curHealth: 100,
          curChakra: 100,
          curStamina: 100,
        },
      };
      cache.setQueryData(key, initial);
      let failRead = initialStatus === "failed recovery read";
      const read = vi.fn(async () => {
        if (failRead) throw new Error("Profile unavailable");
        return canonical;
      });
      const observer = new QueryObserver(cache, {
        queryKey: key,
        staleTime: Infinity,
        queryFn: read,
      });
      const unsubscribe = observer.subscribe(() => {});
      const updateUser = (patch: UserUpdate | undefined, options?: UserUpdateOptions) =>
        updateUserCache(cache, key, patch, options);
      vi.spyOn(UserContext, "useRequiredUserDataSelector").mockReturnValue({
        data: actor,
        timeDiff: 0,
        prepareUserUpdate: () => prepareUserUpdate(cache, key),
        updateUser,
        refreshUser: async () => {
          await cache.cancelQueries({ queryKey: key, exact: true });
          const refreshed = await observer.refetch();
          return refreshed.isSuccess;
        },
      } as never);
      type Previous =
        | {
            status: typeof actor.status;
            travelFinishAt: Date | null;
            revision: number | undefined;
          }
        | undefined;
      const recovery = {
        userId: String(actor.userId),
        userPatch: {
          status: "AWAKE" as const,
          curHealth: 100,
          curChakra: 100,
          curStamina: 100,
        },
      };
      let callbacks: {
        onMutate: (input: { sector: number }) => Promise<Previous>;
        onError: (
          error: Error,
          input: { sector: number },
          previous: Previous,
        ) => Promise<void>;
        onSuccess: (
          result: {
            success: boolean;
            message: string;
            actionNotice?: string;
            userRecovery?: typeof recovery;
            data?: typeof canonical.userData;
          },
          input: { sector: number },
          previous: Previous,
        ) => Promise<void>;
      };
      const endpoint = { useQuery: () => query, useMutation: () => mutation };
      Object.assign(client.api, {
        useUtils: () => stableUtils,
        travel: new Proxy(
          {},
          {
            get: (_target, name) =>
              name === "startGlobalMove"
                ? {
                    useMutation: (options: typeof callbacks) => {
                      callbacks = options;
                      return mutation;
                    },
                  }
                : endpoint,
          },
        ),
      });
      try {
        const view = render(<TravelPage />);
        let preserved: unknown;
        await act(async () => {
          const previous = await callbacks.onMutate({ sector: 1539 });
          expect(cache.getQueryData<typeof initial>(key)?.userData.status).toBe(
            "TRAVEL",
          );
          const context = initialStatus === "missing snapshot" ? undefined : previous;
          if (context && initialStatus === "missing revision")
            context.revision = undefined;
          if (initialStatus === "superseded snapshot") {
            cache.setQueryData<typeof initial>(
              key,
              (current) =>
                current && {
                  ...current,
                  userData: { ...current.userData, money: 73 },
                },
            );
          }
          if (
            initialStatus === "pre-travel refresh" ||
            initialStatus === "failed recovery read"
          )
            cache.setQueryData(key, initial);
          preserved = cache.getQueryData(key);
          if (outcome === "transport error") {
            await callbacks.onError(
              new Error("Response lost after commit"),
              { sector: 1539 },
              context,
            );
          } else {
            await callbacks.onSuccess(
              outcome === "success"
                ? {
                    success: true,
                    message: "Journey started",
                    actionNotice: "Recovered",
                    userRecovery: recovery,
                    data: canonical.userData,
                  }
                : { success: false, message: "Your status changed. Please try again." },
              { sector: 1539 },
              context,
            );
          }
        });
        const failedRecovery =
          outcome === "success" && initialStatus === "failed recovery read";
        if (failedRecovery) {
          expect(cache.getQueryState(key)?.status).toBe("error");
          expect(view.getByText("Home village")).toBeTruthy();
          expect(view.getByText(/s remaining/)).toBeTruthy();
          expect(
            view.getByText(
              "Your trip has started. Reconnect to confirm your location.",
            ),
          ).toBeTruthy();
          failRead = false;
          await act(async () =>
            fireEvent.click(view.getByRole("button", { name: "Retry connection" })),
          );
          expect(view.queryByRole("button", { name: "Retry connection" })).toBeNull();
        }
        const needsReconciliation =
          outcome === "success" &&
          initialStatus !== "ASLEEP" &&
          initialStatus !== "HOSPITALIZED";
        expect(read).toHaveBeenCalledTimes(
          failedRecovery ? 2 : needsReconciliation ? 1 : 0,
        );
        if (
          needsReconciliation ||
          initialStatus === "ASLEEP" ||
          initialStatus === "HOSPITALIZED"
        ) {
          expect(cache.getQueryData(key)).toMatchObject(
            outcome === "success" ? canonical : initial,
          );
        } else {
          expect(cache.getQueryData(key)).toEqual(preserved);
        }
        expect(cache.getQueryState(key)?.isInvalidated).toBe(false);
      } finally {
        unsubscribe();
      }
    },
  );

it("lets a building finish its access guard before the map redirects an unavailable player", () => {
  push.mockClear();
  actor.status = "BATTLE";
  const view = render(<TravelScreen immersive isInteractive={false} />);
  expect(push).not.toHaveBeenCalled();
  view.rerender(<TravelScreen immersive isInteractive />);
  expect(push).toHaveBeenCalledWith("/combat");
});

it.each(["World Travel", "Auto Travel"])(
  "retains the %s request without a portaled action while a building is open",
  async (title) => {
    let session: ReturnType<typeof useTravelSession>;
    function RetainedTravel({ isInteractive }: { isInteractive: boolean }) {
      session = useTravelSession(isInteractive);
      return <TravelView session={session} immersive isInteractive={isInteractive} />;
    }
    const view = render(<RetainedTravel isInteractive />);
    await act(async () => {
      if (title === "World Travel") session.initiateTravelToSector(1539);
      else session.setLocationRequest({ sector: 1539 });
    });
    expect(view.getByRole("dialog", { name: title })).toBeTruthy();
    await act(async () => {
      view.rerender(<RetainedTravel isInteractive={false} />);
      await flushRadixFocus();
    });
    expect(view.queryByRole("dialog", { name: title })).toBeNull();
    view.rerender(<RetainedTravel isInteractive />);
    expect(view.getByRole("dialog", { name: title })).toBeTruthy();
    expect(mutation.mutate).not.toHaveBeenCalled();
  },
);

it.each([
  ["AWAKE", false],
  ["ASLEEP", true],
] as const)(
  "starts a trip its link already confirmed for a player who is %s, unless they cannot set out",
  async (status, asks) => {
    Object.assign(actor, { status, autoWakeUp: false });
    let session: ReturnType<typeof useTravelSession>;
    function RequestedTravel() {
      session = useTravelSession(true);
      return <TravelView session={session} immersive isInteractive />;
    }
    const view = render(<RequestedTravel />);
    await act(async () => {
      session.setLocationRequest({ sector: 1539, confirmed: true });
    });
    if (asks) {
      expect(view.getByRole("dialog", { name: "Auto Travel" })).toBeTruthy();
    } else {
      expect(view.queryByRole("dialog", { name: "Auto Travel" })).toBeNull();
      expect(session!.locationRequest).toBeNull();
    }
  },
);

it.each([
  ["a pasted link", "sector=1539&confirmed=1", null],
  [
    "a reader outside the confirmed route",
    "sector=1539&longitude=5&latitude=2&reader=chart",
    "/travel?sector=1539&longitude=5&latitude=2",
  ],
  ["another place's confirmation", "sector=1539", "/travel?sector=1540"],
  ["the control that named it", "sector=1539", "/travel?sector=1539"],
] as const)(
  "asks before a trip from %s unless its control confirmed it",
  async (_, params, confirmedHref) => {
    getDefaultStore().set(confirmedTravelHrefAtom, confirmedHref);
    vi.spyOn(navigation, "useSearchParams").mockReturnValue(
      new URLSearchParams(params) as never,
    );
    const view = render(
      <TravelNavigationHarness>
        <TravelScreen immersive />
      </TravelNavigationHarness>,
    );
    await act(async () => {});
    const startsAtOnce = confirmedHref === "/travel?sector=1539";
    expect(!!view.queryByRole("dialog", { name: "Auto Travel" })).toBe(!startsAtOnce);
    expect(mutation.mutate).toHaveBeenCalledTimes(startsAtOnce ? 1 : 0);
    expect(getDefaultStore().get(confirmedTravelHrefAtom)).toBeNull();
  },
);

it.each([
  [10, ""],
  [11, ""],
  [10, "&reader=chart"],
  [11, "&reader=chart"],
] as const)(
  "asks for travel only when the visit requires a move (x=%i%s)",
  async (x, reader) => {
    vi.spyOn(navigation, "useSearchParams").mockReturnValue(
      new URLSearchParams(`sector=1538&longitude=${x}&latitude=10${reader}`) as never,
    );
    const view = render(
      <TravelNavigationHarness>
        <TravelScreen immersive />
      </TravelNavigationHarness>,
    );
    await act(async () => {});
    expect(!!view.queryByRole("dialog", { name: "Auto Travel" })).toBe(x !== 10);
    expect(mutation.mutate).not.toHaveBeenCalled();
  },
);

it("pauses war discovery in the bottom bar while a building is open", () => {
  const screen = (isInteractive: boolean) => (
    <TravelNavigationHarness>
      <TravelScreen immersive isInteractive={isInteractive} />
    </TravelNavigationHarness>
  );
  const view = render(screen(true));
  fireEvent.click(view.getByRole("button", { name: "Map controls" }));
  expect(view.getByRole("button", { name: "Quick Travel" })).toBeTruthy();
  expect(view.getByRole("button", { name: /^Compass:/ })).toBeTruthy();
  expect(view.queryByRole("button", { name: "Expand world" })).toBeNull();
  expect(view.getByText("War")).toBeTruthy();
  view.rerender(screen(false));
  expect(view.queryByText("War")).toBeNull();
  view.rerender(screen(true));
  expect(view.getByText("War")).toBeTruthy();
});

it.each([false, true])(
  "keeps sector loadouts in their layout controls (immersive=%s)",
  async (immersive) => {
    vi.spyOn(ContentBox, "default").mockImplementation(RealContentBox);
    vi.spyOn(JutsuLoadoutSelector, "default").mockReturnValue(
      <button type="button">Jutsu loadout</button>,
    );
    vi.spyOn(ItemLoadoutSelector, "default").mockReturnValue(
      <button type="button">Item loadout</button>,
    );
    let session: ReturnType<typeof useTravelSession>;
    function LoadedTravel() {
      session = useTravelSession();
      return (
        <TravelView
          session={{ ...session, showSector: !session.isGlobal }}
          immersive={immersive}
        />
      );
    }
    const view = render(
      <TravelNavigationHarness>
        <LoadedTravel />
      </TravelNavigationHarness>,
    );
    const box = view.container.querySelector("[data-content-box]");
    let loadouts: Element | null | undefined;
    if (immersive) {
      expect(view.queryByRole("button", { name: "Jutsu loadout" })).toBeNull();
      expect(view.queryByRole("button", { name: "Item loadout" })).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Map controls" }));
      const controls = view.getByRole("region", { name: "Map controls" });
      loadouts = view.getByRole("group", { name: "Loadouts" });
      expect(controls.contains(loadouts)).toBe(true);
      expect(loadouts.parentElement?.lastElementChild === loadouts).toBe(true);
      expect(box?.nextElementSibling === null).toBe(true);
    } else {
      expect(view.queryByRole("button", { name: "Map controls" })).toBeNull();
      expect(view.queryByRole("button", { name: "Expand world" })).toBeNull();
      loadouts = box?.nextElementSibling;
    }
    expect(
      loadouts?.contains(view.getByRole("button", { name: "Jutsu loadout" })),
    ).toBe(true);
    expect(loadouts?.contains(view.getByRole("button", { name: "Item loadout" }))).toBe(
      true,
    );
    await act(async () => session.setActiveTab(session.globalLink));
    expect(view.queryByRole("button", { name: "Jutsu loadout" })).toBeNull();
    expect(view.queryByRole("button", { name: "Item loadout" })).toBeNull();
  },
);

it.each([false, true])(
  "hides the Travel heading only when immersive=%s",
  (immersive) => {
    render(<TravelScreen immersive={immersive} />);
    expect(ContentBox.default).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Travel", hideTitle: immersive }),
      undefined,
    );
  },
);

/** Render the same retained footer slots supplied by the sector frame. */
function TravelNavigationHarness({ children }: { children: ReactNode }) {
  const value = useTravelNavigation(true, actor);
  return (
    <TravelNavigationContext value={value}>
      <div>{children}</div>
      <WorldShortcutsProvider config={DEFAULT_MOBILE_NAV_CONFIG} userId={actor.userId}>
        <SectorDock
          userData={actor}
          location={{ id: "tutorial-village", name: "Horizon", href: "/village" }}
          onRightSideBarOpenChange={vi.fn()}
          leftSideBarOpen={false}
          rightSideBarOpen={false}
        />
      </WorldShortcutsProvider>
    </TravelNavigationContext>
  );
}
