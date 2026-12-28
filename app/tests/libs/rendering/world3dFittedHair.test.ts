import { expect, it, vi } from "bun:test";
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import {
  acquireFittedHair,
  bindHairContact,
  bindMantleHair,
  createFittedHairMaterial,
  fittedHairGeometry,
} from "@/libs/rendering/world3d/fittedHair";

it("sweeps the fringe once without moving the roots or a shared equipment fit", () => {
  const source = new BufferGeometry();
  source.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0.93, 0.068, 0, 0.992, 0]), 3),
  );
  source.setAttribute("uv", new BufferAttribute(new Float32Array([0, 1, 0, 1]), 2));
  source.setAttribute("uv1", new BufferAttribute(new Float32Array(4), 2));
  source.setAttribute("color", new BufferAttribute(new Float32Array(6), 3));
  const material = new MeshBasicMaterial();
  const acquire = (tuck?: "collar") =>
    acquireFittedHair(source, material, "black", tuck, "hair-short");
  const short = acquire(),
    shared = acquire(),
    tucked = acquire("collar");
  const positions = short.geometry.getAttribute("position");
  expect(shared.geometry).toBe(short.geometry);
  expect(positions.getX(0)).toBeGreaterThan(0);
  expect(positions.getX(1)).toBe(0);
  expect(tucked.geometry.getAttribute("position").getX(0)).toBe(0);
  expect(source.getAttribute("position").getX(0)).toBe(0);
  for (const cut of [short, shared, tucked]) cut.dispose();
  source.dispose();
  material.dispose();
});

it("shares dyed locks only across matching sources and palettes until the final wearer leaves", () => {
  const source = new BufferGeometry();
  source.setAttribute("uv", new BufferAttribute(new Float32Array([0, 1]), 2));
  source.setAttribute("uv1", new BufferAttribute(new Float32Array([0, 0]), 2));
  source.setAttribute("color", new BufferAttribute(new Float32Array([1, 1, 1]), 3));
  const other = source.clone();
  const material = new MeshBasicMaterial();
  const first = acquireFittedHair(source, material, "blonde");
  const second = acquireFittedHair(source, material, "yellow");
  const red = acquireFittedHair(source, material, "red");
  const variant = acquireFittedHair(other, material, "blonde");
  const beard = fittedHairGeometry(source, material, "yellow");
  const neutral = acquireFittedHair(source, material, "original");
  const release = vi.spyOn(first.geometry, "dispose");
  const baseRelease = vi.spyOn(source, "dispose");
  expect(second.geometry).toBe(first.geometry);
  expect(red.geometry.getAttribute("color").array).not.toEqual(
    first.geometry.getAttribute("color").array,
  );
  expect(variant.geometry).not.toBe(first.geometry);
  expect(beard.geometry).not.toBe(first.geometry);
  expect(neutral.geometry).toBe(source);
  neutral.dispose();
  first.dispose();
  first.dispose();
  expect(release).not.toHaveBeenCalled();
  second.dispose();
  expect(release).toHaveBeenCalledTimes(1);
  const next = acquireFittedHair(source, material, "yellow");
  expect(next.geometry).not.toBe(first.geometry);
  expect(next.geometry.getAttribute("color").array).toEqual(
    first.geometry.getAttribute("color").array,
  );
  expect(source.hasAttribute("uv1")).toBe(true);
  for (const style of [next, red, variant, beard]) style.dispose();
  expect(baseRelease).not.toHaveBeenCalled();
  material.dispose();
  source.dispose();
  other.dispose();
});

