import { type Texture, TextureLoader } from "three";
import type { GLTFLoaderPlugin, GLTFParser } from "three/addons/loaders/GLTFLoader.js";
import {
  acquireModelTexture,
  type ModelTextureReference,
} from "@/libs/rendering/world3d/modelTextures";

/** Resolve only declared hash-addressed images; arbitrary external glTF dependencies stay forbidden. */
export const createModelTexturePlugin = (
  references: readonly ModelTextureReference[],
  signal: AbortSignal,
) => {
  const leases: ReturnType<typeof acquireModelTexture>[] = [];
  const ready = new Map<string, Texture<HTMLImageElement>>();
  const owned = new Set<Texture>();
  const byHash = new Map(references.map((reference) => [reference.sha256, reference]));
  if (references.length > 16 || byHash.size !== references.length)
    throw new Error("World model texture references are invalid");
  return {
    register: (parser: GLTFParser): GLTFLoaderPlugin => {
      const definition = parser.json as {
        images?: { uri?: string; mimeType?: string }[];
        textures?: { source?: number }[];
      };
      const loader = new TextureLoader();
      loader.load = (url, onLoad) => {
        const source = ready.get(url);
        if (!source) throw new Error("World texture was not verified");
        const texture = source.clone();
        owned.add(texture);
        onLoad?.(texture);
        return texture;
      };
      return {
        name: "WorldModelTextures",
        beforeRoot: async () => {
          const needed = new Map<string, ModelTextureReference>();
          for (const image of definition.images ?? []) {
            if (!image.uri || image.uri.startsWith("data:")) continue;
            const hash = /^model-texture:([a-f0-9]{64})$/.exec(image.uri)?.[1];
            const reference = hash && byHash.get(hash);
            if (!reference || image.mimeType !== "image/png")
              throw new Error("World model contains an undeclared image dependency");
            needed.set(image.uri, reference);
          }
          await Promise.all(
            [...needed].map(async ([uri, reference]) => {
              const lease = acquireModelTexture(reference);
              leases.push(lease);
              ready.set(uri, await lease.resource);
            }),
          );
          signal.throwIfAborted();
        },
        loadTexture: (index) => {
          const sourceIndex = definition.textures?.[index]?.source;
          const source =
            sourceIndex === undefined ? undefined : definition.images?.[sourceIndex];
          if (sourceIndex === undefined || !source?.uri?.startsWith("model-texture:"))
            return null;
          return parser.loadTextureImage(index, sourceIndex, loader);
        },
      };
    },
    dispose: (disposedTextures?: ReadonlySet<Texture>) => {
      for (const texture of owned)
        if (!disposedTextures?.has(texture)) texture.dispose();
      for (const lease of leases) lease.release();
      owned.clear();
      leases.length = 0;
      ready.clear();
    },
  };
};
