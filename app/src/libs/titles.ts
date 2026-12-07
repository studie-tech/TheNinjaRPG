import type { z } from "zod";
import type { UserTitle } from "@/drizzle/schema";
import type { TimedBuff } from "@/libs/timedBuffs";
import type { IncreaseMasteryTag, IncreaseRegenerationTag } from "@/validators/combat";
import type { TitleEffect } from "@/validators/title";

/**
 * Map a flat title bonus to the combat engine's self-targeted tag, with the defaults
 * `IncreaseMasteryTag` / `IncreaseRegenerationTag` would parse in. Built as a literal so
 * the shell's graph does not construct the combat tag schemas; a test compares the two.
 */
export const titleCombatTag = (
  effect: TitleEffect,
): z.output<typeof IncreaseMasteryTag> | z.output<typeof IncreaseRegenerationTag> => {
  const tag = {
    ...TITLE_TAG_DEFAULTS,
    power: effect.power,
    calculation: "static" as const,
    powerPerLevel: 0,
    target: "SELF" as const,
  };
  return effect.type === "increasemastery"
    ? {
        ...tag,
        type: "increasemastery",
        masteryTypes: [...effect.masteryTypes],
        description: "Increase mastery of target",
      }
    : {
        ...tag,
        type: "increaseregeneration",
        description: "Increase out-of-combat regeneration",
      };
};

/**
 * Combine timed buffs with every owned title's immutable regeneration snapshot.
 * Acquisition timestamps bound offline recovery; a finite far-future expiry represents permanence.
 */
export const regenerationBuffs = (user: {
  raidBuffs?: readonly TimedBuff[];
  titles?: readonly Pick<UserTitle, "effects" | "createdAt">[];
}): TimedBuff[] => [
  ...(user.raidBuffs ?? []),
  ...(user.titles ?? []).map((owned) => ({
    createdAt: owned.createdAt,
    expiresAt: new Date("9999-12-31T23:59:59.000Z"),
    effects: owned.effects
      .filter((effect) => effect.type === "increaseregeneration")
      .map(titleCombatTag),
    stacking: true,
  })),
];

/** Format flat bonuses consistently in catalog previews and player collections. */
export const describeTitleEffect = (effect: TitleEffect) =>
  effect.type === "increasemastery"
    ? `+${effect.power} ${effect.masteryTypes.join(", ")} combat mastery`
    : `+${effect.power} regeneration`;

/** Presentation and direction defaults every combat tag schema fills in. */
const TITLE_TAG_DEFAULTS = {
  staticAssetPath: "",
  staticAnimation: "",
  appearAnimation: "",
  disappearAnimation: "",
  animationScale: 1,
  appearSfx: "",
  disappearSfx: "",
  direction: "offence",
} as const;
