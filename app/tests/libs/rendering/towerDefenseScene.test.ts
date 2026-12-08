import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  BoxGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from "three";
import {
  AMBIENT_FRAME_RATE,
  MAX_FRAME_RATE,
  renderingFrames,
  STILL_FRAME_RATE,
} from "@/libs/rendering/frameLoop";
import {
  createTowerDefenseScene,
  type TowerDefenseSceneView,
} from "@/libs/rendering/scenes/towerDefense";
import * as appearance from "@/libs/rendering/world3d/characterAppearance";
import * as crowds from "@/libs/rendering/world3d/characterCrowd";
import * as motion from "@/libs/rendering/world3d/characterMotion";
import * as feedback from "@/libs/rendering/world3d/combatFeedback";
import * as world from "@/libs/rendering/world3d/scene";
import * as actors from "@/libs/rendering/world3d/towerDefenseActors";
import * as models from "@/libs/rendering/world3d/towerDefenseModels";
import * as overlays from "@/libs/rendering/world3d/towerDefenseOverlay";
import * as terrain from "@/libs/rendering/world3d/towerDefenseTerrain";
import { createRun } from "@/libs/towerDefense/sim";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";

const original = Object.getOwnPropertyDescriptor(globalThis, "matchMedia"),
  cleanups: (() => void)[] = [];
beforeEach(() =>
  Object.defineProperty(globalThis, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  }),
);
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
  if (original) Object.defineProperty(globalThis, "matchMedia", original);
  else Reflect.deleteProperty(globalThis, "matchMedia");
});

const fixture = () => {
  const mount = document.createElement("div"),
    canvas = document.createElement("canvas"),
    owner = new AbortController(),
    camera = new OrthographicCamera(),
    scene = new Scene(),
    dispose = vi.fn(),
    renderNow = vi.fn(),
    listeners = new Set<(now: number) => void>(),
    state = createRun(
      { seed: "native", startWave: 1, bestWave: 1, level: 1, dojo: {} },
      true,
    ),
    view: TowerDefenseSceneView = { state, pending: 0, reticle: null, mode: "aim" };
  document.body.append(mount);
  mount.append(canvas);
  cleanups.push(() => {
    owner.abort();
    mount.remove();
  });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON() {},
  });
  let active = true,
    paused = false;
  const game = {
    scene,
    camera,
    canvas,
    controls: { enabled: true, target: new Vector3() },
    lighting: {
      sun: { color: new Color(), position: new Vector3(), intensity: 1 },
      ambient: { intensity: 1 },
    },
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    isActive: () => active && !paused,
    setPaused: vi.fn((value: boolean) => {
      paused = value;
      wake();
    }),
    renderNow,
    setShadows: vi.fn(),
    setOnChange: (value: () => void) => {
      wake = value;
    },
    dispose,
    rayAt: (event: PointerEvent) => {
      const ray = new Raycaster();
      ray.setFromCamera(
        new Vector2(event.clientX / 400 - 1, 1 - event.clientY / 300),
        camera,
      );
      return ray;
    },
  };
  let wake = () => {};
  vi.spyOn(world, "createWorldScene").mockReturnValue(game as never);
  vi.spyOn(renderingFrames, "subscribe").mockImplementation((callback) => {
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
    };
  });
  const root = () => ({ container: new Group(), dispose: vi.fn() }),
    ground = {
      ...root(),
      point: (x: number, y: number, above = 0, target = new Vector3()) =>
        target.set(x * 1.5, above, -y * 1.5),
    },
    enemies = {
      ...root(),
      records: new Map(),
      sync: vi.fn(),
      render: vi.fn(),
      attack: vi.fn(),
    },
    props = {
      ...root(),
      discharge: vi.fn(),
      sync: vi.fn(),
      render: vi.fn(),
      launch: vi.fn(),
    },
    hero = {
      root: new Group(),
      prepare: vi.fn(async () => {}),
      setDetail: vi.fn(),
      render: vi.fn(),
      duration: () => 0.6,
      dispose: vi.fn(),
    },
    numbers = { ...root(), ready: async () => {}, animate: vi.fn(), show: vi.fn() },
    overlay = { event: vi.fn(), render: vi.fn(), dispose: vi.fn() },
    clone = { ...root(), begin: vi.fn(), add: vi.fn(), commit: vi.fn() },
    cloneModel = {
      root: new Group(),
      clip: new AnimationClip("walk", 1, []),
      dispose: vi.fn(),
    };
  vi.spyOn(terrain, "createWorldTowerDefenseTerrain").mockResolvedValue(ground);
  vi.spyOn(actors, "createTowerDefenseActors").mockResolvedValue(enemies as never);
  vi.spyOn(models, "createTowerDefenseModels").mockResolvedValue(props);
  vi.spyOn(motion, "createCharacterModelMotion").mockResolvedValue(hero as never);
  vi.spyOn(appearance, "loadCharacterModelAppearance").mockResolvedValue(
    cloneModel as never,
  );
  vi.spyOn(crowds, "createCharacterCrowd").mockReturnValue(clone);
  vi.spyOn(feedback, "createWorldCombatFeedback").mockReturnValue(numbers as never);
  vi.spyOn(overlays, "createTowerDefenseOverlay").mockReturnValue(overlay);
  const onFrame = vi.fn(),
    onTap = vi.fn(),
    onError = vi.fn(),
    playSound = vi.fn();
  return {
    mount,
    canvas,
    state,
    view,
    game,
    ground,
    enemies,
    props,
    hero,
    numbers,
    overlay,
    clone,
    cloneModel,
    listeners,
    frame: (now: number) => {
      for (const callback of [...listeners]) callback(now);
    },
    activate: (value: boolean) => {
      active = value;
      wake();
    },
    options: {
      mount,
      signal: owner.signal,
      seed: "native",
      getView: () => view,
      onFrame,
      onTap,
      onError,
      playSound,
    },
  };
};

