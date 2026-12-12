import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BoxGeometry,
  Group,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  SphereGeometry,
  Vector3,
} from "three";
import {
  configureCharacterEquipment,
  sampleCharacterEquipment,
} from "@/libs/rendering/world3d/characterEquipment";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const release of cleanups.splice(0)) release();
  vi.restoreAllMocks();
});

const fixture = (shape: "blade" | "shield" | "staff" | "head", follows = false) => {
  const root = new Group(),
    hand = new Bone(),
    socket = new Group(),
    geometry =
      shape === "head"
        ? new SphereGeometry(0.2, 8, 6)
        : new BoxGeometry(
            shape === "shield" ? 0.7 : 0.04,
            shape === "shield" ? 1 : 1.5,
            shape === "shield" ? 0.04 : 0.06,
          ),
    material = new MeshStandardMaterial(),
    mesh = new Mesh(geometry, material),
    end = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI);
  hand.name = "hand_r";
  hand.position.y = 1;
  root.add(hand);
  hand.add(socket);
  const follower = new Bone();
  follower.name = "cloth_streamer_root";
  follower.position.set(0.04, 1.1, 0);
  if (follows) hand.add(follower);
  socket.add(mesh);
  socket.position.x = 0.04;
  mesh.position.y = 0.6;
  const clip = new AnimationClip("die", 1, [
      new NumberKeyframeTrack("hand_r.position[x]", [0, 1], [0, 0.4]),
      new NumberKeyframeTrack("hand_r.position[y]", [0, 0.5, 1], [1, 0.5, 0.05]),
      new QuaternionKeyframeTrack(
        "hand_r.quaternion",
        [0, 1],
        [0, 0, 0, 1, ...end.toArray()],
      ),
    ]),
    mixer = new AnimationMixer(root),
    action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const release = configureCharacterEquipment(
    root,
    [socket],
    [],
    [],
    [],
    follows ? new Map([[socket, [follower]]]) : undefined,
  );
  cleanups.push(release, () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    geometry.dispose();
    material.dispose();
  });
  const sample = (time: number) => {
    action.enabled = true;
    action.paused = false;
    mixer.setTime(time);
    sampleCharacterEquipment(root, mixer, clip, time);
    root.updateMatrixWorld(true);
  };
  const floor = () => {
    const p = geometry.getAttribute("position"),
      v = new Vector3();
    let min = Infinity;
    for (let i = 0; i < p.count; i++)
      min = Math.min(min, v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).y);
    return min;
  };
  return {
    root,
    hand,
    socket,
    mesh,
    clip,
    mixer,
    action,
    sample,
    floor,
    follower,
    release,
  };
};

it("keeps baked decoration roots with a released socket through repeat sampling, rewinds and cleanup", () => {
  const f = fixture("staff", true),
    local = f.follower.position.clone(),
    relative = new Vector3(0, 1.1, 0),
    placement = new Group();
  placement.position.set(3, 4, -2);
  placement.rotation.y = 0.7;
  placement.scale.setScalar(2);
  placement.add(f.root);
  for (const phase of [1, 1, 0.1, 0.22, 0.5, 0.9, 1]) {
    f.sample(phase);
    const expected = relative.clone().applyMatrix4(f.socket.matrixWorld);
    expect(
      f.follower.getWorldPosition(new Vector3()).distanceTo(expected),
    ).toBeLessThan(1e-10);
    expect(f.follower.position.toArray()).toEqual(local.toArray());
  }
  const before = f.follower.matrixWorld.clone();
  sampleCharacterEquipment(f.root, f.mixer, f.clip, 1);
  f.root.updateMatrixWorld(true);
  expect(f.follower.matrixWorld.elements).toEqual(before.elements);
  f.release();
  expect(f.follower.parent).toBe(f.hand);
  expect(f.follower.position.toArray()).toEqual(local.toArray());
});

it.each(["blade", "shield", "staff", "head"] as const)(
  "lands solid %s geometry on the floor and restores the fitted socket on a backwards seek",
  (shape) => {
    const f = fixture(shape),
      local = f.socket.matrix.clone(),
      positions = f.mesh.geometry.getAttribute("position").array.slice();
    for (let i = 0; i <= 80; i++) {
      f.sample(i / 80);
      if (i / 80 >= 0.22) expect(f.floor()).toBeGreaterThanOrEqual(0.00999);
    }
    expect(f.socket.parent).toBe(f.root);
    expect(f.floor()).toBeCloseTo(0.01, 5);
    const landed = f.socket.matrixWorld.clone();
    f.sample(0.1);
    expect(f.socket.parent).toBe(f.hand);
    expect(f.socket.matrix.elements).toEqual(local.elements);
    expect(f.hand.position.y).toBeCloseTo(0.9, 6);
    f.sample(1);
    expect(f.socket.matrixWorld.elements).toEqual(landed.elements);
    expect(f.mesh.geometry.getAttribute("position").array).toEqual(positions);
  },
);

it("keeps release continuous, supports a first draw at the clamped end, and restores normal motion", () => {
  const f = fixture("blade");
  f.sample(1);
  expect(f.floor()).toBeCloseTo(0.01, 5);
  expect(f.hand.position.y).toBeCloseTo(0.05, 6);
  f.sample(0.22 - 0.000001);
  const before = f.socket.matrixWorld.clone();
  f.sample(0.22 + 0.000001);
  expect(
    Math.max(
      ...before.elements.map((v, i) => Math.abs(v - f.socket.matrixWorld.elements[i]!)),
    ),
  ).toBeLessThan(0.0001);
  sampleCharacterEquipment(f.root, f.mixer, new AnimationClip("walk", 1, []), 0.4);
  expect(f.socket.parent).toBe(f.hand);
});

it("keeps authored hand momentum after release instead of stopping equipment in midair", () => {
  const f = fixture("blade");
  f.sample(0.22);
  const start = f.socket.position.x;
  f.sample(0.35);
  expect(f.socket.position.x).toBeGreaterThan(start);
  expect(f.floor()).toBeGreaterThanOrEqual(0.00999);
});

it("settles a high release before the death cue ends", () => {
  const f = fixture("blade"),
    height = f.clip.tracks.find((track) => track.name === "hand_r.position[y]")!;
  height.values[0] = 10;
  height.values[1] = 5;
  f.sample(1);
  expect(f.floor()).toBeCloseTo(0.01, 5);
});

it("uses actor-local ground under a rotated scaled placement, ignores flame colliders and supports fixed socket matrices", () => {
  const f = fixture("blade"),
    placement = new Group(),
    glowMaterial = new MeshBasicMaterial(),
    glow = new Mesh(new BoxGeometry(10, 10, 10), glowMaterial);
  glowMaterial.userData.characterFlame = { origin: [0, 0, 0], height: 1 };
  f.socket.add(glow);
  const release = configureCharacterEquipment(f.root, [f.socket]);
  cleanups.push(release, () => {
    glow.geometry.dispose();
    glowMaterial.dispose();
  });
  placement.position.set(3, 4, 5);
  placement.rotation.y = 0.7;
  placement.scale.setScalar(2);
  placement.add(f.root);
  placement.updateMatrixWorld(true);
  f.socket.matrixAutoUpdate = false;
  f.sample(1);
  expect(f.floor()).toBeCloseTo(4.02, 5);
  f.sample(0.1);
  expect(f.socket.parent).toBe(f.hand);
  expect(f.socket.position.x).toBe(0.04);
});
