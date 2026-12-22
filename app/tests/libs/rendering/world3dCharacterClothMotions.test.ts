import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  InterpolateDiscrete,
  InterpolateLinear,
  LoopOnce,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  VectorKeyframeTrack,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { acquireCharacterModelAnimation } from "@/libs/rendering/world3d/characterAnimation";
import {
  configureCharacterCloth,
  isCharacterClothReady,
  prepareCharacterCloth,
  readCharacterClothSettings,
  sampleCharacterCloth,
} from "@/libs/rendering/world3d/characterCloth";
import {
  composeCharacterClothMotion,
  readCharacterClothMotions,
  validateCharacterClothMotionSources,
} from "@/libs/rendering/world3d/characterClothMotions";
import {
  addDrapeJoint,
  cloakJoint,
  fittedCloakDrop,
  weightDrape,
} from "@/libs/rendering/world3d/characterDrape";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { characterAnimationNames } from "@/validators/characterSprites";
import { nativeCharacterAnimations } from "../../setup/nativeCharacterModel";

afterEach(() => vi.restoreAllMocks());

const fixture = (joint = "cloth_skirt") => {
  const scene = new Group(),
    bone = new Bone();
  bone.name = joint;
  bone.userData.characterCloth = {
    length: 0.4,
    collideWithBody: true,
    animationOnly: true,
  };
  scene.add(bone);
  const motions = nativeCharacterAnimations();
  scene.userData.characterClothMotionSources = Object.fromEntries(
    Object.entries(motions).map(([name, reference]) => [name, reference.sha256]),
  );
  const animations = characterAnimationNames
    .filter((name) => name !== "stand")
    .map(
      (name) =>
        new AnimationClip(`cloth:${name}`, 1, [
          new VectorKeyframeTrack(
            `${joint}.position`,
            [0, 0.5, 1],
            [0, 0, 0, 0.02, 0.01, 0.03, 0, 0, 0],
          ),
          new QuaternionKeyframeTrack(
            `${joint}.quaternion`,
            [0, 1],
            [0, 0, 0, 1, 0, 0, 0, 1],
          ),
        ]),
    );
  return { model: { scene, animations } as unknown as GLTF, bone, motions };
};

it.each(["male", "female"] as const)(
  "composes every lazy %s motion through the same lease path as portraits, gameplay and crowds",
  async (body) => {
    const f = fixture(),
      cloth = readCharacterClothMotions(f.model)!;
    const release = vi.fn();
    const acquire = vi
      .spyOn(media, "acquireModelMedia")
      .mockImplementation((reference) => {
        const name = reference.url.split("custom-motion-")[1]!;
        return {
          resource: Promise.resolve({
            animations: [new AnimationClip(name, 1, [])],
          } as unknown as GLTF),
          release,
        };
      });
    for (const name of characterAnimationNames) {
      const key = name === "stand" ? "idle" : name;
      const lease = acquireCharacterModelAnimation(body, name, {
        motions: f.motions,
        cloth: cloth.clips,
      });
      const clip = await lease.resource;
      expect(acquire).toHaveBeenLastCalledWith(f.motions[key]);
      expect(clip.name).toBe(key);
      expect(clip.tracks).toHaveLength(2);
      lease.release();
    }
    expect(release).toHaveBeenCalledTimes(characterAnimationNames.length);
    const plain = acquireCharacterModelAnimation(body, "walk", f.motions);
    expect((await plain.resource).tracks).toHaveLength(0);
    plain.release();
  },
);

const visibilityFixture = () => {
  const f = fixture("cloth_arrow");
  f.bone.userData.characterCloth = {
    length: 0.1,
    animationOnly: true,
    visibilityOnly: true,
  };
  for (const clip of f.model.animations)
    clip.tracks.push(
      new VectorKeyframeTrack(
        "cloth_arrow.scale",
        [0, 0.125, 1],
        clip.name === "cloth:shoot"
          ? [1, 1, 1, 0, 0, 0, 0, 0, 0]
          : [0, 0, 0, 0, 0, 0, 0, 0, 0],
        InterpolateDiscrete,
      ),
    );
  return f;
};

