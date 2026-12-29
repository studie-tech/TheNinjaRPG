import type { BattleUsageType, ItemSlot, ItemType } from "@/drizzle/constants";
import {
  BATTLE_HEAL_SCALE,
  ElementNames,
  GeneralTypes,
  MAX_ACTIVITY_REDUCTION_PERCENT,
  MAX_EXTRA_JUTSU_SLOTS,
  MAX_GATHERING_BONUS_QUANTITY,
  MAX_HUNTING_BONUS_QUANTITY,
  MaxPoolTypes,
  NonBattleItemTypes,
  PET_MAX_COLLECTION_SLOTS,
  PoolTypes,
} from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { damageDerivedTagTypes, damageModifierTypes } from "@/libs/combat/constants";
import { DAMAGE_TYPES, getEffectPowerUnit } from "@/libs/combat/power";
import { getStatTypeLabels } from "@/libs/combat/util";
import { EVOLUTION_STAT_FIELDS } from "@/libs/evolution";
import {
  getFarmHarvestExperience,
  getFarmPlantExperience,
  getFertilizerExperience,
} from "@/libs/farming";
import { type Fortification, fortifiedEffects } from "@/libs/fortify";
import { finishedImbuementItems, userItemDisplay } from "@/libs/item";
import { fittingSlots, itemPlaceName } from "@/libs/itemsPage";
import { isKessenGood } from "@/libs/kessen/cardSale";
import { ROW_LABELS } from "@/libs/kessen/text";
import { isWornGear } from "@/libs/mastery";
import { getRewardArray } from "@/libs/objectives";
import { isItemAvailableInStore } from "@/libs/shop";
import {
  capitalizeFirstLetter,
  formatAttackMethod,
  formatAttackTarget,
  formatBattleUsageType,
  formatConjunctionList,
  formatEnumLabel,
  humanizeIdentifier,
} from "@/utils/string";
import { formatExactLength, formatHoursMinutes } from "@/utils/time";
import type { ZodAllTags } from "@/validators/combat";
import {
  getPotencyTagSelection,
  getTagSchema,
  isActivityBonus,
  NEGATIVE_USER_EFFECT_TYPES,
  POSITIVE_USER_EFFECT_TYPES,
} from "@/validators/combat";
import type { CardData } from "@/validators/itemCard";

/**
 * A readable name for an effect tag type: "Damage", "Lifesteal", "Increase damage given".
 */
