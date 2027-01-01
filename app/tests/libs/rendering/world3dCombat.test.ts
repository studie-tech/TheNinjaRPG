import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  type Box3,
  BoxGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector3,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { hexGridHeightRatio } from "@/libs/hexgrid";
import { createMapAnchors } from "@/libs/mapAnchors";
import * as highlights from "@/libs/rendering/combatHighlights";
import { AMBIENT_FRAME_RATE, renderingFrames } from "@/libs/rendering/frameLoop";
import type { CombatSceneSnapshot } from "@/libs/rendering/scenes/combat";
import * as playback from "@/libs/rendering/scenes/combatPlayback";
import { createWorldCombatScene } from "@/libs/rendering/world3d/combat";
import * as fighters from "@/libs/rendering/world3d/combatActors";
import * as effects from "@/libs/rendering/world3d/combatEffects";
import * as feedback from "@/libs/rendering/world3d/combatFeedback";
import * as scenes from "@/libs/rendering/world3d/scene";
import * as scenery from "@/libs/rendering/world3d/scenery";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";
import { readVisualEffects, worldDetails } from "@/libs/visualEffects";
import {
  installBrowserGlobals,
  installMatchMedia,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
let mediaQuery: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  installBrowserGlobals({ events: [], resizeObserver: true });
  mediaQuery = installMatchMedia();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  mediaQuery.restore();
  restoreBrowserGlobals();
});

