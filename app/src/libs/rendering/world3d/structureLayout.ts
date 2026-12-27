import type { Grid } from "honeycomb-grid";
import { Matrix4 } from "three";
import { type CombatBiome, WAR_SHRINE_IMAGE_BY_BIOME } from "@/drizzle/constants";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import { planVillageLandscape } from "@/libs/rendering/villageLandscape";
import type { ModelMediaReference } from "@/libs/rendering/world3d/modelMedia";
import type { ModelTextureReference } from "@/libs/rendering/world3d/modelTextures";
import published from "@/libs/rendering/world3d/structures.json";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { resolveWorldStructure } from "@/libs/rendering/worldStructures";
import {
  resolveStructureTerrainSpec,
  type TerrainSpec,
} from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import {
  getVillageWallDecorationClearanceKeys,
  type VillageWallPlan,
} from "@/libs/sector-map/village-walls";
import { transformImageUrl } from "@/utils/image";

export const STRUCTURE_CLEARANCE = 0.35;

const byArtwork = new Map<string, WorldStructureDefinition>(
  Object.values(published.structures).map((entry) => [
    `${entry.route}:${transformImageUrl(entry.sourceImage)}`,
    entry,
  ]),
);

// Dungeons without a custom location asset use the biome shrine artwork.
// Share only those known models while picking retains the dungeon ID.
const dungeonEntrances = new Set(
  Object.values(WAR_SHRINE_IMAGE_BY_BIOME).map(transformImageUrl),
);

/** Route streets and orient entrances on the unmodified terrain. The resulting
 * layout can cross the worker boundary without carrying grid or scene objects. */
export const planWorldSettlement = (
  grid: Grid<TerrainHex>,
  structures: VillageStructure[],
  map: NormalizedSectorMap,
  villageWallPlan: VillageWallPlan | null,
) => {
  const roads = planVillageLandscape(grid, structures, villageWallPlan);
  const wallsToClear = villageWallPlan
    ? getVillageWallDecorationClearanceKeys(villageWallPlan)
    : new Set<string>();
  const sites = worldStructureLayout(structures, grid, {
    rotations: new Map(map.buildings?.map(({ id, rotation }) => [id, rotation])),
    roads,
    walls: wallsToClear,
    spawns: new Set(
      map.anchors
        .filter((anchor) => anchor.key.startsWith("spawn."))
        .map((anchor) => getSectorTileKey(anchor.x, anchor.y)),
    ),
    gates: new Set(
      villageWallPlan?.edges
        .filter((edge) => edge.kind === "gate")
        .map(({ tile }) => getSectorTileKey(tile.x, tile.y)),
    ),
  });
  return { roads, wallsToClear, sites };
};

