import { describe, expect, it } from "bun:test";
import {
  describeAction,
  describeConditions,
  effectLabel,
  unpickedChoice,
} from "@/libs/ai/ruleText";
import { TAG_LABELS } from "@/libs/combat/tagLabels";
import {
  ActionEndTurn,
  ActionMoveTowardsOpponent,
  ActionSpecificCombo,
  ActionUseBasicAction,
  ActionUseRandomItem,
  ActionUseRandomJutsu,
  ActionUseSpecificItem,
  ActionUseSpecificJutsu,
  ActionWithEffectHighestPower,
  ActionWithHighestPowerItemEffect,
  ActionWithHighestPowerJutsuEffect,
  AI_BASIC_ACTIONS,
  AvailableEffectTypes,
  ConditionDistanceHigherThan,
  ConditionDistanceLowerThan,
  ConditionDoesNotHaveSummon,
  ConditionHasEffect,
  ConditionHealthBelow,
  ConditionPlayerWithinRange,
  ConditionRoundGreaterThan,
  ConditionRoundLowerThan,
  ConditionSpecificRound,
  ConditionSummonWithinRange,
  ConditionTargetHasEffect,
  getBackupRules,
  type ZodAllAiAction,
  type ZodAllAiCondition,
} from "@/validators/ai";

const names: Record<string, string> = { fire: "Great Fireball", pill: "Chakra Pill" };
const nameOf = (id: string) => names[id];

describe("effect names", () => {
  it("names every effect a rule can check, each differently", () => {
    expect(AvailableEffectTypes.filter((type) => !(type in TAG_LABELS))).toEqual([]);
    const labels = AvailableEffectTypes.map((type) => effectLabel(type));
    expect(new Set(labels).size).toBe(labels.length);
    expect(effectLabel("increasestat")).toBe("increase stat");
  });
});

describe("conditions as sentences", () => {
  // Steps leave out the fighter's own tile, which the stored distance counts.
  it.each<[string, ZodAllAiCondition[]]>([
    ["Always", []],
    [
      "When my health is below 30% and the closest opponent is at least 2 steps away (3 tiles edge to edge if either fighter spans multiple tiles) and an enemy player is 1 to 4 tiles away",
      [
        ConditionHealthBelow.parse({ value: 30 }),
        ConditionDistanceHigherThan.parse({ value: 3, target: "CLOSEST_OPPONENT" }),
        ConditionPlayerWithinRange.parse({ minRange: 1, maxRange: 4 }),
      ],
    ],
    [
      "When the closest opponent is at most 1 step away (2 tiles edge to edge if either fighter spans multiple tiles)",
      [ConditionDistanceLowerThan.parse({ value: 2, target: "CLOSEST_OPPONENT" })],
    ],
    [
      "When a random opponent is at most 0 steps away (1 tile edge to edge if either fighter spans multiple tiles)",
      [ConditionDistanceLowerThan.parse({ value: 1 })],
    ],
    [
      "When I have stun (effect optional at power 0) and the closest opponent has poison with at least 20 power",
      [
        ConditionHasEffect.parse({ effectType: "stun", threshold: 0 }),
        ConditionTargetHasEffect.parse({ effectType: "poison", threshold: 20 }),
      ],
    ],
    [
      "When the opponent with the 3rd most aggro has poison (effect optional at power 0)",
      [
        ConditionTargetHasEffect.parse({
          target: "HIGHEST_ENMITY_OPPONENT",
          enmityRank: 3,
          effectType: "poison",
          threshold: 0,
        }),
      ],
    ],
    [
      "When I have poison with at least 20 power",
      [
        ConditionTargetHasEffect.parse({
          target: "SELF",
          effectType: "poison",
          threshold: 20,
        }),
      ],
    ],
    ["When it is after round 3", [ConditionRoundGreaterThan.parse({ value: 3 })]],
    ["When it is before round 3", [ConditionRoundLowerThan.parse({ value: 3 })]],
    ["When I have no summon out", [ConditionDoesNotHaveSummon.parse({})]],
    [
      "When an enemy summon is 1 to 3 tiles away",
      [ConditionSummonWithinRange.parse({ minRange: 1, maxRange: 3 })],
    ],
    [
      "When an enemy player is exactly 3 tiles away",
      [ConditionPlayerWithinRange.parse({ minRange: 3, maxRange: 3 })],
    ],
    // A number that is blank while it is edited shows a placeholder.
    [
      "When my health is below …%",
      [{ ...ConditionHealthBelow.parse({ value: 30 }), value: Number.NaN }],
    ],
    ["When it is round 3 or 5", [ConditionSpecificRound.parse({ value: [3, 5] })]],
    [
      "When it is round 1, 3 or 5",
      [ConditionSpecificRound.parse({ value: [1, 3, 5] })],
    ],
    [
      "When it is round 5 or …",
      [{ ...ConditionSpecificRound.parse({ value: [5] }), value: [5, Number.NaN] }],
    ],
  ])("reads %s", (sentence, conditions) => {
    expect(describeConditions({ conditions })).toBe(sentence);
  });
});

