import { afterEach, expect, it, vi } from "bun:test";
import type { ShaderMaterial } from "three";
import {
  type InstancedMesh,
  Matrix4,
  OrthographicCamera,
  Quaternion,
  Texture,
  Vector3,
} from "three";
import { createWorldCombatFeedback } from "@/libs/rendering/world3d/combatFeedback";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const fixture = (meterHeight = 0) => {
  const source = new Texture<HTMLImageElement>(),
    release = vi.fn(),
    waiting = deferred<Texture<HTMLImageElement>>(),
    controller = new AbortController(),
    load = vi
      .spyOn(textures, "acquireModelTexture")
      .mockReturnValue({ resource: waiting.promise, release }),
    onError = vi.fn(),
    feedback = createWorldCombatFeedback({
      meterHeightPixels: () => meterHeight,
      signal: controller.signal,
      invalidate: vi.fn(),
      onError,
    }),
    camera = new OrthographicCamera();
  const mesh = feedback.container.children[0] as InstancedMesh;
  cleanups.push(() => {
    controller.abort();
    source.dispose();
  });
  const hit = (
    amount: number,
    userId = "a",
    severity: "light" | "heavy" | "crushing" = "light",
  ) => feedback.show({ userId, amount, severity, x: 0, y: 2, z: 0, dirX: 1, dirZ: 0 });
  const animate = (clock: number, reduced = false, pixels = 30) =>
    feedback.animate(clock, reduced, pixels, camera);
  return {
    source,
    release,
    waiting,
    controller,
    load,
    onError,
    feedback,
    mesh,
    camera,
    hit,
    animate,
  };
};

it("keeps damage, healing and crushing glyphs in one batch and retires them on the presentation clock", async () => {
  const f = fixture();
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  f.hit(-1200);
  f.hit(35, "b");
  f.hit(-5000, "c", "crushing");
  f.animate(0);
  expect(f.feedback.container.children).toHaveLength(1);
  expect(f.mesh.count).toBe(14);
  expect(f.feedback.active()).toBe(3);
  const rects = f.mesh.geometry.getAttribute("glyphRect");
  expect(rects.getY(0)).toBe(0.75);
  expect(rects.getY(5)).toBe(0);
  expect(rects.getY(8)).toBe(0.25);
  f.animate(900);
  expect(f.mesh.geometry.getAttribute("glyphAlpha").getX(0)).toBeLessThan(1);
  f.animate(1500);
  expect(f.mesh.count).toBe(0);
  expect(f.feedback.active()).toBe(0);
  const idleVersion = f.mesh.instanceMatrix.version;
  f.animate(1600);
  expect(f.mesh.instanceMatrix.version).toBe(idleVersion);
});

it("stacks hits, faces the physical camera and preserves a minimum screen size", async () => {
  const f = fixture();
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  f.camera.rotation.y = Math.PI / 3;
  f.hit(-1);
  f.hit(-2);
  f.animate(400, true, 0.25);
  const first = new Matrix4(),
    second = new Matrix4(),
    position = new Vector3(),
    rotation = new Quaternion(),
    scale = new Vector3();
  f.mesh.getMatrixAt(0, first);
  f.mesh.getMatrixAt(1, second);
  first.decompose(position, rotation, scale);
  expect(rotation.angleTo(f.camera.quaternion)).toBeLessThan(1e-6);
  expect(second.elements[13]).toBeGreaterThan(first.elements[13]!);
  // The actual 48px glyph ink sits within an 80px atlas cell, then settles by at most 12%.
  expect(((scale.y * 48) / 80) * 0.25).toBeGreaterThanOrEqual(14);
  expect(f.feedback.shake).toEqual({ x: 0, y: 0 });
});

it("keeps a crushing hit above the resource bars at close zoom", async () => {
  const meterHeight = 20;
  const f = fixture(meterHeight);
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  f.hit(-26, "a", "crushing");
  const matrix = new Matrix4();
  const point = new Vector3();
  const density = 75;
  f.camera.top = 5;
  f.camera.bottom = -1;
  f.camera.updateProjectionMatrix();
  for (const time of [0, 40, 100, 220]) {
    const reserve = vi.fn();
    f.feedback.animate(
      time,
      false,
      density,
      f.camera,
      { width: 960, height: 415 },
      reserve,
    );
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(f.mesh.count).toBe(3);
    for (let i = 0; i < f.mesh.count; i++) {
      f.mesh.getMatrixAt(i, matrix);
      expect(point.setFromMatrixScale(matrix).y * density).toBeLessThan(72);
      for (const x of [-0.5, 0.5]) {
        point.set(x, -0.5, 0).applyMatrix4(matrix);
        expect((point.y - 2) * density).toBeGreaterThan(meterHeight + 3);
      }
    }
  }
});

