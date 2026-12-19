import { expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BoxGeometry,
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
  Triangle,
  Vector3,
} from "three";
import {
  extendCharacterClothRig,
  isCharacterClothReady,
  prepareCharacterCloth,
} from "@/libs/rendering/world3d/characterCloth";
import { createCharacterClothContacts } from "@/libs/rendering/world3d/characterClothContacts";
import {
  addDrapeJoint,
  characterDrapes,
  drapeFall,
  fittedCloakDrop,
  weightDrape,
} from "@/libs/rendering/world3d/characterDrape";
import { sampleCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import { createCharacterPoseAtlas } from "@/libs/rendering/world3d/characterPoseAtlas";
import { poseMatrix } from "./characterPoseFixture";

it("shares drape joints across garments and keeps joint order independent of equipment order", () => {
  const outfits = [
    "bandana",
    "thread-streamers",
    "frayed-shoulder-mantle",
    "long-field-scarf",
  ].map((profile) => ({ cloakDrop: fittedCloakDrop(profile) }));
  expect(characterDrapes(outfits)).toEqual(["cloak", "mantle", "ties"]);
  expect(characterDrapes(outfits.reverse())).toEqual(["cloak", "mantle", "ties"]);
});

it.each(["ties", "foxTail", "ponytail"] as const)(
  "settles %s after impact without moving the root or shrinking the curl",
  (part) => {
    const base = new Bone();
    base.name = part === "ponytail" ? "tail" : part === "ties" ? "head" : "base";
    const bones = [base];
    const rig = addDrapeJoint(bones, part);
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(
        new Float32Array(
          part === "ponytail"
            ? [0, 0, 0, 0.4, -0.36, -0.32]
            : part === "ties"
              ? [0.13, 0.15, -0.11, 0.29, 0.097, -0.23]
              : [0, 0.9, -0.1, 0.2, 1, -0.5],
        ),
        3,
      ),
    );
    geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(8), 4));
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0]), 4),
    );
    weightDrape(geometry, rig, part);
    const skin = new SkinnedMesh(geometry, new MeshStandardMaterial());
    skin.add(base);
    skin.bind(new Skeleton(bones));
    const mixer = new AnimationMixer(skin);
    const clip = drapeFall(new AnimationClip("die", 2, []), part);
    const fall = mixer.clipAction(clip).setLoop(LoopOnce, 1);
    fall.clampWhenFinished = true;
    fall.play();
    const pose = (i: number) =>
      skin.applyBoneTransform(
        i,
        new Vector3().fromBufferAttribute(geometry.getAttribute("position"), i),
      );
    const root = pose(0),
      tip = pose(1);
    mixer.update(1.5);
    skin.updateMatrixWorld(true);
    expect(pose(1).distanceTo(tip)).toBeCloseTo(0);
    mixer.update(0.5);
    skin.updateMatrixWorld(true);
    expect(pose(0).distanceTo(root)).toBeCloseTo(0);
    if (part === "ties") {
      expect(pose(1).x).toBeLessThan(root.x);
      expect(pose(1).z).toBeLessThan(tip.z);
    } else expect(pose(1).z).toBeGreaterThan(tip.z + 0.2);
    const pivot = base.children[0]?.position ?? new Vector3();
    expect(pose(1).distanceTo(pivot)).toBeCloseTo(tip.distanceTo(pivot));
    fall.stop();
    skin.updateMatrixWorld(true);
    expect(pose(1).distanceTo(tip)).toBeCloseTo(0);
  },
);