const fixture = () => {
  const state: CombatSceneSnapshot = {
    battle: makeCompleteBattle({
      id: "battle",
      version: 1,
      width: 8,
      height: 6,
      background: "ground",
      roundStartAt: new Date(),
      usersState: [
        makeBattleUser("attacker", { longitude: 2, latitude: 2, curHealth: 100 }),
        makeBattleUser("target", { longitude: 4, latitude: 2, curHealth: 100 }),
      ],
    }) as unknown as CombatSceneSnapshot["battle"],
    userId: "attacker",
    actions: [],
    timeDiff: 0,
    assets: [],
    requestedIds: new Set(),
    active: true,
    sound: true,
    volume: 0.4,
    showGridNumbers: false,
    showHexOutlines: false,
    inspect: true,
  };
  const camera = new OrthographicCamera(-20, 20, 15, -15, 0.1, 200);
  const target = new Vector3();
  const controls = {
    target,
    enabled: true,
    mouseButtons: {},
    touches: {},
    screenSpacePanning: true,
    minZoom: 0,
    maxZoom: 0,
    update: vi.fn(() => {
      camera.lookAt(target);
      camera.updateMatrixWorld(true);
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () =>
    ({ x: 0, y: 0, left: 0, top: 0, width: 640, height: 480 }) as DOMRect;
  const game = {
    canvas,
    camera,
    controls,
    scene: new Scene(),
    lighting: { sun: new DirectionalLight(), ambient: new HemisphereLight() },
    setPerspective: vi.fn((_camera: PerspectiveCamera) => {}),
    setShadows: vi.fn(),
    setOnChange: vi.fn(),
    setBeforeRender: vi.fn(),
    isActive: () => true,
    setPaused: vi.fn(),
    modelPixelRatio: 1,
    detail: worldDetails("auto", {}),
    visualEffects: readVisualEffects(),
    renderNow: vi.fn(),
    invalidate: vi.fn(),
    dispose: vi.fn(),
    resize: vi.fn(),
    rayAt: vi.fn(() => new Raycaster()),
    fit: vi.fn((bounds: Box3, offset: Vector3) => {
      target.copy(bounds.getCenter(new Vector3()));
      camera.position.copy(target).add(offset);
      controls.update();
    }),
  };
  vi.spyOn(scenes, "createWorldScene").mockReturnValue(
    game as unknown as ReturnType<typeof scenes.createWorldScene>,
  );
  let cue = 1;
  const actor = {
    records: new Map<
      string,
      {
        root: Group;
        art: Group;
        head: Vector3;
        modelRadius: number;
        hud: { visible: boolean };
      }
    >(),
    container: new Group(),
    sync: vi.fn(),
    dispose: vi.fn(),
    ready: vi.fn(async () => []),
    missingAssets: 0,
    proxies: () => [],
    hit: () => null,
    position: vi.fn((_: string): Vector3 | undefined => undefined),
    transform: vi.fn(),
    meterHeightPixels: () => 0,
    headPosition: () => new Vector3(3, 2, 4),
    hitDirection: () => ({ x: 1, z: 0 }),
    react: vi.fn(),
    cue: () => cue,
    snap: vi.fn(),
    isAnimating: () => false,
    update: vi.fn((_frame: { now: number; delta: number }) => false),
  };
  const createActors = vi
    .spyOn(fighters, "createWorldCombatActors")
    .mockReturnValue(
      actor as unknown as ReturnType<typeof fighters.createWorldCombatActors>,
    );
  const effect = {
    container: new Group(),
    sync: vi.fn(async () => {}),
    dispose: vi.fn(),
    animate: vi.fn(),
    hit: () => null,
    barrierHit: vi.fn<
      ReturnType<typeof effects.createWorldCombatEffects>["barrierHit"]
    >(() => undefined),
    projectilesArrived: () => true,
    isPlaying: () => false,
    clipFrameRate: () => 0,
    missingAssets: 0,
  };
  vi.spyOn(effects, "createWorldCombatEffects").mockReturnValue(effect);
  const numbers = {
    container: new Group(),
    shake: { x: 0, y: 0 },
    ready: async () => {},
    reset: vi.fn(),
    dispose: vi.fn(),
    active: () => 0,
    missingAssets: 0,
    show: vi.fn(),
    animate: vi.fn<ReturnType<typeof feedback.createWorldCombatFeedback>["animate"]>(),
  };
  vi.spyOn(feedback, "createWorldCombatFeedback").mockReturnValue(numbers);
  vi.spyOn(scenery, "instanceWorldScenery").mockImplementation(async () => ({
    container: new Group(),
    lanterns: [],
    sightLine: () => () => 1,
    trunks: createTreeTrunks(new Vector3()),
    updateCulling() {},
    dispose() {},
    missingAssets: 0,
  }));
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((callback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.spyOn(globalThis, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  const controller = new AbortController();
  cleanups.push(() => controller.abort());
  const options = {
    mount: document.createElement("div"),
    signal: controller.signal,
    getSnapshot: () => ({ ...state }),
    onError: vi.fn(),
    onTap: vi.fn(),
    onHover: vi.fn(),
    onPresent: vi.fn(),
    play: vi.fn(),
    initialZoom: 1,
    lightLayout: true,
  };
  const start = performance.now();
  const advance = (ms: number) => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(start + ms);
  };
  return {
    options,
    state,
    game,
    controller,
    createActors,
    actor,
    effect,
    numbers,
    advance,
    cue: (value: number) => {
      cue = value;
    },
  };
};

it("uses the outdoor night key and honors disabled day/night and sunlight independently", async () => {
  const f = fixture();
  f.state.lightDate = new Date(1350000);
  f.game.visualEffects.dayNight = true;
  f.game.visualEffects.sunlight = true;
  const field = await createWorldCombatScene(f.options);
  try {
    f.advance(100);
    const { sun, ambient } = f.game.lighting;
    expect(sun.color.b).toBeGreaterThan(sun.color.r);
    const night = sun.intensity;
    const sky = f.game.scene.background;
    if (!(sky instanceof Color)) throw new Error("Missing battlefield sky");
    const moon = sky.clone();
    f.game.visualEffects.dayNight = false;
    field.seek();
    f.advance(200);
    expect(sun.color.r).toBeGreaterThan(sun.color.b);
    expect(sun.intensity).toBeGreaterThan(night);
    expect(sky.g).toBeGreaterThan(moon.g);
    const fill = ambient.intensity;
    f.game.visualEffects.sunlight = false;
    field.seek();
    f.advance(300);
    expect(sun.intensity).toBe(0);
    expect(ambient.intensity).toBeGreaterThan(fill);
    expect(f.game.setShadows).toHaveBeenLastCalledWith(false);
  } finally {
    field.dispose();
  }
});

it("measures detached captures in magnified logical pixels until the canvas has layout", async () => {
  const f = fixture();
  const anchors = createMapAnchors();
  anchors.follow("tile", { kind: "tile", sector: 0, x: 2, y: 2 }, vi.fn());
  const { canvas, camera } = f.game;
  const attached = canvas.getBoundingClientRect;
  canvas.getBoundingClientRect = () => new DOMRect();
  const width = 1000;
  const height =
    width * hexGridHeightRatio(f.state.battle.width, f.state.battle.height);
  // A 2x display doubles the drawing buffer independently of sheet magnification.
  canvas.width = width * 2;
  canvas.height = height * 2;
  const field = await createWorldCombatScene({
    ...f.options,
    viewport: { width: 500, magnify: 2 },
    anchors,
  });
  try {
    const { pixelsPerMetre } = f.createActors.mock.lastCall![0];
    const scale = height / (camera.top - camera.bottom);
    expect(pixelsPerMetre?.()).toBeCloseTo(scale);
    await field.renderAt(0);
    expect(f.actor.update).toHaveBeenLastCalledWith(
      expect.anything(),
      f.state.userId,
      undefined,
      camera,
      scale,
    );
    expect(f.effect.animate.mock.lastCall![0].pixelsPerMetre).toBeCloseTo(scale);
    expect(f.numbers.animate.mock.lastCall![4]).toMatchObject({ width, height });
    expect(anchors.pointOf("tile")).toMatchObject({ width, height });

    canvas.getBoundingClientRect = attached;
    await field.renderAt(100);
    expect(pixelsPerMetre?.()).toBeCloseTo(480 / (camera.top - camera.bottom));
    expect(anchors.pointOf("tile")).toMatchObject({ width: 640, height: 480 });
  } finally {
    field.dispose();
  }
});

it("orbits a live world battle around the fighters and restores framing after manual zoom", async () => {
  const f = fixture();
  const { canvas } = f.game;
  Object.defineProperties(canvas, {
    clientWidth: { value: 640 },
    clientHeight: { value: 480 },
  });
  const anchors = createMapAnchors();
  anchors.follow("lesson", { kind: "tile", sector: 0, x: 1, y: 1 }, vi.fn());
  const field = await createWorldCombatScene({
    anchors,
    ...f.options,
    fillViewport: true,
    initialZoom: null,
  });
  try {
    const camera = f.game.setPerspective.mock.calls[0]?.[0];
    if (!(camera instanceof PerspectiveCamera))
      throw new Error("Missing sector camera");
    expect(f.createActors.mock.calls[0]?.[0].camera).toBe(camera);
    const centre = f.game.controls.target;
    for (const sign of [-1, 1]) {
      const root = new Group();
      root.position.copy(centre).add(new Vector3(3 * sign, 0, sign));
      f.actor.records.set(String(sign), {
        root,
        head: root.position.clone().add(new Vector3(0, 2, 0)),
        art: new Group(),
        modelRadius: 1,
        hud: { visible: true },
      });
    }
    f.advance(100);
    f.advance(200);
    const eye = camera.position.clone();
    for (const actor of f.actor.records.values()) {
      for (const point of [actor.root.position, actor.head]) {
        const projected = point.clone().project(camera);
        expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(1);
      }
    }
    const lesson = field.grid.getHex({ col: 1, row: 1 });
    if (!lesson) throw new Error("Missing lesson tile");
    const at = worldGroundPoint(lesson, lesson.width);
    const mark = new Vector3(at.x, worldGroundHeight(lesson), at.z);
    const checkMarker = () => {
      const expected = mark.clone().project(camera);
      expect(anchors.pointOf("lesson")?.x).toBeCloseTo((1 + expected.x) * 320);
      expect(anchors.pointOf("lesson")?.foot).toBeCloseTo((1 - expected.y) * 240);
    };
    checkMarker();
    field.setCameraTurn(1);
    f.advance(300);
    field.setCameraTurn(0);
    expect(camera.position.distanceTo(eye)).toBeGreaterThan(0.5);
    checkMarker();
    const turned = camera.position.clone();
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 300, cancelable: true }));
    f.advance(400);
    expect(camera.position.distanceTo(turned)).toBeGreaterThan(0.1);
    field.resetCamera();
    f.advance(500);
    f.advance(600);
    expect(camera.position.distanceTo(eye)).toBeLessThan(0.01);
    expect(f.options.onError).not.toHaveBeenCalled();
  } finally {
    field.dispose();
  }
});

it("zooms, orbits and refits the fighters while a recording is paused", async () => {
  const f = fixture();
  f.state.active = false;
  f.state.userId = "";
  f.state.recordedVersion = 2;
  f.state.replayActorId = "attacker";
  const onCameraChange = vi.fn();
  const field = await createWorldCombatScene({
    ...f.options,
    initialZoom: null,
    fillViewport: true,
    onCameraChange,
  });
  try {
    const camera = f.game.setPerspective.mock.calls[0]?.[0];
    if (!(camera instanceof PerspectiveCamera))
      throw new Error("Missing replay camera");
    const root = new Group();
    root.position.copy(f.game.controls.target);
    f.actor.records.set("attacker", {
      root,
      head: root.position.clone().add(new Vector3(0, 2, 0)),
      art: new Group(),
      modelRadius: 1,
      hud: { visible: true },
    });
    field.seek();
    f.advance(100);
    const eye = camera.position.clone();
    field.zoomBy(1.25);
    f.advance(200);
    expect(onCameraChange.mock.lastCall?.[0].zoom).toBeCloseTo(1.25);
    const zoomed = camera.position.clone();
    expect(zoomed.distanceTo(eye)).toBeGreaterThan(0.1);
    field.setCameraTurn(1);
    f.advance(300);
    field.setCameraTurn(0);
    expect(camera.position.distanceTo(zoomed)).toBeGreaterThan(0.1);
    field.resetCamera();
    f.advance(400);
    expect(onCameraChange.mock.lastCall?.[0].zoom).toBeCloseTo(1);
    expect(camera.position.distanceTo(eye)).toBeLessThan(0.01);
    expect(f.options.onError).not.toHaveBeenCalled();
  } finally {
    field.dispose();
  }
});

it("frames living fighters between the controls and respects manual zoom", async () => {
  const f = fixture();
  f.state.presentationTopInset = 36;
  f.state.presentationBottomInset = 24;
  const anchors = createMapAnchors();
  const field = await createWorldCombatScene({
    ...f.options,
    anchors,
    initialZoom: null,
  });
  try {
    const { camera, controls } = f.game;
    const centre = controls.target.clone();
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const eye = camera.position.clone().sub(centre);
    expect(Math.abs(eye.x)).toBeGreaterThan(0);
    expect(eye.y).toBeGreaterThan(0);
    expect(eye.z).toBeGreaterThan(0);
    const add = (id: string, x: number, y: number) => {
      const root = new Group();
      root.position.copy(centre).addScaledVector(up, y);
      root.position.addScaledVector(right, x);
      const head = root.position.clone().addScaledVector(up, 3);
      const fighter = {
        root,
        head,
        art: new Group(),
        modelRadius: 1.5,
        hud: { visible: true },
      };
      f.actor.records.set(id, fighter);
      return fighter;
    };
    const near = add("ally", -15, -9);
    const far = add("enemy", 15, 9);
    const hidden = add("hidden", 30, 30);
    hidden.root.visible = false;
    add("defeated", -30, -30).hud.visible = false;
    const seek = (ms: number) => {
      field.seek();
      f.advance(ms);
    };
    seek(100);
    const wide = camera.zoom;
    expect(wide).toBeGreaterThan(1);
    expect(wide).toBeLessThan(1.5);
    const head = far.head.clone().project(camera);
    const foot = near.root.position.clone().project(camera);
    expect((1 - head.y) * 240).toBeGreaterThan(36 + 16);
    expect(head.x + foot.x).toBeCloseTo(0);
    expect((1 + foot.y) * 240).toBeGreaterThanOrEqual(24);
    expect(Math.abs(head.x)).toBeLessThan(1);
    expect(Math.abs(foot.x)).toBeLessThan(1);
    const frame = controls.target.clone();
    // A lunge moves the artwork and the overhead meter, leaving both feet anchored.
    far.art.position.z = -3;
    far.head.z -= 3;
    seek(200);
    expect(controls.target.distanceTo(frame)).toBeLessThan(0.001);
    far.art.position.z = 0;
    far.head.z += 3;
    f.actor.records.delete("ally");
    seek(300);
    expect(camera.zoom).toBeGreaterThan(wide);
    expect(far.root.position.clone().project(camera).x).toBeCloseTo(0);
    expect(camera.zoom).toBeLessThanOrEqual(controls.maxZoom);
    const release = anchors.follow(
      "lesson",
      { kind: "tile", sector: 0, x: 0, y: 0 },
      vi.fn(),
    );
    seek(325);
    const lesson = field.grid.getHex({ col: 0, row: 0 })!;
    const at = worldGroundPoint(lesson, lesson.width);
    const marked = new Vector3(at.x, worldGroundHeight(lesson), at.z).project(camera);
    expect(Math.abs(marked.x)).toBeLessThan(1);
    expect(Math.abs(marked.y)).toBeLessThan(1);
    expect(Math.abs(far.head.clone().project(camera).x)).toBeLessThan(1);
    release();
    f.game.canvas.getBoundingClientRect = () =>
      ({ x: 0, y: 0, left: 0, top: 0, width: 332, height: 215 }) as DOMRect;
    f.actor.records.set("ally", near);
    seek(350);
    const compact = camera.zoom;
    expect(compact).toBeLessThan(1);
    expect(controls.minZoom).toBe(compact);
    expect((1 - far.head.clone().project(camera).y) * 107.5).toBeGreaterThan(36 + 10);
    expect((1 + near.root.position.clone().project(camera).y) * 107.5).toBeGreaterThan(
      24,
    );
    field.zoomBy(1.1);
    seek(400);
    expect(camera.zoom).toBeCloseTo(compact * 1.1);
  } finally {
    field.dispose();
  }
});

it("frames the public replay actor and target on zoomed seeks without granting control", async () => {
  const f = fixture();
  f.state.userId = "";
  f.state.recordedVersion = 2;
  f.state.replayActorId = "attacker";
  const field = await createWorldCombatScene(f.options);
  try {
    const centre = f.game.controls.target.clone();
    const actor = centre.clone().add(new Vector3(3, 0, 0));
    f.actor.position.mockImplementation((id) =>
      id === "attacker" ? actor : undefined,
    );
    f.state.active = false;
    field.zoomBy(3);
    f.advance(100);
    expect(f.game.controls.target.x).toBeCloseTo(actor.x);
    const target = field.grid.getHex({ col: 4, row: 2 })!;
    f.state.targetTiles = [target];
    field.seek();
    f.advance(200);
    expect(f.game.controls.target.x).toBeCloseTo(
      (actor.x + worldGroundPoint(target, target.width).x) / 2,
    );
    expect(f.state.userId).toBe("");
    f.state.battle.usersState[0]!.hidden = true;
    field.seek();
    f.advance(300);
    expect(f.game.controls.target.x).toBeCloseTo(centre.x);
    f.state.battle.usersState[0]!.hidden = false;
    field.resetCamera();
    field.seek();
    f.advance(400);
    expect(f.game.controls.target.x).toBeCloseTo(centre.x);
  } finally {
    field.dispose();
  }
});

it("keeps native targeting aligned with the session controlling a puppeted actor", async () => {
  const f = fixture(),
    plan = vi.spyOn(highlights, "combatHighlightPlan");
  f.state.battle.round = 2;
  f.state.battle.activeUserId = "attacker";
  f.state.battle.usersEffects = [
    makeEffect(
      "puppet",
      { power: 100, apControl: 50, rounds: 2 },
      {
        creatorId: "target",
        targetId: "attacker",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    ),
  ];
  f.state.viewer = {
    userId: "attacker",
    username: "Attacker",
    avatar: "",
    avatarLight: "",
  };
  const field = await createWorldCombatScene(f.options);
  try {
    f.advance(100);
    expect(plan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sessionUserId: "attacker",
        canUse: false,
      }),
    );
    f.state.viewer = { ...f.state.viewer, userId: "target" };
    f.advance(200);
    expect(plan).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sessionUserId: "target",
        canUse: true,
      }),
    );
  } finally {
    field.dispose();
  }
});

