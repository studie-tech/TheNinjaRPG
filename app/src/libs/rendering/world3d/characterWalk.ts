import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from "three";
import { characterGroundNode } from "@/libs/rendering/world3d/characterGroundContact";
import type { TravelGait } from "@/libs/rendering/world3d/humanMotion";
import type { CharacterBody } from "@/validators/characterSprites";

// Ground travel per cycle, measured between consecutive plants of the same foot.
const strides = {
  male: { walk: 1.31006, jog: 2.48011, sprint: 3.34015 },
  female: { walk: 1.25252, jog: 2.37119, sprint: 3.19346 },
};
export type TravelStride = {
  gait: TravelGait;
  blend?: { gait: TravelGait; weight: number };
};

const walk: TravelStride = { gait: "walk" };
const jog: TravelStride = { gait: "jog" };
const sprint: TravelStride = { gait: "sprint" };

/** Adjacent clips share a footfall phase. Use the same weights for the pose and its ground distance. */
export const travelStride = (speed: number): TravelStride => {
  if (speed <= 1.4) return walk;
  if (speed < 3.1)
    return {
      gait: "walk",
      blend: { gait: "jog", weight: MathUtils.smoothstep(speed, 1.4, 3.1) },
    };
  if (speed <= 3.85) return jog;
  if (speed < 5)
    return {
      gait: "jog",
      blend: { gait: "sprint", weight: MathUtils.smoothstep(speed, 3.85, 5) },
    };
  return sprint;
};

/** Interpolating bent knees lengthens the supporting leg by up to 17 mm
 * between walking and jogging. Ease it off the ground through toe-off. */
export const walkBlendLift = (phase: number, weight: number) => {
  const step = (phase * 2) % 1;
  const support =
    1 - MathUtils.smoothstep(step, 0.04, 0.17) + MathUtils.smoothstep(step, 0.38, 1);
  return 0.017 * support * 4 * weight * (1 - weight);
};

export const characterWalkCycles = (
  distance: number,
  scale: number,
  seconds = Infinity,
  body?: CharacterBody,
  { gait, blend }: TravelStride = walk,
) => {
  if (scale <= 0) return 0;
  let length = body ? strides[body][gait] : 1.54;
  if (body && blend)
    length = MathUtils.lerp(length, strides[body][blend.gait], blend.weight);
  return Math.min(distance / (length * scale), 2.4 * Math.max(0, seconds));
};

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

/** Steer the local rig from displayed velocity. Keep the feet on the ground while
 * the upper body banks and looks into the turn. Additive angles never enter the mixer. */
export const createTravelSteering = () => {
  let layout: Object3D | undefined,
    spine: Object3D | undefined,
    head: Object3D | undefined;
  const back = new Quaternion(),
    gaze = new Quaternion();
  let bank = 0,
    lead = 0,
    pitch = 0,
    speed = 0;
  return {
    restore: () => {
      if (spine) spine.quaternion.copy(back);
      if (head) head.quaternion.copy(gaze);
    },
    apply: (root: Object3D, yaw: number, pace: number, delta: number) => {
      if (layout !== root.children[0]) {
        layout = root.children[0];
        spine = layout?.getObjectByName("spine");
        head = layout?.getObjectByName("head");
      }
      const difference = yaw - root.rotation.y;
      const arc = Math.atan2(Math.sin(difference), Math.cos(difference));
      const step = MathUtils.clamp(
        arc * -Math.expm1(-24 * delta),
        -15 * delta,
        15 * delta,
      );
      const turning = Math.abs(arc - step) > 0.003;
      root.rotation.y = turning ? root.rotation.y + step : yaw;
      const rate = delta > 0 ? step / delta : 0;
      const acceleration = delta > 0 ? (pace - speed) / delta : 0;
      speed = pace;
      bank = MathUtils.damp(
        bank,
        -MathUtils.clamp(rate * pace * 0.006, -0.18, 0.18),
        14,
        delta,
      );
      lead = MathUtils.damp(lead, MathUtils.clamp(arc * 0.52, -0.42, 0.42), 22, delta);
      pitch = MathUtils.damp(
        pitch,
        MathUtils.clamp(acceleration * 0.005, -0.09, 0.13),
        14,
        delta,
      );
      const leaning = Math.abs(bank) + Math.abs(lead) + Math.abs(pitch) > 0.001;
      if (!leaning) bank = lead = pitch = 0;
      if (spine) {
        back.copy(spine.quaternion);
        spine
          .rotateX(pitch)
          .rotateZ(bank)
          .rotateY(lead * 0.32);
      }
      if (head) {
        gaze.copy(head.quaternion);
        head
          .rotateY(lead * 0.68)
          .rotateZ(-bank * 0.7)
          .rotateX(-pitch * 0.66);
      }
      return turning || leaning;
    },
  };
};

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
