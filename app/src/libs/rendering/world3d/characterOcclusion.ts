import type { Material } from "three";
import {
  AlwaysStencilFunc,
  GreaterDepth,
  Group,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  SkinnedMesh,
} from "three";
import { extendCharacterSkinShader } from "@/libs/rendering/world3d/characterSkinning";

/** Reveal only occluded parts of the player in a stencil-enabled scene, sharing its real posed geometry and skeleton. */
export const createCharacterOcclusion = (actor: Group) => {
  const container = new Group(),
    material = new MeshBasicMaterial({
      color: 0x8be4ff,
      opacity: 0.48,
      transparent: true,
      depthFunc: GreaterDepth,
      depthWrite: false,
      toneMapped: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: NotEqualStencilFunc,
      // Mark the first hidden surface so overlapping hair, clothing and
      // skin blend only once per sample, regardless of mesh order.
      stencilZPass: ReplaceStencilOp,
    }),
    paints = new Map<string, MeshBasicMaterial>([["false/false/false", material]]),
    parts = new Map<Mesh, Mesh>(),
    originals = new Map<
      Material,
      {
        write: boolean;
        ref: number;
        func: Material["stencilFunc"];
        zPass: Material["stencilZPass"];
      }
    >(),
    orders = new Map<Mesh, number>();
  const restore = (
    paint: Material,
    value: {
      write: boolean;
      ref: number;
      func: Material["stencilFunc"];
      zPass: Material["stencilZPass"];
    },
  ) => {
    paint.stencilWrite = value.write;
    paint.stencilRef = value.ref;
    paint.stencilFunc = value.func;
    paint.stencilZPass = value.zPass;
  };
  let disposed = false;
  return {
    container,
    render: () => {
      if (disposed) return;
      actor.updateWorldMatrix(true, true);
      const visible = new Set<Mesh>(),
        activeMaterials = new Set<Material>();
      actor.traverseVisible((source) => {
        if (!(source instanceof Mesh)) return;
        visible.add(source);
        if (!orders.has(source)) orders.set(source, source.renderOrder);
        // Opaque world geometry writes depth first; only visible player fragments mark the stencil.
        source.renderOrder = 5;
        for (const paint of Array.isArray(source.material)
          ? source.material
          : [source.material]) {
          activeMaterials.add(paint);
          if (!originals.has(paint))
            originals.set(paint, {
              write: paint.stencilWrite,
              ref: paint.stencilRef,
              func: paint.stencilFunc,
              zPass: paint.stencilZPass,
            });
          paint.stencilWrite = true;
          paint.stencilRef = 1;
          paint.stencilFunc = AlwaysStencilFunc;
          paint.stencilZPass = ReplaceStencilOp;
        }
        let mesh = parts.get(source);
        if (!mesh) {
          const extra = source.geometry.hasAttribute("skinWeight1"),
            floor = source.geometry.hasAttribute("_cloth_floor"),
            compact =
              source instanceof SkinnedMesh &&
              source.geometry.getAttribute("skinWeight")?.itemSize <= 2,
            key = `${extra}/${floor}/${compact}`;
          let paint = paints.get(key);
          if (!paint) {
            paint = material.clone();
            paint.onBeforeCompile = (shader) =>
              extendCharacterSkinShader(shader, { extra, floor, compact });
            paint.customProgramCacheKey = () => `character-occlusion/${key}`;
            paints.set(key, paint);
          }
          if (source instanceof SkinnedMesh) {
            const skin = new SkinnedMesh(source.geometry, paint);
            skin.skeleton = source.skeleton;
            skin.applyBoneTransform = source.applyBoneTransform;
            skin.bindMode = source.bindMode;
            skin.bindMatrix.copy(source.bindMatrix);
            mesh = skin;
          } else mesh = new Mesh(source.geometry, paint);
          mesh.matrixAutoUpdate = false;
          mesh.frustumCulled = false;
          mesh.renderOrder = 45;
          parts.set(source, mesh);
          container.add(mesh);
        }
        mesh.matrix.copy(source.matrixWorld);
      });
      for (const [source, mesh] of parts)
        if (!visible.has(source)) {
          mesh.removeFromParent();
          parts.delete(source);
        }
      for (const [source, order] of orders)
        if (!visible.has(source)) {
          source.renderOrder = order;
          orders.delete(source);
        }
      for (const [paint, value] of originals)
        if (!activeMaterials.has(paint)) {
          restore(paint, value);
          originals.delete(paint);
        }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      container.removeFromParent();
      container.clear();
      parts.clear();
      for (const [source, order] of orders) source.renderOrder = order;
      for (const [paint, value] of originals) restore(paint, value);
      orders.clear();
      originals.clear();
      for (const paint of paints.values()) paint.dispose();
    },
  };
};
