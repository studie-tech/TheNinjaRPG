import { describe, expect, it, vi } from "bun:test";
import { Grid, rectangle } from "honeycomb-grid";
import type { AiProfile } from "@/drizzle/schema";
import { availableUserActions, getDefaultBasicActions } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { LOOK_AHEAD_MAX_SIMULATIONS } from "@/libs/combat/constants";
import { findLookAheadAction } from "@/libs/combat/lookAhead";
import type { BattleUserState, CompleteBattle } from "@/libs/combat/types";
import { TerrainHex } from "@/libs/hexgrid";
import {
  ActionUseBasicAction,
  ActionUseSpecificJutsu,
  type AiRuleType,
  getBackupRules,
} from "@/validators/ai";
import { makeEffect, makeJutsu, makeTag } from "../../setup/combat";
import { makeAiBattle, makeAiUser } from "./helpers/aiScenario";

const AWAY = "user_away";
const OWN = "own-profile";
const mkGrid = () => {
  const grid = new Grid(TerrainHex, rectangle({ width: 10, height: 10 }));
  for (const tile of grid) tile.cost = 1;
  return grid;
};

const damage = (power: number, over = {}) =>
  makeTag("damage", {
    power,
    powerPerLevel: 0,
    calculation: "static",
    rounds: 0,
    target: "INHERIT",
    friendlyFire: "ENEMIES",
    ...over,
  });
const strike = (
  id: string,
  power: number,
  over: Parameters<typeof makeJutsu>[0] = {},
) =>
  makeJutsu({
    id,
    name: id,
    battleDescription: "%user strikes %target",
    range: 5,
    actionCostPerc: 60,
    effects: [damage(power)],
    ...over,
  });
const WEAK = strike("j-weak", 50);
const STRONG = strike("j-strong", 400);
/** A jutsu the player casts on themselves; no default rule ever plays it. */
const selfCast = (id: string, effect: ReturnType<typeof makeTag>, cost = 20) =>
  makeJutsu({
    id,
    name: id,
    target: "SELF",
    range: 0,
    actionCostPerc: cost,
    effects: [effect],
  });
const GUARD = makeTag("decreasedamagetaken", {
  power: 80,
  powerPerLevel: 0,
  calculation: "percentage",
  rounds: 2,
  target: "INHERIT",
});

const profile = (id: string, rules: AiRuleType[]): AiProfile => ({
  id,
  userId: id,
  jutsuLoadoutId: null,
  includeDefaultRules: true,
  rules: [...rules, ...getBackupRules()],
});
const BASIC_ACTIONS = Object.values(
  getDefaultBasicActions(makeAiUser({ userId: AWAY, rank: "JONIN" })),
).map(({ id }) => ({ id, lastUsedRound: -99 }));
const useJutsu = (
  jutsuId: string,
  target: "SELF" | "CLOSEST_OPPONENT" = "CLOSEST_OPPONENT",
): AiRuleType => ({
  conditions: [],
  action: ActionUseSpecificJutsu.parse({ jutsuId, target }),
});

