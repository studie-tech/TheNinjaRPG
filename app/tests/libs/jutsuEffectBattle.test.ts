import { describe, expect, it, vi } from "bun:test";
import type { AttackTarget } from "@/drizzle/constants";
import {
  getActionPointCost,
  getActiveBasicActions,
  insertAction,
} from "@/libs/combat/actions";
import { applyEffects } from "@/libs/combat/process";
import { isActorPuppeted } from "@/libs/combat/puppet";
import { adjustStats } from "@/libs/combat/tags";
import { alignBattle, calcApReduction } from "@/libs/combat/turn";
import type {
  BattleUserState,
  CombatAction,
  CompleteBattle,
} from "@/libs/combat/types";
import {
  calcPoolCost,
  getActiveSealEffects,
  getActiveTargetEffects,
  getBattleGrid,
  getEffectiveMaxPool,
  getUserElementalSeal,
  isUserDisarmed,
  isUserImmobilized,
  isUserStealthed,
  isUserSummonPrevented,
  syncPoolAdjustments,
} from "@/libs/combat/util";
import {
  compareJutsuEffects,
  fillJutsuSentence,
  JUTSU_EFFECTS,
} from "@/libs/jutsuDisplay";
import { PreventTagTypes, type ZodAllTags } from "@/validators/combat";
import {
  flatCombatStats,
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
  makeJutsu,
  makeTag,
} from "../setup/combat";
import { makeSummonTemplate, TIGER } from "./combat/helpers/summon";

type TagType = keyof typeof JUTSU_EFFECTS;
type Place = "fighter" | "ground";

const ATTACKER = { longitude: 2, latitude: 2 };
const DEFENDER = { longitude: 3, latitude: 2 };

const fighters = () =>
  (["attacker", "defender"] as const).map((id) =>
    makeBattleUser(id, {
      ...flatCombatStats(100),
      ...(id === "attacker" ? ATTACKER : DEFENDER),
      curHealth: 5000,
      maxHealth: 9000,
      curChakra: 5000,
      maxChakra: 8000,
      curStamina: 5000,
      maxStamina: 7000,
      enmity: 100,
      money: 1000,
    }),
  );

const makeBattle = (usersState = fighters()) =>
  makeCompleteBattle({
    round: 2,
    width: 7,
    height: 5,
    createdAt: new Date(0),
    usersState,
  });

const GRID = getBattleGrid(20, makeBattle());

const cast = (
  battle: CompleteBattle,
  effects: ZodAllTags[],
  overrides: Partial<CombatAction> = {},
  actorId = "attacker",
) => {
  const action = makeCombatAction({
    type: "jutsu",
    target: "OPPONENT",
    range: 3,
    level: 0,
    effects,
    ...overrides,
  });
  const at =
    (action.target === "SELF") === (actorId === "attacker") ? ATTACKER : DEFENDER;
  expect(insertAction({ battle, action, actorId, ...at, grid: GRID })).toBe(true);
  return applyEffects(battle, actorId, action);
};

/** The battle at the start of the next round. */
const nextRound = (battle: CompleteBattle) => {
  const { round } = battle;
  // Control of a puppet is a phase of its own before the round can end.
  for (let turn = 0; turn < 3 && battle.round === round; turn += 1) {
    for (const user of battle.usersState) {
      user.actionPoints = 0;
      user.round = round;
    }
    battle.roundStartAt = new Date(0);
    alignBattle(battle, [], "attacker");
  }
  expect(battle.round).toBe(round + 1);
  return battle;
};

/** Both fighters let a round pass. */
const passTurns = (battle: CompleteBattle, order = ["defender", "attacker"]) =>
  order.reduce((state, id) => applyEffects(state, id).newBattle, battle);

const userOf = (battle: CompleteBattle, id: string) =>
  battle.usersState.find(({ userId }) => userId === id) as BattleUserState;

const poolsOf = (battle: CompleteBattle) =>
  ["attacker", "defender"].flatMap((id) => {
    const user = userOf(battle, id);
    return [user.curHealth, user.curChakra, user.curStamina, user.enmity ?? 0];
  });

const HIT = [
  makeTag("damage", {
    power: 100,
    calculation: "static",
    generalTypes: ["Strength"],
    elements: ["Fire"],
    rounds: 0,
  }),
  makeTag("damage", {
    power: 10,
    calculation: "formula",
    generalTypes: ["Strength"],
    elements: ["Fire"],
    rounds: 0,
  }),
  makeTag("heal", { target: "SELF", power: 1, calculation: "static", rounds: 0 }),
];