it("does not open a canvas for a viewport battle cancelled during terrain generation", async () => {
  const f = fixture();
  const scene = createWorldCombatScene({ ...f.options, fillViewport: true });
  f.controller.abort();
  await expect(scene).rejects.toBe(f.controller.signal.reason);
  expect(scenes.createWorldScene).not.toHaveBeenCalled();
  expect(f.createActors).not.toHaveBeenCalled();
});

it("keeps initial arrivals quiet, presents physical terrain and releases its owners on disposal", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  expect(f.effect.sync).toHaveBeenCalledWith(
    expect.objectContaining({ battle: f.state.battle }),
    true,
  );
  expect(f.game.renderNow).toHaveBeenCalledTimes(1);
  expect(field.grid.size).toBeGreaterThan(0);
  field.dispose();
  expect(f.game.dispose).toHaveBeenCalledTimes(1);
  expect(f.options.mount.childElementCount).toBe(0);
  expect(f.options.onError).not.toHaveBeenCalled();
});

it.each([
  ["30", true],
  ["60", true],
  ["120", true],
  ["30", false],
  ["60", false],
  ["120", false],
] as const)(
  "paces combat input at %s fps on a 120 Hz display (active: %j)",
  async (frameRate, active) => {
    const f = fixture();
    f.state.active = active;
    f.game.detail = worldDetails("auto", { frameRate });
    vi.spyOn(renderingFrames, "minimumInterval").mockImplementation(
      (rate) => 1000 / rate - 1000 / 240,
    );
    const field = await createWorldCombatScene(f.options);
    try {
      f.advance(100);
      const draws = f.game.renderNow.mock.calls.length;
      expect(f.game.renderNow).toHaveBeenLastCalledWith(
        expect.objectContaining({ rate: active ? AMBIENT_FRAME_RATE : 0 }),
      );
      for (let i = 1; i <= 8; i++) {
        if (i === 3) f.actor.update.mockReturnValue(true);
        f.game.canvas.dispatchEvent(
          new MouseEvent("pointermove", { clientX: 20 + i, clientY: 40 }),
        );
        field.zoomBy(1.01);
        f.advance(100 + (i * 1000) / 120);
        expect(f.game.renderNow).toHaveBeenCalledTimes(
          draws + Math.floor((i * Number(frameRate)) / 120),
        );
      }
      expect(f.game.renderNow).toHaveBeenLastCalledWith(
        expect.objectContaining({ rate: active ? Number(frameRate) : 0 }),
      );
      expect(f.game.camera.zoom).toBeCloseTo(1.01 ** 8);
      if (!active) {
        f.state.active = true;
        field.refresh();
        f.advance(200);
        expect(f.game.renderNow).toHaveBeenLastCalledWith(
          expect.objectContaining({ rate: Number(frameRate) }),
        );
      }
    } finally {
      field.dispose();
    }
  },
);