export const effectLabel = (type: string) => {
  const named = EFFECT_NAMES[type];
  if (named) return named;
  const match = /^(increase|decrease)(.+)$/.exec(type);
  if (match) {
    const what = EFFECT_WORDS[match[2] ?? ""] ?? match[2];
    return `${match[1] === "increase" ? "Increase" : "Decrease"} ${what}`;
  }
  const name = type.replace(/prevent$/, " prevention");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Item types that are of no use in battle. */
const NON_COMBAT_TYPES: ItemType[] = ["FURNITURE", "MATERIAL", "COOKING", "MEAL"];

/**
 * The passive effects of the worn gear, slot by slot, as `initiateBattle` grants them:
 * armour, accessories and keystones in any slot (their finished imbuements too), when the
 * wearer has the item's bloodline. Weapons attack and consumables act only when used, so
 * neither adds a passive effect; one without any power changes nothing.
 */
export const passiveGearEffects = <
  T extends Parameters<typeof userItemDisplay>[0] & {
    equipped: ItemSlot;
    item: { itemType: ItemType; bloodlineId?: string | null; canBeImbued?: boolean };
  },
>(
  userItems: T[],
  slots: { slot: ItemSlot; label: string }[],
  bloodlineId: string | null | undefined,
) =>
  slots.flatMap(({ slot, label }) => {
    const userItem = userItems.find((ui) => ui.equipped === slot);
    if (!userItem || !isWornGear(userItem.item)) return [];
    if (userItem.item.bloodlineId && userItem.item.bloodlineId !== bloodlineId)
      return [];
    const display = userItemDisplay(userItem);
    const imbued = userItem.item.canBeImbued
      ? display.imbuements.flatMap(
          (imbuement) => (imbuement as { effects?: ZodAllTags[] }).effects ?? [],
        )
      : [];
    const effects = [
      ...((display as { effects?: ZodAllTags[] }).effects ?? []),
      ...imbued,
    ].filter((effect) => !isActivityBonus(effect));
    return tellingRows(effectRows(effects, userItem.level, userItem.item))
      .filter(({ power }) => power !== 0)
      .map((row) => ({
        ...row,
        key: `${slot}-${row.key}`,
        slot: label,
        userItem,
      }));
  });

/**
 * One row per effect, as battles apply it: power at the item's level (power plus
 * powerPerLevel for each level), its unit, the default explanation of the tag and how many
 * rounds it lasts. `stat` and `value` name the same in plain, neutral words: "Damage" and
 * "27 Fire", "Pool cost" and "+60%, 2 rounds". With `use`, effects a weapon or consumable
 * puts on its target are named as the opponent's. What neither says stands in `facts`.
 */
export const effectRows = (
  effects: ZodAllTags[],
  level: number,
  use?: ItemUse,
): EffectRow[] =>
  effects.map((effect, index) => {
    const tag = withDefaults(effect as Partial<TagFields> & { type: string });
    const scale = isFlatHeal(tag) && !isBarredFromBattle(use) ? BATTLE_HEAL_SCALE : 1;
    const isDamage = DAMAGE_TYPES.includes(tag.type);
    const unit = getEffectPowerUnit(tag);
    // Percentages and chances end at 100; only regeneration counts in full beyond that.
    const isCapped =
      (unit === "%" || tag.calculation === "percentage") &&
      tag.type !== "increaseregeneration";
    const powerAt = (atLevel: number) => {
      const full = ((tag.power ?? 0) + atLevel * (tag.powerPerLevel ?? 0)) * scale;
      return isCapped ? Math.max(-100, Math.min(100, full)) : full;
    };
    const power =
      typeof tag.power === "number" && !POWERLESS_TYPES.includes(tag.type)
        ? roundStat(powerAt(level))
        : undefined;
    const rounds =
      typeof tag.rounds === "number" && tag.rounds > 0 ? tag.rounds : undefined;
    const isOnOpponent = isAdjustment(tag.type) && bearerOf(tag, use) === "opponent";
    const name = statName(tag.type);
    // Only what the item itself names; the schema's defaults would read as limits.
    const authored = effect as Partial<TagFields> & { type: string };
    const scope = {
      ...authored,
      generalTypes: countedGenerals(tag),
      elements: countedElements(tag),
      poolsAffected: POOL_TYPES.includes(tag.type) ? authored.poolsAffected : [],
    };
    const facts = effectFacts(tag, use);
    // Growth per level is a difference of its own, but does not change what applies now.
    const growth =
      tag.powerPerLevel && power !== undefined && powerAt(level + 1) !== powerAt(level)
        ? [
            `${signed(roundStat(tag.powerPerLevel * scale))}${unit === "%" ? "%" : ""} per level`,
          ]
        : [];
    const amounts = effectAmounts(tag);
    return {
      key: `${tag.type}-${index}`,
      type: tag.type,
      description: describe(tag, power, use),
      power,
      unit,
      rounds,
      // An element decides what strengthens or weakens damage, not how much there is; a
      // changed stat's generals are named as what changes.
      scalesWith: isStatChange(tag.type)
        ? []
        : [...scope.generalTypes, ...(isDamage ? [] : scope.elements)],
      stat: isOnOpponent ? `Opponent's ${lowerFirst(name)}` : name,
      value: valueText(scope, power, unit, rounds, amounts, false),
      fullValue: valueText(scope, power, unit, rounds, amounts, true),
      counted: countedText(tag),
      facts: [...growth, ...facts],
      reach: [
        valueText(scope, undefined, unit, undefined, amounts, true),
        ...facts.map(lowerFirst),
      ].join(", "),
      benefit: benefitOf(tag, use),
    };
  });

/**
 * An effect with its schema's defaults and, instead of its authored description, the tag's
 * default explanation; as stored where the schema refuses it.
 */
const withDefaults = (
  effect: Partial<TagFields> & { type: string },
): Partial<TagFields> & { type: string } => {
  // Upgrades can raise the power above what the schema allows, so it stays out of the check.
  const { description: _stored, power, ...authored } = effect;
  const parsed = getTagSchema(effect.type as ZodAllTags["type"]).safeParse(authored);
  if (!parsed.success) return effect;
  const hasPower = power !== undefined && "power" in parsed.data;
  return {
    ...parsed.data,
    ...(hasPower && { power: Number(power) }),
    // Heals stored without a calculation are flat, whatever the schema's default.
    ...(effect.type === "heal" && { calculation: effect.calculation ?? "static" }),
  };
};

/** Whether an item can only be used outside battle; worn gear and crystals act regardless. */
const isBarredFromBattle = (use: ItemUse | undefined) =>
  !!use?.preventBattleUsage &&
  use.itemType !== "CRYSTAL" &&
  !isWornGear({ itemType: use.itemType ?? "" });

const isFlatHeal = (tag: Partial<TagFields> & { type: string }) =>
  tag.type === "heal" && tag.calculation !== "percentage";

/**
 * An effect as a heading and a sentence: "Damage 27 Fire" and "Deals damage to target,
 * scales with your highest general". `element` is the viewer's own, which elemental damage
 * takes.
 */
export const effectText = (row: EffectRow, element?: string) => {
  const facts =
    row.type === "elementaldamage" && element
      ? [`Yours is ${element}`, ...row.facts]
      : row.facts;
  const explanation = [row.description, scalesWithText(row)].filter(Boolean).join(", ");
  const sentences = [explanation, row.counted, ...facts].filter(Boolean);
  return {
    title: row.value === "Yes" ? row.stat : `${row.stat} ${row.value}`,
    // A single sentence stands without a full stop, as in a list.
    text:
      sentences.length > 1
        ? sentences.map((sentence) => `${sentence.replace(/\.$/, "")}.`).join(" ")
        : (sentences[0] ?? ""),
  };
};

/** "scales with your highest general", "for Fire": what an effect follows. */
const scalesWithText = ({ type, scalesWith }: EffectRow) => {
  const names = scalesWith.map(scopeName);
  if (names.length === 0) return "";
  // Damage grows with these; other effects are limited to them.
  const link = DAMAGE_TYPES.includes(type)
    ? "scales with"
    : damageDerivedTagTypes.includes(type)
      ? "only from hits with"
      : "for";
  return `${link} ${formatConjunctionList(names)}`;
};

/** A general or element in words; "None" stands for hits without an element. */
const scopeName = (name: string) =>
  name === "Highest"
    ? "your highest general"
    : name === "None"
      ? "non-elemental"
      : name;

/**
 * The generals an effect goes by in battle. Others can be stored with it but say nothing:
 * damage follows generals only by formula, and most effects never read them.
 */
const countedGenerals = (tag: Partial<TagFields> & { type: string }) =>
  (
    DAMAGE_TYPES.includes(tag.type)
      ? tag.calculation === "formula"
      : GENERAL_TYPES.includes(tag.type)
  )
    ? [tag.generalTypes ?? []].flat()
    : [];

/**
 * The elements an effect goes by in battle; stored ones it never reads are left out. "None"
 * limits other effects to hits without an element, but damage with only that has none.
 */
const countedElements = (tag: Partial<TagFields> & { type: string }) => {
  const elements = ELEMENT_TYPES.includes(tag.type) ? [tag.elements ?? []].flat() : [];
  return DAMAGE_TYPES.includes(tag.type) && elements.every((name) => name === "None")
    ? []
    : elements;
};

/**
 * Whom an effect stays with in battle. Worn gear acts on its wearer and a meal on its
 * eater. A used item puts its effects on whom it hits, except those set to its user. A
 * crystal acts as the item it is set in does. "target" stands for whoever that is, where the
 * item alone does not decide it.
 */
const bearerOf = (
  tag: Partial<TagFields> & { type: string },
  use: ItemUse | undefined,
): Bearer => {
  if (tag.target === "SELF") return "you";
  const { itemType, target } = use ?? {};
  if (!itemType) return "target";
  const host = itemType === "CRYSTAL" ? use?.crystalTargetTypes : itemType;
  if (!host) return "target";
  if (!USED_ITEM_TYPES.includes(host)) return "you";
  // Its own target is not the one of the weapon a crystal is set in.
  if (host !== itemType) return tag.friendlyFire === "ENEMIES" ? "opponent" : "target";
  if (tag.target === "COORDINATES") return "target";
  if (target === "SELF") return "you";
  if (tag.friendlyFire === "ENEMIES") return "opponent";
  return tag.friendlyFire !== "FRIENDLY" && OPPONENT_TARGETS.includes(target ?? "")
    ? "opponent"
    : "target";
};

/** What an effect does and to whom: in plain words, or its tag's default explanation. */
const describe = (
  tag: Partial<TagFields> & { type: string },
  power: number | undefined,
  use: ItemUse | undefined,
) => {
  const bearer = bearerOf(tag, use);
  if (power === 0 && isAdjustment(tag.type)) return "Changes nothing";
  if (tag.type === "increasepotency" || tag.type === "decreasepotency") {
    const reach = potencyScope(tag, POSSESSIVES[bearer]);
    const verb = tag.type === "increasepotency" ? "Strengthens" : "Weakens";
    return reach && `${verb} ${reach}`;
  }
  if (isStatChange(tag.type)) {
    const direction = STAT_DIRECTIONS[tag.direction ?? "both"];
    const generals = countedGenerals(tag);
    const change = tag.type === "increasestat" ? "higher" : "lower";
    const stats = [direction, ...generals.filter((name) => name !== "Highest")].filter(
      (name): name is string => !!name,
    );
    // "Highest" names no stat of its own, so it gets a clause of its own.
    const highest =
      generals.includes("Highest") &&
      `${POSSESSIVES[bearer]} highest general is ${change}`;
    if (highest && stats.length === 0)
      return highest.charAt(0).toUpperCase() + highest.slice(1);
    const named = `${bearer === "you" ? "You have" : `The ${bearer} has`} ${change} ${
      stats.length > 0 ? formatConjunctionList(stats) : "stats"
    }`;
    return highest ? `${named}, and ${highest}` : named;
  }
  const deed = BEARER_DEEDS[tag.type];
  if (deed) return bearer === "you" ? `You ${deed[0]}` : `The ${bearer} ${deed[1]}`;
  const plain = PLAIN_EXPLANATIONS[tag.type];
  if (plain) return plain;
  if (tag.type === "immunity" && tag.blocks)
    return `Grants immunity to ${effectLabel(tag.blocks).toLowerCase()}`;
  // Enmity draws opponents: it changes in itself or as damage creates it.
  if (tag.aggroMode === "ENMITY") return "Changes current enmity once per round";
  if (tag.aggroMode === "GENERATION") return "Changes the enmity that damage creates";
  if (tag.type === "noncombatconsumereward") return rewardText(tag);
  return typeof tag.description === "string" ? tag.description : "";
};

/** Amounts an effect carries beside its power, which belong to its value. */
const effectAmounts = (tag: Partial<TagFields> & { type: string }): string[] => {
  const amounts = [
    tag.type === "shield" && tag.health && `${tag.health.toLocaleString()} health`,
    tag.type === "summon" && tag.aiHp && `${tag.aiHp.toLocaleString()} health`,
    tag.type === "stun" && tag.apReduction && `\u2212${tag.apReduction} AP`,
    tag.type === "puppet" && tag.apControl && `up to ${tag.apControl} AP`,
    tag.type === "curse" &&
      tag.damageBonusPercent &&
      `+${tag.damageBonusPercent}% damage`,
    tag.type === "rob" && tag.robPercentage && `${tag.robPercentage}% of the money`,
    tag.type === "diffuse" &&
      tag.delayRounds &&
      `repaid over ${roundsText(tag.delayRounds)}`,
    tag.type === "rollbloodline" && tag.rank && `rank ${tag.rank}`,
  ];
  return amounts.filter((amount): amount is string => !!amount);
};

/** What sets an effect apart that its value and explanation leave out, one sentence each. */
const effectFacts = (
  tag: Partial<TagFields> & { type: string },
  use: ItemUse | undefined,
): string[] => {
  const isDamage = DAMAGE_TYPES.includes(tag.type);
  // Battles take 0 as not set.
  const residual = tag.residualModifier || 1;
  const isUsed = !use?.itemType || USED_ITEM_TYPES.includes(use.itemType);
  const facts = [
    isUsed &&
      tag.target === "SELF" &&
      use?.target !== "SELF" &&
      !namesBearer(tag.type) &&
      "Affects yourself",
    tag.target === "COORDINATES" && "Hits chosen tiles",
    isDamage && tag.calculation !== "formula" && FIXED_AMOUNT,
    isFlatHeal(tag) &&
      use?.itemType === "CONSUMABLE" &&
      !use.preventBattleUsage &&
      `Outside battle it heals ${roundStat(tag.power ?? 0).toLocaleString()}`,
    isDamage &&
      !!tag.rounds &&
      residual !== 1 &&
      `Later rounds deal ${roundStat(residual * 100)}%`,
    isDamage &&
      tag.allowBloodlineDamageIncrease === false &&
      "Bloodlines do not raise it",
    isDamage &&
      tag.allowBloodlineDamageDecrease === false &&
      "Bloodlines do not lower it",
    tag.type === "redirection" &&
      (tag.direction === "push" ? "Pushes the target away" : "Pulls the target closer"),
    !!tag.shieldRounds && `Each shield lasts ${roundsText(tag.shieldRounds)}`,
    !!tag.actionsAffected?.length &&
      `Only for ${formatConjunctionList(tag.actionsAffected.map(actionName))}`,
    tag.type === "unlockrecipe" &&
      !!tag.itemIds?.length &&
      `Teaches ${tag.itemIds.length === 1 ? "1 recipe" : `${tag.itemIds.length} recipes`}`,
  ];
  return facts.filter((fact): fact is string => !!fact);
};

/** The names behind "4 elements" or "4 masteries", which a value only counts. */
const countedText = (tag: Partial<TagFields> & { type: string }) => {
  const elements = DAMAGE_TYPES.includes(tag.type) ? countedElements(tag) : [];
  const masteries = [tag.masteryTypes ?? []].flat();
  if (elements.length > MAX_NAMES)
    return `Its elements are ${formatConjunctionList(elements.map(scopeName))}`;
  if (masteries.length > MAX_NAMES) return `Covers ${formatConjunctionList(masteries)}`;
  return "";
};

/**
 * What opening an item gives: "Gives 500 ryo and 20 reputation points", or a cache's draws
 * and their chances. What a reward or draw holds is counted, not named.
 */
const rewardText = (tag: Partial<TagFields>) => {
  if (tag.rewardMode === "weightedCache" && tag.weightedCache) {
    const { displayName, rolls } = tag.weightedCache;
    const isCertain = rolls.length === 1;
    const draws = rolls.map(({ count, probability }) => {
      const amount = count === 1 ? "1 draw" : `${count} draws`;
      return isCertain ? amount : `${amount} at ${roundStat(probability / 100)}%`;
    });
    return `${displayName} gives ${formatConjunctionList(draws)}`;
  }
  const rewards = getRewardArray({ ...tag, reward_items: [] } as unknown as Parameters<
    typeof getRewardArray
  >[0]);
  const { certain, possible } = rewardItemsText(tag.reward_items ?? []);
  const pets = tag.reward_pets?.length ?? 0;
  const companions = pets > 0 && (pets === 1 ? "a companion" : `${pets} companions`);
  // The chance stands last, so that nothing sure reads as part of it.
  const all = [certain, companions, ...rewards.map(rewardWords), possible].filter(
    (text): text is string => !!text,
  );
  return all.length > 0 ? `Gives ${formatConjunctionList(all)}` : "";
};

/** "2 items", "a chance at 7 items": each entry of a reward drops by its own chance. */
const rewardItemsText = (entries: RewardItem[]) => {
  const isCertain = ({ number }: RewardItem) => (number ?? 100) >= 100;
  const certain = entries.filter(isCertain);
  const possible = entries.filter((entry) => !isCertain(entry));
  const count = (group: RewardItem[]) => {
    const kinds = new Set(group.flatMap(({ ids }) => ids ?? [])).size;
    // Several of one kind can drop at once.
    const isSingle = group.every(({ quantity }) => (quantity ?? 1) <= 1);
    const [one, many] = isSingle
      ? ["item", "items"]
      : ["kind of item", "kinds of items"];
    return `${kinds} ${kinds === 1 ? one : many}`;
  };
  return {
    certain: certain.length > 0 && count(certain),
    possible: possible.length > 0 && `a chance at ${count(possible)}`,
  };
};

/** "1 items" → "1 item", "10000 exp" → "10,000 experience" */
const rewardWords = (reward: string) =>
  reward
    .replace(/^\d+(?= )/, (amount) => Number(amount).toLocaleString())
    .replace(/ exp$/, " experience")
    .replace(/ jutsus$/, " jutsu")
    .replace(/^(1 .+)s$/, "$1")
    .replace(/^rank of /, "the rank of ")
    .replace(/^drop (any|specific) (hunter|gathering)/, (_, kind, source) =>
      [
        kind === "any" ? "random" : "certain",
        source === "hunter" ? "hunting" : source,
      ].join(" "),
    );

/** "basicAttack" → "basic attack" */
const actionName = (action: string) => humanizeIdentifier(action).toLowerCase();

/**
 * What changes when one item takes another's place, stat by stat, with both values and,
 * where it is certain, whether the change helps the player. Effects come first, in the
 * item's order, whether or not they differ; plain and elemental damage are one stat. Costs,
 * cooldown, range and where the item works follow when they differ, then the effects only
 * the worn item has. Without a worn item every effect stands beside an empty place.
 */
export const compareItems = (
  next: ComparedItem,
  worn: ComparedItem | undefined,
): ComparedStat[] => {
  const nextRows = tellingRows(effectRows(next.effects, next.level, next));
  const unmatched = worn ? tellingRows(effectRows(worn.effects, worn.level, worn)) : [];
  // Equal effects pair up first, so two of one kind are never compared crosswise.
  const pairs = new Map<string, EffectRow>();
  for (const isPair of [isSameEffect, isSameStat]) {
    for (const row of nextRows) {
      if (pairs.has(row.key)) continue;
      const index = unmatched.findIndex((other) => isPair(row, other));
      const other = unmatched[index];
      if (!other) continue;
      unmatched.splice(index, 1);
      pairs.set(row.key, other);
    }
  }
  const effects = nextRows.map((row): ComparedStat => {
    const other = pairs.get(row.key);
    if (!other)
      return {
        key: row.key,
        label: row.stat,
        value: row.value,
        worn: null,
        change: "gained",
        tone: toneOf(gainOf(row)),
      };
    const isAlike = row.value === other.value;
    const value = isAlike ? spelledOut(row, other) : row.value;
    const wornValue = isAlike ? spelledOut(other, row) : other.value;
    return {
      key: row.key,
      label: row.stat,
      value,
      worn: wornValue,
      change: value === wornValue ? "same" : "changed",
      tone: toneOf(effectChange(row, other)),
    };
  });
  const losses = unmatched.map(
    (row): ComparedStat => ({
      key: `worn-${row.key}`,
      label: row.stat,
      value: null,
      worn: row.value,
      change: "lost",
      tone: toneOf(-gainOf(row)),
    }),
  );
  return [...effects, ...(worn ? comparedCosts(next, worn) : []), ...losses];
};

/** The value of an effect that reads like another's, with what sets the two apart. */
const spelledOut = (row: EffectRow, other: EffectRow) =>
  [
    row.fullValue === other.fullValue ? row.value : row.fullValue,
    ...row.facts.filter((fact) => !other.facts.includes(fact)).map(lowerFirst),
  ].join(", ");

/**
 * The first differences for a short list, gains and losses alike, and how many are left. A
 * loss always has a place among them.
 */
export const shortDifferences = (stats: ComparedStat[], max = 3) => {
  const differences = stats.filter((stat) => stat.change !== "same");
  const shown = differences.slice(0, max);
  const loss = differences.find((stat) => stat.change === "lost");
  if (loss && !shown.includes(loss)) shown[shown.length - 1] = loss;
  return { shown, more: differences.length - shown.length };
};

/** "Dagger", "Fist weapon", "Armor", "Card pack": the kind of an item after its rarity. */
export const itemKindWord = (item: {
  itemType: string;
  weaponType?: string | null;
  cardKind?: string | null;
  isPack?: boolean;
}) => {
  if (item.isPack) return "Card pack";
  if (item.itemType === "CARD" && item.cardKind) return formatEnumLabel(item.cardKind);
  if (item.itemType === "WEAPON" && item.weaponType && item.weaponType !== "NONE") {
    return formatEnumLabel(item.weaponType);
  }
  return formatEnumLabel(item.itemType);
};

/**
 * What an unequipped item would replace: hand weapons compare with both hands, other gear
 * with the one slot it fits. While one hand is empty it is listed without a worn item, as
 * it is a choice too. Pouch items and empty slots compare with nothing.
 */
export const wornComparisons = <T extends ComparableUserItem & { equipped: string }>(
  userItem: ComparableUserItem & {
    equipped: string;
    item: Parameters<typeof fittingSlots>[0];
  },
  carried: T[],
): { slot: ItemSlot; worn: T | undefined; stats: ComparedStat[] }[] => {
  // Only equipment takes another piece's place; consumables, crystals and the like do not.
  if (userItem.equipped !== "NONE") return [];
  if (!isEquipment(userItem.item)) return [];
  const fits = fittingSlots(userItem.item);
  const hands = fits.filter((slot) => slot === "HAND_1" || slot === "HAND_2");
  const slots: ItemSlot[] = hands.length === 2 ? hands : fits.length === 1 ? fits : [];
  const compared = slots.map((slot) => {
    const worn = carried.find((ui) => ui.equipped === slot);
    return { slot, worn, stats: compareUserItems(userItem, worn) };
  });
  return compared.some(({ worn }) => worn) ? compared : [];
};

/** Whether an item is worn as gear, and so compares with what it replaces. */
export const isEquipment = (item: { itemType: ItemType }) =>
  item.itemType === "WEAPON" || isWornGear(item);

/**
 * Compares two carried items as battles use them: with their effects at each item's level
 * and fortification, and those of their finished imbuements.
 */
export const compareUserItems = (
  next: ComparableUserItem,
  worn: ComparableUserItem | undefined,
) => compareItems(withImbuements(next), worn && withImbuements(worn));

/**
 * A carried item's own effects at its level and fortification, named by what they do. Its
 * imbuements are not among them, as they are shown under their own names.
 */
export const userItemEffectRows = (userItem: ComparableUserItem) => {
  const compared = comparedOf(userItem);
  return tellingRows(effectRows(compared.effects, compared.level, compared));
};

/**
 * The effects an item's card, hover summary and slot list show: a meal's as they work out of
 * battle, none for goods and cards, which have details of their own, else its battle effects.
 */
export const shownEffectRows = (
  userItem: ComparableUserItem & { item: Pick<Item, "id" | "itemType"> },
) =>
  userItem.item.itemType === "MEAL"
    ? mealEffectRows((userItem.item.effects ?? []) as ZodAllTags[])
    : isNonCombatItem(userItem.item)
      ? []
      : userItemEffectRows(userItem);

/**
 * An item as if carried, for details and comparisons of what is not owned: new from a shop
 * it is at level 1 and unused; an auction lot brings its own level, wear and upgrades.
 */
export const asUserItem = <T extends { maxDurability: number }>(
  item: T,
  owned?: Partial<OwnedState>,
) => ({
  equipped: "NONE" as const,
  level: owned?.level ?? 1,
  experience: owned?.experience ?? 0,
  durability: owned?.durability ?? item.maxDurability,
  fortification: owned?.fortification ?? null,
  imbuements: owned?.imbuements ?? [],
  item,
});

/** What one physical copy of an item has of its own. */
export type OwnedState = {
  level: number;
  experience: number;
  durability: number;
  fortification: Fortification;
  imbuements: {
    craftingFinishedAt: Date | null;
    item: { name: string; effects: ZodAllTags[] };
  }[];
};

/** Whether an item's card shows details of its own instead of battle stats. */
export const isNonCombatItem = (item: Pick<Item, "id" | "itemType">) =>
  isKessenGood(item) || NON_COMBAT_TYPES.includes(item.itemType);

/**
 * Whether an item's wear is worth a line. Goods do not wear in use, so theirs is only when
 * some is missing; cards and card packs never wear.
 */
export const showsDurability = (
  userItem: { durability: number } & {
    item: Parameters<typeof isGoodsItem>[0] & Pick<Item, "id" | "maxDurability">;
  },
) => {
  const { durability, item } = userItem;
  if (item.maxDurability <= 0 || isKessenGood(item)) return false;
  return (
    durability < item.maxDurability || !(isNonCombatItem(item) || isGoodsItem(item))
  );
};

/** The effects that do something; mere battlefield looks do not. */
const tellingRows = (rows: EffectRow[]) => rows.filter(({ type }) => type !== "visual");

const comparedOf = (userItem: ComparableUserItem): ComparedItem => ({
  effects: (userItemDisplay(userItem).effects ?? []) as ZodAllTags[],
  level: userItem.level,
  itemType: userItem.item.itemType,
  target: userItem.item.target,
  preventBattleUsage: userItem.item.preventBattleUsage,
  crystalTargetTypes: userItem.item.crystalTargetTypes,
  battleUsageType: userItem.item.battleUsageType,
  actionCostPerc: userItem.item.actionCostPerc,
  range: userItem.item.range,
  cooldown: userItem.item.cooldown,
  ...costsAtLevel(userItem.item, userItem.level),
});

/** Battles add imbuements to an item's effects, but only while it still allows imbuing. */
const withImbuements = (userItem: ComparableUserItem): ComparedItem => {
  const compared = comparedOf(userItem);
  if (!userItem.item.canBeImbued) return compared;
  const imbued = finishedImbuementItems(userItem).flatMap(({ effects }) => effects);
  return { ...compared, effects: [...compared.effects, ...imbued] };
};

/** What using an item costs at its level, as battles charge it. */
const costsAtLevel = (item: ItemCosts, level: number) => {
  const cost = (base: number, reducePerLevel: number) =>
    roundStat(Math.max(0, base - reducePerLevel * level));
  return {
    chakraCost: cost(item.chakraCost, item.chakraCostReducePerLvl),
    staminaCost: cost(item.staminaCost, item.staminaCostReducePerLvl),
    healthCost: cost(item.healthCost, item.healthCostReducePerLvl),
  };
};

/**
 * Whether an effect helps (1) or harms (-1) the item's owner, and 0 where that depends on
 * whom it hits or how it is played. The combat lists say what an effect does to whoever it
 * lands on; worn gear acts on its wearer, a used item on its target.
 */
const benefitOf = (
  tag: { type: string; target?: string },
  use: ItemUse | undefined,
): EffectRow["benefit"] => {
  if (UNJUDGED_TYPES.includes(tag.type)) return 0;
  const isUsed = !use?.itemType || USED_ITEM_TYPES.includes(use.itemType);
  const isOnSelf = !isUsed || tag.target === "SELF" || use?.target === "SELF";
  if (DAMAGE_TYPES.includes(tag.type)) return isOnSelf ? 0 : 1;
  const isOnOpponent = !isOnSelf && OPPONENT_TARGETS.includes(use?.target ?? "");
  if (!isOnSelf && !isOnOpponent) return 0;
  const isGoodForReceiver = POSITIVE_USER_EFFECT_TYPES.has(tag.type);
  if (!isGoodForReceiver && !NEGATIVE_USER_EFFECT_TYPES.has(tag.type)) return 0;
  return isGoodForReceiver === isOnSelf ? 1 : -1;
};

/** How far an effect helps its owner: negative when it harms, 0 when it is not judged. */
const gainOf = (row: EffectRow) => row.benefit * (row.power ?? 1);

/**
 * Whether one effect does more for its owner than another of the same stat. Power and
 * duration that point in different directions, or a different reach, give no answer; for
 * damage the elements do not count as reach.
 */
const effectChange = (next: EffectRow, worn: EffectRow) => {
  if (!next.benefit || !worn.benefit || next.unit !== worn.unit) return 0;
  if (next.reach !== worn.reach && !DAMAGE_TYPES.includes(next.type)) return 0;
  // A fixed amount and one that grows with the player's stats are different scales.
  if (next.facts.includes(FIXED_AMOUNT) !== worn.facts.includes(FIXED_AMOUNT)) return 0;
  const power = Math.sign(gainOf(next) - gainOf(worn));
  if (next.rounds === worn.rounds) return power;
  if (next.rounds === undefined || worn.rounds === undefined) return 0;
  if (Math.sign(gainOf(next)) !== Math.sign(gainOf(worn))) return power;
  const duration = Math.sign(next.rounds - worn.rounds) * Math.sign(gainOf(next));
  return power === 0 || power === duration ? duration : 0;
};

const toneOf = (change: number): ComparedStat["tone"] =>
  change > 0 ? "better" : change < 0 ? "worse" : undefined;

const isSameStat = (a: EffectRow, b: EffectRow) => a.stat === b.stat;

const isSameEffect = (a: EffectRow, b: EffectRow) =>
  isSameStat(a, b) && a.fullValue === b.fullValue && a.facts.join() === b.facts.join();

/** Costs, cooldown, range and where the items work, for those that differ. */
const comparedCosts = (next: ComparedItem, worn: ComparedItem): ComparedStat[] => {
  // Weapons mostly cost as much of either pool, which reads as one stat.
  const isPoolCostEven = [next, worn].every(
    (item) => item.chakraCost === item.staminaCost,
  );
  // Armour and accessories are never used, so beside one, on either side, only the battles
  // the two work in can tell them apart.
  const isPassive = [next, worn].some(({ itemType }) =>
    isWornGear({ itemType: itemType ?? "" }),
  );
  return COMPARED_COSTS.flatMap(({ key, label, format, isPoolCost, gain }) => {
    if (isPassive && key !== "battleUsageType") return [];
    if (isPoolCost !== undefined && isPoolCost !== isPoolCostEven) return [];
    const value = format(next);
    const wornValue = format(worn);
    if (!value || !wornValue || value === wornValue) return [];
    const tone = gain && toneOf(gain(next) - gain(worn));
    return [{ key, label, value, worn: wornValue, change: "changed" as const, tone }];
  });
};

/** An effect's value in plain words; `isFull` spells out everything it applies to. */
const valueText = (
  tag: Partial<TagFields> & { type: string },
  power: number | undefined,
  unit: EffectRow["unit"],
  rounds: number | undefined,
  amounts: string[],
  isFull: boolean,
) => {
  const isDamage = DAMAGE_TYPES.includes(tag.type);
  const elements =
    tag.type === "elementaldamage"
      ? "Elemental"
      : scopeText(tag.elements, ElementNames, "elements", isFull);
  const pools = tag.poolsAffected ?? [];
  const reach =
    tag.type === "poison"
      ? "of chakra and stamina spent"
      : PoolTypes.every((pool) => pools.includes(pool))
        ? `all pools${pools.length === MaxPoolTypes.length ? " and energy" : ""}`
        : scopeText(pools, MaxPoolTypes, "pools", isFull).toLowerCase();
  const limits = [
    !isDamage && elements,
    // What damage grows with is part of its explanation, not of its value.
    (isFull || !isDamage) &&
      scopeText(tag.generalTypes, GeneralTypes, "generals", isFull),
    isStatChange(tag.type) && STAT_DIRECTIONS[tag.direction ?? "both"],
    scopeText(tag.masteryTypes, [], "masteries", isFull),
    ...(isFull
      ? [
          scopeText(affectedEffects(tag), [], "effects", isFull),
          scopeText(tag.affectedElements, [], "elements", isFull),
          tag.blocks && effectLabel(tag.blocks).toLowerCase(),
        ]
      : []),
  ].filter(Boolean);
  const amount =
    power === undefined
      ? ""
      : isAdjustment(tag.type)
        ? signed(tag.type.startsWith("decrease") ? -power : power)
        : power.toLocaleString();
  const main = [
    amount && `${amount}${unit === "%" ? "%" : ""}`,
    // "24 in 5 elements": an amount and a count never stand side by side.
    isDamage && elements && (/^\d/.test(elements) ? `in ${elements}` : elements),
    reach,
    limits.length > 0 && `for ${limits.join(", ")}`,
  ]
    .filter(Boolean)
    .join(" ");
  const lasting = rounds && (rounds === 1 ? "1 round" : `${rounds} rounds`);
  return [main, ...amounts, lasting].filter(Boolean).join(", ") || "Yes";
};

/** The effects a potency change is limited to, in words; none when it covers all. */
const affectedEffects = (tag: Partial<TagFields>) =>
  getPotencyTagSelection(tag.affectedTag ?? [])
    .filter((type) => type !== "all" && type !== "none")
    .map((type) => effectLabel(type).toLowerCase());

const isStatChange = (type: string) =>
  type === "increasestat" || type === "decreasestat";

/** "Fire and Wind", "5 elements" for a longer list, nothing when it covers everything. */
const scopeText = (
  names: string[] | undefined,
  all: readonly string[],
  noun: string,
  isFull: boolean,
) => {
  // A stored effect its schema refuses may hold a single name.
  const chosen = [names ?? []].flat();
  if (chosen.length === 0) return "";
  if (isFull) return formatConjunctionList([...chosen].sort().map(scopeName));
  // "Highest" follows the player's best, so it is no limit.
  if (chosen.includes("Highest")) return "";
  const everything = all.filter((name) => name !== "Highest");
  if (everything.length > 0 && everything.every((name) => chosen.includes(name)))
    return "";
  return chosen.length > MAX_NAMES
    ? `${chosen.length} ${noun}`
    : formatConjunctionList(chosen.map(scopeName));
};

/** "Damage", "Damage given", "Pool cost": a stat without the direction it moves in. */
const statName = (type: string) => {
  if (type === "elementaldamage") return effectLabel("damage");
  if (!isAdjustment(type)) return effectLabel(type);
  const what = type.replace(/^(increase|decrease)/, "");
  const word = STAT_WORDS[what] ?? EFFECT_WORDS[what] ?? what;
  return word.charAt(0).toUpperCase() + word.slice(1);
};

/** Effects that raise or lower a stat, and so show a sign; those with own names do not. */
const isAdjustment = (type: string) =>
  /^(increase|decrease)/.test(type) && !(type in EFFECT_NAMES);

const signed = (value: number) => (value < 0 ? `\u2212${-value}` : `+${value}`);

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const roundsText = (value: number) =>
  value <= 0 ? "None" : value === 1 ? "1 round" : `${value} rounds`;

const costText = (value: number, suffix = "") =>
  value > 0 ? `${value}${suffix}` : "None";

/** Two decimals at most, without trailing zeros. */
const roundStat = (value: number) => Math.round(value * 100) / 100;

/** Names a value lists before it only counts them. */
const MAX_NAMES = 3;

/**
 * What a fighter does under an effect, said of the player and of anyone else. Battles apply
 * damage given and taken, healing, stats and costs to whoever carries the effect.
 */
const BEARER_DEEDS: Record<string, readonly [you: string, others: string]> = {
  increasedamagegiven: ["deal more damage", "deals more damage"],
  decreasedamagegiven: ["deal less damage", "deals less damage"],
  increasedamagetaken: ["take more damage", "takes more damage"],
  decreasedamagetaken: ["take less damage", "takes less damage"],
  increaseheal: ["heal for more", "heals for more"],
  decreaseheal: ["heal for less", "heals for less"],
  increasepoolcost: ["pay more for actions", "pays more for actions"],
  decreasepoolcost: ["pay less for actions", "pays less for actions"],
  increasemastery: ["have higher mastery", "has higher mastery"],
  decreasemastery: ["have lower mastery", "has lower mastery"],
  increasemaxpools: ["have bigger pools", "has bigger pools"],
  decreasemaxpools: ["have smaller pools", "has smaller pools"],
  absorb: [
    "recover from part of the damage you take",
    "recovers from part of the damage they take",
  ],
  afterburn: [
    "take part of incoming damage again as afterburn",
    "takes part of incoming damage again as afterburn",
  ],
  consume: [
    "turn part of the damage you deal into shields",
    "turns part of the damage they deal into shields",
  ],
  diffuse: [
    "put off part of the damage you take",
    "puts off part of the damage they take",
  ],
  finalstand: ["cannot fall below 1 health", "cannot fall below 1 health"],
  heal: ["are healed", "is healed"],
  lifesteal: [
    "heal for part of the damage you deal",
    "heals for part of the damage they deal",
  ],
  poison: [
    "take damage for the chakra and stamina you spend",
    "takes damage for the chakra and stamina they spend",
  ],
  recoil: [
    "are hurt by part of the damage you deal",
    "is hurt by part of the damage they deal",
  ],
  reflect: [
    "send back part of the damage you take",
    "sends back part of the damage they take",
  ],
  shield: [
    "get a shield that takes damage first",
    "gets a shield that takes damage first",
  ],
  siphon: [
    "turn part of the damage you take into shields",
    "turns part of the damage they take into shields",
  ],
};

const FASTER_AT_MOST = `up to ${MAX_ACTIVITY_REDUCTION_PERCENT}% together with your bloodline, skills, gear and meal`;

/** Short explanations for effects whose default one is written for the content editor. */
const PLAIN_EXPLANATIONS: Record<string, string> = {
  barrier: "Creates a barrier of that level",
  decreasecookingtime: `Meals you start cooking take less time, ${FASTER_AT_MOST}`,
  decreasecraftingtime: `Items you start crafting take less time, ${FASTER_AT_MOST}. Imbuing is not faster`,
  decreasefarmingtime: `Crops you plant take less time, ${FASTER_AT_MOST}`,
  decreasegatheringtime: `Gathering you start takes less time, ${FASTER_AT_MOST}`,
  increasegatheringyield: `Adds that many to each material you gather, up to ${MAX_GATHERING_BONUS_QUANTITY} together with your bloodline, skills and gear`,
  increasehuntingyield: `Adds that many to each material you get from hunting, up to ${MAX_HUNTING_BONUS_QUANTITY} together with your bloodline, skills and gear`,
  increasejutsuslots: `Adds jutsu slots for good, up to ${MAX_EXTRA_JUTSU_SLOTS} together with bought ones`,
  increasepetslots: `Adds companion slots for good, up to ${PET_MAX_COLLECTION_SLOTS} together with bought ones`,
  injectjutsus: "Adds jutsu to your actions for a while",
  marriageslotincrease: "Lets you marry once more",
  redirection: "Moves the target by that many tiles",
  removebloodline: "Takes your bloodline away",
  repair: "Restores that much durability of an item",
  summon: "Summons an ally whose stats follow yours",
  unlockitemvariant: "Unlocks a look of the item it is used on",
  vamp: "Heals you for part of the damage it deals",
};

const POSSESSIVES: Record<Bearer, string> = {
  you: "your",
  opponent: "the opponent's",
  target: "the target's",
};

/** Whether an effect's explanation already says whom it touches. */
const namesBearer = (type: string) =>
  type in BEARER_DEEDS || isStatChange(type) || /potency$|^vamp$/.test(type);

/** Which combat stats a stat change moves. */
const STAT_DIRECTIONS: Record<string, string> = {
  offence: "offence",
  defence: "defence",
  both: "offence and defence",
};

/** Effect types whose name is not the type read as words. */
const EFFECT_NAMES: Record<string, string> = {
  activatesagemode: "Sage mode",
  afterburn: "Afterburn",
  elementalseal: "Elemental seal",
  decreasecookingtime: "Faster cooking",
  decreasecraftingtime: "Faster crafting",
  decreasefarmingtime: "Faster farming",
  decreasegatheringtime: "Faster gathering",
  elementaldamage: "Elemental damage",
  finalstand: "Final stand",
  increasegatheringyield: "Bigger gathering yield",
  increasehuntingyield: "Bigger hunting yield",
  increasejutsuslots: "Extra jutsu slots",
  increasepetslots: "Extra pet slots",
  increaseregeneration: "Faster regeneration",
  injectjutsus: "Grants jutsu",
  marriageslotincrease: "Extra marriage slot",
  noncombatconsumereward: "Rewards on use",
  noncombatgainskill: "Skill on use",
  noncombatincreasereskins: "Extra reskins",
  noncombatquest: "Quest on use",
  onehitkill: "One-hit kill",
  onehitkillprevent: "One-hit kill prevention",
  removebloodline: "Removes bloodline",
  rollbloodline: "Rolls a bloodline",
  rollsagemode: "Rolls sage mode",
  stunprevent: "Stun prevention",
  timecompression: "Time compression",
  timedilation: "Time dilation",
  unlockitemvariant: "Unlocks a look",
  unlockrecipe: "Teaches recipes",
};

const EFFECT_WORDS: Record<string, string> = {
  damagegiven: "damage given",
  damagetaken: "damage taken",
  maxpools: "maximum pools",
  poolcost: "pool cost",
  stat: "stat",
  mastery: "mastery",
  cooldown: "cooldown",
  potency: "potency",
  heal: "healing",
  range: "range",
  aggro: "enmity",
};

/** Stat names that would read like an item's own range or cooldown. */
const STAT_WORDS: Record<string, string> = {
  cooldown: "cooldown of basic actions",
  range: "range of basic actions",
};

/** Effects that raise generals, or act only on hits made with them. */
const GENERAL_TYPES = [
  ...damageDerivedTagTypes,
  "decreasestat",
  "increasestat",
  "weakness",
];

/** Effects that have an element or are limited to some. */
const ELEMENT_TYPES = [
  "damage",
  "pierce",
  ...damageModifierTypes,
  "timecompression",
  "timedilation",
  "weakness",
];

/** Effects that act on the pools they name; others can store pools but never read them. */
const POOL_TYPES = [
  "absorb",
  "decreasemaxpools",
  "decreasepoolcost",
  "drain",
  "heal",
  "increasemaxpools",
  "increasepoolcost",
];

const FIXED_AMOUNT = "A fixed amount, whatever your stats";

/** Effects that grant or show something, whatever their power. */
const GRANT_TYPES = [
  "injectjutsus",
  "noncombatconsumereward",
  "noncombatgainskill",
  "noncombatquest",
  "unlockitemvariant",
  "unlockrecipe",
  "visual",
];

/** Effects whose stored power is never read, so it says nothing to the player. */
const POWERLESS_TYPES = [...GRANT_TYPES, "activatesagemode", "immunity", "move"];

/** Effects that are neither good nor bad in themselves: it depends on how they are played. */
const UNJUDGED_TYPES = [
  ...GRANT_TYPES,
  "clear",
  "consume",
  "curse",
  "decreaseaggro",
  "flee",
  "increaseaggro",
  "move",
  "puppet",
  "redirection",
  "timedilation",
  "weakness",
];

/** Items that act on their target when used; worn gear acts on its wearer. */
const USED_ITEM_TYPES: string[] = ["WEAPON", "CONSUMABLE", "OTHER"];

const OPPONENT_TARGETS: string[] = ["OPPONENT", "OTHER_USER"];

const COMPARED_COSTS: {
  key: string;
  label: string;
  format: (item: ComparedItem) => string | undefined;
  /** Shown only while both items cost equal chakra and stamina, or only while not. */
  isPoolCost?: boolean;
  /** Grows with what is good for the player: more range, lower costs. */
  gain?: (item: ComparedItem) => number;
}[] = [
  {
    key: "actionCostPerc",
    label: "Action cost",
    format: (item) => costText(item.actionCostPerc, "%"),
    gain: (item) => -item.actionCostPerc,
  },
  {
    key: "range",
    label: "Range",
    format: (item) => `${item.range}`,
    gain: (item) => item.range,
  },
  {
    key: "cooldown",
    label: "Cooldown",
    format: (item) => roundsText(item.cooldown),
    gain: (item) => -item.cooldown,
  },
  {
    key: "poolCost",
    label: "Chakra and stamina",
    format: (item) => costText(item.chakraCost, " each"),
    gain: (item) => -item.chakraCost,
    isPoolCost: true,
  },
  {
    key: "chakraCost",
    label: "Chakra cost",
    format: (item) => costText(item.chakraCost),
    gain: (item) => -item.chakraCost,
    isPoolCost: false,
  },
  {
    key: "staminaCost",
    label: "Stamina cost",
    format: (item) => costText(item.staminaCost),
    gain: (item) => -item.staminaCost,
    isPoolCost: false,
  },
  {
    key: "healthCost",
    label: "Health cost",
    format: (item) =>
      item.healthCost === undefined ? undefined : costText(item.healthCost),
    gain: (item) => -(item.healthCost ?? 0),
  },
  {
    key: "battleUsageType",
    label: "Battle type",
    format: (item) =>
      item.battleUsageType ? formatBattleUsageType(item.battleUsageType) : undefined,
  },
];

type TagFields = {
  power: number;
  powerPerLevel: number;
  calculation: string;
  rounds: number;
  description: string;
  target: string;
  friendlyFire: string;
  generalTypes: string[];
  elements: string[];
  poolsAffected: string[];
  masteryTypes: string[];
  affectedTag: string[];
  affectedElements: string[];
  actionsAffected: string[];
  blocks: string;
  direction: string;
  shieldRounds: number;
  delayRounds: number;
  apControl: number;
  apReduction: number;
  health: number;
  aiHp: number;
  damageBonusPercent: number;
  robPercentage: number;
  residualModifier: number;
  allowBloodlineDamageIncrease: boolean;
  allowBloodlineDamageDecrease: boolean;
  aggroMode: string;
  rank: string;
  itemIds: string[];
  reward_items: RewardItem[];
  reward_pets: string[];
  rewardMode: string;
  weightedCache: {
    displayName: string;
    rolls: { count: number; probability: number }[];
  };
};

/** An entry of a reward: the items, their chance in percent and how many of each. */
type RewardItem = { ids?: string[]; number?: number; quantity?: number };

export type EffectRow = {
  key: string;
  type: string;
  /** What it does and to whom: "You deal more damage", or the tag's default explanation. */
  description: string;
  /**
   * Power at the item's level, for flat heals in points of the pool; undefined where it
   * says nothing.
   */
  power: number | undefined;
  unit: "%" | "power";
  rounds: number | undefined;
  /** What damage grows with, or what another effect is limited to: "Strength", "Fire". */
  scalesWith: string[];
  /** The stat it touches, without a direction: "Damage", "Opponent's pool cost". */
  stat: string;
  /** Its amount and duration in plain words: "27 Fire", "+60%, 2 rounds". */
  value: string;
  /** The same with every name it applies to, where `value` only counts them. */
  fullValue: string;
  /** The names a longer list in `value` stands for, as a sentence; "" for a short one. */
  counted: string;
  /** What value and description leave out, one sentence each: "Bloodlines do not raise it". */
  facts: string[];
  /** What it applies to, without amount and duration. */
  reach: string;
  /** Whether it helps (1) or harms (-1) the item's owner; 0 where that is not certain. */
  benefit: 1 | 0 | -1;
};

/** A carried item with what a comparison reads. */
export type ComparableUserItem = Omit<
  Parameters<typeof userItemDisplay>[0],
  "imbuements"
> & {
  item: Omit<ComparedItem, "effects" | "level" | keyof ItemCosts> &
    ItemCosts & { effects?: unknown; canBeImbued: boolean };
  imbuements: {
    craftingFinishedAt: Date | null;
    item: { effects: ZodAllTags[] };
  }[];
};

/** An item's costs before its level, and what each level takes off them. */
type ItemCosts = Pick<
  Item,
  | "chakraCost"
  | "staminaCost"
  | "healthCost"
  | "chakraCostReducePerLvl"
  | "staminaCostReducePerLvl"
  | "healthCostReducePerLvl"
>;

/** How an item is used, which decides whose stats its effects touch. */
type ItemUse = {
  itemType?: string;
  target?: string | null;
  /** Bars an item from being used in battle; worn gear and crystals act regardless. */
  preventBattleUsage?: boolean;
  /** The kind of item a crystal can be set in. */
  crystalTargetTypes?: string | null;
};

/** Whom an effect stays with, from the item owner's point of view. */
type Bearer = "you" | "opponent" | "target";

export type ComparedItem = ItemUse & {
  effects: ZodAllTags[];
  level: number;
  actionCostPerc: number;
  range: number;
  cooldown: number;
  chakraCost: number;
  staminaCost: number;
  healthCost?: number;
  battleUsageType?: BattleUsageType | null;
};

/** One stat of two items: this item's value and the worn item's, null where it has none. */
export type ComparedStat = {
  key: string;
  label: string;
  value: string | null;
  worn: string | null;
  change: "same" | "changed" | "gained" | "lost";
  /** Whether the change helps or harms the player, only where that is certain. */
  tone?: "better" | "worse";
};

/**
 * The item card's Details: how the item is used in battle, what it asks for and what can
 * be done with it. Costs of zero and limits that do not apply are left out; items that
 * never enter a battle have no battle rows, and those barred from it say so. `names` resolves
 * what is stored as an id; the costs are those at `level`.
 */
export const itemDetailRows = (
  item: DetailedItem,
  names: RequirementNames = {},
  level = 1,
): { label: string; value: string }[] => {
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: string | number) =>
    rows.push({ label, value: String(value) });
  const isBarred = isBarredFromBattle(item);
  const isGood = isGoodsItem(item);
  const isBattleType = !NON_BATTLE_TYPES.includes(item.itemType) && !isGood;
  if (item.itemType === "MEAL" && item.mealDurationSeconds)
    add("Lasts", formatExactLength(item.mealDurationSeconds));
  // Worn gear works by itself: it is never aimed, paid for or waited on.
  if (isBattleType && !isBarred && !isWornGear(item)) {
    add("Target", formatAttackTarget(item.target));
    add("Method", formatAttackMethod(item.method));
    if (item.range > 0) add("Range", item.range);
    if (item.cooldown > 0) add("Cooldown", roundsText(item.cooldown));
    const costs = costsAtLevel(item, level);
    // A cost that the level has brought down to nothing reads "None".
    if (item.chakraCost > 0) add("Chakra cost", costText(costs.chakraCost));
    if (item.staminaCost > 0) add("Stamina cost", costText(costs.staminaCost));
    if (item.healthCost > 0) add("Health cost", costText(costs.healthCost));
    if (item.actionCostPerc > 0) add("Action cost", `${item.actionCostPerc}%`);
    for (const [label, perLevel] of [
      ["Chakra", item.chakraCostReducePerLvl],
      ["Stamina", item.staminaCostReducePerLvl],
      ["Health", item.healthCostReducePerLvl],
    ] as const)
      if (perLevel > 0) add(`${label} cost per level`, signed(-roundStat(perLevel)));
  }
  if (isBattleType && !isBarred)
    add("Battle type", formatBattleUsageType(item.battleUsageType));
  if (isBattleType && isBarred) add("Battle type", "Not usable in battle");
  if (item.slot !== "NONE" && (isBattleType || item.itemType === "COSMETIC"))
    add("Slot", itemPlaceName(item));
  if (isBattleType && !isBarred && item.xpToLevel > 0)
    add("XP per level", item.xpToLevel.toLocaleString());
  // Goods ask for a level only when equipping, as in `goodDetailRows`.
  const needsLevel = !isGood || fittingSlots(item).length > 0;
  if (item.requiredLevel > 1 && needsLevel) add("Req. level", item.requiredLevel);
  rows.push(...requirementRows(item, names));
  if (item.canBeImbued && item.maxImbueNumber > 0)
    add("Max imbues", item.maxImbueNumber);
  if (item.itemType === "CRYSTAL" && item.crystalTargetTypes)
    add("Can imbue", formatEnumLabel(item.crystalTargetTypes));
  if (item.stackSize > 1) add("Stack size", item.stackSize);
  if (item.destroyOnUse) add("Used up on use", "Yes");
  add("Tradeable", item.canBeTraded ? "Yes" : "No");
  const sources = [
    // Meals are cooked, though they are stored as crafted.
    item.canBeCrafted && (item.itemType === "MEAL" ? "cooking" : "crafting"),
    item.canBeHunted && "hunting",
    item.canBeGathered && "gathering",
  ].filter((source): source is string => !!source);
  if (sources.length > 0)
    add("Comes from", capitalizeFirstLetter(formatConjunctionList(sources)));
  if (item.isEventItem) add("Event item", "Yes");
  return [...rows, ...shopRows(item)];
};

