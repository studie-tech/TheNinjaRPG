import type { TerrainHex } from "@/libs/hexgrid";
import { createWorldEffectClip } from "@/libs/rendering/world3d/effectClip";
import { worldEffectHex } from "@/libs/rendering/world3d/effectHex";
import type { createWorldEffectSprites } from "@/libs/rendering/world3d/effectSprites";

/** Place cropped artwork on the actual hex surface, clipping corners and feathering only unshared edges. */
export const createWorldEffectDecal = async (
  layer: ReturnType<typeof createWorldEffectSprites>,
  image: string,
  tile: TerrainHex,
  options: {
    opacity: number;
    feather: number;
    outerEdges?: boolean[];
    signal: AbortSignal;
  },
) => {
  const shape = worldEffectHex(tile, options.outerEdges);
  const clip = await createWorldEffectClip(
    layer,
    { image, frames: 1, speed: 1 },
    { loop: true, size: 1, fitContent: true, signal: options.signal },
  );
  clip.sprite.billboard = false;
  clip.sprite.lit = true;
  clip.sprite.renderOrder = 5;
  clip.sprite.rotation.x = -Math.PI / 2;
  clip.sprite.position.set(shape.x, shape.y + 0.025, shape.z);
  clip.sprite.scale.set(shape.width, shape.depth, 1);
  clip.sprite.opacity = options.opacity;
  clip.sprite.hex.set(options.feather, shape.edges);
  return {
    ...clip,
    setOuterEdges: (edges: boolean[]) => {
      clip.sprite.hex.y = worldEffectHex(tile, edges).edges;
    },
  };
};
