import type { Grid } from "honeycomb-grid";
import { Matrix4, Quaternion, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { crossesBox } from "@/libs/rendering/world3d/travelJump";
import type { Footing } from "@/libs/sector-map/footing";
import {
  selectVillageWallTowerVertices,
  VILLAGE_WALL_CORNERS,
  type VillageWallPlan,
} from "@/libs/sector-map/village-walls";

/** Fit physical panels, open gates and upright supports to the authored boundary's shared vertices. */
export const worldWallLayout = (
  grid: Grid<TerrainHex>,
  plan: VillageWallPlan,
  maxTowers: number,
) => {
  const vertices = new Map<string, WallPoint>();
  const ground: number[] = [];
  for (const [index, edge] of plan.edges.entries()) {
    const tile = grid.getHex({ col: edge.tile.x, row: edge.tile.y });
    const corners = VILLAGE_WALL_CORNERS[edge.direction];
    if (!tile || !corners) throw new Error("Wall boundary is outside the terrain grid");
    const y = worldGroundHeight(tile);
    ground[index] = y;
    for (const [endpoint, corner] of corners.entries()) {
      const point = tile.corners[corner],
        id = edge.vertices[endpoint];
      if (!point || !id) throw new Error("Wall boundary vertex is missing");
      const previous = vertices.get(id);
      if (!previous || previous.y < y)
        vertices.set(id, { ...worldGroundPoint(point, tile.width), y });
    }
  }
  const joins = new Map(plan.vertices.map((vertex) => [vertex.id, vertex.edges]));
  const open = new Set(
    plan.edges.flatMap((edge, index) => (edge.kind === "gate" ? [index] : [])),
  );
  const spans = new Map<number, readonly [string, string]>();
  for (const [index, edge] of plan.edges.entries()) {
    if (edge.kind !== "gate") continue;
    const extend = (endpoint: string) => {
      const next = joins
        .get(endpoint)
        ?.find((other) => other !== index && !open.has(other));
      const adjacent = next === undefined ? undefined : plan.edges[next];
      if (!adjacent || next === undefined) return endpoint;
      open.add(next);
      return adjacent.vertices[0] === endpoint
        ? adjacent.vertices[1]
        : adjacent.vertices[0];
    };
    spans.set(index, [extend(edge.vertices[0]), extend(edge.vertices[1])]);
  }
  const blocked = new Set(
    [...open].flatMap((index) => plan.edges[index]?.vertices ?? []),
  );
  // Tower roofs need one extra panel of clearance from the wider gate canopy.
  const towerBlocked = new Set(blocked);
  for (const edge of plan.edges)
    if (edge.vertices.some((id) => blocked.has(id)))
      for (const id of edge.vertices) towerBlocked.add(id);
  const towers = new Set(
    plan.contours.flatMap((contour) =>
      selectVillageWallTowerVertices(contour, towerBlocked, maxTowers),
    ),
  );
  const layout: Record<WallModelKind, WallPlacement[]> = {
    panel: [],
    gate: [],
    pier: [],
    tower: [],
    footing: [],
  };
  for (const [index, edge] of plan.edges.entries()) {
    const gate = spans.get(index);
    if (!gate && open.has(index)) continue;
    const [first, second] = gate ?? edge.vertices;
    const a = vertices.get(first),
      b = vertices.get(second);
    if (!a || !b) throw new Error("Wall span endpoints are missing");
    const placement = {
      x: (a.x + b.x) / 2,
      y: Math.max(a.y, b.y),
      z: (a.z + b.z) / 2,
      angle: -Math.atan2(b.z - a.z, b.x - a.x),
      span: Math.hypot(b.x - a.x, b.z - a.z),
      // A 2.27 m panel reaches the parapet at 4.65 m. Gates keep headroom
      // beneath the lintel without stretching their roof to tower height.
      scaleY: gate ? 1.52 : 2.05,
    };
    layout[gate ? "gate" : "panel"].push(placement);
    const bottom = Math.min(a.y, b.y, ground[index] ?? a.y);
    if (placement.y - bottom > 1e-4)
      layout.footing.push({ ...placement, y: bottom, scaleY: placement.y - bottom });
  }
  for (const [id, point] of vertices) {
    if (blocked.has(id)) continue;
    layout[towers.has(id) ? "tower" : "pier"].push({
      ...point,
      angle: 0,
      span: 1,
      scaleY: towers.has(id) ? 1.78 : 2.05,
    });
  }
  return layout;
};

/** Native connector spans scale only the module's along-wall axis; posts remain upright. */
export const worldWallMatrix = (placement: WallPlacement, nativeSpan: number) =>
  new Matrix4().compose(
    new Vector3(placement.x, placement.y, placement.z),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), placement.angle),
    new Vector3(placement.span / nativeSpan, placement.scaleY, 1),
  );

export type WallModelKind = "panel" | "gate" | "pier" | "tower" | "footing";
type WallPoint = { x: number; y: number; z: number };
type WallPlacement = WallPoint & { angle: number; span: number; scaleY: number };

/** Use the same spans as the wall instances at every camera distance. Only the
 * jambs of an open gate obstruct ground travel. Heights follow the kit's native caps. */
export const wallObstacles = (layout: ReturnType<typeof worldWallLayout>) => {
  const boxes: (Footing & {
    c: number;
    s: number;
    halfX: number;
    halfZ: number;
    top: number;
    overhead: boolean;
  })[] = [];
  for (const kind of ["panel", "pier", "tower", "gate"] as const) {
    for (const part of layout[kind]) {
      const c = Math.cos(part.angle),
        s = Math.sin(part.angle);
      const halfX =
        kind === "panel"
          ? part.span / 2
          : kind === "tower"
            ? 0.53
            : kind === "gate"
              ? part.span * 0.1
              : 0.32;
      const halfZ = kind === "panel" ? 0.23 : kind === "gate" ? 0.35 : halfX;
      const height =
        { panel: 2.265, pier: 2.32, tower: 4, gate: 3.71 }[kind] * part.scaleY;
      for (const end of kind === "gate" ? [-0.5, 0, 0.5] : [0]) {
        const overhead = kind === "gate" && end === 0;
        boxes.push({
          x: part.x + end * part.span * c,
          z: part.z - end * part.span * s,
          c,
          s,
          overhead,
          halfX: (overhead ? part.span / 2 : halfX) + 0.24,
          halfZ: halfZ + 0.24,
          top: part.y + height,
        });
      }
    }
  }
  return (from: Footing, to: Footing, origin: Footing & { y?: number }) => {
    const x = from.x - origin.x,
      z = from.z - origin.z;
    const dx = to.x - from.x,
      dz = to.z - from.z;
    const standing = dx === 0 && dz === 0;
    let top: number | undefined;
    for (const box of boxes) {
      // The gate roof supports a landing while the passage below stays open.
      if (box.overhead && !standing) continue;
      const u = x - box.x,
        v = z - box.z;
      const range = box.halfX + box.halfZ;
      if (Math.abs(u) > range + Math.abs(dx) || Math.abs(v) > range + Math.abs(dz))
        continue;
      const a = u * box.c - v * box.s,
        b = u * box.s + v * box.c;
      if (
        standing
          ? Math.abs(a) <= box.halfX && Math.abs(b) <= box.halfZ
          : crossesBox(
              a,
              b,
              a + dx * box.c - dz * box.s,
              b + dx * box.s + dz * box.c,
              box.halfX,
              box.halfZ,
            )
      )
        top = Math.max(top ?? -Infinity, box.top);
    }
    return top === undefined ? undefined : top + (origin.y ?? 0);
  };
};