const orbitFixture = () => {
  const f = fixture();
  const { camera, canvas } = f.game;
  const orbit = new OrbitControls(camera);
  Object.defineProperties(canvas, {
    clientWidth: { value: 400 },
    clientHeight: { value: 300 },
  });
  orbit.domElement = canvas;
  orbit.target = f.game.controls.target;
  Object.assign(f.game, { controls: orbit });
  orbit.listenToKeyEvents(canvas);
  return { ...f, orbit, camera, canvas };
};

it("keeps a paused replay panned by the keyboard until a seek", async () => {
  const f = orbitFixture();
  const { orbit, canvas } = f;
  f.state.recordedVersion = 2;
  f.state.active = false;
  f.state.battle.width = 12;
  const field = await createWorldCombatScene({ ...f.options, initialZoom: 1.25 });
  try {
    f.advance(100);
    const centre = orbit.target.clone();
    canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight" }));
    const panned = orbit.target.clone();
    expect(panned.x).toBeGreaterThan(centre.x);
    f.advance(200);
    expect(orbit.target.x).toBeCloseTo(panned.x);
    orbit.keyPanSpeed = 1000;
    canvas.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight" }));
    f.advance(300);
    const bounds = f.game.fit.mock.calls[0]![0];
    const edge = bounds.clone().applyMatrix4(f.camera.matrixWorldInverse);
    expect(edge.max.x).toBeCloseTo(f.camera.right / f.camera.zoom);
    field.seek();
    f.advance(400);
    expect(orbit.target.x).toBeCloseTo(centre.x);
  } finally {
    field.dispose();
    orbit.dispose();
  }
});

it.each(["shiftKey", "ctrlKey", "metaKey"] as const)(
  "keeps a right-drag with %s within a paused replay's bounds",
  async (modifier) => {
    const f = orbitFixture();
    const { orbit, canvas } = f;
    f.state.recordedVersion = 2;
    f.state.active = false;
    f.state.battle.width = 12;
    canvas.setPointerCapture = vi.fn();
    canvas.releasePointerCapture = vi.fn();
    document.body.append(canvas);
    orbit.connect(canvas);
    const field = await createWorldCombatScene({ ...f.options, initialZoom: 1.25 });
    try {
      f.advance(100);
      const centre = orbit.target.clone();
      const drag = (type: string, clientX: number) =>
        canvas.dispatchEvent(
          new MouseEvent(type, { bubbles: true, clientX, button: 2, [modifier]: true }),
        );
      drag("pointerdown", 10);
      drag("pointermove", 350);
      drag("pointerup", 350);
      expect(orbit.target.x).toBeLessThan(centre.x);
      f.advance(200);
      const bounds = f.game.fit.mock.calls[0]![0];
      const edge = bounds.clone().applyMatrix4(f.camera.matrixWorldInverse);
      expect(edge.min.x).toBeCloseTo(f.camera.left / f.camera.zoom);
      expect(orbit.target.x).toBeLessThan(centre.x);
      f.state.active = true;
      f.state.settled = true;
      drag("pointerdown", 10);
      drag("pointerup", 10);
      expect(f.options.onTap).not.toHaveBeenCalled();
    } finally {
      field.dispose();
      orbit.dispose();
      canvas.remove();
    }
  },
);

it("keeps live pans on the rotated battlefield and recentres when the viewport fits", async () => {
  const f = orbitFixture();
  const { camera, canvas, orbit } = f;
  const field = await createWorldCombatScene({ ...f.options, initialZoom: null });
  try {
    f.advance(100);
    const centre = orbit.target.clone();
    const eye = camera.position.clone().sub(centre);
    const pan = (ms: number) => {
      canvas.dispatchEvent(new MouseEvent("pointerdown", { clientX: 10 }));
      canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 350 }));
      orbit.pan(340, 0);
      canvas.dispatchEvent(new MouseEvent("pointerup", { clientX: 350 }));
      f.advance(ms);
    };
    pan(200);
    pan(300);
    expect(centre.clone().project(camera).x).toBeCloseTo(0);
    field.zoomBy(4);
    pan(400);
    pan(500);
    const bounds = f.game.fit.mock.calls[0]![0];
    const edge = bounds.clone().applyMatrix4(camera.matrixWorldInverse);
    expect(edge.min.x).toBeCloseTo(camera.left / camera.zoom);
    expect(camera.position.clone().sub(orbit.target).distanceTo(eye)).toBeLessThan(
      0.001,
    );
    orbit.pan(1000, 1000);
    f.advance(600);
    expect(bounds.distanceToPoint(orbit.target)).toBeLessThan(0.001);
    camera.left = -80;
    camera.right = 80;
    camera.updateProjectionMatrix();
    field.refresh();
    f.advance(700);
    expect(centre.clone().project(camera).x).toBeCloseTo(0);
    field.zoomBy(0.25);
    f.advance(800);
    expect(orbit.target.distanceTo(centre)).toBeLessThan(0.001);
  } finally {
    field.dispose();
    orbit.dispose();
  }
});

it("reports native camera limits, clamps toolbar zoom and restores the fitted battlefield", async () => {
  const f = fixture(),
    onCameraChange = vi.fn(),
    field = await createWorldCombatScene({ ...f.options, onCameraChange });
  expect(onCameraChange).toHaveBeenLastCalledWith({
    zoom: 1,
    minimumZoom: 1,
    maximumZoom: 3,
  });
  field.zoomBy(1.25);
  expect(onCameraChange).toHaveBeenLastCalledWith({
    zoom: 1.25,
    minimumZoom: 1,
    maximumZoom: 3,
  });
  field.zoomBy(100);
  expect(f.game.camera.zoom).toBe(3);
  for (const invalid of [0, -1, NaN, Infinity]) field.zoomBy(invalid);
  expect(f.game.camera.zoom).toBe(3);
  f.game.controls.target.set(99, 2, 99);
  field.resetCamera();
  expect(f.game.camera.zoom).toBe(1);
  expect(f.game.controls.target.x).not.toBe(99);
  expect(onCameraChange).toHaveBeenLastCalledWith({
    zoom: 1,
    minimumZoom: 1,
    maximumZoom: 3,
  });
  field.dispose();
  const calls = onCameraChange.mock.calls.length;
  field.zoomBy(2);
  field.resetCamera();
  expect(onCameraChange).toHaveBeenCalledTimes(calls);
});

it("exposes invalidation before initial actor loading finishes and retires it on disposal", async () => {
  const f = fixture(),
    ready = deferred<never[]>(),
    onInvalidateReady = vi.fn();
  f.actor.ready.mockImplementationOnce(() => ready.promise);
  const pending = createWorldCombatScene({ ...f.options, onInvalidateReady });
  expect(onInvalidateReady).toHaveBeenCalledTimes(1);
  const invalidate = onInvalidateReady.mock.calls[0]![0] as () => void;
  f.advance(100);
  const before = f.actor.sync.mock.calls.length;
  invalidate();
  f.advance(200);
  expect(f.actor.sync.mock.calls.length).toBeGreaterThan(before);
  ready.resolve([]);
  const field = await pending;
  field.dispose();
  const frames = f.game.renderNow.mock.calls.length;
  invalidate();
  f.advance(300);
  expect(f.game.renderNow).toHaveBeenCalledTimes(frames);
});

