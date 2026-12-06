import { expect, it } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  LoopOnce,
  Matrix4,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import { extendCharacterClothRig } from "@/libs/rendering/world3d/characterCloth";
import { sampleCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import { createCharacterPoseAtlas } from "@/libs/rendering/world3d/characterPoseAtlas";

it.each([93, 127])(
  "composes bounded pieces within the total rig budget from %s base joints",
  (count) => {
    const root = new Group(),
      bones = Array.from({ length: count }, (_, i) => {
        const bone = new Bone();
        bone.name = `base_${i}`;
        root.add(bone);
        return bone;
      }),
      geometry = new BufferGeometry(),
      material = new MeshStandardMaterial(),
      pieces = ["hair", "cape"].map((name) => {
        const parent = new Bone(),
          mesh = new SkinnedMesh(geometry, material),
          joints = Array.from({ length: 9 }, (_, i) => {
            const bone = new Bone();
            bone.name = `cloth_${name}_${i}`;
            bone.userData.characterCloth = { length: 0.1 };
            return bone;
          });
        parent.name = "base_0";
        parent.add(...joints);
        mesh.skeleton = new Skeleton([parent, ...joints]);
        return { meshes: [mesh], parent };
      });
    try {
      if (count === 127) {
        expect(() => extendCharacterClothRig(root, bones, pieces)).toThrow(
          "128 total joints",
        );
        expect(bones).toHaveLength(128);
      } else {
        expect(extendCharacterClothRig(root, bones, pieces)).toHaveLength(18);
        expect(bones).toHaveLength(111);
        expect(root.getObjectByName("cloth_hair_0")?.parent).toBe(bones[0]);
        expect(root.getObjectByName("cloth_cape_8")?.parent).toBe(bones[0]);
      }
      for (const piece of pieces) expect(piece.parent.children).toHaveLength(9);
    } finally {
      for (const piece of pieces)
        for (const mesh of piece.meshes) mesh.skeleton.dispose();
      geometry.dispose();
      material.dispose();
    }
  },
);

const fixture = (support?: [number, number, number][], gravity = 1) => {
  const root = new Group(),
    back = new Bone(),
    tail = new Bone();
  back.name = "back";
  back.position.y = 1;
  tail.name = "cloth_cape_tail";
  tail.userData.characterCloth = {
    length: 0.6,
    stiffness: 0,
    gravity,
    sway: 0.04,
    radius: 0.02,
    support,
  };
  back.add(tail);
  root.add(back);
  root.updateMatrixWorld(true);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-0.1, 1, 0, 0.1, 1, 0, 0, 0.4, 0]), 3),
  );
  geometry.setAttribute(
    "normal",
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint16Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
  root.add(mesh);
  mesh.bind(new Skeleton([back, tail]), new Matrix4());
  const template = new Group(),
    targetBack = new Bone(),
    templateMesh = new SkinnedMesh(geometry.clone(), mesh.material);
  targetBack.name = "back";
  targetBack.position.y = 1;
  template.add(targetBack, templateMesh);
  template.updateMatrixWorld(true);
  templateMesh.bind(new Skeleton([targetBack]), new Matrix4());
  const pieces = [{ root, meshes: [mesh], attachments: [] }];
  const model = createCharacterModel(template, pieces);
  const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2),
    die = new AnimationClip("die", 1, [
      new NumberKeyframeTrack("back.position[y]", [0, 1], [1, 0.25]),
      new QuaternionKeyframeTrack(
        "back.quaternion",
        [0, 1],
        [0, 0, 0, 1, ...turn.toArray()],
      ),
    ]),
    walk = new AnimationClip("walk", 1, []),
    mixer = new AnimationMixer(model.root);
  const sample = (clip: AnimationClip, time: number) => {
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.reset().setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    mixer.setTime(time);
    sampleCharacterEquipment(model.root, mixer, clip, time);
    model.root.updateMatrixWorld(true);
    model.skeleton.update();
  };
  const end = () =>
    new Vector3(0, -0.6, 0).applyMatrix4(
      model.skeleton.bones.find((bone) => bone.name === tail.name)!.matrixWorld,
    );
  const dispose = () => {
    mixer.stopAllAction();
    mixer.uncacheRoot(model.root);
    model.dispose();
    geometry.dispose();
    templateMesh.geometry.dispose();
    mesh.material.dispose();
    mesh.skeleton.dispose();
    templateMesh.skeleton.dispose();
  };
  return {
    root,
    back,
    tail,
    template,
    targetBack,
    mesh,
    model,
    die,
    walk,
    sample,
    end,
    dispose,
  };
};

