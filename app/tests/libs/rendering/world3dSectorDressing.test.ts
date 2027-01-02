import { expect, it } from "bun:test";
import { Matrix4, Vector3 } from "three";
import { createHexGrid } from "@/libs/hexgrid";
import {
  getVillageRoadLayout,
  isOnVillageRoad,
} from "@/libs/rendering/villageLandscape";
import { createUndergrowth } from "@/libs/rendering/world3d/groundCover";
import { acquirePlant } from "@/libs/rendering/world3d/plantGeometry";
import catalog from "@/libs/rendering/world3d/scenery.json";
import { worldSceneryLayout } from "@/libs/rendering/world3d/sceneryLayout";
import { dressSector } from "@/libs/rendering/world3d/sectorDressing";
import {
  insideStructure,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import buildings from "@/libs/rendering/world3d/structures.json";
import {
  sectorGroundPoint,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

it("keeps seeded frontage clusters clear of rotated buildings, street nodes and reserved cells", () => {
  const grid = createHexGrid(40, 18, 14, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("snow");
    tile.terrace = 0;
    tile.battleBiome = "snow";
    tile.zone = "village";
    return tile;
  });
  const locations = [
    [3, 3],
    [8, 3],
    [13, 3],
    [3, 9],
    [8, 9],
    [13, 9],
  ] as const;
  const sites = locations.map(([col, row], i) => {
    const tile = grid.getHex({ col, row })!;
    return {
      point: { ...worldGroundPoint(tile, tile.width), y: 0 },
      yaw: (i % 2) * Math.PI * 0.25,
      structureIds: [String(i)],
      definition: buildings.structures["hyorin/academy"],
    };
  });
  const roads = getVillageRoadLayout(
    grid,
    new Set(locations.map(([c, r]) => `${c},${r}`)),
  );
  const props = (walls = new Set<string>()) => {
    const { groups, cargo } = worldSceneryLayout([], grid, catalog, {
      sector: 296,
      sites,
      roads,
      walls,
      anchors: [],
    });
    expect(groups.has("camp.bush-ground")).toBe(false);
    if (!walls.size)
      expect(new Set(cargo.map((item) => item.kind))).toEqual(
        new Set(["cart", "firewood", "supplies"]),
      );
    expect(cargo.length).toBeLessThanOrEqual(9);
    for (const item of cargo) {
      expect(item.cloth).toBe("snow");
      expect(
        isOnVillageRoad(sectorGroundPoint(item, grid.hexPrototype.width), roads),
      ).toBeFalse();
      const tile = grid.pointToHex(sectorGroundPoint(item, grid.hexPrototype.width), {
        allowOutside: false,
      });
      expect(walls.has(`${tile?.col},${tile?.row}`)).toBeFalse();
      for (const site of sites)
        expect(
          Math.hypot(item.x - site.point.x, item.z - site.point.z),
        ).toBeGreaterThan(2);
    }
    return [...groups].flatMap(([name, group]) =>
      name.startsWith("woodland.fence-") ? group.matrices : [],
    );
  };
  const yard = props();
  expect(yard.length).toBeGreaterThan(0);
  expect(yard.length).toBeLessThanOrEqual(10);
  expect(props()).toEqual(yard);
  const occupied = new Set<string>();
  for (const { elements: m } of yard) {
    const point = sectorGroundPoint({ x: m[12], z: m[14] }, grid.toArray()[0]!.width);
    expect(isOnVillageRoad(point, roads)).toBe(false);
    const tile = grid.pointToHex(point, { allowOutside: false })!;
    occupied.add(`${tile.col},${tile.row}`);
    for (const site of sites) {
      const box = structureFootprint(site.point, site.definition, site.yaw);
      expect(insideStructure(box, m[12], m[14], 0)).toBe(false);
    }
  }
  for (const { elements: m } of props(occupied)) {
    const tile = grid.pointToHex(
      sectorGroundPoint({ x: m[12], z: m[14] }, grid.toArray()[0]!.width),
      { allowOutside: false },
    )!;
    expect(occupied.has(`${tile.col},${tile.row}`)).toBe(false);
  }
});

it("mixes palms into the sandy woodland margin without changing trunk clearances", () => {
  const grid = createHexGrid(40, 10, 4, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(tile.col < 2 ? "dessert" : "ground");
    tile.battleBiome = "ground";
    tile.zone = tile.row === 0 ? "village" : "wilderness";
    tile.terrace = 0;
    tile.blocked = true;
    return tile;
  });
  const pose = (col: number, row = 2) => {
    const tile = grid.getHex({ col, row })!;
    const p = worldGroundPoint(tile, tile.width);
    return new Matrix4().makeRotationY(1.2).setPosition(p.x, 0, p.z);
  };
  grid.getHex({ col: 2, row: 1 })!.spec = BUILTIN_TERRAINS_BY_KEY.get("snow");
  const snow = pose(2, 1);
  const palm = pose(0);
  const shore = pose(1);
  const margin = pose(2);
  const interior = pose(8);
  const village = pose(1, 0);
  const group = (name: string, matrices: Matrix4[]) => {
    const [id, definition] = Object.entries(catalog.models).find(([key]) =>
      key.startsWith(`${name}-`),
    )!;
    return [id, { definition, matrices }] as const;
  };
  const cedars = group("woodland.cedar", [
    shore.clone(),
    margin.clone(),
    interior.clone(),
    village.clone(),
    snow.clone(),
  ]);
  const palms = group("tree.desert.palm", [palm]);
  const groups = new Map([cedars, palms]);
  dressSector(
    grid,
    {
      sector: 42,
      sites: [],
      roads: getVillageRoadLayout(grid, new Set()),
      walls: new Set(),
      anchors: [],
    },
    groups,
    catalog,
  );
  expect(groups.size).toBe(2);
  expect(cedars[1].matrices).toEqual([interior, village, snow]);
  expect(palms[1].matrices).toHaveLength(3);
  for (const [i, source] of [shore, margin].entries()) {
    const tree = palms[1].matrices[i + 1]!;
    expect(tree.elements.slice(12)).toEqual(source.elements.slice(12));
    expect(
      Math.hypot(tree.elements[0], tree.elements[2]) *
        palms[1].definition.displayHeight,
    ).toBeCloseTo(cedars[1].definition.displayHeight, 10);
  }
});