/** Statuses battles ask for by type; the other three have questions of their own. */
const PREVENTS = PreventTagTypes.filter(
  (type) => !["disarm", "moveprevent", "summonprevent"].includes(type),
);

/** Everything a status can change: an exchange of hits, costs, limits and masteries. */
const reactionOf = (original: CompleteBattle) => {
  let battle = structuredClone(original);
  // Bigger pools that ended with the round shrink with the next action.
  syncPoolAdjustments(battle.usersState, battle.usersEffects);
  const before = poolsOf(battle);
  const action = makeCombatAction({
    actionCostPerc: 60,
    healthCost: 10,
    chakraCost: 100,
    staminaCost: 100,
  });
  const { usersEffects } = battle;
  const limits = ["attacker", "defender"].map((id) => {
    const user = userOf(battle, id);
    return [
      calcApReduction(battle, id),
      getActionPointCost(id, battle, action),
      calcPoolCost(action, usersEffects, user),
      Object.values(getActiveBasicActions(battle, user)).map((basic) => [
        basic.range,
        basic.cooldown,
      ]),
      getEffectiveMaxPool(user, usersEffects, "Health"),
      isUserDisarmed(id, usersEffects),
      isUserImmobilized(id, usersEffects),
      isUserStealthed(id, usersEffects),
      isUserSummonPrevented(id, usersEffects),
      !!getUserElementalSeal(id, usersEffects),
      isActorPuppeted(battle, id),
      getActiveSealEffects(usersEffects).some(({ targetId }) => targetId === id),
      PREVENTS.map(
        (type) => getActiveTargetEffects(usersEffects, id, type, false).length,
      ),
    ];
  });
  for (const user of battle.usersState) user.actionPoints = 100;
  const costs = { chakraCost: 100, staminaCost: 100 };
  for (const actorId of ["attacker", "defender"])
    battle = cast(battle, HIT, costs, actorId).newBattle;
  return JSON.stringify([
    limits,
    poolsOf(battle).map((value, index) => (value - (before[index] ?? 0)).toFixed(2)),
    battle.usersEffects.flatMap(({ type, power }) =>
      type === "shield" ? [power] : [],
    ),
    battle.usersState.map((user) => user.ninjutsuMastery),
  ]);
};

/** What the notes of an effect promise: whether it acts at once and for how many rounds. */
const promiseOf = (effect: ZodAllTags, target: AttackTarget) => {
  const [row] = compareJutsuEffects(makeJutsu({ effects: [effect], target }), 0, null);
  const notes = row?.notes.join(" \u00b7 ") ?? "";
  const isForever = /whole battle/.test(notes);
  const rounds = /next (\d+)/.exec(notes)?.[1];
  const isBare = !/round|battle|nothing|only/i.test(notes);
  return {
    notes,
    now: isBare || isForever || /this round|at once/i.test(notes),
    later: isForever ? 9 : rounds ? Number(rounds) : /next/.test(notes) ? 1 : 0,
  };
};

/** Fields each type needs to have an effect at all. */
const FIELDS: Partial<Record<TagType, Record<string, unknown>>> = {
  clear: {},
  curse: { damageBonusPercent: 50 },
  decreasecooldown: { actionsAffected: ["clear"] },
  decreasepoolcost: { poolsAffected: ["Chakra"] },
  drain: { power: 5 },
  immunity: { blocks: "stunprevent" },
  increasecooldown: { actionsAffected: ["basicAttack"] },
  increasepoolcost: { poolsAffected: ["Chakra"] },
  increaserange: { actionsAffected: ["basicAttack"] },
  shield: { health: 1000 },
  stun: { apReduction: 20 },
  weakness: { elements: ["Fire"], dmgModifier: 2 },
};

const CHANCES =
  /prevent$|^(copy|disarm|elementalseal|mirror|puppet|seal|shield|stealth|stun|time.*|weakness)$/;

/** Types this comparison cannot see; the tests below look at them one by one. */
const ELSEWHERE: TagType[] = [
  "activatesagemode",
  "barrier",
  "cleanse",
  "clear",
  "clone",
  "finalstand",
  "flee",
  "immunity",
  "injectjutsus",
  "move",
  "onehitkill",
  "puppet",
  "redirection",
  "rob",
  "summon",
  "swap",
  "vamp",
  "wound",
];

