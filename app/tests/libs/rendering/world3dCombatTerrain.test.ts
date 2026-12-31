import { describe, expect, it, vi } from "bun:test";
import alea from "alea";
import { LineSegments, Mesh, Raycaster, Vector3 } from "three";
import { COMBAT_BIOMES } from "@/drizzle/constants";
import type { ReturnedBattle } from "@/libs/combat/types";
import { prepareCombatField } from "@/libs/rendering/scenes/combatTerrain";
import {
  createWorldCombatTerrain,
  prepareCombatScenery,
  prepareWorldCombatTerrain,
} from "@/libs/rendering/world3d/combatTerrain";
import {
  buildWorldTerrain,
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  WORLD_WATER_DROP,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";

const battle = (background: ReturnedBattle["background"] = "ground") =>
  ({ id: "battle", width: 12, height: 10, background }) as ReturnedBattle;

describe("physical combat terrain", () => {
  it.each(COMBAT_BIOMES)(
    "preserves the seeded %s navigation and scenery choices at physical scale",
    (background) => {
      const before = prepareCombatField(1024, battle(background), alea("arena"), false),
        after = prepareWorldCombatTerrain(battle(background), alea("arena"), false);
      const navigation = (data: typeof before | typeof after) =>
        [...data.grid].map((tile) => [
          tile.col,
          tile.row,
          tile.spec?.key,
          tile.level,
          tile.assetStrength,
          tile.cost,
          tile.blocked,
        ]);
      expect(navigation(after)).toEqual(navigation(before));
      const artwork = (data: typeof before | typeof after) =>
        data.scenery.map((sprite) => [
          sprite.id,
          sprite.image,
          sprite.frame,
          sprite.small,
        ]);
      expect(artwork(after)).toEqual(artwork(before));
      expect(after.grid.size).toBe(120);
      for (const tile of after.grid) {
        for (const neighbor of after.grid) {
          if (after.grid.distance(tile, neighbor) !== 1) continue;
          const rise = Math.abs(worldGroundHeight(tile) - worldGroundHeight(neighbor));
          expect(rise).toBeLessThanOrEqual(WORLD_WATER_DROP + 1e-8);
        }
        expect(tile.width).toBe(4);
        expect(tile.spec?.key).toBeDefined();
        expect(tile.terrace).toBeInteger();
        expect(Math.abs(tile.terrace ?? Infinity)).toBeLessThanOrEqual(5);
      }
    },
  );

  it("extends the visible field without new combat targets", () => {
    const data = prepareWorldCombatTerrain(battle(), alea("arena"), false, true);
    expect(data.grid.size).toBe(120);
    const base = prepareWorldCombatTerrain(battle(), alea("arena"), false);
    expect(data.scenery.length).toBeGreaterThan(base.scenery.length);
    expect(data.scenery.slice(0, base.scenery.length)).toEqual(base.scenery);
    expect(
      prepareWorldCombatTerrain(battle(), alea("arena"), true, true).scenery,
    ).toHaveLength(0);
    const outside = data.surface.getHex({ col: -1, row: 2 })!;
    const at = worldGroundPoint(outside, outside.width);
    const terrain = createWorldCombatTerrain(data, buildWorldTerrain(data.surface));
    const boundary = terrain.container.getObjectByName("combat-boundary");
    expect(boundary).toBeInstanceOf(LineSegments);
    if (boundary instanceof LineSegments) {
      // A rectangular offset grid has two end caps plus four edges per row and column.
      expect(boundary.geometry.getAttribute("position").count).toBe(
        2 * (4 * (12 + 10) - 2),
      );
    }
    expect(
      terrain.pick(new Raycaster(new Vector3(at.x, 20, at.z), new Vector3(0, -1, 0))),
    ).toBeNull();
    terrain.dispose();
  });

  it("places fighters in front of trees on their own hex and leaves clear hexes alone", () => {
    const data = prepareWorldCombatTerrain(battle(), alea("arena"), false);
    const eye = { x: -23, y: 38, z: 39 };
    const { layout, positions } = prepareCombatScenery(data, eye);
    const tree = [...layout.groups].find(([id]) => id.startsWith("woodland.oak-"))![1]
      .matrices[0]!.elements;
    const trunk = { x: tree[12], z: tree[14] };
    const tile = data.grid.pointToHex(sectorGroundPoint(trunk, 4), {
      allowOutside: false,
    })!;
    const foot = positions.get(tile)!;
    expect(Math.hypot(foot.x - trunk.x, foot.z - trunk.z)).toBeGreaterThan(1.5);
    expect((foot.x - trunk.x) * eye.x + (foot.z - trunk.z) * eye.z).toBeGreaterThan(0);
    for (const [hex, at] of positions)
      expect(
        data.grid.pointToHex(sectorGroundPoint(at, hex.width), { allowOutside: false }),
      ).toBe(hex);
    expect(positions.size).toBeLessThan(data.grid.size);
    expect(prepareCombatScenery({ ...data, scenery: [] }, eye).positions.size).toBe(0);
  });

  it("moves a fighter only when a distant tree crosses the opening sightline", () => {
    const data = prepareWorldCombatTerrain(battle(), alea("arena"), false);
    // The oak is five metres towards the camera from this hex, beyond root clearance.
    const tile = data.grid.getHex({ col: 2, row: 6 })!;
    const centre = worldGroundPoint(tile, tile.width);
    const eye = { x: -23, y: 38, z: 39 };
    const foot = prepareCombatScenery(data, eye).positions.get(tile) ?? centre;
    const across =
      ((foot.x - centre.x) * eye.z - (foot.z - centre.z) * eye.x) /
      Math.hypot(eye.x, eye.z);
    expect(across).toBeGreaterThan(1);
    const guided = prepareCombatScenery(data, eye, [
      { longitude: tile.col, latitude: tile.row },
    ]);
    expect(guided.positions.has(tile)).toBe(false);
    expect(guided.layout.groups.size).toBeGreaterThan(0);
    expect(prepareCombatScenery(data, { ...eye, y: 160 }).positions.has(tile)).toBe(
      false,
    );
    expect(
      prepareCombatScenery(data, { x: 23, y: 38, z: -39 }).positions.has(tile),
    ).toBe(false);
  });

  it("keeps navigation and relief when the light layout omits scenery", () => {
    const full = prepareWorldCombatTerrain(battle(), alea("arena"), false),
      light = prepareWorldCombatTerrain(battle(), alea("arena"), true);
    expect(light.scenery).toEqual([]);
    expect([...light.grid].map((tile) => [tile.cost, tile.terrace])).toEqual(
      [...full.grid].map((tile) => [tile.cost, tile.terrace]),
    );
  });

  it("picks every visible elevated hex without a separate flat hit plane", () => {
    const data = prepareWorldCombatTerrain(battle("ocean"), alea("arena"), false),
      buffers = buildWorldTerrain(data.surface),
      terrain = createWorldCombatTerrain(data, buffers);
    terrain.container.position.set(13, 1.5, -8);
    expect(buffers.water.positions.length).toBeGreaterThan(0);
    for (const tile of data.grid) {
      const point = worldGroundPoint(tile, tile.width),
        ray = new Raycaster(
          new Vector3(point.x + 13, 10, point.z - 8),
          new Vector3(0, -1, 0),
        );
      expect(terrain.pick(ray)).toBe(tile);
    }
    terrain.dispose();
  });

  it("draws target colours on visible faces while retaining terrain colours and cliff geometry", () => {
    const data = prepareWorldCombatTerrain(battle("ocean"), alea("arena"), false),
      buffers = buildWorldTerrain(data.surface),
      terrain = createWorldCombatTerrain(data, buffers),
      positions = buffers.solid.positions.slice(),
      colours = buffers.solid.colours.slice();
    const tints = new Map(
      [...data.grid].map((tile) => [
        `${tile.col},${tile.row}`,
        { color: "#00ff64", strength: 0.8 },
      ]),
    );
    terrain.highlight({ tints, edges: [], valid: true });
    const fills = terrain.container.getObjectByName("combat-target-fills");
    expect(fills).toBeInstanceOf(Mesh);
    if (!(fills instanceof Mesh)) throw new Error("Highlight surface is missing");
    const vertices = fills.geometry.getAttribute("position"),
      tint = fills.geometry.getAttribute("color");
    // Coastal water can subdivide its face; targeting must still cover every hex exactly once.
    let area = 0;
    for (let i = 0; i < vertices.count; i += 3)
      area +=
        ((vertices.getZ(i + 1) - vertices.getZ(i)) *
          (vertices.getX(i + 2) - vertices.getX(i)) -
          (vertices.getX(i + 1) - vertices.getX(i)) *
            (vertices.getZ(i + 2) - vertices.getZ(i))) /
        2;
    expect(area).toBeCloseTo(
      ((data.grid.size * 3 * Math.sqrt(3)) / 2) * WORLD_HEX_RADIUS ** 2,
      3,
    );
    expect(tint.itemSize).toBe(4);
    const outlines = terrain.container.getObjectByName("combat-target-outlines");
    const grid = terrain.container.getObjectByName("combat-hex-grid");
    expect(grid?.renderOrder).toBeLessThan(fills.renderOrder);
    expect(fills.renderOrder).toBeLessThan(outlines?.renderOrder ?? 0);
    for (const lines of [grid, outlines]) {
      expect(lines).toBeInstanceOf(LineSegments);
      if (!(lines instanceof LineSegments)) throw new Error("Target edges are missing");
      expect(lines.material.transparent).toBe(true);
      expect(lines.material.depthWrite).toBe(false);
    }
    const heights = new Set(
      [...data.grid].map((tile) => worldGroundHeight(tile) + 0.04),
    );
    for (let index = 0; index < vertices.count; index++) {
      expect(
        [...heights].some((height) => Math.abs(height - vertices.getY(index)) < 1e-5),
      ).toBe(true);
      expect(tint.getW(index)).toBeCloseTo(0.8, 5);
    }
    expect(buffers.solid.positions).toEqual(positions);
    expect(buffers.solid.colours).toEqual(colours);
    const obsolete = vi.fn();
    fills.geometry.addEventListener("dispose", obsolete);
    terrain.highlight({ tints: new Map(), edges: [], valid: false });
    expect(obsolete).toHaveBeenCalledTimes(1);
    expect(fills.geometry.getAttribute("position").count).toBe(0);
    const releases = vi.fn();
    for (const object of terrain.container.children) {
      if (!(object instanceof Mesh || object instanceof LineSegments)) continue;
      object.geometry.addEventListener("dispose", releases);
      object.material.addEventListener("dispose", releases);
    }
    terrain.dispose();
    terrain.dispose();
    expect(releases).toHaveBeenCalledTimes(10);
  });
});