describe("native tower defence controller", () => {
  it("keeps unlit equipment translucent and shadowless on hero decoys", async () => {
    const f = fixture(),
      geometry = new BoxGeometry(),
      material = new MeshBasicMaterial(),
      flame = new Mesh(geometry, material);
    flame.castShadow = true;
    f.clone.container.add(flame);
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose, () => {
      geometry.dispose();
      material.dispose();
    });
    expect(flame.castShadow).toBe(false);
    expect(material.opacity).toBe(0.5);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
  });
  it("drains events once, preserves due ticks and sound throttles, and releases every owned scene resource", async () => {
    const f = fixture(),
      instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.events.length = 0;
    f.state.events.push({
      type: "throw",
      from: "hero",
      x: 0,
      y: 0,
      targetId: 7,
      due: 9,
      crit: false,
      element: "physical",
    });
    f.frame(100);
    expect(f.state.events).toHaveLength(0);
    expect(f.props.launch).toHaveBeenCalledTimes(1);
    expect(f.props.launch.mock.calls[0]?.[0]).toMatchObject({ targetId: 7, due: 9 });
    expect(f.options.playSound).toHaveBeenCalledWith("throw", 0.12);
    f.frame(120);
    expect(f.props.launch).toHaveBeenCalledTimes(1);
    expect(f.hero.render).toHaveBeenLastCalledWith("slash", 0.02, false);
    instance.dispose();
    instance.dispose();
    for (const value of [
      f.ground,
      f.enemies,
      f.props,
      f.hero,
      f.numbers,
      f.overlay,
      f.clone,
      f.cloneModel,
      f.game,
    ])
      expect(value.dispose).toHaveBeenCalledTimes(1);
    expect(f.listeners.size).toBe(0);
    const count = f.options.onFrame.mock.calls.length;
    f.frame(200);
    expect(f.options.onFrame).toHaveBeenCalledTimes(count);
  });

  it.each([false, true])(
    "rests during drafts and pauses with frozen motion %s",
    async (frozen) => {
      const f = fixture();
      f.game.visualEffects.spriteAnimations = !frozen;
      const instance = await createTowerDefenseScene(f.options);
      cleanups.push(instance.dispose);
      f.state.offer = null;
      f.frame(1000);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(MAX_FRAME_RATE);
      f.state.offer = [];
      f.frame(2100);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(
        frozen ? STILL_FRAME_RATE : AMBIENT_FRAME_RATE,
      );
      const count = f.game.renderNow.mock.calls.length;
      f.frame(2110);
      expect(f.game.renderNow).toHaveBeenCalledTimes(count);
      instance.setPaused(true);
      expect(f.game.setPaused).toHaveBeenCalledWith(true);
      expect(f.listeners.size).toBe(0);
      f.frame(4200);
      expect(f.game.renderNow).toHaveBeenCalledTimes(count);
      f.state.offer = null;
      instance.setPaused(false);
      f.frame(4500);
      expect(f.options.onFrame).toHaveBeenLastCalledWith(0);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(MAX_FRAME_RATE);
    },
  );

  it("maps ground taps through the physical camera and suspends the frame clock offscreen", async () => {
    const f = fixture(),
      instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.frame(100);
    const p = new Vector3(3, 0, -4.5).project(f.game.camera);
    f.canvas.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        clientX: (p.x + 1) * 400,
        clientY: (1 - p.y) * 300,
      }),
    );
    expect(f.options.onTap.mock.calls[0]?.[0].x).toBeCloseTo(2, 6);
    expect(f.options.onTap.mock.calls[0]?.[0].y).toBeCloseTo(3, 6);
    f.canvas.dispatchEvent(new PointerEvent("pointerdown", { button: 2 }));
    expect(f.options.onTap).toHaveBeenCalledTimes(1);
    f.activate(false);
    expect(f.listeners.size).toBe(0);
    f.activate(true);
    expect(f.listeners.size).toBe(1);
    f.frame(1000);
    expect(f.options.onFrame).toHaveBeenLastCalledWith(0);
  });

  it("keeps the final death pose and settles a finished arena, and cleans up a failed initialization", async () => {
    const f = fixture(),
      instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.over = true;
    f.state.won = false;
    f.frame(100);
    f.frame(2200);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("die");
    expect(f.listeners.size).toBe(0);
    instance.dispose();
    const second = fixture();
    vi.spyOn(terrain, "createWorldTowerDefenseTerrain").mockRejectedValueOnce(
      new Error("Missing scenery"),
    );
    await expect(createTowerDefenseScene(second.options)).rejects.toThrow(
      "Missing scenery",
    );
    expect(second.game.dispose).toHaveBeenCalledTimes(1);
    expect(second.props.dispose).toHaveBeenCalledTimes(1);
    expect(second.enemies.dispose).toHaveBeenCalledTimes(1);
  });
});
