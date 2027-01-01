import { describe, expect, it } from "bun:test";
import type { AttackTarget } from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { userJutsuToAction } from "@/libs/combat/actions";
import { getEffectPower } from "@/libs/combat/power";
import type { BattleUserJutsu, UserEffect } from "@/libs/combat/types";
import {
  compareJutsuCosts,
  compareJutsuEffects,
  fillJutsuSentence,
  JUTSU_EFFECTS,
  type JutsuEffectRow,
} from "@/libs/jutsuDisplay";
import { tagTypes, type ZodAllTags } from "@/validators/combat";
import { makeCompleteBattle, makeJutsu, makeTag } from "../setup/combat";

const jutsuWith = (
  effects: ZodAllTags[],
  target: AttackTarget = "OPPONENT",
  overrides: Partial<Jutsu> = {},
) => makeJutsu({ effects, target, ...overrides });

type BattleType = keyof typeof JUTSU_EFFECTS;

const valuesOf = (rows: Pick<JutsuEffectRow, "from" | "to" | "tone">[]) =>
  rows.map(({ from, to, tone }) => [from, to, tone]);

/** What stands for each effect of a jutsu, in its own order. */
const marksOf = (jutsu: Parameters<typeof compareJutsuEffects>[0]) =>
  compareJutsuEffects(jutsu, 1, null).map(({ mark }) => mark);

