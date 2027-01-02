import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import {
  configureCharacterEquipment,
  sampleCharacterEquipment,
} from "@/libs/rendering/world3d/characterEquipment";
import { applyCharacterBoneTransform } from "@/libs/rendering/world3d/characterSkinning";
import { characterClothValidator } from "@/validators/characterModel";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const release of cleanups.splice(0)) release();
  vi.restoreAllMocks();
});

const fixture = (
  shape: "blade" | "shield" | "staff" | "head",
  follows = false,
  offset = 0.6,
  handName = "hand_r",
  tilt = 0,
) => {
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
  hand.name = handName;
  hand.position.y = 1;
  root.add(hand);
  hand.add(socket);
  const follower = new Bone();
  follower.name = "cloth_streamer_root";
  follower.position.set(0.04, 1.1, 0);
  if (follows) hand.add(follower);
  socket.add(mesh);
  socket.position.x = 0.04;
  mesh.position.y = offset;
  mesh.rotation.z = tilt;
  const clip = new AnimationClip("die", 1, [
      new NumberKeyframeTrack(`${handName}.position[x]`, [0, 1], [0, 0.4]),
      new NumberKeyframeTrack(`${handName}.position[y]`, [0, 0.5, 1], [1, 0.5, 0.05]),
      new QuaternionKeyframeTrack(
        `${handName}.quaternion`,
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

const solidFollowerFixture = (
  options: {
    weightSlot?: 1 | 8;
    flame?: boolean;
    deferSetup?: boolean;
    mixed?: boolean;
    solid?: boolean;
  } = {},
) => {
  const root = new Group(),
    hand = new Bone(),
    follower = new Bone(),
    child = new Bone(),
    socket = new Group(),
    barGeometry = new BoxGeometry(0.08, 0.012, 0.012),
    caseGeometry = new BoxGeometry(0.12, 0.12, 0.02),
    barMaterial = new MeshStandardMaterial(),
    caseMaterial = new MeshStandardMaterial(),
    bar = new Mesh(barGeometry, barMaterial);
  hand.name = "hand_r";
  hand.position.y = 1;
  follower.name = "cloth_case_root";
  follower.userData.characterCloth = {
    length: 0.15,
    animationOnly: true,
    supportsEquipment: options.solid !== false,
  };
  child.name = "cloth_case_tip";
  root.add(hand);
  hand.add(socket, follower);
  follower.add(child);
  socket.add(bar);
  caseGeometry.translate(0, 0.85, 0);
  const count = caseGeometry.getAttribute("position").count,
    extraWeights = options.weightSlot === 8,
    component = extraWeights ? 3 : 0,
    indices = new Uint16BufferAttribute(new Uint16Array(count * 4), 4),
    weights = new Float32BufferAttribute(
      Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === component ? 1 : 0)),
      4,
    );
  caseGeometry.setAttribute("skinIndex", indices);
  caseGeometry.setAttribute(
    "skinWeight",
    extraWeights ? new Float32BufferAttribute(new Float32Array(count * 4), 4) : weights,
  );
  if (extraWeights) {
    caseGeometry.setAttribute("skinIndex1", indices.clone());
    caseGeometry.setAttribute("skinWeight1", weights);
  }
  if (options.flame) caseMaterial.userData.characterFlame = { height: 1 };
  if (options.mixed) {
    caseGeometry.setAttribute(
      "skinWeight",
      new Float32BufferAttribute(
        Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 0.4 : 0)),
        4,
      ),
    );
    caseGeometry.setAttribute(
      "skinIndex1",
      new Uint16BufferAttribute(
        Uint16Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
        4,
      ),
    );
    caseGeometry.setAttribute(
      "skinWeight1",
      new Float32BufferAttribute(
        Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 0.6 : 0)),
        4,
      ),
    );
  }
  const mesh = new SkinnedMesh(caseGeometry, caseMaterial),
    rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.35);
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton([follower, child]);
  mesh.bind(skeleton);
  const clip = new AnimationClip("die", 1, [
      new NumberKeyframeTrack("hand_r.position[x]", [0, 1], [0, 0.4]),
      new NumberKeyframeTrack("hand_r.position[y]", [0, 1], [1, 0.05]),
      new NumberKeyframeTrack(
        "cloth_case_root.position[x]",
        [0, 0.22, 1],
        [0, 0.06, 0.06],
      ),
      new QuaternionKeyframeTrack(
        "cloth_case_root.quaternion",
        [0, 0.22, 1],
        [0, 0, 0, 1, ...rotation.toArray(), ...rotation.toArray()],
      ),
      ...(options.mixed
        ? [
            new NumberKeyframeTrack(
              "cloth_case_tip.position[z]",
              [0, 0.22, 0.6, 1],
              [0, 0, -0.2, 0.08],
            ),
            new QuaternionKeyframeTrack(
              "cloth_case_tip.quaternion",
              [0, 0.22, 0.6, 1],
              [
                0,
                0,
                0,
                1,
                0,
                0,
                0,
                1,
                ...new Quaternion()
                  .setFromAxisAngle(new Vector3(1, 0, 0), 0.8)
                  .toArray(),
                ...new Quaternion()
                  .setFromAxisAngle(new Vector3(0, 1, 0), -0.6)
                  .toArray(),
              ],
            ),
            new QuaternionKeyframeTrack(
              "hand_r.quaternion",
              [0, 0.5, 1],
              [
                0,
                0,
                0,
                1,
                ...new Quaternion()
                  .setFromAxisAngle(new Vector3(0, 0, 1), 0.7)
                  .toArray(),
                ...new Quaternion()
                  .setFromAxisAngle(new Vector3(0, 1, 0), -0.8)
                  .toArray(),
              ],
            ),
          ]
        : []),
    ]),
    mixer = new AnimationMixer(root);
  let release = () => {},
    selected: AnimationClip | undefined;
  const configure = () => {
    release = configureCharacterEquipment(
      root,
      [socket],
      [],
      [],
      // Baked followers are outside the simulated fabric collection.
      [],
      new Map([[socket, [follower]]]),
    );
  };
  if (!options.deferSetup) configure();
  const sample = (time: number, motion = clip) => {
    if (selected !== motion) {
      mixer.stopAllAction();
      const action = mixer.clipAction(motion).reset().setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      selected = motion;
    }
    const action = mixer.clipAction(motion);
    action.enabled = true;
    action.paused = false;
    mixer.setTime(time);
    sampleCharacterEquipment(root, mixer, motion, time);
    root.updateMatrixWorld(true);
  };
  const floor = () => {
    const point = new Vector3();
    let min = Infinity;
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(caseGeometry.getAttribute("position"), i);
      applyCharacterBoneTransform.call(mesh, i, point, false);
      min = Math.min(min, point.applyMatrix4(mesh.matrixWorld).y);
    }
    for (let i = 0; i < barGeometry.getAttribute("position").count; i++)
      min = Math.min(
        min,
        point
          .fromBufferAttribute(barGeometry.getAttribute("position"), i)
          .applyMatrix4(bar.matrixWorld).y,
      );
    return min;
  };
  cleanups.push(() => {
    release();
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    skeleton.dispose();
    barGeometry.dispose();
    caseGeometry.dispose();
    barMaterial.dispose();
    caseMaterial.dispose();
  });
  return {
    root,
    hand,
    follower,
    socket,
    mesh,
    clip,
    mixer,
    sample,
    floor,
    configure,
    release: () => release(),
  };
};

