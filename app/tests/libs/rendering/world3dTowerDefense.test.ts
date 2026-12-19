import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { createWorldTowerDefenseEffects } from "@/libs/rendering/world3d/towerDefenseEffects";
import { createTowerDefenseModels } from "@/libs/rendering/world3d/towerDefenseModels";
import references from "@/libs/rendering/world3d/towerDefenseModels.json";
import {
  prepareWorldTowerDefenseTerrain,
  TOWER_DEFENSE_UNIT,
} from "@/libs/rendering/world3d/towerDefenseTerrain";
import { createRun, tdSentryPosition } from "@/libs/towerDefense/sim";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const point = (x: number, y: number, height = 0, target = new Vector3()) =>
  target.set(x * 1.5, height, -y * 1.5);

describe("native defence ground and equipment", () => {
  it("keeps every playable ground point level and all simulation axes isotropic across seeds", () => {
    for (const seed of ["one", "two", "three"]) {
      const field = prepareWorldTowerDefenseTerrain(seed),
        h = field.point(0, 0).y;
      for (let x = -12; x <= 12; x++)
        for (let y = -12; y <= 12; y++) {
          expect(field.point(x, y).y).toBeCloseTo(h, 6);
          expect(field.point(x, y).x).toBeCloseTo(x * TOWER_DEFENSE_UNIT, 9);
          expect(field.point(x, y).z).toBeCloseTo(-y * TOWER_DEFENSE_UNIT, 9);
        }
      expect(field.data.solid.positions.length).toBeGreaterThan(0);
    }
  });

  it("launches at the rotated, upgraded muzzle and recycles all 160 flight slots without disposing leased geometry", async () => {
    const sources = new Map<string, Group>(),
      released: ReturnType<typeof vi.fn>[] = [],
      geometries: ReturnType<typeof vi.spyOn>[] = [];
    for (const [id, reference] of Object.entries(references)) {
      const root = new Group(),
        aiming = new Group(),
        geometry = new BoxGeometry(0.1, 0.1, 0.1);
      geometry.name = id;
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
    owner.abort();
    model.dispose();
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
