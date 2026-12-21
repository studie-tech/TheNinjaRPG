import { expect, it } from "bun:test";
import {
  Box3,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  ShaderLib,
} from "three";
import {
  instanceWorldModel,
  WORLD_MODEL_RENDER_LAYER,
  WORLD_MODEL_SHADOW_LAYER,
} from "@/libs/rendering/world3d/modelInstances";
import { createWallDetail } from "@/libs/rendering/world3d/wallDetail";

it.each(["panel", "pier"] as const)(
  "keeps %s connectors, picking bounds and shadows while reducing distant detail",
  (kind) => {
    const root = new Group();
    const material = new MeshStandardMaterial({ vertexColors: true });
    const source = new BoxGeometry();
    source.setAttribute(
      "color",
      new Float32BufferAttribute(
        new Float32Array(source.attributes.position!.count * 3),
        3,
      ),
    );
    const part = new Mesh(source, material);
    part.scale.setScalar(1.13);
    part.position.y = 1.13;
    root.add(part);
    const batch = instanceWorldModel(
      root,
      [new Matrix4(), new Matrix4().makeTranslation(3, 0, 0)],
      12,
      undefined,
      true,
    );
    batch.container.position.x = 30;
    batch.container.updateMatrixWorld(true);
    const winter = kind === "panel";
    const detail = createWallDetail(kind, root, batch.container, winter);
    const meshes = batch.container.children.filter(
      (node): node is InstancedMesh => node instanceof InstancedMesh,
    );
    const colour = meshes.find((mesh) =>
      mesh.layers.isEnabled(WORLD_MODEL_RENDER_LAYER),
    )!;
    const shadow = meshes.find((mesh) =>
      mesh.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER),
    )!;
    const sun = new OrthographicCamera(-40, 40, 40, -40, 0.1, 100);
    sun.position.z = 10;
    sun.updateMatrixWorld();
    const view = new PerspectiveCamera(49, 1, 0.05, 180);
    const setView = (distance: number) => {
      view.position.set(30, 1, distance);
      view.updateMatrixWorld();
      batch.updateCulling(view, sun);
      detail?.update(view);
    };
    try {
      setView(30);
      expect(colour.count).toBe(2);
      const distant = colour.geometry;
      expect(distant).not.toBe(source);
      expect((distant.index?.count ?? Infinity) / 3).toBeLessThanOrEqual(
        kind === "panel" ? 74 : 34,
      );
      if (!(colour.material instanceof MeshStandardMaterial))
        throw new Error("Missing wall finish");
      const finish = colour.material;
      expect(finish).not.toBe(material);
      const shader = {
        vertexShader: ShaderLib.standard.vertexShader,
        fragmentShader: ShaderLib.standard.fragmentShader,
        uniforms: {} as Record<string, { value: unknown }>,
      };
      finish.onBeforeCompile(
        shader as Parameters<MeshStandardMaterial["onBeforeCompile"]>[0],
        {} as never,
      );
      expect(shader.uniforms.wallPier?.value).toBe(kind === "pier");
      expect(shader.uniforms.wallWinter?.value).toBe(winter);
      expect(shader.uniforms.worldTerrainSurface?.value).toBeNull();
      expect(shader.uniforms.worldCloudMask).toBeDefined();
      const frame = shader.uniforms.wallFrame?.value;
      if (!(frame instanceof Matrix4)) throw new Error("Missing wall frame");
      const matrix = new Matrix4();
      colour.getMatrixAt(0, matrix);
      expect(frame.elements).toEqual(part.matrix.elements);
      const bounds = new Box3()
        .setFromBufferAttribute(
          distant.getAttribute("position") as Float32BufferAttribute,
        )
        .applyMatrix4(matrix);
      expect(bounds.min.y).toBeCloseTo(0, 4);
      expect(bounds.max.y).toBeCloseTo(kind === "panel" ? 2.265 : 2.32, 4);
      expect(bounds.max.x).toBeCloseTo(kind === "panel" ? 0.56 : 0.34, 4);
      const shadowProfile = shadow.geometry;
      expect(shadowProfile).not.toBe(source);
      expect(shadowProfile.index!.count / 3).toBeLessThanOrEqual(28);
      for (const mesh of meshes.filter((mesh) => !mesh.visible))
        expect(mesh.geometry).toBe(source);
      setView(17);
      expect(colour.geometry).toBe(distant);
      setView(8);
      expect(colour.geometry).toBe(source);
      expect(colour.material).toBe(finish);
      expect(shadow.geometry).toBe(source);
      const reflection = view.clone();
      reflection.position.z = 30;
      reflection.userData.worldReflection = true;
      reflection.updateMatrixWorld();
      batch.updateCulling(reflection, sun);
      detail?.update(reflection);
      expect(colour.geometry).toBe(distant);
      expect(shadow.geometry).toBe(source);
      setView(17);
      expect(colour.geometry).toBe(source);
      setView(30);
      expect(colour.geometry).toBe(distant);
      expect(shadow.geometry).toBe(shadowProfile);
      // Switch only when the whole batch is small. A reflection inside
      // the return margin must not reset the main camera's choice.
      setView(60);
      expect(colour.geometry).toBe(distant);
      setView(70);
      const overview = colour.geometry;
      expect(overview).not.toBe(distant);
      expect(overview.index!.count / 3).toBe(kind === "panel" ? 34 : 18);
      expect(colour.material).toBe(finish);
      expect(shadow.geometry).toBe(shadowProfile);
      // The top bands retain the same eaves, angles, ridge and snow mask.
      const roofVertices = kind === "panel" ? 52 : 20;
      for (const name of ["position", "normal", "color"]) {
        const roof = distant.getAttribute(name).array.slice(-roofVertices * 3);
        expect(overview.getAttribute(name).array.slice(-roofVertices * 3)).toEqual(
          roof,
        );
      }
      reflection.position.z = 60;
      reflection.updateMatrixWorld();
      batch.updateCulling(reflection, sun);
      detail?.update(reflection);
      expect(colour.geometry).toBe(distant);
      setView(60);
      expect(colour.geometry).toBe(overview);
      setView(50);
      expect(colour.geometry).toBe(distant);
      // A section behind the view may still be a nearby caster.
      setView(-8);
      expect(colour.count).toBe(0);
      expect(shadow.count).toBe(2);
      expect(shadow.geometry).toBe(source);
      setView(-30);
      expect(shadow.geometry).toBe(shadowProfile);
      let released = 0;
      shadowProfile.addEventListener("dispose", () => released++);
      distant.addEventListener("dispose", () => released++);
      overview.addEventListener("dispose", () => released++);
      detail?.dispose();
      expect(released).toBe(3);
    } finally {
      batch.dispose();
      material.dispose();
      source.dispose();
    }
  },
);

