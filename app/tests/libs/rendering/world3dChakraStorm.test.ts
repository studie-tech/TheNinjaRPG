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
import { CS_STAGES } from "@/libs/chakraStorm/content";
import { createCsRun, stepCs } from "@/libs/chakraStorm/sim";
import { chakraStormSun } from "@/libs/rendering/chakraStormPresentation";
import { generateFieldTerrain } from "@/libs/rendering/sectorGenerationClient";
import { createChakraStormActors } from "@/libs/rendering/world3d/chakraStormActors";
import { createChakraStormEffects } from "@/libs/rendering/world3d/chakraStormEffects";
import {
  chakraStormPickupLook,
  createChakraStormModels,
} from "@/libs/rendering/world3d/chakraStormModels";
import references from "@/libs/rendering/world3d/chakraStormModels.json";
import {
  CHAKRA_STORM_UNIT,
  createChakraStormTerrain,
  prepareChakraStormTerrain,
} from "@/libs/rendering/world3d/chakraStormTerrain";
import * as motionCrowds from "@/libs/rendering/world3d/characterMotionCrowds";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as scenery from "@/libs/rendering/world3d/scenery";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const point = (x: number, y: number, above = 0, target = new Vector3()) =>
  target.set(x * 1.5, above, -y * 1.5);

