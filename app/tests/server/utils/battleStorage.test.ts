import { describe, expect, it } from "bun:test";
import { gzipSync } from "node:zlib";
import type { ExtraState } from "@/libs/combat/types";
import {
  findHeldBattleCatalogs,
  packBattleExtraState,
  unpackBattleExtraState,
  unpackHeldBattleExtraState,
} from "@/server/utils/battleStorage";

const extraState = {
  jutsus: { j1: { id: "j1", name: "Fireball", effects: [] } },
  items: {},
  userQuests: { u1: [{ questId: "q1", quest: { content: { objectives: [] } } }] },
  settings: [{ name: "doubleXp", time: "2026-11-18T10:00:00.000Z" }],
  revealedActions: { jutsuIds: ["j1"], itemIds: [] },
  encounter: { pendingWaves: [] },
  energyRegeneration: { u1: 2 },
  energyRewardEligible: true,
} as unknown as ExtraState;

describe("battle storage", () => {
  it("compresses the read-only catalogs and keeps turn-written state as JSON", () => {
    const stored = packBattleExtraState(extraState);
    expect(Object.keys(stored.extraState).sort()).toEqual([
      "encounter",
      "energyRegeneration",
      "energyRewardEligible",
      "revealedActions",
    ]);
    expect(stored.catalogs?.byteLength).toBeGreaterThan(0);
    // Packing copies the state; the caller's battle keeps its catalogs.
    expect(extraState.jutsus).toBeDefined();
  });

  it("restores the complete extraState as the JSON column would return it", () => {
    const stored = packBattleExtraState(extraState, true);
    const json = JSON.parse(JSON.stringify(stored.extraState)) as ExtraState;
    expect(unpackBattleExtraState(json, stored.catalogs)).toEqual(
      JSON.parse(JSON.stringify(extraState)),
    );
  });

  it("keeps every catalog in the JSON column while compressed writes are off", () => {
    expect(packBattleExtraState(extraState, false)).toEqual({
      extraState,
      catalogs: null,
    });
  });

  it("reads rows that store every catalog in the JSON column", () => {
    expect(unpackBattleExtraState(extraState, null)).toBe(extraState);
  });

  it("lets the JSON column win over a stale catalog copy of the same key", () => {
    const stored = packBattleExtraState(extraState, true);
    const json = { ...stored.extraState, settings: [] } as ExtraState;
    expect(unpackBattleExtraState(json, stored.catalogs).settings).toEqual([]);
  });
  it("holds a battle's decoded catalogs so a read with a matching revision omits them", () => {
    const stored = packBattleExtraState(extraState, true);
    const json = JSON.parse(JSON.stringify(stored.extraState)) as ExtraState;
    const expected = JSON.parse(JSON.stringify(extraState));
    expect(findHeldBattleCatalogs("held-battle")).toBeUndefined();
    const first = unpackHeldBattleExtraState(
      "held-battle",
      json,
      { revision: "r1", catalogs: stored.catalogs },
      undefined,
    );
    expect(first).toEqual(expected);
    const held = findHeldBattleCatalogs("held-battle");
    expect(held?.revision).toBe("r1");
    // Each read parses its own copy, so changing one never reaches the next.
    first.jutsus.j1!.name = "Changed";
    const second = unpackHeldBattleExtraState(
      "held-battle",
      json,
      { revision: "r1", catalogs: null },
      held,
    );
    expect(second).toEqual(expected);
  });

  it("replaces held catalogs when the row's revision changed", () => {
    const stored = packBattleExtraState(extraState, true);
    const changed = packBattleExtraState({ ...extraState, settings: [] }, true);
    const json = JSON.parse(JSON.stringify(stored.extraState)) as ExtraState;
    unpackHeldBattleExtraState(
      "changed-battle",
      json,
      { revision: "r1", catalogs: stored.catalogs },
      undefined,
    );
    const next = unpackHeldBattleExtraState(
      "changed-battle",
      json,
      { revision: "r2", catalogs: changed.catalogs },
      findHeldBattleCatalogs("changed-battle"),
    );
    expect(next.settings).toEqual([]);
    expect(findHeldBattleCatalogs("changed-battle")?.revision).toBe("r2");
  });

  it("rejects a read that omitted catalogs this instance does not hold", () => {
    expect(() =>
      unpackHeldBattleExtraState(
        "unknown-battle",
        extraState,
        { revision: "r1", catalogs: null },
        undefined,
      ),
    ).toThrow();
  });

  it("returns rows without stored catalogs unchanged", () => {
    expect(
      unpackHeldBattleExtraState(
        "json-battle",
        extraState,
        { revision: null, catalogs: null },
        undefined,
      ),
    ).toBe(extraState);
  });

  it("decodes frozen Elder rank contracts without changing title or description strings", () => {
    const catalogs = {
      profileCacheSnapshots: { hero: { rank: "ELDER" } },
      jutsus: {
        j1: {
          requiredRank: "ELDER",
          name: "ELDER",
          description: 'A "rank": "ELDER" title',
        },
      },
      userQuests: {
        hero: [{ quest: { content: { reward: { reward_rank: "ELDER" } } } }],
      },
    };
    const result = unpackBattleExtraState(
      {} as ExtraState,
      gzipSync(JSON.stringify(catalogs)),
    );
    expect(result).toEqual({
      profileCacheSnapshots: { hero: { rank: "JONIN" } },
      jutsus: {
        j1: {
          requiredRank: "JONIN",
          name: "ELDER",
          description: catalogs.jutsus.j1.description,
        },
      },
      userQuests: {
        hero: [{ quest: { content: { reward: { reward_rank: "JONIN" } } } }],
      },
    } as unknown as ExtraState);
  });
});