/** Gear and goods list the same requirements and evolution paths after their level. */
const requirementRows = (item: DetailedItem | GoodItem, names: RequirementNames) => {
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: string) => rows.push({ label, value });
  if (item.bloodlineId) add("Req. bloodline", names.bloodline ?? item.bloodlineId);
  if (item.requiredSkillId) add("Req. skill", names.skill ?? item.requiredSkillId);
  for (const { id, label, evolveOnly } of EVOLUTION_STAT_FIELDS) {
    // General stats are asked for only when another item evolves into this one.
    if (evolveOnly && !item.parentItemId) continue;
    const needed = item[id];
    if (needed)
      add(`${evolveOnly ? "To evolve:" : "Req."} ${label}`, needed.toLocaleString());
  }
  if (item.parentItemId) add("Evolved form", "Yes");
  if (names.evolutions?.length)
    add("Evolves into", formatConjunctionList(names.evolutions));
  return rows;
};

/**
 * What an item costs in the shop, in each currency it takes; nothing for what the shop does
 * not sell, which are farm goods, evolved forms and expired offers.
 */
const shopRows = (item: ShopItem): { label: string; value: string }[] => {
  const isSold =
    item.inShop &&
    !item.isFarmSeed &&
    !item.farmSellValue &&
    !item.parentItemId &&
    isItemAvailableInStore(item.expireFromStoreAt);
  if (!isSold) return [];
  const prices = [
    [item.cost, "ryo"],
    [item.repsCost, "reputation points"],
    [item.seichiSilverCost, "seichi silver"],
  ] as const;
  const rows = prices.flatMap(([amount, unit]) =>
    amount
      ? [{ label: "Shop price", value: `${amount.toLocaleString()} ${unit}` }]
      : [],
  );
  if (item.purchaseLimitPeriod !== "NONE" && item.purchaseLimit != null)
    rows.push({
      label: "Purchase limit",
      value:
        `${item.purchaseLimit} ${item.purchaseLimitPeriod?.toLowerCase() ?? ""}`.trim(),
    });
  return rows;
};

