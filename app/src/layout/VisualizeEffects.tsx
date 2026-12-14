import { Filter } from "lucide-react";
import type React from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import type {
  AdjustableBasicAction,
  CombatStatType,
  ElementName,
  GeneralType,
  MasteryType,
  PoolType,
  StatType,
} from "@/drizzle/constants";
import { DIFFUSE_MAX_PERCENTAGE, PARRY_MAX_PERCENTAGE } from "@/drizzle/constants";
import { useLocalStorage } from "@/hooks/localstorage";
import ElementImage from "@/layout/ElementImage";
import { getPotencyDisplayScopes, POTENCY_TAG_LABELS } from "@/libs/combat/potency";
import { getEffectMagnitude } from "@/libs/combat/power";
import { getPuppetApBudget } from "@/libs/combat/puppet";
import { getLowerGenerals } from "@/libs/combat/tags";
import type { BattleUserState, GroundEffect, UserEffect } from "@/libs/combat/types";
import {
  getActiveSealEffects,
  getPreventTypeName,
  getStatTypeLabels,
  isEffectActive,
  sealCheck,
} from "@/libs/combat/util";
import { cn } from "@/libs/shadui";
import { humanizeIdentifier } from "@/utils/string";
import {
  getPotencyTagSelection,
  isNegativeUserEffect,
  isPositiveUserEffect,
  PotencyTagTypes,
  PreventTagTypes,
} from "@/validators/combat";

type EffectCategory =
  | GeneralType
  | StatType
  | CombatStatType
  | MasteryType
  | ElementName
  | PoolType
  | AdjustableBasicAction
  | "Energy"
  | "All damage"
  | "All";

type CollapsedEffect = {
  type: string;
  value: number;
  calculation: "static" | "percentage" | "formula";
  category: EffectCategory;
  upDownEffect: boolean;
  /** Direction of the first collapsed modifier, for rows a seal zeroes out. */
  direction: 1 | -1;
  rounds: (number | undefined)[];
  sealed: boolean;
  blocks?: string; // For immunity effects
  detail?: string; // Keeps potency tags and aggro modes apart
  instanceId?: string; // Preserves modifiers whose application order matters
  detailElements?: string; // ...and for different element selections
  potencySource?: string; // Scoped contributions are compared per jutsu.
  absorb?: { pools: PoolType[]; damageTypes: string[] };
};

/** Tags that only drive visuals, actions or one-off placement, so they have no lasting row. */
const UNLISTED_TYPES = new Set([
  "visual",
  "injectjutsus",
  "activatesagemode",
  "move",
  "clone",
  "summon",
  "barrier",
  "flee",
]);

/** Damage modifier section names state their direction. */
const DAMAGE_MODIFIER_SECTIONS = [
  {
    type: "damagegiven",
    increase: true,
    label: "Damage Given Buffs",
  },
  {
    type: "damagegiven",
    increase: false,
    label: "Damage Given Reduction",
  },
  {
    type: "damagetaken",
    increase: false,
    label: "Damage Taken Reduction",
  },
  {
    type: "damagetaken",
    increase: true,
    label: "Damage Taken Increase",
  },
] as const;

/** Active status labels whose raw power is a roll or internal configuration. */
const STATUS_WITHOUT_AMOUNT = new Set([...PreventTagTypes, "immunity", "seal", "stun"]);

const JUTSU_CATS: EffectCategory[] = ["Taijutsu", "Ninjutsu", "Genjutsu", "Bukijutsu"];

const SOURCE_FILTERS = [
  { id: "jutsu", label: "Jutsu" },
  { id: "armor", label: "Armor" },
  { id: "item", label: "Item" },
  { id: "bloodline", label: "Bloodline" },
  { id: "village", label: "Village" },
  { id: "skill", label: "Skill" },
] as const;

interface VisualizeEffectsProps {
  effects: UserEffect[];
  userId: string;
  diffuseDamage?: BattleUserState["diffuseDamage"];
}