it("uses the same composed clock to release and restore a rigid prop when seeking", () => {
  const f = visibilityFixture();
  expect(readCharacterClothSettings(f.bone).visibilityOnly).toBe(true);
  const cloth = readCharacterClothMotions(f.model)!,
    clip = composeCharacterClothMotion(new AnimationClip("shoot", 1, []), cloth.clips),
    mixer = new AnimationMixer(f.model.scene),
    action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  for (const [time, visible] of [
    [0, 1],
    [0.1249, 1],
    [0.125, 0],
    [1, 0],
    [0, 1],
  ] as const) {
    action.reset().play();
    mixer.setTime(time);
    expect(f.bone.scale.toArray()).toEqual([visible, visible, visible]);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(f.model.scene);
});

it.each([
  "linear",
  "partial",
  "nonuniform",
  "ordinary",
  "descendant",
  "support",
  "rest-scale",
])("rejects an unsafe rigid-prop visibility control: %s", (kind) => {
  const f = visibilityFixture(),
    track = f.model.animations[0]!.tracks[2]!;
  if (kind === "linear") track.setInterpolation(InterpolateLinear);
  if (kind === "partial") track.values[0] = 0.5;
  if (kind === "nonuniform") track.values[0] = 1;
  if (kind === "ordinary") delete f.bone.userData.characterCloth.visibilityOnly;
  if (kind === "support") f.bone.userData.characterCloth.supportsEquipment = true;
  if (kind === "rest-scale") f.bone.scale.setScalar(0.5);
  if (kind === "descendant") f.bone.add(new Bone());
  expect(() => readCharacterClothMotions(f.model)).toThrow();
});

it.each([
  ["skinIndex", "skinWeight"],
  ["joints_1", "weights_1"],
  ["skinIndex1", "skinWeight1"],
] as const)("rejects a visibility control weighted through %s", (indices, weights) => {
  const f = visibilityFixture(),
    geometry = new BufferGeometry();
  if (indices !== "skinIndex") {
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute([1, 0, 0, 0], 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute([0.75, 0, 0, 0], 4));
  }
  geometry.setAttribute(indices, new Uint16BufferAttribute([0, 0, 0, 0], 4));
  geometry.setAttribute(
    weights,
    new Float32BufferAttribute([indices === "skinIndex" ? 1 : 0.25, 0, 0, 0], 4),
  );
  const mesh = new SkinnedMesh(geometry),
    skeleton = new Skeleton([f.bone, new Bone()]);
  mesh.bind(skeleton);
  f.model.scene.add(mesh);
  expect(() => readCharacterClothMotions(f.model)).toThrow("skinned vertices");
  geometry.dispose();
  skeleton.dispose();
});

it("keeps body clips unchanged for ordinary clothing and caches palette-independent compositions", () => {
  const first = fixture(),
    second = fixture("cloth_cape");
  const base = new AnimationClip("walk", 1, [
    new VectorKeyframeTrack("hip.position", [0, 1], [0, 1, 0, 0, 1, 0]),
  ]);
  const a = readCharacterClothMotions(first.model)!,
    b = readCharacterClothMotions(second.model)!;
  validateCharacterClothMotionSources(a, first.motions);
  expect(composeCharacterClothMotion(base, [])).toBe(base);
  const together = composeCharacterClothMotion(base, [...a.clips, ...b.clips]);
  expect(together).toBe(
    composeCharacterClothMotion(base, [...b.clips, ...a.clips, ...a.clips]),
  );
  expect(together.name).toBe("walk");
  expect(together.duration).toBe(base.duration);
  expect(together.tracks).toHaveLength(5);
  expect(base.tracks).toHaveLength(1);
  expect(composeCharacterClothMotion(base, a.clips)).not.toBe(together);
});

it("selects an exact equipment bake for initial and lazy clips without altering the default garment", async () => {
  const f = fixture(),
    hash = "b".repeat(64),
    base = f.model.animations.find((clip) => clip.name === "cloth:walk")!;
  f.model.scene.userData.characterClothMotionVariants = { walk: [hash] };
  const alternate = new AnimationClip(`cloth:walk:${hash}`, 1, [
    new VectorKeyframeTrack(
      "cloth_skirt.position",
      [0, 0.5, 1],
      [0, 0, 0, 0.2, 0.3, 0.1, 0, 0, 0],
    ),
    base.tracks[1]!,
  ]);
  f.model.animations.push(alternate);
  const cloth = readCharacterClothMotions(f.model)!,
    motions = { ...f.motions, walk: { ...f.motions.walk, sha256: hash } },
    selected = validateCharacterClothMotionSources(cloth, motions);
  expect(validateCharacterClothMotionSources(cloth, f.motions)).toContain(base);
  const clip = selected.find((clip) => clip.name === "cloth:walk")!;
  expect(clip).not.toBe(base);
  expect(clip.tracks[0]).toBe(alternate.tracks[0]);
  expect(base.tracks[0]!.values[4]).toBeCloseTo(0.01);
  const release = vi.fn();
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: Promise.resolve({
      animations: [new AnimationClip("walk", 1, [])],
    } as unknown as GLTF),
    release,
  });
  const lease = acquireCharacterModelAnimation("female", "walk", {
    motions,
    cloth: selected,
  });
  expect((await lease.resource).tracks[0]).toBe(alternate.tracks[0]);
  expect(validateCharacterClothMotionSources(cloth, motions)[1]).toBe(selected[1]);
  lease.release();
  expect(release).toHaveBeenCalledTimes(1);
});

