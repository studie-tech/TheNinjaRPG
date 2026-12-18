import type { Grid } from "honeycomb-grid";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import type { TerrainHex } from "@/libs/hexgrid";
import { type LinearColor, linearRenderColor } from "@/libs/rendering/color";
import { LAND_STEP, SEABED_STEP } from "@/libs/rendering/terrainElevation";
import { resolveWorldTerrain } from "@/libs/rendering/worldArt";
import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

/** Metres from a hex centre to its corner; a cell leaves room for human-scale structures. */
export { WORLD_HEX_RADIUS };

/** Recover equilateral ground coordinates: east is +X, north is -Z and height is +Y. */
export const worldGroundPoint = (
  point: { x: number; y: number },
  hexWidth: number,
) => ({
  x: (point.x * 2 * WORLD_HEX_RADIUS) / hexWidth,
  z: (-point.y * Math.sqrt(3) * WORLD_HEX_RADIUS) / (hexWidth * HEX_ASPECT_RATIO),
});

/** Map a physical ground contact back into the authored sector grid. */
export const sectorGroundPoint = (point: { x: number; z: number }, width: number) => ({
  x: (point.x * width) / (2 * WORLD_HEX_RADIUS),
  y: (-point.z * width * HEX_ASPECT_RATIO) / (Math.sqrt(3) * WORLD_HEX_RADIUS),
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
    water = buffer(),
    shore: number[] = [];
  const finishWater = () => ({ ...finish(water), shore: new Uint8Array(shore) });
  if (!first) return { solid: finish(solid), water: finishWater(), tiles };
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
  // Only actual land/water joins create a shore; unloaded map edges remain open water.
  const shoreline: [Point, Point][] = [];
  if (tiles.some((tile) => !tile.spec?.isWater))
    for (const [index, points] of polygons.entries()) {
      if (!tiles[index]?.spec?.isWater) continue;
      for (const [i, a] of points.entries()) {
        const b = points[(i + 1) % points.length];
        if (!b) continue;
        if (
          edges
            .get(edgeKey(a, b))
            ?.some((owner) => owner !== index && !tiles[owner]?.spec?.isWater)
        )
          shoreline.push([a, b]);
      }
    }
  const distanceToShore = shoreDistance(shoreline);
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
    const shoreSamples =
      spec.isWater && !tile.frozen && shoreline.length > 0
        ? points.map((point) => Math.round(distanceToShore(point) * 255))
        : undefined;
    const nearShore = shoreSamples?.some((sample) => sample < 255);
    const centreSample = nearShore ? Math.round(distanceToShore(center) * 255) : 255;
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      // Flat hexes need four triangles. Only the shoreline gradient needs
      // samples at the cell centre and at the midpoints of the six edges.
      const root = i < points.length - 2 ? points[points.length - 1] : undefined;
      if (root)
        triangle(
          solid,
          { ...root, y: top },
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
        if (nearShore) {
          // Midpoints preserve open channels where separate banks meet the ends of an edge.
          const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y };
          triangle(water, { ...center, y }, { ...a, y }, middle, tint, index);
          triangle(water, { ...center, y }, middle, { ...b, y }, tint, index);
          const middleSample = Math.round(distanceToShore(middle) * 255);
          shore.push(
            centreSample,
            shoreSamples?.[i] ?? 255,
            middleSample,
            centreSample,
            middleSample,
            shoreSamples?.[(i + 1) % points.length] ?? 255,
          );
        } else if (root) {
          triangle(water, { ...root, y }, { ...a, y }, { ...b, y }, tint, index);
          shore.push(255, 255, 255);
        }
      }
    }
  }
  return { solid: finish(solid), water: finishWater(), tiles };
};

/** Index only the short coastal band, so inland oceans do not scan the sector's entire coastline. */
const shoreDistance = (segments: readonly (readonly [Point, Point])[]) => {
  const reach = 1.25,
    cell = WORLD_HEX_RADIUS * 2,
    buckets = new Map<string, (readonly [Point, Point])[]>();
  for (const segment of segments) {
    const [a, b] = segment;
    for (
      let x = Math.floor((Math.min(a.x, b.x) - reach) / cell);
      x <= Math.floor((Math.max(a.x, b.x) + reach) / cell);
      x++
    )
      for (
        let z = Math.floor((Math.min(a.z, b.z) - reach) / cell);
        z <= Math.floor((Math.max(a.z, b.z) + reach) / cell);
        z++
      ) {
        const key = `${x},${z}`;
        const bucket = buckets.get(key) ?? [];
        bucket.push(segment);
        buckets.set(key, bucket);
      }
  }
  return (point: Point) => {
    let nearest = reach * reach;
    for (const [a, b] of buckets.get(
      `${Math.floor(point.x / cell)},${Math.floor(point.z / cell)}`,
    ) ?? []) {
      const dx = b.x - a.x,
        dz = b.z - a.z,
        t = Math.max(
          0,
          Math.min(
            1,
            ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz),
          ),
        );
      nearest = Math.min(
        nearest,
        (point.x - a.x - t * dx) ** 2 + (point.z - a.z - t * dz) ** 2,
      );
    }
    return Math.sqrt(nearest) / reach;
  };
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
