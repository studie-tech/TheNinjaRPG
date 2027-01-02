import type { HomeType } from "@/drizzle/constants";
import {
  HOME_ART_PLANS,
  type HomeArtPolygon,
  type HomePoint,
} from "@/libs/homeRoomGeometry";
import { HOME_WALK_GROUND } from "@/libs/homeWalkGround";

/** Square cells across the painting's width; walking and paths share one grid. */
const COLUMNS = 240;

/**
 * How much of the painting's height a figure takes here compared with the mansion: smaller
 * homes are painted closer up, and people, pets and steps keep the size of the furniture,
 * which counts in the painting's width.
 */
export const homeFigureScale = (homeType: HomeType) => {
  const { size, aspectRatio } = HOME_ART_PLANS[homeType];
  const { MANSION } = HOME_ART_PLANS;
  return ((MANSION.size / size) * aspectRatio) / MANSION.aspectRatio;
};

/** Walkable cells of one furnished home. */
export type HomeWalkGrid = {
  columns: number;
  rows: number;
  free: Uint8Array;
};
/** A furniture footprint in percent of the painting. */
export type HomeWalkRect = { x: number; y: number; width: number; height: number };

export const homeRectCenter = ({ x, y, width, height }: HomeWalkRect): HomePoint => ({
  x: x + width / 2,
  y: y + height / 2,
});

/** Where a figure enters the home. */
export const getHomeWalkStart = (homeType: HomeType) =>
  HOME_WALK_GROUND[homeType].start;

/** Floors, doorways and grounds without furniture; the same for every player's home of a kind. */
const openGround = new Map<HomeType, Uint8Array>();
const getOpenGround = (homeType: HomeType, columns: number, rows: number) => {
  const known = openGround.get(homeType);
  if (known) return known;
  const { ground, blocked } = HOME_WALK_GROUND[homeType];
  const open = new Uint8Array(columns * rows);
  for (const polygon of [...HOME_ART_PLANS[homeType].floorSurfaces.flat(), ...ground])
    fillPolygon(open, columns, rows, polygon, 1);
  for (const polygon of blocked) fillPolygon(open, columns, rows, polygon, 0);
  openGround.set(homeType, open);
  return open;
};

/** Set every cell whose center lies in the polygon, row by row between its edges. */
const fillPolygon = (
  cells: Uint8Array,
  columns: number,
  rows: number,
  polygon: HomeArtPolygon,
  value: 0 | 1,
) => {
  for (let row = 0; row < rows; row++) {
    const y = ((row + 0.5) * 100) / rows;
    const crossings: number[] = [];
    for (const [index, [ax, ay]] of polygon.entries()) {
      const [bx, by] = polygon[(index + 1) % polygon.length] ?? [ax, ay];
      if (ay > y !== by > y) crossings.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    crossings.sort((a, b) => a - b);
    for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
      const from = Math.ceil(((crossings[pair] ?? 0) * columns) / 100 - 0.5);
      const to = Math.floor(((crossings[pair + 1] ?? 0) * columns) / 100 - 0.5);
      if (to >= from) cells.fill(value, row * columns + from, row * columns + to + 1);
    }
  }
};

/** The walkable cells of a home with its furniture in place. */
export const createHomeWalkGrid = (
  homeType: HomeType,
  obstacles: HomeWalkRect[],
): HomeWalkGrid => {
  const columns = COLUMNS;
  const rows = Math.round(COLUMNS / HOME_ART_PLANS[homeType].aspectRatio);
  const open = getOpenGround(homeType, columns, rows).slice();
  for (const { x, y, width, height } of obstacles)
    fillPolygon(
      open,
      columns,
      rows,
      [
        [x, y],
        [x + width, y],
        [x + width, y + height],
        [x, y + height],
      ],
      0,
    );
  // Ground kept free on either side of a figure.
  const radius = Math.max(1, Math.round(homeFigureScale(homeType)));
  const free = open.map((value, index) => {
    if (!value) return 0;
    const column = index % columns;
    for (let offset = -radius; offset <= radius; offset++)
      if (column + offset < 0 || column + offset >= columns || !open[index + offset])
        return 0;
    return 1;
  });
  return { columns, rows, free };
};

/** Whether a figure's feet can be here. */
export const isHomeGroundFree = (grid: HomeWalkGrid, point: HomePoint) => {
  const { column, row } = cellAt(grid, point);
  return isCellFree(grid, column, row);
};

/**
 * The closest walkable point that `accepts` lets pass, searched in growing rings; null when
 * none is near.
 */
export const nearestHomeGround = (
  grid: HomeWalkGrid,
  point: HomePoint,
  reach = 60,
  accepts: (point: HomePoint) => boolean = () => true,
): HomePoint | null => {
  const { column, row } = cellAt(grid, point);
  if (isCellFree(grid, column, row) && accepts(point)) return point;
  let best: { distance: number; column: number; row: number } | null = null;
  for (let ring = 1; ring <= reach; ring++) {
    if (best && best.distance < ring) break;
    for (let y = -ring; y <= ring; y++)
      for (let x = -ring; x <= ring; x += Math.abs(y) === ring ? 1 : 2 * ring) {
        if (!isCellFree(grid, column + x, row + y)) continue;
        const distance = Math.hypot(x, y);
        if (best && distance >= best.distance) continue;
        if (accepts(cellCenter(grid, column + x, row + y)))
          best = { distance, column: column + x, row: row + y };
      }
  }
  return best && cellCenter(grid, best.column, best.row);
};

/**
 * The free ground nearest to a point that no wall parts from what is at `beside`; null when
 * there is none. `open` is the same home without furniture, so a piece in between is no wall.
 * A narrow piece can stand where no figure fits beside a wall; the ground next to it counts then.
 */
