import { expect, it } from "bun:test";
import {
  Box3,
  BoxGeometry,
  DirectionalLight,
  Frustum,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  SphereGeometry,
  Vector3,
} from "three";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import {
  instanceWorldModel,
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";
import { acquirePlant } from "@/libs/rendering/world3d/plantGeometry";
import { scenerySilhouette } from "@/libs/rendering/world3d/scenerySilhouettes";
import { createWorldShadowCamera } from "@/libs/rendering/world3d/shadowCamera";

const fixture = (groundCover = false, compact: true | "solid" = true) => {
  const root = new Group();
  const geometry = new BoxGeometry(1, 2, 1);
  const material = new MeshStandardMaterial();
  root.add(new Mesh(geometry, material));
  const placements = [0, 1, 100].map((x) => new Matrix4().makeTranslation(x, 0, 0));
  const owner = instanceWorldModel(
    root,
    placements,
    8,
    undefined,
    compact,
    groundCover,
  );
  const meshes = owner.container.children.filter(
    (mesh): mesh is InstancedMesh => mesh instanceof InstancedMesh,
  );
  const cells = meshes.filter((mesh) => !mesh.visible);
  const colour = meshes.find((mesh) =>
    mesh.layers.isEnabled(WORLD_MODEL_RENDER_LAYER),
  )!;
  const shadow = meshes.find((mesh) =>
    mesh.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER),
  )!;
  const camera = (x: number) => {
    const result = new OrthographicCamera(-3, 3, 3, -3, 0.1, 40);
    result.position.set(x, 0, 10);
    result.lookAt(x, 0, 0);
    result.updateMatrixWorld(true);
    return result;
  };
  owner.container.updateWorldMatrix(true, true);
  return {
    owner,
    cells,
    colour,
    shadow,
    meshes,
    geometry,
    material,
    camera,
    dispose: () => {
      owner.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
};

it("keeps independent camera and shadow cell sets and uploads only a changed set", () => {
  const f = fixture();
  try {
    const camera = f.camera(0),
      shadow = f.camera(100);
    const initialVersion = f.colour.instanceMatrix.version;
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.count).toBe(2);
    expect(f.shadow.count).toBe(1);
    // Removing only the trailing cell keeps every remaining matrix in its existing GPU slot.
    expect(f.colour.instanceMatrix.version).toBe(initialVersion);
    expect(Array.from(f.colour.instanceMatrix.array.slice(0, 32))).toEqual(
      Array.from(f.cells[0]!.instanceMatrix.array),
    );
    expect(Array.from(f.shadow.instanceMatrix.array.slice(0, 16))).toEqual(
      Array.from(f.cells[1]!.instanceMatrix.array),
    );
    const colourVersion = f.colour.instanceMatrix.version;
    const shadowVersion = f.shadow.instanceMatrix.version;
    camera.position.x += 0.01;
    camera.updateMatrixWorld(true);
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.instanceMatrix.version).toBe(colourVersion);
    expect(f.shadow.instanceMatrix.version).toBe(shadowVersion);
    f.owner.updateCulling(f.camera(100), shadow);
    expect(f.colour.count).toBe(1);
    expect(f.colour.instanceMatrix.version).toBe(colourVersion + 1);
    expect(f.shadow.instanceMatrix.version).toBe(shadowVersion);
    f.owner.updateCulling(f.camera(50), shadow);
    expect(f.colour.count).toBe(0);
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.count).toBe(2);
    expect(f.colour.castShadow).toBe(false);
    expect(f.shadow.castShadow).toBe(true);
  } finally {
    f.dispose();
  }
});

it("filters rigid neighbours within a cell separately for colour, shadow and reflection", () => {
  const f = fixture();
  try {
    const view = f.camera(-3),
      mirror = f.camera(4),
      sun = f.camera(0);
    mirror.userData.worldReflection = true;
    const casters = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(
        mirror.projectionMatrix,
        mirror.matrixWorldInverse,
      ),
    );
    const draw = () => f.owner.updateCulling(view, sun, undefined, undefined, casters);
    draw();
    expect(f.colour.count).toBe(1);
    expect(f.colour.instanceMatrix.array[12]).toBe(0);
    expect(f.shadow.count).toBe(1);
    expect(f.shadow.instanceMatrix.array[12]).toBe(1);
    const version = f.shadow.instanceMatrix.version;
    f.owner.updateCulling(mirror, sun);
    expect(f.colour.count).toBe(1);
    expect(f.colour.instanceMatrix.array[12]).toBe(1);
    draw();
    expect(f.colour.instanceMatrix.array[12]).toBe(0);
    expect(f.shadow.instanceMatrix.version).toBe(version);
    for (const plane of casters.planes) plane.constant += 2;
    draw();
    expect(f.shadow.count).toBe(2);
    expect(f.cells[0]?.count).toBe(2);
  } finally {
    f.dispose();
  }
});

