/**
 * Geometry and navigation for Silent Blade camps: blocks that stop bodies and sight,
 * collision, line of sight, and a walking grid outlaws find paths on.
 *
 * The server replays runs through these functions, so they use exactly rounded
 * arithmetic only (no `Math.pow`, `**`, trigonometry or `Math.hypot`), and every search
 * breaks ties the same way in every engine.
 */

/** A hut, crate, tree or rock: round (a circle of radius `hw`) or an upright box. */
export interface SbBlock {
  kind: "hut" | "crate" | "tree" | "rock";
  x: number;
  y: number;
  /** Half width; the radius of a round block. */
  hw: number;
  /** Half height; equal to `hw` for a round block. */
  hh: number;
  round: boolean;
}

export interface SbCircle {
  x: number;
  y: number;
  radius: number;
}

/** Side of a walking-grid cell, in units. */
export const SB_NAV_CELL = 0.5;
/** Clearance outlaws keep from blocks and water when finding paths. */
const NAV_CLEARANCE = 0.36;

/** The walking grid of a camp: which cells an outlaw can stand in. */
export interface SbNav {
  half: number;
  cols: number;
  rows: number;
  /** 1 where the cell's centre is too close to a block or in water. */
  blocked: Uint8Array;
}

/** Whether a point lies within `margin` of a block. */
export const nearBlock = (block: SbBlock, x: number, y: number, margin: number) => {
  if (block.round) {
    const dx = x - block.x,
      dy = y - block.y;
    const reach = block.hw + margin;
    return dx * dx + dy * dy < reach * reach;
  }
  const qx = Math.max(Math.abs(x - block.x) - block.hw, 0),
    qy = Math.max(Math.abs(y - block.y) - block.hh, 0);
  return qx * qx + qy * qy < margin * margin;
};

/** Whether a point lies in a circle grown by `margin`. */
export const inCircle = (circle: SbCircle, x: number, y: number, margin = 0) => {
  const dx = x - circle.x,
    dy = y - circle.y;
  const reach = circle.radius + margin;
  return dx * dx + dy * dy < reach * reach;
};

/** Whether the segment from a to b passes within `radius` of a circle's centre. */
export const segmentHitsCircle = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  radius: number,
) => {
  const dx = bx - ax,
    dy = by - ay;
  const length = dx * dx + dy * dy;
  let t = length > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / length : 0;
  t = Math.max(0, Math.min(1, t));
  const px = ax + dx * t - cx,
    py = ay + dy * t - cy;
  return px * px + py * py < radius * radius;
};

/** Whether the segment from a to b crosses a box, by the slab method. */
const segmentHitsBox = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
  block: SbBlock,
) => {
  let low = 0,
    high = 1;
  const axes: [number, number, number, number][] = [
    [ax, bx - ax, block.x - block.hw, block.x + block.hw],
    [ay, by - ay, block.y - block.hh, block.y + block.hh],
  ];
  for (const [start, delta, min, max] of axes) {
    if (Math.abs(delta) < 1e-9) {
      if (start < min || start > max) return false;
      continue;
    }
    let t1 = (min - start) / delta,
      t2 = (max - start) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    low = Math.max(low, t1);
    high = Math.min(high, t2);
    if (low > high) return false;
  }
  return true;
};

/** Whether a block stands between two points. Round blocks hide a little less than drawn. */
export const segmentHitsBlock = (
  ax: number,
  ay: number,
  bx: number,
  by: number,
  block: SbBlock,
) =>
  block.round
    ? segmentHitsCircle(ax, ay, bx, by, block.x, block.y, block.hw * 0.9)
    : segmentHitsBox(ax, ay, bx, by, block);

/** Whether nothing solid stands between two points. */
export const clearSight = (
  blocks: readonly SbBlock[],
  ax: number,
  ay: number,
  bx: number,
  by: number,
) => {
  for (const block of blocks) if (segmentHitsBlock(ax, ay, bx, by, block)) return false;
  return true;
};

/** Push a body of `radius` at (x, y) out of every block it overlaps, then into the camp. */
export const resolveBlocks = (
  blocks: readonly SbBlock[],
  half: number,
  x: number,
  y: number,
  radius: number,
) => {
  let px = x,
    py = y;
  for (const block of blocks) {
    if (block.round) {
      const dx = px - block.x,
        dy = py - block.y;
      const reach = radius + block.hw;
      const squared = dx * dx + dy * dy;
      if (squared >= reach * reach) continue;
      const length = Math.sqrt(squared);
      if (length < 1e-6) {
        px = block.x + reach;
        continue;
      }
      px = block.x + (dx / length) * reach;
      py = block.y + (dy / length) * reach;
      continue;
    }
    const cx = Math.max(block.x - block.hw, Math.min(block.x + block.hw, px)),
      cy = Math.max(block.y - block.hh, Math.min(block.y + block.hh, py));
    const dx = px - cx,
      dy = py - cy;
    const squared = dx * dx + dy * dy;
    if (squared > 0) {
      if (squared >= radius * radius) continue;
      const length = Math.sqrt(squared);
      px = cx + (dx / length) * radius;
      py = cy + (dy / length) * radius;
      continue;
    }
    // Inside the box: leave by the nearest side.
    const left = px - (block.x - block.hw),
      right = block.x + block.hw - px,
      down = py - (block.y - block.hh),
      up = block.y + block.hh - py;
    const least = Math.min(left, right, down, up);
    if (least === left) px = block.x - block.hw - radius;
    else if (least === right) px = block.x + block.hw + radius;
    else if (least === down) py = block.y - block.hh - radius;
    else py = block.y + block.hh + radius;
  }
  const limit = half - radius;
  return {
    x: Math.max(-limit, Math.min(limit, px)),
    y: Math.max(-limit, Math.min(limit, py)),
  };
};

