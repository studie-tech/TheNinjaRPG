import { afterEach, describe, expect, it, vi } from "bun:test";
import alea from "alea";
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PointLight,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import {
  silentBladeOpenSpot,
  silentBladeRayReach,
} from "@/libs/rendering/silentBladePresentation";
import * as media from "@/libs/rendering/world3d/modelMedia";
import * as scenery from "@/libs/rendering/world3d/scenery";
import {
  campModelPlacement,
  createWorldSilentBladeCamp,
  prepareSilentBladeCamp,
  SILENT_BLADE_UNIT,
} from "@/libs/rendering/world3d/silentBladeCamp";
import { createSilentBladeCones } from "@/libs/rendering/world3d/silentBladeCones";
import { createSilentBladeEffects } from "@/libs/rendering/world3d/silentBladeEffects";
import { worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";
import { SB_CONTRACTS, SB_REGIONS, sbNoTraining } from "@/libs/silentBlade/content";
import { sbLevel } from "@/libs/silentBlade/level";
import {
  blockExtents,
  nearBlock,
  resolveBlocks,
  SB_DIRECTIONS,
  type SbBlock,
  segmentHitsBlock,
} from "@/libs/silentBlade/nav";
import { createSbRun } from "@/libs/silentBlade/sim";

afterEach(() => vi.restoreAllMocks());

const levelRef = { kind: "contract", region: "horizon", index: 0 } as const;
const point = (x: number, y: number, above = 0, target = new Vector3()) =>
  target.set(x * SILENT_BLADE_UNIT, above, -y * SILENT_BLADE_UNIT);

describe("Silent Blade physical camp", () => {
  it.each(SB_REGIONS)(
    "keeps %s collision, sight and ground in one isotropic coordinate system",
    (region) => {
      for (const index of [0, SB_CONTRACTS - 1]) {
        const level = sbLevel({ kind: "contract", region, index }),
          plan = prepareSilentBladeCamp(level);
        for (const direction of SB_DIRECTIONS) {
          const p = plan.point(direction.x, direction.y);
          expect(Math.hypot(p.x, p.z)).toBeCloseTo(SILENT_BLADE_UNIT, 8);
          expect(
            plan.simulationPoint(plan.terrainPoint(direction.x, direction.y)),
          ).toEqual({
            x: expect.closeTo(direction.x, 8),
            y: expect.closeTo(direction.y, 8),
          });
        }
        for (const tile of plan.grid) {
          const sim = plan.simulationPoint(tile),
            p = plan.point(sim.x, sim.y),
            ground = worldGroundPoint(tile, tile.width);
          expect(p.x).toBeCloseTo(ground.x * plan.scale + plan.offset.x, 6);
          expect(p.z).toBeCloseTo(ground.z * plan.scale + plan.offset.z, 6);
          if (
            Math.max(Math.abs(sim.x), Math.abs(sim.y)) < level.half &&
            !tile.spec?.isWater
          )
            expect(p.y).toBe(0);
        }
        for (const block of level.blocks.filter(
          (b) => b.kind === "hut" || b.kind === "crate",
        )) {
          const source = new Box3(new Vector3(-1, -0.2, -2), new Vector3(3, 2.4, 1));
          const fitted = source
            .clone()
            .applyMatrix4(
              campModelPlacement(
                source,
                { ...block, width: block.hw * 2, depth: block.hh * 2, height: 3 },
                plan,
              ),
            );
          const size = fitted.getSize(new Vector3()),
            centre = fitted.getCenter(new Vector3()),
            at = plan.point(block.x, block.y);
          const extent = blockExtents(block);
          expect(size.x).toBeCloseTo(extent.x * 2 * SILENT_BLADE_UNIT, 6);
          expect(size.z).toBeCloseTo(extent.y * 2 * SILENT_BLADE_UNIT, 6);
          expect(fitted.min.y).toBeCloseTo(at.y, 6);
          expect(centre.x).toBeCloseTo(at.x, 6);
          expect(centre.z).toBeCloseTo(at.z, 6);
        }
        const fire = silentBladeOpenSpot(level, alea(level.key));
        if (fire)
          for (const b of level.blocks)
            expect(nearBlock(b, fire.x, fire.y, 0.9)).toBeFalse();
      }
    },
  );
  it("aligns a diagonal facade with walking, patrol sight and the visible cone", () => {
    const axis = { x: 0.8, y: 0.6 },
      block: SbBlock = { kind: "hut", x: 1, y: 2, hw: 2, hh: 0.5, round: false, axis };
    // The local east face lies beyond the north edge of an unturned hut.
    const source = new Box3(new Vector3(-1, 0, -1), new Vector3(1, 1, 1));
    const transform = campModelPlacement(
      source,
      { ...block, width: 4, depth: 1 },
      { point },
    );
    const face = new Vector3(1, 0, 0).applyMatrix4(transform);
    expect(face.x).toBeCloseTo(2.6 * SILENT_BLADE_UNIT);
    expect(face.z).toBeCloseTo(-3.2 * SILENT_BLADE_UNIT);
    expect(nearBlock(block, 2.6, 3.2, 0.2)).toBeTrue();
    expect(segmentHitsBlock(1.7, 3.4, 3.5, 3.4, block)).toBeTrue();
    expect(segmentHitsBlock(-1, 2, -0.5, 2, block)).toBeFalse();
    expect(silentBladeRayReach([block], [], 3.4, 3.8, -0.8, -0.6, 5)).toBeCloseTo(1);
    expect(silentBladeRayReach([block], [], 3.4, 3.8, -0.8, -0.6, 5, 0.2)).toBeCloseTo(
      0.8,
    );
    const resolved = resolveBlocks([block], 10, 2.6, 3.2, 0.2);
    expect(resolved.x).toBeCloseTo(2.76);
    expect(resolved.y).toBeCloseTo(3.32);
  });
  it("switches the campfire lighting independently of the loot and obstacle models", async () => {
    const source = new Group(),
      geometry = new BoxGeometry(),
      material = new MeshStandardMaterial();
    source.add(new Mesh(geometry, material));
    const release = vi.fn();
    const load = vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
      resource: Promise.resolve({ scene: source } as GLTF),
      release,
    }));
    const batches = vi
      .spyOn(scenery, "createWorldScenery")
      .mockImplementation(async () => ({
        container: new Group(),
        lanterns: [],
        sightLine: () => () => 1,
        trunks: createTreeTrunks(new Vector3()),
        updateCulling: vi.fn(),
        dispose: vi.fn(),
        missingAssets: 0,
      }));
    const level = sbLevel(levelRef);
    const camp = await createWorldSilentBladeCamp(level, new AbortController().signal);
    try {
      const fire = camp.container.children.find((part) => part instanceof PointLight);
      expect(fire).toBeDefined();
      camp.syncPouches([{ id: 0, x: 0, y: 0 }]);
      const items = [...camp.container.children];
      camp.setLocalLights(false);
      expect(fire?.visible).toBeFalse();
      camp.updateCulling(new OrthographicCamera(), new OrthographicCamera(), 20, 175);
      camp.setLocalLights(true);
      expect(fire?.visible).toBeTrue();
      expect(
        items.every((child, i) => camp.container.children[i] === child),
      ).toBeTrue();
      expect(batches).toHaveBeenCalledTimes(2);
    } finally {
      camp.dispose();
      geometry.dispose();
      material.dispose();
    }
    expect(release).toHaveBeenCalledTimes(load.mock.calls.length);
  });
  it("rejects incomplete cover and releases the camp instead of presenting invisible blockers", async () => {
    const source = new Group(),
      geometry = new BoxGeometry(),
      material = new MeshStandardMaterial();
    source.add(new Mesh(geometry, material));
    const release = vi.fn(),
      clearScenery = vi.fn();
    const load = vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
      resource: Promise.resolve({ scene: source } as GLTF),
      release,
    }));
    const sceneryLoads = vi.spyOn(scenery, "createWorldScenery").mockResolvedValue({
      container: new Group(),
      lanterns: [],
      sightLine: () => () => 1,
      trunks: createTreeTrunks(new Vector3()),
      updateCulling: vi.fn(),
      dispose: clearScenery,
      missingAssets: 1,
    });
    try {
      await expect(
        createWorldSilentBladeCamp(sbLevel(levelRef), new AbortController().signal),
      ).rejects.toThrow("Camp scenery is unavailable");
      expect(load.mock.calls.length).toBeGreaterThan(0);
      expect(release).toHaveBeenCalledTimes(load.mock.calls.length);
      expect(clearScenery).toHaveBeenCalledTimes(sceneryLoads.mock.calls.length);
    } finally {
      geometry.dispose();
      material.dispose();
    }
  });

  it("clips rays at rectangles, round obstacles and smoke, including an observer already inside smoke", () => {
    const block: SbBlock = { kind: "hut", x: 3, y: 0, hw: 1, hh: 1, round: false };
    expect(silentBladeRayReach([block], [], 0, 0, 1, 0, 8)).toBe(2);
    expect(silentBladeRayReach([block], [], 0, 2, 1, 0, 8)).toBe(8);
    expect(
      silentBladeRayReach([], [{ x: 3, y: 0, radius: 1 }], 0, 0, 1, 0, 8),
    ).toBeCloseTo(2.15, 8);
    expect(silentBladeRayReach([], [{ x: 0, y: 0, radius: 1 }], 0.1, 0, 1, 0, 8)).toBe(
      0,
    );
    expect(
      silentBladeRayReach([{ ...block, round: true }], [], 0, 0, 1, 0, 8),
    ).toBeGreaterThan(2);
  });
  it("reuses bounded cone geometry and clears downed, grabbed or stunned guards", () => {
    const state = createSbRun({ level: levelRef, training: sbNoTraining() }),
      cones = createSilentBladeCones(state.guards.length);
    const views = new Map(state.guards.map((g) => [g.id, { x: g.x, y: g.y }]));
    const fill = cones.container.children[0],
      lines = cones.container.children[1];
    if (!(fill instanceof Mesh) || !(lines instanceof LineSegments))
      throw Error("Missing sight geometry");
    const positions = fill.geometry.getAttribute("position");
    for (const g of state.guards) g.suspicion = 0.8;
    for (let i = 0; i < 80; i++) cones.update(state, views, point);
    expect(fill.geometry.getAttribute("position")).toBe(positions);
    expect(fill.geometry.drawRange.count).toBe(state.guards.length * 44 * 6);
    expect(fill.geometry.drawRange.count).toBeLessThanOrEqual(positions.count);
    for (const g of state.guards) g.state = "down";
    cones.update(state, views, point);
    expect(fill.visible).toBe(false);
    expect(lines.visible).toBe(false);
    cones.dispose();
  });
  it("bounds smoke, noise and impact particles and releases them after their authoritative lifetime", () => {
    const state = createSbRun({ level: levelRef, training: sbNoTraining() }),
      effects = createSilentBladeEffects(),
      camera = new OrthographicCamera();
    const mesh = effects.container.children[0];
    if (!(mesh instanceof InstancedMesh)) throw Error("Missing pooled effects");
    const geometry = mesh.geometry;
    for (let i = 0; i < 1000; i++)
      effects.event({ type: "noise", x: 0, y: 0, radius: 3, kind: "splash" }, 0);
    effects.update(state, 350, camera, point, false);
    expect(mesh.count).toBe(24);
    const m = new Float32Array(mesh.instanceMatrix.array);
    expect(Math.abs(m[0] ?? 0)).toBeCloseTo(3 * SILENT_BLADE_UNIT, 6);
    expect(geometry.getAttribute("puffRing").getX(0)).toBe(1);
    for (let i = 0; i < 1000; i++) effects.event({ type: "deflect", x: 0, y: 0 }, 350);
    effects.update(state, 400, camera, point, false);
    expect(mesh.count).toBeLessThanOrEqual(384);
    expect(mesh.geometry).toBe(geometry);
    effects.update(state, 2000, camera, point, false);
    expect(mesh.count).toBe(0);
    state.smokes.push({ id: 1, x: 0, y: 0, radius: 2, until: state.tick + 50 });
    effects.update(state, 2100, camera, point, true);
    expect(mesh.count).toBe(9);
    state.smokes.length = 0;
    effects.update(state, 2200, camera, point, true);
    expect(mesh.count).toBe(0);
    effects.dispose();
  });
});