/** Preserve shared service campuses while excluding hidden and off-map structures. */
export const worldStructureLayout = (
  structures: readonly Structure[],
  grid: Grid<TerrainHex>,
  streets?: VillageStreets,
) => {
  const sites: StructureSite[] = [];
  const campuses = new Map<string, StructureSite>();
  for (const structure of structures) {
    if (structure.hasPage === 0) continue;
    const tile = grid.getHex({ col: structure.longitude, row: structure.latitude });
    if (!tile) continue;
    const image =
      transformImageUrl(structure.image).split(/[?#]/)[0] ?? structure.image;
    const artRoute =
      structure.route === "/dungeon" && dungeonEntrances.has(image)
        ? "/shrine"
        : structure.route;
    const art = resolveWorldStructure(structure.image, artRoute, structure.worldArt);
    const key = `${structure.longitude},${structure.latitude}`;
    const campus = art ? campuses.get(key) : undefined;
    if (campus) {
      campus.structureIds.push(structure.id);
      continue;
    }
    const rotation = streets?.rotations?.get(structure.id);
    const site = {
      yaw: ((rotation ?? 0) * Math.PI) / 180,
      point: { ...worldGroundPoint(tile, tile.width), y: worldGroundHeight(tile) },
      structureIds: [structure.id],
      definition: byArtwork.get(`${artRoute}:${image}`),
    };
    sites.push(site);
    if (art) campuses.set(key, site);
  }
  if (streets && sites.length > 1) orientVillage(sites, grid, streets);
  return sites;
};

/** Rotate around the step where a player enters, including any off-axis doorway. */
export const worldStructureMatrix = (point: Point, entrance: Point, yaw = 0) =>
  new Matrix4()
    .makeTranslation(point.x, point.y, point.z)
    .multiply(new Matrix4().makeRotationY(yaw))
    .multiply(new Matrix4().makeTranslation(-entrance.x, -entrance.y, -entrance.z));

/** Local bounds include the roof overhang and offset wings. Rotate them about the stairs. */
export const structureFootprint = (
  point: Point,
  definition: WorldStructureDefinition,
  yaw: number,
) => {
  const { footprint, entrance } = definition;
  const dx = Math.sin(yaw),
    dz = Math.cos(yaw);
  const x = footprint.x - entrance.x,
    z = footprint.z - entrance.z;
  return {
    x: point.x + dz * x + dx * z,
    z: point.z - dx * x + dz * z,
    dx,
    dz,
    halfWidth: footprint.width / 2,
    halfDepth: footprint.depth / 2,
  };
};
type Footprint = ReturnType<typeof structureFootprint>;
/** Test a ground point in the rotated footprint's local axes with a clearance margin. */
export const insideStructure = (
  box: Footprint,
  x: number,
  z: number,
  padding: number,
) =>
  Math.abs((x - box.x) * box.dz - (z - box.z) * box.dx) < box.halfWidth + padding &&
  Math.abs((x - box.x) * box.dx + (z - box.z) * box.dz) < box.halfDepth + padding;

/** Extend the level entrance pad under the final, rotated model. Keep navigation
 * and combat data independent of the building's visual overhang. */
export const fitStructureFoundations = (
  grid: Grid<TerrainHex>,
  sites: readonly StructureSite[],
  baseBiome: CombatBiome,
  registry: Map<string, TerrainSpec>,
) => {
  const footprints = sites.flatMap(({ point, definition, yaw }) =>
    definition ? [structureFootprint(point, definition, yaw)] : [],
  );
  if (!footprints.length) return;
  for (const tile of grid) {
    if (tile.hasStructure) continue;
    const { x, z } = worldGroundPoint(tile, tile.width);
    // A tile can support a corner even when its centre lies a full radius outside.
    if (
      !footprints.some((box) =>
        insideStructure(box, x, z, WORLD_HEX_RADIUS + STRUCTURE_CLEARANCE),
      )
    )
      continue;
    tile.hasStructure = true;
    tile.terrace = 0;
    tile.frozen = false;
    const ground = resolveStructureTerrainSpec({
      authoredTerrain: tile.authored?.terrain,
      authoredBattleBiome: tile.authored?.battleBiome,
      baseBiome,
      registry,
    });
    if (ground.key !== tile.spec?.key) tile.level = 0.5;
    tile.spec = ground;
    tile.asset = ground.key;
  }
};

// A separating axis can belong to either of the two rotated rectangles.
const buildingGap = (a: Footprint, b: Footprint) => {
  const along = Math.abs(a.dx * b.dx + a.dz * b.dz),
    across = Math.abs(a.dx * b.dz - a.dz * b.dx);
  const x = b.x - a.x,
    z = b.z - a.z;
  const gap = (u: Footprint, v: Footprint) =>
    Math.max(
      Math.abs(x * u.dz - z * u.dx) -
        u.halfWidth -
        v.halfWidth * along -
        v.halfDepth * across,
      Math.abs(x * u.dx + z * u.dz) -
        u.halfDepth -
        v.halfDepth * along -
        v.halfWidth * across,
    );
  return Math.max(gap(a, b), gap(b, a));
};

/** Score street frontage and dry, level foundations in 15-degree increments. Reserve
 * the corners of neighboring buildings as well as their service entrances. */
const orientVillage = (
  sites: StructureSite[],
  grid: Grid<TerrainHex>,
  streets: VillageStreets,
) => {
  const cells = grid.toArray().map((tile) => {
    const key = getSectorTileKey(tile.col, tile.row);
    return {
      ...worldGroundPoint(tile, tile.width),
      y: worldGroundHeight(tile),
      road: streets.roads.has(key),
      avoid: streets.walls.has(key) || tile.spec?.isWater,
      gate: streets.gates?.has(key),
      spawn: streets.spawns?.has(key),
    };
  });
  // Reserve authored fronts before scoring automatic neighbours, including an explicit 0°.
  const fixed = (site: StructureSite) =>
    streets.rotations?.get(site.structureIds[0] ?? "") !== undefined;
  const buildings = sites
    .filter((site) => site.definition)
    .sort(
      (a, b) =>
        Number(fixed(b)) - Number(fixed(a)) ||
        a.point.x - b.point.x ||
        a.point.z - b.point.z,
    );
  if (buildings.length < 2) return;
  const placed = new Map<StructureSite, { bounds: Footprint; approach: Footprint }>();
  // Reserve one walkable hex in front of the centre of each set of stairs.
  const inradius = (Math.sqrt(3) * WORLD_HEX_RADIUS) / 2;
  const halfDepth = inradius + STRUCTURE_CLEARANCE / 2;
  const cx = buildings.reduce((sum, b) => sum + b.point.x, 0) / buildings.length;
  const cz = buildings.reduce((sum, b) => sum + b.point.z, 0) / buildings.length;
  // A later building can be boxed in by earlier ones. Revisit the block
  // once with both sides of each approach available to the scorer.
  for (let pass = 0; pass < 2; pass++) {
    let blocked = false;
    for (const site of buildings) {
      const { point: p, definition } = site;
      if (!definition) continue;
      const near = cells.filter(
        (c) => Math.abs(c.x - p.x) < 11 && Math.abs(c.z - p.z) < 11,
      );
      let best = Infinity;
      let chosen:
        | { bounds: Footprint; approach: Footprint; obstructed: boolean }
        | undefined;
      const locked = fixed(site);
      for (let i = 0; i < (locked ? 1 : 24); i++) {
        const yaw = locked ? site.yaw : (i * Math.PI) / 12;
        const candidate = structureFootprint(p, definition, yaw);
        const { x, z, dx, dz } = candidate;
        const approach = {
          x: p.x + halfDepth * dx,
          z: p.z + halfDepth * dz,
          dx,
          dz,
          halfDepth,
          halfWidth: 0.22,
        };
        let cost = -((cx - p.x) * dx + (cz - p.z) * dz) * 0.07 - dz;
        let frontage = 0;
        for (const c of near) {
          // A standing offset can reach any side up to the inscribed hex radius.
          if (
            c.spawn &&
            insideStructure(candidate, c.x, c.z, STRUCTURE_CLEARANCE - inradius)
          )
            cost += 120;
          if (c.gate && insideStructure(candidate, c.x, c.z, WORLD_HEX_RADIUS))
            cost += 14;
          if (insideStructure(candidate, c.x, c.z, 0.12)) {
            if (c.avoid || Math.abs(c.y - p.y) > 0.25) cost += 25;
            if (c.road) cost += 5;
          }
          if (c.road) {
            const distance = Math.hypot(c.x - p.x, c.z - p.z);
            if (distance > 1)
              frontage = Math.max(
                frontage,
                (((c.x - p.x) * dx + (c.z - p.z) * dz) / distance) *
                  Math.min(1, 4 / distance),
              );
          }
        }
        cost -= frontage * 5;
        for (const other of buildings) {
          if (other === site) continue;
          cost +=
            Math.max(0, 7 - Math.hypot(other.point.x - x, other.point.z - z)) * 18;
        }
        let obstructed = false;
        for (const [neighbour, other] of placed) {
          if (neighbour === site) continue;
          cost += Math.max(0, 1.15 - buildingGap(candidate, other.bounds)) * 80;
          if (
            buildingGap(candidate, other.approach) < STRUCTURE_CLEARANCE ||
            buildingGap(approach, other.bounds) < STRUCTURE_CLEARANCE
          ) {
            cost += 35;
            obstructed = true;
          }
        }
        if (cost < best) {
          site.yaw = yaw;
          best = cost;
          chosen = { bounds: candidate, approach, obstructed };
        }
      }
      if (chosen) {
        placed.set(site, chosen);
        if (chosen.obstructed) blocked = true;
      }
    }
    if (!blocked) break;
  }
};

type VillageStreets = {
  rotations?: ReadonlyMap<string, number | undefined>;
  roads: ReadonlySet<string>;
  walls: ReadonlySet<string>;
  gates?: ReadonlySet<string>;
  spawns?: ReadonlySet<string>;
};
type Point = { x: number; y: number; z: number };
type Structure = Pick<
  VillageStructure,
  "id" | "longitude" | "latitude" | "route" | "image" | "worldArt" | "hasPage"
>;
export type StructureSite = {
  yaw: number;
  point: Point;
  structureIds: string[];
  definition: WorldStructureDefinition | undefined;
};

type WorldStructureDefinition = {
  route: string;
  sourceImage: string;
  model: ModelMediaReference;
  entrance: Point;
  footprint: { x: number; z: number; width: number; depth: number };
  /** Numerical linear-colour lookup shared by all surfaces in a regional model. */
  palette?: ModelTextureReference;
  /** Fitted geometry, such as roof snow, shares the base model's coordinate system. */
  overlays?: readonly ModelMediaReference[];
};
