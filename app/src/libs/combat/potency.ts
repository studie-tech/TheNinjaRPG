import type { ElementName } from "@/drizzle/constants";
import { getEffectPower } from "@/libs/combat/power";
import type { CombatAction, UserEffect } from "@/libs/combat/types";
import {
  canStackEffect,
  getActiveSealEffects,
  getEffectStackKey,
  isEffectActive,
  sealCheck,
} from "@/libs/combat/util";
import type { PotencyTag, ZodAllTags } from "@/validators/combat";
import { getPotencyTagSelection, PotencyTagTypes } from "@/validators/combat";

export const POTENCY_TAG_LABELS: Record<string, string> = {
  none: "None",
  all: "All supported tags",
  damage: "Damage",
  increasedamagegiven: "Increase Damage Given",
  decreasedamagegiven: "Decrease Damage Given",
  increasedamagetaken: "Increase Damage Taken",
  decreasedamagetaken: "Decrease Damage Taken",
  afterburn: "Afterburn",
  lifesteal: "Lifesteal",
  reflect: "Reflect",
  recoil: "Recoil",
  parry: "Parry",
  curse: "Curse",
  increaseheal: "Increase Heal",
  heal: "Heal",
  vamp: "Vamp",
  absorb: "Absorb",
  consume: "Consume",
  siphon: "Siphon",
  shield: "Shield",
  pierce: "Pierce",
  drain: "Drain",
  poison: "Poison",
};

/** Describe a potency tag's eligible effects, scaling units, elements and duration. */
export const getPotencyDescription = (
  effect: PotencyTag,
  power = effect.power,
  owner = effect.target === "SELF" ? "your" : "the target's",
) => {
  const selected = getPotencyTagSelection(effect.affectedTag);
  if (selected.includes("none") && !effect.affectedElements.length) {
    return "No tags are affected. Select Affected Elements to apply potency by element.";
  }
  const affected =
    selected.includes("all") || selected.includes("none")
      ? "all supported tags"
      : `${selected.map((tag) => POTENCY_TAG_LABELS[tag]).join(", ")} tags`;
  const amount = Number(power.toFixed(2));
  const units =
    effect.calculation === "percentage" ? `${amount}%` : `${amount} power points`;
  const change = effect.type === "increasepotency" ? "increased" : "decreased";
  const elements = effect.affectedElements.length
    ? ` Affected elements (match any): ${effect.affectedElements
        .map((element) => (element === "None" ? "None (non-elemental)" : element))
        .join(", ")}.`
    : "";
  const timing = effect.instant ? "current and subsequent" : "subsequent";
  return `The power of ${affected} on ${owner} ${timing} jutsu is ${change} by ${units} for ${effect.rounds} rounds.${elements}`;
};

const supportedTags: ReadonlySet<string> = new Set(PotencyTagTypes);

/** Keep the stronger overlapping bonus source group while retaining penalties and other sources. */
export const selectPotencyBonuses = <
  T extends { power: number; fromType?: UserEffect["fromType"] },
>(
  modifiers: T[],
): T[] => {
  const skill = modifiers.filter(
    (modifier) => modifier.power > 0 && modifier.fromType === "skill",
  );
  const active = modifiers.filter(
    (modifier) =>
      modifier.power > 0 &&
      (modifier.fromType === "jutsu" || modifier.fromType === "item"),
  );
  if (!skill.length || !active.length) return modifiers;
  const total = (values: T[]) => values.reduce((sum, value) => sum + value.power, 0);
  const suppressed = new Set(total(skill) > total(active) ? active : skill);
  return modifiers.filter((modifier) => !suppressed.has(modifier));
};

/** Casts with instant potency defer their snapshot until those tags resolve normally. */
export const hasInstantPotency = (
  action: Pick<CombatAction, "type" | "effects" | "target">,
) =>
  action.type === "jutsu" &&
  action.effects.some(
    (tag) =>
      tag.instant &&
      tag.target !== "COORDINATES" &&
      (tag.target === "SELF" ||
        (action.target !== "GROUND" && action.target !== "EMPTY_GROUND")) &&
      (tag.type === "increasepotency" || tag.type === "decreasepotency"),
  );

/**
 * Snapshot eligible potency once per cast. Instant potency resolves its normal
 * prevention before this snapshot. Bake level scaling into cloned tags so later
 * ticks and transfers retain the cast's power, without modifying the jutsu definition or applying potency twice.
 */
export const resolvePotencyTags = (
  action: Pick<CombatAction, "type" | "effects" | "level" | "data">,
  usersEffects: UserEffect[],
  casterId: string,
): ZodAllTags[] => {
  const tags = structuredClone(action.effects);
  if (action.type !== "jutsu") return tags;
  const classification =
    action.data && "elementClassification" in action.data
      ? action.data.elementClassification
      : undefined;

  const sealEffects = getActiveSealEffects(usersEffects);
  const seen = new Set<string>();
  const modifiers: (Pick<PotencyTag, "affectedTag" | "affectedElements"> & {
    flat: number;
    percentage: number;
    fromType: UserEffect["fromType"];
  })[] = [];
  for (const effect of usersEffects) {
    if (
      (effect.type !== "increasepotency" && effect.type !== "decreasepotency") ||
      effect.targetId !== casterId ||
      effect.isNew ||
      !isEffectActive(effect) ||
      sealCheck(effect, sealEffects) ||
      !canStackEffect(effect, seen)
    ) {
      continue;
    }
    seen.add(getEffectStackKey(effect));
    const amount = getEffectPower(effect);
    const sign = effect.type === "increasepotency" ? 1 : -1;
    modifiers.push({
      fromType: effect.fromType,
      affectedTag: getPotencyTagSelection(
        effect.affectedTag,
      ) as PotencyTag["affectedTag"],
      affectedElements: effect.affectedElements,
      flat: effect.calculation === "static" ? sign * amount : 0,
      percentage: effect.calculation === "percentage" ? sign * amount : 0,
    });
  }

  for (const tag of tags) {
    if (!supportedTags.has(tag.type)) continue;
    const elements: readonly ElementName[] =
      "elements" in tag && tag.elements?.length ? tag.elements : ["None"];
    const matching = modifiers.filter((modifier) => {
      const matchesElement = modifier.affectedElements.some(
        (element) =>
          (classification !== "None" && element === classification) ||
          elements.includes(element),
      );
      if (modifier.affectedTag.includes("none")) return matchesElement;
      return (
        (modifier.affectedTag.includes("all") ||
          modifier.affectedTag.some((type) => type === tag.type)) &&
        (modifier.affectedElements.length === 0 || matchesElement)
      );
    });
    if (matching.length === 0) continue;
    const total = (mode: "flat" | "percentage") =>
      selectPotencyBonuses(
        matching.map((modifier) => ({
          power: modifier[mode],
          fromType: modifier.fromType,
        })),
      ).reduce((sum, modifier) => sum + modifier.power, 0);
    const flat = total("flat");
    const percentage = total("percentage");
    const base = tag.power + (action.level ?? 0) * tag.powerPerLevel;
    // Clamp each stage: two negative factors must never create positive power.
    const power = Math.max(0, base + flat) * Math.max(0, 1 + percentage / 100);
    tag.power = tag.calculation === "percentage" ? Math.min(100, power) : power;
    tag.powerPerLevel = 0;
  }
  return tags;
};
