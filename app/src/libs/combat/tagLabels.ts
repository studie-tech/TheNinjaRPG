import type { ZodAllTags } from "@/validators/combat";

/**
 * Lower-case reading names for every tag type, for use inside sentences.
 * Tag types are stored as joined lower-case identifiers ("increasedamagetaken"),
 * which players cannot read in battle logs.
 */
export const TAG_LABELS: Record<ZodAllTags["type"], string> = {
  absorb: "absorb",
  activatesagemode: "activate sage mode",
  afterburn: "afterburn",
  barrier: "barrier",
  buffprevent: "buff prevent",
  cleanse: "cleanse",
  cleanseprevent: "cleanse prevent",
  clear: "clear",
  clearprevent: "clear prevent",
  clone: "clone",
  consume: "consume",
  copy: "copy",
  curse: "curse",
  damage: "damage",
  debuffprevent: "debuff prevent",
  decreaseaggro: "decrease aggro",
  decreasecookingtime: "decrease cooking time",
  decreasecooldown: "decrease cooldown",
  decreasecraftingtime: "decrease crafting time",
  decreasedamagegiven: "decrease damage given",
  decreasedamagetaken: "decrease damage taken",
  decreasefarmingtime: "decrease farming time",
  decreasegatheringtime: "decrease gathering time",
  decreaseheal: "decrease heal",
  decreasemastery: "decrease mastery",
  decreasemaxpools: "decrease max pools",
  decreasepoolcost: "decrease pool cost",
  decreasepotency: "decrease potency",
  decreasestat: "decrease stat",
  diffuse: "diffuse",
  disarm: "disarm",
  drain: "drain",
  elementaldamage: "elemental damage",
  elementalseal: "elemental seal",
  finalstand: "final stand",
  flee: "flee",
  fleeprevent: "flee prevent",
  heal: "heal",
  healprevent: "heal prevent",
  immunity: "immunity",
  increaseaggro: "increase aggro",
  increasecooldown: "increase cooldown",
  increasedamagegiven: "increase damage given",
  increasedamagetaken: "increase damage taken",
  increasegatheringyield: "increase gathering yield",
  increaseheal: "increase heal",
  increasehuntingyield: "increase hunting yield",
  increasejutsuslots: "increase jutsu slots",
  increasemastery: "increase mastery",
  increasemaxpools: "increase max pools",
  increasepetslots: "increase pet slots",
  increasepoolcost: "increase pool cost",
  increasepotency: "increase potency",
  increaserange: "increase range",
  increaseregeneration: "increase regeneration",
  increasestat: "increase stat",
  injectjutsus: "inject jutsus",
  lifesteal: "lifesteal",
  marriageslotincrease: "marriage slot increase",
  mirror: "mirror",
  move: "move",
  moveprevent: "move prevent",
  noncombatconsumereward: "non-combat consume reward",
  noncombatgainskill: "non-combat gain skill",
  noncombatincreasereskins: "non-combat increase reskins",
  noncombatquest: "non-combat quest",
  onehitkill: "one-hit kill",
  onehitkillprevent: "one-hit kill prevent",
  parry: "parry",
  pierce: "pierce",
  poison: "poison",
  puppet: "puppet",
  recoil: "recoil",
  redirection: "redirection",
  reflect: "reflect",
  removebloodline: "remove bloodline",
  repair: "repair",
  rob: "rob",
  robprevent: "rob prevent",
  rollbloodline: "roll bloodline",
  rollsagemode: "roll sage mode",
  seal: "seal",
  sealprevent: "seal prevent",
  shield: "shield",
  siphon: "siphon",
  stealth: "stealth",
  stun: "stun",
  stunprevent: "stun prevent",
  summon: "summon",
  summonprevent: "summon prevent",
  swap: "swap",
  timecompression: "time compression",
  timedilation: "time dilation",
  unknown: "unknown",
  unlockitemvariant: "unlock item variant",
  vamp: "vamp",
  visual: "visual",
  weakness: "weakness",
  wound: "wound",
};

/**
 * Joined tag identifiers that may appear in battle-log text, including the
 * "onehitkill" stem left when " prevention" messages drop a prevent tag's suffix.
 */
const JOINED_TAG_NAMES = new Map(
  Object.entries(TAG_LABELS)
    .flatMap(([type, label]): [string, string][] => [
      [type, label],
      [type.replace(/prevent$/, ""), label.replace(/ prevent$/, "")],
    ])
    .filter(([type, label]) => type !== label),
);
const JOINED_TAG_PATTERN = new RegExp(
  `\\b(${[...JOINED_TAG_NAMES.keys()].sort((a, b) => b.length - a.length).join("|")})\\b`,
  "g",
);

/**
 * Replace joined tag identifiers in a battle-log line with their reading names.
 * Applied when the log is displayed, so lines already saved read the same way.
 */
export const humanizeTagNames = (text: string) =>
  text.replace(JOINED_TAG_PATTERN, (type) => JOINED_TAG_NAMES.get(type) ?? type);
