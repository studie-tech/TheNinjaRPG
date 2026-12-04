import type { TerrainHex } from "@/libs/hexgrid";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";

/** Counter-clockwise flat-top hex edges in the effect quad's local UV space. */
export const EFFECT_HEX_CORNERS = [
  [1, 0.5],
  [0.75, 1],
  [0.25, 1],
  [0, 0.5],
  [0.25, 0],
  [0.75, 0],
] as const;

/** Match terrain edge ownership to a physical ground quad, preserving the field's perimeter feathering. */
export const worldEffectHex = (
  tile: TerrainHex,
  outerEdges: boolean[] = [true, true, true, true, true, true],
) => {
  const points = tile.corners.map((point) => worldGroundPoint(point, tile.width)),
    minX = Math.min(...points.map((p) => p.x)),
    maxX = Math.max(...points.map((p) => p.x)),
    minZ = Math.min(...points.map((p) => p.z)),
    maxZ = Math.max(...points.map((p) => p.z)),
    width = maxX - minX,
    depth = maxZ - minZ,
    uv = points.map((p) => [(p.x - minX) / width, 1 - (p.z - minZ) / depth] as const);
  let edges = 0;
  const same = (a: readonly number[], b: readonly number[]) =>
    Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0)) < 1e-5;
  uv.forEach((a, i) => {
    if (!outerEdges[i]) return;
    const b = uv[(i + 1) % uv.length];
    const index = EFFECT_HEX_CORNERS.findIndex((p, j) => {
      const q = EFFECT_HEX_CORNERS[(j + 1) % 6];
      return b && q && ((same(a, p) && same(b, q)) || (same(a, q) && same(b, p)));
    });
    if (index < 0) throw new Error("Effect ground shape is not a physical hex");
    edges |= 1 << index;
  });
  return {
    x: (minX + maxX) / 2,
    y: worldGroundHeight(tile),
    z: (minZ + maxZ) / 2,
    width,
    depth,
    edges,
  };
};
