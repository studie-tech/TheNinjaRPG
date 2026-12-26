import { expect, it, vi } from "bun:test";
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  Texture,
  Vector3,
  type Vector4,
  type WebGLRenderer,
} from "three";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquirePlant } from "@/libs/rendering/world3d/plantGeometry";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import { createWorldWind3d } from "@/libs/rendering/world3d/wind";

const compile = (material: Material) => {
  const shader = {
    vertexShader:
      "void main() {\n#include <beginnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>\n#include <worldpos_vertex>\n}",
    fragmentShader: "#include <lights_fragment_end>",
    uniforms: {} as Record<string, { value: unknown }>,
  };
  material.onBeforeCompile(
    shader as Parameters<Material["onBeforeCompile"]>[0],
    {} as WebGLRenderer,
  );
  return shader;
};

const fixture = (compact = false) => {
  const template = new Group();
  template.position.set(13, 4, -7);
  template.rotation.y = 0.6;
  const geometry = new BoxGeometry(2, 4, 2),
    texture = new Texture();
  const material = new MeshStandardMaterial({ map: texture });
  const sourceRender = vi.fn();
  material.onBeforeRender = sourceRender;
  const trunk = new Mesh(geometry, material);
  // A nonuniform decode transform plus part rotation must not change the model's ground pivot.
  trunk.position.set(1, 3, -1);
  trunk.rotation.z = 0.3;
  trunk.scale.set(0.7, 1.8, 0.9);
  template.add(trunk);
  const matrices = [
    new Matrix4().makeTranslation(3, 5, -4),
    new Matrix4().makeScale(2, 2, 2).setPosition(40, 9, 6),
  ];
  const batch = instanceWorldModel(template, matrices, 16, 0.018, compact);
  const meshes = batch.container.children.filter(
    (c): c is InstancedMesh => c instanceof InstancedMesh,
  );
  const scene = new Scene(),
    owner = new AbortController(),
    invalidate = vi.fn();
  const wind = createWorldWind3d({ scene, signal: owner.signal, invalidate });
  scene.add(batch.container);
  const camera = new OrthographicCamera();
  const beforeShadow = (mesh: InstancedMesh) =>
    mesh.onBeforeShadow(
      {} as WebGLRenderer,
      scene,
      camera,
      camera,
      geometry,
      mesh.customDepthMaterial!,
      new Group(),
    );
  const beforeColour = (mesh: InstancedMesh) =>
    mesh.onBeforeRender(
      {} as WebGLRenderer,
      scene,
      camera,
      geometry,
      material,
      new Group(),
    );
  const update = (now: number, enabled = true, reducedMotion = false, storm = 0) =>
    wind.update({ now, delta: 0.016, reducedMotion }, enabled, storm);
  const dispose = () => {
    batch.dispose();
    owner.abort();
    geometry.dispose();
    material.dispose();
    texture.dispose();
  };
  return {
    sourceRender,
    camera,
    template,
    geometry,
    texture,
    material,
    trunk,
    batch,
    meshes,
    scene,
    owner,
    wind,
    invalidate,
    beforeShadow,
    beforeColour,
    update,
    dispose,
  };
};

