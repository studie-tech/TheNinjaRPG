import { createHash } from "node:crypto";
import { characterAtlasResources } from "@/libs/characterSprites/atlases";
import { shadeCharacterMedia } from "@/libs/characterSprites/characterMedia";
import { decodeCharacterMedia } from "@/libs/characterSprites/characterMediaDecode";
import { characterAtlasFrame } from "@/libs/characterSprites/frames";
import { UPLOADTHING_HOST } from "@/libs/uploadthing";
import { validateUrlForSsrf } from "@/server/utils/ssrf";
import { chunkArray } from "@/utils/array";
import { canonicalJson } from "@/utils/canonicalJson";
import { textureImageUrl } from "@/utils/image";
import { withRetry } from "@/utils/retry";
import type {
  CharacterAssetSheet,
  CharacterConfig,
  CharacterLayout,
} from "@/validators/characterAsset";
import { characterLayoutValidator } from "@/validators/characterAsset";
import type { CharacterAnimationName } from "@/validators/characterSprites";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

/** Read only first-party immutable files, with bounded bytes, time and redirect handling. */
export const readCharacterImage = async (url: string) => {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    ![
      new URL(UPLOADTHING_HOST).hostname,
      "uploadthing.b-cdn.net",
      "tnr-storage-cdn.b-cdn.net",
    ].includes(parsed.hostname) ||
    !/^\/f\/[a-zA-Z0-9_.-]+$/.test(parsed.pathname) ||
    parsed.search ||
    !(await validateUrlForSsrf(url))
  )
    throw new Error("Choose an image uploaded to the game.");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok || !response.body)
    throw new Error("Could not download the sheet. Try uploading it again.");
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_IMAGE_BYTES) throw new Error("Sheets must be at most 8 MB.");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks);
};

/** Require decodable atlas pixels within the declared layout and bounded image dimensions. */
export const validateCharacterAtlas = async (
  bytes: Buffer,
  layout: CharacterLayout,
  numerical = false,
  fourTone?: CharacterAssetSheet["fourTone"],
) => {
  characterLayoutValidator.parse(layout);
  if (fourTone) {
    const source = await decodeCharacterMedia(bytes);
    shadeCharacterMedia(source, fourTone);
    for (const [animation, rows] of Object.entries(layout.clips))
      for (const index of rows.flat()) {
        const frame = characterAtlasFrame(
            layout,
            animation as CharacterAnimationName,
            index,
          ),
          padding = frame.trim ? 1 : 0;
        if (
          frame.x + frame.width + padding > source.width ||
          frame.y + frame.height + padding > source.height
        )
          throw new Error("The animation layout extends outside the uploaded image.");
      }
    return;
  }
  const { default: sharp } = await import("sharp");
  const image = sharp(bytes, { limitInputPixels: 2048 * 2048 });
  const metadata = await image.metadata();
  if (
    !["png", "webp"].includes(metadata.format ?? "") ||
    !metadata.width ||
    !metadata.height ||
    metadata.width > 2048 ||
    metadata.height > 2048 ||
    (metadata.pages ?? 1) !== 1
  )
    throw new Error("Packed sheets must be single-frame PNG/WebP images up to 2048px.");
  if (
    numerical &&
    ((metadata.format !== "png" && !isLosslessWebp(bytes)) ||
      metadata.depth !== "uchar" ||
      metadata.icc)
  )
    throw new Error(
      "Character depth must be an eight-bit PNG or lossless WebP without a colour profile.",
    );
  const width = layout.trim?.width ?? layout.cell,
    height = layout.trim?.height ?? layout.cell,
    gutter = layout.trim ? 2 : 0;
  if (
    (!layout.regions &&
      !layout.cells &&
      layout.columns * (width + gutter) > metadata.width) ||
    Object.entries(layout.clips).some(([animation, rows]) =>
      rows.flat().some((index) => {
        const frame = characterAtlasFrame(
            layout,
            animation as CharacterAnimationName,
            index,
          ),
          padding = frame.trim ? 1 : 0;
        return (
          frame.x + frame.width + padding > metadata.width ||
          frame.y + frame.height + padding > metadata.height
        );
      }),
    )
  )
    throw new Error("The animation layout extends outside the uploaded image.");
  const decoded = await image.ensureAlpha().raw().toBuffer();
  if (numerical)
    for (let index = 3; index < decoded.length; index += 4)
      if (decoded[index] !== 255)
        throw new Error("Character depth must have an opaque alpha channel.");
};