// Walking grid

export const buildNav = (
  half: number,
  blocks: readonly SbBlock[],
  ponds: readonly SbCircle[],
): SbNav => {
  const cols = Math.ceil((2 * half) / SB_NAV_CELL),
    rows = cols;
  const blocked = new Uint8Array(cols * rows);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const { x, y } = cellCentre({ half, cols, rows, blocked }, col, row);
      const edge = Math.max(Math.abs(x), Math.abs(y)) > half - NAV_CLEARANCE;
      if (
        edge ||
        blocks.some((block) => nearBlock(block, x, y, NAV_CLEARANCE)) ||
        ponds.some((pond) => inCircle(pond, x, y, 0.1))
      )
        blocked[row * cols + col] = 1;
    }
  return { half, cols, rows, blocked };
};

export const cellCentre = (nav: SbNav, col: number, row: number) => ({
  x: -nav.half + (col + 0.5) * SB_NAV_CELL,
  y: -nav.half + (row + 0.5) * SB_NAV_CELL,
});

/** The cell index under a point, or -1 outside the grid. */
export const cellAt = (nav: SbNav, x: number, y: number) => {
  const col = Math.floor((x + nav.half) / SB_NAV_CELL),
    row = Math.floor((y + nav.half) / SB_NAV_CELL);
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return -1;
  return row * nav.cols + col;
};

export const isFree = (nav: SbNav, cell: number) =>
  cell >= 0 && nav.blocked[cell] === 0;

/** Whether an outlaw can walk straight from a to b without leaving free cells. */
export const walkable = (
  nav: SbNav,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) => {
  const dx = bx - ax,
    dy = by - ay;
  const length = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(1, Math.ceil(length / (SB_NAV_CELL * 0.5)));
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    if (!isFree(nav, cellAt(nav, ax + dx * t, ay + dy * t))) return false;
  }
  return true;
};

const SQRT2 = Math.SQRT2;
const NEIGHBOURS: [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [-1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, -1, SQRT2],
];

/** The nearest free cell to a point, searching outward ring by ring. */
export const nearestFree = (nav: SbNav, x: number, y: number) => {
  const cell = cellAt(nav, x, y);
  if (isFree(nav, cell)) return cell;
  const col = Math.floor((x + nav.half) / SB_NAV_CELL),
    row = Math.floor((y + nav.half) / SB_NAV_CELL);
  for (let ring = 1; ring < 8; ring++)
    for (let dr = -ring; dr <= ring; dr++)
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
        const c = col + dc,
          r = row + dr;
        if (c < 0 || r < 0 || c >= nav.cols || r >= nav.rows) continue;
        const index = r * nav.cols + c;
        if (nav.blocked[index] === 0) return index;
      }
  return -1;
};

/**
 * Walking distance, in cells, from `start` to every cell, by breadth-first steps of the
 * eight neighbours (diagonals count as one). Unreachable cells hold -1.
 */
export const floodSteps = (nav: SbNav, start: number) => {
  const steps = new Int32Array(nav.cols * nav.rows).fill(-1);
  if (!isFree(nav, start)) return steps;
  const queue = new Int32Array(nav.cols * nav.rows);
  let head = 0,
    tail = 0;
  queue[tail++] = start;
  steps[start] = 0;
  while (head < tail) {
    const cell = queue[head++] ?? 0;
    const col = cell % nav.cols,
      row = (cell - col) / nav.cols;
    for (const [dc, dr] of NEIGHBOURS) {
      const c = col + dc,
        r = row + dr;
      if (c < 0 || r < 0 || c >= nav.cols || r >= nav.rows) continue;
      const next = r * nav.cols + c;
      if (nav.blocked[next] !== 0 || (steps[next] ?? 0) >= 0) continue;
      // No cutting corners past a blocked cell.
      if (dc !== 0 && dr !== 0)
        if (
          nav.blocked[row * nav.cols + c] !== 0 ||
          nav.blocked[r * nav.cols + col] !== 0
        )
          continue;
      steps[next] = (steps[cell] ?? 0) + 1;
      queue[tail++] = next;
    }
  }
  return steps;
};

/**
 * The shortest walking path between two points as a list of corners, found with A* on
 * the grid and straightened where a straight walk is clear. Empty when no path exists.
 */
