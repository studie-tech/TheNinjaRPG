import { expect, it } from "bun:test";
import {
  ID_SFX_HIT,
  ID_SFX_MOVE,
  ID_SFX_TRANSFORMATION_BURST,
  ID_SFX_TRANSFORMATION_SURGE,
} from "@/drizzle/constants";
import { combatReplayAssetIds } from "@/libs/rendering/combatEffectAssets";
import { makeEffect } from "../../setup/combat";

it("loads every built-in field cue even when the replay has no sound catalog", () => {
  const ids = combatReplayAssetIds([
    { usersEffects: [], groundEffects: [], extraState: {} },
  ]);
  expect(ids.sort()).toEqual(
    [
      ID_SFX_MOVE,
      ID_SFX_TRANSFORMATION_SURGE,
      ID_SFX_TRANSFORMATION_BURST,
      ID_SFX_HIT,
    ].sort(),
  );
});

it("collects unique artwork and audio across recorded users and tiles", () => {
  const flare = makeEffect("visual", { appearAnimation: "fire", appearSfx: "ignite" });
  const smoke = makeEffect("visual", {
    disappearAnimation: "ash",
    disappearSfx: "hiss",
  });
  const ids = combatReplayAssetIds([
    { usersEffects: [flare], groundEffects: [], extraState: {} },
    {
      usersEffects: [flare],
      groundEffects: [smoke],
      extraState: { sfxAssets: ["ignite", "cast", ID_SFX_HIT] },
    },
  ]);
  expect(ids).toEqual(
    expect.arrayContaining(["fire", "ash", "ignite", "hiss", "cast"]),
  );
  expect(ids).toHaveLength(new Set(ids).size);
});
