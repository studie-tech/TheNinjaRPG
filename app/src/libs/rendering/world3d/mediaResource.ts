import { textureImageUrl } from "@/utils/image";
import { withRetry } from "@/utils/retry";
import { characterMediaUrlValidator } from "@/validators/characterAsset";

/** Read an immutable raw CDN resource with a streamed byte cap and revision digest. */
export const readWorldMediaResource = async (
  reference: WorldMediaReference,
  signal: AbortSignal,
) => {
  characterMediaUrlValidator.parse(reference.url);
  if (
    !Number.isSafeInteger(reference.bytes) ||
    reference.bytes <= 0 ||
    reference.bytes > 8 * 1024 * 1024 ||
    !/^[a-f0-9]{64}$/.test(reference.sha256)
  )
    throw new Error("Invalid world media reference");
  signal.throwIfAborted();
  // Recover one dropped connection within the shared lease; bad responses and revisions remain failures.
  const bytes = await withRetry(
    async () => {
      signal.throwIfAborted();
      const response = await fetch(textureImageUrl(reference.url, 0), {
        signal,
        redirect: "error",
      });
      if (response.status !== 200 || !response.body)
        throw new Error("Could not load world media");
      return readBoundedWorldMedia(response.body, reference.bytes);
    },
    {
      maxRetries: 1,
      baseDelayMs: 150,
      isTransient: (error) => !signal.aborted && error instanceof TypeError,
    },
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (bytes.byteLength !== reference.bytes || hash !== reference.sha256)
    throw new Error("World media does not match its published revision");
  signal.throwIfAborted();
  return bytes;
};

/** Bound texture dimensions before decoding on both the authoring server and the renderer. */
export const readModelTexture = async (
  reference: WorldMediaReference & { width: number; height: number },
  signal: AbortSignal,
) => {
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
    throw new Error(
      "World texture does not match its published dimensions or format. Use PNG or static VP8X WebP.",
    );
  return { bytes, type: png ? "image/png" : "image/webp" };
};

/** Bound both transferred resources and expanded model buffers before allocating their result. */
export const readBoundedWorldMedia = async (
  stream: ReadableStream<Uint8Array>,
  limit: number,
) => {
  let size = 0;
  const bounded = stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        size += chunk.length;
        if (size > limit) throw new Error("Media exceeds its size limit");
        controller.enqueue(chunk);
      },
    }),
  );
  return new Uint8Array(await new Response(bounded).arrayBuffer());
};

/** Limit gzip expansion while decoding manifests, models and environment textures. */
export const decompressWorldMedia = async (
  packed: Uint8Array<ArrayBuffer>,
  limit: number,
) => {
  if (typeof DecompressionStream !== "undefined")
    return readBoundedWorldMedia(
      new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip")),
      limit,
    );

  const { Gunzip } = await import("fflate");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const decoder = new Gunzip((chunk) => {
    size += chunk.length;
    if (size > limit) throw new Error("Media exceeds its decoded size limit");
    chunks.push(chunk);
  });
  // Small input slices bound how much can expand between size checks.
  for (let offset = 0; offset < packed.length; offset += 256)
    decoder.push(packed.subarray(offset, offset + 256), offset + 256 >= packed.length);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
};

export type WorldMediaReference = {
  url: string;
  sha256: string;
  bytes: number;
};
