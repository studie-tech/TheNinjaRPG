import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as toastUi from "@/components/ui/use-toast";
import {
  getDepartureFieldTimerId,
  getSectorPresenceUpdate,
  getTravelPositionPatch,
} from "@/deltas/travel";
import { STEALTH_SENSORY_DEFAULT } from "@/drizzle/constants";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { AUTO_WAKE_MESSAGE } from "@/libs/actionReadiness";
import { Pusher, updateUserOnMap } from "@/libs/pusher";
import { hasPendingQuestTimer } from "@/libs/quest";
import {
  type FootingEvent,
  insideTravelCell,
  sameTravelCell,
} from "@/libs/sector-map/footing";
import { calcStealthDuration, isUserCurrentlyStealthed } from "@/libs/stealth";
import * as toast from "@/libs/toast";
import { isAutoAttackActive, keepEarlyFooting } from "@/libs/travel";
import { QuestTracker } from "@/validators/objectives";
import { actualShowMutationToast } from "../setup/preload";
import { readSource, runInScope, sliceCall } from "../setup/sourceSlice";

// Exercise movement callbacks without mounting their WebGL scene, as in combat-completion-cache.test.ts.
const source = readSource("layout/Sector.tsx");
const travelSource = readSource("libs/rendering/world3d/travel.ts");
const channelEffect = sliceCall(source, /useEffect\(\(\)\s*=>\s*\{\s*if \(pusher\)/);
const block = (startMarker: string, endMarker: string, sourceText = source) => {
  const start = sourceText.indexOf(startMarker);
  const end = sourceText.indexOf(endMarker, start);
  if (start < 0 || end < 0)
    throw new Error(`Missing movement callback: ${startMarker}`);
  return sourceText.slice(start, end);
};
type CallbackOptions = { onSuccess: (...args: unknown[]) => Promise<void> };
type CrossingHandler = (...args: unknown[]) => Promise<void>;

beforeEach(() => {
  vi.spyOn(toast, "showMutationToast").mockImplementation(actualShowMutationToast);
});
afterEach(() => vi.restoreAllMocks());

const setup = (autoAttackMode = false) => {
  const shown = vi
    .spyOn(toastUi, "toast")
    .mockImplementation(Object.assign(() => "movement", { dismiss: () => "movement" }));
  const scope = {
    showMutationToast: actualShowMutationToast,
    showActionReadinessToast,
    useSceneMutation: (options: unknown) => options,
    getMutationKey: () => ["travel", "moveInSector"],
    api: { travel: { moveInSector: {} } },
    mountedRef: { current: true },
    moveSupersededRef: { current: false },
    buildingEntryRef: { current: null },
    windowNavRef: { current: null },
    pendingCrossRef: { current: null },
    pendingWorldTargetRef: { current: null },
    routeTargetRef: { current: undefined },
    publishSurroundingsRef: { current: false },
    publishSurroundings: () => undefined,
    userRef: { current: { sector: 1 } },
    snapMovementPosition: vi.fn(),
    setTarget: vi.fn(),
    setPosition: vi.fn(),
    updateUser: vi.fn(async (..._args: unknown[]) => false),
    refreshMovementPosition: vi.fn(async () => {}),
    runQuestTriggers: vi.fn(),
    applyCrossing: vi.fn(async () => {}),
    runJourneySegment: vi.fn(async (..._args: unknown[]) => {}),
    updateSector: vi.fn(async () => false),
    interruptFieldTimer: vi.fn(),
    autoAttackMode,
    isAutoAttackActive,
    refreshWalkingSector: vi.fn(),
  };
  const commitMovePosition = runInScope(
    `${block("  const commitMovePosition = async (", "\n\n  /** Restore every movement")}\nreturn commitMovePosition;`,
    {
      ...scope,
      getDepartureFieldTimerId,
      getTravelPositionPatch,
      updateUser: (patch: unknown, ...args: unknown[]) =>
        scope.updateUser(
          typeof patch === "function" ? patch(scope.userRef.current) : patch,
          ...args,
        ),
    },
  ) as CrossingHandler;
  const reconcileCrossing = runInScope(
    `${block("  const reconcileCrossing = async (", "  const [isMoving, setMoving]")}\nreturn reconcileCrossing;`,
    { ...scope, commitMovePosition },
  ) as CrossingHandler;
  const handlers = { ...scope, commitMovePosition, reconcileCrossing };
  const executeMove = runInScope(
    `${block("  const executeMove = useSceneMutation({", "\n\n  const move =")}\nreturn executeMove;`,
    handlers,
  ) as CallbackOptions;
  const moveStep = runInScope(
    `${block("  const moveStepAsync = useSceneMutation({", "\n\n  /**\n   * Assemble")}\nreturn moveStepAsync;`,
    handlers,
  ) as CallbackOptions;
  const handleCrossing = runInScope(
    `${block("  const handleCrossing = async (", "\n\n  /** Restore every movement")}\nreturn handleCrossing;`,
    handlers,
  ) as CrossingHandler;
  return { shown, scope, executeMove, moveStep, handleCrossing, commitMovePosition };
};

it.each([true, false])(
  "only schedules a trailing presence read for an unpatched stride, applied %s",
  async (applied) => {
    const { executeMove, scope } = setup();
    scope.updateSector.mockResolvedValue(applied);
    const position = { sector: 1, longitude: 5, latitude: 5, location: "Field" };
    const sector = { sector: 1 };
    await executeMove.onSuccess(
      { success: true, data: position },
      { ...position, arrival: { x: 1, z: 0 } },
      { walk: Promise.resolve(), sector },
    );
    expect(scope.updateSector).toHaveBeenCalledWith(true, sector, false);
    expect(scope.refreshWalkingSector).toHaveBeenCalledWith(applied ? undefined : 1);
  },
);

it.each([
  { anbuId: "squad", home: 2, active: false },
  { anbuId: null, home: 1, active: false },
  { anbuId: "squad", home: 1, active: true },
])(
  "only requires per-stride presence reads for home ANBU patrols (%j)",
  async ({ anbuId, home, active }) => {
    const { executeMove, scope } = setup(true);
    Object.assign(scope.userRef.current, { anbuId, village: { sector: home } });
    const position = { sector: 1, longitude: 5, latitude: 5, location: "Field" };
    const sector = { sector: 1 };
    await executeMove.onSuccess(
      { success: true, data: position },
      { ...position, arrival: { x: 1, z: 0 } },
      { walk: Promise.resolve(), sector },
    );
    expect(scope.updateSector).toHaveBeenCalledWith(true, sector, active);
  },
);

it("checks ANBU auto-attack against the sprint tile while the profile trails a crossing", () => {
  const user = { sector: 1, anbuId: "squad" as string | null, village: { sector: 2 } };
  const canBatchStep = runInScope(
    `return ({${block("        canBatchStep:", "        onWindowPreview:")}}).canBatchStep;`,
    {
      userRef: { current: user },
      travelSnapshot: { current: { autoAttackMode: true, pickupFor: () => undefined } },
      stream: { read: () => [1, 2].map((sector) => ({ sector, map: {} })) },
      buildingEntryRef: { current: null },
      isAutoAttackActive,
      canBatchTravelTile: () => true,
      getArrivalQuestTriggers: () => ({ shouldCheckQuest: false, dialogQuestIds: [] }),
    },
  ) as (cell: { sector: number }) => boolean;
  expect(canBatchStep({ sector: 1 })).toBe(true);
  expect(canBatchStep({ sector: 2 })).toBe(false);
  user.anbuId = null;
  expect(canBatchStep({ sector: 2 })).toBe(true);
});

it("keeps the viewer's own marker when its profile still records the previous sector", async () => {
  const invalidate = vi.fn(async () => {});
  const viewer = { userId: "self", sector: 228, longitude: 12, latitude: 3 };
  const scope = {
    isActiveRef: { current: true },
    userRef: { current: { userId: "self" } },
    userData: { userId: "self" },
    usersRef: {
      current: [
        { ...viewer, allianceStatus: "SELF" },
        { userId: "other", sector: 228, longitude: 1, latitude: 1 },
      ],
    },
    sectorRef: { current: 227 },
    actorRevisionRef: { current: 0 },
    remoteWalksRef: { current: new Map<string, symbol>() },
    arrivalsRef: { current: { wanted: new Set<string>(), queued: new Set<string>() } },
    isUserCurrentlyStealthed: () => false,
    mapAttackRelation: () => "NEUTRAL",
    warData: undefined,
    publishSurroundings: () => undefined,
    utils: { travel: { getSectorData: { invalidate } } },
  };
  const updateUsersList = runInScope(
    `${block("  const updateUsersList = async (", "\n\n  /** Stand the own marker")}\nreturn updateUsersList;`,
    scope,
  ) as (data: unknown) => Promise<void>;
  await updateUsersList(viewer);
  expect(scope.usersRef.current.map((user) => user.userId)).toEqual(["self"]);
  // An own update that finds no marker leaves the sector snapshot alone.
  scope.usersRef.current = [];
  await updateUsersList(viewer);
  expect(invalidate).not.toHaveBeenCalled();
});

it("does not retry a stale movement patch after globe admission", async () => {
  const { scope, commitMovePosition } = setup();
  const patch = commitMovePosition(
    { sector: 1, longitude: 12, latitude: 3, location: "" },
    { revision: 4, refetch: false },
  );
  scope.userRef.current = { sector: 2 };
  scope.moveSupersededRef.current = true;
  await patch;
  expect(scope.updateUser).toHaveBeenCalledTimes(1);
});

it("records a committed crossing even when another mutation reconciled the profile first", async () => {
  const { scope, commitMovePosition } = setup();
  const landed = { sector: 227, longitude: 12, latitude: 3, location: "" };
  const mutation = { revision: 4, refetch: false };
  // A quest check in the same batch bumped the profile revision: the guarded write is rejected.
  scope.userRef.current = {
    sector: 228,
    warMission: { sector: 228 },
    longitude: 0,
    latitude: 3,
    location: "",
  } as never;
  scope.updateUser.mockImplementation(async () => false as never);
  await commitMovePosition(landed, mutation);
  expect(scope.updateUser).toHaveBeenCalledTimes(2);
  expect(scope.updateUser.mock.calls[0]).toEqual([
    expect.objectContaining(landed),
    mutation,
  ] as never);
  expect(scope.updateUser.mock.calls[1]).toEqual([
    expect.objectContaining({ ...landed, warMission: null }),
  ] as never);
  // An accepted write, or a profile that already holds the tile, needs nothing more.
  scope.updateUser.mockClear();
  scope.updateUser.mockImplementation(async () => true as never);
  await commitMovePosition(landed, mutation);
  expect(scope.updateUser).toHaveBeenCalledTimes(1);
  scope.updateUser.mockClear();
  scope.updateUser.mockImplementation(async () => false as never);
  scope.userRef.current = { ...landed } as never;
  await commitMovePosition(landed, mutation);
  expect(scope.updateUser).toHaveBeenCalledTimes(1);
});

it("clears the interrupted gathering timer on a local walk and preserves a restarted attempt", async () => {
  const { scope, commitMovePosition, executeMove } = setup();
  const attempt = {
    historyId: "attempt",
    startedAt: 1000,
    mapId: "coast",
    revision: 1,
  };
  const field = (id: string, longitude = 4) =>
    QuestTracker.parse({
      id: "copper",
      fieldWork: {
        ...attempt,
        timer: { id, start: 1000, deadline: 13000, bonus: 0 },
      },
      goals: [{ id: "collect", sector: 1, longitude, latitude: 3 }],
    });
  const gathering = field("work");
  const departure = {
    sector: 1,
    longitude: 4,
    latitude: 3,
    location: "",
    questData: [gathering],
  };
  const landing = { sector: 1, longitude: 5, latitude: 3, location: "" };
  // The walk starts without a timer. Work settles before the animation finishes.
  await executeMove.onSuccess(
    { success: true, data: landing, interruptedFieldTimerId: "work" },
    landing,
    { walk: Promise.resolve(), userRevision: 4 },
  );
  const mutation = scope.runJourneySegment.mock.calls[0]?.[2];
  scope.userRef.current = departure;
  await commitMovePosition(landing, mutation);
  const patch = scope.updateUser.mock.calls[1]?.[0] as Pick<
    typeof departure,
    "questData"
  >;
  expect(scope.updateUser.mock.calls[0]?.[0]).toEqual(patch);
  expect(hasPendingQuestTimer(departure.questData)).toBeTrue();
  expect(hasPendingQuestTimer(patch.questData)).toBeFalse();
  expect(patch.questData).toEqual([
    { ...gathering, fieldWork: { ...attempt, timer: undefined } },
  ]);

  scope.updateUser.mockImplementationOnce(async () => {
    scope.userRef.current = {
      ...departure,
      questData: [field("restart", landing.longitude)],
    } as never;
    return false;
  });
  await commitMovePosition(landing, mutation);
  expect(scope.updateUser.mock.calls[3]?.[0]).toMatchObject(landing);
  expect(scope.updateUser.mock.calls[3]?.[0]).not.toHaveProperty("questData");
});

it("keeps a mission on local walks and preserves a newer one at the destination", async () => {
  const { scope, commitMovePosition } = setup();
  const tile = { sector: 1, longitude: 1, latitude: 1, location: "" };
  scope.userRef.current = { ...tile, warMission: { sector: 1 } } as never;
  scope.updateUser.mockResolvedValueOnce(true);
  await commitMovePosition(tile, {});
  expect(scope.updateUser.mock.calls[0]?.[0]).not.toHaveProperty("warMission");

  scope.updateUser.mockImplementationOnce(async () => {
    scope.userRef.current = { ...tile, sector: 2, warMission: { sector: 2 } } as never;
    return false;
  });
  await commitMovePosition({ ...tile, sector: 2, longitude: 2 }, { revision: 1 });
  expect(scope.updateUser.mock.calls[1]?.[0]).toHaveProperty("warMission", null);
  expect(scope.updateUser.mock.calls[2]?.[0]).not.toHaveProperty("warMission");
});

it.each([
  "ordinary",
  "sector crossing",
  "shortened path",
  "interception",
  "rejection",
] as const)("shows one recovery notice for %s movement", async (outcome) => {
  const test = setup();
  const hasData = outcome !== "interception" && outcome !== "rejection";
  const data = {
    sector: outcome === "sector crossing" ? 2 : 1,
    longitude: outcome === "shortened path" ? 4 : 5,
    latitude: 5,
    location: "Field",
  };
  const result = {
    success: outcome !== "rejection",
    message: hasData
      ? "OK"
      : `${outcome === "interception" ? "Attacked by village protector" : "Movement interrupted"} ${AUTO_WAKE_MESSAGE}`,
    actionNotice: AUTO_WAKE_MESSAGE,
    ...(hasData
      ? { data, interruptedFieldTimerId: "work" }
      : { userRecovery: { status: "AWAKE" } }),
  };
  await test.executeMove.onSuccess(
    result,
    { sector: 1, longitude: 5, latitude: 5 },
    { walk: Promise.resolve(), userRevision: 17, field: { revision: 3 } },
  );
  if (hasData && data.sector === 1)
    expect(test.scope.interruptFieldTimer).toHaveBeenCalledWith("work", {
      revision: 3,
    });
  else expect(test.scope.interruptFieldTimer).not.toHaveBeenCalled();
  expect(test.shown).toHaveBeenCalledTimes(1);
  expect(test.shown.mock.calls[0]![0].description).toBe(
    hasData ? AUTO_WAKE_MESSAGE : result.message,
  );
  expect(test.scope.refreshMovementPosition).toHaveBeenCalledTimes(hasData ? 0 : 1);
  expect(test.scope.runJourneySegment).toHaveBeenCalledTimes(
    outcome === "ordinary" ? 1 : 0,
  );
  expect(test.scope.applyCrossing).toHaveBeenCalledTimes(
    outcome === "sector crossing" ? 1 : 0,
  );
  if (!hasData)
    expect(test.scope.updateUser).toHaveBeenCalledWith(result, {
      revision: 17,
      refetch: false,
      userRecovery: { status: "AWAKE" },
    });
});

it.each([true, false])(
  "shows one recovery notice for a pre-fired crossing with destination data %s",
  async (hasData) => {
    const test = setup();
    const result = {
      success: true,
      message: hasData ? "OK" : `Attacked by village protector ${AUTO_WAKE_MESSAGE}`,
      actionNotice: AUTO_WAKE_MESSAGE,
      ...(hasData
        ? { data: { sector: 2, longitude: 5, latitude: 5, location: "Field" } }
        : { userRecovery: { status: "AWAKE" } }),
    };
    await test.moveStep.onSuccess(result);
    await test.handleCrossing(Promise.resolve(result), null, { x: 5, y: 5 }, "Field", {
      revision: 17,
      refetch: false,
    });
    expect(test.shown).toHaveBeenCalledTimes(1);
    expect(test.shown.mock.calls[0]![0].description).toBe(
      hasData ? AUTO_WAKE_MESSAGE : result.message,
    );
    expect(test.scope.applyCrossing).toHaveBeenCalledTimes(hasData ? 1 : 0);
    expect(test.scope.refreshMovementPosition).toHaveBeenCalledTimes(hasData ? 0 : 1);
  },
);

it("starts the directory read before importing the scene only for an active, visible player", () => {
  const sources = vi.fn(async () => ({}));
  const warm = (active: boolean, status: string, visibilityState: string) =>
    runInScope(
      `return (${block("async (mount, signal, onError) => {", "const { createWorldTravelScene }")}})();`,
      {
        sources,
        isActiveRef: { current: active },
        userRef: { current: { status } },
        document: { visibilityState },
      },
    );
  void warm(false, "AWAKE", "visible");
  void warm(true, "TRAVEL", "visible");
  void warm(true, "AWAKE", "hidden");
  expect(sources).not.toHaveBeenCalled();
  void warm(true, "AWAKE", "visible");
  expect(sources).toHaveBeenCalledTimes(1);
});

it("skips cosmetic footing until stealth expires on the server clock", () => {
  const point = { sector: 1, col: 2, row: 2, x: 0, z: 0 };
  const shareFooting = vi.fn(async () => {});
  const timeDiffRef = { current: 0 };
  const user = {
    stealthActive: true,
    stealthActivatedAt: new Date(),
    stealth: STEALTH_SENSORY_DEFAULT,
  };
  const userRef = { current: user as typeof user | undefined };
  const onFooting = runInScope(
    `return ({${block("        onFooting: (point)", "        onTap: (hit)")}}).onFooting;`,
    { shareFooting, userRef, timeDiffRef, isUserCurrentlyStealthed },
  ) as (sample: typeof point) => void;
  onFooting(point);
  expect(shareFooting).not.toHaveBeenCalled();
  timeDiffRef.current = -calcStealthDuration(user.stealth) * 1000;
  onFooting(point);
  expect(shareFooting).toHaveBeenCalledWith(point);
  userRef.current = undefined;
  onFooting(point);
  expect(shareFooting).toHaveBeenCalledTimes(1);
});

/** Remote walks use straight paths and optionally controlled step completion. */
const walkScope = (
  users: { userId: string; longitude: number; latitude: number }[],
  controlled = false,
) => {
  const sleepers: (() => void)[] = [];
  const scope = {
    getSectorPresenceUpdate,
    travel: { scene: { current: null } },
    isActiveRef: { current: true },
    userRef: { current: { userId: "self" } },
    userData: { userId: "self" },
    usersRef: { current: users.map((user) => ({ ...user, sector: 1 })) },
    sectorRef: { current: 1 },
    actorRevisionRef: { current: 0 },
    remoteWalksRef: { current: new Map<string, symbol>() },
    arrivalsRef: {
      current: {
        wanted: new Map(),
        queued: new Set<string>(),
        lastMove: new Map(),
        earlyFootings: new Map(),
        footings: new Map(),
      },
    },
    motionStepsRef: { current: new Map() },
    gridRef: { current: {} },
    findHex: (_grid: unknown, { x, y }: { x: number; y: number }) => ({
      col: x,
      row: y,
    }),
    pathFinderRef: {
      current: {
        getShortestPath: vi.fn(
          (
            from: { col: number; row: number },
            to: { col: number; row: number },
          ): (typeof from)[] | undefined => {
            const path = [from];
            for (
              let col = from.col, row = from.row;
              col !== to.col || row !== to.row;
            ) {
              col += Math.sign(to.col - col);
              row += Math.sign(to.row - row);
              path.push({ col, row });
            }
            return path;
          },
        ),
      },
    },
    publishMotionStep: vi.fn(),
    sleep: vi.fn(
      () =>
        new Promise<void>((resolve) =>
          controlled ? sleepers.push(resolve) : setTimeout(resolve, 0),
        ),
    ),
    SECTOR_WALK_STEP_MS: 100,
    isUserCurrentlyStealthed,
    mapAttackRelation: () => "NEUTRAL",
    warData: undefined,
    publishSurroundings: () => undefined,
    utils: { travel: { getSectorData: { invalidate: vi.fn(async () => {}) } } },
  };
  const { updateUsersList, removeRemoteUser } = runInScope(
    `${block("  const updateUsersList = async (", "\n\n  /** Stand the own marker")}\nreturn { updateUsersList, removeRemoteUser };`,
    scope,
  ) as { updateUsersList: (data: unknown) => Promise<void>; removeRemoteUser: unknown };
  scope.publishMotionStep.mockImplementation(
    runInScope(
      `${block("  const publishMotionStep = (", "\n\n  /** Copy the live user list")}\nreturn publishMotionStep;`,
      scope,
    ),
  );
  let onEvent = (_data: unknown) => {};
  let onHealth = (_data: unknown) => {};
  let onFooting = (_data: FootingEvent) => {};
  const remote = new Map<string, FootingEvent>();
  const scene = runInScope(
    `return ({${block("    receiveFooting:", "    updateWindow:", travelSource)}});`,
    { remote, sameTravelCell, wake: vi.fn(), actors: { records: new Map() } },
  ) as { receiveFooting: (data: FootingEvent) => void };
  vi.spyOn(scene, "receiveFooting");
  runInScope(channelEffect, {
    ...scope,
    props: { sector: 1 },
    travel: { scene: { current: scene } },
    insideTravelCell,
    sameTravelCell,
    keepEarlyFooting,
    pusher: {},
    updateUsersList,
    removeRemoteUser,
    useEffect: (effect: () => void) => effect(),
    subscribeSharedChannel: (
      _pusher: unknown,
      _sector: string,
      handlers: {
        event: typeof onEvent;
        footing: typeof onFooting;
        health: typeof onHealth;
      },
    ) => {
      onEvent = handlers.event;
      onHealth = handlers.health;
      onFooting = handlers.footing;
    },
  });
  const releaseStep = async () => {
    expect(sleepers.length).toBeGreaterThan(0);
    sleepers.shift()!();
    // Let the walk finish its promise continuations.
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return {
    scope,
    updateUsersList,
    broadcast: (data: unknown) => onEvent(data),
    heal: (curHealth: number) =>
      onHealth({ userId: "walker", curHealth, maxHealth: 100 }),
    footing: (data: FootingEvent) => onFooting(data),
    scene,
    remote,
    releaseStep,
    sleepers,
  };
};

it("walks a remote user by identity while others leave the list mid-walk", async () => {
  const { scope, updateUsersList } = walkScope([
    { userId: "leaver", longitude: 9, latitude: 9 },
    { userId: "walker", longitude: 0, latitude: 0 },
    { userId: "bystander", longitude: 5, latitude: 5 },
  ]);
  const walk = updateUsersList({
    userId: "walker",
    sector: 1,
    longitude: 3,
    latitude: 0,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  // A departure shifts every later index while the walk sleeps between steps.
  scope.usersRef.current.splice(0, 1);
  await walk;
  const users = scope.usersRef.current.map((user) => [user.userId, user.longitude]);
  expect(users).toEqual([
    ["walker", 3],
    ["bystander", 5],
  ]);
});

it("ends a remote walk when a newer move for the same user arrives", async () => {
  const { scope, updateUsersList } = walkScope([
    { userId: "walker", longitude: 0, latitude: 0 },
  ]);
  // The first walk is longer, so it would still be stepping after the second one ends.
  const first = updateUsersList({
    userId: "walker",
    sector: 1,
    longitude: 8,
    latitude: 0,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const second = updateUsersList({
    userId: "walker",
    sector: 1,
    longitude: 1,
    latitude: 3,
  });
  await Promise.all([first, second]);
  expect(scope.usersRef.current).toHaveLength(1);
  expect(scope.usersRef.current[0]).toMatchObject({ longitude: 1, latitude: 3 });
});

const remotePosition = (longitude: number, latitude = 0) => ({
  userId: "walker",
  sector: 1,
  longitude,
  latitude,
});

it.each([true, false])(
  "keeps a masked player's identity during movement (active %s)",
  async (active) => {
    const player = {
      ...remotePosition(0),
      username: "ANBU",
      avatar: "mask",
      avatarLight: "mask-light",
      spriteAppearance: { layers: [{ profile: "uniform" }] },
      isMasked: true,
      experience: 100,
      rank: "JONIN",
      stealthActive: true,
    };
    const test = walkScope([player], true);
    test.scope.isActiveRef.current = active;
    test.broadcast({
      ...remotePosition(2),
      username: "Hidden name",
      avatar: "face",
      avatarLight: "face-light",
      spriteAppearance: { layers: [{ profile: "personal" }] },
      isMasked: false,
      stealthActive: false,
    });
    while (test.sleepers.length) await test.releaseStep();
    expect(test.scope.usersRef.current[0]).toMatchObject({
      ...player,
      longitude: 2,
      stealthActive: false,
    });
  },
);

it("refines only an existing awake remote actor on the published tile", () => {
  const player = { ...remotePosition(2), status: "AWAKE" };
  const test = walkScope([player]);
  const event = {
    userId: "walker",
    sector: 1,
    col: 2,
    row: 0,
    x: 1,
    z: 0.2,
    at: 5,
    jump: { y: 3, speed: 17 },
  };
  for (const patch of [
    { sector: 2 },
    { col: 1 },
    { row: 2 },
    { x: 3 },
    { userId: "missing" },
    { userId: "self" },
  ])
    test.footing({ ...event, ...patch });
  expect(test.scene.receiveFooting).not.toHaveBeenCalled();
  test.footing(event);
  expect(test.scene.receiveFooting).toHaveBeenCalledWith(event);
  expect(test.scope.usersRef.current).toEqual([player]);
  expect(test.scope.publishMotionStep).not.toHaveBeenCalled();
});

const rooftopStop = {
  userId: "walker",
  sector: 1,
  col: 1,
  row: 0,
  x: 1,
  z: 0,
  at: 300,
  jump: { y: 6 },
};

it("accepts a rooftop stop immediately after a same-tile heal on the initial roster", () => {
  const player = { ...remotePosition(1), status: "AWAKE", curHealth: 20 };
  const test = walkScope([player], true);
  test.heal(40);
  test.footing(rooftopStop);
  expect(test.remote.get("walker")).toMatchObject(rooftopStop);
  expect(test.scope.usersRef.current[0]).toMatchObject({ curHealth: 40 });
  expect(test.scope.pathFinderRef.current.getShortestPath).not.toHaveBeenCalled();
});

it("keeps a loaded player visible when their stealth has expired", async () => {
  const player = { ...remotePosition(1), status: "AWAKE" };
  const test = walkScope([player]);
  await test.updateUsersList({
    ...player,
    stealthActive: true,
    stealthActivatedAt: new Date(0),
    stealth: STEALTH_SENSORY_DEFAULT,
  });
  expect(test.scope.usersRef.current[0]).toMatchObject(player);
});

it.each(["stealth", "battle"])(
  "discards rooftop footing across same-tile %s broadcasts",
  async (kind) => {
    const player = {
      ...remotePosition(1),
      status: "AWAKE",
      level: 50,
      rank: "JONIN",
      experience: 100,
      location: null,
    } as const;
    const test = walkScope([player]);
    const pusher = new Pusher("app", "key", "secret", "");
    const sent = vi.spyOn(pusher, "trigger").mockResolvedValue(undefined);
    await updateUserOnMap(pusher, 1, {
      ...player,
      status: kind === "battle" ? "BATTLE" : "AWAKE",
      stealthActive: kind === "stealth",
    });
    await updateUserOnMap(pusher, 1, player);
    test.footing(rooftopStop);
    expect(test.remote.get("walker")).toMatchObject(rooftopStop);
    test.broadcast(sent.mock.calls[0]![2]);
    expect(test.remote.has("walker")).toBe(false);
    if (kind === "stealth") {
      expect(test.scope.usersRef.current).toHaveLength(0);
      // A fresh authenticated roster can restore the player before the reveal arrives.
      test.scope.usersRef.current.push(player);
    }
    test.broadcast(sent.mock.calls[1]![2]);
    expect(test.scope.usersRef.current[0]).toMatchObject({ status: "AWAKE" });
    expect(test.remote.has("walker")).toBe(false);
  },
);

it("forwards walking pace only to the destination's visual footing", async () => {
  const test = walkScope([remotePosition(0)], true);
  const pusher = new Pusher("app", "key", "secret", "");
  const sent = vi.spyOn(pusher, "trigger").mockResolvedValue(undefined);
  const move = {
    ...remotePosition(1),
    status: "AWAKE",
    level: 50,
    rank: "JONIN",
    experience: 100,
    location: null,
    movedAt: 400,
    arrival: { x: -1.45, z: 0.72, walking: true },
  } as const;
  await updateUserOnMap(pusher, 2, move);
  await updateUserOnMap(pusher, 1, move);
  expect(sent.mock.calls[0]![2]).not.toHaveProperty("arrival");
  test.broadcast(sent.mock.calls[1]![2]);
  expect(test.scene.receiveFooting).toHaveBeenCalledWith(
    expect.objectContaining(move.arrival),
  );
  expect(test.scope.usersRef.current[0]).not.toHaveProperty("arrival");
});

it("animates toward the published edge without storing a visual arrival on user data", () => {
  const test = walkScope([remotePosition(0)], true);
  const arrival = {
    x: -1.45,
    z: 0.72,
    jump: { y: 4, speed: 10, second: true },
  };
  test.broadcast({ ...remotePosition(1), status: "AWAKE", movedAt: 400, arrival });
  expect(test.scene.receiveFooting).toHaveBeenCalledWith({
    ...arrival,
    at: 400,
    userId: "walker",
    sector: 1,
    col: 1,
    row: 0,
  });
  expect(test.scope.usersRef.current[0]).not.toHaveProperty("arrival");
  expect(test.scope.usersRef.current[0]).not.toHaveProperty("movedAt");
});

const timedArrival = (col: number, at: number) => ({
  ...remotePosition(col),
  status: "AWAKE",
  movedAt: at,
  arrival: { x: 0.1, z: 0 },
});

it.each(["before", "during", "after"])(
  "keeps the rooftop stop and health when a heal arrives %s a walk",
  async (timing) => {
    const player = { ...remotePosition(0), status: "AWAKE", curHealth: 20 };
    const test = walkScope([player], true);
    const stop = {
      userId: "walker",
      sector: 1,
      col: 2,
      row: 0,
      x: 1,
      z: 0,
      at: 300,
      jump: { y: 6 },
    };
    if (timing === "before") {
      test.footing(stop);
      test.heal(80);
      expect(test.remote.size).toBe(0);
      test.broadcast(timedArrival(2, 200));
    } else {
      test.broadcast({ ...timedArrival(2, 200), curHealth: 20 });
      test.footing(stop);
    }
    if (timing === "during") test.heal(80);
    await test.releaseStep();
    await test.releaseStep();
    if (timing === "after") test.heal(80);
    expect(test.scope.usersRef.current[0]).toMatchObject({
      longitude: 2,
      curHealth: 80,
    });
    expect(test.remote.get("walker")).toMatchObject(stop);
    expect(test.scope.publishMotionStep).toHaveBeenCalledTimes(2);
  },
);

it.each([true, false])(
  "keeps the final stop of a stationary player regardless of delivery order (stop first %s)",
  (stopFirst) => {
    const player = { ...remotePosition(1), status: "AWAKE" };
    const test = walkScope([player], true);
    const stop = { userId: "walker", sector: 1, col: 2, row: 0, x: 1, z: 0, at: 300 };
    if (stopFirst) {
      test.footing(stop);
      test.footing({ ...stop, at: 250, x: 0 });
      expect(test.remote.size).toBe(0);
      expect(test.scope.usersRef.current).toEqual([player]);
      expect(test.scope.publishMotionStep).not.toHaveBeenCalled();
    }
    test.broadcast({ ...timedArrival(2, 200), arrival: { x: -1, z: 0 } });
    if (!stopFirst) test.footing(stop);
    expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(2));
    expect(test.remote.get("walker")).toEqual(stop);
    expect(test.scope.arrivalsRef.current.footings.size).toBe(0);
  },
);

it("does not apply an unmatched stop to another move or a later visit", () => {
  const player = { ...remotePosition(1), status: "AWAKE" };
  const test = walkScope([player], true);
  const stop = { userId: "walker", sector: 1, col: 2, row: 0, x: 1, z: 0, at: 300 };
  test.footing(stop);
  test.broadcast(timedArrival(3, 200));
  expect(test.remote.get("walker")).toMatchObject({ col: 3, at: 200 });
  test.broadcast(timedArrival(2, 400));
  test.footing({ ...stop, col: 3 });
  expect(test.remote.get("walker")).toMatchObject({ col: 2, at: 400 });
  expect(test.scope.arrivalsRef.current.footings.size).toBe(0);
});

it("ignores late tile changes before replacing a remote walk or its footing", async () => {
  const test = walkScope([remotePosition(0)], true);
  test.broadcast(timedArrival(3, 200));
  test.broadcast(timedArrival(2, 100));
  expect(test.scope.pathFinderRef.current.getShortestPath).toHaveBeenCalledTimes(1);
  while (test.sleepers.length) await test.releaseStep();
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(3));
  expect(test.remote.get("walker")).toMatchObject({ col: 3, at: 200 });
});

it("confirms intermediate tiles without rewinding a newer offset", () => {
  const test = walkScope([remotePosition(0)], true);
  test.broadcast(timedArrival(3, 100));
  const point = { userId: "walker", sector: 1, col: 5, row: 0, x: 1, z: 0, at: 300 };
  test.footing(point);
  test.scope.isActiveRef.current = false;
  test.broadcast(timedArrival(4, 200));
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(4));
  test.broadcast(timedArrival(5, 250));
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(5));
  expect(test.remote.get("walker")).toEqual(point);
  test.broadcast({ ...remotePosition(0), sector: 2, movedAt: 275 });
  expect(test.remote.has("walker")).toBe(false);
  expect(test.scope.arrivalsRef.current.earlyFootings.get("walker")).toEqual(point);
});

it.each([50, 400])(
  "orders rooftop stops when a same-tile return beats the outbound move (stop at %i)",
  (at) => {
    const player = { ...remotePosition(1), status: "AWAKE" };
    const test = walkScope([player], true);
    const stop = {
      userId: "walker",
      sector: 1,
      col: 1,
      row: 0,
      x: 1.2,
      z: 0,
      at,
      jump: { y: 6 },
    };
    test.footing(stop);
    test.broadcast(player);
    expect(test.remote.get("walker")).toMatchObject(stop);
    test.broadcast({ ...player, movedAt: 300 });
    test.broadcast(timedArrival(2, 200));
    expect(test.scope.usersRef.current[0]).toMatchObject(player);
    if (at > 300) expect(test.remote.get("walker")).toMatchObject(stop);
    else expect(test.remote.has("walker")).toBe(false);
  },
);

it("keeps a returning player when the outbound departure arrives late", async () => {
  const test = walkScope([remotePosition(0)]);
  test.scope.isActiveRef.current = false;
  const pusher = new Pusher("app", "key", "secret", "");
  const sent = vi.spyOn(pusher, "trigger").mockResolvedValue(undefined);
  const player = {
    ...remotePosition(3),
    status: "AWAKE",
    level: 50,
    rank: "JONIN",
    experience: 100,
    location: null,
  } as const;
  await updateUserOnMap(pusher, 1, {
    ...player,
    sector: 2,
    movedAt: 100,
    arrival: { x: 1, z: 0 },
  });
  await updateUserOnMap(pusher, 1, { ...player, movedAt: 200 });
  test.broadcast(sent.mock.calls[1]![2]);
  test.broadcast(sent.mock.calls[0]![2]);
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(3));
});

it("orders timed departures while allowing untimed moves and status updates", () => {
  const test = walkScope([remotePosition(0)]);
  test.scope.isActiveRef.current = false;
  test.broadcast(timedArrival(3, 200));
  test.broadcast({ ...timedArrival(2, 100), sector: 2 });
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(3));
  test.broadcast({ ...remotePosition(4), status: "BATTLE" });
  test.broadcast(timedArrival(3, 150));
  expect(test.scope.usersRef.current[0]).toMatchObject({
    longitude: 4,
    status: "BATTLE",
  });
  expect(test.remote.has("walker")).toBe(false);
  test.broadcast({ ...timedArrival(5, 400), sector: 2 });
  test.broadcast(timedArrival(3, 300));
  expect(test.scope.usersRef.current).toEqual([]);
  expect(test.remote.has("walker")).toBe(false);
});

it("merges hidden broadcasts without paths or timers and animates after reactivation", async () => {
  const test = walkScope([remotePosition(0)], true);
  test.scope.isActiveRef.current = false;
  test.broadcast(remotePosition(10));
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(10));
  expect(test.scope.pathFinderRef.current.getShortestPath).not.toHaveBeenCalled();
  expect(test.scope.sleep).not.toHaveBeenCalled();
  expect(test.scope.publishMotionStep).not.toHaveBeenCalled();
  expect(test.scope.actorRevisionRef.current).toBe(1);
  expect(test.scope.utils.travel.getSectorData.invalidate).not.toHaveBeenCalled();

  test.scope.isActiveRef.current = true;
  test.broadcast(remotePosition(12));
  expect(test.scope.usersRef.current[0]?.longitude).toBe(11);
  expect(test.scope.pathFinderRef.current.getShortestPath).toHaveBeenCalledTimes(1);
  await test.releaseStep();
  expect(test.scope.usersRef.current[0]?.longitude).toBe(12);
  await test.releaseStep();
  expect(test.scope.sleep).toHaveBeenCalledTimes(2);
  expect(test.scope.sleep).toHaveBeenNthCalledWith(1, 100);
  expect(test.scope.publishMotionStep).toHaveBeenCalledTimes(2);
  expect(test.scope.remoteWalksRef.current.size).toBe(0);
  expect(test.scope.motionStepsRef.current.size).toBe(0);
});