it("keeps compact colour and shadow pools on the same wind clock and releases their visible owners", () => {
  const f = fixture(true);
  try {
    const visible = f.meshes.filter((mesh) => mesh.visible);
    const colour = visible.find((mesh) => mesh.receiveShadow)!;
    const shadow = visible.find((mesh) => mesh.castShadow)!;
    const colourShader = compile(colour.material as Material);
    const depthShader = compile(shadow.customDepthMaterial!);
    f.update(2000);
    f.beforeShadow(shadow);
    f.beforeColour(colour);
    expect(f.wind.isMoving()).toBe(true);
    expect((colourShader.uniforms.worldWind!.value as Vector4).toArray()).toEqual(
      (depthShader.uniforms.worldWind!.value as Vector4).toArray(),
    );
    expect(colourShader.vertexShader).toContain("instanceMatrix");
    const bounds = createWorldShadowBounds()(f.scene);
    for (const cell of f.meshes.filter((mesh) => !mesh.visible))
      expect(bounds.containsBox(cell.boundingBox!)).toBe(true);
    const cull = (x: number) => {
      f.camera.position.set(x, 8, 10);
      f.camera.updateMatrixWorld(true);
      f.batch.updateCulling(f.camera, f.camera);
    };
    cull(100);
    expect([colour.count, shadow.count]).toEqual([0, 0]);
    f.update(3000);
    expect(f.wind.isMoving()).toBe(false);
    cull(4);
    expect([colour.count, shadow.count]).toEqual([1, 1]);
    expect(f.wind.isMoving()).toBe(true);
    f.batch.dispose();
    expect(f.wind.isMoving()).toBe(false);
  } finally {
    f.dispose();
  }
});

it("updates the shadow pass on the same clock before colour and stops for preferences, reduced motion and cancellation", async () => {
  const f = fixture(),
    mesh = f.meshes[0]!;
  const colour = compile(mesh.material as Material),
    depth = compile(mesh.customDepthMaterial!),
    distance = compile(mesh.customDistanceMaterial!);
  f.update(2000);
  expect(f.wind.isMoving()).toBe(false);
  f.beforeShadow(mesh);
  expect(f.wind.isMoving()).toBe(true);
  await Promise.resolve();
  expect(f.invalidate).toHaveBeenCalledTimes(1);
  const value = (shader: ReturnType<typeof compile>) =>
    (shader.uniforms.worldWind!.value as Vector4).toArray();
  expect(value(depth)).toEqual([2, 0.3, -0.97, 0.24]);
  f.beforeColour(mesh);
  expect(value(colour)).toEqual(value(depth));
  expect(value(distance)).toEqual(value(depth));
  f.update(129000, true, false, 1);
  f.beforeShadow(mesh);
  expect(value(depth)).toEqual([1, 1, -0.97, 0.24]);
  for (const [enabled, reduced] of [
    [false, false],
    [true, true],
  ]) {
    f.update(3000, enabled, reduced);
    f.beforeShadow(mesh);
    expect(value(depth)[1]).toBe(0);
    expect(f.wind.isMoving()).toBe(false);
  }
  f.update(4000);
  f.beforeShadow(mesh);
  expect(f.invalidate).toHaveBeenCalledTimes(1);
  f.batch.container.visible = false;
  expect(f.wind.isMoving()).toBe(false);
  f.batch.container.visible = true;
  expect(f.wind.isMoving()).toBe(true);
  f.owner.abort();
  f.beforeShadow(mesh);
  expect(value(depth)).toEqual([0, 0, 0, 0]);
  expect(f.wind.isMoving()).toBe(false);
  f.dispose();
});

it("keeps common physical base/top planes through decoded, rotated and differently scaled instances", () => {
  const f = fixture(),
    modelBounds = new Box3();
  f.geometry.computeBoundingBox();
  modelBounds.copy(f.geometry.boundingBox!).applyMatrix4(f.trunk.matrix);
  for (const [i, mesh] of f.meshes.entries()) {
    const shader = compile(mesh.customDepthMaterial!),
      matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    const base = (shader.uniforms.worldWindBase!.value as Vector3)
      .clone()
      .applyMatrix4(matrix);
    const top = (shader.uniforms.worldWindTop!.value as Vector3)
      .clone()
      .applyMatrix4(matrix);
    const scale = i === 0 ? 1 : 2,
      ground = i === 0 ? 5 : 9;
    expect(base.y).toBeCloseTo(ground + modelBounds.min.y * scale, 6);
    expect(top.y).toBeCloseTo(ground + modelBounds.max.y * scale, 6);
    const original = f.geometry.boundingBox!.clone().applyMatrix4(matrix);
    const reach = (top.y - base.y) * 0.018;
    expect(mesh.boundingBox!.min.x).toBeCloseTo(original.min.x - reach, 6);
    expect(mesh.boundingBox!.max.z).toBeCloseTo(original.max.z + reach, 6);
    expect(mesh.boundingBox!.min.y).toBeCloseTo(original.min.y, 6);
    // The shared shadow fitter sees the complete deformation envelope, not just rest geometry.
    mesh.updateMatrixWorld(true);
    expect(createWorldShadowBounds()(mesh).containsBox(mesh.boundingBox!)).toBe(true);
  }
  f.dispose();
});

