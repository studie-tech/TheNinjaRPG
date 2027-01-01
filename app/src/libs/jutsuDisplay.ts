import {
  COPY_MAX_TAGS,
  ELEMENTAL_SEAL_AP_COST,
  GeneralTypes,
  MIRROR_MAX_TAGS,
  PoolTypes,
  TEMPORAL_AP_DELTA,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import {
  ABSORB_CAP_RATIO,
  AFTERBURN_CAP_RATIO,
  DAMAGE_LEECH_CAP_RATIO,
  damageDerivedTagTypes,
  damageModifierTypes,
  REFLECT_CAP_RATIO,
} from "@/libs/combat/constants";
import {
  type ComparedStat,
  costsAtLevel,
  type EffectRow,
  effectLabel,
  effectRows,
  potencyScope,
  roundsText,
  scalesWithText,
} from "@/libs/itemStats";
import { getJutsuElements } from "@/libs/jutsu";
import { formatConjunctionList, humanizeIdentifier, upperFirst } from "@/utils/string";
import { PreventTagTypes, type ZodAllTags } from "@/validators/combat";

/** What an effect can do for the player. */
type JutsuEffectGroup = "Damage" | "Guard" | "Boost" | "Weaken" | "Control" | "Summon";

/** What stands for an effect in the window: its group, or what it does instead. */
export type JutsuEffectMark = JutsuEffectGroup | "Move" | "Ryo" | "Drawback";

/**
 * Every effect of a jutsu as a sentence with its strength at one level or at two, as battles
 * apply it, in the jutsu's own order. Without a second level every `to` is null.
 */
export const compareJutsuEffects = (
  jutsu: EffectSource,
  from: number,
  to: number | null,
): JutsuEffectRow[] => {
  let isMainExplained = false;
  return jutsu.effects.flatMap((effect, index): JutsuEffectRow[] => {
    const mark = markOf(effect, jutsu);
    if (!mark) return [];
    // Numbers are written like the ryo and XP beside them.
    const use = { itemType: "JUTSU", locale: "en-US" };
    const sentence = sentenceOf(effect, jutsu);
    // A strength that stands in no sentence does nothing, at a higher level as well.
    const { share } = hitSharesOf(effect, jutsu);
    const hasStrength = sentence.includes(STRENGTH_PLACE);
    const shown = hasStrength
      ? multiplied(effect, share)
      : ({ ...effect, powerPerLevel: 0 } as ZodAllTags);
    const rowAt = (level: number) => {
      const [row] = effectRows([shown], level, use);
      const [stored] = effectRows([effect], level, use);
      // Battles cap the power before they multiply it.
      return row && hasStrength && share !== 1 && stored?.power !== undefined
        ? { ...row, power: stored.power * share }
        : row;
    };
    const now = rowAt(from);
    const next = to === null ? undefined : rowAt(to);
    if (!now) return [];
    const growth = (next?.power ?? 0) - (now.power ?? 0);
    const idle = sentence && idleNote(effect, jutsu);
    const works = !!sentence && !idle;
    const strength = strengthText(now, share);
    const notes = works ? notesOf(effect, jutsu, now) : idle ? [idle] : [];
    const facts = works ? [...now.facts, ...battleFacts(effect, jutsu, now)] : [];
    if (works && share !== 1) {
      const [stored] = effectRows([effect], from, use);
      facts.unshift(
        `${stored ? strengthText(stored, 1) : ""} power \u00d7 ${percentText(share)}`,
      );
    }
    // The words are explained once, where they come first.
    if (
      works &&
      !isMainExplained &&
      NAMES_MAIN_GENERALS.test([sentence, ...notes].join())
    ) {
      isMainExplained = true;
      facts.push(MAIN_GENERALS_FACT);
    }
    return [
      {
        ...compared({
          from: strength,
          // What does nothing is no better at a higher level.
          to: next && works ? strengthText(next, share) : null,
          growth,
          isLessBetter: mark === "Drawback",
        }),
        key: `${effect.type}-${index}`,
        mark,
        sentence: sentence || "Does nothing in battle",
        notes,
        facts,
        flags: works ? flagsOf(effect, jutsu) : [],
        ally: works ? allyOf(effect) : undefined,
        type: effect.type,
      },
    ];
  });
};

/** What a jutsu takes from each pool at one level or at two; pools it spares are left out. */
export const compareJutsuCosts = (
  jutsu: Parameters<typeof costsAtLevel>[0],
  from: number,
  to: number | null,
): JutsuCostRow[] => {
  const now = costsAtLevel(jutsu, from);
  const later = to === null ? null : costsAtLevel(jutsu, to);
  return COSTS.flatMap(({ key, label }) => {
    const cost = now[key];
    if (cost <= 0) return [];
    const next = later?.[key];
    return [
      {
        ...compared({
          from: poolCostText(cost),
          to: next === undefined ? null : poolCostText(next),
          growth: (next ?? cost) - cost,
          isLessBetter: true,
        }),
        key,
        label,
      },
    ];
  });
};

/** A sentence with the strength in its place, for texts without markup. */
export const fillJutsuSentence = ({
  sentence,
  from,
}: Pick<JutsuEffectRow, "sentence" | "from">) => sentence.replace(STRENGTH_PLACE, from);

/** Where a sentence names the effect's strength. */
export const STRENGTH_PLACE = "{n}";

const compared = ({
  growth,
  isLessBetter,
  ...row
}: Pick<JutsuLevelChange, "from" | "to"> & {
  /** How much higher the number is at the second level. */
  growth: number;
  /** A lower number serves the player. */
  isLessBetter: boolean;
}): JutsuLevelChange => {
  const changed = row.to !== null && row.to !== row.from;
  const way = !changed || growth === 0 ? undefined : growth > 0 ? "up" : "down";
  const tone = way && ((way === "down") === isLessBetter ? "better" : "worse");
  return { ...row, changed, way, tone };
};

const poolCostText = (cost: number) =>
  cost > 0 ? cost.toLocaleString("en-US") : "None";

/** What stands for an effect in the window; undefined for one that does nothing in battle. */
const markOf = (
  effect: ZodAllTags,
  jutsu: EffectSource,
): JutsuEffectMark | undefined => {
  const display = displayOf(effect);
  if (!display || display.isOutsideBattle) return undefined;
  if (isDrawback(effect, jutsu)) return "Drawback";
  return display.group ?? (effect.type.startsWith("rob") ? "Ryo" : "Move");
};

/** "28.4", "20.4%", or "" for an effect without a strength; multiplied to one decimal. */
const strengthText = ({ power, unit }: EffectRow, share: number) =>
  power === undefined
    ? ""
    : `${power.toLocaleString("en-US", share === 1 ? {} : { maximumFractionDigits: 1 })}${unit === "%" ? "%" : ""}`;

/**
 * An effect as a sentence that leaves a place for its strength; "" for one that is stored
 * without anything it could act on.
 */
const sentenceOf = (effect: ZodAllTags, jutsu: EffectSource) => {
  const display = displayOf(effect);
  if (!display || display.isOutsideBattle) return "";
  const { says } = display;
  const text = typeof says === "function" ? says(effect as StoredFields) : says;
  if (typeof text === "string") return text;
  const receiver = receiverOf(effect, jutsu);
  const pace = isEvenEachRound(effect, jutsu) ? " each round" : "";
  if (receiver === "you") return text.you + pace;
  if (!isOnGround(effect, jutsu)) return text.target + pace;
  const target = UNROLLED_GROUND_TYPES.includes(effect.type)
    ? text.target
        .replace(`${STRENGTH_PLACE} chance to stun`, "Stuns")
        .replace(`${STRENGTH_PLACE} chance to seal`, "Seals")
        .replace(`${STRENGTH_PLACE} chance that `, "")
    : text.target;
  return upperFirst(target.replace(/the target/gi, GROUND_RECEIVERS[receiver])) + pace;
};

/** What stands under the sentence of an effect that works. */
const notesOf = (effect: ZodAllTags, jutsu: EffectSource, row: EffectRow) =>
  [
    ...(effect.type === "stun" ? [stunNote(effect, jutsu)] : row.amounts),
    ...barrierNotes(effect),
    timingNote(effect, jutsu),
    groundDamageNote(effect, jutsu),
    laterHitsNote(effect, jutsu),
    ...reachNotes(effect, jutsu, row),
  ].filter(Boolean);

/** Who loses how many action points to a stun. */
const stunNote = (effect: ZodAllTags, jutsu: EffectSource) => {
  const { apReduction } = effect as StoredFields;
  const receiver = receiverOf(effect, jutsu);
  if (receiver === "you") return `You lose ${apReduction} AP`;
  const loser = isOnGround(effect, jutsu) ? GROUND_RECEIVERS[receiver] : "the target";
  return `${upperFirst(loser)} loses ${apReduction} AP`;
};

/** The fighter an effect calls to the player's side, with what is told of it. */
const allyOf = (effect: ZodAllTags): JutsuAlly | undefined => {
  if (effect.type !== "summon" && effect.type !== "clone") return undefined;
  const { rounds } = effect as StoredFields;
  return {
    isCopy: effect.type === "clone",
    ...(effect.type === "summon" && {
      health: (effect as StoredFields).aiHp?.toLocaleString("en-US"),
    }),
    // It comes at once, and the stored rounds count from the next one.
    stays: rounds === undefined ? "Whole battle" : roundsText(rounds + 1),
  };
};

/** Why battles drop an effect as it is stored; "" for one that works. */
const idleNote = (effect: ZodAllTags, jutsu: EffectSource) => {
  const { type } = effect;
  const { rounds, apReduction, robPercentage } = effect as StoredFields;
  const acts = actsOf(effect);
  const needsRounds =
    acts === "ticks" || acts === "next" || (acts === "now" && type !== "consume");
  if (rounds === 0 && needsRounds) return NO_DURATION;
  if (rounds === undefined && UNTIMED_IDLE_TYPES.includes(type)) return NO_DURATION;
  if (isOnGround(effect, jutsu) && FIGHTER_ONLY_TYPES.includes(type))
    return "Does nothing on the ground";
  const lacksAmount =
    (type === "stun" && !apReduction) || (type === "rob" && !robPercentage);
  return lacksAmount || reachesNobody(effect, jutsu) ? "Does nothing in battle" : "";
};

/**
 * When an effect acts. Battles start most effects on a fighter with the round after the cast
 * and then run all their rounds; an instant one, or one on the ground, acts in the round of
 * the cast as well. Without rounds an effect stays until the battle ends.
 */
const timingNote = (effect: ZodAllTags, jutsu: EffectSource) => {
  const { type } = effect;
  const { rounds } = effect as StoredFields;
  const acts = actsOf(effect);
  if (acts === "once") return "";
  if (rounds === 0) return type === "consume" ? "Only for this jutsu's own hits" : "";
  const isGround = isOnGround(effect, jutsu);
  const place =
    isGround && !CREATURE_TYPES.includes(type) ? ", on the tiles it hits" : "";
  const isAtOnce = actsWithCast(effect, jutsu);
  // Where the sentence says that it comes each round, this only says for how long.
  if (acts === "now" || acts === "next" || isEvenEachRound(effect, jutsu)) {
    if (rounds === undefined) return `For the whole battle${place}`;
    const span = rounds === 1 ? "next" : `next ${rounds}`;
    if (isAtOnce) return `Current round and the ${span}${place}`;
    return rounds === 1
      ? `Only next round${place}`
      : `Starts next round, lasts ${rounds} rounds${place}`;
  }
  const owner = receiverOf(effect, jutsu) === "you" ? "your" : "the target's";
  if (acts === "tries" && rounds === undefined && !isGround)
    return `Tries at once and with each of ${owner} actions, until it works`;
  const later =
    rounds === 1
      ? "in the next round"
      : rounds !== undefined
        ? `in each of the next ${rounds} rounds`
        : isGround || acts === "pulses"
          ? "each round for the whole battle"
          : `with each of ${owner} actions for the whole battle`;
  if (acts === "tries") return `Tries at once and ${later}${place}, until it works`;
  if (isAtOnce) return `At once and ${later}${place}`;
  return rounds !== undefined && rounds > 1
    ? `Each round for ${rounds} rounds, starting next round${place}`
    : `${upperFirst(later)}${place}`;
};

/** Whether an effect acts in the round of the cast already. */
const actsWithCast = (effect: ZodAllTags, jutsu: EffectSource) => {
  const acts = actsOf(effect);
  const { rounds } = effect as StoredFields;
  return (
    rounds === 0 ||
    acts === "once" ||
    acts === "now" ||
    acts === "pulses" ||
    acts === "tries" ||
    isInstant(effect, jutsu) ||
    (isOnGround(effect, jutsu) && acts !== "ticks" && effect.type !== "stun") ||
    // Without rounds nothing marks the cast, so nothing waits for the next round.
    (rounds === undefined && acts !== "ticks")
  );
};

/** The settings of an effect that players compare jutsu by. */
const flagsOf = (effect: ZodAllTags, jutsu: EffectSource): JutsuEffectFlag[] => {
  const flags = [{ label: "Instant", isOn: actsWithCast(effect, jutsu) }];
  const display = displayOf(effect);
  if (display?.group !== "Damage" || display.acts !== "strikes") return flags;
  // Bloodlines change damage before piercing hits are added. Battles take unset as allowed.
  const isOpen = effect.type !== "pierce";
  const { allowBloodlineDamageIncrease, allowBloodlineDamageDecrease } =
    effect as StoredFields;
  return [
    ...flags,
    {
      label: "Bloodline boosted",
      isOn: isOpen && allowBloodlineDamageIncrease !== false,
    },
    {
      label: "Bloodline resistance",
      isOn: isOpen && allowBloodlineDamageDecrease !== false,
    },
  ];
};

/** What a barrier withstands and holds back. Its caster's own hits go through it. */
const barrierNotes = (effect: ZodAllTags) => {
  if (effect.type !== "barrier") return [];
  const health = Math.min(effect.curHealth, effect.maxHealth);
  return [
    `${health.toLocaleString("en-US")} health`,
    `Absorbs ${effect.absorbPercentage}% of the damage others send through it`,
  ];
};

/** Whom damage on the ground hits, unless it is only opponents, as one would expect. */
const groundDamageNote = (effect: ZodAllTags, jutsu: EffectSource) => {
  const display = displayOf(effect);
  const receiver = receiverOf(effect, jutsu);
  return display?.group === "Damage" &&
    display.acts === "strikes" &&
    isOnGround(effect, jutsu) &&
    (receiver === "ally" || receiver === "anyone")
    ? `Hits ${GROUND_RECEIVERS[receiver]}`
    : "";
};

/**
 * What battles multiply the strength of damage with: `share` for its first hit and, where the
 * hits after that one differ, `later` for those. The modifier for later rounds counts for
 * every hit that does not land with the cast, but never on the ground.
 */
const hitSharesOf = (
  effect: ZodAllTags,
  jutsu: EffectSource,
): { share: number; later?: number } => {
  if (displayOf(effect)?.group !== "Damage") return { share: 1 };
  const { rounds, dmgModifier, residualModifier } = effect as StoredFields;
  const isGround = isOnGround(effect, jutsu);
  // Battles take 0 as not set.
  const first = dmgModifier || 1;
  const later = first * ((!isGround && residualModifier) || 1);
  const lands = rounds === 0 || isGround || (rounds && isInstant(effect, jutsu));
  if (!lands) return { share: later };
  return rounds !== 0 && first !== later ? { share: first, later } : { share: first };
};

/** Damage is in proportion to its power, so the multiplier can go into the number. */
const multiplied = (effect: ZodAllTags, share: number) => {
  const { power, powerPerLevel = 0 } = effect as StoredFields;
  if (share === 1 || power === undefined) return effect;
  return {
    ...effect,
    power: power * share,
    powerPerLevel: powerPerLevel * share,
  } as ZodAllTags;
};

/** How hard the hits after the first one are, where that is not as hard as the first. */
const laterHitsNote = (effect: ZodAllTags, jutsu: EffectSource) => {
  const { share, later } = hitSharesOf(effect, jutsu);
  return later === undefined
    ? ""
    : `Later hits at ${percentText(later / share)} of that`;
};

/** Whether damage comes in several rounds, as hard in each. */
const isEvenEachRound = (effect: ZodAllTags, jutsu: EffectSource) => {
  const display = displayOf(effect);
  const { rounds = 0 } = effect as StoredFields;
  return (
    display?.group === "Damage" &&
    display.acts === "strikes" &&
    (rounds > 1 || (rounds === 1 && actsWithCast(effect, jutsu))) &&
    hitSharesOf(effect, jutsu).later === undefined
  );
};

const percentText = (share: number) => `${Math.round(share * 10000) / 100}%`;

/** The elements of damage and what an effect grows with or is limited to. */
const reachNotes = (effect: ZodAllTags, jutsu: EffectSource, row: EffectRow) => {
  const { type } = effect;
  const isDamage = displayOf(effect)?.group === "Damage";
  const elements = isDamage && !isOfOneElement(jutsu) ? elementsOf(effect) : [];
  // Naming all generals is no limit worth a note; wounds never read theirs.
  const isUnlimited =
    row.scalesWith.length === 0 ||
    type === "wound" ||
    (!isDamage && namesEveryGeneral(row));
  if (isUnlimited) return [elements.join(", ")];
  if (damageModifierTypes.includes(type)) {
    const kinds = row.scalesWith.map((name) =>
      name === "None" ? "non-elemental" : name,
    );
    return [`Only ${formatConjunctionList(kinds)} damage`];
  }
  if (damageDerivedTagTypes.includes(type)) {
    // One general in common with the hit is enough, and piercing hits need none.
    const generals = row.scalesWith
      .map((name) => (name === "Highest" ? "one of your main generals" : name))
      .join(" or ");
    return [
      PIERCED_TYPES.includes(type)
        ? `Only from hits that use ${generals}`
        : `Only from piercing hits or hits that use ${generals}`,
    ];
  }
  const scalesWith = row.scalesWith.map((name) =>
    name === "Highest" ? `your ${MAIN_GENERALS}` : name,
  );
  return [elements.join(", "), upperFirst(scalesWithText({ type, scalesWith }))];
};

const elementsOf = (effect: ZodAllTags) =>
  "elements" in effect
    ? (effect.elements ?? []).filter((element) => element !== "None")
    : [];

/** Whether all damage of a jutsu has the one element that its kind already names. */
const isOfOneElement = (jutsu: EffectSource) =>
  getJutsuElements({ elementClassification: null, ...jutsu }).length === 1 &&
  jutsu.effects.every(
    (effect) =>
      displayOf(effect)?.group !== "Damage" || elementsOf(effect).length === 1,
  );

/** Limits of an effect in battle that its sentence leaves out, one sentence each. */
const battleFacts = (effect: ZodAllTags, jutsu: EffectSource, row: EffectRow) => {
  const { type } = effect;
  const { poolsAffected = ["Health"] } = effect as StoredFields;
  const cap = SHARE_CAPS[type];
  return [
    isOnGround(effect, jutsu) &&
      receiverOf(effect, jutsu) === "ally" &&
      !CREATURE_TYPES.includes(type) &&
      "You count as an ally",
    DIRECT_HIT_TYPES.includes(type) &&
      "Damage over time does not count, unless it comes from the ground",
    // It acts with its cast only, and lasting damage first comes back after that.
    type === "vamp" && "Damage in later rounds does not count",
    PIERCED_TYPES.includes(type) && "Piercing damage does not count",
    damageDerivedTagTypes.includes(type) &&
      type !== "wound" &&
      namesEveryGeneral(row) &&
      `Hits that use no general ${PIERCED_TYPES.includes(type) ? "do not count" : "count only when they pierce"}`,
    type === "pierce" &&
      "Damage boosts and reductions do not change it. A matching Weakness still makes it stronger",
    type === "pierce" &&
      `It destroys shields and cannot be parried${actsWithCast(effect, jutsu) ? ", but a barrier can weaken it" : ""}`,
    type === "barrier" &&
      "Damage over time goes through it, as does damage from the ground that was there before",
    cap && type !== "absorb" && `Never more than ${percentText(cap)} of a hit`,
    cap &&
      type === "absorb" &&
      poolsAffected.includes("Health") &&
      `Never more than ${percentText(cap)} of a hit as health`,
    type === "curse" && "Absorb and vamp do nothing meanwhile",
    type === "curse" && "Removed early, it does not heal",
    type === "diffuse" && "Damage that would defeat is not delayed",
    type === "finalstand" &&
      (row.power ?? 0) < 100 &&
      "The chance is rolled again with every action, and a miss ends it",
    type === "rob" && "Only in 1v1 combat against a player",
    (type === "summon" || type === "clone") &&
      (effect as StoredFields).rounds !== undefined &&
      `Stays for the round it appears in and the next ${(effect as StoredFields).rounds}`,
    (type === "summon" || type === "clone") &&
      (type === "summon" && effect.playerControlled
        ? "It has your level, and you control it"
        : "It has your level and acts on its own"),
    type === "stealth" && "A hidden fighter can only move, use items, and end the turn",
    type.startsWith("time") && "Not for basic actions and items",
    type.endsWith("potency") && !effect.instant && "Not for this jutsu itself",
  ].filter((fact): fact is string => !!fact);
};

/** How an effect acts; undefined for one that does nothing in battle. */
const actsOf = (effect: ZodAllTags): Acts | undefined => {
  const isAggro = effect.type === "increaseaggro" || effect.type === "decreaseaggro";
  // Only enmity created by damage is a status; the enmity itself changes step by step.
  if (isAggro && effect.aggroMode !== "GENERATION") return "pulses";
  return displayOf(effect)?.acts;
};

/** Whether an effect waits on tiles for fighters instead of being put on one. */
const isOnGround = (effect: ZodAllTags, jutsu: EffectSource) =>
  effect.target !== "SELF" &&
  (effect.target === "COORDINATES" ||
    jutsu.target === "GROUND" ||
    jutsu.target === "EMPTY_GROUND");

/** Whether an effect acts with the cast because it is instant; none on the ground is. */
const isInstant = (effect: ZodAllTags, jutsu: EffectSource) =>
  !!effect.instant &&
  !isOnGround(effect, jutsu) &&
  !NEVER_INSTANT_TYPES.includes(effect.type);

/** Whether an effect spares everyone its jutsu can put it on. */
const reachesNobody = (effect: ZodAllTags, jutsu: EffectSource) => {
  const { friendlyFire } = effect;
  const isOnPlayer =
    effect.target === "SELF" ||
    (jutsu.target === "SELF" && effect.target !== "COORDINATES");
  if (isOnPlayer) return friendlyFire === "ENEMIES";
  if (isOnGround(effect, jutsu)) return false;
  return (
    (jutsu.target === "OPPONENT" && friendlyFire === "FRIENDLY") ||
    (jutsu.target === "ALLY" && friendlyFire === "ENEMIES")
  );
};

/**
 * Whether an effect lands on the side it does not help the player on. A jutsu for any other
 * fighter is meant for opponents when it harms them, so what else it gives them is a drawback.
 */
const isDrawback = (effect: ZodAllTags, jutsu: EffectSource) => {
  const side = displayOf(effect)?.side;
  const receiver = receiverOf(effect, jutsu);
  if (side === "opponent") return receiver === "you" || receiver === "ally";
  if (side !== "friend") return false;
  if (receiver !== "anyone" || isOnGround(effect, jutsu))
    return receiver === "opponent";
  return jutsu.effects.some((other) => harmsTarget(other, jutsu));
};

/** Whether an effect works against the fighter its jutsu is aimed at. */
const harmsTarget = (effect: ZodAllTags, jutsu: EffectSource) => {
  const receiver = receiverOf(effect, jutsu);
  return (
    displayOf(effect)?.side === "opponent" &&
    (receiver === "anyone" || receiver === "opponent") &&
    !isOnGround(effect, jutsu) &&
    !!sentenceOf(effect, jutsu) &&
    !idleNote(effect, jutsu)
  );
};

/**
 * Whom an effect reaches, following its own target, then whom it spares, then the target of
 * the jutsu. A jutsu aimed at any other fighter or at the ground can reach either side.
 */
const receiverOf = (effect: ZodAllTags, jutsu: EffectSource): Receiver => {
  if (effect.target === "SELF") return "you";
  if (jutsu.target === "SELF" && effect.target !== "COORDINATES") return "you";
  if (effect.friendlyFire === "ENEMIES") return "opponent";
  if (effect.friendlyFire === "FRIENDLY") return "ally";
  if (effect.target === "COORDINATES") return "anyone";
  if (jutsu.target === "OPPONENT") return "opponent";
  return jutsu.target === "ALLY" ? "ally" : "anyone";
};

/** Undefined for a stored effect of a type that no longer exists. */
const displayOf = (effect: ZodAllTags): EffectDisplay | undefined =>
  (JUTSU_EFFECTS as Partial<Record<string, EffectDisplay>>)[effect.type];

/** Builds the entries of one side: its group, when the effect acts and what it says. */
const entriesOf =
  (side: BattleDisplay["side"]) =>
  (
    group: JutsuEffectGroup | null,
    acts: Acts,
    says: BattleDisplay["says"],
  ): BattleDisplay => ({ side, group, acts, says });

/** An effect for the player and their allies. */
const friend = entriesOf("friend");

/** An effect meant for opponents. */
const opponent = entriesOf("opponent");

/** An effect that serves the player wherever it lands. */
const anywhere = entriesOf("any");

/** An effect that does nothing during a battle. */
const OUTSIDE_BATTLE: EffectDisplay = {
  side: "any",
  group: null,
  isOutsideBattle: true,
};

/** Damage by formula turns its power into points; any other deals the amount itself. */
const deals =
  (kind: string) =>
  ({ calculation }: StoredFields): Says => {
    const say = (whom: string) =>
      calculation === "formula"
        ? `Deals ${kind}damage${whom} with {n} power`
        : `Deals {n} ${kind}damage${whom}`;
    return { you: say(" to you"), target: say("") };
  };

/** "Raises your maximum health by {n}"; "" for nothing to change. */
const changes = (verb: "Raises" | "Lowers", what: string, rest = ""): Says =>
  what && {
    you: `${verb} your ${what} by {n}${rest}`,
    target: `${verb} the target's ${what} by {n}${rest}`,
  };

/** "health, chakra, and stamina": the pools battles have, in one order. */
const poolNames = (pools: string[]) =>
  formatConjunctionList(
    PoolTypes.filter((pool) => pools.includes(pool)).map((pool) => pool.toLowerCase()),
  );

/** "{n} of your maximum health", "{n} chakra": how much of which pools. */
const poolAmount = (
  { calculation, poolsAffected = ["Health"] }: StoredFields,
  owner: string,
) => {
  const pools = poolNames(poolsAffected);
  if (!pools) return "";
  if (calculation === "percentage") return `{n} of ${owner} maximum ${pools}`;
  return poolsAffected.length > 1 ? `{n} each of ${pools}` : `{n} ${pools}`;
};

/** "maximum health and chakra"; without named pools battles change health. */
const maxPools = ({ poolsAffected }: StoredFields) => {
  const pools = poolNames(poolsAffected?.length ? poolsAffected : ["Health"]);
  return pools && `maximum ${pools}`;
};

/** Costs change only for the pools an effect names. */
const costs =
  (change: "more" | "less") =>
  ({ poolsAffected = [] }: StoredFields): Says => {
    const pools = poolNames(poolsAffected);
    return (
      pools && {
        you: `Your actions cost {n} ${change} ${pools}`,
        target: `The target's actions cost {n} ${change} ${pools}`,
      }
    );
  };

/**
 * The stats a change moves. "Highest" stands for two generals of whoever has the effect, and
 * battles change those again when they are named as well.
 */
const statChange =
  (verb: "Raises" | "Lowers") =>
  (effect: StoredFields): Says => {
    const { direction, generalTypes = [] } = effect;
    const named = NAMED_GENERALS.filter((name) => generalTypes.includes(name));
    const isEvery = named.length === NAMED_GENERALS.length;
    const isMain = generalTypes.includes("Highest");
    const stats = formatConjunctionList([
      ...(direction === "offence" || direction === "both" ? ["offence"] : []),
      ...(direction === "defence" || direction === "both" ? ["defence"] : []),
      ...(isEvery ? ["generals"] : named),
      ...(isMain && !isEvery ? [MAIN_GENERALS] : []),
    ]);
    return changes(verb, stats, isMain && isEvery ? ", the two main ones twice" : "");
  };

const masteryNames = ({ masteryTypes = [] }: StoredFields) =>
  masteryTypes.length > 0 ? `${formatConjunctionList(masteryTypes)} mastery` : "";

/** "basic attack and move range": the basic actions an effect names, and what it changes. */
const basicActions = ({ actionsAffected = [] }: StoredFields, what: string) =>
  actionsAffected.length > 0
    ? `${formatConjunctionList(
        actionsAffected.map((action) => humanizeIdentifier(action).toLowerCase()),
      )} ${what}`
    : "";

const enmity =
  (verb: "Raises" | "Lowers") =>
  ({ aggroMode }: StoredFields): Says => {
    if (aggroMode !== "GENERATION") return changes(verb, "enmity");
    const change = verb === "Raises" ? "more" : "less";
    return {
      you: `The damage you deal creates {n} ${change} enmity`,
      target: `The damage the target deals creates {n} ${change} enmity`,
    };
  };

/** Potency covers the types battles support, which leaves some effects of a jutsu out. */
const potency =
  (verb: "Raises" | "Lowers") =>
  (effect: StoredFields): Says => {
    const say = (owner: string) =>
      potencyScope(effect, owner).replace(/^all effects/, "most effects");
    const unit = effect.calculation === "percentage" ? "" : " power";
    const change = verb === "Raises" ? "Strengthens" : "Weakens";
    return (
      say("your") && {
        you: `${change} ${say("your")} by {n}${unit}`,
        target: `${change} ${say("the target's")} by {n}${unit}`,
      }
    );
  };

const temporal = (change: "more" | "less"): Says => ({
  you: `{n} chance that your jutsu cost ${TEMPORAL_AP_DELTA} AP ${change}`,
  target: `{n} chance that the target's jutsu cost ${TEMPORAL_AP_DELTA} AP ${change}`,
});

/**
 * How the jutsu window marks, names and times each effect type. A new type has to be added
 * here before it compiles. `jutsuDisplay.test.ts` holds the exact sentence of each type, so
 * a new one needs its line there. `jutsuEffectBattle.test.ts` runs the types in real battles:
 * when each acts, which way it changes what its sentence names, and which damage it counts.
 */
export const JUTSU_EFFECTS: Record<
  Exclude<ZodAllTags["type"], "unknown">,
  EffectDisplay
> = {
  damage: opponent("Damage", "strikes", deals("")),
  elementaldamage: opponent("Damage", "strikes", deals("elemental ")),
  onehitkill: opponent("Damage", "tries", {
    you: "{n} chance to defeat you at once",
    target: "{n} chance to defeat the target at once",
  }),
  pierce: opponent("Damage", "strikes", deals("piercing ")),

  absorb: friend("Guard", "next", ({ poolsAffected = ["Health"] }) => {
    const pools = poolNames(poolsAffected);
    const split = poolsAffected.length > 1 ? `, split into ${pools}` : ` as ${pools}`;
    return (
      pools && {
        you: `You recover {n} of the damage you take${split}`,
        target: `The target recovers {n} of the damage they take${split}`,
      }
    );
  }),
  barrier: anywhere("Guard", "now", "Raises a barrier of level {n}"),
  cleanse: friend("Guard", "tries", {
    you: "{n} chance to remove negative effects from you",
    target: "{n} chance to remove negative effects from the target",
  }),
  clearprevent: friend("Guard", "next", {
    you: "{n} chance that your buffs cannot be cleared",
    target: "{n} chance that the target's buffs cannot be cleared",
  }),
  // Whoever carries it, battles count the damage of its caster.
  consume: anywhere("Guard", "now", "Turns {n} of the damage you deal into a shield"),
  debuffprevent: friend("Guard", "next", {
    you: "{n} chance that new debuffs fail on you",
    target: "{n} chance that new debuffs fail on the target",
  }),
  decreaseaggro: friend("Guard", "now", enmity("Lowers")),
  decreasedamagetaken: friend("Guard", "next", {
    you: "You take {n} less damage",
    target: "The target takes {n} less damage",
  }),
  diffuse: friend("Guard", "now", {
    you: "Puts off {n} of the damage you take",
    target: "Puts off {n} of the damage the target takes",
  }),
  finalstand: friend("Guard", "now", {
    you: "{n} chance that you cannot fall below 1 health",
    target: "{n} chance that the target cannot fall below 1 health",
  }),
  heal: friend("Guard", "strikes", (effect) => {
    const amount = poolAmount(effect, "your");
    return (
      amount && {
        you: `You recover ${amount}`,
        target: `The target recovers ${poolAmount(effect, "their")}`,
      }
    );
  }),
  immunity: friend("Guard", "now", ({ blocks }) => {
    const blocked = blocks && effectLabel(blocks).toLowerCase();
    return blocked
      ? {
          you: `New ${blocked} has no effect on you`,
          target: `New ${blocked} has no effect on the target`,
        }
      : "";
  }),
  increaseaggro: friend("Guard", "now", enmity("Raises")),
  increaseheal: friend("Guard", "next", {
    you: "You heal for {n} more",
    target: "The target heals for {n} more",
  }),
  onehitkillprevent: friend("Guard", "next", {
    you: "{n} chance that you cannot be killed in one hit",
    target: "{n} chance that the target cannot be killed in one hit",
  }),
  parry: friend("Guard", "next", {
    you: "You avoid {n} of the damage you take and send it back",
    target: "The target avoids {n} of the damage they take and sends it back",
  }),
  reflect: friend("Guard", "next", {
    you: "Sends back {n} of the damage you take",
    target: "Sends back {n} of the damage the target takes",
  }),
  sealprevent: friend("Guard", "next", {
    you: "{n} chance that your bloodline cannot be sealed",
    target: "{n} chance that the target's bloodline cannot be sealed",
  }),
  shield: friend("Guard", "now", {
    you: "{n} chance to give you a shield",
    target: "{n} chance to give the target a shield",
  }),
  siphon: friend("Guard", "now", {
    you: "Turns {n} of the damage you take into a shield",
    target: "Turns {n} of the damage the target takes into a shield",
  }),
  stealth: friend("Guard", "next", {
    you: "{n} chance to hide you",
    target: "{n} chance to hide the target",
  }),
  stunprevent: friend("Guard", "next", {
    you: "{n} chance that you cannot be stunned",
    target: "{n} chance that the target cannot be stunned",
  }),

  activatesagemode: friend("Boost", "once", "Puts you in sage mode"),
  copy: anywhere(
    "Boost",
    "next",
    `{n} chance to copy up to ${COPY_MAX_TAGS} of the target's buffs to yourself`,
  ),
  curse: friend("Boost", "next", {
    you: "Stores {n} of the damage you deal and take, and heals half of it at the end",
    target:
      "Stores {n} of the damage the target deals and takes, and heals half of it at the end",
  }),
  decreasecooldown: friend("Boost", "now", (effect) =>
    changes("Lowers", basicActions(effect, "cooldown")),
  ),
  decreasepoolcost: friend("Boost", "now", costs("less")),
  increasedamagegiven: friend("Boost", "next", {
    you: "You deal {n} more damage",
    target: "The target deals {n} more damage",
  }),
  increasemastery: friend("Boost", "next", (effect) =>
    changes("Raises", masteryNames(effect)),
  ),
  increasemaxpools: friend("Boost", "now", (effect) =>
    changes("Raises", maxPools(effect)),
  ),
  increasepotency: friend("Boost", "now", potency("Raises")),
  increaserange: friend("Boost", "now", (effect) =>
    changes("Raises", basicActions(effect, "range")),
  ),
  increasestat: friend("Boost", "next", statChange("Raises")),
  injectjutsus: friend("Boost", "now", ({ jutsuIds = [] }) =>
    jutsuIds.length > 0
      ? {
          you: `Gives you ${jutsuIds.length} more jutsu to use`,
          target: `Gives the target ${jutsuIds.length} more jutsu to use`,
        }
      : "",
  ),
  lifesteal: friend("Boost", "next", {
    you: "You heal for {n} of the damage you deal",
    target: "The target heals for {n} of the damage they deal",
  }),
  timedilation: friend("Boost", "next", temporal("less")),
  vamp: anywhere("Boost", "once", "Heals you for {n} of the damage it deals"),

  afterburn: opponent("Weaken", "next", {
    you: "You take {n} of incoming damage again as afterburn",
    target: "The target takes {n} of incoming damage again as afterburn",
  }),
  buffprevent: opponent("Weaken", "next", {
    you: "{n} chance that new buffs fail on you",
    target: "{n} chance that new buffs fail on the target",
  }),
  cleanseprevent: opponent("Weaken", "next", {
    you: "{n} chance that you cannot be cleansed",
    target: "{n} chance that the target cannot be cleansed",
  }),
  clear: opponent("Weaken", "tries", {
    you: "{n} chance to clear your buffs",
    target: "{n} chance to clear the target's buffs",
  }),
  decreasedamagegiven: opponent("Weaken", "next", {
    you: "You deal {n} less damage",
    target: "The target deals {n} less damage",
  }),
  decreaseheal: opponent("Weaken", "next", {
    you: "You heal for {n} less",
    target: "The target heals for {n} less",
  }),
  decreasemastery: opponent("Weaken", "next", (effect) =>
    changes("Lowers", masteryNames(effect)),
  ),
  decreasemaxpools: opponent("Weaken", "now", (effect) =>
    changes("Lowers", maxPools(effect)),
  ),
  decreasepotency: opponent("Weaken", "now", potency("Lowers")),
  decreasestat: opponent("Weaken", "next", statChange("Lowers")),
  drain: opponent("Weaken", "ticks", (effect) => {
    const amount = poolAmount(effect, "your");
    return (
      amount && {
        you: `You lose ${amount}`,
        target: `The target loses ${poolAmount(effect, "their")}`,
      }
    );
  }),
  healprevent: opponent("Weaken", "next", {
    you: "{n} chance that new healing fails on you",
    target: "{n} chance that new healing fails on the target",
  }),
  increasecooldown: opponent("Weaken", "now", (effect) =>
    changes("Raises", basicActions(effect, "cooldown")),
  ),
  increasedamagetaken: opponent("Weaken", "next", {
    you: "You take {n} more damage",
    target: "The target takes {n} more damage",
  }),
  increasepoolcost: opponent("Weaken", "now", costs("more")),
  mirror: anywhere(
    "Weaken",
    "next",
    `{n} chance to copy up to ${MIRROR_MAX_TAGS} of your debuffs to the target`,
  ),
  poison: opponent("Weaken", "next", {
    you: "You take {n} of the chakra and stamina you spend as damage",
    target: "The target takes {n} of the chakra and stamina they spend as damage",
  }),
  recoil: opponent("Weaken", "next", {
    you: "You take {n} of your own damage",
    target: "The target takes {n} of their own damage",
  }),
  seal: opponent("Weaken", "now", {
    you: "{n} chance to seal your bloodline",
    target: "{n} chance to seal the target's bloodline",
  }),
  weakness: opponent("Weaken", "now", ({ dmgModifier = 1 }) =>
    dmgModifier > 1
      ? {
          you: `{n} chance that certain hits deal you ${dmgModifier} times the damage`,
          target: `{n} chance that certain hits deal the target ${dmgModifier} times the damage`,
        }
      : "",
  ),
  wound: opponent("Weaken", "ticks", {
    you: "You take {n} of this jutsu's damage again",
    target: "The target takes {n} of this jutsu's damage again",
  }),

  disarm: opponent("Control", "next", {
    you: "{n} chance to disarm you",
    target: "{n} chance to disarm the target",
  }),
  elementalseal: opponent("Control", "next", {
    you: `{n} chance that you cannot use elemental jutsu that cost ${ELEMENTAL_SEAL_AP_COST} AP`,
    target: `{n} chance that the target cannot use elemental jutsu that cost ${ELEMENTAL_SEAL_AP_COST} AP`,
  }),
  fleeprevent: opponent("Control", "next", {
    you: "{n} chance that you cannot flee",
    target: "{n} chance that the target cannot flee",
  }),
  moveprevent: opponent("Control", "next", {
    you: "{n} chance to hold you in place",
    target: "{n} chance to hold the target in place",
  }),
  puppet: opponent("Control", "next", {
    you: "{n} chance to take control of you",
    target: "{n} chance to take control of the target",
  }),
  redirection: opponent("Control", "once", ({ direction }) =>
    !direction || direction === "pull"
      ? "Pulls the target closer by up to {n} tiles"
      : "Pushes the target away by up to {n} tiles",
  ),
  stun: opponent("Control", "next", {
    you: "{n} chance to stun you",
    target: "{n} chance to stun the target",
  }),
  summonprevent: opponent("Control", "next", {
    you: "{n} chance that you cannot summon",
    target: "{n} chance that the target cannot summon",
  }),
  swap: anywhere("Control", "once", "{n} chance to swap places with the target"),
  timecompression: opponent("Control", "next", temporal("more")),

  // A copy of the caster's own stats; a creature has its own, whoever calls it.
  clone: anywhere("Summon", "now", "Creates a clone with {n} of your stats"),
  summon: anywhere("Summon", "now", "Summons an ally with {n} of its own stats"),

  flee: friend(null, "tries", {
    you: "{n} chance to leave the battle",
    target: "{n} chance that the target leaves the battle",
  }),
  move: anywhere(null, "once", "Moves you across the battlefield"),
  rob: opponent(null, "strikes", {
    you: "{n} chance to rob your ryo",
    target: "{n} chance to rob the target's ryo",
  }),
  robprevent: friend(null, "next", {
    you: "{n} chance that you cannot be robbed",
    target: "{n} chance that the target cannot be robbed",
  }),

  decreasecookingtime: OUTSIDE_BATTLE,
  decreasecraftingtime: OUTSIDE_BATTLE,
  decreasefarmingtime: OUTSIDE_BATTLE,
  decreasegatheringtime: OUTSIDE_BATTLE,
  increasegatheringyield: OUTSIDE_BATTLE,
  increasehuntingyield: OUTSIDE_BATTLE,
  // Jutsu and pet slots, like the other grants, come from using consumables.
  increasejutsuslots: OUTSIDE_BATTLE,
  increasepetslots: OUTSIDE_BATTLE,
  // Pools regenerate between battles.
  increaseregeneration: OUTSIDE_BATTLE,
  marriageslotincrease: OUTSIDE_BATTLE,
  noncombatconsumereward: OUTSIDE_BATTLE,
  noncombatgainskill: OUTSIDE_BATTLE,
  noncombatincreasereskins: OUTSIDE_BATTLE,
  noncombatquest: OUTSIDE_BATTLE,
  removebloodline: OUTSIDE_BATTLE,
  repair: OUTSIDE_BATTLE,
  rollbloodline: OUTSIDE_BATTLE,
  rollsagemode: OUTSIDE_BATTLE,
  unlockitemvariant: OUTSIDE_BATTLE,
  unlockrecipe: OUTSIDE_BATTLE,
  // Only a look on the battlefield.
  visual: OUTSIDE_BATTLE,
};

const NO_DURATION = "Does nothing, as it has no duration";

/** What "Highest" stands for in battle, explained by `MAIN_GENERALS_FACT`. */
const MAIN_GENERALS = "two main generals";

const MAIN_GENERALS_FACT =
  "Main generals are the two picked in the battle settings. An empty pick takes the highest one left";

/** The two ways a sentence or note speaks of them. */
const NAMES_MAIN_GENERALS = /main (generals|ones)/;

const NAMED_GENERALS = GeneralTypes.filter((name) => name !== "Highest");

const namesEveryGeneral = ({ scalesWith }: EffectRow) =>
  NAMED_GENERALS.every((name) => scalesWith.includes(name));

/** Whom an effect on the ground takes for its target: all of these on its tiles. */
const GROUND_RECEIVERS: Record<Exclude<Receiver, "you">, string> = {
  ally: "each ally",
  opponent: "each opponent",
  anyone: "everyone",
};

/** Fighters that come to the battlefield, or stand in its way: no tiles to step on. */
const CREATURE_TYPES: string[] = ["barrier", "clone", "summon"];

/** Statuses that battles only look for on the fighters themselves. */
const FIGHTER_ONLY_TYPES: string[] = [
  "copy",
  "curse",
  "decreasecooldown",
  "decreasemaxpools",
  "decreasepoolcost",
  "disarm",
  "elementalseal",
  "increasecooldown",
  "increasemaxpools",
  "increasepoolcost",
  "increaserange",
  "injectjutsus",
  "mirror",
  "moveprevent",
  "puppet",
  "redirection",
  "shield",
  "stealth",
  "summonprevent",
  "swap",
  "timecompression",
  "timedilation",
  "vamp",
  "wound",
];

/** Types that need rounds of their own where others last the battle without any. */
const UNTIMED_IDLE_TYPES: string[] = [
  "copy",
  "disarm",
  "elementalseal",
  "finalstand",
  "mirror",
  "moveprevent",
  "puppet",
  "stealth",
  "summonprevent",
  "vamp",
];

/** Types that wait for the next round even when they are instant. */
const NEVER_INSTANT_TYPES: string[] = [
  "copy",
  "mirror",
  ...PreventTagTypes.filter(
    (type) => type !== "disarm" && type !== "moveprevent" && type !== "summonprevent",
  ),
];

/**
 * Effects whose chance battles roll only on a fighter: from the ground they always work,
 * whatever strength is stored.
 */
const UNROLLED_GROUND_TYPES: string[] = ["seal", "stun", "weakness"];

/** Conversions that count only the hit of a cast and hits from the ground. */
const DIRECT_HIT_TYPES: string[] = [
  "absorb",
  "afterburn",
  "consume",
  "lifesteal",
  "parry",
  "recoil",
  "reflect",
];

/** Conversions of damage that leave out piercing hits. */
const PIERCED_TYPES: string[] = ["afterburn", "diffuse", "parry", "recoil"];

/** The most battles convert of a hit, however strong the effects together are. */
const SHARE_CAPS: Partial<Record<string, number>> = {
  absorb: ABSORB_CAP_RATIO,
  afterburn: AFTERBURN_CAP_RATIO,
  lifesteal: DAMAGE_LEECH_CAP_RATIO,
  reflect: REFLECT_CAP_RATIO,
  vamp: DAMAGE_LEECH_CAP_RATIO,
};

const COSTS = [
  { key: "chakraCost", label: "Chakra" },
  { key: "staminaCost", label: "Stamina" },
  { key: "healthCost", label: "Health" },
] as const;

/** A value at one or two levels. */
type JutsuLevelChange = {
  from: string;
  /** Null when no second level is compared. */
  to: string | null;
  /** The two values read differently. */
  changed: boolean;
  /** Where the number goes; undefined while it stays the same. */
  way: "up" | "down" | undefined;
  /** Whether a change is good for the player. */
  tone: ComparedStat["tone"];
};

/** One effect in a jutsu's details. */
export type JutsuEffectRow = JutsuLevelChange & {
  key: string;
  mark: JutsuEffectMark;
  /** What it does, with `STRENGTH_PLACE` where its strength belongs. */
  sentence: string;
  /** When it acts and what it follows: "Starts next round, lasts 2 rounds", "Scales with Speed". */
  notes: string[];
  /** What else there is to say, one sentence each: "+0.4 per level". */
  facts: string[];
  /** Its settings; none for an effect that does nothing. */
  flags: JutsuEffectFlag[];
  /** Set for an effect that calls a fighter, whose power is the strength. */
  ally?: JutsuAlly;
  type: ZodAllTags["type"];
};

/** "Instant: Yes". */
export type JutsuEffectFlag = { label: string; isOn: boolean };

/** A creature or copy of the player that fights beside them. */
export type JutsuAlly = {
  isCopy: boolean;
  /** A copy takes the player's own. */
  health?: string;
  /** "5 rounds", with the one it appears in. */
  stays: string;
};

/** What a jutsu takes from one pool. */
export type JutsuCostRow = JutsuLevelChange & {
  key: (typeof COSTS)[number]["key"];
  label: string;
};

/**
 * When a type acts in battle, for a jutsu that puts it on a fighter:
 * - `once`: with the cast and never again.
 * - `strikes`: in each of its rounds, or with the cast when it has none.
 * - `ticks`: in each of its rounds, and never without any.
 * - `pulses`: with the cast and in each of its rounds.
 * - `tries`: rolls its chance with the cast, and again each round until it works.
 * - `now`: lasts from the cast on.
 * - `next`: lasts from the round after the cast.
 */
type Acts = "once" | "strikes" | "ticks" | "pulses" | "tries" | "now" | "next";

/** A sentence with `STRENGTH_PLACE` for the strength, by whom the effect touches. */
type Says = string | { you: string; target: string };

type BattleDisplay = {
  /** Whom the effect has to reach to serve the player. */
  side: "friend" | "opponent" | "any";
  /** Null for an effect that belongs to no group. */
  group: JutsuEffectGroup | null;
  acts: Acts;
  /** The effect as a sentence, "" where its fields leave it nothing to act on. */
  says: Says | ((effect: StoredFields) => Says);
  isOutsideBattle?: undefined;
};

type EffectDisplay =
  | BattleDisplay
  | { side: "any"; group: null; acts?: undefined; isOutsideBattle: true };

/**
 * An effect's fields as battles read them: as stored, without the defaults of its schema.
 */
type StoredFields = {
  power?: number;
  powerPerLevel?: number;
  rounds?: number;
  calculation?: string;
  direction?: string;
  generalTypes?: string[];
  masteryTypes?: string[];
  poolsAffected?: string[];
  actionsAffected?: string[];
  jutsuIds?: string[];
  affectedTag?: string[];
  affectedElements?: string[];
  blocks?: string;
  aggroMode?: string;
  dmgModifier?: number;
  residualModifier?: number;
  allowBloodlineDamageIncrease?: boolean;
  allowBloodlineDamageDecrease?: boolean;
  apReduction?: number;
  robPercentage?: number;
  aiHp?: number;
};

type Receiver = "you" | "ally" | "opponent" | "anyone";

type EffectSource = Pick<Jutsu, "effects" | "target"> &
  Partial<Pick<Jutsu, "elementClassification">>;