/** VP8L stores exact numeric channels; lossy VP8 and animated WebP cannot carry depth. */
const isLosslessWebp = (bytes: Buffer) => {
  if (
    bytes.toString("ascii", 0, 4) !== "RIFF" ||
    bytes.toString("ascii", 8, 12) !== "WEBP"
  )
    return false;
  if (bytes.readUInt32LE(4) + 8 !== bytes.length) return false;
  let lossless = 0;
  for (let offset = 12; offset < bytes.length; ) {
    if (offset + 8 > bytes.length) return false;
    const type = bytes.toString("ascii", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    if (
      offset + 8 + size > bytes.length ||
      ["VP8 ", "ANIM", "ANMF", "ICCP"].includes(type)
    )
      return false;
    if (type === "VP8L") lossless++;
    offset += 8 + size + (size & 1);
  }
  return lossless === 1;
};

/** Build a trimmed, deduplicated movement atlas with extruded texels for WebGL sampling. */
export const packCharacterTravel = async (bytes: Buffer, layout: CharacterLayout) => {
  if (!layout.clips.stand || !layout.clips.walk) return undefined;
  const { default: sharp } = await import("sharp");
  const decoded = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { data, info } = decoded,
    cell = layout.cell;
  const selected: Partial<Record<CharacterAnimationName, number[][]>> = {};
  for (const animation of ["stand", "idle", "walk"] as const)
    if (layout.clips[animation]) selected[animation] = layout.clips[animation];
  const indices = Object.entries(selected).flatMap(([animation, rows]) =>
      [...new Set(rows.flat())].map((index) => ({
        animation: animation as CharacterAnimationName,
        index,
        key: `${animation}:${index}`,
      })),
    ),
    frames = new Map<string, Buffer>();
  let left: number = cell,
    top: number = cell,
    right = 0,
    bottom = 0;
  // Reconstruct logical cells before measuring a crop shared by every movement pose.
  for (const { animation, index, key } of indices) {
    const frame = Buffer.alloc(cell * cell * 4),
      source = characterAtlasFrame(layout, animation, index),
      trim = source.trim;
    const { width, height, x: sx, y: sy } = source;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const at = ((sy + y) * info.width + sx + x) * 4,
          dx = x + (trim?.x ?? 0),
          dy = y + (trim?.y ?? 0);
        if (!data[at + 3]) continue;
        data.copy(frame, (dy * cell + dx) * 4, at, at + 4);
        left = Math.min(left, dx);
        top = Math.min(top, dy);
        right = Math.max(right, dx + 1);
        bottom = Math.max(bottom, dy + 1);
      }
    frames.set(key, frame);
  }
  if (!right) {
    left = 0;
    top = 0;
    right = 1;
    bottom = 1;
  }
  const width = right - left,
    height = bottom - top,
    unique: Buffer[] = [],
    hashes = new Map<string, number>(),
    remap = new Map<string, number>();
  // Identical cells share storage; remap clips without changing their authored pose order.
  for (const [index, frame] of frames) {
    const hash = createHash("sha256").update(frame).digest("hex");
    let packed = hashes.get(hash);
    if (packed === undefined) {
      packed = unique.length;
      hashes.set(hash, packed);
      unique.push(frame);
    }
    remap.set(index, packed);
  }
  const columns = Math.max(
      1,
      Math.min(16, Math.floor(2048 / (width + 2)), unique.length),
    ),
    atlasWidth = columns * (width + 2),
    atlasHeight = Math.ceil(unique.length / columns) * (height + 2);
  if (atlasHeight > 2048)
    throw new Error("Movement frames exceed the 2048px texture limit.");
  const output = Buffer.alloc(atlasWidth * atlasHeight * 4);
  // Repeat edge texels into the gutter so texture filtering cannot sample a neighbour's art.
  unique.forEach((frame, index) => {
    for (let y = -1; y <= height; y++)
      for (let x = -1; x <= width; x++) {
        const from =
          ((top + Math.max(0, Math.min(height - 1, y))) * cell +
            left +
            Math.max(0, Math.min(width - 1, x))) *
          4;
        const to =
          ((Math.floor(index / columns) * (height + 2) + 1 + y) * atlasWidth +
            (index % columns) * (width + 2) +
            1 +
            x) *
          4;
        frame.copy(output, to, from, from + 4);
      }
  });
  return {
    bytes: await sharp(output, {
      raw: { width: atlasWidth, height: atlasHeight, channels: 4 },
    })
      .png()
      .toBuffer(),
    layout: {
      cell,
      columns,
      clips: Object.fromEntries(
        Object.entries(selected).map(([animation, rows]) => [
          animation,
          rows.map((row) => row.map((index) => remap.get(`${animation}:${index}`)!)),
        ]),
      ),
      trim: { x: left, y: top, width, height },
      ...(layout.pixelsPerUnit ? { pixelsPerUnit: layout.pixelsPerUnit } : {}),
      ...(layout.ground ? { ground: layout.ground } : {}),
      ...(layout.facings ? { facings: layout.facings } : {}),
      ...(layout.frameMs
        ? {
            frameMs: Object.fromEntries(
              Object.entries(layout.frameMs).filter(
                ([animation]) => animation in selected,
              ),
            ),
          }
        : {}),
    } satisfies CharacterLayout,
  };
};

