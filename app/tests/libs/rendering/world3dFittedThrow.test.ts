import { expect, it } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Group,
  Mesh,
  MeshBasicMaterial,
  Skeleton,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import {
  fittedHeight,
  fittedPortraitClip,
} from "@/libs/rendering/world3d/fittedAppearance";
import {
  bindCombatStar,
  bindFittedThrow,
  drawFittedProjectile,
  starRelease,
  turnThrowSheath,
} from "@/libs/rendering/world3d/fittedThrow";

const sword = { socket: "RightStow", profile: "sword", color: "black" } as const;

it("draws only a worn projectile and keeps its dye, sheath and free throwing hand", () => {
  expect(fittedPortraitClip("throw", [])).toBeUndefined();
  expect(fittedPortraitClip("throw", [sword])).toBeUndefined();
  for (const profile of ["shuriken", "weapon-c8b41947d7"] as const) {
    const item = { profile, socket: "Hips", color: "red" } as const;
    expect(fittedPortraitClip("throw", [sword, item])).toBe("Throw");
    expect([sword, item].map(drawFittedProjectile)).toEqual([
      sword,
      { ...item, socket: "RightHand" },
    ]);
    expect(item.socket).toBe("Hips");
    expect(fittedPortraitClip("throw", [item, item])).toBeUndefined();
    expect(
      fittedPortraitClip("throw", [item, { ...sword, socket: "RightHand" }]),
    ).toBeUndefined();
    expect(
      fittedPortraitClip("throw", [item, { ...sword, socket: "LeftHand" }]),
    ).toBeUndefined();
  }
});

it("rotates the sheath about the fastening on the coat", () => {
  const mesh = new Mesh();
  mesh.position.set(0.2, 0.12, -0.18);
  mesh.rotation.set(0.3, 1.7, -0.4);
  const pivot = () => mesh.localToWorld(new Vector3(0.112, 0, 0));
  const before = pivot(),
    rotation = mesh.quaternion.clone();
  turnThrowSheath(mesh);
  expect(rotation.angleTo(mesh.quaternion)).toBeCloseTo((8 * Math.PI) / 180, 7);
  expect(before.distanceTo(pivot())).toBeLessThan(1e-8);
});

for (const body of ["male", "female"] as const) {
  for (const weapon of ["Shuriken", "Kunai"]) {
    it(`keeps the ${body} ${weapon} attached through release and repeatable on a rotated seek`, () => {
      const root = new Group();
      root.scale.setScalar(fittedHeight(body));
      const hand = new Bone();
      hand.name = "RightHand";
      hand.rotation.set(0.4, 0.8, 0.15);
      const item = new Mesh();
      item.name = weapon;
      item.position.set(0.01, -0.06, 0.02);
      item.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.7);
      item.scale.setScalar(body === "male" ? 1 : 0.96);
      hand.add(item);
      root.add(hand);
      const clip = new AnimationClip("Throw", 2.2, [
        new VectorKeyframeTrack(
          "RightHand.position",
          [0, 0.775, 2.2],
          [0, 0.5, -0.25, 0.2, 1.1, 0, 0, 0.45, 0],
        ),
      ]);
      const ground = () => {
        root.position.y = hand.position.y * 0.015;
      };
      const projectile = bindFittedThrow(root, body, clip, ground);
      root.rotation.y = 1.1;
      const mixer = new AnimationMixer(root);
      const action = mixer.clipAction(clip).play();
      const seek = (seconds: number) => {
        mixer.setTime(seconds);
        ground();
        projectile(action.time);
        root.updateMatrixWorld(true);
        return item.matrixWorld.clone();
      };
      const replacement = item.clone();
      const airborne = seek(0.9);
      expect(item.parent).toBe(root);
      seek(1.95);
      expect(item.visible).toBe(false);
      const held = seek(0.775);
      expect(item.parent).toBe(hand);
      expect(item.visible).toBe(true);
      const next = seek(0.77500001);
      expect(item.parent).toBe(root);
      const loop = seek(3.1);
      for (let i = 0; i < 16; i++) {
        expect(next.elements[i]).toBeCloseTo(held.elements[i]!, 5);
        expect(loop.elements[i]).toBeCloseTo(airborne.elements[i]!, 6);
      }
      expect(held.elements[14]).not.toBeCloseTo(airborne.elements[14]!, 2);
      item.removeFromParent();
      hand.add(replacement);
      seek(0.9);
      expect(item.parent).toBeNull();
      expect(replacement.parent).toBe(root);
      expect(replacement.matrixWorld.equals(airborne)).toBe(true);
      seek(starRelease);
      expect(replacement.parent).toBe(hand);
      expect(replacement.matrixWorld.equals(held)).toBe(true);
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    });
  }
}