it("keeps weather and foliage on the ambient cadence while combat is idle", async () => {
  const f = fixture();
  f.state.weather = { kind: "rain", intensity: 1 };
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  expect(f.game.renderNow).toHaveBeenLastCalledWith(
    expect.objectContaining({ rate: AMBIENT_FRAME_RATE }),
  );
  field.dispose();
});

it("does not wait forever for optional artwork after cancellation", async () => {
  const f = fixture();
  const held = deferred<never[]>();
  f.actor.ready.mockImplementation(() => held.promise);
  const pending = createWorldCombatScene(f.options);
  f.controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  held.resolve([]);
  expect(f.options.mount.childElementCount).toBe(0);
});

it.each([false, true])(
  "reuses actors and highlights while asset names are unresolved (failed %s)",
  async (failed) => {
    const f = fixture();
    const plan = vi.spyOn(highlights, "combatHighlightPlan");
    f.state.battle.extraState.textureAssets = ["missing"];
    f.state.assetsFailed = failed;
    const pending = createWorldCombatScene(f.options);
    for (let ms = 100; ms <= 300; ms += 100) f.advance(ms);
    expect(f.actor.update).toHaveBeenCalledTimes(3);
    expect(f.actor.sync).toHaveBeenCalledTimes(1);
    expect(plan).toHaveBeenCalledTimes(1);
    expect(f.effect.sync).not.toHaveBeenCalled();
    f.state.assetsFailed = false;
    f.state.requestedIds = new Set(["missing"]);
    f.advance(400);
    const field = await pending;
    expect(f.effect.sync).toHaveBeenCalledTimes(1);
    field.dispose();
  },
);

it("waits for the initial asset-name lookup, including missing assets confirmed without a changed asset array", async () => {
  const f = fixture();
  f.state.battle.extraState.textureAssets = ["missing"];
  let resolved = false;
  const pending = createWorldCombatScene(f.options).then((field) => {
    resolved = true;
    return field;
  });
  await Promise.resolve();
  expect(resolved).toBe(false);
  f.state.requestedIds = new Set(["missing"]);
  f.advance(100);
  await pending;
  expect(f.effect.sync).toHaveBeenCalledTimes(1);
});

it("settles a late initial artwork lookup offscreen without requiring a playback frame", async () => {
  const f = fixture();
  f.game.isActive = () => false;
  f.state.battle.extraState.textureAssets = ["missing"];
  const pending = createWorldCombatScene(f.options);
  await Promise.resolve();
  expect(f.effect.sync).not.toHaveBeenCalled();
  f.state.requestedIds = new Set(["missing"]);
  const field = await pending;
  expect(f.effect.sync).toHaveBeenCalledTimes(1);
  expect(f.game.renderNow).not.toHaveBeenCalled();
  await field.renderAt(0);
  expect(f.game.renderNow).toHaveBeenCalled();
  field.dispose();
});

it("keeps a failed initial artwork lookup recoverable and synchronizes its retry", async () => {
  const f = fixture();
  f.state.battle.extraState.textureAssets = ["missing"];
  f.state.assetsFailed = true;
  const field = await createWorldCombatScene(f.options);
  expect(f.effect.sync).not.toHaveBeenCalled();
  f.state.assetsFailed = false;
  f.state.requestedIds = new Set(["missing"]);
  field.refresh();
  f.advance(100);
  expect(f.effect.sync).toHaveBeenCalledTimes(1);
  expect(f.options.onError).not.toHaveBeenCalled();
  field.dispose();
});

it("clears previous effects on seek and suppresses late arrivals through a metadata retry", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  f.effect.sync.mockClear();
  const next = structuredClone(f.state.battle);
  next.version++;
  next.usersEffects = [
    makeEffect(
      "visual",
      { staticAnimation: "later" },
      {
        creatorId: "attacker",
        targetId: "target",
        targetType: "user",
      },
    ),
  ];
  f.state.battle = next;
  field.seek();
  f.advance(200);
  expect(f.effect.sync).toHaveBeenCalledWith(
    expect.objectContaining({
      battle: expect.objectContaining({ groundEffects: [], usersEffects: [] }),
    }),
    true,
  );
  f.state.assetsFailed = true;
  f.advance(300);
  f.state.assetsFailed = false;
  f.state.requestedIds = new Set(["later"]);
  f.advance(400);
  expect(f.effect.sync).toHaveBeenLastCalledWith(
    expect.objectContaining({ battle: next }),
    true,
  );
  f.state.battle = { ...next, version: next.version + 1 };
  field.refresh();
  f.advance(500);
  expect(f.effect.sync).toHaveBeenLastCalledWith(
    expect.objectContaining({ battle: f.state.battle }),
    false,
  );
  field.dispose();
});

it("keeps the movement step and scene clock together when recovering a stalled queue", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  f.cue(0);
  for (const version of [2, 3]) {
    const next = structuredClone(f.state.battle);
    next.version = version;
    next.usersState[0]!.spriteAction = {
      id: String(version),
      animation: "slash",
      longitude: 4,
      latitude: 2,
    };
    f.state.battle = next;
    field.refresh();
    f.advance(version * 100);
  }
  const last = () => f.actor.update.mock.calls.at(-1)![0];
  const before = last().now;
  f.advance(600);
  expect(last().delta).toBeCloseTo(0.1);
  f.advance(650);
  expect(last().delta).toBeCloseTo(0.06);
  expect(last().now - before).toBeCloseTo(160);
  field.seek();
  f.advance(700);
  expect(last().delta).toBeCloseTo(0.05);
  field.dispose();
});

it("keeps the preview clock in charge after a slow frame", async () => {
  const f = fixture();
  const advance = vi.fn((ms: number) => 5000 + ms);
  const field = await createWorldCombatScene({ ...f.options, advance });
  f.advance(100);
  f.advance(600);
  expect(advance).toHaveBeenLastCalledWith(100);
  f.advance(650);
  expect(advance.mock.calls.at(-1)![0]).toBeCloseTo(50);
  expect(f.actor.update.mock.calls.at(-1)![0].now).toBeCloseTo(5050);
  field.dispose();
});

