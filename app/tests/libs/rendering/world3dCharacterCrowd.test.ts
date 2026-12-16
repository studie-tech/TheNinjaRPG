import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  InterpolateDiscrete,
  LoopOnce,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  OrthographicCamera,
  Quaternion,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { createCharacterCrowd } from "@/libs/rendering/world3d/characterCrowd";
import {
  configureCharacterEquipment,
  sampleCharacterEquipment,
} from "@/libs/rendering/world3d/characterEquipment";
import { configureCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import {
  createCharacterPoseAtlas,
  createCharacterPoseTextures,
} from "@/libs/rendering/world3d/characterPoseAtlas";
import {
  characterBlink,
  sampleCharacterEyes,
} from "@/libs/rendering/world3d/characterShading";
import { configureCharacterSkinning } from "@/libs/rendering/world3d/characterSkinning";
import { poseMatrix } from "./characterPoseFixture";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const fixture = (face = false) => {
  const root = new Group(),
    body = new Bone(),
    hand = new Bone(),
    geometry = new BufferGeometry(),
    material = new MeshStandardMaterial();
  body.name = "Body";
  hand.name = "Hand";
  hand.position.x = 1;
  body.add(hand);
  root.add(body);
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton([body, hand]);
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
  );
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3),
  );
  for (const [suffix, weights] of [
    ["", [0.5, 0.25, 0, 0]],
    ["1", [0.25, 0, 0, 0]],
  ] as const) {
    geometry.setAttribute(
      `skinIndex${suffix}`,
      new Uint16BufferAttribute(
        Array.from({ length: 3 }, () => [0, 1, 1, 0]).flat(),
        4,
      ),
    );
    geometry.setAttribute(
      `skinWeight${suffix}`,
      new Float32BufferAttribute(
        Array.from({ length: 3 }, () => [...weights]).flat(),
        4,
      ),
    );
  }
  const skin = new SkinnedMesh(geometry, material),
    weaponGeometry = new BoxGeometry(0.1, 0.4, 0.1),
    weapon = new Mesh<BufferGeometry, MeshStandardMaterial | MeshBasicMaterial>(
      weaponGeometry,
      material,
    );
  root.add(skin);
  skin.bind(skeleton, new Matrix4());
  skin.castShadow =
    skin.receiveShadow =
    weapon.castShadow =
    weapon.receiveShadow =
      true;
  weapon.position.set(0.2, 0.3, 0);
  hand.add(weapon);
  if (face) {
    material.name = "face";
    geometry.setAttribute("_surface", new Float32BufferAttribute([1, 1, 1], 1));
  }
  const releaseSkin = configureCharacterSkinning(root, face),
    clip = new AnimationClip("walk", 1, [
      new NumberKeyframeTrack("Body.position[x]", [0, 1], [0, 2]),
      new NumberKeyframeTrack("Hand.rotation[z]", [0, 1], [0, Math.PI / 2]),
    ]);
  cleanups.push(() => {
    releaseSkin();
    geometry.dispose();
    weaponGeometry.dispose();
    material.dispose();
    skeleton.dispose();
  });
  return { root, skeleton, body, hand, geometry, material, clip, weapon, skin };
};

it("keeps surface shading but releases resolved coverage and dye labels from crowd buffers", () => {
  const f = fixture(true);
  const labels = ["_body_region", "_dye_region", "_dye_channel", "_dye_shade"];
  for (const name of labels)
    f.geometry.setAttribute(name, new Float32BufferAttribute([1, 1, 1], 1));
  const crowd = createCharacterCrowd(f, [f.clip], 2);
  cleanups.push(crowd.dispose);
  const body = crowd.container.children.find(
    (child) =>
      child instanceof InstancedMesh && child.geometry.hasAttribute("_surface"),
  );
  if (!(body instanceof InstancedMesh)) throw new Error("Missing crowd body");
  for (const name of labels) {
    expect(body.geometry.hasAttribute(name)).toBe(false);
    expect(f.geometry.hasAttribute(name)).toBe(true);
  }
  expect(body.geometry.getAttribute("_surface").getX(0)).toBe(1);
});

