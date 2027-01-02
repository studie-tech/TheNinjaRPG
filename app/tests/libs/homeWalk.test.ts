import { describe, expect, it } from "bun:test";
import { HomeTypes } from "@/drizzle/constants";
import { getHomePieceBounds } from "@/libs/home";
import { getHomeRooms } from "@/libs/homeProperty";
import { HOME_ART_PLANS, type HomePoint } from "@/libs/homeRoomGeometry";
import {
  createHomeWalkGrid,
  findHomePath,
  findHomeWay,
  getHomeWalkStart,
  type HomeWalkGrid,
  homeGroundBeside,
  homeRectCenter,
  isHomeGroundFree,
  isHomeLineFree,
  nearestHomeGround,
} from "@/libs/homeWalk";
import { closedPalace } from "../setup/homeScene";

/** Cells reachable from a point, as walking without a target would find them. */
const reach = (grid: HomeWalkGrid, from: { x: number; y: number }) => {
  const { columns, rows, free } = grid;
  const first =
    Math.floor((from.y * rows) / 100) * columns + Math.floor((from.x * columns) / 100);
  const seen = new Set([first]);
  const open = [first];
  for (let cell = open.pop(); cell !== undefined; cell = open.pop()) {
    const column = cell % columns;
    for (const next of [
      column > 0 ? cell - 1 : -1,
      column < columns - 1 ? cell + 1 : -1,
      cell - columns,
      cell + columns,
    ])
      if (free[next] && !seen.has(next)) {
        seen.add(next);
        open.push(next);
      }
  }
  return seen;
};

/** Every point a straight-legged path passes, a quarter cell apart. */
const stepsOf = (from: { x: number; y: number }, path: { x: number; y: number }[]) =>
  path.flatMap((to, index) => {
    const start = path[index - 1] ?? from;
    const count = Math.ceil(Math.hypot(to.x - start.x, to.y - start.y) * 10) || 1;
    return Array.from({ length: count + 1 }, (_, step) => ({
      x: start.x + ((to.x - start.x) * step) / count,
      y: start.y + ((to.y - start.y) * step) / count,
    }));
  });

describe.each(HomeTypes)("walking in %s", (homeType) => {
  const grid = createHomeWalkGrid(homeType, []);
  const start = getHomeWalkStart(homeType);

  it("starts on free ground", () => {
    expect(isHomeGroundFree(grid, start)).toBe(true);
  });

  it("connects every room, the lawn and the garden", () => {
    const unit = HOME_ART_PLANS[homeType].size / 100;
    for (const room of getHomeRooms(homeType))
      for (const floor of [...room.interior, ...(room.isYard ? [room.outdoor] : [])]) {
        const middle = {
          x: floor.reduce((sum, { x }) => sum + x, 0) / floor.length,
          y: floor.reduce((sum, { y }) => sum + y, 0) / floor.length,
        };
        const target = nearestHomeGround(grid, {
          x: (room.x + (middle.x * room.width) / 100) / unit,
          y: (room.y + (middle.y * room.height) / 100) / unit,
        });
        const path = target && findHomePath(grid, start, target);
        expect(path?.at(-1), `${room.name} of ${homeType}`).toEqual(target!);
      }
  });

  it("leaves no large ground out of reach", () => {
    const free = grid.free.reduce((sum, cell) => sum + cell, 0);
    expect(reach(grid, start).size / free).toBeGreaterThan(0.98);
  });
});

