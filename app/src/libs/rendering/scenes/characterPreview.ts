import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  characterFrameDuration,
  spriteLayerSheets,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import { loadCharacterPreviewCatalog } from "@/libs/characterSprites/previewAssets";
import {
  CHARACTER_PREVIEW_HEIGHT,
  CHARACTER_PREVIEW_WIDTH,
  characterPreviewFraming,
} from "@/libs/characterSprites/previewFraming";
import {
  createLayeredCharacter,
  type LayeredCharacter,
} from "@/libs/rendering/primitives/character";
import { createGameRenderer } from "@/libs/rendering/runtime";
import { createRenderScope } from "@/libs/rendering/scope";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import type { CharacterPreviewInspection } from "@/validators/characterPlayground";
import type {
  CharacterAnimationName,
  CharacterDirection,
  SpriteAppearance,
} from "@/validators/characterSprites";

/**
 * One renderer previews every appearance shown during its lifetime. Each appearance loads
 * in its own scope while the previous figure stays on screen; only the latest request
 * replaces it. Frames present only when the figure's pose changes. Each change holds the
 * figure still until changes pause, so rapid edits composite one pose apiece; without an
 * explicit resolution, touch and low-memory devices preview at gameplay resolution.
 */
export const createCharacterPreviewScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  characterResolution?: "gameplay" | "preview";
}) => {
  const characterResolution =
    options.characterResolution ??
    preferredCharacterPreviewResolution({
      isCoarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false,
      memory: (navigator as { deviceMemory?: number }).deviceMemory,
    });
  const game = await createGameRenderer({
    ...options,
    surface: "character-preview",
    characterResolution,
    width: CHARACTER_PREVIEW_WIDTH,
    height: () => CHARACTER_PREVIEW_HEIGHT,
  });
  // Preserve portrait proportions when the mount follows the player's font scale.
  game.canvas.style.height = "auto";
  let shown: {
    scope: ReturnType<typeof createRenderScope>;
    actor: LayeredCharacter;
    animation: CharacterAnimationName;
    duration: number;
    frameMs: number;
  } | null = null;
  let direction: CharacterDirection = 2;
  let loading: ReturnType<typeof createRenderScope> | null = null;
  let request = 0;
  let inspection: CharacterPreviewInspection | undefined;
  const motionHold = createMotionHold(CHARACTER_PREVIEW_SETTLE_MS, game.invalidate);
  game.own(motionHold.dispose);
  game.setUpdate((frame) => {
    if (!shown) return false;
    if (inspection) {
      const still =
        !inspection.playing ||
        frame.reducedMotion ||
        !game.visualEffects.spriteAnimations;
      const elapsed = still
        ? inspection.frame * shown.frameMs
        : Math.max(0, frame.now - (inspection.origin ?? 0)) % shown.duration;
      game.setAnimating(!still);
      return shown.actor.render(
        { ...frame, reducedMotion: false },
        shown.animation,
        inspection.direction,
        false,
        1,
        elapsed,
      );
    }
    const still =
      frame.reducedMotion ||
      !game.visualEffects.spriteAnimations ||
      motionHold.isHeld();
    // A frozen figure changes only on invalidation: a turn, a new appearance or a setting.
    game.setAnimating(!still);
    return shown.actor.render(
      still ? { ...frame, reducedMotion: true } : frame,
      shown.animation,
      direction,
    );
  });
  return {
    dispose: game.dispose,
    /**
     * Shows an appearance at the selected facing. Resolves once it is on screen, or when a later
     * request supersedes it; rejects when its artwork cannot load.
     */
    show: async (
      appearance: SpriteAppearance,
      animation: CharacterAnimationName,
      catalog: CharacterCatalog | Promise<CharacterCatalog> | undefined,
      focus: "body" | "head" = "body",
    ) => {
      const id = ++request;
      motionHold.hold();
      loading?.dispose();
      let scope = createRenderScope(game);
      loading = scope;
      try {
        // The appearance owns its catalog load and failure, independently of renderer readiness.
        const base = await catalog;
        if (!base) throw new Error("Character catalog unavailable");
        if (id !== request || scope.isDisposed()) {
          scope.dispose();
          return;
        }
        // A failed detailed-media request leaves the complete gameplay artwork available.
        scope.characterCatalog =
          characterResolution === "gameplay"
            ? base
            : await loadCharacterPreviewCatalog(
                base,
                appearance,
                animation,
                scope.signal,
              ).catch((cause: unknown) => {
                if (scope.signal.aborted) throw cause;
                reportRendererFailure(cause, {
                  surface: "character-preview",
                  phase: "init",
                });
                return base;
              });
        if (id !== request || scope.isDisposed()) {
          scope.dispose();
          return;
        }
        const mode =
          animation === "stand" || animation === "idle" || animation === "walk"
            ? "travel"
            : "all";
        const actor = await createLayeredCharacter(scope, appearance, mode).catch(
          async (cause: unknown) => {
            if (scope.isDisposed() || id !== request || scope.characterCatalog === base)
              throw cause;
            // Detailed textures can fail independently of their manifest; preserve the usable figure.
            reportRendererFailure(cause, {
              surface: "character-preview",
              phase: "init",
            });
            scope.dispose();
            scope = createRenderScope(game);
            loading = scope;
            scope.characterCatalog = base;
            return createLayeredCharacter(scope, appearance, mode);
          },
        );
        if (id !== request || scope.isDisposed()) {
          scope.dispose();
          return;
        }
        const framing = characterPreviewFraming(
          scope.characterCatalog,
          appearance,
          animation,
          focus,
        );
        actor.sprite.position.set(framing.x, framing.y);
        actor.sprite.scale.set(framing.scale);
        game.stage.addChild(actor.sprite);
        shown?.scope.dispose();
        const layouts = visibleSpriteLayers(scope.characterCatalog, appearance)
          .flatMap((layer) =>
            spriteLayerSheets(scope.characterCatalog!, appearance, layer, mode).map(
              (sheet) => scope.characterCatalog!.layouts[sheet.layout]!,
            ),
          )
          .filter((layout) => layout.clips[animation]);
        const frameMs = Math.min(
          ...layouts.map((layout) => characterFrameDuration(animation, layout)),
          2000,
        );
        const duration = Math.max(
          frameMs,
          ...layouts.map(
            (layout) =>
              Math.max(...layout.clips[animation]!.map((row) => row.length)) * frameMs,
          ),
        );
        shown = { scope, actor, animation, duration, frameMs };
        if (focus === "head") direction = 2;
        game.invalidate();
      } catch (error) {
        scope.dispose();
        if (id !== request || game.isDisposed()) return;
        // A failed appearance leaves no stale figure behind its error message.
        shown?.scope.dispose();
        shown = null;
        game.invalidate();
        throw error;
      } finally {
        if (loading === scope) loading = null;
      }
    },
    /** Staff inspection uses one shared pose clock across clothing, weapons and both resolution tiers. */
    setInspection: (next?: CharacterPreviewInspection) => {
      inspection = next;
      game.invalidate();
    },
    /**
     * Turn through the six hex facings without reloading the appearance: one step on, or
     * `steps` at once, backwards when negative.
     */
    rotate: (steps = 1) => {
      const order = [2, 3, 5, 0, 4, 1] as const;
      const next = (order.indexOf(direction) + steps) % order.length;
      direction = order[(next + order.length) % order.length] ?? 2;
      motionHold.hold();
      game.invalidate();
    },
  };
};

/**
 * Detailed 640 px poses take over a second of main thread per edit on phones and low-memory
 * devices; gameplay-resolution figures cost a fraction of that.
 */
export const preferredCharacterPreviewResolution = (device: {
  isCoarsePointer: boolean;
  memory?: number;
}): "gameplay" | "preview" =>
  device.isCoarsePointer || (device.memory ?? Infinity) <= 4 ? "gameplay" : "preview";

/**
 * Keeps a figure still while changes keep arriving; `wake` runs once they pause for `delay`
 * milliseconds, so animation starts only for the appearance the player settles on.
 */
export const createMotionHold = (delay: number, wake: () => void) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const dispose = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    hold: () => {
      dispose();
      timer = setTimeout(() => {
        timer = null;
        wake();
      }, delay);
    },
    isHeld: () => timer !== null,
    dispose,
  };
};

/** Appearance edits closer together than this keep the preview still. */
export const CHARACTER_PREVIEW_SETTLE_MS = 300;

export type CharacterPreviewScene = Awaited<
  ReturnType<typeof createCharacterPreviewScene>
>;
