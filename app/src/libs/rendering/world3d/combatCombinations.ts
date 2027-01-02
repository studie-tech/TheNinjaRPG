import type { Skeleton } from "three";
import { MathUtils, Quaternion } from "three";
import { aleaUint32 } from "@/utils/math";

const combinations = [
  undefined,
  { kind: "cross", lead: 165 },
  { kind: "spin", lead: 305 },
  { kind: "dive", lead: 235 },
  { kind: "flurry", lead: 360 },
] as const;

/** Keep the action's one measured contact and recovery. Both clients and
 * replays choose the same lead-in without advancing any simulation RNG. */
export const punchCombination = (
  id: string,
  clipMs: number,
  durationMs: number,
  impact: number,
) => {
  const move = combinations[aleaUint32(id) % combinations.length];
  if (!move) return;
  const contact = durationMs * impact + move.lead;
  return { ...move, contact, impact, clipMs, durationMs };
};

export type PunchCombination = NonNullable<ReturnType<typeof punchCombination>>;

/** Let the guard yield just after each preliminary strike, then reset
 * before the finishing hit samples the measured block pose. */
export const bracePulse = (combo: PunchCombination, elapsed: number) => {
  const t = elapsed / combo.contact;
  if (t >= 1 || combo.kind === "dive") return 0;
  const count = combo.kind === "flurry" ? 4 : 2;
  const phase = combo.kind === "spin" ? (t - 0.66) * 3 : t * count - 0.62;
  if (phase <= 0 || phase >= count - 1) return 0;
  const beat = phase % 1;
  return (
    MathUtils.smoothstep(beat, 0, 0.28) * (1 - MathUtils.smoothstep(beat, 0.28, 0.92))
  );
};

/** Sample the approach, source clip and joint accents on the same clock.
 * The final beat hands off to the calibrated fist and ordinary hit stop. */
export const combinationPose = (combo: PunchCombination, elapsed: number) => {
  const t = elapsed / combo.contact;
  if (t >= 1) return;
  const smooth = MathUtils.smoothstep;
  const pose = {
    extension: 0,
    advance: 0,
    cross: 0,
    spin: 0,
    kick: 0,
    fold: 0,
    tuck: 0,
    lift: 0,
  };
  if (combo.kind === "dive") {
    const flight = Math.max(0, (t - 0.1) / 0.9);
    pose.lift = 4 * flight * (1 - flight);
    pose.tuck = smooth(t, 0.08, 0.45) * (1 - smooth(t, 0.65, 1));
    pose.extension = 0.33 * smooth(t, 0, 0.32) + 0.67 * smooth(t, 0.67, 1);
    pose.advance = smooth(t, 0.14, 1);
  } else if (combo.kind === "spin") {
    pose.spin = smooth(t, 0.07, 0.76);
    pose.kick = smooth(t, 0.23, 0.63) * (1 - smooth(t, 0.74, 0.96));
    pose.fold = 1 - smooth(t, 0.49, 0.66) + smooth(t, 0.73, 0.86);
    pose.extension = 0.29 * smooth(t, 0, 0.28) + 0.71 * smooth(t, 0.8, 1);
    pose.advance = 0.73 * smooth(t, 0.12, 0.68) + 0.27 * smooth(t, 0.78, 1);
  } else {
    const count = combo.kind === "cross" ? 2 : 4;
    const beat = t * count;
    const index = Math.floor(beat);
    const phase = beat - index;
    const first = index === 0;
    const last = index === count - 1;
    const push = smooth(phase, 0, last ? 1 : 0.64);
    const pull = last ? 0 : smooth(phase, 0.69, 1);
    const windup = first ? 0 : 0.35;
    pose.extension = windup + (1 - windup) * push - 0.65 * pull;
    pose.advance = first ? push : 0.66 + 0.34 * push;
    pose.advance -= 0.34 * pull;
    if (index % 2 === 0) pose.cross = smooth(phase, 0, 0.55) * (1 - pull);
  }
  return pose;
};

export type CombinationPose = NonNullable<ReturnType<typeof combinationPose>>;

/** Overlay the windup on the fitted fighter before clothing and sole placement.
 * Restore the mixer sample even on interruption or a seek to an identical key. */
export const bindCombination = (skeleton: Skeleton) => {
  const joint = (name: string) => skeleton.getBoneByName(name)?.quaternion;
  const hips = joint("Hips");
  const spine = joint("Spine");
  const thigh = joint("RightUpLeg");
  const shin = joint("RightLeg");
  const foot = joint("RightFoot");
  const support = joint("LeftUpLeg");
  const knee = joint("LeftLeg");
  const arms = ["Shoulder", "Arm", "ForeArm", "Hand"].map(
    (name) => [joint(`Left${name}`), joint(`Right${name}`)] as const,
  );
  const joints = [hips, spine, thigh, shin, foot, support, knee, ...arms.flat()];
  const saved = joints.map((q) => q?.clone());
  const target = new Quaternion();
  const original = new Quaternion();
  const mirror = (q: Quaternion) => target.set(q.x, -q.y, -q.z, q.w);
  const pitch = (q: Quaternion | undefined, radians: number, weight: number) =>
    q?.slerp(target.set(Math.sin(radians / 2), 0, 0, Math.cos(radians / 2)), weight);
  let applied = false;
  return {
    restore() {
      if (!applied) return;
      for (let i = 0; i < joints.length; i++) {
        const original = saved[i];
        if (original) joints[i]?.copy(original);
      }
      applied = false;
    },
    apply({ cross, kick, fold, tuck }: CombinationPose) {
      if (!cross && !kick && !tuck) return;
      for (let i = 0; i < joints.length; i++) {
        const q = joints[i];
        if (q) saved[i]?.copy(q);
      }
      applied = true;
      if (cross && hips && spine) {
        // Turn through the waist while keeping the lead foot planted.
        const half = -Math.atan(hips.y / hips.w) * cross;
        hips.multiply(target.set(0, Math.sin(half), 0, Math.cos(half)));
        spine.premultiply(target);
        target.invert();
        thigh?.premultiply(target);
        support?.premultiply(target);
        for (const [left, right] of arms) {
          if (!left || !right) continue;
          original.copy(left);
          left.slerp(mirror(right), cross);
          right.slerp(mirror(original), cross);
        }
      }
      if (kick) {
        hips?.slerp(target.identity(), kick);
        pitch(thigh, -2.14, kick);
        pitch(shin, 0.05 + 1.6 * fold, kick);
        pitch(foot, 0.4, kick);
        pitch(support, 0.06, kick);
        pitch(knee, 0.13, kick);
        pitch(spine, -0.43, kick);
      }
      if (tuck) {
        pitch(thigh, -0.57, tuck);
        pitch(shin, 1.65, tuck);
        pitch(support, -1.9, tuck);
        pitch(knee, 1.98, tuck);
        pitch(spine, 0.18, tuck);
        // Cock the striking arm above the head during the ascent.
        const strikingArm = arms[1]?.[0];
        const strikingElbow = arms[2]?.[0];
        strikingArm?.premultiply(target.set(Math.sin(-tuck), 0, 0, Math.cos(tuck)));
        pitch(strikingElbow, -0.84, tuck);
      }
    },
  };
};