it.each([93, 127, 255])(
  "bounds garment hierarchies separately from the skin palette from %s base joints",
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
      if (count === 255) {
        expect(() => extendCharacterClothRig(root, bones, pieces)).toThrow(
          "256 hierarchy joints",
        );
        expect(bones).toHaveLength(256);
      } else {
        expect(extendCharacterClothRig(root, bones, pieces)).toHaveLength(18);
        expect(bones).toHaveLength(count + 18);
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

const fixture = (
  support?: [number, number, number][],
  gravity = 1,
  contacts = false,
  armour = false,
  fixedSeam = 0,
) => {
  const root = new Group(),
    back = new Bone(),
    tail = new Bone();
  back.name = contacts ? "spine_03" : "back";
  back.position.y = 1;
  tail.name = "cloth_cape_tail";
  tail.userData.characterCloth = {
    length: 0.6,
    stiffness: 0,
    gravity,
    sway: 0.04,
    radius: 0.02,
    support,
    collideWithBody: contacts,
  };
  if (contacts) tail.position.z = -0.3;
  back.add(tail);
  root.add(back);
  root.updateMatrixWorld(true);
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([
        -0.1,
        1,
        fixedSeam ? -0.2 : contacts ? -0.3 : 0,
        0.1,
        1,
        fixedSeam ? -0.2 : contacts ? -0.3 : 0,
        0,
        0.4,
        contacts ? -0.3 : 0,
      ]),
      3,
    ),
  );
  geometry.setAttribute(
    "normal",
    new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(
      new Uint16Array([
        fixedSeam ? 0 : 1,
        1,
        0,
        0,
        fixedSeam ? 0 : 1,
        1,
        0,
        0,
        1,
        0,
        0,
        0,
      ]),
      4,
    ),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(
      new Float32Array([
        fixedSeam || 1,
        fixedSeam ? 1 - fixedSeam : 0,
        0,
        0,
        fixedSeam || 1,
        fixedSeam ? 1 - fixedSeam : 0,
        0,
        0,
        1,
        0,
        0,
        0,
      ]),
      4,
    ),
  );
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
  root.add(mesh);
  mesh.bind(new Skeleton([back, tail]), new Matrix4());
  const template = new Group(),
    targetBack = new Bone(),
    templateMesh = new SkinnedMesh(geometry.clone(), mesh.material);
  targetBack.name = back.name;
  if (contacts) {
    templateMesh.geometry.dispose();
    templateMesh.geometry = new BoxGeometry(0.4, 0.7, 0.4).translate(0, 0.75, 0);
    const count = templateMesh.geometry.getAttribute("position").count;
    templateMesh.geometry.setAttribute(
      "skinIndex",
      new BufferAttribute(new Uint16Array(count * 4), 4),
    );
    templateMesh.geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(
        Float32Array.from(Array.from({ length: count }, () => [1, 0, 0, 0]).flat()),
        4,
      ),
    );
  }
  targetBack.position.y = 1;
  template.add(targetBack, templateMesh);
  template.updateMatrixWorld(true);
  templateMesh.bind(new Skeleton([targetBack]), new Matrix4());
  const pieces = [{ root, meshes: [mesh], attachments: [] }];
  const armourMesh = armour
    ? new SkinnedMesh(templateMesh.geometry.clone().scale(1, 1, 1.3), mesh.material)
    : undefined;
  if (armourMesh) {
    root.add(armourMesh);
    armourMesh.bind(new Skeleton([back]), new Matrix4());
    pieces.push({ root, meshes: [armourMesh], attachments: [] });
  }
  const model = createCharacterModel(template, pieces);
  const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2),
    die = new AnimationClip("die", 1, [
      new NumberKeyframeTrack(`${back.name}.position[y]`, [0, 1], [1, 0.25]),
      new QuaternionKeyframeTrack(
        `${back.name}.quaternion`,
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
    const body = model.skeleton.bones
      .filter((bone) => !bone.userData.characterCloth)
      .map((bone) => [
        ...bone.position.toArray(),
        ...bone.quaternion.toArray(),
        ...bone.scale.toArray(),
      ]);
    sampleCharacterEquipment(model.root, mixer, clip, time);
    model.root.updateMatrixWorld(true);
    model.skeleton.update();
    return body;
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
    armourMesh?.geometry.dispose();
    armourMesh?.skeleton.dispose();
  };
  return {
    root,
    back,
    tail,
    template,
    targetBack,
    mesh,
    model,
    mixer,
    die,
    walk,
    sample,
    end,
    dispose,
  };
};

it("extends only the owned rig and restores deterministic cloth poses after defeat or a backwards seek", () => {
  const f = fixture();
  expect(f.model.skeleton.bones.map((bone) => bone.name)).toEqual(["cloth_cape_tail"]);
  expect(f.model.root.getObjectByName("cloth_cape_tail")?.parent?.name).toBe("back");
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
  expect(f.model.root.getObjectByName("back")!.position.y).toBeCloseTo(0.25, 5);
  expect(f.back.position.y).toBe(1);
  f.sample(f.walk, 0);
  expect(tail.position.toArray()).toEqual(rest);
  f.dispose();
});

it.each([false, true])(
  "rejects different rest transforms even when animationOnly is %s",
  (animationOnly) => {
    const f = fixture(),
      other = f.tail.clone();
    f.tail.userData.characterCloth.animationOnly = animationOnly;
    other.userData.characterCloth.animationOnly = animationOnly;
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
  },
);

it.each([false, true])(
  "shares different contact bounds only for baked controls (animationOnly %s)",
  (animationOnly) => {
    const root = new Group(),
      parent = new Bone(),
      geometry = new BufferGeometry(),
      material = new MeshStandardMaterial();
    parent.name = "back";
    root.add(parent);
    const bones = [parent];
    const pieces = [0.2, 0.4].map((length) => {
      const sourceParent = new Bone(),
        control = new Bone(),
        mesh = new SkinnedMesh(geometry, material);
      sourceParent.name = "back";
      control.name = "cloth_shared";
      control.userData.characterCloth = {
        length,
        animationOnly,
        support: [[0, -length, 0]],
      };
      sourceParent.add(control);
      mesh.skeleton = new Skeleton([sourceParent, control]);
      return { meshes: [mesh] };
    });
    try {
      if (animationOnly) {
        expect(extendCharacterClothRig(root, bones, pieces)).toHaveLength(1);
        expect(bones).toHaveLength(2);
        expect(root.getObjectByName("cloth_shared")?.parent).toBe(parent);
      } else {
        expect(() => extendCharacterClothRig(root, bones, pieces)).toThrow(
          "consistent definitions",
        );
      }
    } finally {
      for (const piece of pieces)
        for (const mesh of piece.meshes) mesh.skeleton.dispose();
      geometry.dispose();
      material.dispose();
    }
  },
);

it.each([0, 1])(
  "bakes the same cloth transform into crowd poses with gravity %s",
  (gravity) => {
    const f = fixture(undefined, gravity);
    f.sample(f.die, 1);
    const expected = [...f.model.skeleton.boneMatrices!];
    const atlas = createCharacterPoseAtlas(f.model, [f.die, f.walk]);
    const row = atlas.sample("die", 1, false);
    expect(
      f.model.skeleton.bones.flatMap((_, i) => poseMatrix(atlas, row.x, i).elements),
    ).toEqual(expected);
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

it("stops a falling cape on hidden body anatomy rather than letting it tunnel beneath the torso", () => {
  const f = fixture(undefined, 1, true);
  try {
    f.sample(f.die, 1);
    expect(f.end().y).toBeGreaterThan(0.469);
    const contact = f.end().toArray();
    f.sample(f.walk, 0.25);
    f.sample(f.die, 1);
    expect(f.end().toArray()).toEqual(contact);
    expect(f.targetBack.quaternion.toArray()).toEqual([0, 0, 0, 1]);
    const atlas = createCharacterPoseAtlas(f.model, [f.die]);
    const row = atlas.sample("die", 1, false);
    f.sample(f.die, 1);
    expect(
      f.model.skeleton.bones.flatMap((_, i) => poseMatrix(atlas, row.x, i).elements),
    ).toEqual([...f.model.skeleton.boneMatrices!]);
    atlas.dispose();
    f.model.root.position.set(4, 3, -2);
    f.model.root.rotation.y = 2.4;
    f.model.root.scale.setScalar(2);
    f.sample(f.die, 1);
    expect(f.end().y).toBeGreaterThan(3.938);
  } finally {
    f.dispose();
  }
});

it("includes the worn armour's thickness in cloth contacts", () => {
  const f = fixture(undefined, 1, true, true);
  try {
    f.sample(f.die, 1);
    expect(f.end().y).toBeGreaterThan(0.529);
  } finally {
    f.dispose();
  }
});

it.each([false, true])(
  "does not turn baked fabric into a rigid torso volume through a descendant: %s",
  (descendant) => {
    const f = fixture(undefined, 1, true),
      cloth = new Bone(),
      fold = new Bone(),
      geometry = new BoxGeometry(2, 2, 2).translate(0, 0.75, -0.5);
    cloth.name = "cloth_coat_panel";
    cloth.userData.characterCloth = { length: 0.8, animationOnly: true };
    fold.name = "coat_fold";
    cloth.add(fold);
    f.targetBack.add(cloth);
    f.template.updateMatrixWorld(true);
    const skeleton = new Skeleton([descendant ? fold : cloth]),
      count = geometry.getAttribute("position").count;
    geometry.setAttribute(
      "skinIndex",
      new BufferAttribute(new Uint16Array(count * 4), 4),
    );
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(
        Float32Array.from(Array.from({ length: count }, () => [1, 0, 0, 0]).flat()),
        4,
      ),
    );
    try {
      const body = f.template.children.find((node) => node instanceof SkinnedMesh)!,
        contacts = createCharacterClothContacts(f.template, [
          body,
          { geometry, skeleton },
        ]),
        start = new Vector3(0, 0.75, -2),
        outside = new Vector3(0, 0.75, -0.4),
        inside = new Vector3(0, 0.75, 0);
      contacts.update();
      contacts.project(start, outside, start, 0.01);
      expect(outside.toArray()).toEqual([0, 0.75, -0.4]);
      contacts.project(start, inside, start, 0.01);
      expect(inside.z).toBeCloseTo(-0.2101, 4);
    } finally {
      geometry.dispose();
      skeleton.dispose();
      f.dispose();
    }
  },
);

it("keeps a cloth point on its authored side when the animated body initially surrounds it", () => {
  const root = new Group(),
    bone = new Bone(),
    geometry = new BoxGeometry(2, 2, 2);
  bone.name = "spine_03";
  root.add(bone);
  root.updateMatrixWorld(true);
  const count = geometry.getAttribute("position").count,
    skeleton = new Skeleton([bone]);
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint16Array(count * 4), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(
      Float32Array.from(Array.from({ length: count }, () => [1, 0, 0, 0]).flat()),
      4,
    ),
  );
  try {
    const contacts = createCharacterClothContacts(root, [{ geometry, skeleton }]),
      target = new Vector3(0, 0, 2);
    contacts.update();
    contacts.project(new Vector3(), target, new Vector3(0, 0, -2), 0.01);
    expect(target.z).toBeLessThan(-1.01);
    expect(target.x).toBe(0);
    expect(target.y).toBe(0);
  } finally {
    geometry.dispose();
    skeleton.dispose();
  }
});

it.each([0, 2.4])(
  "stops a limb passing between fabric controls under yaw %s",
  (yaw) => {
    const f = fixture(undefined, 1, true);
    try {
      f.template.position.set(4, 3, -2);
      f.template.rotation.y = yaw;
      f.template.scale.setScalar(2);
      f.template.updateMatrixWorld(true);
      const body = f.template.children.find((node) => node instanceof SkinnedMesh)!;
      const contacts = createCharacterClothContacts(f.template, [body]);
      contacts.update();
      const triangle = new Triangle(
          new Vector3(-1, 0, 0),
          new Vector3(1, 0, 0),
          new Vector3(0, 2, 0),
        ),
        previous = triangle.clone();
      for (const point of [previous.a, previous.b, previous.c]) point.z = -0.5;
      for (const face of [triangle, previous])
        for (const point of [face.a, face.b, face.c])
          point.applyMatrix4(f.template.matrixWorld);
      // Every control clears the torso, but the fabric spanning them intersects it.
      for (const [index, point] of [triangle.a, triangle.b, triangle.c].entries()) {
        const start = [previous.a, previous.b, previous.c][index]!,
          target = point.clone();
        contacts.project(start, target, point, 0.02);
        expect(target.toArray()).toEqual(point.toArray());
      }
      const before = triangle.clone(),
        hit = contacts.projectTriangle(triangle, previous, 0.02);
      expect(hit).toBeDefined();
      expect(hit!.barycentric.x + hit!.barycentric.y + hit!.barycentric.z).toBeCloseTo(
        1,
        6,
      );
      const correction = hit!.correction.clone();
      expect(
        correction.clone().applyQuaternion(f.template.quaternion.clone().invert()).z,
      ).toBeLessThan(-0.4);
      expect(triangle).toEqual(before);
      for (const point of [triangle.a, triangle.b, triangle.c]) point.add(correction);
      expect(contacts.projectTriangle(triangle, previous, 0.02)).toBeUndefined();
    } finally {
      f.dispose();
    }
  },
);

it("resolves a small torso-corner contact without ejecting the entire fabric plane", () => {
  const f = fixture(undefined, 1, true);
  try {
    const body = f.template.children.find((node) => node instanceof SkinnedMesh)!,
      contacts = createCharacterClothContacts(f.template, [body]),
      triangle = new Triangle(
        new Vector3(0.18, 1.08, -0.18),
        new Vector3(0.3, 1.3, -0.18),
        new Vector3(0.3, 1.08, -0.3),
      ),
      previous = triangle.clone();
    for (const point of [previous.a, previous.b, previous.c]) point.z -= 0.06;
    contacts.update();
    const hit = contacts.projectTriangle(triangle, previous, 0.02);
    expect(hit).toBeDefined();
    const correction = hit!.correction.clone();
    expect(correction.length()).toBeLessThan(0.05);
    for (const point of [triangle.a, triangle.b, triangle.c]) point.add(correction);
    expect(contacts.projectTriangle(triangle, previous, 0.02)).toBeUndefined();
  } finally {
    f.dispose();
  }
});

it.each([1, 0.9])(
  "keeps a garment seam with body weight %s from launching a free cloth control",
  (weight) => {
    const f = fixture(undefined, 1, true, false, weight);
    try {
      f.sample(f.walk, 0);
      const first = f.end().clone();
      for (let frame = 0; frame <= 128; frame++) {
        f.sample(f.walk, frame / 128);
        expect(f.end().distanceTo(first)).toBeLessThan(0.001);
        expect(f.end().distanceTo(new Vector3(0, 1, -0.3))).toBeCloseTo(0.6, 3);
      }
    } finally {
      f.dispose();
    }
  },
);

it("builds a cloth cache without advancing the caller's body pose or clock and samples backwards deterministically", () => {
  const f = fixture(undefined, 1, true);
  try {
    f.model.root.position.set(4, 3, -2);
    f.model.root.rotation.set(0, 2.4, 0);
    f.model.root.scale.setScalar(2);
    const before = f.sample(f.die, 0.5);
    const body = f.model.skeleton.bones[0]!;
    expect(
      f.model.skeleton.bones
        .filter((bone) => !bone.userData.characterCloth)
        .map((bone) => [
          ...bone.position.toArray(),
          ...bone.quaternion.toArray(),
          ...bone.scale.toArray(),
        ]),
    ).toEqual(before);
    expect(body.position.y).toBeCloseTo(0.625, 6);
    expect(
      body.quaternion
        .clone()
        .normalize()
        .angleTo(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 4)),
    ).toBeLessThan(1e-6);
    expect(f.mixer.time).toBe(0.5);
    expect(f.model.root.position.toArray()).toEqual([4, 3, -2]);
    expect(f.model.root.rotation.toArray()).toEqual([0, 2.4, 0, "XYZ"]);
    expect(f.model.root.scale.toArray()).toEqual([2, 2, 2]);
    const middle = f.end().toArray();
    f.sample(f.die, 0.9);
    f.sample(f.die, 0.5);
    expect(f.end().toArray()).toEqual(middle);
    expect(f.mixer.time).toBe(0.5);
  } finally {
    f.dispose();
  }
});

