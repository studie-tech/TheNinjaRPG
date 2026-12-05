import { type Texture, TextureLoader } from "three";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import {
  readWorldMediaResource,
  type WorldMediaReference,
} from "@/libs/rendering/world3d/mediaResource";
import { withAbortTimeout } from "@/utils/http";

const held = new Map<string, Texture<HTMLImageElement>>();
const sharedSources = new WeakSet<Texture["source"]>();
const images = createLeaseCache({
  load: (key: string) =>
    withAbortTimeout(async (signal) => {
      const reference = JSON.parse(key) as ModelTextureReference;
      const bytes = await readWorldMediaResource(reference, signal);
      const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const png =
        bytes.length >= 33 &&
        header.getUint32(0) === 0x89504e47 &&
        header.getUint32(4) === 0x0d0a1a0a &&
        header.getUint32(8) === 13 &&
        header.getUint32(12) === 0x49484452 &&
        header.getUint32(16) === reference.width &&
        header.getUint32(20) === reference.height;
      // Published WebP uses the static extended header so dimensions are bounded before image decoding.
      const webp =
        bytes.length >= 30 &&
        header.getUint32(0) === 0x52494646 &&
        header.getUint32(4, true) === bytes.length - 8 &&
        header.getUint32(8) === 0x57454250 &&
        header.getUint32(12) === 0x56503858 &&
        header.getUint32(16, true) === 10 &&
        (header.getUint8(20) & 0xc3) === 0 &&
        header.getUint32(20, true) >>> 8 === 0 &&
        (header.getUint32(24, true) & 0xffffff) + 1 === reference.width &&
        (header.getUint32(26, true) >>> 8) + 1 === reference.height;
      if (!png && !webp)
        throw new Error("World texture does not match its published dimensions");
      const url = URL.createObjectURL(
        new Blob([bytes], { type: png ? "image/png" : "image/webp" }),
      );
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
        held.set(key, texture);
        return texture;
      } catch (error) {
        texture?.dispose();
        throw error;
      } finally {
        URL.revokeObjectURL(url);
      }
    }, 30_000),
  unload: async (key: string) => {
    held.get(key)?.dispose();
    held.delete(key);
  },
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