it("keeps a remote arrival without a ground route when an older walk resumes", async () => {
  const identity = { username: "Masked", avatar: "mask", avatarLight: "mask-light" };
  const player = { ...remotePosition(0), ...identity };
  const test = walkScope([player], true);
  const oldWalk = test.updateUsersList(remotePosition(10));
  test.scope.pathFinderRef.current.getShortestPath.mockReturnValueOnce(undefined);
  test.broadcast({
    ...remotePosition(3),
    username: "Other",
    avatar: "other",
    avatarLight: "light",
  });
  expect(test.scope.usersRef.current[0]).toMatchObject({
    ...remotePosition(3),
    ...identity,
  });
  expect(test.scope.remoteWalksRef.current.size).toBe(0);
  expect(test.scope.motionStepsRef.current.size).toBe(0);
  await test.releaseStep();
  await oldWalk;
  expect(test.scope.usersRef.current[0]?.longitude).toBe(3);
  expect(test.scope.sleep).toHaveBeenCalledTimes(1);
});

it("settles a walk that becomes hidden after its pending step without scheduling more tiles", async () => {
  const test = walkScope([remotePosition(0)], true);
  const walk = test.updateUsersList(remotePosition(10));
  expect(test.scope.usersRef.current[0]?.longitude).toBe(1);
  test.scope.isActiveRef.current = false;
  await test.releaseStep();
  await walk;
  expect(test.scope.usersRef.current[0]).toMatchObject(remotePosition(10));
  expect(test.scope.sleep).toHaveBeenCalledTimes(1);
  expect(test.scope.publishMotionStep).toHaveBeenCalledTimes(1);
  expect(test.scope.remoteWalksRef.current.size).toBe(0);
  expect(test.scope.motionStepsRef.current.size).toBe(0);
  test.scope.isActiveRef.current = true;
  expect(test.scope.usersRef.current[0]?.longitude).toBe(10);
});

