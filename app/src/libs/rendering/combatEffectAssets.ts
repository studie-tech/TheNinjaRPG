import {
  ID_SFX_HIT,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
} from "@/drizzle/constants";
import type { GameAsset } from "@/drizzle/schema";
import { isCombatSfx } from "@/libs/combat/constants";
import type { GroundEffect, ReturnedBattle } from "@/libs/combat/types";

import { resolveCombatArt } from "./world3d/combatArt";
import { combatGroundStyle } from "./world3d/combatGroundStyle";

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
    ID_SFX_TRANSFORMATION_BURST,
    ID_SFX_TRANSFORMATION_SURGE,
    ID_SFX_HIT,
    ...combatEffectAssetIds(effects),
  ]);
  for (const frame of frames)
    for (const id of frame.extraState.sfxAssets ?? []) if (isCombatSfx(id)) ids.add(id);
  for (const effect of effects) {
    if (isCombatSfx(effect.appearSfx)) ids.add(effect.appearSfx);
    if (isCombatSfx(effect.disappearSfx)) ids.add(effect.disappearSfx);
  }
  return [...ids];
};

/** Texture widths consumed by a combat asset's static artwork and clip uses. */
export const combatEffectRenditions = (
  asset: Pick<GameAsset, "id" | "frames" | "name">,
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
  let referenced = false;
  const nativeGround = combatGroundStyle(asset.name);
  const nativeClip = asset.name === "Blank Animation" || resolveCombatArt(asset.name);
  for (const effect of effects) {
    if (effect.staticAssetPath === asset.id) {
      referenced = true;
      if (!nativeGround)
        widths.add(
          effect.groundStyle === "DECAL" || effect.groundStyle === "SURFACE" ? 0 : 50,
        );
    }
    if (
      [
        effect.staticAnimation,
        effect.appearAnimation,
        effect.disappearAnimation,
      ].includes(asset.id)
    ) {
      referenced = true;
      if (!nativeClip) widths.add(asset.frames > 1 ? 0 : 50);
    }
    if (effect.projectileAnimation === asset.id) {
      referenced = true;
      if (!resolveCombatArt(asset.name, 1, true)) widths.add(asset.frames > 1 ? 0 : 50);
    }
  }
  // Built-in cues can have no authored tag in the masked battle catalog.
  return referenced ? [...widths] : [asset.frames > 1 ? 0 : 50];
};