describe("the mark of an effect", () => {
  it("covers every effect type", () => {
    expect(Object.keys(JUTSU_EFFECTS).sort()).toEqual([...tagTypes].sort());
  });

  it.each([
    ["recoil on the opponent", "recoil", "INHERIT", "OPPONENT", "Weaken"],
    ["recoil on yourself", "recoil", "SELF", "OPPONENT", "Drawback"],
    ["recoil of a jutsu used on yourself", "recoil", "INHERIT", "SELF", "Drawback"],
    ["a buff on yourself", "increasestat", "SELF", "OPPONENT", "Boost"],
    ["a buff on an ally", "increasestat", "INHERIT", "ALLY", "Boost"],
    ["a buff on the opponent", "increasestat", "INHERIT", "OPPONENT", "Drawback"],
    ["a buff on anyone", "increasestat", "INHERIT", "OTHER_USER", "Boost"],
    ["a debuff on anyone", "decreasestat", "INHERIT", "CHARACTER", "Weaken"],
    ["damage to yourself", "damage", "SELF", "OPPONENT", "Drawback"],
    ["damage on the ground", "damage", "INHERIT", "EMPTY_GROUND", "Damage"],
    ["a summon", "summon", "INHERIT", "EMPTY_GROUND", "Summon"],
  ] as const)("reads %s", (_name, type, target, jutsuTarget, mark) => {
    const effect = makeTag(type, { target });
    expect(marksOf(jutsuWith([effect], jutsuTarget))).toEqual([mark]);
  });

  it.each([
    ["with damage", "damage", undefined, "OTHER_USER", true],
    ["with a harm for enemies only", "clear", "ENEMIES", "OTHER_USER", true],
    ["for any character", "damage", undefined, "CHARACTER", true],
    ["with a harm that does nothing", "stun", undefined, "OTHER_USER", false],
    ["with another buff", "heal", undefined, "OTHER_USER", false],
    ["for an ally", "damage", undefined, "ALLY", false],
    ["on the ground", "damage", "ENEMIES", "GROUND", false],
  ] as const)(
    "tells whether a buff on the target %s is a drawback",
    (_name, type, friendlyFire, target, isDrawback) => {
      const buff = makeTag("increasedamagegiven", { power: 10, powerPerLevel: 1 });
      const other = makeTag(type, { friendlyFire, target: "INHERIT", rounds: 0 });
      const jutsu = jutsuWith([buff, other], target);
      const [row] = compareJutsuEffects(jutsu, 1, 2);
      expect(row).toMatchObject(
        isDrawback
          ? { mark: "Drawback", tone: "worse" }
          : { mark: "Boost", tone: "better" },
      );
    },
  );

  it("keeps a buff on the player beside a harm for the target", () => {
    const own = makeTag("increasestat", { target: "SELF" });
    const jutsu = jutsuWith([own, makeTag("damage")], "OTHER_USER");
    expect(marksOf(jutsu)).toEqual(["Boost", "Damage"]);
    // What the player suffers does not make the target an opponent.
    const recoil = makeTag("recoil", { target: "SELF", rounds: 2 });
    const given = makeTag("increasestat", { target: "INHERIT" });
    expect(marksOf(jutsuWith([recoil, given], "OTHER_USER"))).toEqual([
      "Drawback",
      "Boost",
    ]);
  });

  it("follows who an area effect spares", () => {
    const onGround = (friendlyFire: "ENEMIES" | "FRIENDLY") =>
      marksOf(jutsuWith([makeTag("increaseheal", { friendlyFire })], "EMPTY_GROUND"));
    expect(onGround("FRIENDLY")).toEqual(["Guard"]);
    expect(onGround("ENEMIES")).toEqual(["Drawback"]);
    // Summons carry the setting for what they do, not for whom they help.
    const summon = makeTag("summon", { friendlyFire: "ENEMIES" });
    expect(marksOf(jutsuWith([summon], "EMPTY_GROUND"))).toEqual(["Summon"]);
  });

  it("puts each type in its group", () => {
    const groups = ["Damage", "Guard", "Boost", "Weaken", "Control", "Summon"];
    const types = groups.map((group) =>
      Object.entries(JUTSU_EFFECTS)
        .flatMap(([type, display]) => (display.group === group ? [type] : []))
        .sort()
        .join(" "),
    );
    expect(types).toEqual([
      "damage elementaldamage onehitkill pierce",
      "absorb barrier cleanse clearprevent consume debuffprevent decreaseaggro decreasedamagetaken diffuse finalstand heal immunity increaseaggro increaseheal onehitkillprevent parry reflect sealprevent shield siphon stealth stunprevent",
      "activatesagemode copy curse decreasecooldown decreasepoolcost increasedamagegiven increasemastery increasemaxpools increasepotency increaserange increasestat injectjutsus lifesteal timedilation vamp",
      "afterburn buffprevent cleanseprevent clear decreasedamagegiven decreaseheal decreasemastery decreasemaxpools decreasepotency decreasestat drain healprevent increasecooldown increasedamagetaken increasepoolcost mirror poison recoil seal weakness wound",
      "disarm elementalseal fleeprevent moveprevent puppet redirection stun summonprevent swap timecompression",
      "clone summon",
    ]);
  });

  it("knows on which side each type is a drawback", () => {
    const drawbacks = (target: "SELF" | "INHERIT") =>
      Object.keys(SENTENCES)
        .filter((type) => {
          const effect = makeTag(type as BattleType, { target } as never) as ZodAllTags;
          return (
            compareJutsuEffects(jutsuWith([effect]), 1, null)[0]?.mark === "Drawback"
          );
        })
        .sort()
        .join(" ");
    expect(drawbacks("SELF")).toBe(
      "afterburn buffprevent cleanseprevent clear damage decreasedamagegiven decreaseheal decreasemastery decreasemaxpools decreasepotency decreasestat disarm drain elementaldamage elementalseal fleeprevent healprevent increasecooldown increasedamagetaken increasepoolcost moveprevent onehitkill pierce poison puppet recoil redirection rob seal stun summonprevent timecompression weakness wound",
    );
    expect(drawbacks("INHERIT")).toBe(
      "absorb activatesagemode cleanse clearprevent curse debuffprevent decreaseaggro decreasecooldown decreasedamagetaken decreasepoolcost diffuse finalstand flee heal immunity increaseaggro increasedamagegiven increaseheal increasemastery increasemaxpools increasepotency increaserange increasestat injectjutsus lifesteal onehitkillprevent parry reflect robprevent sealprevent shield siphon stealth stunprevent timedilation",
    );
  });

  it("ignores stored effects of an unknown type", () => {
    const unknown = { type: "gone" } as unknown as ZodAllTags;
    const jutsu = jutsuWith([unknown, makeTag("damage")]);
    expect(marksOf(jutsu)).toEqual(["Damage"]);
    expect(compareJutsuEffects(jutsu, 1, 2)).toHaveLength(1);
  });
});

/** What each type says on the player and on a target, with the fields its words need. */
const SENTENCES: Partial<
  Record<BattleType, [you: string, target: string, fields?: Record<string, unknown>]>