describe("walking around furniture", () => {
  const homeType = "MANSION";
  const start = getHomeWalkStart(homeType);
  const open = createHomeWalkGrid(homeType, []);

  it("blocks the ground a piece covers and nothing far from it", () => {
    const table = { x: start.x + 4, y: start.y - 2, width: 4, height: 4 };
    const grid = createHomeWalkGrid(homeType, [table]);
    expect(isHomeGroundFree(grid, { x: start.x + 6, y: start.y })).toBe(false);
    expect(isHomeGroundFree(grid, start)).toBe(true);
    // The open ground every home of a kind shares stays as it was.
    expect(createHomeWalkGrid(homeType, []).free).toEqual(open.free);
  });

  it("goes round a piece in the way and never through it", () => {
    const from = { x: start.x - 6, y: start.y };
    const to = { x: start.x + 6, y: start.y };
    expect(findHomePath(open, from, to)).toHaveLength(1);
    const grid = createHomeWalkGrid(homeType, [
      { x: start.x - 1, y: start.y - 2, width: 2, height: 4 },
    ]);
    const path = findHomePath(grid, from, to)!;
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual(to);
    expect(stepsOf(from, path).every((point) => isHomeGroundFree(grid, point))).toBe(
      true,
    );
  });

  it("finds no way into a place that furniture closes off", () => {
    const { x, y } = start;
    const grid = createHomeWalkGrid(homeType, [
      { x: x - 5, y: y - 5, width: 10, height: 1 },
      { x: x - 5, y: y + 4, width: 10, height: 1 },
      { x: x - 5, y: y - 5, width: 1, height: 10 },
      { x: x + 4, y: y - 5, width: 1, height: 10 },
    ]);
    expect(isHomeGroundFree(grid, start)).toBe(true);
    expect(findHomePath(grid, { x: x - 12, y }, start)).toBeNull();
  });

  it("offers the nearest free ground beside a piece put where somebody stood", () => {
    const grid = createHomeWalkGrid(homeType, [
      { x: start.x - 2, y: start.y - 2, width: 4, height: 4 },
    ]);
    expect(isHomeGroundFree(grid, start)).toBe(false);
    const beside = nearestHomeGround(grid, start)!;
    expect(isHomeGroundFree(grid, beside)).toBe(true);
    expect(Math.hypot(beside.x - start.x, beside.y - start.y)).toBeLessThan(5);
    expect(nearestHomeGround(open, start)).toEqual(start);
  });
});

describe("a piece that closes the passage", () => {
  const { homeType, layout, furniture } = closedPalace;
  const open = createHomeWalkGrid(homeType, []);
  const grounds = layout.map(
    (place) =>
      getHomePieceBounds(furniture.find(({ id }) => id === place.id)!, place, homeType)!
        .ground,
  );
  const grid = createHomeWalkGrid(homeType, grounds);
  const withoutShelf = createHomeWalkGrid(homeType, grounds.slice(0, -1));
  const shelf = grounds.at(-1)!;
  const inside = { x: shelf.x + shelf.width / 2, y: shelf.y + shelf.height / 2 };
  const start = nearestHomeGround(grid, getHomeWalkStart(homeType))!;
  const targets = [
    { x: 30, y: 45 },
    { x: 70, y: 45 },
    { x: 50, y: 72 },
    { x: 25, y: 60 },
    { x: 75, y: 60 },
  ];
  /** A straight leg may graze a wall's corner by less than a cell. */
  const staysOnFloor = (from: HomePoint, path: HomePoint[]) =>
    stepsOf(from, path).every((point) => !!nearestHomeGround(open, point, 1));

  it.each(targets)("is walked through to $x, $y, and walls are not", (target) => {
    expect(findHomePath(grid, start, target)).toBeNull();
    const way = findHomeWay(grid, open, start, target)!;
    expect(way.at(-1)).toEqual(nearestHomeGround(grid, target)!);
    expect(staysOnFloor(start, way)).toBe(true);
  });

  it.each([...targets, start])("lets go of who stands in it, to $x, $y", (target) => {
    expect(isHomeGroundFree(grid, inside)).toBe(false);
    const way = findHomeWay(grid, open, inside, target)!;
    expect(way.at(-1)).toEqual(nearestHomeGround(grid, target)!);
    expect(staysOnFloor(inside, way)).toBe(true);
  });

  it.each([
    // The ground beside the near half can be walked to around the piece.
    { half: "near", depth: 0.5, isAround: true },
    { half: "far", depth: 0.9, isAround: false },
  ])(
    "is no place to end: a target in its $half half means the ground beside it",
    ({ depth, isAround }) => {
      const target = { x: inside.x, y: shelf.y + shelf.height * depth };
      expect(!!findHomePath(grid, start, target)).toBe(isAround);
      const end = findHomeWay(grid, open, start, target)!.at(-1)!;
      expect(end).toEqual(nearestHomeGround(grid, target)!);
      expect(isHomeGroundFree(grid, end)).toBe(true);
    },
  );

  it("changes nothing where a way leads around the furniture", () => {
    const from = getHomeWalkStart(homeType);
    for (const target of targets) {
      const around = findHomePath(withoutShelf, from, target);
      expect(around).not.toBeNull();
      expect(findHomeWay(withoutShelf, open, from, target)).toEqual(around);
    }
  });

  it("lets nobody out of a wall's far side", () => {
    let checked = 0;
    for (let x = 20; x < 80; x += 2)
      for (let y = 20; y < 80; y += 2) {
        const from = { x, y };
        if (!isHomeGroundFree(open, from)) continue;
        // A piece that reaches over the walls around, so that free ground can be next door.
        const covered = createHomeWalkGrid(homeType, [
          { x: x - 2, y: y - 1, width: 4, height: 6 },
        ]);
        const way = findHomeWay(covered, open, from, start);
        if (!way) continue;
        checked++;
        expect(staysOnFloor(from, way), `from ${x}, ${y}`).toBe(true);
        expect(isHomeGroundFree(covered, way.at(-1)!)).toBe(true);
      }
    expect(checked).toBeGreaterThan(100);
  });
});

