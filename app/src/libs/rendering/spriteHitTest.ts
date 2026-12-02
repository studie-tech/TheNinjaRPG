import { Point, type Sprite, type TextureSource } from "pixi.js";
import { readTexturePixels } from "@/libs/rendering/assets";

const masks = new WeakMap<TextureSource, Map<string, Uint8Array | null>>();

/**
 * Static artwork shares one bit per source texel; pointer checks use its live transform
 * and source coverage, independent of lighting or the viewer's scenery reveal opacity.
 */
export const createSpriteHitTest = (sprite: Sprite, readPixels?: () => Uint8Array) => {
  const { source, frame, orig, trim } = sprite.texture;
  const left = Math.floor(frame.x),
    top = Math.floor(frame.y),
    width = Math.ceil(frame.right) - left,
    height = Math.ceil(frame.bottom) - top;
  const key = `${frame.x}:${frame.y}:${frame.width}:${frame.height}`;
  let frames = masks.get(source);
  if (!frames) {
    frames = new Map();
    masks.set(source, frames);
  }
  let mask = frames.get(key);
  if (mask === undefined) {
    try {
      const pixels =
        readPixels?.() ??
        readTexturePixels(sprite.texture, source.pixelWidth, source.pixelHeight);
      mask = new Uint8Array(Math.ceil((width * height) / 8));
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          if ((pixels[((top + y) * source.pixelWidth + left + x) * 4 + 3] ?? 0) > 0) {
            const index = y * width + x;
            mask[index >> 3] = (mask[index >> 3] ?? 0) | (1 << (index & 7));
          }
        }
    } catch {
      // Artwork whose pixels cannot be read retains its bounds so its service remains accessible.
      mask = null;
    }
    frames.set(key, mask);
  }
  const coverage = mask;
  const local = new Point();
  return (x: number, y: number) => {
    if (!sprite.getBounds().containsPoint(x, y)) return false;
    if (!coverage) return true;
    sprite.toLocal({ x, y }, undefined, local);
    const tx = local.x + sprite.anchor.x * orig.width - (trim?.x ?? 0),
      ty = local.y + sprite.anchor.y * orig.height - (trim?.y ?? 0);
    if (tx < 0 || ty < 0 || tx >= frame.width || ty >= frame.height) return false;
    const index =
      (Math.floor(frame.y + ty) - top) * width + Math.floor(frame.x + tx) - left;
    return ((coverage[index >> 3] ?? 0) & (1 << (index & 7))) !== 0;
  };
};
