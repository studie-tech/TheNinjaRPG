import { describe, expect, it } from "bun:test";
import { getActivityBonuses } from "@/libs/activityBonuses";
import type { MasteryBuffUser, MasteryGear } from "@/libs/mastery";
import { findStoredMealBuff, mealBuffId } from "@/libs/mealBonuses";
import {
  DecreaseCookingTime,
  DecreaseCraftingTime,
  DecreaseFarmingTime,
  DecreaseGatheringTime,
  IncreaseGatheringYield,
  IncreaseHuntingYield,
  IncreaseItemExp,
  IncreaseTrainingGain,
} from "@/validators/combat";

const bonus = (power = 10) => DecreaseGatheringTime.parse({ power });
const user = (): MasteryBuffUser => ({
  level: 50,
  bloodlineId: "bloodline",
  rank: "JONIN",
  ninjutsuMastery: 100,
  genjutsuMastery: 100,
  taijutsuMastery: 100,
  bukijutsuMastery: 100,
  bloodlineMastery: 100,
  sageMastery: 100,
  bloodline: { effects: [bonus()] },
  userSkills: [
    {
      skillId: "skill",
      activated: true,
      skill: { target: "SELF", effects: [bonus(15)] },
    },
  ],
  items: [gear()],
});
const gear = (): MasteryGear => ({
  id: "gear",
  equipped: "CHEST",
  quantity: 1,
  durability: 100,
  level: 1,
  item: {
    itemType: "ARMOR",
    maxDurability: 100,
    bloodlineId: null,
    canBeImbued: true,
    effects: [bonus(20)],
  },
  imbuements: [{ craftingFinishedAt: new Date(0), item: { effects: [bonus(5)] } }],
});

