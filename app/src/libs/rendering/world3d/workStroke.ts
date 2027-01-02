import {
  DoubleSide,
  type Group,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  type Skeleton,
  Vector3,
} from "three";
import {
  type Point,
  plantBuilder,
  type RGB,
} from "@/libs/rendering/world3d/treeDetail";

/** Match the hands to the rotating haft or the stem. Work in each shoulder's own
 * coordinates so mixed outfits, body heights and world headings keep the same reach. */
export const bindWorkStroke = (root: Group, skeleton: Skeleton) => {
  const joints = new Map<Quaternion, Quaternion>();
  const joint = (name: string) => {
    const bone = skeleton.getBoneByName(name);
    if (bone) joints.set(bone.quaternion, new Quaternion());
    return bone;
  };
  const waist = joint("Spine"),
    chest = joint("Spine1"),
    neck = joint("Neck");
  const arms = ["Left", "Right"].map((side) => ({
    upper: joint(`${side}Arm`),
    lower: joint(`${side}ForeArm`),
    hand: joint(`${side}Hand`),
    thigh: joint(`${side}UpLeg`),
    knee: joint(`${side}Leg`),
    foot: joint(`${side}Foot`),
  }));
  const target = new Vector3(),
    elbow = new Vector3(),
    direction = new Vector3(),
    grip = new Vector3(),
    axis = new Vector3();
  const correction = new Quaternion(),
    inverse = new Quaternion(),
    before = new Quaternion();
  let active = false,
    pick: ReturnType<typeof createPick> | undefined;
  return {
    active: () => active,
    restore() {
      if (!active) return;
      for (const [bone, base] of joints) bone.copy(base);
      if (pick) pick.visible = false;
      active = false;
    },
    dispose() {
      pick?.removeFromParent();
      pick?.material.dispose();
      pick?.geometry.dispose();
    },
    apply(mine: boolean, phase: number, weight: number) {
      active = true;
      for (const [bone, base] of joints) base.copy(bone);
      // Raise deliberately, accelerate through contact, hold briefly, then recover.
      const lift =
        MathUtils.smoothstep(phase, 0, 0.38) *
        (1 - MathUtils.smoothstep(phase, 0.38, 0.61));
      const strike =
        MathUtils.smoothstep(phase, 0.39, 0.61) *
        (1 - MathUtils.smoothstep(phase, 0.68, 1));
      const pull = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
      const pitch = mine ? 0.19 + 0.29 * strike - 0.14 * lift : 0.6 + 0.28 * pull;
      waist?.rotateX(pitch * weight * 0.68);
      chest?.rotateX(pitch * weight * 0.32);
      neck?.rotateX((0.42 - pitch * 0.52) * weight);
      const bend = (mine ? 0.17 + 0.17 * strike : 0.42 + 0.16 * pull) * weight;
      const angle = 1.2 - 1.42 * lift + 0.94 * strike;
      axis.set(0, Math.cos(angle), Math.sin(angle));
      grip.set(
        -0.035,
        1.14 + lift * 0.42 - strike * 0.09,
        0.46 - 0.13 * lift + 0.15 * strike,
      );
      if (mine) {
        if (!pick) {
          pick = createPick();
          root.add(pick);
        }
        pick.visible = weight > 0.35;
        pick.position.copy(grip);
        pick.rotation.x = angle;
        pick.scale.setScalar(weight);
      }
      for (let index = 0; index < arms.length; index++) {
        const arm = arms[index];
        if (!arm) continue;
        const { thigh, knee, foot, upper, lower, hand } = arm;
        thigh?.rotateX(-bend);
        knee?.rotateX(2 * bend);
        foot?.rotateX(-bend);
        if (!upper?.parent || !lower || !hand) continue;
        const side = index === 0 ? 1 : -1;
        if (mine) target.copy(grip).addScaledVector(axis, side * 0.1);
        else {
          const reach = index === 0 ? pull : 1 - pull;
          target.set(side * 0.135, 0.94 - 0.38 * reach, 0.57 + 0.26 * reach);
        }
        // Intersect the upper and lower reach spheres. The pole keeps the elbows
        // down and outward as the two wrists meet at the centre.
        upper.parent.worldToLocal(root.localToWorld(target)).sub(upper.position);
        elbow.set(side * 0.64, 0.7, -0.28);
        upper.parent.worldToLocal(root.localToWorld(elbow)).sub(upper.position);
        const a = lower.position.length(),
          b = hand.position.length();
        const d = MathUtils.clamp(
          target.length(),
          Math.abs(a - b) + 1e-5,
          a + b - 1e-5,
        );
        target.normalize();
        const along = (a * a - b * b + d * d) / (2 * d);
        elbow
          .addScaledVector(target, -elbow.dot(target))
          .normalize()
          .multiplyScalar(Math.sqrt(Math.max(0, a * a - along * along)))
          .addScaledVector(target, along);
        target.multiplyScalar(d).sub(elbow);
        before.copy(upper.quaternion);
        direction.copy(lower.position).applyQuaternion(before).normalize();
        correction.setFromUnitVectors(direction, elbow.normalize());
        upper.quaternion.premultiply(correction);
        target.applyQuaternion(inverse.copy(upper.quaternion).invert()).normalize();
        direction.copy(hand.position).applyQuaternion(lower.quaternion).normalize();
        correction.setFromUnitVectors(direction, target);
        upper.quaternion.slerp(before, 1 - weight);
        before.copy(lower.quaternion);
        lower.quaternion.premultiply(correction).slerp(before, 1 - weight);
      }
    },
  };
};

/** One faceted tool, held only for the local miner's stroke. */
const createPick = () => {
  const { point, indices, finish } = plantBuilder();
  const band = (a: Point, b: Point, width: number, taper: number, color: RGB) => {
    const handle = a[1] !== b[1] && a[2] === b[2];
    const loop = ([x, y, z]: Point, r: number) =>
      Array.from({ length: 6 }, (_, i) => {
        const angle = (i * Math.PI) / 3;
        return point(
          [
            x + r * Math.cos(angle),
            y + (handle ? 0 : r * Math.sin(angle)),
            z + (handle ? r * Math.sin(angle) : 0),
          ],
          color,
        );
      });
    const first = loop(a, width),
      last = loop(b, taper);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const a = first[i],
        b = first[j],
        c = last[i],
        d = last[j];
      if (a !== undefined && b !== undefined && c !== undefined && d !== undefined)
        indices.push(a, b, c, c, d, b);
    }
  };
  band([0, -0.31, 0], [0, 0.49, 0], 0.032, 0.026, [95, 36, 13]);
  band([0, -0.2, 0], [0, 0.18, 0], 0.035, 0.033, [29, 12, 10]);
  band([0, 0.34, 0], [0, 0.41, 0], 0.042, 0.042, [220, 127, 28]);
  band([0, 0.45, -0.09], [0, 0.45, 0.11], 0.064, 0.055, [87, 102, 126]);
  band([0, 0.45, 0.11], [0, 0.37, 0.3], 0.055, 0.001, [186, 201, 218]);
  band([0, 0.45, -0.09], [0, 0.41, -0.21], 0.064, 0.007, [142, 159, 187]);
  const mesh = new Mesh(
    finish(),
    new MeshStandardMaterial({
      vertexColors: true,
      side: DoubleSide,
      flatShading: true,
    }),
  );
  mesh.castShadow = true;
  return mesh;
};