it("keeps rigid release visibility discrete in crowd colour and shadow passes without changing body interpolation", () => {
  const f = fixture(),
    arrow = new Bone();
  arrow.name = "cloth_arrow";
  arrow.userData.characterCloth = { animationOnly: true, visibilityOnly: true };
  f.hand.add(arrow);
  arrow.add(f.weapon);
  f.root.updateMatrixWorld(true);
  const skeleton = new Skeleton([f.body, f.hand, arrow]);
  f.root.traverse((node) => {
    if (node instanceof SkinnedMesh) node.bind(skeleton, new Matrix4());
  });
  const clip = new AnimationClip("shoot", 1, [
      ...f.clip.tracks,
      new VectorKeyframeTrack(
        "cloth_arrow.scale",
        [0, 0.125, 1],
        [1, 1, 1, 0, 0, 0, 0, 0, 0],
        InterpolateDiscrete,
      ),
    ]),
    model = { root: f.root, skeleton },
    atlas = createCharacterPoseAtlas(model, [clip]);
  cleanups.push(atlas.dispose, () => skeleton.dispose());
  for (const [time, visible] of [
    [0.1249, true],
    [0.125, false],
    [1, false],
  ] as const) {
    const pose = atlas.sample("shoot", time, false),
      matrix = poseMatrix(atlas, pose.x, 2);
    // The row immediately before release stays fully sized; the release row is finite and collapsed.
    expect(new Vector3().setFromMatrixScale(matrix).lengthSq() > 0).toBe(visible);
    expect(matrix.elements.every(Number.isFinite)).toBe(true);
  }
  const crowd = createCharacterCrowd(model, [clip], 1);
  cleanups.push(crowd.dispose);
  for (const mesh of crowd.container.children) {
    if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material)) continue;
    const isArrow = mesh.geometry.getAttribute("skinIndex").getX(0) === 2;
    for (const material of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (!material) throw new Error("Missing crowd pass");
      expect(material.customProgramCacheKey().endsWith("/step")).toBe(isArrow);
      expect(
        "defines" in material &&
          !!(material.defines as Record<string, unknown>) &&
          "CROWD_STEP_VISIBILITY" in (material.defines as Record<string, unknown>),
      ).toBe(isArrow);
    }
  }
});

it("bakes dropped equipment into independent rigid matrices without changing the body skeleton", () => {
  const f = fixture(),
    socket = new Group();
  f.hand.position.y = 1;
  f.hand.add(socket);
  socket.add(f.weapon);
  const release = configureCharacterEquipment(f.root, [socket]),
    rest = f.weapon.matrixWorld.clone(),
    rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI),
    clip = new AnimationClip("die", 1, [
      new NumberKeyframeTrack("Hand.position[y]", [0, 1], [1, 0.02]),
      new QuaternionKeyframeTrack(
        "Hand.quaternion",
        [0, 1],
        [0, 0, 0, 1, ...rotation.toArray()],
      ),
    ]),
    atlas = createCharacterPoseAtlas(f, [clip]);
  cleanups.push(release, atlas.dispose);
  expect(f.skeleton.bones).toHaveLength(2);
  expect(atlas.attachments.get(socket)).toBe(2);
  expect(socket.parent).toBe(f.hand);
  const end = atlas.sample("die", 1, false),
    matrix = poseMatrix(atlas, end.x, 2),
    mixer = new AnimationMixer(f.root),
    action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(1);
  sampleCharacterEquipment(f.root, mixer, clip, 1);
  f.root.updateMatrixWorld(true);
  const positions = f.weapon.geometry.getAttribute("position"),
    before = new Vector3(),
    actual = new Vector3();
  for (let i = 0; i < positions.count; i++) {
    before.fromBufferAttribute(positions, i).applyMatrix4(rest).applyMatrix4(matrix);
    actual.fromBufferAttribute(positions, i).applyMatrix4(f.weapon.matrixWorld);
    expect(before.distanceTo(actual)).toBeLessThan(1e-5);
    expect(before.y).toBeGreaterThanOrEqual(0.00999);
  }
  mixer.stopAllAction();
  sampleCharacterEquipment(f.root, mixer, f.clip, 0);
  mixer.uncacheRoot(f.root);
  const crowd = createCharacterCrowd(f, [clip], 2);
  cleanups.push(crowd.dispose);
  const weapon = crowd.container.children.find(
    (mesh) =>
      mesh instanceof InstancedMesh &&
      mesh.geometry.getAttribute("skinIndex").getX(0) === 2,
  );
  expect(weapon).toBeInstanceOf(InstancedMesh);
  expect(f.skeleton.bones).toHaveLength(2);
});