it("holds health and feedback until the shared replay's strike cue lands, and skips them on seek", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  f.cue(0);
  const next = structuredClone(f.state.battle);
  next.version = 2;
  next.round = 4;
  next.usersState[0]!.spriteAction = {
    id: "strike",
    animation: "slash",
    longitude: 4,
    latitude: 2,
  };
  next.usersState[1]!.curHealth = 60;
  next.playback = [
    {
      version: 2,
      actorId: "attacker",
      round: 3,
      action: { name: "Wind strike", image: "wind.png", type: "jutsu", apCost: 30 },
      userIds: ["attacker", "target"],
      users: [
        { userId: "attacker", spriteAction: next.usersState[0]!.spriteAction },
        { userId: "target", curHealth: 60 },
      ],
      addedEffectIds: [],
      removedEffectIds: [],
      hits: [{ userId: "target", amount: -40 }],
    },
  ] as NonNullable<typeof next.playback>;
  f.state.battle = next;
  field.refresh();
  f.advance(200);
  expect(
    f.options.onPresent.mock.calls.at(-1)?.[0].battle.usersState[1]?.curHealth,
  ).toBe(100);
  expect(f.numbers.show).not.toHaveBeenCalled();
  const ribbon = f.options.mount.querySelector<HTMLElement>(
    "[data-combat-announcement]",
  )!;
  expect(ribbon.textContent).toContain("Wind strikeJutsu · Round 3 · 30 AP");
  expect(ribbon.style.display).toBe("block");
  for (let ms = 300; ms <= 900; ms += 100) f.advance(ms);
  expect(
    f.actor.sync.mock.calls.at(-1)?.[0].battle.usersState[0]?.spriteAction,
  ).toBeUndefined();
  f.advance(1000);
  expect(
    f.actor.sync.mock.calls.at(-1)?.[0].battle.usersState[0]?.spriteAction?.id,
  ).toBe("strike");
  expect(
    f.options.onPresent.mock.calls.at(-1)?.[0].battle.usersState[1]?.curHealth,
  ).toBe(100);
  f.cue(1);
  f.advance(1100);
  expect(
    f.options.onPresent.mock.calls.at(-1)?.[0].battle.usersState[1]?.curHealth,
  ).toBe(60);
  expect(f.numbers.show).toHaveBeenCalledWith(
    expect.objectContaining({ userId: "target", amount: -40 }),
  );
  field.seek();
  f.advance(1200);
  expect(f.actor.snap).toHaveBeenCalledWith(true);
  expect(f.numbers.reset).toHaveBeenCalled();
  expect(f.numbers.show).toHaveBeenCalledTimes(1);
});

it("keeps announcements below both team rails as the battlefield layout changes", async () => {
  const f = fixture();
  const world = document.createElement("div");
  world.append(f.options.mount);
  const teams = [document.createElement("aside"), document.createElement("aside")];
  for (const team of teams) team.className = "battle-team";
  f.state.userId = "";
  let width = 800,
    height = 600,
    top = 66,
    rows = 1;
  f.game.canvas.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
  f.state.presentationTopInset = 42;
  f.state.presentationBottomInset = 137;
  const measure = vi.fn(() => 44 * rows);
  for (const [i, team] of teams.entries()) {
    Object.defineProperty(team, "offsetTop", { get: () => top });
    Object.defineProperty(team, "offsetHeight", { get: i ? measure : () => 44 });
  }
  const observed = new Set<Element>();
  let resize = () => {};
  installBrowserGlobals({
    resizeObserver: class {
      constructor(measure: () => void) {
        resize = measure;
      }
      observe(element: Element) {
        observed.add(element);
      }
      unobserve(element: Element) {
        observed.delete(element);
      }
      disconnect() {
        observed.clear();
      }
    },
  });
  cleanups.push(restoreBrowserGlobals);
  const field = await createWorldCombatScene({ ...f.options, fillViewport: true });
  f.advance(100);
  const ribbon = f.options.mount.querySelector<HTMLElement>(
    "[data-combat-announcement]",
  )!;
  Object.defineProperty(ribbon, "offsetHeight", { value: 80 });
  const next = structuredClone(f.state.battle);
  next.version++;
  next.usersState[1]!.curHealth = 0;
  f.state.battle = next;
  field.refresh();
  f.numbers.animate.mockImplementation(
    (_clock, _reduced, _scale, camera, _viewport, reserve) =>
      reserve?.(new Vector3(0, 0, 0).unproject(camera), 40),
  );
  f.advance(200);
  expect(parseFloat(ribbon.style.top)).toBe(42);
  world.className = "world-battle";
  world.append(...teams);
  f.state.presentationTopInset = 56;
  f.advance(250);
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(110);
  expect(teams.every((team) => observed.has(team))).toBe(true);
  for (const team of teams)
    expect(team.style.getPropertyValue("--team-bottom")).toBe("177px");
  const reads = measure.mock.calls.length;
  f.advance(300);
  expect(measure).toHaveBeenCalledTimes(reads);
  width = height = 820;
  rows = 3;
  resize();
  f.advance(400);
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(198);
  expect(parseFloat(ribbon.style.top) + 80).toBeLessThanOrEqual(height - 137);
  height = 460;
  rows = 1;
  top = 6;
  resize();
  f.advance(500);
  expect(parseFloat(ribbon.style.top)).toBe(56);
  world.className = "";
  for (const team of teams) team.remove();
  resize();
  expect(observed.size).toBe(1);
  expect(observed.has(f.options.mount)).toBe(true);
  f.state.presentationTopInset = 42;
  f.advance(600);
  expect(parseFloat(ribbon.style.top)).toBe(42);
  field.dispose();
  expect(observed.size).toBe(0);
});

it("reserves a compact announcement above live actions and optional resource bars", async () => {
  const f = fixture();
  const world = document.createElement("div");
  world.className = "world-battle";
  const team = document.createElement("aside");
  team.className = "battle-team";
  world.append(f.options.mount, team);
  f.game.canvas.getBoundingClientRect = () => new DOMRect(0, 0, 844, 320);
  f.state.presentationTopInset = 56;
  f.state.presentationBottomInset = 121;
  Object.defineProperty(team, "offsetTop", { value: 6 });
  // Model the scrollable rail's CSS clamp for an expanded fighter in landscape.
  const measure = vi.fn(() => {
    const bottom = parseFloat(team.style.getPropertyValue("--team-bottom")) || 0;
    return Math.min(176, 320 - 6 - bottom);
  });
  Object.defineProperty(team, "offsetHeight", { get: measure });
  const field = await createWorldCombatScene({ ...f.options, fillViewport: true });
  f.advance(100);
  expect(team.offsetHeight).toBe(153);
  const ribbon = f.options.mount.querySelector<HTMLElement>(
    "[data-combat-announcement]",
  )!;
  Object.defineProperty(ribbon, "offsetHeight", { value: 28 });
  const next = structuredClone(f.state.battle);
  next.version++;
  next.usersState[1]!.curHealth = 0;
  f.state.battle = next;
  field.refresh();
  f.advance(200);
  expect(ribbon.textContent).toContain("K.O.");
  expect(parseFloat(ribbon.style.top) + 28).toBeLessThanOrEqual(320 - 121);
  f.state.presentationBottomInset = 150;
  field.refresh();
  f.advance(300);
  expect(team.offsetHeight).toBe(124);
  expect(parseFloat(ribbon.style.top)).toBeGreaterThanOrEqual(
    6 + team.offsetHeight + 6,
  );
  expect(parseFloat(ribbon.style.top) + 28).toBeLessThanOrEqual(320 - 150);
  const reads = measure.mock.calls.length;
  f.advance(400);
  expect(measure).toHaveBeenCalledTimes(reads);
  field.dispose();
});

