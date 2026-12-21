import { expect, it } from "bun:test";
import {
  Box3,
  DirectionalLight,
  Frustum,
  Matrix4,
  OrthographicCamera,
  Vector3,
} from "three";
import { createWorldShadowCamera } from "@/libs/rendering/world3d/shadowCamera";

const camera = () => {
  const camera = new OrthographicCamera(-20, 20, 15, -15, 0.1, 400);
  camera.position.set(0, 40, 35);
  camera.lookAt(0, 0, 0);
  camera.zoom = 2.4;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
};

it.each([new Vector3(1, 0.28, 0), new Vector3(0, 1, 0.65), new Vector3(-1, 0.28, 0)])(
  "retains visible elevated receivers and their offscreen casters under sun direction %s",
  (sun) => {
    const view = camera(),
      light = new DirectionalLight();
    light.position.copy(sun);
    light.shadow.mapSize.set(2048, 2048);
    const bounds = new Box3(new Vector3(-200, -2, -200), new Vector3(200, 18, 200));
    const projection = view.projectionMatrix.clone(),
      position = view.position.clone();
    const fit = createWorldShadowCamera();
    const casters = new Frustum();
    expect(fit(view, light, bounds, casters)).toBe(true);
    expect(view.projectionMatrix.equals(projection)).toBe(true);
    expect(view.position.equals(position)).toBe(true);
    expect(
      light.position
        .clone()
        .sub(light.target.position)
        .normalize()
        .distanceTo(sun.clone().normalize()),
    ).toBeLessThan(1e-10);
    expect(light.shadow.camera.right - light.shadow.camera.left).toBeLessThan(100);
    expect(light.shadow.camera.top - light.shadow.camera.bottom).toBeLessThan(100);
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse),
    );
    let visible = 0,
      offscreen = 0;
    const direction = sun.clone().normalize();
    for (let x = -20; x <= 20; x += 2)
      for (let z = -40; z <= 40; z += 2)
        for (const y of [0, 6, 14]) {
          const receiver = new Vector3(x, y, z);
          if (!frustum.containsPoint(receiver)) continue;
          visible++;
          for (const distance of [0, 4, 12, 24, 60]) {
            const caster = receiver.clone().addScaledVector(direction, distance);
            if (!bounds.containsPoint(caster)) continue;
            if (distance && !frustum.containsPoint(caster)) offscreen++;
            expect(casters.containsPoint(caster)).toBe(true);
            const p = caster.project(light.shadow.camera);
            expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThan(
              1 + 1e-7,
            );
          }
        }
    expect(visible).toBeGreaterThan(200);
    // The high sun has fewer offscreen casters; every direction still exercises them.
    expect(offscreen).toBeGreaterThan(0);
  },
);

it("keeps a sub-texel camera pan on the same shadow texels and handles a camera outside the world", () => {
  const view = camera(),
    light = new DirectionalLight();
  light.position.set(1, 1.4, 0.4);
  light.shadow.mapSize.set(2048, 2048);
  const bounds = new Box3(new Vector3(-100, -10, -100), new Vector3(100, 25, 100));
  const fit = createWorldShadowCamera();
  fit(view, light, bounds);
  const before = light.shadow.matrix.clone();
  view.position.x += 1e-6;
  expect(fit(view, light, bounds)).toBe(true);
  expect(
    Math.max(
      ...before.elements.map((n, i) => Math.abs(n - light.shadow.matrix.elements[i]!)),
    ),
  ).toBeLessThan(1e-10);
  view.position.x += 1000;
  expect(fit(view, light, bounds)).toBe(false);
  expect(fit(view, light, new Box3())).toBe(false);
});

it("covers a whole small world when the view encloses it", () => {
  const view = camera(),
    light = new DirectionalLight();
  view.zoom = 0.25;
  view.updateProjectionMatrix();
  light.position.set(-1, 0.5, 0.2);
  const bounds = new Box3(new Vector3(-4, 0, -4), new Vector3(4, 3, 4));
  expect(createWorldShadowCamera()(view, light, bounds)).toBe(true);
  for (const x of [-4, 4])
    for (const y of [0, 3])
      for (const z of [-4, 4]) {
        const p = new Vector3(x, y, z).project(light.shadow.camera);
        expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThan(1);
      }
});