> = {
  damage: [
    "Deals damage to you with {n} power",
    "Deals damage with {n} power",
    { calculation: "formula" },
  ],
  elementaldamage: [
    "Deals elemental damage to you with {n} power",
    "Deals elemental damage with {n} power",
    { calculation: "formula" },
  ],
  onehitkill: [
    "{n} chance to defeat you at once",
    "{n} chance to defeat the target at once",
  ],
  pierce: [
    "Deals {n} piercing damage to you",
    "Deals {n} piercing damage",
    { calculation: "static" },
  ],
  absorb: [
    "You recover {n} of the damage you take as health",
    "The target recovers {n} of the damage they take as health",
  ],
  barrier: ["Raises a barrier of level {n}", "Raises a barrier of level {n}"],
  cleanse: [
    "{n} chance to remove negative effects from you",
    "{n} chance to remove negative effects from the target",
  ],
  clearprevent: [
    "{n} chance that your buffs cannot be cleared",
    "{n} chance that the target's buffs cannot be cleared",
  ],
  consume: [
    "Turns {n} of the damage you deal into a shield",
    "Turns {n} of the damage you deal into a shield",
  ],
  debuffprevent: [
    "{n} chance that new debuffs fail on you",
    "{n} chance that new debuffs fail on the target",
  ],
  decreaseaggro: [
    "The damage you deal creates {n} less enmity",
    "The damage the target deals creates {n} less enmity",
    { aggroMode: "GENERATION" },
  ],
  decreasedamagetaken: ["You take {n} less damage", "The target takes {n} less damage"],
  diffuse: [
    "Puts off {n} of the damage you take",
    "Puts off {n} of the damage the target takes",
  ],
  finalstand: [
    "{n} chance that you cannot fall below 1 health",
    "{n} chance that the target cannot fall below 1 health",
  ],
  heal: [
    "You recover {n} health",
    "The target recovers {n} health",
    { calculation: "static" },
  ],
  immunity: [
    "New stun prevention has no effect on you",
    "New stun prevention has no effect on the target",
    { blocks: "stunprevent" },
  ],
  increaseaggro: [
    "Raises your enmity by {n}",
    "Raises the target's enmity by {n}",
    { aggroMode: "ENMITY" },
  ],
  increaseheal: ["You heal for {n} more", "The target heals for {n} more"],
  onehitkillprevent: [
    "{n} chance that you cannot be killed in one hit",
    "{n} chance that the target cannot be killed in one hit",
  ],
  parry: [
    "You avoid {n} of the damage you take and send it back",
    "The target avoids {n} of the damage they take and sends it back",
  ],
  reflect: [
    "Sends back {n} of the damage you take",
    "Sends back {n} of the damage the target takes",
  ],
  sealprevent: [
    "{n} chance that your bloodline cannot be sealed",
    "{n} chance that the target's bloodline cannot be sealed",
  ],
  shield: ["{n} chance to give you a shield", "{n} chance to give the target a shield"],
  siphon: [
    "Turns {n} of the damage you take into a shield",
    "Turns {n} of the damage the target takes into a shield",
  ],
  stealth: ["{n} chance to hide you", "{n} chance to hide the target"],
  stunprevent: [
    "{n} chance that you cannot be stunned",
    "{n} chance that the target cannot be stunned",
  ],
  activatesagemode: ["Puts you in sage mode", "Puts you in sage mode"],
  copy: [
    "{n} chance to copy up to 4 of the target's buffs to yourself",
    "{n} chance to copy up to 4 of the target's buffs to yourself",
  ],
  curse: [
    "Stores {n} of the damage you deal and take, and heals half of it at the end",
    "Stores {n} of the damage the target deals and takes, and heals half of it at the end",
  ],
  decreasecooldown: [
    "Lowers your clear cooldown by {n}",
    "Lowers the target's clear cooldown by {n}",
    { actionsAffected: ["clear"] },
  ],
  decreasepoolcost: [
    "Your actions cost {n} less chakra",
    "The target's actions cost {n} less chakra",
    { poolsAffected: ["Chakra"] },
  ],
  increasedamagegiven: ["You deal {n} more damage", "The target deals {n} more damage"],
  increasemastery: [
    "Raises your Ninjutsu and Taijutsu mastery by {n}",
    "Raises the target's Ninjutsu and Taijutsu mastery by {n}",
    { masteryTypes: ["Ninjutsu", "Taijutsu"] },
  ],
  increasemaxpools: [
    "Raises your maximum health by {n}",
    "Raises the target's maximum health by {n}",
  ],
  increasepotency: [
    "Strengthens damage effects of your jutsu by {n} power",
    "Strengthens damage effects of the target's jutsu by {n} power",
    { affectedTag: ["damage"] },
  ],
  increaserange: [
    "Raises your basic attack and move range by {n}",
    "Raises the target's basic attack and move range by {n}",
    { actionsAffected: ["basicAttack", "move"] },
  ],
  increasestat: [
    "Raises your offence and Speed by {n}",
    "Raises the target's offence and Speed by {n}",
    { direction: "offence", generalTypes: ["Speed"] },
  ],
  injectjutsus: [
    "Gives you 2 more jutsu to use",
    "Gives the target 2 more jutsu to use",
    { jutsuIds: ["a", "b"] },
  ],
  lifesteal: [
    "You heal for {n} of the damage you deal",
    "The target heals for {n} of the damage they deal",
  ],
  timedilation: [
    "{n} chance that your jutsu cost 10 AP less",
    "{n} chance that the target's jutsu cost 10 AP less",
  ],
  vamp: [
    "Heals you for {n} of the damage it deals",
    "Heals you for {n} of the damage it deals",
  ],
  afterburn: [
    "You take {n} of incoming damage again as afterburn",
    "The target takes {n} of incoming damage again as afterburn",
  ],
  buffprevent: [
    "{n} chance that new buffs fail on you",
    "{n} chance that new buffs fail on the target",
  ],
  cleanseprevent: [
    "{n} chance that you cannot be cleansed",
    "{n} chance that the target cannot be cleansed",
  ],
  clear: ["{n} chance to clear your buffs", "{n} chance to clear the target's buffs"],
  decreasedamagegiven: ["You deal {n} less damage", "The target deals {n} less damage"],
  decreaseheal: ["You heal for {n} less", "The target heals for {n} less"],
  decreasemastery: [
    "Lowers your Sage mastery by {n}",
    "Lowers the target's Sage mastery by {n}",
    { masteryTypes: ["Sage"] },
  ],
  decreasemaxpools: [
    "Lowers your maximum chakra and stamina by {n}",
    "Lowers the target's maximum chakra and stamina by {n}",
    { poolsAffected: ["Chakra", "Stamina"] },
  ],
  decreasepotency: [
    "Weakens most effects of your jutsu by {n} power",
    "Weakens most effects of the target's jutsu by {n} power",
    { affectedTag: ["all"] },
  ],
  decreasestat: [
    "Lowers your defence and two main generals by {n}",
    "Lowers the target's defence and two main generals by {n}",
    { direction: "defence", generalTypes: ["Highest"] },
  ],
  drain: [
    "You lose {n} of your maximum chakra",
    "The target loses {n} of their maximum chakra",
    { poolsAffected: ["Chakra"], calculation: "percentage" },
  ],
  healprevent: [
    "{n} chance that new healing fails on you",
    "{n} chance that new healing fails on the target",
  ],
  increasecooldown: [
    "Raises your basic attack cooldown by {n}",
    "Raises the target's basic attack cooldown by {n}",
    { actionsAffected: ["basicAttack"] },
  ],
  increasedamagetaken: ["You take {n} more damage", "The target takes {n} more damage"],
  increasepoolcost: [
    "Your actions cost {n} more chakra and stamina",
    "The target's actions cost {n} more chakra and stamina",
    { poolsAffected: ["Stamina", "Chakra"] },
  ],
  mirror: [
    "{n} chance to copy up to 4 of your debuffs to the target",
    "{n} chance to copy up to 4 of your debuffs to the target",
  ],
  poison: [
    "You take {n} of the chakra and stamina you spend as damage",
    "The target takes {n} of the chakra and stamina they spend as damage",
  ],
  recoil: [
    "You take {n} of your own damage",
    "The target takes {n} of their own damage",
  ],
  seal: [
    "{n} chance to seal your bloodline",
    "{n} chance to seal the target's bloodline",
  ],
  weakness: [
    "{n} chance that certain hits deal you 2 times the damage",
    "{n} chance that certain hits deal the target 2 times the damage",
    { dmgModifier: 2 },
  ],
  wound: [
    "You take {n} of this jutsu's damage again",
    "The target takes {n} of this jutsu's damage again",
  ],
  disarm: ["{n} chance to disarm you", "{n} chance to disarm the target"],
  elementalseal: [
    "{n} chance that you cannot use elemental jutsu that cost 60 AP",
    "{n} chance that the target cannot use elemental jutsu that cost 60 AP",
  ],
  fleeprevent: [
    "{n} chance that you cannot flee",
    "{n} chance that the target cannot flee",
  ],
  moveprevent: [
    "{n} chance to hold you in place",
    "{n} chance to hold the target in place",
  ],
  puppet: [
    "{n} chance to take control of you",
    "{n} chance to take control of the target",
  ],
  redirection: [
    "Pulls the target closer by up to {n} tiles",
    "Pulls the target closer by up to {n} tiles",
  ],
  stun: [
    "{n} chance to stun you",
    "{n} chance to stun the target",
    { apReduction: 20 },
  ],
  summonprevent: [
    "{n} chance that you cannot summon",
    "{n} chance that the target cannot summon",
  ],
  swap: [
    "{n} chance to swap places with the target",
    "{n} chance to swap places with the target",
  ],
  timecompression: [
    "{n} chance that your jutsu cost 10 AP more",
    "{n} chance that the target's jutsu cost 10 AP more",
  ],
  clone: [
    "Creates a clone with {n} of your stats",
    "Creates a clone with {n} of your stats",
  ],
  summon: [
    "Summons an ally with {n} of its own stats",
    "Summons an ally with {n} of its own stats",
  ],
  flee: [
    "{n} chance to leave the battle",
    "{n} chance that the target leaves the battle",
  ],
  move: ["Moves you across the battlefield", "Moves you across the battlefield"],
  rob: ["{n} chance to rob your ryo", "{n} chance to rob the target's ryo"],
  robprevent: [
    "{n} chance that you cannot be robbed",
    "{n} chance that the target cannot be robbed",
  ],
};