it.each([1, 8] as const)(
  "lands a posed solid follower with its only weight in slot %i",
  (weightSlot) => {
    const f = solidFollowerFixture({ weightSlot }),
      placement = new Group();
    placement.position.set(3, 4, -2);
    placement.rotation.y = 0.7;
    placement.scale.setScalar(2);
    placement.add(f.root);
    const positions = f.mesh.geometry.getAttribute("position").array.slice();
    f.sample(1);
    expect(f.floor()).toBeCloseTo(4.02, 5);
    const landed = f.socket.matrixWorld.clone();
    for (const phase of [1, 0.1, 0.22, 0.35, 0.5, 0.75, 1]) {
      f.sample(phase);
      expect(f.mixer.time).toBe(phase);
      if (phase >= 0.22) expect(f.floor()).toBeGreaterThanOrEqual(4.01999);
    }
    expect(f.socket.matrixWorld.elements).toEqual(landed.elements);
    f.sample(0.22);
    const start = f.socket.position.x;
    f.sample(0.35);
    expect(f.socket.position.x).toBeGreaterThan(start);
    expect(f.mesh.geometry.getAttribute("position").array).toEqual(positions);
    f.release();
    expect(f.follower.parent).toBe(f.hand);
    expect(f.socket.parent).toBe(f.hand);
  },
);

