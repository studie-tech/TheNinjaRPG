import type { Material } from "three";
import {
  AlwaysStencilFunc,
  BackSide,
  BoxGeometry,
  Group,
  IncrementStencilOp,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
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

/** Resolve the player's depth failures once inside a volume enclosing the
 * traveller and held equipment. Back faces cover each sample once, even
 * with the camera inside the volume. The stencil holds the posed outline. */
export const createCharacterOcclusion = (actor: Group) => {
  const container = new Group(),
    material = new MeshBasicMaterial({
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
    volume = new Mesh(new BoxGeometry(6, 6, 6), material),
    originals = new Map<Material, Stencil>(),
    orders = new Map<Mesh, number>();
  volume.position.y = 0.9;
  volume.renderOrder = 45;
  container.matrixAutoUpdate = false;
  container.add(volume);
  let disposed = false;
  return {
    container,
    render: () => {
      if (disposed) return;
      actor.updateWorldMatrix(true, true);
      container.matrix.copy(actor.matrixWorld);
      container.matrixWorldNeedsUpdate = true;
      const visible = new Set<Mesh>(),
        activeMaterials = new Set<Material>();
      actor.traverseVisible((source) => {
        if (!(source instanceof Mesh) || !source.layers.mask) return;
        visible.add(source);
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
      volume.visible = visible.size > 0;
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
      orders.clear();
      originals.clear();
      volume.geometry.dispose();
      material.dispose();
    },
  };
};

type Stencil = Pick<
  Material,
  "stencilWrite" | "stencilRef" | "stencilFunc" | "stencilZPass" | "stencilZFail"
>;
