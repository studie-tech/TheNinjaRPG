import type { Grid } from "honeycomb-grid";
import { Matrix4 } from "three";
import { WAR_SHRINE_IMAGE_BY_BIOME } from "@/drizzle/constants";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import type { ModelMediaReference } from "@/libs/rendering/world3d/modelMedia";
import type { ModelTextureReference } from "@/libs/rendering/world3d/modelTextures";
import published from "@/libs/rendering/world3d/structures.json";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { resolveWorldStructure } from "@/libs/rendering/worldStructures";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import { transformImageUrl } from "@/utils/image";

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

/** Preserve shared service campuses while excluding hidden and off-map structures. */
export const worldStructureLayout = (
  structures: readonly Structure[],
  grid: Grid<TerrainHex>,
  streets?: { roads: ReadonlySet<string>; walls: ReadonlySet<string> },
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
    const site = {
      yaw: 0,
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
export const insideStructure = (
  box: Footprint,
  x: number,
  z: number,
  padding: number,
) =>
  Math.abs((x - box.x) * box.dz - (z - box.z) * box.dx) < box.halfWidth + padding &&
  Math.abs((x - box.x) * box.dx + (z - box.z) * box.dz) < box.halfDepth + padding;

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
  streets: { roads: ReadonlySet<string>; walls: ReadonlySet<string> },
) => {
  const cells = grid.toArray().map((tile) => {
    const key = getSectorTileKey(tile.col, tile.row);
    return {
      ...worldGroundPoint(tile, tile.width),
      y: worldGroundHeight(tile),
      road: streets.roads.has(key),
      avoid: streets.walls.has(key) || tile.spec?.isWater,
    };
  });
  const buildings = sites
    .filter((site) => site.definition)
    .sort((a, b) => a.point.x - b.point.x || a.point.z - b.point.z);
  if (buildings.length < 2) return;
  const placed: Footprint[] = [];
  const cx = buildings.reduce((sum, b) => sum + b.point.x, 0) / buildings.length;
  const cz = buildings.reduce((sum, b) => sum + b.point.z, 0) / buildings.length;
  for (const site of buildings) {
    const { point: p, definition } = site;
    if (!definition) continue;
    const near = cells.filter(
      (c) => Math.abs(c.x - p.x) < 11 && Math.abs(c.z - p.z) < 11,
    );
    let best = Infinity;
    let chosen: Footprint | undefined;
    for (let i = 0; i < 24; i++) {
      const yaw = (i * Math.PI) / 12;
      const candidate = structureFootprint(p, definition, yaw);
      const { x, z, dx, dz } = candidate;
      let cost = -((cx - p.x) * dx + (cz - p.z) * dz) * 0.07 - dz;
      let frontage = 0;
      for (const c of near) {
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
        cost += Math.max(0, 7 - Math.hypot(other.point.x - x, other.point.z - z)) * 18;
      }
      for (const other of placed)
        cost += Math.max(0, 1.15 - buildingGap(candidate, other)) * 80;
      if (cost < best) {
        site.yaw = yaw;
        best = cost;
        chosen = candidate;
      }
    }
    if (chosen) placed.push(chosen);
  }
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
