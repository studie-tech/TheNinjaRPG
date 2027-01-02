import { Assets, type Texture } from "pixi.js";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { worldAssetSource } from "@/libs/rendering/worldAssetSources";
import { textureImageUrl } from "@/utils/image";

const IDLE_TEXTURE_BUDGET = 16 * 1024 * 1024;
const textures = createLeaseCache<Texture>({
  load: (url) =>
    Assets.load<Texture>({
      src: url,
      // SVG textures need rasterization; createImageBitmap only decodes raster images.
      parser:
        /\.svg(?:[?#]|$)/i.test(url) || url.startsWith("data:image/svg+xml")
          ? "loadSVG"
          : "loadTextures",
      data: { scaleMode: "linear" },
    }),
  unload: (url) => Assets.unload(url),
  bytes: (texture) => texture.source.pixelWidth * texture.source.pixelHeight * 4,
  idleBudget: IDLE_TEXTURE_BUDGET,
});

/**
 * The file a scene downloads for a texture path: a published world atlas at its native size,
 * any other image as the CDN rendition of that width (zero keeps the exact source).
 */
const sceneTextureUrl = (path: string, width: number) => {
  const published = worldAssetSource(path);
  return textureImageUrl(published?.image ?? path, published ? 0 : width);
};

/**
 * Scene leases share decoded images; callers must not destroy returned textures/sources.
 * Dispose releases leases, including pending loads, while the shared cache retains bounded idle art.
 */
export const createSceneAssets = () => {
  const owned = new Map<string, ReturnType<typeof textures.acquire>>();
  let disposed = false;
  return {
    /** Positive widths request a CDN rendition; zero preserves the exact native source URL. */
    texture: (path: string, width = 50) => {
      if (disposed) return Promise.reject(new Error("Scene assets are disposed"));
      const url = sceneTextureUrl(path, width);
      const existing = owned.get(url);
      if (existing) return existing.resource;
      const entry = textures.acquire(url);
      owned.set(url, entry);
      return entry.resource;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const entry of owned.values()) entry.release();
      owned.clear();
    },
  };
};
