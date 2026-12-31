import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { generateFieldTerrain } from "@/libs/rendering/sectorGenerationClient";
import * as arena from "@/libs/rendering/world3d/arenaScenery";
import * as motionCrowds from "@/libs/rendering/world3d/characterMotionCrowds";
import { createFittedGearMaterial } from "@/libs/rendering/world3d/characterShading";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { createTowerDefenseActors } from "@/libs/rendering/world3d/towerDefenseActors";
import {
  ARCHER_ENTRY,
  ARCHER_PERIOD,
  ARCHER_RELEASE,
} from "@/libs/rendering/world3d/towerDefenseArcher";
import { createWorldTowerDefenseEffects } from "@/libs/rendering/world3d/towerDefenseEffects";
import { createTowerDefenseModels } from "@/libs/rendering/world3d/towerDefenseModels";
import references from "@/libs/rendering/world3d/towerDefenseModels.json";
import {
  createWorldTowerDefenseTerrain,
  prepareWorldTowerDefenseTerrain,
  TOWER_DEFENSE_UNIT,
} from "@/libs/rendering/world3d/towerDefenseTerrain";
import type { TdEnemyKind } from "@/libs/towerDefense/content";
import {
  createRun,
  stepRun,
  tdEnemyStep,
  tdSentryPosition,
  tdSentryRange,
} from "@/libs/towerDefense/sim";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const point = (x: number, y: number, height = 0, target = new Vector3()) =>
  target.set(x * 1.5, height, -y * 1.5);

