import type { AnimationClip, Camera, Matrix4 } from "three";
import { Group } from "three";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import { acquireCharacterModelAnimation } from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { prepareCharacterCloth } from "@/libs/rendering/world3d/characterCloth";
import { createCharacterCrowd } from "@/libs/rendering/world3d/characterCrowd";
import { composeCharacterGroundMotion } from "@/libs/rendering/world3d/characterGroundContact";
import { createCharacterPoseTextures } from "@/libs/rendering/world3d/characterPoseAtlas";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type {
  CharacterModelAnimations,
  CharacterModelDetail,
} from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/** Batch appearances by physical grip; a geometry change keeps the complete family until its replacement is ready. */
export const createCharacterMotionCrowds = async (
  looks: readonly {
    appearance: SpriteAppearance;
    animations: readonly CharacterAnimationName[];
  }[],
  capacity: number,
  signal: AbortSignal,
  sources?: CharacterModelSources,
  options: {
    detail?: CharacterModelDetail;
    invalidate?: () => void;
    onError?: (error: unknown) => void;
  } = {},
) => {
  signal.throwIfAborted();
  const textures = createCharacterPoseTextures(),
    container = new Group(),
    families: Family[] = [],
    owned = new Set<Geometry>(),
    leases: ReturnType<typeof acquireCharacterModelAnimation>[] = [];
  let disposed = false;
  const release = (geometry: Geometry) => {
    if (!owned.delete(geometry)) return;
    for (const crowd of geometry.crowds) crowd.dispose();
    for (const model of geometry.models) model.dispose();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const family of families) family?.pending?.controller.abort();
    for (const geometry of owned) release(geometry);
    for (const lease of leases) lease.release();
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  const build = async (
    family: Family,
    detail: CharacterModelDetail,
    request: AbortSignal,
    initial?: Geometry["models"][number],
  ) => {
    const geometry: Geometry = { selected: new Map(), crowds: [], models: [] };
    owned.add(geometry);
    try {
      const names = family.animations;
      for (const name of names) {
        if (geometry.selected.has(name)) continue;
        const model =
          initial && name === names[0]
            ? initial
            : await loadCharacterModelAppearance(family.appearance, name, request, {
                sources,
                detail,
              });
        if (disposed || request.aborted) {
          model.dispose();
          request.throwIfAborted();
          throw new Error("Character crowd was disposed");
        }
        geometry.models.push(model);
        const matching = names.filter(
          (other) =>
            !geometry.selected.has(other) && model.matchesAnimationLayout(other),
        );
        // Layouts own their finger, cloth and body motions; detail tiers reuse that exact selection.
        const key = matching.join(",");
        let shared = family.layouts.get(key);
        if (!shared) {
          shared = new Map(
            await Promise.all(
              matching.map(async (animation) => {
                const lease = acquireCharacterModelAnimation(
                  family.appearance.body,
                  animation,
                  model.animationSources,
                );
                leases.push(lease);
                const clip = await lease.resource;
                request.throwIfAborted();
                return [animation, clip] as const;
              }),
            ),
          );
          family.layouts.set(key, shared);
          for (const [animation, clip] of shared) family.clips.set(animation, clip);
        }
        const motionSources = model.animationSources;
        const motions =
          (motionSources && "motions" in motionSources
            ? motionSources.motions
            : motionSources) ?? motionReferences[family.appearance.body];
        const clips = [
          ...new Map(
            matching.map((other) => {
              const clip = shared.get(other);
              if (!clip) throw new Error("Character crowd motion is unavailable");
              // Each geometry tier owns its clearance; body and cloth downloads stay shared.
              const fitted = composeCharacterGroundMotion(
                clip,
                motions[clip.name as keyof CharacterModelAnimations].sha256,
                motionSources && "motions" in motionSources
                  ? motionSources.contacts
                  : [],
              );
              return [clip.name, fitted] as const;
            }),
          ).values(),
        ];
        await prepareCharacterCloth(model.root, clips);
        request.throwIfAborted();
        if (disposed) throw new Error("Character crowd was disposed");
        const crowd = createCharacterCrowd(model, clips, capacity, {
          effects: true,
          textures,
        });
        geometry.crowds.push(crowd);
        for (const other of matching) geometry.selected.set(other, crowd);
      }
      return geometry;
    } catch (error) {
      release(geometry);
      throw error;
    }
  };
  const attach = (geometry: Geometry) => {
    for (const crowd of geometry.crowds) container.add(crowd.container);
  };
  const familyAt = (index: number) => {
    const family = families[index];
    if (!family) throw new Error("Character crowd appearance is unavailable");
    return family;
  };
  /** Keep retries off the frame path until the bounded backoff expires. */
  const setDetail = (index: number, detail: CharacterModelDetail): Promise<void> => {
    const family = familyAt(index);
    family.desired = detail;
    if (disposed) return Promise.resolve();
    if (family.geometry?.models.every((model) => model.matchesDetail(detail))) {
      family.pending?.controller.abort();
      family.pending = undefined;
      family.failures.delete(detail);
      return Promise.resolve();
    }
    if (family.pending?.detail === detail) return family.pending.promise;
    family.pending?.controller.abort();
    family.pending = undefined;
    if ((family.failures.get(detail) ?? 0) > performance.now())
      return Promise.resolve();
    family.failures.delete(detail);
    const pending = {
      detail,
      controller: new AbortController(),
      promise: Promise.resolve(),
    };
    family.pending = pending;
    pending.promise = build(family, detail, pending.controller.signal)
      .then((geometry) => {
        if (disposed || pending.controller.signal.aborted) {
          release(geometry);
          return;
        }
        if (family.geometry) release(family.geometry);
        family.geometry = geometry;
        attach(geometry);
        options.invalidate?.();
      })
      .catch((error: unknown) => {
        if (!disposed && !pending.controller.signal.aborted) {
          family.failures.set(detail, performance.now() + 30000);
          options.onError?.(error);
        }
      })
      .finally(() => {
        if (family.pending === pending) family.pending = undefined;
      });
    return pending.promise;
  };
  try {
    const results = await Promise.allSettled(
      looks.map(async (look, index) => {
        const names = [...new Set(look.animations)];
        const first = names[0];
        if (!first) throw new Error("A character crowd needs a motion");
        const family: Family = {
          appearance: look.appearance,
          animations: names,
          clips: new Map(),
          layouts: new Map(),
          failures: new Map(),
        };
        families[index] = family;
        const detail = options.detail ?? "full";
        const initial = await loadCharacterModelAppearance(
          look.appearance,
          first,
          signal,
          { sources, detail },
        );
        let transferred = false;
        try {
          signal.throwIfAborted();
          const pending = build(family, detail, signal, initial);
          transferred = true;
          family.geometry = await pending;
        } finally {
          if (!transferred) initial.dispose();
        }
        attach(family.geometry);
      }),
    );
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    return {
      container,
      dispose,
      setDetail,
      begin: (camera?: Camera) => {
        for (const [index, family] of families.entries()) {
          const detail = family.desired,
            retryAt = detail && family.failures.get(detail);
          if (detail && retryAt && performance.now() >= retryAt)
            void setDetail(index, detail);
        }
        for (const family of families)
          for (const crowd of family.geometry?.crowds ?? []) crowd.begin(camera);
      },
      duration: (index: number, animation: CharacterAnimationName) =>
        familyAt(index).clips.get(animation)?.duration ?? 0,
      add: (
        index: number,
        matrix: Matrix4,
        animation: CharacterAnimationName,
        seconds: number,
        loop = true,
        effect?: { opacity?: number; tint?: number },
      ) => {
        const family = familyAt(index),
          crowd = family.geometry?.selected.get(animation),
          clip = family.clips.get(animation);
        if (!crowd || !clip) throw new Error("Character crowd motion is unavailable");
        crowd.add(matrix, clip.name, seconds, loop, effect);
      },
      commit: () => {
        for (const family of families)
          for (const crowd of family.geometry?.crowds ?? []) crowd.commit();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

type Geometry = {
  models: Awaited<ReturnType<typeof loadCharacterModelAppearance>>[];
  crowds: ReturnType<typeof createCharacterCrowd>[];
  selected: Map<CharacterAnimationName, ReturnType<typeof createCharacterCrowd>>;
};
type Family = {
  appearance: SpriteAppearance;
  animations: readonly CharacterAnimationName[];
  clips: Map<CharacterAnimationName, AnimationClip>;
  layouts: Map<string, Map<CharacterAnimationName, AnimationClip>>;
  geometry?: Geometry;
  failures: Map<CharacterModelDetail, number>;
  desired?: CharacterModelDetail;
  pending?: {
    detail: CharacterModelDetail;
    controller: AbortController;
    promise: Promise<void>;
  };
};
