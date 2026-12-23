import { expect, it, vi } from "bun:test";
import {
  Box3,
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from "three";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { createStreetCargo } from "@/libs/rendering/world3d/streetCargo";
import {
  createStreetFittings,
  readStoneStairs,
} from "@/libs/rendering/world3d/streetFittings";
import structures from "@/libs/rendering/world3d/structures.json";
import { compile } from "../../setup/standardShader";

const panes = (front = false) =>
  [-1.3, 1.3].map((z) => ({
    point: front ? new Vector3(z, 1.4, 3.24) : new Vector3(3.24, 1.4, z),
    outward: front ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0),
    height: 0.76,
    width: 0.92,
    tone: 0.23,
  }));

it("keeps the entrance free and rejects incomplete or recessed window pairs", () => {
  const group = new Group(),
    site = { view: { pixels: 250, offscreen: false, fittings: true } },
    identity = new Matrix4();
  const fittings = createStreetFittings(group, { value: 0 }, false);
  const recessed = panes();
  recessed[0]!.point.x -= 0.5;
  for (const windows of [panes(true), panes().slice(1), recessed])
    fittings.add(site, "/itemshop", identity, windows);
  fittings.prepare();
  fittings.update();
  expect(group.children).toHaveLength(0);
  fittings.dispose();
});

it("batches street fittings at their rotated host walls and tracks offscreen sites with distance hysteresis", () => {
  const group = new Group(),
    light = { value: 0.7 };
  const fittings = createStreetFittings(group, light, true);
  const shop = { view: { pixels: 250, offscreen: false, fittings: true } },
    clinic = { view: { pixels: 150, offscreen: false, fittings: true } };
  fittings.add(shop, "/itemshop", new Matrix4(), panes());
  fittings.add(
    clinic,
    "/hospital",
    new Matrix4().makeRotationY(Math.PI / 2).setPosition(15, 0, 0),
    panes(),
  );
  fittings.prepare();
  fittings.update();
  expect(group.children).toHaveLength(1);
  const mesh = group.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing fittings");
  expect(mesh.castShadow).toBe(false);
  const shader = compile(mesh.material);
  expect(shader.uniforms.streetLight).toBe(light);
  expect(shader.fragmentShader).toContain("worldCloudLight()");
  const geometry = mesh.geometry,
    position = geometry.getAttribute("position"),
    index = geometry.index;
  if (!index) throw new Error("Missing visibility index");
  expect(index.count).toBeLessThan(3 * 250);
  const vertices = [new Vector3(), new Vector3(), new Vector3()] as const;
  let minArea = Infinity;
  for (let i = 0; i < index.count; i += 3) {
    vertices.forEach((v, j) => v.fromBufferAttribute(position, index.getX(i + j)));
    const [a, b, c] = vertices;
    minArea = Math.min(minArea, b.sub(a).cross(c.sub(a)).lengthSq());
  }
  expect(minArea).toBeGreaterThan(0);
  const pick = new Raycaster(new Vector3(4, 1.6, 0), new Vector3(-1, 0, 0));
  expect(pick.intersectObject(mesh)).toHaveLength(0);
  shop.view.offscreen = true;
  fittings.update();
  const clinicCount = geometry.drawRange.count;
  expect(clinicCount).toBeGreaterThan(0);
  expect(clinicCount).toBeLessThan(index.count);
  let depth = Infinity,
    extent = 0;
  for (let i = 0; i < clinicCount; i++) {
    const j = index.getX(i);
    depth = Math.min(depth, -position.getZ(j));
    extent = Math.max(extent, Math.abs(position.getX(j) - 15));
  }
  expect(depth).toBeGreaterThan(2.95);
  expect(extent).toBeLessThan(1.95);
  const version = index.version;
  clinic.view.pixels = 95;
  fittings.update();
  expect(index.version).toBe(version);
  const direct = clinic.view;
  clinic.view = { pixels: 84, offscreen: false, fittings: true };
  fittings.update();
  expect(mesh.visible).toBeFalse();
  clinic.view = direct;
  fittings.update();
  expect(mesh.visible).toBeTrue();
  clinic.view.pixels = 84;
  fittings.update();
  expect(mesh.visible).toBe(false);
  clinic.view.pixels = 100;
  fittings.update();
  expect(mesh.visible).toBe(false);
  clinic.view.pixels = 120;
  shop.view.offscreen = false;
  fittings.update();
  expect(mesh.visible).toBe(true);
  expect(geometry.drawRange.count).toBe(index.count);
  const dispose = vi.spyOn(geometry, "dispose");
  fittings.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(group.children).toHaveLength(0);
});

