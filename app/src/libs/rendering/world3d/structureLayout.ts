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
  const centers = new Map<StructureSite, { x: number; z: number }>();
  const cx = buildings.reduce((sum, b) => sum + b.point.x, 0) / buildings.length;
  const cz = buildings.reduce((sum, b) => sum + b.point.z, 0) / buildings.length;
  for (const site of buildings) {
    const { point: p, definition } = site;
    if (!definition) continue;
    const near = cells.filter(
      (c) => Math.abs(c.x - p.x) < 11 && Math.abs(c.z - p.z) < 11,
    );
    const entrance = definition.entrance;
    let best = Infinity;
    for (let i = 0; i < 24; i++) {
      const yaw = (i * Math.PI) / 12,
        dx = Math.sin(yaw),
        dz = Math.cos(yaw);
      const x = p.x - dx * entrance.z - dz * entrance.x,
        z = p.z - dz * entrance.z + dx * entrance.x;
      let cost = -((cx - p.x) * dx + (cz - p.z) * dz) * 0.07 - dz;
      let frontage = 0;
      for (const c of near) {
        const side = (c.x - x) * dz - (c.z - z) * dx,
          depth = (c.x - x) * dx + (c.z - z) * dz;
        if (Math.abs(side) < 4.4 && Math.abs(depth) < 3.6) {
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
        const center = centers.get(other);
        if (center)
          cost += Math.max(0, 10 - Math.hypot(center.x - x, center.z - z)) * 30;
      }
      if (cost < best) {
        site.yaw = yaw;
        best = cost;
        centers.set(site, { x, z });
      }
    }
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
  /** Numerical linear-colour lookup shared by all surfaces in a regional model. */
  palette?: ModelTextureReference;
  /** Fitted geometry, such as roof snow, shares the base model's coordinate system. */
  overlays?: readonly ModelMediaReference[];
};
