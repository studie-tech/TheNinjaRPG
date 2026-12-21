import {
  ID_SFX_HIT,
  ID_SFX_MOVE,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
} from "@/drizzle/constants";
import type { GameAsset } from "@/drizzle/schema";
import type { GroundEffect, ReturnedBattle } from "@/libs/combat/types";

/** Public effect references also identify artwork when a recording omits its loadout catalog. */
export const combatEffectAssetIds = (effects: GroundEffect[]) => [
  ...new Set(
    effects
      .flatMap((effect) => [
        effect.appearAnimation,
        effect.disappearAnimation,
        effect.projectileAnimation,
        effect.staticAnimation,
        effect.staticAssetPath,
      ])
      .filter((id): id is string => !!id),
  ),
];

/** Replay frames can omit the catalog for sounds played by the field itself. */
export const combatReplayAssetIds = (
  frames: (Pick<ReturnedBattle, "usersEffects" | "groundEffects"> & {
    extraState: Pick<ReturnedBattle["extraState"], "sfxAssets">;
  })[],
) => {
  const effects = frames.flatMap((frame) => [
    ...frame.usersEffects,
    ...frame.groundEffects,
  ]);
  const ids = new Set([
    ID_SFX_MOVE,
    ID_SFX_TRANSFORMATION_BURST,
    ID_SFX_TRANSFORMATION_SURGE,
    ID_SFX_HIT,
    ...combatEffectAssetIds(effects),
  ]);
  for (const frame of frames)
    for (const id of frame.extraState.sfxAssets ?? []) if (id) ids.add(id);
  for (const effect of effects) {
    if (effect.appearSfx) ids.add(effect.appearSfx);
    if (effect.disappearSfx) ids.add(effect.disappearSfx);
  }
  return [...ids];
};

/** Texture widths consumed by a combat asset's static artwork and clip uses. */
export const combatEffectRenditions = (
  asset: Pick<GameAsset, "id" | "frames">,
  effects: Partial<
    Pick<
      GroundEffect,
      | "staticAssetPath"
      | "groundStyle"
      | "staticAnimation"
      | "appearAnimation"
      | "disappearAnimation"
      | "projectileAnimation"
    >
  >[],
) => {
  const widths = new Set<number>();
  for (const effect of effects) {
    if (effect.staticAssetPath === asset.id)
      widths.add(
        effect.groundStyle === "DECAL" || effect.groundStyle === "SURFACE" ? 0 : 50,
      );
    if (
      [
        effect.staticAnimation,
        effect.appearAnimation,
        effect.disappearAnimation,
        effect.projectileAnimation,
      ].includes(asset.id)
    )
      widths.add(asset.frames > 1 ? 0 : 50);
  }
  // Built-in cues can have no authored tag in the masked battle catalog.
  return widths.size ? [...widths] : [asset.frames > 1 ? 0 : 50];
};