it("fits windowless services around the sides while preserving the gate", () => {
  for (const [route, w, z] of [
    ["/bank", 3.775, 4.14],
    ["/colosseum", 6.55, 7.43],
  ] as const) {
    const visibleBounds = new Box3(new Vector3(-w, 0, -w), new Vector3(w, 5.4, z));
    const owner = {
      visibleBounds,
      view: { pixels: 270, offscreen: false, fittings: true },
    };
    const root = new Group();
    const fittings = createStreetFittings(root, { value: 0 }, false);
    fittings.add(owner, route, new Matrix4(), []);
    fittings.prepare();
    const mesh = root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error("Missing mounted standards");
    const geometry = mesh.geometry,
      position = geometry.getAttribute("position");
    expect(position.count).toBeLessThan(geometry.index.count);
    expect(geometry.getAttribute("normal").normalized).toBeTrue();
    const margin = visibleBounds.clone().expandByScalar(0.35);
    const point = new Vector3();
    let clear = true;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i);
      if (!margin.containsPoint(point) || Math.hypot(point.x, point.z - z) < 2.35)
        clear = false;
    }
    expect(clear).toBeTrue();
    owner.view.offscreen = true;
    fittings.update();
    expect(mesh.visible).toBeFalse();
    fittings.dispose();
  }
});

it("culls cargo by range and framing even when it overlaps the player", () => {
  const root = new Group();
  root.position.x = 30;
  const cargo = createStreetCargo(root, [
    { x: 0, z: 0, y: 0, yaw: 0, kind: "cart", cloth: "snow" },
    { x: 0, z: 9, y: 0, yaw: 0, kind: "supplies", cloth: "leaf" },
    { x: 0, z: -45, y: 0, yaw: 0, kind: "firewood", cloth: "sand" },
  ]);
  root.updateMatrixWorld(true);
  const camera = new PerspectiveCamera(50, 1.7, 0.1, 80);
  camera.position.set(30, 0.58, 4);
  camera.lookAt(30, 0.58, 0);
  camera.updateMatrixWorld(true);
  cargo.update(camera, 20);
  const mesh = root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing cargo");
  const count = mesh.geometry.drawRange.count;
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan(mesh.geometry.index.count);
  expect(mesh.castShadow).toBe(false);
  camera.userData.travelTarget = new Vector3(30, 0.58, -2);
  cargo.update(camera, 20);
  expect(mesh.visible).toBeTrue();
  expect(mesh.geometry.drawRange.count).toBe(count);
  delete camera.userData.travelTarget;
  cargo.update(camera, 58);
  expect(mesh.visible).toBeTrue();
  expect(mesh.geometry.drawRange.count).toBeGreaterThan(count);
  expect(mesh.geometry.drawRange.count).toBeLessThan(mesh.geometry.index.count);
  const ray = new Raycaster(camera.position, new Vector3(0, 0, -1));
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  cargo.dispose();
  expect(root.children).toHaveLength(0);
});

it("lights a shore lantern and its snowy footprint from the same street batch", () => {
  const root = new Group();
  const shade = createFoundationShade(
    [
      {
        point: { x: 0, y: 0, z: 0 },
        yaw: 0,
        structureIds: ["academy"],
        definition: structures.structures["hyorin/academy"],
      },
    ],
    root.position,
  )!;
  const cargo = createStreetCargo(
    root,
    [
      { x: 0, z: 3, y: 0, yaw: Math.PI / 3, kind: "lantern", cloth: "snow" },
      { x: 1.5, z: 3, y: 0, yaw: 0, kind: "supplies", cloth: "snow" },
    ],
    shade,
  );
  expect(root.children).toHaveLength(1);
  const mesh = root.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing shared street batch");
  const uv = mesh.geometry.getAttribute("uv");
  let panes = 0;
  for (let i = 0; i < uv.count; i++) if (uv.getY(i) > 0.5) panes++;
  expect(panes).toBe(16);
  const shader = compile(mesh.material);
  expect(shader.uniforms.streetLight).toBe(shade.light);
  const { width, height, data } = shade.texture.image;
  if (!data) throw new Error("Missing winter ground light");
  const { x, y, z, w } = shade.bounds;
  const sample = (u: number) =>
    data[
      2 * (Math.floor((3 - y) * w * height) * width + Math.floor((u - x) * z * width)) +
        1
    ]!;
  expect(sample(0)).toBeGreaterThan(220);
  expect(sample(0.7)).toBeGreaterThan(80);
  expect(sample(1.9)).toBe(0);
  cargo.dispose();
  shade.texture.dispose();
});