it.each(["missing", "undeclared", "duplicate", "same-source"] as const)(
  "rejects %s additional garment bakes",
  (kind) => {
    const f = fixture(),
      hash = kind === "same-source" ? f.motions.walk.sha256 : "b".repeat(64),
      base = f.model.animations.find((c) => c.name === "cloth:walk")!;
    if (kind !== "undeclared")
      f.model.scene.userData.characterClothMotionVariants = {
        walk: kind === "duplicate" ? [hash, hash] : [hash],
      };
    if (kind !== "missing")
      f.model.animations.push(new AnimationClip(`cloth:walk:${hash}`, 1, base.tracks));
    expect(() => readCharacterClothMotions(f.model)).toThrow();
  },
);

it("does not reset or prepare baked controls when an actor seeks backwards or samples a fall", async () => {
  const f = fixture(),
    scene = f.model.scene;
  const release = configureCharacterCloth(scene, [f.bone]);
  const base = new AnimationClip("die", 1, []);
  const clip = composeCharacterClothMotion(
    base,
    readCharacterClothMotions(f.model)!.clips,
  );
  await prepareCharacterCloth(scene, [clip]);
  expect(isCharacterClothReady(scene, clip)).toBe(true);
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  for (const time of [0.5, 0.9, 0.5, 0, 1, 0.5]) {
    action.reset().play();
    mixer.setTime(time);
    const before = f.bone.position.clone();
    sampleCharacterCloth(scene, clip, time);
    expect(f.bone.position.equals(before)).toBe(true);
    if (time === 0.5) expect(f.bone.position.x).toBeCloseTo(0.02, 6);
  }
  release();
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
});

it("shares identical baked controls without adding tracks or changing the body clip", () => {
  const first = fixture(),
    second = fixture(),
    body = new AnimationClip("walk", 1, []);
  const clip = composeCharacterClothMotion(body, [
    ...first.model.animations,
    ...second.model.animations,
  ]);
  expect(clip.tracks).toHaveLength(2);
  expect(body.tracks).toHaveLength(0);
  const scene = new Group();
  scene.add(first.bone);
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  mixer.setTime(0.5);
  expect(first.bone.position.toArray()).toEqual([
    Math.fround(0.02),
    Math.fround(0.01),
    Math.fround(0.03),
  ]);
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
});

