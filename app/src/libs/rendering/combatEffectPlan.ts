import type { Grid } from "honeycomb-grid";
import type { GameAsset } from "@/drizzle/schema";
import { isCombatSfx } from "@/libs/combat/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import type { GroundEffect, ReturnedBattle, UserEffect } from "@/libs/combat/types";
import type { TerrainHex } from "@/libs/hexgrid";
import { combatEffectAssetIds } from "@/libs/rendering/combatEffectAssets";
import { groundDecalBoundaries } from "@/libs/rendering/groundDecalBoundaries";
import { combatGroundStyle } from "./world3d/combatGroundStyle";

/** Keep a replay seek silent even when its artwork metadata arrives on a later frame. */
export const createCombatEffectSync = <T>(
  sync: (snapshot: CombatEffectSnapshot, initial: boolean) => Promise<T>,
) => {
  let pendingSeek: Pick<ReturnedBattle, "id" | "version"> | undefined;
  return (
    snapshot: CombatEffectSnapshot & {
      active: boolean;
      requestedIds: ReadonlySet<string>;
    },
    seek: boolean,
    initial: boolean,
  ) => {
    const { battle, assets, requestedIds } = snapshot;
    if (
      pendingSeek &&
      (pendingSeek.id !== battle.id || pendingSeek.version !== battle.version)
    )
      pendingSeek = undefined;
    const knownIds = new Set([...requestedIds, ...assets.map((asset) => asset.id)]);
    const known = [
      ...combatEffectAssetIds([...battle.groundEffects, ...battle.usersEffects]),
      ...(battle.extraState.textureAssets ?? []),
      ...(battle.extraState.sfxAssets ?? []).filter(isCombatSfx),
    ].every((id) => knownIds.has(id));
    if (!known) {
      if (seek) {
        pendingSeek = { id: battle.id, version: battle.version };
        // Release the former turn without creating records for unresolved artwork.
        void sync(
          {
            ...snapshot,
            sound: false,
            battle: { ...battle, groundEffects: [], usersEffects: [] },
          },
          true,
        );
      }
      return;
    }
    const quiet = seek || initial || !!pendingSeek;
    pendingSeek = undefined;
    return sync({ ...snapshot, sound: snapshot.active && snapshot.sound }, quiet);
  };
};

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
    if (!primary || !isCombatSfx(id)) return;
    const key = castPhaseKey(effect, phase),
      selected = primarySounds.get(key);
    // Resolve inconsistent authored primaries before asynchronous texture loading.
    if (!selected || id < selected) primarySounds.set(key, id);
  };
  // A concealed or departed fighter can share a tile with a visible replacement.
  // Drop its attached effects before choosing cast sounds or retaining artwork.
  const users = new Map(next.battle.usersState.map((user) => [user.userId, user]));
  const attached = next.battle.usersEffects.filter((effect) => {
    const target = users.get(effect.targetId);
    return target && !target.hidden && !target.leftBattle;
  });
  const effects = [...next.battle.groundEffects, ...attached];
  for (const effect of effects) {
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
  const live = new Set(effects.map((effect) => effect.id));
  const displayed: { effect: GroundEffect | UserEffect; tile: TerrainHex }[] = [];
  for (const effect of next.battle.groundEffects) {
    const tile = grid.getHex({ col: effect.longitude, row: effect.latitude });
    if (tile) displayed.push({ effect, tile });
  }
  for (const effect of attached) {
    const user = users.get(effect.targetId);
    if (!user || !stillInBattle(user)) continue;
    const tile = grid.getHex({ col: user.longitude, row: user.latitude });
    if (tile) displayed.push({ effect, tile });
  }
  const assets = new Map(next.assets.map((asset) => [asset.id, asset]));
  const boundaries = groundDecalBoundaries(
    displayed.flatMap(({ effect, tile }) =>
      effect.staticAssetPath &&
      !effect.projectileOnly &&
      (effect.power === undefined || effect.power > 0) &&
      (effect.groundStyle === "DECAL" ||
        effect.groundStyle === "SURFACE" ||
        combatGroundStyle(assets.get(effect.staticAssetPath)?.name ?? ""))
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
    assets,
  };
};

export type CombatEffectSnapshot = {
  battle: ReturnedBattle;
  assets: GameAsset[];
  sound: boolean;
  volume: number;
};
