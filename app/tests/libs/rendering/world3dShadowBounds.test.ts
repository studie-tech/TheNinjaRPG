import { expect, it, vi } from "bun:test";
import {
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Euler,
  Group,
  InstancedMesh,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
  Vector4,
} from "three";
import { configureCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import { createCharacterSilhouette } from "@/libs/rendering/world3d/characterSilhouette";
import { configureCharacterSkinning } from "@/libs/rendering/world3d/characterSkinning";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";

import { deferred } from "../../setup/deferred";

it("fits the same shadow volume as all eight corners through reflected and sheared transforms", () => {
  const shape = new BoxGeometry(1, 2, 3).translate(1, -3, 5);
  const mesh = new Mesh(shape, new MeshBasicMaterial());
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  const measure = createWorldShadowBounds();
  shape.computeBoundingBox();
  for (const sign of [-1, 1]) {
    mesh.matrix
      .makeShear(-1.5, 0.1, 2, -0.75, 0.45, 0.09)
      .scale(new Vector3(sign, 1.5, -0.3))
      .setPosition(14, -4, 8);
    for (const w of [1, 1 - Number.EPSILON, 2, -1]) {
      mesh.matrix.elements[15] = w;
      mesh.updateMatrixWorld(true);
      expect(measure(mesh)).toEqual(
        shape.boundingBox!.clone().applyMatrix4(mesh.matrixWorld),
      );
    }
  }
  shape.dispose();
  mesh.material.dispose();
});

it("frames upright effects without their culling sphere while retaining shader motion under socket transforms", () => {
  const geometry = new BoxGeometry(0.6, 1.2, 0.06).translate(0, 0.6, 0),
    material = new MeshBasicMaterial(),
    flame = new Mesh(geometry, material),
    root = new Group();
  material.userData.characterFlame = { origin: [0, 0, 0], height: 1.2 };
  flame.position.set(0.4, 0.035, -0.3);
  root.add(flame);
  const release = configureCharacterFlames(root),
    measure = createWorldShadowBounds(true);
  try {
    root.updateMatrixWorld(true);
    const bounds = measure(root).clone();
    expect(bounds.min.y).toBeCloseTo(0.035);
    expect(bounds.max.y).toBeLessThan(1.3);
    expect(flame.geometry.boundingBox!.min.y).toBeLessThan(-1);
    expect(createWorldShadowBounds()(root).isEmpty()).toBe(true);
    const shapes = flame.geometry.getAttribute("characterFlameShape"),
      origins = flame.geometry.getAttribute("characterFlameOrigin"),
      point = new Vector3(),
      origin = new Vector3(),
      shape = new Vector3();
    for (let pose = 0; pose < 8; pose++) {
      root.rotation.set(pose * 0.2, pose * 0.4, pose * 0.1);
      root.scale.set(0.8, 1.6, -0.6);
      root.position.set(pose, -pose * 0.2, -pose);
      if (pose >= 4) {
        flame.matrixAutoUpdate = false;
        flame.matrix
          .makeShear(0.3, -0.2, 0.4, 0.1, -0.3, 0.2)
          .setPosition(flame.position);
      }
      root.updateMatrixWorld(true);
      const posed = measure(root).clone().expandByScalar(1e-8);
      for (let i = 0; i < shapes.count; i++) {
        shape.fromBufferAttribute(shapes, i);
        origin.fromBufferAttribute(origins, i);
        point.copy(origin).add(shape).applyMatrix4(flame.matrixWorld);
        origin.applyMatrix4(flame.matrixWorld);
        const scale = point.distanceTo(origin) / shape.length(),
          height = Math.max(0, Math.min(1, shape.y / 1.2));
        shape.x += Math.sin(pose * 5 + height * 4) * 0.07 * 1.2 * height;
        shape.z += Math.cos(pose * 7 + height * 3) * 0.05 * 1.2 * height;
        shape.y *= 1 + 0.04 * Math.sin(pose * 9 + height * 5);
        expect(
          posed.containsPoint(point.copy(origin).addScaledVector(shape, scale)),
        ).toBe(true);
      }
    }
  } finally {
    release();
    geometry.dispose();
    material.dispose();
  }
});

it.each([4, 8])(
  "retains animated %s-weight vertices and updates culling bounds across poses",
  (count) => {
    const root = new Group();
    root.position.set(13, 3, -9);
    root.rotation.y = 0.6;
    const bones = Array.from({ length: count }, (_, i) => {
      const bone = new Bone();
      bone.position.set(i * 0.2, i * 0.1, 0);
      root.add(bone);
      return bone;
    });
    const geometry = new BufferGeometry();
    const positions = new Float32Array([-1, 0, 0, 1, 2, 0.5, 0, 1, -0.5]);
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    for (const [suffix, offset] of count === 8
      ? ([
          ["", 0],
          ["1", 4],
        ] as const)
      : ([["", 0]] as const)) {
      geometry.setAttribute(
        `skinIndex${suffix}`,
        new BufferAttribute(
          new Uint8Array(Array.from({ length: 12 }, (_, i) => (i % 4) + offset)),
          4,
        ),
      );
      geometry.setAttribute(
        `skinWeight${suffix}`,
        new BufferAttribute(new Float32Array(12).fill(1 / count), 4),
      );
    }
    const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
    mesh.position.set(0.7, 0.2, -0.5);
    mesh.castShadow = true;
    root.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    const dispose = configureCharacterSkinning(root);
    const bound = createWorldShadowBounds();
    const source = positions.slice();
    const bind = mesh.bindMatrix.clone();
    for (let pose = 0; pose < 12; pose++) {
      bones.forEach((bone, i) => {
        bone.rotation.set(pose * 0.13, i * pose * 0.05, pose * -0.11);
        bone.position.y = i * 0.1 + Math.sin(pose + i) * 2;
      });
      root.position.x += 0.1;
      root.updateMatrixWorld(true);
      const bounds = bound(root);
      for (let vertex = 0; vertex < positions.length / 3; vertex++) {
        const local = mesh.getVertexPosition(vertex, new Vector3());
        expect(
          mesh.boundingBox?.clone().expandByScalar(1e-10).containsPoint(local),
        ).toBe(true);
        expect(local.distanceTo(mesh.boundingSphere!.center)).toBeLessThanOrEqual(
          mesh.boundingSphere!.radius + 1e-10,
        );
        expect(
          bounds
            .clone()
            .expandByScalar(1e-10)
            .containsPoint(local.applyMatrix4(mesh.matrixWorld)),
        ).toBe(true);
      }
    }
    expect(Array.from(positions)).toEqual(Array.from(source));
    expect(mesh.bindMatrix.equals(bind)).toBe(true);
    dispose();
  },
);

it("keeps exact per-mesh culling bounds through reflected, sheared and collapsed bone poses", () => {
  const root = new Group(),
    bone = new Bone(),
    geometry = new BoxGeometry(2, 3, 1).translate(0.7, 0.4, -1),
    material = new MeshStandardMaterial(),
    count = geometry.getAttribute("position").count;
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint8Array(count * 4), 4));
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(
      Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new SkinnedMesh(geometry, material);
  mesh.castShadow = true;
  root.add(bone, mesh);
  root.updateMatrixWorld(true);
  const skeleton = new Skeleton([bone]);
  mesh.bind(skeleton);
  geometry.computeBoundingBox();
  const source = geometry.boundingBox!.clone(),
    bound = createWorldShadowBounds(),
    origin = new Vector3();
  bone.matrixAutoUpdate = false;
  const poses = [
    new Matrix4().makeRotationFromEuler(new Euler(0.37, -0.61, 0.23)),
    new Matrix4().makeScale(-1.3, 0.7, 2.1).setPosition(3, -2, 5),
    new Matrix4()
      .makeShear(0.3, -0.4, 0.2, 0.1, -0.2, 0.5)
      .scale(new Vector3(-0.7, 1.8, 0.6))
      .setPosition(-3, 4, -2),
    new Matrix4().makeScale(0, 2, -1).setPosition(2, -1, 3),
    new Matrix4(),
  ];
  try {
    for (const pose of poses) {
      bone.matrix.copy(pose);
      root.updateMatrixWorld(true);
      const expected = source.clone().applyMatrix4(pose).expandByPoint(origin),
        measured = bound(root).clone();
      expect(mesh.boundingBox?.equals(expected)).toBe(true);
      expect(measured.equals(expected)).toBe(true);
      const positions = geometry.getAttribute("position");
      for (let vertex = 0; vertex < positions.count; vertex++) {
        const point = mesh.getVertexPosition(vertex, new Vector3());
        expect(expected.containsPoint(point)).toBe(true);
        expect(point.distanceTo(mesh.boundingSphere!.center)).toBeLessThanOrEqual(
          mesh.boundingSphere!.radius + 1e-10,
        );
      }
    }
    // With shadows off, a new pose still needs updated culling bounds.
    const scenery = new Mesh(geometry, material);
    scenery.position.x = 100;
    scenery.castShadow = true;
    root.add(scenery);
    mesh.castShadow = false;
    bone.matrix.makeTranslation(8, 0, 0);
    root.updateMatrixWorld(true);
    const skins = bound(root, true);
    expect(skins.max.x).toBeCloseTo(source.max.x + 8);
    expect(
      mesh.boundingSphere?.containsPoint(mesh.getVertexPosition(0, new Vector3())),
    ).toBe(true);
    expect(geometry.boundingBox?.equals(source)).toBe(true);
  } finally {
    skeleton.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it.each([31, 32])(
  "keeps quantized eight-weight shader vertices and picking inside the shadow volume (%s/255)",
  (weight) => {
    const root = new Group(),
      geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([1, 2, -3]), 3),
    );
    const bones = Array.from({ length: 8 }, () => new Bone());
    root.add(...bones);
    for (const [suffix, offset] of [
      ["", 0],
      ["1", 4],
    ] as const) {
      geometry.setAttribute(
        `skinIndex${suffix}`,
        new BufferAttribute(new Uint8Array([0, 1, 2, 3].map((i) => i + offset)), 4),
      );
      geometry.setAttribute(
        `skinWeight${suffix}`,
        new BufferAttribute(new Uint8Array(4).fill(weight), 4, true),
      );
    }
    const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial());
    mesh.position.set(5, 7, -4);
    mesh.castShadow = true;
    root.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new Skeleton(bones));
    root.updateMatrixWorld(true);
    const dispose = configureCharacterSkinning(root);
    const bounds = createWorldShadowBounds()(root);
    const vertex = new Vector4(1, 2, -3, 1).applyMatrix4(mesh.bindMatrix),
      posed = new Vector4(0, 0, 0, 0);
    bones.forEach((bone, i) =>
      posed.addScaledVector(
        vertex
          .clone()
          .applyMatrix4(
            new Matrix4().multiplyMatrices(
              bone.matrixWorld,
              mesh.skeleton.boneInverses[i]!,
            ),
          ),
        weight / 255,
      ),
    );
    posed.applyMatrix4(mesh.bindMatrixInverse);
    // The vertex shader takes xyz, then applies the object's world transform with w=1.
    expect(
      bounds.containsPoint(
        new Vector3(posed.x, posed.y, posed.z).applyMatrix4(mesh.matrixWorld),
      ),
    ).toBe(true);
    expect(
      bounds
        .clone()
        .expandByScalar(1e-10)
        .containsPoint(
          mesh.getVertexPosition(0, new Vector3()).applyMatrix4(mesh.matrixWorld),
        ),
    ).toBe(true);
    dispose();
  },
);