it("reuses the solved trajectory when the same garment clip is sampled again", () => {
  const f = fixture(undefined, 1, true),
    spy = vi.spyOn(AnimationMixer.prototype, "setTime");
  try {
    f.sample(f.die, 0.5);
    const first = spy.mock.calls.length;
    expect(first).toBeGreaterThan(60);
    f.sample(f.die, 0.6);
    // Only the caller's ordinary body sample runs; the garment's fixed-step solve is reused.
    expect(spy.mock.calls.length - first).toBe(1);
  } finally {
    spy.mockRestore();
    f.dispose();
  }
});

it("prepares motion in separate tasks while the ready actor keeps its pose and clock", async () => {
  const f = fixture(undefined, 1, true),
    reference = fixture(undefined, 1, true);
  f.model.root.rotation.y = 2.4;
  f.sample(f.walk, 0.25);
  const rotation = f.model.root.rotation.toArray();
  let time = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 2));
  try {
    const pending = prepareCharacterCloth(f.model.root, [f.die]);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(isCharacterClothReady(f.model.root, f.die)).toBe(false);
    const body = f.model.skeleton.bones[0]!;
    expect(body.position.y).toBe(1);
    expect(f.mixer.time).toBe(0.25);
    f.sample(f.walk, 0.7);
    await pending;
    expect(isCharacterClothReady(f.model.root, f.die)).toBe(true);
    expect(body.position.y).toBe(1);
    expect(f.mixer.time).toBe(0.7);
    expect(f.model.root.rotation.toArray()).toEqual(rotation);
    const probe = vi.spyOn(AnimationMixer.prototype, "setTime");
    try {
      f.sample(f.die, 0.5);
      expect(probe).toHaveBeenCalledTimes(1);
    } finally {
      probe.mockRestore();
    }
    reference.sample(reference.die, 0.5);
    expect(
      f.model.skeleton.bones.map((b) => [
        ...b.position.toArray(),
        ...b.quaternion.toArray(),
      ]),
    ).toEqual(
      reference.model.skeleton.bones.map((b) => [
        ...b.position.toArray(),
        ...b.quaternion.toArray(),
      ]),
    );
  } finally {
    clock.mockRestore();
    f.dispose();
    reference.dispose();
  }
});

