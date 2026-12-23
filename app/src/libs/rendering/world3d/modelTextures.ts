import { type Texture, TextureLoader } from "three";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import {
  readModelTexture,
  type WorldMediaReference,
} from "@/libs/rendering/world3d/mediaResource";
import { withAbortTimeout } from "@/utils/http";

const sharedSources = new WeakSet<Texture["source"]>();
const images = createLeaseCache({
  load: (key: string) =>
    withAbortTimeout(async (signal) => {
      const reference = JSON.parse(key) as ModelTextureReference;
      const { bytes, type } = await readModelTexture(reference, signal);
      const url = URL.createObjectURL(new Blob([bytes], { type }));
      let texture: Texture<HTMLImageElement> | undefined;
      try {
        // HTML image decoding also supports browsers where ImageBitmap cannot decode glTF textures.
        texture = await new TextureLoader().loadAsync(url);
        signal.throwIfAborted();
        if (
          texture.image.width !== reference.width ||
          texture.image.height !== reference.height
        )
          throw new Error("World texture decoded dimensions are invalid");
        sharedSources.add(texture.source);
        return texture;
      } catch (error) {
        texture?.dispose();
        throw error;
      } finally {
        URL.revokeObjectURL(url);
      }
    }, 30_000),
  unload: async (_key, texture) => texture.dispose(),
  // Reserve decoded pixels plus their GPU mip chain; model leases retain conservative image accounting too.
  bytes: (texture) => texture.image.width * texture.image.height * 4 * (1 + 4 / 3),
  idleBudget: 16 * 1024 * 1024,
  idleLimit: 16,
  maxConcurrentLoads: 4,
});

/** Share one decoded image/source across fitted variants; each model owns its texture/sampler clones. */
export const acquireModelTexture = (reference: ModelTextureReference) => {
  if (
    !Number.isSafeInteger(reference.width) ||
    !Number.isSafeInteger(reference.height) ||
    reference.width < 1 ||
    reference.height < 1 ||
    reference.width > 2048 ||
    reference.height > 2048
  )
    throw new Error("Invalid world texture dimensions");
  return images.acquire(
    JSON.stringify({
      url: reference.url,
      sha256: reference.sha256,
      bytes: reference.bytes,
      width: reference.width,
      height: reference.height,
    }),
  );
};

/** Shared image lifetime belongs to its texture lease, even when a model's sampler clone is disposed. */
export const isSharedModelTexture = (texture: Texture) =>
  sharedSources.has(texture.source);

export type ModelTextureReference = WorldMediaReference & {
  width: number;
  height: number;
};