/**
 * The upgrades of a fortified copy, by the effect they raise, with its value where
 * the item has several of that kind. Failed attempts count towards the next one, and an upgrade whose
 * effect the item no longer has does nothing.
 */
export const fortificationRows = ({
  item,
  fortification,
  level: itemLevel,
}: {
  item: { effects?: unknown };
  fortification?: Fortification;
  level: number;
}) => {
  const effects = (item.effects ?? []) as ZodAllTags[];
  const rows = effectRows(fortifiedEffects(effects, fortification), itemLevel);
  return Object.entries(fortification ?? {}).map(([id, { type, level, failures }]) => {
    const raised =
      rows[effects.findIndex((tag) => tag.fortifyId === id && tag.type === type)];
    const isOnlyOne = effects.filter((tag) => tag.type === type).length === 1;
    const notes = [
      failures > 0 && (failures === 1 ? "1 failed try" : `${failures} failed tries`),
      !raised && "not in use",
    ].filter(Boolean);
    const label = `Fortified ${effectLabel(type).toLowerCase()}`;
    return {
      label: isOnlyOne || !raised ? label : `${label} (${raised.value})`,
      value: [`+${level}`, ...notes].join(", "),
    };
  });
};

/** Item types that never enter a battle. */
const NON_BATTLE_TYPES: ItemType[] = [...NonBattleItemTypes, "MEAL"];