export const findPath = (
  nav: SbNav,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { x: number; y: number }[] => {
  const start = nearestFree(nav, ax, ay),
    goal = nearestFree(nav, bx, by);
  if (start < 0 || goal < 0) return [];
  if (start === goal) return [{ x: bx, y: by }];
  const size = nav.cols * nav.rows;
  const cost = new Float64Array(size).fill(Number.POSITIVE_INFINITY);
  const from = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const goalCol = goal % nav.cols,
    goalRow = (goal - goalCol) / nav.cols;
  const estimate = (cell: number) => {
    const col = cell % nav.cols,
      row = (cell - col) / nav.cols;
    const dx = Math.abs(col - goalCol),
      dy = Math.abs(row - goalRow);
    return dx + dy + (SQRT2 - 2) * Math.min(dx, dy);
  };
  // A binary heap of [priority, order, cell]; the order breaks ties identically everywhere.
  const heap: [number, number, number][] = [];
  let order = 0;
  const push = (entry: [number, number, number]) => {
    heap.push(entry);
    let index = heap.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!before(heap[index], heap[parent])) break;
      [heap[index], heap[parent]] = [heap[parent] as never, heap[index] as never];
      index = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0 && last) {
      heap[0] = last;
      let index = 0;
      for (;;) {
        const left = index * 2 + 1,
          right = left + 1;
        let best = index;
        if (left < heap.length && before(heap[left], heap[best])) best = left;
        if (right < heap.length && before(heap[right], heap[best])) best = right;
        if (best === index) break;
        [heap[index], heap[best]] = [heap[best] as never, heap[index] as never];
        index = best;
      }
    }
    return top;
  };
  cost[start] = 0;
  push([estimate(start), order++, start]);
  while (heap.length > 0) {
    const entry = pop();
    if (!entry) break;
    const cell = entry[2];
    if (closed[cell]) continue;
    closed[cell] = 1;
    if (cell === goal) break;
    const col = cell % nav.cols,
      row = (cell - col) / nav.cols;
    for (const [dc, dr, step] of NEIGHBOURS) {
      const c = col + dc,
        r = row + dr;
      if (c < 0 || r < 0 || c >= nav.cols || r >= nav.rows) continue;
      const next = r * nav.cols + c;
      if (nav.blocked[next] !== 0 || closed[next]) continue;
      if (dc !== 0 && dr !== 0)
        if (
          nav.blocked[row * nav.cols + c] !== 0 ||
          nav.blocked[r * nav.cols + col] !== 0
        )
          continue;
      const total = (cost[cell] ?? 0) + step;
      if (total >= (cost[next] ?? 0)) continue;
      cost[next] = total;
      from[next] = cell;
      push([total + estimate(next), order++, next]);
    }
  }
  if (from[goal] === -1) return [];
  const cells: number[] = [];
  for (let cell = goal; cell !== start && cell >= 0; cell = from[cell] ?? -1)
    cells.push(cell);
  cells.reverse();
  const points = cells.map((cell) => {
    const col = cell % nav.cols;
    return cellCentre(nav, col, (cell - col) / nav.cols);
  });
  points[points.length - 1] = { x: bx, y: by };
  // Straighten: keep a corner only where the walk from the last kept one is blocked.
  const path: { x: number; y: number }[] = [];
  let anchor = { x: ax, y: ay };
  for (let index = 0; index < points.length; index++) {
    const next = points[index + 1];
    const point = points[index];
    if (!point) continue;
    if (next && walkable(nav, anchor.x, anchor.y, next.x, next.y)) continue;
    path.push(point);
    anchor = point;
  }
  return path;
};

const before = (
  a: [number, number, number] | undefined,
  b: [number, number, number] | undefined,
) => !!a && !!b && (a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]));

/** Sixteen unit directions, counterclockwise from east (y up), built from square roots. */
export const SB_DIRECTIONS: readonly { x: number; y: number }[] = (() => {
  const c1 = Math.sqrt(2 + Math.SQRT2) / 2,
    s1 = Math.sqrt(2 - Math.SQRT2) / 2,
    c2 = Math.SQRT1_2;
  const quarter = [
    { x: 1, y: 0 },
    { x: c1, y: s1 },
    { x: c2, y: c2 },
    { x: s1, y: c1 },
  ];
  const all: { x: number; y: number }[] = [];
  // Each quarter turn maps (x, y) to (-y, x).
  for (let turn = 0; turn < 4; turn++)
    for (const { x, y } of quarter)
      all.push(
        turn === 0
          ? { x, y }
          : turn === 1
            ? { x: -y, y: x }
            : turn === 2
              ? { x: -x, y: -y }
              : { x: y, y: -x },
      );
  return all;
})();

/** The direction index nearest a vector, by the largest dot product. */
export const nearestDirection = (x: number, y: number) => {
  let best = 0,
    bestDot = Number.NEGATIVE_INFINITY;
  SB_DIRECTIONS.forEach((direction, index) => {
    const dot = direction.x * x + direction.y * y;
    if (dot > bestDot) {
      bestDot = dot;
      best = index;
    }
  });
  return best;
};
