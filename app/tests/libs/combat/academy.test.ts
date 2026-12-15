import { describe, expect, it } from "bun:test";
import { prepareCombatLesson, settleCombatLesson } from "@/libs/combat/academy";
import { availableUserActions, performBattleAction } from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { dmgConfig } from "@/libs/combat/constants";
import { hasNoAvailableActions } from "@/libs/combat/turn";
import type { CompleteBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { combatLessonDrafts } from "@/libs/quest/combatLessons";
import {
  type CombatLesson,
  QuestTracker,
  QuestValidator,
} from "@/validators/objectives";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

function practice(lesson: CombatLesson) {
  const player = makeBattleUser("player", {
    direction: "left",
    level: 90,
    isAutoCombat: true,
    bloodlineId: "real",
  });
  const foe = makeBattleUser("foe", { direction: "right", isAi: true });
  const battle = makeCompleteBattle({
    width: 12,
    height: 8,
    usersState: [player, foe],
    usersEffects: [makeEffect("stun")],
    activeUserId: "player",
    round: 1,
    battleType: "QUEST",
    createdAt: new Date(0),
    updatedAt: new Date(0),
    roundStartAt: new Date(),
    extraState: {
      dmgConfig,
      aiProfiles: {},
      questBattleSource: { questId: "one", objectiveId: "practice" },
      questData: {
        player: ["one", "two"].map((id) =>
          QuestTracker.parse({ id, goals: [{ id: "practice" }] }),
        ),
      },
    },
  });
  prepareCombatLesson(
    lesson,
    player,
    foe,
    battle.extraState,
    battle.usersEffects,
    dmgConfig,
  );
  return battle;
}

function play(battle: CompleteBattle, id: string, longitude: number) {
  const action = availableUserActions(battle, "player", true, true).find(
    (a) => a.id === id,
  );
  if (!action) throw new Error(`Missing ${id}`);
  return performBattleAction({
    battle,
    action,
    actorId: "player",
    longitude,
    latitude: 2,
    grid: getBattleGrid(20, battle),
  }).newBattle;
}

describe("Academy practice", () => {
  it("creates hidden, linked one-completion quests", () => {
    const [first, second] = combatLessonDrafts("one", "two");
    const draft = {
      ...first,
      startsAt: null,
      endsAt: null,
      tierLevel: null,
      consecutiveObjectives: true,
    };
    expect(QuestValidator.parse(draft).content.objectives).toHaveLength(1);
    expect(QuestValidator.safeParse({ ...draft, teamEnabled: true }).success).toBe(
      false,
    );
    expect(QuestValidator.safeParse({ ...draft, questType: "mission" }).success).toBe(
      false,
    );
    expect(first?.hidden).toBe(true);
    expect(second?.prerequisiteQuestId).toBe("one");
    expect(second?.maxCompletes).toBe(1);
    expect(second?.content.objectives[0]?.combatLesson).toBe("Tinman");
  });
  it("keeps the spar manual, preserves the opponent for a reply and allows defense", () => {
    let battle = practice("First Spar");
    expect(battle.usersState[0]).toMatchObject({
      level: 10,
      isAutoCombat: false,
      bloodlineId: null,
      items: [],
      jutsus: [],
    });
    expect(battle.usersEffects).toHaveLength(0);
    battle = play(battle, "move", 3);
    battle = play(battle, "basicAttack", 4);
    expect(battle.usersState[1]?.curHealth).toBeGreaterThan(0);
    battle = play(battle, "defensiveStance", 3);
    battle = play(battle, "wait", 3);
    expect(hasNoAvailableActions(battle, "player")).toBe(true);
    battle.activeUserId = "foe";
    const reply = performAIaction(battle, getBattleGrid(20, battle), "foe").nextBattle;
    expect(reply.usersState[0]!.curHealth).toBeLessThan(reply.usersState[0]!.maxHealth);
  });
  it("rewards removing Tinman's defense before striking", () => {
    const defended = play(practice("Tinman"), "basicAttack", 3);
    const cleared = play(play(practice("Tinman"), "clear", 3), "basicAttack", 3);
    expect(cleared.usersState[1]!.curHealth).toBeLessThan(
      defended.usersState[1]!.curHealth,
    );
  });
  it("allows a guaranteed exit and leaves a retry, with no credit for other quests", () => {
    const battle = play(practice("Tinman"), "flee", 2);
    expect(battle.usersState[0]?.fledBattle).toBe(true);
    const trackers = settleCombatLesson(battle.extraState, "player", false);
    expect(trackers?.[0]?.goals[0]).toMatchObject({ recentlyDied: true, done: false });
    expect(trackers?.[1]?.goals[0]).toMatchObject({ recentlyDied: false, done: false });
  });
  it("credits only the originating objective once", () => {
    const { extraState } = practice("First Spar");
    expect(settleCombatLesson(extraState, "other", true)).toBeUndefined();
    const trackers = settleCombatLesson(extraState, "player", true);
    expect(trackers?.[0]?.goals[0]?.done).toBe(true);
    expect(trackers?.[1]?.goals[0]?.done).toBe(false);
    expect(settleCombatLesson(extraState, "player", true)).toBeUndefined();
  });
});