it("fits stone risers only under the matching first tread at an offset door", () => {
  const slab = new Mesh(new BoxGeometry(2, 0.08, 0.42), new MeshStandardMaterial());
  slab.material.name = "masonry-timber-and-roof";
  slab.position.set(1.7, 0.23, 3.8);
  slab.updateMatrixWorld();
  const entry = { x: 1.7, y: 0, z: 4.15 };
  const stairs = readStoneStairs([slab], entry);
  expect(stairs?.half).toBeCloseTo(1);
  expect(stairs?.z).toBeCloseTo(4.01);
  expect(readStoneStairs([slab], { ...entry, x: 0.1 })).toBeUndefined();
  slab.position.y += 0.16;
  slab.updateMatrixWorld();
  expect(readStoneStairs([slab], entry)).toBeUndefined();
  slab.scale.z = 0.34 / 0.42;
  slab.position.y = 0.185;
  slab.updateMatrixWorld();
  expect(readStoneStairs([slab], entry, "/colosseum")?.z).toBeCloseTo(3.97);
  expect(readStoneStairs([slab], entry)).toBeUndefined();
  slab.geometry.dispose();
  slab.material.dispose();
});

it("keeps architectural supports at distant zoom and hides them with their rotated building", () => {
  for (const [route, z, loads, offset = 0] of [
    ["/auctionhouse", 4.18, [[-2.67, 0.64, 3.23]]],
    [
      "/blackmarket",
      3.83,
      [
        [-2.16, 0.64, 2.9],
        [-2.17, 0.14, 3.55],
        [3.14, undefined, -1.55], // Clear beneath the side window.
      ],
    ],
    [
      "/historybuilding",
      4.23,
      [
        [3.1, 0.62, 3.53],
        [3.58, 0.62, 3.3],
        [4.06, 0.62, 3.07],
        [-2.7, 0.72, 3.3],
      ],
      1.85,
    ],
    [
      "/auctionhouse",
      4.13,
      [
        [2.54, 0.77, 3.48],
        [3.42, 0.77, 3.96],
      ],
    ],
    ["/auctionhouse", 5.43, []],
  ] as const) {
    const group = new Group(),
      fittings = createStreetFittings(group, { value: 0 }, false);
    const site = {
      stairs: { x: offset, y: 0, z, half: 1 },
      view: { pixels: 66, offscreen: false, fittings: true },
    };
    const pose = new Matrix4().makeRotationY(Math.PI / 3).setPosition(5, 0, -3);
    fittings.add(site, route, pose, []);
    fittings.prepare();
    fittings.update();
    for (const [x, y, depth] of loads) {
      const probe = new Raycaster(
        new Vector3(x, 2, depth).applyMatrix4(pose),
        new Vector3(0, -1, 0),
      );
      const support = probe.intersectObject(group.clone())[0];
      if (y === undefined) expect(support).toBeUndefined();
      else expect(support?.point.y).toBeCloseTo(y);
    }
    const mesh = group.children[0];
    if (!(mesh instanceof Mesh)) throw new Error("Missing fittings");
    // Every staircase has three risers. A different kit must not gain the market bays.
    if (!loads.length) expect(mesh.geometry.index?.count).toBe(54);
    expect(mesh.visible).toBeTrue();
    site.view.offscreen = true;
    fittings.update();
    expect(mesh.visible && mesh.geometry.drawRange.count > 0).toBeFalse();
    fittings.dispose();
  }
});