it("retains emitter origins in bind space and independent flame clocks when instancing equipment", () => {
  const f = fixture(),
    material = new MeshBasicMaterial();
  material.userData.characterFlame = { origin: [0, 0.2, 0], height: 0.4 };
  f.weapon.material = material;
  const defeat = f.clip.clone();
  defeat.name = "die";
  const release = configureCharacterFlames(f.root),
    crowd = createCharacterCrowd(f, [f.clip, defeat], 2);
  cleanups.push(release, crowd.dispose, () => material.dispose());
  const flame = crowd.container.children.find(
    (mesh) =>
      mesh instanceof InstancedMesh &&
      mesh.geometry.hasAttribute("characterFlameOrigin"),
  );
  if (!(flame instanceof InstancedMesh)) throw new Error("Missing instanced flame");
  const origin = flame.geometry.getAttribute("characterFlameOrigin"),
    source = f.weapon.geometry.getAttribute("characterFlameOrigin"),
    expected = new Vector3()
      .fromBufferAttribute(source, 0)
      .applyMatrix4(f.weapon.matrixWorld);
  expect(
    new Vector3().fromBufferAttribute(origin, 0).distanceTo(expected),
  ).toBeLessThan(1e-6);
  expect(source.getY(0)).toBeCloseTo(0.2);
  expect(origin.itemSize).toBe(4);
  expect(origin.getW(0)).toBe(source.getW(0));
  expect(flame.geometry.getAttribute("characterFlameShape").itemSize).toBe(4);
  expect(
    Object.keys(flame.geometry.attributes)
      .filter((key) => key.startsWith("characterFlame"))
      .sort(),
  ).toEqual(["characterFlameOrigin", "characterFlameShape", "characterFlameTime"]);
  crowd.begin();
  crowd.add(new Matrix4(), "walk", 0.25);
  crowd.add(new Matrix4().makeTranslation(3, 0, 0), "walk", 0.75);
  crowd.commit();
  const times = flame.geometry.getAttribute("characterFlameTime");
  expect(times.getX(0)).toBe(0.25);
  expect(times.getX(1)).toBe(0.75);
  expect(times.getY(0)).toBe(0);
  expect(times.getY(1)).toBe(0);
  crowd.begin();
  crowd.add(new Matrix4(), "die", defeat.duration * 0.75, false);
  crowd.add(new Matrix4().makeTranslation(3, 0, 0), "die", defeat.duration * 2, false);
  crowd.commit();
  expect(times.getY(0)).toBe(0.75);
  expect(times.getY(1)).toBe(1);
  crowd.begin();
  crowd.add(new Matrix4(), "die", defeat.duration * 1.25, true);
  crowd.commit();
  expect(times.getY(0)).toBe(0.25);
  crowd.begin();
  crowd.add(new Matrix4(), "walk", 0.25);
  crowd.commit();
  expect(times.getY(0)).toBe(0);
  expect(flame.castShadow).toBe(false);
  expect(flame.geometry.boundingBox!.getSize(new Vector3()).y).toBeGreaterThan(0.4);
});

