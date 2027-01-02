import { Texture, TextureLoader } from "three";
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
      const reference = JSON.parse(key) as ModelTextureReference & {
        unflipped: boolean;
      };
      const { bytes, type } = await readModelTexture(reference, signal);
      const blob = new Blob([bytes], { type });
      // WebGL ignores flipY on bitmaps. Only opt in for samplers that read the
      // published orientation, preserving straight alpha and packed channel data.
      const bitmap =
        reference.unflipped && typeof createImageBitmap === "function"
          ? await createImageBitmap(blob, {
              premultiplyAlpha: "none",
              colorSpaceConversion: "none",
            }).catch(() => undefined)
          : undefined;
      let url: string | undefined;
      let texture: Texture<HTMLImageElement | ImageBitmap> | undefined;
      try {
        if (bitmap) {
          texture = new Texture(bitmap);
          texture.addEventListener("dispose", () => bitmap.close());
          texture.needsUpdate = true;
        } else {
          // Some browsers support a format only through the HTML image decoder.
          url = URL.createObjectURL(blob);
          texture = await new TextureLoader().loadAsync(url);
        }
        texture.flipY = !reference.unflipped;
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
        if (url) URL.revokeObjectURL(url);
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
export const acquireModelTexture = (
  reference: ModelTextureReference,
  unflipped = false,
) => {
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
      unflipped,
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
