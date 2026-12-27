import {
  AnimationClip,
  type Camera,
  Group,
  type Matrix4,
  Mesh,
  SkinnedMesh,
} from "three";
import {
  acquireCharacterModelAnimation,
  fitCharacterGroundMotion,
} from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { prepareCharacterCloth } from "@/libs/rendering/world3d/characterCloth";
import {
  type CrowdAppearance,
  createCharacterCrowd,
} from "@/libs/rendering/world3d/characterCrowd";
import { createCharacterPoseTextures } from "@/libs/rendering/world3d/characterPoseAtlas";
import {
  fittedSilhouetteHeight,
  prepareNativeCrowdSilhouettes,
} from "@/libs/rendering/world3d/characterSilhouette";
import { characterWalkCycles } from "@/libs/rendering/world3d/characterWalk";
import type { loadFittedArcher } from "@/libs/rendering/world3d/fittedArchery";
import {
  loadFittedCombatMotion,
  raiderWeapon,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { CharacterModelDetail } from "@/validators/characterModel";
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
    const mode = signal.aborted ? "cancelQueued" : undefined;
    for (const lease of leases) lease.release(mode);
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  const build = async (
    family: Family,
    detail: CharacterModelDetail,
    request: AbortSignal,
  ) => {
    const geometry: Geometry = { detail, selected: new Map(), crowds: [], models: [] };
    owned.add(geometry);
    try {
      const names = family.animations;
      const weapon = family.weapon;
      if (weapon === "Bow") {
        let model: Awaited<ReturnType<typeof loadFittedArcher>>;
        try {
          const archery = await import("@/libs/rendering/world3d/fittedArchery");
          request.throwIfAborted();
          model = await archery.loadFittedArcher(
            family.appearance,
            detail,
            request,
            sources,
            options.invalidate ?? (() => {}),
            options.onError ?? (() => {}),
          );
          request.throwIfAborted();
          if (disposed) throw new Error("Character crowd was disposed");
          if (model) {
            const clips = names.map((name) => {
              const clip = model?.clips.find((c) => c.name === name);
              if (!clip) throw new Error("Missing archery cue");
              return [name, clip] as const;
            });
            const crowd = createCharacterCrowd(model, model.clips, capacity, {
              effects: true,
              invalidate: options.invalidate,
              textures,
              fitted: { sockets: [], pose: model.pose },
            });
            geometry.crowds.push(crowd);
            geometry.models.push({
              matchesDetail: (candidate) => candidate === detail,
              dispose: model.dispose,
            });
            for (const [name, clip] of clips) {
              geometry.selected.set(name, crowd);
              family.clips.set(name, clip);
            }
            family.contacts.set("shoot", model.contact);
            return geometry;
          }
        } catch (error) {
          model?.dispose();
          if (disposed || request.aborted || family.clips.size) throw error;
          options.onError?.(error);
        }
        // Keep a resident fitted rig if its replacement tier is unavailable.
        if (family.clips.size) throw new Error("Unavailable fitted crowd tier");
        family.weapon = undefined;
      } else if (weapon) {
        const motion = await loadFittedCombatMotion({
          appearance: family.appearance,
          crowd: true,
          sources,
          signal: request,
          detail,
          // Prepare the smallest band and its two neighbouring cuts while painting.
          height: detail === "distant" ? 1 : Infinity,
          cues: new Set(names),
          invalidate: options.invalidate ?? (() => {}),
          onError: options.onError ?? (() => {}),
        });
        if (motion) {
          if (disposed || request.aborted) {
            motion.dispose();
            request.throwIfAborted();
            throw new Error("Character crowd was disposed");
          }
          try {
            const { root } = motion,
              skin = root.getObjectByName("Body"),
              item = root.getObjectByName(weapon),
              shield =
                weapon === "Sword" ? root.getObjectByName("RashoumonGate") : undefined;
            if (
              !(skin instanceof SkinnedMesh) ||
              !(item instanceof Mesh) ||
              (weapon === "Sword" && !(shield instanceof Mesh))
            )
              throw new Error("Missing raider rig");
            const clips = names.map(
              (name) => new AnimationClip(name, motion.duration(name), []),
            );
            const crowd = createCharacterCrowd(
              { root, skeleton: skin.skeleton },
              clips,
              capacity,
              {
                effects: true,
                invalidate: options.invalidate,
                textures,
                fitted: {
                  drape: motion.drape,
                  // Gear detaches during defeat. Each release needs its own trajectory.
                  sockets: shield ? [item, shield] : [item],
                  pose: (clip, time) => {
                    const cue = clip.name as CharacterAnimationName;
                    if (!motion.render(cue, time, cue === "combat" || cue === "walk"))
                      throw new Error("Missing raider motion");
                  },
                },
              },
            );
            geometry.crowds.push(crowd);
            geometry.models.push({
              matchesDetail: (candidate) => candidate === detail,
              dispose: motion.dispose,
            });
            for (const clip of clips) {
              const cue = clip.name as CharacterAnimationName;
              geometry.selected.set(cue, crowd);
              family.clips.set(cue, clip);
              const contact = motion.contact?.(cue);
              if (contact !== undefined) family.contacts.set(cue, contact);
            }
            // Both arena controllers report distance in standard walk cycles.
            family.walkRate = motion.strideLengths
              ? 1 / (characterWalkCycles(1, 1) * motion.strideLengths.walk)
              : 1;
            return geometry;
          } catch (error) {
            motion.dispose();
            if (family.clips.size) throw error;
            options.onError?.(error);
          }
        }
        request.throwIfAborted();
        if (disposed || family.clips.size)
          throw new Error("Unavailable fitted crowd tier");
        family.weapon = undefined;
      }
      for (const name of names) {
        if (geometry.selected.has(name)) continue;
        const model = await loadCharacterModelAppearance(
          family.appearance,
          name,
          request,
          { sources, detail },
        );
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
        const clips = [
          ...new Map(
            matching.map((other) => {
              const clip = shared.get(other);
              if (!clip) throw new Error("Character crowd motion is unavailable");
              const fitted = fitCharacterGroundMotion(
                clip,
                family.appearance.body,
                model.animationSources,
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
          invalidate: options.invalidate,
          textures,
        });
        geometry.crowds.push(crowd);
        if (detail === "distant" && names.includes("die")) {
          const archer =
            names.includes("shoot") &&
            family.appearance.layers.some(
              ({ slot, profile }) => slot === "HAND" && profile === "bow",
            );
          await prepareNativeCrowdSilhouettes(crowd.container, request, archer);
          request.throwIfAborted();
          if (disposed) throw new Error("Character crowd was disposed");
        }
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
  /** A lower tier can share the same family motion leases while the foreground remains visible. */
  const setBackgroundDetail = (index: number, detail?: CharacterModelDetail) => {
    const family = familyAt(index);
    if (disposed) return Promise.resolve();
    if (family.background === undefined) {
      if (!detail) return Promise.resolve();
      family.background = families.length;
      families.push({
        lookIndex: family.lookIndex,
        appearance: family.appearance,
        animations: family.animations,
        weapon: family.weapon,
        clips: family.clips,
        contacts: family.contacts,
        layouts: family.layouts,
        failures: new Map(),
      });
    }
    if (detail) return setDetail(family.background, detail);
    const background = familyAt(family.background);
    background.pending?.controller.abort();
    background.pending = undefined;
    background.desired = undefined;
    if (background.geometry) release(background.geometry);
    background.geometry = undefined;
    return Promise.resolve();
  };
  try {
    const results = await Promise.allSettled(
      looks.map(async (look, index) => {
        const motions = new Set(look.animations),
          names = [...motions];
        const first = names[0];
        if (!first) throw new Error("A character crowd needs a motion");
        const family: Family = {
          lookIndex: index,
          appearance: look.appearance,
          animations: names,
          weapon: raiderWeapon(look.appearance, motions),
          clips: new Map(),
          contacts: new Map(),
          layouts: new Map(),
          failures: new Map(),
        };
        families[index] = family;
        const detail = options.detail ?? "full";
        family.geometry = await build(family, detail, signal);
        attach(family.geometry);
      }),
    );
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    return {
      container,
      dispose,
      setDetail,
      setBackgroundDetail,
      begin: (camera?: Camera, keepShadowCasters = false) => {
        for (const [index, family] of families.entries()) {
          const detail = family.desired,
            retryAt = detail && family.failures.get(detail);
          if (detail && retryAt && performance.now() >= retryAt)
            void setDetail(index, detail);
        }
        for (const family of families)
          for (const crowd of family.geometry?.crowds ?? [])
            crowd.begin(camera, keepShadowCasters);
      },
      contact: (index: number, animation: CharacterAnimationName) =>
        familyAt(index).contacts.get(animation),
      duration: (index: number, animation: CharacterAnimationName) =>
        animation === "die" && familyAt(index).weapon
          ? raiderFallSeconds
          : (familyAt(index).clips.get(animation)?.duration ?? 0),
      add: (
        index: number,
        matrix: Matrix4,
        animation: CharacterAnimationName | "draw",
        seconds: number,
        loop = true,
        effect?: CrowdAppearance & { background?: boolean },
      ) => {
        const family = familyAt(index),
          background =
            effect?.background && family.background !== undefined
              ? familyAt(family.background).geometry
              : undefined,
          cue = animation === "draw" ? "shoot" : animation,
          crowd = (background ?? family.geometry)?.selected.get(cue),
          clip = family.clips.get(cue);
        if (!crowd || !clip) throw new Error("Character crowd motion is unavailable");
        const scale =
          animation === "walk"
            ? (family.walkRate ?? 1)
            : animation === "die" && family.weapon
              ? clip.duration / raiderFallSeconds
              : 1;
        crowd.add(
          matrix,
          animation === "draw" && family.weapon === "Bow" ? "draw" : clip.name,
          seconds * scale,
          loop,
          effect,
        );
      },
      commit: (heights?: Float32Array, prepare?: "silhouette") => {
        for (const family of families) {
          const geometry = family.geometry;
          if (!geometry) continue;
          // Both batches share a projected height but use their own resident tier.
          const projected = heights?.[family.lookIndex];
          const height = family.weapon
            ? fittedSilhouetteHeight(geometry.detail, projected ?? Infinity)
            : geometry.detail === "distant"
              ? projected
              : undefined;
          for (const crowd of geometry.crowds) crowd.commit(height, prepare);
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

type Geometry = {
  detail: CharacterModelDetail;
  models: Pick<
    Awaited<ReturnType<typeof loadCharacterModelAppearance>>,
    "dispose" | "matchesDetail"
  >[];
  crowds: ReturnType<typeof createCharacterCrowd>[];
  selected: Map<CharacterAnimationName, ReturnType<typeof createCharacterCrowd>>;
};
// A fallen raider occupies a presentation slot for the same interval on either rig.
const raiderFallSeconds = 1.467;
type Family = {
  lookIndex: number;
  weapon: ReturnType<typeof raiderWeapon>;
  walkRate?: number;
  appearance: SpriteAppearance;
  animations: readonly CharacterAnimationName[];
  clips: Map<CharacterAnimationName, AnimationClip>;
  contacts: Map<CharacterAnimationName, number>;
  layouts: Map<string, Map<CharacterAnimationName, AnimationClip>>;
  geometry?: Geometry;
  failures: Map<CharacterModelDetail, number>;
  desired?: CharacterModelDetail;
  background?: number;
  pending?: {
    detail: CharacterModelDetail;
    controller: AbortController;
    promise: Promise<void>;
  };
};
