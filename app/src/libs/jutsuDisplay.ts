import { GeneralTypes } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import {
  type ComparedStat,
  costsAtLevel,
  type EffectRow,
  effectRows,
  roundsText,
  scalesWithText,
} from "@/libs/itemStats";
import type { ZodAllTags } from "@/validators/combat";

/** What a jutsu can do for its user, in the order the filter shows it. */
export const JUTSU_EFFECT_GROUPS = [
  "Damage",
  "Guard",
  "Boost",
  "Weaken",
  "Control",
  "Summon",
] as const;
export type JutsuEffectGroup = (typeof JUTSU_EFFECT_GROUPS)[number];

/** What stands for an effect in the window: its group, or why it has none. */
export const JUTSU_EFFECT_MARKS = [
  ...JUTSU_EFFECT_GROUPS,
  "Move",
  "Ryo",
  "Drawback",
] as const;
export type JutsuEffectMark = (typeof JUTSU_EFFECT_MARKS)[number];

/**
 * The groups a jutsu belongs to, each once and in display order. An effect that works
 * against the player, such as recoil on themselves, puts it in none.
 */
export const getJutsuEffectGroups = (jutsu: EffectSource): JutsuEffectGroup[] => {
  const groups = new Set(
    jutsu.effects.map((effect) =>
      isDrawback(effect, jutsu) ? null : displayOf(effect)?.group,
    ),
  );
  return JUTSU_EFFECT_GROUPS.filter((group) => groups.has(group));
};

/**
 * The effect types of a group, for filters that only know types. They also match jutsu on
 * which such an effect is a drawback.
 */
export const getJutsuGroupEffectTypes = (group: JutsuEffectGroup): string[] =>
  Object.entries(JUTSU_EFFECTS).flatMap(([type, display]) =>
    display.group === group ? [type] : [],
  );

/**
 * What a jutsu does for a tile: the word of its main effect and a mark for each other kind
 * of effect. The main one is the first that belongs to a group; what works against the
 * player comes last. Undefined when the jutsu does nothing in battle.
 */
export const getJutsuSummary = (jutsu: EffectSource): JutsuSummary | undefined => {
  const parts = jutsu.effects.flatMap((effect) => {
    const mark = markOf(effect, jutsu);
    const word = mark === "Drawback" ? mark : displayOf(effect)?.short;
    return mark && word ? [{ mark, word }] : [];
  });
  const main =
    parts.find(({ mark }) =>
      (JUTSU_EFFECT_GROUPS as readonly string[]).includes(mark),
    ) ??
    parts.find(({ mark }) => mark !== "Drawback") ??
    parts[0];
  if (!main) return undefined;
  const others = new Set(parts.map(({ mark }) => mark));
  others.delete(main.mark);
  return { ...main, others: JUTSU_EFFECT_MARKS.filter((mark) => others.has(mark)) };
};

/**
 * Every effect of a jutsu as a sentence with its strength at one level or at two, as battles
 * apply it, in the jutsu's own order. Without a second level every `to` is null.
 */
export const compareJutsuEffects = (
  jutsu: EffectSource,
  from: number,
  to: number | null,
): JutsuEffectRow[] =>
  jutsu.effects.flatMap((effect, index): JutsuEffectRow[] => {
    const mark = markOf(effect, jutsu);
    if (!mark) return [];
    const use = {
      itemType: "JUTSU",
      target: rowTarget(effect, jutsu),
      // Like the ryo and XP beside them.
      locale: "en-US",
    };
    const [now] = effectRows([effect], from, use);
    const [next] = to === null ? [] : effectRows([effect], to, use);
    if (!now) return [];
    const growth = (next?.power ?? 0) - (now.power ?? 0);
    const sentence = sentenceOf(effect, jutsu, now);
    const strength = strengthText(now);
    return [
      {
        ...compared({
          from: strength,
          to: next ? strengthText(next) : null,
          gain: mark === "Drawback" ? -growth : growth,
        }),
        key: `${effect.type}-${index}`,
        mark,
        sentence,
        notes: [
          // A sentence without a place for its strength leaves that to the notes.
          sentence.includes(STRENGTH_PLACE) ? "" : strength,
          ...now.amounts,
          roundsNote(effect, now),
          ...reachNotes(effect, now),
        ].filter(Boolean),
        effect: now,
      },
    ];
  });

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
          gain: cost - (next ?? cost),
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
  gain,
  ...row
}: Pick<JutsuLevelChange, "from" | "to"> & {
  /** Positive when the second level is better for the player. */
  gain: number;
}): JutsuLevelChange => {
  const changed = row.to !== null && row.to !== row.from;
  return {
    ...row,
    changed,
    tone: !changed || gain === 0 ? undefined : gain > 0 ? "better" : "worse",
  };
};