it("retains a nearby detail selector even outside the camera, including under a fixed sun", () => {
  const f = fixture();
  try {
    const view = new PerspectiveCamera(4, 1, 0.1, 100),
      sun = f.camera(-3);
    const draw = (z: number, radius: number) => {
      view.position.z = z;
      view.updateMatrixWorld(true);
      f.owner.updateCulling(view, sun, undefined, undefined, undefined, radius);
      return [f.colour.count, f.shadow.count];
    };
    expect(draw(2, 2)).toEqual([2, 2]);
    expect(draw(6, 2)).toEqual([1, 1]);
    expect(draw(6, 6)).toEqual([2, 2]);
    expect(draw(6, 0)).toEqual([1, 1]);
  } finally {
    f.dispose();
  }
});

it("removes empty clusters from each pass without losing their bounds or recovery", () => {
  const f = fixture(true);
  try {
    const view = f.camera(-100),
      sun = f.camera(100),
      bounds = f.colour.boundingBox!.clone();
    f.owner.updateCulling(view, sun);
    expect(f.colour.count).toBe(0);
    expect(f.colour.layers.mask).toBe(0);
    expect(f.colour.visible).toBeTrue();
    expect(f.colour.boundingBox).toEqual(bounds);
    expect(f.shadow.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)).toBeTrue();
    f.owner.updateCulling(f.camera(0), view);
    expect(f.colour.layers.isEnabled(WORLD_MODEL_RENDER_LAYER)).toBeTrue();
    expect(f.colour.count).toBe(2);
    expect(f.shadow.layers.mask).toBe(0);
    f.owner.updateCulling(view, sun);
    expect(f.shadow.count).toBe(1);
    expect(f.shadow.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER)).toBeTrue();
  } finally {
    f.dispose();
  }
});

it("keeps offscreen picking on its exact source cell and retains shared resources on disposal", () => {
  const f = fixture();
  try {
    f.owner.container.userData.locationId = "distant-grove";
    f.owner.updateCulling(f.camera(0), f.camera(0));
    const ray = new Raycaster(new Vector3(100, 0, 10), new Vector3(0, 0, -1));
    const hit = ray.intersectObject(f.owner.container, true)[0];
    expect(hit?.object).toBe(f.cells[1]);
    expect(hit?.instanceId).toBe(0);
    expect(hit?.object.parent?.userData.locationId).toBe("distant-grove");
    expect(f.colour.geometry).toBe(f.geometry);
    expect(f.shadow.geometry).toBe(f.geometry);
    let sharedDisposals = 0;
    f.geometry.addEventListener("dispose", () => sharedDisposals++);
    f.material.addEventListener("dispose", () => sharedDisposals++);
    const disposed = f.meshes.map((mesh) => {
      const state = { count: 0 };
      mesh.addEventListener("dispose", () => state.count++);
      return state;
    });
    f.owner.dispose();
    f.owner.dispose();
    f.owner.updateCulling(f.camera(100), f.camera(100));
    expect(disposed.map((state) => state.count)).toEqual(f.meshes.map(() => 1));
    expect(sharedDisposals).toBe(0);
  } finally {
    f.dispose();
  }
});

it("updates cell selection when a neighbouring sector moves without changing its local instance transforms", () => {
  const f = fixture();
  try {
    f.owner.container.position.set(17, 0, -12);
    f.owner.container.updateWorldMatrix(true, true);
    const camera = f.camera(17),
      shadow = f.camera(117);
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.count).toBe(2);
    expect(f.shadow.count).toBe(1);
    expect(Array.from(f.colour.instanceMatrix.array.slice(0, 32))).toEqual(
      Array.from(f.cells[0]!.instanceMatrix.array),
    );
    f.owner.container.position.x += 100;
    f.owner.container.updateWorldMatrix(true, true);
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.count).toBe(0);
    expect(f.shadow.count).toBe(2);
  } finally {
    f.dispose();
  }
});

