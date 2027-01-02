import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  Bone,
  BoxGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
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
import * as telemetry from "@/libs/rendering/telemetry";
import * as clips from "@/libs/rendering/world3d/characterAnimation";
import * as appearance from "@/libs/rendering/world3d/characterAppearance";
import * as crowds from "@/libs/rendering/world3d/characterCrowd";
import * as motion from "@/libs/rendering/world3d/characterMotion";
import { humanStrideLengths } from "@/libs/rendering/world3d/characterWalk";
import * as feedback from "@/libs/rendering/world3d/combatFeedback";
import * as fitted from "@/libs/rendering/world3d/fittedCombatLoader";
import * as world from "@/libs/rendering/world3d/scene";
import * as actors from "@/libs/rendering/world3d/towerDefenseActors";
import * as models from "@/libs/rendering/world3d/towerDefenseModels";
import * as overlays from "@/libs/rendering/world3d/towerDefenseOverlay";
import * as terrain from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_HERO_ZONE, TD_SPAWN_RADIUS } from "@/libs/towerDefense/balance";
import { applyAction, createRun, stepRun } from "@/libs/towerDefense/sim";
import { DEFAULT_VISUAL_EFFECTS, worldDetails } from "@/libs/visualEffects";
import { installMatchMedia } from "../../setup/browserGlobals";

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

