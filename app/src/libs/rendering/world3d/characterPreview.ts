import { type AnimationAction, AnimationMixer, Box3, LoopOnce, Vector3 } from "three";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  CHARACTER_ATTACK_FRAME_MS,
  CHARACTER_IDLE_FRAME_MS,
} from "@/libs/characterSprites/catalog";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { readVisualEffects, subscribeVisualEffects } from "@/libs/visualEffects";
import type { CharacterPreviewInspection } from "@/validators/characterPlayground";
import type {
  CharacterAnimationName,
  CharacterDirection,
  SpriteAppearance,
} from "@/validators/characterSprites";

/** An on-demand portrait keeps the visible actor until its replacement has finished loading. */
export const createCharacterModelPreviewScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
}) => {
  const game = createWorldScene({ ...options, presentation: "portrait" });
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const effects = readVisualEffects();
  let animations = effects.spriteAnimations;
  game.renderer.shadowMap.enabled = effects.shadows;
  let inspection: CharacterPreviewInspection | undefined;
  let direction: CharacterDirection = 2;
  let shown:
    | {
        actor: Awaited<ReturnType<typeof loadCharacterModelAppearance>>;
        mixer: AnimationMixer;
        action: AnimationAction;
        animation: CharacterAnimationName;
        frameMs: number;
      }
    | undefined;
  let pending: AbortController | undefined;
  let frame = 0,
    last = 0,
    elapsed = 0,
    request = 0;
  let visible = true,
    disposed = false;
  const facings = [
    Math.PI,
    Math.PI / 3,
    0,
    -Math.PI / 3,
    (Math.PI * 2) / 3,
    (-Math.PI * 2) / 3,
  ];
  const paint = (now: number) => {
    frame = 0;
    if (disposed || !shown || document.hidden || !visible) return;
    try {
      const playing =
        animations &&
        !motion.matches &&
        shown.animation !== "stand" &&
        (!inspection || inspection.playing);
      if (playing) elapsed += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      const time = inspection
        ? playing
          ? Math.max(0, now - (inspection.origin ?? 0)) / 1000
          : (inspection.frame * shown.frameMs) / 1000
        : playing
          ? elapsed
          : 0;
      shown.actor.root.rotation.y = facings[inspection?.direction ?? direction] ?? 0;
      // Inspection can sample backwards after a clamped fall reached its final pose.
      shown.action.paused = false;
      shown.mixer.setTime(time);
      game.invalidate();
      if (
        playing &&
        (shown.animation !== "die" || inspection || elapsed < shown.actor.clip.duration)
      )
        frame = requestAnimationFrame(paint);
    } catch (error) {
      options.onError(error);
    }
  };
  const invalidate = () => {
    last = performance.now();
    if (!disposed && !frame) frame = requestAnimationFrame(paint);
  };
  const releaseShown = () => {
    if (!shown) return;
    shown.mixer.stopAllAction();
    shown.mixer.uncacheRoot(shown.actor.root);
    shown.actor.dispose();
    shown = undefined;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    request++;
    pending?.abort();
    releaseShown();
    cancelAnimationFrame(frame);
    observer.disconnect();
    unsubscribe();
    motion.removeEventListener("change", invalidate);
    document.removeEventListener("visibilitychange", invalidate);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    if (visible) invalidate();
  });
  observer.observe(options.mount);
  const unsubscribe = subscribeVisualEffects((effect, enabled) => {
    if (effect === "spriteAnimations") {
      animations = enabled;
      invalidate();
    }
    if (effect === "shadows") {
      game.renderer.shadowMap.enabled = enabled;
      game.invalidate();
    }
  });
  motion.addEventListener("change", invalidate);
  document.addEventListener("visibilitychange", invalidate);
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    dispose,
    /** Match the shared portrait interface; model definitions replace sprite atlas catalogs. */
    show: async (
      appearance: SpriteAppearance,
      animation: CharacterAnimationName,
      _catalog: CharacterCatalog | Promise<CharacterCatalog> | undefined,
      focus: "body" | "head" = "body",
    ) => {
      const id = ++request;
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      let candidate:
        | Awaited<ReturnType<typeof loadCharacterModelAppearance>>
        | undefined;
      try {
        const actor = await loadCharacterModelAppearance(
          appearance,
          animation,
          controller.signal,
        );
        candidate = actor;
        if (disposed || id !== request) {
          actor.dispose();
          return;
        }
        const mixer = new AnimationMixer(actor.root);
        const action = mixer.clipAction(actor.clip);
        if (animation === "die") {
          action.setLoop(LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        action.play();
        mixer.setTime(0);
        actor.root.updateMatrixWorld(true);
        const bounds = new Box3().setFromObject(actor.root);
        if (focus === "head") {
          const center = bounds.getCenter(new Vector3());
          const height = bounds.max.y - bounds.min.y;
          bounds.min.set(
            center.x - height * 0.18,
            bounds.max.y - height * 0.28,
            center.z - height * 0.18,
          );
          bounds.max.set(
            center.x + height * 0.18,
            bounds.max.y + height * 0.02,
            center.z + height * 0.18,
          );
          direction = 2;
        }
        game.fit(bounds, new Vector3(0, 0.3, 5));
        game.scene.add(actor.root);
        releaseShown();
        shown = {
          actor,
          mixer,
          action,
          animation,
          frameMs:
            animation === "idle" ? CHARACTER_IDLE_FRAME_MS : CHARACTER_ATTACK_FRAME_MS,
        };
        candidate = undefined;
        elapsed = 0;
        invalidate();
      } catch (error) {
        candidate?.dispose();
        if (disposed || id !== request) return;
        releaseShown();
        game.invalidate();
        throw error;
      } finally {
        if (pending === controller) pending = undefined;
      }
    },
    setInspection: (next?: CharacterPreviewInspection) => {
      inspection = next;
      invalidate();
    },
    rotate: () => {
      const order = [2, 3, 5, 0, 4, 1] as const;
      direction = order[(order.indexOf(direction) + 1) % order.length] ?? 2;
      invalidate();
    },
  };
};
