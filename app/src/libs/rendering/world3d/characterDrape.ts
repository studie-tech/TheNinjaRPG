import type { BufferGeometry } from "three";
import {
  AnimationClip,
  Bone,
  MathUtils,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";

const joints = {
  ponytail: "ponytail_ends",
  ties: "bandana_ends",
  foxTail: "fox_tail",
  hair: "flowing_hair_ends",
  cloak: "cloak_hem",
  mantle: "mantle_hem",
} as const;
export type Drape = keyof typeof joints;
const falls = {
  ponytail: new WeakMap<AnimationClip, AnimationClip>(),
  ties: new WeakMap<AnimationClip, AnimationClip>(),
  foxTail: new WeakMap<AnimationClip, AnimationClip>(),
  hair: new WeakMap<AnimationClip, AnimationClip>(),
  mantle: new WeakMap<AnimationClip, AnimationClip>(),
  cloak: new WeakMap<AnimationClip, AnimationClip>(),
};

/** Share a late settling motion across detail levels, including clips loaded after dressing. */
export const drapeFall = (body: AnimationClip, part: Drape) => {
  const joint = joints[part];
  const prior = falls[part].get(body);
  if (prior) return prior;
  // The chest rolls face down at impact. Local Z then points towards the ground.
  // Let the cape clear the falling strands before the hair settles onto the back.
  const start = part === "hair" || part === "ponytail" ? 0.84 : 0.76;
  const phases = [0, 0.76, 0.8, 0.85, 0.9, 0.95, 0.975, 1];
  const times = phases.map((t) => t * body.duration);
  const amount = phases.map((t) => MathUtils.smoothstep(t, start, 0.975));
  // The head rolls onto one cheek. Sweep the tied hair past the shoulder
  // before lowering it so the tips stay outside the mantle.
  const axis =
    part === "ponytail" ? new Vector3(0, 1, -0.28).normalize() : new Vector3(0, 1, 0);
  const roll =
    part === "ponytail" ? -96 : part === "ties" ? 72 : part === "foxTail" ? -52 : 0;
  const track = roll
    ? new QuaternionKeyframeTrack(
        `${joint}.quaternion`,
        times,
        amount.flatMap((t) =>
          new Quaternion()
            .setFromAxisAngle(axis, MathUtils.degToRad(roll) * t)
            .toArray(),
        ),
      )
    : new NumberKeyframeTrack(`${joint}.position[z]`, times, amount);
  const motion = new AnimationClip("cloth:die", body.duration, [track]);
  falls[part].set(body, motion);
  return motion;
};

/** Keep the wind control independent because it can also drive the cloak. */
export const addDrapeJoint = (bones: Bone[], part: Drape) => {
  const anchor =
    part === "ponytail"
      ? "tail"
      : part === "ties"
        ? "head"
        : part === "cloak" || part === "foxTail"
          ? "base"
          : "chest";
  const index = bones.findIndex((b) => b.name === anchor);
  const parent = bones[index];
  if (!parent) throw new Error("Missing drape anchor");
  const ends = new Bone();
  ends.name = joints[part];
  if (part === "foxTail") ends.position.z = -0.17;
  if (part === "ties") ends.position.set(0.145, 0.15, -0.111);
  parent.add(ends);
  ends.updateMatrixWorld(true);
  return { index, ends: bones.push(ends) - 1 };
};

/** Split the anchor influence without moving the roots or changing wind weights. */
export const weightDrape = (
  geometry: BufferGeometry,
  rig: ReturnType<typeof addDrapeJoint>,
  shape: HairDrop | CloakDrop,
) => {
  const drape = typeof shape === "string" ? 0 : (shape.drape ?? 0);
  const position = geometry.getAttribute("position"),
    indices = geometry.getAttribute("skinIndex"),
    weights = geometry.getAttribute("skinWeight");
  if (shape === "ponytail") {
    // Preserve the authored blend at the knot, including fully weighted tips.
    for (let i = 0; i < indices.count; i++) {
      for (let j = 0; j < 4; j++) {
        if (indices.getComponent(i, j) === rig.index)
          indices.setComponent(i, j, rig.ends);
      }
    }
    return;
  }
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i),
      z = position.getZ(i);
    let distance: number;
    if (shape === "ties") {
      // The knot and headband share the same skin as the two free ends.
      distance = MathUtils.smoothstep(position.getX(i), 0.132, 0.164);
    } else if (shape === "foxTail") {
      // The trousers share this mesh. Keep the waistband and tail root pinned.
      distance = MathUtils.smoothstep(-z, 0.17, 0.27);
    } else if (shape === "streamers") {
      // The loops above the knot stay tied. Only the wide outer ribbons fall.
      const x = position.getX(i);
      const loose = MathUtils.smoothstep(Math.abs(x), 0.22, 0.53);
      distance = loose * Math.max(0, -z + 0.09 - x * 0.055);
    } else if (shape === "guardSash") {
      // Ease the windward strip farther down, keeping the waistband pinned.
      const x = position.getX(i);
      const loose = MathUtils.smoothstep(0.94 - y, 0, 0.39);
      distance = loose * Math.max(0, -z * 0.86 - x * 0.34 - 0.055);
    } else if (shape === "kimono") {
      // The long rear panel rolls high on the left with the wind joint.
      // Ease that edge down while keeping the open front clear of the legs.
      const fall = MathUtils.smoothstep(1.02 - y, 0, 0.68);
      const side = MathUtils.smoothstep(-z, 0.06, 0.12);
      distance = fall * side * Math.max(0, -z * 0.8 - position.getX(i) * 0.29 - 0.05);
    } else if (shape === "scarf" || shape === "scarfUnderHair") {
      // The trailing end swings over the shoulder while the knot stays pinned.
      const trail = MathUtils.smoothstep(-z, 0.18, 0.32);
      // Route the trailing strip outside the loose locks. Lower only the back
      // of the collar so the knot and chest panel retain their fit.
      if (shape === "scarfUnderHair") {
        const x = position.getX(i);
        const shoulder = MathUtils.smoothstep(-x, 0.07, 0.25);
        const collar =
          MathUtils.smoothstep(-z, 0.09, 0.145) *
          (1 - trail) *
          MathUtils.smoothstep(y, 1.395, 1.46);
        position.setX(i, x - 0.075 * shoulder * trail);
        position.setY(i, y - 0.016 * collar);
      }
      distance = trail * (position.getX(i) < 0 ? 0.26 : 0.065);
    } else if (
      shape === "travelCloak" ||
      shape === "freeHem" ||
      shape === "longCloak" ||
      shape === "raisedMantle" ||
      shape === "mantle"
    ) {
      // As the body rolls onto its front, the free panels lose the support of
      // the shoulders. Preserve the folds and leave room over the legs.
      const mantle = shape === "raisedMantle" || shape === "mantle";
      const fall = MathUtils.smoothstep(
        mantle ? 1.39 - y : 1.24 - y,
        0,
        mantle ? 0.43 : 0.55,
      );
      // The wind joint rolls the right edge under the torso. Ease that side
      // less so the fabric clears the hip and the upper thigh.
      const x = position.getX(i);
      const tip = MathUtils.smoothstep(0.73 - y, 0, 0.41);
      const support = mantle
        ? 0.1 +
          0.33 * x -
          (shape === "raisedMantle"
            ? 0.042 * MathUtils.smoothstep(0.96 - y, 0, 0.27)
            : 0.144 * MathUtils.smoothstep(0.95 - y, 0, 0.23))
        : 0.14 + 0.06 * x - (shape === "travelCloak" ? 0.18 : 0.11) * tip;
      distance = fall * Math.max(0, -z * 0.8 - support);
      // Without a skirt under the torn panels, let the hem lie along the shins.
      if (shape === "freeHem")
        distance += 0.075 * MathUtils.smoothstep(1.08 - y, 0, 0.61);
    } else if (typeof shape === "string") {
      // The centre trails further behind the waist than the two side panels.
      distance =
        MathUtils.smoothstep(1.16 - y, 0, 0.57) *
        MathUtils.clamp((-z - 0.13) * 1.45, 0, 0.26);
      // A leather jacket spreads the cape sideways. Settle the flared panels
      // without pressing the centre through the belt or the trouser legs.
      if (shape === "jacketCloak") {
        const side = MathUtils.smoothstep(Math.abs(position.getX(i)), 0.08, 0.19);
        distance +=
          Math.max(0, 0.23 - distance) * side * MathUtils.smoothstep(1.28 - y, 0, 0.35);
      }
    } else if (shape.braided) {
      // Curve the tied lengths towards the back, reserving only the remaining travel for landing.
      if (drape) {
        const offset = drape * MathUtils.smoothstep(-z, 0.132, 0.245);
        position.setZ(i, z + offset);
        position.setY(i, y - offset);
      }
      distance =
        (shape.distance - drape) *
        MathUtils.smoothstep(1.46 - position.getY(i), 0, 0.26);
    } else {
      const length = MathUtils.smoothstep(1.49 - y, 0, 0.57);
      const depth = Math.max(0, -z - 0.19);
      distance = Math.max(
        shape.distance * length,
        Math.min(shape.distance, depth * 0.8),
      );
    }
    if (typeof shape !== "string" && shape.looseTips) {
      // The wind lifts the outer strands beyond the support of the legs.
      const loose = MathUtils.smoothstep(0.95 - y, 0, 0.37);
      const x = position.getX(i);
      distance += loose * Math.max(0, Math.abs(x) - 0.29) * 0.93;
    }
    if (typeof shape !== "string" && shape.tipDrop) {
      const tip = shape.shortTips
        ? MathUtils.smoothstep(1.36 - y, 0, 0.25)
        : MathUtils.smoothstep(1.19 - y, 0, 0.4);
      distance += shape.tipDrop * tip;
      // The swept male cut extends farther out over a high collar.
      if (shape.sweptEnds) distance += 0.74 * Math.max(0, -z - 0.25);
    }
    if (drape && typeof shape !== "string" && !shape.braided) {
      // Draw the swept lengths closer to the back while standing. Reserve
      // only the remaining travel for the fall so they clear the cape.
      const offset = Math.min(distance, drape * MathUtils.smoothstep(-z, 0.22, 0.55));
      position.setZ(i, z + offset);
      distance -= offset;
    }
    if (!distance) continue;
    let anchor = -1,
      empty = -1;
    for (let j = 0; j < 4; j++) {
      if (weights.getComponent(i, j) === 0) empty = j;
      else if (indices.getComponent(i, j) === rig.index) anchor = j;
    }
    if (anchor < 0 || empty < 0) continue;
    const weight = weights.getComponent(i, anchor),
      transfer = Math.min(weight, distance);
    indices.setComponent(i, empty, rig.ends);
    weights.setComponent(i, anchor, weight - transfer);
    weights.setComponent(i, empty, transfer);
  }
  if (drape || shape === "scarfUnderHair") {
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
};