/** Every type the comparison can see. A new one is in it, unless it is named above. */
const seenTypes = (Object.keys(JUTSU_EFFECTS) as TagType[]).filter(
  (type) => !JUTSU_EFFECTS[type].isOutsideBattle && !ELSEWHERE.includes(type),
);

/** A type's tag with exactly these rounds; without any the field is missing. */
const timedTag = (type: TagType, rounds: number | undefined, instant = false) => {
  const { rounds: _default, ...tag } = makeTag(type, {
    power: 50,
    target: "INHERIT",
    ...FIELDS[type],
  } as never) as unknown as Record<string, unknown>;
  return {
    ...tag,
    ...(CHANCES.test(type) && { power: 100 }),
    ...(tag.calculation === "formula" && { calculation: "static" }),
    ...(instant && { instant }),
    ...(rounds !== undefined && { rounds }),
  } as unknown as ZodAllTags;
};

/** A battle in which there is something to copy and mirror. */
const openingFor = (type: TagType) => {
  const battle = makeBattle();
  if (type !== "copy" && type !== "mirror") return battle;
  const stat = { power: 40, rounds: 20, direction: "offence" } as const;
  const opening =
    type === "copy"
      ? makeTag("increasestat", { ...stat, target: "SELF" })
      : makeTag("decreasestat", stat);
  return nextRound(cast(battle, [opening], {}, "defender").newBattle);
};

const TARGETS: Record<Place, AttackTarget> = { fighter: "OPPONENT", ground: "GROUND" };

describe("when an effect acts, as its notes say and as battles do it", () => {
  /** Reactions of a battle without the effect, by round. */
  const quietReactions = new Map<string, string>();
  const quietReaction = (type: TagType, round: number) => {
    const key = `${type === "copy" || type === "mirror" ? type : ""}-${round}`;
    const known = quietReactions.get(key);
    if (known) return known;
    let battle = cast(openingFor(type), []).newBattle;
    for (let index = 0; index < round; index += 1)
      battle = passTurns(nextRound(battle));
    // Measured at the start of the round, like the battle with the effect.
    const reaction = reactionOf(battle);
    quietReactions.set(key, reaction);
    return reaction;
  };

  it.each(seenTypes)("%s", (type) => {
    const cases = (["fighter", "ground"] as const).flatMap((place) =>
      [0, 2, undefined].flatMap((rounds) =>
        [false, true].map((instant) => ({ place, rounds, instant })),
      ),
    );
    for (const { place, rounds, instant } of cases) {
      // An effect that has to last cannot be stored without rounds.
      if (rounds === undefined && ["curse", "drain"].includes(type)) continue;
      // Tiles pass these on within a cast only, which has a test of its own.
      const isPassedOn =
        type === "seal" || PREVENTS.some((prevent) => prevent === type);
      if (place === "ground" && isPassedOn) continue;
      const tag = timedTag(type, rounds, instant);
      const target = TARGETS[place];
      const quiet = cast(openingFor(type), [], { target }).newBattle;
      let battle = cast(openingFor(type), [tag], { target }).newBattle;
      const acted = [
        poolsOf(battle).join() !== poolsOf(quiet).join() ||
          reactionOf(battle) !== quietReaction(type, 0),
      ];
      for (let round = 1; round <= 3; round += 1) {
        battle = nextRound(battle);
        acted.push(reactionOf(battle) !== quietReaction(type, round));
        battle = passTurns(battle);
      }
      const { notes, now, later } = promiseOf(tag, target);
      const promised = [now, ...[1, 2, 3].map((round) => round <= later)];
      expect(
        { place, rounds, instant, notes, acts: acted },
        `${type}: ${notes}`,
      ).toEqual({ place, rounds, instant, notes, acts: promised });
    }
  });
});

/** The one row of an effect at level 0, as the window shows it. */
const rowOf = (effect: ZodAllTags, target: AttackTarget = "OPPONENT") => {
  const [row] = compareJutsuEffects(makeJutsu({ effects: [effect], target }), 0, null);
  if (!row) throw new Error(`No row for ${effect.type}`);
  return row;
};

const lossOf = (before: CompleteBattle, after: CompleteBattle, id = "defender") =>
  userOf(before, id).curHealth - userOf(after, id).curHealth;

