import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Box3,
  BoxGeometry,
  BufferGeometry,
  type DataTexture,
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
  SphereGeometry,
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
  createLiveCharacterPoses,
} from "@/libs/rendering/world3d/characterPoseAtlas";
import {
  characterBlink,
  sampleCharacterEyes,
} from "@/libs/rendering/world3d/characterShading";
import {
  characterContactGeometry,
  prepareFittedSilhouettes,
  registerDecoySilhouette,
} from "@/libs/rendering/world3d/characterSilhouette";
import {
  configureCharacterSkinning,
  configureFittedSkinning,
} from "@/libs/rendering/world3d/characterSkinning";
import { createFittedWalkCrowd } from "@/libs/rendering/world3d/fittedWalkCrowd";
import { deferred } from "../../setup/deferred";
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

it("locates the throwing wrist in the blended crowd pose and leaves missing wrists at their fallback", () => {
  const matrix = new Matrix4()
    .makeRotationY(Math.PI / 2)
    .scale(new Vector3(1.5, 1.5, 1.5))
    .setPosition(3, 2, -4);
  for (const name of ["hand_r", "hand-1", "RightHand", "Hand"]) {
    const f = fixture();
    f.hand.name = name;
    const clip = new AnimationClip("walk", 1, [
      new NumberKeyframeTrack("Body.position[x]", [0, 1], [0, 2]),
      new NumberKeyframeTrack(`${name}.rotation[z]`, [0, 1], [0, Math.PI / 2]),
    ]);
    const crowd = createCharacterCrowd(f, [clip], 2);
    cleanups.push(crowd.dispose);
    const rightHand = new Vector3(1, 2, 3);
    crowd.begin();
    crowd.add(matrix, "walk", 1.345, true, { rightHand });
    const expected =
      name === "Hand"
        ? new Vector3(1, 2, 3)
        : new Vector3(1.69, 0, 0).applyMatrix4(matrix);
    expect(rightHand.distanceTo(expected)).toBeLessThan(1e-5);
  }
});

it("projects the mounted handle through the same blended poses and culling as its archer", () => {
  const f = fixture(),
    pivot = f.weapon.position.clone(),
    crowd = createCharacterCrowd(
      { ...f, bowGrip: { hand: f.hand, pivot } },
      [f.clip],
      2,
    ),
    camera = new OrthographicCamera(-4, 4, 4, -4, 0.1, 100),
    matrix = new Matrix4()
      .makeRotationY(Math.PI / 2)
      .scale(new Vector3(1.5, 1.5, 1.5))
      .setPosition(1, 0, -4),
    bowGrip = new Vector3();
  cleanups.push(crowd.dispose);
  const at = (time: number) =>
    pivot
      .clone()
      .applyAxisAngle(new Vector3(0, 0, 1), (time * Math.PI) / 2)
      .add(new Vector3(1 + time * 2, 0, 0))
      .applyMatrix4(matrix);
  const expected = at(0.5).lerp(at(31 / 60), 0.5);
  crowd.begin(camera);
  crowd.add(matrix, "walk", 30.5 / 60, false, { bowGrip });
  expect(bowGrip.distanceTo(expected)).toBeLessThan(1e-6);
  matrix.setPosition(100, 0, -4);
  for (const shadows of [false, true]) {
    bowGrip.set(1, 2, 3);
    crowd.begin(camera, shadows);
    crowd.add(matrix, "walk", 0.5, false, { bowGrip });
    expect(bowGrip.toArray()).toEqual([1, 2, 3]);
  }
});

