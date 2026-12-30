import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { EVOLUTION_STAT_FIELDS, isEvolution } from "@/libs/evolution";
import { roundsText } from "@/libs/itemStats";
import { getJutsuElements } from "@/libs/jutsu";
import { compareJutsuEffects, fillJutsuSentence } from "@/libs/jutsuDisplay";
import { getJutsuMaxLevel } from "@/libs/jutsuProgression";
import { showUserRank } from "@/libs/profile";
import {
  formatAttackMethod,
  formatAttackTarget,
  formatBattleUsageType,
  formatEnumLabel,
} from "@/utils/string";

/** A jutsu's elements and class in a few words: "Lightning Ninjutsu", "Bloodline jutsu". */
export const getJutsuKind = (
  jutsu: Pick<
    Jutsu,
    "elementClassification" | "effects" | "statClassification" | "jutsuType"
  >,
) => {
  const { statClassification } = jutsu;
  const isClassed = !!statClassification && statClassification !== "None";
  const elements = getJutsuElements(jutsu).join(", ");
  if (isClassed) return [elements, statClassification].filter(Boolean).join(" ");
  if (jutsu.jutsuType === "BLOODLINE")
    return elements ? `${elements} bloodline jutsu` : "Bloodline jutsu";
  return `${elements || "General"} jutsu`;
};

/** What using a jutsu takes and how far it reaches, each a number with its unit. */
export const getJutsuUse = (
  jutsu: Pick<Jutsu, "actionCostPerc" | "cooldown" | "range" | "target">,
): (JutsuDetailRow & { key: "action" | "cooldown" | "range" })[] => [
  { key: "action", label: "Action cost", value: `${jutsu.actionCostPerc} AP` },
  { key: "cooldown", label: "Cooldown", value: roundsText(jutsu.cooldown) },
  {
    key: "range",
    label: "Range",
    value:
      jutsu.target === "SELF"
        ? "Yourself"
        : `${jutsu.range} ${jutsu.range === 1 ? "tile" : "tiles"}`,
  },
];

/** Whom a jutsu is aimed at and what it hits: "Other player, area: circle around target". */
export const getJutsuAim = (jutsu: Pick<Jutsu, "target" | "method">) =>
  jutsu.target === "SELF" && jutsu.method === "SINGLE"
    ? "Yourself"
    : `${formatAttackTarget(jutsu.target)}, ${lowerFirst(formatAttackMethod(jutsu.method))}`;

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
    {
      label: "Highest level",
      value: `${getJutsuMaxLevel(jutsu)}, by training ${JUTSU_LEVEL_CAP}`,
    },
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
 * What the sentences of a jutsu's effects leave out: how each grows, whether it acts in the
 * round of the cast and what else sets it apart. Effects without more to say are left out.
 * @param element - the viewer's own element, which elemental damage takes
 */
export const getJutsuEffectFacts = (
  jutsu: Jutsu,
  level: number,
  element?: string,
): { key: string; title: string; text: string }[] => {
  const instant = new Set(
    jutsu.effects.flatMap((effect, index) =>
      "instant" in effect && effect.instant ? [`${effect.type}-${index}`] : [],
    ),
  );
  return compareJutsuEffects(jutsu, level, null).flatMap((row) => {
    const { key, effect } = row;
    const facts = [
      effect.type === "elementaldamage" && element && `Yours is ${element}`,
      ...effect.facts.filter((fact) => fact !== "Affects yourself"),
      effect.counted,
      instant.has(key) && "Acts at once",
    ].filter(Boolean);
    return facts.length > 0
      ? [{ key, title: fillJutsuSentence(row), text: facts.join(". ") }]
      : [];
  });
};

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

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