it("rejects stale body bakes, duration changes and conflicting controls", () => {
  const f = fixture(),
    cloth = readCharacterClothMotions(f.model)!;
  expect(() =>
    validateCharacterClothMotionSources(cloth, {
      ...f.motions,
      walk: { ...f.motions.walk, sha256: "b".repeat(64) },
    }),
  ).toThrow("does not match");
  expect(() =>
    composeCharacterClothMotion(new AnimationClip("walk", 2, []), cloth.clips),
  ).toThrow("duration");
  const duplicate = fixture();
  duplicate.model.animations.find((clip) => clip.name === "cloth:walk")!
    .tracks[0]!.values[0] = 0.1;
  expect(() =>
    composeCharacterClothMotion(new AnimationClip("walk", 1, []), [
      ...cloth.clips,
      ...duplicate.model.animations,
    ]),
  ).toThrow("same joint");
});

it.each([
  ["missing motion", (f: ReturnType<typeof fixture>) => f.model.animations.pop()],
  [
    "duplicate motion",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[1]!.name = f.model.animations[0]!.name;
    },
  ],
  [
    "unowned joint",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[0]!.name = "cloth_elsewhere.position";
    },
  ],
  [
    "body joint",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[0]!.name = "hand_r.position";
    },
  ],
  [
    "NaN",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[0]!.values[0] = NaN;
    },
  ],
  [
    "unordered time",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[0]!.times[1] = -1;
    },
  ],
  [
    "partial trajectory",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[0]!.times[2] = 0.9;
    },
  ],
  [
    "invalid rotation",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[1]!.values[3] = 2;
    },
  ],
  [
    "open loop",
    (f: ReturnType<typeof fixture>) => {
      f.model.animations[0]!.tracks[0]!.values[6] = 0.02;
    },
  ],
  [
    "missing motion revision",
    (f: ReturnType<typeof fixture>) => {
      delete f.model.scene.userData.characterClothMotionSources;
    },
  ],
] as const)("rejects malformed offline cloth: %s", (_name, corrupt) => {
  const f = fixture();
  corrupt(f);
  expect(() => readCharacterClothMotions(f.model)).toThrow();
});

it("keeps the braided nape fixed and settles both tips by the same amount", () => {
  const chest = new Bone();
  chest.name = "chest";
  const rig = addDrapeJoint([chest], "hair");
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0, 1.52, -0.28, -0.1, 1.19, -0.27, 0.1, 1.19, -0.31],
      3,
    ),
  );
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  weightDrape(geometry, rig, { distance: 0.1, braided: true });
  const weights = geometry.getAttribute("skinWeight");
  expect(weights.getX(0)).toBe(1);
  for (const i of [1, 2]) {
    expect(weights.getX(i)).toBeCloseTo(0.9);
    expect(weights.getW(i)).toBeCloseTo(0.1);
  }
});

it("settles only the free hair length on impact and restores it on rewind", () => {
  const chest = new Bone();
  chest.name = "chest";
  const bones = [chest];
  const rig = addDrapeJoint(bones, "hair");
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 1.65, 0, 0, 0.7, -0.3], 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new Uint16BufferAttribute([0, 0, 0, 0, 0, 2, 0, 0], 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 0.87, 0.13, 0, 0], 4),
  );
  weightDrape(geometry, rig, { distance: 0.35, braided: false });
  const weights = geometry.getAttribute("skinWeight");
  expect(weights.getX(0)).toBe(1);
  expect(weights.getX(1)).toBeCloseTo(0.52);
  expect(weights.getY(1)).toBeCloseTo(0.13);
  expect(weights.getW(1)).toBeCloseTo(0.35);
  expect(geometry.getAttribute("skinIndex").getW(1)).toBe(rig.ends);
  const fall = new AnimationClip("die", 2, []);
  const walk = new AnimationClip("walk", 1, []);
  expect(composeCharacterClothMotion(walk, [], ["hair"])).toBe(walk);
  const motion = composeCharacterClothMotion(fall, [], ["hair"]);
  expect(composeCharacterClothMotion(fall, [], ["hair"])).toBe(motion);
  expect(composeCharacterClothMotion(fall, [])).toBe(fall);
  expect(fall.tracks).toHaveLength(0);
  const mixer = new AnimationMixer(chest);
  const action = mixer.clipAction(motion).setLoop(LoopOnce, 1).play();
  action.clampWhenFinished = true;
  const ends = bones[rig.ends];
  mixer.setTime(1.5);
  expect(ends?.position.z).toBe(0);
  mixer.setTime(1.94);
  expect(ends?.position.z).toBeGreaterThan(0.95);
  mixer.setTime(0);
  expect(ends?.position.z).toBe(0);
  mixer.stopAllAction();
  geometry.dispose();
});

