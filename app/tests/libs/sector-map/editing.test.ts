import { expect, it } from "bun:test";
import { applyBrush, brushCells, moveAnchor } from "@/libs/sector-map/editing";
import { generateSectorMap } from "@/libs/sector-map/generate";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import { validateNormalizedSectorMap } from "@/libs/sector-map/validation";
import { sectorMap } from "../../setup/sectorMap";

const registry = mergeTerrainSpecs([]);
it("seeds playable sectors and villages with valid travel anchors", () => {
  for (const village of [true, false]) {
    const map = generateSectorMap(301, village);
    expect(validateNormalizedSectorMap(map, registry).errors).toEqual([]);
  }
});
it("clips a wide stroke at the map edge, deduplicates overlap and preserves intentional zones", () => {
  const map = sectorMap(4, 4, (x, y) => (x === 0 && y === 0 ? { zone: "road" } : {}));
  const cells = brushCells(
    map,
    [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
    true,
  );
  expect(cells.size).toBe(3);
  const brush = { tool: "paint" as const, terrain: registry.get("ocean")! };
  const next = applyBrush(map, cells, brush);
  expect(next.tiles.filter((t) => t.terrain === "ocean")).toHaveLength(3);
  expect(next.tiles[0]?.zone).toBe("road");
  expect(next.tiles[1]?.zone).toBe("water");
  expect(next.tiles[1]?.battleBiome).toBe("ocean");
  expect(map.tiles[1]?.terrain).toBe("ground");
  expect(applyBrush(next, cells, brush)).toBe(next);
});
it("erases scenery without deleting anchors or moving unrelated objects", () => {
  const anchor = {
    x: 0,
    y: 0,
    id: "a",
    type: "anchor" as const,
    anchorKey: "spawn.default",
  };
  const map = sectorMap(3, 3, undefined, { objects: [anchor] });
  const cells = brushCells(map, [{ x: 0, y: 0 }], false);
  const brush = { tool: "place" as const, asset: "grass.tuft" };
  const placed = applyBrush(map, cells, brush);
  expect(applyBrush(placed, cells, brush)).toBe(placed);
  expect(placed.objects).toHaveLength(2);
  expect(applyBrush(placed, cells, { tool: "erase" })).toEqual(map);
  const moved = moveAnchor(placed, "spawn.default", { x: 1, y: 2 });
  expect(moved.objects[0]).toMatchObject({ x: 1, y: 2 });
  expect(moved.objects[1]).toMatchObject({ x: 0, y: 0 });
  expect(moved.anchors[0]).toMatchObject({ x: 1, y: 2 });
});
