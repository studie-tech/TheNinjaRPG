import { expect, it, vi } from "bun:test";
import { renderHook } from "@testing-library/react";
import { useEffect, useMemo } from "react";
import type { VillageStructure } from "@/drizzle/schema";
import { useSectorRoute } from "@/hooks/useSectorRoute";
import { createBuildingSelection } from "@/layout/TravelBuildingActions";
import { oddQHexDistance } from "@/libs/hexgrid";
import { sectorMapEdgeOffset } from "@/libs/sector-map/crossing";
import { canAccessStructure } from "@/utils/village";
import { deferred } from "../setup/deferred";
import { readSource, runInScope, sliceCall } from "../setup/sourceSlice";

// Exercise the scene's movement controller without WebGL, as in sector-movement-feedback.test.ts.
const source = readSource("layout/Sector.tsx");
const block = (startMarker: string, endMarker: string) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error(`Missing movement code: ${startMarker}`);
  return source.slice(start, end);
};
type Destination = { sector: number; x: number; y: number };
type Position = {
  sector: number;
  longitude: number;
  latitude: number;
  location: string;
};
type Handler = (...args: unknown[]) => Promise<void>;

const setup = (follow?: { x: number; y: number }) => {
  const requested: Destination = { sector: 1, x: 25, y: 5 };
  const scope = {
    oddQHexDistance,
    travelSnapshot: { current: { follow } },
    travel: { scene: { current: null } },
    userData: { userId: "self" },
    userRef: { current: { status: "AWAKE", location: "" } },
    mountedRef: { current: true },
    isActiveRef: { current: true },
    buildingEntryRef: {
      current: null as { service: VillageStructure; sector: number } | null,
    },
    setOpeningServiceId: vi.fn(),
    setWalkingToBuilding: vi.fn(),
    router: { push: vi.fn() },
    props: { onBuildingEntry: vi.fn() },
    movePendingRef: { current: true },
    movePathRef: { current: undefined },
    moveSupersededRef: { current: false },
    moveTargetRef: { current: requested as Destination | null },
    walkAnimatingRef: { current: false },
    routeTargetRef: { current: requested as Destination | null },
    crossingSectorRef: { current: null as number | null },
    occupationReads: { pause: vi.fn(), resume: vi.fn() },
    pendingCrossRef: { current: null as string | null },
    pendingWorldTargetRef: { current: null as Destination | null },
    sector: 1,
    sectorRef: { current: 1 },
    originRef: { current: { col: 25, row: 5 } },
    animatedPositionRef: { current: { x: 25, y: 5 } },
    stream: {
      read: () => [
        { sector: 1, dx: 0, dy: 0, map: {} },
        { sector: 2, dx: 1, dy: 0, map: {} },
        { sector: 3, dx: 1, dy: 1, map: {} },
      ],
    },
    gridRef: {
      current: {
        getHex: ({ col, row }: { col: number; row: number }) => ({ col, row }),
      },
    },
    pathFinderRef: { current: { getShortestPath: vi.fn(() => []) } },
    windowNavRef: { current: null as object | null },
    sectorMap: {},
    canAttemptAwakeAction: () => true,
    isOnSectorMapEdge: () => true,
    snapMovementPosition: vi.fn((data: Position) => {
      scope.sectorRef.current = data.sector;
      scope.originRef.current = { col: data.longitude, row: data.latitude };
    }),
    setTarget: vi.fn(),
    setPosition: vi.fn(),
    commitMovePosition: vi.fn(async () => {}),
    updateUsersList: vi.fn(),
    publishSurroundings: vi.fn(),
    runQuestTriggers: vi.fn(),
    routeTowardWorldTarget: vi.fn(),
    enterSector: (sector: number) => {
      scope.sectorRef.current = sector;
    },
    reAnchorToSector: vi.fn(() => true),
    animateWalk: vi.fn(async () => {}),
    animateWindowPath: vi.fn(async () => {}),
    sectorMapEdgeOffset,
    buildCrossingPayload: vi.fn(),
    moveStepAsync: vi.fn(async () => ({ success: true })),
    handleCrossing: vi.fn(async () => {}),
    showMutationToast: vi.fn(),
    showActionReadinessToast: vi.fn(),
    updateUser: vi.fn(),
    refreshMovementPosition: vi.fn(),
    continueMovement: vi.fn(),
    completeTutorialAction: vi.fn(),
    setMetGuide: vi.fn(),
    healTargetUser: null,
    buildStepPayload: vi.fn((from, dest, sector) => ({ from, dest, sector })),
    move: vi.fn(),
    moveAcrossBorder: vi.fn(),
  };
  scope.setTarget.mockImplementation(
    runInScope(
      `${block("  const setTarget =", "  const pendingNpcInteractRef =")}\nreturn setTarget;`,
      scope,
    ),
  );
  const reconcileCrossing = runInScope(
    `${block("  const reconcileCrossing = async (", "  const [isMoving, setMoving]")}\nreturn reconcileCrossing;`,
    scope,
  ) as Handler;
  const applyCrossing = runInScope(
    `${block("  const applyCrossing = async (", "\n\n  /**\n   * Resolve a border crossing")}\nreturn applyCrossing;`,
    scope,
  ) as Handler;
  const runJourneySegment = runInScope(
    `${block("  const beginCrossing =", "\n\n  /**")}\n${block("  const runJourneySegment = async (", "\n\n  // Crossing steps")}\nreturn runJourneySegment;`,
    scope,
  ) as Handler;
  const handleCrossing = runInScope(
    `${block("  const handleCrossing = async (", "\n\n  /**\n   * Record a committed move")}\nreturn handleCrossing;`,
    { ...scope, reconcileCrossing, applyCrossing },
  ) as Handler;
  const continueMovement = runInScope(
    `${block("  function continueMovement()", "\n  // Parent commands")}\nreturn continueMovement;`,
    scope,
  ) as () => void;
  const enterBuilding = runInScope(
    `${block("  const enterBuilding = (", "\n\n  /** Step one tile")}\nreturn enterBuilding;`,
    scope,
  ) as (service: VillageStructure) => void;
  const setMoving = vi.fn();
  const setArrivalNpc = vi.fn();
  const { publishMovementStatus, offerNpcArrival } = runInScope(
    `${block("  const publishMovementStatus =", "  const executeMove =")}\nreturn { publishMovementStatus, offerNpcArrival };`,
    {
      movePendingRef: scope.movePendingRef,
      movementUiPending: { current: false },
      arrivalNpc: null,
      npcDialog: null,
      trials: null,
      setMoving,
      setArrivalNpc,
    },
  );
  const controller = runInScope(
    `${block("  const executeMove = useSceneMutation({", "\n\n  const move =")}\nreturn executeMove;`,
    {
      ...scope,
      useSceneMutation: (options: unknown) => options,
      getMutationKey: () => [],
      api: { travel: { moveInSector: {} } },
      prepareSectorUpdate: () => ({}),
      prepareFieldUpdate: () => undefined,
      prepareUserUpdate: () => 1,
      publishMovementStatus,
      autoAttackRef: { current: vi.fn() },
      updateSector: vi.fn(),
      utils: { profile: { getUser: { invalidate: vi.fn() } } },
      runJourneySegment,
      reconcileCrossing,
      applyCrossing,
      enterBuilding,
    },
  ) as {
    onMutate: (input: object) => {
      walk: Promise<void>;
      entryCommitted: boolean;
      target: Destination | null;
    };
    onSuccess: (...args: unknown[]) => Promise<void>;
    onError: (...args: unknown[]) => Promise<void>;
    onSettled: (...args: unknown[]) => Promise<void>;
  };
  return {
    scope,
    setMoving,
    setArrivalNpc,
    offerNpcArrival,
    requested,
    reconcileCrossing,
    applyCrossing,
    runJourneySegment,
    handleCrossing,
    continueMovement,
    enterBuilding,
    controller,
  };
};

