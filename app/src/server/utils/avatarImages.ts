import { extensionCustomId, servedUfsUrl, UPLOADTHING_HOST } from "@/libs/uploadthing";

const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_DECODED_PIXELS = 32 * 1024 * 1024;

/**
 * Publish a smaller WebP copy of an owned avatar while keeping its dimensions and
 * animation. Originals remain stored; an unavailable or unsuitable conversion keeps
 * the original URL so optional optimization cannot reject an accepted avatar.
 */
export const optimizeAvatarImage = async (file: {
  ufsUrl: string;
  customId?: string | null;
}): Promise<string> => {
  const original = servedUfsUrl(file);
  try {
    const url = new URL(file.ufsUrl);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      ![new URL(UPLOADTHING_HOST).hostname, "utfs.io"].includes(url.hostname) ||
      !url.pathname.startsWith("/f/")
    )
      return original;
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok || !response.body) return original;
    if (Number(response.headers.get("content-length")) > MAX_SOURCE_BYTES) {
      await response.body.cancel();
      return original;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > MAX_SOURCE_BYTES) return original;
        chunks.push(value);
      }
    } finally {
      await reader.cancel();
    }
    if (!length) return original;
    const bytes = Buffer.concat(chunks);
    const { default: sharp } = await import("sharp");
    const image = sharp(bytes, {
      animated: true,
      limitInputPixels: MAX_DECODED_PIXELS,
    });
    const metadata = await image.metadata();
    if (!metadata.format || !["png", "jpeg", "gif", "webp"].includes(metadata.format))
      return original;
    // Keep EXIF-oriented originals rather than changing their presentation or dimensions.
    if (metadata.orientation && metadata.orientation !== 1) return original;
    // libvips reads only the first frame of APNG; keep those originals animated.
    if (metadata.format === "png" && bytes.includes(Buffer.from("acTL")))
      return original;
    const optimized = await image
      .webp({ quality: 80, effort: 4, loop: metadata.loop, delay: metadata.delay })
      .timeout({ seconds: 5 })
      .toBuffer();
    if (optimized.length >= bytes.length) return original;
    const output = await sharp(optimized, { animated: true }).metadata();
    if (
      output.width !== metadata.width ||
      output.height !== metadata.height ||
      (output.pages ?? 1) !== (metadata.pages ?? 1) ||
      (metadata.pages &&
        metadata.pages > 1 &&
        (output.loop !== metadata.loop ||
          JSON.stringify(output.delay) !== JSON.stringify(metadata.delay)))
    )
      return original;
    const { UTApi, UTFile } = await import("uploadthing/server");
    const name = "avatar.webp";
    const uploaded = await new UTApi().uploadFiles(
      new UTFile([new Uint8Array(optimized)], name, {
        type: "image/webp",
        customId: extensionCustomId(name, "image/webp"),
      }),
      { signal: AbortSignal.timeout(10_000) },
    );
    return uploaded.data ? servedUfsUrl(uploaded.data) : original;
  } catch {
    // Moderation already accepted the original; retain it if optimization fails.
    return original;
  }
};
