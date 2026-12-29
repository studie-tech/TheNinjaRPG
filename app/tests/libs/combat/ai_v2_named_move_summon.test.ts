import { describe, expect, it } from "bun:test";
import type { Jutsu } from "@/drizzle/schema";
import { actionPointsAfterAction, getDefaultBasicActions } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { clone } from "@/libs/combat/tags";
import { getTurnControl } from "@/libs/combat/turn";
import type { BattleUserState, CompleteBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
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
import { validItemInput } from "../../setup/items";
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

const jumpAction = ActionUseSpecificJutsu.parse({ jutsuId: JUMP, target: FREE_TILE });
const summonAction = ActionUseSpecificJutsu.parse({
  jutsuId: SUMMON,
  target: FREE_TILE,
});
const scrollAction = ActionUseSpecificItem.parse({ itemId: SCROLL, target: FREE_TILE });
const moveFallback = ActionMoveTowardsOpponent.parse({ target: "CLOSEST_OPPONENT" });

/** Strongest damage in the loadout, so a search that considered it would pick it. */
const jump = makeJutsu({
  id: JUMP,
  name: "Jump",
  method: "AOE_CIRCLE_SPAWN",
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
    effects: [makeTag("summon", { aiId: CREATURE, playerControlled })],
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

/** Give the player one unconditional rule per action, in priority order. */
const mkBattle = (
  firstAction: AiRuleType["action"],
  jutsuIds: string[],
  ...fallbacks: AiRuleType["action"][]
) =>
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
          userId: "user_h1",
          jutsuLoadoutId: "loadout-1",
          includeDefaultRules: false,
          rules: [firstAction, ...fallbacks].map((action) => ({
            conditions: [],
            action,
          })),
        },
      },
    },
  });

const act = (battle: CompleteBattle, userId = "user_h1") =>
  performAIaction(battle, getBattleGrid(1, battle), userId);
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

/** Put the same targeting and effects on a consumable carried by the player. */
const equipScroll = (
  battle: CompleteBattle,
  { target, method, range, effects, actionCostPerc }: Jutsu,
) => {
  battle.extraState.items = {
    [SCROLL]: makeWeapon({
      ...validItemInput(),
      id: SCROLL,
      itemType: "CONSUMABLE",
      target,
      method,
      range,
      effects,
      actionCostPerc,
      chakraCost: 10,
      destroyOnUse: true,
    }),
  };
  self(battle).items = [
    makeBattleUserItem({ itemId: SCROLL, equipped: "ITEM_1", lastUsedRound: -99 }),
  ];
};

