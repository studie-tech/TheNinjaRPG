import { describe, expect, it } from "bun:test";
import type { GameSetting } from "@/drizzle/schema";
import { battleItemExp, battleJutsuExp } from "@/libs/train";

describe("battle jutsu experience", () => {
  it("adds meal XP from the unboosted award and retains event and PvP bonuses", () => {
    const settings = ["jutsuExpMultiplier", "itemExpMultiplier"].map((name) => ({
      id: name,
      name,
      value: 2,
      time: new Date(Date.now() + 60000),
    }));
    expect(battleJutsuExp("COMBAT", 0, settings, undefined, 10, 50)).toBe(270);
    expect(battleItemExp("COMBAT", true, settings, 10, 50)).toBe(540);
    expect(battleItemExp("COMBAT", false, settings, 10, 50)).toBe(270);
    expect(battleItemExp("ARENA", true, settings, 10, 50)).toBe(0);
  });
  it.each([0, 32, 1000])(
    "awards 16 base XP in raids and cleared dungeon floors, 10 on wipes, and 0 on ended runs at %s Elo",
    (elo) => {
      expect(battleJutsuExp("RAID", elo)).toBe(16);
      expect(battleJutsuExp("QUEST", elo, [], "won")).toBe(16);
      expect(battleJutsuExp("QUEST", elo, [], "wipe")).toBe(10);
      expect(battleJutsuExp("QUEST", elo, [], "ended")).toBe(0);
    },
  );

  it("applies active jutsu boosts without applying arena boosts to cooperative battles", () => {
    const settings: GameSetting[] = [
      {
        id: "jutsu",
        name: "jutsuExpMultiplier",
        value: 1.53,
        time: new Date(Date.now() + 60000),
      },
      {
        id: "arena",
        name: "battleExpMultiplier",
        value: 5,
        time: new Date(Date.now() + 60000),
      },
    ];
    expect(battleJutsuExp("RAID", 0, settings)).toBe(24);
    expect(battleJutsuExp("QUEST", 0, settings, "won")).toBe(24);
    expect(battleJutsuExp("QUEST", 0, settings, "wipe")).toBe(15);
    expect(battleJutsuExp("QUEST", 0, settings, "ended")).toBe(0);
    settings[0]!.time = new Date(0);
    expect(battleJutsuExp("RAID", 32, settings)).toBe(16);
  });

  it.each([
    ["COMBAT", 100],
    ["SHRINE_WAR", 24],
    ["ARENA", 16],
    ["QUEST", 16],
    ["TRAINING", 10],
    ["VILLAGE_PROTECTOR", 0],
  ] as const)("preserves ordinary %s XP", (type, expected) => {
    expect(battleJutsuExp(type, 32)).toBe(expected);
  });
  it("keeps ordinary quest XP dependent on Elo", () => {
    expect(battleJutsuExp("QUEST", 0)).toBe(0);
    expect(battleJutsuExp("QUEST", 10)).toBe(5);
  });
});
