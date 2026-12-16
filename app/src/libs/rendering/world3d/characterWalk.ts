import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from "three";
import { characterGroundNode } from "@/libs/rendering/world3d/characterGroundContact";

// The planted sole travels 1.54 world units per loop on the shared walk clip at unit scale.
export const characterWalkCycles = (distance: number, scale: number) =>
  scale > 0 ? distance / (1.54 * scale) : 0;

/** Blend the displayed skeleton, including secondary cloth joints, across short travel starts and stops. */
export const createTravelPose = () => {
  let walking: boolean | undefined;
  let transition: ReturnType<typeof capturePose> | undefined;
  return (
    root: Object3D,
    walk: boolean,
    now: number,
    reduced: boolean,
    sample: () => boolean,
  ) => {
    const next =
      !reduced && walking !== undefined && walking !== walk
        ? capturePose(root, now)
        : undefined;
    // The mixer skips unchanged tracks. Restore the exact sample before it advances.
    transition?.restore();
    if (reduced) transition = undefined;
    if (sample()) {
      walking = walk;
      if (next) transition = next;
    }
    if (transition && !transition.apply(now)) transition = undefined;
    return !!transition;
  };
};

const capturePose = (root: Object3D, start: number) => {
  const layout = root.children[0];
  const joints: {
    bone: Object3D;
    from: Vector3;
    rotation: Quaternion;
    target: Vector3;
    orientation: Quaternion;
  }[] = [];
  layout?.traverse((bone) => {
    if (bone instanceof Bone || bone.name === characterGroundNode) {
      joints.push({
        bone,
        from: bone.position.clone(),
        rotation: bone.quaternion.clone(),
        target: new Vector3(),
        orientation: new Quaternion(),
      });
    }
  });
  const feet = joints.filter(({ bone }) => /^foot-?1$/.test(bone.name));
  const point = new Vector3();
  return {
    restore: () => {
      for (const j of joints) {
        j.bone.position.copy(j.target);
        j.bone.quaternion.copy(j.orientation);
      }
    },
    apply: (now: number) => {
      if (!joints.length || layout !== root.children[0] || now >= start + 90)
        return false;
      const weight = 1 - MathUtils.smoothstep(now - start, 0, 90);
      for (const j of joints) {
        j.target.copy(j.bone.position);
        j.orientation.copy(j.bone.quaternion);
        j.bone.position.lerp(j.from, weight);
        j.bone.quaternion.slerp(j.rotation, weight);
      }
      if (now > start) {
        for (const { bone } of feet) clearTravelSole(root, bone, point);
      }
      return true;
    },
  };
};

// In the fitted rig the ankle pivot sits 9 cm above the sole. Clamp the pitch
// before the knee lifts, then clear the low corner of the shoe on tilted feet.
const clearTravelSole = (root: Object3D, bone: Object3D, point: Vector3) => {
  const ankle = 0.09,
    toe = 0.19,
    heel = 0.08,
    halfWidth = 0.07;
  const height = root.worldToLocal(bone.getWorldPosition(point)).y;
  const forward = -point.set(0, 0, 1).transformDirection(bone.matrixWorld).y;
  const limit = MathUtils.clamp((height - ankle) / toe, 0, 1);
  if (forward > limit) bone.rotateX(Math.asin(limit) - Math.asin(forward));
  const roll = Math.abs(point.set(1, 0, 0).transformDirection(bone.matrixWorld).y);
  const tilt = Math.min(forward, limit);
  const lift = ankle + halfWidth * roll + Math.max(toe * tilt, -heel * tilt) - height;
  if (lift > 0 && bone.parent) {
    root.worldToLocal(bone.getWorldPosition(point));
    point.y += lift;
    bone.position.copy(bone.parent.worldToLocal(root.localToWorld(point)));
  }
};
