import { AnimationClip, QuaternionKeyframeTrack } from "three";
import references from "@/drizzle/data/characterModels/animations.json";
import { characterPreviewAnimation } from "@/libs/characterSprites/actions";
import { composeCharacterClothMotion } from "@/libs/rendering/world3d/characterClothMotions";
import {
  type CharacterGroundContact,
  composeCharacterGroundMotion,
} from "@/libs/rendering/world3d/characterGroundContact";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type {
  CharacterModelAnimations,
  CharacterModelGrip,
} from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  CharacterBody,
  CharacterDirection,
} from "@/validators/characterSprites";

const gripped = new WeakMap<AnimationClip, GripCache>();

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
        ? composeCharacterGroundMotion(
            composeCharacterGripMotion(
              composeCharacterClothMotion(clip, sources.cloth),
              sources.grips ?? [],
            ),
            (motions ?? references[body])[key].sha256,
            sources.contacts,
          )
        : clip;
    }),
    release: lease.release,
  };
};

/** Runtime additions remain lease-owned and never change the published body motion references. */
export type CharacterModelMotionSources =
  | CharacterModelAnimations
  | {
      motions: CharacterModelAnimations;
      cloth: readonly AnimationClip[];
      grips?: readonly CharacterModelGrip[];
      contacts?: readonly CharacterGroundContact[];
    };

/** Share fitted finger tracks across outfits; defeat retains its authored equipment-release pose. */
export const composeCharacterGripMotion = (
  body: AnimationClip,
  grips: readonly CharacterModelGrip[],
) => {
  if (!grips.length || body.name === "die") return body;
  const poses = [...new Set(grips)].sort((a, b) =>
    (a[0]?.bone ?? "").localeCompare(b[0]?.bone ?? ""),
  );
  let cache = gripped.get(body);
  if (!cache) {
    cache = { next: new WeakMap() };
    gripped.set(body, cache);
  }
  for (const pose of poses) {
    let child = cache.next.get(pose);
    if (!child) {
      child = { next: new WeakMap() };
      cache.next.set(pose, child);
    }
    cache = child;
  }
  if (cache.clip) return cache.clip;
  const fingers = new Map<string, QuaternionKeyframeTrack>();
  for (const grip of poses)
    for (const { bone, rotation } of grip) {
      const name = `${bone}.quaternion`;
      if (fingers.has(name))
        throw new Error("Equipment cannot pose the same finger twice.");
      fingers.set(
        name,
        new QuaternionKeyframeTrack(
          name,
          [0, body.duration],
          [...rotation, ...rotation],
        ),
      );
    }
  cache.clip = new AnimationClip(
    body.name,
    body.duration,
    [...body.tracks.filter((track) => !fingers.has(track.name)), ...fingers.values()],
    body.blendMode,
  );
  return cache.clip;
};

/** Physical yaw for the shared six character-facing directions; south faces +Z. */
export const characterModelYaw = (direction: CharacterDirection) =>
  [Math.PI, -Math.PI / 3, 0, Math.PI / 3, (-Math.PI * 2) / 3, (Math.PI * 2) / 3][
    direction
  ] ?? 0;

type GripCache = { next: WeakMap<CharacterModelGrip, GripCache>; clip?: AnimationClip };
