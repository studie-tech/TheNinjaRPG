import { afterEach, describe, expect, it, vi } from "bun:test";
import { GATHERING_REQUIRED_EXP } from "@/drizzle/constants";
import { formatFieldCollection, getGatheringItemDrops } from "@/libs/gathering";

afterEach(() => vi.restoreAllMocks());

describe("gathering yield", () => {
  const herb = { id: "herb", name: "Herb", rarity: "COMMON" as const };
  const ore = { id: "ore", name: "Ore", rarity: "RARE" as const };
  const experience = GATHERING_REQUIRED_EXP["D RANK"];

  it("adds units only to successful drops without additional rolls", () => {
    const roll = vi
      .spyOn(Math, "random")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(0.99);
    expect(getGatheringItemDrops(experience, [herb, ore], [], 2)).toEqual([
      herb,
      herb,
      herb,
    ]);
    expect(roll).toHaveBeenCalledTimes(2);
  });

  it("preserves rank and allowed-material gates", () => {
    const roll = vi.spyOn(Math, "random").mockReturnValue(0);
    expect(
      getGatheringItemDrops(experience, [{ ...herb, rarity: "LEGENDARY" }], [], 2),
    ).toEqual([]);
    expect(roll).not.toHaveBeenCalled();
    expect(getGatheringItemDrops(experience, [herb, ore], [ore.id], 2)).toEqual([
      ore,
      ore,
      ore,
    ]);
    expect(roll).toHaveBeenCalledTimes(1);
  });

  it("keeps the base yield when no bonus applies", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(getGatheringItemDrops(experience, [herb])).toEqual([herb]);
  });
});

it("shows the paid materials, included bonus and personal gains in one field receipt", () => {
  expect(
    formatFieldCollection({
      message: "2 × Gold, 1 × Silver",
      bonusUnits: 1,
      experience: 600,
      money: 2000,
      prestige: 300,
    }),
  ).toBe(
    `2 × Gold, 1 × Silver (includes 1 bonus) · +600 Gathering XP · ${(2000).toLocaleString()} Ryo · 300 prestige`,
  );
});

it("omits unawarded values and tolerates receipts without prestige", () => {
  expect(
    formatFieldCollection({
      message: "5 × Sunroot",
      experience: 500,
      bonusUnits: 0,
      money: 0,
    }),
  ).toBe("5 × Sunroot · +500 Gathering XP");
  expect(formatFieldCollection({ message: "1 × Copper", prestige: 0 })).toBe(
    "1 × Copper",
  );
});
