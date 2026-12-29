import type { Jutsu } from "@/drizzle/schema";
import {
  type ComparedStat,
  costsAtLevel,
  type EffectRow,
  effectRows,
  roundsText,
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
 * What a jutsu does in a few words for a tile: "Damage, Heal", "Damage +2". Different words
 * in the order of the effects, as many as fit, then how many are left; drawbacks come last.
 * Empty when the jutsu does nothing in battle.
 */
export const getJutsuShortLine = (jutsu: EffectSource) => {
  const said = jutsu.effects.flatMap((effect) => {
    const short = displayOf(effect)?.short;
    return short ? [isDrawback(effect, jutsu) ? DRAWBACK : short] : [];
  });
  const words = [
    ...new Set([
      ...said.filter((word) => word !== DRAWBACK),
      ...said.filter((word) => word === DRAWBACK),
    ]),
  ];
  let line = words[0] ?? "";
  let shown = 1;
  for (const word of words.slice(1)) {
    const longer = `${line}, ${word}`;
    if (longer.length > SHORT_LINE_LENGTH) break;
    line = longer;
    shown++;
  }
  return words.length > shown ? `${line} +${words.length - shown}` : line;
};

/**
 * What a jutsu does and costs at one level or at two, as battles apply it: one row for each
 * effect in its own order, then the pools it costs. Without a second level every `to` is
 * null.
 */
export const compareJutsuLevels = (
  jutsu: ComparedJutsu,
  from: number,
  to: number | null,
): JutsuLevelRow[] => {
  const effects = jutsu.effects.flatMap((effect, index): JutsuLevelRow[] => {
    const display = displayOf(effect);
    if (!display?.short) return [];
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
    const label = labelOf(effect, jutsu, display.label ?? display.short);
    return [
      levelRow({
        key: `${effect.type}-${index}`,
        label: now.rounds ? `${label}, ${roundsText(now.rounds)}` : label,
        from: now.amount,
        to: next?.amount ?? null,
        gain: isDrawback(effect, jutsu) ? -growth : growth,
        effect: now,
      }),
    ];
  });
  const costsNow = costsAtLevel(jutsu, from);
  const costsNext = to === null ? null : costsAtLevel(jutsu, to);
  const costs = COSTS.flatMap(({ key, label }) => {
    const cost = costsNow[key];
    if (cost <= 0) return [];
    const next = costsNext?.[key];
    return [
      levelRow({
        key,
        label,
        from: poolCostText(cost),
        to: next === undefined ? null : poolCostText(next),
        gain: cost - (next ?? cost),
      }),
    ];
  });
  return [...effects, ...costs];
};

const levelRow = ({
  gain,
  ...row
}: Omit<JutsuLevelRow, "changed" | "tone"> & {
  /** Positive when the second level is better for the player. */
  gain: number;
}): JutsuLevelRow => {
  const changed = row.to !== null && row.to !== row.from;
  return {
    ...row,
    changed,
    tone: !changed || gain === 0 ? undefined : gain > 0 ? "better" : "worse",
  };
};

const poolCostText = (cost: number) =>
  cost > 0 ? cost.toLocaleString("en-US") : "None";

/** An effect's name with whom it touches, where that is not the obvious side. */
const labelOf = (
  effect: ZodAllTags,
  jutsu: EffectSource,
  label: NonNullable<EffectDisplay["label"]>,
) => {
  const receiver = receiverOf(effect, jutsu);
  if (typeof label !== "string") return receiver === "you" ? label.you : label.target;
  if (!isDrawback(effect, jutsu)) return label;
  if (receiver === "opponent") return `${label} for the opponent`;
  return `${label} on ${receiver === "you" ? "you" : "allies"}`;
};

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
  label?: EffectDisplay["label"],
): EffectDisplay => ({ side: "friend", group, short, label });

/** An effect meant for opponents. */
const opponent = (
  group: JutsuEffectGroup,
  short: string,
  label?: EffectDisplay["label"],
): EffectDisplay => ({ side: "opponent", group, short, label });

