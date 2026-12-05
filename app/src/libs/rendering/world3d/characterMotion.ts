import { AnimationMixer, Group, LoopOnce, LoopRepeat } from "three";
import { acquireCharacterModelAnimation } from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/**
 * Own one visible rig and at most one alternate hand layout. Ordinary motion changes reuse
 * geometry; a different physical grip loads beside the visible actor and swaps only when ready.
 */
export const createCharacterModelMotion = async (options: {
  sources?: CharacterModelSources;
  appearance: SpriteAppearance;
  animation: CharacterAnimationName;
  signal: AbortSignal;
  invalidate: () => void;
  /** Optional motion failures retain the visible actor and must not hold combat replay indefinitely. */
  onError: (error: unknown) => void;
}) => {
  const initial = await loadCharacterModelAppearance(
    options.appearance,
    options.animation,
    options.signal,
    { sources: options.sources },
  );
  const root = new Group();
  type Model = Awaited<ReturnType<typeof loadCharacterModelAppearance>>;
  const entry = (model: Model) => ({ model, mixer: new AnimationMixer(model.root) });
  let shown = entry(initial);
  const models = [shown];
  root.add(initial.root);
  const clips = new Map<CharacterAnimationName, Clip>();
  const failures = new Map<CharacterAnimationName, number>();
  let loading:
    | {
        animation: CharacterAnimationName;
        controller: AbortController;
        promise: Promise<void>;
      }
    | undefined;
  let disposed = false;
  let active:
    | {
        model: (typeof models)[number];
        animation: CharacterAnimationName;
        loop: boolean;
      }
    | undefined;
  const releaseModel = (record: (typeof models)[number]) => {
    record.mixer.stopAllAction();
    record.mixer.uncacheRoot(record.model.root);
    record.model.dispose();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    loading?.controller.abort();
    for (const model of models) releaseModel(model);
    models.length = 0;
    for (const clip of clips.values()) clip.lease.release();
    clips.clear();
    root.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const failed = (animation: CharacterAnimationName) =>
    (failures.get(animation) ?? 0) > performance.now();
  const fail = (animation: CharacterAnimationName, error: unknown) => {
    if (disposed || failed(animation)) return;
    failures.set(animation, performance.now() + 30000);
    options.onError(error);
    options.invalidate();
  };
  const loadClip = (animation: CharacterAnimationName) => {
    const held = clips.get(animation);
    if (held) return held.promise;
    if (disposed || failed(animation)) return Promise.resolve();
    const lease = acquireCharacterModelAnimation(options.appearance.body, animation);
    const record: Clip = { lease, promise: Promise.resolve() };
    clips.set(animation, record);
    record.promise = lease.resource
      .then((clip) => {
        if (disposed) return;
        record.clip = clip;
        options.invalidate();
      })
      .catch((error: unknown) => {
        if (clips.get(animation) === record) {
          clips.delete(animation);
          lease.release();
        }
        fail(animation, error);
      });
    return record.promise;
  };
  const loadLayout = (animation: CharacterAnimationName) => {
    if (models.some((record) => record.model.matchesAnimationLayout(animation)))
      return Promise.resolve();
    if (loading?.animation === animation) return loading.promise;
    if (disposed || failed(animation)) return Promise.resolve();
    // A superseded grip never replaces the actor selected by a newer combat cue.
    loading?.controller.abort();
    const controller = new AbortController();
    const pending = { animation, controller, promise: Promise.resolve() };
    loading = pending;
    pending.promise = loadCharacterModelAppearance(
      options.appearance,
      animation,
      controller.signal,
      { sources: options.sources },
    )
      .then((model) => {
        if (disposed || controller.signal.aborted) {
          model.dispose();
          return;
        }
        models.push(entry(model));
        if (models.length > 2) {
          const index = models.findIndex((record) => record !== shown);
          const previous = models.splice(index, 1)[0];
          if (previous) releaseModel(previous);
        }
        options.invalidate();
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) fail(animation, error);
      })
      .finally(() => {
        if (loading === pending) loading = undefined;
      });
    return pending.promise;
  };
  /** Start independent clip/layout reads together; their bounded caches handle repeated frame requests. */
  const prepare = async (animation: CharacterAnimationName) => {
    if (disposed) return;
    await Promise.all([loadClip(animation), loadLayout(animation)]);
  };
  try {
    options.signal.throwIfAborted();
    await prepare(options.animation);
    options.signal.throwIfAborted();
    return {
      root,
      prepare,
      dispose,
      /** A failed optional motion is settled so its cue can finish using the retained actor. */
      readyFor: (animation: CharacterAnimationName) =>
        !disposed &&
        (failed(animation) ||
          (!!clips.get(animation)?.clip &&
            models.some((record) => record.model.matchesAnimationLayout(animation)))),
      duration: (animation: CharacterAnimationName) =>
        clips.get(animation)?.clip?.duration ?? 0,
      hasMissingAnimations: () =>
        [...failures.values()].some((retryAt) => retryAt > performance.now()),
      /** Sample an explicit scene time, including backwards seeks after a clamped death pose. */
      render: (animation: CharacterAnimationName, seconds: number, loop = true) => {
        if (disposed || failed(animation)) return false;
        const clip = clips.get(animation)?.clip;
        const selected =
          (shown.model.matchesAnimationLayout(animation) && shown) ||
          models.find((record) => record.model.matchesAnimationLayout(animation));
        if (!clip || !selected) {
          void prepare(animation);
          return false;
        }
        if (selected !== shown) {
          shown.model.root.removeFromParent();
          shown = selected;
          root.add(shown.model.root);
        }
        if (
          active?.model !== shown ||
          active.animation !== animation ||
          active.loop !== loop
        ) {
          shown.mixer.stopAllAction();
          const action = shown.mixer.clipAction(clip);
          action.reset().setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
          action.clampWhenFinished = !loop;
          action.play();
          active = { model: shown, animation, loop };
        }
        const action = shown.mixer.clipAction(clip);
        action.enabled = true;
        action.paused = false;
        shown.mixer.setTime(Number.isFinite(seconds) ? Math.max(0, seconds) : 0);
        return true;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

type Clip = {
  lease: ReturnType<typeof acquireCharacterModelAnimation>;
  promise: Promise<void>;
  clip?: Awaited<ReturnType<typeof acquireCharacterModelAnimation>["resource"]>;
};
