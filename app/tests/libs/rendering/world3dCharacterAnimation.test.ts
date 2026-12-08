import { expect, it } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Group,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";
import { composeCharacterGripMotion } from "@/libs/rendering/world3d/characterAnimation";
import type { CharacterModelGrip } from "@/validators/characterModel";
import { characterModelProfileValidator } from "@/validators/characterModel";

it("keeps independent held fingers closed across gestures and restores authored defeat poses", () => {
  const root = new Group(),
    right = new Bone(),
    left = new Bone(),
    wrist = new Bone(),
    closed = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.2),
    open = [0, 0, 0, 1],
    grip: CharacterModelGrip = [{ bone: "index_01_r", rotation: closed.toArray() }],
    offhand: CharacterModelGrip = [{ bone: "index_01_l", rotation: closed.toArray() }];
  right.name = "index_01_r";
  left.name = "index_01_l";
  wrist.name = "hand_r";
  root.add(wrist, left);
  wrist.add(right);
  const clip = new AnimationClip("spellcast", 1, [
      new QuaternionKeyframeTrack("index_01_r.quaternion", [0, 1], [...open, ...open]),
      new QuaternionKeyframeTrack("index_01_l.quaternion", [0, 1], [...open, ...open]),
      new QuaternionKeyframeTrack(
        "hand_r.quaternion",
        [0, 1],
        [...open, ...closed.toArray()],
      ),
    ]),
    single = composeCharacterGripMotion(clip, [grip]),
    paired = composeCharacterGripMotion(clip, [grip, offhand]),
    defeat = new AnimationClip("die", 1, clip.tracks),
    mixer = new AnimationMixer(root);
  const pose = (motion: AnimationClip, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(motion).play();
    mixer.setTime(time);
  };
  try {
    pose(single, 0.5);
    expect(right.quaternion.angleTo(closed)).toBeLessThan(0.0001);
    expect(left.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
    expect(wrist.quaternion.angleTo(new Quaternion().slerp(closed, 0.5))).toBeLessThan(
      0.0001,
    );
    pose(paired, 0.5);
    expect(left.quaternion.angleTo(closed)).toBeLessThan(0.0001);
    pose(composeCharacterGripMotion(defeat, [grip, offhand]), 0.5);
    expect(right.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
    pose(single, 0.5);
    expect(right.quaternion.angleTo(closed)).toBeLessThan(0.0001);
    expect(left.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
    expect(composeCharacterGripMotion(clip, [offhand, grip])).toBe(paired);
    expect(composeCharacterGripMotion(clip, [])).toBe(clip);
    expect(composeCharacterGripMotion(defeat, [grip])).toBe(defeat);
    expect(single.tracks).toHaveLength(clip.tracks.length);
    expect(clip.tracks[0]!.values).toEqual(new Float32Array([...open, ...open]));
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
  }
});

it("rejects unsafe finger rotations, cross-hand bindings and duplicate targets", () => {
  const attachment =
      characterModelProfileValidator.shape.variants.shape.male.shape.main.element.shape
        .attachments.element,
    valid = {
      node: "Dagger socket",
      bone: "hand_r",
      grip: [{ bone: "index_01_r", rotation: [0, 0, 0, 1] }],
    };
  expect(attachment.safeParse(valid).success).toBe(true);
  expect(attachment.safeParse({ ...valid, bone: "hand_l" }).success).toBe(false);
  expect(attachment.safeParse({ ...valid, bone: "head" }).success).toBe(false);
  expect(
    attachment.safeParse({ ...valid, grip: [...valid.grip, ...valid.grip] }).success,
  ).toBe(false);
  expect(
    attachment.safeParse({
      ...valid,
      grip: [{ bone: "hand_r", rotation: [0, 0, 0, 1] }],
    }).success,
  ).toBe(false);
  expect(
    attachment.safeParse({
      ...valid,
      grip: [{ bone: "index_01_r", rotation: [0, 0, 0, 2] }],
    }).success,
  ).toBe(false);
});
