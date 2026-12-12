import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { Color, Group, OrthographicCamera, Scene, Vector3 } from "three";
import { createCsRun } from "@/libs/chakraStorm/sim";
import {
  AMBIENT_FRAME_RATE,
  MAX_FRAME_RATE,
  renderingFrames,
  STILL_FRAME_RATE,
} from "@/libs/rendering/frameLoop";
import { createChakraStormScene } from "@/libs/rendering/scenes/chakraStorm";
import * as actors from "@/libs/rendering/world3d/chakraStormActors";
import * as models from "@/libs/rendering/world3d/chakraStormModels";
import * as overlay from "@/libs/rendering/world3d/chakraStormOverlay";
import * as terrain from "@/libs/rendering/world3d/chakraStormTerrain";
import * as motion from "@/libs/rendering/world3d/characterMotion";
import * as feedback from "@/libs/rendering/world3d/combatFeedback";
import * as world from "@/libs/rendering/world3d/scene";
import * as weather from "@/libs/rendering/world3d/weather";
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
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  if (original) Object.defineProperty(globalThis, "matchMedia", original);
  else Reflect.deleteProperty(globalThis, "matchMedia");
});

const fixture = () => {
  const mount = document.createElement("div"),
    canvas = document.createElement("canvas"),
    owner = new AbortController(),
    state = createCsRun("native"),
    view = { state, pending: 0 },
    callbacks = new Set<(now: number) => void>();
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
    paused = false,
    wake = () => {};
  const game = {
    scene: new Scene(),
    camera: new OrthographicCamera(),
    canvas,
    controls: { enabled: true, target: new Vector3() },
    lighting: {
      sun: {
        color: new Color(),
        position: new Vector3(),
        target: { position: new Vector3() },
        intensity: 1,
      },
      ambient: { intensity: 1 },
    },
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    isActive: () => active && !paused,
    setPaused: vi.fn((value: boolean) => {
      paused = value;
      wake();
    }),
    renderNow: vi.fn(),
    setShadows: vi.fn(),
    setOnChange: (value: () => void) => {
      wake = value;
    },
    dispose: vi.fn(),
  };
  vi.spyOn(world, "createWorldScene").mockReturnValue(game as never);
  vi.spyOn(renderingFrames, "subscribe").mockImplementation((callback) => {
    callbacks.add(callback);
    return () => {
      callbacks.delete(callback);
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
      hit: vi.fn(),
    },
    props = { ...root(), render: vi.fn() },
    hero = {
      root: new Group(),
      prepare: vi.fn(async () => {}),
      setDetail: vi.fn(),
      render: vi.fn(),
      duration: () => 0.6,
      dispose: vi.fn(),
    },
    numbers = { ...root(), ready: async () => {}, animate: vi.fn(), show: vi.fn() },
    hud = { render: vi.fn(), dispose: vi.fn() },
    sky = { update: vi.fn(), dispose: vi.fn() };
  vi.spyOn(terrain, "createChakraStormTerrain").mockResolvedValue(ground);
  vi.spyOn(actors, "createChakraStormActors").mockResolvedValue(enemies as never);
  vi.spyOn(models, "createChakraStormModels").mockResolvedValue(props);
  vi.spyOn(motion, "createCharacterModelMotion").mockResolvedValue(hero as never);
  vi.spyOn(feedback, "createWorldCombatFeedback").mockReturnValue(numbers as never);
  vi.spyOn(overlay, "createChakraStormOverlay").mockReturnValue(hud);
  vi.spyOn(weather, "createWorldWeather3d").mockReturnValue(sky as never);
  return {
    owner,
    state,
    view,
    game,
    ground,
    enemies,
    props,
    hero,
    numbers,
    hud,
    sky,
    callbacks,
    frame: (now: number) => {
      for (const callback of [...callbacks]) callback(now);
    },
    activate: (value: boolean) => {
      active = value;
      wake();
    },
    options: {
      mount,
      signal: owner.signal,
      seed: "native",
      stage: "horizon" as const,
      getView: () => view,
      onFrame: vi.fn(),
      onError: vi.fn(),
      playSound: vi.fn(),
    },
  };
};

describe("native Chakra Storm controller", () => {
  it("drains events once, limits crowd damage numbers and retains projectile interpolation and cast sounds", async () => {
    const f = fixture(),
      scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    for (let i = 0; i < 12; i++)
      f.state.events.push({
        type: "hit",
        id: i,
        x: i,
        y: 1,
        amount: 4,
        element: "physical",
        crit: i === 11,
      });
    f.state.events.push({ type: "cast", jutsu: "ember", x: 0, y: 0 });
    f.view.pending = 0.025;
    f.frame(100);
    expect(f.state.events).toHaveLength(0);
    expect(f.numbers.show).toHaveBeenCalledTimes(9);
    expect(f.enemies.hit).toHaveBeenCalledTimes(12);
    expect(f.props.render.mock.calls[0]?.[1]).toBe(0.5);
    expect(f.options.playSound).toHaveBeenCalledWith("fire", 0.32);
    f.frame(120);
    expect(f.numbers.show).toHaveBeenCalledTimes(9);
    expect(
      f.options.playSound.mock.calls.filter(([cue]) => cue === "fire"),
    ).toHaveLength(1);
    scene.dispose();
    scene.dispose();
    for (const value of [
      f.game,
      f.ground,
      f.enemies,
      f.props,
      f.hero,
      f.numbers,
      f.hud,
      f.sky,
    ])
      expect(value.dispose).toHaveBeenCalledTimes(1);
    expect(f.callbacks.size).toBe(0);
  });

  it("follows movement, gives walking priority over casts, freezes interpolation for a draft and suspends the offscreen clock", async () => {
    const f = fixture(),
      scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    f.state.hero.move = 0;
    f.state.hero.x = 6;
    f.state.events.push({ type: "cast", jutsu: "ember", x: 6, y: 0 });
    f.frame(100);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("walk");
    expect(f.game.controls.target.x).toBe(9);
    f.state.draft = [{ type: "heal" }];
    f.view.pending = 0.04;
    f.frame(140);
    expect(f.props.render.mock.calls.at(-1)?.[1]).toBe(0);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("spellcast");
    f.activate(false);
    expect(f.callbacks.size).toBe(0);
    f.activate(true);
    f.frame(1000);
    expect(f.options.onFrame).toHaveBeenLastCalledWith(0);
  });

  it.each([false, true])(
    "rests during drafts and pauses with frozen motion %s",
    async (frozen) => {
      const f = fixture();
      f.game.visualEffects.spriteAnimations = !frozen;
      const instance = await createChakraStormScene(f.options);
      cleanups.push(instance.dispose);
      f.state.draft = null;
      f.frame(1000);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(MAX_FRAME_RATE);
      f.state.draft = [{ type: "heal" }];
      f.frame(2100);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(
        frozen ? STILL_FRAME_RATE : AMBIENT_FRAME_RATE,
      );
      const count = f.game.renderNow.mock.calls.length;
      f.frame(2110);
      expect(f.game.renderNow).toHaveBeenCalledTimes(count);
      instance.setPaused(true);
      expect(f.game.setPaused).toHaveBeenCalledWith(true);
      expect(f.callbacks.size).toBe(0);
      f.frame(4200);
      expect(f.game.renderNow).toHaveBeenCalledTimes(count);
      f.state.draft = null;
      instance.setPaused(false);
      f.frame(4500);
      expect(f.options.onFrame).toHaveBeenLastCalledWith(0);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(MAX_FRAME_RATE);
    },
  );

  it("holds a final defeat pose, settles the run and disposes resources when initialization fails or is cancelled", async () => {
    const f = fixture(),
      scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    f.state.over = true;
    f.state.won = false;
    f.frame(100);
    f.frame(2800);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("die");
    expect(f.callbacks.size).toBe(0);
    scene.dispose();
    const second = fixture();
    vi.spyOn(terrain, "createChakraStormTerrain").mockRejectedValueOnce(
      new Error("Missing scenery"),
    );
    await expect(createChakraStormScene(second.options)).rejects.toThrow(
      "Missing scenery",
    );
    for (const value of [
      second.game,
      second.enemies,
      second.props,
      second.hero,
      second.numbers,
      second.hud,
      second.sky,
    ])
      expect(value.dispose).toHaveBeenCalledTimes(1);
    const third = fixture();
    third.owner.abort();
    await expect(createChakraStormScene(third.options)).rejects.toThrow();
    expect(third.game.dispose).not.toHaveBeenCalled();
  });
});
