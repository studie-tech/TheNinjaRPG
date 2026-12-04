import { Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader } from "three";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { isBunnyCdnUrl, textureImageUrl } from "@/utils/image";

const held = new Map<string, Awaited<ReturnType<TextureLoader["loadAsync"]>>>();
const images = createLeaseCache({
  load: async (url: string) => {
    const texture = await new TextureLoader().loadAsync(url);
    texture.colorSpace = SRGBColorSpace;
    held.set(url, texture);
    return texture;
  },
  unload: async (url: string) => {
    held.get(url)?.dispose();
    held.delete(url);
  },
  bytes: (texture) => (texture.image.width * texture.image.height * 4 * 4) / 3,
  idleBudget: 8 * 1024 * 1024,
  idleLimit: 64,
  maxConcurrentLoads: 4,
});

/** Lease existing CDN marker/portrait art while its corresponding authored model is unavailable. */
export const loadWorldBillboard = async (
  url: string,
  height: number,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const resolved = textureImageUrl(url, 256);
  if (!isBunnyCdnUrl(resolved))
    throw new Error("World marker artwork must use the media CDN");
  const lease = images.acquire(resolved);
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
      depthWrite: false,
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
