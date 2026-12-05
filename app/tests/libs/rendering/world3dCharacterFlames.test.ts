import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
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