it("stores clamped end poses, loops and finite sampled transforms without leaving the source posed", () => {
  const f = fixture(),
    atlas = createCharacterPoseAtlas(f, [f.clip]);
  cleanups.push(atlas.dispose);
  const end = atlas.sample("walk", 2, false);
  const matrix = poseMatrix(atlas, end.x, 0);
  expect(new Vector3().setFromMatrixPosition(matrix).x).toBeCloseTo(2, 6);
  expect(atlas.sample("walk", 1).toArray()).toEqual([0, 1, 0]);
  expect(atlas.sample("walk", 0.5).x).toBe(30);
  expect(atlas.sample("walk", Number.NaN).x).toBe(0);
  expect(atlas.bounds.max.x).toBeGreaterThan(2);
  expect(f.body.position.x).toBe(0);
  expect(f.hand.rotation.z).toBe(0);
  expect(() => atlas.sample("missing", 0)).toThrow("unavailable");
  expect(() => createCharacterPoseAtlas(f, [f.clip, f.clip])).toThrow("unique names");
  expect(() =>
    createCharacterPoseAtlas(f, [new AnimationClip("huge", 1e20, [])]),
  ).toThrow("GPU budget");
});

it("instances eight-weight clothing and rigid equipment with independent poses and stable buffers", () => {
  const f = fixture(),
    crowd = createCharacterCrowd(f, [f.clip], 2);
  cleanups.push(crowd.dispose);
  const meshes = crowd.container.children as InstancedMesh[];
  expect(meshes).toHaveLength(2);
  expect(meshes[0]?.geometry.hasAttribute("crowdBlink")).toBe(false);
  expect(meshes[0]?.instanceMatrix).toBe(meshes[1]?.instanceMatrix);
  const buffers = meshes.map((mesh) => mesh.instanceMatrix.array),
    pose = meshes[0]?.geometry.getAttribute("crowdPose");
  expect(meshes[1]?.geometry.getAttribute("crowdPose")).toBe(pose);
  for (let frame = 0; frame < 100; frame++) {
    crowd.begin();
    crowd.add(new Matrix4(), "walk", 0);
    crowd.add(new Matrix4().makeTranslation(4, 0, 0), "walk", 0.5);
    crowd.commit();
  }
  expect(pose?.getX(0)).toBe(0);
  expect(pose?.getX(1)).toBe(30);
  for (const [i, mesh] of meshes.entries()) {
    const buffer = buffers[i];
    if (!buffer) throw new Error("Missing retained instance buffer");
    expect(mesh.instanceMatrix.array).toBe(buffer);
    expect(mesh.count).toBe(2);
    expect(mesh.boundingBox?.max.x).toBeGreaterThan(6);
    expect(mesh.customDepthMaterial).toBeDefined();
    expect(mesh.customDistanceMaterial).toBeDefined();
  }
  expect(
    meshes.find((mesh) => mesh.geometry.hasAttribute("skinWeight1")),
  ).toBeDefined();
  const rigid = meshes.find(
    (mesh) => !mesh.geometry.hasAttribute("skinWeight1"),
  )?.geometry;
  expect(rigid?.getAttribute("skinWeight").getX(0)).toBe(1);
  expect(rigid?.getAttribute("skinIndex").getX(0)).toBe(1);
  expect(() => crowd.add(new Matrix4(), "walk", 0)).toThrow("capacity");
  crowd.begin();
  crowd.commit();
  expect(meshes.every((mesh) => !mesh.visible && mesh.count === 0)).toBe(true);
  const sourceDispose = vi.spyOn(f.geometry, "dispose"),
    materialDispose = vi.spyOn(f.material, "dispose");
  crowd.dispose();
  crowd.dispose();
  expect(sourceDispose).not.toHaveBeenCalled();
  expect(materialDispose).not.toHaveBeenCalled();
});

