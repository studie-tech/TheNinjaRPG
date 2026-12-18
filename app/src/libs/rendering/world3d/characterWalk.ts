import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from "three";
import { characterGroundNode } from "@/libs/rendering/world3d/characterGroundContact";
import type { TravelGait } from "@/libs/rendering/world3d/humanMotion";
import type { CharacterBody } from "@/validators/characterSprites";

// Ground travel per cycle, measured between consecutive plants of the same foot.
const strides = {
  male: { walk: 1.31006, jog: 2.32011, sprint: 3.40015 },
  female: { walk: 1.25252, jog: 2.21821, sprint: 3.25083 },
};
export const travelGait = (speed: number, previous: TravelGait): TravelGait => {
  if (speed > (previous === "sprint" ? 4.08 : 4.55)) return "sprint";
  if (speed > (previous === "walk" ? 1.94 : 1.62)) return "jog";
  return "walk";
};

export const characterWalkCycles = (
  distance: number,
  scale: number,
  seconds = Infinity,
  body?: CharacterBody,
  gait: TravelGait = "walk",
) =>
  scale > 0
    ? Math.min(
        distance / ((body ? strides[body][gait] : 1.54) * scale),
        2.4 * Math.max(0, seconds),
      )
    : 0;

/** Follow the shortest arc, including turns across the ±π seam and interrupted turns. */
export const createTravelTurn = () => {
  let target: number | undefined;
  let start = 0;
  let arc = 0;
  return (root: Object3D, yaw: number, now: number, snap: boolean) => {
    if (snap || target === undefined) {
      arc = 0;
    } else if (
      target !== yaw &&
      Math.abs(Math.atan2(Math.sin(yaw - target), Math.cos(yaw - target))) > 0.18
    ) {
      // Small steering changes follow the camera without restarting an ease
      // on every frame. Larger changes begin at the pose currently displayed.
      if (arc)
        root.rotation.y = target - arc * (1 - MathUtils.smoothstep(now - start, 0, 80));
      const delta = yaw - root.rotation.y;
      arc = Math.atan2(Math.sin(delta), Math.cos(delta));
      start = now;
    }
    target = yaw;
    if (arc && now < start + 80) {
      root.rotation.y = yaw - arc * (1 - MathUtils.smoothstep(now - start, 0, 80));
      return true;
    }
    arc = 0;
    root.rotation.y = yaw;
    return false;
  };
};

/** Blend the displayed skeleton, including secondary cloth joints, across short travel starts and stops. */
export const createTravelPose = () => {
  let walking: boolean | TravelGait | undefined;
  let transition: ReturnType<typeof capturePose> | undefined;
  return (
    root: Object3D,
    walk: boolean | TravelGait,
    now: number,
    reduced: boolean,
    sample: () => boolean,
    blendMs = 90,
  ) => {
    const next =
      !reduced && walking !== undefined && walking !== walk
        ? capturePose(root, now, blendMs)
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

const capturePose = (root: Object3D, start: number, duration: number) => {
  let layout = root.children[0];
  let joints: {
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
  const findFeet = () => joints.filter(({ bone }) => /^foot-?1$/.test(bone.name));
  let feet = findFeet();
  const point = new Vector3();
  return {
    restore: () => {
      for (const j of joints) {
        j.bone.position.copy(j.target);
        j.bone.quaternion.copy(j.orientation);
      }
    },
    apply: (now: number) => {
      if (!joints.length || now >= start + duration) return false;
      // A zoom can replace the rig between samples. Carry the starting pose
      // across shared joints and leave detail-specific decorations untouched.
      if (layout !== root.children[0]) {
        layout = root.children[0];
        const byName = new Map<string, Object3D>();
        layout?.traverse((bone) => {
          if (bone.name && (bone instanceof Bone || bone.name === characterGroundNode))
            byName.set(bone.name, bone);
        });
        joints = joints.filter((joint) => {
          const replacement = byName.get(joint.bone.name);
          if (!replacement) return false;
          joint.bone = replacement;
          return true;
        });
        if (!joints.length) return false;
        feet = findFeet();
      }
      const weight = 1 - MathUtils.smoothstep(now - start, 0, duration);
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

// During a blend, clear the lower corner of the shoe using its bind height.
const clearTravelSole = (root: Object3D, bone: Object3D, point: Vector3) => {
  const ankle =
      typeof bone.userData.soleHeight === "number" ? bone.userData.soleHeight : 0.09,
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
