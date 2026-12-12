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
        if (size > limit) throw new Error("World model exceeds its size limit");
        controller.enqueue(chunk);
      },
    }),
  );
  return new Uint8Array(await new Response(bounded).arrayBuffer());
};

export type WorldMediaReference = {
  url: string;
  sha256: string;
  bytes: number;
};