/** An away player whose AI took over, four tiles from the attacker. */
const mkBattle = (
  options: {
    away?: Partial<BattleUserState>;
    attacker?: Partial<BattleUserState>;
    jutsus?: ReturnType<typeof makeJutsu>[];
    ownRules?: AiRuleType[];
    sharedCooldowns?: Record<string, number>;
    others?: BattleUserState[];
  } = {},
): CompleteBattle => {
  const jutsus = options.jutsus ?? [WEAK, STRONG];
  return makeAiBattle({
    battleType: "COMBAT",
    round: 1,
    activeUserId: AWAY,
    width: 10,
    height: 10,
    usersState: [
      makeAiUser({
        userId: AWAY,
        controllerId: AWAY,
        username: "Away",
        isAi: false,
        isAutoCombat: true,
        isAwayTakeover: true,
        rank: "JONIN",
        basicActions: BASIC_ACTIONS,
        aiProfileId: options.ownRules ? OWN : "Default",
        longitude: 6,
        latitude: 4,
        jutsus: jutsus.map(({ id }) => ({
          id: `u-${id}`,
          jutsuId: id,
          level: 1,
          experience: 0,
          equipped: true,
          lastUsedRound: -99,
          originalCooldown: 0,
        })),
        ...options.away,
      }),
      makeAiUser({
        userId: "attacker",
        controllerId: "attacker",
        username: "Attacker",
        isAi: false,
        direction: "left",
        isAggressor: true,
        curHealth: 1000,
        maxHealth: 1000,
        longitude: 2,
        latitude: 4,
        ...options.attacker,
      }),
      ...(options.others ?? []),
    ],
    extraState: {
      sharedCooldowns: options.sharedCooldowns ?? {},
      jutsus: Object.fromEntries(jutsus.map((jutsu) => [jutsu.id, jutsu])),
      aiProfiles: {
        Default: profile("Default", []),
        ...(options.ownRules ? { [OWN]: profile(OWN, options.ownRules) } : {}),
      },
    },
  });
};
/** Every action of one turn, in order. */
const playTurn = (battle: CompleteBattle) => {
  const grid = mkGrid();
  const played: string[] = [];
  let current = battle;
  while (played.length < 10) {
    const { nextBattle, nextActionId } = performAIaction(current, grid, AWAY);
    if (!nextActionId || nextActionId === "wait") break;
    played.push(nextActionId);
    current = nextBattle;
  }
  return played;
};
const act = (battle: CompleteBattle) => performAIaction(battle, mkGrid(), AWAY);