/** Names of what an item requires, where its row holds only the id. */
type RequirementNames = {
  bloodline?: string;
  skill?: string;
  /** What the item can evolve into. */
  evolutions?: string[];
};

/** What decides whether and for how much the shop sells an item. */
type ShopItem = Pick<Item, "parentItemId"> &
  Partial<
    Pick<
      Item,
      | "inShop"
      | "cost"
      | "repsCost"
      | "seichiSilverCost"
      | "purchaseLimit"
      | "purchaseLimitPeriod"
      | "isFarmSeed"
      | "farmSellValue"
      | "expireFromStoreAt"
    >
  >;

export type DetailedItem = Pick<
  Item,
  | "itemType"
  | "slot"
  | "target"
  | "method"
  | "range"
  | "cooldown"
  | "chakraCost"
  | "staminaCost"
  | "healthCost"
  | "actionCostPerc"
  | "chakraCostReducePerLvl"
  | "staminaCostReducePerLvl"
  | "healthCostReducePerLvl"
  | "battleUsageType"
  | "xpToLevel"
  | "requiredLevel"
  | "bloodlineId"
  | "requiredSkillId"
  | "parentItemId"
  | (typeof EVOLUTION_STAT_FIELDS)[number]["id"]
  | "canBeImbued"
  | "maxImbueNumber"
  | "crystalTargetTypes"
  | "stackSize"
  | "destroyOnUse"
  | "maxEquips"
  | "canBeTraded"
  | "canBeCrafted"
  | "canBeHunted"
  | "canBeGathered"
  | "isEventItem"
  | "effects"
  | "isFarmFertilizer"