it.each([1, 2, 3, 4])(
  "preserves %i active joint lanes in crowd colour and shadow passes",
  (lanes) => {
    const f = fixture();
    const weights = f.geometry.getAttribute("skinWeight");
    for (let i = 0; i < weights.count; i++) {
      // The final vertex alone needs the widest set of influences.
      const last = i === weights.count - 1;
      weights.setXYZW(
        i,
        last ? 0.75 / lanes : 0.75,
        last && lanes >= 2 ? 0.75 / lanes : 0,
        last && lanes >= 3 ? 0.75 / lanes : 0,
        last && lanes === 4 ? 0.75 / lanes : 0,
      );
    }
    const crowd = createCharacterCrowd(f, [f.clip], 2);
    cleanups.push(crowd.dispose);
    const mesh = crowd.container.children.find(
      (child) =>
        child instanceof InstancedMesh && child.geometry.hasAttribute("skinWeight1"),
    );
    if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material))
      throw new Error("Missing crowd body");
    for (const name of ["skinIndex", "skinWeight", "skinIndex1", "skinWeight1"]) {
      const source = f.geometry.getAttribute(name);
      const packed = mesh.geometry.getAttribute(name);
      expect(source.itemSize).toBe(4);
      expect(packed.itemSize).toBe(lanes < 3 && !name.endsWith("1") ? lanes : 4);
      expect(packed.array.constructor).toBe(source.array.constructor);
      for (let i = 0; i < source.count; i++)
        for (let j = 0; j < packed.itemSize; j++)
          expect(packed.getComponent(i, j)).toBe(source.getComponent(i, j));
    }
    for (const pass of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (!pass) throw new Error("Missing crowd skinning pass");
      expect(
        "defines" in pass &&
          "CROWD_COMPACT_SKIN" in (pass.defines as Record<string, unknown>),
      ).toBe(lanes < 3);
    }
  },
);

it("keeps opted-in cloth ground contact in crowd colour and both shadow passes", () => {
  const f = fixture();
  f.geometry.setAttribute(
    "_cloth_floor",
    new Float32BufferAttribute([0.006, 0.006, 0.006], 1),
  );
  const release = configureCharacterSkinning(f.root),
    crowd = createCharacterCrowd(f, [f.clip], 2);
  cleanups.push(release, crowd.dispose);
  const mesh = crowd.container.children.find(
    (part) =>
      part instanceof InstancedMesh && part.geometry.hasAttribute("_cloth_floor"),
  );
  if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material))
    throw new Error("Missing crowd garment");
  for (const material of [
    mesh.material,
    mesh.customDepthMaterial,
    mesh.customDistanceMaterial,
  ]) {
    if (!material) throw new Error("Missing crowd cloth pass");
    const shader = {
      uniforms: {},
      vertexShader:
        "#include <skinning_pars_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>\n#include <project_vertex>",
      fragmentShader: "",
    };
    material.onBeforeCompile(
      shader as Parameters<typeof material.onBeforeCompile>[0],
      {} as Parameters<typeof material.onBeforeCompile>[1],
    );
    expect(shader.vertexShader).toContain(
      "transformed.y = max(transformed.y, _cloth_floor)",
    );
    expect(shader.vertexShader).toContain("attribute vec3 crowdPose");
  }
  expect(mesh.geometry.getAttribute("_cloth_floor").getX(0)).toBeCloseTo(0.006, 6);
});

