import { describe, expect, it } from "bun:test";
import { Grid, rectangle } from "honeycomb-grid";
import { actionPointsAfterAction, getDefaultBasicActions } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { clone } from "@/libs/combat/tags";
import { getTurnControl } from "@/libs/combat/turn";
import type { BattleUserState, CompleteBattle, ExtraState } from "@/libs/combat/types";
import { TerrainHex } from "@/libs/hexgrid";
import {
  ActionEndTurn,
  ActionMoveTowardsOpponent,
  ActionSpecificCombo,
  ActionUseRandomItem,
  ActionUseRandomJutsu,
  ActionUseSpecificItem,
  ActionUseSpecificJutsu,
  ActionWithEffectHighestPower,
  ActionWithHighestPowerItemEffect,
  ActionWithHighestPowerJutsuEffect,
  type AiRuleType,
} from "@/validators/ai";
import {
  makeBattleUserItem,
  makeEffect,
  makeJutsu,
  makeTag,
  makeWeapon,
} from "../../setup/combat";
import { makeAiBattle, makeAiUser as mkUser } from "./helpers/aiScenario";

/**
 * A player's AI rule may name a jutsu that moves or summons. Rules that search by effect
 * or pick at random leave those out, so a jump is only ever made where a rule asks for it.
 */

const PROFILE = "profile-named";
const FREE_TILE = "EMPTY_GROUND_CLOSEST_TO_OPPONENT";
const JUMP = "j-jump";
const SUMMON = "j-summon";
const SCROLL = "i-scroll";
const CREATURE = "creature-1";

/** Strongest damage in the loadout, so a search that considered it would pick it. */
const jump = makeJutsu({
  id: JUMP,
  name: "Jump",
  target: "EMPTY_GROUND",
  range: 4,
  effects: [makeTag("move"), makeTag("damage", { power: 90 })],
});
const summonJutsu = (playerControlled = false) =>
  makeJutsu({
    id: SUMMON,
    name: "Summon",
    target: "EMPTY_GROUND",
    range: 4,
    effects: [
      makeTag("summon", {
        playerControlled,
        aiId: CREATURE,
        aiHp: 1000,
        rounds: 4,
        power: 70,
        powerPerLevel: 0,
        calculation: "percentage",
        target: "INHERIT",
        friendlyFire: "ENEMIES",
        description: "summon",
      }),
    ],
  });

const equip = (jutsuId: string) => ({
  id: `u-${jutsuId}`,
  jutsuId,
  level: 1,
  experience: 0,
  equipped: true,
  lastUsedRound: -99,
  originalCooldown: 0,
});

const mkBattle = (action: AiRuleType["action"], jutsuIds: string[]) =>
  makeAiBattle({
    battleType: "ARENA",
    activeUserId: "user_h1",
    width: 12,
    height: 12,
    usersState: [
      mkUser({
        userId: "user_h1",
        username: "Human",
        controllerId: "user_h1",
        isAi: false,
        isAutoCombat: true,
        direction: "left",
        aiProfileId: PROFILE,
        longitude: 1,
        latitude: 1,
        jutsus: jutsuIds.map(equip),
      }),
      mkUser({
        userId: "foe",
        username: "Foe",
        controllerId: "foe",
        longitude: 9,
        latitude: 1,
      }),
      mkUser({
        userId: "template",
        username: "Creature",
        controllerId: CREATURE,
        isSummon: true,
        isSummonTemplate: true,
        curHealth: 0,
        longitude: 0,
        latitude: 0,
      }),
    ],
    extraState: {
      jutsus: { [JUMP]: jump, [SUMMON]: summonJutsu() },
      aiProfiles: {
        [PROFILE]: {
          id: PROFILE,
          name: "named",
          includeDefaultRules: false,
          rules: [{ conditions: [], action }],
        },
      } as unknown as ExtraState["aiProfiles"],
    },
  });

