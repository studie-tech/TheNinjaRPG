import { Rectangle, Texture } from "pixi.js";
import type { AnimationClip } from "@/libs/rendering/animation";
import { stabilizeNearestTexture } from "@/libs/rendering/assets";
import type { GameRenderer } from "@/libs/rendering/runtime";

/** Each animation owns texture views; decoded image sources remain leased and immutable. */
export const createClipTextures = async (
  game: GameRenderer,
  clip: AnimationClip,
  options: { size: number; height?: number; rendition?: number; nearest?: boolean },
) => {
  const sources = await Promise.all(
    clip.images.map((url) =>
      game.assets.texture(
        url,
        // Packed frames share pixel boundaries; resizing the atlas can blend adjacent frames.
        clip.columns > 1 || clip.rows > 1 ? 0 : (options.rendition ?? 50),
        options.nearest ? "nearest" : "linear",
      ),
    ),
  );
  if (game.isDisposed() || game.signal.aborted)
    throw new DOMException("Animation cancelled", "AbortError");
  const views = Array.from({ length: clip.frameCount }, (_, index) => {
    const source = sources.length === 1 ? sources[0] : sources[index];
    if (!source) throw new Error(`Animation source ${index} is missing`);
    const frame = sources.length === 1 ? index : 0;
    const width = source.width / clip.columns,
      height = source.height / clip.rows;
    return stabilizeNearestTexture(
      new Texture({
        source: source.source,
        frame: new Rectangle(
          (frame % clip.columns) * width,
          Math.floor(frame / clip.columns) * height,
          width,
          height,
        ),
      }),
    );
  });
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const view of views) view.destroy(false);
  };
  game.own(dispose);
  return { clip, views, dispose };
};