it("keeps a phone knockout between fighter cards and the guided lesson dock", async () => {
  const f = fixture();
  const world = document.createElement("div");
  world.className = "world-battle";
  const team = document.createElement("aside");
  team.className = "battle-team";
  world.append(f.options.mount, team);
  f.game.canvas.getBoundingClientRect = () => new DOMRect(0, 0, 390, 844);
  f.state.presentationTopInset = 66;
  f.state.presentationBottomInset = 137;
  f.state.battle.extraState.tutorialGuided = true;
  const dock = document.createElement("aside");
  dock.dataset.activityDock = "";
  const measure = vi.fn(() => new DOMRect(12, 567.25, 366, 155.75));
  dock.getBoundingClientRect = measure;
  document.body.append(dock);
  cleanups.push(() => dock.remove());
  const field = await createWorldCombatScene({
    ...f.options,
    initialZoom: null,
    fillViewport: true,
  });
  try {
    f.advance(100);
    expect(team.style.getPropertyValue("--team-bottom")).toBe("328.75px");
    // A fighter across the centre collapses the knockout into the edge ribbon.
    const centre = f.game.controls.target;
    f.actor.position.mockReturnValue(centre);
    f.actor.headPosition = () => centre.clone().add(new Vector3(0, 1.5, 0));
    const ribbon = f.options.mount.querySelector<HTMLElement>(
      "[data-combat-announcement]",
    )!;
    Object.defineProperty(ribbon, "offsetHeight", { value: 59 });
    const next = structuredClone(f.state.battle);
    next.version++;
    next.usersState[1]!.curHealth = 0;
    f.state.battle = next;
    field.refresh();
    f.advance(200);
    expect(ribbon.textContent).toContain("K.O.");
    expect(parseFloat(ribbon.style.top)).toBe(66 + 90);
    // Floating damage blocks the upper edge and sends the ribbon below the fighters.
    const reads = measure.mock.calls.length;
    f.numbers.animate.mockImplementation(
      (_clock, _reduced, _scale, camera, _viewport, reserve) =>
        reserve?.(new Vector3(0, 0.56, 0).unproject(camera), 25),
    );
    f.advance(300);
    expect(parseFloat(ribbon.style.top)).toBeGreaterThan(422);
    expect(parseFloat(ribbon.style.top) + 59).toBeLessThan(567.25);
    expect(measure).toHaveBeenCalledTimes(reads);
  } finally {
    field.dispose();
  }
});

it("keeps recorded log cutoffs during a knockout and releases them when the cue finishes", async () => {
  const f = fixture();
  let frame = f.state.battle,
    cutoff: number | undefined;
  vi.spyOn(playback, "createCombatPlayback").mockImplementation(() => ({
    receive: () => {},
    catchUpMs: () => 0,
    tick: () => frame,
    presented: () => frame,
    logVersion: () => cutoff,
    takeHits: () => undefined,
    isPlaying: () => false,
    actorId: () => undefined,
  }));
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  frame = {
    ...frame,
    version: 5,
    usersState: frame.usersState.map((user, i) => ({
      ...user,
      curHealth: i === 0 ? 0 : 100,
    })),
  };
  cutoff = 5;
  field.refresh();
  f.advance(200);
  expect(f.options.onPresent.mock.calls.at(-1)?.[0].logVersion).toBe(5);
  expect(field.isPresenting()).toBe(true);
  frame = { ...frame, version: 6 };
  cutoff = undefined;
  f.advance(300);
  expect(f.options.onPresent.mock.calls.at(-1)?.[0].logVersion).toBe(5);
  frame = {
    ...frame,
    version: 7,
    usersState: frame.usersState.map((user) => ({ ...user, curHealth: 0 })),
  };
  f.state.recordedVersion = 6;
  f.advance(400);
  expect(f.options.onPresent.mock.calls.at(-1)?.[0].logVersion).toBe(6);
  for (let i = 0; i < 50; i++) f.advance(500 + i * 40);
  expect(f.options.onPresent.mock.calls.at(-1)?.[0].logVersion).toBeUndefined();
  expect(field.isPresenting()).toBe(false);
  field.dispose();
});

it("holds later turns behind a form arrival and clears the hold on a recorded seek", async () => {
  const f = fixture();
  f.actor.position.mockReturnValue(new Vector3(3, 0, 4));
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  const arrival = structuredClone(f.state.battle);
  arrival.version = 2;
  arrival.usersState.push({
    ...makeBattleUser("new", { longitude: 4, latitude: 2 }),
    transformation: {
      id: "form",
      fromUserId: "target",
      tier: 2,
      color: 0x3366bb,
      glow: 0x99ccff,
      announce: "Next form",
    },
  } as (typeof arrival.usersState)[number]);
  f.state.battle = arrival;
  field.refresh();
  f.advance(200);
  expect(f.actor.transform).toHaveBeenCalledWith("new", "target");
  expect(field.isPresenting()).toBe(true);
  const next = structuredClone(arrival);
  next.version = 3;
  next.usersState[0]!.curHealth = 50;
  f.state.battle = next;
  field.refresh();
  f.advance(300);
  expect(f.options.onPresent.mock.calls.at(-1)?.[0].battle.version).toBe(2);
  expect(f.numbers.show).not.toHaveBeenCalled();
  field.seek();
  f.advance(400);
  expect(f.options.onPresent.mock.calls.at(-1)?.[0].battle.version).toBe(3);
  expect(field.isPresenting()).toBe(false);
  expect(f.options.onError).not.toHaveBeenCalled();
});

it("targets and inspects a large AI from an occupied outer hex", async () => {
  const f = fixture();
  const target = f.state.battle.usersState[1]!;
  target.isAi = true;
  target.battleFootprintRadius = 1;
  const field = await createWorldCombatScene(f.options);
  const tile = field.grid.getHex({ col: 5, row: 2 })!;
  const ground = worldGroundPoint(tile, tile.width);
  f.game.rayAt.mockReturnValue(
    new Raycaster(
      new Vector3(ground.x, worldGroundHeight(tile) + 10, ground.z),
      new Vector3(0, -1, 0),
    ),
  );
  f.game.canvas.dispatchEvent(
    new MouseEvent("pointermove", { clientX: 5, clientY: 5 }),
  );
  f.advance(100);
  expect(f.options.onHover).toHaveBeenLastCalledWith(
    expect.objectContaining({ tileKey: "5,2", userId: "target" }),
  );
  const tap = () => {
    for (const type of ["pointerdown", "pointerup"])
      f.game.canvas.dispatchEvent(
        new MouseEvent(type, { button: 0, clientX: 5, clientY: 5 }),
      );
  };
  tap();
  expect(f.options.onTap).toHaveBeenLastCalledWith(
    tile,
    expect.objectContaining({ tileKey: "5,2", userId: "target" }),
  );
  f.state.battle = {
    ...f.state.battle,
    version: 2,
    usersState: f.state.battle.usersState.map((user) => ({
      ...user,
      battleFootprintRadius: 0,
    })),
  };
  field.seek();
  f.advance(200);
  tap();
  expect(f.options.onTap).toHaveBeenLastCalledWith(tile, undefined);
  expect(f.options.onHover).toHaveBeenLastCalledWith(null);
});

it("keeps the aimed hex when a fighter's body overlaps its own outer tile", async () => {
  const f = fixture();
  const attacker = f.state.battle.usersState[0]!;
  attacker.longitude = 4;
  attacker.latitude = 4;
  const target = f.state.battle.usersState[1]!;
  target.isAi = true;
  target.battleFootprintRadius = 1;
  const field = await createWorldCombatScene(f.options);
  const center = field.grid.getHex({ col: 4, row: 2 })!;
  const at = worldGroundPoint(center, center.width);
  const proxy = new Mesh(new BoxGeometry(0.75, 2, 0.75), new MeshBasicMaterial());
  proxy.scale.setScalar(4.5);
  proxy.position.set(at.x, worldGroundHeight(center) + 4.5, at.z);
  cleanups.push(() => {
    proxy.geometry.dispose();
    proxy.material.dispose();
  });
  vi.spyOn(f.actor, "proxies").mockReturnValue([proxy] as never);
  const hit = vi
    .spyOn(f.actor, "hit")
    .mockReturnValue({ userId: "target", tile: center } as never);
  // Both rays hit the boss, but only its near edge belongs to it. The next hex holds the attacker.
  for (const row of [3, 4]) {
    const tile = field.grid.getHex({ col: 4, row })!;
    const ground = worldGroundPoint(tile, tile.width);
    const offset = new Vector3(0, 40, 35);
    const origin = new Vector3(ground.x, worldGroundHeight(tile), ground.z).add(offset);
    f.game.rayAt.mockReturnValue(new Raycaster(origin, offset.negate().normalize()));
    f.game.canvas.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 5, clientY: row }),
    );
    f.advance(row * 100);
    expect(hit).toHaveBeenCalledWith(proxy);
    const aimed = row === 3 ? tile : center;
    const hover = expect.objectContaining({
      tileKey: `4,${aimed.row}`,
      userId: "target",
    });
    expect(f.options.onHover).toHaveBeenLastCalledWith(hover);
    for (const type of ["pointerdown", "pointerup"])
      f.game.canvas.dispatchEvent(
        new MouseEvent(type, { button: 0, clientX: 5, clientY: row }),
      );
    expect(f.options.onTap).toHaveBeenLastCalledWith(aimed, hover);
    hit.mockClear();
  }
});