const act = (battle: CompleteBattle, userId = "user_h1") =>
  performAIaction(
    battle,
    new Grid(TerrainHex, rectangle({ width: 12, height: 12 })),
    userId,
  );
const self = (battle: CompleteBattle) =>
  battle.usersState.find((u) => u.userId === "user_h1")!;

/** Fighters with an id of their own that keep the player's rules. */
const PATROL_COPY = {
  userId: "copy",
  isAi: true,
  isAutoCombat: false,
  isVillageDutyCopy: true as const,
};
const CLONE = {
  userId: "clone",
  isAi: true,
  isSummon: true,
  isOriginal: false,
  isPlayerRuleClone: true as const,
};
/** Let another kind of fighter act with the player's rules; a clone fights beside them. */
const actingAs = (battle: CompleteBattle, fighter: Partial<BattleUserState>) => {
  const player = self(battle);
  if (!fighter.isSummon) return Object.assign(player, fighter);
  const standIn = { ...structuredClone(player), longitude: 1, latitude: 3, ...fighter };
  battle.usersState.push(standIn);
  battle.activeUserId = standIn.userId;
  return standIn;
};
const scroll = () => ({
  [SCROLL]: makeWeapon({
    id: SCROLL,
    itemType: "CONSUMABLE",
    target: "EMPTY_GROUND",
    range: 4,
    effects: [makeTag("move"), makeTag("damage", { power: 90 })],
  }),
});
const carriedScroll = () => [
  makeBattleUserItem({ itemId: SCROLL, equipped: "ITEM_1", lastUsedRound: -99 }),
];
const equipSummonScrollWithMoveFallback = (battle: CompleteBattle) => {
  battle.extraState.items = {
    [SCROLL]: {
      ...scroll()[SCROLL],
      effects: summonJutsu().effects,
      chakraCost: 10,
      destroyOnUse: true,
    },
  };
  self(battle).items = carriedScroll();
  battle.extraState.aiProfiles[PROFILE]!.rules.push({
    conditions: [],
    action: ActionMoveTowardsOpponent.parse({ target: "CLOSEST_OPPONENT" }),
  });
};

