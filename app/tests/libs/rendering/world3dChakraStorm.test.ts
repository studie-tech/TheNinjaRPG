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
import { createCsRun } from "@/libs/chakraStorm/sim";
import { chakraStormSun } from "@/libs/rendering/chakraStormPresentation";
import { createChakraStormEffects } from "@/libs/rendering/world3d/chakraStormEffects";
import {
  chakraStormPickupLook,
  createChakraStormModels,
} from "@/libs/rendering/world3d/chakraStormModels";
import references from "@/libs/rendering/world3d/chakraStormModels.json";
import {
  CHAKRA_STORM_UNIT,
  prepareChakraStormTerrain,
} from "@/libs/rendering/world3d/chakraStormTerrain";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import * as media from "@/libs/rendering/world3d/modelMedia";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const point = (x: number, y: number, above = 0, target = new Vector3()) =>
  target.set(x * 1.5, above, -y * 1.5);

describe("native scouting ground and equipment", () => {
  it("retains each region's actual solid obstacles and isotropic simulation coordinates", () => {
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
      expect(field.data.solid.positions.length).toBeGreaterThan(0);
      expect(field.data.water.positions.length).toBeGreaterThan(0);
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
