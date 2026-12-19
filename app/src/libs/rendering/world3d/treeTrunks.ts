import type { Matrix4, Vector3 } from "three";
import { clipFooting, type Footing } from "@/libs/sector-map/footing";

/** Sector roots translate without rotating. Keep feet clear of trunks without visiting foliage triangles. */
export const createTreeTrunks = (offset: Vector3) => {
  const trunks: { x: number; z: number; radius: number }[] = [];
  return {
    add: (poses: Matrix4[], displayHeight: number) => {
      for (const { elements: m } of poses) {
        const height = displayHeight * Math.hypot(m[0], m[2]);
        trunks.push({
          x: m[12],
          z: m[14],
          radius: height * 0.04,
        });
      }
    },
    blocksStep: (from: Footing, to: Footing) => {
      const x = to.x - offset.x,
        z = to.z - offset.z;
      for (const tree of trunks) {
        const distance = (x - tree.x) ** 2 + (z - tree.z) ** 2;
        if (
          distance < (tree.radius + 0.22) ** 2 &&
          distance <
            (from.x - offset.x - tree.x) ** 2 + (from.z - offset.z - tree.z) ** 2
        )
          return true;
      }
      return false;
    },
    standingOffset: (point: Footing, target: Footing) => {
      const x = point.x - offset.x + target.x,
        z = point.z - offset.z + target.z;
      for (const tree of trunks) {
        const dx = x - tree.x,
          dz = z - tree.z,
          margin = tree.radius + 0.23;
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