it("extends only the owned rig and restores deterministic cloth poses after defeat or a backwards seek", () => {
  const f = fixture();
  expect(f.model.skeleton.bones.map((bone) => bone.name)).toEqual([
    "back",
    "cloth_cape_tail",
  ]);
  expect(f.targetBack.children).toHaveLength(0);
  expect(f.tail.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  f.sample(f.walk, 0.25);
  const before = f.end().toArray();
  f.sample(f.die, 1);
  expect(f.end().y).toBeCloseTo(0.02, 5);
  f.sample(f.walk, 0.25);
  expect(f.end().toArray()).toEqual(before);
  f.sample(f.die, 0.5);
  const middle = f.end().toArray();
  f.sample(f.die, 1);
  f.sample(f.die, 0.5);
  expect(f.end().toArray()).toEqual(middle);
  expect(f.back.position.y).toBe(1);
  expect(f.tail.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  f.dispose();
});

it("keeps cloth contacts on the actor's ground under a scaled and rotated placement", () => {
  const f = fixture();
  f.model.root.position.set(4, 3, -2);
  f.model.root.rotation.y = 0.7;
  f.model.root.scale.setScalar(2);
  f.sample(f.die, 1);
  expect(f.end().y).toBeCloseTo(3.04, 5);
  f.sample(f.walk, 0.25);
  const tail = f.model.skeleton.bones.find((bone) => bone.name === f.tail.name)!;
  expect(tail.position.toArray()).toEqual([0, 0, 0]);
  f.dispose();
});

it("keeps the authored fabric contacts above ground when they extend beyond a joint's link tip", () => {
  const f = fixture([[0, -0.9, 0]]);
  f.sample(f.die, 1);
  const tail = f.model.skeleton.bones.find((bone) => bone.name === f.tail.name)!;
  expect(new Vector3(0, -0.9, 0).applyMatrix4(tail.matrixWorld).y).toBeCloseTo(0.02, 5);
  expect(f.end().y).toBeGreaterThan(0.3);
  f.sample(f.walk, 0.25);
  expect(tail.position.toArray()).toEqual([0, 0, 0]);
  f.dispose();
});

it("keeps fitted cloth aligned to its animated parent while clearing the floor", () => {
  const support: [number, number, number] = [0.45, -0.5, 0.4];
  const f = fixture([support], 0);
  const tail = f.model.skeleton.bones.find((bone) => bone.name === f.tail.name)!;
  f.sample(f.walk, 0);
  const rest = tail.position.toArray();
  f.sample(f.die, 1);
  expect(tail.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  expect(new Vector3(...support).applyMatrix4(tail.matrixWorld).y).toBeCloseTo(0.02, 5);
  expect(f.model.skeleton.bones[0]!.position.y).toBeCloseTo(0.25, 5);
  expect(f.back.position.y).toBe(1);
  f.sample(f.walk, 0);
  expect(tail.position.toArray()).toEqual(rest);
  f.dispose();
});

it("rejects pieces that give the same secondary joint different rest transforms", () => {
  const f = fixture(),
    other = f.tail.clone();
  other.position.x = 0.1;
  f.back.add(other);
  const skeleton = new Skeleton([f.back, other]),
    mesh = new SkinnedMesh(f.mesh.geometry, f.mesh.material);
  mesh.bind(skeleton);
  expect(() =>
    createCharacterModel(f.template, [
      { root: f.root, meshes: [f.mesh, mesh], attachments: [] },
    ]),
  ).toThrow("consistent definitions");
  skeleton.dispose();
  f.dispose();
});

it.each([0, 1])(
  "bakes the same cloth transform into crowd poses with gravity %s",
  (gravity) => {
    const f = fixture(undefined, gravity);
    f.sample(f.die, 1);
    const expected = [...f.model.skeleton.boneMatrices!];
    const atlas = createCharacterPoseAtlas(f.model, [f.die, f.walk]);
    const row = atlas.sample("die", 1, false),
      data = atlas.texture.image.data as Float32Array,
      width = atlas.texture.image.width;
    expect([
      ...data.slice(row.x * width * 4, row.x * width * 4 + expected.length),
    ]).toEqual(expected);
    const tail = f.model.skeleton.bones.find((bone) => bone.name === f.tail.name)!;
    expect(tail.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    const early = atlas.sample("walk", 0.25),
      late = atlas.sample("die", 0.9, false);
    expect(early.x).not.toBe(late.x);
    atlas.dispose();
    f.dispose();
  },
);

it("rejects undeclared or conflicting secondary joints before accepting their geometry", () => {
  const f = fixture();
  f.tail.userData.characterCloth.length = -1;
  expect(() =>
    createCharacterModel(f.template, [
      { root: f.root, meshes: [f.mesh], attachments: [] },
    ]),
  ).toThrow();
  f.tail.userData.characterCloth.length = 0.6;
  f.tail.scale.set(1, 2, 1);
  expect(() =>
    createCharacterModel(f.template, [
      { root: f.root, meshes: [f.mesh], attachments: [] },
    ]),
  ).toThrow("uniform scale");
  f.tail.scale.setScalar(1);
  f.tail.name = "back";
  expect(() =>
    createCharacterModel(f.template, [
      { root: f.root, meshes: [f.mesh], attachments: [] },
    ]),
  ).toThrow();
  f.dispose();
});