describe("actions as sentences", () => {
  it.each<[string, ZodAllAiAction]>([
    ["End my turn", ActionEndTurn.parse({})],
    ["Move towards a random opponent", ActionMoveTowardsOpponent.parse({})],
    [
      "Move towards tile (4, 2)",
      ActionMoveTowardsOpponent.parse({
        target: "COORDINATE",
        coordinates: { longitude: 4, latitude: 2 },
      }),
    ],
    ["Use a random jutsu on a random opponent", ActionUseRandomJutsu.parse({})],
    ["Use a random item on a random opponent", ActionUseRandomItem.parse({})],
    [
      "Use my strongest jutsu with heal on myself",
      ActionWithHighestPowerJutsuEffect.parse({ effect: "heal", target: "SELF" }),
    ],
    [
      "Use my strongest item with heal on a random opponent",
      ActionWithHighestPowerItemEffect.parse({ effect: "heal" }),
    ],
    [
      "Use my strongest action with heal on a random opponent",
      ActionWithEffectHighestPower.parse({ effect: "heal" }),
    ],
    [
      "Use Great Fireball on tile (0, 3)",
      ActionUseSpecificJutsu.parse({
        jutsuId: "fire",
        target: "COORDINATE",
        coordinates: { longitude: 0, latitude: 3 },
      }),
    ],
    [
      "Use Chakra Pill on myself",
      ActionUseSpecificItem.parse({ itemId: "pill", target: "SELF" }),
    ],
    [
      "Use the combo Great Fireball → Chakra Pill → an unavailable step on the closest opponent",
      ActionSpecificCombo.parse({
        comboIds: ["fire", "pill", "gone"],
        target: "CLOSEST_OPPONENT",
      }),
    ],
    [
      "Use an unavailable jutsu on a random opponent",
      ActionUseSpecificJutsu.parse({ jutsuId: "gone" }),
    ],
    [
      "Use an unavailable item on a random opponent",
      ActionUseSpecificItem.parse({ itemId: "gone" }),
    ],
  ])("reads %s", (sentence, action) => {
    expect(describeAction(action, nameOf)).toBe(sentence);
    expect(unpickedChoice(action)).toBeUndefined();
  });

  it.each<[string, string, ZodAllAiAction]>([
    ["a jutsu", "Use a jutsu (choose one)", ActionUseSpecificJutsu.parse({})],
    ["an item", "Use an item (choose one)", ActionUseSpecificItem.parse({})],
    [
      "the combo steps",
      "Use a combo (choose its steps)",
      ActionSpecificCombo.parse({}),
    ],
  ])("says %s is still to be chosen", (choice, start, action) => {
    expect(describeAction(action, nameOf)).toBe(`${start} on a random opponent`);
    expect(unpickedChoice(action)).toBe(choice);
  });

  it("names every basic action, with a target only when it takes one", () => {
    for (const { id, name, selfTarget } of AI_BASIC_ACTIONS) {
      const action = ActionUseBasicAction.parse({
        actionId: id,
        target: "CLOSEST_OPPONENT",
      });
      expect(describeAction(action, nameOf)).toBe(
        selfTarget ? `Use ${name}` : `Use ${name} on the closest opponent`,
      );
    }
  });

  it.each([
    [undefined, "the most aggro"],
    [1, "the most aggro"],
    [2, "the 2nd most aggro"],
    [3, "the 3rd most aggro"],
    [11, "the 11th most aggro"],
    [21, "the 21st most aggro"],
    [Number.NaN, "the … most aggro"],
  ])("reads aggro rank %s as %s", (enmityRank, expected) => {
    const target = "HIGHEST_ENMITY_OPPONENT";
    const action = { ...ActionMoveTowardsOpponent.parse({ target }), enmityRank };
    expect(describeAction(action, nameOf)).toBe(
      `Move towards the opponent with ${expected}`,
    );
  });

  it("reads the last fallback rules", () => {
    const strongest = "Use my strongest action with damage";
    expect(
      getBackupRules()
        .slice(-2)
        .map((rule) => [describeConditions(rule), describeAction(rule.action, nameOf)]),
    ).toEqual([
      [
        "When a random opponent is at most 1 step away (2 tiles edge to edge if either fighter spans multiple tiles)",
        `${strongest} on a random opponent`,
      ],
      ["Always", `${strongest} on the barrier blocking the closest opponent`],
    ]);
  });
});