it("settles the shorter ends without moving their roots or changing the standing silhouette", () => {
  const chest = new Bone();
  chest.name = "chest";
  const rig = addDrapeJoint([chest], "hair");
  const geometry = new BufferGeometry();
  const positions = new Float32BufferAttribute(
    [0, 1.58, -0.12, 0, 1.36, -0.35, 0, 1.11, -0.35],
    3,
  );
  const rest = positions.array.slice();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  weightDrape(geometry, rig, {
    distance: 0.08,
    braided: false,
    shortTips: true,
    tipDrop: 0.03,
  });
  const weights = geometry.getAttribute("skinWeight");
  expect(positions.array).toEqual(rest);
  expect(weights.getX(0)).toBe(1);
  expect(weights.getW(1)).toBeCloseTo(0.08);
  expect(weights.getW(2)).toBeCloseTo(0.11);
  expect(weights.getX(2) + weights.getW(2)).toBeCloseTo(1);
  geometry.dispose();
});

it.each(["thread-streamers", "ragged-guard-sash", "court-coat"])(
  "settles loose ends of %s without moving the waist or removing wind",
  (profile) => {
    const shape = fittedCloakDrop(profile);
    if (!shape) throw Error("Missing cloth shape");
    expect(cloakJoint(shape)).toBe("cloak");
    const base = new Bone();
    base.name = "base";
    const rig = addDrapeJoint([base], "cloak");
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(
        [0, 1.04, -0.15, -0.5, 0.4, -0.23, 0.5, 0.4, -0.23],
        3,
      ),
    );
    geometry.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute(
        Array.from({ length: 3 }, () => [0, 2, 0, 0]).flat(),
        4,
      ),
    );
    geometry.setAttribute(
      "skinWeight",
      new Float32BufferAttribute(
        Array.from({ length: 3 }, () => [0.65, 0.35, 0, 0]).flat(),
        4,
      ),
    );
    weightDrape(geometry, rig, shape);
    const weights = geometry.getAttribute("skinWeight");
    expect(weights.getW(0)).toBe(0);
    expect(weights.getW(1)).toBeGreaterThan(weights.getW(2));
    for (let i = 0; i < 3; i++) {
      expect(weights.getY(i)).toBeCloseTo(0.35);
      expect(weights.getX(i) + weights.getW(i)).toBeCloseTo(0.65);
    }
    geometry.dispose();
  },
);

it("settles the rear kimono panel while leaving the belt, front and wind weights in place", () => {
  const base = new Bone();
  base.name = "base";
  const rig = addDrapeJoint([base], "cloak");
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0, 1.05, -0.25, 0, 0.25, 0.16, -0.2, 0.25, -0.36, 0.2, 0.25, -0.36],
      3,
    ),
  );
  geometry.setAttribute(
    "skinIndex",
    new Uint16BufferAttribute(Array.from({ length: 4 }, () => [0, 2, 0, 0]).flat(), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute(
      Array.from({ length: 4 }, () => [0.65, 0.35, 0, 0]).flat(),
      4,
    ),
  );
  weightDrape(geometry, rig, "kimono");
  const weights = geometry.getAttribute("skinWeight");
  expect(weights.getW(0)).toBe(0);
  expect(weights.getW(1)).toBe(0);
  expect(weights.getW(2)).toBeGreaterThan(weights.getW(3));
  expect(weights.getW(3)).toBeGreaterThan(0);
  for (let i = 0; i < 4; i++) {
    expect(weights.getY(i)).toBeCloseTo(0.35);
    expect(weights.getX(i) + weights.getW(i)).toBeCloseTo(0.65);
  }
  geometry.dispose();
});

