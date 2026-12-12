import type { ElementName } from "@/drizzle/constants";
import { ElementNames } from "@/drizzle/constants";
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

type PotencyModifier = {
  power: number;
  fromType?: UserEffect["fromType"];
  timedBuffExpiresAt?: number;
  isTimedBuff?: boolean;
};

/** Only positive, ordinary jutsu/item bonuses compete with skills; other contributions add. */
const getPotencyBonusSource = (modifier: PotencyModifier) => {
  if (modifier.power <= 0) return "Other bonuses";
  if (modifier.fromType === "skill") return "Skills";
  return (modifier.fromType === "jutsu" || modifier.fromType === "item") &&
    modifier.timedBuffExpiresAt === undefined &&
    !modifier.isTimedBuff
    ? "Jutsu/items"
    : "Other bonuses";
};

/** Keep the stronger skill or in-combat bonus group; timed meals and other sources remain additive. */
export const selectPotencyBonuses = <T extends PotencyModifier>(
  modifiers: T[],
): T[] => {
  const skill = modifiers.filter(
    (modifier) => getPotencyBonusSource(modifier) === "Skills",
  );
  const active = modifiers.filter(
    (modifier) => getPotencyBonusSource(modifier) === "Jutsu/items",
  );
  if (!skill.length || !active.length) return modifiers;
  const total = (values: T[]) => values.reduce((sum, value) => sum + value.power, 0);
  const suppressed = new Set(total(skill) >= total(active) ? active : skill);
  return modifiers.filter((modifier) => !suppressed.has(modifier));
};

/** Match a potency scope against a tag's elements and optional jutsu classification. */
const matchesPotencyScope = (
  modifier: Pick<PotencyTag, "affectedTag" | "affectedElements">,
  type: string,
  elements: readonly ElementName[],
  classification?: ElementName | null,
) => {
  const selected = getPotencyTagSelection(modifier.affectedTag);
  const matchesElement = modifier.affectedElements.some(
    (element) =>
      (classification !== "None" && element === classification) ||
      elements.includes(element),
  );
  if (selected.includes("none")) return matchesElement;
  return (
    (selected.includes("all") || selected.includes(type)) &&
    (!modifier.affectedElements.length || matchesElement)
  );
};

/** Read eligible potency without removing suppressed bonuses from battle state. */
const getActivePotencyEffects = (
  effects: UserEffect[],
  casterId: string,
  seals = getActiveSealEffects(effects),
) => {
  const seen = new Set<string>();
  return effects.filter(
    (
      effect,
    ): effect is Extract<
      UserEffect,
      { type: "increasepotency" | "decreasepotency" }
    > => {
      if (
        (effect.type !== "increasepotency" && effect.type !== "decreasepotency") ||
        effect.targetId !== casterId ||
        effect.isNew ||
        !isEffectActive(effect) ||
        sealCheck(effect, seals) ||
        !canStackEffect(effect, seen)
      )
        return false;
      seen.add(getEffectStackKey(effect));
      return true;
    },
  );
};

/** Show effective totals for shared scopes and source contributions when element scopes differ. */
export const getPotencyDisplayScopes = (
  effects: UserEffect[],
  casterId: string,
  seals?: UserEffect[],
) => {
  const modifiers = getActivePotencyEffects(effects, casterId, seals).map(
    (effect, index) => ({
      ...effect,
      index,
      power: getEffectPower(effect) * (effect.type === "increasepotency" ? 1 : -1),
    }),
  );
  const rows: {
    affectedTags: string[];
    affectedElements: ElementName[];
    calculation: "static" | "percentage";
    power: number;
    rounds: number[];
    source?: "Skills" | "Jutsu/items" | "Other bonuses";
  }[] = [];
  for (const calculation of ["static", "percentage"] as const) {
    const candidates = modifiers.filter(
      (modifier) => modifier.calculation === calculation,
    );
    const groups = new Map<string, (typeof rows)[number]>();
    for (const type of PotencyTagTypes) {
      const matching = candidates.filter((modifier) =>
        matchesPotencyScope(modifier, type, ElementNames),
      );
      const scopes = new Map<string, typeof modifiers>();
      // A jutsu can match several elements and its classification at once. Selecting
      // winners per element would discard contributions that win on that full scope.
      const showContributions =
        new Set(
          matching.map((modifier) =>
            [...new Set(modifier.affectedElements)].sort().join(","),
          ),
        ).size > 1;
      for (const modifier of matching) {
        const source = getPotencyBonusSource(modifier);
        const key = showContributions
          ? `${source}:${[...new Set(modifier.affectedElements)].sort().join(",")}`
          : "effective";
        const scope = scopes.get(key);
        if (scope) scope.push(modifier);
        else scopes.set(key, [modifier]);
      }
      for (const [scopeKey, contributions] of scopes) {
        const selected = showContributions
          ? contributions
          : selectPotencyBonuses(contributions);
        const key = `${scopeKey}:${selected.map((modifier) => modifier.index).join(",")}`;
        const group = groups.get(key);
        if (group) group.affectedTags.push(type);
        else {
          const first = selected[0]!;
          groups.set(key, {
            affectedTags: [type],
            affectedElements: [...new Set(first.affectedElements)].sort(),
            calculation,
            power: selected.reduce((sum, modifier) => sum + modifier.power, 0),
            rounds: selected.flatMap((modifier) =>
              modifier.rounds ? [modifier.rounds] : [],
            ),
            source: showContributions ? getPotencyBonusSource(first) : undefined,
          });
        }
      }
    }
    for (const group of groups.values()) {
      if (group.affectedTags.length === PotencyTagTypes.length)
        group.affectedTags = ["all"];
      rows.push(group);
    }
  }
  return rows;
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

  const modifiers: (Pick<PotencyTag, "affectedTag" | "affectedElements"> & {
    flat: number;
    percentage: number;
    fromType: UserEffect["fromType"];
    timedBuffExpiresAt?: number;
    isTimedBuff?: boolean;
  })[] = [];
  for (const effect of getActivePotencyEffects(usersEffects, casterId)) {
    const amount = getEffectPower(effect);
    const sign = effect.type === "increasepotency" ? 1 : -1;
    modifiers.push({
      fromType: effect.fromType,
      timedBuffExpiresAt: effect.timedBuffExpiresAt,
      isTimedBuff: effect.isTimedBuff,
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
    const matching = modifiers.filter((modifier) =>
      matchesPotencyScope(modifier, tag.type, elements, classification),
    );
    if (matching.length === 0) continue;
    const total = (mode: "flat" | "percentage") =>
      selectPotencyBonuses(
        matching.map((modifier) => ({
          power: modifier[mode],
          fromType: modifier.fromType,
          timedBuffExpiresAt: modifier.timedBuffExpiresAt,
          isTimedBuff: modifier.isTimedBuff,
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