describe("how hard the hits of lasting damage are", () => {
  const fields = { power: 100, calculation: "static", dmgModifier: 1.5 } as const;
  const plain = makeTag("damage", { ...fields, dmgModifier: 1, rounds: 0 });
  const first = makeBattle();
  const fullHit = lossOf(first, cast(makeBattle(), [plain]).newBattle);

  const cases: [number, Place, boolean, string, number[]][] = [
    [0, "fighter", false, "Deals 150% of that", [150, 0]],
    [1, "fighter", false, "In the next round \u00b7 Deals 60% of that", [0, 60, 0]],
    [
      3,
      "fighter",
      false,
      "In each of the next 3 rounds \u00b7 Each hit deals 60% of that",
      [0, 60, 60, 60, 0],
    ],
    [
      1,
      "fighter",
      true,
      "At once and in the next round \u00b7 Deals 150% of that at once, then 60%",
      [150, 60, 0],
    ],
    [
      1,
      "ground",
      false,
      "At once and in the next round, on its tiles \u00b7 Each hit deals 150% of that",
      [150, 150, 0],
    ],
    [
      3,
      "ground",
      true,
      "At once and in each of the next 3 rounds, on its tiles \u00b7 Each hit deals 150% of that",
      [150, 150, 150, 150, 0],
    ],
  ];
  it.each(cases)(
    "%s rounds on the %s, instant %s",
    (rounds, place, instant, notes, hits) => {
      const tag = makeTag("damage", {
        ...fields,
        residualModifier: 0.4,
        rounds,
        instant,
      });
      const target = TARGETS[place];
      expect(rowOf(tag, target).notes.join(" \u00b7 ")).toBe(notes);
      let battle = makeBattle();
      const shares = hits.map((_, round) => {
        const before = round === 0 ? battle : nextRound(battle);
        const start = structuredClone(before);
        battle =
          round === 0 ? cast(before, [tag], { target }).newBattle : passTurns(before);
        return Math.round((lossOf(start, battle) / fullHit) * 100);
      });
      expect(shares).toEqual(hits);
    },
  );

  it("without rounds, comes back with each action of the target", () => {
    const { rounds: _none, ...endless } = plain;
    expect(rowOf(endless as ZodAllTags).notes).toEqual([
      "At once and with each of the target's actions for the whole battle",
    ]);
    const start = makeBattle();
    let battle = cast(makeBattle(), [endless as ZodAllTags]).newBattle;
    expect(lossOf(start, battle)).toBeCloseTo(fullHit, 2);
    for (const _action of [1, 2]) battle = applyEffects(battle, "defender").newBattle;
    expect(lossOf(start, battle)).toBeCloseTo(3 * fullHit, 2);
  });
});

describe("effects that battles roll a chance for", () => {
  it.each(["clear", "cleanse", "onehitkill", "flee"] as const)(
    "%s tries with the cast and again in each round",
    (type) => {
      const tag = makeTag(type, { power: 0, rounds: 2 });
      expect(rowOf(tag).notes).toEqual([
        "Tried at once and in each of the next 2 rounds, until it works",
      ]);
      const rolls = vi.spyOn(Math, "random");
      try {
        let { newBattle: battle } = cast(makeBattle(), [tag]);
        const counts = [rolls.mock.calls.length];
        for (let round = 1; round <= 3; round += 1) {
          battle = nextRound(battle);
          rolls.mockClear();
          // The caster opens the rounds. A target that opens them rolls once more, as an
          // effect that has run out is only dropped by the next action.
          battle = passTurns(battle, ["attacker", "defender"]);
          counts.push(rolls.mock.calls.length);
        }
        expect(counts.map((count) => count > 0)).toEqual([true, true, true, false]);
      } finally {
        rolls.mockRestore();
      }
    },
  );

  it("take the ryo of the target only with a share to take", () => {
    const rob = makeTag("rob", { power: 100, robPercentage: 10, rounds: 0 });
    expect(rowOf(rob).notes).toEqual(["10% of the money"]);
    expect(userOf(cast(makeBattle(), [rob]).newBattle, "attacker").money).toBe(1100);
    const { robPercentage: _none, ...empty } = rob;
    expect(rowOf(empty as ZodAllTags).notes).toEqual(["Does nothing in battle"]);
    const { newBattle } = cast(makeBattle(), [empty as ZodAllTags]);
    expect(userOf(newBattle, "attacker").money).toBe(1000);
  });
});