for (const [name, height] of [
  ["Body", 14],
  ["Hair", 28],
] as const) {
  it(`borrows prepared ${name} indices on the first live frame while reducing its own skin`, async () => {
    const f = fixture();
    const source = new SphereGeometry(1, 36, 24);
    const count = source.getAttribute("position").count;
    source.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute(new Uint16Array(count * 4), 4),
    );
    source.setAttribute(
      "skinWeight",
      new Float32BufferAttribute(
        Array.from({ length: count }, () => [1, 0, 0, 0]).flat(),
        4,
      ),
    );
    f.skin.geometry = source;
    f.skin.name = name;
    f.skin.bindMatrix.makeTranslation(1, 0, 0);
    const projection =
      name === "Hair"
        ? { height, body: f.geometry, hair: source }
        : { height, body: source };
    const prepared = prepareFittedSilhouettes([projection]);
    const cut = new Uint16Array(source.index!.array.slice(0, 120));
    prepared?.accept([cut]);
    const ready = deferred<void>();
    const crowd = createCharacterCrowd(f, [f.clip], 6, {
      liveBounds: new Box3(new Vector3(-2, -2, -2), new Vector3(2, 2, 2)),
      invalidate: ready.resolve,
    });
    cleanups.push(crowd.dispose, () => source.dispose());
    const mesh = crowd.container.getObjectByName(name);
    if (!(mesh instanceof InstancedMesh)) throw new Error("Missing live skin");
    registerDecoySilhouette(mesh);
    const original = mesh.geometry;
    crowd.commit(height, "silhouette");
    const preview = mesh.geometry;
    expect(preview.index.array).toBe(cut);
    expect(preview.attributes).toBe(original.attributes);
    expect(preview.getAttribute("position").getX(0)).toBeCloseTo(
      source.getAttribute("position").getX(0) + 1,
    );
    expect(characterContactGeometry(preview)).toBe(original);
    const dispose = vi.fn();
    preview.addEventListener("dispose", dispose);
    await ready.promise;
    const final = mesh.geometry;
    expect(final !== preview && final !== original).toBeTrue();
    expect(final.attributes).toBe(original.attributes);
    crowd.commit(180, "silhouette");
    expect(mesh.geometry === original).toBeTrue();
    crowd.commit(height, "silhouette");
    expect(mesh.geometry === final).toBeTrue();
    crowd.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
}

it("changes only the index buffer of a small animated crowd and restores it on approach", async () => {
  const f = fixture();
  const weapon = new SphereGeometry(0.1, 36, 24);
  weapon.addGroup(0, weapon.index!.count, 0);
  f.weapon.geometry = weapon;
  const ready = deferred<void>();
  const crowd = createCharacterCrowd(f, [f.clip], 4, {
    effects: true,
    invalidate: ready.resolve,
  });
  cleanups.push(crowd.dispose, () => weapon.dispose());
  const part = crowd.container.children.find(
    (mesh) => mesh instanceof InstancedMesh && mesh.geometry.index,
  );
  if (!(part instanceof InstancedMesh)) throw new Error("Missing indexed equipment");
  const original = part.geometry;
  const pose = original.getAttribute("crowdPose");
  const frame = (pixels: number, time: number) => {
    crowd.begin();
    crowd.add(new Matrix4(), "walk", time);
    crowd.add(new Matrix4().makeTranslation(3, 0, 0), "walk", time + 0.3);
    crowd.commit(pixels);
  };
  crowd.commit(28, "silhouette");
  await ready.promise;
  expect(part.count).toBe(0);
  expect(part.instanceMatrix.version).toBe(0);
  const prepared = part.geometry;
  frame(28, 0);
  expect(part.geometry).toBe(prepared);
  expect(part.geometry.index.count).toBeLessThan(original.index.count / 2);
  expect(part.geometry.groups).toEqual([
    { start: 0, count: part.geometry.index.count, materialIndex: 0 },
  ]);
  expect(part.geometry.getAttribute("crowdPose")).toBe(pose);
  const a = pose.getX(0);
  frame(28, 0.5);
  expect(pose.getX(0)).not.toBe(a);
  expect(part.count).toBe(2);
  expect(part.instanceMatrix.array[28]).toBe(3);
  frame(70, 0);
  expect(part.geometry).toBe(original);
});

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
      expect(packed.itemSize).toBe(name.endsWith("1") ? 4 : lanes);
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
      ).toBe(lanes < 4);
    }
  },
);

