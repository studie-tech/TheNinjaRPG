import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { withAbortTimeout } from "@/utils/http";
import { textureImageUrl } from "@/utils/image";
import type { CharacterAssetSheet } from "@/validators/characterAsset";
import { characterMediaUrlValidator } from "@/validators/characterAsset";
import { characterMaterials } from "@/validators/characterSprites";

const MAX_PIXELS = 2048 * 2048;
const MAX_BYTES = 8 * 1024 * 1024;

/** Restore exact camera depth and shade IDs from a bounded, versioned deflate container. */
export const decodeCharacterMedia = async (
  bytes: Uint8Array,
): Promise<CharacterMedia> => {
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (bytes.length < 22 || bytes.length > MAX_BYTES || magic !== "CHR3")
    throw new Error("Unsupported character artwork format");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = header.getUint32(4, true),
    height = header.getUint32(8, true);
  const count = header.getUint32(12, true),
    base = header.getUint32(16, true);
  // Flags 128/64 select wide shade IDs and lossless single-band painted palettes.
  const mode = bytes[20]! & 63,
    uniform = bytes[21]!,
    wide = !!(bytes[20]! & 128),
    bands = bytes[20]! & 64 ? 1 : 4;
  const size = width * height;
  if (
    !width ||
    !height ||
    width > 2048 ||
    height > 2048 ||
    size > MAX_PIXELS ||
    count > size ||
    base > 1048575 ||
    mode > 3 ||
    uniform > 16
  )
    throw new Error("Invalid character artwork dimensions");
  const chunks: Uint8Array[] = [];
  let length = 0;
  const prefix: number[] = [];
  let paletteBytes = bands === 1 ? 196607 : 49151;
  const append = (value: Uint8Array) => {
    for (let i = 0; prefix.length < 2 && i < value.length; i++) prefix.push(value[i]!);
    if (prefix.length === 2) {
      const colors = prefix[0]! | (prefix[1]! << 8);
      if (!colors || colors > (bands === 1 ? 65535 : 16383))
        throw new Error("Invalid character material palette");
      paletteBytes = 2 + colors * 3;
    }
    length += value.byteLength;
    if (
      length >
      paletteBytes +
        Math.ceil(size / 8) +
        Math.ceil(count / 2) +
        count * (5 + (wide ? 2 : 1))
    )
      throw new Error("Character artwork expands beyond its dimensions");
    chunks.push(value);
  };
  if (typeof DecompressionStream === "undefined") {
    // Safari/iOS 15.4 remains supported; small input chunks bound fallback expansion before each callback.
    const { Unzlib } = await import("fflate");
    const decoder = new Unzlib(append);
    for (let offset = 22; offset < bytes.length; offset += 256)
      decoder.push(bytes.subarray(offset, offset + 256), offset + 256 >= bytes.length);
  } else {
    const reader = new Blob([bytes.slice(22)])
      .stream()
      .pipeThrough(new DecompressionStream("deflate"))
      .getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        append(value);
      }
    } finally {
      await reader.cancel();
    }
  }
  const inflated = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    inflated.set(chunk, offset);
    offset += chunk.length;
  }
  if (typeof DecompressionStream === "undefined") {
    // The fallback inflater does not check zlib's Adler checksum itself.
    let a = 1,
      b = 0;
    for (let start = 0; start < inflated.length; start += 5552) {
      for (let i = start; i < Math.min(inflated.length, start + 5552); i++) {
        a += inflated[i]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
    if (((b << 16) | a) >>> 0 !== header.getUint32(bytes.length - 4, false))
      throw new Error("Character artwork checksum does not match");
  }
  if (prefix.length !== 2 || inflated.length < paletteBytes)
    throw new Error("Truncated character material palette");
  const albedo = inflated.slice(2, paletteBytes),
    body = inflated.subarray(paletteBytes);
  const masks = Math.ceil(size / 8),
    nibbleBytes = uniform ? 0 : Math.ceil(count / 2);
  const shadeStart = body.length - count * (wide ? 2 : 1);
  if (shadeStart < masks + nibbleBytes) throw new Error("Truncated character artwork");
  const pixels = new Uint8Array(size * 4),
    indexes = wide ? new Uint16Array(size) : new Uint8Array(size);
  const valid = (i: number) => !!(body[i >> 3]! & (1 << (i & 7)));
  const distance = (i: number) =>
    ((pixels[i * 4]! << 16) | (pixels[i * 4 + 1]! << 8) | pixels[i * 4 + 2]!) >>> 4;
  let cursor = masks + nibbleBytes,
    seen = 0;
  for (let i = 0; i < size; i++) {
    pixels[i * 4 + 3] = 255;
    if (!valid(i)) continue;
    const x = i % width,
      y = Math.floor(i / width);
    const vl = x > 0 && valid(i - 1),
      vu = y > 0 && valid(i - width),
      vc = x > 0 && y > 0 && valid(i - width - 1);
    const left = vl ? distance(i - 1) : base,
      up = vu ? distance(i - width) : base;
    let prediction =
      mode === 1 ? (vu ? up : vl ? left : base) : vl ? left : vu ? up : base;
    if (mode >= 2 && vl && vu && vc) {
      prediction = left + up - distance(i - width - 1);
      if (mode === 3)
        prediction = Math.min(
          Math.max(prediction, Math.min(left, up)),
          Math.max(left, up),
        );
    }
    let value = 0,
      shift = 0,
      byte: number;
    do {
      if (cursor >= shadeStart || shift > 28)
        throw new Error("Truncated character depth");
      byte = body[cursor++]!;
      value += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte >= 128);
    if (value > 0xffffffff) throw new Error("Invalid character depth residual");
    const q = prediction + ((value >>> 1) ^ -(value & 1));
    if (q < 0 || q > 1048575 || seen >= count)
      throw new Error("Invalid character depth");
    const region = uniform
      ? uniform - 1
      : (body[masks + (seen >> 1)]! >> ((seen & 1) * 4)) & 15;
    const packed = q * 16 + region;
    if (!packed) throw new Error("Empty character surface has a shade");
    pixels[i * 4] = packed >>> 16;
    pixels[i * 4 + 1] = (packed >>> 8) & 255;
    pixels[i * 4 + 2] = packed & 255;
    const shade = shadeStart + seen * (wide ? 2 : 1);
    const code = body[shade]! | (wide ? body[shade + 1]! << 8 : 0);
    if (!code) throw new Error("Character surface is missing its shade");
    if (code > (albedo.length / 3) * bands)
      throw new Error("Character shade is outside its material palette");
    indexes[i] = code;
    seen++;
  }
  if (seen !== count || cursor !== shadeStart)
    throw new Error("Invalid character artwork length");
  return {
    width,
    height,
    depth: pixels,
    indexes,
    albedo,
    ...(bands === 1 ? { bands } : {}),
  };
};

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
          if (size > MAX_BYTES) throw new Error("Character artwork is too large");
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
      const source = await decodeCharacterMedia(bytes);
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

export type CharacterMedia = {
  width: number;
  height: number;
  depth: Uint8Array;
  indexes: Uint8Array | Uint16Array;
  albedo: Uint8Array;
  /** Painted RGB palettes have one entry per colour instead of four lighting bands. */
  bands?: 1;
};
