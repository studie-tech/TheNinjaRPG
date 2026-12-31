import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  type Box3,
  BoxGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Line,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  type PerspectiveCamera,
  Raycaster,
  Scene,
  Sprite,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { WORLD_DAY_SECONDS } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { createHexGrid, PathCalculator, type TerrainHex } from "@/libs/hexgrid";
import { anchoredRect, createMapAnchors, TILE_HEX_BOX } from "@/libs/mapAnchors";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import type { TravelSnapshot, TravelWindowEntry } from "@/libs/rendering/scenes/travel";
import * as billboards from "@/libs/rendering/world3d/billboard";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import { clearMapSightLine } from "@/libs/rendering/world3d/mapControls";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import * as roads from "@/libs/rendering/world3d/roads";
import * as scenes from "@/libs/rendering/world3d/scene";
import * as scenery from "@/libs/rendering/world3d/scenery";
import * as sectors from "@/libs/rendering/world3d/sector";
import * as terrain from "@/libs/rendering/world3d/terrain";
import {
  buildWorldTerrain,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { createWorldTravelScene } from "@/libs/rendering/world3d/travel";
import * as actors from "@/libs/rendering/world3d/travelActors";
import * as field from "@/libs/rendering/world3d/travelRig";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";
import { wallObstacles } from "@/libs/rendering/world3d/wallLayout";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { storyActorUser } from "@/libs/storyActors";
import { readVisualEffects, worldDetails } from "@/libs/visualEffects";
import { installMatchMedia } from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";
import { sectorMap, viewerWithRescueQuest } from "../../setup/sectorMap";

const cleanups: (() => void)[] = [];
let mediaQuery: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  mediaQuery = installMatchMedia();
});
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
  mediaQuery.restore();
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
  },
});
const emptyScenery = () => {
  const container = new Group();
  return {
    container,
    missingAssets: 0,
    lanterns: [],
    sightLine: () => () => 1,
    trunks: createTreeTrunks(container.position),
    updateCulling: vi.fn(),
    dispose: () => {
      container.removeFromParent();
    },
  };
};
const fixture = () => {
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
    unmarkedObjectiveIds: new Set(),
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
    getAzimuthalAngle: () => 0,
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
    renderer: { shadowMap: { enabled: true }, extensions: { has: () => false } },
    renderNow: vi.fn(),
    setShadows: vi.fn(),
    setOnChange: vi.fn(),
    setBeforeRender: vi.fn(),
    isActive: () => true,
    setPerspective: vi.fn(),
    setPaused: vi.fn(),
    modelPixelRatio: 1,
    quality: "auto",
    detail: worldDetails("auto", {}),
    visualEffects: readVisualEffects(),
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
  // Interaction fixtures retain real terrain without waiting on remote model downloads.
  vi.spyOn(scenery, "createWorldScenery").mockImplementation(async () =>
    emptyScenery(),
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
    canPickMaskedPlayer: vi.fn((_userId: string) => false),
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

it("turns a lesson past a roof without hiding the speaker or changing the tilt", () => {
  const camera = new OrthographicCamera();
  const controls = { object: camera, target: new Vector3() };
  const player = new Vector3(1, 0, 0);
  const speaker = new Vector3(-1, 0, 0);
  camera.position.set(0, 12, 10);
  clearMapSightLine(controls, player, speaker, (from, eye) =>
    (from.x > 0 ? eye.z > 8 : eye.x > 0) ? 0.5 : 1,
  );
  expect(camera.position.x).toBeLessThan(0);
  expect(camera.position.z).toBeCloseTo(5);
  expect(camera.position.y).toBe(12);
  const adjusted = camera.position.clone();
  for (const limit of [0, 1]) {
    clearMapSightLine(controls, player, speaker, () => limit);
    expect(camera.position).toEqual(adjusted);
  }
});

it("resolves quest and dungeon scenery from the travel asset registry", async () => {
  const f = fixture();
  f.state.mapAssets = [{ id: "shelter", imageUrl: "shelter.webp", renderScale: 1.3 }];
  f.state.locations = ["quest:lookout", "dungeon:entrance"].map((id, index) => ({
    id,
    sector: 724,
    longitude: 4 + index,
    latitude: 3,
    name: id,
    description: "",
    assetId: "shelter",
    scale: 1,
  }));
  const landscape = emptyScenery();
  const entrance = new Group();
  entrance.userData.locationId = "dungeon:entrance";
  entrance.visible = false;
  landscape.container.add(entrance);
  const rendered = vi.spyOn(scenery, "createWorldScenery").mockResolvedValue(landscape);
  const scene = await createWorldTravelScene(f.options);
  const markers = scene.sectors.get(724)!.markers.children;
  expect(markers.map((m) => m.userData.locationId)).toEqual(["quest:lookout"]);
  const descriptions = rendered.mock.calls.flatMap(([entries]) => entries);
  for (const location of f.state.locations)
    expect(descriptions).toContainEqual(
      expect.objectContaining({
        id: `location:${location.id}`,
        locationId: location.id,
        kind: "questStructure",
        image: "shelter.webp",
      }),
    );
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

const stillMap = () => {
  mediaQuery.media.matches = true;
  const f = fixture();
  Object.assign(f.game.visualEffects, {
    dayNight: false,
    sunlight: false,
    weather: false,
    spriteAnimations: false,
  });
  vi.spyOn(billboards, "loadWorldBillboard").mockImplementation(async () => ({
    sprite: new Sprite(),
    dispose: vi.fn(),
  }));
  return f;
};

it("chooses tracks at the sole and keeps ripples off ice, bridges and raised banks", async () => {
  const f = fixture();
  const create = vi.spyOn(actors, "createWorldTravelActors");
  const scene = await createWorldTravelScene(f.options);
  const surface = create.mock.calls[0]![0].trackSurface!;
  const { model, grid } = scene.sectors.get(724)!;
  const tile = grid.getHex({ col: 4, row: 4 })!;
  const p = worldGroundPoint(tile, tile.width);
  model.container.position.x += 90;
  const read = (y = worldGroundHeight(tile)) => surface(724, p.x + 90, y, p.z);
  tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean")!;
  tile.frozen = false;
  expect(read()).toBe("ocean");
  expect(read(0)).toBeUndefined();
  tile.frozen = true;
  expect(read()).toBe("ice");
  tile.frozen = false;
  const deck = vi.spyOn(model.roads, "heightAt").mockReturnValue(-0.04);
  expect(read()).toBeUndefined();
  deck.mockRestore();
  for (const key of ["ground", "dessert", "snow", "ice"] as const) {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(key)!;
    tile.battleBiome = tile.spec.battleBiome;
    expect(read()).toBe(key);
  }
});

it.each([true, false])(
  "applies the entry heading before encounter poses in third person (quarry %s)",
  async (hasQuarry) => {
    const f = stillMap();
    const create = vi.spyOn(actors, "createWorldTravelActors");
    f.state.thirdPerson = true;
    f.state.users = [
      { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
    ] as TravelSnapshot["users"];
    if (hasQuarry)
      f.state.quarry = {
        track: { x: 6, y: 4 },
        approach: { x: 4, y: 4 },
        target: { x: 2, y: 4 },
      };
    const scene = await createWorldTravelScene(f.options);
    const created = create.mock.results[0]!;
    if (created.type !== "return") throw new Error("Missing travel actors");
    f.advance(1000);
    const hunter = created.value.records.get("user:self")!;
    const heading = hasQuarry ? -Math.PI / 2 : Math.PI;
    expect(hunter.yaw).toBeCloseTo(heading);
    f.advance(1100);
    expect(hunter.yaw).toBeCloseTo(heading);
    scene.dispose();
  },
);

it.each([true, false])(
  "faces a first footprint only through a clear opening and respects manual turns (pine %s)",
  async (pine) => {
    const f = stillMap();
    f.state.thirdPerson = true;
    f.state.col = 3;
    f.state.huntSign = { sector: 724, track: { x: 3, y: 4 }, target: { x: 2, y: 4 } };
    const scene = await createWorldTravelScene(f.options);
    const { grid, model } = scene.sectors.get(724)!;
    const tile = grid.getHex({ col: 3, row: 4 })!;
    const { x, z } = worldGroundPoint(tile, tile.width);
    const y = worldGroundHeight(tile);
    const trunks = model.scenery.trunks;
    if (pine) trunks.add([new Matrix4().makeTranslation(x + 0.78, y, z + 0.83)], 5.76);
    const marker = document.createElement("span");
    scene.setNorthMarker(marker);
    const angle = () => Number.parseFloat(marker.style.getPropertyValue("--north"));
    f.advance(1000);
    const camera = f.game.setPerspective.mock.lastCall![0] as PerspectiveCamera;
    f.advance(1050);
    expect(trunks.cameraLimit(new Vector3(x, y + 1.25, z), camera.position, true)).toBe(
      1,
    );
    // The nearer shoulder leaves the hunter's face under the same branches.
    expect(angle()).toBeCloseTo(pine ? (-2 * Math.PI) / 3 : 0);
    const first = angle();
    scene.walker.key("q");
    f.advance(1200);
    f.advance(1300);
    scene.walker.stop();
    const manual = angle();
    expect(manual).not.toBeCloseTo(first);
    f.advance(1400);
    expect(angle()).toBeCloseTo(manual);
    scene.dispose();
  },
);

it("keeps north on the stick aligned with steering at street and overhead zoom", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  const scene = await createWorldTravelScene(f.options);
  // A wall behind the player forces an automatic turn before the first frame.
  const { grid, model } = scene.sectors.get(724)!;
  const tile = grid.getHex({ col: 4, row: 4 })!;
  const { x, z } = worldGroundPoint(tile, tile.width);
  const wall = new Mesh(new BoxGeometry(1.6, 8, 0.3), new MeshBasicMaterial());
  wall.position.set(x, worldGroundHeight(tile), z + 2);
  model.walls.container.add(wall);
  wall.updateMatrixWorld(true);
  const marker = document.createElement("span");
  scene.setNorthMarker(marker);
  const angle = () => Number.parseFloat(marker.style.getPropertyValue("--north"));
  expect(marker.style.visibility).toBe("");
  f.advance(1000);
  expect(marker.style.visibility).toBe("inherit");
  expect(angle()).toBeCloseTo(Math.PI / 3);
  const walkNorth = (time: number) => {
    const start = scene.walker.point()!.z;
    scene.walker.steer({ x: Math.sin(angle()), z: -Math.cos(angle()) });
    f.advance(time);
    expect(scene.walker.point()!.x).toBeCloseTo(0);
    expect(scene.walker.point()!.z).toBeLessThan(start);
    scene.walker.stop();
  };
  walkNorth(1100);
  for (let i = 0; i < 5; i++)
    f.game.canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 850 }));
  scene.walker.key("e");
  f.advance(1200);
  scene.walker.stop();
  expect(angle()).toBeLessThan(Math.PI / 3);
  walkNorth(1300);
  const replacement = document.createElement("span");
  scene.setNorthMarker(replacement);
  expect(replacement.style.getPropertyValue("--north")).toBe(
    marker.style.getPropertyValue("--north"),
  );
  scene.dispose();
});

it("keeps click-to-walk detours inside the same perimeter as manual steering", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  const scene = await createWorldTravelScene(f.options);
  const { grid } = scene.sectors.get(724)!;
  const finder = new PathCalculator(grid);
  const tile = (row: number) => grid.getHex({ col: 4, row })!;
  f.state.walkArea = (cell) => cell.col !== 4 || cell.row !== 5;
  const path = scene.walkPath(finder, tile(4), tile(6));
  expect(path).toHaveLength(4);
  expect(path).not.toContain(tile(5));
  f.state.walkArea = undefined;
  expect(scene.walkPath(finder, tile(4), tile(6))).toEqual([tile(4), tile(5), tile(6)]);
  scene.dispose();
});