it("culls individual props inside a single occupied cell for each camera without losing the source placements", () => {
  const root = new Group(),
    geometry = new BoxGeometry(),
    material = new MeshStandardMaterial();
  root.add(new Mesh(geometry, material));
  const matrices = [1, 7, 12].map((x) => new Matrix4().makeTranslation(x, 0, 0));
  const batch = instanceWorldModel(root, matrices, 16, 0.04, true, true);
  batch.container.position.set(50, 0, -12);
  batch.container.updateMatrixWorld(true);
  const meshes = batch.container.children.filter(
    (node): node is InstancedMesh => node instanceof InstancedMesh,
  );
  const colour = meshes.find((mesh) =>
    mesh.layers.isEnabled(WORLD_MODEL_RENDER_LAYER),
  )!;
  const shadow = meshes.find((mesh) =>
    mesh.layers.isEnabled(WORLD_MODEL_SHADOW_LAYER),
  )!;
  const view = new PerspectiveCamera(48, 1, 0.1, 100);
  const sun = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  sun.position.set(62, 0, -7);
  sun.updateMatrixWorld();
  const setView = (x: number, range: number) => {
    view.position.set(x, 0, -7);
    view.updateMatrixWorld();
    batch.updateCulling(view, sun, range);
  };
  try {
    setView(51, 30);
    expect(colour.count).toBe(1);
    expect(colour.instanceMatrix.array[12]).toBe(1);
    expect(shadow.count).toBe(1);
    expect(shadow.instanceMatrix.array[12]).toBe(12);
    setView(57, 30);
    expect(colour.count).toBe(1);
    expect(colour.instanceMatrix.array[12]).toBe(7);
    expect(shadow.instanceMatrix.array[12]).toBe(12);
    setView(57, 4);
    expect(colour.count).toBe(0);
    expect(shadow.count).toBe(0);
    setView(51, 30);
    expect(colour.count).toBe(1);
    expect(shadow.count).toBe(1);
    expect(meshes.find((mesh) => !mesh.visible)?.count).toBe(3);
  } finally {
    batch.dispose();
    geometry.dispose();
    material.dispose();
  }
});
