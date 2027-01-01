import { expect, it } from "bun:test";
import {
  ID_SFX_HIT,
  ID_SFX_MOVE,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
} from "@/drizzle/constants";
import {
  combatEffectRenditions,
  combatReplayAssetIds,
} from "@/libs/rendering/combatEffectAssets";
import { makeEffect } from "../../setup/combat";

it("loads every built-in field cue even when the replay has no sound catalog", () => {
  const ids = combatReplayAssetIds([
    { usersEffects: [], groundEffects: [], extraState: {} },
  ]);
  expect(ids.sort()).toEqual(
    [ID_SFX_TRANSFORMATION_SURGE, ID_SFX_TRANSFORMATION_BURST, ID_SFX_HIT].sort(),
  );
});

it("collects unique artwork and audio across recorded users and tiles", () => {
  const flare = makeEffect("visual", {
    appearAnimation: "fire",
    appearSfx: "ignite",
    disappearSfx: ID_SFX_MOVE,
  });
  const smoke = makeEffect("visual", {
    disappearAnimation: "ash",
    disappearSfx: "hiss",
  });
  const ids = combatReplayAssetIds([
    { usersEffects: [flare], groundEffects: [], extraState: {} },
    {
      usersEffects: [flare],
      groundEffects: [smoke],
      extraState: { sfxAssets: ["ignite", "cast", ID_SFX_HIT, ID_SFX_MOVE] },
    },
  ]);
  expect(ids).toEqual(
    expect.arrayContaining(["fire", "ash", "ignite", "hiss", "cast"]),
  );
  expect(ids).not.toContain(ID_SFX_MOVE);
  expect(ids).toHaveLength(new Set(ids).size);
});

it("preloads fallback artwork only for uses that still draw a texture", () => {
  const asset = { id: "art", frames: 4, name: "Cinder Field" };
  const ground = { staticAssetPath: asset.id, groundStyle: "SURFACE" } as const;
  expect(combatEffectRenditions(asset, [ground])).toEqual([]);
  expect(
    combatEffectRenditions({ ...asset, name: "Rock_1_1" }, [
      ground,
      { appearAnimation: "art" },
    ]),
  ).toEqual([]);
  expect(combatEffectRenditions({ ...asset, name: "Custom emblem" }, [ground])).toEqual(
    [0],
  );
  expect(
    combatEffectRenditions({ ...asset, name: "Fireball" }, [
      { staticAssetPath: "art", appearAnimation: "art" },
    ]),
  ).toEqual([50]);
});
