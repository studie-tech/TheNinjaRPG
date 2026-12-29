import type { Jutsu } from "@/drizzle/schema";
import { EVOLUTION_STAT_FIELDS, isEvolution } from "@/libs/evolution";
import { effectText, roundsText } from "@/libs/itemStats";
import { getJutsuElements } from "@/libs/jutsu";
import { compareJutsuLevels } from "@/libs/jutsuDisplay";
import { showUserRank } from "@/libs/profile";
import {
  formatAttackMethod,
  formatAttackTarget,
  formatBattleUsageType,
  formatEnumLabel,
} from "@/utils/string";

/** A jutsu's elements and class in a few words: "Lightning Ninjutsu", "Bloodline". */
export const getJutsuKind = (
  jutsu: Pick<
    Jutsu,
    "elementClassification" | "effects" | "statClassification" | "jutsuType"
  >,
) => {
  const { statClassification } = jutsu;
  const isClassed = !!statClassification && statClassification !== "None";
  const kind = isClassed
    ? statClassification
    : jutsu.jutsuType === "BLOODLINE"
      ? "Bloodline"
      : "General";
  return [getJutsuElements(jutsu).join(", "), kind].filter(Boolean).join(" ");
};

/** What decides when and where a jutsu can be used, always shown with it. */
export const getJutsuFacts = (
  jutsu: Pick<Jutsu, "actionCostPerc" | "cooldown" | "range" | "target">,
): JutsuDetailRow[] => [
  { label: "Action cost", value: `${jutsu.actionCostPerc} AP` },
  { label: "Cooldown", value: roundsText(jutsu.cooldown) },
  { label: "Range", value: jutsu.target === "SELF" ? "Self" : `${jutsu.range}` },
  { label: "Target", value: formatAttackTarget(jutsu.target) },
];

/**
 * Everything else about a jutsu in plain words: how it is classed, where and with what it
 * works, what it asks for and how its costs fall. Rows without anything to say are left out.
 */
export const getJutsuDetailRows = (
  jutsu: Jutsu,
  names: JutsuDetailNames,
): JutsuDetailRow[] => {
  const needs = EVOLUTION_STAT_FIELDS.filter(
    // General stats are only checked when evolving into the jutsu.
    ({ evolveOnly }) => !evolveOnly || isEvolution(jutsu.parentJutsuId),
  ).map(({ id, label, evolveOnly }) => ({
    label: evolveOnly ? `${label} to evolve` : `Needs ${label}`,
    value: jutsu[id]?.toLocaleString("en-US"),
  }));
  const perLevel = (pool: string, amount: number) => ({
    label: `${pool} cost per level`,
    value: amount > 0 ? `\u2212${amount.toLocaleString("en-US")}` : null,
  });
  const rows: { label: string; value: string | null | undefined }[] = [
    { label: "Jutsu type", value: formatEnumLabel(jutsu.jutsuType) },
    {
      label: "Class",
      value: jutsu.statClassification && formatEnumLabel(jutsu.statClassification),
    },
    { label: "Element", value: getJutsuElements(jutsu).join(", ") || "None" },
    {
      label: "Weapon",
      value: jutsu.jutsuWeapon === "NONE" ? null : formatEnumLabel(jutsu.jutsuWeapon),
    },
    { label: "Battle type", value: formatBattleUsageType(jutsu.battleUsageType) },
    { label: "Method", value: formatAttackMethod(jutsu.method) },
    {
      label: "Needs rank",
      value: showUserRank({ rank: jutsu.requiredRank, isOutlaw: names.isOutlaw }),
    },
    { label: "Needs level", value: `${jutsu.requiredLevel}` },
    {
      label: "Needs activated skill",
      value: jutsu.requiredSkillId && (names.skill ?? UNKNOWN),
    },
    {
      label: "Needs bloodline",
      value: jutsu.bloodlineId && (names.bloodline ?? UNKNOWN),
    },
    ...needs,
    perLevel("Chakra", jutsu.chakraCostReducePerLvl),
    perLevel("Stamina", jutsu.staminaCostReducePerLvl),
    perLevel("Health", jutsu.healthCostReducePerLvl),
    {
      label: "Evolved",
      value: isEvolution(jutsu.parentJutsuId) ? "From another jutsu" : null,
    },
    { label: "Evolves into", value: names.evolutions.join(", ") },
    { label: "Added", value: new Date(jutsu.createdAt).toLocaleDateString() },
    { label: "Last changed", value: new Date(jutsu.updatedAt).toLocaleDateString() },
  ];
  return rows.flatMap(({ label, value }) => (value ? [{ label, value }] : []));
};

/**
 * Each effect of a jutsu at one level as a heading and what it means: whom it touches, what
 * it scales with, how it grows and whether it acts in the round of the cast.
 * @param element - the viewer's own element, which elemental damage takes
 */
export const getJutsuEffectTexts = (
  jutsu: Jutsu,
  level: number,
  element?: string,
): { key: string; title: string; text: string }[] => {
  const instant = new Set(
    jutsu.effects.flatMap((effect, index) =>
      "instant" in effect && effect.instant ? [`${effect.type}-${index}`] : [],
    ),
  );
  return compareJutsuLevels(jutsu, level, null).flatMap(({ key, effect }) => {
    if (!effect) return [];
    const facts = instant.has(key) ? [...effect.facts, "Acts at once"] : effect.facts;
    return [{ key, ...effectText({ ...effect, facts }, element) }];
  });
};

/** For a skill or bloodline the viewer cannot look up. */
const UNKNOWN = "Not known";

export type JutsuDetailRow = { label: string; value: string };

/** Names behind the ids of a jutsu, as far as they are loaded, and the viewer's side. */
type JutsuDetailNames = {
  isOutlaw: boolean;
  skill?: string;
  bloodline?: string;
  evolutions: string[];
};