for (const [body, weapon] of [
  ["male", "Kunai"],
  ["female", "Kunai"],
  ["male", "ThrownDagger"],
] as const) {
  it(`keeps the ${body} ${weapon} on the fingers through detail changes and restores its own belt socket`, () => {
    const hips = new Bone();
    hips.name = "Hips";
    const bone = (parent: Bone, name: string, x: number, y: number) => {
      const part = new Bone();
      part.name = name;
      part.position.set(x, y, 0);
      parent.add(part);
      return part;
    };
    const hand = bone(hips, "RightHand", 0.1, 0);
    const index = bone(hand, "RightHandIndex1", 0.01, 0);
    const middle = bone(hand, "RightHandMiddle1", -0.01, 0);
    const skeleton = new Skeleton([
      hips,
      hand,
      index,
      middle,
      bone(index, "RightHandIndex2", 0, -0.025),
      bone(middle, "RightHandMiddle2", 0, -0.025),
    ]);
    const knife = new Mesh(undefined, new MeshBasicMaterial());
    knife.name = weapon;
    const holster = new Mesh(undefined, new MeshBasicMaterial());
    if (weapon === "ThrownDagger") {
      holster.name = "ThrownDaggerStowed";
      hips.add(holster);
    }
    knife.position.set(-0.02, 0.01, -0.07);
    knife.rotation.set(0.1, 1.3, -0.45);
    knife.scale.setScalar(0.96);
    hips.add(knife);
    const next = knife.clone();
    const stowed = knife.position.clone();
    const rotation = knife.quaternion.clone();
    const bind = bindCombatStar(skeleton, body);
    if (weapon === "ThrownDagger") {
      bind(0.05, true);
      expect(knife.parent).toBe(hips);
      expect(knife.visible).toBe(false);
      expect(holster.visible).toBe(true);
    }
    bind(starRelease - 0.01, true);
    const grip = knife.position.clone();
    expect(knife.parent).toBe(hand);
    expect(knife.visible).toBe(true);
    if (weapon === "ThrownDagger") expect(holster.visible).toBe(false);
    index.rotateX(0.5);
    bind(starRelease - 0.005, true);
    expect(knife.position.distanceTo(grip)).toBeGreaterThan(0.001);
    knife.removeFromParent();
    hips.add(next);
    bind(starRelease, true);
    expect(next.parent).toBe(hand);
    expect(next.position.distanceTo(knife.position)).toBeLessThan(1e-7);
    expect(next.visible).toBe(false);
    bind(undefined, true);
    if (weapon === "ThrownDagger") {
      expect(holster.visible).toBe(true);
      expect(next.visible).toBe(false);
    }
    bind(undefined, false);
    expect(next.parent).toBe(hips);
    expect(next.position.equals(stowed)).toBe(true);
    expect(next.quaternion.equals(rotation)).toBe(true);
    expect(next.visible).toBe(false);
    bind(0.45, true);
    expect(next.parent).toBe(hand);
    expect(next.visible).toBe(true);
    expect(next.scale.x).toBeCloseTo(0.96);
    holster.geometry.dispose();
    holster.material.dispose();
    skeleton.dispose();
    knife.geometry.dispose();
    knife.material.dispose();
  });
}