it("retains fitted material shading and skips empty weight lanes on a shared walker", () => {
  const f = fixture();
  const prior = f.skin.material.customProgramCacheKey();
  configureFittedSkinning(f.skin.material);
  expect(f.skin.material.customProgramCacheKey()).toContain(prior);
  const shader = {
    uniforms: {},
    vertexShader: "#include <skinning_pars_vertex>\n#include <skinbase_vertex>",
    fragmentShader: "",
  };
  f.skin.material.onBeforeCompile(
    shader as Parameters<typeof f.skin.material.onBeforeCompile>[0],
    {} as Parameters<typeof f.skin.material.onBeforeCompile>[1],
  );
  expect(shader.vertexShader).toContain("characterExtraSkin");
  expect(shader.vertexShader).toContain("skinWeight.w > 0.0 ? getBoneMatrix");
  expect(shader.vertexShader).not.toContain("#include <skinbase_vertex>");
});

it.each([false, true])("uses a single pose row only for live crowds (%s)", (live) => {
  const f = fixture();
  const crowd = createCharacterCrowd(f, [f.clip], 2, {
    liveBounds: live
      ? new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1))
      : undefined,
  });
  cleanups.push(crowd.dispose);
  crowd.begin();
  crowd.add(new Matrix4(), "walk", 0.31);
  crowd.add(new Matrix4(), "walk", 0.57);
  crowd.commit(28);
  for (const mesh of crowd.container.children) {
    if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material))
      throw new Error("Missing crowd mesh");
    const pose = mesh.geometry.getAttribute("crowdPose");
    if (live) expect([pose.getX(1), pose.getY(1), pose.getZ(1)]).toEqual([1, 1, 0]);
    else expect(pose.getX(1)).not.toBe(pose.getY(1));
    for (const pass of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (!pass || !("defines" in pass)) throw new Error("Missing crowd pass");
      expect("CROWD_LIVE_POSE" in (pass.defines as Record<string, unknown>)).toBe(live);
    }
  }
});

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

it("samples an independent walking crowd from a posed actor and refreshes only on a resident tier change", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.hand.name = "RightHand";
  f.body.position.x = 8;
  const root = new Group();
  root.add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
  ]);
  let detailed = false;
  const crowd = createFittedWalkCrowd(
    {
      root,
      clip,
      currentDetail: () => (detailed ? "medium" : "distant"),
    },
    6,
  );
  cleanups.push(crowd.dispose);
  expect(f.body.position.x).toBe(8);
  expect(f.weapon.visible).toBe(true);
  const wrist = new Vector3();
  const first = crowd.container.children[0]!;
  expect(first.children).toHaveLength(1);
  crowd.begin();
  crowd.add(0, new Matrix4(), "walk", 0.5, true, { rightHand: wrist });
  crowd.commit(new Float32Array([78]));
  expect(wrist.x).toBeCloseTo(2);
  expect(crowd.sync()).toBeFalse();
  expect(crowd.container.children[0]).toBe(first);
  detailed = true;
  expect(crowd.sync()).toBeTrue();
  expect(first.parent).toBeNull();
  expect(f.body.position.x).toBe(8);
});

it("binds head gear once across decoy tier changes without copying supplied ammunition", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.hand.name = "Head";
  f.hand.position.x = 7;
  f.weapon.name = "Mask";
  const star = f.weapon.clone();
  star.name = "Shuriken";
  f.body.add(star);
  const root = new Group();
  root.add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Head.position[x]", [0, 1], [1, 2]),
  ]);
  let close = false;
  const crowd = createFittedWalkCrowd(
    { root, clip, currentDetail: () => (close ? "full" : "distant") },
    6,
  );
  cleanups.push(crowd.dispose);
  const expected = new Vector3()
    .fromBufferAttribute(f.weapon.geometry.getAttribute("position"), 0)
    .add(f.weapon.position);
  expected.x += 1;
  for (const full of [false, true]) {
    close = full;
    crowd.sync();
    crowd.begin();
    crowd.add(0, new Matrix4(), "walk", 0.5, true);
    crowd.commit(new Float32Array([full ? 246 : 28]));
    const mask = crowd.container.getObjectByName("Mask");
    if (!(mask instanceof InstancedMesh)) throw new Error("Missing decoy mask");
    expect(mask.count).toBe(1);
    expect(mask.geometry.getAttribute("skinIndex").getX(0)).toBe(1);
    const anchor = new Vector3().fromBufferAttribute(
      mask.geometry.getAttribute("position"),
      0,
    );
    expect(anchor.distanceTo(expected)).toBeCloseTo(0);
    expect(crowd.container.getObjectByName("Shuriken")).toBeUndefined();
    expect(f.hand.position.x).toBe(7);
    expect(star.visible).toBe(true);
  }
});

