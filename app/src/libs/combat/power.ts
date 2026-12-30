import type { GroundEffect, UserEffect } from "@/libs/combat/types";

/** Applied combat power, including level scaling and the percentage cap in either sign. */
export const getEffectPower = (effect: UserEffect | GroundEffect) => {
  const power = effect.power + effect.level * effect.powerPerLevel;
  return effect.calculation === "percentage"
    ? Math.max(-100, Math.min(100, power))
    : power;
};

/** Size of an effect's applied power, as status displays list it. */
export const getEffectMagnitude = (effect: UserEffect | GroundEffect) =>
  Math.abs(getEffectPower(effect));

/** Prevention and control effects use power as a chance even with a static calculation. */
export const getEffectPowerUnit = (tag: { type: string; calculation?: string }) =>
  (tag.calculation === "percentage" && !DAMAGE_TYPES.includes(tag.type)) ||
  tag.type.endsWith("prevent") ||
  CHANCE_TYPES.includes(tag.type)
    ? "%"
    : "power";

/** Direct damage uses power in points even when its calculation is set to percentage. */
export const DAMAGE_TYPES: readonly string[] = ["damage", "elementaldamage", "pierce"];

/** Effects whose power is the chance that they happen. */
const CHANCE_TYPES = [
  "clear",
  "cleanse",
  "disarm",
  "elementalseal",
  "finalstand",
  "flee",
  "onehitkill",
  "puppet",
  "rob",
  "seal",
  "shield",
  "stealth",
  "stun",
  "timecompression",
  "timedilation",
  "weakness",
];
