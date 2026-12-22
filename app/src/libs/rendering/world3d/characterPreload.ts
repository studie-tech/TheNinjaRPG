import motionReferences from "@/drizzle/data/characterModels/animations.json";
import locomotion from "@/drizzle/data/characterModels/locomotion.json";
import {
  characterModelAppearancePlan,
  characterModelMotionPlan,
} from "@/libs/rendering/world3d/characterAppearance";
import { characterRig, hasCombatBase } from "@/libs/rendering/world3d/characterRig";
import casters from "@/libs/rendering/world3d/fittedCasters.json";
import {
  fittedModelReferences,
  resolveWornOutfit,
} from "@/libs/rendering/world3d/fittedModelReferences";
import movement from "@/libs/rendering/world3d/fittedMovement.json";
import {
  acquireCharacterModelProfile,
  type CharacterModelSources,
} from "@/libs/rendering/world3d/modelProfile";
import { readWorldDetailChoices } from "@/libs/visualEffects";
import { prefetchMedia } from "@/utils/image";
import type {
  CharacterModelDetail,
  CharacterModelProfile,
} from "@/validators/characterModel";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Raw native geometry, shared textures and the opening combat clip for the selected rig and hand. */
export const openingModelMediaUrls = (
  appearance: SpriteAppearance,
  definitions: ReadonlyMap<string, CharacterModelProfile>,
  detail: CharacterModelDetail = "medium",
  fitted = false,
) => {
  const plan = characterModelAppearancePlan(appearance, definitions, "combat", fitted);
  const { rig, motions } = characterModelMotionPlan(
    plan,
    definitions.get("body"),
    appearance.body,
  );
  const media = [rig, ...plan.map((piece) => piece.variant)].map(
    (variant) =>
      (detail === "full" ? undefined : variant.detail?.[detail]) ?? variant.media,
  );
  media.push((motions ?? motionReferences[appearance.body]).combat);
  if (fitted) media.push(locomotion[appearance.body]);
  return [
    ...new Set(
      media.flatMap((reference) => [
        reference.url,
        ...(reference.textures?.map((texture) => texture.url) ?? []),
      ]),
    ),
  ];
};

/** Warm one outfit through shared definitions and bounded low-priority HTTP reads, without creating an actor. */
export const preloadCombatCharacter = async (
  appearance: SpriteAppearance,
  sources: CharacterModelSources,
) => {
  const references = await sources();
  const lookup = (id: string) => references[id];
  // Field fighters share both motion banks across stowed and drawn grips.
  // Leave the grip and its action clips to the encounter.
  if (
    characterRig() === "field" &&
    hasCombatBase(appearance, true) &&
    fittedModelReferences(appearance, lookup)
  ) {
    const { body } = appearance;
    return prefetchMedia({ textures: [movement[body].travel.url, casters[body].url] });
  }
  const outfit = await resolveWornOutfit(appearance, lookup);
  const fitted = outfit?.references;
  const ids = fitted
    ? [...fitted.keys()]
    : [...new Set(["body", ...appearance.layers.map((layer) => layer.profile)])];
  const releases: (() => void)[] = [];
  try {
    const definitions = new Map(
      await Promise.all(
        ids.map(async (id) => {
          const reference = fitted?.get(id) ?? references[id];
          if (reference?.format !== "model")
            throw new Error("Combat character model is unavailable");
          const lease = acquireCharacterModelProfile(id, reference);
          releases.push(lease.release);
          return [id, await lease.resource] as const;
        }),
      ),
    );
    // The middle gameplay tier avoids downloading preview geometry for background warmup.
    await prefetchMedia({
      textures: openingModelMediaUrls(
        outfit?.appearance ?? appearance,
        definitions,
        readWorldDetailChoices().models === "distant" ? "distant" : "medium",
        Boolean(fitted),
      ),
    });
  } finally {
    for (const release of releases) release();
  }
};
