import { expect, it } from "bun:test";
import { resourcePockets } from "@/libs/fieldResources";
import { resourcePin } from "@/libs/sector-map/resources";
import { getNeighborCoordinates, postCells } from "@/libs/sector-map/validation";
import { sectorMap } from "../setup/sectorMap";

it("rotates deposits on dry reachable terrain and honors eligible designer anchors", () => {
  const id = "etRS8lEAPgfAf7wl8iyl_";
  const map = sectorMap(
    26,
    26,
    (x, y) => ({
      blocked: x === 10,
      zone: y === 13 ? "water" : "wilderness",
    }),
    {
      anchors: [
        { key: "spawn.default", x: 0, y: 0 },
        { key: `resource.${id}.0`, x: 24, y: 12 },
        { key: `resource.${id}.1`, x: 8, y: 5 },
        { key: `resource.${id}.2`, x: 7, y: 13 },
      ],
    },
  );
  map.tiles = map.tiles.filter((tile) => tile.x !== 16);
  expect(resourcePin(map, { x: 8, y: 5 }, id).error).toBeDefined();
  expect(resourcePin(map, { x: 6, y: 13 }, id).error).toBeDefined();
  expect(resourcePin(map, { x: 23, y: 14 }, id).error).toBeDefined();
  expect(resourcePin(map, { x: 9, y: 3 }, id).anchor).toEqual({
    x: 9,
    y: 3,
    key: `resource.${id}.3`,
  });
  const pockets = resourcePockets(map);
  expect(pockets.get(id)).toEqual([{ x: 8, y: 5 }]);
  const all = [...pockets.values()].flat();
  expect(
    all.every(({ x, y }) => x > 0 && x < 16 && x !== 10 && y > 0 && y < 25 && y !== 13),
  ).toBe(true);
  expect(new Set(all.map(({ x, y }) => `${x},${y}`)).size).toBe(all.length);
  expect(resourcePockets({ ...map, tiles: [...map.tiles].reverse() })).toEqual(pockets);
});

it("uses the last open cells of a coastal village without occupying post or approach tiles", () => {
  const post = { key: "port", x: 4, y: 4, post: { side: 1, prop: "cat" } } as const;
  const map = sectorMap(
    9,
    9,
    (x, y) => ({
      zone: x >= 3 && x <= 5 && y >= 3 && y <= 5 ? "village" : "water",
    }),
    { anchors: [{ key: "spawn.default", x: 0, y: 0 }, post] },
  );
  const cells = [...resourcePockets(map).values()].flat();
  expect(cells).toHaveLength(7);
  for (const { x, y } of postCells(post)) {
    expect(cells).not.toContainEqual({ x, y });
  }
  expect(
    [...resourcePockets({ ...map, anchors: [post] }).values()].flat(),
  ).toHaveLength(0);
});

it("keeps work clear of the second ring around building entrances", () => {
  const entrance = { id: "tower", x: 6, y: 6 };
  const map = sectorMap(15, 15, undefined, { buildings: [entrance] });
  const cells = [...resourcePockets(map).values()].flat();
  expect(cells.length).toBeGreaterThan(0);
  for (const neighbor of getNeighborCoordinates(entrance))
    for (const point of getNeighborCoordinates(neighbor)) {
      expect(cells).not.toContainEqual(point);
      expect(resourcePin(map, point, "test").error).toBeDefined();
    }
});