/** Summarize active user effects by source and polarity, including diffuse damage. */
export const VisualizeEffects: React.FC<VisualizeEffectsProps> = ({
  effects,
  userId,
  diffuseDamage = [],
}) => {
  // ------------- Toggle states -------------
  const [includeJutsu, setIncludeJutsu] = useLocalStorage<boolean>(
    "ve_include_jutsu",
    true,
  );
  const [includeArmor, setIncludeArmor] = useLocalStorage<boolean>(
    "ve_include_armor",
    true,
  );
  const [includeItem, setIncludeItem] = useLocalStorage<boolean>(
    "ve_include_item",
    true,
  );
  const [includeBloodline, setIncludeBloodline] = useLocalStorage<boolean>(
    "ve_include_bloodline",
    true,
  );
  const [includeVillage, setIncludeVillage] = useLocalStorage<boolean>(
    "ve_include_village",
    true,
  );
  const [includeSkill, setIncludeSkill] = useLocalStorage<boolean>(
    "ve_include_skill",
    true,
  );

  const includeEffect = (type?: UserEffect["fromType"]): boolean => {
    if (!type) return true;
    switch (type) {
      case "jutsu":
        return includeJutsu;
      case "armor":
        return includeArmor;
      case "item":
        return includeItem;
      case "bloodline":
        return includeBloodline;
      case "village":
        return includeVillage;
      case "skill":
        return includeSkill;
      default:
        return true;
    }
  };

  // Filter effects before processing
  const filteredEffects = effects.filter((e) => includeEffect(e.fromType));
  // Effects on this character that the source filter currently hides
  const hiddenEffects = effects.filter(
    (e) =>
      !includeEffect(e.fromType) &&
      e.targetId === userId &&
      isEffectActive(e) &&
      !UNLISTED_TYPES.has(e.type),
  );
  const sourceToggles = {
    jutsu: [includeJutsu, setIncludeJutsu],
    armor: [includeArmor, setIncludeArmor],
    item: [includeItem, setIncludeItem],
    bloodline: [includeBloodline, setIncludeBloodline],
    village: [includeVillage, setIncludeVillage],
    skill: [includeSkill, setIncludeSkill],
  } as const;
  const hiddenSources = SOURCE_FILTERS.filter(({ id }) => !sourceToggles[id][0]);
  const showAllSources = () =>
    Object.values(sourceToggles).forEach(([checked, set]) => {
      if (!checked) set(true);
    });

  // Get sealing effects among the filtered ones (used for strike-through calculation)
  const sealEffects = getActiveSealEffects(filteredEffects);

  // Collapse consequences based on their type & calculation type
  const collapsedEffects: CollapsedEffect[] = filteredEffects
    .filter(
      (effect) =>
        (effect.type !== "increasepotency" && effect.type !== "decreasepotency") ||
        sealCheck(effect, sealEffects),
    )
    .filter(isEffectActive)
    .filter((e) => e.targetId === userId)
    .filter((e) => e.rounds === undefined || e.rounds > 0)
    .reduce((acc, val) => {
      const isPoolCost =
        val.type === "increasepoolcost" || val.type === "decreasepoolcost";
      const absorb =
        val.type === "absorb"
          ? {
              pools: val.poolsAffected ?? ["Health" as const],
              damageTypes: [
                ...getLowerGenerals(val.generalTypes, val.highestGenerals).map(
                  humanizeIdentifier,
                ),
                // Opponent stats are masked; retain the selected scope without revealing them.
                ...(val.generalTypes?.includes("Highest") &&
                !val.highestGenerals?.length
                  ? ["Highest"]
                  : []),
              ],
            }
          : undefined;
      if (absorb && absorb.pools.length === 0) return acc;
      const masteryTypes = ("masteryTypes" in val && val?.masteryTypes) || [];
      const stats: EffectCategory[] = [
        ...getStatTypeLabels(val),
        ...masteryTypes,
        ...(("generalTypes" in val && val?.generalTypes) || []),
        ...(("elements" in val && val.elements) || []),
        ...(("actionsAffected" in val && val?.actionsAffected) || []),
        ...(("poolsAffected" in val && val?.poolsAffected) || []),
      ];
      const isSealed = sealCheck(val, sealEffects);
      let cats: EffectCategory[] = stats.length === 0 ? ["All"] : stats;
      if (absorb) cats = [absorb.pools[0] ?? "All"];
      if (isPoolCost) cats = stats.filter((category) => category !== "Energy");
      // Masteries also span Bloodline and Sage, so four jutsu masteries are not "All".
      if (masteryTypes.length === 0 && JUTSU_CATS.every((jc) => cats.includes(jc))) {
        cats = cats.filter((c) => !JUTSU_CATS.includes(c));
        cats.push("All");
      }
      const dual = val.type.includes("increase") || val.type.includes("decrease");
      let baseType = dual
        ? val.type.replace("increase", "").replace("decrease", "")
        : val.type;
      // Normalize maxpools to pools for display
      if (baseType === "maxpools") {
        baseType = "pools";
      }
      const sign: 1 | -1 = val.type.includes("decrease") ? -1 : 1;

      // Clean, targeted handling for wound effects only
      let value: number;

      if (val.type === "wound" && val.timeTracker?.originalDamage !== undefined) {
        // Convert wound percentage to actual damage amount
        const woundPower = getEffectMagnitude(val);
        const od = val.timeTracker.originalDamage || 0;
        value = -Math.floor(od * (woundPower / 100));
      } else if (val.type === "puppet") {
        value = getPuppetApBudget(val);
      } else {
        // Standard processing for all other effects
        value = getEffectMagnitude(val) * sign;
        if (val.type === "diffuse") value = Math.min(DIFFUSE_MAX_PERCENTAGE, value);
      }
      const detail =
        "aggroMode" in val
          ? val.aggroMode
          : "affectedTag" in val
            ? getPotencyTagSelection(val.affectedTag).join(", ")
            : undefined;
      // Absorb splits one conversion among its pools; pool costs and enmity apply sequentially.
      const instanceId =
        absorb || isPoolCost || (baseType === "aggro" && detail === "ENMITY")
          ? val.id
          : undefined;
      // Potency only boosts tags of its selected elements, like getEffectStackKey.
      const detailElements =
        "affectedElements" in val && Array.isArray(val.affectedElements)
          ? [...new Set(val.affectedElements as string[])].sort().join(", ")
          : "";
      cats.forEach((cat) => {
        const valBlocks = "blocks" in val ? (val.blocks as string) : undefined;
        const found = acc.find(
          (e: CollapsedEffect) =>
            e.type === baseType &&
            e.calculation === val.calculation &&
            e.category === cat &&
            e.sealed === isSealed &&
            e.blocks === valBlocks &&
            e.detail === detail &&
            e.instanceId === instanceId &&
            (e.detailElements ?? "") === detailElements,
        );
        if (found) {
          // For strongest-only effects the selected magnitude owns the timer.
          const usesStrongest = val.type === "diffuse" || val.type === "recoil";
          if (usesStrongest && value > found.value) {
            found.rounds = [val.rounds];
          } else if (!usesStrongest || value === found.value) {
            found.rounds.push(val.rounds);
          }
          found.value = usesStrongest
            ? Math.max(found.value, value)
            : found.value + value;
          if (val.type === "parry") {
            found.value = Math.min(PARRY_MAX_PERCENTAGE, found.value);
          }
        } else {
          acc.push({
            type: baseType,
            value: isSealed ? 0 : value,
            category: cat,
            calculation: val.calculation,
            upDownEffect: dual,
            direction: sign,
            rounds: [val.rounds],
            sealed: isSealed,
            blocks: valBlocks,
            detail,
            instanceId,
            detailElements,
            absorb,
          });
        }
      });
      return acc;
    }, [] as CollapsedEffect[]);

  for (const scope of getPotencyDisplayScopes(filteredEffects, userId, sealEffects)) {
    collapsedEffects.push({
      type: "potency",
      value: scope.power,
      calculation: scope.calculation,
      category: "All",
      upDownEffect: true,
      direction: scope.power < 0 ? -1 : 1,
      rounds: scope.rounds,
      sealed: false,
      detail: scope.affectedTags.join(", "),
      detailElements: scope.affectedElements.join(", "),
      potencySource: scope.source,
    });
  }

  // ------------ UI helpers ------------
  const valueTxt = (e: CollapsedEffect) => {
    if (e.type === "puppet") return `${Math.round(e.value)} AP`;
    // Wound values are already converted to damage amounts
    const pct = e.type !== "wound" && e.calculation === "percentage" ? "%" : "";
    return `${e.value > 0 ? "+" : ""}${Math.round(e.value)}${pct}`;
  };
  const roundsTxt = (e: CollapsedEffect) => {
    const finite = e.rounds.filter((rounds) => rounds !== undefined);
    if (finite.length === 0) return "";
    const longest = Math.max(...finite);
    if (e.rounds.every((rounds) => rounds === longest)) {
      return `${longest} ${longest === 1 ? "round" : "rounds"}`;
    }
    // A tied strongest modifier keeps its value until the last tied copy ends.
    if (e.type === "diffuse" || e.type === "recoil") {
      return finite.length === e.rounds.length ? `${longest} rounds` : "";
    }
    return finite.length === e.rounds.length
      ? `${Math.min(...finite)}–${longest} rounds`
      : "Mixed durations";
  };

  const scopeLabel = (category: EffectCategory) => {
    if (category === "None") return "Non-elemental";
    return category[0] === category[0]?.toLowerCase()
      ? humanizeIdentifier(category)
      : category;
  };

  const addScope = (label: string, category: EffectCategory) =>
    category === "All" ? label : `${label} (${scopeLabel(category)})`;

  const effectIcon = (category: EffectCategory) => (
    <ElementImage
      element={category === "All damage" || category === "Energy" ? "All" : category}
      decorative
      className="h-5 w-5"
    />
  );

  const isIncrease = (e: CollapsedEffect) =>
    e.value !== 0 ? e.value > 0 : e.direction > 0;

  const renderCompact = (e: CollapsedEffect, i: number) => {
    const isDamageModifier = e.type === "damagegiven" || e.type === "damagetaken";
    const isResidualDamage = e.type === "damage" || e.type === "wound";
    const roundedValue = Math.round(e.value);
    const isPositiveEffect = isDamageModifier
      ? isIncrease(e) === (e.type === "damagegiven")
      : !isResidualDamage && e.value > 0;
    const duration = roundsTxt(e);
    const label = isResidualDamage
      ? addScope(e.type === "damage" ? "Damage" : "Wound", e.category)
      : e.category === "All"
        ? ""
        : scopeLabel(e.category);

    return (
      <div
        key={`${i}-${e.type}-${e.category}-${e.blocks || ""}`}
        className="flex items-start gap-1.5 text-xs"
      >
        {effectIcon(e.category)}
        <div className="min-w-0">
          <div>
            {label && <>{label} </>}
            <span
              className={cn(
                "font-medium",
                e.sealed && "line-through",
                // Map tooltips and shell sidebars can stay dark in light mode.
                roundedValue !== 0 &&
                  !e.sealed &&
                  (isPositiveEffect
                    ? "text-green-700 in-[:is([role=tooltip],[data-sidebar-content],.tnr-pixel-side-panel)]:text-green-400 dark:text-green-400"
                    : "text-red-700 in-[:is([role=tooltip],[data-sidebar-content],.tnr-pixel-side-panel)]:text-red-400 dark:text-red-400"),
              )}
            >
              {/* Damage section headings carry the direction. */}
              {isDamageModifier
                ? `${Math.abs(roundedValue)}${e.calculation === "percentage" ? "%" : ""}`
                : valueTxt(e)}
            </span>
          </div>
          {duration && <div className="opacity-80">{duration}</div>}
        </div>
      </div>
    );
  };

  // ------------ Categorisation ------------
  const STATUS_TYPES = new Set([
    "shield",
    "diffuse",
    "absorb",
    "reflect",
    "parry",
    "curse",
    "recoil",
    "afterburn",
    "drain",
    "poison",
    "lifesteal",
    "fleeprevent",
    "robprevent",
    "buffprevent",
    "debuffprevent",
    "clearprevent",
    "cleanseprevent",
    "healprevent",
    "stunprevent",
    "moveprevent",
    "sealprevent",
    "range",
    "onehitkillprevent",
    "summonprevent",
    "disarm",
    "immunity",
    "seal",
    "stun",
    "puppet",
    "stealth",
    "finalstand",
    "clear",
    "cleanse",
    "timecompression",
    "timedilation",
    "redirection",
    "swap",
    "pools",
  ]);

  // Calculate net multiplicative heal given effects
  const decreaseHealEffects = filteredEffects.filter(
    (e) =>
      e.type === "decreaseheal" &&
      e.calculation === "percentage" &&
      e.targetId === userId &&
      isEffectActive(e) &&
      !sealCheck(e, sealEffects),
  );
  const increaseHealEffects = filteredEffects.filter(
    (e) =>
      e.type === "increaseheal" &&
      e.calculation === "percentage" &&
      e.targetId === userId &&
      isEffectActive(e) &&
      !sealCheck(e, sealEffects),
  );

  let healGivenEffects: CollapsedEffect[] = [];
  if (decreaseHealEffects.length > 0 || increaseHealEffects.length > 0) {
    // Calculate net multiplicative effect
    let netFactor = 1;

    // Apply all decrease effects multiplicatively
    decreaseHealEffects.forEach((e) => {
      const power = getEffectMagnitude(e);
      netFactor *= 1 - power / 100; // decrease = 1 - percentage
    });

    // Apply all increase effects multiplicatively
    increaseHealEffects.forEach((e) => {
      const power = getEffectMagnitude(e);
      netFactor *= 1 + power / 100; // increase = 1 + percentage
    });

    const netPercentage = (netFactor - 1) * 100;

    healGivenEffects = [
      {
        type: "heal",
        value: netPercentage,
        category: "All" as EffectCategory,
        calculation: "percentage" as const,
        upDownEffect: true,
        direction: netPercentage < 0 ? -1 : 1,
        rounds: [],
        sealed: false,
      },
    ];
  }

  const statusEffects = collapsedEffects.filter((e) => STATUS_TYPES.has(e.type));
  // Net increases and decreases get their own plainly named sections instead of signs.
  const damageModifierSections = DAMAGE_MODIFIER_SECTIONS.map((section) => ({
    ...section,
    effects: collapsedEffects.filter(
      (e) => e.type === section.type && isIncrease(e) === section.increase,
    ),
  })).filter((section) => section.effects.length > 0);
  const statEffects = collapsedEffects.filter((e) => e.type === "stat");
  const masteryEffects = collapsedEffects.filter((e) => e.type === "mastery");
  const damageEffects = collapsedEffects.filter(
    (e) => e.type === "damage" || e.type === "wound",
  );
  // Everything else still active (potency, pool cost, aggro, regeneration, ...)
  const listedTypes = new Set([
    ...STATUS_TYPES,
    "damagegiven",
    "damagetaken",
    "stat",
    "mastery",
    "damage",
    "wound",
  ]);
  const otherEffects = collapsedEffects.filter(
    (e) =>
      !listedTypes.has(e.type) &&
      !UNLISTED_TYPES.has(e.type) &&
      // Percentage heal modifiers are summarized under Heal Given
      !(e.type === "heal" && e.upDownEffect && e.calculation === "percentage"),
  );

  const statusLabel: Record<string, string> = {
    reflect: "Reflect",
    parry: "Parry",
    curse: "Curse healing power",
    diffuse: "Diffuse",
    shield: "Shield",
    absorb: "Absorb",
    recoil: "Recoil",
    afterburn: "Afterburn",
    drain: "Drain",
    poison: "Poison",
    lifesteal: "Lifesteal",
    range: "Range",
    fleeprevent: "Flee Prevention",
    robprevent: "Robbery Prevention",
    buffprevent: "Buff Prevention",
    debuffprevent: "Debuff Prevention",
    clearprevent: "Clear Prevention",
    cleanseprevent: "Cleanse Prevention",
    healprevent: "Heal Prevention",
    stunprevent: "Stun Prevention",
    moveprevent: "Movement Prevention",
    sealprevent: "Seal Prevention",
    onehitkillprevent: "One-Hit Kill Prevention",
    summonprevent: "Summon Prevention",
    disarm: "Disarmed",
    immunity: "Immunity",
    seal: "Bloodline Sealed",
    stun: "Stunned",
    puppet: "Puppeted",
    stealth: "Stealthed",
    finalstand: "Final Stand",
    clear: "Clear Positives",
    cleanse: "Cleanse Debuffs",
    timecompression: "Time Compression",
    timedilation: "Time Dilation",
    redirection: "Redirection",
    swap: "Swap",
    pools: "Max Pool",
  };

  const getEffectLabel = (e: (typeof statusEffects)[number]) => {
    if (e.type === "immunity" && e.blocks) {
      const preventType = getPreventTypeName(e.blocks);
      return `Immune to ${preventType.charAt(0).toUpperCase() + preventType.slice(1)} Prevent`;
    }
    if (e.absorb) {
      const { pools, damageTypes } = e.absorb;
      const conversion = pools.length > 1 ? ", split across" : " into";
      const damage =
        damageTypes.length > 0 ? `${damageTypes.join(" or ")} damage` : "damage";
      const amount = `${Math.round(e.value)}${e.calculation === "percentage" ? "% of" : ""}`;
      return `Absorb up to ${amount} ${damage}${conversion} ${pools.join(", ")}`;
    }
    const label = addScope(statusLabel[e.type] || e.type, e.category);
    return STATUS_WITHOUT_AMOUNT.has(e.type) ? label : `${label} ${valueTxt(e)}`;
  };

  const otherLabel: Record<string, string> = {
    aggro: "Aggro",
    potency: "Potency",
    regeneration: "Regeneration",
    heal: "Heal",
    pierce: "Pierce",
    consume: "Consume",
    elementaldamage: "Elemental Damage",
    weakness: "Weakness",
    siphon: "Siphon",
    vamp: "Vamp",
    mirror: "Mirror",
    copy: "Copy",
    rob: "Rob",
    onehitkill: "One-Hit Kill",
    jutsuslots: "Jutsu Slots",
  };
  /** Use the shared player-facing potency names while retaining scope details. */
  const getOtherLabel = (e: CollapsedEffect) => {
    const label =
      otherLabel[e.type] ?? `${e.type.charAt(0).toUpperCase()}${e.type.slice(1)}`;
    if (e.type === "aggro") {
      return `${label} (${e.detail === "ENMITY" ? "Current Enmity" : "Generation"})`;
    }
    if (e.type === "poolcost") {
      return `${scopeLabel(e.category)} Cost`;
    }
    if (e.type !== "potency") return addScope(label, e.category);

    let tagScope = "";
    if (e.detail && e.detail !== "all") {
      const tags = e.detail.split(", ");
      const included = tags.map((tag) => POTENCY_TAG_LABELS[tag] ?? tag).join(", ");
      const excluded = PotencyTagTypes.filter((tag) => !tags.includes(tag));
      const complement = `All except ${excluded.map((tag) => POTENCY_TAG_LABELS[tag]).join(", ")}`;
      tagScope =
        excluded.length > 0 && complement.length < included.length
          ? complement
          : included;
    }
    const parts = [
      ...(tagScope ? [tagScope] : []),
      ...(e.detailElements ? [e.detailElements] : []),
      ...(e.potencySource ? [e.potencySource] : []),
    ];
    return parts.length > 0 ? `${label} (${parts.join("; ")})` : label;
  };

  const renderNamed = (e: CollapsedEffect, label: string) => {
    const duration = roundsTxt(e);
    return (
      <div
        key={`${e.type}-${e.category}-${e.calculation}-${e.sealed}-${e.blocks || ""}-${e.detail || ""}-${e.detailElements || ""}-${e.instanceId || ""}-${e.potencySource || ""}`}
        className="flex items-start gap-1.5 text-xs"
      >
        {effectIcon(e.absorb && e.absorb.pools.length > 1 ? "All" : e.category)}
        <div>
          <span className={cn(e.sealed && "line-through")}>{label}</span>
          {duration && (
            <span className="whitespace-nowrap opacity-80">{` · ${duration}`}</span>
          )}
        </div>
      </div>
    );
  };
  // Two columns need 16rem (192px at default scale) to fit mastery names and values;
  // narrower inspection panels use one column to avoid extra label wrapping.
  const compactGridClass = "grid gap-x-2 gap-y-1 @min-[16rem]:grid-cols-2";

  const activeCurses = filteredEffects.filter(
    (effect) =>
      effect.type === "curse" &&
      effect.targetId === userId &&
      isEffectActive(effect) &&
      effect.curseState &&
      !effect.curseState.settled,
  );
  const pendingDiffuseDamage = diffuseDamage.filter((debt) => debt.remainingTurns > 0);
  const diffuseDebt = pendingDiffuseDamage.reduce(
    (sum, debt) => sum + debt.remainingDamage,
    0,
  );
  const nextDiffuseRepayment = pendingDiffuseDamage.reduce(
    (sum, debt) => sum + debt.remainingDamage / debt.remainingTurns,
    0,
  );
  const diffuseTurns = Math.max(
    0,
    ...pendingDiffuseDamage.map((debt) => debt.remainingTurns),
  );

  // ------------ Render ------------
  return (
    <div
      className={cn(
        "@container relative flex flex-col gap-4 text-base md:text-xs lg:text-base",
        // The filter needs space even when all of the battle's effects have expired.
        effects.length > 0 && "min-h-5",
      )}
    >
      {effects.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Filter effects by source"
              className={cn(
                "focus-visible:ring-ring absolute top-0 right-0 h-5 w-5 rounded-sm hover:cursor-pointer hover:text-orange-500 focus-visible:ring-2 focus-visible:outline-none",
                hiddenSources.length > 0 && "text-orange-500",
              )}
            >
              <Filter className="h-5 w-5" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-max p-2 text-xs">
            <div className="flex flex-col gap-2">
              {SOURCE_FILTERS.map(({ id, label }) => {
                const [checked, onChange] = sourceToggles[id];
                return (
                  <div key={id} className="flex items-center gap-2">
                    <Switch
                      id={`ve-toggle-${id}`}
                      checked={checked}
                      onCheckedChange={onChange}
                    />
                    <label htmlFor={`ve-toggle-${id}`}>{label}</label>
                  </div>
                );
              })}
            </div>
          </PopoverContent>
        </Popover>
      )}

      {hiddenEffects.length > 0 && (
        <div className="pr-6 text-orange-500 text-xs">
          {hiddenEffects.length} {hiddenEffects.length === 1 ? "effect" : "effects"}{" "}
          hidden by the {hiddenSources.map((s) => s.label).join(", ")} filter.{" "}
          <button
            type="button"
            className="underline hover:cursor-pointer"
            onClick={showAllSources}
          >
            Show all
          </button>
        </div>
      )}

      {statusEffects.length > 0 && (
        <div>
          <div className="mb-1 font-semibold">Statuses</div>
          <div className="flex flex-col gap-1">
            {statusEffects.map((effect) => renderNamed(effect, getEffectLabel(effect)))}
          </div>
        </div>
      )}

      {/* Ground seals are projected during combat processing, so show configuration here. */}
      {activeCurses.map((effect) => (
        <div key={`stored-${effect.id}`}>
          <div className="mb-1 font-semibold">Curse Healing</div>
          <div>
            {effect.curseState?.storedHealing.toFixed(2)} HP stored · {effect.rounds}{" "}
            {effect.rounds === 1 ? "round" : "rounds"} remaining
          </div>
          {effect.type === "curse" && (
            <div className="text-xs">
              Configured damage bonus: +{effect.damageBonusPercent ?? 0}%
            </div>
          )}
        </div>
      ))}

      {diffuseDebt > 0 && (
        <div>
          <div className="mb-1 font-semibold">Deferred Damage</div>
          <div className="text-red-500 text-xs">
            {diffuseDebt.toFixed(2)} HP over {diffuseTurns}{" "}
            {diffuseTurns === 1 ? "turn" : "turns"}
          </div>
          <div className="text-xs">
            Next repayment: up to {nextDiffuseRepayment.toFixed(2)} HP
          </div>
        </div>
      )}

      {damageModifierSections.map((section) => (
        <section key={section.label} aria-label={section.label}>
          <div className="mb-1 pr-6 font-semibold">{section.label}</div>
          <div className={compactGridClass}>{section.effects.map(renderCompact)}</div>
        </section>
      ))}

      {healGivenEffects.length > 0 && (
        <div>
          <div className="mb-1 font-semibold">Heal Given</div>
          <div className={compactGridClass}>{healGivenEffects.map(renderCompact)}</div>
        </div>
      )}

      {statEffects.length > 0 && (
        <div>
          <div className="mb-1 font-semibold">Stats</div>
          <div className={compactGridClass}>{statEffects.map(renderCompact)}</div>
        </div>
      )}

      {masteryEffects.length > 0 && (
        <div>
          <div className="mb-1 font-semibold">Masteries</div>
          <div className={compactGridClass}>{masteryEffects.map(renderCompact)}</div>
        </div>
      )}

      {damageEffects.length > 0 && (
        <div>
          <div className="mb-1 font-semibold">Residual Damage</div>
          <div className={compactGridClass}>{damageEffects.map(renderCompact)}</div>
        </div>
      )}

      {otherEffects.length > 0 && (
        <div>
          <div className="mb-1 font-semibold">Other Effects</div>
          <div className="flex flex-col gap-1">
            {otherEffects.map((effect) =>
              renderNamed(effect, `${getOtherLabel(effect)} ${valueTxt(effect)}`),
            )}
          </div>
          {otherEffects.some((effect) => effect.potencySource) && (
            <p className="mt-1 text-xs">
              Scoped potency shows contributions. Each jutsu uses the larger matching
              skill or jutsu/item total; other bonuses add.
            </p>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Shared effect row component for rendering individual effects
 */
interface EffectRowProps {
  type: string;
  power: number;
  calculation?: string;
  roundsLeft: number;
  isPositive: boolean;
  isNegative: boolean;
}

const EffectRow: React.FC<EffectRowProps> = ({
  type,
  power,
  calculation,
  roundsLeft,
  isPositive,
  isNegative,
}) => {
  const colorClass = isPositive
    ? "text-green-500"
    : isNegative
      ? "text-red-500"
      : "text-gray-400";
  return (
    <div
      className={cn(
        "flex flex-row items-center justify-between gap-2 text-xs",
        colorClass,
      )}
    >
      <span className="capitalize">{type.replace(/([A-Z])/g, " $1").trim()}</span>
      <span className="flex gap-2">
        {power > 0 && (
          <span>
            {isNegative ? "-" : "+"}
            {power}
            {calculation === "percentage" ? "%" : ""}
          </span>
        )}
        {roundsLeft > 0 && <span className="text-gray-400">↻{roundsLeft}</span>}
      </span>
    </div>
  );
};

interface VisualizeGroundEffectsProps {
  effects: GroundEffect[];
}

/** Group visible ground effects into buffs, debuffs and neutral effects. */
export const VisualizeGroundEffects: React.FC<VisualizeGroundEffectsProps> = ({
  effects,
}) => {
  if (effects.length === 0) return null;

  const classified = effects.map((effect) => ({
    effect,
    isPositive: isPositiveUserEffect(effect),
    isNegative: isNegativeUserEffect(effect),
  }));
  const positiveEffects = classified.filter((c) => c.isPositive);
  const negativeEffects = classified.filter((c) => !c.isPositive && c.isNegative);
  const neutralEffects = classified.filter((c) => !c.isPositive && !c.isNegative);

  const renderEffect = (
    { effect, isPositive, isNegative }: (typeof classified)[number],
    index: number,
  ) => (
    <EffectRow
      key={`${effect.id}-${index}`}
      type={effect.type}
      power={getEffectMagnitude(effect)}
      calculation={effect.calculation}
      roundsLeft={effect.rounds ?? 0}
      isPositive={isPositive}
      isNegative={isNegative}
    />
  );

  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="font-semibold text-gray-500 text-xs uppercase">
        Ground Effects
      </div>
      {positiveEffects.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="font-medium text-green-600 text-xs">Buffs</div>
          {positiveEffects.map(renderEffect)}
        </div>
      )}
      {negativeEffects.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="font-medium text-red-600 text-xs">Debuffs</div>
          {negativeEffects.map(renderEffect)}
        </div>
      )}
      {neutralEffects.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="font-medium text-gray-500 text-xs">Other</div>
          {neutralEffects.map(renderEffect)}
        </div>
      )}
    </div>
  );
};
