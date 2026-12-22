import alea from "alea";
import { Direction, type Grid } from "honeycomb-grid";
import { Matrix4, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import {
  type getVillageRoadLayout,
  isOnVillageRoad,
} from "@/libs/rendering/villageLandscape";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import type { WorldSceneryCatalog } from "@/libs/rendering/world3d/sceneryLayout";
import {
  cargoHalfDepth,
  cargoHalfWidth,
  type StreetCargo,
} from "@/libs/rendering/world3d/streetCargo";
import {
  insideStructure,
  STRUCTURE_CLEARANCE,
  type StructureSite,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { isWinterLandscape } from "@/libs/rendering/world3d/winterLandscape";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import { aleaUint32 } from "@/utils/math";

export type SectorDressing = {
  sector: number;
  shade?: FoundationShade;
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

const apothem = (Math.sqrt(3) * WORLD_HEX_RADIUS) / 2;
const edgeNormals = [
  Direction.N,
  Direction.NE,
  Direction.SE,
  Direction.S,
  Direction.SW,
  Direction.NW,
].map((direction, i) => {
  const angle = (i * Math.PI) / 3;
  return { direction, x: Math.sin(angle), z: Math.cos(angle) };
});

/** The outermost planted root or buried stone, in unscaled model metres. */
const rootRadius = (id: string) => {
  if (id.includes("pebbles-")) return 0.72;
  if (id.startsWith("ground-detail.flowers-")) return 0.07;
  if (id.startsWith("ground-detail.fern-")) return 0.44;
  if (/^ground-detail\.(grass|dry-grass|desert-sprig)-/.test(id)) return 0.31;
  return 0.62;
};

/** A cluster may overhang an adjacent level tile, but needs support on
 * every exposed side. Check both edges at corners before moving the root. */
const settleGroundCover = (
  grid: Grid<TerrainHex>,
  tile: TerrainHex,
  id: string,
  matrix: Matrix4,
) => {
  const m = matrix.elements,
    y = worldGroundHeight(tile);
  // Offshoots can land a step below their parent. Preserve the litter recess.
  if (Math.abs(m[13] - y) > 0.02) m[13] = y;
  const centre = worldGroundPoint(tile, tile.width);
  const x = m[12] - centre.x,
    z = m[14] - centre.z;
  const limit = Math.max(0, apothem - rootRadius(id) * Math.hypot(m[0], m[2]) - 0.025);
  // The bevel on a bank recedes another fifteen centimetres.
  const bank = Math.max(0, limit - 0.15);
  if (x * x + z * z < bank * bank) return;
  let factor = 1;
  for (const n of edgeNormals) {
    const distance = x * n.x + z * n.z;
    if (distance <= bank) continue;
    const neighbour = grid.neighborOf(tile, n.direction, { allowOutside: false });
    if (neighbour && worldGroundHeight(neighbour) >= y) continue;
    factor = Math.min(factor, (neighbour?.spec?.isWater ? bank : limit) / distance);
  }
  if (factor < 1) {
    m[12] = centre.x + x * factor;
    m[14] = centre.z + z * factor;
  }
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
  const winter = isWinterLandscape(grid);
  const dry = (tile: TerrainHex) => !tile.spec?.isWater && tile.spec?.key !== "ice";
  const names = new Map(
    Object.keys(catalog.models).map((id) => [id.replace(/-[0-9a-f]{10}$/, ""), id]),
  );
  const width = grid.hexPrototype.width;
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
    const matrix = new Matrix4()
      .makeRotationY(yaw)
      .multiply(new Matrix4().makeScale(scale, scale, scale))
      .setPosition(x, y, z);
    if (id.startsWith("ground-detail.")) {
      const tile = grid.pointToHex(sectorGroundPoint({ x, z }, width), {
        allowOutside: false,
      });
      if (!tile || !dry(tile)) return;
      if (doors.length < 2) groupCover(tile, id, matrix);
      settleGroundCover(grid, tile, id, matrix);
    }
    let group = groups.get(id);
    if (!group) {
      group = { definition, matrices: [] };
      groups.set(id, group);
    }
    group.matrices.push(matrix);
  };
  const occupied: { x: number; z: number }[] = [];
  const clear = new Set(plan.anchors.map((a) => getSectorTileKey(a.x, a.y)));
  const doors = plan.sites;
  const buildings = doors.flatMap(({ point, yaw, definition }) =>
    definition ? [structureFootprint(point, definition, yaw)] : [],
  );
  const insideBuilding = (x: number, z: number, padding: number) =>
    buildings.some((box) => insideStructure(box, x, z, padding));
  const onPath = (x: number, z: number, margin: number) =>
    isOnVillageRoad(
      sectorGroundPoint({ x, z }, width),
      plan.roads,
      (width * margin) / (2 * WORLD_HEX_RADIUS),
    );
  // Group a tile's loose plants at one end of a ledge. Leave its centre and
  // the middle of the step open, including on level ground between terraces.
  const openCountry = !winter && !doors.length && !plan.roads.nodes.length;
  const shelter = new Map<TerrainHex, Matrix4>();
  for (const [id, group] of groups) {
    if (
      group.locationId ||
      (!/^ground-detail\.(sand-|snow-)?pebbles-/.test(id) &&
        !(openCountry && /^(rock|cactus)\./.test(id)))
    )
      continue;
    for (const prop of group.matrices) {
      const m = prop.elements;
      const tile = grid.pointToHex(sectorGroundPoint({ x: m[12], z: m[14] }, width), {
        allowOutside: false,
      });
      if (tile && (!shelter.has(tile) || id.includes("pebbles-")))
        shelter.set(tile, prop);
    }
  }
  const shootScale = new Vector3();
  const pockets = new Map<
    TerrainHex,
    { x: number; z: number; side: number; count: number; ledge: boolean }
  >();
  const groupCover = (tile: TerrainHex, id: string, matrix: Matrix4) => {
    const key = getSectorTileKey(tile.col, tile.row);
    if (
      tile.hasStructure ||
      tile.blocked ||
      tile.authored?.decoration === false ||
      clear.has(key) ||
      plan.walls.has(key)
    )
      return;
    const m = matrix.elements;
    const centre = worldGroundPoint(tile, width);
    let pocket = pockets.get(tile);
    if (!pocket) {
      const edges = edgeNormals.filter(({ direction }) => {
        const near = grid.neighborOf(tile, direction, { allowOutside: false });
        return near && dry(near) && near.terrace !== tile.terrace;
      });
      const seed = aleaUint32(tile.col, tile.row, plan.sector + 107);
      const ledge = edges.length > 0;
      const anchor = shelter.get(tile)?.elements ?? m;
      const dx = anchor[12] - centre.x,
        dz = anchor[14] - centre.z;
      const edge = edges.length
        ? edges.reduce((a, b) => ((b.x - a.x) * dx + (b.z - a.z) * dz > 0 ? b : a))
        : edgeNormals[seed % edgeNormals.length];
      if (!edge) return;
      const side = Math.sign(dx * edge.z - dz * edge.x) || 1;
      pocket = { x: edge.x, z: edge.z, side, count: 0, ledge };
      pockets.set(tile, pocket);
    }
    const scale = Math.hypot(m[0], m[2]);
    const radius = scale * rootRadius(id);
    const prop = shelter.get(tile);
    const wild = openCountry && tile.zone === "wilderness";
    const anchor =
      wild &&
      !pocket.ledge &&
      pocket.count < 3 &&
      radius < 0.43 &&
      !id.includes("pebbles-")
        ? prop?.elements
        : undefined;
    if (
      !anchor &&
      (!pocket.ledge || pocket.count >= 4 || prop === matrix) &&
      Math.hypot(m[12] - centre.x, m[14] - centre.z) > radius + 0.54
    )
      return;
    const i = pocket.count++;
    const variation = wild
      ? aleaUint32(tile.col, tile.row, plan.sector + 291 + i) / 0xffffffff - 0.5
      : 0;
    const along =
      pocket.side *
      ((i === 0 ? 0.55 : i === 1 ? 0.88 : i === 2 ? 0.18 : -0.5) + variation * 0.24);
    const depth = apothem - radius - (i === 0 ? 0.05 : i === 1 ? 0.29 : 0.15);
    let x = centre.x + pocket.x * depth + pocket.z * along;
    let z = centre.z + pocket.z * depth - pocket.x * along;
    if (anchor) {
      // Prefer the shelter of a stone or cactus on flat terrain. Bend
      // the planting around the trunk without reaching the next tile.
      const dx = anchor[12] - centre.x,
        dz = anchor[14] - centre.z;
      const theta =
        Math.atan2(dx, dz) +
        pocket.side * ((i === 0 ? 1.31 : i === 1 ? -1.26 : 0) + variation * 0.83);
      const distance = 0.46 + variation * 0.23;
      const u = dx + distance * Math.sin(theta),
        v = dz + distance * Math.cos(theta);
      const reach = Math.hypot(u, v);
      if (reach > 0.77 + radius) {
        const inset = Math.min(1, (apothem - 0.055 - radius) / reach);
        x = centre.x + u * inset;
        z = centre.z + v * inset;
      }
    }
    if (
      onPath(x, z, radius) ||
      insideBuilding(x, z, radius + STRUCTURE_CLEARANCE) ||
      doors.some((d) => Math.hypot(x - d.point.x, z - d.point.z) < 1.86 + radius)
    )
      return;
    if (i > 0 && !anchor && !id.includes("pebbles-"))
      matrix.scale(shootScale.setScalar(i === 1 ? 0.84 : 0.69));
    matrix.setPosition(x, m[13], z);
  };
  for (const [id, group] of groups) {
    group.matrices = group.matrices.filter((matrix) => {
      const m = matrix.elements;
      const height = Math.hypot(m[0], m[2]) * group.definition.displayHeight;
      // Ground cover needs a dry root. Authored floes, reeds, landmarks and
      // destinations retain their own placement in the water.
      if (
        !group.locationId &&
        /^(ground-detail\.|grass\.|camp\.bush-|tree\.)/.test(id)
      ) {
        const tile = grid.pointToHex(sectorGroundPoint({ x: m[12], z: m[14] }, width), {
          allowOutside: false,
        });
        if (!tile || !dry(tile)) return false;
        if (id.startsWith("ground-detail.")) {
          groupCover(tile, id, matrix);
          settleGroundCover(grid, tile, id, matrix);
        }
      }
      const x = m[12],
        z = m[14];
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
    winter || tile.battleBiome === "ice"
      ? regional.ice
      : tile.battleBiome === "dessert"
        ? regional.dessert
        : regional.ground;
  const borderPlants = (tile: TerrainHex) =>
    tile.spec?.key === "snow" || tile.battleBiome === "snow"
      ? regional.ice
      : plants(tile);
  const awayFromProps = (x: number, z: number, radius: number) =>
    !occupied.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < radius * radius);
  const roadTiles = new Set(plan.roads.nodes.map(({ tile }) => tile));
  const sand: TerrainHex[] = [];
  for (const tile of grid) {
    if (openCountry && tile.zone === "wilderness" && tile.spec?.key === "dessert")
      sand.push(tile);
    const key = getSectorTileKey(tile.col, tile.row);
    if (
      !dry(tile) ||
      tile.hasStructure ||
      tile.blocked ||
      clear.has(key) ||
      plan.walls.has(key) ||
      roadTiles.has(tile)
    )
      continue;
    const village = tile.zone === "village" && doors.length > 1;
    if (random() > (village ? 0.62 : 0.215)) continue;
    const set = borderPlants(tile);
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
      // Seasonal undergrowth must not move any trunk or change its clearance.
      const canopy = plants(tile);
      add(
        tree
          ? canopy === regional.ground && village && random() < 0.45
            ? "woodland.oak"
            : canopy.tree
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
  // Mix the two existing canopies along dry woodland margins. Sandy beaches
  // can have a grass combat backdrop, so read the soil at each planted root.
  const cedarId = names.get(regional.ground.tree);
  const palmId = names.get(regional.dessert.tree);
  const cedars = cedarId && groups.get(cedarId);
  const palms = palmId && groups.get(palmId);
  if (sand.length && cedars && palms && !cedars.locationId && !palms.locationId) {
    const ratio = cedars.definition.displayHeight / palms.definition.displayHeight;
    const scale = new Vector3().setScalar(ratio);
    cedars.matrices = cedars.matrices.filter((matrix) => {
      const m = matrix.elements;
      const tile = grid.pointToHex(sectorGroundPoint({ x: m[12], z: m[14] }, width), {
        allowOutside: false,
      });
      if (
        tile?.zone !== "wilderness" ||
        (tile.spec?.key !== "ground" && tile.spec?.key !== "dessert") ||
        tile.spec.isWater
      )
        return true;
      // Let groups of palms reach one to three hexes into the forest.
      const reach = 2 + Math.round(Math.sin(m[12] * 0.21 + m[14] * 0.16));
      if (
        !sand.some(
          (other) =>
            Math.abs(tile.q - other.q) <= reach && grid.distance(tile, other) <= reach,
        )
      )
        return true;
      // Trunk clearance is proportional to the projected model height.
      palms.matrices.push(matrix.scale(scale));
      return false;
    });
    if (!cedars.matrices.length) groups.delete(cedarId);
  }
  if (doors.length < 2) return [];
  // Place intermittent pairs along the road verge, leaving junctions and bridges open.
  for (const node of plan.roads.nodes) {
    const { tile } = node;
    const key = getSectorTileKey(tile.col, tile.row);
    if (
      node.bridge ||
      !dry(tile) ||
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
    const set = borderPlants(tile),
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
      const tile = grid.pointToHex(sectorGroundPoint({ x, z }, width), {
        allowOutside: false,
      });
      if (
        !tile ||
        tile.spec?.isWater ||
        tile.blocked ||
        tile.spec?.key === "ice" ||
        clear.has(getSectorTileKey(tile.col, tile.row)) ||
        plan.walls.has(getSectorTileKey(tile.col, tile.row))
      )
        return false;
      add(
        name,
        x,
        worldGroundHeight(tile),
        z,
        scale,
        yaw + (lateral < 0 ? Math.PI : 0),
      );
      occupied.push({ x, z });
      return true;
    };
    if (!place("camp.lantern-post", side * 1.43, 0.42, 0.91))
      place("camp.lantern-post", -side * 1.43, 0.42, 0.91);
  }

  // Dress the frontage independently of the tree and navigation layout. Keep
  // each group small enough to use the existing ground-cover distance budget.
  const street = alea("frontage", plan.sector);
  const freeGround = (x: number, z: number, radius: number) => {
    const tile = grid.pointToHex(sectorGroundPoint({ x, z }, width), {
      allowOutside: false,
    });
    if (!tile || tile.blocked || tile.spec?.isWater || tile.spec?.key === "ice") return;
    const key = getSectorTileKey(tile.col, tile.row);
    if (
      clear.has(key) ||
      plan.walls.has(key) ||
      insideBuilding(x, z, radius) ||
      onPath(x, z, radius) ||
      !awayFromProps(x, z, radius + 0.42) ||
      doors.some((d) => Math.hypot(d.point.x - x, d.point.z - z) < 1.86 + radius)
    )
      return;
    const centre = worldGroundPoint(tile, tile.width);
    if (Math.hypot(centre.x - x, centre.z - z) < radius + 0.46) return;
    return tile;
  };
  // Settlement pads can span several reserved cells, and the map's zone
  // may still be wilderness. Use the actual building rectangles to plant
  // their unoccupied corners, leaving the central walking lanes clear.
  if (winter) {
    const grove = alea("evergreens", plan.sector);
    const planted: { x: number; z: number }[] = [];
    for (const box of buildings) {
      const first = grove() < 0.5 ? 1 : -1;
      let complete = false;
      for (const [offset, along] of [
        [box.halfWidth + 1.15, box.halfDepth - 0.18],
        [box.halfWidth + 1.15, 0.18 - box.halfDepth],
        [Math.min(box.halfWidth, 2.1), box.halfDepth + 1.25],
      ] as const) {
        for (const side of [first, -first]) {
          const lateral = side * offset;
          const depth = Math.sign(along);
          const x = box.x + box.dz * lateral + box.dx * along;
          const z = box.z - box.dx * lateral + box.dz * along;
          const tile = freeGround(x, z, 0.5);
          if (
            !tile ||
            insideBuilding(x, z, 0.93) ||
            planted.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 18)
          )
            continue;
          const y = worldGroundHeight(tile),
            yaw = grove() * Math.PI * 2;
          add("tree.snow.pine", x, y, z, 0.52 + grove() * 0.25, yaw);
          planted.push({ x, z });
          occupied.push({ x, z });
          const px = x - box.dx * depth * 0.85,
            pz = z - box.dz * depth * 0.85;
          const soil = freeGround(px, pz, 0.27);
          if (
            soil &&
            doors.every((d) => Math.hypot(d.point.x - px, d.point.z - pz) > 2.7)
          ) {
            add(
              grove() < 0.45 ? "woodland.flower-bush" : "camp.bush-snow",
              px,
              worldGroundHeight(soil),
              pz,
              0.57,
              yaw,
            );
            occupied.push({ x: px, z: pz });
          }
          complete = true;
          break;
        }
        if (complete) break;
      }
      if (planted.length >= 18) break;
    }
  }
  // A pair of shopfronts and a well give each district a destination. Keep
  // their entire floor on one dry terrace and away from every door and lane.
  if (!winter) {
    const planting = alea("verges", plan.sector);
    let stalls = 0,
      well = false;
    for (const { point, yaw, definition } of doors) {
      if (!definition) continue;
      const along = Math.sin(yaw),
        across = Math.cos(yaw);
      const project = (offset: number, depth: number) => ({
        x: point.x + across * offset + along * depth,
        z: point.z - along * offset + across * depth,
      });
      const first = planting() < 0.5 ? 1 : -1;
      const trade = ["/ramenshop", "/itemshop", "/blackmarket"].includes(
        definition.route,
      );
      if (trade || ["/hospital", "/townhall", "/bank"].includes(definition.route)) {
        const stall = (side: number, offset: number, depth: number) => {
          const { x, z } = project(side * offset, depth);
          const tile = freeGround(x, z, 0.81);
          if (!tile) return false;
          const sand = borderPlants(tile) === regional.dessert;
          if (sand ? well : !trade || stalls >= 2) return false;
          const y = worldGroundHeight(tile),
            extent = sand ? 0.63 : 1.04;
          const supported = [-extent, extent].every((dx) =>
            [-0.61, 0.61].every((dz) => {
              const p = project(side * offset + dx, depth + dz);
              const ground = freeGround(p.x, p.z, 0.12);
              return ground && worldGroundHeight(ground) === y;
            }),
          );
          if (!supported) return false;
          add(
            sand ? "oasis.well" : "woodland.market",
            x,
            y,
            z,
            sand ? 0.76 : 0.64,
            yaw,
          );
          occupied.push({ x, z });
          if (sand) well = true;
          else stalls++;
          return true;
        };
        for (const side of [first, -first]) {
          if (
            stall(side, 3.35, 1.14) ||
            stall(side, 4.12, 1.68) ||
            stall(side, 3.81, 2.14)
          )
            break;
        }
      }
      // Plant a low, irregular bed beside one stair. The outer tufts share the
      // existing grass batches and leave the centre of each landing walkable.
      for (const side of [first, -first]) {
        const spread = 2.33 + planting() * 0.74;
        const { x, z } = project(side * spread, 0.45);
        const tile = freeGround(x, z, 0.38);
        if (!tile) continue;
        const set = borderPlants(tile),
          sand = set === regional.dessert;
        const blossom = sand ? "camp.bush-desert" : "woodland.flower-bush";
        const y = worldGroundHeight(tile);
        add(blossom, x, y, z, 0.73 + planting() * 0.18, yaw + planting() * Math.PI);
        for (let i = 0; i < 6; i++) {
          const a = i * 1.17 - 0.16;
          const p = project(
            side * spread + Math.cos(a) * (0.67 + planting() * 0.23),
            0.58 + Math.sin(a) * 0.5,
          );
          const soil = freeGround(p.x, p.z, 0.11);
          if (!soil || worldGroundHeight(soil) !== y) continue;
          const accent = sand ? "rock.sand" : "ground-detail.flowers";
          add(
            i === 0 ? accent : set.cover,
            p.x,
            y,
            p.z,
            0.44 + planting() * 0.26,
            a + yaw,
          );
        }
        occupied.push({ x, z });
        break;
      }
    }
  }
  const cargo: StreetCargo[] = [];
  const placeCargo = (kind: StreetCargo["kind"], x: number, z: number, yaw: number) => {
    const centre = freeGround(x, z, 0.35);
    if (!centre || cargo.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 12))
      return false;
    const dx = Math.sin(yaw),
      dz = Math.cos(yaw);
    const y = worldGroundHeight(centre),
      w = cargoHalfWidth[kind];
    for (const a of [-w, -w / 2, 0, w / 2, w]) {
      for (const b of [-cargoHalfDepth, 0, cargoHalfDepth]) {
        const px = x + dz * a + dx * b,
          pz = z - dx * a + dz * b;
        const t = freeGround(px, pz, 0.14);
        if (
          !t ||
          insideBuilding(px, pz, STRUCTURE_CLEARANCE + 0.04) ||
          worldGroundHeight(t) !== y ||
          doors.some((d) => {
            const sx = px - d.point.x,
              sz = pz - d.point.z;
            if (Math.abs(sx) > 5 || Math.abs(sz) > 5) return false;
            const forward = sx * Math.sin(d.yaw) + sz * Math.cos(d.yaw);
            return (
              forward >= 0 &&
              forward <= 4.2 &&
              Math.abs(sx * Math.cos(d.yaw) - sz * Math.sin(d.yaw)) < 0.64
            );
          })
        )
          return false;
      }
    }
    const plants = borderPlants(centre);
    cargo.push({
      x,
      y,
      z,
      yaw,
      kind,
      cloth: winter ? "snow" : plants === regional.dessert ? "sand" : "leaf",
    });
    occupied.push({ x, z });
    return true;
  };
  // Give deliveries and log stacks one clear, level footprint near their
  // destination. Leave a strip down both sides of the doorstep for arrivals.
  const deliveries = alea("deliveries", plan.sector);
  for (const { point, yaw, definition } of doors) {
    if (!definition || cargo.length >= 7) continue;
    const route = definition.route;
    const kind = ["/itemshop", "/blackmarket", "/auctionhouse", "/souvenirs"].includes(
      route,
    )
      ? "cart"
      : ["/home", "/ramenshop", "/pets"].includes(route)
        ? "firewood"
        : ["/bank", "/hospital", "/missionhall", "/academy", "/science"].includes(route)
          ? "supplies"
          : null;
    if (!kind) continue;
    const dx = Math.sin(yaw),
      dz = Math.cos(yaw);
    const sign = deliveries() < 0.5 ? 1 : -1;
    let placed = false;
    for (const [a, b] of [
      [2.74, 0.81],
      [2.43, 1.9],
      [3.32, 1.33],
      [2.55, 2.77],
      [3.34, 2.38],
      [1.71, 2.92],
      [3.05, 3.54],
    ] as const) {
      for (const side of [sign, -sign]) {
        if (
          !placeCargo(
            kind,
            point.x + side * a * dz + b * dx,
            point.z - side * a * dx + b * dz,
            yaw,
          )
        )
          continue;
        placed = true;
        break;
      }
      if (placed) break;
    }
  }
  // Where shop steps are too narrow, put the load at a side entrance.
  for (const kind of ["cart", "firewood", "supplies"] as const) {
    if (cargo.some((item) => item.kind === kind)) continue;
    search: for (const box of buildings) {
      for (const depth of [0.72, 0.17, -0.55]) {
        for (const side of [-1, 1]) {
          const lateral = (box.halfWidth + 1.0) * side;
          const along = box.halfDepth * depth;
          if (
            placeCargo(
              kind,
              box.x + box.dz * lateral + box.dx * along,
              box.z - box.dx * lateral + box.dz * along,
              Math.atan2(box.dx, box.dz) + (side * Math.PI) / 2,
            )
          )
            break search;
        }
      }
    }
  }
  let yards = 0;
  for (const box of buildings) {
    if (yards >= 10) break;
    const side = street() < 0.5 ? -1 : 1;
    const fence = street() < 0.48;
    const reach = fence ? 0.68 : 0.39;
    for (const direction of [side, -side]) {
      const lateral = direction * (box.halfWidth + (fence ? 0.69 : 0.96));
      const along = box.halfDepth - 0.8 - street() * 0.9;
      const x = box.x + box.dz * lateral + box.dx * along,
        z = box.z - box.dx * lateral + box.dz * along;
      const tile = freeGround(x, z, 0.28);
      if (!tile) continue;
      const y = worldGroundHeight(tile);
      const supported = [-reach, reach].every((d) => {
        const foot = freeGround(x + box.dx * d, z + box.dz * d, 0.17);
        return foot && worldGroundHeight(foot) === y;
      });
      if (!supported) continue;
      const angle = Math.atan2(box.dx, box.dz);
      if (fence) {
        add("woodland.fence", x, y, z, 0.69, angle + Math.PI / 2);
        occupied.push({ x, z });
      } else if (
        cargo.length >= 9 ||
        !placeCargo(winter ? "firewood" : "supplies", x, z, angle + Math.PI / 2)
      )
        continue;
      yards++;
      const set = borderPlants(tile);
      for (const sign of [-1, 1]) {
        const end = sign * (reach + 0.32);
        const px = x + box.dx * end + box.dz * direction * 0.19,
          pz = z + box.dz * end - box.dx * direction * 0.19;
        const foot = freeGround(px, pz, 0.15);
        if (!foot) continue;
        add(
          sign < 0
            ? set.cover
            : set === regional.dessert
              ? set.stone
              : winter
                ? "woodland.flower-bush"
                : "ground-detail.flowers",
          px,
          worldGroundHeight(foot),
          pz,
          (winter ? 0.39 : 0.52) + street() * 0.22,
          street() * Math.PI * 2,
        );
        occupied.push({ x: px, z: pz });
      }
      break;
    }
  }

  // Give each shore-facing building a share of the prop budget, even in
  // villages with a long coastline or large areas of reclaimed ground.
  const shores = new Map<StructureSite, number>();
  const shore = alea("waterfront", plan.sector);
  type Bank = {
    tile: TerrainHex;
    origin: { x: number; z: number };
    owner: StructureSite;
    wet: typeof edgeNormals;
  };
  const banks: Bank[] = [];
  const points = new Map<StructureSite, Bank>();
  for (const tile of grid) {
    if ((tile.zone !== "village" && !tile.hasStructure) || !dry(tile)) continue;
    const origin = worldGroundPoint(tile, tile.width);
    let owner: StructureSite | undefined,
      nearest = 8;
    for (const door of doors) {
      const dist = Math.hypot(door.point.x - origin.x, door.point.z - origin.z);
      if (dist < nearest && door.definition) {
        nearest = dist;
        owner = door;
      }
    }
    if (!owner) continue;
    const wet = edgeNormals.filter(({ direction }) => {
      const next = grid.neighborOf(tile, direction, { allowOutside: false });
      return next && !dry(next);
    });
    if (!wet.length) continue;
    const bank = { tile, origin, owner, wet };
    banks.push(bank);
    // Reserve the second planting for the most exposed point beside this building.
    if (wet.length >= 3 && (points.get(owner)?.wet.length ?? 0) < wet.length)
      points.set(owner, bank);
  }
  let bankCount = 0,
    lanterns = 0;
  for (const bank of banks) {
    if (bankCount >= 28) break;
    const owner = bank.owner;
    const placed = shores.get(owner) ?? 0;
    if (placed >= 2) continue;
    const chosen = placed ? (points.get(owner) ?? bank) : bank;
    if (chosen === points.get(owner)) points.delete(owner);
    const { tile, origin, wet } = chosen;
    const offset = Math.floor(shore() * 6);
    for (let i = 0; i < 6; i++) {
      const edge = edgeNormals[(offset + i) % 6];
      if (!edge || !wet.includes(edge)) continue;
      const { x: dx, z: dz } = edge;
      const angle = Math.atan2(dx, dz);
      const x = origin.x + dx * 1.21,
        z = origin.z + dz * 1.21;
      if (!freeGround(x, z, 0.27)) continue;
      const set = borderPlants(tile);
      const y = worldGroundHeight(tile),
        yaw = shore() * Math.PI * 2;
      const rail =
        !placed &&
        wet.length < 3 &&
        [-0.62, 0.62].every((n) => freeGround(x + dz * n, z - dx * n, 0.14));
      if (rail) {
        add("woodland.fence", x, y, z, 0.65, angle);
        // Keep a low verge under the rail, slightly inland so the stones
        // meet the snow even when a quay turns a sharp corner.
        const sx = x - dz * 0.32 - dx * 0.28,
          sz = z + dx * 0.32 - dz * 0.28;
        if (freeGround(sx, sz, 0.36))
          add(set.stone, sx, y, sz, 0.46 + 0.05 * Math.sin(yaw), yaw);
      } else add(set.stone, x, y, z, wet.length >= 3 ? 0.59 : 0.71, yaw);
      const px = x + dz * 0.42 - dx * 0.34,
        pz = z - dx * 0.42 - dz * 0.34;
      if (freeGround(px, pz, 0.24)) {
        const flowers = winter && shore() < 0.71;
        add(
          flowers ? "woodland.flower-bush" : set.bush,
          px,
          y,
          pz,
          ((flowers ? 0.68 : 0.46) + shore() * 0.22) * (wet.length >= 3 ? 0.7 : 1),
          yaw,
        );
        occupied.push({ x: px, z: pz });
      } else if (winter && !rail) {
        // Grow the small berry stems just inland of the edging stones
        // where the full verge would reach a road or a doorway.
        const ex = x - dx * 0.116 + dz * 0.11,
          ez = z - dz * 0.116 - dx * 0.11;
        if (freeGround(ex, ez, 0.19))
          add("woodland.flower-bush", ex, y, ez, 0.58 + 0.1 * Math.cos(yaw), yaw);
      }
      // Mark the exposed ends of snowy banks with a small paper light.
      // Keep the plinth above the bevel and clear of the street and stones.
      if (winter && wet.length >= 4 && cargo.length && lanterns < 6) {
        const lx = x - dz * 0.58 + dx * 0.111,
          lz = z + dx * 0.58 + dz * 0.111;
        if (freeGround(lx, lz, 0.26) === tile) {
          cargo.push({ kind: "lantern", x: lx, y, z: lz, yaw: angle, cloth: "snow" });
          occupied.push({ x: lx, z: lz });
          lanterns++;
        }
      }
      const rx = x - dz * 0.44 - dx * 0.17,
        rz = z + dx * 0.44 - dz * 0.17;
      if (freeGround(rx, rz, 0.12)) {
        // Keep the reeds on the bank, clustered beside stones and below the
        // rail line. The same seed varies the density without moving any trunk.
        const reeds = winter && !rail;
        add(
          reeds ? "world.reeds" : set.cover,
          rx,
          y,
          rz,
          reeds ? 0.58 + 0.13 * Math.sin(yaw) : 0.64,
          yaw + 1.23,
        );
        if (reeds) {
          const tx = rx - dz * 0.19 + dx * 0.16,
            tz = rz + dx * 0.19 + dz * 0.16;
          if (freeGround(tx, tz, 0.1)) {
            add("ground-detail.dry-grass", tx, y, tz, 0.62, yaw);
            add("world.reeds", tx, y, tz, 0.336, yaw + 0.48);
          }
        }
      }
      occupied.push({ x, z });
      shores.set(owner, placed + 1);
      bankCount++;
      break;
    }
  }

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
          !dry(tile) ||
          clear.has(getSectorTileKey(tile.col, tile.row)) ||
          plan.walls.has(getSectorTileKey(tile.col, tile.row)) ||
          onPath(x, z, 0.42) ||
          insideBuilding(x, z, 0.12) ||
          !awayFromProps(x, z, 0.69) ||
          doors.some((d) => Math.hypot(d.point.x - x, d.point.z - z) < 2.05)
        )
          continue;
        const set = borderPlants(tile);
        const bush = i === 0 || (i < 3 && garden() < 0.42);
        const name = bush
          ? winter && i === 0 && side > 0
            ? "woodland.flower-bush"
            : set.bush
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
  // Keep the taller leaves at the back of each verge. Use a separate
  // seed so that the groups cannot affect service, cargo or trunk placement.
  if (!winter) {
    const verge = alea("beds", plan.sector);
    const bed = (x: number, z: number, yaw: number) => {
      const centre = freeGround(x, z, 0.44);
      if (!centre || !awayFromProps(x, z, 1.05) || insideBuilding(x, z, 0.68))
        return false;
      const set = borderPlants(centre);
      if (set === regional.ice) return false;
      const dry = set === regional.dessert;
      const dx = Math.cos(yaw),
        dz = -Math.sin(yaw);
      const bush = dry || verge() < 0.44;
      add(
        bush ? set.bush : "ground-detail.flowers",
        x,
        worldGroundHeight(centre),
        z,
        bush ? 0.61 : 0.75,
        yaw,
      );
      for (const sign of [-1, 1]) {
        for (let i = 1; i <= 3; i++) {
          const along = sign * (i * 0.27 + verge() * 0.14),
            cross = verge() * 0.52 - 0.26;
          const px = x + dx * along - dz * cross,
            pz = z + dz * along + dx * cross;
          const soil = freeGround(px, pz, 0.16);
          if (!soil || borderPlants(soil) !== set || !awayFromProps(px, pz, 0.89))
            continue;
          const accent = i === 2 && verge() < 0.62;
          const sprig = accent
            ? dry
              ? "ground-detail.dry-grass"
              : "ground-detail.flowers"
            : set.cover;
          add(
            sprig,
            px,
            worldGroundHeight(soil),
            pz,
            0.41 + verge() * 0.26,
            verge() * Math.PI * 2,
          );
        }
      }
      occupied.push({ x, z });
      return true;
    };
    for (const { x, z, yaw } of cargo) {
      const start = verge() * Math.PI;
      for (let i = 0; i < 5; i++) {
        const a = yaw + start + i * 2.39;
        if (bed(x + Math.cos(a) * 1.27, z + Math.sin(a) * 1.27, -a + Math.PI / 2))
          break;
      }
    }
    let count = 0;
    for (const { a, b } of plan.roads.segments) {
      if (a.bridge || b.bridge || verge() > 0.48) continue;
      const first = worldGroundPoint(a, width),
        last = worldGroundPoint(b, width);
      const yaw = Math.atan2(first.z - last.z, last.x - first.x);
      const side = verge() < 0.5 ? 1 : -1;
      const x = (first.x + last.x) * 0.5 + Math.sin(yaw) * side * 1.35;
      const z = (first.z + last.z) * 0.5 + Math.cos(yaw) * side * 1.35;
      if (bed(x, z, yaw) && ++count === 12) break;
    }
  }
  // A clump can sit just beyond its parent tree or fence. Check its
  // own root against the paving and the standing area under each eave.
  for (const [id, group] of groups) {
    if (
      group.locationId ||
      !/^(ground-detail\.|camp\.bush-|woodland\.flower-bush-|world\.reeds-)/.test(id)
    )
      continue;
    group.matrices = group.matrices.filter(
      ({ elements: m }) =>
        !onPath(m[12], m[14], 0.13) &&
        !insideBuilding(m[12], m[14], STRUCTURE_CLEARANCE + 0.03),
    );
    if (!group.matrices.length) groups.delete(id);
  }
  return cargo;
};