export type CloakDrop =
  | "ponytail"
  | "ties"
  | "foxTail"
  | "cloak"
  | "jacketCloak"
  | "streamers"
  | "guardSash"
  | "kimono"
  | "freeHem"
  | "travelCloak"
  | "longCloak"
  | "mantle"
  | "raisedMantle"
  | "scarf"
  | "scarfUnderHair";

/** Map hanging hair, garments and accessories to their animated joint chains. */
export const cloakJoint = (shape: CloakDrop): Drape => {
  if (shape === "foxTail" || shape === "ties" || shape === "ponytail") return shape;
  return shape === "raisedMantle" ||
    shape === "mantle" ||
    shape === "scarf" ||
    shape === "scarfUnderHair"
    ? "mantle"
    : "cloak";
};

/** Keep animation tracks and fitted joints in the same order across outfit changes. */
export const characterDrapes = (
  pieces: readonly { hairDrop?: HairDrop; cloakDrop?: CloakDrop }[],
) => {
  const active = new Set<Drape>();
  for (const piece of pieces) {
    if (piece.hairDrop) active.add("hair");
    if (piece.cloakDrop) active.add(cloakJoint(piece.cloakDrop));
  }
  return [...active].sort();
};

/** Identify the hanging section a fitted profile contributes to the moving silhouette. */
export const fittedCloakDrop = (profile: string): CloakDrop | undefined => {
  switch (profile) {
    case "bandana":
      return "ties";
    case "thread-streamers":
      return "streamers";
    case "ragged-guard-sash":
      return "guardSash";
    case "court-coat":
      return "kimono";
    case "long-field-scarf":
      return "scarf";
    case "frayed-shoulder-mantle":
      return "mantle";
    case "plain-travel-cloak":
      return "travelCloak";
    case "ragged-serpent-cloak":
    case "cloak":
      return "longCloak";
  }
};

export type HairDrop = {
  distance: number;
  braided: boolean;
  drape?: number;
  tipDrop?: number;
  shortTips?: boolean;
  looseTips?: boolean;
  sweptEnds?: boolean;
};
