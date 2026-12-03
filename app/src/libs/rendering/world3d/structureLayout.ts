import type { Grid } from "honeycomb-grid";
import { Matrix4, Quaternion, Vector3 } from "three";
import type { VillageStructure } from "@/drizzle/schema";
import type { TerrainHex } from "@/libs/hexgrid";
import published from "@/libs/rendering/world3d/structures.json";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { resolveWorldStructure } from "@/libs/rendering/worldStructures";
import { transformImageUrl } from "@/utils/image";

const byArtwork = new Map(
  Object.values(published.structures).map((entry) => [
    `${entry.route}:${transformImageUrl(entry.sourceImage)}`,
    entry,
  ]),
);

/** Preserve shared service campuses while excluding hidden and off-map structures. */
export const worldStructureLayout = (
  structures: readonly Structure[],
  grid: Grid<TerrainHex>,
) => {
  const sites: StructureSite[] = [];
  const campuses = new Map<string, StructureSite>();
  for (const structure of structures) {
    if (structure.hasPage === 0) continue;
    const tile = grid.getHex({ col: structure.longitude, row: structure.latitude });
    if (!tile) continue;
    const art = resolveWorldStructure(
      structure.image,
      structure.route,
      structure.worldArt,
    );
    const key = `${structure.longitude},${structure.latitude}`;
    const campus = art ? campuses.get(key) : undefined;
    if (campus) {
      campus.structureIds.push(structure.id);
      continue;
    }
    const site = {
      point: { ...worldGroundPoint(tile, tile.width), y: worldGroundHeight(tile) },
      structureIds: [structure.id],
      definition: byArtwork.get(
        `${structure.route}:${transformImageUrl(structure.image).split(/[?#]/)[0]}`,
      ),
    };
    sites.push(site);
    if (art) campuses.set(key, site);
  }
  return sites;
};

/** Map the model's ground-level approach anchor to its service tile, facing world south. */
export const worldStructureMatrix = (point: Point, entrance: Point) =>
  new Matrix4().compose(
    new Vector3(point.x + entrance.x, point.y - entrance.y, point.z + entrance.z),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI),
    new Vector3(1, 1, 1),
  );

type Point = { x: number; y: number; z: number };
type Structure = Pick<
  VillageStructure,
  "id" | "longitude" | "latitude" | "route" | "image" | "worldArt" | "hasPage"
>;
type StructureSite = {
  point: Point;
  structureIds: string[];
  definition:
    | (typeof published.structures)[keyof typeof published.structures]
    | undefined;
};