it("keeps a newer hidden destination when an older walk callback resumes", async () => {
  const test = walkScope([remotePosition(0)], true);
  const walk = test.updateUsersList(remotePosition(10));
  test.scope.isActiveRef.current = false;
  test.broadcast(remotePosition(20));
  expect(test.scope.usersRef.current[0]?.longitude).toBe(20);
  expect(test.scope.motionStepsRef.current.size).toBe(0);
  await test.releaseStep();
  await walk;
  expect(test.scope.usersRef.current[0]?.longitude).toBe(20);
  expect(test.scope.sleep).toHaveBeenCalledTimes(1);
  expect(test.scope.remoteWalksRef.current.size).toBe(0);
});

it("does not reuse cancelled walk ownership when a scene reactivates before an old callback", async () => {
  const test = walkScope([remotePosition(0)], true);
  const oldWalk = test.updateUsersList(remotePosition(10));
  test.scope.isActiveRef.current = false;
  test.broadcast(remotePosition(20));
  test.scope.isActiveRef.current = true;
  const replacement = test.updateUsersList(remotePosition(22));
  const replacementToken = test.scope.remoteWalksRef.current.get("walker");
  const replacementMotion = test.scope.motionStepsRef.current.get("walker");
  expect(test.scope.usersRef.current[0]?.longitude).toBe(21);
  await test.releaseStep();
  await oldWalk;
  expect(test.scope.usersRef.current[0]?.longitude).toBe(21);
  expect(test.scope.remoteWalksRef.current.get("walker")).toBe(replacementToken);
  expect(test.scope.motionStepsRef.current.get("walker")).toBe(replacementMotion);
  expect(test.scope.sleep).toHaveBeenCalledTimes(2);
  await test.releaseStep();
  await test.releaseStep();
  await replacement;
  expect(test.scope.usersRef.current[0]?.longitude).toBe(22);
  expect(test.scope.remoteWalksRef.current.size).toBe(0);
  expect(test.scope.motionStepsRef.current.size).toBe(0);
});

