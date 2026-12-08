import type { Grid } from "honeycomb-grid";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import type { TerrainHex } from "@/libs/hexgrid";
import { type LinearColor, linearRenderColor } from "@/libs/rendering/color";
import { LAND_STEP, SEABED_STEP } from "@/libs/rendering/terrainElevation";
import { resolveWorldTerrain } from "@/libs/rendering/worldArt";

/** Metres from a hex centre to its corner; a cell leaves room for human-scale structures. */
export const WORLD_HEX_RADIUS = 2;

/** Recover equilateral ground coordinates: east is +X, north is -Z and height is +Y. */
export const worldGroundPoint = (
  point: { x: number; y: number },
  hexWidth: number,
) => ({
  x: (point.x * 2 * WORLD_HEX_RADIUS) / hexWidth,
  z: (-point.y * Math.sqrt(3) * WORLD_HEX_RADIUS) / (hexWidth * HEX_ASPECT_RATIO),
});

/** Terrain and actors share this physical height, including the recessed water surface. */
export const worldGroundHeight = (tile: TerrainHex) =>
  tile.spec?.isWater
    ? -0.18
    : Math.max(0, tile.terrace ?? 0) * LAND_STEP * Math.sqrt(3);

/** Solid terrain elevation keeps bridge supports on the same seabed as the visible water pass. */
export const worldTerrainHeight = (tile: TerrainHex) =>
  tile.spec?.isWater
    ? worldGroundHeight(tile) -
      Math.max(1, -(tile.terrace ?? -1)) * SEABED_STEP * Math.sqrt(3)
    : worldGroundHeight(tile);

/**
 * One colour mesh per solid/water pass, with only exposed cliff faces. Triangle ownership
 * preserves exact elevated-hex picking without per-tile objects or a second hit-test plane.
 */
export const buildWorldTerrain = (grid: Grid<TerrainHex>) => {
  const tiles = grid.toArray();
  const first = tiles[0];
  const solid = buffer(),
    water = buffer();
  if (!first) return { solid: finish(solid), water: finish(water), tiles };
  const width = first.width;
  const heights = tiles.map(worldTerrainHeight);
  const edges = new Map<string, number[]>();
  const edgeKey = (a: Point, b: Point) => {
    const key = (p: Point) => `${Math.round(p.x * 1e5)},${Math.round(p.z * 1e5)}`;
    return [key(a), key(b)].sort().join("/");
  };
  const polygons = tiles.map((tile, index) => {
    const points = tile.corners.map((point) => worldGroundPoint(point, width));
    // Clockwise ground-plane triangles have upward normals in Three's Y-up world.
    const area = points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      if (!q) return sum;
      return sum + p.x * q.z - q.x * p.z;
    }, 0);
    if (area > 0) points.reverse();
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      const key = edgeKey(a, b);
      const owners = edges.get(key) ?? [];
      owners.push(index);
      edges.set(key, owners);
    }
    return points;
  });
  for (const [index, tile] of tiles.entries()) {
    const spec = tile.spec;
    if (!spec) throw new Error("3D terrain requires resolved tile materials");
    const points = polygons[index],
      top = heights[index];
    if (!points || top === undefined)
      throw new Error("3D terrain cell geometry is missing");
    const center = worldGroundPoint(tile, width);
    const material = resolveWorldTerrain(spec);
    const colour = linearRenderColor(
      spec.isWater
        ? "#687d78"
        : material.colors[tile.level < 0.45 ? 0 : tile.level < 0.8 ? 1 : 2],
    );
    const side = linearRenderColor(spec.isWater ? "#566d67" : "#77745e");
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      triangle(
        solid,
        { ...center, y: top },
        { ...a, y: top },
        { ...b, y: top },
        colour,
        index,
      );
      const neighbour = edges.get(edgeKey(a, b))?.find((owner) => owner !== index);
      const bottom = neighbour === undefined ? -2.2 : (heights[neighbour] ?? -2.2);
      if (top > bottom + 1e-5) {
        triangle(
          solid,
          { ...a, y: top },
          { ...a, y: bottom },
          { ...b, y: top },
          side,
          index,
        );
        triangle(
          solid,
          { ...b, y: top },
          { ...a, y: bottom },
          { ...b, y: bottom },
          side,
          index,
        );
      }
      if (spec.isWater) {
        const tint = linearRenderColor(tile.frozen ? "#b3dae2" : "#5c9b9d");
        const y = worldGroundHeight(tile);
        triangle(water, { ...center, y }, { ...a, y }, { ...b, y }, tint, index);
      }
    }
  }
  return { solid: finish(solid), water: finish(water), tiles };
};

const buffer = () => ({
  positions: [] as number[],
  colours: [] as number[],
  tileIndices: [] as number[],
});
const triangle = (
  target: ReturnType<typeof buffer>,
  a: Vertex,
  b: Vertex,
  c: Vertex,
  colour: LinearColor,
  tile: number,
) => {
  for (const p of [a, b, c]) {
    target.positions.push(p.x, p.y, p.z);
    target.colours.push(colour.r, colour.g, colour.b);
  }
  target.tileIndices.push(tile);
};
const finish = (source: ReturnType<typeof buffer>) => ({
  positions: new Float32Array(source.positions),
  colours: new Float32Array(source.colours),
  tileIndices: new Uint32Array(source.tileIndices),
});

type Point = { x: number; z: number };
type Vertex = Point & { y: number };
export type WorldTerrainData = ReturnType<typeof buildWorldTerrain>;
