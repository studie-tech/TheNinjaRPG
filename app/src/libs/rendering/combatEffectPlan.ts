import type { Grid } from "honeycomb-grid";
import type { GameAsset } from "@/drizzle/schema";
import { stillInBattle } from "@/libs/combat/inBattle";
import type { GroundEffect, ReturnedBattle, UserEffect } from "@/libs/combat/types";
import type { TerrainHex } from "@/libs/hexgrid";
import { groundDecalBoundaries } from "@/libs/rendering/groundDecalBoundaries";

/** Resolve effect visibility, shared ground edges and cast-scoped sound identities independently of the renderer. */
export const planCombatEffects = (
  next: CombatEffectSnapshot,
  grid: Grid<TerrainHex>,
  surfaceHeight: (tile: TerrainHex) => number = () => 0,
) => {
  // One cast can create many tiles whose artwork finishes loading on different frames.
  // Share its audio onset across those records without suppressing a later cast this round.
  const emittedSounds = new Set<string>();
  const castPhaseKey = (
    effect: GroundEffect | UserEffect,
    phase: "appear" | "disappear",
  ) =>
    JSON.stringify([
      effect.creatorId,
      effect.soundOrigin?.actionId ?? effect.actionId ?? effect.id,
      effect.soundOrigin?.createdRound ?? effect.createdRound,
      phase,
    ]);
  const primarySounds = new Map<string, string>();
  const selectPrimary = (
    effect: GroundEffect | UserEffect,
    phase: "appear" | "disappear",
    id: string | undefined,
    primary: boolean | undefined,
  ) => {
    if (!primary || !id) return;
    const key = castPhaseKey(effect, phase),
      selected = primarySounds.get(key);
    // Resolve inconsistent authored primaries before asynchronous texture loading.
    if (!selected || id < selected) primarySounds.set(key, id);
  };
  for (const effect of [...next.battle.groundEffects, ...next.battle.usersEffects]) {
    selectPrimary(
      effect,
      effect.soundOrigin?.phase ?? "appear",
      effect.appearSfx,
      effect.appearSfxPrimary,
    );
    selectPrimary(effect, "disappear", effect.disappearSfx, effect.disappearSfxPrimary);
  }
  const soundEvent = (
    effect: GroundEffect | UserEffect,
    id: string,
    phase: "appear" | "disappear",
  ) => {
    const cast = castPhaseKey(effect, phase),
      primary = primarySounds.get(cast),
      selected = primary ?? id;
    return {
      id: selected,
      emitted: emittedSounds,
      key: primary
        ? JSON.stringify([cast, selected])
        : JSON.stringify([
            effect.creatorId,
            effect.actionId ?? effect.id,
            effect.createdRound,
            !effect.soundOrigin ? phase : "appear",
            id,
          ]),
    };
  };
  const live = new Set(
    [...next.battle.groundEffects, ...next.battle.usersEffects].map(
      (effect) => effect.id,
    ),
  );
  const users = new Map(next.battle.usersState.map((user) => [user.userId, user]));
  const displayed: { effect: GroundEffect | UserEffect; tile: TerrainHex }[] = [];
  for (const effect of next.battle.groundEffects) {
    const tile = grid.getHex({ col: effect.longitude, row: effect.latitude });
    if (tile) displayed.push({ effect, tile });
  }
  for (const effect of next.battle.usersEffects) {
    const user = users.get(effect.targetId);
    if (!user || !stillInBattle(user)) continue;
    const tile = grid.getHex({ col: user.longitude, row: user.latitude });
    if (tile) displayed.push({ effect, tile });
  }
  const boundaries = groundDecalBoundaries(
    displayed.flatMap(({ effect, tile }) =>
      effect.staticAssetPath &&
      !effect.projectileOnly &&
      (effect.power === undefined || effect.power > 0) &&
      (effect.groundStyle === "DECAL" || effect.groundStyle === "SURFACE")
        ? [
            {
              id: effect.id,
              tile,
              material: JSON.stringify([
                effect.creatorId,
                effect.actionId,
                effect.createdRound,
                effect.staticAssetPath,
                effect.groundStyle,
                effect.groundOpacity,
                effect.groundFeather,
                surfaceHeight(tile),
              ]),
            },
          ]
        : [],
    ),
  );
  return {
    live,
    displayed,
    boundaries,
    soundEvent,
    assets: new Map(next.assets.map((asset) => [asset.id, asset])),
  };
};

export type CombatEffectSnapshot = {
  battle: ReturnedBattle;
  assets: GameAsset[];
  sound: boolean;
  volume: number;
};
