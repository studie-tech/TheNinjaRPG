import dns from "node:dns";
import type { ClientRequest, IncomingMessage } from "node:http";
import https from "node:https";
import { extensionCustomId } from "@/libs/uploadthing";
import {
  type ImageUploadRoute,
  imageUploadMaxBytes,
} from "@/server/utils/imageUploads";
import { isPrivateIp } from "@/server/utils/ssrf";

// Base64 expands by 4/3; reserve envelope space below MCP's 4 MiB request limit.
export const MAX_INLINE_IMAGE_BYTES = 3 * 1024 * 1024 - 16 * 1024;

type ImageSource = { type: "base64"; data: string } | { type: "url"; url: string };

/** Download public HTTPS images with no redirects and bounded bytes and elapsed time. */
const downloadImage = async (url: string, maxBytes: number) => {
  const { UploadThingError } = await import("uploadthing/server");
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    (parsed.port && parsed.port !== "443") ||
    isPrivateIp(parsed.hostname.replace(/^\[|\]$/g, ""))
  )
    throw new UploadThingError("Choose a public HTTPS image URL without credentials.");
  let request: ClientRequest | undefined;
  let response: IncomingMessage | undefined;
  try {
    response = await new Promise<IncomingMessage>((resolve, reject) => {
      request = https.get(
        parsed,
        {
          agent: false,
          rejectUnauthorized: true,
          signal: AbortSignal.timeout(30000),
          // Validate the addresses passed to the socket, without resolving again at connect time.
          lookup: (hostname, options, callback) => {
            dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
              if (error) return callback(error, []);
              const first = addresses[0];
              if (!first || addresses.some(({ address }) => isPrivateIp(address)))
                return callback(
                  new Error("Image URL must resolve to public addresses"),
                  [],
                );
              if (options.all) callback(null, addresses);
              else callback(null, first.address, first.family);
            });
          },
        },
        resolve,
      );
      request.on("error", reject);
    });
    if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300)
      throw new UploadThingError(
        "Could not download the image. Check that the URL is public.",
      );
    const chunks: Buffer[] = [];
    let size = 0;
    if (Number(response.headers["content-length"]) > maxBytes)
      throw new UploadThingError(
        `Image must be at most ${maxBytes} bytes for this destination.`,
      );
    for await (const chunk of response) {
      size += chunk.length;
      if (size > maxBytes)
        throw new UploadThingError(
          `Image must be at most ${maxBytes} bytes for this destination.`,
        );
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } catch (error) {
    if (error instanceof UploadThingError) throw error;
    throw new UploadThingError("Image download failed. Please try again.");
  } finally {
    response?.destroy();
    request?.destroy();
  }
};

/** Validate image bytes, infer their MIME type and preserve the original file contents. */
export const prepareImageUpload = async (
  route: ImageUploadRoute,
  fileName: string,
  source: ImageSource,
) => {
  const { UploadThingError, UTFile } = await import("uploadthing/server");
  const maxBytes = imageUploadMaxBytes(route);
  let bytes: Buffer;
  if (source.type === "base64") {
    if (
      source.data.length >
      4 * Math.ceil(Math.min(maxBytes, MAX_INLINE_IMAGE_BYTES) / 3)
    )
      throw new UploadThingError(
        "Image data exceeds the upload limit. Use a public HTTPS URL for images over the inline limit.",
      );
    if (source.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(source.data))
      throw new UploadThingError(
        "Provide raw, padded base64 image data without a data-URL prefix.",
      );
    bytes = Buffer.from(source.data, "base64");
    if (bytes.toString("base64") !== source.data)
      throw new UploadThingError("Provide canonical padded base64 image data.");
  } else {
    bytes = await downloadImage(source.url, maxBytes);
  }
  if (!bytes.length || bytes.length > maxBytes)
    throw new UploadThingError(`Image must contain between 1 and ${maxBytes} bytes.`);
  const formats = {
    png: ["image/png", "png"],
    jpeg: ["image/jpeg", "jpg"],
    webp: ["image/webp", "webp"],
    gif: ["image/gif", "gif"],
    avif: ["image/avif", "avif"],
    tiff: ["image/tiff", "tiff"],
    svg: ["image/svg+xml", "svg"],
  } as const;
  let format: string | undefined;
  try {
    const { default: sharp } = await import("sharp");
    const metadata = await sharp(bytes, {
      limitInputPixels: 64 * 1024 * 1024,
    }).metadata();
    format =
      metadata.format === "heif" && metadata.compression === "av1"
        ? "avif"
        : metadata.format;
  } catch {
    throw new UploadThingError("The file is not a supported image.");
  }
  const detected = formats[format as keyof typeof formats];
  if (!detected)
    throw new UploadThingError("Use a PNG, JPEG, WebP, GIF, AVIF, TIFF or SVG image.");
  const [type, extension] = detected;
  const name = `${fileName.replace(/\.[^.]+$/, "")}.${extension}`;
  return new UTFile([new Uint8Array(bytes)], name, {
    type,
    ...(route === "lpcSheetUploader"
      ? {}
      : { customId: extensionCustomId(name, type) }),
  });
};
