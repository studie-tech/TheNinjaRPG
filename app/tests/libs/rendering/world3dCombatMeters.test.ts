import { expect, it, vi } from "bun:test";
import { Color, InstancedMesh, Matrix4, OrthographicCamera, Vector3 } from "three";
import { createWorldCombatMeters } from "@/libs/rendering/world3d/combatMeters";

const fighter = (id: string, patch = {}) => ({
  id,
  head: { x: 3, y: 4, z: 5 },
  visible: true,
  show: true,
  ...patch,
});
const meshOf = (meters: ReturnType<typeof createWorldCombatMeters>) => {
  const mesh = meters.container.children[0];
  if (!(mesh instanceof InstancedMesh)) throw new Error("Meter batch is missing");
  expect(meters.container.children).toHaveLength(1);
  return mesh;
};

it("keeps a visible health fill inside its borders on half-resolution displays", () => {
  const meters = createWorldCombatMeters();
  meters.set("a", { health: 0.5 });
  meters.render([fighter("a")], new OrthographicCamera(), 5, 16, false, 0.5);
  const fill = new Matrix4();
  meshOf(meters).getMatrixAt(1, fill);
  expect(new Vector3().setFromMatrixScale(fill).y * 5 * 0.5).toBeGreaterThan(1);
  expect(meters.heightPixels("a")).toBeCloseTo(4);
  meters.dispose();
});

it("keeps resource rows camera-facing and readable without per-fighter draw objects", () => {
  const meters = createWorldCombatMeters(),
    camera = new OrthographicCamera(-20, 20, 15, -15, 0.1, 100);
  meters.set("a", { health: 1, stamina: 0.5, chakra: 0.3 });
  meters.set("b", { health: 0.8, threat: 0.5, highest: true });
  meters.render([fighter("a"), fighter("b")], camera, 5, 16, false);
  const mesh = meshOf(meters),
    matrix = new Matrix4(),
    size = new Vector3();
  mesh.getMatrixAt(0, matrix);
  size.setFromMatrixScale(matrix);
  expect(size.x * 5).toBeGreaterThanOrEqual(27.99);
  expect(size.y * 5).toBeGreaterThanOrEqual(2.99);
  expect(new Vector3().setFromMatrixPosition(matrix).y).toBeCloseTo(4 + 3 * size.y);
  expect(meters.heightPixels("a")).toBeCloseTo(10.5);
  expect(meters.heightPixels("b")).toBeCloseTo(6.75);
  mesh.getMatrixAt(6, matrix);
  expect(new Vector3().setFromMatrixPosition(matrix).y - size.y / 2).toBeCloseTo(4);
  meters.render([fighter("a")], camera, 0.25, 16, false);
  mesh.getMatrixAt(0, matrix);
  size.setFromMatrixScale(matrix);
  expect(size.x * 0.25).toBeGreaterThanOrEqual(27.99);
  expect(size.y * 0.25).toBeGreaterThanOrEqual(2.99);
  expect(mesh.material.depthTest).toBe(false);
  expect(mesh.material.toneMapped).toBe(false);
  meters.render(
    [fighter("a", { show: false }), fighter("b", { visible: false })],
    camera,
    5,
    16,
    false,
  );
  expect(mesh.count).toBe(0);
  meters.dispose();
});

it("retains lost-health trails while visible and settles them for hidden fighters or reduced motion", () => {
  const meters = createWorldCombatMeters(),
    camera = new OrthographicCamera();
  meters.set("a", { health: 1 });
  meters.set("a", { health: 0.5 });
  expect(meters.render([fighter("a", { show: false })], camera, 30, 16, false)).toBe(
    true,
  );
  const mesh = meshOf(meters),
    gold = new Color(0xffe08a),
    tint = new Color();
  let hasTrail = false;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getColorAt(i, tint);
    hasTrail ||= Math.abs(tint.r - gold.r) < 1e-5 && Math.abs(tint.g - gold.g) < 1e-5;
  }
  expect(hasTrail).toBe(true);
  expect(meters.render([fighter("a", { visible: false })], camera, 30, 16, false)).toBe(
    false,
  );
  expect(mesh.count).toBe(0);
  meters.set("a", { health: 0.2 });
  expect(meters.render([fighter("a", { show: false })], camera, 30, 16, true)).toBe(
    false,
  );
  expect(mesh.count).toBe(0);
  meters.dispose();
});

it("grows the one batch without disposing shared geometry and releases owned resources once", () => {
  const meters = createWorldCombatMeters(),
    original = meshOf(meters),
    instanceRelease = vi.fn(),
    sharedRelease = vi.fn();
  original.addEventListener("dispose", instanceRelease);
  original.geometry.addEventListener("dispose", sharedRelease);
  original.material.addEventListener("dispose", sharedRelease);
  const fighters = Array.from({ length: 60 }, (_, index) => {
    const id = String(index);
    meters.set(id, { health: 1, stamina: 1, chakra: 1, threat: 0.5 });
    return fighter(id);
  });
  meters.render(fighters, new OrthographicCamera(), 30, 16, false);
  const current = meshOf(meters);
  expect(current).not.toBe(original);
  expect(current.count).toBeGreaterThan(256);
  expect(current.geometry).toBe(original.geometry);
  expect(current.material).toBe(original.material);
  expect(instanceRelease).toHaveBeenCalledTimes(1);
  expect(sharedRelease).not.toHaveBeenCalled();
  meters.dispose();
  meters.dispose();
  expect(sharedRelease).toHaveBeenCalledTimes(2);
});

it("keeps all four rows above the head along the camera up axis and drops hidden rows", () => {
  const meters = createWorldCombatMeters(),
    camera = new OrthographicCamera();
  camera.rotation.set(-0.7, 0.2, 0.1);
  const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  meters.set("a", { health: 1, stamina: 1, chakra: 1, threat: 1 });
  const mesh = meshOf(meters),
    matrix = new Matrix4();
  for (const pixels of [5, 100]) {
    meters.render([fighter("a")], camera, pixels, 16, false);
    const h = Math.max(3, 0.075 * pixels);
    expect(meters.heightPixels("a")).toBeCloseTo(4.75 * h);
    for (const [index, offset] of [3, 1.75, 0.5, 4.25].entries()) {
      mesh.getMatrixAt(index * 3, matrix);
      const shift = new Vector3()
        .setFromMatrixPosition(matrix)
        .sub(new Vector3(3, 4, 5));
      expect(shift.dot(up) * pixels).toBeCloseTo(offset * h);
    }
  }
  meters.render([fighter("a", { show: false })], camera, 5, 16, false);
  expect(meters.heightPixels("a")).toBeCloseTo(3);
  meters.render([fighter("a", { visible: false })], camera, 5, 16, false);
  expect(meters.heightPixels("a")).toBe(0);
  meters.dispose();
});