it.each(["stealth", "departure"])(
  "keeps the returning player's tile when a walk resumes after %s",
  async (kind) => {
    const test = walkScope([remotePosition(0)], true);
    const { scope } = test;
    test.broadcast(timedArrival(2, 100));
    expect(scope.usersRef.current[0]?.longitude).toBe(1);
    test.broadcast({
      ...timedArrival(2, 200),
      sector: kind === "departure" ? 2 : 1,
      stealthActive: kind === "stealth",
    });
    expect(scope.usersRef.current).toHaveLength(0);
    expect(scope.remoteWalksRef.current.has("walker")).toBe(false);
    expect(scope.motionStepsRef.current.has("walker")).toBe(false);
    expect(scope.arrivalsRef.current.lastMove.get("walker")?.at).toBe(200);
    // An authenticated roster can restore this player before the vault lands.
    scope.usersRef.current.push(remotePosition(0));
    await test.releaseStep();
    expect(scope.usersRef.current[0]?.longitude).toBe(0);
    expect(scope.sleep).toHaveBeenCalledTimes(1);
  },
);

it.each(["stealth", "departure"])(
  "removes a hidden %s broadcast without animating or refetching",
  (kind) => {
    const test = walkScope([remotePosition(0)], true);
    test.scope.isActiveRef.current = false;
    test.broadcast({
      ...remotePosition(10),
      sector: kind === "departure" ? 2 : 1,
      stealthActive: kind === "stealth",
    });
    test.heal(80);
    expect(test.scope.arrivalsRef.current.wanted.size).toBe(0);
    expect(test.scope.usersRef.current).toHaveLength(0);
    expect(test.scope.pathFinderRef.current.getShortestPath).not.toHaveBeenCalled();
    expect(test.scope.sleep).not.toHaveBeenCalled();
    expect(test.scope.utils.travel.getSectorData.invalidate).not.toHaveBeenCalled();
  },
);