it("restores dropped equipment before measuring crowd attachment reference matrices", () => {
  const f = fixture(),
    socket = new Group();
  f.hand.add(socket);
  socket.add(f.weapon);
  const release = configureCharacterEquipment(f.root, [socket]),
    clip = new AnimationClip("die", 1, [
      new NumberKeyframeTrack("Hand.position[y]", [0, 1], [1, 0.02]),
    ]),
    mixer = new AnimationMixer(f.root);
  mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
  mixer.setTime(0.9);
  sampleCharacterEquipment(f.root, mixer, clip, 0.9);
  expect(socket.parent).not.toBe(f.hand);
  const atlas = createCharacterPoseAtlas(f, [f.clip]);
  const matrix = poseMatrix(atlas, 0, f.skeleton.bones.length);
  expect(matrix.elements).toEqual(new Matrix4().elements);
  expect(socket.parent).toBe(f.hand);
  atlas.dispose();
  release();
  mixer.stopAllAction();
  mixer.uncacheRoot(f.root);
});

it("shares uniform sample rows with authored keys without losing the final pose", () => {
  const f = fixture(),
    times = Array.from({ length: 61 }, (_, i) => i / 60),
    clip = new AnimationClip("walk", 1, [
      new NumberKeyframeTrack("Body.position[x]", times, times),
    ]),
    atlas = createCharacterPoseAtlas(f, [clip]);
  cleanups.push(atlas.dispose);
  expect(atlas.texture.image.height).toBe(61);
  const end = atlas.sample("walk", 1, false);
  expect(end.toArray()).toEqual([60, 60, 0]);
  const matrix = poseMatrix(atlas, end.x, 0);
  expect(new Vector3().setFromMatrixPosition(matrix).x).toBeCloseTo(1, 6);
});

it("keeps interpolation within clips whose explicit duration exceeds float32 precision", () => {
  const f = fixture(),
    duration = 1.00000004,
    clip = new AnimationClip("walk", duration, [
      new NumberKeyframeTrack("Body.position[x]", [0, 1], [0, 1]),
    ]),
    atlas = createCharacterPoseAtlas(f, [clip]);
  cleanups.push(atlas.dispose);
  expect(atlas.sample("walk", duration - 1e-9, false).z).toBeLessThanOrEqual(1);
  expect(atlas.sample("walk", duration, false).z).toBe(0);
});

it("keeps an authored attack reversal between uniform samples and removes the template's world transform", () => {
  const f = fixture();
  f.root.position.set(12, 0, 3);
  f.root.scale.setScalar(2);
  const clip = new AnimationClip("attack", 0.800000011920929, [
    new NumberKeyframeTrack("Body.position[x]", [0, 0.5, 0.51, 0.8], [0, 1, -1, 0]),
  ]);
  const atlas = createCharacterPoseAtlas(f, [clip]);
  cleanups.push(atlas.dispose);
  const sample = atlas.sample("attack", 0.5, false);
  const matrix = poseMatrix(atlas, sample.x, 0);
  expect(new Vector3().setFromMatrixPosition(matrix).x).toBeCloseTo(1, 6);
  expect(sample.z).toBe(0);
  expect(f.root.position.toArray()).toEqual([12, 0, 3]);
  expect(f.body.position.x).toBe(0);
});

it("keeps reflected attachment faces oriented without changing the source equipment", () => {
  const f = fixture();
  f.weapon.scale.x = -1;
  const source = f.weapon.geometry.index;
  if (!source) throw new Error("Missing indexed weapon fixture");
  const before = Array.from(source.array),
    crowd = createCharacterCrowd(f, [f.clip], 1);
  cleanups.push(crowd.dispose);
  const rigid = crowd.container.children.find(
    (mesh) =>
      mesh instanceof InstancedMesh && !mesh.geometry.hasAttribute("skinWeight1"),
  );
  if (!(rigid instanceof InstancedMesh)) throw new Error("Missing rigid crowd piece");
  expect(rigid.geometry.index?.getX(0)).toBe(before[0]);
  expect(rigid.geometry.index?.getX(1)).toBe(before[2]);
  expect(rigid.geometry.index?.getX(2)).toBe(before[1]);
  expect(Array.from(source.array)).toEqual(before);
});

