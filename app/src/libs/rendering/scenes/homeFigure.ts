import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  CHARACTER_PREVIEW_HEIGHT,
  CHARACTER_PREVIEW_WIDTH,
  characterPreviewFraming,
} from "@/libs/characterSprites/previewFraming";
import { createLayeredCharacter } from "@/libs/rendering/primitives/character";
import { createGameRenderer } from "@/libs/rendering/runtime";
import type {
  CharacterDirection,
  SpriteAppearance,
} from "@/validators/characterSprites";

/**
 * One walking figure on its own small canvas, which the home scene moves about like a piece
 * of furniture. Standing and walking share one set of artwork, so a change of pose is instant.
 */
export const createHomeFigureScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  appearance: SpriteAppearance;
  catalog: Promise<CharacterCatalog>;
}) => {
  const catalog = await options.catalog;
  const game = await createGameRenderer({
    mount: options.mount,
    signal: options.signal,
    onError: options.onError,
    surface: "home-preview",
    characterCatalog: catalog,
    characterResolution: "gameplay",
    width: CHARACTER_PREVIEW_WIDTH,
    height: () => CHARACTER_PREVIEW_HEIGHT,
    resolution: 1.5,
    touchAction: "auto",
  });
  try {
    const actor = await createLayeredCharacter(game, options.appearance, "travel");
    const framing = characterPreviewFraming(catalog, options.appearance, "walk");
    actor.sprite.position.set(framing.x, framing.y);
    actor.sprite.scale.set(framing.scale);
    game.stage.addChild(actor.sprite);
    game.canvas.style.height = "auto";
    // The figure is drawn larger than it is shown; smooth it instead of dropping pixels.
    game.canvas.style.imageRendering = "auto";
    let isWalking = false;
    let direction: CharacterDirection = 2;
    game.setUpdate((frame) => {
      const reducedMotion = frame.reducedMotion || !game.visualEffects.spriteAnimations;
      game.setAnimating(!reducedMotion);
      return actor.render(
        { ...frame, reducedMotion },
        isWalking ? "walk" : "idle",
        direction,
      );
    });
    game.setAnimating(true);
    return {
      dispose: game.dispose,
      /** Keep the last picture without drawing, while nobody looks at the figure. */
      setPaused: game.setPaused,
      pose: (nextWalking: boolean, nextDirection: CharacterDirection) => {
        if (nextWalking === isWalking && nextDirection === direction) return;
        isWalking = nextWalking;
        direction = nextDirection;
        game.invalidate();
      },
    };
  } catch (error) {
    game.dispose();
    throw error;
  }
};
