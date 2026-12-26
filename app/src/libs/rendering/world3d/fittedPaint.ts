import type { SilhouetteInput } from "@/libs/rendering/world3d/characterIndices";
import type { FittedPart } from "@/libs/rendering/world3d/fittedClothing";
import {
  dyeFittedPixels,
  dyeFittedSkin,
  type FittedDyes,
} from "@/libs/rendering/world3d/fittedDyes";
import type { FittedPatch } from "@/libs/rendering/world3d/fittedMarks";

type Surface = HTMLImageElement | ImageBitmap;
type Layer = { image: Surface; mask?: Surface };
export type FittedPaint = {
  base: Layer;
  layers: (Layer & { profile: FittedPart; outer: boolean })[];
  dyes: FittedDyes;
  marks: readonly FittedPatch[];
};
export type FittedPaintJob = FittedPaint & { figures?: SilhouetteInput[] };
export type FittedPaintResult = { image: ImageBitmap; cuts?: Uint32Array[] };
type Canvas = HTMLCanvasElement | OffscreenCanvas;
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Skin and markings are applied below the outer panels but above the painted base garments. */
export const paintFittedAtlas = (
  canvas: Canvas,
  { base, layers, dyes, marks }: FittedPaint,
  makeCanvas: (width: number, height: number) => Canvas,
) => {
  const { width, height } = canvas;
  const tint = Boolean(dyes.skin || dyes.eyes || marks.length);
  const context = canvas.getContext("2d", { willReadFrequently: tint });
  if (!context) throw new Error("Unable to compose clothing");
  const coverage = tint ? maskPixels(context, base.mask) : undefined;
  context.drawImage(base.image, 0, 0);
  const paintLayer = ({ image, mask, profile }: FittedPaint["layers"][number]) => {
    const targets = dyes[profile];
    if (!targets) {
      context.drawImage(image, 0, 0, width, height);
      return;
    }
    const scratch = makeCanvas(image.width, image.height);
    const ctx = scratch.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Unable to apply clothing dyes");
    const rgb = maskPixels(ctx, mask);
    ctx.drawImage(image, 0, 0);
    const atlas = ctx.getImageData(0, 0, image.width, image.height);
    dyeFittedPixels(atlas.data, rgb, profile, targets);
    ctx.putImageData(atlas, 0, 0);
    context.drawImage(scratch, 0, 0, width, height);
    scratch.width = scratch.height = 0;
  };
  for (const layer of layers) if (!layer.outer) paintLayer(layer);
  if (coverage) {
    const image = context.getImageData(0, 0, width, height);
    preserveFittedFace(coverage, marks, width);
    if (dyes.skin || dyes.eyes)
      dyeFittedSkin(
        image.data,
        coverage,
        dyes,
        layers.some((x) => x.profile === "shirt"),
        layers.some(
          (x) => x.profile === "sandals" || x.profile === "open-toe-training-sandals",
        ),
      );
    for (const mark of marks) applyFittedMark(image, coverage, mark);
    context.putImageData(image, 0, 0);
  }
  for (const layer of layers) if (layer.outer) paintLayer(layer);
};

const maskPixels = (ctx: Context, mask?: Surface) => {
  const { width, height } = ctx.canvas;
  if (!mask || mask.width !== width || mask.height !== height)
    throw new Error("Missing fitted dye mask");
  ctx.drawImage(mask, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  ctx.clearRect(0, 0, width, height);
  return pixels;
};

/** Keep the natural face on a dyed body. The atlas has separate UV islands for
 * the head, so sample its authored mask at the same scale as the outfit. */
const preserveFittedFace = (
  skin: Uint8ClampedArray,
  marks: readonly FittedPatch[],
  width: number,
) => {
  const split = marks.find((m) => !("patches" in m.ref));
  if (!split) return;
  const source = split.pixels;
  const scale = source.width / width;
  if (![1, 2, 4].includes(scale) || width * width * 4 !== skin.length)
    throw new Error("Invalid face atlas");
  for (let y = 0; y < width; y++) {
    let pixel = 4 * width * y;
    let src = 4 * (source.width * (scale * y + (scale >> 1)) + (scale >> 1));
    for (let x = 0; x < width; x++, pixel += 4, src += 4 * scale)
      if (source.data[src]) {
        skin[pixel] = 0;
        skin[pixel + 2] = 0;
      }
  }
};

/** The same UV patches serve every level. Average at the destination texel size
 * before painting, so a narrow scar does not flicker or bleed into the eye. */
const applyFittedMark = (
  atlas: ImageData,
  skin: Uint8ClampedArray,
  { pixels, ref, palette }: FittedPatch,
) => {
  if (!("patches" in ref)) return;
  const scale = 1536 / atlas.width;
  if (![1, 2, 4].includes(scale) || atlas.width !== atlas.height)
    throw new Error("Invalid body atlas");
  const source = pixels.data;
  const weight = 1 / (255 * scale * scale);
  for (const patch of ref.patches) {
    for (let y = 0; y < patch.height; y += scale) {
      for (let x = 0; x < patch.width; x += scale) {
        const dst = 4 * (((patch.y + y) / scale) * atlas.width + (patch.x + x) / scale);
        if (skin[dst] !== 255) continue;
        let ink = 0,
          cut = 0,
          rim = 0;
        for (let j = 0; j < scale; j++) {
          let offset = 4 * ((patch.sy + y + j) * ref.width + patch.sx + x);
          for (let i = 0; i < scale; i++, offset += 4) {
            ink += source[offset] ?? 0;
            cut += source[offset + 1] ?? 0;
            rim += source[offset + 2] ?? 0;
          }
        }
        if (!(ink || cut || rim)) continue;
        for (let c = 0; c < 3; c++) {
          const value = atlas.data[dst + c] ?? 0;
          const shades = palette?.[c];
          const delta = shades
            ? ink * ((shades[0] ?? 0) - value) +
              cut * ((shades[1] ?? 0) - value) +
              rim * ((shades[2] ?? 0) - value)
            : ink
              ? ink *
                (Math.sqrt(
                  0.22 * value * value + (c === 0 ? 910 : c === 1 ? 780 : 2211),
                ) -
                  value)
              : rim * (Math.min(255, 1.08 * value + 15) - value) -
                cut * value * (c === 0 ? 0.24 : 0.51);
          atlas.data[dst + c] = value + delta * weight;
        }
      }
    }
  }
};
