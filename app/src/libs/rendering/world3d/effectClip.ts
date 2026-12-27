import type { GameAsset } from "@/drizzle/schema";
import { assetAnimationClip, sampleAnimationClip } from "@/libs/rendering/animation";
import { acquireWorldEffectAtlas } from "@/libs/rendering/world3d/effectAtlas";
import type { createWorldEffectSprites } from "@/libs/rendering/world3d/effectSprites";

/** Sample a leased effect sheet in the shared quad batch, preserving a projectile's union bounds across frames. */
export const createWorldEffectClip = async (
  layer: ReturnType<typeof createWorldEffectSprites>,
  asset: Pick<GameAsset, "image" | "frames" | "speed">,
  options: {
    size: number;
    height?: number;
    loop: boolean;
    fitContent?: boolean;
    signal: AbortSignal;
  },
) => {
  options.signal.throwIfAborted();
  const clip = assetAnimationClip(asset, options.loop),
    lease = acquireWorldEffectAtlas(asset.image, clip.frameCount);
  let node: ReturnType<typeof layer.create> | undefined,
    disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    node?.dispose();
    lease.release(options.signal.aborted ? "cancelQueued" : undefined);
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    const atlas = await lease.resource;
    options.signal.throwIfAborted();
    node = layer.create();
    const sprite = node.sprite,
      bounds = options.fitContent ? atlas.bounds : { x: 0, y: 0, width: 1, height: 1 },
      extent = Math.max(bounds.width, bounds.height);
    sprite.scale.set(
      options.fitContent ? (options.size * bounds.width) / extent : options.size,
      options.fitContent
        ? (options.size * bounds.height) / extent
        : (options.height ?? options.size),
      1,
    );
    let index = -1;
    const renderAt = (elapsedMs: number, reducedMotion = false) => {
      const sample = sampleAnimationClip(clip, elapsedMs, reducedMotion);
      if (disposed) return sample;
      if (index !== sample.index) {
        index = sample.index;
        const page = atlas.pages.find(
          (page) => index >= page.start && index < page.start + page.count,
        );
        if (!page) throw new Error("Effect atlas frame is unavailable");
        const local = index - page.start,
          x =
            (local % atlas.columns) * atlas.cellWidth +
            atlas.gutter +
            bounds.x * atlas.frameWidth,
          y =
            Math.floor(local / atlas.columns) * atlas.cellHeight +
            atlas.gutter +
            bounds.y * atlas.frameHeight;
        sprite.image = page.texture;
        sprite.uv.set(
          x / page.width,
          1 - (y + bounds.height * atlas.frameHeight) / page.height,
          (bounds.width * atlas.frameWidth) / page.width,
          (bounds.height * atlas.frameHeight) / page.height,
        );
      }
      sprite.visible = !sample.finished;
      return sample;
    };
    renderAt(0);
    return {
      sprite,
      dispose,
      renderAt,
      loop: clip.loop,
      frameRate: clip.frameCount > 1 ? 1000 / clip.frameDurationMs : 0,
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