it("includes moved rigid attachments and instanced scenery while excluding hidden participants", () => {
  const root = new Group(),
    bone = new Bone(),
    geometry = new BoxGeometry(1, 2, 3),
    material = new MeshStandardMaterial();
  const weapon = new Mesh(geometry, material);
  weapon.castShadow = true;
  bone.add(weapon);
  root.add(bone);
  const instances = new InstancedMesh(geometry, material, 2);
  instances.receiveShadow = true;
  instances.setMatrixAt(0, new Matrix4().makeTranslation(20, 1, 0));
  instances.setMatrixAt(1, new Matrix4().makeTranslation(-20, 1, 0));
  root.add(instances);
  const bound = createWorldShadowBounds();
  root.updateMatrixWorld(true);
  expect(bound(root).containsPoint(new Vector3(20.5, 2, 1.5))).toBe(true);
  instances.visible = false;
  bone.position.set(8, 4, 2);
  root.updateMatrixWorld(true);
  expect(bound(root).min.toArray()).toEqual([7.5, 3, 0.5]);
  expect(bound(root).max.toArray()).toEqual([8.5, 5, 3.5]);
  bone.visible = false;
  expect(bound(root).isEmpty()).toBe(true);
});

it("refreshes morph-driven geometry without changing shared source positions", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 1]), 3),
  );
  geometry.morphAttributes.position = [
    new BufferAttribute(new Float32Array([0, 0, 0, 0, 4, 0]), 3),
  ];
  geometry.morphTargetsRelative = true;
  const mesh = new Mesh(geometry, new MeshStandardMaterial());
  mesh.castShadow = true;
  mesh.updateMatrixWorld(true);
  const bound = createWorldShadowBounds();
  mesh.morphTargetInfluences![0] = 0;
  expect(bound(mesh).max.y).toBe(1);
  mesh.morphTargetInfluences![0] = 1;
  expect(bound(mesh).max.y).toBe(5);
  expect(geometry.getAttribute("position").getY(1)).toBe(1);
});

