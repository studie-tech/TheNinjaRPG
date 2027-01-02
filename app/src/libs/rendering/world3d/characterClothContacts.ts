import type { Bone, BufferGeometry, Object3D, Skeleton } from "three";
import { Box3, Matrix4, Ray, Triangle, Vector3 } from "three";

/**
 * Fit a bounded set of bone-local body volumes from bind-space body and solid outfit
 * geometry. Contacts are sampled with the pose, so crowds bake them once rather
 * than running collision detection for every visible instance.
 */
export const createCharacterClothContacts = (
  root: Object3D,
  meshes: readonly { geometry: BufferGeometry; skeleton: Skeleton }[],
) => {
  const volumes = new Map<
      Bone,
      {
        bone: Bone;
        box: Box3;
        restInverse: Matrix4;
        inverse: Matrix4;
        unit: number;
        world: Box3;
        padding: number;
      }
    >(),
    point = new Vector3();
  for (const { geometry, skeleton } of meshes) {
    const positions = geometry.getAttribute("position"),
      indices = geometry.index;
    for (const [jointsName, weightsName] of [
      ["skinIndex", "skinWeight"],
      ["skinIndex1", "skinWeight1"],
    ] as const) {
      const joints = geometry.getAttribute(jointsName),
        weights = geometry.getAttribute(weightsName);
      if (!joints || !weights) continue;
      for (let i = 0; i < (indices?.count ?? positions.count); i++) {
        const vertex = indices?.getX(i) ?? i;
        for (let component = 0; component < weights.itemSize; component++) {
          if (weights.getComponent(vertex, component) < 0.25) continue;
          let bone = skeleton.bones[joints.getComponent(vertex, component)];
          // Twist and finger weights belong to anatomy; animated fabric must not inflate its rigid volume.
          while (bone && !bone.userData.characterCloth && !bodyJoint.test(bone.name))
            bone = bone.parent?.type === "Bone" ? (bone.parent as Bone) : undefined;
          if (!bone || bone.userData.characterCloth) continue;
          let volume = volumes.get(bone);
          if (!volume) {
            volume = {
              bone,
              box: new Box3(),
              restInverse: bone.matrixWorld.clone().invert().multiply(root.matrixWorld),
              inverse: new Matrix4(),
              unit: 1,
              world: new Box3(),
              padding: 1,
            };
            volumes.set(bone, volume);
          }
          point.fromBufferAttribute(positions, vertex).applyMatrix4(volume.restInverse);
          volume.box.expandByPoint(point);
        }
      }
    }
  }
  const entries = [...volumes.values()],
    start = new Vector3(),
    end = new Vector3(),
    direction = new Vector3(),
    hit = new Vector3(),
    center = new Vector3(),
    extent = new Vector3(),
    box = new Box3(),
    ray = new Ray(),
    scale = new Vector3(),
    face = new Triangle(),
    faceBounds = new Box3(),
    faceNormal = new Vector3(),
    previousCenter = new Vector3(),
    relative = new Triangle(),
    edges = [new Vector3(), new Vector3(), new Vector3()],
    axes = [
      new Vector3(1, 0, 0),
      new Vector3(0, 1, 0),
      new Vector3(0, 0, 1),
      faceNormal,
      ...Array.from({ length: 9 }, () => new Vector3()),
    ],
    correction = new Vector3(),
    barycentric = new Vector3(),
    surfaceHit = { correction, barycentric };
  return {
    /** Bind fitted volumes to a private sampling rig while retaining their immutable rest-space bounds. */
    bind: (rig: Object3D) => {
      for (const entry of entries) {
        const bone = rig.getObjectByName(entry.bone.name);
        if (bone?.type !== "Bone")
          throw new Error("Cloth contact joint is unavailable");
        entry.bone = bone as Bone;
      }
    },
    update: () => {
      for (const entry of entries) {
        entry.inverse.copy(entry.bone.matrixWorld).invert();
        scale.setFromMatrixScale(entry.bone.matrixWorld);
        entry.unit = Math.min(scale.x, scale.y, scale.z);
        entry.padding = scale.length() / entry.unit;
        entry.world.copy(entry.box).applyMatrix4(entry.bone.matrixWorld);
      }
    },
    /** Resolve body contact within a fabric face, where a limb can pass between its control vertices. */
    projectTriangle: (triangle: Triangle, previous: Triangle, radius: number) => {
      faceBounds
        .makeEmpty()
        .expandByPoint(triangle.a)
        .expandByPoint(triangle.b)
        .expandByPoint(triangle.c);
      for (const entry of entries) {
        const { min, max } = entry.world,
          margin = radius * entry.padding;
        if (
          faceBounds.max.x < min.x - margin ||
          faceBounds.min.x > max.x + margin ||
          faceBounds.max.y < min.y - margin ||
          faceBounds.min.y > max.y + margin ||
          faceBounds.max.z < min.z - margin ||
          faceBounds.min.z > max.z + margin
        )
          continue;
        face.copy(triangle);
        face.a.applyMatrix4(entry.inverse);
        face.b.applyMatrix4(entry.inverse);
        face.c.applyMatrix4(entry.inverse);
        box.copy(entry.box).expandByScalar(radius / entry.unit);
        if (!box.intersectsTriangle(face)) continue;
        face.getNormal(faceNormal);
        if (faceNormal.lengthSq() < 1e-10) continue;
        box.getCenter(center);
        box.getSize(extent).multiplyScalar(0.5);
        relative.copy(face);
        for (const point of [relative.a, relative.b, relative.c]) point.sub(center);
        previous.getMidpoint(previousCenter).applyMatrix4(entry.inverse).sub(center);
        edges[0]!.subVectors(relative.b, relative.a);
        edges[1]!.subVectors(relative.c, relative.b);
        edges[2]!.subVectors(relative.a, relative.c);
        for (const [index, edge] of edges.entries()) {
          axes[4 + index * 3]!.set(0, -edge.z, edge.y);
          axes[5 + index * 3]!.set(edge.z, 0, -edge.x);
          axes[6 + index * 3]!.set(-edge.y, edge.x, 0);
        }
        // Box3 exposes SAT overlap, not penetration. Retain its complete separating
        // axes so a small corner contact does not eject a whole fabric plane.
        let minimum = Infinity;
        for (const axis of axes) {
          const length = axis.length();
          if (length < 1e-8) continue;
          axis.divideScalar(length);
          const reach =
              Math.abs(axis.x) * extent.x +
              Math.abs(axis.y) * extent.y +
              Math.abs(axis.z) * extent.z,
            a = axis.dot(relative.a),
            b = axis.dot(relative.b),
            c = axis.dot(relative.c),
            prior = axis.dot(previousCenter),
            side = prior === 0 ? (a + b + c < 0 ? -1 : 1) : prior < 0 ? -1 : 1,
            depth = side > 0 ? reach - Math.min(a, b, c) : reach + Math.max(a, b, c);
          if (depth < minimum) {
            minimum = depth;
            correction.copy(axis).multiplyScalar(side * (depth + 0.0001));
          }
        }
        if (!Number.isFinite(minimum)) continue;
        // This is a translation of the finite face, shared by its movable corners.
        barycentric.setScalar(1 / 3);
        direction.copy(center).applyMatrix4(entry.bone.matrixWorld);
        correction.add(center).applyMatrix4(entry.bone.matrixWorld).sub(direction);
        return surfaceHit;
      }
      return undefined;
    },
    /** Sweep from the unbent pose so a link cannot tunnel through the back and emerge beneath the torso. */
    project: (
      from: Vector3,
      to: Vector3,
      rest: Vector3,
      radius: number,
      continuous = false,
    ) => {
      // A few overlapping limb volumes can meet at a joint; bounded passes resolve their union.
      for (let pass = 0; pass < 3; pass++) {
        let changed = false;
        for (const entry of entries) {
          // Reject disjoint sweeps before transforming points into a limb's local space.
          // The padding bounds all three local expansion axes after rotation and scale.
          const { min, max } = entry.world,
            margin = radius * entry.padding;
          if (
            Math.max(from.x, to.x) < min.x - margin ||
            Math.min(from.x, to.x) > max.x + margin ||
            Math.max(from.y, to.y) < min.y - margin ||
            Math.min(from.y, to.y) > max.y + margin ||
            Math.max(from.z, to.z) < min.z - margin ||
            Math.min(from.z, to.z) > max.z + margin
          )
            continue;
          box.copy(entry.box).expandByScalar(radius / entry.unit);
          start.copy(from).applyMatrix4(entry.inverse);
          end.copy(to).applyMatrix4(entry.inverse);
          if (box.containsPoint(start)) {
            // Escape on the garment's authored side, rather than through whichever face is nearest.
            direction
              .copy(rest)
              .applyMatrix4(entry.restInverse)
              .sub(box.getCenter(center));
            if (continuous) {
              // At a fixed step the previous point entered through a nearby face as the body moved.
              // Preserve that side instead of sending it across the torso to its bind-pose side.
              let face = 0,
                nearest = Infinity;
              for (let axis = 0; axis < 3; axis++) {
                const value = start.getComponent(axis),
                  low = value - box.min.getComponent(axis),
                  high = box.max.getComponent(axis) - value;
                if (low < nearest) {
                  nearest = low;
                  face = axis * 2;
                }
                if (high < nearest) {
                  nearest = high;
                  face = axis * 2 + 1;
                }
              }
              direction
                .set(0, 0, 0)
                .setComponent(Math.floor(face / 2), face % 2 ? 1 : -1);
            }
            if (direction.lengthSq() < 1e-12) continue;
            direction.normalize();
            if (
              !box.containsPoint(end) &&
              extent.copy(end).sub(center).dot(direction) > 0
            )
              continue;
            const distance = box.getSize(extent).length() * 2 + end.distanceTo(center);
            ray.set(
              hit.copy(end).addScaledVector(direction, distance),
              direction.negate(),
            );
            if (!ray.intersectBox(box, hit)) continue;
          } else {
            direction.copy(end).sub(start);
            const distance = direction.length();
            if (distance < 1e-8) continue;
            ray.set(start, direction.divideScalar(distance));
            if (!ray.intersectBox(box, hit) || hit.distanceTo(start) > distance)
              continue;
          }
          // A small outward bias prevents numerical surface contacts being classified inside next pass.
          hit.addScaledVector(ray.direction, -0.0001);
          to.copy(hit).applyMatrix4(entry.bone.matrixWorld);
          changed = true;
        }
        if (!changed) break;
      }
    },
  };
};

const bodyJoint =
  /^(pelvis|spine_0[123]|neck_01|head|clavicle_[lr]|(?:upperarm|lowerarm|hand|thigh|calf|foot|ball)_[lr]|kneeAttach_[lr])$/;