it("inspects a stationary touch after the hold delay and clears it on a pinch", async () => {
  const f = fixture();
  f.state.inspect = false;
  const field = await createWorldCombatScene(f.options);
  const tile = field.grid.getHex({ col: 4, row: 2 })!;
  const ground = worldGroundPoint(tile, tile.width);
  f.game.rayAt.mockReturnValue(
    new Raycaster(
      new Vector3(ground.x, worldGroundHeight(tile) + 10, ground.z),
      new Vector3(0, -1, 0),
    ),
  );
  const touch = (type: string, pointerId: number) =>
    f.game.canvas.dispatchEvent(
      Object.assign(new MouseEvent(type, { clientX: 120, clientY: 90 }), {
        pointerId,
        pointerType: "touch",
      }),
    );
  touch("pointerdown", 1);
  f.advance(100);
  expect(f.options.onHover).not.toHaveBeenCalled();
  f.state.inspect = true;
  f.advance(500);
  expect(f.options.onHover).toHaveBeenLastCalledWith({
    tileKey: "4,2",
    userId: "target",
    position: { x: 120, y: 90 },
  });
  touch("pointerdown", 2);
  touch("pointermove", 2);
  f.advance(600);
  expect(f.options.onHover).toHaveBeenLastCalledWith(null);
  touch("pointerup", 2);
  touch("pointerup", 1);
  expect(f.options.onTap).not.toHaveBeenCalled();
});

it("clears inspection and lets a tap anywhere skip the final replay", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  const tile = field.grid.getHex({ col: 4, row: 2 })!;
  const ground = worldGroundPoint(tile, tile.width);
  f.game.rayAt.mockReturnValue(
    new Raycaster(
      new Vector3(ground.x, worldGroundHeight(tile) + 10, ground.z),
      new Vector3(0, -1, 0),
    ),
  );
  const send = (type: string, clientX = 5) =>
    f.game.canvas.dispatchEvent(
      new MouseEvent(type, { button: 0, clientX, clientY: 5 }),
    );
  send("pointermove");
  f.advance(100);
  expect(f.options.onHover).toHaveBeenLastCalledWith(
    expect.objectContaining({ userId: "target" }),
  );
  f.state.settled = true;
  field.refresh();
  f.advance(200);
  expect(f.options.onHover).toHaveBeenLastCalledWith(null);
  expect(f.game.canvas.style.cursor).toBe("pointer");
  f.game.rayAt.mockClear();
  send("pointerdown");
  send("pointerup", 30);
  expect(f.options.onTap).not.toHaveBeenCalled();
  send("pointerdown");
  send("pointerup");
  expect(f.options.onTap).toHaveBeenCalledWith(undefined);
  expect(f.game.rayAt).not.toHaveBeenCalled();
});

it("stops projecting hidden grid numbers and restores them on demand", async () => {
  const f = fixture();
  f.state.showGridNumbers = true;
  const field = await createWorldCombatScene(f.options);
  f.advance(100);
  const tile = field.grid.getHex({ col: 2, row: 2 })!;
  const label = [...f.options.mount.querySelectorAll("span")].find(
    (span) => span.textContent === tile.name,
  )!;
  expect(label.style.display).toBe("");
  const project = vi.spyOn(Vector3.prototype, "project");
  f.state.showGridNumbers = false;
  field.refresh();
  f.advance(200);
  expect(label.style.display).toBe("none");
  expect(project).not.toHaveBeenCalled();
  f.state.showGridNumbers = true;
  field.refresh();
  f.advance(300);
  expect(label.style.display).toBe("");
  expect(project).toHaveBeenCalled();
});

it("does not pick fighters through a nearer physical obstacle", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  const geometry = new BoxGeometry(1, 1, 1),
    material = new MeshBasicMaterial();
  const proxy = new Mesh(geometry, material),
    blocker = new Mesh(geometry, material);
  blocker.position.set(-20, 0, 5);
  const fighter = new Group(),
    art = new Group();
  const pose = vi.spyOn(art, "updateMatrixWorld");
  fighter.position.x = -20;
  fighter.add(proxy, art);
  f.actor.container.add(fighter);
  f.game.scene.children[0]!.add(blocker);
  vi.spyOn(f.actor, "proxies").mockReturnValue([proxy] as never);
  const tile = field.grid.getHex({ col: 2, row: 2 })!;
  vi.spyOn(f.actor, "hit").mockReturnValue({ userId: "attacker", tile } as never);
  f.game.rayAt.mockReturnValue(
    new Raycaster(new Vector3(-20, 0, 10), new Vector3(0, 0, -1)),
  );
  const lines = vi.spyOn(LineSegments.prototype, "raycast");
  const tap = () => {
    f.game.canvas.dispatchEvent(
      new MouseEvent("pointerdown", { button: 0, clientX: 5, clientY: 5 }),
    );
    f.game.canvas.dispatchEvent(
      new MouseEvent("pointerup", { button: 0, clientX: 5, clientY: 5 }),
    );
  };
  tap();
  expect(lines).not.toHaveBeenCalled();
  expect(f.options.onTap).not.toHaveBeenCalled();
  blocker.removeFromParent();
  tap();
  expect(f.options.onTap).toHaveBeenCalledWith(
    tile,
    expect.objectContaining({ userId: "attacker" }),
  );
  f.options.onTap.mockClear();
  fighter.position.x += 2;
  tap();
  expect(f.options.onTap).not.toHaveBeenCalled();
  expect(pose).not.toHaveBeenCalled();
  fighter.position.x -= 2;
  f.game.canvas.dispatchEvent(
    new MouseEvent("pointerdown", { button: 0, clientX: 5, clientY: 5 }),
  );
  f.game.canvas.dispatchEvent(
    new MouseEvent("pointerup", { button: 0, clientX: 30, clientY: 5 }),
  );
  expect(f.options.onTap).not.toHaveBeenCalled();
  geometry.dispose();
  material.dispose();
});

it("aims at the raised barrier face instead of a fighter on the floor behind it", async () => {
  const f = fixture();
  const field = await createWorldCombatScene(f.options);
  const tile = field.grid.getHex({ col: 4, row: 3 })!;
  const behind = field.grid.getHex({ col: 4, row: 2 })!;
  const at = worldGroundPoint(behind, behind.width);
  f.game.rayAt.mockReturnValue(
    new Raycaster(
      new Vector3(at.x, worldGroundHeight(behind) + 10, at.z),
      new Vector3(0, -1, 0),
    ),
  );
  f.effect.barrierHit.mockReturnValue({ tile, id: "cover", distance: 8 });
  for (const type of ["pointerdown", "pointerup"])
    f.game.canvas.dispatchEvent(
      new MouseEvent(type, { button: 0, clientX: 5, clientY: 3 }),
    );
  expect(f.options.onTap).toHaveBeenLastCalledWith(tile, undefined);
});
