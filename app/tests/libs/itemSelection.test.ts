import { describe, expect, it } from "bun:test";
import type { ItemRarity } from "@/drizzle/constants";
import { tickState, toggleTick, toggleTickGroup } from "@/libs/itemSelection";

const stack = (id: string, rarity: ItemRarity, isFavorite = false) => ({
  id,
  isFavorite,
  item: { rarity },
});
const apple = stack("apple", "COMMON");
const belt = stack("belt", "COMMON");
const charm = stack("charm", "COMMON", true);
const sword = stack("sword", "RARE");
const shown = [apple, belt, charm, sword];
const free = () => null;

describe("toggleTickGroup", () => {
  it("adds a rarity's stacks to earlier ticks, skipping favorites and blocked ones", () => {
    const blocked = (entry: { id: string }) =>
      entry.id === "belt" ? "is in auction" : null;
    expect(toggleTickGroup(shown, ["sword"], blocked, "COMMON", 100)).toEqual([
      "sword",
      "apple",
    ]);
  });

  it("unticks a group with nothing left to tick, its hand-ticked favorite too", () => {
    expect(
      toggleTickGroup(shown, ["apple", "charm", "belt", "sword"], free, "COMMON", 100),
    ).toEqual(["sword"]);
  });

  it("fills up to the limit in the order shown, then unticks", () => {
    expect(toggleTickGroup(shown, [], free, "ALL", 2)).toEqual(["apple", "belt"]);
    expect(toggleTickGroup(shown, ["sword"], free, "ALL", 2)).toEqual([
      "sword",
      "apple",
    ]);
    expect(toggleTickGroup(shown, ["apple", "belt"], free, "ALL", 2)).toEqual([]);
  });

  it("keeps ticks the filters hide", () => {
    expect(toggleTickGroup([apple], ["elsewhere", "apple"], free, "ALL", 9)).toEqual([
      "elsewhere",
    ]);
  });
});

describe("tickState", () => {
  it("tells an empty, partly and fully ticked group apart, whatever its favorites", () => {
    expect(tickState(shown, [], free, "COMMON")).toEqual({
      state: "none",
      ticked: 0,
      total: 3,
    });
    expect(tickState(shown, ["charm"], free, "COMMON").state).toBe("some");
    expect(tickState(shown, ["apple", "belt"], free, "COMMON")).toEqual({
      state: "all",
      ticked: 2,
      total: 3,
    });
    expect(tickState([charm], ["charm"], free, "ALL").state).toBe("all");
    expect(tickState(shown, ["apple"], free, "EPIC").total).toBe(0);
  });

  it("does not read as full while one of several favorites is ticked", () => {
    const lucky = stack("lucky", "EPIC", true);
    const bell = stack("bell", "EPIC", true);
    expect(tickState([lucky, bell], ["bell"], free, "EPIC").state).toBe("some");
  });
});

describe("toggleTick", () => {
  it("ticks favorites by hand like any stack, up to the limit", () => {
    expect(toggleTick(["apple"], "charm", 2)).toEqual(["apple", "charm"]);
    expect(toggleTick(["apple", "charm"], "sword", 2)).toEqual(["apple", "charm"]);
    expect(toggleTick(["apple", "charm"], "charm", 2)).toEqual(["apple"]);
  });
});
