import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  OrthographicCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  CS_ARENA_HALF,
  CS_HERO,
  CS_TICK_SECONDS,
  CS_WADE_SPEED,
} from "@/libs/chakraStorm/content";
import { createCsRun, stepCs } from "@/libs/chakraStorm/sim";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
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
import {
  MAX_STRIDE_CYCLES_PER_SECOND,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import * as feedback from "@/libs/rendering/world3d/combatFeedback";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import * as caster from "@/libs/rendering/world3d/fittedCombatMotion";
import * as world from "@/libs/rendering/world3d/scene";
import * as weather from "@/libs/rendering/world3d/weather";
import { DEFAULT_VISUAL_EFFECTS, worldDetails } from "@/libs/visualEffects";
import { installMatchMedia } from "../../setup/browserGlobals";

const cleanups: (() => void)[] = [];
let mediaQuery: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  mediaQuery = installMatchMedia();
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  mediaQuery.restore();
});

const fixture = () => {
  const mount = document.createElement("div"),
    canvas = document.createElement("canvas"),
    owner = new AbortController(),
    state = createCsRun("native"),
    view = { state, pending: 0, turn: 0 },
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
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  const controls = new OrbitControls(camera, canvas);
  controls.listenToKeyEvents(canvas);
  cleanups.push(() => controls.dispose());
  const game = {
    scene: new Scene(),
    camera,
    canvas,
    controls,
    lighting: { sun: new DirectionalLight(), ambient: new HemisphereLight() },
    modelPixelRatio: 1,
    detail: worldDetails("auto", {}),
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    isActive: () => active && !paused,
    setPaused: vi.fn((value: boolean) => {
      paused = value;
      wake();
    }),
    renderNow: vi.fn(),
    setShadows: vi.fn(),
    setBeforeRender: vi.fn(
      (
        _callback: (camera: OrthographicCamera, shadow: OrthographicCamera) => void,
      ) => {},
    ),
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
      updateCulling: vi.fn(),
      point: (x: number, y: number, above = 0, target = new Vector3()) =>
        target.set(x * 1.5, above, -y * 1.5),
    },
    enemies = {
      ...root(),
      records: new Map(),
      sync: vi.fn(
        (run: typeof state) =>
          new Set(run.enemies.filter((enemy) => enemy.hp > 0).map((enemy) => enemy.id)),
      ),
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
  const read = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(undefined);
  vi.spyOn(motion, "createCharacterModelMotion").mockResolvedValue(hero as never);
  vi.spyOn(feedback, "createWorldCombatFeedback").mockReturnValue(numbers as never);
  vi.spyOn(overlay, "createChakraStormOverlay").mockReturnValue(hud);
  vi.spyOn(weather, "createWorldWeather3d").mockReturnValue(sky as never);
  return {
    owner,
    read,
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
  it("orbits a moving hero and selects detail for the actual zoom and pitch", async () => {
    const f = fixture();
    const scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    const { controls, camera } = f.game;
    f.frame(100);
    const distant = f.hero.setDetail.mock.calls.at(-1)?.[1];
    controls.rotateLeft(-Math.PI / 2);
    controls.rotateUp(-0.2);
    camera.zoom = 2.5;
    f.state.hero.x = 17;
    f.state.hero.y = -17;
    f.frame(200);
    expect(f.options.onFrame.mock.calls.at(-1)?.[1]).toBeCloseTo(Math.PI / 2);
    const p = new Vector3(17 * 1.5, 1.1, 17 * 1.5).project(camera);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(0);
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeGreaterThan(distant * 2.5);
    f.view.turn = 1;
    f.frame(250);
    expect(controls.getAzimuthalAngle()).toBeLessThan(Math.PI / 2);
    expect(camera.zoom).toBeCloseTo(2.5);
    scene.setPaused(true);
    expect(controls.enabled).toBe(false);
    scene.setPaused(false);
    expect(controls.enabled).toBe(true);
  });

  it.each([
    [390, 844],
    [1680, 700],
  ])(
    "keeps the terrain under a wide corner orbit at %i by %i",
    async (width, height) => {
      const f = fixture();
      const scene = await createChakraStormScene(f.options);
      cleanups.push(scene.dispose);
      const { controls, camera, canvas } = f.game;
      Object.assign(canvas.getBoundingClientRect(), { width, height });
      f.state.hero.x = CS_ARENA_HALF;
      f.state.hero.y = CS_ARENA_HALF;
      camera.zoom = controls.minZoom;
      controls.rotateUp(-1);
      const edge =
        (CS_ARENA_HALF + terrain.CHAKRA_STORM_MARGIN) * terrain.CHAKRA_STORM_UNIT;
      for (let i = 0; i < 8; i++) {
        controls.rotateLeft(Math.PI / 4);
        f.frame(100 + i * 50);
        const ray = new Raycaster();
        for (const x of [-1, 1])
          for (const y of [-1, 1]) {
            ray.setFromCamera(new Vector2(x, y), camera);
            const point = ray.ray.intersectPlane(
              new Plane(new Vector3(0, 1, 0)),
              new Vector3(),
            )!;
            expect(Math.max(Math.abs(point.x), Math.abs(point.z))).toBeLessThan(edge);
          }
      }
    },
  );

  it("uses one fitted hero through travel, casts, hits, detail changes and defeat", async () => {
    const f = fixture();
    const appearance = resolveSpriteAppearance({ gender: "Female" });
    const sources = async () => ({});
    const look = fitted.fittedAppearance(appearance, { designs: {} });
    f.read.mockResolvedValue(look);
    const create = vi.spyOn(caster, "createFittedCombatMotion").mockResolvedValue({
      ...f.hero,
      readyFor: () => true,
    } as never);
    const scene = await createChakraStormScene({ ...f.options, appearance, sources });
    cleanups.push(scene.dispose);
    expect(f.read).toHaveBeenCalledWith(
      appearance,
      expect.any(AbortSignal),
      sources,
      false,
    );
    expect(create.mock.calls[0]?.[0].look).toBe(look);
    expect(create.mock.calls[0]?.[0].cues.has("die")).toBe(true);
    const rect = f.game.canvas.getBoundingClientRect();
    rect.width = 1440;
    rect.height = 1440;
    f.frame(100);
    const projection = (1 + (2 * 26) / Math.hypot(30, 26)) / 3;
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(
      ((2.7 * 1440) / 29.25) * projection,
    );
    expect(f.hero.setDetail.mock.calls.at(-1)?.[0]).toBe("medium");
    rect.width = 320;
    rect.height = 240;
    f.state.hero.move = 0;
    f.frame(200);
    f.state.hero.move = -1;
    f.state.events.push({ type: "cast", jutsu: "ember", x: 0, y: 0 });
    f.frame(300);
    f.state.events.push({ type: "hurt", amount: 2 });
    f.frame(400);
    f.state.over = true;
    f.state.won = false;
    f.frame(500);
    expect(f.hero.render.mock.calls.map(([cue]) => cue)).toEqual([
      "idle",
      "walk",
      "spellcast",
      "hurt",
      "die",
    ]);
    expect(f.hero.setDetail.mock.calls.at(-1)?.[0]).toBe("distant");
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(
      ((2.7 * 240) / 29.25) * projection,
    );
    expect(create).toHaveBeenCalledTimes(1);
    expect(motion.createCharacterModelMotion).not.toHaveBeenCalled();
  });

  it("keeps long beards on the fitted rig through casting and defeat", async () => {
    const f = fixture();
    const appearance = resolveSpriteAppearance({});
    appearance.layers.push({ slot: "beard", profile: "beard-long", color: "black" });
    const look = fitted.fittedAppearance(appearance, { designs: {} });
    f.read.mockResolvedValue(look);
    const create = vi.spyOn(caster, "createFittedCombatMotion").mockResolvedValue({
      ...f.hero,
      readyFor: () => true,
    } as never);
    const scene = await createChakraStormScene({ ...f.options, appearance });
    cleanups.push(scene.dispose);
    expect(create.mock.calls[0]?.[0].look).toBe(look);
    expect(create.mock.calls[0]?.[0].cues.has("die")).toBe(true);
    expect(motion.createCharacterModelMotion).not.toHaveBeenCalled();
  });

  it.each(["Male", "Female"])(
    "keeps both %s hero weapons stowed when casting",
    async (gender) => {
      const f = fixture();
      const appearance = resolveSpriteAppearance({ gender });
      appearance.layers.push(
        { slot: "HAND_1", profile: "sword", color: "black" },
        { slot: "HAND_2", profile: "dagger", color: "black", mirror: true },
      );
      const look = fitted.fittedAppearance(appearance, { designs: {} });
      f.read.mockResolvedValue(look);
      const create = vi.spyOn(caster, "createFittedCombatMotion").mockResolvedValue({
        ...f.hero,
        readyFor: () => true,
      } as never);
      const scene = await createChakraStormScene({ ...f.options, appearance });
      cleanups.push(scene.dispose);
      expect(create.mock.calls[0]?.[0].look.attachments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ socket: "RightStow", profile: "sword" }),
          expect.objectContaining({ socket: "LeftStow", profile: "dagger" }),
        ]),
      );
      expect(motion.createCharacterModelMotion).not.toHaveBeenCalled();
    },
  );

  it("keeps a held blade on the original outfit when its mount cannot clear the fall", async () => {
    const f = fixture();
    const appearance = resolveSpriteAppearance({});
    appearance.layers.push({ slot: "HAND_1", profile: "saber", color: "black" });
    f.read.mockResolvedValue(fitted.fittedAppearance(appearance, { designs: {} }));
    const create = vi.spyOn(caster, "createFittedCombatMotion");
    const scene = await createChakraStormScene({ ...f.options, appearance });
    cleanups.push(scene.dispose);
    expect(create).not.toHaveBeenCalled();
    expect(motion.createCharacterModelMotion).toHaveBeenCalledWith(
      expect.objectContaining({ appearance }),
    );
  });

  it("releases an incomplete fitted rig before the run starts", async () => {
    const f = fixture();
    f.read.mockResolvedValue(
      fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} }),
    );
    const dispose = vi.fn();
    vi.spyOn(caster, "createFittedCombatMotion").mockResolvedValue({
      readyFor: (cue: string) => cue !== "die",
      dispose,
    } as never);
    const scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(motion.createCharacterModelMotion).toHaveBeenCalledTimes(1);
  });

  it("follows live map detail, shadow and wind choices through both arena passes", async () => {
    const f = fixture(),
      scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    const shadow = new OrthographicCamera();
    const before = f.game.setBeforeRender.mock.calls[0]?.[0];
    f.game.detail.scenery = "sparse";
    f.game.visualEffects.wind = false;
    f.game.visualEffects.dayNight = false;
    f.game.visualEffects.shadows = false;
    f.frame(100);
    before?.(f.game.camera, shadow);
    expect(f.ground.updateCulling).toHaveBeenLastCalledWith(
      f.game.camera,
      shadow,
      20,
      f.game.canvas.height,
    );
    expect(f.sky.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        breezy: false,
        shadows: false,
        sun: expect.objectContaining({ day: 1, warmth: 0 }),
      }),
    );
    f.game.detail.scenery = "dense";
    f.game.visualEffects.wind = true;
    f.game.visualEffects.shadows = true;
    f.frame(150);
    before?.(f.game.camera, shadow);
    expect(f.ground.updateCulling).toHaveBeenLastCalledWith(
      f.game.camera,
      shadow,
      58,
      f.game.canvas.height,
    );
    expect(f.sky.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ breezy: true, shadows: true }),
    );
  });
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

  it("turns into guard when a threat enters casting range and relaxes when it falls", async () => {
    const f = fixture();
    const scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    f.frame(100);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("idle");
    for (let i = 0; i < 30 && !f.state.enemies.length; i++) stepCs(f.state);
    const enemy = f.state.enemies[0]!;
    f.state.enemies = [enemy];
    enemy.x = 2;
    enemy.y = 0;
    f.state.events.length = 0;
    f.frame(150);
    f.frame(315);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("combat");
    expect(f.hero.root.parent?.rotation.y).toBeCloseTo(Math.PI / 2);
    enemy.hp = 0;
    f.frame(400);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("idle");
  });

  it("follows the wading tick and stops at cover without stepping in place", async () => {
    const f = fixture(),
      scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    const { hero, ground } = f.state,
      pond = ground.ponds[0]!,
      obstacle = ground.obstacles[0]!;
    hero.move = 0;
    hero.x = pond.x;
    hero.y = pond.y;
    f.view.pending = CS_TICK_SECONDS / 2;
    f.frame(100);
    stepCs(f.state);
    expect(f.hero.root.parent?.position.x).toBeCloseTo(((pond.x + hero.x) / 2) * 1.5);
    hero.x = obstacle.x - (obstacle.radius + CS_HERO.radius * 0.8);
    hero.y = obstacle.y;
    f.frame(150);
    expect(f.hero.root.parent?.position.x).toBeCloseTo(hero.x * 1.5);
    expect(f.hero.render.mock.calls.at(-1)?.[0]).toBe("idle");
  });

  it("matches the hero stride to dry running and wading even across tick boundaries", async () => {
    const f = fixture();
    Object.assign(f.hero, { strideLengths: { walk: 1, jog: 2, sprint: 3 } });
    const scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    expect(motion.createCharacterModelMotion).toHaveBeenCalledWith(
      expect.objectContaining({ travel: true }),
    );
    f.state.hero.move = 0;
    f.frame(100);
    stepCs(f.state);
    f.frame(150);
    const dry = travelStride(CS_HERO.speed);
    expect(f.hero.render.mock.calls.at(-1)?.[3]).toEqual(dry);
    expect(f.hero.render.mock.calls.at(-1)?.[1]).toBeCloseTo(
      (CS_HERO.speed * CS_TICK_SECONDS * f.hero.duration()) /
        (2 + (dry.blend?.weight ?? 0)),
    );
    const pond = f.state.ground.ponds[0]!;
    f.state.hero.x = pond.x;
    f.state.hero.y = pond.y;
    f.frame(200);
    const wet = travelStride(CS_HERO.speed * CS_WADE_SPEED);
    expect(f.hero.render.mock.calls.at(-1)?.[3]).toEqual({
      gait: wet.gait,
      blend: { gait: "jog", weight: expect.closeTo(wet.blend?.weight ?? 0, 6) },
    });
  });

  it("keeps the scaled hero within the walk cycle limit", async () => {
    const f = fixture(),
      scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    f.state.hero.move = 0;
    f.frame(100);
    stepCs(f.state);
    f.frame(150);
    expect(f.hero.render.mock.calls.at(-1)?.[1]).toBeCloseTo(
      CS_TICK_SECONDS * MAX_STRIDE_CYCLES_PER_SECOND * f.hero.duration(),
    );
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
    expect(f.options.onFrame).toHaveBeenLastCalledWith(0, 0);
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
      expect(f.options.onFrame).toHaveBeenLastCalledWith(0, 0);
      expect(f.game.renderNow.mock.calls.at(-1)?.[0].rate).toBe(MAX_FRAME_RATE);
    },
  );

  it("lets a hit interrupt a cast without restarting reactions on every hit or spell", async () => {
    const f = fixture();
    const scene = await createChakraStormScene(f.options);
    cleanups.push(scene.dispose);
    const cast = { type: "cast", jutsu: "ember", x: 0, y: 0 } as const;
    const hurt = { type: "hurt", amount: 2 } as const;
    f.state.events.push(cast);
    f.frame(100);
    f.state.events.push(cast);
    f.frame(300);
    expect(f.hero.render).toHaveBeenLastCalledWith("spellcast", 0.2, false, undefined);
    f.state.events.push(hurt, cast);
    f.frame(400);
    expect(f.hero.render).toHaveBeenLastCalledWith("hurt", 0, false, undefined);
    f.state.events.push(hurt);
    f.frame(650);
    expect(f.hero.render).toHaveBeenLastCalledWith("hurt", 0.25, false, undefined);
    f.state.events.push(cast);
    f.frame(1000);
    expect(f.hero.render).toHaveBeenLastCalledWith("spellcast", 0, false, undefined);
    expect(f.state.events).toHaveLength(0);
  });

  it.each([false, true])(
    "settles long falls only after the final pose with reduced motion %s",
    async (reduced) => {
      const f = fixture();
      f.hero.duration = () => 4.4;
      f.game.visualEffects.spriteAnimations = !reduced;
      const scene = await createChakraStormScene(f.options);
      cleanups.push(scene.dispose);
      f.state.over = true;
      f.state.won = false;
      f.frame(100);
      f.frame(2700);
      expect(f.callbacks.size).toBe(reduced ? 0 : 1);
      f.frame(4500);
      expect(f.hero.render).toHaveBeenLastCalledWith("die", 4.4, false, undefined);
      expect(f.callbacks.size).toBe(0);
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