const poolCostText = (cost: number) =>
  cost > 0 ? cost.toLocaleString("en-US") : "None";

/** What stands for an effect in the window; undefined for one that does nothing in battle. */
const markOf = (
  effect: ZodAllTags,
  jutsu: EffectSource,
): JutsuEffectMark | undefined => {
  const display = displayOf(effect);
  if (!display?.short) return undefined;
  if (isDrawback(effect, jutsu)) return "Drawback";
  return display.group ?? (effect.type.startsWith("rob") ? "Ryo" : "Move");
};

/** "28.4", "20.4%", or "" for an effect without a strength. */
const strengthText = ({ power, unit }: EffectRow) =>
  power === undefined
    ? ""
    : `${power.toLocaleString("en-US")}${unit === "%" ? "%" : ""}`;

/**
 * An effect as a sentence that leaves a place for its strength. Types without a sentence of
 * their own take their explanation, into which a changed stat's strength is set.
 */
const sentenceOf = (effect: ZodAllTags, jutsu: EffectSource, row: EffectRow) => {
  const says = displayOf(effect)?.says;
  if (!says)
    return row.description
      .replace(/\b(have|has) (higher|lower) /, `$1 ${STRENGTH_PLACE} $2 `)
      .replace(/\.$/, "");
  const isOnPlayer = receiverOf(effect, jutsu) === "you";
  // Only a formula turns power into damage; everything else deals the amount itself.
  if (effect.type === "damage" && effect.calculation !== "formula")
    return `Deals ${STRENGTH_PLACE} damage${isOnPlayer ? " to you" : ""}`;
  return typeof says === "string" ? says : isOnPlayer ? says.you : says.target;
};

/** Damage of a single round is dealt with the cast itself. */
const roundsNote = ({ type }: ZodAllTags, { rounds }: EffectRow) =>
  !rounds || (rounds === 1 && (type === "damage" || type === "pierce"))
    ? ""
    : `For ${roundsText(rounds)}`;

/** The elements of damage and what an effect grows with or is limited to. */
const reachNotes = (effect: ZodAllTags, row: EffectRow) => {
  const isDamage = displayOf(effect)?.group === "Damage";
  const elements =
    isDamage && "elements" in effect
      ? (effect.elements ?? []).filter((element) => element !== "None")
      : [];
  // Named all together, the generals limit nothing.
  const names = GeneralTypes.filter((name) => name !== "Highest");
  const isAnyGeneral =
    !isDamage &&
    row.scalesWith.length === names.length &&
    names.every((name) => row.scalesWith.includes(name));
  const reach = isAnyGeneral ? "" : scalesWithText(row);
  return [elements.join(", "), upperFirst(reach)];
};

const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The target to describe an effect with; one that can hit anyone reads as its usual side. */
const rowTarget = (effect: ZodAllTags, jutsu: EffectSource) => {
  if (effect.target === "SELF") return jutsu.target;
  const receiver = receiverOf(effect, jutsu);
  const side = receiver === "anyone" ? displayOf(effect)?.side : receiver;
  return side === "you" ? "SELF" : side === "opponent" ? "OPPONENT" : "ALLY";
};