/** The same types with other fields, where those change the words. */
const VARIANTS: [BattleType, Record<string, unknown>, string][] = [
  ["damage", { calculation: "static" }, "Deals {n} damage"],
  ["elementaldamage", { calculation: "static" }, "Deals {n} elemental damage"],
  ["pierce", { calculation: "formula" }, "Deals piercing damage with {n} power"],
  [
    "increaseaggro",
    { aggroMode: "GENERATION" },
    "The damage the target deals creates {n} more enmity",
  ],
  ["decreaseaggro", { aggroMode: "ENMITY" }, "Lowers the target's enmity by {n}"],
  ["redirection", { direction: "push" }, "Pushes the target away by up to {n} tiles"],
  [
    "heal",
    { calculation: "percentage", poolsAffected: ["Stamina", "Health"] },
    "The target recovers {n} of their maximum health and stamina",
  ],
  [
    "heal",
    { calculation: "static", poolsAffected: ["Stamina", "Health"] },
    "The target recovers {n} each of health and stamina",
  ],
  [
    "drain",
    { calculation: "static", poolsAffected: ["Health"] },
    "The target loses {n} health",
  ],
  [
    "absorb",
    { poolsAffected: ["Chakra", "Stamina"] },
    "The target recovers {n} of the damage they take, split into chakra and stamina",
  ],
  [
    "increasestat",
    { direction: "both", generalTypes: [] },
    "Raises the target's offence and defence by {n}",
  ],
  [
    "increasestat",
    {
      direction: "none",
      generalTypes: ["Willpower", "Strength", "Speed", "Intelligence"],
    },
    "Raises the target's generals by {n}",
  ],
  [
    "decreasestat",
    { direction: "both", generalTypes: ["Speed", "Highest"] },
    "Lowers the target's offence, defence, Speed, and two main generals by {n}",
  ],
  [
    "decreasestat",
    {
      direction: "offence",
      generalTypes: ["Strength", "Highest", "Intelligence", "Willpower", "Speed"],
    },
    "Lowers the target's offence and generals by {n}, the two main ones twice",
  ],
  [
    "increasepotency",
    { affectedTag: ["damage"], affectedElements: ["Fire"], calculation: "percentage" },
    "Strengthens damage effects of the target's Fire jutsu by {n}",
  ],
  ["increasepoolcost", { poolsAffected: [] }, "Does nothing in battle"],
  ["weakness", { dmgModifier: 1 }, "Does nothing in battle"],
  ["injectjutsus", { jutsuIds: [] }, "Does nothing in battle"],
];