it("keeps a waist replica and a full-size bow on separate bones across decoy details", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.hand.name = "Spine2";
  f.weapon.name = "Bow";
  const replica = f.weapon.clone();
  replica.scale.setScalar(0.22);
  replica.userData.replicaStow = true;
  f.body.add(replica);
  const root = new Group().add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
  ]);
  let close = false;
  const crowd = createFittedWalkCrowd(
    { root, clip, currentDetail: () => (close ? "full" : "distant") },
    6,
  );
  cleanups.push(crowd.dispose);
  for (const full of [false, true]) {
    close = full;
    crowd.sync();
    crowd.begin();
    crowd.add(0, new Matrix4(), "walk", 0.5, true);
    crowd.commit(new Float32Array([full ? 246 : 28]));
    const bones: number[] = [];
    crowd.container.traverse((part) => {
      if (part instanceof InstancedMesh && part.name === "Bow" && part.count === 1)
        bones.push(part.geometry.getAttribute("skinIndex").getX(0));
    });
    expect(bones.sort()).toEqual([0, 1]);
  }
});

it("restores both decoy sheaths and their tabs independently after a fall", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.hand.name = "Spine2";
  const spare = f.weapon.clone();
  f.weapon.geometry.setDrawRange(0, 24);
  f.hand.add(spare);
  const items = [
    [f.weapon, "Sword", 0.35, 2],
    [spare, "Axe", -0.3, 1],
  ] as const;
  for (const [mesh, name, x] of items) {
    mesh.name = name;
    mesh.userData.walkMount = {
      rest: new Matrix4().makeTranslation(x, 0, 0).toArray(),
      sword: mesh === f.weapon ? "male" : undefined,
    };
  }
  const root = new Group().add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
  ]);
  let close = false;
  const crowd = createFittedWalkCrowd(
    { root, clip, currentDetail: () => (close ? "full" : "distant") },
    6,
  );
  cleanups.push(crowd.dispose);
  for (const full of [false, true]) {
    close = full;
    crowd.sync();
    crowd.begin();
    crowd.add(0, new Matrix4(), "walk", 0.5, true);
    crowd.commit(new Float32Array([full ? 246 : 28]));
    for (const [mesh, name, x, row] of items) {
      const part = crowd.container.getObjectByName(name);
      if (!(part instanceof InstancedMesh)) throw new Error("Missing decoy sheath");
      expect(part.geometry.drawRange.count).toBe(Infinity);
      expect(mesh.geometry.drawRange.count).toBe(24);
      const start = mesh.geometry.getAttribute("position").getX(0);
      expect(part.geometry.getAttribute("position").getX(0) - start).toBeCloseTo(1 + x);
      expect(part.geometry.getAttribute("skinIndex").getX(0)).toBe(row);
      expect(mesh.position.x).toBe(0.2);
      expect(mesh.parent).toBe(f.hand);
    }
  }
});