describe("the ground beside something at a wall", () => {
  const homeType = "TOWN_HOUSE";
  const open = createHomeWalkGrid(homeType, []);
  /** A bed as near to the front wall of a back room as it goes. */
  const bed = { x: 17.16, y: 31.03, width: 9.12, height: 5.9 };
  const middle = homeRectCenter(bed);
  const front = { x: middle.x, y: bed.y + bed.height + 2 };
  const grid = createHomeWalkGrid(homeType, [bed]);

  it("is on its own side, where the nearest lies beyond the wall", () => {
    expect(nearestHomeGround(grid, front)!.y).toBeGreaterThan(44);
    const beside = homeGroundBeside(grid, open, middle, front)!;
    expect(isHomeGroundFree(grid, beside)).toBe(true);
    expect(beside.y).toBeLessThan(bed.y + bed.height);
    expect(isHomeLineFree(open, middle, beside)).toBe(true);
  });

  it("is the point itself where nothing is in the way", () => {
    const point = { x: middle.x, y: bed.y - 2 };
    expect(homeGroundBeside(grid, open, middle, point)).toEqual(point);
    expect(homeGroundBeside(grid, open, point)).toEqual(point);
  });

  it("is none where furniture takes all the floor in sight", () => {
    const full = createHomeWalkGrid(homeType, [{ x: 0, y: 0, width: 100, height: 37 }]);
    expect(homeGroundBeside(full, open, middle, front)).toBeNull();
  });

  it("is found for a narrow piece in the strip along a wall", () => {
    const palace = createHomeWalkGrid("PALACE", []);
    const shelf = { x: 42.97, y: 36.44, width: 1.55, height: 0.93 };
    const inside = homeRectCenter(shelf);
    expect(isHomeGroundFree(palace, inside)).toBe(false);
    const beside = homeGroundBeside(
      createHomeWalkGrid("PALACE", [shelf]),
      palace,
      inside,
      { x: inside.x, y: shelf.y + shelf.height + 2 },
    )!;
    expect(beside.x).toBeGreaterThan(shelf.x);
    expect(Math.hypot(beside.x - inside.x, beside.y - inside.y)).toBeLessThan(3);
  });
});
