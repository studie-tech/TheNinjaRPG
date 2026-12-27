import { expect, it } from "bun:test";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { createIceCamera } from "@/libs/rendering/world3d/iceReflection";

it("maps the actual mirrored image into ice UVs and clips the lake bed", () => {
  const view = new PerspectiveCamera(65, 1.52, 0.1, 120);
  view.position.set(6, 4, 9);
  view.lookAt(1, 1, -1);
  view.layers.enable(1);
  const mirror = createIceCamera();
  for (const height of [-0.18, 0, 1.4]) {
    expect(mirror.update(view, height)).toBe(true);
    expect(mirror.camera.layers.mask).toBe(view.layers.mask);
    expect(mirror.camera.position.y).toBeCloseTo(2 * height - view.position.y);
    const lamp = new Vector3(1, height + 2, 1);
    const reflected = lamp.clone().applyMatrix4(mirror.matrix);
    // The pixel on the ice must sample the same texel as the elevated lamp.
    const ray = new Vector3(1, height - 2, 1).sub(view.position);
    const hit = view.position
      .clone()
      .addScaledVector(ray, (height - view.position.y) / ray.y);
    const uv = hit.applyMatrix4(mirror.matrix);
    expect(reflected.x).toBeCloseTo(uv.x, 6);
    expect(reflected.y).toBeCloseTo(uv.y, 6);
    expect(uv.z).toBeCloseTo(0, 2);
    expect(lamp.project(mirror.camera).z).toBeGreaterThan(-1);
    expect(new Vector3(1, height - 0.1, 1).project(mirror.camera).z).toBeLessThan(-1);
  }
  expect(mirror.update(view, 4)).toBe(false);
});

it("clips the ice bed and aligns reflections along parallel battle camera rays", () => {
  const view = new OrthographicCamera(-12, 12, 8, -8, 0.1, 400);
  view.position.set(6, 12, 9);
  view.lookAt(0, 0, 0);
  const mirror = createIceCamera();
  expect(mirror.update(view, 0)).toBe(true);
  const direction = view.getWorldDirection(new Vector3());
  const hit = new Vector3(3, -2, 1)
    .addScaledVector(direction, 2 / direction.y)
    .applyMatrix4(mirror.matrix);
  const actor = new Vector3(3, 2, 1).applyMatrix4(mirror.matrix);
  expect(actor.x).toBeCloseTo(hit.x, 6);
  expect(actor.y).toBeCloseTo(hit.y, 6);
  expect(actor.z).toBeGreaterThan(0);
  expect(new Vector3(3, -1, 1).applyMatrix4(mirror.matrix).z).toBeLessThan(0);
});