it("keeps an equipped decoy projectile on the belt when the hero releases it", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.body.position.x = 8;
  f.hand.name = "RightHand";
  f.weapon.name = "Kunai";
  f.weapon.visible = false;
  const root = new Group();
  root.add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
  ]);
  let close = false;
  const crowd = createFittedWalkCrowd(
    {
      root,
      clip,
      belt: new Matrix4().makeTranslation(0.25, 0.05, -0.2),
      currentDetail: () => (close ? "full" : "distant"),
    },
    6,
  );
  cleanups.push(crowd.dispose);
  const expected = new Vector3()
    .fromBufferAttribute(f.weapon.geometry.getAttribute("position"), 0)
    .add(new Vector3(0.25, 0.05, -0.2));
  for (const full of [false, true]) {
    close = full;
    crowd.sync();
    crowd.begin();
    crowd.add(0, new Matrix4(), "walk", 0.5, true);
    crowd.commit(new Float32Array([full ? 246 : 28]));
    const belt = crowd.container.getObjectByName("Kunai");
    expect(belt).toBeInstanceOf(InstancedMesh);
    if (!(belt instanceof InstancedMesh)) throw new Error("Missing decoy item");
    expect(belt.count).toBe(1);
    const anchor = new Vector3().fromBufferAttribute(
      belt.geometry.getAttribute("position"),
      0,
    );
    expect(anchor.distanceTo(expected)).toBeCloseTo(0);
    expect(belt.geometry.getAttribute("skinIndex").getX(0)).toBe(0);
    expect(f.weapon.parent).toBe(f.hand);
    expect(f.weapon.visible).toBe(false);
  }
});

it("records independent live socket poses relative to their original mount", () => {
  const f = fixture();
  const strap = new Group();
  strap.position.set(0.1, 0.6, -0.02);
  f.hand.add(strap);
  const atlas = createLiveCharacterPoses(f, 2, new Box3(), [strap]);
  cleanups.push(atlas.dispose);
  const joint = f.skeleton.bones.length;
  expect(atlas.attachments.get(strap)).toBe(joint);
  const anchor = strap.getWorldPosition(new Vector3());
  const row = new Vector3();
  atlas.sample("walk", 0, true, row, 0);
  strap.position.z -= 0.003;
  f.hand.rotation.y = Math.PI / 3;
  atlas.sample("walk", 0, true, row, 1);
  expect(
    anchor
      .clone()
      .applyMatrix4(poseMatrix(atlas, 0, joint))
      .distanceTo(anchor),
  ).toBeLessThan(1e-6);
  expect(
    anchor
      .applyMatrix4(poseMatrix(atlas, 1, joint))
      .distanceTo(strap.getWorldPosition(new Vector3())),
  ).toBeLessThan(1e-6);
});

it("keeps facial hair on the chin and lifts it only on the throwing decoy", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.hand.name = "Head";
  const spine = new Bone();
  spine.name = "Spine";
  f.body.add(spine);
  spine.add(f.hand);
  f.weapon.name = "Beard";
  const positions = f.weapon.geometry.getAttribute("position");
  const lifted = positions.clone();
  lifted.setY(0, lifted.getY(0) + 0.02);
  f.weapon.geometry.morphAttributes.position = [lifted, positions.clone()];
  f.weapon.updateMorphTargets();
  f.weapon.morphTargetInfluences?.splice(0, 2, 0.8, 0.2);
  const root = new Group();
  root.add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
  ]);
  const throwClip = new AnimationClip("Throw", 2, [
    new QuaternionKeyframeTrack("Hips.quaternion", [0, 2], [0, 0, 0, 1, 0, 0, 0, 1]),
  ]);
  const crowd = createFittedWalkCrowd(
    { root, clip, throwClip, currentDetail: () => "distant" },
    6,
  );
  cleanups.push(crowd.dispose);
  crowd.begin();
  for (const elapsed of [0.15, Infinity, 0.54]) {
    crowd.add(0, new Matrix4(), "walk", 0.5, true, { elapsed });
  }
  crowd.commit(new Float32Array([28]));
  const beard = crowd.container.getObjectByName("Beard");
  if (!(beard instanceof InstancedMesh)) throw new Error("Missing decoy beard");
  const shape = beard.geometry.morphAttributes.position?.[0];
  if (!shape) throw new Error("Missing lifted beard");
  const point = new Vector3().fromBufferAttribute(lifted, 0).add(f.weapon.position);
  point.x += 1;
  expect(new Vector3().fromBufferAttribute(shape, 0).distanceTo(point)).toBeLessThan(
    1e-6,
  );
  expect(beard.morphTexture?.image.height).toBe(6);
  const probe = f.weapon.clone();
  beard.getMorphAt(0, probe);
  expect(probe.morphTargetInfluences?.[0]).toBeCloseTo(0.65);
  for (const index of [1, 2]) {
    beard.getMorphAt(index, probe);
    expect(probe.morphTargetInfluences).toEqual([0, 0]);
  }
  expect(f.weapon.morphTargetInfluences).toEqual([0.8, 0.2]);
});