it("walks around a visible post but still reaches the post and a narrow lane behind it", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  const scene = await createWorldTravelScene(f.options);
  const { grid } = scene.sectors.get(724)!;
  const start = grid.getHex({ col: 4, row: 4 })!;
  const end = grid.getHex({ col: 4, row: 6 })!;
  const post = grid.getHex({ col: 4, row: 5 })!;
  const local = new PathCalculator(grid);
  const walk = () => scene.walkPath(local, start, end);
  expect(walk()).toEqual([start, post, end]);
  f.state.landmarks = [{ key: "pile", kind: "firewood", x: 4, y: 5 }];
  const around = walk();
  expect(around).toHaveLength(4);
  expect(around).not.toContain(post);
  expect(scene.walkPath(local, start, post)).toEqual([start, post]);
  f.state.localPathFinder = local;
  f.state.routeTarget = { sector: 724, x: 4, y: 6 };
  const route = f.game.scene.children.find((child) => child instanceof Line)!;
  scene.recenter();
  f.advance(1000);
  expect(route.geometry.getAttribute("position").count).toBe(4);
  f.state.landmarks = [];
  scene.recenter();
  f.advance(1200);
  expect(route.geometry.getAttribute("position").count).toBe(3);
  f.state.landmarks = [{ key: "pile", kind: "firewood", x: 4, y: 5 }];
  scene.recenter();
  f.advance(1400);
  expect(route.geometry.getAttribute("position").count).toBe(4);
  // Guests may occupy the only walkable detour around a prop.
  const guest = ({ col, row }: TerrainHex) => {
    const at = { x: col, y: row };
    return storyActorUser({
      id: `guest-${col}-${row}`,
      name: "Porter",
      at,
      sector: 724,
      walk: { tiles: [at], startAt: 0, stepMs: 1 },
    });
  };
  f.state.landmarks = [];
  f.state.residents = [guest(post)];
  expect(walk()).toEqual(around);
  expect(scene.walkPath(local, start, post)).toEqual([start, post]);
  scene.recenter();
  f.advance(1450);
  expect(route.geometry.getAttribute("position").count).toBe(4);
  f.state.residents = [];
  scene.recenter();
  f.advance(1500);
  expect(route.geometry.getAttribute("position").count).toBe(3);
  // Crossing the row costs three extra steps. Blocking its shoulders would cost four.
  const row = grid
    .toArray()
    .filter((tile) => tile.row === 5 && Math.abs(tile.col - 4) <= 1);
  f.state.residents = row.map(guest);
  expect(walk()).toHaveLength(6);
  f.state.residents = [
    ...f.state.residents,
    guest(grid.getHex({ col: 3, row: 4 })!),
    guest(grid.getHex({ col: 5, row: 4 })!),
  ];
  expect(walk()).toEqual([start, post, end]);
  f.state.landmarks = [{ key: "pile", kind: "firewood", x: 4, y: 5 }];
  expect(walk()).toEqual(around);
  f.state.residents = [];
  // A new map can put expensive ground on the same detour under a stationary cursor.
  for (const tile of grid) if (tile.col !== 4) tile.cost = 30;
  f.state.localPathFinder = new PathCalculator(grid);
  scene.recenter();
  f.advance(1600);
  expect(route.geometry.getAttribute("position").count).toBe(3);
  for (const tile of grid) tile.blocked = tile.col !== 4;
  expect(scene.walkPath(new PathCalculator(grid), start, end)).toEqual([
    start,
    post,
    end,
  ]);
  scene.dispose();
});

it("trims the selected walk without searching again until the marker or target leaves it", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  const scene = await createWorldTravelScene(f.options);
  const { grid } = scene.sectors.get(724)!;
  const finder = new PathCalculator(grid);
  const tile = (col: number, row: number) => grid.getHex({ col, row })!;
  f.state.landmarks = [{ key: "pile", kind: "firewood", x: 4, y: 5 }];
  const path = scene.walkPath(finder, tile(4, 4), tile(4, 6))!;
  expect(path).toHaveLength(4);
  // A disappearing post must not straighten the line through a committed detour.
  f.state.landmarks = [];
  f.state.localPathFinder = finder;
  f.state.routeTarget = { sector: 724, x: 4, y: 6 };
  f.state.routePath = path;
  const search = vi.spyOn(finder, "getShortestPath");
  const line = f.game.scene.children.find((child) => child instanceof Line)!;
  const drawAt = (hex: TerrainHex, now: number) => {
    f.state.col = hex.col;
    f.state.row = hex.row;
    scene.recenter();
    f.advance(now);
    return line.geometry.getAttribute("position").count;
  };
  expect(drawAt(path[0]!, 1000)).toBe(4);
  expect(drawAt(path[1]!, 1200)).toBe(3);
  expect(search).not.toHaveBeenCalled();
  expect(drawAt(tile(4, 5), 1400)).toBe(2);
  expect(search).toHaveBeenCalledTimes(1);
  f.state.routeTarget = { sector: 724, x: 4, y: 7 };
  expect(drawAt(path[0]!, 1600)).toBe(4);
  expect(search).toHaveBeenCalledTimes(2);
  f.state.routeTarget = { sector: 724, x: 4, y: 6 };
  f.state.routePath = undefined;
  expect(drawAt(path[0]!, 1800)).toBe(3);
  expect(search).toHaveBeenCalledTimes(3);
  scene.dispose();
});

it("keeps a water crossing when walking around a post without adding a new one", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(
    12,
    12,
    (x, y) => ({
      terrain: y === 7 || x === 8 || x === 10 ? "ocean" : "ground",
    }),
    { sector: 724 },
  );
  f.state.terrains.set("ocean", BUILTIN_TERRAINS_BY_KEY.get("ocean")!);
  const scene = await createWorldTravelScene(f.options);
  const { grid } = scene.sectors.get(724)!;
  const finder = new PathCalculator(grid);
  const tile = (col: number, row: number) => grid.getHex({ col, row })!;
  f.state.landmarks = [
    { key: "load", kind: "crates", x: 4, y: 4 },
    { key: "pier", kind: "firewood", x: 9, y: 4 },
  ];
  const across = scene.walkPath(finder, tile(4, 3), tile(4, 8));
  expect(across?.filter((t) => t.spec?.isWater)).toEqual([tile(4, 7)]);
  expect(across).not.toContain(tile(4, 4));
  const pier = scene.walkPath(finder, tile(9, 3), tile(9, 6));
  expect(pier).toContain(tile(9, 4));
  scene.dispose();
});