it.each(["ground", "dessert"] as const)(
  "keeps %s planting beds and loose stones clear of paved routes",
  (biome) => {
    const grid = createHexGrid(40, 18, 14, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get(biome);
      tile.terrace = 0;
      tile.battleBiome = biome;
      tile.zone = "village";
      return tile;
    });
    const sites = [
      [3, 3],
      [8, 3],
      [13, 3],
      [3, 9],
      [8, 9],
      [13, 9],
    ].map(([col, row], i) => {
      const tile = grid.getHex({ col: col!, row: row! })!;
      return {
        point: { ...worldGroundPoint(tile, tile.width), y: 0 },
        yaw: 0,
        structureIds: [String(i)],
        definition: buildings.structures["horizon/itemshop"],
      };
    });
    const roads = getVillageRoadLayout(
      grid,
      new Set(Array.from({ length: 18 }, (_, i) => `${i},6`)),
    );
    const { groups } = worldSceneryLayout([], grid, catalog, {
      sector: 301,
      sites,
      roads,
      walls: new Set(),
      anchors: [],
    });
    expect(
      [...groups.keys()].some((k) =>
        k.startsWith(
          biome === "ground" ? "woodland.flower-bush" : "ground-detail.desert-sprig",
        ),
      ),
    ).toBe(true);
    for (const [id, g] of groups) {
      if (!id.startsWith("ground-detail.")) continue;
      for (const { elements: m } of g.matrices) {
        const point = sectorGroundPoint(
          { x: m[12], z: m[14] },
          grid.hexPrototype.width,
        );
        expect(isOnVillageRoad(point, roads)).toBe(false);
      }
    }
  },
);

