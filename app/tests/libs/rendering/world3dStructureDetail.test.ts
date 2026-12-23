import { afterEach, expect, it, vi } from "bun:test";
import {
  BatchedMesh,
  Box3,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Frustum,
  Group,
  Int16BufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Raycaster,
  Vector3,
  Vector4,
} from "three";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { createStructureShell } from "@/libs/rendering/world3d/structureDetail";
import {
  createWorldStructures,
  structureProjectionHeight,
} from "@/libs/rendering/world3d/structures";
import published from "@/libs/rendering/world3d/structures.json";

afterEach(() => vi.restoreAllMocks());

it("limits sparse building detail to drawn pixels without losing street detail on short displays", () => {
  expect(structureProjectionHeight("sparse", 1500, 1200)).toBeCloseTo(804);
  expect(structureProjectionHeight("sparse", 1200, 2400)).toBeCloseTo(804);
  expect(structureProjectionHeight("sparse", 480, 384)).toBeCloseTo(402);
  expect(structureProjectionHeight("normal", 1500, 1200)).toBe(1500);
  expect(structureProjectionHeight("dense", 1500, 1200)).toBe(1860);
});

const roof = (secondLevel = 0) => {
  const geometry = new BufferGeometry();
  const points: number[] = [],
    normals: number[] = [];
  const a = [0, 3, -0.5],
    b = [0, 3, 0.5],
    east = [1, 3, 0];
  const lower = (point: number[]) => point.map((v, i) => (i === 1 ? v - 0.065 : v));
  const lift = (point: number[]) =>
    point.map((v, i) => (i === 1 ? v + secondLevel : v));
  const face = (top: boolean, ...corners: number[][]) => {
    for (const point of corners) {
      points.push(...point.map((v) => Math.round((v * 32767) / 4)));
      normals.push(top ? 0 : 1, top ? 1 : 0, 0);
    }
  };
  face(true, a, b, east);
  face(true, lift(b), lift(a), lift([-1, 3, 0]));
  face(false, a, lower(a), b);
  face(false, b, lower(a), lower(b));
  face(false, b, lower(b), east);
  face(false, east, lower(b), lower(east));
  geometry.setAttribute("position", new Int16BufferAttribute(points, 3, true));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setIndex(Array.from({ length: points.length / 3 }, (_, i) => i));
  return geometry;
};

it("removes only the shared internal roof skirt and keeps open eaves and stacked roofs", () => {
  const transform = new Matrix4().makeScale(4, 4, 4),
    source = roof(),
    stacked = roof(0.35);
  const shell = createStructureShell(source, transform);
  if (!shell) throw new Error("Missing roof silhouette");
  expect(Array.from(shell.index!.array)).toEqual([
    0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17,
  ]);
  expect(shell.getAttribute("position")).toBe(source.getAttribute("position"));
  expect(source.index?.count).toBe(18);
  expect(createStructureShell(stacked, transform)).toBeUndefined();
  expect(createStructureShell(source, transform.makeRotationX(0.1))).toBeUndefined();
  shell.dispose();
  stacked.dispose();
  source.dispose();
});

it("retains the long window rails and ornaments when omitting narrow timber caps", () => {
  const g = new BufferGeometry();
  const positions = [
    0, 1, 0, 0.035, 1, 0, 0, 1, 0.065, 0, 1.9, 0, 0, 1, 0, 0.035, 1, 0, 0, 1, 0.065,
  ];
  g.setAttribute(
    "position",
    new Int16BufferAttribute(
      positions.map((v) => Math.round((v * 32767) / 4)),
      3,
      true,
    ),
  );
  g.setAttribute("normal", new Float32BufferAttribute(new Float32Array(21), 3));
  g.setAttribute(
    "uv",
    new Float32BufferAttribute(
      [0, 1, 2, 3, 4, 5, 6].flatMap((i) => [(i < 4 ? 4.5 : 7.5) / 64, 0.5]),
      2,
    ),
  );
  g.setIndex([0, 1, 2, 0, 1, 3, 4, 5, 6]);
  const transform = new Matrix4().makeScale(4, 4, 4);
  const street = createStructureShell(g, transform, "street");
  expect(Array.from(street!.index!.array)).toEqual([0, 1, 3, 4, 5, 6]);
  expect(g.index?.count).toBe(9);
  expect(createStructureShell(g, transform)).toBeUndefined();
  street?.dispose();
  g.dispose();
});

