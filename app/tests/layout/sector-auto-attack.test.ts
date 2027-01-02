import { expect, it, vi } from "bun:test";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { isMissionDialogue } from "@/libs/quest/missionEncounter";
import { isOpenPyramidRun } from "@/libs/questRun";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { canScanForEnemies } from "@/libs/travel";
import { readSource, runInScope } from "../setup/sourceSlice";

// Exercise the ANBU auto-attack without mounting its WebGL scene, as in sector-movement-feedback.test.ts.
const source = readSource("layout/Sector.tsx");
const block = (startMarker: string, endMarker: string) => {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  if (start < 0 || end < 0) throw new Error(`Missing auto-attack code: ${startMarker}`);
  return source.slice(start, end);
};

const enemy = { userId: "enemy", longitude: 4, latitude: 6 };
const setup = (origin: { col: number; row: number }) => {
  const attack = vi.fn();
  const scope = {
    api: {
      combat: {
        attackUser: { useMutation: () => ({ mutate: attack, isPending: false }) },
      },
    },
    prepareUserUpdate: vi.fn(),
    isActiveRef: { current: true },
    autoAttackMode: true,
    canScanForEnemies,
    timeDiffRef: { current: 0 },
    sector: 3,
    userRef: { current: { anbuId: "anbu", status: "AWAKE", village: { sector: 3 } } },
    originRef: { current: { ...origin, battleBiome: "forest" } },
    movePendingRef: { current: false },
    walkAnimatingRef: { current: false },
    lastAutoAttackTimeRef: { current: 0 },
    readAutoAttackSetting: () => 0,
    AUTO_ATTACK_SETTINGS: { delay: "delay", minLevel: "minLevel" },
    usersRef: { current: [enemy] },
    isAutoAttackTarget: () => true,
    warData: [],
    setTarget: vi.fn(),
    pusher: { connection: { socket_id: "socket-1" } },
    sectorRef: { current: 3 },
  };
  const maybeAutoAttack = runInScope(
    `${block("  const { mutate: attack, isPending: isAttacking } =", "  const { mutate: interactNpc")}
${block("  const maybeAutoAttack = () => {", "  autoAttackRef.current = maybeAutoAttack;")}
return maybeAutoAttack;`,
    scope,
  ) as () => void;
  return { attack, scope, maybeAutoAttack };
};

it("attacks an enemy on the player's tile with the tile's biome and socket", () => {
  const test = setup({ col: 4, row: 6 });
  test.maybeAutoAttack();
  expect(test.attack.mock.calls).toEqual([
    [
      {
        originSocketId: "socket-1",
        userId: "enemy",
        longitude: 4,
        latitude: 6,
        sector: 3,
        asset: "forest",
      },
    ],
  ]);
  expect(test.scope.setTarget).not.toHaveBeenCalled();
  expect(test.scope.lastAutoAttackTimeRef.current).toBeGreaterThan(0);
});

it("walks toward an enemy on another tile instead of attacking", () => {
  const test = setup({ col: 1, row: 1 });
  test.maybeAutoAttack();
  expect(test.attack).not.toHaveBeenCalled();
  expect(test.scope.setTarget).toHaveBeenCalledWith({ x: 4, y: 6 });
});

it.each([
  { col: 4, row: 6 },
  { col: 1, row: 1 },
])("does not attack or pursue enemies while the sector is hidden (%j)", (origin) => {
  const test = setup(origin);
  test.scope.isActiveRef.current = false;
  test.maybeAutoAttack();
  expect(test.attack).not.toHaveBeenCalled();
  expect(test.scope.setTarget).not.toHaveBeenCalled();
});

it("only steps by hex on a visible guided map, including at a sector border", () => {
  const map = {
    width: 6,
    height: 6,
    tiles: Array.from({ length: 36 }, (_, i) => ({
      x: i % 6,
      y: Math.floor(i / 6),
      walkCost: 1,
    })),
  } as NormalizedSectorMap;
  const sectors = [
    { sector: 10, dx: 0, dy: 0, map },
    { sector: 11, dx: 1, dy: 0, map },
    { sector: 12, dx: 0, dy: 1, map },
  ];
  const scope = {
    sectorRef: { current: 10 },
    windowNavRef: { current: buildWindowNav(sectors, 10) },
    stream: { read: () => sectors },
    routeTowardWorldTarget: vi.fn(),
    pendingCrossRef: { current: null },
    pendingWorldTargetRef: { current: null },
    isActiveRef: { current: false },
    travelSnapshot: { current: { thirdPerson: false } },
    isTravelKeyBlocked: () => false,
    originRef: { current: { col: 5, row: 4 } },
    pathFinderRef: { current: {} },
    setTarget: vi.fn(),
  };
  const onKeyDown = runInScope(
    `${block("  const onDocumentKeyDown =", "  const [areaEdge,")}${block("  const selectTravelTile =", "  const checkQuest =")}\nreturn onDocumentKeyDown;`,
    scope,
  ) as (event: { key: string }) => void;
  for (const key of ["w", "s", "q", "e", "a", "d"]) onKeyDown({ key });
  expect(scope.setTarget).not.toHaveBeenCalled();
  scope.isActiveRef.current = true;
  // An offscreen or temporarily disabled camera leaves these keys unconsumed.
  scope.travelSnapshot.current.thirdPerson = true;
  for (const key of ["q", "e", "w", "s", "a", "d"]) onKeyDown({ key });
  expect(scope.setTarget).not.toHaveBeenCalled();
  expect(scope.routeTowardWorldTarget).not.toHaveBeenCalled();
  scope.travelSnapshot.current.thirdPerson = false;
  onKeyDown({ key: "w" });
  expect(scope.setTarget).toHaveBeenCalledWith({ x: 5, y: 5 });
  expect(scope.routeTowardWorldTarget).not.toHaveBeenCalled();
  onKeyDown({ key: "e" });
  expect(scope.routeTowardWorldTarget).toHaveBeenLastCalledWith(
    { sector: 11, x: 0, y: 5 },
    { col: 5, row: 4 },
    map,
    1,
    0,
  );
  // A second step can arrive before the window is centered on the landing sector.
  scope.sectorRef.current = 11;
  scope.originRef.current = { col: 0, row: 5 };
  onKeyDown({ key: "a" });
  expect(scope.routeTowardWorldTarget).toHaveBeenLastCalledWith(
    { sector: 10, x: 5, y: 4 },
    { col: 0, row: 5 },
    map,
    -1,
    0,
  );
  onKeyDown({ key: "w" });
  expect(scope.routeTowardWorldTarget).toHaveBeenCalledTimes(2);
  expect(scope.setTarget).toHaveBeenCalledTimes(1);
});