/** Publish raw-key atlas URLs so CDN image optimization cannot alter sprite coordinates. */
const publishAtlas = async (bytes: Buffer) => {
  const { UTApi, UTFile } = await import("uploadthing/server");
  const upload = await new UTApi().uploadFiles(
    new UTFile(
      [new Uint8Array(bytes)],
      `character-${createHash("sha256").update(bytes).digest("hex")}.png`,
      { type: "image/png" },
    ),
  );
  if (!upload.data) throw new Error("Could not upload the processed sheet. Try again.");
  const url = upload.data.ufsUrl;
  const delivered = await withRetry(async () => {
    const response = await fetch(textureImageUrl(url, 0), {
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Media download failed (${response.status}).`);
    return Buffer.from(await response.arrayBuffer());
  });
  if (!delivered.equals(bytes))
    throw new Error(
      "The sprite CDN changed the processed sheet. Upload again before saving.",
    );
  return url;
};

/** Prepare a replacement sheet and regenerate its compact movement companion before saving. */
export const prepareCharacterSheet = async (input: {
  image: string;
  layout: CharacterLayout;
  z: number;
}): Promise<CharacterAssetSheet> => {
  const source = await readCharacterImage(input.image);
  await validateCharacterAtlas(source, input.layout);
  const travel = await packCharacterTravel(source, input.layout);
  const travelImage = travel ? await publishAtlas(travel.bytes) : undefined;
  return {
    image: input.image,
    z: input.z,
    layout: input.layout,
    ...(travel && travelImage
      ? { travel: { image: travelImage, z: input.z, layout: travel.layout } }
      : {}),
  };
};

/**
 * Validate changed atlas/layout pairs while retaining already-verified saved files.
 * Canonical keys tolerate MySQL JSON key ordering; bounded batches limit decode memory.
 */
export const validateCharacterImages = async (
  config: CharacterConfig,
  previous?: CharacterConfig | null,
) => {
  const saved = new Set(
    characterAtlasResources(previous).map((sheet) =>
      canonicalJson([sheet.image, sheet.layout, sheet.numerical, sheet.fourTone]),
    ),
  );
  const pending = [
    ...new Map(
      characterAtlasResources(config)
        .filter(
          (sheet) =>
            !saved.has(
              canonicalJson([
                sheet.image,
                sheet.layout,
                sheet.numerical,
                sheet.fourTone,
              ]),
            ),
        )
        .map((sheet) => [
          canonicalJson([sheet.image, sheet.layout, sheet.numerical, sheet.fourTone]),
          sheet,
        ]),
    ).values(),
  ];
  for (const batch of chunkArray(pending, 5))
    await Promise.all(
      batch.map(async (sheet) =>
        validateCharacterAtlas(
          await readCharacterImage(sheet.image),
          sheet.layout,
          sheet.numerical,
          sheet.fourTone,
        ),
      ),
    );
};