describe("what an effect falls on", () => {
  it("never reaches the player with a tag for enemies only", () => {
    const tag = makeTag("increasedamagegiven", {
      target: "SELF",
      friendlyFire: "ENEMIES",
      rounds: 2,
    });
    expect(rowOf(tag).notes).toEqual(["Does nothing in battle"]);
    expect(cast(makeBattle(), [tag]).newBattle.usersEffects).toEqual([]);
  });

  it("takes a stun without action points for none", () => {
    const { apReduction: _none, ...tag } = makeTag("stun", { power: 100, rounds: 2 });
    expect(rowOf(tag as ZodAllTags).notes).toEqual(["Does nothing in battle"]);
    expect(cast(makeBattle(), [tag as ZodAllTags]).newBattle.usersEffects).toEqual([]);
  });

  it("turns the caster's damage into the caster's shield, whoever carries consume", () => {
    const consume = makeTag("consume", { target: "INHERIT", power: 50, rounds: 2 });
    const row = rowOf(consume);
    expect(row.mark).toBe("Guard");
    expect(fillJutsuSentence(row)).toBe(
      "Turns 50% of the damage you deal into a shield",
    );
    const { newBattle } = cast(makeBattle(), [consume, ...HIT]);
    const shields = newBattle.usersEffects.filter(({ type }) => type === "shield");
    expect(shields.map(({ targetId }) => targetId)).toEqual(["attacker"]);
  });

  it("lets a status on a tile stop what lands there", () => {
    const guard = makeTag("stunprevent", { power: 100, rounds: 2 });
    expect(rowOf(guard, "GROUND").notes).toEqual([
      "This round and the next 2, on its tiles",
    ]);
    const stun = makeTag("stun", { power: 100, apReduction: 20, rounds: 2 });
    const { newBattle: battle } = cast(makeBattle(), [guard], { target: "GROUND" });
    const stunned = nextRound(cast(battle, [stun]).newBattle);
    expect(calcApReduction(stunned, "defender")).toBe(0);
  });

  it("gives control of a puppet from the next round on", () => {
    const tag = makeTag("puppet", { power: 100, rounds: 1, apControl: 50 });
    expect(rowOf(tag).notes).toEqual(["up to 50 AP", "For the next round"]);
    const { newBattle: battle } = cast(makeBattle(), [tag]);
    expect(isActorPuppeted(battle, "defender")).toBe(false);
    nextRound(battle);
    expect(isActorPuppeted(battle, "defender")).toBe(true);
    nextRound(battle);
    expect(isActorPuppeted(battle, "defender")).toBe(false);
  });

  it("holds a fighter at 1 health from the cast on", () => {
    const tag = makeTag("finalstand", { target: "SELF", power: 100, rounds: 1 });
    expect(rowOf(tag).notes).toEqual(["This round and the next"]);
    const blow = makeTag("damage", { power: 100, calculation: "static", rounds: 0 });
    const weak = fighters().map((user) => ({ ...user, curHealth: 20 }));
    let { newBattle: battle } = cast(makeBattle(weak), [tag]);
    const strike = () =>
      cast(structuredClone(battle), [blow], {}, "defender").newBattle;
    expect(userOf(strike(), "attacker").curHealth).toBe(1);
    battle = passTurns(nextRound(battle));
    expect(userOf(strike(), "attacker").curHealth).toBe(1);
    battle = nextRound(battle);
    expect(userOf(strike(), "attacker").curHealth).toBe(0);
  });

  it("wounds with a share of the jutsu's own damage", () => {
    const hit = makeTag("damage", { power: 100, calculation: "static", rounds: 0 });
    const wound = makeTag("wound", { power: 50, rounds: 1 });
    expect(fillJutsuSentence(rowOf(wound))).toBe(
      "The target takes 50% of this jutsu's damage again",
    );
    expect(rowOf(wound).notes).toEqual(["In the next round"]);
    const start = makeBattle();
    const { newBattle: battle } = cast(makeBattle(), [hit, wound]);
    const dealt = lossOf(start, battle);
    const later = nextRound(structuredClone(battle));
    expect(lossOf(battle, passTurns(later))).toBeCloseTo(dealt / 2, 0);
  });
});