it.each([
  "pebbles",
  "sand-pebbles",
  "snow-pebbles",
  "grass",
  "fern",
  "flowers",
  "desert-sprig",
  "dry-twigs",
  "moss",
] as const)(
  "supports every buried %s vertex on ledges without moving level placements",
  async (profile) => {
    const grid = createHexGrid(40, 6, 6, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
      tile.terrace = 1;
      return tile;
    });
    const tile = grid.getHex({ col: 3, row: 3 })!;
    const centre = worldGroundPoint(tile, tile.width),
      y = worldGroundHeight(tile);
    const [id, definition] = Object.entries(catalog.models).find(([key]) =>
      key.startsWith(`ground-detail.${profile}-`),
    )!;
    const plant = acquirePlant(id, definition.displayHeight, false);
    if (!plant) throw Error("Missing ground cover");
    try {
      const geometry = (await plant.resource).scene.geometry;
      const vertices = geometry.getAttribute("position");
      const originals = Array.from({ length: 12 }, (_, i) => {
        const angle = (Math.PI * i) / 6;
        const r = i % 2 ? 1.69 : 1.93;
        const scale = 0.6 + i * 0.055;
        return new Matrix4()
          .makeRotationY(i * 1.13)
          .scale(new Vector3(scale, scale, scale))
          .setPosition(
            centre.x + r * Math.cos(angle),
            y,
            centre.z + r * Math.sin(angle),
          );
      });
      const dress = () => {
        const matrices = originals.map((m) => m.clone());
        const groups = new Map([[id, { definition, matrices }]]);
        dressSector(
          grid,
          {
            sector: 226,
            sites: [],
            roads: getVillageRoadLayout(grid, new Set()),
            walls: new Set(),
            anchors: grid.toArray().map((t) => ({ x: t.col, y: t.row })),
          },
          groups,
          catalog,
        );
        return groups.get(id)!.matrices;
      };
      expect(dress()).toEqual(originals);
      for (const t of grid) if (t !== tile) t.terrace = 0;
      const raised = dress();
      expect(raised).toHaveLength(originals.length);
      for (const matrix of raised) {
        const p = new Vector3();
        for (let v = 0; v < vertices.count; v++) {
          if (vertices.getY(v) > 0) continue;
          p.fromBufferAttribute(vertices, v).applyMatrix4(matrix);
          const support = grid.pointToHex(sectorGroundPoint(p, tile.width), {
            allowOutside: false,
          });
          expect(support).toBe(tile);
        }
      }
    } finally {
      plant.release();
    }
  },
);

it.each(["grass", "dry-grass", "desert-sprig"])(
  "groups existing %s roots beside ledge stones and leaves the standing area clear",
  (profile) => {
    const grid = createHexGrid(40, 6, 6, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
      tile.terrace = 0;
      return tile;
    });
    const tile = grid.getHex({ col: 3, row: 3 })!;
    tile.terrace = 1;
    const centre = worldGroundPoint(tile, tile.width);
    const y = worldGroundHeight(tile);
    const group = (name: string, matrices: Matrix4[]) => {
      const [id, definition] = Object.entries(catalog.models).find(([key]) =>
        key.startsWith(`ground-detail.${name}-`),
      )!;
      return [id, { definition, matrices }] as const;
    };
    const roots = [0, 0.1, -0.15].map((offset) =>
      new Matrix4()
        .makeScale(0.5, 0.5, 0.5)
        .setPosition(centre.x + offset, y, centre.z),
    );
    const rock = new Matrix4()
      .makeScale(0.5, 0.5, 0.5)
      .setPosition(centre.x - 0.42, y, centre.z + 1.23);
    const groups = new Map([group(profile, roots), group("pebbles", [rock])]);
    dressSector(
      grid,
      {
        sector: 226,
        sites: [],
        roads: getVillageRoadLayout(grid, new Set()),
        walls: new Set(),
        anchors: grid
          .toArray()
          .filter((t) => t !== tile)
          .map((t) => ({ x: t.col, y: t.row })),
      },
      groups,
      catalog,
    );
    const stone = new Vector3().setFromMatrixPosition(rock);
    for (const root of roots) {
      const point = new Vector3().setFromMatrixPosition(root);
      expect(point.y).toBe(y);
      expect(point.distanceTo(stone)).toBeLessThan(0.8);
      expect(Math.hypot(point.x - centre.x, point.z - centre.z)).toBeGreaterThan(1.1);
      expect(grid.pointToHex(sectorGroundPoint(point, tile.width))).toBe(tile);
    }
    expect(new Set(roots.map((m) => m.elements[12])).size).toBe(3);
  },
);