it("retains independent camouflage coverage and status tints in the same colour and shadow batches", () => {
  const f = fixture(),
    crowd = createCharacterCrowd(f, [f.clip], 2, { effects: true });
  cleanups.push(crowd.dispose);
  crowd.begin();
  crowd.add(new Matrix4(), "walk", 0, true, { opacity: 0.25, tint: 0xff0000 });
  crowd.add(new Matrix4().makeTranslation(3, 0, 0), "walk", 0.5);
  crowd.commit();
  for (const child of crowd.container.children) {
    const mesh = child as InstancedMesh;
    expect(mesh.geometry.getAttribute("crowdOpacity").getX(0)).toBeCloseTo(0.25);
    expect(mesh.geometry.getAttribute("crowdOpacity").getX(1)).toBe(1);
    expect(mesh.instanceColor).toBe(
      (crowd.container.children[0] as InstancedMesh).instanceColor,
    );
    expect(mesh.instanceColor?.getX(0)).toBe(1);
    expect(mesh.instanceColor?.getY(0)).toBe(0);
    expect(mesh.instanceColor?.getY(1)).toBe(1);
    for (const material of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (Array.isArray(material) || !material)
        throw new Error("Missing crowd material");
      expect(material.alphaHash).toBe(true);
    }
  }
  expect(f.material.alphaHash).toBe(false);
});

it("culls by complete animated bounds before consuming capacity and retains figures whose equipment enters view", () => {
  const f = fixture(),
    crowd = createCharacterCrowd(f, [f.clip], 1),
    camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  cleanups.push(crowd.dispose);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  crowd.begin(camera);
  for (let i = 0; i < 100; i++)
    crowd.add(new Matrix4().makeTranslation(100, 0, 0), "walk", 0);
  crowd.add(new Matrix4().makeTranslation(-3, 0, 0), "walk", 1, false);
  crowd.commit();
  for (const mesh of crowd.container.children)
    if (mesh instanceof InstancedMesh) expect(mesh.count).toBe(1);
  crowd.begin(camera);
  crowd.add(new Matrix4().makeTranslation(100, 0, 0), "walk", 0);
  crowd.commit();
  for (const mesh of crowd.container.children)
    if (mesh instanceof InstancedMesh) expect(mesh.count).toBe(0);
});

it("shares only identical pose pixels within a scene until the final outfit releases them", () => {
  const pool = createCharacterPoseTextures();
  const a = fixture(),
    b = fixture();
  const first = createCharacterPoseAtlas(a, [a.clip], pool);
  const second = createCharacterPoseAtlas(b, [b.clip], pool);
  const otherScene = createCharacterPoseAtlas(a, [a.clip]);
  cleanups.push(first.dispose, second.dispose, otherScene.dispose);
  expect(second.texture).toBe(first.texture);
  expect(second.bounds).not.toBe(first.bounds);
  expect(otherScene.texture).not.toBe(first.texture);
  let disposals = 0;
  first.texture.addEventListener("dispose", () => disposals++);
  first.dispose();
  first.dispose();
  expect(disposals).toBe(0);
  expect(
    poseMatrix(second, second.sample("walk", 1, false).x, 0).elements[12],
  ).toBeCloseTo(2);
  second.dispose();
  expect(disposals).toBe(1);
  const replacement = createCharacterPoseAtlas(a, [a.clip], pool);
  cleanups.push(replacement.dispose);
  expect(replacement.texture).not.toBe(first.texture);
});

it("distinguishes pose table dimensions and the last joint component", () => {
  const pool = createCharacterPoseTextures();
  const pixels = new Float32Array(24);
  const first = pool.acquire(pixels, 3, 2);
  const reshaped = pool.acquire(pixels.slice(), 6, 1);
  const changed = pixels.slice();
  changed[23] = 0.01;
  const moved = pool.acquire(changed, 3, 2);
  cleanups.push(first.dispose, reshaped.dispose, moved.dispose);
  expect(first.texture).not.toBe(reshaped.texture);
  expect(first.texture).not.toBe(moved.texture);
});