it("draws swept hair toward the back without adding travel on landing", () => {
  const chest = new Bone();
  chest.name = "chest";
  const rig = addDrapeJoint([chest], "hair");
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 1.6, -0.15, 0, 1.25, -0.55, 0, 1.2, -0.38], 3),
  );
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const straight = geometry.clone();
  const shape = { distance: 0.21, braided: false };
  weightDrape(straight, rig, shape);
  weightDrape(geometry, rig, { ...shape, drape: 0.18 });
  const position = geometry.getAttribute("position");
  const weights = geometry.getAttribute("skinWeight");
  expect(position.getZ(0)).toBeCloseTo(-0.15);
  expect(position.getZ(1)).toBeCloseTo(-0.37);
  expect(position.getZ(2)).toBeGreaterThan(-0.38);
  for (let i = 0; i < position.count; i++) {
    expect(weights.getX(i) + weights.getW(i)).toBeCloseTo(1);
    expect(position.getZ(i) + weights.getW(i)).toBeCloseTo(
      straight.getAttribute("position").getZ(i) +
        straight.getAttribute("skinWeight").getW(i),
    );
  }
  straight.dispose();
  geometry.dispose();
});

it("curves braid tips at rest and reserves the remaining travel for landing", () => {
  const chest = new Bone();
  chest.name = "chest";
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 1.52, -0.13, 0, 1.19, -0.27], 3),
  );
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(8), 4));
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  weightDrape(geometry, addDrapeJoint([chest], "hair"), {
    distance: 0.145,
    braided: true,
    drape: 0.075,
  });
  const position = geometry.getAttribute("position");
  expect(position.getZ(0)).toBeCloseTo(-0.13);
  expect(position.getY(0)).toBeCloseTo(1.52);
  expect(position.getZ(1)).toBeCloseTo(-0.195);
  expect(position.getY(1)).toBeCloseTo(1.115);
  expect(geometry.getAttribute("skinWeight").getW(1)).toBeCloseTo(0.07);
  geometry.dispose();
});

it("settles jacket side panels and long tips while retaining the collar, centre and wind", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0.2, 1.4, -0.1, 0, 0.82, -0.1, -0.2, 0.82, -0.1, 0.2, 0.82, -0.1],
      3,
    ),
  );
  geometry.setAttribute(
    "skinIndex",
    new Uint16BufferAttribute(Array(4).fill([0, 1, 0, 0]).flat(), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute(Array(4).fill([0.85, 0.15, 0, 0]).flat(), 4),
  );
  const locks = geometry.clone();
  const rig = { index: 0, ends: 2 };
  weightDrape(geometry, rig, "jacketCloak");
  const w = geometry.getAttribute("skinWeight");
  expect(w.getW(0)).toBe(0);
  expect(w.getW(1)).toBe(0);
  for (const i of [2, 3]) {
    expect(w.getW(i)).toBeCloseTo(0.23);
    expect(w.getY(i)).toBeCloseTo(0.15);
    expect(w.getX(i) + w.getY(i) + w.getW(i)).toBeCloseTo(1);
  }
  weightDrape(locks, rig, { distance: 0, braided: false, tipDrop: 0.14 });
  expect(locks.getAttribute("skinWeight").getW(0)).toBe(0);
  expect(locks.getAttribute("skinWeight").getW(1)).toBeCloseTo(0.14);
  expect(locks.getAttribute("position").array).toEqual(
    geometry.getAttribute("position").array,
  );
  geometry.dispose();
  locks.dispose();
});

