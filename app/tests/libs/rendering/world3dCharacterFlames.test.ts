import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  ShaderLib,
} from "three";
import {
  configureCharacterFlames,
  sampleCharacterFlames,
} from "@/libs/rendering/world3d/characterFlames";

afterEach(() => vi.restoreAllMocks());

it("owns only tagged flame geometry/materials and samples explicit playback time", () => {
  const root = new Group(),
    source = new MeshBasicMaterial({ vertexColors: true }),
    geometry = new BoxGeometry(0.1, 0.6, 0.1),
    flame = new Mesh(geometry, source),
    shaft = new Mesh(geometry, new MeshStandardMaterial());
  source.userData.characterFlame = { origin: [0, -0.3, 0], height: 0.6 };
  flame.castShadow = flame.receiveShadow = shaft.castShadow = true;
  root.add(flame, shaft);
  const sourceDisposed = vi.spyOn(source, "dispose"),
    geometryDisposed = vi.spyOn(geometry, "dispose"),
    release = configureCharacterFlames(root),
    material = flame.material,
    derivedDisposed = vi.spyOn(material, "dispose"),
    ownedDisposed = vi.spyOn(flame.geometry, "dispose");
  expect(material).not.toBe(source);
  expect(flame.castShadow).toBe(false);
  expect(flame.receiveShadow).toBe(false);
  expect(shaft.castShadow).toBe(true);
  expect(shaft.geometry).toBe(geometry);
  expect(flame.geometry.getAttribute("characterFlameOrigin").getY(0)).toBeCloseTo(-0.3);
  expect(geometry.hasAttribute("characterFlameOrigin")).toBe(false);
  expect(flame.geometry.boundingSphere!.radius).toBeGreaterThan(0.6);
  const shader = { ...ShaderLib.basic, uniforms: {} };
  material.onBeforeCompile(shader as never, {} as never);
  const clock = (shader.uniforms as Record<string, { value: number }>)
    .characterFlameSeconds!;
  sampleCharacterFlames(root, 2);
  expect(clock.value).toBe(2);
  sampleCharacterFlames(root, 0.25);
  expect(clock.value).toBe(0.25);
  sampleCharacterFlames(root, Number.NaN);
  expect(clock.value).toBe(0);
  release();
  release();
  expect(flame.geometry).toBe(geometry);
  expect(flame.material).toBe(source);
  expect(flame.castShadow).toBe(true);
  expect(derivedDisposed).toHaveBeenCalledTimes(1);
  expect(ownedDisposed).toHaveBeenCalledTimes(1);
  expect(sourceDisposed).not.toHaveBeenCalled();
  expect(geometryDisposed).not.toHaveBeenCalled();
});

it("keeps defeat fading opt-in and restores its actor-owned clock on backwards seeks", () => {
  const root = new Group(),
    geometry = new BoxGeometry(0.1, 0.6, 0.1),
    persistent = new MeshBasicMaterial(),
    fading = new MeshBasicMaterial();
  persistent.userData.characterFlame = { origin: [0, 0, 0], height: 0.6 };
  fading.userData.characterFlame = {
    ...persistent.userData.characterFlame,
    fadeOnDefeat: true,
  };
  const ordinary = new Mesh(geometry, persistent),
    aura = new Mesh(geometry, fading);
  root.add(ordinary, aura);
  const release = configureCharacterFlames(root);
  try {
    expect(aura.material.customProgramCacheKey()).not.toBe(
      ordinary.material.customProgramCacheKey(),
    );
    const shader = { ...ShaderLib.basic, uniforms: {} };
    aura.material.onBeforeCompile(shader as never, {} as never);
    expect(shader.vertexShader).toContain("#define CHARACTER_FLAME_DEFEAT\n");
    const ordinaryShader = { ...ShaderLib.basic, uniforms: {} };
    ordinary.material.onBeforeCompile(ordinaryShader as never, {} as never);
    expect(ordinaryShader.vertexShader).not.toContain(
      "#define CHARACTER_FLAME_DEFEAT\n",
    );
    const uniforms = shader.uniforms as Record<string, { value: number }>;
    sampleCharacterFlames(root, 2, 0.8);
    expect(uniforms.characterFlameDefeat!.value).toBe(0.8);
    sampleCharacterFlames(root, 1, 9);
    expect(uniforms.characterFlameDefeat!.value).toBe(1);
    sampleCharacterFlames(root, 0.1);
    expect(uniforms.characterFlameDefeat!.value).toBe(0);
    sampleCharacterFlames(root, Number.NaN, Number.NaN);
    expect(uniforms.characterFlameDefeat!.value).toBe(0);
    expect(uniforms.characterFlameSeconds!.value).toBe(0);
  } finally {
    release();
    geometry.dispose();
    persistent.dispose();
    fading.dispose();
  }
});