it("uses the individual actor clock for eyelids, including a backwards seek from defeat", () => {
  const f = fixture(true);
  const material = f.skin.material;
  const shader = {
    uniforms: {} as Record<string, { value: number }>,
    vertexShader: "#include <begin_vertex>",
    fragmentShader: "#include <map_fragment>",
  };
  material.onBeforeCompile(
    shader as Parameters<typeof material.onBeforeCompile>[0],
    {} as Parameters<typeof material.onBeforeCompile>[1],
  );
  const blink = shader.uniforms.characterBlink;
  expect(blink?.value).toBe(0);
  expect(shader.fragmentShader).toContain("eyeClosure");
  sampleCharacterEyes(f.root, "idle", 1.73);
  expect(blink?.value).toBe(1);
  sampleCharacterEyes(f.root, "idle", 1.81);
  expect(blink?.value).toBeCloseTo(0.5);
  sampleCharacterEyes(f.root, "die", 2);
  expect(blink?.value).toBe(1);
  sampleCharacterEyes(f.root, "idle", 0);
  expect(blink?.value).toBe(0);
  expect(characterBlink("idle", 6.43)).toBe(1);
  expect(characterBlink("idle", 8.6 + 1.73)).toBe(1);
  expect(characterBlink("idle", Number.NaN)).toBe(0);
  expect(characterBlink("walk", 1.73)).toBe(0);
});

it("keeps eye closures independent in one crowd draw and resets reused rows", () => {
  const f = fixture(true);
  f.clip.name = "idle";
  const crowd = createCharacterCrowd(f, [f.clip], 2);
  cleanups.push(crowd.dispose);
  const eyes = (crowd.container.children as InstancedMesh[])
    .find((m) => m.geometry.hasAttribute("_surface"))
    ?.geometry.getAttribute("crowdBlink");
  crowd.begin();
  crowd.add(new Matrix4(), "idle", 1.73);
  crowd.add(new Matrix4(), "idle", 0);
  crowd.commit();
  expect(eyes?.getX(0)).toBe(1);
  expect(eyes?.getX(1)).toBe(0);
  crowd.begin();
  crowd.add(new Matrix4(), "idle", 0);
  crowd.commit();
  expect(eyes?.getX(0)).toBe(0);
});

it("uploads only the current visible prefix after skipped draws and crowd size changes", () => {
  const f = fixture();
  const crowd = createCharacterCrowd(f, [f.clip], 50, { effects: true });
  cleanups.push(crowd.dispose);
  const mesh = crowd.container.children[0] as InstancedMesh;
  const draw = (size: number) => {
    crowd.begin();
    for (let i = 0; i < size; i++)
      crowd.add(new Matrix4().makeTranslation(i, 0, 0), "walk", i / 20);
    crowd.commit();
  };
  draw(12);
  draw(1);
  expect(mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 16 }]);
  expect(mesh.instanceColor?.updateRanges).toEqual([{ start: 0, count: 3 }]);
  expect(mesh.geometry.getAttribute("crowdPose")).toMatchObject({
    updateRanges: [{ start: 0, count: 3 }],
  });
  expect(mesh.geometry.getAttribute("crowdOpacity")).toMatchObject({
    updateRanges: [{ start: 0, count: 1 }],
  });
  const range = mesh.instanceMatrix.updateRanges[0];
  mesh.instanceMatrix.clearUpdateRanges();
  const version = mesh.instanceMatrix.version;
  draw(0);
  expect(mesh.instanceMatrix.version).toBe(version);
  expect(mesh.visible).toBe(false);
  draw(4);
  expect(mesh.instanceMatrix.updateRanges[0]).toBe(range);
  expect(range?.count).toBe(64);
  draw(50);
  expect(mesh.instanceMatrix.updateRanges).toEqual([]);
  expect(mesh.instanceMatrix.version).toBeGreaterThan(version);
  expect(mesh.count).toBe(50);
});