it("cancels pending garment preparation when the actor is disposed", async () => {
  const f = fixture(undefined, 1, true);
  let time = 0,
    disposed = false;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 2));
  try {
    const result = prepareCharacterCloth(f.model.root, [f.die]).catch((error) => error);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(isCharacterClothReady(f.model.root, f.die)).toBe(false);
    f.dispose();
    disposed = true;
    expect(await result).toMatchObject({ name: "AbortError" });
  } finally {
    clock.mockRestore();
    if (!disposed) f.dispose();
  }
});

it("lets a direct sampler finish pending preparation without solving the same motion twice", async () => {
  const f = fixture(undefined, 1, true);
  let time = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => (time += 2));
  try {
    const pending = prepareCharacterCloth(f.model.root, [f.die]);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(isCharacterClothReady(f.model.root, f.die)).toBe(false);
    const action = vi.spyOn(AnimationMixer.prototype, "clipAction");
    try {
      f.sample(f.die, 0.5);
      expect(action).toHaveBeenCalledTimes(1);
    } finally {
      action.mockRestore();
    }
    await pending;
    expect(isCharacterClothReady(f.model.root, f.die)).toBe(true);
    const first = f.end().toArray();
    f.sample(f.die, 0.8);
    f.sample(f.die, 0.5);
    expect(f.end().toArray()).toEqual(first);
  } finally {
    clock.mockRestore();
    f.dispose();
  }
});

