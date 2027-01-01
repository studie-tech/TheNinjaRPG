import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { PropsWithChildren } from "react";
import * as client from "@/app/_trpc/client";
import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import * as map from "@/hooks/map";
import * as navigation from "@/hooks/navigation";
import * as tutorial from "@/hooks/tutorial";
import * as items from "@/hooks/useItemActions";
import * as sectorCache from "@/hooks/useSectorCacheUpdate";
import { useTravelSession } from "@/hooks/useTravelSession";
import { packSectorMap } from "@/libs/sector-map/packing";
import type { GlobalMapData } from "@/libs/sector-map/world-types";
import * as toast from "@/libs/toast";
import { SECTOR_DATA_STALE_MS } from "@/libs/travel";
import type { UserWithRelations } from "@/routers/profile";
import {
  buildSectorWindowLayout,
  getSectorNeighborIds,
} from "@/server/utils/sectorMap";
import * as layout from "@/utils/LayoutContext";
import * as userContext from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { sectorMap } from "../setup/sectorMap";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const clients: QueryClient[] = [];
const globe = {
  tiles: Array.from({ length: 16 }, () => ({})),
} as unknown as GlobalMapData;
const completeTutorialAction = vi.fn(async () => undefined);
const navigate = vi.fn();
const announce = vi.fn();
let user: UserWithRelations;
let currentStep: ReturnType<typeof tutorial.useTutorialStep>["currentStep"];
const updateUser = vi.fn(async (patch: unknown, _options?: unknown) => {
  if (user && patch)
    Object.assign(user, typeof patch === "function" ? patch(user) : patch);
  return true;
});
const refreshUser = vi.fn(async () => true);

