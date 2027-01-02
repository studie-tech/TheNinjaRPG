import type { WindowNav } from "@/libs/sector-map/navigation";

/** Ground metres from the centre of a flat-topped sector hex. */
export const WORLD_HEX_RADIUS = 2;
const halfHeight = (Math.sqrt(3) * WORLD_HEX_RADIUS) / 2;

export type Footing = { x: number; z: number };
export type TravelCell = { sector: number; col: number; row: number };
export type SectorFooting = TravelCell & Footing;
/** An absent speed means the actor is standing on a raised surface. */
export type JumpSample = { y: number; speed?: number; second?: boolean };
export type SharedFooting = SectorFooting & { jump?: JumpSample; walking?: boolean };
export type FootingEvent = SharedFooting & { userId: string; at: number };
/** A move has one server time across both channels. Only its destination sees the offset. */
export type MapMovement = {
  movedAt?: number;
  arrival?: Pick<SharedFooting, "x" | "z" | "jump" | "walking">;
};

/** Compare persisted positions independently of movement within the hex. */
export const sameTravelCell = (a: TravelCell, b: TravelCell) =>
  a.sector === b.sector && a.col === b.col && a.row === b.row;

/** Largest projection onto any of the six outward edge normals. */
const extent = ({ x, z }: Footing) =>
  Math.max(Math.abs(z), (Math.abs(x) * Math.sqrt(3)) / 2 + Math.abs(z) / 2);

/** Test a local offset against all six sides of the movement hex. */
export const insideTravelCell = (point: Footing) => extent(point) <= halfHeight;

/** Stop a stride at the first side it hits, without sliding towards a vertex. */
export const clipFooting = (point: Footing, from?: Footing): Footing => {
  if (from) {
    // Each pair of parallel sides bounds the projection on its unit normal.
    const limit = (start: number, end: number) =>
      Math.abs(end) > halfHeight
        ? (Math.sign(end) * (halfHeight - 0.001) - start) / (end - start)
        : 1;
    const a = from.x * Math.sqrt(3);
    const b = point.x * Math.sqrt(3);
    const t = Math.max(
      0,
      Math.min(
        limit(from.z, point.z),
        limit((a + from.z) / 2, (b + point.z) / 2),
        limit((a - from.z) / 2, (b - point.z) / 2),
      ),
    );
    return { x: from.x + (point.x - from.x) * t, z: from.z + (point.z - from.z) * t };
  }
  const scale = Math.min(1, (halfHeight - 0.001) / extent(point));
  return { x: point.x * scale, z: point.z * scale };
};

/** Resolve the crossed side, including staggered columns at the polar caps. */
export const footingStep = (cell: TravelCell, point: Footing) => {
  const diagonal = Math.abs(point.x) * Math.sqrt(3) > Math.abs(point.z);
  const dx = diagonal ? Math.sign(point.x) : 0;
  const north = point.z < 0;
  const dy = diagonal ? (cell.col & 1) - (north ? 0 : 1) : north ? 1 : -1;
  return { dx, dy, north, diagonal };
};

/** Carry the overshoot into the adjacent cell. Reject unavailable window edges. */
export const adjacentFooting = (
  nav: WindowNav,
  cell: TravelCell,
  point: Footing,
): SectorFooting | undefined => {
  const origin = nav.offsetOf(cell.sector);
  if (!origin || insideTravelCell(point)) return;
  const { dx, dy, north, diagonal } = footingStep(cell, point);
  const tile = nav.toUnified(origin.dx, origin.dy, cell.col + dx, cell.row + dy);
  if (!tile || tile.blocked) return;
  const local = nav.fromUnified(tile);
  const sector = nav.sectorAt(local.dx, local.dy);
  if (sector === undefined) return;
  const offset = clipFooting({
    x: point.x - dx * 1.5 * WORLD_HEX_RADIUS,
    z: point.z - (north ? -1 : 1) * halfHeight * (diagonal ? 1 : 2),
  });
  return { sector, col: local.col, row: local.row, ...offset };
};