it.each(["grass", "flowers", "dry-grass", "desert-sprig", "dry-twigs"])(
  "keeps the secondary %s roots on their own terrace outside the standing area",
  async (profile) => {
    const grid = createHexGrid(40, 5, 5, { x: 0, y: 0 }).map((tile) => {
      tile.zone = "wilderness";
      tile.terrace = 0;
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get(
        profile.startsWith("d") ? "dessert" : "ground",
      );
      return tile;
    });
    const tile = grid.getHex({ col: 2, row: 2 })!;
    tile.terrace = 1;
    const { x, z } = worldGroundPoint(tile, tile.width),
      y = worldGroundHeight(tile);
    const root = new Matrix4().makeTranslation(x + 1.23, y, z);
    const id = `ground-detail.${profile}-wild`;
    const plan = {
      sector: 226,
      sites: [],
      roads: getVillageRoadLayout(grid, new Set()),
      walls: new Set<string>(),
      anchors: [],
    };
    const fringe = createUndergrowth(id, grid, plan, 58)!;
    const shoots = fringe.shoots(root);
    expect(shoots.length).toBeGreaterThan(1);
    expect(shoots.length).toBeLessThanOrEqual(fringe.capacity);
    expect(fringe.shoots(root)).toEqual(shoots);
    const plant = acquirePlant(id, 1, false)!;
    try {
      const geometry = (await plant.resource).scene.geometry.getAttribute("position");
      const parent = new Vector3().setFromMatrixPosition(root);
      for (const shoot of shoots) {
        // The parent and its secondary plants share culling.
        const position = new Vector3().setFromMatrixPosition(shoot);
        expect(position.distanceTo(parent)).toBeLessThanOrEqual(2.26);
        for (let i = 0; i < geometry.count; i++) {
          const point = new Vector3().fromBufferAttribute(geometry, i);
          if (point.y > 0) continue;
          point.applyMatrix4(shoot);
          expect(grid.pointToHex(sectorGroundPoint(point, tile.width))).toBe(tile);
          expect(Math.hypot(point.x - x, point.z - z)).toBeGreaterThan(0.74);
          expect(point.y).toBeLessThanOrEqual(y);
        }
      }
    } finally {
      plant.release();
    }
    const roads = getVillageRoadLayout(grid, new Set(["2,2"]));
    expect(createUndergrowth(id, grid, { ...plan, roads }, 58)).toBeUndefined();
    const anchors = [{ x: 2, y: 2 }];
    expect(createUndergrowth(id, grid, { ...plan, anchors }, 58)!.shoots(root)).toEqual(
      [],
    );
    tile.blocked = true;
    expect(fringe.shoots(root)).toEqual([]);
  },
);

it.each(["rock.sand", "cactus.saguaro", "ground-detail.sand-pebbles"])(
  "groups existing desert shoots beside %s on a level wilderness tile",
  (profile) => {
    const grid = createHexGrid(40, 6, 6, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("dessert");
      tile.terrace = 0;
      tile.zone = "wilderness";
      return tile;
    });
    const tile = grid.getHex({ col: 3, row: 3 })!;
    const centre = worldGroundPoint(tile, tile.width);
    const y = worldGroundHeight(tile);
    const group = (name: string, matrices: Matrix4[]) => {
      const [id, definition] = Object.entries(catalog.models).find(([key]) =>
        key.startsWith(`${name}-`),
      )!;
      return [id, { definition, matrices }] as const;
    };
    const roots = [0.2, -0.5].map((offset) =>
      new Matrix4()
        .makeScale(0.55, 0.55, 0.55)
        .setPosition(centre.x - 1, y, centre.z + offset),
    );
    const rock = new Matrix4()
      .makeScale(0.57, 0.57, 0.57)
      .setPosition(centre.x + 1.14, y, centre.z);
    const groups = new Map([
      group("ground-detail.desert-sprig", roots),
      group(profile, [rock]),
    ]);
    const plan = {
      sector: 444,
      sites: [],
      roads: getVillageRoadLayout(grid, new Set()),
      walls: new Set<string>(),
      anchors: grid.toArray().map((t) => ({ x: t.col, y: t.row })),
    };
    const positions = roots.map((m) => m.clone());
    dressSector(grid, plan, groups, catalog);
    expect(roots).toEqual(positions);
    plan.anchors = plan.anchors.filter((p) => p.x !== tile.col || p.y !== tile.row);
    dressSector(grid, plan, groups, catalog);
    const stone = new Vector3().setFromMatrixPosition(rock);
    const planted = roots
      .slice(0, 2)
      .map((m) => new Vector3().setFromMatrixPosition(m));
    for (const point of planted) {
      expect(point.y).toBe(y);
      expect(point.distanceTo(stone)).toBeLessThan(0.63);
      expect(Math.hypot(point.x - centre.x, point.z - centre.z)).toBeGreaterThan(0.92);
      expect(grid.pointToHex(sectorGroundPoint(point, tile.width))).toBe(tile);
    }
    expect(planted[0]!.distanceTo(planted[1]!)).toBeGreaterThan(0.46);
  },
);