beforeEach(() => {
  vi.clearAllMocks();
  installBrowserGlobals();
  localStorage.clear();
  user = {
    userId: "traveller",
    username: "Traveller",
    sector: 1,
    longitude: 0,
    latitude: 0,
    status: "AWAKE",
    rank: "STUDENT",
    isOutlaw: false,
    tutorialOn: false,
    tutorialStep: 0,
    travelFinishAt: null,
    warMission: { id: "mission", sector: 1 },
    userQuests: [],
    questData: [],
  } as unknown as NonNullable<UserWithRelations>;
  currentStep = undefined;
  mockUserContextValue(() => ({
    data: user,
    timeDiff: 0,
    updateUser,
    refreshUser,
    prepareUserUpdate: () => 11,
  }));
  vi.spyOn(userContext, "useUserDataRef").mockImplementation(() => ({ current: user }));
  vi.spyOn(map, "useMap").mockReturnValue({ globe, mapError: false });
  vi.spyOn(tutorial, "useTutorialStep").mockImplementation(
    () => ({ currentStep, completeTutorialAction }) as never,
  );
  vi.spyOn(items, "useConsumeItem").mockReturnValue({
    consume: vi.fn(),
    isConsuming: false,
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: navigate,
    replace: navigate,
  } as never);
  vi.spyOn(toast, "showMutationToast").mockImplementation(announce);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: testApi.useUtils,
    village: testApi.village,
    travel: testApi.travel,
    mapAsset: testApi.mapAsset,
    mapTerrain: testApi.mapTerrain,
    worldMap: testApi.worldMap,
    bounty: testApi.bounty,
    item: testApi.item,
    hunting: testApi.hunting,
    gathering: testApi.gathering,
    clan: testApi.clan,
    combat: testApi.combat,
  });
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const setup = (
  respond?: (path: string, input: unknown) => unknown,
  readWorld?: (path: string, input: unknown) => unknown,
) => {
  const read = vi.fn((path: string, input: unknown) => {
    if (readWorld && path.startsWith("worldMap.")) return readWorld(path, input);
    if (path === "village.getAll")
      return [{ id: "home", name: "Horizon", type: "SAFEZONE", sector: 1 }];
    if (path === "travel.getSectorData") return { sectorData: { village: null } };
    if (path === "worldMap.getPackedSectorWindow") {
      const { sector } = input as { sector: number };
      return {
        center: sector,
        windowLayouts: [{ center: sector, entries: [{ sector, dx: 0, dy: 0 }] }],
        sectors: [
          {
            sector,
            dx: 0,
            dy: 0,
            map: packSectorMap(sectorMap(3, 3, undefined, { sector })),
          },
        ],
      };
    }
    if (
      [
        "mapAsset.getAll",
        "mapTerrain.getAll",
        "bounty.getTrackedBounties",
        "item.getUserItems",
      ].includes(path)
    )
      return [];
    if (respond) return respond(path, input);
    throw new Error(`Unexpected travel operation: ${path}`);
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(queryClient);
  const trpcClient = fakeTrpcClient(read);
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      {children}
    </TrpcTestProviders>
  );
  return {
    ...renderHook((isInteractive: boolean = true) => useTravelSession(isInteractive), {
      wrapper,
    }),
    read,
    queryClient,
  };
};

const ready = async (test: ReturnType<typeof setup>) => {
  await waitFor(() =>
    expect(test.result.current.currentSectorMap?.sector).toBe(user?.sector),
  );
};

const admission = (sector = 2) => ({
  success: true,
  message: "Travelling",
  fromSector: 1,
  durationMs: 5000,
  data: {
    sector,
    longitude: 2,
    latitude: 2,
    status: "TRAVEL" as const,
    travelFinishAt: new Date(Date.now() + 5000),
  },
});

describe("travel session ownership", () => {
  it("loads without a view or route, retaining its selection across host renders", async () => {
    const test = setup();
    await ready(test);
    act(() => test.result.current.setFocusSector(2));
    test.rerender();
    expect(test.result.current.focusSector).toBe(2);
    expect(test.result.current.activeTab).toBe("You");
    expect(
      test.read.mock.calls.filter(
        ([path]) => path === "worldMap.getPackedSectorWindow",
      ),
    ).toEqual([["worldMap.getPackedSectorWindow", { sector: 1 }]]);
    expect(navigate).not.toHaveBeenCalled();
    expect(test.read.mock.calls.every(([path]) => !path.endsWith("Move"))).toBe(true);
  });

  it("warms presence during map loading only for the interactive sector", async () => {
    const map = deferred();
    const test = setup(undefined, () => map.promise);
    const reads = () =>
      test.read.mock.calls.filter(([path]) => path === "travel.getSectorData");
    await waitFor(() =>
      expect(reads()).toEqual([["travel.getSectorData", { sector: 1 }]]),
    );
    expect(test.result.current.sectorWindow).toBeUndefined();
    const { setActiveTab, globalLink, sectorLink } = test.result.current;
    act(() => setActiveTab(globalLink));
    user = { ...user!, sector: 2 };
    test.rerender();
    test.rerender(false);
    act(() => setActiveTab(sectorLink));
    expect(reads()).toHaveLength(1);
    test.rerender(true);
    await waitFor(() => expect(reads()).toHaveLength(2));
    expect(reads()[1]).toEqual(["travel.getSectorData", { sector: 2 }]);
    test.rerender(false);
    test.rerender(true);
    expect(reads()).toHaveLength(2);
  });

  it("re-aims the globe only when the minimap names a destination", async () => {
    const test = setup();
    await ready(test);
    const { openWorldMap, setActiveTab, sectorLink, globalLink } = test.result.current;
    act(() => openWorldMap(2));
    expect(test.result.current.globeFocusSector).toBe(2);
    expect(test.result.current.isGlobal).toBe(true);
    const revision = test.result.current.globeFocusRevision;
    act(() => setActiveTab(sectorLink));
    act(() => setActiveTab(globalLink));
    act(() => setActiveTab(sectorLink));
    act(() => openWorldMap());
    expect(test.result.current.globeFocusRevision).toBe(revision);
    act(() => setActiveTab(sectorLink));
    act(() => openWorldMap(2));
    expect(test.result.current.globeFocusSector).toBe(2);
    expect(test.result.current.globeFocusRevision).toBe(revision + 1);
  });

  it("keeps hook ordering through profile loading and leaves status redirects to its host", async () => {
    const loaded = user as NonNullable<UserWithRelations>;
    user = undefined;
    const test = setup();
    expect(test.result.current.userData).toBeUndefined();
    user = loaded;
    test.rerender();
    await ready(test);
    for (const status of ["ASLEEP", "HOSPITALIZED", "BATTLE"] as const) {
      user = { ...loaded, status };
      test.rerender();
      expect(test.result.current.userData?.status).toBe(status);
    }
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(["GATHERING", "HUNTER"] as const)(
    "discards only the pending %s read before global travel commits",
    async (occupation) => {
      user = { ...user!, occupation };
      const move = deferred<ReturnType<typeof admission>>();
      const test = setup(() => move.promise);
      await ready(test);
      const key = (sector: number) =>
        occupation === "GATHERING"
          ? getQueryKey(testApi.gathering.sources, { sector }, "query")
          : getQueryKey(testApi.hunting.getTrails, { sector }, "query");
      const cache = test.queryClient;
      const pending = deferred();
      cache.setQueryData(key(1), ["source"]);
      cache.setQueryData(key(2), ["destination"]);
      const late = cache.prefetchQuery({
        queryKey: key(1),
        staleTime: 0,
        queryFn: async () => {
          await pending.promise;
          return [];
        },
      });
      expect(cache.getQueryState(key(1))?.fetchStatus).toBe("fetching");
      act(() => test.result.current.handleGlobalMove(2));
      await waitFor(() => expect(test.result.current.isStartingTravel).toBe(true));
      pending.resolve();
      await late;
      expect(cache.getQueryState(key(1))).toMatchObject({
        data: ["source"],
        isInvalidated: true,
      });
      expect(cache.getQueryState(key(2))?.isInvalidated).toBe(false);
      await act(async () => move.resolve(admission()));
      await waitFor(() => expect(test.result.current.isStartingTravel).toBe(false));
    },
  );

  it("waits for admission before applying destination coordinates and clears local movement", async () => {
    const pending = deferred<ReturnType<typeof admission>>();
    const test = setup((path) => {
      if (path === "travel.startGlobalMove") return pending.promise;
      throw new Error(path);
    });
    await ready(test);
    act(() => {
      test.result.current.setTargetPosition({ x: 1, y: 1 });
    });
    act(() => test.result.current.handleGlobalMove(2));
    await waitFor(() => expect(test.result.current.isStartingTravel).toBe(true));
    expect(test.result.current.targetPosition).toBeNull();
    expect(user).toMatchObject({
      sector: 1,
      longitude: 0,
      latitude: 0,
      status: "TRAVEL",
    });
    expect(test.read).not.toHaveBeenCalledWith("travel.getSectorData", { sector: 2 });
    expect(updateUser.mock.calls[0]?.[0]).not.toHaveProperty("sector");
    expect(user?.warMission?.id).toBe("mission");
    await act(async () => pending.resolve(admission()));
    await waitFor(() => expect(test.result.current.isStartingTravel).toBe(false));
    expect(user).toMatchObject({
      sector: 2,
      longitude: 2,
      latitude: 2,
      status: "TRAVEL",
      warMission: null,
    });
    expect(test.result.current.isGlobal).toBe(true);
    expect(test.read).toHaveBeenCalledWith("travel.getSectorData", { sector: 2 });
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    ["fresh", 2_000, 5_000, 0, 0],
    ["already stale", SECTOR_DATA_STALE_MS, 5_000, 0, 1],
    ["expired during travel", 2_000, 10_000, 0, 1],
    ["expired during settlement", 2_000, 5_000, 3_000, 1],
  ] as const)(
    "rechecks cached destination presence on arrival (%s)",
    async (_age, initialAge, duration, settlement, reads) => {
      let now = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => now);
      const test = setup(() => {
        now += settlement;
        return { success: true, userPatch: { status: "AWAKE", travelFinishAt: null } };
      });
      await ready(test);
      const input = { sector: 2 };
      const key = getQueryKey(testApi.travel.getSectorData, input, "query");
      const roster = {
        sectorData: input,
        users: [
          { ...user!, sector: 2 },
          { userId: "departed", sector: 2 },
        ],
        overworldAis: [],
        questPlacements: [],
      };
      const updatedAt = now - initialAge;
      test.queryClient.setQueryData(key, roster, { updatedAt });
      user = {
        ...user!,
        ...admission().data,
        travelFinishAt: new Date(now + duration),
      };
      test.queryClient.setQueryData(
        getQueryKey(testApi.profile.getUser, undefined, "query"),
        { userData: user },
      );
      test.rerender();
      await ready(test);
      expect(test.result.current.isPreparingSector).toBe(true);
      expect(test.read).not.toHaveBeenCalledWith("travel.getSectorData", input);

      const options = {
        queryKey: key,
        queryFn: vi.fn(async () => ({ ...roster, users: [user] })),
        staleTime: SECTOR_DATA_STALE_MS,
      };
      const observer = new QueryObserver(test.queryClient, {
        ...options,
        enabled: false,
      });
      const stop = observer.subscribe(() => {});
      try {
        now += duration;
        act(() => test.result.current.finishGlobalMove());
        await waitFor(() =>
          expect(completeTutorialAction).toHaveBeenCalledWith("travelArrive"),
        );
        expect(test.queryClient.getQueryState(key)).toMatchObject({
          isInvalidated: reads > 0,
          dataUpdatedAt: reads ? updatedAt : now,
        });
        expect(test.read).not.toHaveBeenCalledWith("travel.getSectorData", input);
        observer.setOptions({ ...options, enabled: true });
        expect(options.queryFn).toHaveBeenCalledTimes(reads);
        if (!reads)
          expect(test.queryClient.getQueryData(key)).toMatchObject({
            users: [{ longitude: 2 }, { userId: "departed" }],
          });
      } finally {
        stop();
      }
    },
  );

  it("restores the prior status and deadline after a rejected admission", async () => {
    const test = setup(() => ({ success: false, message: "Not available" }));
    await ready(test);
    act(() => test.result.current.handleGlobalMove(2));
    await waitFor(() => expect(announce).toHaveBeenCalled());
    await waitFor(() => expect(test.result.current.isStartingTravel).toBe(false));
    expect(user).toMatchObject({ status: "AWAKE", travelFinishAt: null, sector: 1 });
    expect(user?.warMission?.id).toBe("mission");
    expect(completeTutorialAction).not.toHaveBeenCalled();
  });

  it("keeps confirmed travel recoverable when profile reconciliation fails", async () => {
    const test = setup(() => admission());
    await ready(test);
    updateUser.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    refreshUser.mockResolvedValueOnce(false);
    act(() => test.result.current.handleGlobalMove(2));
    await waitFor(() => expect(test.result.current.admissionRecovery?.sector).toBe(2));
    expect(test.result.current.travelState?.sector).toBe(2);
    expect(test.result.current.canTravelTo(3)).toBe(false);
    refreshUser.mockImplementationOnce(async () => {
      user = { ...user!, ...admission().data };
      return true;
    });
    await act(async () => test.result.current.retryAdmission());
    expect(test.result.current.admissionRecovery).toBeNull();
    expect(test.result.current.travelState).toMatchObject({
      sector: 2,
      status: "TRAVEL",
    });
    expect(refreshUser).toHaveBeenCalledTimes(2);
  });

  it.each(["preview", "confirmed", "offline"])(
    "shares an in-flight ring at a crossing and falls back on failure (%s)",
    async (crossing) => {
      const ring = deferred();
      const layout = (center: number) => ({
        center,
        entries: [center - 1, center, center + 1].filter(Boolean).map((sector) => ({
          sector,
          dx: sector - center,
          dy: 0,
        })),
      });
      const entry = (sector: number) => ({
        sector,
        map: packSectorMap(sectorMap(3, 3, undefined, { sector })),
      });
      const test = setup(undefined, async (path, input) => {
        if (path === "worldMap.getPackedSectorWindow") {
          const { sector: center } = input as { sector: number };
          return {
            center,
            windowLayouts: [layout(center), layout(center + 1)],
            sectors: layout(center).entries.map((e) => ({ ...e, ...entry(e.sector) })),
          };
        }
        const { center } = input as { center: number };
        if (center === 1) await ring.promise;
        return {
          windowLayouts: [layout(center), layout(center + 1)],
          entries: [entry(center + 2)],
          missingSectors: [],
        };
      });
      await ready(test);
      const boots = () =>
        test.read.mock.calls.filter(
          ([path]) => path === "worldMap.getPackedSectorWindow",
        );
      if (crossing === "preview") {
        act(() =>
          test.result.current.sectorWindow!.stream.onWindowPreview({
            from: 1,
            sector: 2,
          }),
        );
      } else {
        user = { ...user!, sector: 2 };
        test.rerender();
      }
      expect(boots()).toHaveLength(1);
      if (crossing !== "offline") ring.resolve();
      else ring.reject(new Error("offline"));
      await waitFor(() =>
        expect(
          test.result.current.sectorWindow?.stream.read().map((s) => s.sector),
        ).toEqual([1, 2, 3]),
      );
      expect(boots()).toHaveLength(crossing === "offline" ? 2 : 1);
    },
  );

  it("refreshes the live window after publishing in a warmed sector", async () => {
    let name = "Old map";
    const windows: number[] = [];
    const windowLayouts = [1, 2].map((center) => ({
      center,
      entries: [1, 2].map((sector) => ({ sector, dx: sector - center, dy: 0 })),
    }));
    const test = setup(undefined, (path, input) => {
      if (path !== "worldMap.getPackedSectorWindow") throw Error(path);
      const { sector: center } = input as { sector: number };
      windows.push(center);
      return {
        center,
        windowLayouts,
        sectors: windowLayouts[center - 1]!.entries.map((cell) => ({
          ...cell,
          map: packSectorMap(
            sectorMap(3, 3, undefined, {
              sector: cell.sector,
              name: cell.sector === 2 ? name : "Start",
            }),
          ),
        })),
      };
    });
    await ready(test);
    user = { ...user!, sector: 2 };
    test.rerender(false);
    await ready(test);
    expect(windows).toEqual([1]);
    expect(test.result.current.currentSectorMap?.name).toBe("Old map");
    name = "Published";
    await act(async () => {
      await test.queryClient.invalidateQueries({
        queryKey: getQueryKey(testApi.worldMap.getPackedSectorWindow),
      });
    });
    await waitFor(() => expect(test.result.current.currentSectorMap?.name).toBe(name));
    expect(windows).toEqual([1, 2]);
    expect(
      test.result.current.sectorWindow?.stream.read().find((s) => !s.dx)?.map.name,
    ).toBe(name);
  });

  const setupRing = (
    onFetch: (center: number, known: number[], needed: number[]) => Promise<void>,
    mapName = (_sector: number) => "Test Sector",
  ) => {
    user = { ...user!, sector: 500 };
    const entry = (sector: number) => ({
      sector,
      map: packSectorMap(sectorMap(3, 3, undefined, { sector, name: mapName(sector) })),
    });
    const layouts = (center: number) =>
      [center, ...Object.values(getSectorNeighborIds(center))].map((id) => ({
        center: id,
        entries: buildSectorWindowLayout(id),
      }));
    return setup(undefined, async (path, input) => {
      if (path === "worldMap.getPackedSectorWindow") {
        const { sector: center } = input as { sector: number };
        const windowLayouts = layouts(center);
        return {
          center,
          windowLayouts,
          sectors: windowLayouts[0]!.entries.map((e) => ({ ...e, ...entry(e.sector) })),
        };
      }
      const { center, known } = input as { center: number; known: number[] };
      const windowLayouts = layouts(center);
      const ring = new Set(
        windowLayouts.flatMap((w) => w.entries.map((e) => e.sector)),
      );
      const needed = [...ring].filter((id) => !known.includes(id));
      await onFetch(center, known, needed);
      return {
        center,
        windowLayouts,
        entries: needed.filter((id) => mapName(id)).map(entry),
        missingSectors: needed.filter((id) => !mapName(id)),
      };
    });
  };

  it("reuses overlapping maps on warm returns, including after publication", async () => {
    let name = "Original";
    const test = setupRing(
      async () => {},
      () => name,
    );
    await ready(test);
    const stream = test.result.current.sectorWindow!.stream;
    const cross = async (sector: number) => {
      const maps = new Map(stream.read().map((entry) => [entry.sector, entry.map]));
      user = { ...user!, sector };
      test.rerender();
      await waitFor(() => expect(stream.read()[0]?.sector).toBe(sector));
      const overlap = stream.read().filter((entry) => maps.has(entry.sector));
      expect(overlap).toHaveLength(6);
      for (const entry of overlap) expect(maps.get(entry.sector)).toBe(entry.map);
    };
    const publish = async () => {
      await act(async () => {
        await test.queryClient.invalidateQueries({
          queryKey: getQueryKey(testApi.worldMap.getPackedSectorWindow),
        });
      });
      await waitFor(() =>
        expect(test.result.current.currentSectorMap?.name).toBe(name),
      );
    };
    await cross(501);
    await cross(500);
    await cross(501);
    name = "Published";
    await publish();
    await cross(500);
    name = "Republished";
    await publish();
    expect(
      test.read.mock.calls.filter(
        ([path]) => path === "worldMap.getPackedSectorWindow",
      ),
    ).toHaveLength(3);
  });

  it.each(["Old map", ""])(
    "refreshes an unvisited outer sector after publication (cached: '%s')",
    async (previous) => {
      user = { ...user!, role: "CONTENT" };
      let name: string = previous;
      const reads: string[] = [];
      const test = setupRing(
        async (_center, _known, needed) => {
          if (needed.includes(502)) reads.push(name);
        },
        (sector) => (sector === 502 ? name : "Other"),
      );
      await ready(test);
      await waitFor(() => expect(reads).toEqual([previous]));
      name = "Published";
      await act(async () => {
        await Promise.all([
          test.queryClient.invalidateQueries({
            queryKey: getQueryKey(testApi.worldMap.getPackedSectorWindow),
          }),
          test.queryClient.resetQueries({
            queryKey: getQueryKey(testApi.worldMap.getPackedSectorEntries),
          }),
        ]);
      });
      await waitFor(() => expect(reads).toEqual([previous, "Published"]));
      const requests = test.read.mock.calls.filter(([path]) =>
        path.startsWith("worldMap.getPackedSector"),
      );
      for (const [, input] of requests)
        expect(input).toMatchObject({ revalidate: true });
      for (const sector of [501, 502]) {
        user = { ...user!, sector };
        test.rerender();
        await ready(test);
        expect(
          test.result.current.sectorWindow?.stream
            .read()
            .find((cell) => cell.sector === 502)?.map.name,
        ).toBe("Published");
      }
      expect(test.result.current.currentSectorMap?.name).toBe("Published");
    },
  );

  it("downloads only the new edge and keeps the confirmed ring across previews", async () => {
    const west = deferred();
    const requests: [center: number, known: number, needed: number][] = [];
    const test = setupRing(async (center, known, needed) => {
      requests.push([center, known.length, needed.length]);
      if (center === 499) await west.promise;
      if (center >= 600) throw new Error("offline");
    });
    await ready(test);
    const stream = test.result.current.sectorWindow!.stream;
    const preview = async (sector?: number) => {
      act(() => stream.onWindowPreview(sector ? { from: 500, sector } : undefined));
      await waitFor(() => expect(stream.read()[0]?.sector).toBe(sector ?? 500));
    };
    await preview(501);
    await preview();
    await preview(499);
    await preview(428);
    west.resolve();
    await preview(572);
    await preview();
    expect(requests).toEqual([
      [500, 9, 12],
      [501, 21, 5],
      [499, 21, 5],
      [428, 21, 5],
      [572, 26, 5],
    ]);

    // Distant bootstraps must not accumulate maps when every warm-up fails.
    for (let sector = 600; sector < 680; sector += 10) {
      user = { ...user!, sector };
      test.rerender();
      await ready(test);
      expect(requests.at(-1)).toEqual([sector, 9, 12]);
    }
  });

  it.each([true, false])(
    "reassembles a cached bootstrap after walking beyond its ring, neighbor published: %s",
    async (neighborPublished) => {
      user = { ...user!, sector: 10 };
      const layout = (center: number) => ({
        center,
        entries: [center - 1, center, center + 1].map((sector) => ({
          sector,
          dx: sector - center,
          dy: 0,
        })),
      });
      const entry = (sector: number) => ({
        sector,
        map: packSectorMap(sectorMap(3, 3, undefined, { sector })),
      });
      const isPublished = (sector: number) => neighborPublished || sector !== 9;
      const test = setup(undefined, (path, input) => {
        if (path === "worldMap.getPackedSectorWindow") {
          const { sector: center } = input as { sector: number };
          return {
            center,
            windowLayouts: [center - 1, center, center + 1].map(layout),
            sectors: [center - 1, center, center + 1]
              .filter(isPublished)
              .map((sector) => ({ ...entry(sector), dx: sector - center, dy: 0 })),
          };
        }
        const { center, known } = input as { center: number; known: number[] };
        const sectors = Array.from({ length: 5 }, (_, index) => center - 2 + index);
        return {
          windowLayouts: sectors.map(layout),
          entries: sectors
            .filter((s) => !known.includes(s) && isPublished(s))
            .map(entry),
          missingSectors: sectors.filter((s) => !known.includes(s) && !isPublished(s)),
        };
      });
      await ready(test);
      const preview = test.result.current.sectorWindow!.stream.onWindowPreview;
      const center = () =>
        test.result.current.sectorWindow?.stream.read().find((s) => !s.dx && !s.dy)
          ?.sector;
      await waitFor(() => expect(test.result.current.hasOpenedSector).toBeTrue());
      const session = test.result.current;
      act(() => preview({ from: 10, sector: 11 }));
      await waitFor(() => expect(center()).toBe(11));
      expect(test.result.current).toBe(session);
      expect(test.result.current.currentSectorMap?.sector).toBe(10);
      expect(test.read).toHaveBeenCalledWith(
        "worldMap.getPackedSectorEntries",
        expect.objectContaining({ center: 11 }),
      );
      act(() => preview(undefined));
      await waitFor(() => expect(center()).toBe(10));
      act(() => preview({ from: 10, sector: 11 }));
      await waitFor(() => expect(center()).toBe(11));
      // The scene receives the first admission before the profile observer.
      act(() => preview({ from: 11, sector: 12 }));
      expect(center()).toBe(11);
      for (const sector of [11, 12]) {
        user = { ...user!, sector };
        test.rerender();
        await ready(test);
        await waitFor(() => expect(center()).toBe(12));
        await waitFor(() =>
          expect(test.read).toHaveBeenCalledWith(
            "worldMap.getPackedSectorEntries",
            expect.objectContaining({ center: sector }),
          ),
        );
      }
      user = { ...user!, sector: 10 };
      test.rerender();
      await ready(test);
      expect(
        test.read.mock.calls.filter(
          ([path]) => path === "worldMap.getPackedSectorWindow",
        ),
      ).toHaveLength(1);
      expect(
        test.result.current.sectorWindow?.stream.read().map((s) => s.sector),
      ).toEqual(neighborPublished ? [9, 10, 11] : [10, 11]);
    },
  );

  it("keeps a revealed-player attack queued until the live position reaches its target", async () => {
    const test = setup(() => ({ success: false, message: "Not close enough" }));
    await ready(test);
    act(() => test.result.current.setQuickTravelOpen(true));
    act(() => test.result.current.setQuickTravelOpen(false));
    user = { ...user!, longitude: 2, latitude: 2 };
    test.rerender();
    await act(async () =>
      test.result.current.setPendingAttackTarget({
        userId: "target",
        username: "Target",
        longitude: 0,
        latitude: 0,
      }),
    );
    expect(
      test.read.mock.calls.filter(([path]) => path === "combat.attackUser"),
    ).toHaveLength(0);
    expect(test.result.current.pendingAttackTarget?.userId).toBe("target");
    user = { ...user!, longitude: 0, latitude: 0 };
    act(() => test.result.current.setScenePosition({ x: 0, y: 0 }));
    await waitFor(() =>
      expect(test.read).toHaveBeenCalledWith(
        "combat.attackUser",
        expect.objectContaining({ userId: "target", longitude: 0, latitude: 0 }),
      ),
    );
    expect(test.result.current.pendingAttackTarget).toBeNull();
  });

  it("retains an attack after a paused arrival and executes it once when interaction resumes", async () => {
    const test = setup(() => ({ success: false, message: "Not close enough" }));
    await ready(test);
    act(() =>
      test.result.current.setPendingAttackTarget({
        userId: "target",
        username: "Target",
        longitude: 2,
        latitude: 2,
      }),
    );
    test.rerender(false);
    user = { ...user!, longitude: 2, latitude: 2 };
    await act(async () => test.result.current.setScenePosition({ x: 2, y: 2 }));
    expect(
      test.read.mock.calls.filter(([path]) => path === "combat.attackUser"),
    ).toHaveLength(0);
    expect(test.result.current.pendingAttackTarget?.userId).toBe("target");

    test.rerender(true);
    await waitFor(() =>
      expect(test.read).toHaveBeenCalledWith(
        "combat.attackUser",
        expect.objectContaining({ userId: "target", longitude: 2, latitude: 2 }),
      ),
    );
    expect(test.result.current.pendingAttackTarget).toBeNull();
    test.rerender(false);
    test.rerender(true);
    expect(
      test.read.mock.calls.filter(([path]) => path === "combat.attackUser"),
    ).toHaveLength(1);
  });

  it("reports a current-sector trip once and allows choosing another sector quietly", async () => {
    const test = setup();
    await ready(test);
    act(() => test.result.current.initiateTravelToSector(1));
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith({
      success: false,
      message: "You are already in that sector",
    });
    expect(test.result.current.showModal).toBe(false);
    test.rerender();
    act(() => test.result.current.initiateTravelToSector(2));
    expect(test.result.current.targetSector).toBe(2);
    expect(test.result.current.showModal).toBe(true);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(test.read.mock.calls.every(([path]) => !path.endsWith("Move"))).toBe(true);
  });

  it("reports an unreachable walking destination once and resumes valid movement quietly", async () => {
    const test = setup();
    await ready(test);
    act(() =>
      test.result.current.setAutoDestination({ sector: 1, longitude: 2, latitude: 1 }),
    );
    await waitFor(() =>
      expect(test.result.current.targetPosition).toEqual({ x: 2, y: 1 }),
    );
    expect(announce).not.toHaveBeenCalled();
    act(() =>
      test.result.current.setAutoDestination({
        sector: 1,
        longitude: 99,
        latitude: 99,
      }),
    );
    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith({
        id: "auto-travel-unreachable",
        success: false,
        message: "That destination cannot be walked to",
      }),
    );
    expect(announce).toHaveBeenCalledTimes(1);
    expect(test.result.current.targetPosition).toEqual({ x: 2, y: 1 });
    user = { ...user!, longitude: 1 };
    test.rerender();
    expect(announce).toHaveBeenCalledTimes(1);
    act(() =>
      test.result.current.setAutoDestination({ sector: 1, longitude: 1, latitude: 2 }),
    );
    await waitFor(() =>
      expect(test.result.current.targetPosition).toEqual({ x: 1, y: 2 }),
    );
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it("keeps local world lessons in the sector until the lesson authorizes a trip", async () => {
    vi.spyOn(layout, "useActiveLayout").mockReturnValue("sector");
    user = { ...user!, tutorialOn: true };
    currentStep = { requiresGameMenu: true, action: "Tap Assign XP." } as never;
    const test = setup();
    await ready(test);
    const open = test.result.current.initiateTravelToSector;
    act(() => open(2));
    expect(test.result.current.showModal).toBe(false);
    expect(test.result.current.tutorialBoundary).toEqual({
      title: "Stay in this sector",
      action: "Open Alerts. Tap Assign XP.",
    });
    act(() => test.result.current.handleGlobalMove(2));
    expect(announce).toHaveBeenCalledTimes(2);
    expect(
      test.read.mock.calls.some(([path]) => path === "travel.startGlobalMove"),
    ).toBeFalse();
    currentStep = { advanceOn: "travelArrive", relatedValue: 2 } as never;
    test.rerender();
    expect(test.result.current.tutorialBoundary?.title).toBe("Use the Global map");
    act(() => open(3));
    expect(test.result.current.showModal).toBe(false);
    act(() => open(2));
    expect(test.result.current.targetSector).toBe(2);
    expect(test.result.current.showModal).toBe(true);
  });

  it("allows a lesson's recovery trip and restores free travel on tutorial exit", async () => {
    vi.spyOn(layout, "useActiveLayout").mockReturnValue("sector");
    user = { ...user!, tutorialOn: true };
    vi.spyOn(tutorial, "useTutorialStep").mockImplementation(
      () =>
        ({
          waySector: user?.tutorialOn ? 2 : undefined,
          completeTutorialAction,
        }) as never,
    );
    const test = setup();
    await ready(test);
    act(() => test.result.current.initiateTravelToSector(3));
    expect(test.result.current.showModal).toBe(false);
    act(() => test.result.current.initiateTravelToSector(2));
    expect(test.result.current.targetSector).toBe(2);
    user = { ...user!, tutorialOn: false };
    test.rerender();
    expect(test.result.current.tutorialBoundary).toBeUndefined();
    act(() => test.result.current.initiateTravelToSector(3));
    expect(test.result.current.targetSector).toBe(3);
  });

  it("leaves local lessons unrestricted on the management globe", async () => {
    user = { ...user!, tutorialOn: true };
    const test = setup();
    await ready(test);
    act(() => test.result.current.initiateTravelToSector(2));
    expect(test.result.current.showModal).toBe(true);
  });

  it("only completes tutorial arrival after a successful settlement at its target", async () => {
    const snapshot = { sector: 2, query: 7 };
    const updateSector = vi.fn(async () => true);
    vi.spyOn(sectorCache, "useSectorCacheUpdate").mockReturnValue({
      prepareSectorUpdate: () => snapshot,
      updateSector,
    } as never);
    currentStep = { advanceOn: "travelArrive", relatedValue: 2 } as never;
    user = { ...user!, sector: 2, status: "TRAVEL", tutorialOn: true };
    let succeeds = false;
    const test = setup(() => ({
      success: succeeds,
      message: succeeds ? "Arrived" : "Try again",
    }));
    await ready(test);
    act(() => test.result.current.finishGlobalMove());
    await waitFor(() => expect(test.result.current.isArrivalRejected).toBe(true));
    expect(completeTutorialAction).not.toHaveBeenCalled();
    expect(updateSector).not.toHaveBeenCalled();
    succeeds = true;
    act(() => test.result.current.finishGlobalMove());
    await waitFor(() =>
      expect(completeTutorialAction).toHaveBeenCalledWith("travelArrive"),
    );
    expect(updateSector).toHaveBeenCalledWith(true, snapshot);
    expect(test.result.current.isArrivalRejected).toBe(false);
  });

  it("focuses a quest step's objective sector and refuses trips elsewhere", async () => {
    const reportQuest = {
      id: "genin",
      consecutiveObjectives: true,
      content: {
        objectives: [
          {
            id: "join",
            task: "dialog",
            nextObjectiveId: [
              { text: "Here", nextObjectiveId: "reportHere" },
              { text: "There", nextObjectiveId: "reportThere" },
            ],
          },
          { id: "reportHere", task: "move_to_location", sector: 2 },
          { id: "reportThere", task: "move_to_location", sector: 3 },
        ],
      },
    };
    currentStep = {
      relatedValue: "genin",
      objectiveId: ["reportHere", "reportThere"],
    } as never;
    user = {
      ...user!,
      tutorialOn: true,
      userQuests: [{ questId: "genin", quest: reportQuest, endAt: null }],
      questData: [
        {
          id: "genin",
          goals: [
            { id: "join", done: true, selectedNextObjectiveId: "reportHere" },
            { id: "reportHere", done: false },
            { id: "reportThere", done: false },
          ],
        },
      ],
    } as unknown as NonNullable<UserWithRelations>;
    const test = setup();
    await ready(test);
    await waitFor(() => expect(test.result.current.focusSector).toBe(2));
    act(() => test.result.current.openWorldMap(3));
    expect(test.result.current.globeFocusSector).toBe(2);
    expect(test.result.current.globeFocusRevision).toBe(0);
    act(() => test.result.current.setActiveTab(test.result.current.sectorLink));
    act(() => test.result.current.openWorldMap(2));
    expect(test.result.current.globeFocusSector).toBe(2);
    expect(test.result.current.globeFocusRevision).toBe(1);
    act(() => test.result.current.setFocusSector(null));
    act(() => test.result.current.openWorldMap(2));
    expect(test.result.current.globeFocusSector).toBe(2);
    act(() => test.result.current.handleGlobalMove(3));
    expect(announce).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(test.read).not.toHaveBeenCalledWith(
      "travel.startGlobalMove",
      expect.anything(),
    );

    // Once the objective is local, tracking it supersedes a previous globe search.
    user = { ...user!, sector: 2 };
    test.rerender();
    await ready(test);
    act(() => test.result.current.setFocusSector(3));
    act(() => test.result.current.setActiveTab(test.result.current.sectorLink));
    const revision = test.result.current.globeFocusRevision;
    act(() => test.result.current.openWorldMap(2));
    expect(test.result.current.isGlobal).toBe(true);
    expect(test.result.current.globeFocusSector).toBe(2);
    expect(test.result.current.globeFocusRevision).toBe(revision + 1);
  });

  it("does not attach an optimistic arrival timer to instant Wake Island travel", async () => {
    const pending = deferred<ReturnType<typeof admission>>();
    const test = setup(() => pending.promise);
    await ready(test);
    act(() => test.result.current.handleGlobalMove(MAP_WAKE_ISLAND_SECTOR));
    await waitFor(() => expect(test.result.current.isStartingTravel).toBe(true));
    expect(updateUser.mock.calls[0]?.[0]).toEqual({ status: "TRAVEL" });
    await act(async () => pending.resolve(admission(MAP_WAKE_ISLAND_SECTOR)));
    await waitFor(() => expect(test.result.current.isStartingTravel).toBe(false));
  });
});