it("rejects malformed or lit effects before changing the mesh", () => {
  const root = new Group(),
    source = new MeshStandardMaterial(),
    mesh = new Mesh(new BoxGeometry(), source);
  root.add(mesh);
  source.userData.characterFlame = { origin: [0, 0, 0], height: 0.6 };
  expect(() => configureCharacterFlames(root)).toThrow("rigid unlit");
  source.userData.characterFlame.height = Infinity;
  expect(() => configureCharacterFlames(root)).toThrow();
  expect(mesh.material).toBe(source);
});

it("keeps independent emitter origins, heights and phases in one mesh and material", () => {
  const root = new Group(),
    source = new MeshBasicMaterial(),
    geometry = new BoxGeometry(0.1, 0.6, 0.1),
    mesh = new Mesh(geometry, source),
    count = geometry.getAttribute("position").count,
    origins = new Float32BufferAttribute(new Float32Array(count * 3), 3),
    heights = new Float32BufferAttribute(new Float32Array(count), 1);
  for (let i = 0; i < count; i++) {
    origins.setXYZ(i, i < count / 2 ? -0.5 : 0.5, 0, 0);
    heights.setX(i, i < count / 2 ? 0.2 : 0.4);
  }
  geometry.setAttribute("_flame_origin", origins);
  geometry.setAttribute("_flame_height", heights);
  source.userData.characterFlame = { origin: [0, 0, 0], height: 0.6 };
  root.add(mesh);
  const release = configureCharacterFlames(root);
  expect(root.children).toEqual([mesh]);
  expect(Array.isArray(mesh.material)).toBe(false);
  expect(mesh.geometry.getAttribute("characterFlameOrigin").getX(0)).toBe(-0.5);
  expect(mesh.geometry.getAttribute("characterFlameOrigin").getX(count - 1)).toBe(0.5);
  expect(mesh.geometry.getAttribute("characterFlameExtent").getX(0)).toBeCloseTo(0.2);
  expect(
    mesh.geometry.getAttribute("characterFlameExtent").getX(count - 1),
  ).toBeCloseTo(0.4);
  expect(mesh.geometry.getAttribute("characterFlamePhase").getX(0)).not.toBe(
    mesh.geometry.getAttribute("characterFlamePhase").getX(count - 1),
  );
  expect(mesh.geometry.boundingBox!.min.x).toBeLessThan(-0.5);
  expect(mesh.geometry.boundingBox!.max.x).toBeGreaterThan(0.5);
  release();
  expect(mesh.geometry).toBe(geometry);
  expect(mesh.material).toBe(source);
  geometry.dispose();
  source.dispose();
});

it.each(["missing-height", "bad-size", "bad-count", "nonfinite-origin", "zero-height"])(
  "rejects %s emitter data without taking ownership of the source",
  (fault) => {
    const root = new Group(),
      source = new MeshBasicMaterial(),
      geometry = new BoxGeometry(),
      mesh = new Mesh(geometry, source),
      count = geometry.getAttribute("position").count,
      origins = new Float32BufferAttribute(new Float32Array(count * 3), 3),
      heights = new Float32BufferAttribute(new Float32Array(count).fill(0.3), 1);
    geometry.setAttribute("_flame_origin", origins);
    if (fault !== "missing-height") geometry.setAttribute("_flame_height", heights);
    if (fault === "bad-size")
      geometry.setAttribute(
        "_flame_origin",
        new Float32BufferAttribute(new Float32Array(count), 1),
      );
    if (fault === "bad-count")
      geometry.setAttribute(
        "_flame_origin",
        new Float32BufferAttribute(new Float32Array((count - 1) * 3), 3),
      );
    if (fault === "nonfinite-origin") origins.setX(count - 1, Number.NaN);
    if (fault === "zero-height") heights.setX(count - 1, 0);
    source.userData.characterFlame = { origin: [0, 0, 0], height: 0.6 };
    root.add(mesh);
    const cloned = vi.spyOn(geometry, "clone");
    expect(() => configureCharacterFlames(root)).toThrow();
    expect(cloned).not.toHaveBeenCalled();
    expect(mesh.geometry).toBe(geometry);
    expect(mesh.material).toBe(source);
    geometry.dispose();
    source.dispose();
  },
);
