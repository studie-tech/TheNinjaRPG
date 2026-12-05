import type { AnimationClip, Camera, Matrix4 } from "three";
import { Group } from "three";
import { acquireCharacterModelAnimation } from "@/libs/rendering/world3d/characterAnimation";
import { loadCharacterModelAppearance } from "@/libs/rendering/world3d/characterAppearance";
import { createCharacterCrowd } from "@/libs/rendering/world3d/characterCrowd";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/** Batch each appearance by its actual physical grip; callers retain simulation identity, motion timing and collision rules. */
export const createCharacterMotionCrowds = async (
  looks: readonly {
    appearance: SpriteAppearance;
    animations: readonly CharacterAnimationName[];
  }[],
  capacity: number,
  signal: AbortSignal,
  sources?: CharacterModelSources,
) => {
  signal.throwIfAborted();
  const container = new Group(),
    groups: CrowdGroup[] = [],
    families = new Map<number, Map<CharacterAnimationName, CrowdGroup>>(),
    models: Awaited<ReturnType<typeof loadCharacterModelAppearance>>[] = [],
    leases: ReturnType<typeof acquireCharacterModelAnimation>[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const group of groups) group.crowd.dispose();
    for (const model of models) model.dispose();
    for (const lease of leases) lease.release();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const results = await Promise.allSettled(
      looks.map(async (look, index) => {
        const clips = new Map<CharacterAnimationName, AnimationClip>(),
          names = [...new Set(look.animations)];
        if (!names.length) throw new Error("A character crowd needs a motion");
        await Promise.all(
          names.map(async (name) => {
            const lease = acquireCharacterModelAnimation(look.appearance.body, name);
            leases.push(lease);
            const clip = await lease.resource;
            signal.throwIfAborted();
            clips.set(name, clip);
          }),
        );
        const selected = new Map<CharacterAnimationName, CrowdGroup>();
        families.set(index, selected);
        for (const name of names) {
          if (selected.has(name)) continue;
          const model = await loadCharacterModelAppearance(
            look.appearance,
            name,
            signal,
            { sources },
          );
          if (signal.aborted || disposed) {
            model.dispose();
            signal.throwIfAborted();
            throw new Error("Character crowd was disposed");
          }
          models.push(model);
          const matching = names.filter(
            (other) => !selected.has(other) && model.matchesAnimationLayout(other),
          );
          const crowd = createCharacterCrowd(
            model,
            matching.map((other) => {
              const clip = clips.get(other);
              if (!clip) throw new Error("Character motion is unavailable");
              return clip;
            }),
            capacity,
            { effects: true },
          );
          const group = { crowd, clips };
          groups.push(group);
          container.add(crowd.container);
          for (const other of matching) selected.set(other, group);
        }
      }),
    );
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    const group = (family: number, animation: CharacterAnimationName) => {
      const selected = families.get(family)?.get(animation);
      if (!selected) throw new Error("Character crowd motion is unavailable");
      return selected;
    };
    return {
      container,
      dispose,
      begin: (camera?: Camera) => {
        for (const group of groups) group.crowd.begin(camera);
      },
      duration: (family: number, animation: CharacterAnimationName) =>
        group(family, animation).clips.get(animation)?.duration ?? 0,
      add: (
        family: number,
        matrix: Matrix4,
        animation: CharacterAnimationName,
        seconds: number,
        loop = true,
        effect?: { opacity?: number; tint?: number },
      ) => group(family, animation).crowd.add(matrix, animation, seconds, loop, effect),
      commit: () => {
        for (const group of groups) group.crowd.commit();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

type CrowdGroup = {
  crowd: ReturnType<typeof createCharacterCrowd>;
  clips: Map<CharacterAnimationName, AnimationClip>;
};