it("primes only the next absent enemy family during an ordinary opening", async () => {
  const submitted: number[][] = [],
    add = vi.fn();
  vi.spyOn(motionCrowds, "createCharacterMotionCrowds").mockResolvedValue({
    container: new Group(),
    dispose: vi.fn(),
    setDetail: async () => {},
    setBackgroundDetail: async () => {},
    begin: vi.fn(),
    add,
    contact: () => undefined,
    duration: () => 1.8,
    commit: (heights) => {
      submitted.push(Array.from(heights ?? []));
    },
  });
  const crowd = await createTowerDefenseActors(
      new AbortController().signal,
      undefined,
      { detail: "distant" },
    ),
    state = createRun({ seed: "first", startWave: 1, bestWave: 1, level: 1, dojo: {} });
  cleanups.push(crowd.dispose);
  const next = state.spawnQueue[0]!;
  next.kind = "grunt";
  next.affixes = [];
  crowd.render(state, 0, false, point, 10);
  expect(submitted[0]).toEqual([27, 0, 0, 0, 0, 0]);
  next.boss = true;
  crowd.render(state, 0, false, point, 10);
  expect(submitted[1]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(add).not.toHaveBeenCalled();
  next.boss = false;
  while (state.tick < 200 && !state.enemies.length) stepRun(state);
  expect(state.enemies.length).toBeGreaterThan(0);
  state.spawnQueue = [{ ...next, kind: "grunt", boss: false }];
  state.enemies[0]!.size = 1.2;
  crowd.sync(state, 0, 2000);
  crowd.render(state, 2000, false, point, 10);
  expect(add).toHaveBeenCalled();
  expect(submitted[2]?.[0]).toBeCloseTo(32.4);
});

const encounter = async (kind: TdEnemyKind, hasBow = false) => {
  const add = vi.fn();
  vi.spyOn(motionCrowds, "createCharacterMotionCrowds").mockResolvedValue({
    container: new Group(),
    dispose: vi.fn(),
    setDetail: async () => {},
    setBackgroundDetail: async () => {},
    begin: vi.fn(),
    add,
    contact: (_family, attack) =>
      attack === "shoot" ? (hasBow ? ARCHER_RELEASE / ARCHER_PERIOD : undefined) : 0.35,
    duration: () => 1.2,
    commit: vi.fn(),
  });
  const crowd = await createTowerDefenseActors(new AbortController().signal),
    state = createRun(
      { seed: kind, startWave: 1, bestWave: 1, level: 1, dojo: {} },
      true,
    );
  cleanups.push(crowd.dispose);
  state.spawnQueue = [{ ...state.spawnQueue[0]!, kind, at: 0 }];
  state.stats.range = 0;
  while (!state.enemies.length && state.tick < 200) stepRun(state);
  const enemy = state.enemies[0]!;
  enemy.y = 0;
  enemy.moveReadyAt = Infinity;
  return { crowd, state, enemy, add };
};

it.each(["grunt", "swift", "brute", "medic", "boss"] as const)(
  "times %s contact and recovery against the simulation clock",
  async (kind) => {
    const { state, crowd, enemy, add } = await encounter(kind);
    const show = (now: number, fraction = 0) => {
      crowd.sync(state, 0.1, now);
      crowd.render(
        state,
        now,
        false,
        point,
        Infinity,
        undefined,
        false,
        state.tick + fraction,
      );
      return add.mock.calls.at(-1)!;
    };
    const action = kind === "medic" ? "spellcast" : "slash";
    enemy.x = enemy.stop + 1.5 * tdEnemyStep(enemy, state.tick + 1);
    show(0);
    stepRun(state);
    const raising = show(150, 0.5);
    expect(raising[2]).toBe(action);
    expect(raising[3]).toBeGreaterThan(0);
    stepRun(state);
    const ready = show(200);
    expect(ready[3]).toBeGreaterThan(raising[3]);
    expect(enemy.attackReadyAt).toBe(0);
    stepRun(state);
    expect(enemy.attackReadyAt).toBe(state.tick + enemy.attackTicks);
    const contact = show(300);
    expect(contact[2]).toBe(action);
    expect(contact[3]).toBeCloseTo(0.35 * 1.2);
    expect(show(4000)[3]).toBeCloseTo(contact[3]);
    stepRun(state);
    expect(show(4100)[3]).toBeGreaterThan(contact[3]);
    state.hero.x -= 2;
    expect(show(4200)[2]).toBe("combat");
    stepRun(state);
    expect(show(4300)[2]).toBe("walk");
  },
);

it("keeps the delayed draw through consecutive interruptions without releasing a projectile", async () => {
  const { state, crowd, enemy, add } = await encounter("archer");
  const show = (now: number, reduced = false) => {
    crowd.sync(state, 0.1, now);
    crowd.render(
      state,
      now,
      reduced,
      point,
      Infinity,
      undefined,
      false,
      state.tick + 0.8,
    );
    return add.mock.calls.at(-1)!;
  };
  enemy.x = enemy.stop + 0.001;
  const draw = show(0);
  expect(draw[2]).toBe("shoot");
  state.tick++;
  enemy.x = enemy.stop + Number.EPSILON * 8;
  const ready = show(100);
  expect(ready[3]).toBeGreaterThanOrEqual(draw[3]);
  const checkPaused = (now: number) => {
    const held = show(now);
    expect(held.slice(2, 5)).toEqual(["shoot", ready[3], false]);
    expect(held[5].bowGrip).toBeUndefined();
  };
  enemy.frozenUntil = state.tick + 1;
  checkPaused(125);
  state.tick++;
  enemy.stunUntil = state.tick + 1;
  checkPaused(225);
  state.tick++;
  state.tsukuyomiUntil = state.tick + 1;
  checkPaused(325);
  state.tick++;
  expect(show(425, true)[2]).toBe("combat");
  enemy.x = enemy.stop;
  expect(show(450)[2]).toBe("shoot");
  stepRun(state);
  expect(show(500)[3]).toBeCloseTo(0.6);
  enemy.stunUntil = state.tick + 1;
  const held = show(550);
  expect(held.slice(2, 5)).toEqual(["shoot", 0.6, false]);
  expect(held[5].bowGrip).toBeUndefined();
  expect(show(575, true).slice(2, 5)).toEqual(["combat", 0, true]);
  stepRun(state);
  expect(show(600)[3]).toBeGreaterThan(0.6);
});

it.each(["grunt", "swift", "brute", "archer", "medic", "boss"] as const)(
  "holds the displayed %s stride and facing through knockback and a blink",
  async (kind) => {
    const { state, crowd, enemy, add } = await encounter(kind);
    const frame = (now: number) => {
      crowd.sync(state, 0.1, now);
      crowd.render(state, now, false, point);
      const [, matrix, animation, time, loop] = add.mock.calls.at(-1)!;
      return {
        facing: new Vector3(0, 0, 1).transformDirection(matrix),
        position: new Vector3().setFromMatrixPosition(matrix),
        animation,
        time,
        loop,
      };
    };
    enemy.x = enemy.stop + 4;
    frame(0);
    enemy.x -= 0.5;
    const stride = frame(100);
    expect(stride.animation).toBe("walk");
    expect(stride.loop).toBeTrue();
    enemy.frozenUntil = state.tick + 5;
    enemy.x += 1;
    state.hero.y += 3;
    for (let i = 0; i < 5; i++) {
      const current = frame(200 + i * 100);
      expect(current.position.x).toBeGreaterThan(stride.position.x);
      expect(current).toEqual({ ...stride, position: current.position });
      state.tick++;
    }
    const resume = frame(700);
    expect(resume.facing).not.toEqual(stride.facing);
    state.tsukuyomiUntil = state.tick + 50;
    state.enemies.length = 0;
    expect(frame(800).animation).toBe("die");
  },
);

it("uses the walking draw only for the first shot and holds the exact release under a freeze", async () => {
  const { state, crowd, enemy, add } = await encounter("archer", true);
  const frame = (now: number, reduced = false) => {
    crowd.sync(state, 0.1, now);
    crowd.render(state, now, reduced, point);
    return add.mock.calls.at(-1)!;
  };
  enemy.x = enemy.stop;
  enemy.attackReadyAt = state.tick + 2;
  const opening = frame(0);
  expect(opening[2]).toBe("draw");
  expect(opening[3]).toBeCloseTo(ARCHER_RELEASE + ARCHER_ENTRY - 0.2);
  expect(opening[5].bowGrip).toBeUndefined();
  stepRun(state);
  const ready = frame(100);
  expect(ready[2]).toBe("draw");
  expect(ready[3]).toBeGreaterThan(opening[3]);
  stepRun(state);
  const hit = frame(200);
  expect(hit.slice(2, 5)).toEqual(["shoot", ARCHER_RELEASE, false]);
  expect(hit[5].bowGrip).toBeInstanceOf(Vector3);
  enemy.frozenUntil = state.tick + 2;
  stepRun(state);
  const held = frame(300);
  expect(held.slice(2, 5)).toEqual(hit.slice(2, 5));
  expect(held[5].bowGrip).toBeUndefined();
  stepRun(state);
  frame(400);
  stepRun(state);
  expect(frame(500)[3]).toBeGreaterThan(ARCHER_RELEASE);
  expect(frame(510, true).slice(2, 5)).toEqual(["combat", 0, true]);
  crowd.attack(enemy.id, 520);
  expect(frame(520, true).slice(2, 5)).toEqual(hit.slice(2, 5));
  state.enemies = [];
  expect(frame(530)[2]).toBe("die");
});

it("draws in range, releases on the shot, and discards a grip hidden on the next shot", async () => {
  const { state, crowd, enemy, add } = await encounter("archer");
  enemy.x = enemy.stop;
  enemy.attackReadyAt = state.tick + 2;
  crowd.sync(state, 0, 0);
  crowd.render(state, 0, false, point, Infinity, undefined, false, state.tick + 0.5);
  const draw = add.mock.calls.at(-1)!;
  expect(draw[2]).toBe("shoot");
  expect(draw[3]).toBeCloseTo(0.45);
  expect(draw[5].bowGrip).toBeUndefined();
  stepRun(state);
  stepRun(state);
  expect(
    state.events.some(
      (event) => event.type === "enemyShot" && event.sourceId === enemy.id,
    ),
  ).toBeTrue();
  const grip = new Vector3(1, 2, 3);
  add.mockImplementationOnce(
    (_family, _matrix, _animation, _seconds, _loop, effect) => {
      effect.bowGrip.copy(grip);
    },
  );
  crowd.sync(state, 0.1, 150);
  crowd.attack(enemy.id, 150);
  crowd.render(state, 150, false, point);
  const record = crowd.records.get(enemy.id)!;
  expect(add).toHaveBeenLastCalledWith(
    3,
    expect.any(Matrix4),
    "shoot",
    0.6,
    false,
    expect.any(Object),
  );
  expect(record.bowGrip).toEqual(grip);
  stepRun(state);
  crowd.sync(state, 0.1, 280);
  crowd.render(state, 280, false, point, Infinity, undefined, false, state.tick + 0.3);
  expect(add.mock.calls.at(-1)?.[3]).toBeCloseTo(0.73);
  expect(record.bowGrip).toBeUndefined();
  crowd.attack(enemy.id, 1800);
  crowd.render(state, 1800, true, point);
  expect(add.mock.calls.at(-1)?.[3]).toBeCloseTo(0.6);
  expect(record.bowGrip).toBeUndefined();
});

it("keeps a fallen raider through its final pose before releasing the slot", async () => {
  const begin = vi.fn(),
    add = vi.fn();
  vi.spyOn(motionCrowds, "createCharacterMotionCrowds").mockResolvedValue({
    container: new Group(),
    dispose: vi.fn(),
    setDetail: async () => {},
    setBackgroundDetail: async () => {},
    begin,
    add,
    contact: () => undefined,
    duration: () => 1.8,
    commit: vi.fn(),
  });
  const crowd = await createTowerDefenseActors(new AbortController().signal),
    state = createRun({ seed: "fall", startWave: 1, bestWave: 1, level: 1, dojo: {} }),
    camera = new OrthographicCamera();
  cleanups.push(crowd.dispose);
  for (let i = 0; i < 200 && !state.enemies.length; i++) stepRun(state);
  expect(state.enemies.length).toBeGreaterThan(0);
  const enemies = state.enemies.slice();
  enemies[0]!.hp = 0;
  const liveIds = crowd.sync(state, 0, 0);
  state.enemies.length = 0;
  expect(crowd.sync(state, 0, 100).size).toBe(0);
  expect(liveIds).toEqual(new Set(enemies.map((enemy) => enemy.id)));
  crowd.sync(state, 0, 1900);
  crowd.render(state, 1900, false, point, Infinity, camera);
  expect(begin).toHaveBeenCalledWith(camera, false);
  expect(add).toHaveBeenCalledWith(
    expect.any(Number),
    expect.any(Matrix4),
    "die",
    1.8,
    false,
    expect.any(Object),
  );
  crowd.sync(state, 0, 1901);
  expect(crowd.records.size).toBe(0);

  state.enemies.push(...enemies);
  crowd.sync(state, 0, 2000, true);
  state.enemies.length = 0;
  crowd.sync(state, 0, 2100, true);
  crowd.sync(state, 0, 3200, true);
  expect(crowd.records.size).toBeGreaterThan(0);
  crowd.sync(state, 0, 3201, true);
  expect(crowd.records.size).toBe(0);
});

describe("native defence ground and equipment", () => {
  it("does not start scenery when the run ends during terrain generation", async () => {
    const owner = new AbortController();
    const load = vi.spyOn(arena, "createArenaScenery");
    const terrain = createWorldTowerDefenseTerrain("native", owner.signal);
    owner.abort();
    await expect(terrain).rejects.toBe(owner.signal.reason);
    expect(load).not.toHaveBeenCalled();
  });

  it("releases scenery that resolves as the arena is cancelled", async () => {
    const owner = new AbortController();
    const dispose = vi.fn();
    const reason = new Error("Run ended");
    vi.spyOn(arena, "createArenaScenery").mockImplementationOnce(async () => {
      owner.abort(reason);
      return {
        container: new Group(),
        dispose,
        missingAssets: 0,
        updateCulling: vi.fn(),
      };
    });
    const terrain = createWorldTowerDefenseTerrain("native", owner.signal);
    await expect(terrain).rejects.toBe(reason);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("keeps every playable ground point level and all simulation axes isotropic across seeds", async () => {
    for (const seed of ["one", "two", "three"]) {
      const field = prepareWorldTowerDefenseTerrain(seed),
        h = field.point(0, 0).y;
      for (let x = -12; x <= 12; x++)
        for (let y = -12; y <= 12; y++) {
          expect(field.point(x, y).y).toBeCloseTo(h, 6);
          expect(field.point(x, y).x).toBeCloseTo(x * TOWER_DEFENSE_UNIT, 9);
          expect(field.point(x, y).z).toBeCloseTo(-y * TOWER_DEFENSE_UNIT, 9);
        }
      const buffers = await generateFieldTerrain(field.grid);
      expect(buffers.solid.positions.length).toBeGreaterThan(0);
    }
  });

  const prepareModels = async () => {
    const sources = new Map<string, Group>(),
      released: ReturnType<typeof vi.fn>[] = [],
      geometries: ReturnType<typeof vi.spyOn>[] = [];
    for (const [id, reference] of Object.entries(references)) {
      const root = new Group(),
        aiming = new Group(),
        geometry = new BoxGeometry(0.1, 0.1, 0.1);
      geometry.name = id;
      if (id === "shuriken")
        geometry.userData.flight = [
          [0, 1, 2],
          [0, 1, 2, 2, 1, 3],
        ];
      geometries.push(vi.spyOn(geometry, "dispose"));
      aiming.name = "aiming";
      aiming.position.y = id === "mortar" ? 0.56 : 0.57;
      root.add(aiming);
      aiming.add(new Mesh(geometry, new MeshStandardMaterial()));
      if (id.startsWith("projectile") || id === "shuriken") {
        root.add(...aiming.children);
        root.remove(aiming);
      }
      sources.set(reference.url, root);
    }
    vi.spyOn(media, "acquireModelMedia").mockImplementation((reference) => {
      const release = vi.fn();
      released.push(release);
      return {
        release,
        resource: Promise.resolve({
          scene: sources.get(reference.url),
          scenes: [sources.get(reference.url)],
          animations: [],
        } as unknown as GLTF),
      };
    });
    const owner = new AbortController(),
      model = await createTowerDefenseModels(references, owner.signal);
    cleanups.push(model.dispose);
    const state = createRun({
      seed: "native",
      startWave: 1,
      bestWave: 1,
      level: 1,
      dojo: {},
    });
    return { owner, state, model, released, geometries };
  };

  it("keeps the arrow on its arc through a blink and reaches the hero on the shot tick", async () => {
    const { owner, model, state } = await prepareModels();
    const arrows = model.container.children
      .flatMap((child) => child.children)
      .find(
        (child) => child instanceof InstancedMesh && child.geometry.name === "arrow",
      );
    if (!(arrows instanceof InstancedMesh)) throw new Error("Missing arrow");
    const free = vi.spyOn(arrows.geometry, "dispose");
    const release = new Vector3(0, 1.9, -9);
    const enemies = new Map([[7, { x: 0, y: 6, enemy: { kind: "archer" as const } }]]);
    const hero = { x: 0, y: 0 };
    const matrix = new Matrix4();
    const sample = (tick: number) => {
      model.render(tick, 0, false, point, enemies, hero);
      expect(arrows.count).toBe(1);
      arrows.getMatrixAt(0, matrix);
      return new Vector3().setFromMatrixPosition(matrix);
    };
    model.launch(
      { type: "enemyShot", sourceId: 7, x: 0, y: 6, due: 10 },
      state,
      point,
      enemies,
      hero,
      release,
    );
    enemies.clear();
    expect(sample(0.5).distanceTo(release)).toBeLessThan(1e-5);
    expect(new Vector3(0, 0, 1).transformDirection(matrix).y).toBeGreaterThan(0);
    const width = (pixels: number) => {
      model.render(0.5, 0, false, point, enemies, hero, pixels);
      arrows.getMatrixAt(0, matrix);
      expect(
        new Vector3().setFromMatrixPosition(matrix).distanceTo(release),
      ).toBeLessThan(1e-5);
      const scale = new Vector3().setFromMatrixScale(matrix);
      expect(scale.z).toBeCloseTo(1);
      expect(scale.x).toBeCloseTo(scale.y);
      return scale.x;
    };
    expect(width(8)).toBeCloseTo(1);
    expect(width(16)).toBeCloseTo(0.5);
    expect(width(128)).toBeCloseTo(0.22);
    const peak = sample(5.25);
    expect(peak.y).toBeGreaterThan(2.9);
    expect(peak.z).toBeCloseTo(-4.5, 5);
    hero.x = 3;
    expect(sample(5.25)).toEqual(peak);
    expect(sample(5.26).x).toBeLessThan(0.001);
    expect(sample(7.625).x).toBeCloseTo(1.125, 5);
    expect(sample(9.99999).distanceTo(point(hero.x, hero.y, 1.9))).toBeLessThan(0.0001);
    expect(new Vector3(0, 0, 1).transformDirection(matrix).y).toBeLessThan(0);
    model.render(10, 0, false, point, enemies, hero);
    expect(arrows.count).toBe(0);
    owner.abort();
    model.dispose();
    expect(free).toHaveBeenCalledTimes(1);
  });

  it("launches at the rotated, upgraded muzzle and recycles all 160 flight slots without disposing leased geometry", async () => {
    const { owner, state, model, released, geometries } = await prepareModels();
    state.sentries[0] = { type: "kunai", level: 2, spent: 0, readyAt: 0 };
    const enemies = new Map([[7, { x: 6, y: 6 }]]),
      hero = { x: 0, y: 0 },
      at = tdSentryPosition(0);
    model.sync(state, point, enemies);
    const event = {
      type: "throw",
      from: "sentry",
      ...at,
      targetId: 7,
      due: 10,
      crit: false,
      element: "physical",
    } as const;
    for (let i = 0; i < 161; i++) model.launch(event, state, point, enemies, hero);
    model.render(0, 100, false, point, enemies, hero);
    const pool = model.container.children
      .flatMap((child) => child.children)
      .find(
        (child) =>
          child instanceof InstancedMesh && child.geometry.name === "projectile-kunai",
      ) as InstancedMesh;
    expect(pool.count).toBe(160);
    const matrix = new Matrix4(),
      p = new Vector3();
    pool.getMatrixAt(0, matrix);
    p.setFromMatrixPosition(matrix);
    expect(p.y).toBeCloseTo((0.57 + 0.27) * 1.02, 5);
    const direction = new Vector3(
      6 * 1.5 - at.x * 1.5,
      0,
      -6 * 1.5 + at.y * 1.5,
    ).normalize();
    expect(p.x).toBeCloseTo(at.x * 1.5 + direction.x * 0.9 * 1.02, 5);
    expect(p.z).toBeCloseTo(-at.y * 1.5 + direction.z * 0.9 * 1.02, 5);
    model.render(10, 200, false, point, enemies, hero);
    expect(pool.count).toBe(0);
    model.launch(event, state, point, enemies, hero);
    model.render(0, 300, true, point, enemies, hero);
    expect(pool.count).toBe(1);
    const bounce = { ...event, from: "ricochet" as const, sourceId: 8, x: 4, y: 5 };
    enemies.set(8, { x: 3, y: 4 });
    model.launch(bounce, state, point, enemies, hero, new Vector3(99, 99, 99));
    enemies.delete(8);
    model.launch(bounce, state, point, enemies, hero);
    model.render(0, 300, true, point, enemies, hero);
    const stars = model.container.children
      .flatMap((child) => child.children)
      .find(
        (child) => child instanceof InstancedMesh && child.geometry.name === "shuriken",
      ) as InstancedMesh;
    expect(stars.count).toBe(2);
    const starts = [];
    for (let i = 0; i < stars.count; i++) {
      stars.getMatrixAt(i, matrix);
      p.setFromMatrixPosition(matrix);
      expect(p.y).toBeCloseTo(1.6, 5);
      starts.push([p.x, p.z]);
    }
    expect(starts).toContainEqual([4.5, -6]);
    expect(starts).toContainEqual([6, -7.5]);
    model.render(10, 400, false, point, enemies, hero);
    for (const from of ["hero", "clone"] as const) {
      const hand = new Vector3(1.2, 2.1, -3.3);
      const release = hand.clone();
      model.launch({ ...event, from }, state, point, enemies, hero, hand);
      hand.set(-9, 0, 9);
      model.render(0, 500, false, point, enemies, hero);
      stars.getMatrixAt(0, matrix);
      expect(p.setFromMatrixPosition(matrix).distanceTo(release)).toBeLessThan(1e-5);
      enemies.set(7, { x: 3, y: 5 });
      model.render(5, 600, false, point, enemies, hero);
      stars.getMatrixAt(0, matrix);
      expect(
        p.setFromMatrixPosition(matrix).distanceTo(release.lerp(point(3, 5, 1.6), 0.5)),
      ).toBeLessThan(1e-5);
      model.render(10, 700, false, point, enemies, hero);
      expect(stars.count).toBe(0);

      // A one-tick flight may first be presented late in that tick.
      const late = new Vector3(1.2, 2.1, -3.3);
      model.launch({ ...event, from, due: 1 }, state, point, enemies, hero, late);
      model.render(0.86, 786, false, point, enemies, hero);
      expect(stars.count).toBe(1);
      stars.getMatrixAt(0, matrix);
      expect(p.setFromMatrixPosition(matrix).distanceTo(late)).toBeLessThan(1e-5);
      model.render(0.93, 793, false, point, enemies, hero);
      stars.getMatrixAt(0, matrix);
      expect(
        p.setFromMatrixPosition(matrix).distanceTo(late.lerp(point(3, 5, 1.6), 0.5)),
      ).toBeLessThan(1e-5);
      model.render(1, 800, false, point, enemies, hero);
      expect(stars.count).toBe(0);
    }
    const hostile = { type: "enemyShot", sourceId: 7, x: 3, y: 5, due: 1 } as const;
    const grip = new Vector3(4, 1.6, -6);
    model.launch(hostile, state, point, enemies, hero, grip.clone());
    model.render(0.86, 786, false, point, enemies, hero);
    stars.getMatrixAt(0, matrix);
    expect(p.setFromMatrixPosition(matrix).distanceTo(grip)).toBeLessThan(1e-5);
    model.render(0.93, 793, false, point, enemies, hero);
    stars.getMatrixAt(0, matrix);
    expect(
      p.setFromMatrixPosition(matrix).distanceTo(grip.lerp(point(0, 0, 1.9), 0.5)),
    ).toBeLessThan(1e-5);
    model.render(1, 800, false, point, enemies, hero);
    expect(stars.count).toBe(0);
    model.launch(hostile, state, point, enemies, hero);
    model.render(0, 800, false, point, enemies, hero);
    stars.getMatrixAt(0, matrix);
    expect(p.setFromMatrixPosition(matrix).distanceTo(point(3, 5, 1.8))).toBeLessThan(
      1e-5,
    );
    model.render(1, 800, false, point, enemies, hero);
    const paint = new MeshBasicMaterial({ color: 0x884433, vertexColors: true });
    const knife = new Mesh(
      new BoxGeometry(1, 0.2, 0.05),
      createFittedGearMaterial(paint, false),
    );
    paint.dispose();
    knife.name = "Kunai";
    knife.geometry.name = "grip";
    knife.geometry.userData.flight = [
      [0, 1, 2],
      [0, 1, 2, 2, 3, 1],
    ];
    knife.visible = false;
    knife.position.set(99, 99, 99);
    model.equipKnife(knife, new Vector3(0, 30, 18));
    const blades = model.container.children
      .flatMap((child) => child.children)
      .find(
        (child) => child instanceof InstancedMesh && child.geometry.name === "grip",
      ) as InstancedMesh;
    const free = vi.spyOn(blades.geometry, "dispose");
    expect(blades.geometry).not.toBe(knife.geometry);
    expect(blades.material).not.toBe(knife.material);
    knife.material.color.set(0x000000);
    const flying = blades.material as typeof knife.material;
    expect(flying.color.getHex()).toBe(0x884433);
    expect(flying.onBeforeCompile).toBe(knife.material.onBeforeCompile);
    expect(flying.customProgramCacheKey()).toBe(knife.material.customProgramCacheKey());
    enemies.set(7, { x: 6, y: 6 });
    const hand = new Vector3(0.35, 1.8, 0.12);
    for (const from of ["hero", "clone"] as const)
      model.launch({ ...event, x: 0, y: 0, from }, state, point, enemies, hero, hand);
    model.launch(bounce, state, point, enemies, hero);
    model.launch(
      { type: "enemyShot", sourceId: 7, x: 6, y: 6, due: 10 },
      state,
      point,
      enemies,
      hero,
    );
    model.launch(event, state, point, enemies, hero);
    for (const [ppm, start, count] of [
      [10, 0, 3],
      [30, 3, 6],
      [42, 9, 36],
      [12, 0, 3],
    ] as const) {
      model.render(0, 850, false, point, enemies, hero, ppm);
      expect(blades.count).toBe(3);
      expect(stars.count).toBe(1);
      expect(pool.count).toBe(1);
      for (const batch of [blades, stars])
        expect(batch.geometry.drawRange).toEqual({ start, count });
      expect(knife.geometry.drawRange.count).toBe(Infinity);
      expect(knife.geometry.getIndex()?.count).toBe(36);
      blades.getMatrixAt(0, matrix);
      expect(p.setFromMatrixPosition(matrix).distanceTo(point(4, 5, 1.6))).toBeLessThan(
        1e-5,
      );
      const aim = point(6, 6, 1.6).sub(hand).normalize();
      for (const i of [1, 2]) {
        blades.getMatrixAt(i, matrix);
        expect(p.set(1, 0, 0).transformDirection(matrix).dot(aim)).toBeCloseTo(1, 5);
        expect(p.setFromMatrixPosition(matrix).distanceTo(hand)).toBeCloseTo(0.74, 5);
      }
    }
    model.render(10, 900, false, point, enemies, hero);
    expect(blades.count).toBe(0);
    // A cross-body shot passes around the hero. An adjacent target must never be overshot.
    enemies.set(7, { x: 0, y: -4 });
    model.launch(
      { ...event, from: "hero" },
      state,
      point,
      enemies,
      hero,
      new Vector3(0.1, 1.6, -0.55),
    );
    model.render(0, 930, true, point, enemies, hero, 10);
    blades.getMatrixAt(0, matrix);
    expect(p.setFromMatrixPosition(matrix).x).toBeGreaterThan(0.85);
    expect(p.x).toBeLessThanOrEqual(0.9);
    model.render(10, 950, true, point, enemies, hero, 10);
    model.launch(
      { ...event, from: "hero" },
      state,
      point,
      enemies,
      hero,
      new Vector3(0, 1.6, 5.9),
    );
    model.render(0, 970, true, point, enemies, hero, 10);
    blades.getMatrixAt(0, matrix);
    expect(p.setFromMatrixPosition(matrix).z).toBeGreaterThan(5.9);
    expect(p.z).toBeLessThan(6);
    owner.abort();
    model.dispose();
    expect(free).toHaveBeenCalledTimes(1);
    knife.geometry.dispose();
    knife.material.dispose();
    for (const release of released) expect(release).toHaveBeenCalledTimes(1);
    for (const disposed of geometries) expect(disposed).not.toHaveBeenCalled();
  });

  it("retains ground-facing filled telegraphs, beam endpoints and bounded buffers", () => {
    const pool = createWorldEffectParticles(3),
      camera = new OrthographicCamera(-4, 4, 4, -4, 0.1, 100);
    cleanups.push(pool.dispose);
    camera.position.set(0, 5, 6);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    pool.begin(camera);
    pool.disc(new Vector3(0, 0.05, 0), 4, 0xff0000, 0.5, false);
    pool.beam(new Vector3(-2, 1, 0), new Vector3(2, 1, 0), 0.2, 0xffffff, 1);
    pool.puff(new Vector3(), 1, 0xffffff, 1);
    pool.puff(new Vector3(), 1, 0xffffff, 1);
    pool.commit();
    const mesh = pool.container.children[0] as InstancedMesh,
      matrix = new Matrix4();
    expect(mesh.count).toBe(3);
    mesh.getMatrixAt(0, matrix);
    const normal = new Vector3(0, 0, 1).transformDirection(matrix);
    expect(normal.y).toBeCloseTo(1);
    mesh.getMatrixAt(1, matrix);
    expect(
      new Vector3(0, -0.5, 0).applyMatrix4(matrix).distanceTo(new Vector3(-2, 1, 0)),
    ).toBeLessThan(1e-5);
    expect(
      new Vector3(0, 0.5, 0).applyMatrix4(matrix).distanceTo(new Vector3(2, 1, 0)),
    ).toBeLessThan(1e-5);
    const attributes = mesh.geometry.attributes;
    for (let i = 0; i < 20; i++) {
      pool.begin(camera);
      pool.puff(new Vector3(), 1, 0xffffff, 1);
      pool.commit();
    }
    expect(mesh.geometry.attributes).toBe(attributes);
    expect(mesh.count).toBe(1);
  });
});

it("rejects missing native equipment and releases every in-flight lease on cancellation", async () => {
  const releases: ReturnType<typeof vi.fn>[] = [],
    pending: (() => void)[] = [];
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => {
    const release = vi.fn();
    releases.push(release);
    return {
      release,
      resource: new Promise<GLTF>((resolve) => {
        pending.push(() => resolve({ scene: new Group() } as GLTF));
      }),
    };
  });
  const owner = new AbortController(),
    loaded = createTowerDefenseModels(references, owner.signal);
  owner.abort();
  for (const resolve of pending) resolve();
  await expect(loaded).rejects.toMatchObject({ name: "AbortError" });
  expect(releases).toHaveLength(8);
  for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  releases.length = 0;
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => {
    const release = vi.fn();
    releases.push(release);
    return { release, resource: Promise.reject(new Error("Missing native model")) };
  });
  await expect(
    createTowerDefenseModels(references, new AbortController().signal),
  ).rejects.toThrow("Missing native model");
  for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
});

it.each(["sensor", "frost"] as const)(
  "keeps the full %s range visible with reduced motion",
  (type) => {
    const effects = createWorldTowerDefenseEffects(),
      state = createRun({ seed: type, startWave: 1, bestWave: 1, level: 1, dojo: {} }),
      camera = new OrthographicCamera(),
      sentry = { type, level: 2, spent: 0, readyAt: 0 },
      at = tdSentryPosition(0),
      center = point(at.x, at.y),
      matrix = new Matrix4();
    cleanups.push(effects.dispose);
    state.stats.sentrySlots = 1;
    state.sentries[0] = sentry;
    for (const now of [0, 1200]) {
      effects.render(state, { reticle: null, mode: "aim" }, now, camera, point, true);
      const pool = effects.container.children[0]?.children[0] as InstancedMesh;
      let found = false;
      for (let i = 0; i < pool.count; i++) {
        pool.getMatrixAt(i, matrix);
        const { x, z } = new Vector3().setFromMatrixPosition(matrix);
        if (Math.hypot(x - center.x, z - center.z) > 1e-5) continue;
        expect(pool.geometry.getAttribute("puffRing").getX(i)).toBe(1);
        expect(pool.geometry.getAttribute("puffAlpha").getX(i)).toBeCloseTo(0.34);
        expect(new Vector3().setFromMatrixScale(matrix).x).toBeCloseTo(
          tdSentryRange(sentry) * TOWER_DEFENSE_UNIT * 2,
        );
        found = true;
      }
      expect(found).toBe(true);
    }
  },
);

it("attaches chain lightning to the physical discharge and renders meteor warnings with finite ground transforms", () => {
  const effects = createWorldTowerDefenseEffects(),
    state = createRun({
      seed: "native",
      startWave: 1,
      bestWave: 1,
      level: 1,
      dojo: {},
    }),
    camera = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100),
    origin = new Vector3(1, 2.4, -3);
  cleanups.push(effects.dispose);
  camera.position.set(0, 10, 8);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  effects.event(
    {
      type: "jutsu",
      from: "sentry",
      jutsu: "lightning",
      x: 0,
      y: 0,
      radius: 0,
      evolved: false,
      points: [
        { x: 0, y: 0 },
        { x: 4, y: 2 },
      ],
    },
    state,
    100,
    point,
    origin,
  );
  state.telegraphs.push({
    id: 1,
    kind: "meteor",
    x: 2,
    y: 1,
    radius: 2,
    start: -5,
    due: 10,
    damage: 1,
    enemyDamage: 1,
    sourceId: 1,
  });
  effects.render(state, { reticle: null, mode: "aim" }, 100, camera, point, false);
  const pool = effects.container.children[0]?.children[0] as InstancedMesh,
    modes = pool.geometry.getAttribute("puffRing"),
    matrix = new Matrix4();
  let beams = 0,
    anchored = false;
  for (let i = 0; i < pool.count; i++) {
    pool.getMatrixAt(i, matrix);
    expect(matrix.elements.every(Number.isFinite)).toBe(true);
    if (modes.getX(i) === 2) {
      beams++;
      anchored ||=
        new Vector3(0, -0.5, 0).applyMatrix4(matrix).distanceTo(origin) < 1e-5;
    }
  }
  expect(beams).toBe(6);
  expect(anchored).toBe(true);
});