const cloneBatch = () => {
  const container = new Group();
  return {
    container,
    dispose: vi.fn(() => {
      container.removeFromParent();
    }),
    begin: vi.fn(),
    add: vi.fn(),
    commit: vi.fn(),
  };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Project the visible body length and shoulder depth into the fitted viewport. */
const heroPixels = (camera: OrthographicCamera, width: number) =>
  ((0.9 + (1.8 * camera.position.z) / camera.position.length()) * width) /
  (camera.right - camera.left);

const fixture = (width = 800, height = 600, hasClones = true) => {
  const mount = document.createElement("div"),
    canvas = document.createElement("canvas"),
    owner = new AbortController(),
    camera = new OrthographicCamera(),
    scene = new Scene(),
    dispose = vi.fn(),
    renderNow = vi.fn(),
    listeners = new Set<(now: number) => void>(),
    state = createRun(
      {
        seed: "native",
        startWave: 1,
        bestWave: 1,
        level: 1,
        dojo: hasClones ? { ul_clones: 1 } : {},
      },
      true,
    ),
    view: TowerDefenseSceneView = { state, pending: 0, reticle: null, mode: "aim" };
  document.body.append(mount);
  mount.append(canvas);
  cleanups.push(() => {
    owner.abort();
    mount.remove();
  });
  Object.defineProperties(canvas, {
    clientWidth: { value: width },
    clientHeight: { value: height },
  });
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON() {},
  });
  let active = true,
    paused = false;
  canvas.setPointerCapture = vi.fn();
  canvas.releasePointerCapture = vi.fn();
  const controls = new OrbitControls(camera, canvas);
  cleanups.push(() => controls.dispose());
  const game = {
    scene,
    camera,
    canvas,
    controls,
    lighting: {
      sun: new DirectionalLight(),
      ambient: new HemisphereLight(),
    },
    modelPixelRatio: 1,
    detail: worldDetails("auto", {}),
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    isActive: () => active && !paused,
    setPaused: vi.fn((value: boolean) => {
      paused = value;
      wake();
    }),
    renderNow,
    setShadows: vi.fn(),
    setBeforeRender: vi.fn(
      (
        _callback: (camera: OrthographicCamera, shadow: OrthographicCamera) => void,
      ) => {},
    ),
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
      updateCulling: vi.fn(),
      point: (x: number, y: number, above = 0, target = new Vector3()) =>
        target.set(x * 1.5, above, -y * 1.5),
    },
    enemies = {
      ...root(),
      records: new Map(),
      sync: vi.fn((run: typeof state) => new Set(run.enemies.map((enemy) => enemy.id))),
      render: vi.fn(),
      attack: vi.fn(),
    },
    props = {
      ...root(),
      discharge: vi.fn(),
      sync: vi.fn(),
      render: vi.fn(),
      equipKnife: vi.fn(),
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
    clone = cloneBatch(),
    cloneModel = { dispose: vi.fn() };
  vi.spyOn(terrain, "createWorldTowerDefenseTerrain").mockResolvedValue(ground);
  vi.spyOn(actors, "createTowerDefenseActors").mockResolvedValue(enemies as never);
  vi.spyOn(models, "createTowerDefenseModels").mockResolvedValue(props);
  const loadHero = vi
    .spyOn(fitted, "loadFittedCombatMotion")
    .mockResolvedValue(undefined);
  vi.spyOn(motion, "createCharacterModelMotion").mockResolvedValue(hero as never);
  const load = vi.spyOn(appearance, "loadCharacterModelAppearance").mockImplementation(
    async (_, __, ___, options) =>
      ({
        ...cloneModel,
        root: new Group(),
        matchesDetail: (next: string) => next === options?.detail,
        matchesAnimationLayout: () => true,
      }) as never,
  );
  const release = vi.fn();
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockImplementation((_, name) => ({
    resource: Promise.resolve(new AnimationClip(name, 1, [])),
    release,
  }));
  const batch = vi.spyOn(crowds, "createCharacterCrowd").mockReturnValue(clone);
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
    loadHero,
    enemies,
    props,
    hero,
    numbers,
    overlay,
    clone,
    cloneModel,
    load,
    batch,
    release,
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
  it("skips the decoy rig and walk clips when the run cannot summon clones", async () => {
    const f = fixture(800, 600, false);
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.frame(100);
    f.game.detail.models = "distant";
    f.frame(200);
    expect(f.load).not.toHaveBeenCalled();
    expect(f.batch).not.toHaveBeenCalled();
    expect(f.hero.prepare).not.toHaveBeenCalledWith("walk");
    expect(f.hero.render).toHaveBeenCalled();
    expect(f.options.onError).not.toHaveBeenCalled();
  });

  it("keeps decoys facing their path and throws from the closest one on the simulation clock", async () => {
    const f = fixture();
    const poses: { at: Vector3; facing: Vector3; time: number }[] = [];
    f.clone.add.mockImplementation((matrix: Matrix4, _clip: string, time: number) => {
      poses.push({
        at: new Vector3().setFromMatrixPosition(matrix),
        facing: new Vector3(0, 0, 1).transformDirection(matrix),
        time,
      });
    });
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.events.length = 0;
    f.frame(100);
    expect(f.clone.add).not.toHaveBeenCalled();
    expect(f.clone.commit).toHaveBeenCalledTimes(1);
    expect(f.clone.commit).toHaveBeenCalledWith(expect.any(Number), "silhouette");
    f.clone.commit.mockClear();
    f.state.clonesUntil = 5;
    f.enemies.records.set(7, { x: 6, y: 0 });
    const shot = {
      type: "throw",
      from: "clone",
      x: 0,
      y: 0,
      targetId: 7,
      due: 9,
      crit: false,
      element: "physical",
    } as const;
    f.state.events.push(shot);
    f.frame(200);
    expect(f.props.launch.mock.calls[0]?.[0]).toEqual({ ...shot, x: 1.6 });
    expect(
      f.props.launch.mock.calls[0]?.[5].distanceTo(new Vector3(2.4, 1.9, 0)),
    ).toBeLessThan(1e-6);
    expect(shot.x).toBe(0);
    const bounce = { ...shot, from: "ricochet" as const, sourceId: 8, x: 5 };
    f.state.events.push(bounce);
    f.frame(300);
    expect(f.props.launch.mock.calls.at(-1)?.[0]).toEqual(bounce);
    expect(f.props.launch.mock.calls.at(-1)?.[5]).toBeUndefined();
    expect(poses.slice(6)).toEqual(poses.slice(0, 6));
    f.state.tick++;
    f.frame(400);
    for (let i = 0; i < 6; i++) {
      const first = poses[i]!,
        next = poses[i + 12]!;
      const travel = next.at.clone().sub(first.at);
      expect(next.time - first.time).toBeCloseTo(
        travel.length() / (humanStrideLengths.male.walk * 1.5),
        4,
      );
      expect(travel.normalize().dot(first.facing)).toBeGreaterThan(0.999);
    }
    f.state.tick = f.state.clonesUntil;
    f.frame(500);
    expect(f.clone.container.parent?.visible).toBe(false);
    expect(f.clone.commit).toHaveBeenCalledTimes(3);
  });

  it("uses the nearest free wrist for simultaneous stars headed to one target", async () => {
    const f = fixture();
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.events.length = 0;
    f.state.clonesUntil = 5;
    f.enemies.records.set(7, { x: 6, y: 0 });
    const shot = {
      type: "throw",
      from: "clone",
      x: 0,
      y: 0,
      targetId: 7,
      due: 9,
      crit: false,
      element: "physical",
    } as const;
    for (let i = 0; i < 7; i++) f.state.events.push(shot);
    f.frame(100);
    const calls = f.props.launch.mock.calls;
    expect(calls).toHaveLength(7);
    const origins = new Set(calls.slice(0, 6).map(([, , , , , hand]) => hand));
    expect(origins.size).toBe(6);
    expect(calls[0]?.[0]).toEqual({ ...shot, x: 1.6 });
    expect(calls[6]?.[5]).toBe(calls[0]?.[5]);
    f.state.events.push(shot);
    f.frame(200);
    expect(calls[7]?.[5]).toBe(calls[0]?.[5]);
  });

  it("guards while charged, winds up as the next shot approaches, follows through across quick shots and gives reactions priority", async () => {
    const f = fixture(800, 600, false);
    const finishPoseBlend = vi.fn();
    const wrist = new Bone();
    wrist.name = "RightHand";
    f.hero.root.add(wrist);
    const render = vi.fn((_name: string, _seconds: number, _loop: boolean) => true);
    f.loadHero.mockResolvedValue({
      ...f.hero,
      duration: () => 2,
      contact: () => 0.4,
      finishPoseBlend,
      render,
    } as never);
    const scene = await createTowerDefenseScene(f.options);
    cleanups.push(scene.dispose);
    const setup = f.loadHero.mock.calls[0]?.[0];
    expect(
      setup?.appearance.layers.some(
        (layer) => layer.slot === "THROWN" && layer.profile === "shuriken",
      ),
    ).toBe(true);
    expect(setup?.cues.has("throw")).toBe(true);
    expect(motion.createCharacterModelMotion).not.toHaveBeenCalled();
    f.frame(100);
    expect(render).toHaveBeenLastCalledWith("idle", 0.1, true);
    applyAction(f.state, [0, "call"]);
    for (let i = 0; i < 60 && !f.state.enemies.length; i++) stepRun(f.state);
    expect(f.state.enemies.length).toBeGreaterThan(0);
    f.state.events.length = 0;
    for (const enemy of f.state.enemies) {
      enemy.x = f.state.hero.x + 1;
      enemy.y = f.state.hero.y;
    }
    f.state.hero.shotAcc = 1;
    f.frame(200);
    expect(render).toHaveBeenLastCalledWith("combat", 0.2, true);
    for (const remaining of [0.15, 0.1]) {
      f.state.hero.shotAcc = 1 - remaining * f.state.stats.rate;
      f.frame(500 - remaining * 1000);
      expect(render.mock.calls.at(-1)?.[0]).toBe("throw");
      expect(render.mock.calls.at(-1)?.[1]).toBeCloseTo(0.8 - remaining);
    }
    f.state.hero.shotAcc = 1;
    const shot = {
      type: "throw",
      from: "hero",
      x: 0,
      y: 0,
      targetId: 1,
      due: 10,
      crit: false,
      element: "physical",
    } as const;
    for (const now of [500, 600, 700]) {
      f.state.events.push(shot);
      f.frame(now);
      expect(render.mock.calls.at(-1)?.[1]).toBeCloseTo(0.8 + (now - 500) / 1000);
    }
    expect(f.props.launch).toHaveBeenCalledTimes(3);
    f.frame(800);
    expect(render).toHaveBeenLastCalledWith("combat", 0.8, true);
    f.state.events.push(shot);
    f.frame(1100);
    expect(render).toHaveBeenLastCalledWith("throw", 0.8, false);
    f.state.events.push({ type: "heroHit" }, shot);
    f.frame(1200);
    expect(render).toHaveBeenLastCalledWith("hurt", 0, false);
    expect(f.props.launch).toHaveBeenCalledTimes(5);
    expect(finishPoseBlend).toHaveBeenCalled();
    f.state.events.push({ type: "heroHit" });
    f.frame(1250);
    expect(render).toHaveBeenLastCalledWith("hurt", 0.05, false);
    f.state.over = true;
    f.state.won = false;
    f.game.visualEffects.spriteAnimations = false;
    f.frame(1300);
    expect(render).toHaveBeenLastCalledWith("die", 2, false);
    expect(f.options.onError).not.toHaveBeenCalled();
  });

  it("reserves the throwing hand for outfits that can stow all weapons", () => {
    for (const gender of ["Male", "Female"] as const) {
      const initial = resolveSpriteAppearance({ gender });
      const main = { slot: "HAND_1", profile: "dagger", color: "black" } as const;
      const spare = { ...main, slot: "HAND_2", mirror: true } as const;
      const appearance = { ...initial, layers: [...initial.layers, main] };
      const pair = {
        ...initial,
        layers: [
          ...initial.layers,
          { ...main, profile: "katana" },
          { ...spare, profile: "katana" },
        ],
      };
      expect(fitted.unarmedGuard(pair, "volley")).toBe(true);
      expect(fitted.unarmedGuard(pair, "stowed")).toBe(true);
      const volleyOnly = {
        ...initial,
        layers: [
          ...initial.layers,
          { ...main, profile: gender === "Male" ? "katana" : "sword" },
          { ...spare, profile: "whip" },
        ],
      };
      expect(fitted.unarmedGuard(volleyOnly, "volley")).toBe(true);
      expect(fitted.unarmedGuard(volleyOnly, "stowed")).toBe(false);
      expect(fitted.unarmedGuard(appearance, "stowed")).toBe(true);
      expect(fitted.unarmedGuard(appearance, "attacker")).toBe(false);
      expect(
        fitted.unarmedGuard(
          { ...initial, layers: [...initial.layers, { ...main, profile: "sword" }] },
          "stowed",
        ),
      ).toBe(true);
      expect(
        fitted.unarmedGuard(
          {
            ...initial,
            layers: [...appearance.layers, { ...spare, profile: "sword" }],
          },
          "stowed",
        ),
      ).toBe(gender === "Male");
      expect(
        fitted.unarmedGuard(
          { ...initial, layers: [...appearance.layers, spare] },
          "stowed",
        ),
      ).toBe(false);
    }
  });

  it.each(["Kunai", "ThrownDagger", "Shuriken"])(
    "registers the %s grip for the matching flight pool",
    async (name) => {
      const f = fixture();
      const item = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
      item.name = name;
      item.visible = false;
      f.hero.root.add(item);
      f.loadHero.mockResolvedValue({
        ...f.hero,
        duration: () => 2,
        contact: () => 0.4,
        finishPoseBlend: vi.fn(),
      } as never);
      const scene = await createTowerDefenseScene(f.options);
      cleanups.push(scene.dispose);
      f.frame(100);
      if (name === "Shuriken") expect(f.props.equipKnife).not.toHaveBeenCalled();
      else
        expect(f.props.equipKnife).toHaveBeenCalledWith(item, f.game.camera.position);
      expect(f.props.render.mock.calls[0]?.[6]).toBeGreaterThan(0);
      item.geometry.dispose();
      item.material.dispose();
    },
  );

  it("keeps the equipped projectile and releases a rig without a release marker", async () => {
    const f = fixture();
    const dispose = vi.fn();
    f.loadHero.mockResolvedValue({ contact: () => undefined, dispose } as never);
    const initial = resolveSpriteAppearance({ gender: "Female" });
    const appearance = {
      ...initial,
      layers: [
        ...initial.layers,
        { slot: "THROWN", profile: "shuriken", color: "black" } as const,
      ],
    };
    const scene = await createTowerDefenseScene({ ...f.options, appearance });
    cleanups.push(scene.dispose);
    expect(f.loadHero.mock.calls[0]?.[0].appearance).toBe(appearance);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(motion.createCharacterModelMotion).toHaveBeenCalledTimes(1);
  });

  it("releases a mixed volley from the displayed hero, decoy and archer in event order", async () => {
    const f = fixture();
    const hand = new Group();
    hand.name = "hand-1";
    f.hero.root.add(hand);
    f.hero.render.mockImplementation(() => {
      hand.position.set(0.25, 1, 0.5);
    });
    f.clone.add.mockImplementation(
      (
        matrix: Matrix4,
        _clip: string,
        _time: number,
        _loop: boolean,
        effect?: crowds.CrowdAppearance,
      ) => {
        effect?.rightHand?.set(0.1, 0.8, 0.2).applyMatrix4(matrix);
      },
    );
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.events.length = 0;
    f.state.clonesUntil = 5;
    f.enemies.records.set(7, { x: 6, y: 0 });
    const shot = {
      type: "throw",
      from: "hero",
      x: 0,
      y: 0,
      targetId: 7,
      due: 9,
      crit: false,
      element: "physical",
    } as const;
    f.enemies.records.set(9, { x: -6, y: 0 });
    const grip = new Vector3(-8, 2, 0.3);
    f.enemies.render.mockImplementation(() => {
      f.enemies.records.get(9).bowGrip = grip;
    });
    f.state.events.push(
      shot,
      { ...shot, from: "clone" },
      { ...shot, targetId: 9 },
      {
        ...shot,
        from: "ricochet",
        sourceId: 8,
      },
      { type: "enemyShot", sourceId: 9, x: -6, y: 0, due: 9 },
      { type: "enemyShot", sourceId: 7, x: 6, y: 0, due: 9 },
    );
    f.frame(100);
    const calls = f.props.launch.mock.calls;
    expect(calls.map(([event]) => event.from ?? event.type)).toEqual([
      "hero",
      "clone",
      "hero",
      "ricochet",
      "enemyShot",
      "enemyShot",
    ]);
    expect(calls[0]?.[5].distanceTo(new Vector3(0.75, 1.5, -0.375))).toBeLessThan(1e-6);
    expect(calls[1]?.[5].distanceTo(new Vector3(2.25, 1.2, -0.3))).toBeLessThan(1e-6);
    expect(calls[2]?.[5]).toEqual(calls[0]?.[5]);
    expect(calls[3]?.[5]).toBeUndefined();
    expect(calls[4]?.[5]).toBe(grip);
    expect(calls[5]?.[5]).toBeUndefined();
    f.frame(200);
    expect(calls).toHaveLength(6);
    // Another volley during recovery keeps the entire 600 ms gesture.
    f.state.events.push(shot);
    f.frame(600);
    expect(f.hero.render).toHaveBeenLastCalledWith("slash", 0.5, false);
    expect(calls).toHaveLength(7);
    f.state.events.push(shot);
    f.frame(700);
    expect(f.hero.render).toHaveBeenLastCalledWith("slash", 0, false);
    expect(calls).toHaveLength(8);
  });

  it("prepares decoys while a restored run is loading and holds their poses with reduced motion", async () => {
    const f = fixture();
    f.view.state = null;
    f.game.visualEffects.spriteAnimations = false;
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.frame(100);
    f.view.state = f.state;
    f.state.clonesUntil = 100;
    f.frame(200);
    f.state.tick = 50;
    f.frame(300);
    expect(f.clone.add).toHaveBeenCalledTimes(12);
    for (const call of f.clone.add.mock.calls) expect(call[2]).toBe(0);
  });

  it.each([
    [1080, 810],
    [390, 680],
    [1440, 640],
  ])("frames every approach in a %i by %i arena", async (width, height) => {
    const f = fixture(width, height);
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.frame(100);
    const radius = TD_SPAWN_RADIUS * terrain.TOWER_DEFENSE_UNIT;
    for (let i = 0; i < 32; i++) {
      const angle = (i * Math.PI) / 16;
      for (const y of [0, 3.1]) {
        const p = new Vector3(
          radius * Math.cos(angle),
          y,
          radius * Math.sin(angle),
        ).project(f.game.camera);
        expect(Math.abs(p.x)).toBeLessThan(0.95);
        expect(Math.abs(p.y)).toBeLessThan(0.9);
      }
    }
  });

  it("shares the hero's small-screen silhouette budget with every clone", async () => {
    const f = fixture(300, 400);
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.clonesUntil = f.state.tick + 5;
    f.frame(100);
    const pixels = heroPixels(f.game.camera, 300);
    expect(pixels).toBeLessThan(20);
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(pixels);
    expect(f.clone.commit.mock.calls[0]?.[0]).toBeCloseTo(pixels);
    expect(f.clone.commit.mock.calls[0]?.[1]).toBe("silhouette");
    expect(f.clone.commit.mock.calls.at(-1)?.[0]).toBeCloseTo(pixels);
    expect(f.clone.commit.mock.calls.at(-1)?.[1]).toBeUndefined();
    expect(f.clone.add).toHaveBeenCalledTimes(6);
    f.game.modelPixelRatio = 0.6;
    f.frame(200);
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(pixels * 0.6);
    expect(f.clone.commit.mock.calls.at(-1)?.[0]).toBeCloseTo(pixels * 0.6);
  });

  it("uses the hero's capped tier for decoys and retints the replacement before drawing", async () => {
    const f = fixture(2400, 1800);
    f.game.detail.models = "distant";
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    expect(f.load.mock.calls[0]?.[3]?.detail).toBe("distant");
    const replacement = cloneBatch(),
      geometry = new BoxGeometry(),
      material = new MeshBasicMaterial({ alphaHash: true, side: DoubleSide }),
      mesh = new Mesh(geometry, material);
    cleanups.push(() => {
      geometry.dispose();
      material.dispose();
    });
    mesh.castShadow = true;
    replacement.container.add(mesh);
    f.batch.mockReturnValueOnce(replacement);
    f.state.clonesUntil = f.state.tick + 5;
    f.game.detail.models = "medium";
    f.frame(100);
    expect(f.hero.setDetail).toHaveBeenLastCalledWith("medium", expect.any(Number));
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(
      heroPixels(f.game.camera, 2400),
    );
    expect(f.load.mock.calls[1]?.[3]?.detail).toBe("medium");
    expect(f.clone.add).toHaveBeenCalledTimes(6);
    expect(f.clone.dispose).not.toHaveBeenCalled();
    await settle();
    expect(f.clone.dispose).toHaveBeenCalledTimes(1);
    expect(mesh.castShadow).toBe(false);
    expect(material.alphaHash).toBe(false);
    expect(material.forceSinglePass).toBe(true);
    expect(material.side).toBe(DoubleSide);
    expect(material.opacity).toBe(0.5);
    expect(material.color.getHex()).toBe(0x9fbfff);
    f.batch.mock.calls.at(-1)?.[3]?.invalidate?.();
    expect(material.color.getHex()).toBe(0x9fbfff);
    f.frame(200);
    expect(replacement.add).toHaveBeenCalledTimes(6);
    expect(f.load).toHaveBeenCalledTimes(2);
    instance.dispose();
    expect(replacement.dispose).toHaveBeenCalledTimes(1);
    expect(f.release).toHaveBeenCalledTimes(1);
  });

  it("keeps the active decoys and reports a failed detail change once", async () => {
    const f = fixture(2400, 1800),
      report = vi
        .spyOn(telemetry, "reportRendererFailure")
        .mockImplementation(() => {}),
      instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.clonesUntil = f.state.tick + 5;
    const error = new Error("Missing decoy detail");
    f.load.mockRejectedValueOnce(error);
    f.game.detail.models = "distant";
    f.frame(100);
    await settle();
    f.frame(200);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]?.[0]).toBe(error);
    expect(f.clone.add).toHaveBeenCalledTimes(12);
    expect(f.clone.dispose).not.toHaveBeenCalled();
    expect(f.options.onError).not.toHaveBeenCalled();
  });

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
    expect(f.props.launch.mock.calls[0]?.[5]).toBeUndefined();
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

  it("clips raider colour to the main camera and keeps offscreen shadows when enabled", async () => {
    const f = fixture(),
      instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.game.visualEffects.sunlight = true;
    f.game.visualEffects.shadows = false;
    f.frame(100);
    expect(f.enemies.render.mock.calls.at(-1)?.slice(5)).toEqual([
      f.game.camera,
      false,
      f.state.tick,
    ]);
    f.game.visualEffects.shadows = true;
    f.view.pending = 0.05;
    f.frame(200);
    expect(f.enemies.render.mock.calls.at(-1)?.slice(5)).toEqual([
      f.game.camera,
      true,
      f.state.tick + 0.5,
    ]);
    expect(f.game.setShadows).toHaveBeenLastCalledWith(true);
  });

  it("maps ground taps through the physical camera and suspends the frame clock offscreen", async () => {
    const f = fixture(),
      instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.frame(100);
    const shadow = new OrthographicCamera();
    const before = f.game.setBeforeRender.mock.calls[0]?.[0];
    f.game.detail.scenery = "sparse";
    before?.(f.game.camera, shadow);
    expect(f.ground.updateCulling).toHaveBeenLastCalledWith(
      f.game.camera,
      shadow,
      20,
      f.game.canvas.height,
    );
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

  it("zooms around the defender and keeps taps and detail aligned with the visible field", async () => {
    const f = fixture();
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.hero.x = TD_HERO_ZONE;
    f.frame(100);
    const { camera } = f.game;
    const hero = new Vector3(TD_HERO_ZONE * terrain.TOWER_DEFENSE_UNIT, 0, 0);
    const x = hero.clone().project(camera).x;
    const pixels = heroPixels(camera, 800);
    const wheel = (deltaY: number) =>
      f.canvas.dispatchEvent(new WheelEvent("wheel", { deltaY }));
    wheel(-2000);
    f.frame(150);
    expect(camera.zoom).toBe(3);
    expect(hero.project(camera).x).toBeCloseTo(x, 6);
    expect(f.hero.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(pixels * camera.zoom);
    const point = new Vector3(3, 0, -1.5).project(camera);
    f.canvas.dispatchEvent(
      new PointerEvent("pointerdown", {
        button: 0,
        clientX: (point.x + 1) * 400,
        clientY: (1 - point.y) * 300,
      }),
    );
    expect(f.options.onTap.mock.calls[0]?.[0].x).toBeCloseTo(2, 6);
    expect(f.options.onTap.mock.calls[0]?.[0].y).toBeCloseTo(1, 6);
    f.canvas.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    instance.setPaused(true);
    wheel(2000);
    expect(camera.zoom).toBe(3);
    instance.setPaused(false);
    wheel(2000);
    f.frame(200);
    expect(camera.zoom).toBe(1);
    expect(f.game.controls.target.length()).toBe(0);
  });

  it("reserves pinches and cancelled touches for camera control without spending a blink", async () => {
    const f = fixture(375, 812);
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.view.mode = "blink";
    f.frame(100);
    const touch = (type: string, pointerId: number, x: number) =>
      f.canvas.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerType: "touch",
          pointerId,
          isPrimary: pointerId === 1,
          clientX: x,
          clientY: 300,
        }),
      );
    touch("pointerdown", 1, 100);
    touch("pointerdown", 2, 200);
    touch("pointermove", 2, 290);
    touch("pointerup", 2, 290);
    touch("pointerup", 1, 100);
    f.frame(150);
    expect(f.game.camera.zoom).toBeGreaterThan(1);
    touch("pointerdown", 1, 100);
    touch("pointermove", 1, 130);
    touch("pointerup", 1, 100);
    touch("pointerdown", 1, 100);
    touch("pointercancel", 1, 100);
    touch("pointerup", 1, 100);
    touch("pointerdown", 1, 100);
    expect(f.options.onTap).not.toHaveBeenCalled();
    touch("pointerup", 1, 102);
    expect(f.options.onTap).toHaveBeenCalledTimes(1);
  });

  it("keeps rendering through the last key of a long fitted fall", async () => {
    const f = fixture(800, 600, false);
    f.loadHero.mockResolvedValue({
      ...f.hero,
      duration: () => 3.85,
      contact: () => 0.2,
      finishPoseBlend: vi.fn(),
    } as never);
    const instance = await createTowerDefenseScene(f.options);
    cleanups.push(instance.dispose);
    f.state.over = true;
    f.state.won = false;
    f.frame(100);
    f.frame(2200);
    expect(f.listeners.size).toBe(1);
    f.frame(3950);
    expect(f.hero.render).toHaveBeenLastCalledWith("die", 3.85, false);
    expect(f.listeners.size).toBe(0);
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