it("rests soft locks above a moving support plane in the visible, shadow and picking passes", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, -0.1, 0, 0, 0, 0, 0, 0.12, 0]), 3),
  );
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  const dye = new MeshBasicMaterial({ vertexColors: true });
  const hair = new SkinnedMesh(geometry, createFittedHairMaterial(dye));
  expect(hair.material.vertexColors).toBe(true);
  expect(hair.material.color).not.toBe(dye.color);
  dye.dispose();
  const bone = new Bone();
  hair.add(bone);
  hair.bind(new Skeleton([bone]));
  const binding = bindHairContact(hair);
  const height = (i: number) => hair.getVertexPosition(i, new Vector3()).y;
  const release = vi.fn();
  const uniforms = [];
  try {
    expect(height(0)).toBeCloseTo(-0.1);
    for (const material of [
      hair.material,
      hair.customDepthMaterial,
      hair.customDistanceMaterial,
    ]) {
      if (!material) throw new Error("Missing hair pass");
      if (material !== hair.material) material.addEventListener("dispose", release);
      const shader = {
        uniforms: {} as Record<string, { value: number }>,
        vertexShader:
          "#include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinning_vertex>\n#include <project_vertex>",
        fragmentShader: "#include <normal_fragment_begin>\n#include <opaque_fragment>",
      };
      material.onBeforeCompile(
        shader as Parameters<typeof material.onBeforeCompile>[0],
        {} as Parameters<typeof material.onBeforeCompile>[1],
      );
      expect(shader.vertexShader.includes("#undef FLAT_SHADED")).toBe(
        material === hair.material,
      );
      expect(shader.fragmentShader.includes("reflectedLight.directDiffuse")).toBe(
        material === hair.material,
      );
      if (material !== hair.material) {
        expect(shader.vertexShader).toContain("skinWeight.w > 0.0 ? getBoneMatrix");
        expect(material.customProgramCacheKey()).toContain("/hair-contact");
      }
      expect(shader.vertexShader).toContain("uniform float hairFloor;");
      expect(shader.vertexShader.indexOf("float gap")).toBeGreaterThan(
        shader.vertexShader.indexOf("<skinning_vertex>"),
      );
      expect(shader.vertexShader.indexOf("float gap")).toBeLessThan(
        shader.vertexShader.indexOf("<project_vertex>"),
      );
      uniforms.push(shader.uniforms.hairFloor);
      const crowd = {
        ...shader,
        instancing: true,
        uniforms: {} as Record<string, { value: number }>,
      };
      const frame = new Group().add(hair);
      frame.scale.setScalar(1.81);
      material.onBeforeCompile(
        crowd as Parameters<typeof material.onBeforeCompile>[0],
        {} as Parameters<typeof material.onBeforeCompile>[1],
      );
      expect(crowd.uniforms.hairFloor?.value).toBe(0);
      expect(crowd.uniforms.hairBand?.value).toBeCloseTo(0.0362, 6);
      hair.removeFromParent();
    }
    binding.setFloor(0);
    expect(height(0)).toBeGreaterThan(0);
    expect(height(0)).toBeLessThan(height(1));
    expect(height(1)).toBeCloseTo(0.01, 5);
    expect(height(2)).toBeCloseTo(0.12);
    binding.setFloor(0.06);
    expect(uniforms.map((u) => u?.value)).toEqual([0.06, 0.06, 0.06]);
    expect(height(0)).toBeGreaterThan(0.06);
    expect(height(2)).toBeCloseTo(0.12);
    binding.setFloor();
    expect(height(0)).toBeCloseTo(-0.1);
  } finally {
    binding.dispose();
    hair.material.dispose();
    hair.skeleton.dispose();
    geometry.dispose();
  }
  expect(release).toHaveBeenCalledTimes(2);
});

