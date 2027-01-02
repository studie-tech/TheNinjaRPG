import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import {
  type PropsWithChildren,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { getSectorPresenceUpdate } from "@/deltas/travel";
import { useDungeonAvailability } from "@/hooks/useDungeonAvailability";
import { useSectorCacheUpdate } from "@/hooks/useSectorCacheUpdate";
import { useSectorRoute } from "@/hooks/useSectorRoute";
import { useSectorStructures } from "@/hooks/useSectorStructures";
import { useVillageDutyPursuit } from "@/hooks/useVillageDuty";
import { useTravelCharacterSelection } from "@/layout/TravelCharacterActions";
import { TravelSectorLabel } from "@/layout/TravelPositionLabel";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import type { TravelWindowEntry } from "@/libs/rendering/scenes/travel";
import { travelSectorKey } from "@/libs/rendering/scenes/travelData";
import { isAloneOnTile, travelActorKey } from "@/libs/rendering/travelPlacements";
import {
  type FootingEvent,
  insideTravelCell,
  sameTravelCell,
  type TravelCell,
} from "@/libs/sector-map/footing";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import { createGenericStructure, withSectorShrine } from "@/libs/sector-map/structures";
import type { SectorUser } from "@/libs/sector-map/world-types";
import {
  canScanForEnemies,
  isSectorPresenceStatus,
  keepEarlyFooting,
  SECTOR_ARRIVAL_BATCH_LIMIT,
  SECTOR_ARRIVAL_BATCH_MS,
  SECTOR_DATA_STALE_MS,
  SECTOR_POLL_MS,
  SECTOR_POLL_RETRY_MS,
  SECTOR_SNAPSHOT_FRESH_MS,
} from "@/libs/travel";
import { shareUserCache } from "@/utils/userCacheSharing";
import { villageDirectory } from "@/utils/village";
import { deferred } from "../setup/deferred";
import { dungeonContent } from "../setup/dungeon";
import { sectorMap } from "../setup/sectorMap";
import { compileInScope, readSource, sliceCall } from "../setup/sourceSlice";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

// Exercise the production query and pursuit bindings without mounting the WebGL scene.
const source = readSource("layout/Sector.tsx");
const start = source.indexOf(
  "  const { data, isPlaceholderData, isError } = api.travel.getSectorData.useQuery(",
);
const end = source.indexOf("  const villageStructures = useSectorStructures(", start);
const fetchedStart = source.indexOf("  const fetchedUsers = useMemo(");
const dungeonStart = source.indexOf("  const {\n    mapEntrances,", end);
const dungeonEnd = source.indexOf("  const dungeonStructures =", dungeonStart);
if (start < 0 || end < 0 || dungeonStart < 0 || dungeonEnd < 0)
  throw new Error("Missing sector query bindings");
const readSector = compileInScope(
  `${source.slice(start, fetchedStart)}${source.slice(dungeonStart, dungeonEnd)}\nreturn { data, isPlaceholderData, sectorDungeons };`,
);
const updateStart = source.indexOf("  const updateUsersList = async (");
const updateEnd = source.indexOf("  /** Stand the own marker", updateStart);
if (updateStart < 0 || updateEnd < 0) throw new Error("Missing presence merge");
const presenceMerge = compileInScope(
  `${source.slice(updateStart, updateEnd)}\nreturn { updateUsersList, cancelArrival, removeRemoteUser };`,
);
const enterStart = source.indexOf("  const enterSector = (");
const enterEnd = source.indexOf("  const reAnchorToSector =", enterStart);
const snapStart = source.indexOf("  const snapMovementPosition = (");
const snapEnd = source.indexOf("  const refreshMovementPosition =", snapStart);
if (enterStart < 0 || enterEnd < 0 || snapStart < 0 || snapEnd < 0)
  throw new Error("Missing movement reconciliation");
const bindLanding = compileInScope(
  `${source.slice(enterStart, enterEnd)}${source.slice(snapStart, snapEnd)}\nreturn snapMovementPosition;`,
);
const bindSectorVisit = compileInScope(
  sliceCall(source, /useEffect\(\(\)\s*=>\s*\{[^{}]*remoteWalksRef\.current\.keys\(/),
);
const channelEffect = sliceCall(source, /useEffect\(\(\)\s*=>\s*\{\s*if \(pusher\)/);
const bindSectorChannel = compileInScope(channelEffect);
const buildingsStart = source.indexOf(
  "  const navigation = useContext(TravelNavigationContext);",
);
const buildingsEnd = source.indexOf("  // Keep the pathfinder", buildingsStart);
if (fetchedStart < 0 || buildingsStart < 0 || buildingsEnd < 0)
  throw new Error("Missing building visit binding");
const bindBuildings = compileInScope(
  source.slice(end, fetchedStart) + source.slice(buildingsStart, buildingsEnd),
);
const rosterEffect = sliceCall(
  source,
  /useEffect\(\(\)\s*=>\s*\{\s*const arrivals = arrivalsRef\.current/,
);
const replayEffect = sliceCall(
  source,
  /useEffect\(\(\)\s*=>\s*\{\s*const \{ wanted, lastMove, earlyFootings/,
);
const bindRoster = compileInScope(
  source.slice(fetchedStart, dungeonStart) + rosterEffect + replayEffect,
);
const clients: QueryClient[] = [];
let now: number;
beforeEach(() => {
  now = Date.UTC(2026, 10, 13, 12);
  vi.useFakeTimers();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  Object.assign(vi.spyOn(client, "api" as never), {
    travel: testApi.travel,
    coop: testApi.coop,
    villageDuty: testApi.villageDuty,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({
    userId: "actor",
    timeDiff: 0,
    prepareUserUpdate: () => 1,
    updateUser: vi.fn(),
  } as never);
  focusManager.setFocused(true);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const settle = async () => {
  await act(async () => {
    for (let index = 0; index < 30; index++) await Promise.resolve();
    vi.advanceTimersByTime(1);
  });
};
const advance = async (ms: number) => {
  await act(async () => {
    now += ms;
    vi.advanceTimersByTime(ms);
  });
  await settle();
};
/** Mount the actual presence, patrol and dungeon hooks used by the retained sector. */
const setup = (
  isActive: boolean,
  observeParent = false,
  arrivalRead?: (userIds: string[]) => Promise<unknown[]>,
  snapshotUsers: unknown[] = [],
  overworldAis: unknown[] = [],
  storyStatus?: "AWAKE" | "ASLEEP",
) => {
  let generation = 0,
    isFailing = false;
  let channel: Record<string, (data?: unknown) => void> = {};
  const receiveFooting = vi.fn((_point: FootingEvent) => {});
  const scene = { receiveFooting, forgetFooting: vi.fn() };
  const travel = { scene: { current: scene as typeof scene | null }, isReady: true };
  const read = vi.fn((path: string, input?: unknown) => {
    if (path === "travel.getSectorData" && isFailing)
      throw new Error("Sector read failed");
    if (path === "travel.getSectorData")
      return {
        sectorData: { village: { name: "Horizon" } },
        users: structuredClone(snapshotUsers),
        overworldAis: structuredClone(overworldAis),
        protectors: [],
        patrolThreat: true,
        patrolRevision: generation,
      };
    if (path === "travel.getSectorVillage") return null;
    if (path === "travel.getSectorUsers") {
      const { userIds } = input as { userIds: string[] };
      return arrivalRead
        ? arrivalRead(userIds)
        : userIds.map((userId) => ({ userId, username: userId, sector: 3 }));
    }
    if (path === "coop.dungeon.getAvailable")
      return [
        { id: "cave", content: { ...dungeonContent(), sector: 3 }, admission: {} },
      ];
    if (path === "villageDuty.patrol")
      return { success: true, message: "Checked patrol" };
    throw new Error(`Unexpected query ${path}`);
  });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, structuralSharing: shareUserCache },
    },
  });
  clients.push(queryClient);
  const trpcClient = fakeTrpcClient(read);
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      {observeParent && <TravelSectorLabel sector={3} />}
      {children}
    </TrpcTestProviders>
  );
  let profile = {
    userId: "actor",
    status: storyStatus ?? "AWAKE",
    questData: { progress: 0 },
  };
  const view = renderHook(
    (props: { isActive: boolean; sector: number }) => {
      const utils = testApi.useUtils();
      const [arrivalRevision, setArrivalRevision] = useState(0);
      const arrivalsRef = useRef({
        sector: props.sector,
        wanted: new Map<
          string,
          {
            presence?: ReturnType<typeof getSectorPresenceUpdate>;
          }
        >(),
        staged: new WeakMap(),
        lastMove: new Map<string, TravelCell & { at: number }>(),
        earlyFootings: new Map<string, FootingEvent>(),
        footings: new Map<string, FootingEvent>(),
        queued: new Set<string>(),
        timer: undefined as ReturnType<typeof setTimeout> | undefined,
      });
      const route = useSectorRoute(props.sector);
      const { sectorRef, animatedPositionRef } = route;
      const userRef = useRef({ ...profile, sector: props.sector });
      userRef.current = { ...profile, sector: props.sector };
      const remoteWalksRef = useRef(new Map<string, symbol>());
      const motionStepsRef = useRef(new Map<string, unknown>());
      bindSectorVisit({
        useEffect,
        sector: props.sector,
        arrivalsRef,
        remoteWalksRef,
        motionStepsRef,
      });
      const { prepareSectorUpdate, isSectorFetching, addArrivals } =
        useSectorCacheUpdate(props.sector);
      const { data, isPlaceholderData, sectorDungeons } = readSector({
        api: testApi,
        props,
        storyVisit: storyStatus,
        useSectorStructures,
        sector: props.sector,
        profile,
        userData: { sector: props.sector },
        timeDiff: 0,
        useVillageDutyPursuit,
        hasLiveMinigameProtection,
        useDungeonAvailability,
        SECTOR_DATA_STALE_MS,
        SECTOR_POLL_MS,
        SECTOR_POLL_RETRY_MS,
      }) as {
        data: RouterOutputs["travel"]["getSectorData"];
        isPlaceholderData: boolean;
        sectorDungeons: ReturnType<typeof useDungeonAvailability>["mapEntrances"];
      };
      const usersRef = useRef<SectorUser[]>([]);
      const actorRevisionRef = useRef(0);
      const {
        updateUsersList: updateRemote,
        cancelArrival,
        removeRemoteUser,
      } = presenceMerge({
        userRef: { current: { userId: "actor" } },
        userData: { userId: "actor" },
        usersRef,
        remoteWalksRef,
        motionStepsRef,
        gridRef: { current: undefined },
        findHex: () => undefined,
        pathFinderRef: { current: undefined },
        sectorRef,
        actorRevisionRef,
        isActiveRef: { current: props.isActive },
        isUserCurrentlyStealthed: () => false,
        mapAttackRelation: () => "NEUTRAL",
        warData: undefined,
        publishSurroundings: () => {},
        utils,
        props,
        mountedRef: { current: true },
        arrivalsRef,
        setArrivalRevision,
        prepareSectorUpdate,
        isSectorFetching,
        addArrivals,
        getSectorPresenceUpdate,
        isSectorPresenceStatus,
        SECTOR_ARRIVAL_BATCH_LIMIT,
        SECTOR_ARRIVAL_BATCH_MS,
      }) as {
        updateUsersList: (data: unknown) => Promise<void>;
        cancelArrival: (userId: string) => void;
        removeRemoteUser: (userId: string) => void;
      };
      bindRoster({
        storyVisit: storyStatus,
        useEffect,
        userData: { userId: "actor" },
        usersRef,
        actorRevisionRef,
        sectorRef,
        useMemo,
        data,
        isPlaceholderData,
        profile,
        sector: props.sector,
        userRef,
        animatedPositionRef,
        arrivalRevision,
        getAllyStatus: () => "NEUTRAL",
        publishSurroundings: () => {},
        arrivalsRef,
        cancelArrival,
        keepEarlyFooting,
        sameTravelCell,
        travel,
      });
      bindSectorChannel({
        useEffect,
        sectorRef,
        getSectorPresenceUpdate,
        travel,
        usersRef,
        arrivalsRef,
        insideTravelCell,
        keepEarlyFooting,
        sameTravelCell,
        actorRevisionRef,
        publishSurroundings: () => {},
        remoteWalksRef,
        pusher: {},
        props: { ...props, storyVisit: storyStatus },
        utils,
        isActiveRef: { current: props.isActive },
        userRef: { current: { userId: "actor" } },
        updateUsersList: updateRemote,
        removeRemoteUser,
        SECTOR_SNAPSHOT_FRESH_MS,
        subscribeSharedChannel: (
          _pusher: unknown,
          _channel: string,
          handlers: typeof channel,
        ) => {
          channel = handlers;
        },
      });
      const snapMovementPosition = bindLanding({
        ...route,
        mountedRef: { current: true },
        userData: userRef.current,
        userRef,
        setArrivalRevision,
        reAnchorToSector: () => false,
        updateUsersList: updateRemote,
      }) as (data: { sector: number; longitude: number; latitude: number }) => void;
      return {
        route,
        snapMovementPosition,
        data,
        sectorDungeons,
        updateRemote,
        cancelArrival,
        arrivals: arrivalsRef.current,
        remoteWalks: remoteWalksRef.current,
        motionSteps: motionStepsRef.current,
        usersRef,
        actorRevisionRef,
      };
    },
    { wrapper, initialProps: { isActive, sector: 3 } },
  );
  return {
    ...view,
    queryClient,
    receiveFooting,
    setSceneReady: (ready: boolean) => {
      travel.scene.current = ready ? scene : null;
      travel.isReady = ready;
      view.rerender({ isActive, sector: 3 });
    },
    broadcast: (event: unknown) => channel.event?.(event),
    heal: (userId: string, curHealth: number, maxHealth: number) =>
      channel.health?.({ userId, curHealth, maxHealth }),
    footing: (point: FootingEvent) => channel.footing?.(point),
    read,
    calls: (path: string) => read.mock.calls.filter(([value]) => value === path).length,
    advanceQuest: () => {
      profile = { ...profile, questData: { progress: 1 } };
    },
    change: () => {
      generation++;
    },
    fail: (value: boolean) => {
      isFailing = value;
    },
    reconnect: async () => {
      await act(async () => channel["pusher:subscription_succeeded"]?.());
      await settle();
    },
  };
};

const rosterStart = source.indexOf("  const [sorrounding, setSorrounding]");
const rosterEnd = source.indexOf("  const world = useActiveLayout()", rosterStart);
const publishStart = source.indexOf("  const publishSurroundings = () =>");
const bindPresence = compileInScope(
  `${source.slice(rosterStart, rosterEnd)}${source.slice(publishStart, updateStart)}\nreturn publishSurroundings;`,
);

it.each([30_000, -30_000])("resumes roster at expiry (offset %i ms)", (timeDiff) => {
  const user = {
    status: "AWAKE",
    village: { sector: 3 },
    anbuId: "anbu",
    minigameRunId: "run",
    minigameProtectionUntil: new Date(now - timeDiff + 1000),
  };
  const userRef = { current: user };
  const { result } = renderHook(() =>
    bindPresence({
      useRef,
      useState,
      usersRef: { current: [] },
      characterSelection: {},
      props: { isActive: true, showSorrounding: false },
      autoAttackMode: true,
      canScanForEnemies,
      timeDiffRef: { current: timeDiff },
      sector: 3,
      userRef,
      healTargetUser: null,
    }),
  );
  const onEvent = result.current;
  act(() => onEvent());
  expect(result.current).toBe(onEvent);
  now += 1000;
  userRef.current = { ...user, status: "ASLEEP" };
  act(() => onEvent());
  expect(result.current).toBe(onEvent);
  userRef.current = user;
  act(() => onEvent());
  expect(result.current).not.toBe(onEvent);
});

it("updates a pinned player's actions as another player enters and leaves the tile", async () => {
  const target = {
    userId: "target",
    status: "AWAKE",
    sector: 3,
    longitude: 5,
    latitude: 5,
  } as SectorUser;
  const other = { ...target, userId: "other", longitude: 6 };
  const usersRef = { current: [target, other] };
  const { result } = renderHook(() => {
    const characterSelection = useTravelCharacterSelection(3);
    const publishSurroundings = bindPresence({
      useRef,
      useState,
      usersRef,
      characterSelection,
      props: { showSorrounding: false, isActive: true },
      autoAttackMode: true,
      canScanForEnemies,
      timeDiffRef: { current: 0 },
      sector: 3,
      userRef: {
        current: { userId: "actor", status: "AWAKE", village: { sector: 3 } },
      },
      healTargetUser: null,
    });
    const { updateUsersList } = presenceMerge({
      getSectorPresenceUpdate,
      usersRef,
      publishSurroundings,
      userRef: { current: { userId: "actor" } },
      sectorRef: { current: 3 },
      actorRevisionRef: { current: 0 },
      remoteWalksRef: { current: new Map() },
      isUserCurrentlyStealthed: () => false,
      mapAttackRelation: () => "NEUTRAL",
      userData: { userId: "actor" },
      warData: undefined,
    }) as { updateUsersList: (user: SectorUser, instant: boolean) => Promise<void> };
    return {
      updateUsersList,
      selectActor: characterSelection.selectActor,
      showActions:
        characterSelection.key === travelActorKey(target) &&
        isAloneOnTile(usersRef.current, target, "actor"),
    };
  });
  // The socket keeps its original callback while the selection changes.
  // A saved preference on a non-ANBU account needs no roster renders until selection.
  const unselected = result.current;
  const { selectActor, updateUsersList } = unselected;
  await act(() => updateUsersList({ ...other, longitude: 7 }, true));
  expect(result.current).toBe(unselected);
  act(() => selectActor(travelActorKey(target)));
  expect(result.current.showActions).toBe(true);
  await act(() => updateUsersList({ ...other, longitude: 5 }, true));
  expect(result.current.showActions).toBe(false);
  await act(() => updateUsersList(other, true));
  expect(result.current.showActions).toBe(true);
});

it("moves the confirmed village scene with its services even during a border preview", () => {
  const bindWindow = compileInScope(
    sliceCall(
      source,
      /useLayoutEffect\(\(\) => \{\s*const sync = \(\) => \{\s*const entries = stream.read/,
    ) +
      sliceCall(
        source,
        /useEffect\(\(\) => \{\s*if \(!travel.isReady\) return;\s*const refresh/,
      ),
  );
  const academy = createGenericStructure({
    name: "Academy",
    route: "/academy",
    image: "academy.webp",
    longitude: 2,
    latitude: 2,
  });
  const entries = [1, 2].map((sector) => ({
    sector,
    dx: sector - 2,
    dy: 0,
    map: sectorMap(4, 4, undefined, { sector }),
    structures: [academy],
    globalTileType: 1,
    villageType: "VILLAGE",
  }));
  const stream = { read: () => entries, subscribe: () => () => {} };
  const travelWindow = { current: [] as TravelWindowEntry[] };
  const updateWindow = vi.fn(async () => {});
  const dungeonStructures: (typeof academy)[] = [];
  const view = renderHook(
    (villageStructures: (typeof academy)[] | undefined) =>
      bindWindow({
        useEffect,
        useLayoutEffect,
        sector: 1,
        sectorWindow: stream,
        stream,
        travelWindow,
        windowNavRef: { current: null },
        buildWindowNav,
        withSectorShrine,
        dungeonStructures,
        villageStructures,
        questLocations: undefined,
        travel: { isReady: true, scene: { current: { updateWindow } } },
      }),
    { initialProps: [academy] },
  );
  const key = () => travelSectorKey(travelWindow.current[0]!, "v1", false, []);
  const initial = key();
  const moved = { ...academy, longitude: 1 };
  view.rerender([moved]);
  expect(updateWindow).toHaveBeenCalledTimes(2);
  expect(travelWindow.current[0]?.structures[0]).toEqual(moved);
  expect(travelWindow.current[1]?.structures[0]).toEqual(academy);
  const published = key();
  expect(published).not.toBe(initial);
  view.rerender([{ ...moved, curSp: 5 }]);
  expect(key()).toBe(published);
  view.rerender(undefined);
  expect(key()).toBe(initial);
});

it("withdraws building walks in transit and republishes cached services on arrival", () => {
  const setBuildings = vi.fn();
  const setDestination = vi.fn();
  const enterBuilding = vi.fn();
  const requestTargetRef = { current: vi.fn() };
  const buildingEntryRef = { current: null as object | null };
  const sectorRef = { current: 4 };
  const origin = [
    { id: "shop", hasPage: 1, showInVillagePage: true, allyAccess: true },
  ];
  const destination = [
    { id: "bank", hasPage: 1, showInVillagePage: true, allyAccess: false },
  ];
  const initialProps: {
    isTraveling: boolean;
    sector: number;
    arrivalRevision?: number;
    error?: boolean;
    visit?: boolean;
  } = { isTraveling: false, sector: 4 };
  const view = renderHook(
    ({ isTraveling, sector, arrivalRevision = 0, error = false, visit = false }) =>
      bindBuildings({
        storyVisit: undefined,
        props: { isActive: visit, isTraveling },
        sector,
        sectorRef,
        arrivalRevision,
        travel: { error, isReady: !error },
        enterBuilding,
        requestTargetRef,
        buildingEntryRef,
        userData: { village: { sector: 3 } },
        data: { villageRevision: "v1" },
        useSectorStructures: () => (sector === 3 ? destination : origin),
        TravelNavigationContext: {},
        useContext: () => ({
          setBuildings,
          setDestination,
          buildings: destination,
          destination: visit ? "bank" : null,
        }),
        useEffect,
        useLayoutEffect,
        useEffectEvent,
        villageDirectory,
      }),
    { initialProps },
  );
  expect(setBuildings).toHaveBeenLastCalledWith(origin);
  view.rerender({ isTraveling: true, sector: 4 });
  expect(setBuildings).toHaveBeenLastCalledWith(undefined);
  view.rerender({ isTraveling: true, sector: 3 });
  expect(setBuildings).toHaveBeenLastCalledWith(undefined);
  // Profile reaches the new village while the marker is still walking in the old one.
  const arrived = { isTraveling: false, sector: 3, visit: true };
  view.rerender(arrived);
  expect(setBuildings).toHaveBeenLastCalledWith(undefined);
  expect(enterBuilding).not.toHaveBeenCalled();
  sectorRef.current = 3;
  view.rerender({ ...arrived, arrivalRevision: 1 });
  expect(setBuildings).toHaveBeenLastCalledWith(destination);
  expect(enterBuilding).toHaveBeenCalledWith(destination[0]);
  setDestination.mockClear();
  buildingEntryRef.current = { service: destination[0] };
  view.rerender({ ...arrived, arrivalRevision: 1, error: true });
  expect(setBuildings).toHaveBeenLastCalledWith(undefined);
  expect(setDestination).toHaveBeenCalledWith(null);
  expect(requestTargetRef.current).toHaveBeenCalledWith(null);
  expect(enterBuilding).toHaveBeenCalledTimes(1);
});

it("keeps broadcasts during the first roster read when the marker crosses first", async () => {
  const rows = [{ userId: "actor", sector: 3, curHealth: 100 }];
  const test = setup(true, false, undefined, rows);
  await settle();
  const { usersRef, snapMovementPosition } = test.result.current;
  act(() => snapMovementPosition({ sector: 4, longitude: 0, latitude: 7 }));
  rows.splice(
    0,
    1,
    { userId: "patient", sector: 4, curHealth: 10 },
    { userId: "leaving", sector: 4, curHealth: 100 },
  );
  test.rerender({ isActive: true, sector: 4 });
  test.heal("patient", 90, 100);
  test.broadcast({ userId: "leaving", sector: 5, movedAt: 123 });
  await settle();
  expect(usersRef.current).toEqual([
    expect.objectContaining({ userId: "patient", curHealth: 90 }),
  ]);
});

it.each(["pending", "cached"])("lands with a %s roster", async (timing) => {
  const rows = [{ userId: "actor", sector: 3 }];
  const npcs: unknown[] = [];
  const test = setup(
    true,
    false,
    async (ids) => ids.map((userId) => ({ userId, sector: 4 })),
    rows,
    npcs,
  );
  await settle();
  const { route, usersRef, snapMovementPosition } = test.result.current;
  route.crossingSectorRef.current = 4;
  route.animatedPositionRef.current = { x: 25, y: 7 };
  rows.splice(
    0,
    1,
    ...["actor", "visitor", "patient", "leaving", "hiding", "returning"].map(
      (userId) => ({
        userId,
        sector: 4,
        longitude: 10,
        curHealth: 10,
        maxHealth: 100,
      }),
    ),
  );
  npcs.push({ userId: "guard", sector: 4, isNpc: true });
  test.rerender({ isActive: true, sector: 4 });
  expect(test.calls("travel.getSectorData")).toBe(2);
  if (timing === "cached") await settle();
  expect(route.sectorRef.current).toBe(3);
  expect(usersRef.current.map((user) => user.userId)).toEqual(["actor"]);
  test.broadcast({ userId: "leaving", sector: 5, movedAt: 123 });
  test.broadcast({ userId: "hiding", sector: 4, status: "AWAKE", stealthActive: true });
  for (const id of ["patient", "leaving", "hiding", "unknown"]) test.heal(id, 90, 100);
  test.broadcast({
    userId: "visitor",
    sector: 4,
    status: "AWAKE",
    longitude: 8,
    username: "Public",
  });
  test.broadcast({ userId: "joining", sector: 4, status: "AWAKE" });
  test.broadcast({ userId: "returning", sector: 5, movedAt: 123 });
  test.broadcast({ userId: "returning", sector: 4, movedAt: 124, status: "AWAKE" });
  await settle();
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  act(() => snapMovementPosition({ sector: 4, longitude: 0, latitude: 7 }));
  expect(route.sectorRef.current).toBe(4);
  expect(usersRef.current.map((user) => user.userId)).toEqual([
    "visitor",
    "patient",
    "guard",
    "actor",
  ]);
  expect(usersRef.current[0]?.longitude).toBe(8);
  expect(usersRef.current[0]?.username).toBeUndefined();
  expect(usersRef.current.at(-1)).toMatchObject({
    sector: 4,
    longitude: 0,
    latitude: 7,
  });
  expect(usersRef.current[1]?.curHealth).toBe(90);
  test.advanceQuest();
  test.rerender({ isActive: true, sector: 4 });
  expect(usersRef.current[0]?.longitude).toBe(8);
  expect(usersRef.current[1]?.curHealth).toBe(90);
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(usersRef.current.map((user) => user.userId)).toEqual([
    "visitor",
    "patient",
    "returning",
    "joining",
    "guard",
    "actor",
  ]);
  expect(test.read).toHaveBeenCalledWith("travel.getSectorUsers", {
    sector: 4,
    userIds: ["joining", "returning"],
  });
  expect(test.calls("travel.getSectorUsers")).toBe(1);
  expect(test.calls("travel.getSectorData")).toBe(2);
});

it.each(["AWAKE", "ASLEEP"] as const)(
  "stages an %s story visit from the profile without live sector reads",
  async (status) => {
    const test = setup(true, false, undefined, [], [], status);
    await settle();
    expect(test.result.current.usersRef.current.map((u) => u.userId)).toEqual(
      status === "AWAKE" ? ["actor"] : [],
    );
    // A shared cache update must not populate a visit or start patrol checks.
    test.queryClient.setQueryData(
      getQueryKey(testApi.travel.getSectorData, { sector: 3 }, "query"),
      { users: [{ userId: "visitor", sector: 3 }], patrolThreat: true },
    );
    await settle();
    expect(test.result.current.data).toBeUndefined();
    await advance(SECTOR_POLL_MS);
    await act(async () => {
      await test.queryClient.invalidateQueries();
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });
    await settle();
    expect(test.read).not.toHaveBeenCalled();
  },
);

it("prepares hidden destinations once and sleeps through intervals, invalidations, focus and reconnect", async () => {
  const test = setup(false);
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(1);
  for (let index = 0; index < 6; index++) await advance(10_000);
  await act(async () => {
    await test.queryClient.invalidateQueries();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(1);
  expect(test.calls("villageDuty.patrol")).toBe(0);
  expect(test.calls("coop.dungeon.getAvailable")).toBe(0);
  test.rerender({ isActive: false, sector: 4 });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(2);
  expect(test.calls("villageDuty.patrol")).toBe(0);
});

it("retains dungeon scenery while Global pauses sector reads", async () => {
  const test = setup(true);
  await settle();
  const entrances = test.result.current.sectorDungeons;
  expect(entrances).toEqual([
    { id: "cave", content: { ...dungeonContent(), sector: 3 } },
  ]);
  test.rerender({ isActive: false, sector: 3 });
  await advance(300_000);
  expect(test.calls("coop.dungeon.getAvailable")).toBe(1);
  expect(test.result.current.sectorDungeons).toEqual(entrances);
  test.rerender({ isActive: true, sector: 3 });
  expect(test.result.current.sectorDungeons).toEqual(entrances);
  await settle();
  expect(test.result.current.sectorDungeons).toEqual(entrances);
  test.rerender({ isActive: false, sector: 4 });
  expect(test.result.current.sectorDungeons).toBeUndefined();
  await settle();
});

it("catches up once on stale activation, polls while visible and pauses again on Global", async () => {
  const test = setup(true);
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(1);
  expect(test.calls("villageDuty.patrol")).toBe(1);
  expect(test.calls("coop.dungeon.getAvailable")).toBe(1);
  test.rerender({ isActive: false, sector: 3 });
  for (let index = 0; index < 6; index++) await advance(10_000);
  expect(test.calls("travel.getSectorData")).toBe(1);
  expect(test.calls("villageDuty.patrol")).toBe(1);
  test.change();
  test.rerender({ isActive: true, sector: 3 });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(2);
  expect(test.result.current.data.patrolRevision).toBe(1);
  expect(test.calls("villageDuty.patrol")).toBe(2);
  expect(test.calls("coop.dungeon.getAvailable")).toBe(2);
  await advance(SECTOR_POLL_MS - 1000);
  expect(test.calls("travel.getSectorData")).toBe(2);
  await advance(1000);
  expect(test.calls("travel.getSectorData")).toBe(3);
  test.rerender({ isActive: false, sector: 3 });
  test.rerender({ isActive: true, sector: 3 });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(3);
});

it("rereads a visible sector after a socket reconnect, but not when its subscription first opens", async () => {
  const test = setup(true);
  await settle();
  await test.reconnect();
  expect(test.calls("travel.getSectorData")).toBe(1);
  await advance(SECTOR_SNAPSHOT_FRESH_MS);
  await test.reconnect();
  expect(test.calls("travel.getSectorData")).toBe(2);
  test.rerender({ isActive: false, sector: 3 });
  await advance(SECTOR_SNAPSHOT_FRESH_MS);
  await test.reconnect();
  expect(test.calls("travel.getSectorData")).toBe(2);
  // The hidden sector was marked stale, so showing it again catches up once.
  test.rerender({ isActive: true, sector: 3 });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(3);
});

it("polls a failed visible sector sooner until a read succeeds", async () => {
  const test = setup(true);
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(1);
  test.fail(true);
  await advance(SECTOR_POLL_MS);
  expect(test.calls("travel.getSectorData")).toBe(2);
  await advance(SECTOR_POLL_RETRY_MS);
  expect(test.calls("travel.getSectorData")).toBe(3);
  test.fail(false);
  await advance(SECTOR_POLL_RETRY_MS);
  expect(test.calls("travel.getSectorData")).toBe(4);
  await advance(SECTOR_POLL_RETRY_MS);
  expect(test.calls("travel.getSectorData")).toBe(4);
  await advance(SECTOR_POLL_MS - SECTOR_POLL_RETRY_MS);
  expect(test.calls("travel.getSectorData")).toBe(5);
});

it("defers unknown hidden presence and resolves visible arrivals without a sector reread", async () => {
  const test = setup(false, true);
  await settle();
  expect(document.body.textContent).toContain("Sector 3 (Horizon)");
  expect(test.calls("travel.getSectorData")).toBe(1);
  await act(async () => {
    await test.result.current.updateRemote({
      userId: "new",
      sector: 3,
      status: "AWAKE",
    });
  });
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(test.calls("travel.getSectorData")).toBe(1);
  expect(test.calls("travel.getSectorUsers")).toBe(0);
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(1);
  test.change();
  test.rerender({ isActive: true, sector: 3 });
  await settle();
  expect(test.calls("travel.getSectorData")).toBe(2);
  expect(test.result.current.data.patrolRevision).toBe(1);
  // A departing traveller's status never appears on the map, so it reads nothing.
  await act(async () => {
    await test.result.current.updateRemote({
      userId: "away",
      sector: 3,
      status: "TRAVEL",
    });
  });
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(test.calls("travel.getSectorUsers")).toBe(0);
  // A burst of visible arrivals shares one narrow read and joins the snapshot.
  await act(async () => {
    await test.result.current.updateRemote({
      userId: "another",
      sector: 3,
      status: "AWAKE",
    });
    await test.result.current.updateRemote({
      userId: "another",
      sector: 3,
      status: "AWAKE",
    });
    await test.result.current.updateRemote({
      userId: "third",
      sector: 3,
      status: "BATTLE",
    });
  });
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(test.calls("travel.getSectorUsers")).toBe(1);
  expect(
    test.read.mock.calls.find(([path]) => path === "travel.getSectorUsers")?.[1],
  ).toEqual({ sector: 3, userIds: ["another", "third"] });
  expect(test.calls("travel.getSectorData")).toBe(2);
  expect(test.result.current.data.users.map((user) => user.userId)).toEqual([
    "another",
    "third",
  ]);
});

it.each([false, true])(
  "replays a same-tile stop received before the first snapshot (scene ready: %s)",
  async (ready) => {
    const player = {
      userId: "walker",
      sector: 3,
      status: "AWAKE",
      longitude: 2,
      latitude: 2,
    };
    const test = setup(true, false, undefined, [
      player,
      { ...player, userId: "elsewhere", longitude: 1 },
      { ...player, userId: "npc", isNpc: true },
      { ...player, userId: "busy", status: "BATTLE" },
    ]);
    if (!ready) test.setSceneReady(false);
    const stop = { userId: "walker", sector: 3, col: 2, row: 2, at: 300, x: 1, z: 0 };
    for (const userId of ["walker", "elsewhere", "npc", "busy", "unknown"])
      test.footing({ ...stop, userId });
    expect(test.receiveFooting).not.toHaveBeenCalled();
    await settle();
    const { earlyFootings, footings } = test.result.current.arrivals;
    expect([...earlyFootings.keys()]).toEqual(["elsewhere", "npc", "busy", "unknown"]);
    if (!ready) {
      expect(footings.get("walker")).toEqual(stop);
      expect(test.receiveFooting).not.toHaveBeenCalled();
      test.setSceneReady(true);
    }
    expect(test.receiveFooting).toHaveBeenCalledTimes(1);
    expect(test.receiveFooting).toHaveBeenCalledWith(stop);
    expect(footings.size).toBe(0);
    expect(test.calls("travel.getSectorUsers")).toBe(0);
  },
);

it.each(["scene", "roster"])(
  "keeps a rooftop stop through a same-tile heal while loading the %s",
  async (loading) => {
    const player = {
      userId: "walker",
      sector: 3,
      status: "AWAKE",
      longitude: 2,
      latitude: 2,
    };
    const test = setup(true, false, undefined, [player]);
    if (loading === "scene") {
      test.setSceneReady(false);
      await settle();
    }
    const stop = {
      userId: "walker",
      sector: 3,
      col: 2,
      row: 2,
      at: 300,
      x: 1,
      z: 0,
      jump: { y: 6 },
    };
    test.footing(stop);
    test.heal(player.userId, 90, 100);
    expect(test.receiveFooting).not.toHaveBeenCalled();
    if (loading === "scene") {
      expect(test.result.current.usersRef.current[0]?.curHealth).toBe(90);
      test.setSceneReady(true);
    } else await settle();
    expect(test.receiveFooting).toHaveBeenCalledTimes(1);
    expect(test.receiveFooting).toHaveBeenCalledWith(stop);
  },
);

it.each(["arrival", "stop", "battle", "superseded"])(
  "waits for the matching tile when a move beats the first snapshot (%s)",
  async (scenario) => {
    const player = {
      userId: "walker",
      sector: 3,
      status: "AWAKE",
      longitude: 1,
      latitude: 2,
      username: "ANBU",
    };
    const initial = scenario === "battle" ? { ...player, status: "BATTLE" } : player;
    const rows = [initial];
    const test = setup(true, false, undefined, rows);
    const destination = { ...player, longitude: 2 };
    const stop = { userId: "walker", sector: 3, col: 2, row: 2, at: 300, x: 1, z: 0 };
    const arrival = { x: 0.5, z: 0 };
    test.broadcast({ ...destination, username: "Unmasked", movedAt: 200, arrival });
    if (scenario !== "arrival") test.footing(stop);
    await settle();
    expect(test.result.current.usersRef.current[0]).toMatchObject(initial);
    expect(test.receiveFooting).not.toHaveBeenCalled();
    if (scenario === "superseded") test.broadcast({ ...player, movedAt: 400 });
    rows[0] = destination;
    await advance(SECTOR_POLL_MS);
    expect(test.result.current.usersRef.current[0]).toMatchObject(destination);
    if (scenario === "stop" || scenario === "arrival") {
      expect(test.receiveFooting).toHaveBeenCalledTimes(1);
      expect(test.receiveFooting).toHaveBeenCalledWith(
        scenario === "stop" ? stop : { ...stop, ...arrival, at: 200 },
      );
    } else expect(test.receiveFooting).not.toHaveBeenCalled();
    expect(test.calls("travel.getSectorUsers")).toBe(0);
  },
);

it.each(["snapshot", "scene"])(
  "keeps a returning player's stop that beats both crossings while loading the %s",
  async (loading) => {
    const player = {
      userId: "walker",
      sector: 3,
      status: "AWAKE",
      longitude: 2,
      latitude: 2,
    };
    const initial = loading === "scene" ? { ...player, longitude: 1 } : player;
    const test = setup(true, false, async () => [player], [initial]);
    if (loading === "scene") {
      test.setSceneReady(false);
      await settle();
      test.broadcast({ ...player, movedAt: 50 });
    }
    const stop = { userId: "walker", sector: 3, col: 2, row: 2, at: 300, x: 1, z: 0 };
    test.footing(stop);
    test.broadcast({ ...player, sector: 4, movedAt: 100 });
    test.broadcast({ ...player, movedAt: 200 });
    expect(test.receiveFooting).not.toHaveBeenCalled();
    await settle();
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    if (loading === "scene") test.setSceneReady(true);
    expect(test.receiveFooting).toHaveBeenCalledTimes(1);
    expect(test.receiveFooting).toHaveBeenCalledWith(stop);
    expect(test.calls("travel.getSectorUsers")).toBe(loading === "scene" ? 1 : 0);
  },
);

it("reinstalls a player returning to an unchanged cached tile before their next move", async () => {
  const player = {
    userId: "walker",
    sector: 3,
    status: "AWAKE",
    longitude: 1,
    latitude: 2,
    updatedAt: new Date(now),
  };
  const test = setup(true, false, async () => [structuredClone(player)], [player]);
  await settle();
  const users = test.result.current.data.users;
  test.broadcast({ ...player, sector: 4, movedAt: 100 });
  expect(test.result.current.usersRef.current).toEqual([]);
  test.broadcast({ ...player, movedAt: 200 });
  const stop = { userId: "walker", sector: 3, col: 1, row: 2, at: 300, x: 1, z: 0 };
  test.footing(stop);
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(test.result.current.data.users).toBe(users);
  expect(test.result.current.arrivals.wanted.size).toBe(0);
  expect(test.receiveFooting).toHaveBeenCalledWith(stop);
  test.broadcast({ ...player, longitude: 2, movedAt: 400 });
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(test.result.current.usersRef.current[0]?.longitude).toBe(2);
  expect(test.calls("travel.getSectorUsers")).toBe(1);
  expect(test.calls("travel.getSectorData")).toBe(1);
});

it.each(["unchanged", "reordered", "failed"])(
  "settles a same-tile return when a poll overtakes the lookup (%s recovery)",
  async (recovery) => {
    const player = {
      userId: "walker",
      sector: 3,
      status: "AWAKE",
      longitude: 1,
      latitude: 2,
    };
    const lookup = deferred<unknown[]>();
    const rows = [{ ...player, userId: "actor" }, player];
    const test = setup(true, false, () => lookup.promise, rows);
    await settle();
    await advance(SECTOR_POLL_MS - 2 * SECTOR_ARRIVAL_BATCH_MS);
    test.broadcast({ ...player, sector: 4, movedAt: 100 });
    test.broadcast({ ...player, movedAt: 200 });
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.calls("travel.getSectorUsers")).toBe(1);
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.calls("travel.getSectorData")).toBe(2);
    // Arrival patches append newcomers, while a fresh snapshot puts the viewer last.
    if (recovery === "reordered") rows.reverse();
    test.fail(recovery === "failed");
    lookup.resolve([structuredClone(player)]);
    await settle();
    expect(test.calls("travel.getSectorData")).toBe(3);
    expect(test.result.current.arrivals.wanted.size).toBe(0);
    expect(test.result.current.usersRef.current.map((user) => user.userId)).toEqual(
      recovery === "failed" ? ["actor"] : ["walker", "actor"],
    );
    if (recovery === "failed") return;
    test.broadcast({ ...player, longitude: 2, movedAt: 300 });
    expect(test.result.current.usersRef.current[0]?.longitude).toBe(2);
  },
);

it("bounds unannounced stops without reading players and clears them on departure", async () => {
  const test = setup(true);
  await settle();
  const point = { sector: 3, col: 2, row: 2, at: 300, x: 1, z: 0 };
  for (let i = 0; i <= SECTOR_ARRIVAL_BATCH_LIMIT; i++)
    test.footing({ ...point, userId: String(i) });
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  const { earlyFootings } = test.result.current.arrivals;
  expect(earlyFootings.size).toBe(SECTOR_ARRIVAL_BATCH_LIMIT);
  expect(earlyFootings.has("0")).toBe(false);
  expect(test.calls("travel.getSectorUsers")).toBe(0);
  expect(test.receiveFooting).not.toHaveBeenCalled();
  test.broadcast({ userId: "1", sector: 4, movedAt: 350 });
  expect(earlyFootings.has("1")).toBe(false);
  test.broadcast({ userId: "2", sector: 4 });
  expect(earlyFootings.has("2")).toBe(false);
  test.broadcast({ userId: "3", sector: 4, movedAt: 100, stealthActive: true });
  expect(earlyFootings.has("3")).toBe(false);
  test.rerender({ isActive: true, sector: 4 });
  expect(earlyFootings.size).toBe(0);
  await settle();
});

it.each(["scene", "roster", "crossing", "intermediate"])(
  "keeps a stop that beats its tile broadcast across %s updates",
  async (scenario) => {
    const player = {
      userId: "walker",
      sector: 3,
      status: "AWAKE",
      longitude: 1,
      latitude: 2,
    };
    const destination = { ...player, longitude: 2 };
    const crossing = scenario === "crossing";
    const test = setup(true, false, async ([userId]) => [
      { ...(crossing ? destination : player), userId },
    ]);
    await settle();
    if (!crossing) {
      test.broadcast({ ...player, movedAt: 100 });
      await advance(SECTOR_ARRIVAL_BATCH_MS);
    }
    if (scenario !== "roster") test.setSceneReady(false);
    const stop = { userId: "walker", sector: 3, col: 2, row: 2, at: 300, x: 1, z: 0 };
    test.footing(stop);
    test.footing({ ...stop, at: 250, x: 0.3 });
    if (scenario === "roster") {
      test.broadcast({ ...player, userId: "another", movedAt: 150 });
      await advance(SECTOR_ARRIVAL_BATCH_MS);
    }
    if (scenario === "intermediate")
      test.broadcast({ ...player, longitude: 3, movedAt: 150 });
    test.setSceneReady(true);
    expect(test.receiveFooting).not.toHaveBeenCalled();
    if (crossing) {
      expect(test.calls("travel.getSectorUsers")).toBe(0);
      expect(test.result.current.usersRef.current).toEqual([]);
    }
    test.broadcast({
      ...destination,
      movedAt: 200,
      ...(!crossing && { arrival: { x: -1, z: 0 } }),
    });
    if (crossing) await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.result.current.usersRef.current[0]).toMatchObject(destination);
    expect(test.receiveFooting).toHaveBeenCalledTimes(1);
    expect(test.receiveFooting).toHaveBeenCalledWith(stop);
  },
);

it.each(["arrival", "stop", "departure"])(
  "waits for the scene after installing an authenticated arrival (%s)",
  async (scenario) => {
    const player = {
      userId: "arrival",
      sector: 3,
      status: "AWAKE",
      longitude: 1,
      latitude: 2,
    };
    const test = setup(true, false, async () => [player]);
    test.setSceneReady(false);
    await settle();
    const point = {
      userId: player.userId,
      sector: 3,
      col: 1,
      row: 2,
      at: 400,
      x: 1,
      z: 0,
    };
    test.broadcast({ ...player, movedAt: 400, arrival: { x: 1, z: 0 } });
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.result.current.usersRef.current[0]).toMatchObject(player);
    expect(test.result.current.arrivals.wanted.size).toBe(0);
    const stop = { ...point, at: 500, x: 0.3 };
    if (scenario === "stop") {
      test.footing(stop);
      test.footing(point);
    }
    if (scenario === "departure")
      test.broadcast({ ...player, sector: 4, movedAt: 600 });
    expect(test.receiveFooting).not.toHaveBeenCalled();
    test.setSceneReady(true);
    expect(test.result.current.arrivals.footings.size).toBe(0);
    if (scenario === "departure") expect(test.receiveFooting).not.toHaveBeenCalled();
    else {
      expect(test.receiveFooting).toHaveBeenCalledTimes(1);
      expect(test.receiveFooting).toHaveBeenCalledWith(
        scenario === "stop" ? stop : point,
      );
    }
  },
);

it.each([false, true])(
  "handles movement after caching an arrival but before installing its row (departure: %s)",
  async (departure) => {
    const player = {
      userId: "arrival",
      sector: 3,
      status: "AWAKE",
      longitude: 1,
      latitude: 2,
      username: "ANBU",
    };
    const test = setup(true, false, async () => [player]);
    await settle();
    test.broadcast({ ...player, movedAt: 100 });
    // Resolve the read, leaving the query observer's notification queued.
    await act(async () => {
      vi.advanceTimersByTime(SECTOR_ARRIVAL_BATCH_MS);
    });
    expect(test.queryClient.getQueriesData({}).map(([, data]) => data)).toContainEqual(
      expect.objectContaining({ users: [player] }),
    );
    expect(test.result.current.usersRef.current).toEqual([]);
    test.broadcast({ ...player, username: "Unmasked", longitude: 2, movedAt: 200 });
    test.broadcast({ ...player, movedAt: 150 });
    const stop = {
      userId: player.userId,
      sector: 3,
      col: 2,
      row: 2,
      at: 300,
      x: 1,
      z: 0,
    };
    test.footing(stop);
    if (departure) test.broadcast({ ...player, sector: 4, movedAt: 400 });
    await settle();
    if (departure) {
      expect(test.result.current.usersRef.current).toEqual([]);
      expect(test.receiveFooting).not.toHaveBeenCalled();
      return;
    }
    expect(test.result.current.usersRef.current[0]).toMatchObject({
      ...player,
      longitude: 2,
    });
    expect(test.receiveFooting).toHaveBeenCalledTimes(1);
    expect(test.receiveFooting).toHaveBeenCalledWith(stop);
  },
);

it.each(["batch", "read", "step", "mismatch", "battle", "departure", "failure"])(
  "delivers a newcomer's latest footing only after the matching roster row is installed (%s)",
  async (scenario) => {
    const pending = deferred<unknown[]>();
    const test = setup(true, false, () => pending.promise);
    await settle();
    const player = {
      userId: "arrival",
      sector: 3,
      status: "AWAKE",
      longitude: 1,
      latitude: 2,
    };
    const steps = scenario === "step" || scenario === "read";
    const destination = { ...player, longitude: steps ? 2 : 1 };
    const stop = {
      userId: player.userId,
      sector: 3,
      col: destination.longitude,
      row: 2,
      at: 300,
      x: 1,
      z: 0,
    };
    const revision = test.result.current.actorRevisionRef.current;
    let installed: SectorUser | undefined;
    test.receiveFooting.mockImplementation(() => {
      installed = test.result.current.usersRef.current[0];
    });
    test.broadcast({ ...player, movedAt: 100 });
    if (scenario === "batch") test.footing(stop);
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.calls("travel.getSectorUsers")).toBe(1);
    if (steps)
      test.broadcast({ ...destination, movedAt: 200, arrival: { x: 0.5, z: 0 } });
    if (scenario !== "batch" && scenario !== "step") {
      test.footing(stop);
      test.footing({ ...stop, at: 250, x: 0.3 });
    }
    await advance(16);
    expect(test.result.current.actorRevisionRef.current).toBeGreaterThan(revision);
    expect(test.result.current.usersRef.current).toEqual([]);
    expect(test.receiveFooting).not.toHaveBeenCalled();
    if (scenario === "departure")
      test.broadcast({ ...player, sector: 4, movedAt: 400 });
    if (scenario === "failure") pending.reject(new Error("Arrival read failed"));
    else
      pending.resolve([
        {
          ...player,
          longitude: scenario === "mismatch" ? 2 : 1,
          status: scenario === "battle" ? "BATTLE" : "AWAKE",
        },
      ]);
    await settle();
    expect(test.result.current.arrivals.wanted.size).toBe(0);
    expect(test.result.current.arrivals.footings.size).toBe(0);
    if (scenario === "batch" || scenario === "read" || scenario === "step") {
      expect(installed).toMatchObject(destination);
      expect(test.receiveFooting).toHaveBeenCalledTimes(1);
      expect(test.receiveFooting).toHaveBeenCalledWith(
        scenario === "step" ? { ...stop, at: 200, x: 0.5 } : stop,
      );
    } else expect(test.receiveFooting).not.toHaveBeenCalled();
  },
);

it.each([
  { status: "BATTLE", battleId: "new-battle" },
  { status: "AWAKE", battleId: null },
])(
  "keeps newer movement and combat state but server-formatted arrival identities ($status)",
  async ({ status, battleId }) => {
    const pending = deferred<unknown[]>();
    const test = setup(true, false, () => pending.promise);
    await settle();
    await act(async () =>
      test.result.current.updateRemote({
        userId: "arrival",
        sector: 3,
        status: "AWAKE",
        longitude: 1,
        latitude: 1,
      }),
    );
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    await act(async () =>
      test.result.current.updateRemote({
        userId: "arrival",
        sector: 3,
        status,
        battleId,
        longitude: 2,
        latitude: 3,
        username: "Unmasked name",
        avatar: "unmasked.webp",
        level: 51,
        experience: 200,
        rank: "JONIN",
      }),
    );
    test.heal("arrival", 100, 120);
    // Movement broadcasts can omit health; they must retain the heal received during the read.
    await act(async () =>
      test.result.current.updateRemote({
        userId: "arrival",
        sector: 3,
        status,
        battleId,
        longitude: 3,
        latitude: 4,
        curHealth: undefined,
      }),
    );
    pending.resolve([
      {
        userId: "arrival",
        sector: 3,
        longitude: 1,
        latitude: 1,
        status: status === "BATTLE" ? "AWAKE" : "BATTLE",
        battleId: status === "BATTLE" ? null : "old-battle",
        username: "ANBU",
        avatar: "mask.webp",
        curHealth: 30,
        maxHealth: 100,
      },
    ]);
    await settle();
    expect(test.result.current.data.users).toEqual([
      expect.objectContaining({
        userId: "arrival",
        longitude: 3,
        latitude: 4,
        status,
        battleId,
        username: "ANBU",
        avatar: "mask.webp",
        curHealth: 100,
        maxHealth: 120,
        level: 51,
        experience: 200,
        rank: "JONIN",
      }),
    ]);
  },
);

it.each([false, true])(
  "does not consume a returning player's arrival with an earlier response (failure: %s)",
  async (fail) => {
    const first = deferred<unknown[]>();
    let reads = 0;
    const test = setup(true, false, async () => {
      if (++reads === 1) return first.promise;
      return [{ userId: "arrival", sector: 3, longitude: 7, latitude: 7 }];
    });
    await settle();
    await act(async () =>
      test.result.current.updateRemote({
        userId: "arrival",
        sector: 3,
        status: "AWAKE",
        longitude: 1,
        latitude: 1,
      }),
    );
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    test.result.current.cancelArrival("arrival");
    await act(async () =>
      test.result.current.updateRemote({
        userId: "arrival",
        sector: 3,
        status: "AWAKE",
        longitude: 7,
        latitude: 7,
      }),
    );
    if (fail) first.reject(new Error("Arrival read failed"));
    else first.resolve([{ userId: "arrival", sector: 3, longitude: 1, latitude: 1 }]);
    await settle();
    expect(test.result.current.data.users).toEqual([]);
    expect(test.result.current.arrivals.wanted.has("arrival")).toBe(true);
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.result.current.data.users).toEqual([
      expect.objectContaining({
        userId: "arrival",
        longitude: 7,
        latitude: 7,
      }),
    ]);
  },
);

it.each([
  { destination: 4, fail: false },
  { destination: 4, fail: true },
  { destination: 3, fail: false },
  { destination: 3, fail: true },
])(
  "resolves a following player in a new sector visit (destination: $destination, failure: $fail)",
  async ({ destination, fail }) => {
    const first = deferred<unknown[]>();
    let reads = 0;
    const test = setup(true, false, async () => {
      if (++reads === 1) return first.promise;
      return [{ userId: "following", sector: destination, longitude: 7, latitude: 7 }];
    });
    await settle();
    await act(async () =>
      test.result.current.updateRemote({
        userId: "following",
        sector: 3,
        status: "AWAKE",
      }),
    );
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    test.rerender({ isActive: true, sector: 4 });
    await settle();
    if (destination === 3) {
      test.rerender({ isActive: true, sector: 3 });
      await settle();
    }
    await act(async () =>
      test.result.current.updateRemote({
        userId: "following",
        sector: destination,
        status: "AWAKE",
      }),
    );
    if (fail) first.reject(new Error("Old-sector lookup failed"));
    else first.resolve([{ userId: "following", sector: 3, longitude: 1, latitude: 1 }]);
    await settle();
    await advance(SECTOR_ARRIVAL_BATCH_MS);
    expect(test.calls("travel.getSectorUsers")).toBe(2);
    expect(test.result.current.data.users).toEqual([
      expect.objectContaining({
        userId: "following",
        sector: destination,
        longitude: 7,
      }),
    ]);
  },
);

it("retires remote walks while the viewer crosses a sector border", async () => {
  const test = setup(true);
  await settle();
  const { motionSteps, remoteWalks } = test.result.current;
  remoteWalks.set("walker", Symbol());
  motionSteps.set("walker", {});
  motionSteps.set("actor", {});
  test.rerender({ isActive: true, sector: 4 });
  await settle();
  expect(remoteWalks.size).toBe(0);
  expect([...motionSteps.keys()]).toEqual(["actor"]);
});

it("retires a queued old-sector timer before accepting destination arrivals", async () => {
  const test = setup(true);
  await settle();
  await act(async () =>
    test.result.current.updateRemote({
      userId: "following",
      sector: 3,
      status: "AWAKE",
    }),
  );
  test.rerender({ isActive: true, sector: 4 });
  await settle();
  await act(async () =>
    test.result.current.updateRemote({
      userId: "following",
      sector: 4,
      status: "AWAKE",
    }),
  );
  await advance(SECTOR_ARRIVAL_BATCH_MS);
  expect(test.calls("travel.getSectorUsers")).toBe(1);
  expect(
    test.read.mock.calls.find(([path]) => path === "travel.getSectorUsers")?.[1],
  ).toEqual({ sector: 4, userIds: ["following"] });
});
