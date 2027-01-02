import type {
  BufferAttribute,
  BufferGeometry,
  InterleavedBufferAttribute,
} from "three";
import type { GLTFLoaderPlugin, GLTFParser } from "three/addons/loaders/GLTFLoader.js";

/** Keep the combined weight sum when the loader normalizes its primary four influences. */
export const preserveModelSkinWeights = (parser: GLTFParser): GLTFLoaderPlugin => {
  const weights = new Map<
    BufferGeometry,
    BufferAttribute | InterleavedBufferAttribute
  >();
  const definition = parser.json as {
    meshes?: { primitives: { attributes: Record<string, number> }[] }[];
  };
  return {
    name: "CharacterSkinWeights",
    beforeRoot: async () => {
      await Promise.all(
        (definition.meshes ?? []).map(async ({ primitives }) => {
          if (
            primitives.some(
              ({ attributes }) => "WEIGHTS_2" in attributes || "JOINTS_2" in attributes,
            )
          )
            throw new Error("Character models support at most eight skin influences");
          if (
            !primitives.some(
              ({ attributes }) => "WEIGHTS_1" in attributes || "JOINTS_1" in attributes,
            )
          )
            return;
          const geometries = await parser.loadGeometries(primitives);
          for (const geometry of geometries) {
            if (
              !geometry.hasAttribute("weights_1") &&
              !geometry.hasAttribute("joints_1")
            )
              continue;
            const primary = geometry.getAttribute("skinWeight");
            if (
              !primary ||
              !geometry.hasAttribute("joints_1") ||
              !geometry.hasAttribute("weights_1")
            )
              throw new Error("Character additional skin weights are incomplete");
            if (!weights.has(geometry)) weights.set(geometry, primary.clone());
          }
        }),
      );
    },
    afterRoot: () => {
      for (const [geometry, primary] of weights)
        geometry.setAttribute("skinWeight", primary);
      weights.clear();
      return null;
    },
  };
};