it("offers a manual resource retry only for a failed active lookup with no usable sites", () => {
  const refetch = vi.fn();
  const fieldSitesHook = block(
    "const useFieldSites =",
    "export const useGathering =",
    readSource("hooks/useGathering.ts"),
  );
  const getRetry = (changes: object, exploring = true) =>
    runInScope(
      `${fieldSitesHook}
${block("const gathers =", "const { exchange,")}return retryResources;`,
      {
        props: { isActive: true },
        sector: 42,
        exploring,
        occupationReads: { departing: undefined },
        useFieldSiteUpdate: () => ({}),
        profile: { occupation: "GATHERING", sector: 42 },
        api: {
          gathering: {
            sources: {
              useQuery: () => ({
                refetch,
                isError: true,
                isFetching: false,
                ...changes,
              }),
            },
          },
        },
      },
    ) as (() => void) | undefined;

  expect(getRetry({}, false)).toBeUndefined();
  expect(getRetry({ isFetching: true })).toBeUndefined();
  expect(getRetry({ data: [], isError: false })).toBeUndefined();
  expect(getRetry({ data: [{ questId: "ore" }] })).toBeUndefined();
  const retry = getRetry({});
  expect(refetch).not.toHaveBeenCalled();
  retry?.();
  expect(refetch).toHaveBeenCalledTimes(1);
});