it("schedules the ambush only on a confirmed arrival beside the guide", async () => {
  const { controller, scope } = setup({ x: 10, y: 5 });
  const data = { sector: 1, longitude: 10, latitude: 6 };
  await controller.onSettled({ success: false });
  await controller.onSettled({ success: true, data: { ...data, sector: 2 } });
  await controller.onSettled({ success: true, data: { ...data, latitude: 7 } });
  expect(scope.completeTutorialAction).not.toHaveBeenCalled();
  expect(scope.setMetGuide).toHaveBeenLastCalledWith(undefined);
  await controller.onSettled({ success: true, data });
  expect(scope.setMetGuide).toHaveBeenLastCalledWith({ x: 10, y: 5 });
  expect(scope.completeTutorialAction).not.toHaveBeenCalled();
});

it("keeps a late NPC prompt pending until movement settles and allows another visit", async () => {
  const { controller, setMoving, setArrivalNpc, offerNpcArrival } = setup();
  const npc = { userId: "giver" };
  const input = { sector: 1, longitude: 25, latitude: 5 };
  for (const error of [new Error("Move failed"), null]) {
    const context = controller.onMutate(input);
    // Walking without a visible prompt should not publish movement frames.
    expect(setMoving).not.toHaveBeenCalled();
    offerNpcArrival(npc);
    expect(setArrivalNpc).toHaveBeenLastCalledWith(npc);
    expect(setMoving).toHaveBeenLastCalledWith(true);
    if (error) await controller.onError(error, input, context);
    await controller.onSettled(undefined, error, input, context);
    expect(setMoving).toHaveBeenLastCalledWith(false);
    setMoving.mockClear();
    offerNpcArrival(npc);
    expect(setMoving).not.toHaveBeenCalled();
  }
});

it("replaces a queued crossing when a local action selects a new destination", () => {
  const { scope, continueMovement } = setup();
  const route = runInScope(
    `${block("  const routeTowardWorldTarget =", "  const { mutate: rob")}\nreturn routeTowardWorldTarget;`,
    {
      ...scope,
      sectorMapEdgeCell: () => 5,
      findNearestWalkableEdgeTile: () => ({ x: 25, y: 5 }),
    },
  );
  const destination = { sector: 2, x: 3, y: 7 };
  route(destination, scope.originRef.current, scope.sectorMap, 1, 0);
  expect(scope.pendingCrossRef.current).toBe("east");
  expect(scope.pendingWorldTargetRef.current).toBe(destination);
  scope.setTarget({ x: 7, y: 6 });
  expect(scope.pendingCrossRef.current).toBeNull();
  expect(scope.pendingWorldTargetRef.current).toBeNull();
  scope.movePendingRef.current = false;
  scope.originRef.current = { col: 7, row: 6 };
  continueMovement();
  expect(scope.moveAcrossBorder).not.toHaveBeenCalled();
});