it("keeps the original picking and reflection surfaces and releases the sector index once", async () => {
  const near = roof(),
    far = roof();
  near.setAttribute("uv", new Float32BufferAttribute(new Float32Array(36), 2));
  far.attributes = { ...near.attributes };
  const material = new MeshStandardMaterial({ side: DoubleSide });
  material.name = "masonry-timber-and-roof";
  const scene = new Group(),
    distant = new Group();
  const building = new Mesh(near, material);
  building.scale.setScalar(4);
  scene.add(building);
  distant.name = "Distant";
  distant.add(new Mesh(far, material));
  vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: Promise.resolve({ scene, scenes: [scene, distant] }) as ReturnType<
      typeof media.acquireModelMedia
    >["resource"],
    release: vi.fn(),
  });
  const site = {
    point: { x: 0, y: 0, z: 0 },
    yaw: 0,
    structureIds: ["academy"],
    definition: {
      ...published.structures["akikaze/academy"],
      palette: undefined,
      entrance: { x: 0, y: 0, z: 0 },
    },
  };
  const sector = await createWorldStructures(
    [site, { ...site, point: { x: 25, y: 0, z: 0 } }],
    new AbortController().signal,
  );
  try {
    sector.container.updateMatrixWorld(true);
    const parts: Mesh[] = [];
    sector.container.traverse((m) => {
      if (m instanceof Mesh) parts.push(m);
    });
    const [first, second] = parts;
    if (!first || !second) throw new Error("Missing test structures");
    const facade = new Box3().setFromObject(first);
    const door = sector.doorFor("academy", new Vector3())!;
    expect(facade.isEmpty()).toBeFalse();
    expect(sector.doorFor("absent", new Vector3())).toBeNull();
    const eye = new Vector3(3, 8, 2);
    const centre = facade.getCenter(new Vector3());
    sector.updateDetail(() => 1, 1, centre.clone().setZ(-9), centre.clone().setZ(9));
    expect(sector.doorFor("academy", new Vector3())).toBeNull();
    // The mirror sees the full facade while the viewer grazes its edge.
    sector.updateDetail(() => 1, 1, eye, undefined, true);
    expect(sector.doorFor("academy", new Vector3())).toBeNull();
    const edge = centre.clone().setX(facade.max.x + 0.24);
    sector.updateDetail(() => 1, 1, edge.clone().setZ(-9), edge.clone().setZ(9));
    expect(sector.doorFor("academy", new Vector3())).toBeNull();
    edge.x += 0.2;
    sector.updateDetail(() => 1, 1, edge.clone().setZ(-9), edge.clone().setZ(9));
    expect(sector.doorFor("academy", new Vector3())?.equals(door)).toBeTrue();
    sector.updateDetail(() => 1, 1, eye);
    expect(sector.doorFor("academy", new Vector3())?.equals(door)).toBeTrue();
    sector.container.position.set(44, 0, 26);
    expect(
      sector
        .doorFor("academy", new Vector3())
        ?.equals(door.clone().add(sector.container.position)),
    ).toBeTrue();
    sector.container.position.set(0, 0, 0);
    sector.container.updateMatrixWorld(true);
    const shell = first.geometry;
    expect(shell.index?.count).toBe(12);
    expect(second.geometry).toBe(shell);
    const group = sector.container.getObjectByName("distant-buildings");
    if (!(group instanceof BatchedMesh)) throw new Error("Missing batched buildings");
    expect(group.visible).toBeTrue();
    expect(first.visible || second.visible).toBeFalse();
    expect(group.instanceCount).toBe(2);
    const shadows = parts.filter((m) => m.name === "building-shadow");
    expect(shadows).toHaveLength(2);
    for (const mesh of shadows) {
      expect(mesh.castShadow).toBeTrue();
      expect(mesh.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)).toBeTrue();
      expect(mesh.layers.isEnabled(0)).toBeFalse();
      expect(mesh.geometry).toBe(shell);
      expect(mesh.visible).toBeFalse();
    }
    const position = group.geometry.getAttribute("position");
    expect(position.count).toBe(12);
    expect(position.normalized).toBeTrue();
    const local = new Vector4(),
      other = new Vector4();
    group.getColorAt(0, local);
    group.getColorAt(1, other);
    expect(local.w).not.toBe(other.w);
    const packed = new Vector3(),
      source = new Vector3();
    const index = shell.index;
    if (!index) throw new Error("Missing shell index");
    for (let i = 0; i < index.count; i++) {
      packed.fromBufferAttribute(position, i);
      source.fromBufferAttribute(shell.getAttribute("position"), index.getX(i));
      expect(packed.equals(source)).toBeTrue();
    }
    const dropBatch = vi.spyOn(group, "dispose");
    const release = vi.spyOn(shell, "dispose");
    const ray = new Raycaster(
      new Vector3(-2, 2.964 * 1.37, 0),
      new Vector3(1, 0, 0),
      0,
      2.2,
    );
    expect(ray.intersectObject(first).length).toBeGreaterThan(0);
    expect(first.geometry).toBe(shell);
    sector.updateDetail(() => 1, 1, eye.setY(-8));
    expect(first.geometry).toBe(far);
    expect(first.visible && second.visible).toBeTrue();
    expect(group.visible).toBeFalse();
    sector.updateDetail(() => 1, 1, eye, undefined, true);
    expect(first.geometry).toBe(shell);
    expect(group.visible).toBeTrue();
    sector.updateDetail(() => 5000, 1, eye, undefined, true);
    expect(first.geometry).toBe(near);
    expect(group.visible).toBeFalse();
    sector.updateDetail(() => 5000, 1, eye.setY(8));
    expect(first.geometry).toBe(near);
    expect(first.castShadow || second.castShadow).toBeFalse();
    expect(shadows.every((mesh) => mesh.visible)).toBeTrue();
    expect(shadows[0]?.matrixWorld.equals(first.matrixWorld)).toBeTrue();
    const density = 225 / facade.getSize(new Vector3()).y;
    sector.updateDetail(() => 1, 1, eye, undefined, true);
    sector.updateDetail(() => density, 1, eye);
    expect(first.geometry).toBe(near);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    sector.updateDetail(() => density, 1, eye);
    const street = first.geometry;
    expect(street).not.toBe(near);
    expect(street).not.toBe(shell);
    expect(street.index?.count).toBe(12);
    expect(street.getAttribute("position")).toBe(near.getAttribute("position"));
    expect(street).toBe(second.geometry);
    expect(shadows.every((mesh) => mesh.visible && mesh.geometry === shell)).toBeTrue();
    expect(ray.intersectObject(first).length).toBeGreaterThan(0);
    expect(first.geometry).toBe(street);
    const releaseStreet = vi.spyOn(street, "dispose");
    sector.updateDetail(() => density, 1, eye, undefined, true);
    expect(first.geometry).toBe(shell);
    const scale = (pixels: number) => () => pixels / facade.getSize(new Vector3()).y;
    sector.updateDetail(scale(275), 1, eye);
    expect(first.geometry).toBe(street);
    sector.updateDetail(scale(290), 1, eye);
    expect(first.geometry).toBe(near);
    sector.updateDetail(scale(270), 1, eye);
    expect(first.geometry).toBe(near);
    sector.updateDetail(scale(250), 1, eye);
    expect(first.geometry).toBe(street);
    sector.updateDetail(scale(250), 1, eye.clone().setY(-1));
    expect(first.geometry).toBe(near);
    // The camera grazes the roof. Its sphere remains visible even after
    // the highest part of the building leaves the frame.
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    const frame = (x: number, y: number, reflection: boolean, scale: number) => {
      camera.position.set(x, y, 10);
      camera.updateMatrixWorld();
      sector.updateDetail(
        () => scale,
        1,
        camera.position,
        undefined,
        reflection,
        camera,
      );
    };
    const edgeY = facade.max.y + 1;
    frame(0, edgeY + 0.1, false, 5000);
    const sphereTest = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    expect(sphereTest.intersectsObject(first)).toBeTrue();
    expect(first.layers.isEnabled(0)).toBeFalse();
    expect(first.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)).toBeTrue();
    expect(shadows.every((mesh) => mesh.visible)).toBeTrue();
    expect(sector.doorFor("academy", new Vector3())?.equals(door)).toBeTrue();
    frame(0, edgeY - 0.01, true, 5000);
    expect(first.layers.isEnabled(0)).toBeTrue();
    expect(second.layers.isEnabled(0)).toBeFalse();
    frame(25, edgeY - 0.01, false, 5000);
    expect(first.layers.isEnabled(0)).toBeFalse();
    expect(second.layers.isEnabled(0)).toBeTrue();
    for (const [x, reflected] of [
      [0, true],
      [25, false],
      [0, false],
    ] as const) {
      frame(x, edgeY - 0.01, reflected, 1);
      expect(group.getVisibleAt(0) && group.getVisibleAt(1)).toBeTrue();
      expect(shadows.every((mesh) => !mesh.visible)).toBeTrue();
      group.onBeforeRender(
        {} as never,
        {} as never,
        camera,
        group.geometry,
        material,
        sector.container,
      );
      expect(group.getVisibleAt(0)).toBe(x === 0);
      expect(group.getVisibleAt(1)).toBe(x === 25);
      expect(group.geometry.getAttribute("position")).toBe(position);
    }
    sector.dispose();
    expect(shadows.every((mesh) => !mesh.parent)).toBeTrue();
    expect(release).toHaveBeenCalledTimes(1);
    expect(releaseStreet).toHaveBeenCalledTimes(1);
    expect(dropBatch).toHaveBeenCalledTimes(1);
    expect(far.getAttribute("position")).toBe(near.getAttribute("position"));
    expect(far.index?.count).toBe(18);
  } finally {
    sector.dispose();
    near.dispose();
    far.dispose();
    material.dispose();
  }
});