describe("the AI of an away player", () => {
  it("casts what helps most instead of walking up first", () => {
    expect(act(mkBattle()).nextActionId).toBe(STRONG.id);
    const chosenAuto = mkBattle({ away: { isAwayTakeover: undefined } });
    expect(act(chosenAuto).nextActionId).toBe("move");
  });

  it("follows the player's own rule while it applies, then looks ahead", () => {
    const ownRules = [useJutsu(WEAK.id)];
    expect(act(mkBattle({ ownRules })).nextActionId).toBe(WEAK.id);
    const battle = mkBattle({ ownRules });
    battle.extraState.jutsus[WEAK.id] = { ...WEAK, cooldown: 5 };
    battle.round = 3;
    Object.assign(battle.usersState[0]!.jutsus[0]!, {
      lastUsedRound: battle.round - 1,
      originalCooldown: 5,
    });
    expect(act(battle).nextActionId).toBe(STRONG.id);
  });

  it("looks ahead for a player whose profile holds only the backup rules", () => {
    expect(act(mkBattle({ ownRules: [] })).nextActionId).toBe(STRONG.id);
  });

  it("weighs the gain against the action points", () => {
    const costly = strike("j-costly", 450, { actionCostPerc: 100 });
    expect(act(mkBattle({ jutsus: [costly, STRONG] })).nextActionId).toBe(STRONG.id);
  });

  it("walks up before spending points on itself when no attack reaches", () => {
    const short = strike("j-short", 400, { range: 1 });
    const battle = mkBattle({ jutsus: [short, selfCast("j-guard", GUARD)] });
    expect(playTurn(battle)[0]).toBe("move");
  });

  it("still uses its turn when the way to the attacker is blocked", () => {
    const short = strike("j-short", 400, { range: 1 });
    const grid = mkGrid();
    const origin = grid.getHex({ col: 6, row: 4 })!;
    const guards = grid
      .filter((tile) => grid.distance(origin, tile) === 1)
      .toArray()
      .map((tile, i) =>
        makeAiUser({ userId: `guard-${i}`, longitude: tile.col, latitude: tile.row }),
      );
    expect(guards).toHaveLength(6);
    const guard = selfCast("j-guard", GUARD);
    const battle = mkBattle({ jutsus: [short, guard], others: guards });
    expect(act(battle).nextActionId).toBe(guard.id);
  });

  /** An attack that costs all the health the player has left. */
  const deadly = (over: Parameters<typeof makeJutsu>[0] = {}) =>
    strike("j-deadly", 900, { healthCost: 40, actionCostPerc: 40, ...over });

  it.each([
    ["an attack", {}, {}],
    // Taking the attacker along is still a defeat
    ["an attack that also defeats the attacker", {}, { curHealth: 500 }],
    // The look-ahead never tries these, so only the later rules could play them
    ["a jutsu it skips", { effects: [damage(900), makeTag("stealth")] }, {}],
  ])("does not let %s kill the player", (_name, over, attacker) => {
    const battle = mkBattle({
      jutsus: [deadly(over)],
      away: { curHealth: 40, longitude: 3, rank: "STUDENT" },
      attacker: { curHealth: 9000, maxHealth: 9000, ...attacker },
    });
    expect(playTurn(battle)).not.toContain("j-deadly");
  });

  it("does not let an attack on a barrier in the way kill the player", () => {
    const battle = mkBattle({
      jutsus: [deadly({ range: 4 })],
      away: { curHealth: 40, longitude: 8, rank: "STUDENT" },
    });
    for (let latitude = 0; latitude < 10; latitude++)
      battle.groundEffects.push(
        makeEffect(
          "barrier",
          { power: 5000, rounds: 5 },
          {
            id: `wall-${latitude}`,
            creatorId: "attacker",
            longitude: 5,
            latitude,
          },
        ),
      );
    expect(playTurn(battle)).not.toContain("j-deadly");
  });

  describe("when running damage is about to kill the player", () => {
    const doomed = (jutsus: ReturnType<typeof makeJutsu>[]) => {
      const battle = mkBattle({
        jutsus,
        away: { curHealth: 20 },
        attacker: { curHealth: 300 },
      });
      battle.usersEffects.push(
        makeEffect(
          "damage",
          { power: 500, calculation: "static", rounds: 2 },
          {
            targetId: AWAY,
            targetType: "user",
            creatorId: "attacker",
            castThisRound: false,
            isNew: false,
          },
        ),
      );
      return battle;
    };
    const lives = (battle: CompleteBattle) =>
      act(battle).nextBattle.usersState[0]!.curHealth > 0;

    it("saves them if it can", () => {
      const cleanse = selfCast(
        "j-cleanse",
        makeTag("cleanse", { power: 100, powerPerLevel: 0, rounds: 0 }),
      );
      expect(lives(doomed([STRONG, cleanse]))).toBe(true);
    });

    it("takes the attacker along if it cannot", () => {
      const { nextActionId, nextBattle } = act(doomed([STRONG]));
      expect(nextActionId).toBe(STRONG.id);
      expect(nextBattle.usersState.map((u) => u.curHealth)).toEqual([0, 0]);
    });
  });

  it("picks one jutsu per turn and leaves the rest of it to the default rules", () => {
    const first = strike("j-first", 400, { cooldown: 5, actionCostPerc: 40 });
    const guard = selfCast("j-guard", GUARD, 40);
    const battle = mkBattle({ jutsus: [first, guard], away: { longitude: 3 } });
    const played = playTurn(battle);
    expect(played).toContain(first.id);
    expect(played.length).toBeGreaterThan(1);
    expect(played).not.toContain(guard.id);
  });

  it("counts a jutsu played by the player's own rules as the one of the turn", () => {
    const buff = selfCast(
      "j-buff",
      makeTag("increasedamagegiven", { power: 20, rounds: 2 }),
    );
    const played = playTurn(
      mkBattle({
        jutsus: [{ ...buff, cooldown: 5 }, selfCast("j-guard", GUARD)],
        ownRules: [useJutsu(buff.id, "SELF")],
      }),
    );
    expect(played.slice(0, 2)).toEqual([buff.id, "move"]);
    expect(played).not.toContain("j-guard");
  });

  it("still picks a jutsu after a basic action of the player's own rules", () => {
    const clears = strike("j-clears", 50, {
      effects: [damage(50), makeTag("clear", { power: 100, rounds: 0 })],
    });
    const cheap = strike("j-cheap", 400, { actionCostPerc: 30 });
    const played = playTurn(
      // Clear puts every jutsu that clears on cooldown along with it
      mkBattle({
        jutsus: [clears, cheap],
        ownRules: [
          {
            conditions: [],
            action: ActionUseBasicAction.parse({
              actionId: "clear",
              target: "CLOSEST_OPPONENT",
            }),
          },
        ],
        sharedCooldowns: { clear: 3 },
      }),
    );
    expect(played.slice(0, 2)).toEqual(["clear", cheap.id]);
  });

  it("does not put off a rescue when the attacker is next to it", () => {
    const battle = mkBattle({
      jutsus: [
        selfCast("j-heal", makeTag("heal", { power: 300, calculation: "static" })),
      ],
      away: { curHealth: 100, maxHealth: 1000, longitude: 3 },
    });
    expect(act(battle).nextActionId).toBe("j-heal");
  });

  it("prefers a strong protection over a weak hit", () => {
    const guard = selfCast("j-guard", GUARD, 60);
    expect(act(mkBattle({ jutsus: [WEAK, guard] })).nextActionId).toBe(guard.id);
    expect(act(mkBattle({ jutsus: [STRONG, guard] })).nextActionId).toBe(STRONG.id);
  });

  it("looks ahead instead of following the shared Default rules", () => {
    const battle = mkBattle();
    battle.extraState.aiProfiles.Default = profile("Default", [useJutsu(WEAK.id)]);
    expect(act(battle).nextActionId).toBe(STRONG.id);
  });

  it.each([
    ["flee", "SELF"],
    ["onehitkill", "INHERIT"],
    ["stealth", "SELF"],
  ] as const)("leaves a jutsu with %s alone", (type, target) => {
    const special = strike("j-special", 0, {
      effects: [damage(900), makeTag(type, { power: 100, rounds: 2, target })],
    });
    expect(act(mkBattle({ jutsus: [special, STRONG] })).nextActionId).toBe(STRONG.id);
  });

  it("leaves only the chosen action behind", () => {
    const battle = mkBattle();
    const untouched = structuredClone(battle);
    const { nextBattle, aiDescriptions } = act(battle);
    expect(structuredClone(battle)).toEqual(untouched);
    // The opponent must not learn about jutsu that were only tried out
    expect(nextBattle.extraState.revealedActions?.jutsuIds).toEqual([STRONG.id]);
    expect(nextBattle.usersState[0]!.usedActions.map(({ id }) => id)).toEqual([
      STRONG.id,
    ]);
    expect(aiDescriptions.map((text) => text.trim())).toEqual([
      "j-strong: Away strikes Attacker",
    ]);
  });

  it("still acts when one jutsu cannot be resolved", () => {
    const broken = strike("j-broken", 900);
    // The engine throws on a general list it cannot read
    Object.assign(broken.effects[0]!, { generalTypes: 5 });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(act(mkBattle({ jutsus: [broken, STRONG] })).nextActionId).toBe(STRONG.id);
      expect(logged).toHaveBeenCalledTimes(1);
    } finally {
      logged.mockRestore();
    }
  });
});

