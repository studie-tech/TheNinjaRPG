import { describe, expect, it } from "bun:test";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { worldWallLayout, worldWallMatrix } from "@/libs/rendering/world3d/wallLayout";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import {
  planVillageWalls,
  VILLAGE_WALL_CORNERS,
} from "@/libs/sector-map/village-walls";
import { sectorMap } from "../../setup/sectorMap";

const village = () => {
  const grid = createHexGrid(40, 15, 15, { x: 137, y: -93 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
    tile.terrace = 2;
    tile.level = 0.5;
    return tile;
  });
  const map = sectorMap(15, 15, () => ({ zone: "village" }));
  const plan = planVillageWalls(map, [{ longitude: 7, latitude: 7, hasPage: 1 }]);
  return { grid, plan };
};

describe("3D village walls", () => {
  it.each([0, 1, 2, 3, 4, 5])(
    "fits panel connectors and leaves a clear gate in hex direction %s",
    (direction) => {
      const { grid, plan } = village();
      const gate = plan.edges.find((edge) => edge.direction === direction);
      if (!gate) throw new Error("Missing fixture gate direction");
      for (const edge of plan.edges) edge.kind = "wall";
      gate.kind = "gate";
      const layout = worldWallLayout(grid, plan, 4);
      const corners = plan.edges.flatMap((edge) => {
        const tile = grid.getHex({ col: edge.tile.x, row: edge.tile.y })!;
        return VILLAGE_WALL_CORNERS[edge.direction]!.map((index) => {
          const point = worldGroundPoint(tile.corners[index]!, tile.width);
          return new Vector3(point.x, worldGroundHeight(tile), point.z);
        });
      });
      expect(layout.gate).toHaveLength(1);
      expect(layout.panel).toHaveLength(plan.edges.length - 3);
      expect(layout.footing).toHaveLength(0);
      expect(layout.tower.length).toBeLessThanOrEqual(4);
      for (const [kind, spans] of [
        ["panel", layout.panel],
        ["gate", layout.gate],
      ] as const)
        for (const span of spans) {
          const native = kind === "gate" ? 3 : 1;
          const matrix = worldWallMatrix(span, native);
          for (const x of [-native / 2, native / 2]) {
            const point = new Vector3(x, 0, 0).applyMatrix4(matrix);
            expect(
              Math.min(...corners.map((corner) => corner.distanceTo(point))),
            ).toBeLessThan(1e-5);
          }
          const upright = new Vector3(0, 1, 0).transformDirection(matrix);
          expect(upright.distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-8);
        }
      const tile = grid.getHex({ col: gate.tile.x, row: gate.tile.y })!;
      const endpoints = VILLAGE_WALL_CORNERS[direction]!.map((index) =>
        worldGroundPoint(tile.corners[index]!, tile.width),
      );
      const center = {
        x: (endpoints[0]!.x + endpoints[1]!.x) / 2,
        z: (endpoints[0]!.z + endpoints[1]!.z) / 2,
      };
      for (const post of [...layout.pier, ...layout.tower])
        expect(Math.hypot(post.x - center.x, post.z - center.z)).toBeGreaterThan(0.7);
      const doorway = layout.gate[0]!;
      const gateMatrix = worldWallMatrix(doorway, 3);
      for (const x of [-1.5, 1.5]) {
        const end = new Vector3(x, 0, 0).applyMatrix4(gateMatrix);
        for (const tower of layout.tower)
          expect(Math.hypot(tower.x - end.x, tower.z - end.z)).toBeGreaterThan(1.3);
      }
    },
  );

  it("keeps empty wall plans empty and rejects unresolved boundary cells", () => {
    const { grid, plan } = village();
    const empty = { ...plan, edges: [], vertices: [], contours: [] };
    expect(Object.values(worldWallLayout(grid, empty, 4)).flat()).toHaveLength(0);
    expect(() => worldWallLayout(createHexGrid(40, 0, 0), plan, 4)).toThrow(
      "terrain grid",
    );
  });

  it("supports raised panel bases with solid footings instead of leaving them suspended", () => {
    const { grid, plan } = village();
    const edge = plan.edges.find((candidate) => candidate.kind === "wall")!;
    grid.getHex({ col: edge.tile.x, row: edge.tile.y })!.terrace = 4;
    const layout = worldWallLayout(grid, plan, 4);
    expect(layout.footing.length).toBeGreaterThan(0);
    for (const footing of layout.footing) {
      expect(footing.scaleY).toBeGreaterThan(0);
      const top = new Vector3(0, 1, 0).applyMatrix4(worldWallMatrix(footing, 1));
      expect(
        [...layout.panel, ...layout.gate].some(
          (panel) =>
            Math.hypot(panel.x - top.x, panel.z - top.z) < 1e-5 &&
            Math.abs(panel.y - top.y) < 1e-5,
        ),
      ).toBe(true);
    }
  });

  it("instances decoded source transforms without destroying shared model resources", () => {
    const root = new Group();
    root.position.set(17, 3, -9);
    const geometry = new BoxGeometry(1, 1, 1),
      material = new MeshStandardMaterial();
    const mesh = new Mesh(geometry, material);
    mesh.position.set(0, 2, 0);
    mesh.scale.set(2, 3, 4);
    root.add(mesh);
    const placements = [
      new Matrix4().makeTranslation(10, 0, -4),
      new Matrix4().makeTranslation(-5, 0, 8),
    ];
    const instances = instanceWorldModel(root, placements);
    const batch = instances.container.children[0];
    if (!(batch instanceof InstancedMesh)) throw new Error("Missing instanced model");
    const bounds = batch.boundingBox;
    expect(bounds?.min.toArray()).toEqual([-6, 0.5, -6]);
    expect(bounds?.max.toArray()).toEqual([11, 3.5, 10]);
    let sharedDisposals = 0;
    geometry.addEventListener("dispose", () => sharedDisposals++);
    material.addEventListener("dispose", () => sharedDisposals++);
    instances.dispose();
    instances.dispose();
    expect(sharedDisposals).toBe(0);
    expect(root.children).toEqual([mesh]);
    expect(mesh.position.y).toBe(2);
  });

  it("keeps distant scenery independently culled with shared geometry and textures", () => {
    const root = new Group();
    const source = new Mesh(new BoxGeometry(1, 2, 1), new MeshStandardMaterial());
    root.add(source);
    const placements = [
      new Matrix4().makeTranslation(1, 3, 1),
      new Matrix4().makeTranslation(2, 3, 2),
      new Matrix4().makeTranslation(101, 3, 101),
    ];
    const instances = instanceWorldModel(root, placements, 8);
    const batches = instances.container.children as InstancedMesh[];
    expect(batches.map((mesh) => mesh.count)).toEqual([2, 1]);
    const actual = new Matrix4();
    let index = 0;
    for (const mesh of batches) {
      expect(mesh.geometry).toBe(source.geometry);
      expect(mesh.material).toBe(batches[0]!.material);
      expect(mesh.material).not.toBe(source.material);
      expect((mesh.material as MeshStandardMaterial).color).toEqual(
        source.material.color,
      );
      expect((mesh.material as MeshStandardMaterial).map).toBe(source.material.map);
      expect(mesh.boundingSphere!.radius).toBeLessThan(3);
      expect(mesh.frustumCulled).toBe(true);
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, actual);
        expect(actual.elements).toEqual(placements[index++]!.elements);
      }
    }
    instances.dispose();
    source.geometry.dispose();
    source.material.dispose();
  });
});