it("shares cell materials, buffers and maps, and releases only instance-owned materials", () => {
  const f = fixture(),
    [first, second] = f.meshes;
  expect(first!.geometry).toBe(f.geometry);
  expect(second!.geometry).toBe(f.geometry);
  expect(first!.material).toBe(second!.material);
  expect((first!.material as MeshStandardMaterial).map).toBe(f.texture);
  expect(first!.customDepthMaterial).toBe(second!.customDepthMaterial);
  (first!.material as Material).onBeforeRender(
    {} as WebGLRenderer,
    f.scene,
    new OrthographicCamera(),
    f.geometry,
    first!,
    new Group(),
  );
  expect(f.sourceRender).toHaveBeenCalledTimes(1);
  const geometryDisposal = vi.fn(),
    textureDisposal = vi.fn(),
    sourceDisposal = vi.fn(),
    depthDisposal = vi.fn(),
    colourDisposal = vi.fn();
  f.geometry.addEventListener("dispose", geometryDisposal);
  f.texture.addEventListener("dispose", textureDisposal);
  f.material.addEventListener("dispose", sourceDisposal);
  first!.customDepthMaterial!.addEventListener("dispose", depthDisposal);
  (first!.material as Material).addEventListener("dispose", colourDisposal);
  f.update(1000);
  f.beforeShadow(first!);
  expect(f.wind.isMoving()).toBe(true);
  f.batch.dispose();
  f.batch.dispose();
  expect(f.wind.isMoving()).toBe(false);
  expect(depthDisposal).toHaveBeenCalledTimes(1);
  expect(colourDisposal).toHaveBeenCalledTimes(1);
  expect(geometryDisposal).not.toHaveBeenCalled();
  expect(textureDisposal).not.toHaveBeenCalled();
  expect(sourceDisposal).not.toHaveBeenCalled();
  expect(f.trunk.material).toBe(f.material);
  f.dispose();
});

it("rebinds a moved batch without keeping its previous scene animated", () => {
  const f = fixture(),
    mesh = f.meshes[0]!;
  f.update(1000);
  f.beforeShadow(mesh);
  expect(f.wind.isMoving()).toBe(true);
  const scene = new Scene(),
    owner = new AbortController();
  const wind = createWorldWind3d({ scene, signal: owner.signal, invalidate: () => {} });
  scene.add(f.batch.container);
  wind.update({ now: 5000, delta: 0, reducedMotion: false }, true, 0.5);
  f.beforeShadow(mesh);
  expect(f.wind.isMoving()).toBe(false);
  expect(wind.isMoving()).toBe(true);
  expect(
    (compile(mesh.customDepthMaterial!).uniforms.worldWind!.value as Vector4).x,
  ).toBe(5);
  f.dispose();
  owner.abort();
});

it("cancels a queued wake when the newly bound batch is disposed", async () => {
  const f = fixture();
  f.update(1000);
  f.beforeShadow(f.meshes[0]!);
  f.batch.dispose();
  await Promise.resolve();
  expect(f.invalidate).not.toHaveBeenCalled();
  f.dispose();
});