describe("native scouting ground and equipment", () => {
  it("applies the ground-cover cutoff to decoration while retaining every solid in both passes", async () => {
    const layer = () => ({
      container: new Group(),
      lanterns: [],
      sightLine: () => () => 1,
      trunks: createTreeTrunks(new Vector3()),
      dispose: vi.fn(),
      updateCulling: vi.fn(),
      missingAssets: 0,
    });
    const plants = layer(),
      cover = layer();
    const load = vi
      .spyOn(scenery, "createWorldScenery")
      .mockResolvedValueOnce(plants)
      .mockResolvedValueOnce(cover);
    const owner = new AbortController();
    const field = await createChakraStormTerrain("native", "akikaze", owner.signal);
    cleanups.push(field.dispose);
    const ambient = load.mock.calls[0]?.[0] ?? [],
      solids = load.mock.calls[1]?.[0] ?? [];
    expect(ambient.length).toBeGreaterThan(0);
    expect(ambient.every((item) => !item.id.startsWith("block:"))).toBeTrue();
    expect(solids.length).toBeGreaterThan(0);
    expect(solids.every((item) => item.id.startsWith("block:"))).toBeTrue();
    const camera = new OrthographicCamera(),
      shadow = new OrthographicCamera();
    field.updateCulling(camera, shadow, 20, 164);
    expect(plants.updateCulling).toHaveBeenCalledWith(camera, shadow, 20, 164);
    expect(cover.updateCulling).toHaveBeenCalledWith(camera, shadow);
    owner.abort();
    expect(cover.dispose).toHaveBeenCalledTimes(1);
    expect(plants.dispose).toHaveBeenCalledTimes(1);
    const failedCover = { ...layer(), missingAssets: 1 },
      ready = layer();
    load.mockResolvedValueOnce(ready).mockResolvedValueOnce(failedCover);
    await expect(
      createChakraStormTerrain("native", "akikaze", new AbortController().signal),
    ).rejects.toThrow("scenery is unavailable");
    expect(failedCover.dispose).toHaveBeenCalledTimes(1);
    expect(ready.dispose).toHaveBeenCalledTimes(1);
  });
  it("retains each region's actual solid obstacles and isotropic simulation coordinates", async () => {
    for (const stage of CS_STAGES) {
      const state = createCsRun("native", { ...createCsRun("native").config, stage }),
        field = prepareChakraStormTerrain("native", stage);
      for (const [i, obstacle] of state.ground.obstacles.entries()) {
        const source = field.scenery.find((item) => item.id === `block:${i}`);
        expect(source).toBeDefined();
        const at = field.simulationPoint({ x: source!.x, y: source!.groundY });
        expect(at.x).toBeCloseTo(obstacle.x, 6);
        expect(at.y).toBeCloseTo(obstacle.y, 6);
        expect(field.point(obstacle.x, obstacle.y).x).toBeCloseTo(
          obstacle.x * CHAKRA_STORM_UNIT,
          6,
        );
        expect(field.point(obstacle.x, obstacle.y).z).toBeCloseTo(
          -obstacle.y * CHAKRA_STORM_UNIT,
          6,
        );
      }
      const buffers = await generateFieldTerrain(field.grid);
      expect(buffers.solid.positions.length).toBeGreaterThan(0);
      expect(buffers.water.positions.length).toBeGreaterThan(0);
    }
  });

  it("grows retained rigid buffers without changing leased geometry or authored part transforms", () => {
    const source = new Group(),
      geometry = new BoxGeometry(1, 1, 1),
      material = new MeshStandardMaterial(),
      child = new Mesh(geometry, material);
    child.position.set(1, 2, 3);
    source.add(child);
    const destroyed = vi.spyOn(geometry, "dispose"),
      disposedMaterial = vi.spyOn(material, "dispose"),
      pool = createWorldModelInstances(source, 2),
      matrix = new Matrix4();
    cleanups.push(pool.dispose, () => {
      geometry.dispose();
      material.dispose();
    });
    pool.begin(300);
    for (let i = 0; i < 300; i++) pool.add(matrix.makeTranslation(i, 0, 0));
    pool.commit();
    const mesh = pool.container.children[0] as InstancedMesh;
    expect(mesh.count).toBe(300);
    mesh.getMatrixAt(299, matrix);
    expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([300, 2, 3]);
    const buffer = mesh.instanceMatrix.array;
    pool.begin(300);
    pool.add(new Matrix4());
    pool.commit();
    expect(mesh.instanceMatrix.array).toBe(buffer);
    expect(mesh.count).toBe(1);
    pool.dispose();
    pool.dispose();
    expect(destroyed).not.toHaveBeenCalled();
    expect(disposedMaterial).not.toHaveBeenCalled();
    expect(child.material).toBe(material);
  });

  it("renders every hostile projectile and pickup beyond the defence game's flight limit, then releases all leases", async () => {
    const releases: ReturnType<typeof vi.fn>[] = [],
      geometries: BoxGeometry[] = [];
    vi.spyOn(media, "acquireModelMedia").mockImplementation((reference) => {
      const id =
          Object.entries(references).find(
            ([, ref]) => reference.url === ref.url,
          )?.[0] ?? "unknown",
        scene = new Group(),
        geometry = new BoxGeometry(0.5, 1, 0.3),
        release = vi.fn();
      geometry.name = id;
      if (id === "shuriken")
        geometry.userData.flight = [
          [0, 1, 2],
          [0, 1, 2, 1, 3, 2],
        ];
      geometries.push(geometry);
      releases.push(release);
      scene.add(new Mesh(geometry, new MeshStandardMaterial()));
      return { release, resource: Promise.resolve({ scene } as GLTF) };
    });
    const owner = new AbortController(),
      model = await createChakraStormModels(references, owner.signal),
      state = createCsRun("native");
    cleanups.push(model.dispose);
    state.orbs = Array.from({ length: 220 }, (_, id) => ({
      id,
      kind: "experience",
      value: 1,
      x: id % 18,
      y: 1,
      flying: false,
    }));
    state.projectiles = Array.from({ length: 600 }, (_, id) => ({
      id,
      kind: "orb",
      x: id % 18,
      y: 2,
      vx: 0.1,
      vy: 0,
      damage: 1,
      radius: 0.25,
      pierce: 0,
      life: 80,
      hits: [],
      targetId: 0,
      awakened: false,
    }));
    model.render(state, 0.5, 0, true, point, state.hero);
    const pools = model.container.children
        .flatMap((group) => group.children)
        .filter((mesh): mesh is InstancedMesh => mesh instanceof InstancedMesh),
      energy = pools.find((mesh) => mesh.geometry.type === "IcosahedronGeometry"),
      blue = pools.find((mesh) => mesh.geometry.name === "chakraBlue");
    expect(energy?.count).toBe(600);
    expect(blue?.count).toBe(220);
    const buffer = energy?.instanceMatrix.array;
    model.render(state, 0.75, 100, false, point, state.hero);
    expect(energy?.instanceMatrix.array).toBe(buffer);
    expect(energy?.geometry.getAttribute("position").count).toBe(42);
    expect(energy?.geometry.getIndex()?.count).toBe(240);
    const camera = new OrthographicCamera(-3, 3, 3, -3, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    model.render(state, 0, 0, false, point, state.hero, 9, camera);
    expect(blue?.count).toBe(state.orbs.filter((o) => o.x <= 2).length);
    expect(energy?.count).toBe(state.projectiles.filter((o) => o.x <= 2).length);
    // Keep an object whose centre is outside but whose left edge is visible.
    const first = { ...state.projectiles[0]!, kind: "shuriken" as const };
    state.projectiles = Array.from({ length: 64 }, (_, i) => ({
      ...first,
      id: i,
      x: i === 1 ? 10 : 2.1,
    }));
    const findStars = () =>
      model.container.children
        .flatMap((group) => group.children)
        .find(
          (mesh): mesh is InstancedMesh =>
            mesh instanceof InstancedMesh && mesh.geometry.name === "shuriken",
        );
    model.render(state, 0, 0, false, point, state.hero, 9, camera);
    const stars = findStars();
    expect(stars?.count).toBe(63);
    expect(stars?.geometry.drawRange).toEqual({ start: 0, count: 3 });
    state.projectiles[0]!.awakened = true;
    model.render(state, 0, 0, false, point, state.hero, 9, camera);
    expect(stars?.geometry.drawRange).toEqual({ start: 3, count: 6 });
    model.render(state, 0, 0, false, point, state.hero, 30, camera);
    expect(stars?.geometry.drawRange).toEqual({ start: 9, count: 36 });
    expect(geometries.find((g) => g.name === "shuriken")?.index?.count).toBe(36);
    camera.position.x = 15;
    camera.updateMatrixWorld(true);
    model.render(state, 0, 0, false, point, state.hero, 9, camera);
    expect(stars?.count).toBe(1);
    expect(stars?.geometry.drawRange).toEqual({ start: 0, count: 3 });
    owner.abort();
    model.dispose();
    for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
    expect(model.container.parent).toBeNull();
    for (const geometry of geometries) geometry.dispose();
  });

  it("keeps value tiers distinct and charge lanes horizontal at the simulation's exact endpoints", () => {
    expect(
      [1, 2, 5, 20].map(
        (value) => chakraStormPickupLook({ kind: "experience", value }).art,
      ),
    ).toEqual(["chakraBlue", "chakraGreen", "chakraPurple", "chakraGold"]);
    const effects = createChakraStormEffects(),
      state = createCsRun("native"),
      camera = new OrthographicCamera(-12, 12, 12, -12, 0.1, 100);
    cleanups.push(effects.dispose);
    camera.position.set(0, 30, 18);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    state.enemies.push({
      id: 8,
      kind: "boss",
      x: 2,
      y: 3,
      hp: 100,
      maxHp: 100,
      radius: 0.9,
      speed: 1,
      damage: 1,
      experience: 1,
      elite: false,
      name: "Captain",
      strikeAt: 0,
      castAt: 0,
      chargeAt: 0,
      windupUntil: 16,
      dashUntil: 0,
      dashX: 1,
      dashY: 0,
      stunUntil: 0,
      frozenUntil: 0,
      slowUntil: 0,
      bladeAt: 0,
      kx: 0,
      ky: 0,
    });
    effects.render(state, 0, 0, camera, point, state.hero, true);
    const mesh = effects.container.children[0] as InstancedMesh,
      matrix = new Matrix4();
    mesh.getMatrixAt(1, matrix);
    expect(new Vector3(0, 0, 1).transformDirection(matrix).y).toBeCloseTo(1);
    expect(
      new Vector3(0, -0.5, 0).applyMatrix4(matrix).distanceTo(point(2, 3, 0.045)),
    ).toBeLessThan(1e-5);
    expect(
      new Vector3(0, 0.5, 0).applyMatrix4(matrix).distanceTo(point(8, 3, 0.045)),
    ).toBeLessThan(1e-5);
    expect(
      new Vector3(1, 0, 0)
        .applyMatrix4(matrix)
        .distanceTo(new Vector3(0, 0, 0).applyMatrix4(matrix)),
    ).toBeCloseTo(1.8);
  });

  it("moves sunlight across the same physical east-west axes and retains dusk and repeating endless days", () => {
    const morning = chakraStormSun([0.06, 0.95], 0, false),
      evening = chakraStormSun([0.06, 0.95], 900, false);
    expect(morning.x).toBeGreaterThan(0);
    expect(evening.x).toBeLessThan(0);
    expect(chakraStormSun([0.75, 1.25], 900, false).night).toBe(1);
    expect(chakraStormSun([0.2, 0.8], 0, true)).toEqual(
      chakraStormSun([0.2, 0.8], 2400, true),
    );
  });
});

it("keeps nearby raiders, elites and bosses at scene detail and finishes the fall before cleanup", async () => {
  const add = vi.fn(),
    setBackgroundDetail = vi.fn(async () => {});
  vi.spyOn(motionCrowds, "createCharacterMotionCrowds").mockResolvedValue({
    container: new Group(),
    add,
    begin: vi.fn(),
    commit: vi.fn(),
    contact: () => undefined,
    duration: () => 1.467,
    dispose: vi.fn(),
    setDetail: vi.fn(),
    setBackgroundDetail,
  });
  const state = createCsRun("wave");
  stepCs(state);
  const sample = state.enemies[0]!;
  state.enemies = Array.from({ length: 20 }, (_, i) => ({
    ...sample,
    id: i + 1,
    kind: i === 2 ? ("boss" as const) : ("grunt" as const),
    elite: i === 1,
    x: i === 0 ? 1 : 6,
    y: 0,
  }));
  const owner = new AbortController(),
    actors = await createChakraStormActors("horizon", owner.signal),
    camera = new OrthographicCamera(-12, 12, 12, -12, 0.1, 100);
  cleanups.push(actors.dispose);
  const frame = (now: number) => {
    add.mockClear();
    const liveIds = actors.sync(state, 0.05, now);
    actors.render(state, now, false, point, camera, 100);
    return liveIds;
  };
  const liveIds = frame(100);
  expect(setBackgroundDetail).toHaveBeenCalledWith(0, "medium");
  for (const i of [0, 1, 2]) expect(add.mock.calls[i]?.[5].background).toBeFalse();
  expect(add.mock.calls[3]?.[5].background).toBeTrue();
  for (const enemy of state.enemies) enemy.hp = 0;
  expect(frame(200).size).toBe(0);
  expect(liveIds).toEqual(new Set(state.enemies.map((enemy) => enemy.id)));
  state.enemies.length = 0;
  frame(1670);
  expect(add).toHaveBeenCalledTimes(20);
  expect(add.mock.calls[0]?.[2]).toBe("die");
  expect(add.mock.calls[0]?.[3]).toBeGreaterThanOrEqual(1.467);
  expect(add.mock.calls[0]?.[4]).toBeFalse();
  frame(1800);
  expect(actors.records.size).toBe(0);
  expect(add).not.toHaveBeenCalled();
});