describe("the sentences of the effects", () => {
  const sentenceWith = (
    type: BattleType,
    fields: Record<string, unknown>,
    target: "SELF" | "INHERIT",
  ) => {
    const effect = makeTag(type, { ...fields, target } as never) as ZodAllTags;
    return compareJutsuEffects(jutsuWith([effect]), 1, null)[0]?.sentence;
  };

  it("cover every type that does something in battle", () => {
    const inBattle = tagTypes.filter(
      (type) => !JUTSU_EFFECTS[type as BattleType].isOutsideBattle,
    );
    expect(Object.keys(SENTENCES).sort()).toEqual([...inBattle].sort());
  });

  it.each(Object.entries(SENTENCES))("%s", (type, [you, target, fields = {}]) => {
    expect(sentenceWith(type as BattleType, fields, "SELF")).toBe(you);
    expect(sentenceWith(type as BattleType, fields, "INHERIT")).toBe(target);
  });

  it.each(VARIANTS)("%s with %j", (type, fields, sentence) => {
    expect(sentenceWith(type, fields, "INHERIT")).toBe(sentence);
  });

  it("name whom an effect on the ground takes", () => {
    const rowFor = (friendlyFire: "ALL" | "FRIENDLY" | "ENEMIES" | undefined) => {
      const effect = makeTag("decreasestat", {
        direction: "offence",
        generalTypes: [],
        friendlyFire,
        rounds: 1,
      });
      return compareJutsuEffects(jutsuWith([effect], "GROUND"), 1, null)[0];
    };
    expect(rowFor("FRIENDLY")?.sentence).toBe("Lowers each ally's offence by {n}");
    expect(rowFor("FRIENDLY")?.facts).toContain("You count as an ally");
    expect(rowFor("ENEMIES")?.sentence).toBe("Lowers each opponent's offence by {n}");
    expect(rowFor("ENEMIES")?.facts).not.toContain("You count as an ally");
    for (const friendlyFire of ["ALL", undefined] as const)
      expect(rowFor(friendlyFire)?.sentence).toBe("Lowers everyone's offence by {n}");
    expect(rowFor("ALL")?.notes).toEqual([
      "Current round and the next, on the tiles it hits",
    ]);
  });

  it("explain the main generals once, where they come first", () => {
    const damage = makeTag("damage", {
      calculation: "formula",
      generalTypes: ["Highest"],
      powerPerLevel: 0,
    });
    const idle = makeTag("increasestat", { generalTypes: ["Highest"], rounds: 0 });
    const rows = compareJutsuEffects(
      // The first names them as well, but does nothing.
      jutsuWith([idle, damage, { ...damage }]),
      1,
      null,
    );
    expect(rows.map(({ facts }) => facts)).toEqual([
      [],
      [
        "Main generals are the two picked in the battle settings. An empty pick takes the highest one left",
      ],
      [],
    ]);
  });

  it("take in the strength of their level", () => {
    const effect = makeTag("decreasedamagetaken", {
      target: "SELF",
      power: 20,
      powerPerLevel: 1,
    });
    const [row] = compareJutsuEffects(jutsuWith([effect]), 5, null);
    expect(row && fillJutsuSentence(row)).toBe("You take 25% less damage");
  });

  it("offer no better level and nothing more to say for an effect that does nothing", () => {
    const [stun, stat] = compareJutsuEffects(
      jutsuWith([
        makeTag("stun", { power: 1, powerPerLevel: 1, rounds: 0 }),
        makeTag("increasestat", { direction: "none", powerPerLevel: 1, rounds: 2 }),
      ]),
      1,
      5,
    );
    expect(stun).toMatchObject({
      sentence: "{n} chance to stun the target",
      notes: ["Does nothing, as it has no duration"],
      facts: [],
      changed: false,
    });
    expect(stat).toMatchObject({
      sentence: "Does nothing in battle",
      notes: [],
      changed: false,
    });
  });

  it("name the damage a modifier is limited to", () => {
    const [row] = compareJutsuEffects(
      jutsuWith([
        makeTag("increasedamagetaken", { elements: ["Fire", "None"], rounds: 2 }),
      ]),
      1,
      null,
    );
    expect(row?.notes).toEqual([
      "Starts next round, lasts 2 rounds",
      "Only Fire and non-elemental damage",
    ]);
  });

  it("put what battles multiply damage with into the number and its growth", () => {
    const strong = { power: 33, powerPerLevel: 0.4, elements: [], generalTypes: [] };
    const [hit, burn] = compareJutsuEffects(
      jutsuWith([
        makeTag("damage", {
          ...strong,
          calculation: "formula",
          dmgModifier: 1.4,
          rounds: 0,
        }),
        makeTag("damage", {
          ...strong,
          calculation: "formula",
          residualModifier: 0.7,
          rounds: 3,
        }),
      ]),
      1,
      2,
    );
    expect(hit).toMatchObject({ from: "46.8", to: "47.3", tone: "better", notes: [] });
    expect(hit?.facts.slice(0, 2)).toEqual([
      "33.4 power \u00d7 140%",
      "+0.56 per level",
    ]);
    expect(burn).toMatchObject({
      sentence: "Deals damage with {n} power each round",
      from: "23.4",
      notes: ["Starts next round, lasts 3 rounds"],
    });
  });

  it("multiplies a share of health only after its limit, as battles do", () => {
    const share = { calculation: "percentage", power: 80, dmgModifier: 1.4, rounds: 0 };
    const [hit] = compareJutsuEffects(
      jutsuWith([makeTag("damage", { ...share, powerPerLevel: 0 } as never)]),
      1,
      null,
    );
    expect(hit?.from).toBe("112");
  });

  it.each([
    ["damage", {}, [true, true]],
    ["damage", { allowBloodlineDamageIncrease: false }, [false, true]],
    ["damage", { allowBloodlineDamageDecrease: false }, [true, false]],
    // Battles add piercing damage after all that bloodlines change.
    ["pierce", {}, [false, false]],
    ["heal", {}, []],
  ] as const)("tells what bloodlines do to %s with %j", (type, fields, allowed) => {
    const [row] = compareJutsuEffects(
      jutsuWith([makeTag(type, fields as never)]),
      1,
      null,
    );
    const bloodline = row?.flags.filter(({ label }) => label.startsWith("Bloodline"));
    expect(bloodline?.map(({ isOn }) => isOn)).toEqual([...allowed]);
  });

  it.each([
    ["SELF", undefined, "You lose 20 AP"],
    ["OPPONENT", undefined, "The target loses 20 AP"],
    ["GROUND", "ENEMIES", "Each opponent loses 20 AP"],
    ["GROUND", undefined, "Everyone loses 20 AP"],
  ] as const)(
    "say who loses action points on %s, sparing %s",
    (target, friendlyFire, note) => {
      const stun = makeTag("stun", { apReduction: 20, rounds: 1, friendlyFire });
      const [row] = compareJutsuEffects(jutsuWith([stun], target), 1, null);
      expect(row?.notes[0]).toBe(note);
    },
  );

  it("names the element of damage only where the jutsu has more than that one", () => {
    const water = makeTag("damage", {
      elements: ["Water"],
      generalTypes: [],
      rounds: 0,
    });
    const plain = makeTag("damage", { elements: [], generalTypes: [], rounds: 0 });
    const notes = (effects: ZodAllTags[], elementClassification?: "Fire" | "Water") =>
      compareJutsuEffects(
        { ...jutsuWith(effects), elementClassification: elementClassification ?? null },
        1,
        null,
      ).map((row) => row.notes);
    expect(notes([water], "Water")).toEqual([[]]);
    expect(notes([water], "Fire")).toEqual([["Water"]]);
    expect(notes([water, plain])).toEqual([["Water"], []]);
  });

  it("note the element, what damage follows and what is held beside the strength", () => {
    const [damage] = compareJutsuEffects(
      jutsuWith([
        makeTag("damage", {
          calculation: "formula",
          elements: ["Water", "Fire", "None"],
          generalTypes: ["Strength", "Speed"],
          rounds: 1,
        }),
      ]),
      1,
      null,
    );
    expect(damage?.notes).toEqual([
      "In the next round",
      "Water, Fire",
      "Scales with Strength and Speed",
    ]);
    const [stun] = compareJutsuEffects(
      jutsuWith([
        makeTag("stun", {
          power: 99.5,
          powerPerLevel: 0.5,
          apReduction: 20,
          rounds: 1,
        }),
      ]),
      10,
      11,
    );
    // Battles cap a chance at 100%.
    expect(stun).toMatchObject({
      from: "100%",
      to: "100%",
      changed: false,
      notes: ["The target loses 20 AP", "Only next round"],
    });
  });
});

