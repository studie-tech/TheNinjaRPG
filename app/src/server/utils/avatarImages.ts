import { nanoid } from "nanoid";
import {
  MAX_IMAGE_DECODED_PIXELS,
  MAX_IMAGE_SOURCE_BYTES,
  renderThumbnailBuffer,
} from "@/libs/replicate";
import { extensionCustomId, servedUfsUrl, UPLOADTHING_HOST } from "@/libs/uploadthing";
import { readBoundedBody } from "@/server/utils/readBoundedBody";

const FORMAT_META = {
  png: { extension: "png", type: "image/png" },
  jpeg: { extension: "jpg", type: "image/jpeg" },
  gif: { extension: "gif", type: "image/gif" },
  webp: { extension: "webp", type: "image/webp" },
} as const;

type SupportedFormat = keyof typeof FORMAT_META;

/**
 * Re-encode avatar bytes as WebP when doing so yields a smaller file without changing
 * dimensions, frame count, loop count or animation delays. Returns `optimized: null`
 * when the input is already smaller, unsupported, APNG or EXIF-oriented.
 */
const tryOptimizeAvatarBuffer = async (
  bytes: Buffer,
): Promise<{ optimized: Buffer | null; format?: SupportedFormat }> => {
  const { default: sharp } = await import("sharp");
  const image = sharp(bytes, {
    animated: true,
    limitInputPixels: MAX_IMAGE_DECODED_PIXELS,
  });
  const metadata = await image.metadata();
  const format =
    metadata.format && metadata.format in FORMAT_META
      ? (metadata.format as SupportedFormat)
      : undefined;
  if (!format) return { optimized: null };
  // Keep EXIF-oriented originals rather than changing their presentation or dimensions.
  if (metadata.orientation && metadata.orientation !== 1)
    return { optimized: null, format };
  // libvips reads only the first frame of APNG; keep those originals animated.
  if (format === "png" && bytes.includes(Buffer.from("acTL")))
    return { optimized: null, format };
  try {
    const optimized = await image
      .webp({ quality: 80, effort: 4, loop: metadata.loop, delay: metadata.delay })
      .timeout({ seconds: 5 })
      .toBuffer();
    if (optimized.length >= bytes.length) return { optimized: null, format };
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
      return { optimized: null, format };
    return { optimized, format };
  } catch {
    // Keep the detected source format so callers upload original bytes with matching MIME/extension.
    return { optimized: null, format };
  }
};

/**
 * Optimize a generated avatar and render its 64px PNG thumbnail from the same in-memory
 * buffer, then upload both concurrently in a single storage batch. If thumbnail rendering
 * or upload fails, `thumbnailUrl` falls back to `avatarUrl`; if format detection or avatar
 * upload fails, returns `{ avatarUrl: undefined, thumbnailUrl: null }`.
 */
export const publishAvatarWithThumbnail = async (
  bytes: Buffer,
): Promise<{ avatarUrl: string | undefined; thumbnailUrl: string | null }> => {
  if (!bytes.length || bytes.length > MAX_IMAGE_SOURCE_BYTES) {
    return { avatarUrl: undefined, thumbnailUrl: null };
  }
  const [{ optimized, format }, thumbnailBytes, { UTApi, UTFile }] = await Promise.all([
    tryOptimizeAvatarBuffer(bytes).catch(() => ({
      optimized: null,
      format: undefined,
    })),
    renderThumbnailBuffer(bytes).catch(() => null),
    import("uploadthing/server"),
  ]);
  if (!format) {
    return { avatarUrl: undefined, thumbnailUrl: null };
  }
  const meta = optimized ? FORMAT_META.webp : FORMAT_META[format];
  const avatarName = `avatar.${meta.extension}`;
  const avatarCustomId = extensionCustomId(avatarName, meta.type);
  const avatarFile = new UTFile([new Uint8Array(optimized ?? bytes)], avatarName, {
    type: meta.type,
    customId: avatarCustomId,
  });
  const files = [avatarFile];
  const customIds = [avatarCustomId];
  if (thumbnailBytes) {
    const thumbName = `thumbnail-${nanoid()}.png`;
    customIds.push(thumbName);
    files.push(
      new UTFile([new Uint8Array(thumbnailBytes)], thumbName, {
        type: "image/png",
        customId: thumbName,
      }),
    );
  }
  const utapi = new UTApi();
  let uploads: Awaited<ReturnType<typeof utapi.uploadFiles>>;
  try {
    uploads = await utapi.uploadFiles(files, {
      concurrency: files.length,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    // A timed-out or aborted batch may have already uploaded one of the files.
    await utapi.deleteFiles(customIds, { keyType: "customId" }).catch(() => undefined);
    throw error;
  }
  const avatarUpload = uploads[0];
  const thumbnailUpload = uploads[1];
  if (!avatarUpload?.data) {
    const orphanKey = thumbnailUpload?.data?.key;
    if (orphanKey) {
      await utapi.deleteFiles(orphanKey).catch(() => undefined);
    }
    return { avatarUrl: undefined, thumbnailUrl: null };
  }
  const avatarUrl = servedUfsUrl(avatarUpload.data);
  const thumbnailUrl = thumbnailUpload?.data
    ? servedUfsUrl(thumbnailUpload.data)
    : avatarUrl;
  return { avatarUrl, thumbnailUrl };
};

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
    const bytes = await readBoundedBody(response, MAX_IMAGE_SOURCE_BYTES);
    if (!bytes.length) return original;
    const { optimized } = await tryOptimizeAvatarBuffer(bytes);
    if (!optimized) return original;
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