it("bounds both stride endpoints through bends and detail swaps without posing every vertex", () => {
  const panel = (length: number) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([0.3, 0.1, 0]), 3),
    );
    geometry.setAttribute(
      "skinIndex",
      new BufferAttribute(new Uint8Array([0, 1, 0, 0]), 4),
    );
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(new Float32Array([0.6, 0.4, 0, 0]), 4),
    );
    const stride = new BufferAttribute(new Float32Array([length, -0.5, 0.3]), 3);
    stride.name = "Stride";
    geometry.morphAttributes.position = [stride];
    geometry.morphTargetsRelative = true;
    return geometry;
  };
  const root = new Group(),
    pelvis = new Bone(),
    leg = new Bone(),
    mesh = new SkinnedMesh(panel(1), new MeshStandardMaterial()),
    measure = createWorldShadowBounds(true);
  root.add(pelvis, leg, mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton([pelvis, leg]));
  const sample = vi.spyOn(mesh, "getVertexPosition");
  for (const geometry of [mesh.geometry, panel(4)]) {
    mesh.geometry = geometry;
    mesh.updateMorphTargets();
    for (const weight of [0, 0.3, 1, 0.7]) {
      mesh.morphTargetInfluences![0] = weight;
      leg.rotation.x = weight;
      root.rotation.y = weight * 2;
      root.updateMatrixWorld(true);
      sample.mockClear();
      const bounds = measure(root);
      expect(sample).not.toHaveBeenCalled();
      const posed = mesh
        .getVertexPosition(0, new Vector3())
        .applyMatrix4(mesh.matrixWorld);
      expect(bounds.clone().expandByScalar(1e-8).containsPoint(posed)).toBe(true);
    }
    mesh.morphTargetInfluences![0] = 2;
    sample.mockClear();
    measure(root);
    expect(sample).toHaveBeenCalledTimes(1);
    geometry.dispose();
  }
  sample.mockRestore();
  mesh.skeleton.dispose();
  mesh.material.dispose();
});

