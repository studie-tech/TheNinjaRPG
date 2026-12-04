import type { TerrainHex } from "@/libs/hexgrid";

/** Adjacent tiles of one material share their interior edge; only the field perimeter fades. */
export const groundDecalBoundaries = (
  tiles: { id: string; material: string; tile: TerrainHex }[],
) => {
  const edges = new Map<string, Set<string>>();
  const keys = tiles.map(({ id, material, tile }) => ({
    id,
    keys: tile.corners.map((a, i) => {
      const b = tile.corners[(i + 1) % 6];
      if (!b) throw new Error("Hex edge is missing");
      const key = `${material}:${[a, b]
        .map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`)
        .sort()
        .join(":")}`;
      const owners = edges.get(key) ?? new Set<string>();
      owners.add(`${tile.col},${tile.row}`);
      edges.set(key, owners);
      return key;
    }),
  }));
  return new Map(
    keys.map(({ id, keys }) => [id, keys.map((key) => edges.get(key)?.size === 1)]),
  );
};
