import alea from "alea";
import type { Grid } from "honeycomb-grid";
import { Matrix4 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import {
  type getVillageRoadLayout,
  isOnVillageRoad,
} from "@/libs/rendering/villageLandscape";
import type { WorldSceneryCatalog } from "@/libs/rendering/world3d/sceneryLayout";
import {
  insideStructure,
  type StructureSite,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { getSectorTileKey } from "@/libs/sector-map/validation";

export type SectorDressing = {
  sector: number;
  sites: StructureSite[];
  roads: ReturnType<typeof getVillageRoadLayout>;
  walls: ReadonlySet<string>;
  anchors: readonly { x: number; y: number }[];
};

const regional = {
  ice: {
    tree: "tree.snow.pine",
    bush: "camp.bush-snow",
    cover: "ground-detail.snow-juniper",
    stone: "ground-detail.snow-pebbles",
  },
  dessert: {
    tree: "tree.desert.palm",
    bush: "camp.bush-desert",
    cover: "ground-detail.desert-sprig",
    stone: "ground-detail.sand-pebbles",
  },
  ground: {
    tree: "woodland.cedar",
    bush: "camp.bush-ground",
    cover: "ground-detail.grass",
    stone: "ground-detail.pebbles",
  },
};

/** Place vegetation in small families, keeping the middle of each cell and the approach to each door clear. */
export const dressSector = (
  grid: Grid<TerrainHex>,
  plan: SectorDressing,
  groups: Map<
    string,
    {
      definition: WorldSceneryCatalog["models"][string];
      matrices: Matrix4[];
      locationId?: string;
    }
  >,
  catalog: WorldSceneryCatalog,
) => {
  const random = alea("landscape", plan.sector);
  const names = new Map(
    Object.keys(catalog.models).map((id) => [id.replace(/-[0-9a-f]{10}$/, ""), id]),
  );
  const add = (
    name: string,
    x: number,
    y: number,
    z: number,
    scale: number,
    yaw: number,
  ) => {
    const id = names.get(name);
    const definition = id && catalog.models[id];
    if (!id || !definition) return;
    let group = groups.get(id);
    if (!group) {
      group = { definition, matrices: [] };
      groups.set(id, group);
    }
    group.matrices.push(
      new Matrix4()
        .makeRotationY(yaw)
        .multiply(new Matrix4().makeScale(scale, scale, scale))
        .setPosition(x, y, z),
    );
  };
  const occupied: { x: number; z: number }[] = [];
  const clear = new Set(plan.anchors.map((a) => getSectorTileKey(a.x, a.y)));
  const doors = plan.sites;
  const buildings = doors.flatMap(({ point, yaw, definition }) =>
    definition ? [structureFootprint(point, definition, yaw)] : [],
  );
  const insideBuilding = (x: number, z: number, padding: number) =>
    buildings.some((box) => insideStructure(box, x, z, padding));
  const width = plan.roads.nodes[0]?.tile.width;
  const onPath = (x: number, z: number, margin: number) =>
    width !== undefined &&
    isOnVillageRoad(
      sectorGroundPoint({ x, z }, width),
      plan.roads,
      (width * margin) / (2 * WORLD_HEX_RADIUS),
    );
  for (const [id, group] of groups) {
    group.matrices = group.matrices.filter(({ elements: m }) => {
      const x = m[12],
        z = m[14];
      const height = Math.hypot(m[0], m[2]) * group.definition.displayHeight;
      if (
        !group.locationId &&
        (insideBuilding(x, z, Math.min(1.6, height * 0.28)) ||
          (height > 1.3 &&
            (onPath(x, z, 0.28) ||
              doors.some((d) => Math.hypot(d.point.x - x, d.point.z - z) < 1.9))))
      )
        return false;
      if (group.locationId || height > 1.3) occupied.push({ x, z });
      return true;
    });
    if (!group.matrices.length) groups.delete(id);
  }
  const plants = (tile: TerrainHex) =>
    tile.battleBiome === "ice"
      ? regional.ice
      : tile.battleBiome === "dessert"
        ? regional.dessert
        : regional.ground;
  const awayFromProps = (x: number, z: number, radius: number) =>
    !occupied.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < radius * radius);
  const roadTiles = new Set(plan.roads.nodes.map(({ tile }) => tile));
  for (const tile of grid) {
    const key = getSectorTileKey(tile.col, tile.row);
    if (
      tile.spec?.isWater ||
      tile.hasStructure ||
      tile.blocked ||
      clear.has(key) ||
      plan.walls.has(key) ||
      roadTiles.has(tile)
    )
      continue;
    const village = tile.zone === "village" && doors.length > 1;
    if (random() > (village ? 0.62 : 0.215)) continue;
    const set = plants(tile);
    const p = worldGroundPoint(tile, tile.width),
      y = worldGroundHeight(tile);
    const yaw = random() * Math.PI * 2,
      dx = Math.sin(yaw),
      dz = Math.cos(yaw);
    const x = p.x + dx * 1.14,
      z = p.z + dz * 1.14;
    const tree = random() < (village ? 0.49 : 0.29);
    if (
      insideBuilding(x, z, tree ? 1.7 : 0.9) ||
      onPath(x, z, 0.45) ||
      doors.some((d) => Math.hypot(d.point.x - x, d.point.z - z) < 3.25) ||
      !awayFromProps(x, z, tree ? 3.25 : 2.1)
    )
      continue;
    if (tree || village) {
      add(
        tree
          ? set === regional.ground && village && random() < 0.45
            ? "woodland.oak"
            : set.tree
          : set.bush,
        x,
        y,
        z,
        tree ? 0.86 + random() * 0.47 : 0.64 + random() * 0.31,
        yaw,
      );
      occupied.push({ x, z });
    }
    if (tree) add(set.bush, x + dz * 0.9, y, z - dx * 0.9, 0.62, yaw + 0.54);
    if (set === regional.ground && (tree || village)) {
      add("ground-detail.flowers", x - 0.69 * dz, y, z + 0.69 * dx, 0.71, yaw);
      add("ground-detail.grass", x - 0.36 * dz, y, z + 0.42 * dx, 0.64, yaw + 1.6);
    }
    add(set.cover, x + 0.57 * dz, y, z - 0.57 * dx, 0.42 + random() * 0.3, yaw);
    add(
      random() < 0.45 ? set.stone : set.cover,
      x - 0.55 * dz,
      y,
      z + 0.55 * dx,
      0.39 + random() * 0.24,
      yaw + 1.6,
    );
  }
  if (doors.length < 2) return;
  // Place intermittent pairs along the road verge, leaving junctions and bridges open.
  for (const node of plan.roads.nodes) {
    const { tile } = node;
    const key = getSectorTileKey(tile.col, tile.row);
    if (
      node.bridge ||
      tile.hasStructure ||
      clear.has(key) ||
      plan.walls.has(key) ||
      random() > 0.68
    )
      continue;
    const lane = plan.roads.segments.find(({ a, b }) => a === node || b === node);
    if (!lane) continue;
    const angle = Math.atan2(2 * (lane.b.y - lane.a.y), lane.b.x - lane.a.x);
    const side = random() < 0.5 ? -1 : 1;
    const edge = {
      x: tile.x - side * Math.sin(angle) * tile.width * 0.34,
      y: tile.y + side * Math.cos(angle) * tile.width * 0.17,
    };
    if (isOnVillageRoad(edge, plan.roads, tile.width * 0.12)) continue;
    const { x, z } = worldGroundPoint(edge, tile.width);
    if (
      insideBuilding(x, z, 0.65) ||
      !awayFromProps(x, z, 1.8) ||
      doors.some((d) => Math.hypot(d.point.x - x, d.point.z - z) < 3.25)
    )
      continue;
    const set = plants(tile),
      y = worldGroundHeight(tile);
    add(set.bush, x, y, z, 0.48 + 0.22 * random(), angle);
    add(
      set === regional.ground ? "ground-detail.flowers" : set.cover,
      x + 0.7 * Math.cos(angle),
      y,
      z - 0.7 * Math.sin(angle),
      0.58,
      angle,
    );
    occupied.push({ x, z });
  }
  for (const { point, yaw, definition } of plan.sites) {
    if (!definition) continue;
    const side = random() < 0.5 ? -1 : 1;
    const place = (name: string, lateral: number, forward: number, scale: number) => {
      const x = point.x + lateral * Math.cos(yaw) + forward * Math.sin(yaw);
      const z = point.z - lateral * Math.sin(yaw) + forward * Math.cos(yaw);
      if (onPath(x, z, 0.28) || !awayFromProps(x, z, 1.8) || insideBuilding(x, z, 0.1))
        return false;
      add(name, x, point.y, z, scale, yaw + (lateral < 0 ? Math.PI : 0));
      occupied.push({ x, z });
      return true;
    };
    if (!place("camp.lantern-post", side * 1.43, 0.42, 0.91))
      place("camp.lantern-post", -side * 1.43, 0.42, 0.91);
    if (["/itemshop", "/blackmarket", "/ramenshop", "/bank"].includes(definition.route))
      place("camp.crates-wide", -side * 1.33, 0.13, 0.62);
  }

  if (!width) return;
  // Grow small groups beside the solid walls. Resolve each root against the
  // actual terrace, since the eaves can reach past the entrance tile.
  const garden = alea("gardens", plan.sector);
  for (const box of buildings) {
    for (const side of [-1, 1]) {
      const along = (garden() - 0.5) * box.halfDepth;
      const edge = side * (box.halfWidth + 0.34);
      const offsets = [0, -0.83, 0.81, -1.54, 1.48];
      for (const [i, offset] of offsets.entries()) {
        const distance = along + offset;
        if (Math.abs(distance) > box.halfDepth || (i > 2 && garden() < 0.45)) continue;
        const lateral = edge + side * garden() * 0.42;
        const x = box.x + box.dz * lateral + box.dx * distance,
          z = box.z - box.dx * lateral + box.dz * distance;
        const tile = grid.pointToHex(sectorGroundPoint({ x, z }, width), {
          allowOutside: false,
        });
        if (
          !tile ||
          tile.spec?.isWater ||
          clear.has(getSectorTileKey(tile.col, tile.row)) ||
          plan.walls.has(getSectorTileKey(tile.col, tile.row)) ||
          onPath(x, z, 0.42) ||
          insideBuilding(x, z, 0.12) ||
          !awayFromProps(x, z, 0.69) ||
          doors.some((d) => Math.hypot(d.point.x - x, d.point.z - z) < 2.05)
        )
          continue;
        const set = plants(tile);
        const bush = i === 0 || (i < 3 && garden() < 0.42);
        const name = bush
          ? set.bush
          : set === regional.ground && garden() < 0.72
            ? "ground-detail.flowers"
            : set.cover;
        add(
          name,
          x,
          worldGroundHeight(tile),
          z,
          (bush ? 0.65 : 0.51) + garden() * 0.32,
          garden() * Math.PI * 2,
        );
        occupied.push({ x, z });
      }
    }
  }
};