describe("what conversions of damage leave out", () => {
  const hit = makeTag("damage", { power: 100, calculation: "static", rounds: 0 });
  const healed = (effects: ZodAllTags[]) => {
    const lifesteal = makeTag("lifesteal", { target: "SELF", power: 100, rounds: 3 });
    const battle = nextRound(cast(makeBattle(), [lifesteal]).newBattle);
    const start = structuredClone(battle);
    const end = passTurns(nextRound(cast(battle, effects).newBattle));
    return -lossOf(start, end, "attacker") / lossOf(start, end);
  };

  it("caps their share and skips lasting damage on a fighter", () => {
    const { facts } = rowOf(makeTag("lifesteal", { power: 100, rounds: 3 }));
    expect(facts).toContain("Never more than 60% of a hit");
    expect(facts).toContain("Lasting damage on a fighter does not count");
    expect(healed([hit])).toBeCloseTo(0.6, 2);
    expect(healed([{ ...hit, rounds: 1 }])).toBeCloseTo(0, 5);
  });

  it("skips piercing damage for recoil", () => {
    expect(rowOf(makeTag("recoil", { rounds: 2 })).facts).toContain(
      "Piercing damage does not count",
    );
    const recoil = makeTag("recoil", { target: "SELF", power: 50, rounds: 3 });
    const battle = nextRound(cast(makeBattle(), [recoil]).newBattle);
    const pierce = makeTag("pierce", { power: 100, calculation: "static", rounds: 0 });
    const lossWith = (effect: ZodAllTags) =>
      lossOf(battle, cast(structuredClone(battle), [effect]).newBattle, "attacker");
    expect(lossWith(hit)).toBeGreaterThan(0);
    expect(lossWith(pierce)).toBe(0);
  });
});

it("changes enmity with the cast and in each round", () => {
  const tag = makeTag("increaseaggro", {
    target: "SELF",
    aggroMode: "ENMITY",
    calculation: "static",
    power: 10,
    rounds: 1,
  });
  expect(rowOf(tag).notes).toEqual(["At once and in the next round"]);
  let { newBattle: battle } = cast(makeBattle(), [tag]);
  const enmities = [userOf(battle, "attacker").enmity];
  for (let round = 1; round <= 2; round += 1) {
    battle = passTurns(nextRound(battle));
    enmities.push(userOf(battle, "attacker").enmity);
  }
  expect(enmities).toEqual([110, 120, 120]);
});

