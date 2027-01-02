import { Bone, MathUtils, type Object3D, Quaternion, Vector3 } from "three";
import { characterGroundNode } from "@/libs/rendering/world3d/characterGroundContact";
import type { TravelGait } from "@/libs/rendering/world3d/humanMotion";
import type { CharacterBody } from "@/validators/characterSprites";

// Ground travel per cycle, measured between consecutive plants of the same foot.
export const humanStrideLengths = {
  male: { walk: 1.37244, jog: 2.69911, sprint: 3.40044 },
  female: { walk: 1.31205, jog: 2.58034, sprint: 3.25081 },
};
export type StrideLengths = Record<TravelGait, number>;
export const MAX_STRIDE_CYCLES_PER_SECOND = 2.4;
export type TravelStride = {
  gait: TravelGait;
  sweep?: number;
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

/** Let the arms trail acceleration by about one stride. Reversing the input
 * continues from the displayed reach, even during a short burst of speed. */
export const sprintSweep = (reach: number, speed: number, seconds: number) => {
  const target = MathUtils.smoothstep(speed, 5, 12);
  return reach + MathUtils.clamp(target - reach, -seconds / 0.32, seconds / 0.46);
};

/** Blending joint rotations can extend the supporting leg. The correction
 * peaks halfway between the two poses and vanishes on either source clip. */
export const strideBlendLift = (gait: TravelGait, weight: number) => {
  const lift = gait === "walk" ? 0.0075 : gait === "jog" ? 0.0022 : 0;
  return lift * 4 * weight * (1 - weight);
};

/** Convert travel distance to animation cycles using body scale, gait and the available movement time. */
export const characterWalkCycles = (
  distance: number,
  scale: number,
  seconds = Infinity,
  body?: CharacterBody,
  { gait, blend }: TravelStride = walk,
  lengths: StrideLengths | undefined = body && humanStrideLengths[body],
) => {
  if (scale <= 0) return 0;
  let length = lengths?.[gait] ?? 1.54;
  if (lengths && blend)
    length = MathUtils.lerp(length, lengths[blend.gait], blend.weight);
  return Math.min(
    distance / (length * scale),
    MAX_STRIDE_CYCLES_PER_SECOND * Math.max(0, seconds),
  );
};

/** Follow the shortest arc, including turns across the ±π seam and interrupted turns. */
export const createTravelTurn = () => {
  let target: number | undefined;
  let start = 0;
  let arc = 0;
  return (
    root: Object3D,
    yaw: number,
    now: number,
    snap: boolean,
    duration = 80,
    minimumArc = 0.18,
  ) => {
    if (snap || target === undefined) {
      arc = 0;
    } else if (
      target !== yaw &&
      Math.abs(Math.atan2(Math.sin(yaw - target), Math.cos(yaw - target))) > minimumArc
    ) {
      // Small steering changes follow the camera without restarting an ease
      // on every frame. Larger changes begin at the pose currently displayed.
      if (arc)
        root.rotation.y =
          target - arc * (1 - MathUtils.smoothstep(now - start, 0, duration));
      const delta = yaw - root.rotation.y;
      arc = Math.atan2(Math.sin(delta), Math.cos(delta));
      start = now;
    }
    target = yaw;
    if (arc && now < start + duration) {
      root.rotation.y =
        yaw - arc * (1 - MathUtils.smoothstep(now - start, 0, duration));
      return true;
    }
    arc = 0;
    root.rotation.y = yaw;
    return false;
  };
};

/** Step around the stationary actor's centre. The leading foot opens into
 * the turn, then the trailing foot catches up while the first bears weight.
 * Restore the mixer sample before the next frame, including interrupted turns.
 */
export const bindIdlePivot = (root: Object3D) => {
  const head = root.getObjectByName("Head");
  const hips = root.getObjectByName("Hips");
  if (!hips || !head) return;
  const legs = ["Left", "Right"].flatMap((side) => {
    const foot = hips.getObjectByName(`${side}Foot`);
    const knee = foot?.parent,
      thigh = knee?.parent;
    if (!foot || !knee || !thigh || thigh.parent !== hips) return [];
    return [{ foot, knee, thigh }];
  });
  if (legs.length !== 2) return;
  const joints = [
    head,
    ...legs.flatMap(({ thigh, knee, foot }) => [thigh, knee, foot]),
  ].map((bone) => ({ bone, base: new Quaternion() }));
  const axis = new Vector3(),
    origin = new Vector3(),
    ankle = new Vector3(),
    target = new Vector3();
  const turn = new Quaternion(),
    sole = new Quaternion(),
    correction = new Quaternion();
  let active = false;
  return {
    restore() {
      if (!active) return;
      for (const { bone, base } of joints) bone.quaternion.copy(base);
      active = false;
    },
    apply(
      arc: number,
      phase: number,
      bodyAngle = arc * MathUtils.smoothstep(phase, 0, 1),
    ) {
      if (phase <= 0 || phase >= 1) return;
      for (const { bone, base } of joints) base.copy(bone.quaternion);
      active = true;
      const strength = Math.min(1, Math.abs(arc) / 0.85);
      head.rotateY(arc * 0.24 * Math.sin(Math.PI * phase));
      // Work in hip space. Only rotations change, so limb lengths, equipment
      // sockets and the actor's collision centre stay fixed.
      axis.set(0, 1, 0).applyQuaternion(turn.copy(hips.quaternion).invert());
      origin.copy(hips.position).applyQuaternion(turn);
      const lead = arc > 0 ? 0 : 1;
      for (const [index, { thigh, knee, foot }] of legs.entries()) {
        const first = index === lead;
        const t = MathUtils.clamp(phase * 2 - (first ? 0 : 1), 0, 1);
        const lift = strength * Math.sin(Math.PI * t) ** 2;
        const angle = arc * MathUtils.smoothstep(t, 0, 1) - bodyAngle;
        turn.setFromAxisAngle(axis, angle);
        const upper = thigh.quaternion,
          lower = knee.quaternion;
        // Hold the support ankle in place as the hips turn. Flex the other
        // knee and aim the shortened leg along the arc without tipping the shoe.
        target
          .copy(foot.position)
          .applyQuaternion(lower)
          .add(knee.position)
          .applyQuaternion(upper)
          .add(thigh.position)
          .add(origin)
          .applyQuaternion(turn)
          .sub(origin)
          .sub(thigh.position);
        sole.copy(turn).multiply(upper).multiply(lower).multiply(foot.quaternion);
        upper.premultiply(turn);
        knee.rotateX(0.42 * lift);
        ankle
          .copy(foot.position)
          .applyQuaternion(lower)
          .add(knee.position)
          .applyQuaternion(upper);
        upper.premultiply(
          correction.setFromUnitVectors(ankle.normalize(), target.normalize()),
        );
        foot.quaternion.copy(upper).multiply(lower).invert().multiply(sole);
      }
    },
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

export type DrawGrip = "right" | "both";

/** Blend the displayed skeleton, including secondary cloth joints, when the movement or action changes. */
export const createTravelPose = (outgoing?: Object3D, grip?: DrawGrip) => {
  // A new grip rebinds the mixer on the same bones. Save the visible pose
  // before the old mixer restores bind transforms and start easing at paint.
  let initial = outgoing ? capturePose(outgoing, grip) : undefined;
  let previous: string | boolean | undefined;
  let transition: ReturnType<typeof capturePose> | undefined;
  return (
    root: Object3D,
    state: string | boolean,
    now: number,
    reduced: boolean,
    sample: () => boolean,
    blendMs = 90,
  ) => {
    const next =
      !reduced && (initial || (previous !== undefined && previous !== state))
        ? (initial ?? capturePose(root))
        : undefined;
    initial = undefined;
    // The mixer skips unchanged tracks. Restore the exact sample before it advances.
    transition?.restore();
    if (reduced) transition = undefined;
    if (sample()) {
      previous = state;
      if (next) transition = next;
    }
    if (transition && !transition.apply(now, blendMs)) transition = undefined;
    return !!transition;
  };
};

const capturePose = (root: Object3D, grip?: DrawGrip) => {
  let start: number | undefined;
  let duration: number | undefined;
  let layout = root.children[0];
  let joints: {
    bone: Object3D;
    from: Vector3;
    rotation: Quaternion;
    target: Vector3;
    orientation: Quaternion;
  }[] = [];
  layout?.traverse((bone) => {
    // The blade is already seated in the palm on the first frame after a
    // draw. Keep the incoming grasp while the wrist eases into position.
    if (
      grip &&
      (grip === "both" || bone.name.startsWith("Right")) &&
      /^(Left|Right)Hand(Index|Middle|Ring|Pinky|Thumb)[123]$/.test(bone.name)
    )
      return;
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
    apply: (now: number, blendMs: number) => {
      start ??= now;
      duration ??= blendMs;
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
