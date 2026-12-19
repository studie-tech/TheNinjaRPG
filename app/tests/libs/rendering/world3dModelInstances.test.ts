import { expect, it } from "bun:test";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from "three";
import {
  instanceWorldModel,
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";

const fixture = (groundCover = false) => {
  const root = new Group();
  const geometry = new BoxGeometry(1, 2, 1);
  const material = new MeshStandardMaterial();
  root.add(new Mesh(geometry, material));
  const placements = [0, 1, 100].map((x) => new Matrix4().makeTranslation(x, 0, 0));
  const owner = instanceWorldModel(root, placements, 8, undefined, true, groundCover);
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

it("cuts only the intervening panel from a shared cell and keeps its collision and shadow", () => {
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
