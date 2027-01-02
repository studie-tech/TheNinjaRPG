import { PRE_BATTLE_SOURCE_TYPES } from "@/drizzle/constants";
import { getEffectMagnitude } from "@/libs/combat/power";
import { TAG_LABELS } from "@/libs/combat/tagLabels";
import type {
  BattleEffect,
  PreBattleGearModifiers,
  UserEffect,
} from "@/libs/combat/types";
import {
  getStatTypeLabels,
  hasEffectActivated,
  isEffectActive,
  isEffectEnabled,
} from "@/libs/combat/util";
import { capitalizeFirstLetter } from "@/utils/string";
import {
  isNegativeUserEffect,
  isPositiveUserEffect,
  PreventTagTypes,
  type ZodAllTags,
} from "@/validators/combat";

/** Mastery modifiers still apply in combat, but do not appear in live inspection. */
export const isLiveDisplayEffect = (effect: BattleEffect) =>
  effect.type !== "increasemastery" &&
  effect.type !== "decreasemastery" &&
  effect.fromType !== "elementalMastery";

/** These powers configure success checks, not the strength of the resulting status. */
export const STATUS_WITHOUT_AMOUNT = new Set([
  ...PreventTagTypes,
  "immunity",
  "seal",
  "stun",
]);

const PRESENTATION_ONLY = new Set([
  "visual",
  "barrier",
  "move",
  "flee",
  "clone",
  "summon",
  "injectjutsus",
  "activatesagemode",
]);

/** Innate and equipment sources stay passive regardless of their recorded duration. */
const PASSIVE_EFFECT_SOURCES = new Set([...PRE_BATTLE_SOURCE_TYPES, "bloodline"]);

/** Group this frame's effects by source and polarity without simulating future actions. */
export const fighterEffects = (effects: UserEffect[], userId: string) => {
  const groups = {
    active: {
      buffs: [] as UserEffect[],
      debuffs: [] as UserEffect[],
      other: [] as UserEffect[],
    },
    passive: {
      skills: [] as UserEffect[],
      buffs: [] as UserEffect[],
      debuffs: [] as UserEffect[],
      other: [] as UserEffect[],
    },
    pending: [] as UserEffect[],
  };
  for (const effect of effects) {
    if (
      effect.targetId !== userId ||
      !isEffectActive(effect) ||
      PRESENTATION_ONLY.has(effect.type)
    )
      continue;
    if (!hasEffectActivated(effect) && !(effect.type === "seal" && !effect.isNew)) {
      groups.pending.push(effect);
      continue;
    }
    if (effect.fromType === "skill" && !effect.isPetSpeciesEffect) {
      groups.passive.skills.push(effect);
      continue;
    }
    const group =
      effect.fromType && PASSIVE_EFFECT_SOURCES.has(effect.fromType)
        ? groups.passive
        : groups.active;
    const polarity = isPositiveUserEffect(effect)
      ? "buffs"
      : isNegativeUserEffect(effect)
        ? "debuffs"
        : "other";
    group[polarity].push(effect);
  }
  return groups;
};

/** Percentage-point totals describe active modifiers, never a predicted damage multiplier. */
export const fighterDamageModifiers = (
  effects: UserEffect[],
  gear?: PreBattleGearModifiers,
) => {
  const result = {
    deals: {
      increase:
        (gear?.incDamageGivenFromGear ?? 0) + (gear?.incDamageGivenFromKeystone ?? 0),
      reduction: (gear?.drGivenFromGear ?? 0) + (gear?.drGivenFromKeystone ?? 0),
    },
    takes: {
      increase:
        (gear?.incDamageTakenFromGear ?? 0) + (gear?.incDamageTakenFromKeystone ?? 0),
      reduction: (gear?.drTakenFromGear ?? 0) + (gear?.drTakenFromKeystone ?? 0),
    },
  };
  for (const effect of effects) {
    if (
      effect.calculation !== "percentage" ||
      !hasEffectActivated(effect) ||
      !isEffectEnabled(effect, effects)
    )
      continue;
    const power = getEffectMagnitude(effect);
    if (!Number.isFinite(power)) continue;
    if (effect.type === "increasedamagegiven") result.deals.increase += power;
    if (effect.type === "decreasedamagegiven") result.deals.reduction += power;
    if (effect.type === "increasedamagetaken") result.takes.increase += power;
    if (effect.type === "decreasedamagetaken") result.takes.reduction += power;
  }
  return result;
};

/** Preserve the selectors that make a modifier conditional instead of implying it affects every hit. */
export const fighterEffectScope = (effect: ZodAllTags) =>
  [
    ...("generalTypes" in effect ? (effect.generalTypes ?? []) : []),
    ...("masteryTypes" in effect ? (effect.masteryTypes ?? []) : []),
    ...("elements" in effect ? (effect.elements ?? []) : []),
    ...("poolsAffected" in effect ? (effect.poolsAffected ?? []) : []),
    ...getStatTypeLabels(effect),
  ].join(", ");

/** Concise names match the combat effect vocabulary while separating concatenated tag names. */
export const fighterEffectLabel = (effect: ZodAllTags) => {
  const label = TAG_LABELS[effect.type] ?? effect.type;
  return capitalizeFirstLetter(
    label.replace(/ prevent$/, " prevention").replace(/ heal$/, " healing"),
  );
};