const bank = {
  id: "bank",
  name: "Bank",
  route: "/bank",
  longitude: 20,
  latitude: 6,
} as VillageStructure;

it("ignores an entrance from the previous sector while the profile catches up", () => {
  const { scope, enterBuilding } = setup();
  scope.sectorRef.current = 2;
  enterBuilding(bank);
  expect(scope.setTarget).not.toHaveBeenCalled();
  expect(scope.buildingEntryRef.current).toBeNull();
});

it.each([
  ["ENEMY", 1, false],
  ["NEUTRAL", 1, false],
  ["ALLY", 0, false],
  ["ALLY", 1, true],
] as const)(
  "checks steering entry for %s with ally access %i",
  (status, allyAccess, allowed) => {
    const { scope } = setup();
    const enterBuilding = vi.fn();
    const service = { ...bank, hasPage: 1, allyAccess };
    const shrine = { ...service, id: "shrine", route: "/shrine", longitude: 5 };
    const villageStructures = [service];
    const sectorVillage = {
      sector: 1,
      id: "host",
      structures: villageStructures,
      relationshipA: [{ villageIdA: "guest", villageIdB: "host", status }],
      relationshipB: [],
    };
    const { result } = renderHook(
      () =>
        runInScope(
          `${block("  const { sectorVillage } = useSectorVillage(", "  const travelCallbacks =")}
return onDoor;`,
          {
            ...scope,
            profile: { sector: 1, villageId: "guest", village: { sector: 2 } },
            enterBuilding,
            isMapHeldByScene: false,
            door: undefined,
            useSectorVillage: () => ({ sectorVillage }),
            villageStructures,
            structures: [...villageStructures, shrine],
            useMemo,
            canAccessStructure,
            buildingSelection: createBuildingSelection(),
          },
        ) as (id: string) => boolean,
    );
    expect(result.current(service.id)).toBe(allowed);
    expect(enterBuilding).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(result.current(shrine.id)).toBeTrue();
    expect(enterBuilding).toHaveBeenLastCalledWith(shrine);
  },
);

it("walks through the marked entrance during a lesson, including a shared door", () => {
  const { scope } = setup();
  const door = { ...bank, id: "academy", route: "/academy", hasPage: 1 };
  const shop = { ...bank, id: "shop", longitude: 5 };
  const enterBuilding = vi.fn();
  const steer = (speaker?: string) =>
    runInScope(
      `${block("  const isMapHeldByScene:", "  const canvas =")}
${block("  const isGuidedDoor =", "  const travelCallbacks =")}
return onDoor;`,
      {
        ...scope,
        door,
        entrances: [bank, door, shop],
        enterBuilding,
        cameraFocus: { kind: "tile" },
        npcDialog: speaker ? { speaker } : null,
        openSectorZoomedIn: false,
        encounter: null,
        isMissionDialogue: () => false,
      },
    ) as (id: string) => boolean;
  expect(steer("Lemu")(door.id)).toBeFalse();
  const walk = steer();
  expect(walk(shop.id)).toBeFalse();
  expect(walk(bank.id)).toBeTrue();
  expect(enterBuilding).toHaveBeenCalledTimes(1);
  expect(enterBuilding).toHaveBeenCalledWith(door);
});

it("queues entry behind an existing move and keeps the route closed until confirmation", () => {
  const test = setup();
  test.enterBuilding(bank);
  expect(test.scope.setTarget).toHaveBeenCalledWith({ x: 20, y: 6 });
  expect(test.scope.buildingEntryRef.current?.service).toBe(bank);
  expect(test.scope.router.push).not.toHaveBeenCalled();
  expect(test.scope.setOpeningServiceId).toHaveBeenCalledWith("bank");
  expect(test.scope.props.onBuildingEntry).toHaveBeenCalledTimes(1);
  test.enterBuilding({ ...bank, id: "shop", route: "/itemshop" });
  expect(test.scope.setTarget).toHaveBeenCalledTimes(1);
});

it("opens a confirmed building before its animation finishes and commits arrival only once", async () => {
  const test = setup();
  let finishWalk = () => {};
  const walk = new Promise<void>((resolve) => {
    finishWalk = resolve;
  });
  test.scope.animateWalk.mockImplementation(() => walk);
  test.enterBuilding(bank);
  const input = { sector: 1, longitude: bank.longitude, latitude: bank.latitude };
  const context = test.controller.onMutate(input);
  const data = { ...input, location: "Village" };
  const completion = test.controller.onSuccess({ success: true, data }, input, context);
  for (let index = 0; index < 5; index++) await Promise.resolve();
  expect(test.scope.router.push).toHaveBeenCalledWith("/bank");
  expect(test.scope.setWalkingToBuilding).toHaveBeenCalledWith(true);
  expect(context.entryCommitted).toBe(true);
  expect(test.scope.commitMovePosition).toHaveBeenCalledTimes(1);
  expect(test.scope.runQuestTriggers).toHaveBeenCalledTimes(1);
  test.scope.isActiveRef.current = false;
  finishWalk();
  await completion;
  expect(test.scope.commitMovePosition).toHaveBeenCalledTimes(1);
  expect(test.scope.runQuestTriggers).toHaveBeenCalledTimes(1);
});

