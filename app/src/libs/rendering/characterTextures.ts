import { BufferImageSource, Texture } from "pixi.js";
import type { CharacterSheet } from "@/libs/characterSprites/catalog";
import {
  acquireCharacterMedia,
  CHARACTER_ART_IDLE_BUDGET,
  shadeCharacterMedia,
} from "@/libs/characterSprites/characterMedia";
import type { CharacterMedia } from "@/libs/characterSprites/characterMediaDecode";
import { createLeaseCache } from "@/libs/rendering/leaseCache";

const sources = new WeakMap<CharacterMedia, Texture>();
const loaded = new Map<
  string,
  { texture: Texture; depthTexture: Texture | null; release: () => void }
>();
const atlasCache = createLeaseCache({
  load: async (key) => {
    const sheet = JSON.parse(key) as CharacterSheet;
    const lease = acquireCharacterMedia(sheet.image, !!sheet.fourTone?.original);
    try {
      const source = await lease.resource;
      let depthTexture = sheet.fourTone?.original ? null : sources.get(source);
      if (!depthTexture && !sheet.fourTone?.original) {
        depthTexture = texture(source.depth, source.width, source.height);
        sources.set(source, depthTexture);
      }
      const pixels = shadeCharacterMedia(source, sheet.fourTone!, sheet.intensityTint);
      const result = {
        texture: texture(pixels, source.width, source.height),
        depthTexture: depthTexture ?? null,
        release: lease.release,
      };
      loaded.set(key, result);
      return result;
    } catch (error) {
      lease.release();
      throw error;
    }
  },
  unload: (key) => {
    const source = loaded.get(key);
    loaded.delete(key);
    source?.texture.destroy(true);
    source?.release();
    return Promise.resolve();
  },
  bytes: (value) =>
    value.texture.source.pixelWidth * value.texture.source.pixelHeight * 4,
  idleBudget: CHARACTER_ART_IDLE_BUDGET,
});

/** Shared dye-specific colour views lease one immutable shade/depth source across scenes. */
export const acquireCharacterAtlas = (sheet: CharacterSheet) =>
  atlasCache.acquire(
    JSON.stringify({
      image: sheet.image,
      fourTone: sheet.fourTone,
      intensityTint: sheet.intensityTint,
    }),
  );

const texture = (pixels: Uint8Array, width: number, height: number) =>
  new Texture({
    source: new BufferImageSource({
      resource: pixels,
      width,
      height,
      format: "rgba8unorm",
      alphaMode: "premultiply-alpha-on-upload",
      scaleMode: "nearest",
    }),
  });