it("keeps flame followers out of solid landing support", () => {
  const f = solidFollowerFixture({ flame: true });
  f.sample(1);
  expect(f.socket.position.y).toBeCloseTo(0.016, 6);
  expect(f.floor()).toBeLessThan(0);
});

it("keeps flexible followers outside the solid landing contract", () => {
  expect(characterClothValidator.parse({ length: 0.15 }).supportsEquipment).toBe(false);
  expect(
    characterClothValidator.safeParse({ length: 0.15, supportsEquipment: true })
      .success,
  ).toBe(false);
  expect(
    characterClothValidator.parse({
      length: 0.15,
      animationOnly: true,
      supportsEquipment: true,
    }).supportsEquipment,
  ).toBe(true);
  const f = solidFollowerFixture({ solid: false });
  const sample = vi.spyOn(f.mesh.geometry, "getAttribute");
  f.sample(0.5);
  f.sample(1);
  expect(sample).not.toHaveBeenCalled();
  expect(f.socket.position.y).toBeCloseTo(0.016, 6);
  expect(f.floor()).toBeLessThan(0);
});

it("keeps moving mixed followers above their actor's floor through forward frames, repeats and rewinds", () => {
  const f = solidFollowerFixture({ mixed: true }),
    placement = new Group();
  placement.position.set(3, 4, -2);
  placement.rotation.y = 1.2;
  placement.scale.setScalar(1.7);
  placement.add(f.root);
  const track = f.clip.tracks.find((track) => track.name === "hand_r.quaternion");
  if (!(track instanceof QuaternionKeyframeTrack))
    throw new Error("Missing authored hand rotation");
  const source = track.InterpolantFactoryMethodLinear(),
    expected = new Quaternion();
  for (const phase of [
    ...Array.from({ length: 95 }, (_, i) => 0.22 + (i / 94) * 0.78),
    1,
    0.6,
    0.6,
    0.1,
    0.22,
    0.9,
    1,
  ]) {
    f.sample(phase);
    expected.fromArray(source.evaluate(phase));
    for (const component of ["x", "y", "z", "w"] as const)
      expect(Math.abs(f.hand.quaternion[component] - expected[component])).toBeLessThan(
        1e-7,
      );
    expect(f.mixer.time).toBe(phase);
    if (phase >= 0.22) expect(f.floor()).toBeGreaterThanOrEqual(4.01699);
  }
  expect(f.floor()).toBeCloseTo(4.017, 5);
  const landed = f.socket.matrixWorld.clone();
  f.sample(0.35);
  f.sample(1);
  expect(f.socket.matrixWorld.elements).toEqual(landed.elements);
});

it.each(["blade", "shield", "staff", "head"] as const)(
  "keeps %s drops identical with an empty decoration root",
  (shape) => {
    const plain = fixture(shape),
      decorated = fixture(shape, true);
    for (const phase of [1, 0, 0.1, 0.22, 0.35, 0.5, 0.75, 1]) {
      plain.sample(phase);
      decorated.sample(phase);
      expect(decorated.socket.matrixWorld.elements).toEqual(
        plain.socket.matrixWorld.elements,
      );
    }
  },
);

