import { CUTOUT_ALPHA_THRESHOLD } from "@/drizzle/constants";

/** Reject empty cutouts and opaque backgrounds before a generated pet is saved. */
export const validatePetCutout = async (buffer: Buffer) => {
  const { default: sharp } = await import("sharp");
  const image = sharp(buffer, { limitInputPixels: 1024 * 1024 });
  const metadata = await image.metadata();
  if (!metadata.hasAlpha) throw new Error("Pet needs a transparent background");
  const { data, info } = await image
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (width < 64 || height < 64) throw new Error("Pet is too small");
  let visible = 0;
  for (let index = channels - 1; index < data.length; index += channels) {
    if ((data[index] ?? 0) > CUTOUT_ALPHA_THRESHOLD) visible += 1;
  }
  if (visible < width * height * 0.01) throw new Error("Pet cutout is empty");
  // A full background can retain alpha elsewhere; inspect all four corner patches too.
  const edge = Math.min(16, Math.floor(Math.min(width, height) / 8));
  for (const [left, top] of [
    [0, 0],
    [width - edge, 0],
    [0, height - edge],
    [width - edge, height - edge],
  ]) {
    let transparent = 0;
    for (let y = top ?? 0; y < (top ?? 0) + edge; y += 1) {
      for (let x = left ?? 0; x < (left ?? 0) + edge; x += 1) {
        const alpha = data[(y * width + x) * channels + channels - 1] ?? 255;
        if (alpha <= CUTOUT_ALPHA_THRESHOLD) transparent += 1;
      }
    }
    if (transparent < edge * edge * 0.9) {
      throw new Error("Pet background was not removed cleanly");
    }
  }
};