/** Whether an effect certainly lands on the side it does not help the player on. */
const isDrawback = (effect: ZodAllTags, jutsu: EffectSource) => {
  const side = displayOf(effect)?.side;
  const receiver = receiverOf(effect, jutsu);
  if (side === "opponent") return receiver === "you" || receiver === "ally";
  return side === "friend" && receiver === "opponent";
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

/** An effect for the player and their allies. */
const friend = (
  group: JutsuEffectGroup,
  short: string,
  says?: EffectDisplay["says"],
): EffectDisplay => ({ side: "friend", group, short, says });

/** An effect meant for opponents. */
const opponent = (
  group: JutsuEffectGroup,
  short: string,
  says?: EffectDisplay["says"],
): EffectDisplay => ({ side: "opponent", group, short, says });

/** An effect that serves the player wherever it lands. */
const anywhere = (
  group: JutsuEffectGroup,
  short: string,
  says?: EffectDisplay["says"],
): EffectDisplay => ({ side: "any", group, short, says });

/** An effect that does nothing during a battle. */
const outsideBattle = (reason: string): EffectDisplay => ({
  side: "any",
  group: null,
  reason,
  short: null,
});

/**
 * How the jutsu window sorts and names each effect type. `side` is whom the effect has to
 * reach to serve the player. A new type has to be added here before it compiles.
 */
export const JUTSU_EFFECTS: Record<
  Exclude<ZodAllTags["type"], "unknown">,
  EffectDisplay
> = {
  damage: opponent("Damage", "Damage", {
    you: "Hurts you with {n} power",
    target: "Deals damage with {n} power",
  }),
  elementaldamage: opponent(
    "Damage",
    "Damage",
    "Deals elemental damage with {n} power",
  ),
  onehitkill: opponent(
    "Damage",
    "One-hit kill",
    "{n} chance to defeat the target at once",
  ),
  pierce: opponent("Damage", "Pierce", "Deals piercing damage with {n} power"),

  absorb: friend("Guard", "Absorb", {
    you: "You recover {n} of the damage you take",
    target: "The target recovers {n} of the damage they take",
  }),
  barrier: anywhere("Guard", "Barrier", "Raises a barrier of level {n}"),
  cleanse: friend("Guard", "Cleanse", {
    you: "{n} chance to remove negative effects from you",
    target: "{n} chance to remove negative effects from the target",
  }),
  clearprevent: friend("Guard", "Keeps buffs", {
    you: "{n} chance that your buffs cannot be cleared",
    target: "{n} chance that the target's buffs cannot be cleared",
  }),
  consume: friend("Guard", "Shield", {
    you: "Turns {n} of the damage you deal into a shield",
    target: "Turns {n} of the damage the target deals into a shield",
  }),
  debuffprevent: friend("Guard", "Stops debuffs", {
    you: "{n} chance to block debuffs on you",
    target: "{n} chance to block debuffs on the target",
  }),
  decreaseaggro: friend("Guard", "Enmity down"),
  decreasedamagetaken: friend("Guard", "Protects", {
    you: "You take {n} less damage",
    target: "The target takes {n} less damage",
  }),
  diffuse: friend("Guard", "Delays damage", {
    you: "Puts off {n} of the damage you take",
    target: "Puts off {n} of the damage the target takes",
  }),
  finalstand: friend("Guard", "Final stand", {
    you: "{n} chance that you cannot fall below 1 health",
    target: "{n} chance that the target cannot fall below 1 health",
  }),
  heal: friend("Guard", "Heal", {
    you: "Heals you for {n} health",
    target: "Heals the target for {n} health",
  }),
  immunity: friend("Guard", "Immunity"),
  increaseaggro: friend("Guard", "Enmity up"),
  increaseheal: friend("Guard", "More healing", {
    you: "You heal for {n} more",
    target: "The target heals for {n} more",
  }),
  onehitkillprevent: friend("Guard", "Protects", {
    you: "{n} chance to survive a one-hit kill",
    target: "{n} chance that the target survives a one-hit kill",
  }),
  parry: friend("Guard", "Parry"),
  reflect: friend("Guard", "Reflect", {
    you: "Sends back {n} of the damage you take",
    target: "Sends back {n} of the damage the target takes",
  }),
  sealprevent: friend("Guard", "Stops seals", {
    you: "{n} chance that your bloodline cannot be sealed",
    target: "{n} chance that the target's bloodline cannot be sealed",
  }),
  shield: friend("Guard", "Shield", {
    you: "{n} chance to give you a shield",
    target: "{n} chance to give the target a shield",
  }),
  siphon: friend("Guard", "Shield", {
    you: "Turns {n} of the damage you take into a shield",
    target: "Turns {n} of the damage the target takes into a shield",
  }),
  stealth: friend("Guard", "Stealth", {
    you: "{n} chance to hide you",
    target: "{n} chance to hide the target",
  }),
  stunprevent: friend("Guard", "Stops stuns", {
    you: "{n} chance to resist being stunned",
    target: "{n} chance that the target resists being stunned",
  }),

  activatesagemode: friend("Boost", "Sage mode"),
  copy: anywhere("Boost", "Copies buffs"),
  curse: friend("Boost", "Curse"),
  decreasecooldown: friend("Boost", "Cooldown down"),
  decreasepoolcost: friend("Boost", "Lower costs", {
    you: "Your actions cost {n} less",
    target: "The target's actions cost {n} less",
  }),
  increasedamagegiven: friend("Boost", "Power up", {
    you: "You deal {n} more damage",
    target: "The target deals {n} more damage",
  }),
  increasemastery: friend("Boost", "Mastery up"),
  increasemaxpools: friend("Boost", "Bigger pools", {
    you: "Your pools are {n} bigger",
    target: "The target's pools are {n} bigger",
  }),
  increasepotency: friend("Boost", "Potency up"),
  increaserange: friend("Boost", "Range up"),
  increasestat: friend("Boost", "Stats up"),
  injectjutsus: friend("Boost", "Grants jutsu"),
  lifesteal: friend("Boost", "Lifesteal", {
    you: "You heal for {n} of the damage you deal",
    target: "The target heals for {n} of the damage they deal",
  }),
  timedilation: friend("Boost", "Time dilation"),
  vamp: anywhere("Boost", "Vamp", "Heals you for {n} of the damage it deals"),

  afterburn: opponent("Weaken", "Afterburn", {
    you: "You take {n} of incoming damage again as afterburn",
    target: "The target takes {n} of incoming damage again as afterburn",
  }),
  buffprevent: opponent("Weaken", "Stops buffs", {
    you: "{n} chance to block buffs on you",
    target: "{n} chance to block buffs on the target",
  }),
  cleanseprevent: opponent("Weaken", "Stops cleanse", {
    you: "{n} chance that you cannot be cleansed",
    target: "{n} chance that the target cannot be cleansed",
  }),
  clear: opponent("Weaken", "Clears buffs", {
    you: "{n} chance to clear your buffs",
    target: "{n} chance to clear the target's buffs",
  }),
  decreasedamagegiven: opponent("Weaken", "Weaker enemy", {
    you: "You deal {n} less damage",
    target: "The target deals {n} less damage",
  }),
  decreaseheal: opponent("Weaken", "Less healing", {
    you: "You heal for {n} less",
    target: "The target heals for {n} less",
  }),
  decreasemastery: opponent("Weaken", "Mastery down"),
  decreasemaxpools: opponent("Weaken", "Smaller pools", {
    you: "Your pools are {n} smaller",
    target: "The target's pools are {n} smaller",
  }),
  decreasepotency: opponent("Weaken", "Potency down"),
  decreasestat: opponent("Weaken", "Stats down"),
  drain: opponent("Weaken", "Drain"),
  healprevent: opponent("Weaken", "Stops healing", {
    you: "{n} chance to block healing on you",
    target: "{n} chance to block healing on the target",
  }),
  increasecooldown: opponent("Weaken", "Cooldown up"),
  increasedamagetaken: opponent("Weaken", "Weakens", {
    you: "You take {n} more damage",
    target: "The target takes {n} more damage",
  }),
  increasepoolcost: opponent("Weaken", "Higher costs", {
    you: "Your actions cost {n} more",
    target: "The target's actions cost {n} more",
  }),
  mirror: anywhere("Weaken", "Mirror"),
  poison: opponent("Weaken", "Poison", {
    you: "You take {n} of the chakra and stamina you spend as damage",
    target: "The target takes {n} of the chakra and stamina they spend as damage",
  }),
  recoil: opponent("Weaken", "Recoil", {
    you: "You are hurt by {n} of the damage you deal",
    target: "The target is hurt by {n} of the damage they deal",
  }),
  seal: opponent("Weaken", "Seal", {
    you: "{n} chance to seal your bloodline",
    target: "{n} chance to seal the target's bloodline",
  }),
  weakness: opponent("Weaken", "Weakness"),
  wound: opponent("Weaken", "Wound"),

  disarm: opponent("Control", "Disarm", {
    you: "{n} chance to disarm you",
    target: "{n} chance to disarm the target",
  }),
  elementalseal: opponent("Control", "Element seal"),
  fleeprevent: opponent("Control", "Stops fleeing", {
    you: "{n} chance that you cannot flee",
    target: "{n} chance that the target cannot flee",
  }),
  moveprevent: opponent("Control", "Holds", {
    you: "{n} chance to hold you in place",
    target: "{n} chance to hold the target in place",
  }),
  puppet: opponent("Control", "Puppet", {
    you: "{n} chance to take control of you",
    target: "{n} chance to take control of the target",
  }),
  redirection: opponent("Control", "Moves target", "Moves the target by {n} tiles"),
  stun: opponent("Control", "Stun", {
    you: "{n} chance to stun you",
    target: "{n} chance to stun the target",
  }),
  summonprevent: opponent("Control", "Stops summons", {
    you: "{n} chance that you cannot summon",
    target: "{n} chance that the target cannot summon",
  }),
  swap: anywhere("Control", "Swaps places"),
  timecompression: opponent("Control", "Slows"),

  clone: anywhere("Summon", "Clone"),
  summon: anywhere("Summon", "Summon", "Summons an ally with {n} of your stats"),

  flee: {
    side: "friend",
    group: null,
    reason: "Leaves the battle instead of changing it",
    short: "Flee",
    says: "{n} chance to leave the battle",
  },
  move: {
    side: "any",
    group: null,
    reason: "Only changes where the player stands",
    short: "Move",
    says: "Moves you across the battlefield",
  },
  rob: {
    side: "opponent",
    group: null,
    reason: "Takes ryo, not strength",
    short: "Robs ryo",
    says: "{n} chance to rob the target's ryo",
  },
  robprevent: {
    side: "friend",
    group: null,
    reason: "Keeps ryo, not strength",
    short: "Guards ryo",
  },

  decreasecookingtime: outsideBattle("Shortens cooking"),
  decreasecraftingtime: outsideBattle("Shortens crafting"),
  decreasefarmingtime: outsideBattle("Shortens farming"),
  decreasegatheringtime: outsideBattle("Shortens gathering"),
  increasegatheringyield: outsideBattle("Raises what gathering finds"),
  increasehuntingyield: outsideBattle("Raises what hunting finds"),
  increasejutsuslots: outsideBattle("A grant of consumables"),
  increasepetslots: outsideBattle("A grant of consumables"),
  increaseregeneration: outsideBattle("Pools regenerate between battles"),
  marriageslotincrease: outsideBattle("A grant of consumables"),
  noncombatconsumereward: outsideBattle("A grant of consumables"),
  noncombatgainskill: outsideBattle("A grant of consumables"),
  noncombatincreasereskins: outsideBattle("A grant of consumables"),
  noncombatquest: outsideBattle("A grant of consumables"),
  removebloodline: outsideBattle("A use of consumables"),
  repair: outsideBattle("Mends items"),
  rollbloodline: outsideBattle("A use of consumables"),
  rollsagemode: outsideBattle("A use of consumables"),
  unlockitemvariant: outsideBattle("A grant of consumables"),
  unlockrecipe: outsideBattle("A grant of consumables"),
  visual: outsideBattle("Only a look on the battlefield"),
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
  /** Whether a change is good for the player. */
  tone: ComparedStat["tone"];
};

/** One effect in a jutsu's details. */
export type JutsuEffectRow = JutsuLevelChange & {
  key: string;
  mark: JutsuEffectMark;
  /** What it does, with `STRENGTH_PLACE` where its strength belongs. */
  sentence: string;
  /** Duration, element and what it follows: "For 2 rounds", "Water". */
  notes: string[];
  /** The effect at the first level, for what else there is to say. */
  effect: EffectRow;
};

/** What a jutsu takes from one pool. */
export type JutsuCostRow = JutsuLevelChange & {
  key: (typeof COSTS)[number]["key"];
  label: string;
};

/** A tile's few words; see getJutsuSummary. */
export type JutsuSummary = {
  mark: JutsuEffectMark;
  word: string;
  others: JutsuEffectMark[];
};

type EffectDisplay = {
  side: "friend" | "opponent" | "any";
  /** A few characters for a tile; null for effects that do nothing in battle. */
  short: string | null;
  /**
   * The effect as a sentence with `STRENGTH_PLACE` for its strength, by whom it touches if
   * that differs. Without one its explanation is shown.
   */
  says?: string | { you: string; target: string };
} & (
  | { group: JutsuEffectGroup; reason?: undefined }
  /** `reason` says why the type belongs to no group. */
  | { group: null; reason: string }
);

type Receiver = "you" | "ally" | "opponent" | "anyone";

type EffectSource = Pick<Jutsu, "effects" | "target">;