it("keeps the walking hips and independent wrists when one decoy throws", () => {
  const f = fixture();
  f.skin.name = "Body";
  f.skin.userData.soleSamples = [0];
  f.body.name = "Hips";
  f.hand.name = "RightHand";
  const spine = new Bone();
  spine.name = "Spine";
  f.body.add(spine);
  spine.add(f.hand);
  const root = new Group();
  root.add(f.root);
  const clip = new AnimationClip("Walk", 1, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
    new NumberKeyframeTrack("RightHand.position[x]", [0, 1], [1, 1]),
  ]);
  const turn = new Quaternion()
    .setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    .toArray();
  const throwClip = new AnimationClip("Throw", 2, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 2], [9, 9]),
    new QuaternionKeyframeTrack("Hips.quaternion", [0, 2], [...turn, ...turn]),
    new NumberKeyframeTrack("RightHand.position[x]", [0, 2], [2, 2]),
  ]);
  const crowd = createFittedWalkCrowd(
    { root, clip, throwClip, currentDetail: () => "distant" },
    3,
  );
  cleanups.push(crowd.dispose);
  const step = (elapsed: number) => {
    const rightHand = new Vector3();
    crowd.add(0, new Matrix4(), "walk", 0.5, true, { rightHand, elapsed });
    return rightHand;
  };
  crowd.begin();
  const release = step(0.13),
    walk = step(Infinity),
    recovered = step(0.54);
  crowd.commit(new Float32Array([28]));
  expect(release.x).toBeCloseTo(1);
  expect(release.z).toBeCloseTo(-2);
  expect(walk.x).toBeCloseTo(2);
  expect(walk.z).toBeCloseTo(0);
  expect(recovered.distanceTo(walk)).toBeCloseTo(0);
  expect(f.hand.position.x).toBe(1);
  expect(f.body.position.x).toBe(0);
});

