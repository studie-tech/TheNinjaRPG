import { afterEach, expect, it, vi } from "bun:test";
import {
  type Box3,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector3,
} from "three";
import { WORLD_DAY_SECONDS } from "@/drizzle/constants";
import type { TravelSnapshot, TravelWindowEntry } from "@/libs/rendering/scenes/travel";
import * as scenes from "@/libs/rendering/world3d/scene";
import * as sectors from "@/libs/rendering/world3d/sector";
import { createWorldTravelScene } from "@/libs/rendering/world3d/travel";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
const originalMatchMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
  if (originalMatchMedia)
    Object.defineProperty(globalThis, "matchMedia", originalMatchMedia);
  else Reflect.deleteProperty(globalThis, "matchMedia");
});
const entry = (sector = 724, dx = 0, dy = 0): TravelWindowEntry => ({
  sector,
  dx,
  dy,
  villageType: null,
  globalTileType: 1,
  structures: [],
  map: {
    formatVersion: 1,
    sector,
    name: "World travel",
    width: 12,
    height: 12,
    tiles: [],
    anchors: [],
    exits: [],
    objects: [],
    metadata: { importedAt: "", source: "tiled" },
  },
});
const fixture = () => {
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  });
  const state: TravelSnapshot = {
    sector: 724,
    actorRevision: 0,
    viewer: {
      userId: "self",
      sector: 724,
      rank: "JONIN",
      userQuests: [],
      questData: [],
    } as unknown as TravelSnapshot["viewer"],
    users: [],
    bracketFilter: null,
    showUsers: true,
    friendlyAttack: false,
    structureObjectiveIds: new Set(),
    window: [entry()],
    nav: null,
    col: 4,
    row: 4,
    enabled: true,
    brightness: 1,
    decorations: new Map(),
    terrains: new Map(),
    libraryVersion: "world-travel",
    locations: [],
    mapAssets: [],
  };
  const controller = new AbortController();
  const camera = new OrthographicCamera(-20, 20, 15, -15, 0.1, 400);
  const controls = {
    target: new Vector3(),
    mouseButtons: {},
    touches: {},
    screenSpacePanning: true,
    minZoom: 0,
    maxZoom: 0,
    update: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const canvas = document.createElement("canvas");
  const game = {
    canvas,
    camera,
    controls,
    scene: new Scene(),
    renderer: { shadowMap: { enabled: true } },
    setShadows: vi.fn(),
    lighting: { sun: new DirectionalLight(), ambient: new HemisphereLight() },
    fit: vi.fn((bounds: Box3, offset: Vector3) => {
      controls.target.copy(bounds.getCenter(new Vector3()));
      camera.position.copy(controls.target).add(offset);
    }),
    resize: vi.fn(),
    invalidate: vi.fn(),
    dispose: vi.fn(),
    rayAt: vi.fn(() => new Raycaster()),
  };
  vi.spyOn(scenes, "createWorldScene").mockReturnValue(
    game as unknown as ReturnType<typeof scenes.createWorldScene>,
  );
  let frame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) => {
    frames.set(++frame, callback);
    return frame;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  cleanups.push(() => controller.abort());
  const options = {
    mount: document.createElement("div"),
    signal: controller.signal,
    lightLayout: false,
    getSnapshot: () => state,
    onError: vi.fn(),
    onReady: vi.fn(),
    onTap: vi.fn(),
    onHover: vi.fn(),
    onActorHover: vi.fn(),
    onZoom: vi.fn(),
    initialZoom: 2.4,
  };
  const advance = (now: number) => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(now);
  };
  return { state, game, controller, options, advance };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 75));

it("restores daytime shadow variants after night without recreating the world", async () => {
  const f = fixture();
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(true);
  f.state.lightDate = new Date(WORLD_DAY_SECONDS * 1000 * 1.5);
  scene.recenter();
  f.advance(2000);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(false);
  f.state.lightDate = null;
  scene.recenter();
  f.advance(3000);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(true);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("opens the current sector before neighbours finish and coalesces their updates without changing camera scale", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1, 0), entry(652, 0, 1));
  const hold = deferred();
  const original = sectors.createWorldSector;
  const loading = vi
    .spyOn(sectors, "createWorldSector")
    .mockImplementation(async (options) => {
      if (options.data.sector === 725) await hold.promise;
      return original(options);
    });
  const scene = await createWorldTravelScene(f.options);
  expect(f.options.onReady).toHaveBeenCalledTimes(1);
  expect(scene.sectors.has(724)).toBe(true);
  expect(scene.sectors.has(725)).toBe(false);
  const first = scene.updateWindow();
  expect(scene.updateWindow()).toBe(first);
  expect(scene.updateWindow()).toBe(first);
  await settle();
  expect(loading.mock.calls.filter(([o]) => o.data.sector === 725)).toHaveLength(1);
  hold.resolve();
  await first;
  expect(scene.sectors.get(725)?.model.container.position.x).toBeGreaterThan(
    scene.sectors.get(724)!.model.container.position.x,
  );
  expect(scene.sectors.get(652)?.model.container.position.z).toBeLessThan(
    scene.sectors.get(724)!.model.container.position.z,
  );
  expect(f.game.fit).toHaveBeenCalledTimes(1);
  expect(f.game.fit.mock.calls[0]![0].getSize(new Vector3()).toArray()).toEqual([
    24, 5, 24,
  ]);
  expect(f.game.camera.zoom).toBe(2.4);
  scene.dispose();
});

it("releases a superseded neighbour even when its model completes after the latest window", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1, 0));
  const hold = deferred();
  const original = sectors.createWorldSector;
  let obsolete: Awaited<ReturnType<typeof original>> | undefined;
  let oldSignal: AbortSignal | undefined;
  vi.spyOn(sectors, "createWorldSector").mockImplementation(async (options) => {
    const model = await original(options);
    if (options.data.sector === 725) {
      oldSignal = options.signal;
      obsolete = model;
      vi.spyOn(model, "dispose");
      await hold.promise;
    }
    return model;
  });
  const scene = await createWorldTravelScene(f.options);
  const old = scene.updateWindow();
  await settle();
  expect(obsolete).toBeDefined();
  f.state.window = [entry(), entry(723, -1, 0)];
  await scene.updateWindow();
  expect(oldSignal?.aborted).toBe(true);
  expect(scene.sectors.has(723)).toBe(true);
  hold.resolve();
  await old;
  expect(scene.sectors.has(725)).toBe(false);
  expect(obsolete?.dispose).toHaveBeenCalledTimes(1);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("cancels initialization without presenting a late sector or leaving a graphics context alive", async () => {
  const f = fixture();
  const hold = deferred();
  const entered = deferred();
  const original = sectors.createWorldSector;
  let model: Awaited<ReturnType<typeof original>> | undefined;
  vi.spyOn(sectors, "createWorldSector").mockImplementation(async (options) => {
    model = await original(options);
    vi.spyOn(model, "dispose");
    entered.resolve();
    await hold.promise;
    return model;
  });
  const pending = createWorldTravelScene(f.options);
  await entered.promise;
  f.controller.abort();
  hold.resolve();
  await expect(pending).rejects.toThrow();
  expect(model?.dispose).toHaveBeenCalledTimes(1);
  expect(f.options.onReady).not.toHaveBeenCalled();
  expect(f.game.dispose).toHaveBeenCalledTimes(1);
});