it("rolls back roots after failed setup and restores the requested clock after a failed release probe", () => {
  const f = solidFollowerFixture({ deferSetup: true }),
    other = new Group(),
    wrong = new Bone(),
    geometry = new BoxGeometry(0.02, 0.02, 0.02),
    material = new MeshStandardMaterial();
  f.hand.add(other);
  f.root.add(wrong);
  other.add(new Mesh(geometry, material));
  cleanups.push(() => {
    geometry.dispose();
    material.dispose();
  });
  expect(() =>
    configureCharacterEquipment(
      f.root,
      [f.socket, other],
      [],
      [],
      [f.mesh],
      new Map([
        [f.socket, [f.follower]],
        [other, [wrong]],
      ]),
    ),
  ).toThrow("Equipment cloth must share its attachment joint");
  expect(f.follower.parent).toBe(f.hand);
  f.configure();
  const bones = f.mesh.skeleton.bones;
  f.mesh.skeleton.bones = [];
  expect(() => f.sample(1)).toThrow();
  expect(f.mixer.time).toBe(1);
  expect(f.hand.position.y).toBeCloseTo(0.05, 6);
  f.mesh.skeleton.bones = bones;
  f.sample(1);
  expect(f.floor()).toBeCloseTo(0.01, 5);
});

it("captures each clip's follower pose when switching between clamped falls", () => {
  const f = solidFollowerFixture(),
    other = f.clip.clone(),
    track = other.tracks.find((track) => track.name === "cloth_case_root.position[x]")!;
  track.values[1] = -0.07;
  track.values[2] = -0.07;
  f.sample(1);
  const original = f.socket.matrixWorld.clone();
  f.sample(1, other);
  expect(f.floor()).toBeCloseTo(0.01, 5);
  const switched = f.socket.matrixWorld.clone();
  f.sample(0.1);
  f.sample(1, other);
  expect(f.socket.matrixWorld.elements).toEqual(switched.elements);
  f.sample(1);
  expect(f.socket.matrixWorld.elements).toEqual(original.elements);
});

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

it.each([-1, 1])(
  "drops a stationary round weapon clear of the body on side %i",
  (side) => {
    const f = fixture("head", false, 0);
    const x = f.clip.tracks.find((track) => track.name === "hand_r.position[x]");
    x?.values.fill(side * 0.26);
    f.sample(0.22);
    const start = f.socket.position.x;
    f.sample(0.32);
    expect(Math.abs(f.socket.position.x - start)).toBeLessThanOrEqual(0.201);
    f.sample(1);
    const points = f.mesh.geometry.getAttribute("position");
    const point = new Vector3();
    for (let i = 0; i < points.count; i++) {
      point.fromBufferAttribute(points, i).applyMatrix4(f.mesh.matrixWorld);
      expect(side * point.x).toBeGreaterThanOrEqual(0.4999);
    }
  },
);

it.each([-1, 1])("lands an offset staff outside a custom joint on side %i", (side) => {
  const f = fixture("staff", false, 0.4, "bone_13", -0.65);
  f.clip.tracks[0]?.values.fill(side * 0.6);
  f.sample(1);
  const points = f.mesh.geometry.getAttribute("position");
  const point = new Vector3();
  let near = Infinity;
  for (let i = 0; i < points.count; i++) {
    point.fromBufferAttribute(points, i).applyMatrix4(f.mesh.matrixWorld);
    near = Math.min(near, side * point.x);
  }
  expect(near).toBeCloseTo(0.85, 4);
  expect(f.floor()).toBeCloseTo(0.01, 5);
});

it.each(["hand1", "hand-1"])(
  "clears the fitted cuff on a short drop from %s",
  (hand) => {
    const f = fixture("head", false, 0, hand);
    const side = hand === "hand1" ? 1 : -1;
    f.clip.tracks[0]?.values.fill(side * 0.1);
    f.clip.tracks[1]?.values.fill(0.6);
    f.sample(0.22);
    const start = f.socket.position.x;
    f.sample(0.32);
    expect(Math.abs(f.socket.position.x - start)).toBeLessThanOrEqual(0.281);
    f.sample(1);
    expect(side * f.socket.position.x - 0.2).toBeGreaterThanOrEqual(0.5599);
    expect(f.floor()).toBeCloseTo(0.01, 5);
  },
);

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