it("joins only complete aligned foundation courses and keeps the top, corners and street detail", () => {
  const g = new BufferGeometry();
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [];
  // Faces arrive in palette order. The middle row uses a different stone.
  for (const row of [0, 2, 1]) {
    const low = row * 0.18,
      high = low + 0.17;
    positions.push(
      0,
      low,
      0,
      0.6,
      low,
      0,
      0.6,
      high,
      0,
      0,
      high,
      0,
      0,
      high,
      0,
      0.6,
      high,
      0,
      0.6,
      high,
      -0.3,
    );
    for (let i = 0; i < 7; i++) {
      normals.push(0, i < 4 ? 0 : 1, i < 4 ? 1 : 0);
      uv.push(((row % 2) + 0.5) / 64, 0.5);
    }
  }
  g.setAttribute(
    "position",
    new Int16BufferAttribute(
      positions.map((v) => Math.round(v * 32767)),
      3,
      true,
    ),
  );
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  const indices = [0, 7, 14].flatMap((k) =>
    [0, 1, 2, 0, 2, 3, 4, 5, 6].map((v) => k + v),
  );
  g.setIndex(indices);
  const local = new Matrix4();
  const shell = createStructureShell(g, local);
  expect(Array.from(shell!.index!.array)).toEqual([0, 1, 9, 0, 9, 10, 11, 12, 13]);
  expect(Array.from(g.index!.array)).toEqual(indices);
  expect(createStructureShell(g, local, "street")).toBeUndefined();
  const texcoords = g.getAttribute("uv");
  for (let i = 0; i < 21; i++) texcoords.setY(i, 0.25);
  expect(createStructureShell(g, local)).toBeUndefined();
  for (let i = 0; i < 21; i++) texcoords.setY(i, 0.5);
  // A sloping return makes the complete foundation ineligible.
  g.setIndex([...indices, 0, 1, 6]);
  expect(createStructureShell(g, local)).toBeUndefined();
  g.setIndex(indices);
  // Offset by less than a coarse footprint bin. The exact corner test must
  // preserve the exposed ledge even for a near match.
  for (let i = 14; i < 21; i++)
    g.getAttribute("position").setX(i, g.getAttribute("position").getX(i) + 1 / 32767);
  expect(createStructureShell(g, local)).toBeUndefined();
  g.setIndex(indices.slice(0, 18));
  expect(createStructureShell(g, local)).toBeUndefined();
  shell?.dispose();
  g.dispose();
});