it("frames a quest stop above portrait dialogue with a village wall behind the player", async () => {
  const f = stillMap();
  Object.defineProperties(f.game.canvas, {
    clientWidth: { value: 360 },
    clientHeight: { value: 700 },
  });
  f.state.thirdPerson = true;
  f.state.users = [
    { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
  ] as TravelSnapshot["users"];
  f.state.landmarks = [{ key: "pile", kind: "firewood", x: 4, y: 3 }];
  f.state.speaker = { key: "pile", silent: true, since: 0 };
  const scene = await createWorldTravelScene(f.options);
  const { model, grid } = scene.sectors.get(724)!;
  const tile = grid.getHex({ col: 4, row: 4 })!;
  const { x, z } = worldGroundPoint(tile, tile.width);
  const y = worldGroundHeight(tile);
  model.walls.obstacle = wallObstacles({
    panel: [{ x, z: z - 3, y, angle: 0, span: 16, scaleY: 2 }],
    pier: [],
    gate: [],
    tower: [],
    footing: [],
  });
  for (let time = 1000; time <= 2200; time += 100) f.advance(time);
  const camera = f.game.setPerspective.mock.lastCall![0] as PerspectiveCamera;
  const pile = f.game.scene.getObjectByName("village-street-cargo")!;
  const target = pile.getWorldPosition(new Vector3());
  expect(camera.position.z).toBeGreaterThan(target.z);
  const at = target.project(camera);
  expect(Math.abs(at.x)).toBeLessThan(0.9);
  expect(at.y).toBeGreaterThan(-0.2);
  expect(at.y).toBeLessThan(1);
  scene.dispose();
});

it("refreshes actor visibility after turning the chase camera before a still map sleeps", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.users = [
    { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
    { userId: "other", longitude: 4, latitude: 8, status: "AWAKE" },
  ] as TravelSnapshot["users"];
  f.game.renderNow.mockImplementation(() => f.game.scene.updateMatrixWorld(true));
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  f.advance(1100);
  expect(f.options.onError).not.toHaveBeenCalled();
  expect(scene.actorBounds("user:other")).not.toBeNull();
  scene.walker.key("e");
  for (let time = 1200; time <= 2600; time += 100) f.advance(time);
  scene.walker.release(new KeyboardEvent("keyup", { key: "e" }));
  f.advance(2700);
  f.advance(2800);
  expect(scene.actorBounds("user:other")).toBeNull();

  scene.walker.key("q");
  for (let time = 2900; time <= 4300; time += 100) f.advance(time);
  scene.walker.release(new KeyboardEvent("keyup", { key: "q" }));
  f.advance(4400);
  f.advance(4500);
  expect(f.options.onError).not.toHaveBeenCalled();
  expect(scene.actorBounds("user:other")).not.toBeNull();
  expect(f.game.renderNow).toHaveBeenLastCalledWith(
    expect.objectContaining({ rate: 0 }),
  );
  scene.dispose();
});

it("keeps a still map asleep for hidden players and wakes for visible footing", async () => {
  const f = stillMap();
  f.state.users = [
    { userId: "other", longitude: 5, latitude: 4, status: "AWAKE" },
  ] as TravelSnapshot["users"];
  f.state.showUsers = false;
  const create = vi.spyOn(actors, "createWorldTravelActors");
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  f.advance(1100);
  f.game.renderNow.mockClear();
  const point = { userId: "other", sector: 724, col: 5, row: 4, x: 1, z: 0, at: 1 };
  const arrival = { ...point, walking: true };
  scene.receiveFooting(arrival);
  f.advance(1200);
  expect(f.game.renderNow).not.toHaveBeenCalled();
  expect(create.mock.calls[0]![0].footing!("other")).toEqual(arrival);

  f.state.showUsers = true;
  scene.recenter();
  f.advance(1300);
  f.advance(1400);
  f.game.renderNow.mockClear();
  scene.receiveFooting({ ...point, x: 0, at: 2 });
  f.advance(1500);
  expect(f.game.renderNow).toHaveBeenCalledTimes(1);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("presents a late billboard in a single travel frame on a sleeping map", async () => {
  const f = stillMap();
  f.state.users = [
    { userId: "other", longitude: 5, latitude: 4, status: "AWAKE" },
  ] as TravelSnapshot["users"];
  const scene = await createWorldTravelScene(f.options);
  f.game.camera.lookAt(f.game.controls.target);
  f.advance(1000);
  f.advance(1100);
  f.game.renderNow.mockClear();
  f.game.invalidate.mockClear();
  f.advance(1150);
  expect(f.game.renderNow).not.toHaveBeenCalled();

  await Promise.resolve();
  f.advance(1200);
  f.advance(1300);
  expect(f.game.scene.getObjectsByProperty("isSprite", true)).toHaveLength(1);
  expect(f.game.invalidate).not.toHaveBeenCalled();
  expect(f.game.renderNow).toHaveBeenCalledTimes(1);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("presents a still map only for hover picks and picks the last move before sleeping", async () => {
  const f = stillMap();
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  f.advance(1200);
  f.game.renderNow.mockClear();
  const move = (clientX: number) =>
    f.game.canvas.dispatchEvent(new MouseEvent("pointermove", { clientX }));
  // Two pointer samples per frame for a second at 60 Hz.
  for (let frame = 0; frame < 60; frame++) {
    move(2 * frame);
    move(2 * frame + 1);
    f.advance(1300 + Math.round((frame * 1000) / 60));
  }
  expect(f.game.rayAt).toHaveBeenCalledTimes(10);
  f.advance(2300);
  f.advance(2800);
  expect(f.game.rayAt).toHaveBeenCalledTimes(11);
  expect(f.game.rayAt).toHaveBeenLastCalledWith(
    expect.objectContaining({ clientX: 119 }),
  );
  expect(f.game.renderNow).toHaveBeenCalledTimes(11);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("picks through a masked player to the entrance below until an action becomes available", async () => {
  const f = stillMap();
  f.state.users = [
    { userId: "other", longitude: 5, latitude: 4, status: "AWAKE", isMasked: true },
  ] as TravelSnapshot["users"];
  const scene = await createWorldTravelScene(f.options);
  f.game.camera.lookAt(f.game.controls.target);
  f.advance(1000);
  await Promise.resolve();
  f.advance(1200);
  const proxy = f.game.scene
    .getObjectsByProperty("isMesh", true)
    .find((mesh) => mesh.userData.actorKey === "user:other")!;
  const entrance = new Group();
  entrance.userData.structureId = "hospital";
  const ray = new Raycaster();
  vi.spyOn(ray, "intersectObjects").mockReturnValue([
    { object: proxy, distance: 1, point: new Vector3() },
    { object: entrance, distance: 2, point: new Vector3() },
  ]);
  f.game.rayAt.mockReturnValue(ray);
  const tap = () => {
    for (const type of ["pointerdown", "pointerup"])
      f.game.canvas.dispatchEvent(
        Object.assign(new MouseEvent(type), { pointerId: 1, pointerType: "touch" }),
      );
    return f.options.onTap.mock.lastCall?.[0];
  };
  expect(f.options.canPickMaskedPlayer).not.toHaveBeenCalled();
  expect(tap()).toMatchObject({ actor: null, structureId: "hospital" });
  expect(f.options.canPickMaskedPlayer).toHaveBeenCalledWith("other");
  f.options.canPickMaskedPlayer.mockReturnValue(true);
  expect(tap()).toMatchObject({ actor: { key: "user:other" }, structureId: null });
  scene.dispose();
});

it("tracks swapped players and camera movement under a stationary pointer before sleeping", async () => {
  const f = stillMap();
  const players = (first: number, second: number) =>
    [
      { userId: "first", longitude: first, latitude: 4, status: "AWAKE" },
      { userId: "second", longitude: second, latitude: 4, status: "AWAKE" },
    ] as TravelSnapshot["users"];
  f.state.users = players(5, 7);
  const scene = await createWorldTravelScene(f.options);
  f.game.camera.lookAt(f.game.controls.target);
  f.advance(1000);
  await Promise.resolve();
  f.advance(1200);
  const proxy = f.game.scene
    .getObjectsByProperty("isMesh", true)
    .find((mesh) => mesh.userData.actorKey === "user:first")!;
  const point = proxy.getWorldPosition(new Vector3()).project(f.game.camera);
  f.game.rayAt.mockImplementation(() => {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(point.x, point.y), f.game.camera);
    return ray;
  });
  f.game.canvas.dispatchEvent(
    Object.assign(new MouseEvent("pointermove"), { pointerType: "mouse" }),
  );
  f.advance(1300);
  expect(f.options.onActorHover).toHaveBeenLastCalledWith("user:first", "mouse");

  f.state.users = players(7, 5);
  f.state.actorRevision++;
  scene.recenter();
  f.advance(1400);
  expect(f.options.onActorHover).toHaveBeenLastCalledWith("user:second", "mouse");
  expect(f.options.canPickMaskedPlayer).not.toHaveBeenCalled();

  f.game.camera.position.x -= 6;
  scene.recenter();
  f.advance(1450);
  expect(f.game.rayAt).toHaveBeenCalledTimes(2);
  f.advance(1500);
  expect(f.options.onActorHover).toHaveBeenLastCalledWith(null, "mouse");
  f.advance(4500);
  expect(f.game.rayAt).toHaveBeenCalledTimes(3);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it.each([false, true])(
  "clears only a hover route on pointer exit (committed %s)",
  async (committed) => {
    const f = stillMap();
    f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
    f.state.nav = buildWindowNav(f.state.window, 40);
    if (committed) f.state.routeTarget = { sector: 724, x: 7, y: 4 };
    const scene = await createWorldTravelScene(f.options);
    f.advance(1000);
    f.advance(1200);
    const tile = scene.sectors.get(724)!.grid.getHex({ col: 6, row: 4 })!;
    const at = worldGroundPoint(tile, tile.width);
    f.game.rayAt.mockReturnValue(
      new Raycaster(new Vector3(at.x, 100, at.z), new Vector3(0, -1, 0)),
    );
    f.game.canvas.dispatchEvent(new MouseEvent("pointermove"));
    f.advance(1300);
    const route = f.game.scene.children.find((child) => child instanceof Line)!;
    expect(route.geometry.getAttribute("position").count).toBeGreaterThan(1);
    expect(route.material).toMatchObject({
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    expect(route.visible).toBe(true);
    f.game.invalidate.mockClear();
    f.game.canvas.dispatchEvent(new MouseEvent("pointerleave"));
    expect(route.visible).toBe(committed);
    if (!committed) expect(f.game.invalidate).toHaveBeenCalled();
    expect(f.options.onError).not.toHaveBeenCalled();
    scene.dispose();
  },
);

it("picks a location through a wall opening and keeps ground routes behind solid panels", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  f.state.nav = buildWindowNav(f.state.window, 40);
  f.state.locations = [
    {
      id: "quest:lookout",
      sector: 724,
      longitude: 5,
      latitude: 6,
      name: "Lookout",
      description: "",
      assetId: "lookout",
      scale: 1,
    },
  ];
  const { canvas } = f.game;
  Object.defineProperties(canvas, {
    clientWidth: { value: 390 },
    clientHeight: { value: 660 },
  });
  canvas.setPointerCapture = vi.fn();
  canvas.releasePointerCapture = vi.fn();
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  const camera = f.game.setPerspective.mock.lastCall![0] as PerspectiveCamera;
  const marker = scene.sectors.get(724)!.markers.children[0]!;
  const point = marker.getWorldPosition(new Vector3()).project(camera);
  expect(
    Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)),
  ).toBeLessThan(1);
  const ray = new Raycaster();
  ray.setFromCamera(new Vector2(point.x, point.y), camera);
  f.game.rayAt.mockReturnValue(ray);
  const tap = () => {
    for (const type of ["pointerdown", "pointerup"])
      canvas.dispatchEvent(
        Object.assign(new MouseEvent(type), { pointerId: 1, pointerType: "touch" }),
      );
    return f.options.onTap.mock.lastCall?.[0];
  };
  // A solid panel blocks the marker but still allows a route over the wall.
  const panel = new Mesh(new BoxGeometry(2.5, 6, 0.3), new MeshBasicMaterial());
  const wall = instanceWorldModel(
    panel,
    [new Matrix4(), new Matrix4().makeTranslation(4, 0, 0)],
    12,
    undefined,
    true,
  );
  scene.sectors.get(724)!.model.walls.container.add(wall.container);
  wall.container.position
    .copy(camera.position)
    .lerp(marker.getWorldPosition(new Vector3()), 0.6);
  wall.container.updateMatrixWorld(true);
  const ground = { locationId: null, tile: { sector: 724, hex: { col: 5, row: 7 } } };
  expect(tap()).toMatchObject(ground);
  // Aim through the opening between panels in the same instance cell.
  wall.container.position.x -= 2;
  wall.container.updateMatrixWorld(true);
  expect(tap()).toMatchObject({ locationId: "quest:lookout", tile: null });
  wall.dispose();
  panel.geometry.dispose();
  panel.material.dispose();
  // After crossing the sector boundary the same marker no longer owns the tap.
  f.state.sector = 725;
  expect(tap()).toMatchObject(ground);
  scene.dispose();
});

it("reserves close mouse gestures for looking while retaining touch and zoomed-out routes", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  f.state.nav = buildWindowNav(f.state.window, 40);
  const scene = await createWorldTravelScene(f.options);
  const canvas = f.game.canvas;
  document.body.append(canvas);
  cleanups.push(() => canvas.remove());
  Object.defineProperty(canvas, "clientHeight", { value: 500 });
  canvas.setPointerCapture = vi.fn();
  canvas.releasePointerCapture = vi.fn();
  const pointer = (type: string, pointerType = "mouse", clientX = 0) =>
    canvas.dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX, button: 0, bubbles: true }), {
        pointerId: 1,
        pointerType,
      }),
    );
  const click = (type = "mouse") => {
    pointer("pointerdown", type);
    pointer("pointerup", type);
    return f.options.onTap.mock.lastCall?.[0];
  };
  const zoom = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
  f.advance(1000);
  const tile = scene.sectors.get(724)!.grid.getHex({ col: 6, row: 4 })!;
  const at = worldGroundPoint(tile, tile.width);
  f.game.rayAt.mockReturnValue(
    new Raycaster(new Vector3(at.x, 100, at.z), new Vector3(0, -1, 0)),
  );
  const route = f.game.scene.children.find((child) => child instanceof Line)!;
  pointer("pointermove");
  f.advance(1200);
  expect(route.visible).toBeFalse();
  expect(canvas.style.cursor).toBe("grab");
  expect(click().tile).toBeNull();
  expect(click("touch").tile?.hex).toBe(tile);
  pointer("pointerdown");
  expect(canvas.style.cursor).toBe("grabbing");
  pointer("pointermove", "mouse", 3);
  pointer("pointerup");
  expect(f.options.onTap).toHaveBeenCalledTimes(2);
  zoom(950);
  f.advance(1400);
  expect(route.visible).toBeTrue();
  expect(click().tile?.hex).toBe(tile);
  zoom(-950);
  f.advance(1600);
  expect(click().tile).toBeNull();
  expect(route.visible).toBeFalse();
  const door = new Group();
  door.userData.structureId = "academy";
  const ray = new Raycaster();
  vi.spyOn(ray, "intersectObjects").mockReturnValue([
    { object: door, point: new Vector3(), distance: 1 },
  ]);
  f.game.rayAt.mockReturnValue(ray);
  expect(click()).toMatchObject({ structureId: "academy", tile: null });
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("keeps an unconfirmed manual stride out of the route preview", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  const nav = buildWindowNav(f.state.window, 40)!;
  f.state.nav = nav;
  const path = vi.spyOn(nav.pathFinder, "getShortestPath");
  const scene = await createWorldTravelScene({
    ...f.options,
    onStep: ({ sector, col, row }) => {
      f.state.routeTarget = { sector, x: col, y: row };
      f.state.travelling = true;
    },
  });
  f.advance(1000);
  scene.walker.key("w");
  scene.walker.key("shift");
  for (let t = 1020; t <= 1440; t += 20) f.advance(t);
  expect(f.state.routeTarget).toBeTruthy();
  expect(f.options.onError).not.toHaveBeenCalled();
  expect(path).not.toHaveBeenCalled();
  scene.dispose();
});

it.each([16, 50, 100])(
  "arcs a held sprint through staggered trees at %i ms per frame",
  async (frame) => {
    const f = stillMap();
    f.state.thirdPerson = true;
    f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
    f.state.nav = buildWindowNav(f.state.window, 40);
    const scene = await createWorldTravelScene({
      ...f.options,
      onStep: ({ col, row }) => {
        f.state.col = col;
        f.state.row = row;
      },
    });
    const { grid, model } = scene.sectors.get(724)!;
    const tile = grid.getHex({ col: 4, row: 4 })!;
    const start = worldGroundPoint(tile, tile.width);
    const trees = model.scenery.trunks;
    // A second trunk closes the right gap. The next one sits on the new heading.
    trees.add(
      [
        new Matrix4().makeTranslation(start.x, 0, start.z - 6),
        new Matrix4().makeTranslation(start.x + 0.94, 0, start.z - 6),
        new Matrix4().makeTranslation(start.x - 0.55, 0, start.z - 9),
      ],
      7,
    );
    f.advance(1000);
    scene.walker.key("w");
    scene.walker.key("shift");
    let previous = start;
    for (let t = frame; t <= 500; t += frame) {
      f.advance(1000 + t);
      const step = scene.walker.point()!;
      const hex = grid.getHex(step)!;
      const origin = worldGroundPoint(hex, hex.width);
      const point = { x: origin.x + step.x, z: origin.z + step.z };
      expect(trees.blocksStep(previous, point)).toBeFalse();
      expect(point.z).toBeLessThan(previous.z);
      if (t === 2 * frame && frame === 16) {
        expect(point.x).toBeLessThan(start.x);
        expect(point.x).toBeGreaterThan(start.x - 0.01);
      }
      if (previous.z < start.z - 10) expect(point.x).toBeCloseTo(previous.x);
      previous = point;
    }
    expect(previous.z).toBeLessThan(start.z - 12);
    expect(previous.x).toBeLessThan(start.x - 1);
    expect(f.options.onError).not.toHaveBeenCalled();
    scene.dispose();
  },
);

it("walks up to bark and rounds it when sprint begins without releasing forward", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  const scene = await createWorldTravelScene(f.options);
  const { grid, model } = scene.sectors.get(724)!;
  const tile = grid.getHex({ col: 4, row: 4 })!;
  const { x, z } = worldGroundPoint(tile, tile.width);
  model.scenery.trunks.add([new Matrix4().makeTranslation(x, 0, z - 0.8)], 7);
  f.advance(1000);
  scene.walker.key("w");
  for (let t = 1020; t <= 1400; t += 20) f.advance(t);
  expect(scene.walker.point()!.x).toBe(0);
  expect(scene.walker.point()!.z).toBeGreaterThan(-0.31);
  scene.walker.key("shift");
  for (let t = 1420; t <= 1520 && scene.walker.point()!.z > -1.3; t += 20) f.advance(t);
  expect(Math.abs(scene.walker.point()!.x)).toBeGreaterThan(0.5);
  expect(scene.walker.point()!.z).toBeLessThan(-1.3);
  scene.dispose();
});

it.each(["tree", "panel", "pier", "gate", "tower"] as const)(
  "resumes held movement as soon as a jump clears a %s",
  async (kind) => {
    const f = stillMap();
    f.state.thirdPerson = true;
    f.state.users = [
      { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
    ] as TravelSnapshot["users"];
    const scene = await createWorldTravelScene(f.options);
    const model = scene.sectors.get(724)!.model;
    const tile = model.grid.getHex({ col: 4, row: 4 })!;
    const { x, z } = worldGroundPoint(tile, tile.width);
    const y = worldGroundHeight(tile);
    if (kind === "tree") {
      model.scenery.trunks.add([new Matrix4().makeTranslation(x, y, z - 0.8)], 12);
    } else {
      const layout = {
        panel: [],
        gate: [],
        pier: [],
        tower: [],
        footing: [],
        [kind]: [
          {
            x: kind === "gate" ? x + 2 : x,
            y,
            z: z - { panel: 0.55, pier: 0.64, gate: 0.67, tower: 0.85 }[kind],
            span: 4,
            angle: 0,
            scaleY: kind === "gate" ? 1.52 : kind === "tower" ? 1.78 : 2.05,
          },
        ],
      };
      model.walls.obstacle = wallObstacles(layout);
    }
    f.advance(1000);
    scene.walker.key("w");
    const advance = (start: number, end: number) => {
      for (let t = start; t <= end; t += 20) f.advance(t);
    };
    advance(1020, 1200);
    const stopped = scene.walker.point()!.z;
    expect(stopped).toBeGreaterThan(-0.2);
    scene.jump();
    advance(1220, 1620);
    if (kind === "tower" || kind === "tree") {
      expect(scene.walker.point()!.z).toBeGreaterThan(-0.1);
      scene.jump();
    } else expect(scene.walker.point()!.z).toBeLessThan(stopped);
    advance(1640, 2600);
    expect(f.options.onError).not.toHaveBeenCalled();
    expect(scene.walker.point()!.z).toBeLessThan(-1.5);
    scene.dispose();
  },
);

it.each([4, 15])(
  "climbs a %dm facade without entering its door or releasing forward",
  async (height) => {
    const f = stillMap();
    f.state.thirdPerson = true;
    f.state.users = [
      { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
    ] as TravelSnapshot["users"];
    const onDoor = vi.fn(() => true);
    const scene = await createWorldTravelScene({ ...f.options, onDoor });
    const { structures } = scene.sectors.get(724)!.model;
    vi.spyOn(structures, "doorAt").mockReturnValue("academy");
    vi.spyOn(structures, "blocksStep").mockImplementation(
      (_from, _to, feet) => feet === undefined || feet < height,
    );
    f.advance(1000);
    scene.walker.key("w");
    if (height === 15) {
      // The free double jump peaks below the ridge. A third press needs wall contact.
      for (let t = 1020; t <= 1800; t += 20) {
        if (t === 1020 || t === 1420) scene.jump();
        f.advance(t);
      }
      expect(scene.walker.point()!.z).toBeCloseTo(0);
    }
    scene.jump();
    const start = height === 15 ? 1820 : 1020;
    for (let t = start; t <= start + 480; t += 20) f.advance(t);
    expect(onDoor).not.toHaveBeenCalled();
    expect(scene.walker.point()!.z).toBeLessThan(-0.5);
    scene.dispose();
  },
);

it("hands Space from a focused map button to jumping once movement starts", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  const scene = await createWorldTravelScene(f.options);
  const canvas = f.game.canvas;
  canvas.tabIndex = 0;
  const button = document.createElement("button");
  const input = document.createElement("input");
  document.body.append(canvas, button, input);
  const press = (key: string) =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  try {
    f.advance(1000);
    input.focus();
    expect(press("w")).toBe(true);
    expect(document.activeElement).toBe(input);
    button.focus();
    expect(press(" ")).toBe(true);
    expect(press("Shift")).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(press("w")).toBe(false);
    expect(document.activeElement).toBe(canvas);
    expect(press(" ")).toBe(false);
  } finally {
    canvas.remove();
    button.remove();
    input.remove();
    scene.dispose();
  }
});

it("continues held movement on canvas focus and stops when focus leaves the game", async () => {
  const f = stillMap();
  f.state.thirdPerson = true;
  const scene = await createWorldTravelScene(f.options);
  const canvas = f.game.canvas;
  document.body.append(canvas);
  try {
    f.advance(1000);
    scene.walker.key("w");
    canvas.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    f.advance(1100);
    const point = scene.walker.point()!;
    expect(point.z).toBeLessThan(0);
    document.dispatchEvent(new FocusEvent("focusin"));
    f.advance(1200);
    expect(scene.walker.point()).toEqual(point);
  } finally {
    canvas.remove();
    scene.dispose();
  }
});

it("clears the route on re-anchoring and redraws a committed destination on a still map", async () => {
  const f = stillMap();
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  f.state.nav = buildWindowNav(f.state.window, 40);
  f.state.routeTarget = { sector: 724, x: 7, y: 4 };
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  f.advance(1200);
  const route = f.game.scene.children.find((child) => child instanceof Line)!;
  expect(route.visible).toBe(true);
  f.game.invalidate.mockClear();
  f.game.renderNow.mockClear();
  f.advance(1250);
  expect(f.game.renderNow).not.toHaveBeenCalled();
  scene.reAnchor();
  expect(route.visible).toBe(false);
  f.advance(1300);
  f.advance(1400);
  expect(f.game.invalidate).not.toHaveBeenCalled();
  expect(f.game.renderNow).toHaveBeenCalledTimes(1);
  expect(route.visible).toBe(true);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("previews the next route once the viewer finishes the last step", async () => {
  const f = stillMap();
  f.state.window[0]!.map = sectorMap(12, 12, undefined, { sector: 724 });
  f.state.nav = buildWindowNav(f.state.window, 40);
  f.state.routeTarget = { sector: 724, x: 4, y: 4 };
  const steps = new Map([
    [
      "self",
      {
        from: { sector: 724, x: 3, y: 4 },
        to: f.state.routeTarget,
        startedAt: 1000,
      },
    ],
  ]);
  f.state.motionSteps = steps;
  const scene = await createWorldTravelScene(f.options);
  const tile = scene.sectors.get(724)!.grid.getHex({ col: 6, row: 4 })!;
  const at = worldGroundPoint(tile, tile.width);
  f.game.rayAt.mockReturnValue(
    new Raycaster(new Vector3(at.x, 100, at.z), new Vector3(0, -1, 0)),
  );
  f.game.canvas.dispatchEvent(new MouseEvent("pointermove"));
  f.advance(1000);
  const route = f.game.scene.children.find((child) => child instanceof Line)!;
  expect(route.visible).toBe(false);
  steps.delete("self");
  f.game.canvas.dispatchEvent(new MouseEvent("pointermove"));
  f.advance(1500);
  expect(route.visible).toBe(true);
  f.game.canvas.dispatchEvent(new MouseEvent("pointerleave"));
  expect(route.visible).toBe(false);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("picks promptly and sleeps while the final footing waits to be shared", async () => {
  vi.useFakeTimers();
  try {
    const f = stillMap();
    f.state.thirdPerson = true;
    f.state.users = [
      { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
    ] as TravelSnapshot["users"];
    const onFooting = vi.fn();
    const scene = await createWorldTravelScene({ ...f.options, onFooting });
    const clock = vi.spyOn(performance, "now");
    let time = 1000;
    let frame = 0;
    const advanceTo = (end: number) => {
      while (time < end) {
        const now = 1000 + Math.round((frame++ * 1000) / 60);
        clock.mockReturnValue(now);
        vi.advanceTimersByTime(now - time);
        time = now;
        f.advance(now);
      }
    };
    const target = { sector: 724, col: 4, row: 4, x: 0.2, z: 0 };
    advanceTo(1183);
    scene.walker.aim({ ...target, x: 0.1 });
    advanceTo(1350);
    scene.walker.aim(target);
    advanceTo(1450);
    expect(scene.walker.point()).toEqual(target);
    f.game.renderNow.mockClear();
    f.game.canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 42 }));
    advanceTo(1550);
    expect(f.game.rayAt).toHaveBeenLastCalledWith(
      expect.objectContaining({ clientX: 42 }),
    );
    advanceTo(2283);
    expect(onFooting).toHaveBeenCalledTimes(1);
    advanceTo(2600);
    expect(onFooting).toHaveBeenCalledTimes(2);
    expect(onFooting).toHaveBeenLastCalledWith(target);
    expect(f.game.renderNow).toHaveBeenCalledTimes(1);
    expect(f.options.onError).not.toHaveBeenCalled();
    scene.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it.each([false, true])(
  "picks the last pointer move after walking unless the pointer left (left %s)",
  async (left) => {
    const f = stillMap();
    f.state.thirdPerson = true;
    f.state.users = [
      { userId: "self", longitude: 4, latitude: 4, status: "AWAKE" },
      { userId: "other", longitude: 4, latitude: 8, status: "AWAKE" },
    ] as TravelSnapshot["users"];
    const onFooting = vi.fn();
    const scene = await createWorldTravelScene({ ...f.options, onFooting });
    f.advance(1000);
    f.advance(1100);
    const proxy = f.game.scene
      .getObjectsByProperty("isMesh", true)
      .find((mesh) => mesh.userData.actorKey === "user:other")!;
    const ray = new Raycaster();
    vi.spyOn(ray, "intersectObjects").mockReturnValue([
      { object: proxy, distance: 1, point: new Vector3() },
    ]);
    f.game.rayAt.mockReturnValue(ray);
    const move = (clientX: number) =>
      f.game.canvas.dispatchEvent(
        Object.assign(new MouseEvent("pointermove", { clientX }), {
          pointerType: "mouse",
        }),
      );
    scene.walker.key("w");
    move(10);
    for (let time = 1200; time <= 1600; time += 100) f.advance(time);
    move(20);
    f.advance(1700);
    expect(f.game.rayAt).not.toHaveBeenCalled();
    if (left) f.game.canvas.dispatchEvent(new MouseEvent("pointerleave"));
    scene.walker.release(new KeyboardEvent("keyup", { key: "w" }));
    f.advance(1800);
    f.advance(1900);
    expect(onFooting).toHaveBeenCalledTimes(1);
    expect(f.game.rayAt).toHaveBeenCalledTimes(left ? 0 : 1);
    if (!left) {
      expect(f.game.rayAt).toHaveBeenLastCalledWith(
        expect.objectContaining({ clientX: 20 }),
      );
      expect(f.options.onActorHover).toHaveBeenLastCalledWith("user:other", "mouse");
    }
    expect(f.game.renderNow).toHaveBeenLastCalledWith(
      expect.objectContaining({ rate: 0 }),
    );
    expect(f.options.onError).not.toHaveBeenCalled();
    scene.dispose();
  },
);

it("reports empty ground on returning to the canvas from actor actions", async () => {
  const f = stillMap();
  f.state.users = [
    { userId: "other", longitude: 5, latitude: 4, status: "AWAKE" },
  ] as TravelSnapshot["users"];
  const scene = await createWorldTravelScene(f.options);
  f.game.camera.lookAt(f.game.controls.target);
  f.advance(1000);
  f.advance(1200);
  const ray = new Raycaster();
  const proxy = f.game.scene
    .getObjectsByProperty("isMesh", true)
    .find((mesh) => mesh.userData.actorKey === "user:other")!;
  vi.spyOn(ray, "intersectObjects")
    .mockReturnValueOnce([{ object: proxy, distance: 1, point: new Vector3() }])
    .mockReturnValue([]);
  f.game.rayAt.mockReturnValue(ray);
  const send = (type: string) =>
    f.game.canvas.dispatchEvent(
      Object.assign(new MouseEvent(type), { pointerType: "mouse" }),
    );
  send("pointermove");
  f.advance(1300);
  expect(f.options.onActorHover).toHaveBeenLastCalledWith("user:other", "mouse");
  send("pointerleave");
  expect(f.options.onActorHover).toHaveBeenLastCalledWith(null, null);
  scene.recenter();
  f.advance(1500);
  send("pointermove");
  f.advance(1700);
  expect(f.options.onActorHover).toHaveBeenLastCalledWith(null, "mouse");
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("removes a departed player when a snapshot wakes a still map just after pointer input", async () => {
  vi.useFakeTimers();
  try {
    const f = stillMap();
    f.state.users = [
      { userId: "other", longitude: 5, latitude: 4, status: "AWAKE" },
    ] as TravelSnapshot["users"];
    const scene = await createWorldTravelScene(f.options);
    f.game.camera.lookAt(f.game.controls.target);
    f.advance(1000);
    vi.advanceTimersByTime(250);
    f.advance(1200);
    f.game.canvas.dispatchEvent(new MouseEvent("pointermove"));
    f.advance(1300);
    expect(scene.actorBounds("user:other")).not.toBeNull();
    expect(f.game.renderNow).toHaveBeenLastCalledWith(
      expect.objectContaining({ rate: 0 }),
    );

    f.state.users = [];
    f.state.actorRevision++;
    vi.advanceTimersByTime(50);
    f.advance(1350);
    expect(scene.actorBounds("user:other")).toBeNull();
    expect(f.options.onError).not.toHaveBeenCalled();
    f.game.renderNow.mockClear();
    vi.advanceTimersByTime(3000);
    f.advance(4350);
    expect(f.game.renderNow).not.toHaveBeenCalled();
    scene.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it("keeps weather running independently when character animations are disabled", async () => {
  const f = fixture();
  f.game.visualEffects.spriteAnimations = false;
  f.state.weather = { kind: "rain", intensity: 1 };
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  const particles = f.game.scene.getObjectByName("weather-particles") as Mesh;
  expect(particles).toBeDefined();
  expect(particles.parent?.visible).toBe(true);
  f.game.renderNow.mockClear();
  f.advance(1100);
  expect(f.game.renderNow).toHaveBeenCalled();
  f.state.weather = { kind: "clear", intensity: 0 };
  scene.recenter();
  f.advance(1200);
  expect(particles.parent?.visible).toBe(false);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("keeps newly loaded foliage moving after its first draw on an otherwise still map", async () => {
  const f = fixture();
  f.state.weather = { kind: "clear", intensity: 0 };
  f.game.visualEffects.weather = true;
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  for (let time = 1100; time <= 5000; time += 100) f.advance(time);
  expect(f.game.renderNow).toHaveBeenLastCalledWith(
    expect.objectContaining({ rate: 0 }),
  );
  const geometry = new BoxGeometry(),
    material = new MeshStandardMaterial();
  const template = new Group();
  template.add(new Mesh(geometry, material));
  const batch = instanceWorldModel(template, [new Matrix4()], 16, 0.11);
  cleanups.push(() => {
    batch.dispose();
    geometry.dispose();
    material.dispose();
  });
  f.game.scene.add(batch.container);
  const leaf = batch.container.children[0] as Mesh;
  f.game.renderNow.mockImplementation(() =>
    leaf.onBeforeRender(
      {} as WebGLRenderer,
      f.game.scene,
      f.game.camera,
      geometry,
      material,
      new Group(),
    ),
  );
  scene.recenter();
  f.advance(5100);
  expect(f.game.renderNow).toHaveBeenLastCalledWith(
    expect.objectContaining({ rate: 0 }),
  );
  // The draw binds foliage only after the current frame has sampled its cadence.
  await Promise.resolve();
  f.game.renderNow.mockClear();
  f.advance(5200);
  expect(f.game.renderNow).toHaveBeenCalled();
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("keeps newly loaded water moving after its first draw on an otherwise still map", async () => {
  const f = fixture();
  f.state.weather = { kind: "clear", intensity: 0 };
  f.game.visualEffects.weather = true;
  const scene = await createWorldTravelScene(f.options);
  for (let time = 1000; time <= 5000; time += 100) f.advance(time);
  expect(f.game.renderNow).toHaveBeenLastCalledWith(
    expect.objectContaining({ rate: 0 }),
  );
  const grid = createHexGrid(40, 1, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean");
    tile.terrace = -1;
    tile.level = 0.5;
    return tile;
  });
  const terrain = createWorldTerrainMesh(buildWorldTerrain(grid));
  cleanups.push(terrain.dispose);
  f.game.scene.add(terrain.container);
  const water = terrain.container.getObjectByName("world-water") as Mesh;
  const material = water.material as MeshStandardMaterial;
  f.game.renderNow.mockImplementation(() =>
    material.onBeforeRender(
      {} as WebGLRenderer,
      f.game.scene,
      f.game.camera,
      water.geometry,
      water,
      new Group(),
    ),
  );
  scene.recenter();
  f.advance(5100);
  await Promise.resolve();
  f.game.renderNow.mockClear();
  f.advance(5200);
  expect(f.game.renderNow).toHaveBeenCalled();
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("keeps the light travelling east to west and fills shade when direct sun fades", async () => {
  const f = fixture();
  f.state.weather = { kind: "clear", intensity: 0 };
  const scene = await createWorldTravelScene(f.options);
  const { sun, ambient } = f.game.lighting;
  const advance = (frame: number, phase: number) => {
    f.state.lightDate = new Date(WORLD_DAY_SECONDS * 1000 * phase);
    scene.recenter();
    f.advance(frame * 1000);
    return sun.position.clone().sub(sun.target.position).normalize();
  };
  expect(advance(1, 0.1).x).toBeGreaterThan(0);
  expect(advance(2, 0.9).x).toBeLessThan(0);
  const noon = advance(3, 0.5);
  expect(noon.z).toBeGreaterThan(0);
  expect(noon.y).toBeGreaterThan(0.5);
  const key = sun.intensity;
  const fill = ambient.intensity;
  f.state.weather = { kind: "rain", intensity: 1 };
  advance(4, 0.5);
  expect(sun.intensity).toBeLessThan(key);
  expect(ambient.intensity / sun.intensity).toBeGreaterThan(fill / key);
  f.game.visualEffects.sunlight = false;
  f.state.weather = { kind: "clear", intensity: 0 };
  advance(5, 0.5);
  expect(sun.intensity).toBe(0);
  expect(ambient.intensity).toBeGreaterThan(fill);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(false);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("keeps moon shadows on Auto and honours the shadow switch without recreating the world", async () => {
  const f = fixture();
  const scene = await createWorldTravelScene(f.options);
  f.advance(1000);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(true);
  f.state.lightDate = new Date(WORLD_DAY_SECONDS * 1000 * 1.5);
  scene.recenter();
  f.advance(2000);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(true);
  f.game.visualEffects.shadows = false;
  scene.recenter();
  f.advance(2500);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(false);
  f.game.visualEffects.shadows = true;
  f.state.lightDate = null;
  scene.recenter();
  f.advance(3000);
  expect(f.game.setShadows).toHaveBeenLastCalledWith(true);
  expect(f.options.onError).not.toHaveBeenCalled();
  scene.dispose();
});

it("keeps edited water level and unfrozen in both sector previews and travel", async () => {
  const f = fixture();
  const center = f.state.window[0]!;
  center.map = sectorMap(
    12,
    12,
    (x) => ({ terrain: x === 5 ? "ice" : x === 6 ? "ocean" : "snow" }),
    { sector: center.sector },
  );
  f.state.terrains.set("ice", {
    ...BUILTIN_TERRAINS_BY_KEY.get("ice")!,
    isWater: true,
  });
  f.state.terrains.set("ocean", {
    ...BUILTIN_TERRAINS_BY_KEY.get("ocean")!,
    textureUrl: "custom-ocean.webp",
  });
  const scene = await createWorldTravelScene(f.options);
  const preview = await sectors.createWorldSector({
    signal: f.options.signal,
    data: {
      ...center,
      decorationAssets: f.state.decorations,
      terrainRegistry: f.state.terrains,
    },
  });
  for (const grid of [scene.sectors.get(center.sector)!.grid, preview.grid]) {
    for (const col of [5, 6])
      expect(grid.getHex({ col, row: 5 })).toMatchObject({ terrace: 0, frozen: false });
  }
  scene.dispose();
});

it("refreshes both sides of a grass and ice seam when the neighbouring map changes", async () => {
  const f = fixture();
  f.options.lightLayout = true;
  f.state.terrains.set("ice", BUILTIN_TERRAINS_BY_KEY.get("ice")!);
  const east = entry(725, 1, 0);
  f.state.window.push(east);
  const setTerrain = (sector: TravelWindowEntry, terrain: "ice" | "ground") => {
    sector.map = sectorMap(12, 12, () => ({ terrain }), { sector: sector.sector });
  };
  for (const sector of f.state.window) setTerrain(sector, "ground");
  const scene = await createWorldTravelScene(f.options);
  const blended = (id: number) => {
    const mesh = scene.sectors
      .get(id)!
      .model.terrain.container.getObjectByName("world-terrain") as Mesh;
    const tint = mesh.geometry.getAttribute("transition");
    return tint.array.some((value, i) => i % 4 === 3 && value === 255);
  };
  expect(blended(724)).toBe(false);
  const original = scene.sectors.get(724)!.model;
  const shade = original.terrain.shade;
  setTerrain(east, "ice");
  await scene.updateWindow();
  expect(blended(724)).toBe(true);
  expect(blended(725)).toBe(true);
  expect(scene.sectors.get(724)!.model).toBe(original);
  expect(original.terrain.shade).toBe(shade);
  const model = scene.sectors.get(724)!.model;
  await scene.updateWindow();
  expect(scene.sectors.get(724)!.model).toBe(model);
  f.state.window.pop();
  await scene.updateWindow();
  expect(blended(724)).toBe(false);
  scene.dispose();
});

it("opens the current sector before neighbours finish and coalesces their updates without changing camera scale", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1, 0), entry(652, 0, 1));
  const hold = deferred();
  const entered = deferred();
  const original = sectors.createWorldSector;
  const loading = vi
    .spyOn(sectors, "createWorldSector")
    .mockImplementation(async (options) => {
      if (options.data.sector === 725) {
        entered.resolve();
        await hold.promise;
      }
      return original(options);
    });
  const scene = await createWorldTravelScene(f.options);
  expect(f.options.onReady).toHaveBeenCalledTimes(1);
  expect(scene.sectors.has(724)).toBe(true);
  expect(scene.sectors.has(725)).toBe(false);
  const first = scene.updateWindow();
  expect(scene.updateWindow()).toBe(first);
  expect(scene.updateWindow()).toBe(first);
  await entered.promise;
  expect(loading.mock.calls.filter(([o]) => o.data.sector === 725)).toHaveLength(1);
  // An unchanged presence refresh after the debounce must join the running build.
  const refreshed = scene.updateWindow();
  await new Promise((resolve) => setTimeout(resolve, 70));
  hold.resolve();
  await Promise.all([first, refreshed]);
  expect(loading.mock.calls.filter(([o]) => o.data.sector === 725)).toHaveLength(1);
  expect(scene.sectors.get(725)?.model.container.position.x).toBeGreaterThan(
    scene.sectors.get(724)!.model.container.position.x,
  );
  expect(scene.sectors.get(652)?.model.container.position.z).toBeLessThan(
    scene.sectors.get(724)!.model.container.position.z,
  );
  expect(f.game.fit).toHaveBeenCalledTimes(1);
  expect(f.game.fit.mock.calls[0]![0].getSize(new Vector3()).toArray()).toEqual([
    72, 5, 72,
  ]);
  expect(f.game.camera.zoom).toBe(2.4);
  scene.dispose();
});

it("reports readiness when a loading neighbour becomes the active sector", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1));
  const hold = deferred();
  const entered = deferred();
  const original = sectors.createWorldSector;
  vi.spyOn(sectors, "createWorldSector").mockImplementation(async (options) => {
    if (options.data.sector === 725) {
      entered.resolve();
      await hold.promise;
    }
    return original(options);
  });
  const scene = await createWorldTravelScene(f.options);
  const loading = scene.updateWindow();
  await entered.promise;
  expect(f.options.onReady).toHaveBeenCalledTimes(1);
  f.options.getSnapshot = () => ({ ...f.state, sector: 725, col: 0, row: 5 });
  hold.resolve();
  await loading;
  expect(scene.sectors.has(725)).toBe(true);
  expect(f.options.onReady).toHaveBeenCalledTimes(2);
  scene.dispose();
});

it("presents neighbouring ground and continues streaming past slow scenery", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1, 0), entry(652, 0, 1));
  const scene = await createWorldTravelScene(f.options);
  const plants = emptyScenery();
  const hold = deferred<typeof plants>();
  const other = deferred();
  const original = scenery.createWorldScenery;
  vi.spyOn(scenery, "createWorldScenery")
    .mockReturnValueOnce(hold.promise)
    .mockImplementationOnce(async (...args) => {
      other.resolve();
      return original(...args);
    });
  const ready = scene.updateWindow();
  await other.promise;
  const terrain = () =>
    f.game.scene.children.filter((root) => root.getObjectByName("world-terrain"));
  const visible = terrain();
  expect(visible).toHaveLength(3);
  expect(scene.sectors.size).toBeLessThan(3);
  hold.resolve(plants);
  await ready;
  expect(scene.sectors.size).toBe(3);
  expect(terrain().every((root) => visible.includes(root))).toBe(true);
  scene.dispose();
});

it("yields between local meshes and skips the remaining neighbours on disposal", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1, 0), entry(652, 0, 1), entry(723, -1, 0));
  const scene = await createWorldTravelScene(f.options);
  let time = performance.now();
  vi.spyOn(performance, "now").mockImplementation(() => time);
  const original = terrain.buildWorldTerrain;
  const build = vi.spyOn(terrain, "buildWorldTerrain").mockImplementation((...args) => {
    time += 10;
    setTimeout(() => f.controller.abort(), 0);
    return original(...args);
  });
  await scene.updateWindow();
  expect(build).toHaveBeenCalledTimes(1);
  expect(f.options.onError).not.toHaveBeenCalled();
});

it("loads terrain across the closest edges first even before a crossing recentres", async () => {
  const f = fixture();
  f.state.window.push(
    entry(723, -1, 0),
    entry(652, 0, 1),
    entry(653, 1, 1),
    entry(725, 1, 0),
  );
  f.state.sector = 725;
  f.state.col = 0;
  f.state.row = 11;
  const loading = vi.spyOn(sectors, "createWorldSector");
  const scene = await createWorldTravelScene(f.options);
  await scene.updateWindow();
  expect(loading.mock.calls.map(([o]) => o.data.sector)).toEqual([
    725, 724, 653, 652, 723,
  ]);
  scene.dispose();
});

it("releases a superseded neighbour even when its model completes after the latest window", async () => {
  const f = fixture();
  f.state.window.push(entry(725, 1, 0));
  const hold = deferred();
  const entered = deferred();
  const original = sectors.createWorldSector;
  let obsolete: Awaited<ReturnType<typeof original>> | undefined;
  let oldSignal: AbortSignal | undefined;
  vi.spyOn(sectors, "createWorldSector").mockImplementation(async (options) => {
    const model = await original(options);
    if (options.data.sector === 725) {
      oldSignal = options.signal;
      obsolete = model;
      vi.spyOn(model, "dispose");
      entered.resolve();
      await hold.promise;
    }
    return model;
  });
  const scene = await createWorldTravelScene(f.options);
  const old = scene.updateWindow();
  await entered.promise;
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

it("releases completed roads and late scenery once when a sector load is cancelled", async () => {
  const controller = new AbortController();
  const paths = { container: new Group(), heightAt: () => 0, dispose: vi.fn() };
  const ready = Promise.resolve(paths);
  vi.spyOn(roads, "createWorldRoads").mockReturnValue(ready);
  const plants = emptyScenery();
  vi.spyOn(plants, "dispose");
  const hold = deferred<typeof plants>();
  vi.spyOn(scenery, "createWorldScenery").mockReturnValue(hold.promise);
  const pending = sectors.createWorldSector({
    signal: controller.signal,
    data: { ...entry(), decorationAssets: new Map(), terrainRegistry: new Map() },
  });
  await ready;
  controller.abort();
  hold.resolve(plants);
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(plants.dispose).toHaveBeenCalledTimes(1);
  expect(paths.dispose).toHaveBeenCalledTimes(1);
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

it("reports physical tile corners after camera movement, follows conversation focus and clears overlays on disposal", async () => {
  const f = fixture();
  f.game.canvas.getBoundingClientRect = () =>
    ({ left: 80, top: 100, width: 800, height: 600 }) as DOMRect;
  const anchors = createMapAnchors();
  const scene = await createWorldTravelScene({ ...f.options, anchors });
  const anchor = { kind: "tile", sector: 724, x: 6, y: 4 } as const;
  const listener = vi.fn();
  anchors.follow("lesson", anchor, listener);
  f.advance(1000);
  const first = anchors.pointOf("lesson")!;
  expect(first.width).toBe(800);
  expect(first.height).toBe(600);
  const tile = scene.sectors.get(724)!.grid.getHex({ col: 6, row: 4 })!;
  const corner = worldGroundPoint(tile.corners[0]!, tile.width);
  const screen = new Vector3(corner.x, worldGroundHeight(tile), corner.z).project(
    f.game.camera,
  );
  expect(first.polygon?.[0]?.x).toBeCloseTo((screen.x + 1) * 400);
  expect(first.polygon?.[0]?.y).toBeCloseTo((1 - screen.y) * 300);
  f.state.cameraFocus = anchor;
  scene.recenter();
  for (let frame = 0; frame < 60; frame++) f.advance(2000 + frame * 100);
  const ownTile = scene.sectors.get(724)!.grid.getHex({ col: 4, row: 4 })!;
  const own = worldGroundPoint(ownTile, ownTile.width);
  const focus = worldGroundPoint(tile, tile.width);
  expect(f.game.controls.target.x).toBeCloseTo((own.x + focus.x) / 2, 3);
  expect(f.game.controls.target.z).toBeCloseTo((own.z + focus.z) / 2, 3);
  expect(f.game.controls.target.y).toBeCloseTo(
    (worldGroundHeight(ownTile) + worldGroundHeight(tile) + 0.95) / 2,
    3,
  );
  expect(listener.mock.calls.length).toBeGreaterThan(1);
  scene.dispose();
  expect(anchors.pointOf("lesson")).toBeNull();
});

it("widens a guided view to include the player and a distant destination without saving automatic zoom", async () => {
  const f = fixture();
  f.game.canvas.getBoundingClientRect = () =>
    ({ left: 80, top: 100, width: 800, height: 600 }) as DOMRect;
  const scene = await createWorldTravelScene(f.options);
  const changed = f.game.controls.addEventListener.mock.calls.find(
    ([event]) => event === "change",
  )?.[1];
  f.game.controls.update.mockImplementation(() => changed?.());
  f.game.camera.lookAt(f.game.controls.target);
  f.state.cameraFocus = { kind: "tile", sector: 724, x: 11, y: 10 };
  for (let frame = 0; frame < 60; frame++) f.advance(1000 + frame * 100);
  expect(f.game.camera.zoom).toBeLessThan(f.options.initialZoom);
  const grid = scene.sectors.get(724)!.grid;
  for (const [col, row] of [
    [4, 4],
    [11, 10],
  ]) {
    const tile = grid.getHex({ col: col!, row: row! })!;
    const p = worldGroundPoint(tile, tile.width);
    for (const height of [0, 1.9]) {
      const screen = new Vector3(p.x, worldGroundHeight(tile) + height, p.z).project(
        f.game.camera,
      );
      expect(Math.abs(screen.x)).toBeLessThan(0.9);
      expect(Math.abs(screen.y)).toBeLessThan(0.9);
    }
  }
  const wide = f.game.camera.zoom;
  f.state.cameraFocus = { kind: "tile", sector: 724, x: 5, y: 4 };
  scene.recenter();
  for (let frame = 0; frame < 60; frame++) f.advance(7000 + frame * 100);
  expect(f.game.camera.zoom).toBeGreaterThan(wide);
  expect(f.game.camera.zoom).toBe(f.options.initialZoom);
  f.game.camera.zoom = 1.8;
  f.game.camera.updateProjectionMatrix();
  changed?.();
  f.state.cameraFocus = { kind: "tile", sector: 724, x: 11, y: 10 };
  for (let frame = 0; frame < 60; frame++) f.advance(13000 + frame * 100);
  expect(f.game.camera.zoom).toBeLessThan(1.8);
  f.state.cameraFocus = null;
  scene.recenter();
  for (let frame = 0; frame < 60; frame++) f.advance(19000 + frame * 100);
  expect(f.game.camera.zoom).toBe(1.8);
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(f.options.onZoom).toHaveBeenCalledTimes(1);
  expect(f.options.onZoom).toHaveBeenCalledWith(1.8);
  scene.dispose();
});

it("keeps an objective's highlighted hex on its walk destination when the camera rotates", async () => {
  const f = fixture();
  f.game.canvas.getBoundingClientRect = () =>
    ({ left: 80, top: 100, width: 800, height: 600 }) as DOMRect;
  vi.spyOn(billboards, "loadWorldBillboard").mockImplementation(async () => ({
    sprite: new Sprite(),
    dispose: vi.fn(),
  }));
  f.state.viewer = viewerWithRescueQuest(f.state, 6, 4);
  const anchors = createMapAnchors();
  const scene = await createWorldTravelScene({ ...f.options, anchors });
  anchors.follow("objective", { kind: "objective" }, vi.fn());
  anchors.follow("story", { kind: "actor", key: "quest:rescue:ridge" }, vi.fn());
  anchors.follow("tile", { kind: "tile", sector: 724, x: 6, y: 4 }, vi.fn());
  const entry = scene.sectors.get(724)!;
  for (const [index, offset] of [
    new Vector3(30, 40, 35),
    new Vector3(-35, 40, 25),
  ].entries()) {
    f.game.camera.position.copy(f.game.controls.target).add(offset);
    f.game.camera.lookAt(f.game.controls.target);
    f.advance(1000 + index * 100);
    const point = anchors.pointOf("objective")!;
    expect(point.polygon).toHaveLength(6);
    const tile = anchors.pointOf("tile")!;
    expect(point.polygon).toEqual(tile.polygon);
    expect(point.foot).toBeCloseTo(tile.foot);
    expect(point.top).toBeLessThan(tile.top);
    expect(anchors.pointOf("story")?.polygon).toEqual(point.polygon);
    const rect = anchoredRect(point, TILE_HEX_BOX);
    const ray = new Raycaster();
    ray.setFromCamera(
      new Vector2(
        ((rect.left + rect.width / 2) / point.width) * 2 - 1,
        1 - ((rect.top + rect.height / 2) / point.height) * 2,
      ),
      f.game.camera,
    );
    expect(entry.model.terrain.pick(ray)).toMatchObject({ col: 6, row: 4 });
  }
  scene.dispose();
  expect(anchors.pointOf("objective")).toBeNull();
});

it.each([false, true])(
  "reports the guided sprite's screen top in CSS pixels (perspective %s)",
  async (perspective) => {
    const f = stillMap();
    f.state.thirdPerson = perspective;
    f.state.viewer = viewerWithRescueQuest(f.state, 4, 3);
    f.state.cameraFocus = { kind: "objective" };
    const { canvas } = f.game;
    canvas.width = 780;
    canvas.height = 1320;
    Object.defineProperties(canvas, {
      clientWidth: { value: 390 },
      clientHeight: { value: 660 },
    });
    canvas.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 390, height: 660 }) as DOMRect;
    const anchors = createMapAnchors();
    const scene = await createWorldTravelScene({ ...f.options, anchors });
    anchors.follow("exam", { kind: "objective" }, vi.fn());
    f.game.camera.lookAt(f.game.controls.target);
    f.advance(1000);
    await Promise.resolve();
    f.advance(1200);
    const marker = f.game.scene
      .getObjectsByProperty("isMesh", true)
      .find((mesh) => mesh.userData.actorKey === "quest:rescue:ridge")!;
    const image = marker.parent!.children.find((child) => child instanceof Sprite)!;
    const camera = perspective
      ? (f.game.setPerspective.mock.lastCall![0] as PerspectiveCamera)
      : f.game.camera;
    image.scale.y = 1.8;
    for (const [index, centre] of [0, 0.5].entries()) {
      image.center.y = centre;
      scene.recenter();
      f.advance(1400 + index * 200);
      const height = image.getWorldScale(new Vector3()).y * (1 - centre);
      const top = image
        .getWorldPosition(new Vector3())
        .add(new Vector3(0, height, 0).applyQuaternion(camera.quaternion))
        .project(camera);
      expect(anchors.pointOf("exam")!.top).toBeCloseTo((1 - top.y) * 330);
    }
    scene.dispose();
  },
);

it("keeps the guided image above a roof for the same taps as its highlight", async () => {
  const f = stillMap();
  f.state.viewer = viewerWithRescueQuest(f.state, 6, 4);
  const scene = await createWorldTravelScene(f.options);
  f.game.camera.lookAt(f.game.controls.target);
  f.advance(1000);
  await Promise.resolve();
  f.advance(1200);
  const marker = f.game.scene
    .getObjectsByProperty("isMesh", true)
    .find((mesh) => mesh.userData.actorKey === "quest:rescue:ridge")!;
  const image = marker.parent!.children.find((child) => child instanceof Sprite)!;
  const roof = new Group();
  roof.userData.structureId = "hall";
  const ray = new Raycaster();
  const entrance = { object: roof, distance: 1, point: new Vector3() };
  const pin = { object: marker, distance: 2, point: new Vector3() };
  const hit = vi.spyOn(ray, "intersectObjects").mockReturnValue([entrance, pin]);
  f.game.rayAt.mockReturnValue(ray);
  const tap = () => {
    for (const type of ["pointerdown", "pointerup"])
      f.game.canvas.dispatchEvent(
        Object.assign(new MouseEvent(type), { pointerId: 1, pointerType: "touch" }),
      );
    return f.options.onTap.mock.lastCall?.[0];
  };
  const normal = () => {
    expect(image.material.depthTest).toBe(true);
    expect(image.material.depthWrite).toBe(true);
    expect(image.renderOrder).toBe(0);
    expect(tap()).toMatchObject({ actor: null, structureId: "hall" });
  };
  normal();
  f.state.cameraFocus = { kind: "objective" };
  scene.recenter();
  f.advance(1400);
  expect(image.material.depthTest).toBe(false);
  expect(image.material.depthWrite).toBe(false);
  expect(image.renderOrder).toBeGreaterThan(roof.renderOrder);
  expect(tap()).toMatchObject({ actor: { questId: "rescue" }, structureId: null });
  expect(hit.mock.lastCall?.[0]).toContain(marker);
  hit.mockReturnValueOnce([entrance]);
  expect(tap()).toMatchObject({ actor: null, structureId: "hall" });
  f.state.cameraFocus = { kind: "tile", sector: 724, x: 6, y: 4 };
  scene.recenter();
  f.advance(1600);
  normal();
  f.state.cameraFocus = { kind: "objective" };
  scene.recenter();
  f.advance(1800);
  expect(image.material.depthTest).toBe(false);
  f.state.sector = 725;
  hit.mockReturnValue([entrance]);
  expect(tap()).toMatchObject({ actor: null, structureId: "hall" });
  expect(hit.mock.lastCall?.[0]).not.toContain(marker);
  scene.recenter();
  f.advance(2000);
  normal();
  expect(hit.mock.lastCall?.[0]).not.toContain(marker);
  scene.dispose();
});

it("checks physical scenery in front of a standing character rather than an aggregate cell box", async () => {
  const f = fixture();
  const scene = await createWorldTravelScene(f.options);
  await scene.sceneryReady();
  const entry = scene.sectors.get(724)!;
  const tile = entry.grid.getHex({ col: 4, row: 4 })!;
  const ground = worldGroundPoint(tile, tile.width);
  f.game.camera.lookAt(f.game.controls.target);
  f.game.camera.updateMatrixWorld(true);
  expect(scene.isTileCovered(724, { x: 4, y: 4 })).toBe(false);
  const target = new Vector3(ground.x, worldGroundHeight(tile) + 0.9, ground.z);
  const direction = new Vector3();
  f.game.camera.getWorldDirection(direction);
  const blocker = new Mesh(new BoxGeometry(2, 2, 2), new MeshBasicMaterial());
  blocker.position.copy(target).addScaledVector(direction, -5);
  entry.model.scenery.container.add(blocker);
  expect(scene.isTileCovered(724, { x: 4, y: 4 })).toBe(true);
  expect(scene.isTileCovered(724, { x: 4, y: 4 }, "footing")).toBe(false);
  blocker.position.addScaledVector(direction, 10);
  expect(scene.isTileCovered(724, { x: 4, y: 4 })).toBe(false);
  blocker.geometry.dispose();
  blocker.geometry = new BoxGeometry(0.2, 0.2, 0.2);
  // A projecting eave can hide the knees while leaving the feet and chest visible.
  blocker.position
    .set(ground.x, worldGroundHeight(tile) + 0.5, ground.z)
    .addScaledVector(direction, -5);
  entry.model.structures.container.add(blocker);
  expect(scene.isTileCovered(724, { x: 4, y: 4 })).toBe(true);
  blocker.position
    .set(ground.x, worldGroundHeight(tile) + 0.1, ground.z)
    .addScaledVector(direction, -5);
  expect(scene.isTileCovered(724, { x: 4, y: 4 })).toBe(true);
  entry.model.terrain.container.add(blocker);
  expect(scene.isTileCovered(724, { x: 4, y: 4 })).toBe(true);
  blocker.geometry.dispose();
  blocker.material.dispose();
  scene.dispose();
});

it("keeps a visible tile centre clear of foundations and trunks when staging figures", async () => {
  const f = fixture();
  const scene = await createWorldTravelScene(f.options);
  const entry = scene.sectors.get(724)!;
  const at = { x: 4, y: 4 };
  const tile = entry.grid.getHex({ col: at.x, row: at.y })!;
  const ground = worldGroundPoint(tile, tile.width);
  expect(scene.isTileCovered(724, at)).toBe(false);
  vi.spyOn(entry.model.structures, "standingOffset").mockReturnValueOnce({
    x: 0.3,
    z: 0,
  });
  expect(scene.isTileCovered(724, at)).toBe(true);
  entry.model.scenery.trunks.add(
    [new Matrix4().makeTranslation(ground.x, 0, ground.z)],
    7,
  );
  expect(scene.isTileCovered(724, at)).toBe(true);
  expect(scene.isTileCovered(724, at, "footing")).toBe(true);
  scene.dispose();
});

it("projects and picks the local entrance even when a neighboring shrine shares its ID", async () => {
  const f = fixture();
  f.state.window = [entry(), entry(725, 1)];
  f.game.canvas.getBoundingClientRect = () =>
    ({ left: 80, top: 100, width: 800, height: 600 }) as DOMRect;
  const anchors = createMapAnchors();
  const scene = await createWorldTravelScene({ ...f.options, anchors });
  await scene.updateWindow();
  const id = "sector-shrine";
  const geometry = new BoxGeometry(2, 2, 2);
  const material = new MeshBasicMaterial();
  const add = (sector: number) => {
    const marker = new Mesh(geometry, material);
    marker.userData.structureId = id;
    marker.userData.structureIds = [id];
    const markers = scene.sectors.get(sector)!.markers;
    markers.add(marker);
    marker.position.copy(f.game.controls.target).sub(markers.position);
    return marker;
  };
  f.game.camera.lookAt(f.game.controls.target);
  const remote = add(725);
  anchors.follow("door", { kind: "structure", sector: 724, id }, vi.fn());
  f.advance(1000);
  expect(anchors.pointOf("door")).toBeNull();
  const local = add(724);
  f.advance(1150);
  const box = anchors.pointOf("door")!;
  const centre = local.getWorldPosition(new Vector3()).project(f.game.camera);
  expect(box.x).toBeCloseTo((1 + centre.x) * 400);
  expect(box.foot).toBeCloseTo((1 - centre.y) * 300);
  expect(box.tile).toBeGreaterThan(0);
  const tap = (mesh: Mesh) => {
    const ray = new Raycaster();
    vi.spyOn(ray, "intersectObjects").mockReturnValue([
      { object: mesh, point: new Vector3(), distance: 1 },
    ]);
    f.game.rayAt.mockReturnValue(ray);
    for (const type of ["pointerdown", "pointerup"])
      f.game.canvas.dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX: 400, clientY: 300, button: 0 }), {
          pointerId: 1,
          pointerType: "touch",
        }),
      );
    return f.options.onTap.mock.lastCall?.[0].structureId;
  };
  expect(tap(local)).toBe(id);
  expect(tap(remote)).toBeNull();
  scene.dispose();
  geometry.dispose();
  material.dispose();
});

it.each(["30", "60", "120"] as const)(
  "paces travel drags at %s fps on a 120 Hz display",
  async (frameRate) => {
    const f = fixture();
    f.game.detail = worldDetails("auto", { frameRate });
    vi.spyOn(renderingFrames, "minimumInterval").mockImplementation(
      (rate) => 1000 / rate - 1000 / 240,
    );
    f.state.weather = { kind: "clear", intensity: 0 };
    const scene = await createWorldTravelScene(f.options);
    try {
      f.advance(1000);
      for (let time = 1100; time <= 5000; time += 100) f.advance(time);
      expect(f.game.renderNow).toHaveBeenLastCalledWith(
        expect.objectContaining({ rate: 0 }),
      );
      f.game.renderNow.mockClear();
      for (let i = 0; i < 6; i++) {
        f.game.canvas.dispatchEvent(
          new MouseEvent("pointermove", { clientX: 400 + i, clientY: 300, buttons: 1 }),
        );
        f.advance(6000 + (i * 1000) / 120);
        expect(f.game.renderNow).toHaveBeenCalledTimes(
          1 + Math.floor((i * Number(frameRate)) / 120),
        );
      }
      expect(f.options.onError).not.toHaveBeenCalled();
    } finally {
      scene.dispose();
    }
  },
);

it("keeps a pan distinct from a tap even when it ends where it began", async () => {
  const f = fixture();
  f.game.canvas.getBoundingClientRect = () =>
    ({ left: 80, top: 100, width: 800, height: 600 }) as DOMRect;
  const scene = await createWorldTravelScene(f.options);
  const send = (type: string, x: number, pointerId = 1) =>
    f.game.canvas.dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX: x, clientY: 300, button: 0 }), {
        pointerId,
        pointerType: "touch",
      }),
    );
  f.advance(1000);
  send("pointerdown", 400);
  send("pointermove", 454);
  send("pointermove", 400);
  send("pointerup", 400);
  expect(f.options.onTap).not.toHaveBeenCalled();
  send("pointerdown", 400);
  send("pointerdown", 450, 2);
  send("pointercancel", 450, 2);
  send("pointerup", 400);
  expect(f.options.onTap).not.toHaveBeenCalled();
  send("pointerdown", 400);
  send("pointermove", 406);
  send("pointercancel", 406);
  send("pointerdown", 400);
  send("pointerup", 400);
  expect(f.options.onTap).toHaveBeenCalledTimes(1);
  scene.dispose();
});

it("keeps a guided map panned by the keyboard until recentered", async () => {
  const f = stillMap();
  const { camera, canvas, controls } = f.game;
  Object.defineProperties(canvas, {
    clientWidth: { value: 800 },
    clientHeight: { value: 600 },
  });
  const orbit = new OrbitControls(camera, canvas);
  orbit.target = controls.target;
  orbit.listenToKeyEvents(canvas);
  Object.assign(f.game, { controls: orbit });
  const scene = await createWorldTravelScene(f.options);
  try {
    f.advance(1000);
    const centre = orbit.target.clone();
    canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight" }));
    const panned = orbit.target.clone();
    expect(panned.distanceTo(centre)).toBeGreaterThan(0.1);
    f.advance(1100);
    expect(orbit.target.distanceTo(panned)).toBeLessThan(0.001);
    scene.recenter();
    f.advance(1200);
    expect(orbit.target.distanceTo(centre)).toBeLessThan(0.001);
  } finally {
    scene.dispose();
    orbit.dispose();
  }
});

it("retains camera follow after small finger movement and resumes it after a pan", async () => {
  const f = fixture();
  const scene = await createWorldTravelScene(f.options);
  const send = (type: string, x: number) =>
    f.game.canvas.dispatchEvent(
      new MouseEvent(type, { clientX: x, clientY: 300, button: 0 }),
    );
  let now = 1000;
  const settleCamera = () => {
    for (let i = 0; i < 30; i++) {
      now += 100;
      f.advance(now);
    }
  };
  settleCamera();
  const start = f.game.controls.target.clone();
  send("pointerdown", 400);
  send("pointermove", 403);
  send("pointerup", 403);
  expect(f.options.onTap).toHaveBeenCalledTimes(1);
  f.state.col = 6;
  settleCamera();
  const moved = f.game.controls.target.clone();
  expect(moved.distanceTo(start)).toBeGreaterThan(1);
  send("pointerdown", 400);
  send("pointermove", 440);
  send("pointerup", 440);
  f.state.col = 4;
  settleCamera();
  expect(f.game.controls.target.distanceTo(moved)).toBeLessThan(0.001);
  scene.recenter();
  settleCamera();
  expect(f.game.controls.target.distanceTo(start)).toBeLessThan(0.001);
  scene.dispose();
});

it.each(["distant", "medium", "full"] as const)(
  "requests the visible third-person viewer once with the %s limit",
  async (tier) => {
    const f = fixture();
    f.game.detail.models = tier;
    f.state.thirdPerson = true;
    f.state.col = 10;
    f.state.row = 2;
    f.state.users = [
      {
        userId: "self",
        longitude: 10,
        latitude: 2,
        status: "AWAKE",
        rank: "JONIN",
        experience: 0,
        allianceStatus: "NEUTRAL",
        curHealth: 100,
        maxHealth: 100,
        spriteAppearance: resolveSpriteAppearance({}),
      },
    ] as TravelSnapshot["users"];
    Object.defineProperties(f.game.canvas, {
      clientWidth: { value: 1280 },
      clientHeight: { value: 720 },
    });
    vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
      body: "female",
      hair: null,
      dyes: {},
      face: undefined,
      beard: undefined,
      attachments: [],
      marks: [],
      parts: [],
    });
    const load = vi.spyOn(field, "createTravelRig").mockImplementation(
      (_look, signal) =>
        new Promise<never>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), {
            once: true,
          }),
        ),
    );
    const scene = await createWorldTravelScene(f.options);
    f.advance(1000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    f.advance(1090);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.options.onError).not.toHaveBeenCalled();
    expect(load.mock.calls.map(([, , opt]) => opt.detail)).toEqual([tier]);
    scene.dispose();
  },
);