it("settles shoulder and waist panels independently and resets both when replaying", () => {
  const base = new Bone();
  base.name = "base";
  const chest = new Bone();
  chest.name = "chest";
  base.add(chest);
  const bones = [base, chest, new Bone()];
  const mantle = addDrapeJoint(bones, "mantle");
  const cloak = addDrapeJoint(bones, "cloak");
  expect(bones[mantle.ends]?.parent).toBe(chest);
  expect(bones[cloak.ends]?.parent).toBe(base);
  for (const profile of [
    "long-field-scarf",
    "frayed-shoulder-mantle",
    "cloak",
    "plain-travel-cloak",
    "ragged-serpent-cloak",
  ]) {
    const shape = fittedCloakDrop(profile);
    if (!shape) throw new Error("Missing cloth shape");
    const shoulder =
      profile === "long-field-scarf" || profile === "frayed-shoulder-mantle";
    expect(cloakJoint(shape)).toBe(shoulder ? "mantle" : "cloak");
    const rig = shoulder ? mantle : cloak;
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 1.46, -0.1, -0.21, 0.65, -0.4], 3),
    );
    geometry.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute([rig.index, 0, 0, 0, rig.index, 2, 0, 0], 4),
    );
    geometry.setAttribute(
      "skinWeight",
      new Float32BufferAttribute([1, 0, 0, 0, 0.8, 0.2, 0, 0], 4),
    );
    weightDrape(geometry, rig, shape);
    const weights = geometry.getAttribute("skinWeight");
    expect(weights.getX(0)).toBe(1);
    expect(weights.getY(1)).toBeCloseTo(0.2);
    expect(weights.getW(1)).toBeGreaterThan(0);
    expect(weights.getX(1) + weights.getW(1)).toBeCloseTo(0.8);
    expect(geometry.getAttribute("skinIndex").getW(1)).toBe(rig.ends);
    geometry.dispose();
  }
  expect(fittedCloakDrop("wind-mantle")).toBeUndefined();
  const clip = composeCharacterClothMotion(
    new AnimationClip("die", 1, []),
    [],
    ["mantle", "cloak"],
  );
  const mixer = new AnimationMixer(base);
  mixer.clipAction(clip).setLoop(LoopOnce, 1).play().clampWhenFinished = true;
  mixer.setTime(0.98);
  for (const part of [mantle, cloak])
    expect(bones[part.ends]?.position.z).toBeCloseTo(1);
  mixer.setTime(0.7);
  for (const part of [mantle, cloak]) expect(bones[part.ends]?.position.z).toBe(0);
  mixer.stopAllAction();
});

it("settles the cloak before the hair while preserving collar and wind weights", () => {
  const base = new Bone();
  base.name = "base";
  const chest = new Bone();
  chest.name = "chest";
  base.add(chest);
  const bones = [base, chest, new Bone()];
  const cloak = addDrapeJoint(bones, "cloak");
  const hair = addDrapeJoint(bones, "hair");
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 1.4, -0.35, 0, 0.55, -0.35, 0, 0.55, -0.1], 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new Uint16BufferAttribute([0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0], 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 0.8, 0.2, 0, 0, 1, 0, 0, 0], 4),
  );
  weightDrape(geometry, cloak, "cloak");
  const weights = geometry.getAttribute("skinWeight");
  expect(weights.getX(0)).toBe(1);
  expect(weights.getX(2)).toBe(1);
  expect(weights.getX(1)).toBeCloseTo(0.54);
  expect(weights.getY(1)).toBeCloseTo(0.2);
  expect(weights.getW(1)).toBeCloseTo(0.26);
  expect(geometry.getAttribute("skinIndex").getW(1)).toBe(cloak.ends);
  const fall = new AnimationClip("die", 2, []);
  const clip = composeCharacterClothMotion(fall, [], ["hair", "cloak"]);
  expect(clip.tracks).toHaveLength(2);
  expect(fall.tracks).toHaveLength(0);
  const mixer = new AnimationMixer(base);
  mixer.clipAction(clip).setLoop(LoopOnce, 1).play().clampWhenFinished = true;
  mixer.setTime(1.6);
  expect(bones[cloak.ends]?.position.z).toBeGreaterThan(0);
  expect(bones[hair.ends]?.position.z).toBe(0);
  mixer.setTime(1.96);
  for (const part of [cloak, hair]) expect(bones[part.ends]?.position.z).toBeCloseTo(1);
  mixer.setTime(0);
  for (const part of [cloak, hair]) expect(bones[part.ends]?.position.z).toBe(0);
  mixer.stopAllAction();
  geometry.dispose();
});
