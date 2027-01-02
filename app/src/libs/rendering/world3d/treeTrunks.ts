import { MathUtils, type Matrix4, type Vector3 } from "three";
import { clipFooting, type Footing, WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

const playerRadius = 0.22;
// Sample the edge of the destination hex once when broad crowns cover its centre.
const quarryPositions = Array.from({ length: 16 }, (_, i) => {
  const turn = (i * Math.PI) / 8;
  return clipFooting({
    x: Math.cos(turn) * WORLD_HEX_RADIUS,
    z: Math.sin(turn) * WORLD_HEX_RADIUS,
  });
});
// About 170 ms of steering at full sprint, with room for a shoulder past the bark.
export const sprintLookAhead = 6;
const shoulderRoom = 0.12;
export type SprintTrunk = {
  ahead: number;
  side: number;
  radius: number;
  clearance: number;
};

/** Ease the remaining lateral distance to zero at the trunk. For a late
 * start or a long frame, the tangent keeps the entire stride clear of bark. */
export const arcPastTrunk = (tree: SprintTrunk, stride: number, direction: number) => {
  const { ahead, side, radius } = tree;
  const remaining = MathUtils.smoothstep(ahead, 0, sprintLookAhead);
  const next = MathUtils.smoothstep(ahead - stride, 0, sprintLookAhead);
  const across = (tree.clearance + direction * side) * (1 - next / remaining);
  let angle = Math.atan2(across, stride);
  if (ahead <= stride + radius) {
    const tangent = Math.asin(Math.min(1, (radius + 0.001) / Math.hypot(ahead, side)));
    angle = Math.max(angle, tangent + Math.atan2(direction * side, ahead));
  }
  return direction * Math.min(angle, Math.PI / 2);
};

/** Sector roots translate without rotating. Keep feet clear of trunks without visiting foliage triangles. */
export const createTreeTrunks = (offset: Vector3) => {
  const trunks: { x: number; z: number; radius: number; top: number }[] = [];
  return {
    positions: trunks as readonly Footing[],
    add: (poses: Matrix4[], displayHeight: number) => {
      for (const { elements: m } of poses) {
        const height = displayHeight * Math.hypot(m[0], m[2]);
        trunks.push({
          x: m[12],
          z: m[14],
          radius: height * 0.04,
          top: m[13] + displayHeight * m[5],
        });
      }
    },
    /** Travel grazes the bark without steering around leaves. A fixed conversation
     * shot can switch shoulders instead, so reserve the crown's width as well. */
    cameraLimit: (target: Vector3, eye: Vector3, includeCanopy = false) => {
      const dx = eye.x - target.x,
        dz = eye.z - target.z;
      const length = Math.hypot(dx, dz);
      if (!length) return 1;
      const x = target.x - offset.x,
        z = target.z - offset.z;
      let limit = 1;
      for (const tree of trunks) {
        const tx = tree.x - x,
          tz = tree.z - z;
        const along = (tx * dx + tz * dz) / length;
        // Widen only the sightline. Starting under a crown must not skip the trunk.
        const clearance = along - (tree.radius + 0.12);
        if (clearance <= 0 || clearance >= length) continue;
        const side = Math.abs(tx * dz - tz * dx) / length;
        const margin = (includeCanopy ? tree.radius * 5 : tree.radius) + 0.12;
        if (side >= margin + 0.35) continue;
        const fraction = clearance / length;
        if (MathUtils.lerp(target.y, eye.y, fraction) > offset.y + tree.top) continue;
        // A trunk at the player's shoulder only needs the silhouette cue.
        // Pull the camera forward as the trunk approaches the lens.
        const weight =
          MathUtils.smoothstep(clearance, 0, 2.5) *
          (1 - MathUtils.smoothstep(side, margin, margin + 0.35));
        limit = Math.min(limit, MathUtils.lerp(1, fraction, weight));
      }
      return limit;
    },
    /** Support a descending player until their feet leave the trunk clearance
     * area. A jump that only just clears the crown can take several more steps. */
    crownHeight: (point: Footing) => {
      const x = point.x - offset.x,
        z = point.z - offset.z;
      let top: number | undefined;
      for (const tree of trunks) {
        if ((tree.x - x) ** 2 + (tree.z - z) ** 2 < (tree.radius + playerRadius) ** 2)
          top = Math.max(top ?? -Infinity, tree.top + offset.y);
      }
      return top;
    },
    /** Project onto the runner's heading so an off-centre approach favours the nearer side. */
    sprintTrunk: (from: Footing, dx: number, dz: number, nearest?: SprintTrunk) => {
      const x = from.x - offset.x,
        z = from.z - offset.z;
      for (const tree of trunks) {
        const tx = tree.x - x,
          tz = tree.z - z;
        const ahead = tx * dx + tz * dz;
        if (ahead <= 0 || ahead >= (nearest?.ahead ?? sprintLookAhead)) continue;
        const side = tz * dx - tx * dz;
        const radius = tree.radius + playerRadius;
        const clearance = radius + shoulderRoom;
        if (Math.abs(side) < clearance) nearest = { ahead, side, radius, clearance };
      }
      return nearest;
    },
    blocksStep: (from: Footing, to: Footing, feet?: number) => {
      const dx = to.x - from.x,
        dz = to.z - from.z;
      const length = dx * dx + dz * dz;
      if (!length) return false;
      const x = from.x - offset.x,
        z = from.z - offset.z;
      for (const tree of trunks) {
        const tx = tree.x - x,
          tz = tree.z - z;
        if (feet !== undefined && feet >= tree.top + offset.y) continue;
        const along = tx * dx + tz * dz;
        if (along <= 0) continue;
        const t = Math.min(1, along / length);
        if ((tx - dx * t) ** 2 + (tz - dz * t) ** 2 < (tree.radius + playerRadius) ** 2)
          return true;
      }
      return false;
    },
    standingOffset: (point: Footing, target: Footing, approach?: Footing | null) => {
      const originX = point.x - offset.x,
        originZ = point.z - offset.z;
      // The low branches of a cedar reach beyond its camera collision
      // volume. Pick the widest gap, regardless of scenery load order.
      if (approach && target.x === 0 && target.z === 0) {
        const clearance = (foot: Footing) => {
          const x = point.x + foot.x - approach.x;
          const z = point.z + foot.z - approach.z;
          const length = x * x + z * z;
          let gap = Infinity;
          for (const tree of trunks) {
            const dx = originX + foot.x - tree.x;
            const dz = originZ + foot.z - tree.z;
            const margin = Math.min(3, tree.radius * 10 + 0.55);
            gap = Math.min(gap, (dx * dx + dz * dz) / (margin * margin));
            // An open patch behind the hunter's nearest trunk still hides the animal.
            const along = dx * x + dz * z;
            if (along > 0 && along < length) {
              const cross = dz * x - dx * z;
              gap = Math.min(
                gap,
                (cross * cross) / (length * (tree.radius + 0.6) ** 2),
              );
            }
          }
          return gap;
        };
        let best = target;
        let space = clearance(target);
        if (space >= 1) return target;
        for (const candidate of quarryPositions) {
          const gap = clearance(candidate);
          if (gap > space) {
            best = candidate;
            space = gap;
          }
        }
        return best;
      }
      const x = originX + target.x,
        z = originZ + target.z;
      for (const tree of trunks) {
        const dx = x - tree.x,
          dz = z - tree.z,
          margin = tree.radius + playerRadius + 0.01;
        if (dx * dx + dz * dz >= margin * margin) continue;
        const angle = Math.atan2(dz, dx);
        return clipFooting({
          x: target.x - dx + Math.cos(angle) * margin,
          z: target.z - dz + Math.sin(angle) * margin,
        });
      }
      return target;
    },
  };
};
