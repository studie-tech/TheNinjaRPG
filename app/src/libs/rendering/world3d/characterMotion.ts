import type { AnimationClip } from "three";
import { AnimationMixer, Group, LoopOnce, LoopRepeat } from "three";
import {
  acquireCharacterModelAnimation,
  fitCharacterGroundMotion,
} from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import {
  isCharacterClothReady,
  prepareCharacterCloth,
} from "@/libs/rendering/world3d/characterCloth";
import { sampleCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import { sampleCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import { sampleCharacterEyes } from "@/libs/rendering/world3d/characterShading";
import { createCharacterSilhouette } from "@/libs/rendering/world3d/characterSilhouette";
import {
  humanStrideLengths,
  strideBlendLift,
  type TravelStride,
} from "@/libs/rendering/world3d/characterWalk";
import {
  retargetHumanMotion,
  type TravelGait,
} from "@/libs/rendering/world3d/humanMotion";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

// Leading knuckles in model space at the human punch clip's impact marker.
const punchContacts = {
  male: { x: 0, y: 1.295, z: 0.869 },
  female: { x: -0.002, y: 1.227, z: 0.795 },
};

/**
 * Own one visible rig and at most one alternate geometry/detail layout. Ordinary motion changes reuse
 * geometry; a different physical grip loads beside the visible actor and swaps only when ready.
 */
export const createCharacterModelMotion = async (options: {
  sources?: CharacterModelSources;
  travel?: boolean;
  appearance: SpriteAppearance;
  animation: CharacterAnimationName;
  detail?: CharacterModelDetail;
  height?: number;
  signal: AbortSignal;
  invalidate: () => void;
  /** Optional motion failures retain the visible actor and must not hold combat replay indefinitely. */
  onError: (error: unknown) => void;
}) => {
  const initial = await loadCharacterModelAppearance(
    options.appearance,
    options.animation,
    options.signal,
    { sources: options.sources, detail: options.detail, height: options.height },
  );
  const root = new Group();
  type Model = Awaited<ReturnType<typeof loadCharacterModelAppearance>>;
  const movementOf = (model: Model) =>
    model.animationSources && "movement" in model.animationSources
      ? model.animationSources.movement
      : undefined;
  const movement = movementOf(initial);
  const entry = (model: Model, detail: CharacterModelDetail) => ({
    detail,
    model,
    ground: model.root.position.y,
    mixer: new AnimationMixer(model.root),
    clips: new Map<CharacterAnimationName, AnimationClip>(),
    strides: new Map<TravelGait, AnimationClip>(),
    idleDuration: movementOf(model)?.clips.find((clip) => clip.name === "idle")
      ?.duration,
  });
  const bindClip = (
    layout: ReturnType<typeof entry>,
    animation: CharacterAnimationName,
    clip: AnimationClip,
  ) => {
    if (layout.model.matchesAnimationLayout(animation)) {
      const grounded = fitCharacterGroundMotion(
        clip,
        options.appearance.body,
        layout.model.animationSources,
      );
      layout.clips.set(animation, grounded);
      const sources = layout.model.animationSources;
      if (
        options.travel &&
        animation === "walk" &&
        sources &&
        "movement" in sources &&
        sources.movement
      ) {
        for (const gait of ["jog", "sprint"] as const) {
          layout.strides.set(
            gait,
            retargetHumanMotion(grounded, sources.movement, gait),
          );
        }
      }
    }
  };
  const readyClip = (
    layout: ReturnType<typeof entry>,
    animation: CharacterAnimationName,
    gait?: TravelGait,
  ) => {
    const clip =
      gait && gait !== "walk" ? layout.strides.get(gait) : layout.clips.get(animation);
    return clip && isCharacterClothReady(layout.model.root, clip) ? clip : undefined;
  };
  const readyStride = (layout: ReturnType<typeof entry>, stride: TravelStride) =>
    readyClip(layout, "walk", stride.gait) &&
    (!stride.blend || readyClip(layout, "walk", stride.blend.gait));
  let shown = entry(initial, options.detail ?? "full");
  const models = [shown];
  root.add(initial.root);
  const clips = new Map<CharacterAnimationName, Clip>();
  const failures = new Map<CharacterAnimationName, number>();
  const detailFailures = new Map<string, number>();
  let detail = shown.detail;
  let height = options.height ?? Infinity;
  const silhouette = createCharacterSilhouette(options.invalidate);
  const updateSilhouette = () =>
    silhouette.update(shown.model.root, shown.detail === "distant" ? height : Infinity);
  let loading:
    | {
        animation: CharacterAnimationName;
        detail: CharacterModelDetail;
        controller: AbortController;
        promise: Promise<void>;
      }
    | undefined;
  let disposed = false;
  let active:
    | {
        model: (typeof models)[number];
        clip: AnimationClip;
        animation: CharacterAnimationName;
        loop: boolean;
        secondary?: AnimationClip;
        time?: number;
        weight?: number;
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
    silhouette.restore();
    for (const model of models) releaseModel(model);
    models.length = 0;
    const mode = options.signal.aborted ? "cancelQueued" : undefined;
    for (const clip of clips.values()) clip.lease.release(mode);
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
    const model = models.find((record) =>
      record.model.matchesAnimationLayout(animation),
    );
    if (!model) return Promise.resolve();
    const lease = acquireCharacterModelAnimation(
      options.appearance.body,
      animation,
      model.model.animationSources,
    );
    const record: Clip = { lease, promise: Promise.resolve() };
    clips.set(animation, record);
    record.promise = lease.resource
      .then((clip) => {
        if (disposed) return;
        for (const layout of models) bindClip(layout, animation, clip);
        record.clip = clip;
        options.invalidate();
      })
      .catch((error: unknown) => {
        if (clips.get(animation) === record) {
          for (const layout of models) layout.clips.delete(animation);
          clips.delete(animation);
          lease.release();
        }
        fail(animation, error);
      });
    return record.promise;
  };
  const loadLayout = (animation: CharacterAnimationName) => {
    if (
      models.some(
        (record) =>
          record.model.matchesAnimationLayout(animation) &&
          record.model.matchesDetail(detail),
      )
    )
      return Promise.resolve();
    if (loading?.animation === animation && loading.detail === detail)
      return loading.promise;
    const key = `${animation}/${detail}`;
    if (
      disposed ||
      failed(animation) ||
      (detailFailures.get(key) ?? 0) > performance.now()
    )
      return Promise.resolve();
    // A superseded grip never replaces the actor selected by a newer combat cue.
    loading?.controller.abort();
    const controller = new AbortController();
    const pending = { animation, detail, controller, promise: Promise.resolve() };
    loading = pending;
    pending.promise = loadCharacterModelAppearance(
      options.appearance,
      animation,
      controller.signal,
      { sources: options.sources, detail: pending.detail, height },
    )
      .then(async (model) => {
        if (disposed || controller.signal.aborted) {
          model.dispose();
          return;
        }
        // Zoom can change clearance while a pose is held. Prepare each resident motion
        // for the new mesh before it can replace the visible actor.
        const next = entry(model, pending.detail);
        try {
          // A clip may finish loading while another garment trajectory is baking.
          for (;;) {
            const motions: AnimationClip[] = [];
            for (const [name, record] of clips) {
              if (!record.clip || next.clips.has(name)) continue;
              bindClip(next, name, record.clip);
              const clip = next.clips.get(name);
              if (!clip) continue;
              motions.push(clip);
              if (name === "walk") motions.push(...next.strides.values());
            }
            if (!motions.some((clip) => !isCharacterClothReady(model.root, clip)))
              break;
            await prepareCharacterCloth(model.root, motions);
            controller.signal.throwIfAborted();
          }
        } catch (error) {
          releaseModel(next);
          throw error;
        }
        models.push(next);
        if (models.length > 2) {
          const index = models.findIndex((record) => record !== shown);
          const previous = models.splice(index, 1)[0];
          if (previous) releaseModel(previous);
        }
        options.invalidate();
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          if (models.some((record) => record.model.matchesAnimationLayout(animation))) {
            // Optional geometry failure keeps the ready pose animating and backs off further downloads.
            detailFailures.set(key, performance.now() + 30000);
            options.onError(error);
          } else fail(animation, error);
        }
      })
      .finally(() => {
        if (loading === pending) loading = undefined;
      });
    return pending.promise;
  };
  /** Start independent clip/layout reads together; their bounded caches handle repeated frame requests. */
  const prepare = async (animation: CharacterAnimationName) => {
    if (disposed) return;
    try {
      await Promise.all([loadClip(animation), loadLayout(animation)]);
      // A new physical grip supplies its own motion sources once its layout has loaded.
      await loadClip(animation);
      if (disposed || failed(animation)) return;
      await Promise.all(
        models.map((record) => {
          const clip = record.clips.get(animation);
          return (
            clip &&
            prepareCharacterCloth(
              record.model.root,
              animation === "walk" ? [clip, ...record.strides.values()] : [clip],
            )
          );
        }),
      );
      if (!disposed) options.invalidate();
    } catch (error) {
      fail(animation, error);
    }
  };
  try {
    options.signal.throwIfAborted();
    await prepare(options.animation);
    options.signal.throwIfAborted();
    return {
      root,
      ...(movement
        ? {
            humanBody: movement.body,
            punchContact: punchContacts[movement.body],
            // Alternate grips can rotate the wrist away from the closed fist.
            hasStandardPunch() {
              return models.every(({ model }) => {
                const sources = model.animationSources;
                if (!sources || !("movement" in sources) || !sources.movement)
                  return false;
                const { left, right } = sources.movement;
                return (
                  !left &&
                  (!right || sources.rightCarry === "shuriken") &&
                  (!sources.armClearance || sources.armClearance === "weapon")
                );
              });
            },
          }
        : {}),
      ...(movement && options.travel
        ? { strideLengths: humanStrideLengths[movement.body] }
        : {}),
      ...(initial.meleeReach ? { meleeReach: initial.meleeReach } : {}),
      prepare,
      dispose,
      currentDetail: () => shown.detail,
      /** Request geometry without hiding the ready actor or restarting its motion clock. */
      setDetail: (next: CharacterModelDetail, pixels = height) => {
        if (disposed) return;
        height = pixels;
        updateSilhouette();
        if (detail === next) return;
        detail = next;
        loading?.controller.abort();
        loading = undefined;
      },
      /** A failed optional motion is settled so its cue can finish using the retained actor. */
      readyFor: (animation: CharacterAnimationName, stride?: TravelStride) => {
        return (
          !disposed &&
          (failed(animation) ||
            models.some(
              (record) =>
                readyClip(record, animation) &&
                (!stride || readyStride(record, stride)),
            ))
        );
      },
      duration: (animation: CharacterAnimationName) =>
        clips.get(animation)?.clip?.duration ?? 0,
      hasMissingAnimations: () =>
        [...failures.values()].some((retryAt) => retryAt > performance.now()),
      /** Sample an explicit scene time, including backwards seeks after a clamped death pose. */
      render: (
        animation: CharacterAnimationName,
        seconds: number,
        loop = true,
        stride?: TravelStride,
      ) => {
        if (disposed || failed(animation)) return false;
        const compatible = (record: (typeof models)[number]) =>
          readyClip(record, animation);
        const travel = animation === "walk" ? stride : undefined;
        // A newly loaded detail level can have its walk before the sprint cloth is ready.
        const preferred = models.find(
          (record) =>
            compatible(record) &&
            record.model.matchesDetail(detail) &&
            (!travel || readyStride(record, travel)),
        );
        const selected =
          preferred ||
          (travel &&
            models.find(
              (record) => compatible(record) && readyStride(record, travel),
            )) ||
          (compatible(shown) && shown) ||
          models.find(compatible);
        // The visible pose can keep playing while a queued action loads its grip.
        // An optional detail change for that pose must not cancel the action.
        if (!preferred && !loading) void loadLayout(animation);
        if (!selected) {
          void prepare(animation);
          return false;
        }
        const primary = travel && readyClip(selected, animation, travel.gait);
        const clip = primary ?? selected.clips.get(animation);
        if (!clip) return false;
        const blend = primary && travel?.blend;
        const secondary = blend && readyClip(selected, animation, blend.gait);
        const weight = secondary && blend ? blend.weight : 0;
        if (selected !== shown) {
          shown.model.root.removeFromParent();
          shown = selected;
          root.add(shown.model.root);
          updateSilhouette();
        }
        if (
          active?.model !== shown ||
          active.clip !== clip ||
          active.secondary !== secondary ||
          active.animation !== animation ||
          active.loop !== loop
        ) {
          shown.mixer.stopAllAction();
          const action = shown.mixer.clipAction(clip);
          action.reset().setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
          action.clampWhenFinished = !loop;
          action.play();
          if (secondary) shown.mixer.clipAction(secondary).reset().play();
          active = { model: shown, clip, secondary, animation, loop };
        }
        const action = shown.mixer.clipAction(clip),
          elapsed = Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
          playback =
            animation === "idle" && loop && selected.idleDuration
              ? (elapsed * clip.duration) / selected.idleDuration
              : elapsed,
          time = loop ? playback % clip.duration : Math.min(playback, clip.duration);
        // Reduced-motion scenes and completed falls retain their pose while other actors and effects advance.
        if (active.time !== time || active.weight !== weight) {
          action.enabled = true;
          action.paused = false;
          if (active.weight !== weight) {
            action.setEffectiveWeight(1 - weight);
            if (secondary) shown.mixer.clipAction(secondary).setEffectiveWeight(weight);
            active.weight = weight;
          }
          shown.mixer.setTime(playback);
          if (shown.strides.size)
            shown.model.root.position.y =
              shown.ground +
              (travel && secondary ? strideBlendLift(travel.gait, weight) : 0);
          sampleCharacterEquipment(
            shown.model.root,
            shown.mixer,
            clip,
            action.time,
            secondary,
            weight,
          );
          active.time = time;
        }
        sampleCharacterEyes(shown.model.root, animation, elapsed);
        sampleCharacterFlames(
          shown.model.root,
          seconds,
          animation === "die" ? action.time / clip.duration : 0,
        );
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