it.each(["cancelled", "unmounted", "rejected"])(
  "does not open a building after entry is %s",
  async (reason) => {
    const test = setup();
    test.enterBuilding(bank);
    const input = { sector: 1, longitude: bank.longitude, latitude: bank.latitude };
    const context = test.controller.onMutate(input);
    if (reason === "cancelled") test.scope.buildingEntryRef.current = null;
    if (reason === "unmounted") test.scope.mountedRef.current = false;
    await test.controller.onSuccess(
      { success: reason !== "rejected", data: { ...input, location: "Village" } },
      input,
      context,
    );
    expect(test.scope.router.push).not.toHaveBeenCalled();
  },
);

it("opens immediately without another move when already standing at the building", () => {
  const test = setup();
  test.scope.movePendingRef.current = false;
  test.scope.originRef.current = { col: bank.longitude, row: bank.latitude };
  test.enterBuilding(bank);
  expect(test.scope.router.push).toHaveBeenCalledWith("/bank");
  expect(test.scope.move).not.toHaveBeenCalled();
});

it("enters after a walk that was already accepted when the player clicked Enter", async () => {
  const test = setup();
  let finishWalk = () => {};
  const walk = new Promise<void>((resolve) => {
    finishWalk = resolve;
  });
  test.scope.animateWalk.mockImplementation(() => walk);
  const input = { sector: 1, longitude: bank.longitude, latitude: bank.latitude };
  const context = test.controller.onMutate(input);
  const result = { success: true, data: { ...input, location: "Village" } };
  const completion = test.controller.onSuccess(result, input, context);
  await Promise.resolve();
  test.enterBuilding(bank);
  finishWalk();
  await completion;
  await test.controller.onSettled(result, null, input, context);
  expect(test.scope.router.push).toHaveBeenCalledTimes(1);
  expect(test.scope.router.push).toHaveBeenCalledWith("/bank");
  expect(test.scope.buildingEntryRef.current).toBeNull();
  expect(test.scope.completeTutorialAction).toHaveBeenCalledWith("sectorWalk");
});

const landed = { sector: 2, longitude: 3, latitude: 5, location: "Field" };

it("preserves the latest of several clicks while a crossing response is pending", async () => {
  const test = setup();
  test.scope.routeTargetRef.current = { sector: 2, x: 6, y: 6 };
  const latest = { sector: 1, x: 20, y: 7 };
  test.scope.routeTargetRef.current = latest;
  await test.reconcileCrossing({ success: true, data: landed }, {}, test.requested);
  expect(test.scope.routeTargetRef.current).toBe(latest);
  expect(test.scope.snapMovementPosition).toHaveBeenCalledWith(landed);
  expect(test.scope.commitMovePosition).toHaveBeenCalled();
  expect(test.scope.runQuestTriggers).toHaveBeenCalledWith(landed, true);
});

it("clears a completed crossing when there is no later destination", async () => {
  const test = setup();
  await test.reconcileCrossing({ success: true, data: landed }, {}, test.requested);
  expect(test.scope.routeTargetRef.current).toBeNull();
});

it("anchors a confirmed steering stride without replaying the mapped entry walk", async () => {
  const test = setup();
  const isLanding = vi.fn(() => true);
  Object.assign(test.scope.travel.scene, {
    current: { walker: { isLanding }, recenter: vi.fn() },
  });
  await test.applyCrossing({ ...landed, entryLatitude: 4 }, {}, test.requested);
  expect(isLanding).toHaveBeenCalledWith({ sector: 2, col: 3, row: 5 });
  expect(test.scope.reAnchorToSector).toHaveBeenCalledWith(2, 3, 5);
  expect(test.scope.animateWalk).not.toHaveBeenCalled();
  expect(test.scope.runQuestTriggers).toHaveBeenCalledWith(
    expect.objectContaining(landed),
    true,
  );
});

