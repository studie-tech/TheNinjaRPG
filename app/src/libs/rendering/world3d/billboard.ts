import { Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader } from "three";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import actorPortraits from "@/libs/rendering/world3d/actorPortraits.json";
import { readBoundedWorldMedia } from "@/libs/rendering/world3d/mediaResource";
import { withAbortTimeout } from "@/utils/http";
import { bundledMediaKey, isBunnyCdnUrl, textureImageUrl } from "@/utils/image";

// Match individual NPC portraits without trusting the source host for other uploads.
// The copies are pre-sized for WebGL so the browser can read them without forced optimization.
const portraitCopies = new Map(Object.entries(actorPortraits));

const held = new Map<string, Awaited<ReturnType<TextureLoader["loadAsync"]>>>();
const images = createLeaseCache({
  load: (url: string) =>
    withAbortTimeout(async (signal) => {
      const response = await fetch(url, { signal, redirect: "error" });
      if (!response.ok || !response.body)
        throw new Error("World artwork is unavailable");
      const bytes = await readBoundedWorldMedia(response.body, 8 * 1024 * 1024);
      const local = URL.createObjectURL(
        new Blob([bytes], {
          type: response.headers.get("content-type") ?? "application/octet-stream",
        }),
      );
      let texture: Awaited<ReturnType<TextureLoader["loadAsync"]>> | undefined;
      try {
        texture = await new TextureLoader().loadAsync(local);
        signal.throwIfAborted();
        if (texture.image.width * texture.image.height > 16 * 1024 * 1024)
          throw new Error("World artwork exceeds the decoded pixel limit");
        texture.colorSpace = SRGBColorSpace;
        held.set(url, texture);
        return texture;
      } catch (error) {
        texture?.dispose();
        throw error;
      } finally {
        URL.revokeObjectURL(local);
      }
    }, 30000),
  unload: async (url: string) => {
    held.get(url)?.dispose();
    held.delete(url);
  },
  bytes: (texture) => texture.image.width * texture.image.height * 4 * (1 + 4 / 3),
  idleBudget: 8 * 1024 * 1024,
  idleLimit: 64,
  maxConcurrentLoads: 4,
});

/** Lease bounded CDN artwork without uploading an oversized animation sheet to the GPU. */
export const acquireWorldTexture = (url: string, width = 0) => {
  const resolved = textureImageUrl(url, width);
  if (!isBunnyCdnUrl(resolved)) throw new Error("World artwork must use the media CDN");
  return images.acquire(resolved);
};

/** Lease existing CDN marker/portrait art while its corresponding authored model is unavailable. */
export const loadWorldBillboard = async (
  url: string,
  height: number,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const portrait = portraitCopies.get(bundledMediaKey(url)) ?? url;
  const lease = acquireWorldTexture(portrait, 256);
  let material: SpriteMaterial | undefined;
  let sprite: Sprite | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    sprite?.removeFromParent();
    material?.dispose();
    lease.release();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const texture = await lease.resource;
    signal.throwIfAborted();
    material = new SpriteMaterial({
      map: texture,
      transparent: true,
      alphaTest: 0.02,
      // Opaque cutout pixels stand above translucent water; discarded background pixels write no depth.
      depthWrite: true,
      toneMapped: false,
    });
    sprite = new Sprite(material);
    sprite.center.set(0.5, 0);
    sprite.scale.set((height * texture.image.width) / texture.image.height, height, 1);
    return { sprite, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
};