> &
  Partial<Pick<Item, "preventBattleUsage" | "mealDurationSeconds">> &
  ShopItem;

/**
 * Whether an item is a good rather than gear or something used in battle: materials,
 * ingredients, crops, meals, furniture, crystals, cosmetics, and other things without an
 * effect. Cards and card packs have details of their own.
 */
export const isGoodsItem = (
  item: Pick<Item, "itemType" | "effects" | "isFarmFertilizer">,
) =>
  GOOD_TYPES.includes(item.itemType) ||
  item.isFarmFertilizer ||
  (item.itemType === "OTHER" && item.effects.length === 0);

/** What a good is for, in one sentence; nothing where only its description can tell. */
export const goodUse = (item: GoodItem, yieldName?: string) => {
  if (item.isFarmSeed)
    return yieldName
      ? `Plant it on your farm to grow ${yieldName}.`
      : "Plant it on your farm.";
  if (item.isFarmFertilizer) return "Speeds up a crop growing on your farm.";
  if (item.itemType === "MATERIAL")
    return item.farmSellValue > 0
      ? "A crop to sell for farm coins."
      : "A material for crafting.";
  if (item.itemType === "COOKING")
    return item.farmSellValue > 0
      ? "A crop to cook with or sell for farm coins."
      : "An ingredient for cooking.";
  if (item.itemType === "MEAL")
    return "Eating the same meal again adds to its time; another meal replaces it.";
  if (item.itemType === "CRYSTAL")
    return "Imbue a piece of gear with it to add its effects.";
  if (item.itemType !== "FURNITURE") return undefined;
  if (item.furnitureData?.action) return "Furniture to use in your home.";
  return item.furnitureData?.isFloor
    ? "A floor decoration for your home."
    : "A decoration for your home.";
};