describe("comparing two levels", () => {
  const thunderboltSpear = jutsuWith(
    [
      makeTag("pierce", { power: 38, powerPerLevel: 0.4, rounds: 0 }),
      makeTag("reflect", {
        power: 25,
        powerPerLevel: 0.4,
        rounds: 2,
        target: "SELF",
      }),
    ],
    "OPPONENT",
    { chakraCost: 350, chakraCostReducePerLvl: 10, staminaCost: 80 },
  );

  it("lists effects and costs with the value at both levels", () => {
    expect(valuesOf(compareJutsuEffects(thunderboltSpear, 2, 4))).toEqual([
      ["38.8", "39.6", "better"],
      ["25.8%", "26.6%", "better"],
    ]);
    expect(compareJutsuCosts(thunderboltSpear, 2, 4)).toMatchObject([
      { label: "Chakra", from: "330", to: "310", changed: true, tone: "better" },
      { label: "Stamina", from: "80", to: "80", changed: false, tone: undefined },
    ]);
  });

  it("tells the way of a number apart from whether that serves the player", () => {
    const recoil = makeTag("recoil", {
      power: 10,
      powerPerLevel: 1,
      rounds: 2,
      target: "SELF",
    });
    const ways = [
      ...compareJutsuEffects(thunderboltSpear, 2, 4),
      ...compareJutsuEffects(jutsuWith([recoil], "OPPONENT"), 2, 4),
      ...compareJutsuCosts(thunderboltSpear, 2, 4),
    ].map(({ way, tone }) => [way, tone]);
    expect(ways).toEqual([
      ["up", "better"],
      ["up", "better"],
      ["up", "worse"],
      ["down", "better"],
      [undefined, undefined],
    ]);
  });

  it("shows one level alone when there is nothing to compare with", () => {
    const rows = [
      ...compareJutsuEffects(thunderboltSpear, 25, null),
      ...compareJutsuCosts(thunderboltSpear, 25, null),
    ];
    expect(rows.map(({ from, to, changed }) => [from, to, changed])).toEqual([
      ["48", null, false],
      ["35%", null, false],
      ["100", null, false],
      ["80", null, false],
    ]);
  });

  it("gives every row its own key and its type", () => {
    const twice = jutsuWith([makeTag("damage"), makeTag("damage")]);
    const rows = compareJutsuEffects(twice, 3, 4);
    expect(new Set(rows.map(({ key }) => key)).size).toBe(2);
    const [pierce] = compareJutsuEffects(thunderboltSpear, 2, 4);
    expect(pierce).toMatchObject({ type: "pierce", from: "38.8" });
  });

  it("calls growth worse where the effect works against the player", () => {
    const jutsu = jutsuWith([
      makeTag("recoil", { power: 10, powerPerLevel: 0.5, target: "SELF", rounds: 2 }),
      makeTag("buffprevent", { power: 70, powerPerLevel: 1, target: "SELF" }),
    ]);
    expect(valuesOf(compareJutsuEffects(jutsu, 1, 3))).toEqual([
      ["10.5%", "11.5%", "worse"],
      ["71%", "73%", "worse"],
    ]);
  });

  it("writes numbers one way, whatever the browser's language", () => {
    const original = Number.prototype.toLocaleString;
    Number.prototype.toLocaleString = function (locale = "de-DE", options) {
      return original.call(this, locale, options);
    };
    try {
      const jutsu = jutsuWith(
        [makeTag("shield", { power: 20.5, powerPerLevel: 0, health: 1500 })],
        "SELF",
        { chakraCost: 1200, chakraCostReducePerLvl: 0 },
      );
      const [shield] = compareJutsuEffects(jutsu, 1, 2);
      const texts = [
        shield?.from,
        ...(shield?.notes ?? []),
        ...compareJutsuCosts(jutsu, 1, 2).flatMap(({ from, to }) => [from, to]),
      ];
      expect(texts.join(" ")).toContain("1,500 health");
      expect(texts).toContain("1,200");
      expect(texts.join(" ")).not.toMatch(/1\.[25]00|20,5/);
    } finally {
      Number.prototype.toLocaleString = original;
    }
  });

  it("leaves out costs of zero and names a cost its level has used up", () => {
    const jutsu = jutsuWith([], "OPPONENT", {
      chakraCost: 20,
      chakraCostReducePerLvl: 10,
      healthCost: 1200,
    });
    expect(valuesOf(compareJutsuCosts(jutsu, 1, 2))).toEqual([
      ["10", "None", "better"],
      ["1,200", "1,200", undefined],
    ]);
    expect(compareJutsuCosts(jutsu, 2, 3).map(({ label }) => label)).toEqual([
      "Health",
    ]);
  });

  it("agrees with the power and pool costs of a battle at each level", () => {
    const jutsu = makeJutsu({
      target: "OPPONENT",
      effects: thunderboltSpear.effects,
      chakraCost: 350,
      chakraCostReducePerLvl: 12.5,
      staminaCost: 90,
      staminaCostReducePerLvl: 5,
      healthCost: 40,
      healthCostReducePerLvl: 1,
    });
    const battle = makeCompleteBattle({});
    battle.extraState.jutsus = { [jutsu.id]: jutsu };
    for (const level of [1, 7, 20, 25]) {
      const action = userJutsuToAction(
        { jutsuId: jutsu.id, level } as unknown as BattleUserJutsu,
        battle,
      );
      const powers = jutsu.effects.map((effect) =>
        getEffectPower({ ...effect, level } as unknown as UserEffect),
      );
      const shown = [
        ...compareJutsuEffects(jutsu, level, null),
        ...compareJutsuCosts(jutsu, level, null),
      ].map(({ from }) => (from === "None" ? 0 : Number.parseFloat(from)));
      const costs = [action.chakraCost, action.staminaCost, action.healthCost];
      const expected = [...powers, ...costs.filter((cost) => cost > 0)];
      expect(shown).toHaveLength(expected.length);
      shown.forEach((value, index) => {
        expect(value).toBeCloseTo(expected[index] ?? Number.NaN, 2);
      });
    }
  });
});
