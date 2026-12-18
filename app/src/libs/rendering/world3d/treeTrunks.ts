import { type Matrix4, Object3D, type Vector3 } from "three";
import { clipFooting, type Footing } from "@/libs/sector-map/footing";

/** Sector roots translate without rotating. Use the same trunk cylinders for
 * footing and camera clearance without visiting foliage triangles. */
export const createTreeTrunks = (offset: Vector3) => {
  const trunks: { x: number; z: number; radius: number; base: number; top: number }[] =
    [];
  const obstacle = new Object3D();
  obstacle.raycast = (raycaster, hits) => {
    const { origin, direction } = raycaster.ray;
    const a = direction.x ** 2 + direction.z ** 2;
    if (a < 1e-8) return;
    let nearest = Infinity;
    for (const tree of trunks) {
      const x = origin.x - offset.x - tree.x,
        z = origin.z - offset.z - tree.z;
      const b = x * direction.x + z * direction.z;
      if (b >= 0) continue;
      const discriminant = b * b - a * (x * x + z * z - tree.radius ** 2);
      if (discriminant < 0) continue;
      const distance = (-b - Math.sqrt(discriminant)) / a;
      if (distance < raycaster.near || distance > raycaster.far || distance >= nearest)
        continue;
      const y = origin.y - offset.y + direction.y * distance;
      if (y >= tree.base && y <= tree.top) nearest = distance;
    }
    if (Number.isFinite(nearest))
      hits.push({
        distance: nearest,
        point: direction.clone().multiplyScalar(nearest).add(origin),
        object: obstacle,
      });
  };
  return {
    obstacle,
    add: (poses: Matrix4[], displayHeight: number) => {
      for (const { elements: m } of poses) {
        const height = displayHeight * Math.hypot(m[0], m[2]);
        trunks.push({
          x: m[12],
          z: m[14],
          base: m[13],
          top: m[13] + height * 0.78,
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