it("retains each authored frame while filling the gaps between 30 Hz keys", () => {
  const f = fixture();
  const times = Array.from({ length: 38 }, (_, i) => i / 30);
  const clip = new AnimationClip("Walk", -1, [
    new NumberKeyframeTrack("Body.position[x]", times, times),
  ]);
  const atlas = createCharacterPoseAtlas(f, [clip]);
  cleanups.push(atlas.dispose);
  expect(atlas.texture.image.height).toBe(75);
  for (const [i, t] of times.entries()) {
    const at = atlas.sample("Walk", Math.fround(t), false);
    expect(at.x).toBe(i * 2);
    expect(at.z).toBe(0);
  }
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

it("draws the visible prefix in order without losing poses, tint or offscreen casters", () => {
  const f = fixture(true),
    crowd = createCharacterCrowd(f, [f.clip], 4, { effects: true }),
    camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  cleanups.push(crowd.dispose);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const fill = (view?: OrthographicCamera) => {
    crowd.begin(view, true);
    for (const [i, x] of [100, 0, -100, -3].entries()) {
      crowd.add(new Matrix4().makeTranslation(x, 0, 0), "walk", i / 4, false, {
        opacity: (i + 1) / 4,
        tint: i % 2 ? 0x00ff00 : 0xff0000,
      });
    }
    crowd.commit();
  };
  fill();
  const meshes = crowd.container.children.filter((m) => m instanceof InstancedMesh);
  const draw = (mesh: InstancedMesh, view: OrthographicCamera) => {
    const args = [
      undefined,
      undefined,
      view,
      mesh.geometry,
      mesh.material,
      undefined,
    ] as unknown as Parameters<typeof mesh.onBeforeRender>;
    mesh.onBeforeRender(...args);
    const count = mesh.count;
    mesh.onAfterRender(...args);
    return count;
  };
  const rows = (mesh: InstancedMesh, order = [0, 1, 2, 3]) =>
    [
      mesh.instanceMatrix,
      mesh.instanceColor,
      ...["crowdPose", "crowdOpacity", "crowdBlink"].map((name) =>
        mesh.geometry.getAttribute(name),
      ),
    ].flatMap((attribute) =>
      attribute
        ? [
            order.map((i) =>
              Array.from(
                attribute.array.slice(
                  i * attribute.itemSize,
                  (i + 1) * attribute.itemSize,
                ),
              ),
            ),
          ]
        : [],
    );
  const before = meshes.map((mesh) => rows(mesh, [1, 3, 2, 0]));
  fill(camera);
  expect(meshes.length).toBeGreaterThan(0);
  for (const [index, mesh] of meshes.entries()) {
    expect(mesh.count).toBe(4);
    expect(draw(mesh, camera)).toBe(2);
    expect(mesh.count).toBe(4);
    expect(draw(mesh, camera.clone())).toBe(4);
    camera.zoom = 0.01;
    camera.updateProjectionMatrix();
    expect(draw(mesh, camera)).toBe(4);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    expect(rows(mesh)).toEqual(before[index] ?? []);
    expect(mesh.boundingBox?.max.x).toBeGreaterThan(99);
    expect(mesh.boundingBox?.min.x).toBeLessThan(-99);
  }
  crowd.begin(camera, true);
  crowd.add(new Matrix4().makeTranslation(100, 0, 0), "walk", 0);
  crowd.commit();
  for (const mesh of meshes) {
    expect(draw(mesh, camera)).toBe(0);
    expect(mesh.count).toBe(1);
  }
  fill();
  for (const mesh of meshes) expect(draw(mesh, camera)).toBe(4);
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

for (const arm of ["RightForeArm", "LeftForeArm"]) {
  it(`restores the ${arm} mount on the double without moving the fallen hero’s equipment`, () => {
    const f = fixture();
    f.skin.name = "Body";
    f.skin.userData.soleSamples = [0];
    f.body.name = "Hips";
    f.hand.name = arm;
    f.weapon.name = "Shield";
    f.weapon.userData.walkMount = {
      rest: new Matrix4().makeTranslation(0.035, 0, 0).toArray(),
    };
    f.weapon.position.x = -1;
    const root = new Group().add(f.root);
    const clip = new AnimationClip("Walk", 1, [
      new NumberKeyframeTrack("Hips.position[x]", [0, 1], [0, 2]),
    ]);
    let close = false;
    const crowd = createFittedWalkCrowd(
      { root, clip, currentDetail: () => (close ? "full" : "distant") },
      6,
    );
    cleanups.push(crowd.dispose);
    const x = f.weapon.geometry.getAttribute("position").getX(0);
    for (const full of [false, true]) {
      close = full;
      crowd.sync();
      crowd.begin();
      crowd.add(0, new Matrix4(), "walk", 0.5, true);
      crowd.commit(new Float32Array([full ? 246 : 28]));
      const shield = crowd.container.getObjectByName("Shield");
      if (!(shield instanceof InstancedMesh)) throw new Error("Missing decoy shield");
      expect(shield.geometry.getAttribute("position").getX(0) - x).toBeCloseTo(
        1.035,
        5,
      );
      expect(shield.geometry.getAttribute("skinIndex").getX(0)).toBe(1);
      expect(f.weapon.position.x).toBe(-1);
    }
  });
}

it("binds a garment offset as a direction and preserves each double's knee bend", () => {
  const f = fixture();
  f.skin.name = "Body";
  const delta = new Float32BufferAttribute([1, 0, 0, 0, 0, 0, 0, 0, 0], 3);
  delta.name = "Stride";
  f.geometry.morphAttributes.position = [delta];
  f.geometry.morphTargetsRelative = true;
  f.skin.updateMorphTargets();
  f.skin.bindMatrix.makeScale(2, 1, 1).setPosition(3, 0, 0);
  const crowd = createCharacterCrowd(f, [f.clip], 6, {
    liveBounds: new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
  });
  cleanups.push(crowd.dispose);
  const mesh = crowd.container.getObjectByName("Body");
  if (!(mesh instanceof InstancedMesh) || !f.skin.morphTargetInfluences)
    throw new Error("Missing stride controls");
  const offset = mesh.geometry.morphAttributes.position?.[0];
  expect(offset?.getX(0)).toBeCloseTo(2);
  expect(delta.getX(0)).toBe(1);
  crowd.begin();
  for (const weight of [0.27, 0.86]) {
    f.skin.morphTargetInfluences[0] = weight;
    crowd.add(new Matrix4(), "walk", weight);
  }
  crowd.commit(28);
  const values = mesh.morphTexture?.image.data;
  expect(mesh.morphTexture?.image.height).toBe(6);
  expect(values?.[0]).toBe(1);
  expect(values?.[1]).toBeCloseTo(0.27);
  expect(values?.[2]).toBe(1);
  expect(values?.[3]).toBeCloseTo(0.86);
});

for (const robe of [false, true])
  it(`bakes a fitted cloak${robe ? " with a moving robe" : ""} for colour and shadow`, () => {
    const f = fixture();
    f.skin.name = "Body";
    const delta = new Float32BufferAttribute(
      [robe ? 0.125 : 0, 0, 0, 1, 0, 0, 0, 0, 0],
      3,
    );
    delta.name = "Stride";
    f.geometry.morphAttributes.position = [delta];
    f.geometry.morphTargetsRelative = true;
    f.skin.updateMorphTargets();
    const cloth = f.geometry.getAttribute("position");
    const neutral = f.geometry.clone();
    cleanups.push(() => neutral.dispose());
    const crowd = createCharacterCrowd(f, [f.clip], 3, {
      fitted: {
        sockets: [],
        drape: {
          mesh: f.skin,
          neutral,
          start: 1,
          count: 2,
          hem: robe ? { start: 0, count: 1 } : undefined,
        },
        pose: (_clip, t) => {
          cloth.setY(1, t);
          f.skin.morphTargetInfluences![0] = t;
        },
      },
    });
    cleanups.push(crowd.dispose);
    crowd.begin();
    for (const t of [0.25, 0.75]) crowd.add(new Matrix4(), "walk", t);
    crowd.commit();
    const mesh = crowd.container.getObjectByName("Body");
    if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material))
      throw new Error("Missing crowd body");
    expect(cloth.getY(1)).toBe(0);
    expect(mesh.morphTexture).toBeNull();
    const columns = mesh.geometry.getAttribute("crowdDrape");
    expect(columns.getX(0)).toBe(robe ? -columns.getX(1) : 0);
    if (robe) expect(columns.getY(0)).toBeCloseTo(0.125);
    const frame = mesh.geometry.getAttribute("crowdPose");
    for (const pass of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (!pass) throw new Error("Missing cloth pass");
      const shader = {
        uniforms: {} as Record<string, { value: DataTexture }>,
        vertexShader:
          "#include <skinning_pars_vertex>\n#include <begin_vertex>\n#include <skinbase_vertex>\n#include <skinning_vertex>\n#include <project_vertex>",
        fragmentShader: "",
      };
      pass.onBeforeCompile(
        shader as Parameters<typeof pass.onBeforeCompile>[0],
        {} as Parameters<typeof pass.onBeforeCompile>[1],
      );
      expect(shader.vertexShader).toContain("attribute vec4 crowdDrape");
      expect(shader.vertexShader).toContain("if (crowdDrape.x > 0.0)");
      if (robe)
        expect(shader.vertexShader).toContain("transformed += stride * crowdDrape.yzw");
      const { data, width } = shader.uniforms.crowdBones!.value.image;
      if (!data) throw new Error("Missing pose table");
      for (const [slot, time] of [0.25, 0.75].entries()) {
        const i = 4 * (width * frame.getX(slot) + columns.getX(1));
        expect(data[i]).toBeCloseTo(1 + time);
        if (robe) expect(data[i + 3]).toBeCloseTo(time);
        expect(data[i + 1]).toBeCloseTo(time);
      }
    }
  });