describe("which pools and stats an effect moves", () => {
  const namedPools = (text: string) =>
    ["health", "chakra", "stamina"].filter((pool) => text.includes(pool));
  /** The change of each pool, with what it is of the fighter's maximum. */
  const changedPools = (before: CompleteBattle, after: CompleteBattle, id: string) => {
    const [from, to] = [userOf(before, id), userOf(after, id)];
    const changes = {
      health: [to.curHealth - from.curHealth, from.maxHealth],
      chakra: [to.curChakra - from.curChakra, from.maxChakra],
      stamina: [to.curStamina - from.curStamina, from.maxStamina],
    };
    return Object.entries(changes).flatMap(([pool, [change = 0, max = 1]]) =>
      change === 0 ? [] : [{ pool, change, share: Math.abs(change / max) * 100 }],
    );
  };

  it.each([
    [["Health"], "You recover 10% of your maximum health"],
    [["Stamina", "Chakra"], "You recover 10% of your maximum chakra and stamina"],
    [undefined, "You recover 10% of your maximum health"],
  ] as const)("heal %p", (poolsAffected, sentence) => {
    const { poolsAffected: _default, ...tag } = makeTag("heal", {
      target: "SELF",
      power: 10,
      calculation: "percentage",
      rounds: 0,
    });
    const heal = {
      ...tag,
      ...(poolsAffected && { poolsAffected }),
    } as unknown as ZodAllTags;
    expect(fillJutsuSentence(rowOf(heal))).toBe(sentence);
    const start = makeBattle();
    const changed = changedPools(
      start,
      cast(makeBattle(), [heal]).newBattle,
      "attacker",
    );
    expect(changed.map(({ pool }) => pool)).toEqual(namedPools(sentence));
    for (const { share } of changed) expect(share).toBeCloseTo(10, 2);
  });

  it("heal by a fixed amount, the same in each pool", () => {
    const heal = makeTag("heal", {
      target: "SELF",
      power: 12,
      calculation: "static",
      poolsAffected: ["Health", "Chakra"],
      rounds: 0,
    });
    const text = fillJutsuSentence(rowOf(heal));
    expect(text).toBe("You recover 120 each of health and chakra");
    const { newBattle } = cast(makeBattle(), [heal]);
    expect(
      changedPools(makeBattle(), newBattle, "attacker").map(({ change }) => change),
    ).toEqual([120, 120]);
  });

  it("drain", () => {
    const drain = makeTag("drain", {
      power: 5,
      poolsAffected: ["Chakra", "Stamina"],
      rounds: 1,
    });
    const sentence = fillJutsuSentence(rowOf(drain));
    expect(sentence).toBe("The target loses 5% of their maximum chakra and stamina");
    const battle = nextRound(cast(makeBattle(), [drain]).newBattle);
    const changed = changedPools(
      battle,
      passTurns(structuredClone(battle)),
      "defender",
    );
    expect(changed.map(({ pool }) => pool)).toEqual(namedPools(sentence));
    for (const { share } of changed) expect(share).toBeCloseTo(5, 2);
  });

  it("absorb, split evenly", () => {
    const absorb = makeTag("absorb", {
      target: "SELF",
      power: 30,
      poolsAffected: ["Chakra", "Stamina", "Health"],
      rounds: 1,
    });
    expect(fillJutsuSentence(rowOf(absorb))).toBe(
      "You recover 30% of the damage you take, split into health, chakra, and stamina",
    );
    const battle = nextRound(cast(makeBattle(), [absorb]).newBattle);
    const hit = makeTag("damage", { power: 100, calculation: "static", rounds: 0 });
    const after = cast(structuredClone(battle), [hit], {}, "defender").newBattle;
    const [health, chakra, stamina] = changedPools(battle, after, "attacker");
    expect(chakra?.change).toBe(stamina?.change ?? 0);
    const damage = (chakra?.change ?? 0) - (health?.change ?? 0);
    expect(((chakra?.change ?? 0) * 3) / damage).toBeCloseTo(0.3, 1);
  });

  it.each([
    ["increasepoolcost", 40, "The target's actions cost 40% more chakra and stamina"],
    ["decreasepoolcost", 40, "The target's actions cost 40% less chakra and stamina"],
  ] as const)("%s", (type, power, sentence) => {
    const tag = makeTag(type, { power, poolsAffected: ["Chakra", "Stamina"] });
    expect(fillJutsuSentence(rowOf(tag))).toBe(sentence);
    const { newBattle } = cast(makeBattle(), [tag]);
    const action = makeCombatAction({
      healthCost: 100,
      chakraCost: 100,
      staminaCost: 100,
    });
    const cost = calcPoolCost(
      action,
      newBattle.usersEffects,
      userOf(newBattle, "defender"),
    );
    const changed = type === "increasepoolcost" ? 140 : 60;
    expect(cost).toEqual({ hpCost: 100, cpCost: changed, spCost: changed });
    const { poolsAffected: _none, ...empty } = tag;
    expect(rowOf(empty as ZodAllTags)).toMatchObject({
      sentence: "Does nothing in battle",
      notes: [],
    });
  });

  it("raise a maximum by a share or by points", () => {
    const tag = makeTag("increasemaxpools", {
      target: "SELF",
      power: 10,
      calculation: "percentage",
      poolsAffected: ["Chakra", "Health"],
      rounds: 2,
    });
    expect(fillJutsuSentence(rowOf(tag))).toBe(
      "Raises your maximum health and chakra by 10%",
    );
    const { newBattle } = cast(makeBattle(), [tag]);
    const user = userOf(newBattle, "attacker");
    const maximum = (pool: "Health" | "Chakra" | "Stamina") =>
      getEffectiveMaxPool(user, newBattle.usersEffects, pool);
    expect([maximum("Health"), maximum("Chakra"), maximum("Stamina")]).toEqual([
      9900, 8800, 7000,
    ]);
  });

  it("raise the two highest generals of whoever has the effect", () => {
    const tag = makeTag("increasestat", {
      target: "SELF",
      power: 10,
      direction: "offence",
      generalTypes: ["Speed", "Highest"],
      rounds: 2,
    });
    expect(fillJutsuSentence(rowOf(tag))).toBe(
      "Raises your offence, Speed, and two highest generals by 10%",
    );
    const attacker = { highestGenerals: ["strength", "willpower"] } as const;
    const user = {
      ...userOf(makeBattle(), "attacker"),
      ...structuredClone(attacker),
    } as unknown as BattleUserState;
    const effect = makeEffect("increasestat", tag, { targetId: "attacker" });
    adjustStats({ ...effect, isNew: false, castThisRound: false } as never, user);
    const { offence, defence, strength, intelligence, willpower, speed } = user;
    expect([offence, defence, strength, intelligence, willpower, speed]).toEqual([
      110, 100, 110, 100, 110, 110,
    ]);
  });

  it("raise the masteries they name", () => {
    const masteryTypes = ["Ninjutsu", "Sage"] as const;
    const tag = makeTag("increasemastery", {
      power: 10,
      masteryTypes: [...masteryTypes],
      rounds: 2,
    });
    expect(fillJutsuSentence(rowOf(tag, "SELF"))).toBe(
      "Raises your Ninjutsu and Sage mastery by 10%",
    );
    const battle = passTurns(nextRound(cast(makeBattle(), [tag]).newBattle));
    const { ninjutsuMastery, taijutsuMastery, sageMastery } = userOf(
      battle,
      "defender",
    );
    expect([ninjutsuMastery, taijutsuMastery, sageMastery]).toEqual([110, 100, 110]);
  });
});