describe("findLookAheadAction", () => {
  const search = (battle: CompleteBattle, opponents: BattleUserState[]) => {
    const tried: { id: string; long: number }[] = [];
    const best = findLookAheadAction({
      battle,
      grid: mkGrid(),
      user: battle.usersState[0]!,
      actions: availableUserActions(battle, AWAY, true, true),
      opponents,
      allyIds: new Set([AWAY]),
      simulate: ({ action, long }) => {
        tried.push({ id: action.id, long });
        return battle;
      },
    });
    return { tried, best };
  };

  it("tries every action on the nearest opponent first and stops at the limit", () => {
    const jutsus = Array.from({ length: 15 }, (_, i) => strike(`j-${i}`, 50));
    const opponents = [2, 3, 4].map((longitude) =>
      makeAiUser({ userId: `foe-${longitude}`, longitude, latitude: 4 }),
    );
    const battle = mkBattle({ jutsus, others: opponents });
    const { tried, best } = search(battle, opponents);
    // The first try is ending the turn, which the others are compared with
    expect(tried[0]!.id).toBe("wait");
    expect(tried).toHaveLength(1 + LOOK_AHEAD_MAX_SIMULATIONS);
    const nearest = tried.filter(({ id, long }) => id.startsWith("j-") && long === 4);
    expect(nearest).toHaveLength(jutsus.length);
    // Nothing changed in any outcome, so nothing is worth its action points
    expect(best).toBeUndefined();
  });

  it("considers jutsu only, and none that runs away", () => {
    const flee = strike("j-flee", 50, { effects: [damage(50), makeTag("flee")] });
    const { tried } = search(mkBattle({ jutsus: [flee, STRONG] }), [
      makeAiUser({ userId: "foe", longitude: 5, latitude: 4 }),
    ]);
    expect(tried.map(({ id }) => id)).toEqual(["wait", STRONG.id]);
  });
});
