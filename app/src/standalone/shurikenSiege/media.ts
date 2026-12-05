import animationReferences from "@/drizzle/data/characterModels/animations.json";
import indexReference from "@/drizzle/data/characterModels/index.json";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { readCharacterMediaJson } from "@/libs/characterSprites/media";
import { characterModelAppearancePlan } from "@/libs/rendering/world3d/characterAppearance";
import glyphs from "@/libs/rendering/world3d/combatGlyphs.json";
import scenery from "@/libs/rendering/world3d/scenery.json";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import models from "@/libs/rendering/world3d/towerDefenseModels.json";
import {
  characterModelIndexValidator,
  characterModelProfileValidator,
} from "@/validators/characterModel";

/** Snapshot native models and every declared dependency used by standalone characters, effects and seeded ground. */
export const collectShurikenSiegeMedia = async (read = readCharacterMediaJson) => {
  const signal = new AbortController().signal,
    media = new Set<string>([indexReference.url, glyphs.media.url]),
    index = characterModelIndexValidator.parse(
      await read(indexReference.url, signal, indexReference),
    ),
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
    ] as const,
    ids = new Set([
      "body",
      ...appearances.flatMap((appearance) =>
        appearance.layers.map((layer) => layer.profile),
      ),
    ]);
  const profiles = new Map(
    await Promise.all(
      [...ids].map(async (id) => {
        const reference = index.profiles[id]?.manifest;
        if (!reference)
          throw new Error(`Standalone character definition is unavailable: ${id}`);
        media.add(reference.url);
        const definition = characterModelProfileValidator.parse(
          await read(reference.url, signal, reference),
        );
        if (
          definition.profile !== id ||
          definition.metadata.category !== reference.category
        )
          throw new Error(
            "Standalone character definition does not match its reference",
          );
        return [id, definition] as const;
      }),
    ),
  );
  const add = (reference: { url: string; textures?: readonly { url: string }[] }) => {
    media.add(reference.url);
    for (const texture of reference.textures ?? []) media.add(texture.url);
  };
  for (const appearance of appearances) {
    const rig = profiles.get("body")?.variants[appearance.body].main[0];
    if (!rig) throw new Error("Standalone character rig is unavailable");
    add(rig.media);
    for (const animation of animations) {
      add(animationReferences[appearance.body][animation]);
      for (const part of characterModelAppearancePlan(appearance, profiles, animation))
        add(part.variant.media);
    }
  }
  for (const reference of Object.values(models)) add(reference);
  // Seeded arenas may roll any scenery variant; archive all native prop definitions instead of guessing from sample seeds.
  for (const definition of Object.values(scenery.models)) add(definition.media);
  return media;
};