describe("creatures", () => {
  const EMPTY = { longitude: 4, latitude: 2 };
  const tag = makeTag("summon", {
    aiId: TIGER,
    aiHp: 500,
    power: 40,
    calculation: "percentage",
    rounds: 2,
  });
  /** The battle after a caster of this level and strength called something. */
  const call = (effect: ZodAllTags, level: number, stats: number) => {
    const [attacker, defender] = fighters();
    const caster = { ...attacker, ...flatCombatStats(stats), level };
    const template = { ...makeSummonTemplate(TIGER, "Tiger"), effects: [] };
    const battle = makeBattle([caster, defender, template] as BattleUserState[]);
    const action = makeCombatAction({
      target: "EMPTY_GROUND",
      range: 3,
      effects: [effect],
    });
    expect(
      insertAction({ battle, action, actorId: "attacker", ...EMPTY, grid: GRID }),
    ).toBe(true);
    return applyEffects(battle, "attacker", action).newBattle;
  };
  const creatureOf = ({ usersState }: CompleteBattle) =>
    usersState.find((user) => user.isSummon && !user.isSummonTemplate);

  it("have their own stats at the caster's level, and not the caster's", () => {
    const row = rowOf(tag, "EMPTY_GROUND");
    expect(fillJutsuSentence(row)).toBe("Summons an ally with 40% of its own stats");
    expect(row.notes).toEqual([
      "500 health",
      "At your level",
      "This round and the next 2",
    ]);
    const statsOf = (level: number, stats: number) => {
      const creature = creatureOf(call(tag, level, stats));
      expect(creature?.maxHealth).toBe(500);
      return creature?.offence ?? 0;
    };
    expect(statsOf(50, 100)).toBeGreaterThan(0);
    expect(statsOf(50, 9000)).toBe(statsOf(50, 100));
    expect(statsOf(80, 100)).toBeGreaterThan(statsOf(50, 100));
  });

  it("copy the stats of the caster as a clone", () => {
    const clone = makeTag("clone", { power: 40, rounds: 2 });
    expect(fillJutsuSentence(rowOf(clone, "EMPTY_GROUND"))).toBe(
      "Creates a clone with 40% of your stats",
    );
    const [attacker, defender] = fighters();
    const caster = { ...attacker, offence: 5000, defence: 1000, level: 50 };
    const battle = makeBattle([caster, defender] as BattleUserState[]);
    const action = makeCombatAction({
      target: "EMPTY_GROUND",
      range: 3,
      effects: [clone],
    });
    insertAction({ battle, action, actorId: "attacker", ...EMPTY, grid: GRID });
    const copy = creatureOf(applyEffects(battle, "attacker", action).newBattle);
    expect((copy?.offence ?? 0) / (copy?.defence ?? 1)).toBeGreaterThan(4);
  });

  it("stay for the round of the cast and all their rounds", () => {
    let battle = call(tag, 50, 100);
    const isThere = [!!creatureOf(battle)];
    for (let round = 1; round <= 3; round += 1) {
      battle = nextRound(battle);
      isThere.push(!!creatureOf(battle));
      battle = passTurns(battle);
    }
    expect(isThere).toEqual([true, true, true, false]);
  });
});
