import animationReferences from "@/drizzle/data/characterModels/animations.json";
import indexReference from "@/drizzle/data/characterModels/index.json";
import libraryReference from "@/drizzle/data/characterModels/library.json";
import locomotion from "@/drizzle/data/characterModels/locomotion.json";
import environment from "@/drizzle/data/worldEnvironment.json";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import {
  characterModelAppearancePlan,
  characterModelMotionPlan,
} from "@/libs/rendering/world3d/characterAppearance";
import glyphs from "@/libs/rendering/world3d/combatGlyphs.json";
import archery from "@/libs/rendering/world3d/fittedArchery.json";
import attachments from "@/libs/rendering/world3d/fittedAttachments.json";
import blades from "@/libs/rendering/world3d/fittedBlades.json";
import casters from "@/libs/rendering/world3d/fittedCasters.json";
import clothing from "@/libs/rendering/world3d/fittedClothing.json";
import falls from "@/libs/rendering/world3d/fittedFalls.json";
import { fittedModelReferences } from "@/libs/rendering/world3d/fittedModelReferences";
import movement from "@/libs/rendering/world3d/fittedMovement.json";
import starThrows from "@/libs/rendering/world3d/fittedStarThrows.json";
import { decodeCharacterModelProfile } from "@/libs/rendering/world3d/modelProfile";
import scenery from "@/libs/rendering/world3d/scenery.json";
import terrainSurface from "@/libs/rendering/world3d/terrainSurface.json";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import models from "@/libs/rendering/world3d/towerDefenseModels.json";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import type { CharacterModelProfile } from "@/validators/characterModel";
import { characterModelIndexValidator } from "@/validators/characterModel";

/** Snapshot native models and every declared dependency used by standalone characters, effects and seeded ground. */
export const collectShurikenSiegeMedia = async (read = readCharacterMediaJson) => {
  const signal = new AbortController().signal,
    media = new Set<string>([
      indexReference.url,
      libraryReference.url,
      glyphs.media.url,
      environment.url,
      terrainSurface.url,
    ]),
    index = characterModelIndexValidator.parse(await read(indexReference, signal)),
    looks = towerDefenseEnemyLooks(),
    appearances = [
      resolveSpriteAppearance({ gender: "Male" }),
      ...looks.map((look) => look.appearance),
    ],
    animations = [
      "walk",
      "combat",
      "slash",
      "shoot",
      "spellcast",
      "hurt",
      "die",
    ] as const;
  const definitions = new Map<string, Promise<CharacterModelProfile>>();
  const load = async (id: string, reference: CharacterManifestReference) => {
    media.add(reference.url);
    return decodeCharacterModelProfile(id, reference, await read(reference, signal));
  };
  const lookup = (id: string) => index.profiles[id]?.manifest;
  const add = (reference: { url: string; textures?: readonly { url: string }[] }) => {
    media.add(reference.url);
    for (const texture of reference.textures ?? []) media.add(texture.url);
  };
  await Promise.all(
    appearances.map(async (appearance) => {
      add(locomotion[appearance.body]);
      const fitted = fittedModelReferences(appearance, lookup);
      const ids = new Set(["body", ...appearance.layers.map((layer) => layer.profile)]);
      const profiles = new Map(
        await Promise.all(
          [...ids].map(async (id) => {
            const reference = fitted?.get(id) ?? lookup(id);
            if (!reference)
              throw new Error(`Standalone character definition is unavailable: ${id}`);
            const key = `${id}:${reference.sha256}`;
            let pending = definitions.get(key);
            if (!pending) {
              pending = load(id, reference);
              definitions.set(key, pending);
            }
            return [id, await pending] as const;
          }),
        ),
      );
      for (const animation of animations) {
        const plan = characterModelAppearancePlan(
          appearance,
          profiles,
          animation,
          Boolean(fitted),
        );
        const { rig, motions } = characterModelMotionPlan(
          plan,
          profiles.get("body"),
          appearance.body,
        );
        // Camera zoom and viewport changes can request any available geometry tier.
        for (const variant of [rig, ...plan.map((part) => part.variant)]) {
          add(variant.media);
          if (variant.detail?.medium) add(variant.detail.medium);
          if (variant.detail?.distant) add(variant.detail.distant);
        }
        add((motions ?? animationReferences[appearance.body])[animation]);
      }
    }),
  );
  for (const reference of siegeFittedMedia()) add(reference);
  for (const reference of Object.values(models)) add(reference);
  // Seeded arenas may roll any scenery variant; archive all native prop definitions instead of guessing from sample seeds.
  for (const definition of Object.values(scenery.models)) add(definition.media);
  return media;
};

// The default hero and six raiders use a fixed subset of the fitted wardrobe.
// Keep the catalogue layouts above for the renderer's fallback and decoys.
const siegeFittedMedia = () => [
  movement.male.travel,
  movement.female.travel,
  casters.male,
  casters.female,
  blades.male,
  blades.female,
  falls.male,
  falls.female,
  starThrows.male,
  archery.female,
  ...(["full", "medium", "distant"] as const).flatMap((detail) => {
    const { male, female } = clothing[detail];
    return [
      male.base,
      male.shirt,
      male.pants,
      male.sandals,
      male.hair["hair-short"],
      male.boots,
      male.variants.legarmour,
      male.legarmour,
      male.chainmail,
      male.armarmour,
      male.cloak,
      female.base,
      female.pants,
      female.boots,
      female["shirt-sleeveless"],
      female.hair["hair-ponytail"],
      female.leather,
      female.hair["hair-braid"],
      female.variants.legarmour,
      female.sandals,
      female.robe,
      female["hooded-cloak"],
      attachments.shuriken.media[detail],
      attachments.dagger.media[detail],
      attachments.kerchief.media[detail],
      attachments.helmet.media[detail],
      attachments.sword.media[detail],
      attachments.shield.media[detail],
      attachments.hood.media[detail],
      attachments.staff.media[detail],
      attachments["helmet-horned"].media[detail],
      attachments.axe.media[detail],
    ];
  }),
];
