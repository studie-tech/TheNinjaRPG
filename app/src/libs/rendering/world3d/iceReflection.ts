import {
  HalfFloatType,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  type Scene,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { visibleWorldIce } from "@/libs/rendering/world3d/terrainMesh";
import type { WorldIceReflection } from "@/libs/rendering/world3d/terrainSurface";

/** Reflect the view about a horizontal sheet and replace the near plane with the ice. */
export const createIceCamera = () => {
  const perspective = new PerspectiveCamera();
  const orthographic = new OrthographicCamera();
  let camera: PerspectiveCamera | OrthographicCamera = perspective;
  perspective.userData.worldReflection = orthographic.userData.worldReflection = true;
  const view = new Vector3(),
    plane = new Plane(),
    clip = new Vector4(),
    corner = new Vector4();
  const matrix = new Matrix4();
  const update = (source: PerspectiveCamera | OrthographicCamera, height: number) => {
    camera = source instanceof OrthographicCamera ? orthographic : perspective;
    source.updateWorldMatrix(true, false);
    camera.position.setFromMatrixPosition(source.matrixWorld);
    if (camera.position.y <= height) return false;
    camera.position.y = height * 2 - camera.position.y;
    source.getWorldDirection(view);
    view.y *= -1;
    camera.up.setFromMatrixColumn(source.matrixWorld, 1);
    camera.up.y *= -1;
    camera.lookAt(view.add(camera.position));
    camera.near = source.near;
    camera.far = source.far;
    camera.layers.mask = source.layers.mask;
    camera.updateMatrixWorld();
    plane
      .setComponents(0, 1, 0, -height - 0.002)
      .applyMatrix4(camera.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    // Scale the oblique near plane to retain the farthest visible frustum corner.
    corner
      .set(Math.sign(clip.x), Math.sign(clip.y), 1, 1)
      .applyMatrix4(source.projectionMatrixInverse);
    const depth = clip.dot(corner);
    if (depth <= 1e-6) return false;
    clip.multiplyScalar(2 / depth);
    const projection = camera.projectionMatrix.copy(source.projectionMatrix);
    const e = projection.elements;
    e[2] = clip.x;
    e[6] = clip.y;
    // Replace row three with the clip plane minus row four for either projection.
    e[10] = clip.z - e[11];
    e[14] = clip.w - e[15];
    camera.projectionMatrixInverse.copy(projection).invert();
    matrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(projection)
      .multiply(camera.matrixWorldInverse);
    return true;
  };
  return {
    get camera() {
      return camera;
    },
    matrix,
    update,
  };
};

/** One linear render target for the dominant visible sheet. Never sample it while writing. */
export const createIceReflection = (renderer: WebGLRenderer, scene: Scene) => {
  const mirror = createIceCamera(),
    size = new Vector2();
  let target: WebGLRenderTarget | undefined;
  let result: WorldIceReflection | undefined;
  const dispose = () => {
    target?.dispose();
    target = undefined;
    result = undefined;
  };
  return {
    dispose,
    current: () => result,
    render: (source: PerspectiveCamera | OrthographicCamera | undefined) => {
      result = undefined;
      if (!source) return dispose();
      const sheet = visibleWorldIce(scene, source);
      if (!sheet || !mirror.update(source, sheet.height)) return;
      renderer.getDrawingBufferSize(size);
      const scale = Math.min(0.5, 1024 / Math.max(size.x, size.y));
      const width = Math.max(1, Math.floor(size.x * scale)),
        rows = Math.max(1, Math.floor(size.y * scale));
      target ??= new WebGLRenderTarget(width, rows, {
        type: renderer.extensions.has("EXT_color_buffer_float")
          ? HalfFloatType
          : UnsignedByteType,
      });
      target.setSize(width, rows);
      const previous = renderer.getRenderTarget();
      const { autoUpdate, needsUpdate } = renderer.shadowMap;
      try {
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.setRenderTarget(target);
        renderer.render(scene, mirror.camera);
        result = { texture: target.texture, matrix: mirror.matrix, ...sheet };
      } finally {
        renderer.setRenderTarget(previous);
        renderer.shadowMap.autoUpdate = autoUpdate;
        renderer.shadowMap.needsUpdate = needsUpdate;
      }
    },
  };
};