it("shares tucked tips without changing the crown or the loose cut", () => {
  const source = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([0, 1, 0, 0.05, 0.82, 0.02, 0.02, 0.78, -0.1]),
    3,
  );
  source.setAttribute("position", position);
  const material = new MeshBasicMaterial();
  const loose = acquireFittedHair(source, material, "original");
  const tucked = acquireFittedHair(source, material, "original", "tucked");
  const other = acquireFittedHair(source, material, "original", "tucked");
  const gathered = acquireFittedHair(source, material, "original", "gathered");
  const rear = gathered.geometry.getAttribute("position");
  const tips = tucked.geometry.getAttribute("position");
  expect(gathered.geometry).not.toBe(tucked.geometry);
  expect(rear.count).toBe(position.count);
  expect(rear.getY(0)).toBe(1);
  expect(rear.getY(2)).toBeGreaterThan(tips.getY(2));
  expect(rear.getY(2)).toBeLessThan(0.87);
  expect(rear.getZ(2)).toBeLessThan(position.getZ(2));
  expect(tucked.geometry).toBe(other.geometry);
  expect(tucked.geometry).not.toBe(loose.geometry);
  expect(tips.count).toBe(position.count);
  expect(tips.getY(0)).toBe(1);
  expect(tips.getY(1)).toBeGreaterThan(position.getY(1));
  expect(tips.getZ(2)).toBeLessThan(position.getZ(2));
  expect(position.getY(1)).toBeCloseTo(0.82);
  expect(position.getZ(2)).toBeCloseTo(-0.1);
  for (const style of [loose, tucked, other, gathered]) style.dispose();
  source.dispose();
  material.dispose();
});

it("sweeps only the cheek locks around the raised sword and beard", () => {
  const source = new BufferGeometry();
  const positions = new BufferAttribute(
    new Float32Array([
      -0.05, 0.89, 0.04, 0.055, 0.87, 0.026, -0.05, 0.97, 0.04, -0.05, 0.88, -0.04,
    ]),
    3,
  );
  source.setAttribute("position", positions);
  const material = new MeshBasicMaterial();
  const guard = acquireFittedHair(source, material, "original", "swordGuard");
  const other = acquireFittedHair(source, material, "original", "swordGuard");
  const loose = acquireFittedHair(source, material, "original");
  const tips = guard.geometry.getAttribute("position");
  expect(guard.geometry).toBe(other.geometry);
  expect(guard.geometry).not.toBe(loose.geometry);
  expect(tips.getX(0)).toBeCloseTo(-0.0475, 5);
  expect(tips.getZ(0)).toBeCloseTo(0.0375, 5);
  expect(tips.getX(1)).toBeGreaterThan(positions.getX(1));
  expect(positions.getX(0)).toBeCloseTo(-0.05, 5);
  expect(Array.from(tips.array).slice(6)).toEqual(Array.from(positions.array).slice(6));
  for (const style of [guard, other, loose]) style.dispose();
  source.dispose();
  material.dispose();
});

it("lifts a tied tail over the mantle only during a fall and rewinds without drift", () => {
  const source = new BufferGeometry();
  const points = new Float32Array([0, 0.98, -0.055, 0, 0.83, -0.18]);
  source.setAttribute("position", new BufferAttribute(points, 3));
  const material = new MeshBasicMaterial();
  const tail = bindMantleHair(source, material, "original");
  const pos = tail.geometry.getAttribute("position");
  const rest = points.slice();
  tail.sample(0.5);
  expect(pos.getY(0)).toBe(rest[1]!);
  expect(pos.getY(1)).toBeGreaterThan(rest[4]!);
  expect(points).toEqual(rest);
  const lifted = pos.getY(1);
  tail.sample(0);
  expect(pos.array).toEqual(rest);
  tail.sample(0.5);
  expect(pos.getY(1)).toBe(lifted);
  tail.dispose();
  material.dispose();
  source.dispose();
});

it("lifts only the short nape above the shirt collar", () => {
  const source = new BufferGeometry(),
    material = new MeshBasicMaterial();
  const positions = new BufferAttribute(
    new Float32Array([0.027, 0.89, -0.067, 0.04, 0.889, 0.03, 0.02, 0.98, -0.055]),
    3,
  );
  source.setAttribute("position", positions);
  const fitted = acquireFittedHair(source, material, "original", "collar");
  const tips = fitted.geometry.getAttribute("position");
  expect(tips.getY(0)).toBeGreaterThan(0.9);
  expect(positions.getY(0)).toBeCloseTo(0.89);
  expect(Array.from(tips.array).slice(3)).toEqual(Array.from(positions.array).slice(3));
  fitted.dispose();
  source.dispose();
  material.dispose();
});