/**
 * The Details of a good: what it gives, where it comes from and what can be done with it.
 * What only matters in battle is left out, as is anything that does not apply. `names`
 * resolves what is stored as an id.
 */
export const goodDetailRows = (
  item: GoodItem,
  names: GoodNames = {},
): { label: string; value: string }[] => {
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: string | number) =>
    rows.push({ label, value: String(value) });
  const addAmount = (label: string, amount: number, unit: string) => {
    if (amount > 0) add(label, `${amount.toLocaleString()} ${unit}`);
  };
  if (item.itemType === "MEAL")
    add("Lasts", formatExactLength(item.mealDurationSeconds));
  if (item.itemType === "FURNITURE" && item.furnitureData?.action)
    add("Home action", formatEnumLabel(item.furnitureData.action));
  if (item.itemType === "CRYSTAL" && item.crystalTargetTypes)
    add("Can imbue", formatEnumLabel(item.crystalTargetTypes));
  if (item.isFarmSeed) {
    add("Grows in", formatHoursMinutes(item.farmGrowTimeSeconds));
    add("Farming level", item.farmMinLevel);
    addAmount("Planting", getFarmPlantExperience(item), "XP");
    addAmount("Farm shop", item.farmSellValue, "coins");
  } else if (item.isFarmFertilizer) {
    add("Grow time", `\u2212${formatExactLength(item.farmTimeReductionSeconds)}`);
    addAmount("Applying", getFertilizerExperience(item), "XP");
  } else if (item.farmSellValue > 0) {
    addAmount("Farm price", item.farmSellValue, "coins");
    addAmount("Harvesting", getFarmHarvestExperience(item), "XP");
  }
  if (item.farmExtractSeedCount > 0)
    add(
      "Extracts to",
      `${item.farmExtractSeedCount} ${names.extractedSeed ?? "seeds"}`,
    );
  // A level is asked for only when equipping, so goods that fit no slot need none.
  if (item.requiredLevel > 1 && fittingSlots(item).length > 0)
    add("Level to equip", item.requiredLevel);
  rows.push(...requirementRows(item, names));
  const sources = [
    item.canBeGathered && "gathering",
    item.canBeHunted && "hunting",
    // Meals are cooked, though they are stored as crafted.
    item.canBeCrafted && (item.itemType === "MEAL" ? "cooking" : "crafting"),
  ].filter((source): source is string => !!source);
  if (sources.length > 0)
    add("Comes from", capitalizeFirstLetter(formatConjunctionList(sources)));
  if (item.canStack && item.stackSize > 1)
    add("Stack size", item.stackSize.toLocaleString());
  if (item.canBeTraded) add("Tradeable", "Yes");
  if (item.isEventItem) add("Event item", "Yes");
  return [...rows, ...shopRows(item)];
};