it("rebinds an already loaded neighbour once when an awake profile changes sector", () => {
  const { scope } = setup();
  const onReady = vi.fn(scope.continueMovement);
  const effect = sliceCall(
    source,
    /useEffect\(\(\)\s*=>\s*\{\s*if \(!props\.isActive \|\| !travel\.isReady/,
  );
  const { rerender, unmount } = renderHook(
    (sector: number) =>
      runInScope(effect, {
        ...scope,
        sector,
        useEffect,
        profile: scope.userRef.current,
        props: { isActive: true },
        travel: { isReady: true },
        onDocumentKeyDown: vi.fn(),
        travelCallbacks: { current: { onReady } },
      }),
    { initialProps: 1 },
  );
  onReady.mockClear();
  scope.continueMovement.mockClear();
  rerender(2);
  expect(onReady).toHaveBeenCalledTimes(1);
  expect(scope.continueMovement).toHaveBeenCalledTimes(1);
  unmount();
});

it.each([0, 3])(
  "resumes at the committed landing column %i when the destination grid arrives late",
  async (longitude) => {
    const test = setup();
    const { scope } = test;
    scope.reAnchorToSector.mockReturnValue(false);
    scope.continueMovement.mockImplementation(test.continueMovement);
    await test.applyCrossing(
      { ...landed, longitude, entryLongitude: 0 },
      {},
      test.requested,
    );
    await test.controller.onSettled();
    const grid = scope.gridRef.current;
    Object.assign(scope.travel.scene, {
      current: { sectors: new Map([[2, { grid }]]), recenter: vi.fn() },
    });
    Object.assign(scope.pathFinderRef.current, { grid });
    const onReady = runInScope(
      `${block("  travelCallbacks.current = {", "\n  const travelWindow =")}\nreturn travelCallbacks.current.onReady;`,
      {
        ...scope,
        travelCallbacks: {},
        onMovementSound: vi.fn(),
        characterActionSnapshot: vi.fn(),
        takeStep: vi.fn(),
        onDoor: vi.fn(),
        onTravelTap: vi.fn(),
      },
    ) as () => void;
    onReady();
    expect(scope.move).not.toHaveBeenCalled();
    expect(scope.originRef.current).toEqual({ col: longitude, row: 5 });
    scope.setTarget({ x: 8, y: 9 });
    expect(scope.move).toHaveBeenCalledWith({
      from: { x: longitude, y: 5 },
      dest: { x: 8, y: 9 },
      sector: 2,
    });
  },
);

it.each(["original", "replacement"])(
  "keeps the %s destination when a poll sees a crossing before the walk ends",
  async (selection) => {
    const { scope, requested, runJourneySegment, handleCrossing } = setup();
    const { result, rerender, unmount } = renderHook(useSectorRoute, {
      initialProps: 1,
    });
    Object.assign(scope, result.current);
    const destination = { sector: 3, x: 4, y: 8 };
    scope.routeTargetRef.current = requested;
    scope.pendingCrossRef.current = "east";
    scope.pendingWorldTargetRef.current = destination;
    const walk = deferred<void>();
    scope.moveStepAsync.mockImplementation(async () => ({
      success: true,
      data: landed,
    }));
    scope.handleCrossing.mockImplementation(handleCrossing);
    const journey = runJourneySegment(
      { ...landed, sector: 1, longitude: 25 },
      walk.promise,
      {},
      requested,
    );
    expect(scope.occupationReads.pause.mock.invocationCallOrder[0]).toBeLessThan(
      scope.moveStepAsync.mock.invocationCallOrder[0] ?? 0,
    );
    expect(scope.moveStepAsync).toHaveBeenCalledTimes(1);
    if (selection === "replacement") scope.setTarget({ x: 8, y: 7 });
    rerender(2);
    expect(scope.sectorRef.current).toBe(1);
    walk.resolve();
    await journey;
    expect(scope.sectorRef.current).toBe(2);
    if (selection === "replacement") {
      expect(scope.routeTargetRef.current).toEqual({ sector: 1, x: 8, y: 7 });
      expect(scope.routeTowardWorldTarget).not.toHaveBeenCalled();
    } else
      expect(scope.routeTowardWorldTarget).toHaveBeenCalledWith(
        destination,
        { col: landed.longitude, row: landed.latitude },
        {},
        0,
        1,
      );
    unmount();
  },
);

it("preserves a queued route through a server-driven crossing", async () => {
  const test = setup();
  const latest = { sector: 1, x: 20, y: 7 };
  test.scope.routeTargetRef.current = latest;
  test.scope.pendingWorldTargetRef.current = { sector: 3, x: 4, y: 8 };
  test.scope.pendingCrossRef.current = "north";
  await test.applyCrossing(landed, {}, test.requested);
  expect(test.scope.routeTargetRef.current).toBe(latest);
  expect(test.scope.pendingCrossRef.current).toBe("north");
  expect(test.scope.routeTowardWorldTarget).not.toHaveBeenCalled();
});

it.each(["before animation", "during animation"])(
  "preserves a click %s of an optimistic border crossing",
  async (timing) => {
    const test = setup();
    let finishWalk = () => {};
    const walk = new Promise<void>((resolve) => {
      finishWalk = resolve;
    });
    test.scope.animateWindowPath.mockImplementation(() => walk);
    test.scope.windowNavRef.current = {
      offsetOf: () => ({ dx: 0, dy: 0 }),
      toUnified: () => ({}),
      pathFinder: { getShortestPath: () => [{}, {}] },
    };
    const latest = { sector: 1, x: 20, y: 7 };
    if (timing === "before animation") test.scope.routeTargetRef.current = latest;
    const crossing = test.handleCrossing(
      Promise.resolve({ success: true, data: landed }),
      { sector: 2, x: 3, y: 5 },
      { x: 25, y: 5 },
      "Field",
      {},
      test.requested,
    );
    if (timing === "during animation") test.scope.routeTargetRef.current = latest;
    finishWalk();
    await crossing;
    expect(test.scope.routeTargetRef.current).toBe(latest);
  },
);

it("does not pre-fire a newly selected border route from the previous move's tile", async () => {
  const test = setup();
  test.scope.routeTargetRef.current = { sector: 1, x: 25, y: 9 };
  test.scope.pendingCrossRef.current = "east";
  test.scope.pendingWorldTargetRef.current = { sector: 2, x: 3, y: 9 };
  await test.runJourneySegment(
    { ...landed, sector: 1, longitude: 25 },
    Promise.resolve(),
    {},
    test.requested,
  );
  expect(test.scope.moveStepAsync).not.toHaveBeenCalled();
  expect(test.scope.pendingCrossRef.current).toBe("east");
});

it("waits for the active move and then routes a queued tile in its selected sector", () => {
  const test = setup();
  const latest = { sector: 2, x: 6, y: 8 };
  test.scope.routeTargetRef.current = latest;
  test.continueMovement();
  expect(test.scope.move).not.toHaveBeenCalled();
  expect(test.scope.routeTowardWorldTarget).not.toHaveBeenCalled();
  test.scope.movePendingRef.current = false;
  test.continueMovement();
  expect(test.scope.move).not.toHaveBeenCalled();
  expect(test.scope.routeTowardWorldTarget).toHaveBeenCalledWith(
    latest,
    { col: 25, row: 5 },
    {},
    1,
    0,
  );
});

it("pauses queued movement while the retained sector is hidden", () => {
  const test = setup();
  test.scope.routeTargetRef.current = { sector: 1, x: 4, y: 8 };
  test.scope.movePendingRef.current = false;
  test.scope.isActiveRef.current = false;
  test.continueMovement();
  expect(test.scope.move).not.toHaveBeenCalled();
  expect(test.scope.routeTowardWorldTarget).not.toHaveBeenCalled();
  test.scope.isActiveRef.current = true;
  test.continueMovement();
  expect(test.scope.move).toHaveBeenCalledTimes(1);
});

it("leaves an admitted globe destination in control when a local walk wakes", async () => {
  const { scope, requested, runJourneySegment } = setup();
  const { result, rerender, unmount } = renderHook(
    (sector) => useSectorRoute(sector, sector === 2),
    { initialProps: 1 },
  );
  Object.assign(scope, result.current);
  const walk = deferred<void>();
  const journey = runJourneySegment(
    { ...landed, sector: 1 },
    walk.promise,
    {},
    requested,
  );
  scope.isActiveRef.current = false;
  const onChange = runInScope(
    block("  const userRef = useUserDataRef(", "  const positionChangedRef =") +
      "\nreturn userRef;",
    {
      ...scope,
      useUserDataRef: (cb: unknown) => cb,
      positionChangedRef: { current: vi.fn() },
    },
  ) as (user: object, previous: object) => void;
  onChange({ status: "TRAVEL", sector: 1 }, { status: "AWAKE", sector: 1 });
  expect(scope.moveSupersededRef.current).toBe(false);
  onChange({ status: "TRAVEL", sector: 2 }, { status: "TRAVEL", sector: 1 });
  rerender(2);
  walk.resolve();
  await journey;
  expect(scope.sectorRef.current).toBe(2);
  expect(scope.snapMovementPosition).not.toHaveBeenCalled();
  expect(scope.commitMovePosition).not.toHaveBeenCalled();
  expect(scope.runQuestTriggers).not.toHaveBeenCalled();
  unmount();
});

it("reconciles an in-flight move without starting a hidden border crossing", async () => {
  const test = setup();
  test.scope.isActiveRef.current = false;
  test.scope.pendingCrossRef.current = "east";
  await test.runJourneySegment(landed, Promise.resolve(), {}, test.requested);
  expect(test.scope.moveStepAsync).not.toHaveBeenCalled();
  expect(test.scope.snapMovementPosition).toHaveBeenCalledWith(landed);
  expect(test.scope.commitMovePosition).toHaveBeenCalled();
});

it("uses the final world tile when a queued border leg belongs to the previous sector", () => {
  const test = setup();
  test.scope.sectorRef.current = 2;
  test.scope.originRef.current = { col: 3, row: 5 };
  test.scope.pendingWorldTargetRef.current = { sector: 3, x: 4, y: 8 };
  test.scope.movePendingRef.current = false;
  test.continueMovement();
  expect(test.scope.routeTowardWorldTarget).toHaveBeenCalledWith(
    test.scope.pendingWorldTargetRef.current,
    { col: 3, row: 5 },
    {},
    0,
    1,
  );
  expect(test.scope.move).not.toHaveBeenCalled();
});

it("sends the latest same-sector click after the pending request and walk finish", async () => {
  const test = setup();
  let finishWalk = () => {};
  const walk = new Promise<void>((resolve) => {
    finishWalk = resolve;
  });
  test.scope.animateWalk.mockImplementation(() => walk);
  test.scope.continueMovement.mockImplementation(test.continueMovement);
  const scope = {
    ...test.scope,
    useSceneMutation: (options: unknown) => options,
    getMutationKey: () => [],
    api: { travel: { moveInSector: {} } },
    prepareSectorUpdate: () => ({}),
    prepareFieldUpdate: () => undefined,
    prepareUserUpdate: () => 1,
    publishMovementStatus: vi.fn(),
    autoAttackRef: { current: vi.fn() },
    updateSector: vi.fn(),
    runJourneySegment: test.runJourneySegment,
    reconcileCrossing: test.reconcileCrossing,
    applyCrossing: test.applyCrossing,
  };
  const controller = runInScope(
    `${block("  const executeMove = useSceneMutation({", "\n\n  const move =")}\nreturn executeMove;`,
    scope,
  ) as {
    onMutate: (input: object) => { walk: Promise<void>; target: Destination | null };
    onSuccess: (result: object, input: object, context: object) => Promise<void>;
    onSettled: () => Promise<void>;
  };
  const input = { sector: 1, longitude: 25, latitude: 5 };
  const context = controller.onMutate(input);
  expect(context.target).toBe(test.requested);
  const completion = controller.onSuccess(
    { success: true, data: { ...landed, ...input } },
    input,
    context,
  );
  test.scope.routeTargetRef.current = { sector: 1, x: 20, y: 6 };
  test.scope.routeTargetRef.current = { sector: 1, x: 19, y: 8 };
  test.continueMovement();
  expect(test.scope.move).not.toHaveBeenCalled();
  finishWalk();
  await completion;
  expect(test.scope.move).not.toHaveBeenCalled();
  await controller.onSettled();
  expect(test.scope.move).toHaveBeenCalledWith({
    from: { x: 25, y: 5 },
    dest: { x: 19, y: 8 },
    sector: 1,
  });
  expect(test.scope.move).toHaveBeenCalledTimes(1);
  expect(test.scope.runQuestTriggers).toHaveBeenCalledWith({ ...landed, ...input });
});

it("reserves a border move and its destination before asynchronous mutation guards run", () => {
  const test = setup();
  test.scope.movePendingRef.current = false;
  test.scope.moveTargetRef.current = null;
  const executeMove = vi.fn(async () => {});
  const move = runInScope(
    `${block("  const move = (input:", "\n\n  /** Step one tile")}\nreturn move;`,
    { ...test.scope, executeMove },
  ) as (input: object) => void;
  move({ longitude: 26, latitude: 5 });
  expect(test.scope.movePendingRef.current).toBe(true);
  expect<Destination | null>(test.scope.moveTargetRef.current).toBe(test.requested);
  test.scope.routeTargetRef.current = { sector: 1, x: 20, y: 7 };
  expect<Destination | null>(test.scope.moveTargetRef.current).toBe(test.requested);
});

it.each(["before refresh", "during refresh"])(
  "keeps a newer destination selected %s when a move fails",
  async (timing) => {
    const test = setup();
    const refreshed = deferred<void>();
    const latest = { sector: 2, x: 8, y: 9 };
    const refreshMovementPosition = runInScope(
      `${block("  const refreshMovementPosition = async (", "\n\n  /** Commit the server result")}\nreturn refreshMovementPosition;`,
      {
        ...test.scope,
        utils: {
          profile: {
            getUser: {
              invalidate: () => refreshed.promise,
              getData: () => ({ userData: landed }),
            },
          },
        },
      },
    ) as (target: Destination) => Promise<void>;
    if (timing === "before refresh") {
      test.scope.routeTargetRef.current = latest;
      test.scope.pendingWorldTargetRef.current = latest;
      test.scope.pendingCrossRef.current = "east";
    }
    const recovery = refreshMovementPosition(test.requested);
    if (timing === "during refresh") {
      test.scope.routeTargetRef.current = latest;
      test.scope.pendingWorldTargetRef.current = latest;
      test.scope.pendingCrossRef.current = "east";
    }
    refreshed.resolve();
    await recovery;
    expect(test.scope.routeTargetRef.current).toBe(latest);
    expect(test.scope.pendingWorldTargetRef.current).toBe(latest);
    expect(test.scope.pendingCrossRef.current).toBe("east");
    expect(test.scope.snapMovementPosition).toHaveBeenCalledWith(landed);
    test.scope.movePendingRef.current = false;
    test.continueMovement();
    expect(test.scope.move).toHaveBeenCalledWith({
      from: { x: 3, y: 5 },
      dest: { x: 8, y: 9 },
      sector: 2,
    });
  },
);

it("clears a failed destination without retrying it automatically", async () => {
  const test = setup();
  const refreshMovementPosition = runInScope(
    `${block("  const refreshMovementPosition = async (", "\n\n  /** Commit the server result")}\nreturn refreshMovementPosition;`,
    {
      ...test.scope,
      utils: {
        profile: {
          getUser: {
            invalidate: async () => {},
            getData: () => ({ userData: landed }),
          },
        },
      },
    },
  ) as (target: Destination) => Promise<void>;
  test.scope.pendingWorldTargetRef.current = test.requested;
  test.scope.pendingCrossRef.current = "east";
  await refreshMovementPosition(test.requested);
  expect(test.scope.routeTargetRef.current).toBeNull();
  expect(test.scope.pendingWorldTargetRef.current).toBeNull();
  expect(test.scope.pendingCrossRef.current).toBeNull();
  test.scope.movePendingRef.current = false;
  test.continueMovement();
  expect(test.scope.move).not.toHaveBeenCalled();
});

it.each(["none", "before animation", "during animation", "during refresh"])(
  "recovers a failed optimistic crossing with a later selection %s",
  async (timing) => {
    const test = setup();
    const walk = deferred<void>();
    const refreshed = deferred<void>();
    const crossingResponse = deferred<object>();
    const latest = { sector: 2, x: 8, y: 9 };
    const serverPosition = { sector: 1, longitude: 25, latitude: 5, location: "Field" };
    const refreshMovementPosition = runInScope(
      `${block("  const refreshMovementPosition = async (", "\n\n  /** Commit the server result")}\nreturn refreshMovementPosition;`,
      {
        ...test.scope,
        utils: {
          profile: {
            getUser: {
              invalidate: () => refreshed.promise,
              getData: () => ({ userData: serverPosition }),
            },
          },
        },
      },
    ) as (target: Destination) => Promise<void>;
    test.scope.refreshMovementPosition.mockImplementation(refreshMovementPosition);
    test.scope.continueMovement.mockImplementation(test.continueMovement);
    test.scope.animateWindowPath.mockImplementation(() => walk.promise);
    test.scope.windowNavRef.current = {
      offsetOf: () => ({ dx: 0, dy: 0 }),
      toUnified: () => ({}),
      pathFinder: { getShortestPath: () => [{}, {}] },
    };
    test.scope.pendingWorldTargetRef.current = { sector: 2, x: 3, y: 5 };
    const selectLatest = () => {
      test.scope.routeTargetRef.current = latest;
      test.scope.pendingWorldTargetRef.current = latest;
      test.scope.pendingCrossRef.current = "east";
    };
    if (timing === "before animation") selectLatest();
    const crossing = test.handleCrossing(
      crossingResponse.promise,
      { sector: 2, x: 3, y: 5 },
      { x: 25, y: 5 },
      "Field",
      {},
      test.requested,
    );
    const context = { walk: Promise.resolve(), target: test.requested };
    const recovery = crossing.catch((error: unknown) =>
      test.controller.onError(error, {}, context),
    );
    if (timing === "during animation") selectLatest();
    walk.resolve();
    crossingResponse.reject(new Error("Crossing response lost"));
    // Let onError start its profile refresh before another player selection.
    for (let index = 0; index < 5; index++) await Promise.resolve();
    expect(test.scope.refreshMovementPosition).toHaveBeenCalledTimes(1);
    expect(test.scope.move).not.toHaveBeenCalled();
    expect(test.scope.routeTowardWorldTarget).not.toHaveBeenCalled();
    if (timing === "during refresh") selectLatest();
    refreshed.resolve();
    await recovery;
    await test.controller.onSettled();
    expect(test.scope.snapMovementPosition).toHaveBeenCalledWith(serverPosition);
    expect(test.scope.showMutationToast).toHaveBeenCalledWith({
      success: false,
      message: "Could not confirm your move. Please try again.",
    });
    expect(test.scope.movePendingRef.current).toBe(false);
    expect(test.scope.walkAnimatingRef.current).toBe(false);
    expect(test.scope.move).not.toHaveBeenCalled();
    if (timing === "none") {
      expect(test.scope.routeTargetRef.current).toBeNull();
      expect(test.scope.pendingWorldTargetRef.current).toBeNull();
      expect(test.scope.pendingCrossRef.current).toBeNull();
      expect(test.scope.routeTowardWorldTarget).not.toHaveBeenCalled();
    } else {
      expect(test.scope.routeTargetRef.current).toBe(latest);
      expect(test.scope.pendingWorldTargetRef.current).toBe(latest);
      expect(test.scope.pendingCrossRef.current).toBe("east");
      expect(test.scope.routeTowardWorldTarget).toHaveBeenCalledTimes(1);
      expect(test.scope.routeTowardWorldTarget).toHaveBeenCalledWith(
        latest,
        { col: 25, row: 5 },
        {},
        1,
        0,
      );
    }
  },
);

it("hands local steering across the boundary immediately and animates only real path edges", async () => {
  const { scope } = setup();
  const placeOwnMarker = vi.fn();
  const publishMotionStep = vi.fn();
  const sleep = vi.fn(async () => {});
  const walk = runInScope(
    block("  const animateWalk = async (", "  const reAnchorToSector =") +
      "\nreturn animateWalk;",
    {
      ...scope,
      placeOwnMarker,
      publishMotionStep,
      sleep,
      animatedPositionRef: { current: { x: 2, y: 3 } },
      motionStepsRef: { current: new Map() },
      SECTOR_WALK_STEP_MS: 100,
    },
  ) as Handler;
  const from = { col: 2, row: 3 },
    to = { col: 2, row: 4 };
  await walk([to], "street", true);
  expect(placeOwnMarker).toHaveBeenCalledTimes(1);
  expect(placeOwnMarker).toHaveBeenCalledWith(to, 1, "street");
  expect(publishMotionStep).not.toHaveBeenCalled();
  expect(sleep).not.toHaveBeenCalled();
  await walk([from, to], "street");
  expect(placeOwnMarker).toHaveBeenCalledTimes(2);
  expect(publishMotionStep).toHaveBeenCalledTimes(1);
  expect(sleep).toHaveBeenCalledTimes(1);
});