it("moves a large number beside the bars when a short field clips the digits", async () => {
  const f = fixture(12);
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  f.camera.top = 3;
  f.camera.bottom = -3;
  f.camera.left = -7;
  f.camera.right = 7;
  f.camera.updateProjectionMatrix();
  f.hit(-26, "a", "crushing");
  f.feedback.animate(0, false, 25, f.camera, { width: 350, height: 150 });
  const matrix = new Matrix4(),
    point = new Vector3();
  expect(f.mesh.count).toBe(3);
  for (let i = 0; i < f.mesh.count; i++) {
    f.mesh.getMatrixAt(i, matrix);
    for (const x of [-0.5, 0.5]) {
      point.set(x, 0.5, 0).applyMatrix4(matrix).project(f.camera);
      expect(point.y).toBeLessThan(1);
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(1);
    }
  }
});

it("caps bursts and huge values without overflowing instance buffers, then clears a seek's numbers and camera kick", async () => {
  const f = fixture();
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  f.hit(NaN);
  f.hit(Infinity);
  f.hit(0);
  expect(f.feedback.active()).toBe(0);
  for (let i = 0; i < 40; i++) f.hit(-Number.MAX_VALUE, `fighter-${i}`, "crushing");
  f.animate(30);
  expect(f.feedback.active()).toBe(12);
  expect(f.mesh.count).toBeGreaterThan(0);
  expect(f.mesh.count).toBeLessThanOrEqual(12 * 24);
  expect(Math.hypot(f.feedback.shake.x, f.feedback.shake.y)).toBeGreaterThan(0);
  f.feedback.reset();
  expect(f.mesh.count).toBe(0);
  expect(f.feedback.active()).toBe(0);
  expect(f.feedback.shake).toEqual({ x: 0, y: 0 });
});

it("keeps a later heal clear of an older damage number and eases its spacing when the damage retires", async () => {
  const f = fixture();
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  f.hit(-1200, "a", "heavy");
  f.animate(700);
  f.hit(250);
  f.animate(900);
  const bounds = (from: number, to: number) => {
    let low = Infinity,
      high = -Infinity;
    const matrix = new Matrix4(),
      point = new Vector3();
    for (let i = from; i < to; i++) {
      f.mesh.getMatrixAt(i, matrix);
      for (const x of [-0.5, 0.5])
        for (const y of [-0.5, 0.5]) {
          point.set(x, y, 0).applyMatrix4(matrix);
          low = Math.min(low, point.y);
          high = Math.max(high, point.y);
        }
    }
    return { low, high };
  };
  expect(f.mesh.count).toBe(9);
  const damage = bounds(0, 5),
    heal = bounds(5, 9);
  expect(heal.low - damage.high).toBeGreaterThan(0.1);
  const matrix = new Matrix4();
  f.animate(1199);
  f.mesh.getMatrixAt(5, matrix);
  const previous = matrix.elements[13]!;
  f.animate(1200);
  expect(f.mesh.count).toBe(4);
  f.mesh.getMatrixAt(0, matrix);
  expect(Math.abs(matrix.elements[13]! - previous)).toBeLessThan(0.02);
});

it("settles a failed atlas without an immediate retry loop and releases a late image after cancellation", async () => {
  const f = fixture();
  f.waiting.reject(new Error("Offline"));
  await f.feedback.ready();
  for (let i = 0; i < 30; i++) {
    f.hit(-10);
    f.animate(i * 16);
  }
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(f.feedback.missingAssets).toBe(1);
  expect(f.release).toHaveBeenCalledTimes(1);
  expect(f.mesh.count).toBe(0);
  const late = fixture();
  late.controller.abort();
  late.waiting.resolve(late.source);
  await late.feedback.ready();
  expect(late.release).toHaveBeenCalledTimes(1);
  expect(late.mesh.count).toBe(0);
});

it("disposes only the scene's sampler, batch and geometry while retaining the shared source image", async () => {
  const f = fixture();
  f.waiting.resolve(f.source);
  await f.feedback.ready();
  const sharedDispose = vi.fn(),
    samplerDispose = vi.fn(),
    ownDispose = vi.fn(),
    shader = Array.isArray(f.mesh.material) ? f.mesh.material[0]! : f.mesh.material;
  f.source.addEventListener("dispose", sharedDispose);
  const sampler = (shader as ShaderMaterial).uniforms.atlas?.value as Texture;
  sampler.addEventListener("dispose", samplerDispose);
  f.mesh.geometry.addEventListener("dispose", ownDispose);
  shader.addEventListener("dispose", ownDispose);
  f.feedback.dispose();
  f.feedback.dispose();
  expect(sharedDispose).not.toHaveBeenCalled();
  expect(samplerDispose).toHaveBeenCalledTimes(1);
  expect(ownDispose).toHaveBeenCalledTimes(2);
  expect(f.release).toHaveBeenCalledTimes(1);
});