describe("a player's AI rules naming movement and summoning jutsu", () => {
  it("jumps towards the opponent when a rule names the jutsu", () => {
    const { nextActionId, nextBattle } = act(mkBattle(jumpAction, [JUMP]));
    expect(nextActionId).toBe(JUMP);
    expect(self(nextBattle).longitude).toBe(5);
  });

  it("stops using movement scrolls once the player reaches the coordinate", () => {
    const coordinates = { longitude: 3, latitude: 1 };
    const battle = mkBattle(
      ActionUseSpecificItem.parse({
        itemId: SCROLL,
        target: "COORDINATE",
        coordinates,
      }),
      [],
      moveFallback,
    );
    equipScroll(battle, {
      ...jump,
      method: "SINGLE",
      effects: [makeTag("move")],
      actionCostPerc: 20,
    });
    battle.extraState.items[SCROLL]!.stackSize = 3;
    self(battle).items[0]!.quantity = 3;

    const first = act(battle);
    expect(first.nextActionId).toBe(SCROLL);
    expect(self(first.nextBattle)).toMatchObject(coordinates);
    const second = act(first.nextBattle);
    expect(second.nextActionId).toBe("move");
    expect(self(second.nextBattle).items[0]?.quantity).toBe(2);
    expect(self(second.nextBattle).curChakra).toBe(self(first.nextBattle).curChakra);
  });

  it("allows a jump that also deals area damage on the player's tile", () => {
    const battle = mkBattle(
      ActionUseSpecificJutsu.parse({ jutsuId: JUMP, target: "SELF" }),
      [JUMP],
    );
    expect(act(battle).nextActionId).toBe(JUMP);
  });

  it("keeps a newly injected jump on cooldown for the next AI action", () => {
    const battle = mkBattle(jumpAction, [], ActionEndTurn.parse({}));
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
          target: FREE_TILE,
        }),
        [JUMP],
      ),
    );
    expect(nextActionId).toBe(JUMP);
  });

  it.each([
    [
      "a jutsu in an item rule",
      ActionUseSpecificItem.parse({ itemId: JUMP, target: FREE_TILE }),
    ],
    [
      "an item in a jutsu rule",
      ActionUseSpecificJutsu.parse({ jutsuId: SCROLL, target: FREE_TILE }),
    ],
    [
      "a basic action in a combo",
      ActionSpecificCombo.parse({
        comboIds: ["replacementTechnique"],
        target: FREE_TILE,
      }),
    ],
  ])("skips %s and follows the next rule", (_, action) => {
    const battle = mkBattle(action, [JUMP], moveFallback);
    equipScroll(battle, jump);
    const { nextActionId, nextBattle } = act(battle);
    expect(nextActionId).toBe("move");
    expect(self(nextBattle).items[0]?.quantity).toBe(1);
  });

  it("puts the named creature on the battlefield", () => {
    const { nextActionId, nextBattle } = act(mkBattle(summonAction, [SUMMON]));
    expect(nextActionId).toBe(SUMMON);
    expect(
      nextBattle.usersState.filter(
        (u) => u.controllerId === "user_h1" && u.isSummon && u.curHealth > 0,
      ),
    ).toHaveLength(1);
  });

  it("keeps a summon scroll until the creature can fit somewhere on the field", () => {
    const battle = mkBattle(scrollAction, [], moveFallback);
    equipScroll(battle, summonJutsu());
    battle.width = 9;
    battle.height = 8;
    Object.assign(self(battle), { longitude: 3, latitude: 2 });
    Object.assign(battle.usersState[1]!, { longitude: 5, latitude: 5 });
    battle.usersState[2]!.battleFootprintRadius = 2;
    battle.groundEffects = [
      makeEffect("barrier", { rounds: 3 }, { id: "wall-1", longitude: 3, latitude: 5 }),
      makeEffect("barrier", { rounds: 3 }, { id: "wall-2", longitude: 5, latitude: 2 }),
    ];

    const blocked = act(battle);
    expect(blocked.nextActionId).toBe("move");
    expect(self(blocked.nextBattle).items[0]?.quantity).toBe(1);
    expect(self(blocked.nextBattle).curChakra).toBe(self(battle).curChakra);

    battle.groundEffects = [];
    const cast = act(battle);
    expect(cast.nextActionId).toBe(SCROLL);
    expect(cast.nextBattle.usersState).toContainEqual(
      expect.objectContaining({ summonSourceId: CREATURE, battleFootprintRadius: 2 }),
    );
  });

  it.each([
    ["rule", summonAction],
    ["combo", ActionSpecificCombo.parse({ comboIds: [SUMMON], target: FREE_TILE })],
  ])(
    "passes over a summon named by a %s in a Kage title fight, spending nothing",
    (_, action) => {
      const battle = mkBattle(action, [SUMMON], moveFallback);
      battle.battleType = "KAGE_PVP";
      battle.extraState.jutsus[SUMMON] = { ...summonJutsu(), chakraCost: 10 };
      const { nextActionId, nextBattle } = act(battle);
      expect(nextActionId).toBe("move");
      expect(self(nextBattle).curChakra).toBe(self(battle).curChakra);
    },
  );

  it("uses an injected summon only when the battle has a source for it", () => {
    const battle = mkBattle(summonAction, [], moveFallback);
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
      moveFallback,
    );
    battle.extraState.jutsus[trap.id] = trap;
    equipScroll(battle, summonJutsu());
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
    const battle = mkBattle(scrollAction, [], moveFallback);
    battle.battleType = "KAGE_PVP";
    equipScroll(battle, summonJutsu());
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
    const battle = mkBattle(jumpAction, [JUMP]);
    battle.battleType = "KAGE_PVP";
    expect(act(battle).nextActionId).toBe(JUMP);
  });

  it("lets the AI drive a player-controlled creature it summons on auto combat", () => {
    const battle = mkBattle(summonAction, [SUMMON]);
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
      const battle = mkBattle(summonAction, [SUMMON], moveFallback);
      battle.extraState.jutsus[SUMMON] = { ...summonJutsu(), chakraCost: 10 };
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
    const battle = mkBattle(scrollAction, []);
    equipScroll(battle, jump);
    const { userId } = actingAs(battle, fighter);
    expect(act(battle, userId).nextActionId).toBe(SCROLL);
    battle.usersEffects.push(
      makeEffect("moveprevent", { rounds: 3 }, { targetId: userId }),
    );
    const { nextActionId, nextBattle } = act(battle, userId);
    expect(nextActionId).not.toBe(SCROLL);
    const actor = nextBattle.usersState.find((user) => user.userId === userId);
    expect(actor?.items[0]?.quantity).toBe(1);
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
    equipScroll(battle, jump);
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

  const searches: [string, AiRuleType["action"]][] = [
    ["random jutsu", ActionUseRandomJutsu.parse({ target: FREE_TILE })],
    ["random item", ActionUseRandomItem.parse({ target: FREE_TILE })],
    ["strongest action", ActionWithEffectHighestPower.parse({ target: FREE_TILE })],
    ["strongest jutsu", ActionWithHighestPowerJutsuEffect.parse({ target: FREE_TILE })],
    ["strongest item", ActionWithHighestPowerItemEffect.parse({ target: FREE_TILE })],
    [
      "strongest summon",
      ActionWithHighestPowerJutsuEffect.parse({ target: FREE_TILE, effect: "summon" }),
    ],
  ];
  const search = (action: AiRuleType["action"], fighter: Partial<BattleUserState>) => {
    const battle = mkBattle(action, [JUMP, SUMMON]);
    equipScroll(battle, jump);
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
