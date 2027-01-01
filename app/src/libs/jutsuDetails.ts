import type { AttackMethod, AttackTarget } from "@/drizzle/constants";
import { JUTSU_LEVEL_CAP } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { EVOLUTION_STAT_FIELDS, isEvolution } from "@/libs/evolution";
import { isActionRangeLimited } from "@/libs/hexgrid";
import { roundsText } from "@/libs/itemStats";
import { getJutsuElements } from "@/libs/jutsu";
import {
  compareJutsuCosts,
  compareJutsuEffects,
  fillJutsuSentence,
} from "@/libs/jutsuDisplay";
import { getJutsuMaxLevel } from "@/libs/jutsuProgression";
import { getNeededRank } from "@/libs/jutsuRequirements";
import { showUserRank } from "@/libs/profile";
import { formatBattleUsageType, formatEnumLabel } from "@/utils/string";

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

/** Action cost, cooldown and range of a jutsu, each a number with its unit. */
export const getJutsuUse = (
  jutsu: Pick<
    Jutsu,
    | "actionCostPerc"
    | "cooldown"
    | "range"
    | "target"
    | "method"
    | "effects"
    | "coordinateTargeting"
  >,
): (JutsuDetailRow & { key: "action" | "cooldown" | "range" })[] => [
  { key: "action", label: "Action cost", value: `${jutsu.actionCostPerc} AP` },
  { key: "cooldown", label: "Cooldown", value: roundsText(jutsu.cooldown) },
  ...(jutsu.target === "SELF"
    ? []
    : [
        {
          key: "range" as const,
          label: "Range",
          value: !isActionRangeLimited(jutsu)
            ? "All tiles"
            : `${jutsu.range} ${jutsu.range === 1 ? "tile" : "tiles"}`,
        },
      ]),
];

/** Whom a jutsu is aimed at, and in a word how much it hits beyond that one target. */
export const getJutsuTarget = ({
  target,
  method,
}: Pick<Jutsu, "target" | "method">) => ({
  target: TARGET_LABELS[target],
  reach: method === "SINGLE" ? null : method === "ALL" ? "All" : "AoE",
});

/** Targets in words short enough for one line beside the costs. */
const TARGET_LABELS: Record<AttackTarget, string> = {
  SELF: "Self",
  OTHER_USER: "Other player",
  OPPONENT: "Opponent",
  ALLY: "Ally",
  CHARACTER: "Anyone",
  GROUND: "Any tile",
  EMPTY_GROUND: "Empty tile",
};

/** The tiles an attack reaches beyond its one target, as battles lay them out. */
const HIT_TILES: Record<AttackMethod, string | null> = {
  SINGLE: null,
  ALL: "The whole battlefield",
  AOE_CIRCLE_SPAWN: "The target and the tiles around it",
  AOE_LINE_SHOOT: "All tiles in a line to the target",
  AOE_WALL_SHOOT: "A wall of tiles across the target",
  AOE_LARGE_WALL_SHOOT: "A long wall of tiles across the target",
  AOE_CIRCLE_SHOOT: "A ring of tiles around you",
  AOE_SPIRAL_SHOOT: "All tiles around you within range",
  COORDINATES: "A set pattern of tiles",
};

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
    { label: "Hits", value: HIT_TILES[jutsu.method] },
    { label: "Jutsu type", value: formatEnumLabel(jutsu.jutsuType) },
    { label: "Jutsu rank", value: jutsu.jutsuRank },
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
      value: showUserRank({ rank: getNeededRank(jutsu), isOutlaw: names.isOutlaw }),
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
 * What the sentences and notes of a jutsu's effects leave out: how each grows and what else
 * sets it apart. Effects without more to say are left out.
 * @param element - the viewer's own element, which elemental damage takes
 */
export const getJutsuEffectFacts = (
  jutsu: Jutsu,
  level: number,
  element?: string,
): { key: string; title: string; text: string }[] =>
  compareJutsuEffects(jutsu, level, null).flatMap((row) => {
    const facts = [
      row.type === "elementaldamage" && element && `Yours is ${element}`,
      ...row.facts,
    ].filter(Boolean);
    return facts.length > 0
      ? [{ key: row.key, title: fillJutsuSentence(row), text: facts.join(". ") }]
      : [];
  });

/**
 * What training a jutsu up to the Training Grounds cap does for the player, by the values its
 * details show for the two levels: `better` once one of them improves, `worse` where only a
 * drawback grows. Lists ask for every owned jutsu again as the player types, so each answer
 * is kept with its jutsu.
 */
export const getJutsuTrainingGain = (jutsu: ComparedJutsu): JutsuTrainingGain => {
  const known = trainingGains.get(jutsu);
  if (known) return known;
  const to = Math.min(JUTSU_LEVEL_CAP, getJutsuMaxLevel(jutsu));
  const tones = [
    ...compareJutsuEffects(jutsu, 1, to),
    ...compareJutsuCosts(jutsu, 1, to),
  ].map(({ tone }) => tone);
  const gain = (["better", "worse"] as const).find((tone) => tones.includes(tone));
  trainingGains.set(jutsu, gain ?? "same");
  return gain ?? "same";
};

const trainingGains = new WeakMap<ComparedJutsu, JutsuTrainingGain>();

/** For a skill or bloodline the viewer cannot look up. */
const UNKNOWN = "Not known";

export type JutsuTrainingGain = "better" | "worse" | "same";

type ComparedJutsu = Parameters<typeof compareJutsuEffects>[0] &
  Parameters<typeof compareJutsuCosts>[0] &
  Parameters<typeof getJutsuMaxLevel>[0];

export type JutsuDetailRow = { label: string; value: string };

/** Names behind the ids of a jutsu, as far as they are loaded, and the viewer's side. */
type JutsuDetailNames = {
  isOutlaw: boolean;
  skill?: string;
  bloodline?: string;
  evolutions: string[];
};