it("defers an arrival prompt until the retained sector is visible", () => {
  const npc = { userId: "npc" };
  const scope = {
    isActiveRef: { current: false },
    userRef: { current: { longitude: 5, latitude: 5 } },
    liveNpcs: () => [npc],
    locationGroups: [],
    arrivedLocationsRef: { current: [] },
    arrivalNpc: null,
    npcDialog: null,
    logbookModalQuestId: null as string | null,
    liveQuestId: undefined,
    storyVisit: false,
    isMissionDialogue,
    encounter: null as string | { post: string } | null,
    get deferNpcArrival() {
      return runInScope(
        block("  const deferNpcArrival =", "  const userSector =") +
          "\nreturn deferNpcArrival;",
        this,
      );
    },
    isInteracting: false,
    canAttemptAwakeAction: () => true,
    isBlockingPopupOpen: false,
    arrivalPromptDecision: vi.fn(() => ({
      prompt: npc,
      lastPromptedPlacementId: "npc",
    })),
    lastPromptedPlacementIdRef: { current: null },
    offerNpcArrival: vi.fn(),
  };
  const updatePositionActions = runInScope(
    `${block("  const updatePositionActions =", "  positionChangedRef.current =")}\nreturn updatePositionActions;`,
    scope,
  ) as () => void;
  updatePositionActions();
  expect(scope.arrivalPromptDecision).not.toHaveBeenCalled();
  expect(scope.offerNpcArrival).not.toHaveBeenCalled();
  scope.isActiveRef.current = true;
  scope.storyVisit = true;
  updatePositionActions();
  expect(scope.arrivalPromptDecision).not.toHaveBeenCalled();
  scope.storyVisit = false;
  scope.logbookModalQuestId = "journal";
  updatePositionActions();
  expect(scope.arrivalPromptDecision).not.toHaveBeenCalled();
  expect(scope.lastPromptedPlacementIdRef.current).toBeNull();
  scope.logbookModalQuestId = null;
  scope.encounter = { post: "field:salvage" };
  updatePositionActions();
  expect(scope.arrivalPromptDecision).not.toHaveBeenCalled();
  scope.encounter = "walking";
  scope.isBlockingPopupOpen = true;
  updatePositionActions();
  expect(scope.arrivalPromptDecision).not.toHaveBeenCalled();
  expect(scope.lastPromptedPlacementIdRef.current).toBeNull();
  scope.isBlockingPopupOpen = false;
  updatePositionActions();
  expect(scope.offerNpcArrival).toHaveBeenCalledWith(npc);
});

it("allows recovery when answering a building visit and keeps map lessons awake-only", () => {
  const available = (storyVisit: boolean, status: string, autoWakeUp = true) =>
    runInScope(
      block("  const canStageStory =", "  const storyScene =") +
        "\nreturn canStageStory;",
      { storyVisit, profile: { status, autoWakeUp }, canAttemptAwakeAction },
    );
  for (const status of ["ASLEEP", "HOSPITALIZED"]) {
    expect(available(true, status)).toBe(true);
    expect(available(false, status)).toBe(false);
  }
  expect(available(true, "ASLEEP", false)).toBe(false);
  expect(available(true, "BATTLE")).toBe(false);
  expect(available(false, "AWAKE")).toBe(true);
});

it("releases a claimed journal but keeps recovery available for a trackerless open Pyramid", () => {
  const page = (questData: { id: string }[], run = {}) =>
    runInScope(
      block("  const logbookModalQuestId =", "  const hasForegroundDialog =") +
        "\nreturn logbookModalQuestId;",
      {
        isOpenPyramidRun,
        requestedQuestId: "journal",
        userData: { userQuests: [{ questId: "journal", ...run }], questData },
      },
    );
  expect(page([{ id: "journal" }])).toBe("journal");
  expect(page([{ id: "other" }])).toBeNull();
  const pyramid = { questType: "battlepyramid", endAt: null, completed: 0 };
  expect(page([], pyramid)).toBe("journal");
  expect(page([], { ...pyramid, endAt: new Date() })).toBeNull();
  expect(page([], { ...pyramid, completed: 1 })).toBeNull();
});
