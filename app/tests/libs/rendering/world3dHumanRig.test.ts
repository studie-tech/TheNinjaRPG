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
  travelGait,
} from "@/libs/rendering/world3d/characterWalk";
import { retargetHumanMotion } from "@/libs/rendering/world3d/humanMotion";
import { fitHumanRig, humanPelvisHeight } from "@/libs/rendering/world3d/humanRig";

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
    const used = new Set<number>();
    fitHumanRig(rig, [mesh], body, used);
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

it("paces each gait by planted distance with hysteresis around transitions", () => {
  expect(travelGait(1.8, "walk")).toBe("walk");
  expect(travelGait(1.8, "jog")).toBe("jog");
  expect(travelGait(4.5, "jog")).toBe("jog");
  expect(travelGait(4.5, "sprint")).toBe("sprint");
  expect(characterWalkCycles(2.32011, 1, 1, "male", "jog")).toBeCloseTo(1);
  expect(characterWalkCycles(3.25083, 1, 1, "female", "sprint")).toBeCloseTo(1);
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
  expect(skirt.tracks[0]).toBe(held);
  expect(skirt.tracks[1]?.values[2]).toBeGreaterThan(pouch.tracks[1]?.values[2] ?? 1);
  expect(skirt.tracks[2]?.values[1]).toBeGreaterThan(0);
  expect(skirt.tracks[3]?.values[2]).toBeLessThan(0);
  expect(left.values[2]).toBe(0);
  expect(retargetHumanMotion(source, movement, "sprint").tracks[1]?.values[2]).toBe(0);
});
