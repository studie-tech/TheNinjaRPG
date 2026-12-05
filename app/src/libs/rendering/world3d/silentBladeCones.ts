import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from "three";
import { silentBladeRayReach } from "@/libs/rendering/silentBladePresentation";
import type { SbBlock } from "@/libs/silentBlade/nav";
import { type SbState, sbVision } from "@/libs/silentBlade/sim";

const RAYS = 44;

/** Batch depth-tested sight surfaces and outlines; clipping uses the same obstacles and smoke as the simulation. */
export const createSilentBladeCones = (guards: number) => {
  const container = new Group(),
    surfaces = new BufferGeometry(),
    edges = new BufferGeometry();
  const positions = new BufferAttribute(
    new Float32Array(guards * RAYS * 6 * 3),
    3,
  ).setUsage(DynamicDrawUsage);
  const colors = new BufferAttribute(
    new Float32Array(guards * RAYS * 6 * 4),
    4,
  ).setUsage(DynamicDrawUsage);
  const linePositions = new BufferAttribute(
    new Float32Array(guards * (RAYS + 3) * 2 * 3),
    3,
  ).setUsage(DynamicDrawUsage);
  const lineColors = new BufferAttribute(
    new Float32Array(guards * (RAYS + 3) * 2 * 4),
    4,
  ).setUsage(DynamicDrawUsage);
  surfaces.setAttribute("position", positions);
  surfaces.setAttribute("color", colors);
  edges.setAttribute("position", linePositions);
  edges.setAttribute("color", lineColors);
  const fill = new Mesh(
    surfaces,
    new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      fog: false,
    }),
  );
  const lines = new LineSegments(
    edges,
    new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    }),
  );
  fill.frustumCulled = lines.frustumCulled = false;
  fill.renderOrder = 4;
  lines.renderOrder = 5;
  container.add(fill, lines);
  const color = new Color(),
    pointA = new Vector3(),
    pointB = new Vector3(),
    origin = new Vector3(),
    innerA = new Vector3(),
    innerB = new Vector3();
  const blocks: SbBlock[] = [];
  return {
    container,
    update: (
      state: SbState,
      views: ReadonlyMap<number, { x: number; y: number }>,
      point: (x: number, y: number, above?: number, target?: Vector3) => Vector3,
    ) => {
      let n = 0,
        e = 0;
      const vertex = (p: Vector3, c: Color, a: number, line = false) => {
        const index = line ? e++ : n++;
        const pos = line ? linePositions : positions,
          col = line ? lineColors : colors;
        pos.setXYZ(index, p.x, p.y, p.z);
        col.setXYZW(index, c.r, c.g, c.b, a);
      };
      for (const guard of state.guards) {
        if (
          guard.state === "down" ||
          guard.state === "grabbed" ||
          state.tick < guard.stunUntil
        )
          continue;
        const view = views.get(guard.id);
        if (!view) continue;
        const { range, cosHalf } = sbVision(state, guard),
          half = Math.acos(Math.max(-1, Math.min(1, cosHalf))),
          heading = Math.atan2(guard.fy, guard.fx);
        blocks.length = 0;
        for (const b of state.level.blocks) {
          const reach = range + Math.max(b.hw, b.hh);
          if (Math.abs(b.x - view.x) <= reach && Math.abs(b.y - view.y) <= reach)
            blocks.push(b);
        }
        const alert = guard.state === "alert",
          wary = guard.state === "suspicious" || guard.state === "search";
        color.setHex(alert ? 0xff1a1a : wary ? 0xffa53b : 0xffe27a);
        point(view.x, view.y, 0.022, origin);
        const sample = (ray: number, target: Vector3) => {
          const angle = heading - half + (2 * half * ray) / RAYS,
            dx = Math.cos(angle),
            dy = Math.sin(angle),
            reach = silentBladeRayReach(
              blocks,
              state.smokes,
              view.x,
              view.y,
              dx,
              dy,
              range,
            );
          return point(view.x + dx * reach, view.y + dy * reach, 0.022, target);
        };
        sample(0, pointA);
        for (let ray = 1; ray <= RAYS; ray++) {
          sample(ray, pointB);
          for (const p of [origin, pointA, pointB])
            vertex(p, color, alert ? 0.27 : 0.24);
          vertex(pointA, color, 0.8, true);
          vertex(pointB, color, 0.8, true);
          if (!alert && guard.suspicion > 0.02) {
            const share = Math.min(1, guard.suspicion);
            innerA.copy(pointA).sub(origin).multiplyScalar(share).add(origin);
            innerB.copy(pointB).sub(origin).multiplyScalar(share).add(origin);
            for (const p of [origin, innerA, innerB]) vertex(p, color, 0.24);
          }
          pointA.copy(pointB);
        }
        vertex(origin, color, 0.7, true);
        sample(0, pointA);
        vertex(pointA, color, 0.7, true);
        vertex(origin, color, 0.7, true);
        sample(RAYS, pointA);
        vertex(pointA, color, 0.7, true);
      }
      surfaces.setDrawRange(0, n);
      edges.setDrawRange(0, e);
      fill.visible = n > 0;
      lines.visible = e > 0;
      if (n) {
        positions.needsUpdate = colors.needsUpdate = true;
      }
      if (e) {
        linePositions.needsUpdate = lineColors.needsUpdate = true;
      }
    },
    dispose: () => {
      container.removeFromParent();
      surfaces.dispose();
      edges.dispose();
      fill.material.dispose();
      lines.material.dispose();
    },
  };
};