describe("activity passive sources", () => {
  it("uses only active meal XP, ignoring raid rewards and enforcing the runtime cap", () => {
    const effect = IncreaseItemExp.parse({ power: 50 });
    const buff = {
      createdAt: new Date(100),
      expiresAt: new Date(200),
      effects: [{ ...effect, power: 120 }],
    };
    const player = { ...user(), raidBuffs: [{ ...buff, itemId: "rice" }] };
    expect(getActivityBonuses(player, new Date(99)).itemExpPercent).toBe(0);
    expect(getActivityBonuses(player, new Date(100)).itemExpPercent).toBe(100);
    expect(getActivityBonuses(player, new Date(200)).itemExpPercent).toBe(0);
    expect(
      getActivityBonuses({ ...user(), raidBuffs: [buff] }, new Date(100))
        .itemExpPercent,
    ).toBe(0);
  });
  it("counts a meal from creation to exclusive expiry, under the shared cap", () => {
    const meal = {
      itemId: "rice",
      createdAt: new Date(100),
      expiresAt: new Date(200),
      effects: [bonus(15)],
    };
    const player = { ...user(), raidBuffs: [meal] };
    expect(getActivityBonuses(player, new Date(99)).gatheringReductionPercent).toBe(50);
    expect(getActivityBonuses(player, new Date(100)).gatheringReductionPercent).toBe(
      60,
    );
    expect(getActivityBonuses(player, new Date(200)).gatheringReductionPercent).toBe(
      50,
    );
  });

  it("applies multiple active meals of different types simultaneously without stacking duplicate types", () => {
    const raidBuffs = [
      {
        itemId: "item-xp",
        createdAt: new Date(100),
        expiresAt: new Date(200),
        effects: [IncreaseItemExp.parse({ power: 25 })],
      },
      {
        itemId: "cook-old",
        createdAt: new Date(100),
        expiresAt: new Date(200),
        effects: [DecreaseCookingTime.parse({ power: 10 })],
      },
      {
        itemId: "cook-new",
        createdAt: new Date(120),
        expiresAt: new Date(220),
        effects: [DecreaseCookingTime.parse({ power: 20 })],
      },
      {
        itemId: "farm",
        createdAt: new Date(100),
        expiresAt: new Date(200),
        effects: [DecreaseFarmingTime.parse({ power: 15 })],
      },
    ];
    const bonuses = getActivityBonuses({ ...user(), raidBuffs }, new Date(150));
    expect(bonuses.itemExpPercent).toBe(25);
    expect(bonuses.cookingReductionPercent).toBe(20);
    expect(bonuses.farmingReductionPercent).toBe(15);
  });

  it("skips expired effect-free placeholders when falling back to legacy meals, while keeping expired credit-bearing rows", () => {
    const now = new Date(200);
    const training = IncreaseTrainingGain.parse({ power: 25 });
    const placeholder = {
      id: mealBuffId("u1", "increasetraininggain"),
      itemId: null,
      createdAt: new Date(100),
      expiresAt: new Date(150),
      effects: [],
    };
    const activeLegacy = {
      id: "meal-u1",
      itemId: "rice",
      createdAt: new Date(50),
      expiresAt: new Date(300),
      effects: [training],
    };
    // Retry after a failed race: placeholder at the per-type slot must not mask the active legacy meal.
    expect(
      findStoredMealBuff(
        [placeholder, activeLegacy],
        "u1",
        "increasetraininggain",
        now,
      ),
    ).toEqual({ stored: activeLegacy, legacy: activeLegacy });

    // An expired real training meal at the per-type slot is NOT a placeholder and is preserved for credit.
    const expiredTraining = {
      id: mealBuffId("u1", "increasetraininggain"),
      itemId: "rice",
      createdAt: new Date(50),
      expiresAt: new Date(150),
      effects: [training],
    };
    expect(
      findStoredMealBuff([expiredTraining], "u1", "increasetraininggain", now),
    ).toEqual({ stored: expiredTraining, legacy: undefined });

    // A legacy meal with a different effect type is ignored.
    expect(
      findStoredMealBuff([placeholder, activeLegacy], "u1", "increaseitemexp", now),
    ).toEqual({ stored: undefined, legacy: undefined });
  });

  it("ignores raid rewards and unsupported meal yields", () => {
    const dates = { createdAt: new Date(0), expiresAt: new Date(200) };
    const raidBuffs = [
      { ...dates, itemId: null, effects: [bonus()] },
      {
        ...dates,
        itemId: "rice",
        effects: [IncreaseGatheringYield.parse({ power: 3 })],
      },
    ];
    expect(getActivityBonuses({ ...user(), raidBuffs }, new Date(100))).toEqual(
      getActivityBonuses(user()),
    );
  });

  it("stacks gathering yield from eligible sources and excludes inactive gear", () => {
    const player = user();
    const yieldBonus = IncreaseGatheringYield.parse({ power: 2 });
    player.bloodline!.effects = [yieldBonus];
    player.userSkills![0]!.skill.effects = [yieldBonus];
    player.items![0]!.item.effects = [yieldBonus];
    player.items![0]!.imbuements![0]!.item.effects = [yieldBonus];
    expect(getActivityBonuses(player).gatheringBonusQuantity).toBe(8);
    player.items![0]!.equipped = "NONE";
    expect(getActivityBonuses(player).gatheringBonusQuantity).toBe(4);
    player.userSkills![0]!.activated = false;
    expect(getActivityBonuses(player).gatheringBonusQuantity).toBe(2);
  });
  it("adds bloodline, activated skills, eligible gear and finished imbuements", () => {
    expect(getActivityBonuses(user())).toEqual({
      missionRewardPercent: 0,
      trainingGainPercent: 0,
      jutsuExpPercent: 0,
      itemExpPercent: 0,
      gatheringReductionPercent: 50,
      farmingReductionPercent: 0,
      craftingReductionPercent: 0,
      cookingReductionPercent: 0,
      huntingBonusQuantity: 0,
      gatheringBonusQuantity: 0,
    });
  });
  it("caps stacked time and yield bonuses across all eligible sources", () => {
    const player = user();
    const effects = [
      DecreaseGatheringTime.parse({ power: 25 }),
      DecreaseFarmingTime.parse({ power: 25 }),
      DecreaseCraftingTime.parse({ power: 25 }),
      DecreaseCookingTime.parse({ power: 25 }),
      IncreaseHuntingYield.parse({ power: 6 }),
      IncreaseGatheringYield.parse({ power: 6 }),
    ];
    player.bloodline!.effects = effects;
    player.userSkills![0]!.skill.effects = effects;
    player.items![0]!.item.effects = effects;
    player.items![0]!.imbuements![0]!.item.effects = effects;
    expect(getActivityBonuses(player)).toEqual({
      missionRewardPercent: 0,
      trainingGainPercent: 0,
      jutsuExpPercent: 0,
      itemExpPercent: 0,
      gatheringReductionPercent: 60,
      farmingReductionPercent: 60,
      craftingReductionPercent: 60,
      cookingReductionPercent: 60,
      huntingBonusQuantity: 20,
      gatheringBonusQuantity: 20,
    });
    player.items![0]!.equipped = "NONE";
    expect(getActivityBonuses(player)).toMatchObject({
      gatheringReductionPercent: 50,
      huntingBonusQuantity: 12,
      gatheringBonusQuantity: 12,
    });
  });
  it("reports independent totals without level scaling", () => {
    const player = user();
    player.bloodline!.effects.push(
      DecreaseFarmingTime.parse({ power: 1 }),
      DecreaseCraftingTime.parse({ power: 2 }),
      DecreaseCookingTime.parse({ power: 3 }),
      IncreaseHuntingYield.parse({ power: 4 }),
      IncreaseGatheringYield.parse({ power: 5 }),
    );
    expect(getActivityBonuses({ ...player, level: 100 })).toMatchObject({
      farmingReductionPercent: 1,
      craftingReductionPercent: 2,
      cookingReductionPercent: 3,
      huntingBonusQuantity: 4,
      gatheringBonusQuantity: 5,
    });
  });
  it.each([
    { equipped: "NONE" },
    { durability: 0 },
    { quantity: 0 },
    { storedAtHome: true },
    { isInAuction: true },
    { craftingFinishedAt: new Date(Date.now() + 3600_000) },
  ])("ignores unusable gear and its imbuements: %j", (patch) => {
    expect(
      getActivityBonuses({ ...user(), items: [{ ...gear(), ...patch }] })
        .gatheringReductionPercent,
    ).toBe(25);
  });
  it("requires the gear's bloodline, skill and mastery", () => {
    for (const patch of [
      { bloodlineId: "other" },
      { requiredSkillId: "missing" },
      { requiredNinjutsuMastery: 101 },
    ]) {
      const piece = gear();
      Object.assign(piece.item, patch);
      expect(
        getActivityBonuses({ ...user(), items: [piece] }).gatheringReductionPercent,
      ).toBe(25);
    }
    const piece = gear();
    piece.item.requiredSkillId = "skill";
    expect(
      getActivityBonuses({ ...user(), items: [piece] }).gatheringReductionPercent,
    ).toBe(50);
  });
  it("ignores inactive skills and ineligible imbuements", () => {
    const player = user();
    player.userSkills![0]!.activated = undefined;
    expect(getActivityBonuses(player).gatheringReductionPercent).toBe(35);
    player.userSkills![0]!.activated = false;
    expect(getActivityBonuses(player).gatheringReductionPercent).toBe(35);
    player.items![0]!.imbuements![0]!.craftingFinishedAt = new Date(
      Date.now() + 3600_000,
    );
    expect(getActivityBonuses(player).gatheringReductionPercent).toBe(30);
    player.items![0]!.imbuements![0]!.craftingFinishedAt = null;
    expect(getActivityBonuses(player).gatheringReductionPercent).toBe(30);
    player.items![0]!.imbuements![0]!.craftingFinishedAt = new Date(0);
    player.items![0]!.item.canBeImbued = false;
    expect(getActivityBonuses(player).gatheringReductionPercent).toBe(30);
  });
});