it("leaves rigid scenery without bend programs or enlarged bounds and rejects unsafe bend ratios", () => {
  const root = new Group(),
    geometry = new BoxGeometry(),
    material = new MeshStandardMaterial();
  root.add(new Mesh(geometry, material));
  const rigid = instanceWorldModel(root, [new Matrix4()]);
  const mesh = rigid.container.children[0] as InstancedMesh;
  expect(mesh.customDepthMaterial).toBeUndefined();
  expect(mesh.boundingBox?.getSize(new Vector3()).toArray()).toEqual([1, 1, 1]);
  for (const ratio of [-1, Number.NaN, Number.POSITIVE_INFINITY, 0.5])
    expect(() => instanceWorldModel(root, [new Matrix4()], 16, ratio)).toThrow(
      "Foliage bend",
    );
  rigid.dispose();
  geometry.dispose();
  material.dispose();
});

it("supplies the travel focus for grass without moving an entire plant out of the colour pass", () => {
  const f = fixture();
  try {
    const mesh = f.meshes[0]!;
    const paint = compile(mesh.material as Material);
    f.camera.userData.travelTarget = new Vector3(1, 2, 3);
    f.beforeColour(mesh);
    const target = paint.uniforms.worldViewTarget!.value as Vector4;
    expect(target.toArray()).toEqual([1, 2, 3, 1]);
    expect(paint.vertexShader).not.toContain("gl_Position =");
    delete f.camera.userData.travelTarget;
    f.beforeColour(mesh);
    expect(target.w).toBe(0);
  } finally {
    f.dispose();
  }
});

it("keeps both stems pickable across a camera turn", () => {
  const geometry = new BoxGeometry(1.6, 4, 1.6).translate(0, 2, 0);
  const material = new MeshStandardMaterial();
  const owner = instanceWorldModel(
    new Group().add(new Mesh(geometry, material)),
    [-3, -9].map((z) => new Matrix4().makeTranslation(0, 0, z)),
    8,
    0.018,
    true,
  );
  try {
    owner.container.position.x = 7;
    owner.container.updateMatrixWorld(true);
    const camera = new OrthographicCamera();
    camera.position.set(7, 1.3, 0);
    camera.updateMatrixWorld(true);
    camera.userData.travelTarget = new Vector3(7, 1.3, -6);
    const ray = new Raycaster(camera.position, new Vector3(0, 0, -1));
    const hits = () =>
      ray.intersectObject(owner.container, true).map((hit) => hit.distance);
    const full = hits();
    expect(full[0]).toBeCloseTo(2.2);
    expect(full.at(-1)).toBeCloseTo(8.2);
    ray.camera = camera;
    expect(hits()).toEqual(full);
    camera.userData.travelTarget.x += 8;
    expect(hits()).toEqual(full);
  } finally {
    owner.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it("keeps a pine with overhanging branches pickable behind the player", async () => {
  const pine = acquirePlant("tree.snow.pine-test", 6.4935, true)!;
  const { scene } = await pine.resource;
  const owner = instanceWorldModel(
    scene,
    [
      new Matrix4().makeTranslation(0.6, 0, -0.05),
      new Matrix4().makeTranslation(0, 0, -4),
    ],
    8,
    0.018,
    true,
  );
  try {
    owner.container.updateMatrixWorld(true);
    const camera = new OrthographicCamera();
    camera.position.set(0, 2.3, 5);
    camera.updateMatrixWorld(true);
    const target = new Vector3(0, 1.25, 0);
    camera.userData.travelTarget = target;
    const distance = target.distanceTo(camera.position);
    const ray = new Raycaster(
      camera.position,
      target.clone().sub(camera.position).normalize(),
    );
    const hits = () =>
      ray.intersectObject(owner.container, true).map((hit) => hit.distance);
    const full = hits();
    expect(full[0]).toBeLessThan(distance);
    expect(full.at(-1)).toBeGreaterThan(distance);
    ray.camera = camera;
    expect(hits()).toEqual(full);
  } finally {
    owner.dispose();
    pine.release();
  }
});
