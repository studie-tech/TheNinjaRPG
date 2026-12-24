import { expect, it } from "bun:test";
import {
  AnimationClip,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  QuaternionKeyframeTrack,
  Skeleton,
  Uint16BufferAttribute,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import {
  characterWalkCycles,
  createTravelSteering,
  strideBlendLift,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import { retargetHumanMotion } from "@/libs/rendering/world3d/humanMotion";
import { fitHumanRig, humanPelvisHeight } from "@/libs/rendering/world3d/humanRig";
import { bindSprintSweep } from "@/libs/rendering/world3d/travelRig";

it.each(["female", "male"] as const)(
  "fits %s bones, sleeves and soles in one bind space",
  (body) => {
    const root = new Group();
    const bones: Bone[] = [];
    const joint = (
      name: string,
      x: number,
      y: number,
      z: number,
      parent: Group | Bone = root,
    ) => {
      const b = new Bone();
      b.name = name;
      b.position.set(x, y, z);
      parent.add(b);
      bones.push(b);
      return b;
    };
    const base = joint("base", 0, 0.89, 0);
    const chest = joint("chest", 0, 0.24, 0, base);
    const span = body === "female" ? 0.162 : 0.1805;
    for (const s of [-1, 1]) {
      const arm = joint(`arm${s}`, s * span, 0.29, 0, chest);
      joint(`elbow${s}`, s * 0.05, -0.29, -0.01, arm);
      joint(`foot${s}`, s * 0.12, -0.8, 0, base);
    }
    const head = joint("head", 0, 0.4, 0, chest);
    root.updateMatrixWorld(true);
    const rig = new Skeleton(bones);
    const mesh = new BufferGeometry();
    mesh.setAttribute(
      "position",
      new Float32BufferAttribute([span, 1.42, 0, 0.12, 0.02, 0.12], 3),
    );
    mesh.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute([5, 0, 0, 0, 7, 0, 0, 0], 4),
    );
    mesh.setAttribute(
      "skinWeight",
      new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
    const portrait = new BufferGeometry();
    // Crown, chin, temple and the rim of a fitted headband.
    portrait.setAttribute(
      "position",
      new Float32BufferAttribute(
        [0, 1.76, 0, 0, 1.502, 0, 0.08, 1.68, 0, 0.09, 1.68, 0],
        3,
      ),
    );
    const headIndex = bones.indexOf(head);
    portrait.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute(Array(4).fill([headIndex, 0, 0, 0]).flat(), 4),
    );
    portrait.setAttribute(
      "skinWeight",
      new Float32BufferAttribute(Array(4).fill([1, 0, 0, 0]).flat(), 4),
    );
    const used = new Set<number>();
    fitHumanRig(rig, [mesh, portrait], body, used);
    const fitted = portrait.getAttribute("position");
    const scale = (fitted.getY(0) - fitted.getY(1)) / 0.258;
    expect(scale).toBeCloseTo(body === "female" ? 0.876 : 0.859, 3);
    expect(fitted.getX(3) - fitted.getX(2)).toBeCloseTo(0.01 * scale, 5);
    expect(head.getWorldPosition(new Vector3()).y).toBeCloseTo(
      body === "female" ? 1.49334 : 1.58943,
      5,
    );
    portrait.dispose();
    const arm = rig.getBoneByName("arm1");
    const p = arm?.getWorldPosition(new Vector3());
    expect(arm?.parent?.name).toBe("collar1");
    expect(chest.parent?.name).toBe("spine");
    expect(base.position.y).toBeCloseTo(humanPelvisHeight(body), 5);
    expect(p?.x).toBeCloseTo(body === "female" ? 0.1528 : 0.173, 2);
    expect(p?.y).toBeCloseTo(body === "female" ? 1.365 : 1.45, 2);
    const shoulder = new Vector3().fromBufferAttribute(
      mesh.getAttribute("position"),
      0,
    );
    expect(p?.distanceTo(shoulder)).toBeLessThan(0.02);
    const toe = mesh.getAttribute("skinIndex").getY(1);
    expect(rig.bones[toe]?.name).toBe("toe1");
    expect(used.has(toe)).toBe(true);
    expect(mesh.getAttribute("skinWeight").getY(1)).toBeCloseTo(5 / 6);
    rig.update();
    expect(rig.boneMatrices?.every(Number.isFinite)).toBeTrue();
    mesh.dispose();
    rig.dispose();
  },
);

it("keeps the equipped wrist, cloth timing and independent cached gait tracks", () => {
  const hand = (time: number) =>
    new QuaternionKeyframeTrack(
      "hand-1.quaternion",
      [0, time],
      [0, 0, 0, 1, 0, 0, 0, 1],
    );
  const pelvis = (y: number, time: number) =>
    new VectorKeyframeTrack("base.position", [0, time], [0, y, 0, 0, y, 0]);
  const equipped = hand(1);
  const source = new AnimationClip("walk", 1, [equipped, pelvis(0.89, 1)]);
  const jog = new AnimationClip("jog", 0.8, [hand(0.8), pelvis(0.96, 0.8)]);
  const movement = { body: "male" as const, left: false, right: true, clips: [jog] };
  const clip = retargetHumanMotion(source, movement, "jog");
  expect(clip.tracks[0]).toBe(equipped);
  expect(clip.tracks[1]?.times[1]).toBeCloseTo(1);
  expect(jog.tracks[1]?.times[1]).toBeCloseTo(0.8);
  expect(clip.tracks[1]?.values[1]).toBeCloseTo(0.96);
  expect(retargetHumanMotion(source, movement, "jog")).toBe(clip);
  expect(retargetHumanMotion(source, { ...movement, right: false }, "jog")).not.toBe(
    clip,
  );
});

it.each([
  ["male", 1.37244, 2.69911, 3.40044],
  ["female", 1.31205, 2.58034, 3.25081],
] as const)(
  "keeps the %s footfall clock in phase across speeds and scales",
  (body, walk, jog, sprint) => {
    for (const [speed, length] of [
      [1, walk],
      [2.25, (walk + jog) / 2],
      [3.6, jog],
      [4.425, (jog + sprint) / 2],
      [5.15, sprint],
    ] as const) {
      for (const scale of [1, 1.5])
        expect(
          characterWalkCycles(length * scale, scale, 1, body, travelStride(speed)),
        ).toBeCloseTo(1, 5);
    }
  },
);

it("uses the active skeleton's measured step distances for both sides of a gait blend", () => {
  const lengths = { walk: 1.2, jog: 2.8, sprint: 3.2 };
  for (const [speed, distance] of [
    [1, 1.2],
    [2.25, 2],
    [4.425, 3],
    [5, 3.2],
  ] as const) {
    expect(
      characterWalkCycles(distance * 1.5, 1.5, 1, "male", travelStride(speed), lengths),
    ).toBeCloseTo(1, 5);
  }
  expect(characterWalkCycles(1.54, 1)).toBe(1);
});

it("clears the sole only during a stride blend", () => {
  for (const gait of ["walk", "jog"] as const) {
    expect(strideBlendLift(gait, 0)).toBe(0);
    expect(strideBlendLift(gait, 1)).toBe(0);
    expect(strideBlendLift(gait, 0.25)).toBeCloseTo(strideBlendLift(gait, 0.75), 6);
    expect(strideBlendLift(gait, 0.5)).toBeGreaterThan(strideBlendLift(gait, 0.25));
  }
  expect(strideBlendLift("sprint", 0.5)).toBe(0);
});

it("allows a free wrist to clear the hem without disturbing a grip or sharing its clearance with another outfit", () => {
  const joint = (name: string) =>
    new QuaternionKeyframeTrack(name, [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);
  const held = joint("arm-1.quaternion");
  const source = new AnimationClip("walk", 1, [held]);
  const right = joint("arm-1.quaternion"),
    left = joint("arm1.quaternion");
  const sprint = new AnimationClip("sprint", 1, [
    right,
    left,
    joint("elbow1.quaternion"),
    joint("hand1.quaternion"),
  ]);
  const movement = {
    body: "female" as const,
    left: false,
    right: true,
    clips: [sprint],
  };
  const pouch = retargetHumanMotion(
    source,
    { ...movement, clearance: "pouch" },
    "sprint",
  );
  const skirt = retargetHumanMotion(
    source,
    { ...movement, clearance: "kimono" },
    "sprint",
  );
  const unarmed = retargetHumanMotion(
    source,
    { ...movement, right: false, clearance: "pouch" },
    "sprint",
  );
  expect(unarmed.tracks[0]?.values).toEqual(right.values);
  expect(unarmed.tracks[1]?.values[2]).toBeGreaterThan(0);
  expect(skirt.tracks[0]).toBe(held);
  expect(skirt.tracks[1]?.values[2]).toBeGreaterThan(pouch.tracks[1]?.values[2] ?? 1);
  expect(skirt.tracks[2]?.values[1]).toBeGreaterThan(0);
  expect(skirt.tracks[3]?.values[2]).toBeLessThan(0);
  expect(left.values[2]).toBe(0);
  expect(retargetHumanMotion(source, movement, "sprint").tracks[1]?.values[2]).toBe(0);
});

it("banks into a reversal without snapping the hips or accumulating a head tilt", () => {
  const steering = createTravelSteering();
  const root = new Group(),
    rig = new Group(),
    spine = new Bone(),
    head = new Bone();
  root.add(rig);
  rig.add(spine);
  spine.add(head);
  spine.name = "spine";
  head.name = "head";
  const dt = 1 / 60;
  expect(steering.apply(root, Math.PI, 3.6, dt)).toBe(true);
  expect(root.rotation.y).toBeCloseTo(0.25);
  expect(head.rotation.y).toBeGreaterThan(0);
  expect(spine.rotation.z).toBeLessThan(0);
  for (let i = 0; i < 60; i++) {
    steering.restore();
    expect(head.quaternion.w).toBe(1);
    expect(spine.quaternion.w).toBe(1);
    steering.apply(root, Math.PI, 3.6, dt);
  }
  expect(root.rotation.y).toBeCloseTo(Math.PI);
  expect(head.quaternion.w).toBe(1);
  expect(spine.quaternion.w).toBe(1);
  steering.restore();
  steering.apply(root, -Math.PI + 0.12, 3.6, dt);
  expect(root.rotation.y).toBeGreaterThan(Math.PI);
  steering.restore();
  steering.apply(root, -Math.PI + 0.12, 0, dt);
  expect(spine.rotation.x).toBeLessThan(0);
});

it("leads the sprint with the chest and restores the exact underlying stride", () => {
  const spine = new Bone(),
    arm = new Bone(),
    hand = new Bone(),
    foot = new Bone();
  spine.name = "Spine";
  arm.name = "LeftArm";
  hand.name = "LeftHand";
  foot.name = "LeftFoot";
  arm.rotateX(-0.2);
  hand.rotateY(0.35);
  foot.rotateX(-0.4);
  const bones = [spine, arm, hand, foot];
  const initial = bones.map((bone) => bone.quaternion.toArray());
  const sprint = bindSprintSweep(new Skeleton(bones), false);
  sprint.apply(0.2);
  expect(spine.rotation.x).toBeGreaterThan(0);
  expect(hand.quaternion.toArray()).toEqual(initial[2]!);
  sprint.restore();
  sprint.apply(1);
  expect(arm.rotation.x).toBeGreaterThan(0);
  expect(hand.quaternion.toArray()).not.toEqual(initial[2]!);
  expect(foot.quaternion.toArray()).toEqual(initial[3]!);
  sprint.restore();
  expect(bones.map((bone) => bone.quaternion.toArray())).toEqual(initial);
});
