import { decodeCharacterMediaOffThread } from "@/libs/characterSprites/characterMediaClient";
import {
  type CharacterMedia,
  MAX_CHARACTER_MEDIA_BYTES,
} from "@/libs/characterSprites/characterMediaDecode";
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { withAbortTimeout } from "@/utils/http";
import { textureImageUrl } from "@/utils/image";
import type { CharacterAssetSheet } from "@/validators/characterAsset";
import { characterMediaUrlValidator } from "@/validators/characterAsset";
import { characterMaterials } from "@/validators/characterSprites";

/** Apply dye ramps to immutable shade IDs without downloading another image or tinting fixed details. */
export const shadeCharacterMedia = (
  source: CharacterMedia,
  material: NonNullable<CharacterAssetSheet["fourTone"]>,
  tint?: [number, number, number],
) => {
  const channels = characterDyeMask(material.channels);
  // Painted palettes use all 16 index bits for RGB, retaining gradients without quantization.
  const bands = source.bands ?? 4;
  if (bands === 1 && !material.original)
    throw new Error("Painted character artwork requires its original palette");
  if (material.channels && channels.length !== source.albedo.length / 3)
    throw new Error("Character dye mask does not match its material palette");
  const lookup = new Uint8Array(((source.albedo.length / 3) * bands + 1) * 4);
  for (let index = 0; index < source.albedo.length / 3; index++) {
    const surface = characterMaterials[(channels.charCodeAt(index) || 48) - 49];
    const selectedTint = (surface && material.tints?.[surface]) || tint;
    if (material.original && !selectedTint) {
      for (let band = 0; band < bands; band++) {
        const offset = (1 + index * bands + band) * 4;
        lookup.set(source.albedo.subarray(index * 3, index * 3 + 3), offset);
        lookup[offset + 3] = 255;
      }
      continue;
    }
    const base = [0, 1, 2].map((channel) =>
      linear(source.albedo[index * 3 + channel]!),
    );
    const reference = (surface && material.references?.[surface]) ?? material.reference;
    const factor = characterDyeIntensity(base, reference);
    for (let band = 0; band < bands; band++) {
      const t = band / 3,
        offset = (1 + index * bands + band) * 4;
      for (const channel of [0, 1, 2] as const)
        lookup[offset + channel] = material.original
          ? selectedTint
            ? srgb(
                (selectedTint[channel] *
                  (base[0]! * 0.2126 + base[1]! * 0.7152 + base[2]! * 0.0722)) /
                  Math.max(0.01, reference),
              )
            : source.albedo[index * 3 + channel]!
          : srgb(
              (selectedTint ? selectedTint[channel] * factor : base[channel]!) *
                (0.42 + 0.75 * t) *
                ([0.83, 0.79, 1.09][channel]! * (1 - t) +
                  [1.07, 1.025, 0.9][channel]! * t),
            );
      lookup[offset + 3] = 255;
    }
  }
  const pixels = new Uint8Array(source.indexes.length * 4);
  const colors = new Uint32Array(lookup.buffer),
    output = new Uint32Array(pixels.buffer);
  // Keep the palette bound outside the hot pixel loop.
  const maxCode = (source.albedo.length / 3) * bands;
  for (let i = 0; i < source.indexes.length; i++) {
    const code = source.indexes[i]!;
    if (code > maxCode)
      throw new Error("Character shade is outside its material palette");
    output[i] = colors[code]!;
  }
  return pixels;
};

/**
 * Idle bytes each character art cache keeps once its scene closes: 16 MB per GB of memory
 * the device reports (4 GB when the browser does not say), between 16 and 128 MB. A dressed
 * figure is about six layers of roughly 5 MB decoded and 4 MB shaded, so the player's own
 * figure and the last ones seen come back on the next map visit without being decoded again.
 */
export const CHARACTER_ART_IDLE_BUDGET =
  Math.min(
    8,
    Math.max(
      1,
      (typeof navigator === "undefined"
        ? undefined
        : (navigator as { deviceMemory?: number }).deviceMemory) ?? 4,
    ),
  ) *
  16 *
  1024 *
  1024;

/** Preserve source material contrast when a sprite palette or model texture receives a dye. */
export const characterDyeIntensity = (
  linearRgb: readonly number[],
  reference: number,
  original = false,
) => {
  const [red = 0, green = 0, blue = 0] = linearRgb;
  const ratio =
    (red * 0.2126 + green * 0.7152 + blue * 0.0722) / Math.max(0.01, reference);
  return original ? ratio : Math.max(0.45, Math.min(1.45, ratio));
};

const media = createLeaseCache<CharacterMedia>({
  load: (key) =>
    withAbortTimeout(async (signal) => {
      const [url, painted] = JSON.parse(key) as [string, boolean];
      characterMediaUrlValidator.parse(url);
      const response = await fetch(textureImageUrl(url, 0), {
        signal,
        redirect: "error",
      });
      if (response.status !== 200 || !response.body)
        throw new Error("Could not load character artwork");
      const reader = response.body.getReader(),
        chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > MAX_CHARACTER_MEDIA_BYTES)
            throw new Error("Character artwork is too large");
          chunks.push(value);
        }
      } finally {
        await reader.cancel();
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      const source = await decodeCharacterMediaOffThread(bytes);
      // Painted layers use draw order; do not retain their unused placeholder depth buffer.
      return painted ? { ...source, depth: new Uint8Array(0) } : source;
    }, 30_000),
  unload: () => Promise.resolve(),
  bytes: (source) =>
    source.depth.byteLength + source.indexes.byteLength + source.albedo.byteLength,
  idleBudget: CHARACTER_ART_IDLE_BUDGET,
  // Outfit changes share this queue so compressed and expanded buffers cannot peak for every layer at once.
  maxConcurrentLoads: 2,
});

/** Scene and thumbnail leases share immutable downloads and decoded depth across every dye. */
export const acquireCharacterMedia = (url: string, painted = false) =>
  media.acquire(JSON.stringify([url, painted]));

const linear = (byte: number) => {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const srgb = (v: number) =>
  Math.round(
    255 *
      Math.min(
        1,
        Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055),
      ),
  );