it("reuses skin data through silhouette cuts but follows the pose with shadows disabled", async () => {
  const source = new SphereGeometry(1, 24, 16);
  const position = source.getAttribute("position");
  const count = position.count;
  source.setAttribute("skinIndex", new BufferAttribute(new Uint8Array(count * 4), 4));
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < weights.length; i += 4) weights[i] = 1;
  source.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  const mesh = new SkinnedMesh(source, new MeshBasicMaterial());
  const bone = new Bone();
  mesh.add(bone);
  mesh.bind(new Skeleton([bone]));
  const ready = deferred<void>(),
    view = createCharacterSilhouette(ready.resolve);
  const measure = createWorldShadowBounds();
  const read = vi.spyOn(position, "getX");
  try {
    mesh.updateMatrixWorld(true);
    const rest = measure(mesh, true).clone();
    expect(rest.max.y).toBe(1);
    read.mockClear();
    view.update(mesh, 28);
    await ready.promise;
    expect(mesh.geometry.index!.count).toBeLessThan(source.index!.count);
    bone.position.y = 3;
    mesh.updateMatrixWorld(true);
    expect(measure(mesh, true).max.y).toBe(4);
    expect(mesh.boundingSphere?.center.y).toBe(2);
    view.restore();
    bone.position.y = 0;
    mesh.updateMatrixWorld(true);
    expect(measure(mesh, true).max.y).toBe(1);
    expect(read).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
    view.restore();
    source.dispose();
    mesh.material.dispose();
    mesh.skeleton.dispose();
  }
});

it("decodes interleaved joints and normalized weights when fitting skin bounds", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([1, 1, 1]), 3),
  );
  const skin = new InterleavedBuffer(new Uint8Array([0, 2, 0, 0, 102, 153, 0, 0]), 8);
  geometry.setAttribute("skinIndex", new InterleavedBufferAttribute(skin, 4, 0));
  geometry.setAttribute("skinWeight", new InterleavedBufferAttribute(skin, 4, 4, true));
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
  const left = new Bone(),
    right = new Bone();
  const unused = new Bone();
  mesh.add(left, unused, right);
  mesh.bind(new Skeleton([left, unused, right]));
  unused.position.x = 100;
  right.position.x = 4;
  mesh.updateMatrixWorld(true);
  try {
    const bounds = createWorldShadowBounds()(mesh, true);
    expect(bounds.max.toArray()).toEqual([5, 1, 1]);
    expect(bounds.containsPoint(mesh.getVertexPosition(0, new Vector3()))).toBe(true);
  } finally {
    geometry.dispose();
    mesh.material.dispose();
    mesh.skeleton.dispose();
  }
});
