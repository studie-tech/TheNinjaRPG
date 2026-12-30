import { expect, it } from "bun:test";
import { resourcePockets } from "@/libs/fieldResources";
import { applyBrush, brushCells, moveAnchor } from "@/libs/sector-map/editing";
import { resourcePin, resourcePinProblem } from "@/libs/sector-map/resources";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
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

it("keeps gathering pins on usable ground through terrain, scenery and anchor edits", () => {
  const id = "etRS8lEAPgfAf7wl8iyl_";
  const point = { x: 7, y: 8 };
  const empty = sectorMap(16, 16);
  const pin = resourcePin(empty, point, id).anchor!;
  const pinned = { ...empty, anchors: [...empty.anchors, pin] };
  expect(resourcePinProblem(pinned)).toBeUndefined();
  const cells = brushCells(pinned, [point], false);
  const wet = applyBrush(pinned, cells, {
    tool: "paint",
    terrain: BUILTIN_TERRAINS_BY_KEY.get("ocean")!,
  });
  expect(resourcePinProblem(wet)).toContain("dry ground");
  expect(resourcePockets(wet).get(id)).not.toContainEqual(point);
  const moved = moveAnchor(wet, pin.key, { x: 8, y: 8 });
  expect(resourcePinProblem(moved)).toBeUndefined();
  expect(resourcePockets(moved).get(id)).toEqual([{ x: 8, y: 8 }]);
  const spawn = moveAnchor(moved, pin.key, { x: 0, y: 0 });
  expect(resourcePinProblem(spawn)).toContain("overlaps another anchor");
  const restored = moveAnchor(spawn, pin.key, { x: 9, y: 8 });
  expect(resourcePinProblem(restored)).toBeUndefined();
  const tree = applyBrush(pinned, cells, { tool: "place", asset: "tree.pine" });
  expect(resourcePinProblem(tree)).toContain("Gathering site at 7, 8");
  expect(
    resourcePinProblem(applyBrush(tree, cells, { tool: "erase" })),
  ).toBeUndefined();
  expect(
    resourcePinProblem({
      ...pinned,
      anchors: [...pinned.anchors, { ...pin, key: "resource.iron.1" }],
    }),
  ).toContain("overlaps another anchor");
  expect(
    resourcePinProblem({
      ...pinned,
      exits: [{ fromAnchor: pin.key, targetSector: 2, targetAnchor: "spawn.default" }],
    }),
  ).toContain("exits");
});

it("checks named rotations without treating unrelated anchors as gathering sites", () => {
  const id = "etRS8lEAPgfAf7wl8iyl_";
  const map = sectorMap(10, 10);
  const marker = { key: "resource.landmark", x: 0, y: 1 };
  const site = { key: `resource.${id}.west`, x: 5, y: 5 };
  map.anchors.push(marker, site);
  expect(resourcePinProblem(map)).toBeUndefined();
  expect(resourcePockets(map).get(id)).toEqual([{ x: 5, y: 5 }]);
  expect(resourcePinProblem(moveAnchor(map, site.key, marker))).toContain("overlaps");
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
