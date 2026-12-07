import type { AnimationClip } from "three";
import references from "@/drizzle/data/characterModels/animations.json";
import { characterPreviewAnimation } from "@/libs/characterSprites/actions";
import { composeCharacterClothMotion } from "@/libs/rendering/world3d/characterClothMotions";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelAnimations } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  CharacterBody,
  CharacterDirection,
} from "@/validators/characterSprites";

/** Lease one requested motion clip independently of an actor's clothes and geometry. */
export const acquireCharacterModelAnimation = (
  body: CharacterBody,
  animation: CharacterAnimationName,
  sources?: CharacterModelMotionSources,
) => {
  const mapped = characterPreviewAnimation(animation);
  const key = mapped === "stand" ? "idle" : mapped;
  const motions = sources && "motions" in sources ? sources.motions : sources;
  const lease = acquireModelMedia((motions ?? references[body])[key]);
  return {
    resource: lease.resource.then((model) => {
      const clip = model.animations.find((entry) => entry.name === key);
      if (!clip) throw new Error("Character animation is unavailable");
      return sources && "motions" in sources
        ? composeCharacterClothMotion(clip, sources.cloth)
        : clip;
    }),
    release: lease.release,
  };
};

/** Runtime additions remain lease-owned and never change the published body motion references. */
export type CharacterModelMotionSources =
  | CharacterModelAnimations
  | { motions: CharacterModelAnimations; cloth: readonly AnimationClip[] };

/** Physical yaw for the shared six character-facing directions; south faces +Z. */
export const characterModelYaw = (direction: CharacterDirection) =>
  [Math.PI, -Math.PI / 3, 0, Math.PI / 3, (-Math.PI * 2) / 3, (Math.PI * 2) / 3][
    direction
  ] ?? 0;