it("retains independently sorted transparent cells", () => {
  const root = new Group();
  const geometry = new BoxGeometry(1, 2, 1);
  const material = new MeshStandardMaterial({ transparent: true, opacity: 0.5 });
  root.add(new Mesh(geometry, material));
  const owner = instanceWorldModel(
    root,
    [new Matrix4(), new Matrix4().makeTranslation(100, 0, 0)],
    8,
    undefined,
    true,
  );
  try {
    expect(owner.container.children).toHaveLength(2);
    for (const cell of owner.container.children) {
      expect(cell.visible).toBe(true);
      expect(cell.layers.mask).toBe(1);
    }
  } finally {
    owner.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it("keeps pending matrix uploads bounded until an offscreen pass is drawn again", () => {
  const f = fixture();
  try {
    for (let i = 0; i < 100; i++)
      f.owner.updateCulling(f.camera(i % 2 ? 0 : 100), f.camera(100));
    expect(f.colour.instanceMatrix.updateRanges).toHaveLength(1);
    expect(f.colour.instanceMatrix.updateRanges[0]).toEqual({ start: 0, count: 32 });
    expect(Array.from(f.colour.instanceMatrix.array.slice(0, 32))).toEqual(
      Array.from(f.cells[0]!.instanceMatrix.array),
    );
  } finally {
    f.dispose();
  }
});

it("limits ground cover for both passes as the viewer moves under a fixed sun", () => {
  const f = fixture(true);
  try {
    const view = new PerspectiveCamera(65, 1, 0.1, 240);
    const sun = f.camera(100);
    view.position.set(-10, 0, 0);
    view.lookAt(100, 0, 0);
    view.updateMatrixWorld(true);
    f.owner.updateCulling(view, sun, 20);
    expect(f.colour.count).toBe(2);
    expect(f.shadow.count).toBe(0);
    f.owner.updateCulling(view, sun, 120);
    expect(f.colour.count).toBe(3);
    expect(f.shadow.count).toBe(0);
    f.owner.updateCulling(view, sun, 160);
    expect(f.shadow.count).toBe(1);
    f.owner.updateCulling(view, sun, 20);
    view.position.x = 90;
    view.updateMatrixWorld(true);
    f.owner.updateCulling(view, sun, 20);
    expect(f.colour.count).toBe(1);
    expect(f.shadow.count).toBe(1);
    f.owner.updateCulling(f.camera(0), sun, 3);
    expect(f.colour.count).toBe(2);
    expect(f.shadow.count).toBe(1);
  } finally {
    f.dispose();
  }
});

it("keeps a solid wall visible and pickable between the player and camera", () => {
  const f = fixture(false, "solid");
  try {
    const camera = f.camera(-0.25);
    camera.userData.travelTarget = new Vector3(-0.25, 0, -2);
    f.owner.updateCulling(camera, f.camera(0));
    expect(f.colour.count).toBe(2);
    expect(f.shadow.count).toBe(2);
    const ray = new Raycaster(camera.position, new Vector3(0, 0, -1));
    ray.camera = camera;
    expect(ray.intersectObject(f.owner.container, true).length).toBeGreaterThan(0);
  } finally {
    f.dispose();
  }
});

it("cuts only the intervening prop from a shared cell and keeps its collision and shadow", () => {
  const f = fixture();
  try {
    const camera = f.camera(-0.25),
      shadow = f.camera(0);
    camera.userData.travelTarget = new Vector3(-0.25, 0, -2);
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.count).toBe(1);
    expect(f.colour.instanceMatrix.array[12]).toBe(1);
    expect(f.shadow.count).toBe(2);
    const ray = new Raycaster(camera.position, new Vector3(0, 0, -1));
    expect(ray.intersectObject(f.owner.container, true).length).toBeGreaterThan(0);
    ray.camera = camera;
    expect(ray.intersectObject(f.owner.container, true)).toHaveLength(0);
    delete camera.userData.travelTarget;
    f.owner.updateCulling(camera, shadow);
    expect(f.colour.count).toBe(2);
    expect(ray.intersectObject(f.owner.container, true).length).toBeGreaterThan(0);
  } finally {
    f.dispose();
  }
});

it("keeps the viewer's exit margin and picking mask while reflecting the full panel", () => {
  const f = fixture();
  try {
    const view = f.camera(-0.25),
      mirror = f.camera(-1.1),
      sun = f.camera(0);
    view.userData.travelTarget = new Vector3(-0.25, 0, -2);
    mirror.userData.worldReflection = true;
    f.owner.updateCulling(view, sun);
    expect(f.colour.count).toBe(1);
    f.owner.updateCulling(mirror, sun);
    expect(f.colour.count).toBe(2);
    const ray = new Raycaster(view.position, new Vector3(0, 0, -1));
    ray.camera = view;
    expect(ray.intersectObject(f.owner.container, true)).toHaveLength(0);
    for (const x of [-1.1, -1.25]) {
      view.position.x = view.userData.travelTarget.x = x;
      view.updateMatrixWorld(true);
      f.owner.updateCulling(view, sun);
      expect(f.colour.count).toBe(x === -1.1 ? 1 : 2);
    }
    expect(f.shadow.count).toBe(2);
  } finally {
    f.dispose();
  }
});

it("keeps ground cover return thresholds independent for matching view and reflection matrices", () => {
  const f = fixture(true);
  try {
    const view = new PerspectiveCamera(90, 1, 0.1, 120);
    view.position.z = 10;
    view.updateMatrixWorld(true);
    const mirror = view.clone(),
      sun = f.camera(0);
    mirror.userData.worldReflection = true;
    f.owner.updateCulling(view, sun, 58, 35);
    expect(f.colour.count).toBe(0);
    f.owner.updateCulling(mirror, sun, 58, 43);
    expect(f.colour.count).toBe(2);
    f.owner.updateCulling(view, sun, 58, 43);
    expect(f.colour.count).toBe(0);
    f.owner.updateCulling(view, sun, 58, 46);
    expect(f.colour.count).toBe(2);
    const map = f.camera(0);
    f.owner.updateCulling(map, sun, 20, 10);
    f.owner.updateCulling(mirror, sun, 20, 80);
    expect(f.colour.visible).toBeTrue();
    f.owner.updateCulling(map, sun, 20, 14);
    expect(f.colour.visible).toBeFalse();
  } finally {
    f.dispose();
  }
});

it("removes tiny ground-cover batches from orthographic overviews before they enter the draw list", () => {
  const f = fixture(true);
  try {
    const view = f.camera(0),
      sun = f.camera(100);
    f.owner.updateCulling(view, sun, 20, 10);
    expect(f.colour.visible).toBe(false);
    expect(f.shadow.visible).toBe(false);
    f.owner.updateCulling(view, sun, 20, 14);
    expect(f.colour.visible).toBe(false);
    f.owner.updateCulling(view, sun, 20, 17);
    expect(f.colour.visible).toBe(true);
    expect(f.colour.count).toBe(2);
    expect(f.shadow.visible).toBe(false);
    f.owner.updateCulling(view, sun, 58, 14);
    expect(f.colour.visible).toBe(true);
    expect(f.shadow.visible).toBe(true);
    expect(f.shadow.count).toBe(1);
    f.owner.updateCulling(view, sun, 20, 10);
    expect(f.cells.map((cell) => cell.count)).toEqual([2, 1]);
  } finally {
    f.dispose();
  }
});

it("partitions tree crowns by framebuffer size while keeping colour and shadow histories separate", async () => {
  const profile = "woodland.oak-green";
  const tree = acquirePlant(profile, 6.42, false);
  if (!tree?.distant) throw new Error("Missing oak");
  const source = (await tree.resource).scene;
  const far = tree.distant(),
    small = scenerySilhouette(profile, source);
  if (!small?.index) throw new Error("Missing oak silhouette");
  expect(small.index.count / 3).toBeLessThan(100);
  const owner = instanceWorldModel(
    source,
    [
      new Matrix4().makeTranslation(0, 0, -12),
      new Matrix4().makeTranslation(0, 0, -40),
      new Matrix4().makeTranslation(0, 0, -120),
    ],
    8,
    0.018,
    true,
    false,
    far,
    small,
  );
  try {
    owner.container.updateMatrixWorld(true);
    const meshes = owner.container.children.filter(
      (m): m is InstancedMesh => m instanceof InstancedMesh && m.visible,
    );
    const counts = (shadow = false) =>
      [source.geometry, far, small].map(
        (geometry) =>
          meshes.find(
            (mesh) => mesh.castShadow === shadow && mesh.geometry === geometry,
          )?.count,
      );
    const camera = new PerspectiveCamera(90, 1, 0.1, 220);
    camera.position.y = 3;
    camera.updateMatrixWorld(true);
    const sun = new OrthographicCamera(-12, 12, 12, -12, 0.1, 220);
    sun.updateMatrixWorld(true);
    owner.updateCulling(camera, sun, 58, 1500);
    expect(counts()).toEqual([2, 0, 1]);
    expect(counts(true)).toEqual([1, 1, 1]);
    // A sparse street view keeps the first crown detailed on screen
    // while drawing its shadow with the smaller mesh beyond the foreground.
    camera.position.z = 6;
    camera.updateMatrixWorld(true);
    owner.updateCulling(camera, sun, 20, 1500);
    expect(counts()).toEqual([1, 1, 1]);
    expect(counts(true)).toEqual([0, 2, 1]);
    camera.position.z = 0;
    camera.updateMatrixWorld(true);
    owner.updateCulling(camera, sun, 20, 1500);
    expect(counts(true)).toEqual([1, 1, 1]);
    owner.updateCulling(camera, sun, 58, 1200);
    expect(counts()).toEqual([1, 1, 1]);
    // A small change within the return band must not replace the buffer.
    const reduced = meshes.find((m) => m.geometry === far && !m.castShadow);
    const version = reduced?.instanceMatrix.version;
    owner.updateCulling(camera, sun, 58, 1500);
    expect(counts()).toEqual([1, 1, 1]);
    expect(reduced?.instanceMatrix.version).toBe(version);
    owner.updateCulling(camera, sun, 58, 1700);
    expect(counts()).toEqual([2, 0, 1]);
    const mirror = camera.clone();
    mirror.userData.worldReflection = true;
    const casters = counts(true);
    owner.updateCulling(mirror, sun, 20, 175);
    expect(counts()).toEqual([0, 0, 3]);
    owner.updateCulling(mirror, sun, 20, 350);
    expect(counts()).toEqual([0, 1, 2]);
    expect(counts(true)).toEqual(casters);
    owner.updateCulling(camera, sun, 58, 1700);
    expect(counts()).toEqual([2, 0, 1]);
    camera.position.z = 75;
    camera.updateMatrixWorld(true);
    owner.updateCulling(camera, sun, 20, 500);
    expect(counts()).toEqual([0, 0, 3]);
    expect(counts(true)).toEqual([0, 0, 3]);
    for (const mesh of meshes) if (!mesh.count) expect(mesh.layers.mask).toBe(0);
    // The projected height is constant on an orthographic map. A quality
    // change with the same camera must still update every instance.
    const map = new OrthographicCamera(-12, 12, 12, -12, 0.1, 220);
    map.updateMatrixWorld(true);
    owner.updateCulling(map, sun, 20, 228);
    expect(counts()).toEqual([0, 0, 3]);
    owner.updateCulling(map, sun, 58, 228);
    expect(counts()).toEqual([0, 3, 0]);
  } finally {
    owner.dispose();
    tree.release();
  }
});

it.each([
  ["cactus.barrel-dry", 1, 56],
  ["cactus.cluster-dry", 3, 126],
] as const)(
  "keeps %s crowned and grounded as the render target shrinks",
  async (id, flowers, budget) => {
    const plant = acquirePlant(id, 1.7, false);
    if (!plant) throw new Error("Missing barrel cactus");
    const source = (await plant.resource).scene;
    const small = scenerySilhouette(id, source);
    if (!small?.index) throw new Error("Missing barrel silhouette");
    expect(small.index.count / 3).toBeLessThanOrEqual(budget);
    const position = small.getAttribute("position");
    const color = small.getAttribute("color");
    let crowns = 0;
    for (let i = 0; i < position.count; i++) {
      if (color.getX(i) === 1 && color.getY(i) > 0.5) {
        crowns++;
        expect(position.getY(i)).toBeGreaterThan(0.75);
      }
    }
    expect(crowns).toBe(flowers);
    small.computeBoundingBox();
    const bounds = source.geometry.boundingBox;
    if (!small.boundingBox || !bounds) throw new Error("Missing cactus bounds");
    expect(small.boundingBox.min.y).toBeCloseTo(bounds.min.y, 1);
    expect(small.boundingBox.max.y).toBeCloseTo(bounds.max.y, 1);
    const owner = instanceWorldModel(
      source,
      [new Matrix4().makeTranslation(0, 0, -12)],
      20,
      undefined,
      true,
      true,
      undefined,
      small,
    );
    try {
      owner.container.updateMatrixWorld(true);
      const camera = new PerspectiveCamera(60, 1, 0.1, 100);
      camera.updateMatrixWorld(true);
      const drawn = (height: number) => {
        owner.updateCulling(camera, camera, 20, height);
        return owner.container.children
          .filter(
            (m): m is InstancedMesh =>
              m instanceof InstancedMesh &&
              m.visible &&
              m.layers.isEnabled(WORLD_MODEL_RENDER_LAYER),
          )
          .filter((m) => m.count > 0)
          .map((m) => m.geometry.id);
      };
      expect(drawn(600)).toEqual([source.geometry.id]);
      expect(drawn(224)).toEqual([small.id]);
      expect(drawn(36)).toEqual([]);
      expect(drawn(600)).toEqual([source.geometry.id]);
    } finally {
      owner.dispose();
      plant.release();
    }
  },
);

it("updates ground shadows when the receiver region changes inside a stationary light", () => {
  const f = fixture(true);
  try {
    // The projected span is 5 pixels, inside the shadow's return margin.
    const view = new PerspectiveCamera(90, 1, 0.1, 40);
    view.position.z = 10;
    view.updateMatrixWorld(true);
    const sun = f.camera(0);
    const receiver = f.camera(100);
    const casters = new Frustum().setFromProjectionMatrix(
      receiver.projectionMatrix.clone().multiply(receiver.matrixWorldInverse),
    );
    f.owner.updateCulling(view, sun, 58, 50);
    expect(f.shadow.count).toBe(2);
    f.owner.updateCulling(view, sun, 58, 50, casters);
    expect(f.shadow.count).toBe(0);
    expect(f.colour.count).toBe(2);
    expect(f.cells.map((cell) => cell.count)).toEqual([2, 1]);
    for (const plane of casters.planes) plane.constant += 120;
    f.owner.updateCulling(view, sun, 58, 50, casters);
    expect(f.shadow.count).toBe(2);
  } finally {
    f.dispose();
  }
});

it("trims only trees whose wind-swept crowns cannot shade the view", () => {
  const tree = (width: number) => new BoxGeometry(width, 4, 1).translate(0, 2, 0);
  const source = new Mesh(tree(1), new MeshStandardMaterial());
  const owner = instanceWorldModel(
    source,
    [-8, -4.5, 0, 6].map((x) => new Matrix4().makeTranslation(x, 0, 0)),
    16,
    0.1,
    true,
    false,
    tree(1.5),
    tree(2),
  );
  const view = new OrthographicCamera(-3, 3, 8, -8, 0.1, 100);
  view.position.set(40, 0, 15);
  const light = new DirectionalLight();
  light.position.set(1, 1, 0);
  light.shadow.mapSize.set(2048, 2048);
  const bounds = new Box3(new Vector3(-100, -2, -100), new Vector3(100, 8, 100));
  const fit = createWorldShadowCamera(),
    casters = new Frustum();
  const roots = (shadow: boolean) =>
    owner.container.children.flatMap((part) =>
      part instanceof InstancedMesh && part.visible && part.castShadow === shadow
        ? Array.from(
            { length: part.count },
            (_, i) => part.instanceMatrix.array[i * 16 + 12],
          )
        : [],
    );
  try {
    owner.container.position.x = 40;
    owner.container.updateMatrixWorld(true);
    expect(fit(view, light, bounds, casters)).toBe(true);
    const sun = light.shadow.camera;
    owner.updateCulling(view, sun, 58, 800);
    expect(roots(true)).toEqual([-8, -4.5, 0, 6]);
    // At the left edge only the widest LOD at full bend can overlap.
    // The tree on the right is out of frame but throws its shadow left.
    owner.updateCulling(view, sun, 58, 800, casters);
    expect(roots(false)).toEqual([0]);
    expect(roots(true)).toEqual([-4.5, 0, 6]);
    // Keep the projection fixed while opening the receiver filter in place.
    for (const plane of casters.planes) plane.constant += 8;
    owner.updateCulling(view, sun, 58, 800, casters);
    expect(roots(true)).toEqual([-8, -4.5, 0, 6]);
    expect(fit(view, light, bounds, casters)).toBe(true);
    owner.updateCulling(view, sun, 58, 800, casters);
    expect(roots(true)).toEqual([-4.5, 0, 6]);
    const mirror = view.clone();
    mirror.userData.worldReflection = true;
    owner.updateCulling(mirror, sun, 58, 800);
    expect(roots(true)).toEqual([-4.5, 0, 6]);
    owner.updateCulling(view, sun, 58, 800);
    expect(roots(true)).toEqual([-8, -4.5, 0, 6]);
    view.position.x -= 7;
    expect(fit(view, light, bounds, casters)).toBe(true);
    owner.updateCulling(view, sun, 58, 800, casters);
    expect(roots(true)).toEqual([-8, -4.5, 0]);
    owner.container.position.x -= 7;
    owner.container.updateMatrixWorld(true);
    owner.updateCulling(view, sun, 58, 800, casters);
    expect(roots(true)).toEqual([-4.5, 0, 6]);
  } finally {
    owner.dispose();
    source.geometry.dispose();
    source.material.dispose();
  }
});

it("keeps camera clearance and the sun's offscreen caster for a tiny cactus in a mixed cell", async () => {
  const id = "cactus.saguaro-dry";
  const plant = acquirePlant(id, 2.38, false);
  if (!plant) throw new Error("Missing cactus");
  const source = (await plant.resource).scene,
    small = scenerySilhouette(id, source);
  if (!small?.index) throw new Error("Missing small cactus");
  expect(small.index.count / 3).toBeLessThan(80);
  const owner = instanceWorldModel(
    source,
    [
      new Matrix4().makeTranslation(0, 0, -3),
      new Matrix4().makeTranslation(0, 0, -60),
      new Matrix4().makeTranslation(35, 0, -60),
    ],
    80,
    undefined,
    true,
    false,
    undefined,
    small,
  );
  try {
    owner.container.updateMatrixWorld(true);
    const camera = new PerspectiveCamera(45, 1, 0.1, 125);
    camera.position.y = 1;
    camera.userData.travelTarget = new Vector3(0, 1, -7);
    camera.updateMatrixWorld(true);
    const light = new OrthographicCamera(-45, 45, 20, -20, 0.1, 125);
    light.updateMatrixWorld(true);
    const meshes = owner.container.children.filter(
      (m): m is InstancedMesh => m instanceof InstancedMesh,
    );
    const counts = () => meshes.filter((m) => m.visible).map((m) => m.count);
    owner.updateCulling(camera, light, 20, 360);
    expect(counts()).toEqual([0, 1, 1, 2]);
    expect(meshes.find((m) => !m.visible)?.count).toBe(3);
    delete camera.userData.travelTarget;
    owner.updateCulling(camera, light, 20, 360);
    expect(counts()).toEqual([1, 1, 1, 2]);
    owner.updateCulling(camera, light, 20, 1300);
    expect(counts()).toEqual([2, 0, 3, 0]);
  } finally {
    owner.dispose();
    plant.release();
  }
});

it("removes subpixel ground cover without dropping the other visible patches in its cell", () => {
  const geometry = new BoxGeometry(1, 0.08, 1);
  const material = new MeshStandardMaterial();
  const owner = instanceWorldModel(
    new Mesh(geometry, material),
    [new Matrix4().makeTranslation(0, 0, -4), new Matrix4().makeTranslation(0, 0, -15)],
    24,
    0,
    true,
    true,
  );
  try {
    owner.container.updateMatrixWorld(true);
    const camera = new PerspectiveCamera(90, 1, 0.1, 70);
    camera.updateMatrixWorld(true);
    const count = () =>
      owner.container.children
        .filter((m): m is InstancedMesh => m instanceof InstancedMesh && m.visible)
        .map((m) => m.count);
    owner.updateCulling(camera, camera, 58, 210);
    expect(count()).toEqual([1, 1]);
    owner.updateCulling(camera, camera, 58, 560);
    expect(count()).toEqual([2, 2]);
  } finally {
    owner.dispose();
    material.dispose();
    geometry.dispose();
  }
});

it("adds bounded shoots to the dense colour pass while keeping source roots and shadows stable", () => {
  const mesh = new Mesh(new BoxGeometry(1, 0.5, 1), new MeshStandardMaterial());
  const roots = [4, 10, 19].map((z) => new Matrix4().makeTranslation(0, 0, -z));
  const shade = createFoundationShade([], new Vector3());
  if (!shade) throw new Error("Missing field");
  shade.addContact(-3, -2, 0, 0.6, 0.6);
  shade.addContact(3, -13, 0, 0.6, 0.6);
  const contactAt = (x: number, z: number) => {
    const { data, width, height } = shade.contactTexture()!.image;
    const i = Math.floor((x - shade.bounds.x) * shade.bounds.z * width);
    const j = Math.floor((z - shade.bounds.y) * shade.bounds.w * height);
    return data![j * width + i];
  };
  let made = 0;
  const owner = instanceWorldModel(
    mesh,
    roots,
    8,
    0,
    true,
    true,
    undefined,
    undefined,
    {
      range: 58,
      capacity: 3,
      patch: shade.createPatch(),
      shoots(root) {
        made++;
        return [-0.25, 0.25].map((x) =>
          root.clone().multiply(new Matrix4().makeTranslation(x, 0, 0)),
        );
      },
    },
  );
  try {
    const view = new PerspectiveCamera(90, 1, 0.1, 80);
    const mirror = view.clone();
    mirror.userData.worldReflection = true;
    const sun = view.clone();
    owner.container.updateMatrixWorld(true);
    const parts = owner.container.children.filter(
      (m): m is InstancedMesh => m instanceof InstancedMesh,
    );
    const [main, shadow] = parts.filter((m) => m.visible);
    const depths = () =>
      Array.from(
        { length: main!.count },
        (_, i) => main!.instanceMatrix.array[i * 16 + 14],
      );
    owner.updateCulling(view, sun, 20, 800);
    expect(made).toBe(0);
    expect(shade.texture.image.data).toBeNull();
    expect(contactAt(-0.25, -4)).toBe(0);
    expect(depths()).toEqual([-4, -10, -19]);
    owner.updateCulling(view, sun, 58, 800);
    expect(depths()).toEqual([-4, -4, -4, -10, -10, -19]);
    expect(made).toBe(2);
    expect(shadow!.count).toBe(3);
    expect(contactAt(-0.25, -4)).toBeGreaterThan(70);
    // Air between the blades leaves a tuft lighter than a solid trunk.
    expect(contactAt(-0.25, -4)).toBeLessThan(contactAt(-3, -2)!);
    expect(contactAt(-0.25, -10)).toBeGreaterThan(70);
    expect(contactAt(0.25, -10)).toBe(0);
    const revision = shade.texture.version;
    const version = main!.instanceMatrix.version;
    view.position.x = 0.01;
    view.updateMatrixWorld(true);
    owner.updateCulling(view, sun, 58, 800);
    expect(main!.instanceMatrix.version).toBe(version);
    owner.updateCulling(mirror, sun, 58, 800);
    expect(depths()).toEqual([-4, -10, -19]);
    expect(contactAt(-0.25, -10)).toBeGreaterThan(70);
    expect(shade.texture.version).toBe(revision);
    owner.updateCulling(view, sun, 58, 800);
    const overview = new OrthographicCamera(-300, 300, 300, -300, 0.1, 80);
    owner.updateCulling(overview, sun, 58, 128);
    expect(contactAt(-0.25, -10)).toBe(0);
    owner.updateCulling(view, sun, 58, 800);
    expect(contactAt(-0.25, -10)).toBeGreaterThan(70);
    owner.updateCulling(view, sun, 58, 400);
    expect(contactAt(-0.25, -10)).toBe(0);
    expect(depths()).toEqual([-4, -4, -4, -10, -19]);
    owner.updateCulling(view, sun, 58, 800);
    expect(depths()).toEqual([-4, -4, -4, -10, -10, -19]);
    owner.updateCulling(view, sun, 34, 800);
    expect(contactAt(-0.25, -4)).toBe(0);
    expect(contactAt(-3, -2)).toBeGreaterThan(60);
    expect(depths()).toEqual([-4, -10, -19]);
    expect(made).toBe(2);
    expect(parts.filter((m) => !m.visible).reduce((n, m) => n + m.count, 0)).toBe(3);
  } finally {
    shade.texture.dispose();
    owner.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("keeps the largest outer clumps in source order with the same silhouettes for shadows", async () => {
  const id = "cactus.cluster-dry";
  const plant = acquirePlant(id, 1.8, false);
  if (!plant) throw new Error("Missing cactus");
  const source = (await plant.resource).scene;
  const small = scenerySilhouette(id, source);
  if (!small?.index) throw new Error("Missing cluster silhouette");
  const roots = [31, 26, 29, 27].map((z) => new Matrix4().makeTranslation(0, 0, -z));
  const owner = instanceWorldModel(
    source,
    roots,
    16,
    undefined,
    true,
    "prominent",
    undefined,
    small,
  );
  try {
    owner.container.updateMatrixWorld(true);
    const camera = new PerspectiveCamera(90, 1, 0.1, 80);
    camera.updateMatrixWorld(true);
    const other = camera.clone(),
      mirror = camera.clone();
    mirror.userData.worldReflection = true;
    const meshes = owner.container.children.filter(
      (part): part is InstancedMesh => part instanceof InstancedMesh && part.visible,
    );
    const profile = meshes.find((m) => m.geometry === small && !m.castShadow)!;
    const caster = meshes.find((m) => m.geometry === small && m.castShadow)!;
    const depths = (m: InstancedMesh) =>
      Array.from({ length: m.count }, (_, i) => m.instanceMatrix.array[i * 16 + 14]);
    const draw = (view: PerspectiveCamera, height: number) => {
      owner.updateCulling(view, camera, 20, height);
      return depths(profile);
    };
    expect(draw(camera, 1800)).toEqual([-26, -29, -27]);
    expect(depths(caster)).toEqual(depths(profile));
    expect((profile.count * small.index.count) / 3).toBeLessThanOrEqual(384);
    expect(
      meshes.filter((m) => m.geometry !== small).every((m) => m.count === 0),
    ).toBeTrue();
    const version = profile.instanceMatrix.version;
    camera.position.x = 0.01;
    camera.updateMatrixWorld(true);
    expect(draw(camera, 1800)).toEqual([-26, -29, -27]);
    expect(profile.instanceMatrix.version).toBe(version);
    expect(draw(mirror, 1800)).toEqual([]);
    expect(draw(camera, 1800)).toEqual([-26, -29, -27]);
    expect(draw(camera, 240)).toEqual([]);
    expect(draw(other, 1800)).toEqual([-26, -29, -27]);
  } finally {
    owner.dispose();
    plant.release();
  }
});

it("charges an outer cell to the small mesh even if its box reaches inside the cover range", () => {
  const source = new Mesh(new SphereGeometry(1, 20, 20), new MeshStandardMaterial());
  const small = new BoxGeometry();
  const owner = instanceWorldModel(
    source,
    [new Matrix4()],
    16,
    undefined,
    true,
    "prominent",
    undefined,
    small,
  );
  try {
    owner.container.updateMatrixWorld(true);
    const camera = new PerspectiveCamera(90, 1, 0.1, 80);
    camera.position.set(1, 1, 1).setLength(21.4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const other = camera.clone();
    const count = (view: PerspectiveCamera, height: number) => {
      owner.updateCulling(view, camera, 20, height);
      const parts = owner.container.children.filter(
        (m): m is InstancedMesh =>
          m instanceof InstancedMesh && m.visible && !m.castShadow,
      );
      return parts.map((m) => m.count);
    };
    expect(count(camera, 900)).toEqual([0, 1]);
    expect(count(camera, 760)).toEqual([0, 1]);
    expect(count(other, 760)).toEqual([0, 0]);
    expect(count(camera, 760)).toEqual([0, 1]);
    expect(count(camera, 680)).toEqual([0, 0]);
  } finally {
    owner.dispose();
    source.geometry.dispose();
    source.material.dispose();
  }
});
