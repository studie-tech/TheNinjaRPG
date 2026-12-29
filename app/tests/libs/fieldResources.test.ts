import { expect, it } from "bun:test";
import { resourcePockets } from "@/libs/fieldResources";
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
  const pockets = resourcePockets(map);
  expect(pockets.get(id)).toEqual([{ x: 8, y: 5 }]);
  const all = [...pockets.values()].flat();
  expect(
    all.every(({ x, y }) => x > 0 && x < 16 && x !== 10 && y > 0 && y < 25 && y !== 13),
  ).toBe(true);
  expect(new Set(all.map(({ x, y }) => `${x},${y}`)).size).toBe(all.length);
  expect(resourcePockets({ ...map, tiles: [...map.tiles].reverse() })).toEqual(pockets);
});