describe("a player's AI rules naming movement and summoning jutsu", () => {
  it("jumps towards the opponent when a rule names the jutsu", () => {
    const { nextActionId, nextBattle } = act(
      mkBattle(
        ActionUseSpecificJutsu.parse({
          jutsuId: JUMP,
          target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
        }),
        [JUMP],
      ),
    );
    expect(nextActionId).toBe(JUMP);
    expect(self(nextBattle)).toMatchObject({ longitude: 5, latitude: 1 });
  });

  it("keeps a newly injected jump on cooldown for the next AI action", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({ jutsuId: JUMP, target: FREE_TILE }),
      [],
    );
    battle.extraState.jutsus[JUMP] = {
      ...jump,
      injectableInBattle: true,
      range: 3,
      actionCostPerc: 20,
      cooldown: 4,
    };
    battle.usersEffects.push(
      makeEffect(
        "injectjutsus",
        { jutsuIds: [JUMP], rounds: 3 },
        { targetId: "user_h1" },
      ),
    );
    battle.extraState.aiProfiles[PROFILE]!.rules.push({
      conditions: [],
      action: ActionEndTurn.parse({}),
    });

    const first = act(battle);
    expect(first.nextActionId).toBe(JUMP);
    expect(self(battle).jutsus).toHaveLength(0);
    expect(self(first.nextBattle)).toMatchObject({ longitude: 4, actionPoints: 80 });
    expect(self(first.nextBattle).jutsus[0]).toMatchObject({
      jutsuId: JUMP,
      lastUsedRound: battle.round,
      originalCooldown: 4,
    });

    const second = act(first.nextBattle);
    expect(second.nextActionId).toBe("wait");
    expect(self(second.nextBattle).longitude).toBe(4);
  });

  it("jumps as a step of a combo", () => {
    const { nextActionId } = act(
      mkBattle(
        ActionSpecificCombo.parse({
          comboIds: [JUMP],
          target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
        }),
        [JUMP],
      ),
    );
    expect(nextActionId).toBe(JUMP);
  });

  it("puts the named creature on the battlefield", () => {
    const { nextActionId, nextBattle } = act(
      mkBattle(
        ActionUseSpecificJutsu.parse({
          jutsuId: SUMMON,
          target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
        }),
        [SUMMON],
      ),
    );
    expect(nextActionId).toBe(SUMMON);
    expect(
      nextBattle.usersState.filter(
        (u) => u.controllerId === "user_h1" && u.isSummon && u.curHealth > 0,
      ),
    ).toHaveLength(1);
  });

  it.each([
    ["rule", ActionUseSpecificJutsu.parse({ jutsuId: SUMMON, target: FREE_TILE })],
    ["combo", ActionSpecificCombo.parse({ comboIds: [SUMMON], target: FREE_TILE })],
  ])(
    "passes over a summon named by a %s in a Kage title fight, spending nothing",
    (_, action) => {
      const battle = mkBattle(action, [SUMMON]);
      battle.battleType = "KAGE_PVP";
      battle.extraState.jutsus[SUMMON] = { ...summonJutsu(), chakraCost: 10 };
      battle.extraState.aiProfiles[PROFILE]!.rules.push({
        conditions: [],
        action: ActionMoveTowardsOpponent.parse({ target: "CLOSEST_OPPONENT" }),
      });
      const { nextActionId, nextBattle } = act(battle);
      expect(nextActionId).toBe("move");
      expect(self(nextBattle).curChakra).toBe(self(battle).curChakra);
    },
  );

  it("uses an injected summon only when the battle has a source for it", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({ jutsuId: SUMMON, target: FREE_TILE }),
      [],
    );
    battle.usersState = battle.usersState.filter((u) => !u.isSummonTemplate);
    battle.extraState.jutsus[SUMMON] = {
      ...summonJutsu(),
      injectableInBattle: true,
      chakraCost: 10,
    };
    battle.usersEffects.push(
      makeEffect(
        "injectjutsus",
        { jutsuIds: [SUMMON], rounds: 3 },
        { targetId: "user_h1" },
      ),
    );
    battle.extraState.aiProfiles[PROFILE]!.rules.push({
      conditions: [],
      action: ActionMoveTowardsOpponent.parse({ target: "CLOSEST_OPPONENT" }),
    });
    const move = getDefaultBasicActions(self(battle)).basicMove;
    const { apAfter } = actionPointsAfterAction(self(battle), battle, move);
    const { nextActionId, nextBattle } = act(battle);
    expect(nextActionId).toBe("move");
    expect(self(nextBattle).actionPoints).toBe(apAfter);
    expect(self(nextBattle).curChakra).toBe(self(battle).curChakra);

    battle.usersState.find((u) => u.userId === "foe")!.controllerId = CREATURE;
    expect(act(battle).nextActionId).toBe(SUMMON);
  });

  it("skips a prevented summon scroll and restarts the combo after moving", () => {
    const trap = makeJutsu({
      id: "j-trap",
      target: "EMPTY_GROUND",
      range: 4,
      actionCostPerc: 20,
      effects: [makeTag("damage", { power: 10 })],
    });
    const battle = mkBattle(
      ActionSpecificCombo.parse({ comboIds: [trap.id, SCROLL], target: FREE_TILE }),
      [trap.id],
    );
    battle.extraState.jutsus[trap.id] = trap;
    equipSummonScrollWithMoveFallback(battle);
    const first = act(battle);
    expect(first.nextActionId).toBe(trap.id);
    first.nextBattle.usersEffects.push(
      makeEffect("summonprevent", { rounds: 3 }, { targetId: "user_h1" }),
    );
    const blocked = act(first.nextBattle);
    expect(blocked.nextActionId).toBe("move");
    expect(self(blocked.nextBattle).curChakra).toBe(self(first.nextBattle).curChakra);
    expect(self(blocked.nextBattle).items[0]?.quantity).toBe(1);
    blocked.nextBattle.usersEffects = [];
    const restart = act(blocked.nextBattle);
    expect(restart.nextActionId).toBe(trap.id);
    const cast = act(restart.nextBattle);
    expect(cast.nextActionId).toBe(SCROLL);
    expect(self(cast.nextBattle).items[0]?.quantity).toBe(0);
    expect(cast.nextBattle.usersState).toContainEqual(
      expect.objectContaining({ summonSourceId: CREATURE }),
    );
  });

  it.each([
    ["player", {}, "move"],
    ["patrol copy", PATROL_COPY, "move"],
    ["NPC", { userId: "npc", isAi: true }, SCROLL],
  ])("keeps a %s's rules when a clone outlives its caster", (_, fighter, expected) => {
    const battle = mkBattle(
      ActionUseSpecificItem.parse({ itemId: SCROLL, target: FREE_TILE }),
      [],
    );
    battle.battleType = "KAGE_PVP";
    equipSummonScrollWithMoveFallback(battle);
    const caster = actingAs(battle, fighter);
    const spawn = (creatorId: string, rounds: number, latitude: number) => {
      const effect = makeEffect(
        "clone",
        { power: 100, rounds },
        { creatorId, isNew: true, longitude: 1, latitude },
      );
      clone(battle.usersState, effect, battle.extraState);
      return effect;
    };
    const first = spawn(caster.userId, 2, 3);
    const second = spawn(first.creatorId, 4, 5);
    battle.activeUserId = second.creatorId;
    expect(act(battle, second.creatorId).nextActionId).toBe(expected);
    clone(battle.usersState, { ...first, isNew: false, rounds: 0 });
    expect(act(battle, second.creatorId).nextActionId).toBe(expected);
  });

  it("still jumps in a Kage title fight", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({ jutsuId: JUMP, target: FREE_TILE }),
      [JUMP],
    );
    battle.battleType = "KAGE_PVP";
    expect(act(battle).nextActionId).toBe(JUMP);
  });

  it("lets the AI drive a player-controlled creature it summons on auto combat", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({
        jutsuId: SUMMON,
        target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
      }),
      [SUMMON],
    );
    battle.extraState.jutsus[SUMMON] = summonJutsu(true);
    const { nextBattle } = act(battle);
    const creature = nextBattle.usersState.find((u) => u.isPiloted)!;
    expect(getTurnControl(creature, "user_h1", nextBattle)).toMatchObject({
      isUserTurn: false,
      isAITurn: true,
    });
  });

  it.each([
    ["the player", {}],
    ["their patrol copy", PATROL_COPY],
  ])(
    "tries %s's next rule, spending nothing, while the creature is out",
    (_, fighter) => {
      const battle = mkBattle(
        ActionUseSpecificJutsu.parse({
          jutsuId: SUMMON,
          target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
        }),
        [SUMMON],
      );
      battle.extraState.jutsus[SUMMON] = { ...summonJutsu(), chakraCost: 10 };
      battle.extraState.aiProfiles[PROFILE]!.rules.push({
        conditions: [],
        action: ActionMoveTowardsOpponent.parse({ target: "CLOSEST_OPPONENT" }),
      });
      const caster = actingAs(battle, fighter);
      battle.usersState.push(
        mkUser({
          userId: "live-creature",
          username: "Creature",
          controllerId: caster.userId,
          summonSourceId: CREATURE,
          isSummon: true,
          isOriginal: true,
          longitude: 2,
          latitude: 3,
        }),
      );
      const { nextActionId, nextBattle } = act(battle, caster.userId);
      expect(nextActionId).toBe("move");
      expect(
        nextBattle.usersState.find((u) => u.userId === caster.userId),
      ).toMatchObject({
        curChakra: caster.curChakra,
      });
    },
  );

  it.each([
    ["player", {}],
    ["clone", CLONE],
  ])("keeps a %s's movement item while immobilised", (_, fighter) => {
    const battle = mkBattle(
      ActionUseSpecificItem.parse({
        itemId: SCROLL,
        target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
      }),
      [],
    );
    battle.extraState.items = scroll();
    self(battle).items = carriedScroll();
    const { userId } = actingAs(battle, fighter);
    expect(act(battle, userId).nextActionId).toBe(SCROLL);
    battle.usersEffects.push(
      makeEffect("moveprevent", { rounds: 3 }, { targetId: userId }),
    );
    expect(act(battle, userId).nextActionId).not.toBe(SCROLL);
  });

  it("still uses a named jutsu that does not move while immobilised", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({ jutsuId: "j-hit", target: "CLOSEST_OPPONENT" }),
      ["j-hit"],
    );
    battle.extraState.jutsus["j-hit"] = makeJutsu({
      id: "j-hit",
      name: "Hit",
      target: "OPPONENT",
      range: 10,
      effects: [makeTag("damage", { power: 10 })],
    });
    battle.usersEffects.push(
      makeEffect("moveprevent", { rounds: 3 }, { targetId: "user_h1" }),
    );
    expect(act(battle).nextActionId).toBe("j-hit");
  });

  it("keeps a patrol copy alive when a movement item is all it has left", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({ jutsuId: "not-carried", target: "SELF" }),
      [],
    );
    battle.extraState.items = scroll();
    self(battle).items = carriedScroll();
    const { userId } = actingAs(battle, PATROL_COPY);
    // Stealth hides the stances and the basic attack.
    battle.usersEffects.push(
      makeEffect("stealth", { rounds: 3 }, { targetId: userId }),
    );
    const { nextBattle, nextActionId } = act(battle, userId);
    expect(nextActionId).toBe("wait");
    expect(
      nextBattle.usersState.find((u) => u.userId === userId)!.curHealth,
    ).toBeGreaterThan(0);
  });

  const target = "EMPTY_GROUND_CLOSEST_TO_OPPONENT";
  const searches: [string, AiRuleType["action"]][] = [
    ["random jutsu", ActionUseRandomJutsu.parse({ target })],
    ["random item", ActionUseRandomItem.parse({ target })],
    ["strongest action", ActionWithEffectHighestPower.parse({ target })],
    ["strongest jutsu", ActionWithHighestPowerJutsuEffect.parse({ target })],
    ["strongest item", ActionWithHighestPowerItemEffect.parse({ target })],
    [
      "strongest summon",
      ActionWithHighestPowerJutsuEffect.parse({ target, effect: "summon" }),
    ],
  ];
  const search = (action: AiRuleType["action"], fighter: Partial<BattleUserState>) => {
    const battle = mkBattle(action, [JUMP, SUMMON]);
    battle.extraState.items = scroll();
    self(battle).items = carriedScroll();
    return act(battle, actingAs(battle, fighter).userId).nextActionId as string;
  };

  describe.each(searches)("the %s search", (_, action) => {
    it.each([
      ["the player", {}],
      ["their patrol copy", PATROL_COPY],
      ["their clone", CLONE],
    ])("leaves them out for %s", (_, fighter) => {
      expect([JUMP, SUMMON, SCROLL]).not.toContain(search(action, fighter));
    });

    it.each([
      ["an ordinary AI", { userId: "npc", isAi: true }],
      [
        "the player's creature",
        { userId: "creature", isAi: true, isSummon: true, isOriginal: true },
      ],
    ])("keeps them for %s", (_, fighter) => {
      expect([JUMP, SUMMON, SCROLL]).toContain(search(action, fighter));
    });
  });
});
