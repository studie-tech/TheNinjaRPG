import { describe, expect, it } from "bun:test";
import alea from "alea";
import { COMBAT_BIOMES } from "@/drizzle/constants";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getProceduralTerrain } from "@/libs/rendering/proceduralBiomes";
import {
  isCombatTile,
  prepareCombatField,
} from "@/libs/rendering/scenes/combatTerrain";

const battle = (background: ReturnedBattle["background"] = "ground") =>
  ({ id: "battle", width: 12, height: 10, background }) as ReturnedBattle;
const prepare = (background: ReturnedBattle["background"], light = false) =>
  prepareCombatField(1024, battle(background), alea("arena"), light);

describe("procedural terrain bands", () => {
  const lowland = [0.15, "ground", 0.8, "dessert"] as const;
  const frozen = [0.05, "ice", 0.25, "snow"] as const;
  const bands = {
    ocean: [0.8, "dessert", 0.95, "ground"],
    ground: lowland,
    default: lowland,
    arena: lowland,
    dessert: [0.05, "ground", 0.1, "dessert"],
    ice: frozen,
    snow: frozen,
  } as const;

  it.each(COMBAT_BIOMES)("starts each %s band at its limit", (biome) => {
    const [lower, middleKey, upper, topKey] = bands[biome];
    const keyAt = (level: number) => getProceduralTerrain({ level }, biome).key;
    expect(keyAt(lower - Number.EPSILON)).toBe("ocean");
    expect(keyAt(lower)).toBe(middleKey);
    expect(keyAt(upper - Number.EPSILON)).toBe(middleKey);
    expect(keyAt(upper)).toBe(topKey);
    expect(keyAt(Number.NaN)).toBe(topKey);
  });

  it("uses the default terrain for a missing or unknown biome", () => {
    const sample = { level: 0.3 };
    const fallback = getProceduralTerrain(sample, "default");
    for (const biome of [undefined, "unknown"]) {
      expect(
        getProceduralTerrain(sample, biome as ReturnedBattle["background"]),
      ).toEqual(fallback);
    }
  });
});

describe("combat terrain preparation", () => {
  it.each(COMBAT_BIOMES)(
    "keeps the %s grid, costs and decorations deterministic",
    (background) => {
      const first = prepare(background),
        second = prepare(background);
      expect(first.scenery).toEqual(second.scenery);
      expect(first.grid.size).toBe(120);
      expect(first.grid.toArray().map((tile) => tile.cost)).toEqual(
        second.grid.toArray().map((tile) => tile.cost),
      );
      for (const tile of first.grid) {
        expect([2, 6]).toContain(tile.cost);
      }
      for (const sprite of first.scenery) {
        const coordinates = sprite.id.replace("scenery:", "").split(",").map(Number);
        if (
          isCombatTile(
            { col: coordinates[0] ?? -1, row: coordinates[1] ?? -1 },
            battle(background),
          )
        )
          expect(sprite.small).toBe(true);
      }
    },
  );
  it("light layout retains navigation while dropping decoration and animation work", () => {
    const full = prepare("ground"),
      light = prepare("ground", true);
    expect(light.grid.toArray().map((tile) => tile.cost)).toEqual(
      full.grid.toArray().map((tile) => tile.cost),
    );
    expect(light.scenery).toEqual([]);
  });
});