export const homeGroundBeside = (
  grid: HomeWalkGrid,
  open: HomeWalkGrid,
  beside: HomePoint,
  wanted = beside,
) => {
  const from = nearestHomeGround(open, beside) ?? beside;
  return nearestHomeGround(grid, wanted, undefined, (point) =>
    isHomeLineFree(open, from, point),
  );
};

/** Shortest way around walls and furniture as few straight legs; null when there is none. */
export const findHomePath = (
  grid: HomeWalkGrid,
  from: HomePoint,
  to: HomePoint,
): HomePoint[] | null => {
  const start = nearestHomeGround(grid, from);
  const end = nearestHomeGround(grid, to);
  if (!start || !end) return null;
  const { columns, rows } = grid;
  const first = cellAt(grid, start);
  const last = cellAt(grid, end);
  const source = first.row * columns + first.column;
  const target = last.row * columns + last.column;
  const cost = new Float32Array(columns * rows).fill(Number.POSITIVE_INFINITY);
  const previous = new Int32Array(columns * rows).fill(-1);
  const estimate = (index: number) =>
    Math.hypot((index % columns) - last.column, Math.floor(index / columns) - last.row);
  // Buckets of whole steps keep the open set ordered without a heap.
  const buckets: number[][] = [];
  const push = (index: number) => {
    const bucket = Math.floor((cost[index] ?? 0) + estimate(index));
    const queue = buckets[bucket];
    if (queue) queue.push(index);
    else buckets[bucket] = [index];
  };
  cost[source] = 0;
  push(source);
  for (let bucket = 0; bucket < buckets.length; bucket++) {
    // Steps from here can land in the same bucket, so it is read until it stays empty.
    while (true) {
      const index = buckets[bucket]?.pop();
      if (index === undefined) break;
      if (index === target) {
        const cells: HomePoint[] = [];
        for (let at = target; at !== -1; at = previous[at] ?? -1)
          cells.push(cellCenter(grid, at % columns, Math.floor(at / columns)));
        cells.reverse();
        return straighten(grid, [start, ...cells.slice(1, -1), end]);
      }
      const column = index % columns;
      const row = Math.floor(index / columns);
      for (const [dx, dy] of STEPS) {
        if (!isCellFree(grid, column + dx, row + dy)) continue;
        // A diagonal must not cut the corner of a wall.
        if (
          dx &&
          dy &&
          !(isCellFree(grid, column + dx, row) && isCellFree(grid, column, row + dy))
        )
          continue;
        const next = index + dy * columns + dx;
        const total = (cost[index] ?? 0) + Math.hypot(dx, dy);
        if (total >= (cost[next] ?? 0) - 0.0001) continue;
        cost[next] = total;
        previous[next] = index;
        push(next);
      }
    }
  }
  return null;
};

/**
 * The way to the free ground nearest to a point: around furniture where one leads there,
 * otherwise through it, so that no piece locks a figure in. `open` is the same home without
 * furniture, whose walls stop a figure either way.
 */
export const findHomeWay = (
  grid: HomeWalkGrid,
  open: HomeWalkGrid,
  from: HomePoint,
  to: HomePoint,
): HomePoint[] | null => {
  const end = nearestHomeGround(grid, to);
  if (!end) return null;
  const start = homeGroundBeside(grid, open, from);
  const around = start && findHomePath(grid, start, end);
  if (!start || !around) return findHomePath(open, from, end);
  return isHomeGroundFree(grid, from) ? around : [start, ...around];
};

/** Ground distance in steps of a figure, alike on both axes and in every home. */
export const homeWalkDistance = (homeType: HomeType, a: HomePoint, b: HomePoint) =>
  Math.hypot((a.x - b.x) * HOME_ART_PLANS[homeType].aspectRatio, a.y - b.y) /
  homeFigureScale(homeType);

/** Drop every corner the figure can pass in a straight line. */
const straighten = (grid: HomeWalkGrid, points: HomePoint[]) => {
  const path: HomePoint[] = [];
  let index = 0;
  while (index < points.length - 1) {
    let next = points.length - 1;
    while (next > index + 1 && !isHomeLineFree(grid, points[index]!, points[next]!))
      next--;
    path.push(points[next]!);
    index = next;
  }
  return path;
};

/** Whether nothing stands between two points; the points themselves do not count. */
export const isHomeLineFree = (grid: HomeWalkGrid, from: HomePoint, to: HomePoint) => {
  const steps = Math.ceil(
    2 *
      Math.max(
        (Math.abs(to.x - from.x) * grid.columns) / 100,
        (Math.abs(to.y - from.y) * grid.rows) / 100,
      ),
  );
  for (let step = 1; step < steps; step++)
    if (
      !isHomeGroundFree(grid, {
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps,
      })
    )
      return false;
  return true;
};

const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const cellAt = (grid: HomeWalkGrid, point: HomePoint) => ({
  column: Math.floor((point.x * grid.columns) / 100),
  row: Math.floor((point.y * grid.rows) / 100),
});
const cellCenter = (
  grid: Pick<HomeWalkGrid, "columns" | "rows">,
  column: number,
  row: number,
): HomePoint => ({
  x: ((column + 0.5) * 100) / grid.columns,
  y: ((row + 0.5) * 100) / grid.rows,
});
const isCellFree = (grid: HomeWalkGrid, column: number, row: number) =>
  column >= 0 &&
  row >= 0 &&
  column < grid.columns &&
  row < grid.rows &&
  grid.free[row * grid.columns + column] === 1;