it("folds the cheek locks clear of the punch and sleeve", () => {
  const source = new BufferGeometry();
  const positions = new BufferAttribute(
    new Float32Array([
      -0.06, 0.86, 0.04, 0.06, 0.86, 0.04, 0.06, 0.86, -0.04, 0.06, 0.95, 0.04,
    ]),
    3,
  );
  source.setAttribute("position", positions);
  const material = new MeshBasicMaterial();
  const fitted = acquireFittedHair(source, material, "original", "cheekGuard");
  const tips = fitted.geometry.getAttribute("position");
  expect(tips.getY(0)).toBeGreaterThan(positions.getY(0));
  expect(tips.getY(1)).toEqual(tips.getY(0));
  expect(tips.getZ(1)).toBeLessThan(positions.getZ(1));
  expect(positions.getZ(1)).toBeCloseTo(0.04, 5);
  expect(Array.from(tips.array).slice(6)).toEqual(Array.from(positions.array).slice(6));
  fitted.dispose();
  source.dispose();
  material.dispose();
});

it("shapes separate locks from their tips without splitting the mesh or changing skin weights", () => {
  const source = new BufferGeometry();
  const vertices = [
    0, 0.978, 0.05, 0.02, 0.966, 0.06, 0.016, 0.946, 0.065, 0.027, 0.952, 0.064, 0,
    0.978, 0.05, -0.02, 0.966, 0.06, -0.014, 0.935, 0.065,
  ];
  source.setAttribute("position", new BufferAttribute(new Float32Array(vertices), 3));
  source.setIndex([0, 1, 3, 3, 2, 1, 4, 5, 6]);
  const weights = new Float32Array(28).fill(0.25);
  source.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  const material = new MeshBasicMaterial();
  const look = acquireFittedHair(
    source,
    material,
    "original",
    undefined,
    "hair-ponytail",
  );
  try {
    const p = look.geometry.getAttribute("position");
    expect(p.count).toBe(vertices.length / 3);
    expect(p.getX(0)).not.toBe(p.getX(4));
    expect(look.geometry.index?.array).toEqual(source.index?.array);
    expect(look.geometry.getAttribute("skinWeight").array).toEqual(weights);
    expect(source.getAttribute("position").getX(0)).toBe(0);
  } finally {
    look.dispose();
    source.dispose();
    material.dispose();
  }
});

it("wraps a temple lock toward the cheek without clipping white dye or tinting the tie", () => {
  const source = new BufferGeometry();
  source.setIndex([0, 1, 2]);
  source.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0.04, 0.912, 0.055, 0.035, 0.965, 0.054, 0.036, 0.967, 0.056]),
      3,
    ),
  );
  source.setAttribute(
    "uv",
    new BufferAttribute(new Float32Array([0, 1, 0, 1, 0, 1]), 2),
  );
  source.setAttribute(
    "uv1",
    new BufferAttribute(new Float32Array([0, 0, 0.3, 0, 0, 1]), 2),
  );
  source.setAttribute(
    "color",
    new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 0.8, 0.4, 0.1]), 3),
  );
  const material = new MeshBasicMaterial();
  const fit = acquireFittedHair(source, material, "white", undefined, "hair-ponytail");
  const paint = fit.geometry.getAttribute("color");
  expect(fit.geometry.getAttribute("position").getZ(0)).toBeLessThan(0.05);
  expect(paint.getZ(1)).toBeGreaterThan(0.9);
  expect(paint.getX(2)).toBeCloseTo(0.8, 4);
  expect(paint.getY(2)).toBeCloseTo(0.4, 4);
  expect(paint.getZ(2)).toBeCloseTo(0.1, 4);
  fit.dispose();
  material.dispose();
  source.dispose();
});