/**
 * What eating a meal does. A meal works for its own time instead of battle rounds and does
 * not grow with a level, so neither is shown; effects without any power say nothing.
 */
export const mealEffectRows = (effects: ZodAllTags[]): EffectRow[] =>
  effectRows(effects, 0, { itemType: "MEAL" }).flatMap((row, index) => {
    const tag = effects[index] as ZodAllTags & Partial<TagFields>;
    if (row.power === 0) return [];
    const isPotency = /^(increase|decrease)potency$/.test(row.type);
    const plain = {
      ...row,
      rounds: undefined,
      scalesWith: [],
      counted: "",
      facts: [],
      value: valueText(tag, row.power, row.unit, undefined, [], !isPotency),
    };
    if (row.type === "increaseregeneration")
      return {
        ...plain,
        stat: "Regeneration",
        value: `+${plain.value}`,
        description: "Out of battle",
      };
    if (isPotency) return { ...plain, description: potencyReach(tag) };
    if (/^(increase|decrease)stat$/.test(row.type))
      return {
        ...plain,
        stat: formatConjunctionList(getStatTypeLabels(tag as ZodAllTags)) || row.stat,
        description: "In battle",
      };
    return isAdjustment(row.type) ? { ...plain, description: "In battle" } : plain;
  });

/** "For damage and afterburn effects of your Fire jutsu": what a meal strengthens. */
const potencyReach = (tag: Partial<TagFields>) => {
  const scope = potencyScope(tag, "your");
  return scope && `For ${scope}`;
};

/** "damage and afterburn effects of your Fire jutsu"; "" where potency covers nothing. */
const potencyScope = (tag: Partial<TagFields>, owner: string) => {
  const selected = getPotencyTagSelection(tag.affectedTag ?? "none");
  const elements = tag.affectedElements ?? [];
  if (selected.includes("none") && elements.length === 0) return "";
  const effects =
    selected.includes("all") || selected.includes("none")
      ? "all"
      : formatConjunctionList(selected.map((type) => effectLabel(type).toLowerCase()));
  const names = elements.map(scopeName);
  const scope = names.length > 0 ? `${names.join(" or ")} jutsu` : "jutsu";
  return `${effects} effects of ${owner} ${scope}`;
};

/** A card's stats, apart from its kind and rarity, which its head shows. */
export const cardDetailRows = (card: CardData, canBeTraded: boolean) => {
  const rows = [{ label: "Faction", value: capitalizeFirstLetter(card.faction) }];
  const add = (label: string, value: string | number) =>
    rows.push({ label, value: String(value) });
  if (card.sets.length > 0)
    add(card.sets.length === 1 ? "Set" : "Sets", card.sets.join(", "));
  if (card.row) add("Row", card.row === "ANY" ? "Any row" : ROW_LABELS[card.row]);
  if (card.kind === "UNIT") add("Power", card.power);
  if (card.kind === "LEADER") add("Provision bonus", `+${card.leaderBonus}`);
  else add("Provision", card.provision);
  if (canBeTraded) add("Tradeable", "Yes");
  return rows;
};

/** Item types that are never used in battle themselves. */
const GOOD_TYPES: ItemType[] = [
  "MATERIAL",
  "COOKING",
  "MEAL",
  "CRYSTAL",
  "FURNITURE",
  "COSMETIC",
];

/** Names of what a good refers to, where its row holds only the id. */
type GoodNames = RequirementNames & { extractedSeed?: string };

export type GoodItem = Pick<
  Item,
  | "itemType"
  | "slot"
  | "maxEquips"
  | "furnitureData"
  | "crystalTargetTypes"
  | "mealDurationSeconds"
  | "isFarmSeed"
  | "isFarmFertilizer"
  | "farmGrowTimeSeconds"
  | "farmMinLevel"
  | "farmPlantExperience"
  | "farmHarvestExperience"
  | "farmSellValue"
  | "farmExtractSeedCount"
  | "farmTimeReductionSeconds"
  | "farmFertilizerExperience"
  | "requiredLevel"
  | "bloodlineId"
  | "requiredSkillId"
  | "parentItemId"
  | (typeof EVOLUTION_STAT_FIELDS)[number]["id"]
  | "canBeGathered"
  | "canBeHunted"
  | "canBeCrafted"
  | "canBeTraded"
  | "canStack"
  | "stackSize"
  | "isEventItem"
  | "inShop"
  | "cost"
  | "repsCost"
  | "seichiSilverCost"
  | "purchaseLimit"
  | "purchaseLimitPeriod"
>;