/** An effect that serves the player wherever it lands. */
const anywhere = (
  group: JutsuEffectGroup,
  short: string,
  label?: EffectDisplay["label"],
): EffectDisplay => ({ side: "any", group, short, label });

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
  damage: opponent("Damage", "Damage"),
  elementaldamage: opponent("Damage", "Damage", "Elemental damage"),
  onehitkill: opponent("Damage", "One-hit kill"),
  pierce: opponent("Damage", "Pierce", "Piercing damage"),

  absorb: friend("Guard", "Absorb"),
  barrier: anywhere("Guard", "Barrier"),
  cleanse: friend("Guard", "Cleanse"),
  clearprevent: friend("Guard", "Keeps buffs"),
  consume: friend("Guard", "Shield", "Shield from damage dealt"),
  debuffprevent: friend("Guard", "Stops debuffs"),
  decreaseaggro: friend("Guard", "Enmity down"),
  decreasedamagetaken: friend("Guard", "Protects", {
    you: "You take less",
    target: "Target takes less",
  }),
  diffuse: friend("Guard", "Delays damage"),
  finalstand: friend("Guard", "Final stand"),
  heal: friend("Guard", "Heal"),
  immunity: friend("Guard", "Immunity"),
  increaseaggro: friend("Guard", "Enmity up"),
  increaseheal: friend("Guard", "More healing", {
    you: "Your healing up",
    target: "Target heals more",
  }),
  onehitkillprevent: friend("Guard", "Protects", "Stops one-hit kills"),
  parry: friend("Guard", "Parry"),
  reflect: friend("Guard", "Reflect", "Reflect damage"),
  sealprevent: friend("Guard", "Stops seals"),
  shield: friend("Guard", "Shield"),
  siphon: friend("Guard", "Shield", "Shield from damage taken"),
  stealth: friend("Guard", "Stealth"),
  stunprevent: friend("Guard", "Stops stuns"),

  activatesagemode: friend("Boost", "Sage mode"),
  copy: anywhere("Boost", "Copies buffs"),
  curse: friend("Boost", "Curse"),
  decreasecooldown: friend("Boost", "Cooldown down", {
    you: "Your basic cooldowns down",
    target: "Target's basic cooldowns down",
  }),
  decreasepoolcost: friend("Boost", "Lower costs", {
    you: "Your costs down",
    target: "Target's costs down",
  }),
  increasedamagegiven: friend("Boost", "Power up", {
    you: "Your damage up",
    target: "Target deals more",
  }),
  increasemastery: friend("Boost", "Mastery up", {
    you: "Your mastery up",
    target: "Target's mastery up",
  }),
  increasemaxpools: friend("Boost", "Bigger pools", {
    you: "Your pools up",
    target: "Target's pools up",
  }),
  increasepotency: friend("Boost", "Potency up", {
    you: "Your potency up",
    target: "Target's potency up",
  }),
  increaserange: friend("Boost", "Range up", {
    you: "Your basic range up",
    target: "Target's basic range up",
  }),
  increasestat: friend("Boost", "Stats up", {
    you: "Your stats up",
    target: "Target's stats up",
  }),
  injectjutsus: friend("Boost", "Grants jutsu"),
  lifesteal: friend("Boost", "Lifesteal"),
  timedilation: friend("Boost", "Time dilation"),
  vamp: anywhere("Boost", "Vamp"),

  afterburn: opponent("Weaken", "Afterburn"),
  buffprevent: opponent("Weaken", "Stops buffs"),
  cleanseprevent: opponent("Weaken", "Stops cleanse", "Stops cleansing"),
  clear: opponent("Weaken", "Clears buffs"),
  decreasedamagegiven: opponent("Weaken", "Weaker enemy", {
    you: "Your damage down",
    target: "Target deals less",
  }),
  decreaseheal: opponent("Weaken", "Less healing", {
    you: "Your healing down",
    target: "Target heals less",
  }),
  decreasemastery: opponent("Weaken", "Mastery down", {
    you: "Your mastery down",
    target: "Target's mastery down",
  }),
  decreasemaxpools: opponent("Weaken", "Smaller pools", {
    you: "Your pools down",
    target: "Target's pools down",
  }),
  decreasepotency: opponent("Weaken", "Potency down", {
    you: "Your potency down",
    target: "Target's potency down",
  }),
  decreasestat: opponent("Weaken", "Stats down", {
    you: "Your stats down",
    target: "Target's stats down",
  }),
  drain: opponent("Weaken", "Drain"),
  healprevent: opponent("Weaken", "Stops healing"),
  increasecooldown: opponent("Weaken", "Cooldown up", {
    you: "Your basic cooldowns up",
    target: "Target's basic cooldowns up",
  }),
  increasedamagetaken: opponent("Weaken", "Weakens", {
    you: "You take more",
    target: "Target takes more",
  }),
  increasepoolcost: opponent("Weaken", "Higher costs", {
    you: "Your costs up",
    target: "Target's costs up",
  }),
  mirror: anywhere("Weaken", "Mirror", "Mirrors debuffs"),
  poison: opponent("Weaken", "Poison"),
  recoil: opponent("Weaken", "Recoil"),
  seal: opponent("Weaken", "Seal", "Seals bloodline"),
  weakness: opponent("Weaken", "Weakness"),
  wound: opponent("Weaken", "Wound"),

  disarm: opponent("Control", "Disarm"),
  elementalseal: opponent("Control", "Element seal", "Elemental seal"),
  fleeprevent: opponent("Control", "Stops fleeing"),
  moveprevent: opponent("Control", "Holds", "Holds in place"),
  puppet: opponent("Control", "Puppet", "Takes control"),
  redirection: opponent("Control", "Moves target", "Moves the target"),
  stun: opponent("Control", "Stun"),
  summonprevent: opponent("Control", "Stops summons"),
  swap: anywhere("Control", "Swaps places"),
  timecompression: opponent("Control", "Slows", "Time compression"),

  clone: anywhere("Summon", "Clone"),
  summon: anywhere("Summon", "Summon"),

  flee: {
    side: "friend",
    group: null,
    reason: "Leaves the battle instead of changing it",
    short: "Flee",
  },
  move: {
    side: "any",
    group: null,
    reason: "Only changes where the player stands",
    short: "Move",
  },
  rob: {
    side: "opponent",
    group: null,
    reason: "Takes ryo, not strength",
    short: "Robs ryo",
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

/** Stands for every effect that works against the player. */
const DRAWBACK = "Drawback";

/** Characters that fit under a tile beside the count of the rest. */
const SHORT_LINE_LENGTH = 13;

const COSTS = [
  { key: "chakraCost", label: "Chakra cost" },
  { key: "staminaCost", label: "Stamina cost" },
  { key: "healthCost", label: "Health cost" },
] as const;

/** One line of a jutsu's details at one or two levels. */
export type JutsuLevelRow = {
  key: string;
  /** "Piercing damage", "Reflect damage, 2 rounds", "Chakra cost". */
  label: string;
  from: string;
  /** Null when no second level is compared. */
  to: string | null;
  /** The two values read differently. */
  changed: boolean;
  /** Whether a change is good for the player. */
  tone: ComparedStat["tone"];
  /** The effect at the first level, for its explanation with `effectText`; costs have none. */
  effect?: EffectRow;
};

type EffectDisplay = {
  side: "friend" | "opponent" | "any";
  /** A few characters for a tile; null for effects that do nothing in battle. */
  short: string | null;
  /** The name in a table where `short` is too short, by whom it touches if that differs. */
  label?: string | { you: string; target: string };
} & (
  | { group: JutsuEffectGroup; reason?: undefined }
  /** `reason` says why the type belongs to no group. */
  | { group: null; reason: string }
);

type Receiver = "you" | "ally" | "opponent" | "anyone";

type EffectSource = Pick<Jutsu, "effects" | "target">;

type ComparedJutsu = EffectSource & Parameters<typeof costsAtLevel>[0];
