/**
 * Decoding of CHR3 character artwork. It imports nothing at load, so the character media
 * worker bundles it alone.
 */
const MAX_PIXELS = 2048 * 2048;
/** Largest compressed character artwork accepted, in bytes. */
export const MAX_CHARACTER_MEDIA_BYTES = 8 * 1024 * 1024;

/** Restore exact camera depth and shade IDs from a bounded, versioned deflate container. */
export const decodeCharacterMedia = async (
  bytes: Uint8Array,
): Promise<CharacterMedia> => {
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (bytes.length < 22 || bytes.length > MAX_CHARACTER_MEDIA_BYTES || magic !== "CHR3")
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

/** Answers one worker request, transferring the decoded buffers back to the page. */
export const handleCharacterMediaRequest = async (
  request: CharacterMediaRequest,
): Promise<{ reply: CharacterMediaReply; transfer: Transferable[] }> => {
  try {
    const media = await decodeCharacterMedia(request.bytes);
    return {
      reply: { id: request.id, media },
      transfer: [media.depth.buffer, media.indexes.buffer, media.albedo.buffer],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { reply: { id: request.id, error: message }, transfer: [] };
  }
};

export type CharacterMediaRequest = { id: number; bytes: Uint8Array };
export type CharacterMediaReply =
  | { id: number; media: CharacterMedia }
  | { id: number; error: string };

export type CharacterMedia = {
  width: number;
  height: number;
  depth: Uint8Array;
  indexes: Uint8Array | Uint16Array;
  albedo: Uint8Array;
  /** Painted RGB palettes have one entry per colour instead of four lighting bands. */
  bands?: 1;
};
