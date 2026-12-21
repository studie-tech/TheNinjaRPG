import {
  buildCharacterCatalog,
  characterFrame,
  spriteLayerSheets,
} from "@/libs/characterSprites/catalog";
import {
  acquireCharacterMedia,
  shadeCharacterMedia,
} from "@/libs/characterSprites/characterMedia";
import { loadCharacterPreviewCatalog } from "@/libs/characterSprites/previewAssets";
import { composeCharacterPixels } from "@/libs/rendering/characterDepth";
import { textureImageUrl } from "@/utils/image";
import type { CharacterConfig } from "@/validators/characterAsset";
import type { CharacterBody } from "@/validators/characterSprites";

/** Read only a neutral frame into canvas memory; large decoded atlas bitmaps are released immediately. */
const readFrame = async (
  url: string,
  frame: { x: number; y: number; width: number; height: number },
  signal: AbortSignal,
) => {
  const response = await fetch(textureImageUrl(url, 0), { signal });
  if (!response.ok) throw new Error("Could not load character thumbnail artwork");
  const bitmap = await createImageBitmap(
    await response.blob(),
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    { colorSpaceConversion: "none", premultiplyAlpha: "none" },
  );
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Character thumbnail canvas unavailable");
    context.drawImage(bitmap, 0, 0);
    return new Uint8Array(context.getImageData(0, 0, frame.width, frame.height).data);
  } finally {
    bitmap.close();
  }
};

/** Compose edited depth-aware designs without allocating one WebGL context per gallery card. */
export const renderCharacterThumbnail = async (
  config: CharacterConfig,
  signal: AbortSignal,
  body: CharacterBody = "male",
) => {
  const base = buildCharacterCatalog([{ id: "thumbnail", characterConfig: config }]);
  const layer = {
    profile: "thumbnail",
    color: config.defaultColor,
    eyes: config.defaultEyes,
  };
  const appearance = { version: 1 as const, body, layers: [layer] };
  // An angled view exposes held silhouettes that collapse to an edge in the front view.
  const facing =
    config.category === "equipment" &&
    Object.values(config.variants).some((sheets) =>
      sheets.some((sheet) => sheet.offhand),
    )
      ? 3
      : 2;
  const catalog = await loadCharacterPreviewCatalog(
    base,
    appearance,
    "stand",
    signal,
  ).catch((cause: unknown) => {
    if (signal.aborted) throw cause;
    // Gallery cards retain their gameplay-resolution image if detailed media is unavailable.
    return base;
  });
  const sheets = spriteLayerSheets(catalog, appearance, layer);
  const hasStand = sheets.some((sheet) => catalog.layouts[sheet.layout]?.clips.stand);
  const parts = sheets.flatMap((sheet) => {
    const layout = catalog.layouts[sheet.layout]!;
    if (hasStand && !layout.clips.stand) return [];
    const frame = characterFrame(catalog, sheet, "stand", facing, 0, true);
    if (!frame || (!sheet.depth && !sheet.fourTone?.original)) return [];
    return [{ sheet, layout, frame }];
  });
  if (!parts.length) throw new Error("No character thumbnail pose available");
  // Release each decoded atlas before requesting the next layer.
  const layers = [];
  for (const { sheet, layout, frame } of parts) {
    signal.throwIfAborted();
    let pixels: Uint8Array, depth: Uint8Array | undefined;
    if (sheet.fourTone) {
      const lease = acquireCharacterMedia(sheet.image, !!sheet.fourTone.original);
      const onAbort = () => lease.release("cancelQueued");
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        const source = await lease.resource;
        signal.throwIfAborted();
        const color = shadeCharacterMedia(source, sheet.fourTone, sheet.intensityTint);
        const crop = (data: Uint8Array) => {
          const result = new Uint8Array(frame.width * frame.height * 4);
          for (let y = 0; y < frame.height; y++) {
            const start = ((frame.y + y) * source.width + frame.x) * 4;
            result.set(
              data.subarray(start, start + frame.width * 4),
              y * frame.width * 4,
            );
          }
          return result;
        };
        pixels = crop(color);
        depth = sheet.fourTone.original ? undefined : crop(source.depth);
      } finally {
        signal.removeEventListener("abort", onAbort);
        lease.release();
      }
    } else {
      pixels = await readFrame(sheet.image, frame, signal);
      depth = await readFrame(sheet.depth!, frame, signal);
    }
    layers.push({
      pixels,
      depth,
      width: frame.width,
      height: frame.height,
      pixelsPerUnit: layout.pixelsPerUnit ?? 64,
      mirror: !!frame.mirror,
      z: sheet.z,
      ...(sheet.fourTone && !sheet.fourTone.original ? { fourTone: true } : {}),
      ...(sheet.intensityTint && !sheet.fourTone
        ? { intensityTint: sheet.intensityTint }
        : {}),
      ...(sheet.bodyRegions ? { bodyRegions: new Set<number>() } : {}),
      frame: { ...frame, x: 0, y: 0 },
    });
  }
  const size = Math.max(...parts.map(({ frame }) => frame.size));
  const pixelsPerUnit = Math.max(...layers.map((layer) => layer.pixelsPerUnit));
  return { size, pixels: composeCharacterPixels(layers, size, pixelsPerUnit) };
};
