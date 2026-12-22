import type { Material } from "three";
import {
  AlwaysStencilFunc,
  BackSide,
  BoxGeometry,
  EqualStencilFunc,
  GreaterDepth,
  Group,
  IncrementStencilOp,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  SkinnedMesh,
  ZeroStencilOp,
} from "three";

// Background (127) and visible foreground (255) agree in their low seven
// bits. A player fragment behind scenery increments 127 into the range
// 128–254. Saturation keeps a visible sample at 255 even behind another limb.
export const characterStencilClear = 0x7f;

/** Foreground pixels keep their own colour when the player mask draws behind them. */
export const markCharacterForeground = (paint: Material) => {
  paint.stencilWrite = true;
  paint.stencilRef = 0xff;
  paint.stencilFunc = AlwaysStencilFunc;
  paint.stencilZPass = ReplaceStencilOp;
};

// Combat uses an expanded back face of the posed body. Keep only the
// narrow strip outside the original silhouette and behind opaque geometry.
const createCombatRim = () => {
  const material = new MeshBasicMaterial({
    color: 0x9aeaff,
    transparent: true,
    opacity: 0.88,
    side: BackSide,
    depthFunc: GreaterDepth,
    depthWrite: false,
    toneMapped: false,
    stencilWrite: true,
    stencilRef: characterStencilClear,
    stencilFunc: EqualStencilFunc,
    stencilZPass: ZeroStencilOp,
  });
  const width = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rimWidth = width;
    shader.vertexShader =
      "uniform float rimWidth;\n" +
      shader.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
      // Back faces flip the transformed normal. Extrude in screen space
      // and reject shallow contact with the floor.
      vec2 edge = -transformedNormal.xy;
      mvPosition.xy += edge * rimWidth / max(0.35,length(edge));
      mvPosition.z += 0.05;
      gl_Position = projectionMatrix * mvPosition;`,
      );
  };
  return { material, width };
};

/** Travel fills the hidden silhouette inside a box. Combat draws only its outer edge. */
export const createCharacterOcclusion = (
  actor: Group,
  mode: "fill" | "rim" = "fill",
) => {
  const container = new Group(),
    rim = mode === "rim" ? createCombatRim() : undefined,
    material =
      rim?.material ??
      new MeshBasicMaterial({
        color: 0x8be4ff,
        opacity: 0.48,
        transparent: true,
        side: BackSide,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        stencilWrite: true,
        stencilRef: 0xff,
        stencilFuncMask: characterStencilClear,
        stencilFunc: NotEqualStencilFunc,
      }),
    volume = rim ? undefined : new Mesh(new BoxGeometry(6, 6, 6), material),
    originals = new Map<Material, Stencil>(),
    orders = new Map<Mesh, number>();
  let outline: SkinnedMesh | undefined;
  container.matrixAutoUpdate = false;
  if (volume) {
    volume.renderOrder = 45;
    volume.position.y = 0.9;
    container.add(volume);
  }
  const visible = new Set<Mesh>(),
    activeMaterials = new Set<Material>();
  let disposed = false;
  return {
    container,
    render: (pixelsPerMetre = 1) => {
      if (disposed) return;
      actor.updateWorldMatrix(true, true);
      if (volume) container.matrix.copy(actor.matrixWorld);
      if (outline) outline.visible = false;
      container.matrixWorldNeedsUpdate = true;
      visible.clear();
      activeMaterials.clear();
      actor.traverseVisible((source) => {
        if (!(source instanceof Mesh) || !source.layers.mask) return;
        visible.add(source);
        if (rim && source instanceof SkinnedMesh && source.name === "Body") {
          if (!outline) {
            outline = new SkinnedMesh(source.geometry, material);
            outline.matrixAutoUpdate = false;
            outline.frustumCulled = false;
            outline.renderOrder = 45;
            container.add(outline);
          }
          outline.visible = true;
          outline.geometry = source.geometry;
          outline.skeleton = source.skeleton;
          outline.bindMatrix.copy(source.bindMatrix);
          outline.matrix.copy(source.matrixWorld);
          outline.matrixWorldNeedsUpdate = true;
          rim.width.value = Math.min(0.038, 1.35 / pixelsPerMetre);
        }
        if (!orders.has(source)) orders.set(source, source.renderOrder);
        // World depth and grass coverage must be ready before the player.
        source.renderOrder = 5;
        for (const paint of Array.isArray(source.material)
          ? source.material
          : [source.material]) {
          activeMaterials.add(paint);
          if (!originals.has(paint)) {
            originals.set(paint, {
              stencilWrite: paint.stencilWrite,
              stencilRef: paint.stencilRef,
              stencilFunc: paint.stencilFunc,
              stencilZPass: paint.stencilZPass,
              stencilZFail: paint.stencilZFail,
            });
            markCharacterForeground(paint);
            paint.stencilZFail = IncrementStencilOp;
          }
        }
      });
      if (volume) volume.visible = visible.size > 0;
      for (const [source, order] of orders)
        if (!visible.has(source)) {
          source.renderOrder = order;
          orders.delete(source);
        }
      for (const [paint, value] of originals)
        if (!activeMaterials.has(paint)) {
          Object.assign(paint, value);
          originals.delete(paint);
        }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      container.removeFromParent();
      container.clear();
      for (const [source, order] of orders) source.renderOrder = order;
      for (const [paint, value] of originals) Object.assign(paint, value);
      visible.clear();
      activeMaterials.clear();
      orders.clear();
      originals.clear();
      volume?.geometry.dispose();
      material.dispose();
    },
  };
};

type Stencil = Pick<
  Material,
  "stencilWrite" | "stencilRef" | "stencilFunc" | "stencilZPass" | "stencilZFail"
>;
