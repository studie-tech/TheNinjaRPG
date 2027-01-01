import { describe, expect, it, vi } from "bun:test";
import {
  type AttackTarget,
  SAGE_MODE_ACTIVATION_JUTSU_ID,
  TEMPORAL_AP_DELTA,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import {
  availableUserActions,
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
  getHighestGenerals,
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
  makeBattleUserItem,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
  makeJutsu,
  makeTag,
  makeWeapon,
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
  const rounds = /(?:next|lasts|for) (\d+)/.exec(notes)?.[1];
  const isBare = !/round|battle|nothing|only/i.test(notes);
  return {
    notes,
    isInstant: !!row?.flags.find(({ label }) => label === "Instant")?.isOn,
    now: isBare || isForever || /current round|at once/i.test(notes),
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

/** Types the comparison of reactions cannot see; the tests below time them one by one. */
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
      // Battles never read `instant` on the ground, so one look at it is enough there.
      if (place === "ground" && instant && rounds !== 2) continue;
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
      // One round further than the effect lasts, or two where it never ends.
      const looks = [1, 2, 3].slice(0, (rounds ?? 1) + 1);
      for (const round of looks) {
        battle = nextRound(battle);
        acted.push(reactionOf(battle) !== quietReaction(type, round));
        battle = passTurns(battle);
      }
      const { notes, isInstant, now, later } = promiseOf(tag, target);
      const promised = [now, ...looks.map((round) => round <= later)];
      expect(
        { place, rounds, instant, notes, acts: acted },
        `${type}: ${notes}`,
      ).toEqual({ place, rounds, instant, notes, acts: promised });
      expect({ place, rounds, instant, isInstant }).toEqual({
        place,
        rounds,
        instant,
        // This one acts within the cast, for hits that it does not have here.
        isInstant: !!acted[0] || (type === "consume" && rounds === 0),
      });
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
    [0, "fighter", false, "", [150, 0]],
    [1, "fighter", false, "In the next round", [0, 60, 0]],
    [3, "fighter", false, "Starts next round, lasts 3 rounds", [0, 60, 60, 60, 0]],
    [
      1,
      "fighter",
      true,
      "At once and in the next round \u00b7 Later hits at 40% of that",
      [150, 60, 0],
    ],
    [
      1,
      "ground",
      false,
      "Current round and the next, on the tiles it hits",
      [150, 150, 0],
    ],
    [
      3,
      "ground",
      true,
      "Current round and the next 3, on the tiles it hits",
      [150, 150, 150, 150, 0],
    ],
  ];
  it.each(cases)(
    "%s rounds on the %s, instant %s",
    (rounds, place, instant, notes, hits) => {
      const tag = makeTag("damage", {
        ...fields,
        friendlyFire: "ENEMIES",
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
      // The card names the power of the first hit that lands.
      expect(rowOf(tag, target).from).toBe(`${hits.find((hit) => hit > 0)}`);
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
        "Tries at once and in each of the next 2 rounds, until it works",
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
    expect(rowOf(rob).notes).toEqual(["10% of the ryo carried"]);
    expect(userOf(cast(makeBattle(), [rob]).newBattle, "attacker").money).toBe(1100);
    const { robPercentage: _none, ...empty } = rob;
    expect(rowOf(empty as ZodAllTags).notes).toEqual(["Does nothing in battle"]);
    const { newBattle } = cast(makeBattle(), [empty as ZodAllTags]);
    expect(userOf(newBattle, "attacker").money).toBe(1000);
  });
});

describe("effects that roll in every round", () => {
  it("rob in each round after the cast", () => {
    const rob = makeTag("rob", { power: 100, robPercentage: 10, rounds: 2 });
    expect(rowOf(rob).notes).toEqual([
      "10% of the ryo carried",
      "Each round for 2 rounds, starting next round",
    ]);
    let { newBattle: battle } = cast(makeBattle(), [rob]);
    const purses = [userOf(battle, "defender").money];
    for (let round = 1; round <= 3; round += 1) {
      battle = passTurns(nextRound(battle));
      purses.push(userOf(battle, "defender").money);
    }
    expect(purses).toEqual([1000, 900, 810, 810]);
  });

  it("end the last stand with the first miss", () => {
    const tag = makeTag("finalstand", { target: "SELF", power: 50, rounds: 5 });
    expect(rowOf(tag).facts).toContain(
      "The chance is rolled again with every action, and a miss ends it",
    );
    const stands = ({ usersEffects }: CompleteBattle) =>
      usersEffects.some(({ type, rounds }) => type === "finalstand" && rounds !== 0);
    const roll = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      let { newBattle: battle } = cast(makeBattle(), [tag]);
      battle = passTurns(nextRound(battle));
      expect(stands(battle)).toBe(true);
      roll.mockReturnValue(0.9);
      expect(stands(passTurns(battle))).toBe(false);
    } finally {
      roll.mockRestore();
    }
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
    const zero = makeTag("stun", { power: 100, rounds: 2, apReduction: 0 });
    expect(rowOf(zero).notes).toEqual(["Does nothing in battle"]);
    const battle = nextRound(cast(makeBattle(), [zero]).newBattle);
    expect(calcApReduction(battle, "defender")).toBe(0);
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
      "Current round and the next 2, on the tiles it hits",
    ]);
    const stun = makeTag("stun", { power: 100, apReduction: 20, rounds: 2 });
    const { newBattle: battle } = cast(makeBattle(), [guard], { target: "GROUND" });
    const stunned = nextRound(cast(battle, [stun]).newBattle);
    expect(calcApReduction(stunned, "defender")).toBe(0);
  });

  it("gives control of a puppet from the next round on", () => {
    const tag = makeTag("puppet", { power: 100, rounds: 1, apControl: 50 });
    expect(rowOf(tag).notes).toEqual(["up to 50 AP", "Only next round"]);
    const { newBattle: battle } = cast(makeBattle(), [tag]);
    expect(isActorPuppeted(battle, "defender")).toBe(false);
    nextRound(battle);
    expect(isActorPuppeted(battle, "defender")).toBe(true);
    nextRound(battle);
    expect(isActorPuppeted(battle, "defender")).toBe(false);
  });

  it("holds a fighter at 1 health from the cast on", () => {
    const tag = makeTag("finalstand", { target: "SELF", power: 100, rounds: 1 });
    expect(rowOf(tag).notes).toEqual(["Current round and the next"]);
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

it("lets piercing damage through a shield, which it destroys", () => {
  const shielded = (hit?: ZodAllTags) => {
    const battle = makeBattle();
    battle.usersEffects.push(
      makeEffect(
        "shield",
        { power: 500, health: 500, rounds: 3 },
        {
          creatorId: "defender",
          targetId: "defender",
          castThisRound: false,
          isNew: false,
        },
      ),
    );
    const before = structuredClone(battle);
    const after = hit ? cast(battle, [hit]).newBattle : battle;
    return [lossOf(before, after), shieldOf(after, "defender")];
  };
  const [loss, left = 0] = shielded(hitOf("damage"));
  expect(loss).toBe(0);
  expect(left).toBeGreaterThan(0);
  expect(left).toBeLessThan(500);
  expect(shielded(hitOf("pierce"))).toEqual([100, 0]);
  expect(rowOf(hitOf("pierce")).facts).toContain(
    "It destroys shields and cannot be parried, but a barrier can weaken it",
  );
});

/** Damage that lands with the cast, or with `rounds` in the rounds after it. */
const hitOf = (type: "damage" | "pierce", fields: Record<string, unknown> = {}) =>
  makeTag(type, {
    power: 100,
    calculation: "static",
    generalTypes: ["Strength"],
    rounds: 0,
    ...fields,
  } as never) as ZodAllTags;

describe("what a bloodline does to a hit, as its settings say", () => {
  const SIDES = {
    "Bloodline boosted": ["increasedamagegiven", "attacker"],
    "Bloodline resistance": ["decreasedamagetaken", "defender"],
  } as const;
  const damageOf = (hit: ZodAllTags, side?: keyof typeof SIDES) => {
    const battle = makeBattle();
    if (side) {
      const [type, userId] = SIDES[side];
      battle.usersEffects.push(
        makeEffect(
          type,
          { power: 50, powerPerLevel: 0, calculation: "percentage", rounds: undefined },
          {
            creatorId: userId,
            targetId: userId,
            fromType: "bloodline",
            castThisRound: false,
            isNew: false,
          },
        ),
      );
    }
    const before = structuredClone(battle);
    return lossOf(before, cast(battle, [hit]).newBattle);
  };

  it.each([
    ["damage", true],
    ["damage", false],
    ["pierce", true],
    ["pierce", false],
  ] as const)("%s, allowed: %s", (type, isAllowed) => {
    const hit = hitOf(type, {
      allowBloodlineDamageIncrease: isAllowed,
      allowBloodlineDamageDecrease: isAllowed,
    });
    const plain = damageOf(hit);
    expect(plain).toBeGreaterThan(0);
    for (const { label, isOn } of rowOf(hit).flags) {
      if (!(label in SIDES)) continue;
      const change = damageOf(hit, label as keyof typeof SIDES) / plain;
      expect({ label, isChanged: Math.abs(change - 1) > 0.01 }).toEqual({
        label,
        isChanged: isOn,
      });
    }
  });
});

const rested = (battle: CompleteBattle) => {
  for (const user of battle.usersState) user.actionPoints = 100;
  return battle;
};

const shieldOf = (battle: CompleteBattle, id: string) =>
  battle.usersEffects.reduce(
    (sum, { type, targetId, power }) =>
      type === "shield" && targetId === id ? sum + power : sum,
    0,
  );

const HITS = ["direct", "over time", "piercing", "from the ground"] as const;

/**
 * What an effect on the attacker makes of one hit, in percent of its damage: the change of
 * their own health, of the defender's health and of their shield.
 */
const conversionOf = (
  effect: ZodAllTags,
  role: "dealing" | "taking",
  kind: (typeof HITS)[number],
  fields: Record<string, unknown> = {},
) => {
  const [hitter, victim] =
    role === "dealing" ? ["attacker", "defender"] : ["defender", "attacker"];
  const isLater = kind === "over time" || kind === "from the ground";
  const hit = hitOf(kind === "piercing" ? "pierce" : "damage", {
    ...fields,
    rounds: isLater ? 1 : 0,
  });
  const strike = (battle: CompleteBattle) => {
    const target = kind === "from the ground" ? "GROUND" : "OPPONENT";
    // Tiles are aimed at where the victim stands.
    const at = victim === "attacker" ? ATTACKER : DEFENDER;
    const action = makeCombatAction({ target, range: 3, effects: [hit] });
    rested(battle);
    insertAction({ battle, action, actorId: hitter, ...at, grid: GRID });
    return applyEffects(battle, hitter, action).newBattle;
  };
  const outcomeOf = (effects: ZodAllTags[]) => {
    let battle = makeBattle();
    // What comes later has to be under way when the effect begins to count.
    if (isLater) battle = strike(battle);
    battle = nextRound(cast(rested(battle), effects).newBattle);
    const start = structuredClone(battle);
    const end = isLater ? passTurns(battle) : strike(battle);
    return {
      loss: { attacker: lossOf(start, end, "attacker"), defender: lossOf(start, end) },
      shield: shieldOf(end, "attacker"),
    };
  };
  const without = outcomeOf([]);
  const damage = without.loss[victim as "attacker" | "defender"];
  expect(damage).toBeGreaterThan(50);
  const { loss, shield } = outcomeOf([effect]);
  return [
    without.loss.attacker - loss.attacker,
    without.loss.defender - loss.defender,
    shield,
  ].map((change) => Math.round((change / damage) * 100));
};

describe("what an effect makes of damage, and of which", () => {
  const cases: [TagType, "dealing" | "taking", number[]][] = [
    // Own health, health of the other, own shield: for half of the damage.
    ["absorb", "taking", [50, 0, 0]],
    ["afterburn", "taking", [-50, 0, 0]],
    ["parry", "taking", [50, -50, 0]],
    ["reflect", "taking", [0, -50, 0]],
    ["siphon", "taking", [0, 0, 50]],
    ["diffuse", "taking", [50, 0, 0]],
    ["increasedamagetaken", "taking", [-50, 0, 0]],
    ["decreasedamagetaken", "taking", [50, 0, 0]],
    ["consume", "dealing", [0, 0, 50]],
    ["lifesteal", "dealing", [50, 0, 0]],
    ["recoil", "dealing", [-50, 0, 0]],
    ["increasedamagegiven", "dealing", [0, -50, 0]],
    ["decreasedamagegiven", "dealing", [0, 50, 0]],
  ];
  const effectOf = (type: TagType, fields: Record<string, unknown> = {}) =>
    makeTag(type, {
      target: "SELF",
      power: 50,
      calculation: "percentage",
      rounds: 5,
      ...fields,
    } as never) as ZodAllTags;

  /** What the facts of piercing damage say of its own strength. */
  const isUnchanged = rowOf(hitOf("pierce")).facts.includes(
    "Damage boosts and reductions do not change it. A matching Weakness still makes it stronger",
  );
  const changesDamage = (type: string) =>
    isUnchanged && /^(increase|decrease)damage(given|taken)$/.test(type);

  it.each(cases)("%s", (type, role, outcome) => {
    const facts = rowOf(effectOf(type)).facts.join();
    const nothing = [0, 0, 0];
    const expected = {
      direct: outcome,
      "over time": facts.includes("Damage over time does not count")
        ? nothing
        : outcome,
      piercing:
        facts.includes("Piercing damage does not count") || changesDamage(type)
          ? nothing
          : outcome,
      "from the ground": outcome,
    };
    const seen = HITS.map((kind) => [kind, conversionOf(effectOf(type), role, kind)]);
    expect(Object.fromEntries(seen)).toEqual(expected);
  });

  it.each(
    cases.filter(([type]) =>
      [
        "absorb",
        "afterburn",
        "consume",
        "lifesteal",
        "recoil",
        "reflect",
        "siphon",
      ].includes(type),
    ),
  )("%s, never more than its facts say", (type, role) => {
    const full = effectOf(type, { power: 100 });
    const cap = /Never more than (\d+)% of a hit/.exec(rowOf(full).facts.join())?.[1];
    const most = conversionOf(full, role, "direct").map(Math.abs);
    expect(Math.max(...most)).toBe(Number(cap ?? 100));
  });

  it("absorb into other pools has no limit of its own", () => {
    const chakra = effectOf("absorb", { power: 100, poolsAffected: ["Chakra"] });
    expect(rowOf(chakra).facts.join()).not.toContain("Never more");
    const battle = nextRound(cast(makeBattle(), [chakra]).newBattle);
    const after = cast(structuredClone(battle), [hitOf("damage")], {}, "defender");
    const gain =
      userOf(after.newBattle, "attacker").curChakra -
      userOf(battle, "attacker").curChakra;
    expect(gain / lossOf(battle, after.newBattle, "attacker")).toBeCloseTo(1, 1);
    const both = effectOf("absorb", { poolsAffected: ["Chakra", "Health"] });
    expect(rowOf(both).facts).toContain("Never more than 60% of a hit as health");
  });

  it.each([
    ["absorb", "taking"],
    ["reflect", "taking"],
    ["lifesteal", "dealing"],
    ["afterburn", "taking"],
    ["parry", "taking"],
    ["recoil", "dealing"],
  ] as const)("%s, only from hits with its generals", (type, role) => {
    const counts = (
      generalTypes: string[],
      kind: "direct" | "piercing",
      used: string,
    ) =>
      conversionOf(effectOf(type, { generalTypes }), role, kind, {
        generalTypes: [used],
      }).some((change) => change !== 0);
    const generals = ["Willpower", "Speed"];
    const note = rowOf(effectOf(type, { generalTypes: generals })).notes.at(-1);
    const isPiercingIn = counts(generals, "piercing", "Strength");
    expect(note).toBe(
      isPiercingIn
        ? "Only from piercing hits or hits that use Willpower or Speed"
        : "Only from hits that use Willpower or Speed",
    );
    expect(counts(generals, "direct", "Strength")).toBe(false);
    expect(counts(generals, "direct", "Speed")).toBe(true);
    // The fighters here have Strength and Intelligence as their main generals.
    expect(rowOf(effectOf(type, { generalTypes: ["Highest"] })).notes.at(-1)).toContain(
      "that use one of your main generals",
    );
    expect(counts(["Highest"], "direct", "Strength")).toBe(true);
    expect(counts(["Highest"], "direct", "Willpower")).toBe(false);
    // All four leave out only what uses none.
    const every = ["Strength", "Intelligence", "Willpower", "Speed"];
    const row = rowOf(effectOf(type, { generalTypes: every }));
    const hasNone = (kind: "direct" | "piercing") =>
      conversionOf(effectOf(type, { generalTypes: every }), role, kind, {
        generalTypes: [],
      }).some((change) => change !== 0);
    expect(row.notes.join()).not.toContain("Only from");
    expect(row.facts).toContain(
      isPiercingIn
        ? "Hits that use no general count only when they pierce"
        : "Hits that use no general do not count",
    );
    expect(hasNone("direct")).toBe(false);
    expect(hasNone("piercing")).toBe(isPiercingIn);
  });

  it("vamp heals from the hit of its own cast", () => {
    const vamp = makeTag("vamp", { power: 50, rounds: 0 });
    const row = rowOf(vamp);
    expect(fillJutsuSentence(row)).toBe("Heals you for 50% of the damage it deals");
    expect(row.notes).toEqual([]);
    expect(row.facts).toEqual([
      "Damage in later rounds does not count",
      "Never more than 60% of a hit",
    ]);
    const shareOf = (hit: ZodAllTags, power = 50) => {
      const start = makeBattle();
      const { newBattle } = cast(makeBattle(), [hit, { ...vamp, power }]);
      const end = hit.rounds ? passTurns(nextRound(newBattle)) : newBattle;
      return -lossOf(start, end, "attacker") / lossOf(start, end);
    };
    expect(shareOf(hitOf("damage"))).toBeCloseTo(0.5, 1);
    expect(shareOf(hitOf("pierce"))).toBeCloseTo(0.5, 1);
    expect(shareOf(hitOf("damage", { rounds: 1 }))).toBeCloseTo(0, 5);
    expect(shareOf(hitOf("damage"), 100)).toBeCloseTo(0.6, 1);
  });

  it("diffuse does not put off a hit that would defeat", () => {
    const diffuse = effectOf("diffuse");
    expect(rowOf(diffuse).facts).toContain("Damage that would defeat is not delayed");
    const weak = fighters().map((user) => ({ ...user, curHealth: 60 }));
    const { newBattle } = cast(makeBattle(weak), [diffuse]);
    const after = cast(newBattle, [hitOf("damage")], {}, "defender").newBattle;
    expect(userOf(after, "attacker").curHealth).toBe(0);
  });
});

describe("a curse", () => {
  const curse = makeTag("curse", { target: "SELF", power: 50, rounds: 2 });
  /** The health a cursed attacker has gained once the curse is over. */
  const gainAfter = (events: (battle: CompleteBattle) => CompleteBattle) => {
    let battle = nextRound(cast(makeBattle(), [curse]).newBattle);
    battle = cast(battle, [hitOf("damage")]).newBattle;
    const dealt = lossOf(makeBattle(), battle);
    battle = events(rested(battle));
    for (let round = 0; round < 2; round += 1) battle = passTurns(nextRound(battle));
    return -lossOf(makeBattle(), battle, "attacker") / dealt;
  };

  it("heals half of what it stored, but not when it is removed early", () => {
    expect(fillJutsuSentence(rowOf(curse))).toBe(
      "Stores 50% of the damage you deal and take, and heals half of it at the end",
    );
    expect(rowOf(curse).facts).toContain("Removed early, it does not heal");
    expect(gainAfter((battle) => battle)).toBeCloseTo(0.25, 2);
    const clear = makeTag("clear", { power: 100, rounds: 0 });
    const cleared = gainAfter(
      (battle) => cast(battle, [clear], {}, "defender").newBattle,
    );
    expect(cleared).toBeCloseTo(0, 5);
  });

  it("lets absorb and vamp do nothing meanwhile", () => {
    expect(rowOf(curse).facts).toContain("Absorb and vamp do nothing meanwhile");
    const absorb = makeTag("absorb", { target: "SELF", power: 50, rounds: 3 });
    const vamp = makeTag("vamp", { power: 50, rounds: 0 });
    const gains = [[], [curse]].map((effects) => {
      const opening = cast(makeBattle(), [absorb, ...effects]).newBattle;
      const battle = nextRound(opening);
      const struck = cast(battle, [hitOf("damage")], {}, "defender").newBattle;
      const vamped = cast(rested(structuredClone(struck)), [hitOf("damage"), vamp]);
      return [
        lossOf(battle, struck, "attacker"),
        lossOf(struck, vamped.newBattle, "attacker"),
      ];
    });
    const [[lossFree = 0, vampFree = 0] = [], [lossCursed = 0, vampCursed = 0] = []] =
      gains;
    expect(lossCursed).toBeGreaterThan(lossFree * 1.5);
    expect(vampFree).toBeLessThan(0);
    expect(vampCursed).toBe(0);
  });
});

describe("which way an effect works, as its sentence says and as battles do it", () => {
  /** What an exchange costs the defender, or gives them. */
  const change = (
    battle: CompleteBattle,
    effects: ZodAllTags[],
    actorId: string,
    key: "curHealth" | "enmity",
    id: string,
  ) => {
    const after = cast(rested(structuredClone(battle)), effects, {}, actorId).newBattle;
    return (userOf(after, id)[key] ?? 0) - (userOf(battle, id)[key] ?? 0);
  };
  const formula = hitOf("damage", { power: 20, calculation: "formula" });
  const heal = makeTag("heal", {
    target: "SELF",
    power: 5,
    calculation: "static",
    rounds: 0,
  });
  const dealt = (battle: CompleteBattle) =>
    -change(battle, [formula], "defender", "curHealth", "attacker");
  const basicAttackOf = (battle: CompleteBattle) =>
    getActiveBasicActions(battle, userOf(battle, "defender")).basicAttack;
  const costly = makeCombatAction({ actionCostPerc: 60, chakraCost: 100 });

  /** What each sentence is about, measured on the defender it speaks of. */
  const cases: [
    TagType,
    Record<string, unknown>,
    (battle: CompleteBattle) => number,
  ][] = [
    ["increasedamagegiven", {}, dealt],
    ["decreasedamagegiven", {}, dealt],
    ...(["increasedamagetaken", "decreasedamagetaken"] as const).map(
      (type): (typeof cases)[number] => [
        type,
        {},
        (battle) => -change(battle, [formula], "attacker", "curHealth", "defender"),
      ],
    ),
    ...(["increaseheal", "decreaseheal"] as const).map(
      (type): (typeof cases)[number] => [
        type,
        {},
        (battle) => change(battle, [heal], "defender", "curHealth", "defender"),
      ],
    ),
    ["increasestat", { direction: "offence" }, dealt],
    ["decreasestat", { direction: "offence" }, dealt],
    ["increasepotency", { affectedTag: ["damage"] }, dealt],
    ["decreasepotency", { affectedTag: ["damage"] }, dealt],
    ...(["increasemastery", "decreasemastery"] as const).map(
      (type): (typeof cases)[number] => [
        type,
        { masteryTypes: ["Ninjutsu"] },
        (battle) =>
          userOf(passTurns(structuredClone(battle)), "defender").ninjutsuMastery,
      ],
    ),
    ...(["increasemaxpools", "decreasemaxpools"] as const).map(
      (type): (typeof cases)[number] => [
        type,
        { poolsAffected: ["Health"] },
        (battle) =>
          getEffectiveMaxPool(
            userOf(battle, "defender"),
            battle.usersEffects,
            "Health",
          ),
      ],
    ),
    ...(["increasepoolcost", "decreasepoolcost"] as const).map(
      (type): (typeof cases)[number] => [
        type,
        { poolsAffected: ["Chakra"] },
        (battle) =>
          calcPoolCost(costly, battle.usersEffects, userOf(battle, "defender")).cpCost,
      ],
    ),
    [
      "increaserange",
      { actionsAffected: ["basicAttack"] },
      (battle) => basicAttackOf(battle).range,
    ],
    [
      "increasecooldown",
      { actionsAffected: ["basicAttack"] },
      (battle) => basicAttackOf(battle).cooldown,
    ],
    [
      "decreasecooldown",
      { actionsAffected: ["clear"] },
      (battle) =>
        getActiveBasicActions(battle, userOf(battle, "defender")).basicClear.cooldown,
    ],
    ...(["timedilation", "timecompression"] as const).map(
      (type): (typeof cases)[number] => [
        type,
        { power: 100 },
        (battle) => getActionPointCost("defender", battle, costly),
      ],
    ),
    ...(["increaseaggro", "decreaseaggro"] as const).flatMap(
      (type): (typeof cases)[number][] => [
        [
          type,
          { aggroMode: "GENERATION" },
          (battle) => change(battle, [formula], "defender", "enmity", "defender"),
        ],
        [
          type,
          { aggroMode: "ENMITY" },
          (battle) => userOf(battle, "defender").enmity ?? 0,
        ],
      ],
    ),
  ];

  it.each(cases)("%s %j", (type, fields, measure) => {
    const isBasic = "actionsAffected" in fields;
    const tag = makeTag(type, {
      target: "INHERIT",
      power: isBasic ? 1 : 20,
      calculation: isBasic ? "static" : "percentage",
      rounds: 3,
      ...fields,
    } as never) as ZodAllTags;
    const isUp = /\b(more|Raises|Strengthens)\b/.test(rowOf(tag).sentence);
    for (const target of ["INHERIT", "SELF"] as const) {
      const { sentence } = rowOf({ ...tag, target } as ZodAllTags);
      expect(/\b(more|Raises|Strengthens)\b/.test(sentence)).toBe(isUp);
      expect(/\b(less|Lowers|Weakens)\b/.test(sentence)).toBe(!isUp);
    }
    const after = (effects: ZodAllTags[]) =>
      measure(nextRound(cast(makeBattle(), effects).newBattle));
    expect(Math.sign(after([tag]) - after([]))).toBe(isUp ? 1 : -1);
  });

  it("changes the action points of jutsu alone", () => {
    const tag = makeTag("timecompression", { power: 100, rounds: 2 });
    expect(rowOf(tag).facts).toContain("Not for basic actions and items");
    const battle = nextRound(cast(makeBattle(), [tag]).newBattle);
    const costOf = (type: CombatAction["type"]) =>
      getActionPointCost("defender", battle, { ...costly, type }) - 60;
    expect([costOf("jutsu"), costOf("basic"), costOf("item")]).toEqual([
      TEMPORAL_AP_DELTA,
      0,
      0,
    ]);
  });

  it("strengthens jutsu, but not the one that says so", () => {
    const tag = makeTag("increasepotency", {
      target: "SELF",
      power: 50,
      calculation: "percentage",
      affectedTag: ["damage"],
      rounds: 2,
    });
    expect(rowOf(tag).facts).toContain("Not for this jutsu itself");
    const lossWith = (effects: ZodAllTags[]) =>
      lossOf(makeBattle(), cast(makeBattle(), effects).newBattle);
    expect(lossWith([tag, formula])).toBe(lossWith([formula]));
    const instant = { ...tag, instant: true };
    expect(rowOf(instant).facts).not.toContain("Not for this jutsu itself");
    expect(lossWith([instant, formula])).toBeGreaterThan(lossWith([formula]));
  });

  it("deals more damage to a weak fighter, and none more with a factor of one", () => {
    const weakness = (dmgModifier: number) =>
      makeTag("weakness", { power: 100, rounds: 2, elements: ["Fire"], dmgModifier });
    expect(fillJutsuSentence(rowOf(weakness(2)))).toBe(
      "100% chance that certain hits deal the target 2 times the damage",
    );
    expect(rowOf(weakness(1)).sentence).toBe("Does nothing in battle");
    const lossWith = (effects: ZodAllTags[], type: "damage" | "pierce" = "damage") => {
      const battle = nextRound(cast(makeBattle(), effects).newBattle);
      const hit = hitOf(type, { elements: ["Fire"] });
      return lossOf(battle, cast(structuredClone(battle), [hit]).newBattle);
    };
    const plain = lossWith([]);
    expect(lossWith([weakness(2)]) / plain).toBeCloseTo(2, 2);
    expect(lossWith([weakness(1)])).toBe(plain);
    expect(lossWith([weakness(2)], "pierce") / lossWith([], "pierce")).toBeCloseTo(2);
  });
});

it("stuns, seals and weakens from the ground without a chance, which only fighters roll", () => {
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  try {
    const stun = makeTag("stun", {
      power: 1,
      powerPerLevel: 1,
      apReduction: 20,
      rounds: 2,
      friendlyFire: "ENEMIES",
    });
    const seal = makeTag("seal", { power: 1, rounds: 2, friendlyFire: "ENEMIES" });
    const lossOfAp = (target: "OPPONENT" | "GROUND") =>
      calcApReduction(
        nextRound(cast(makeBattle(), [stun], { target }).newBattle),
        "defender",
      );
    expect(lossOfAp("OPPONENT")).toBe(0);
    expect(rowOf(stun).sentence).toBe("{n} chance to stun the target");
    expect(lossOfAp("GROUND")).toBe(20);
    const row = rowOf(stun, "GROUND");
    expect(row.sentence).toBe("Stuns each opponent");
    expect(row.facts.join()).not.toContain("per level");
    expect(rowOf(seal, "GROUND").sentence).toBe("Seals each opponent's bloodline");
    const weakness = makeTag("weakness", {
      power: 1,
      dmgModifier: 2,
      elements: ["Fire"],
      rounds: 2,
      friendlyFire: "ENEMIES",
    });
    const lossOfWeak = (target: "OPPONENT" | "GROUND", effects: ZodAllTags[]) => {
      const battle = nextRound(cast(makeBattle(), effects, { target }).newBattle);
      const hit = hitOf("damage", { elements: ["Fire"] });
      return lossOf(battle, cast(structuredClone(battle), [hit]).newBattle);
    };
    const plain = lossOfWeak("GROUND", []);
    expect(lossOfWeak("OPPONENT", [weakness])).toBe(plain);
    expect(lossOfWeak("GROUND", [weakness]) / plain).toBeCloseTo(2, 2);
    expect(rowOf(weakness, "GROUND").sentence).toBe(
      "Certain hits deal each opponent 2 times the damage",
    );
    // A bloodline that halves the hit, until it is sealed.
    const guard = makeEffect(
      "decreasedamagetaken",
      { power: 50, calculation: "percentage", rounds: 9 },
      {
        creatorId: "defender",
        targetId: "defender",
        fromType: "bloodline",
        isNew: false,
        castThisRound: false,
      },
    );
    const lossOfGuarded = (target: "OPPONENT" | "GROUND") => {
      const start = makeBattle();
      start.usersEffects.push(structuredClone(guard));
      const battle = nextRound(cast(start, [seal], { target }).newBattle);
      const hit = hitOf("damage");
      return lossOf(battle, cast(structuredClone(battle), [hit]).newBattle);
    };
    expect(lossOfGuarded("GROUND") / lossOfGuarded("OPPONENT")).toBeCloseTo(2, 2);
  } finally {
    vi.restoreAllMocks();
  }
});

describe("what a protection stops", () => {
  const rounds = { rounds: 3 };
  const buff = makeTag("increasestat", { ...rounds, direction: "offence", power: 10 });
  const debuff = makeTag("decreasestat", {
    ...rounds,
    direction: "offence",
    power: 10,
  });
  const sure = { power: 100, ...rounds };
  const cases: [TagType, ZodAllTags][] = [
    ["buffprevent", buff],
    ["debuffprevent", debuff],
    ["clearprevent", makeTag("clear", sure)],
    ["cleanseprevent", makeTag("cleanse", sure)],
    ["fleeprevent", makeTag("flee", sure)],
    ["healprevent", makeTag("heal", { power: 5, calculation: "static", rounds: 0 })],
    ["moveprevent", makeTag("redirection", { power: 2, direction: "push", rounds: 0 })],
    ["onehitkillprevent", makeTag("onehitkill", { ...sure, rounds: 0 })],
    ["robprevent", makeTag("rob", { power: 100, robPercentage: 10, rounds: 0 })],
    ["sealprevent", makeTag("seal", sure)],
    ["stunprevent", makeTag("stun", { ...sure, apReduction: 20 })],
  ];
  const stateOf = (battle: CompleteBattle, added: string) => {
    const user = userOf(battle, "defender");
    return JSON.stringify([
      [user.curHealth, user.longitude, user.latitude, user.money, user.fledBattle],
      // What the protected fighter has beside the protection itself.
      battle.usersEffects.flatMap(({ type, rounds: left }) =>
        type === added || left === 0 ? [] : [type],
      ),
    ]);
  };

  it.each(cases)("%s", (type, threat) => {
    const protection = makeTag(type as "stunprevent", { power: 100, rounds: 4 });
    const outcome = (opening: ZodAllTags[], effects: ZodAllTags[]) => {
      const battle = nextRound(
        cast(makeBattle(), [buff, debuff, ...opening]).newBattle,
      );
      return stateOf(cast(rested(battle), effects).newBattle, type);
    };
    expect(outcome([], [threat])).not.toBe(outcome([], []));
    expect(outcome([protection], [threat])).toBe(outcome([protection], []));
  });
});

describe("an immunity", () => {
  it("keeps an effect off from the cast on", () => {
    const immunity = makeTag("immunity", {
      target: "INHERIT",
      blocks: "stunprevent",
      rounds: 1,
    });
    expect(rowOf(immunity).sentence).toBe(
      "New stun prevention has no effect on the target",
    );
    expect(rowOf(immunity).notes).toEqual(["Current round and the next"]);
    const blocked = makeTag("stunprevent", { power: 100, rounds: 4 });
    const other = makeTag("healprevent", { power: 100, rounds: 4 });
    let battle = cast(makeBattle(), [immunity]).newBattle;
    const seen = [0, 1, 2].map((round) => {
      if (round > 0) battle = passTurns(nextRound(battle));
      const { newBattle } = cast(rested(structuredClone(battle)), [blocked, other]);
      return ["stunprevent", "healprevent"].map((prevent) =>
        newBattle.usersEffects.some(({ type }) => type === prevent),
      );
    });
    expect(seen).toEqual([
      [false, true],
      [false, true],
      [true, true],
    ]);
  });
});

describe("what a fighter can still do", () => {
  const ITEM = "smoke";
  const jutsus = {
    plain: makeJutsu({ id: "plain" }),
    weapon: makeJutsu({ id: "weapon", jutsuWeapon: "SWORD" }),
    elemental: makeJutsu({
      id: "elemental",
      actionCostPerc: 60,
      elementClassification: "Fire",
    }),
    cheap: makeJutsu({
      id: "cheap",
      actionCostPerc: 40,
      elementClassification: "Fire",
    }),
    summoning: makeJutsu({ id: "summoning", effects: [makeTag("summon", {})] }),
    extra: makeJutsu({ id: "extra" }),
  };
  const own = Object.keys(jutsus).filter((id) => id !== "extra");
  const armed = (effects: ZodAllTags[]) => {
    const battle = makeBattle();
    battle.extraState.jutsus = jutsus as Record<string, Jutsu>;
    battle.extraState.items = {
      [ITEM]: makeWeapon({ id: ITEM, itemType: "CONSUMABLE" }),
    };
    const user = userOf(battle, "attacker");
    user.jutsus = own.map((jutsuId) => ({
      id: jutsuId,
      jutsuId,
      level: 1,
      equipped: true,
    })) as unknown as BattleUserState["jutsus"];
    user.items = [makeBattleUserItem({ id: ITEM, itemId: ITEM })];
    return cast(battle, effects).newBattle;
  };
  const actionsOf = (battle: CompleteBattle) => {
    const actions = availableUserActions(battle, "attacker");
    return {
      basic: actions.flatMap(({ type, id }) => (type === "basic" ? [id] : [])),
      jutsu: actions.flatMap(({ type, id }) => (type === "jutsu" ? [id] : [])),
      items: actions.filter(({ type }) => type === "item").length,
    };
  };
  const free = actionsOf(nextRound(armed([])));

  it("has every action without an effect", () => {
    expect(free.jutsu.sort()).toEqual([...own].sort());
    expect(free.items).toBe(1);
  });

  it.each([
    ["disarm", ["weapon"], "{n} chance to disarm you"],
    [
      "elementalseal",
      ["elemental"],
      "{n} chance that you cannot use elemental jutsu that cost 60 AP",
    ],
    ["summonprevent", ["summoning"], "{n} chance that you cannot summon"],
  ] as const)("%s takes away %j", (type, lost, sentence) => {
    const tag = makeTag(type, { target: "SELF", power: 100, rounds: 1 });
    expect(rowOf(tag).sentence).toBe(sentence);
    const { jutsu, items } = actionsOf(nextRound(armed([tag])));
    expect(free.jutsu.filter((id) => !jutsu.includes(id))).toEqual([...lost]);
    expect(items).toBe(1);
  });

  it("moves, uses items and ends the turn while hidden, and no more", () => {
    const tag = makeTag("stealth", { target: "SELF", power: 100, rounds: 1 });
    expect(rowOf(tag).facts).toContain(
      "A hidden fighter can only move, use items, and end the turn",
    );
    expect(actionsOf(nextRound(armed([tag])))).toEqual({
      // Replacement is a way to move.
      basic: ["move", "replacementTechnique", "wait"],
      jutsu: [],
      items: 1,
    });
  });

  it("does not move while held in place", () => {
    const tag = makeTag("moveprevent", { target: "SELF", power: 100, rounds: 1 });
    const { basic, jutsu } = actionsOf(nextRound(armed([tag])));
    expect(basic).not.toContain("move");
    expect(jutsu).toHaveLength(free.jutsu.length);
  });

  it("has the jutsu given to them from the cast on", () => {
    const tag = makeTag("injectjutsus", {
      target: "SELF",
      jutsuIds: ["extra"],
      rounds: 1,
    });
    expect(rowOf(tag).sentence).toBe("Gives you 1 more jutsu to use");
    expect(rowOf(tag).notes).toEqual(["Current round and the next"]);
    let battle = armed([tag]);
    const has = [0, 1, 2].map((round) => {
      if (round > 0) battle = passTurns(nextRound(battle));
      return actionsOf(battle).jutsu.includes("extra");
    });
    expect(has).toEqual([true, true, false]);
  });

  it("enters sage mode with the cast", () => {
    const tag = makeTag("activatesagemode", { target: "SELF" });
    expect(rowOf(tag)).toMatchObject({ sentence: "Puts you in sage mode", notes: [] });
    const battle = makeBattle();
    battle.extraState.sageModes = {
      sage: { effects: [], activationRounds: 2, chakraCostPerc: 0, staminaCostPerc: 0 },
    } as unknown as CompleteBattle["extraState"]["sageModes"];
    Object.assign(userOf(battle, "attacker"), {
      sageModeId: "sage",
      sageMasteryExperience: 0,
    });
    const { newBattle } = cast(battle, [tag], { id: SAGE_MODE_ACTIVATION_JUTSU_ID });
    expect(userOf(newBattle, "attacker").sageModeActivated).toBeTruthy();
  });
});

describe("where fighters end up", () => {
  const FAR = { longitude: 5, latitude: 2 };
  const spread = () =>
    makeBattle(
      fighters().map((user) =>
        user.userId === "defender" ? { ...user, ...FAR } : user,
      ),
    );
  /** The columns of the attacker and the defender, who share a row. */
  const columnsAfter = (effect: ZodAllTags, target: AttackTarget, at = FAR) => {
    const battle = spread();
    const action = makeCombatAction({ target, range: 4, effects: [effect] });
    insertAction({ battle, action, actorId: "attacker", ...at, grid: GRID });
    const after = applyEffects(battle, "attacker", action).newBattle;
    return ["attacker", "defender"].map((id) => userOf(after, id).longitude);
  };
  const redirect = (direction: "pull" | "push", power: number) =>
    makeTag("redirection", { direction, power, rounds: 0 });

  it.each([
    ["pull", 1, "Pulls the target closer by up to 1 tiles", [2, 4]],
    ["pull", 9, "Pulls the target closer by up to 9 tiles", [2, 3]],
    ["push", 1, "Pushes the target away by up to 1 tiles", [2, 6]],
  ] as const)("redirection, %s %s", (direction, power, sentence, columns) => {
    const tag = redirect(direction, power);
    expect(fillJutsuSentence(rowOf(tag))).toBe(sentence);
    expect(rowOf(tag).notes).toEqual([]);
    expect(columnsAfter(tag, "OPPONENT")).toEqual([...columns]);
  });

  it("swap", () => {
    const tag = makeTag("swap", { power: 100, rounds: 0 });
    expect(rowOf(tag).sentence).toBe("{n} chance to swap places with the target");
    expect(columnsAfter(tag, "OPPONENT")).toEqual([5, 2]);
  });

  it("move", () => {
    const tag = makeTag("move", { rounds: 0 });
    expect(rowOf(tag, "EMPTY_GROUND").sentence).toBe(
      "Moves you across the battlefield",
    );
    const at = { longitude: 3, latitude: 2 };
    expect(columnsAfter(tag, "EMPTY_GROUND", at)).toEqual([3, 5]);
  });

  it("a barrier between them holds back hits of others", () => {
    const barrier = makeTag("barrier", {
      power: 50,
      curHealth: 1500,
      maxHealth: 1500,
      absorbPercentage: 75,
      rounds: 1,
    });
    expect(rowOf(barrier, "EMPTY_GROUND").notes).toEqual([
      "1,500 health",
      "Absorbs 75% of the damage others send through it",
      "Current round and the next",
    ]);
    const raise = (battle: CompleteBattle) => {
      const action = makeCombatAction({
        target: "EMPTY_GROUND",
        range: 4,
        effects: [barrier],
      });
      const at = { longitude: 3, latitude: 2 };
      insertAction({ battle, action, actorId: "attacker", ...at, grid: GRID });
      return applyEffects(battle, "attacker", action).newBattle;
    };
    const walled = raise(spread());
    expect(walled.groundEffects).toMatchObject([{ curHealth: 1500 }]);
    /** What the victim loses to a hit, or a round later to one that lasts. */
    const lossBy = (
      actorId: string,
      victim: string,
      from: CompleteBattle,
      target: AttackTarget = "OPPONENT",
      rounds = 0,
      then = (struck: CompleteBattle) => struck,
      type: "damage" | "pierce" = "damage",
    ) => {
      const hitting = structuredClone(from);
      const hit = makeCombatAction({
        target,
        range: 4,
        effects: [hitOf(type, { rounds })],
      });
      const { longitude, latitude } = userOf(hitting, victim);
      insertAction({
        battle: hitting,
        action: hit,
        actorId,
        longitude,
        latitude,
        grid: GRID,
      });
      const struck = applyEffects(hitting, actorId, hit).newBattle;
      if (rounds === 0) return lossOf(from, struck, victim);
      const later = structuredClone(nextRound(then(struck)));
      return lossOf(later, passTurns(structuredClone(later)), victim);
    };
    const open = lossBy("defender", "attacker", spread());
    expect(lossBy("defender", "attacker", walled) / open).toBeCloseTo(0.25, 2);
    expect(lossBy("attacker", "defender", walled) / open).toBeCloseTo(1, 2);
    expect(rowOf(barrier, "EMPTY_GROUND").facts).toContain(
      "Damage over time goes through it, as does damage from the ground that was there before",
    );
    const lasting = [spread(), walled].map((from) =>
      lossBy("defender", "attacker", from, "OPPONENT", 1),
    );
    expect(lasting[1]).toBe(lasting[0]!);
    const grounded = [spread(), walled].map((from) =>
      lossBy("defender", "attacker", from, "GROUND", 1),
    );
    expect(grounded[1]! / grounded[0]!).toBeCloseTo(0.25, 2);
    expect(lossBy("defender", "attacker", spread(), "GROUND", 1, raise)).toBe(
      grounded[0]!,
    );
    // Piercing hits are held back just the same, and say so where they can be.
    const pierced = ([0, 1] as const).map((rounds) => {
      const [free = 0, behind = 0] = [spread(), walled].map((from) =>
        lossBy("defender", "attacker", from, "OPPONENT", rounds, undefined, "pierce"),
      );
      const isNamed = rowOf(hitOf("pierce", { rounds })).facts.some((fact) =>
        fact.endsWith("but a barrier can weaken it"),
      );
      return [behind / free, isNamed];
    });
    expect(pierced).toEqual([
      [expect.closeTo(0.25, 2), true],
      [1, false],
    ]);
    const isThere = [walled, nextRound(structuredClone(walled))].map(
      ({ groundEffects }) => groundEffects.length,
    );
    expect(isThere).toEqual([1, 1]);
    const ended = nextRound(nextRound(structuredClone(walled)));
    expect(ended.groundEffects).toEqual([]);
  });
});

describe("whom an effect on the ground takes", () => {
  it.each([
    ["FRIENDLY", "Each ally takes 30% more damage", "Hits each ally", ["attacker"]],
    ["ENEMIES", "Each opponent takes 30% more damage", undefined, ["defender"]],
    [
      "ALL",
      "Everyone takes 30% more damage",
      "Hits everyone",
      ["attacker", "defender"],
    ],
  ] as const)("%s", (friendlyFire, sentence, note, expected) => {
    const status = makeTag("increasedamagetaken", {
      friendlyFire,
      power: 30,
      rounds: 2,
    });
    expect(fillJutsuSentence(rowOf(status, "GROUND"))).toBe(sentence);
    const isAlly = friendlyFire === "FRIENDLY";
    expect(rowOf(status, "GROUND").facts.includes("You count as an ally")).toBe(isAlly);
    const damage = hitOf("damage", { friendlyFire });
    const notes = rowOf(damage, "GROUND").notes;
    expect(notes.find((text) => text.startsWith("Hits"))).toBe(note);
    // A circle around the defender covers the attacker beside them.
    const area = { target: "GROUND", method: "AOE_CIRCLE_SPAWN" } as const;
    const { newBattle } = cast(makeBattle(), [damage], area);
    const hit = ["attacker", "defender"].filter(
      (id) => lossOf(makeBattle(), newBattle, id) > 0,
    );
    expect(hit).toEqual([...expected]);
  });
});

describe("the main generals", () => {
  it("are the chosen ones, or else the highest", () => {
    const damage = hitOf("damage", {
      calculation: "formula",
      generalTypes: ["Highest"],
    });
    expect(rowOf(damage).notes).toEqual(["Scales with your two main generals"]);
    expect(rowOf(damage).facts).toContain(
      "Main generals are the two picked in the battle settings. An empty pick takes the highest one left",
    );
    const stats = { strength: 40, intelligence: 30, willpower: 20, speed: 10 };
    expect(getHighestGenerals(stats)).toEqual(["strength", "intelligence"]);
    const chosen = { preferredGeneral1: "Speed", preferredGeneral2: "Willpower" };
    expect(getHighestGenerals({ ...stats, ...chosen })).toEqual(["speed", "willpower"]);
  });

  it("change twice when they are named as well", () => {
    const change = (generalTypes: string[]) => {
      const tag = makeTag("decreasestat", {
        power: 10,
        calculation: "percentage",
        direction: "none",
        generalTypes,
        rounds: 2,
      } as never) as ZodAllTags;
      const user = userOf(makeBattle(), "defender");
      // Battles store what a decrease takes as a negative strength.
      adjustStats({ ...makeEffect("decreasestat", tag as never), power: -10 }, user);
      const { strength, intelligence, willpower, speed } = user;
      return {
        text: fillJutsuSentence(rowOf(tag)),
        generals: [strength, intelligence, willpower, speed],
      };
    };
    // The fighters here have Strength and Intelligence as their main generals.
    const every = ["Strength", "Intelligence", "Willpower", "Speed"];
    expect(change([...every, "Highest"])).toEqual({
      text: "Lowers the target's generals by 10%, the two main ones twice",
      generals: [80, 80, 90, 90],
    });
    expect(change(["Strength", "Highest"])).toEqual({
      text: "Lowers the target's Strength and two main generals by 10%",
      generals: [80, 90, 100, 100],
    });
    expect(change(["Highest"])).toMatchObject({
      generals: [90, 90, 100, 100],
    });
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
    expect(row.notes).toEqual(["500 health", "Current round and the next 2"]);
    expect(row.ally).toEqual({ isCopy: false, health: "500", stays: "3 rounds" });
    expect(row.facts).toContain("It has your level and acts on its own");
    const piloted = rowOf({ ...tag, playerControlled: true }, "EMPTY_GROUND");
    expect(piloted.facts).toContain("It has your level, and you control it");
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
    expect(rowOf(clone, "EMPTY_GROUND").ally).toEqual({
      isCopy: true,
      stays: "3 rounds",
    });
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

  it.each([
    ["summon", tag],
    ["clone", makeTag("clone", { power: 40, rounds: 2 })],
  ] as const)(
    "stay for the round of the cast and all their rounds: %s",
    (_type, effect) => {
      expect(rowOf(effect, "EMPTY_GROUND").notes.at(-1)).toBe(
        "Current round and the next 2",
      );
      let battle = call(effect, 50, 100);
      const isThere = [!!creatureOf(battle)];
      for (let round = 1; round <= 3; round += 1) {
        battle = nextRound(battle);
        isThere.push(!!creatureOf(battle));
        battle = passTurns(battle);
      }
      expect(isThere).toEqual([true, true, true, false]);
    },
  );
});