it("recovers garment preparation after an invalid motion without changing the displayed actor", async () => {
  const f = fixture(undefined, 1, true);
  try {
    const invalid = new AnimationClip("invalid", 0, []);
    await expect(prepareCharacterCloth(f.model.root, [invalid])).rejects.toThrow(
      "sampling budget",
    );
    expect(isCharacterClothReady(f.model.root, invalid)).toBe(false);
    expect(f.model.skeleton.bones[0]!.position.y).toBe(1);
    await prepareCharacterCloth(f.model.root, [f.die]);
    expect(isCharacterClothReady(f.model.root, f.die)).toBe(true);
    f.sample(f.die, 1);
    expect(f.end().y).toBeGreaterThan(0.469);
  } finally {
    f.dispose();
  }
});

it("retains material shader hooks when enabling deformed fabric normals", () => {
  const f = fixture(undefined, 1, true),
    hook = vi.fn(() => {});
  f.mesh.material.onBeforeCompile = hook;
  const model = createCharacterModel(f.template, [
    { root: f.root, meshes: [f.mesh], attachments: [] },
  ]);
  try {
    let fabric: MeshStandardMaterial | undefined;
    model.root.traverseVisible((node) => {
      if (node instanceof SkinnedMesh && node.material instanceof MeshStandardMaterial)
        fabric = node.material;
    });
    expect(fabric?.flatShading).toBe(true);
    fabric?.onBeforeCompile(
      { uniforms: {}, vertexShader: "", fragmentShader: "" } as never,
      {} as never,
    );
    expect(hook).toHaveBeenCalledTimes(1);
    expect(f.mesh.material.flatShading).toBe(false);
  } finally {
    model.dispose();
    f.dispose();
  }
});
