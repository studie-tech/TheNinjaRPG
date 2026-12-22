import { describe, expect, it } from "bun:test";
import { Grid, rectangle } from "honeycomb-grid";
import { actionPointsAfterAction, getDefaultBasicActions } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import type { BattleUserState, CompleteBattle, ExtraState } from "@/libs/combat/types";
import { TerrainHex } from "@/libs/hexgrid";
import {
  ActionUseBasicAction,
  ActionWithEffectHighestPower,
  type AiRuleType,
} from "@/validators/ai";
import { makeEffect } from "../../setup/combat";
import { makeAiBattle, makeAiUser as mkUser } from "./helpers/aiScenario";

/**
 * A player's own AI profile (auto combat) may name the basic actions every ninja has.
 * They run through the same action path a human click uses, so cooldowns and action
 * points apply as usual and an unusable pick falls through to the next rule.
 */

const PROFILE = "profile-basic";

const mkBattle = (rules: AiRuleType[], human: Partial<BattleUserState> = {}) =>
  makeAiBattle({
    battleType: "ARENA",
    activeUserId: "user_h1",
    width: 10,
    height: 10,
    usersState: [
      mkUser({
        userId: "user_h1",
        username: "Human",
        controllerId: "user_h1",
        isAi: false,
        isAutoCombat: true,
        direction: "left",
        aiProfileId: PROFILE,
        longitude: 2,
        latitude: 2,
        // Battles seed cooldown tracking for every basic action, as the combat router does.
        basicActions: Object.values(getDefaultBasicActions(undefined)).map(
          ({ id, lastUsedRound }) => ({ id, lastUsedRound: lastUsedRound ?? 0 }),
        ),
        ...human,
      }),
      mkUser({
        userId: "foe",
        username: "Foe",
        controllerId: "foe",
        longitude: 4,
        latitude: 2,
      }),
    ],
    extraState: {
      aiProfiles: {
        [PROFILE]: { id: PROFILE, name: "basics", includeDefaultRules: false, rules },
      } as unknown as ExtraState["aiProfiles"],
    },
  });

const basicRule = (
  actionId: AiRuleType["action"] extends infer A
    ? A extends { actionId: infer I }
      ? I
      : never
    : never,
  target?: string,
): AiRuleType => ({
  conditions: [],
  action: ActionUseBasicAction.parse({ actionId, ...(target ? { target } : {}) }),
});

const grid = () => new Grid(TerrainHex, rectangle({ width: 10, height: 10 }));
const actor = (battle: CompleteBattle) =>
  battle.usersState.find((u) => u.userId === "user_h1")!;

describe("performAIaction use_basic_action", () => {
  it("takes Offensive Stance at the human action-point cost, then respects its cooldown", () => {
    const battle = mkBattle([basicRule("offensiveStance")]);
    const before = actionPointsAfterAction(
      actor(battle),
      battle,
      getDefaultBasicActions(actor(battle)).basicOffensiveStance,
    );
    const first = performAIaction(battle, grid(), "user_h1");
    expect(first.nextActionId).toBe("offensiveStance");
    const user = actor(first.nextBattle);
    expect(user.actionPoints).toBe(before.apAfter);
    expect(before.apAfter).toBeLessThan(actor(battle).actionPoints);
    expect(
      first.nextBattle.usersEffects.some(
        (e) => e.type === "increasedamagegiven" && e.targetId === "user_h1",
      ),
    ).toBe(true);

    // Same round: the stance is on cooldown, so the rule falls through instead of repeating.
    const second = performAIaction(first.nextBattle, grid(), "user_h1");
    expect(second.nextActionId).not.toBe("offensiveStance");
  });

  it("uses Clear on the targeted opponent", () => {
    const battle = mkBattle([basicRule("clear", "CLOSEST_OPPONENT")]);
    battle.usersEffects.push(
      makeEffect(
        "increasedamagegiven",
        { power: 20, rounds: 3 },
        { id: "foe-buff", targetId: "foe", creatorId: "foe", createdRound: 0 },
      ),
    );
    const { nextActionId, nextBattle } = performAIaction(battle, grid(), "user_h1");
    expect(nextActionId).toBe("clear");
    expect(nextBattle.usersEffects.some((e) => e.id === "foe-buff")).toBe(false);
  });

  it("aims self-targeted actions at the fighter whatever the rule target", () => {
    const battle = mkBattle([basicRule("defensiveStance", "CLOSEST_OPPONENT")]);
    const { nextActionId, nextBattle } = performAIaction(battle, grid(), "user_h1");
    expect(nextActionId).toBe("defensiveStance");
    expect(
      nextBattle.usersEffects.some(
        (e) => e.type === "decreasedamagetaken" && e.targetId === "user_h1",
      ),
    ).toBe(true);
  });

  it("moves a player with Replacement Technique onto empty ground", () => {
    const battle = mkBattle([
      basicRule("replacementTechnique", "EMPTY_GROUND_CLOSEST_TO_OPPONENT"),
    ]);
    const { nextActionId, nextBattle } = performAIaction(battle, grid(), "user_h1");
    expect(nextActionId).toBe("replacementTechnique");
    const user = actor(nextBattle);
    expect([user.longitude, user.latitude]).not.toEqual([2, 2]);
  });

  it("skips Replacement Technique aimed at an occupied tile", () => {
    const battle = mkBattle([basicRule("replacementTechnique", "CLOSEST_OPPONENT")]);
    const { nextActionId, nextBattle } = performAIaction(battle, grid(), "user_h1");
    expect(nextActionId).not.toBe("replacementTechnique");
    expect(nextBattle.usersState.find((u) => u.userId === "foe")?.longitude).toBe(4);
  });

  it("keeps move effects out of a player's highest-power searches", () => {
    const battle = mkBattle([
      {
        conditions: [],
        action: ActionWithEffectHighestPower.parse({
          effect: "move",
          target: "EMPTY_GROUND_CLOSEST_TO_OPPONENT",
        }),
      },
    ]);
    const { nextActionId } = performAIaction(battle, grid(), "user_h1");
    expect(nextActionId).not.toBe("replacementTechnique");
  });

  it("falls through when the basic action is unaffordable", () => {
    // Basic Heal costs chakra.
    const battle = mkBattle([basicRule("basicHeal")], { curChakra: 0 });
    const { nextActionId } = performAIaction(battle, grid(), "user_h1");
    expect(nextActionId).not.toBe("basicHeal");
  });
});
