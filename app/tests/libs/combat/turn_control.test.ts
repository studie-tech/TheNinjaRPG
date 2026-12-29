import { describe, expect, it } from "bun:test";
import { calcActiveUser } from "@/libs/combat/actions";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import { getTurnControl } from "@/libs/combat/turn";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

describe("getTurnControl truth table", () => {
  const suid = "player1";

  it("human player I control -> user turn, not AI turn", () => {
    expect(
      getTurnControl({ isAi: false, isPiloted: false, controllerId: "player1" }, suid),
    ).toEqual({ isUserTurn: true, isAITurn: false });
  });

  it("AI-driven actor -> AI turn, not user turn", () => {
    expect(
      getTurnControl({ isAi: true, isPiloted: false, controllerId: "ai_123" }, suid),
    ).toEqual({ isUserTurn: false, isAITurn: true });
  });

  it("AI (non-piloted) summon I control -> AI turn, not user turn", () => {
    expect(
      getTurnControl({ isAi: true, isPiloted: false, controllerId: "player1" }, suid),
    ).toEqual({ isUserTurn: false, isAITurn: true });
  });

  it("my piloted summon (isAi true, isPiloted true, mine) -> user turn, not AI turn", () => {
    expect(
      getTurnControl({ isAi: true, isPiloted: true, controllerId: "player1" }, suid),
    ).toEqual({ isUserTurn: true, isAITurn: false });
  });

  it("another player's piloted summon -> neither my user turn nor AI turn", () => {
    expect(
      getTurnControl({ isAi: true, isPiloted: true, controllerId: "player2" }, suid),
    ).toEqual({ isUserTurn: false, isAITurn: false });
  });

  it("another human player's turn -> neither my user turn nor AI turn", () => {
    expect(
      getTurnControl({ isAi: false, isPiloted: false, controllerId: "player2" }, suid),
    ).toEqual({ isUserTurn: false, isAITurn: false });
  });

  it("my own actor on auto combat -> AI turn, not user turn", () => {
    expect(
      getTurnControl(
        { isAi: false, isPiloted: false, isAutoCombat: true, controllerId: "player1" },
        suid,
      ),
    ).toEqual({ isUserTurn: false, isAITurn: true });
  });

  it("another human on auto combat -> AI turn, so any client may drive it", () => {
    expect(
      getTurnControl(
        { isAi: false, isPiloted: false, isAutoCombat: true, controllerId: "player2" },
        suid,
      ),
    ).toEqual({ isUserTurn: false, isAITurn: true });
  });

  it("my piloted summon while I'm on auto combat -> AI turn, not user turn", () => {
    // toggleAutoCombat propagates the flag to piloted summons so they are not
    // stranded without a driver while the action panel is hidden
    expect(
      getTurnControl(
        { isAi: true, isPiloted: true, isAutoCombat: true, controllerId: "player1" },
        suid,
      ),
    ).toEqual({ isUserTurn: false, isAITurn: true });
  });

  describe("puppet control overrides", () => {
    const puppetEffect = (creatorId: string, targetId: string) =>
      makeEffect(
        "puppet",
        { power: 100, apControl: 50, rounds: 2 },
        { creatorId, targetId, createdRound: 1, isNew: false, castThisRound: false },
      );

    it("opponent puppeted by me -> my user turn, not AI turn", () => {
      const me = makeBattleUser("player1", { direction: "left" });
      const foe = makeBattleUser("player2", { direction: "right" });
      const battle = makeCompleteBattle({
        round: 2,
        usersState: [me, foe],
        usersEffects: [puppetEffect("player1", "player2")],
      });
      expect(getTurnControl(foe, "player1", battle)).toEqual({
        isUserTurn: true,
        isAITurn: false,
      });
    });

    it("myself puppeted by another human -> neither my user turn nor AI turn", () => {
      const me = makeBattleUser("player1", { direction: "left" });
      const foe = makeBattleUser("player2", { direction: "right" });
      const battle = makeCompleteBattle({
        round: 2,
        usersState: [me, foe],
        usersEffects: [puppetEffect("player2", "player1")],
      });
      expect(getTurnControl(me, "player1", battle)).toEqual({
        isUserTurn: false,
        isAITurn: false,
      });
    });

    it("opponent puppeted by AI -> AI turn for every human viewer", () => {
      const me = makeBattleUser("player1", { direction: "left" });
      const boss = makeBattleUser("boss1", { isAi: true, direction: "right" });
      const battle = makeCompleteBattle({
        round: 2,
        usersState: [me, boss],
        usersEffects: [puppetEffect("boss1", "player1")],
      });
      expect(getTurnControl(me, "player1", battle)).toEqual({
        isUserTurn: false,
        isAITurn: true,
      });
    });

    it("opponent puppeted by me while I have auto-combat on -> AI turn", () => {
      const me = makeBattleUser("player1", { direction: "left", isAutoCombat: true });
      const foe = makeBattleUser("player2", { direction: "right" });
      const battle = makeCompleteBattle({
        round: 2,
        usersState: [me, foe],
        usersEffects: [puppetEffect("player1", "player2")],
      });
      expect(getTurnControl(foe, "player1", battle)).toEqual({
        isUserTurn: false,
        isAITurn: true,
      });
    });
  });
});

describe("turns that ran out of time", () => {
  it.each([
    ["an AI opponent", { isAi: true }, true],
    ["a player on auto combat", { isAutoCombat: true }, true],
    [
      "a piloted summon on auto combat",
      { isAi: true, isPiloted: true, isAutoCombat: true },
      true,
    ],
    ["a player", {}, false],
    ["a piloted summon", { isAi: true, isPiloted: true }, false],
  ])("%s", (_, control, waits) => {
    const battle = makeCompleteBattle({
      usersState: [
        makeBattleUser("late", { curHealth: 100, ...control }),
        makeBattleUser("reader", { curHealth: 100 }),
      ],
      activeUserId: "late",
      roundStartAt: new Date(Date.now() - COMBAT_SECONDS * 1000),
    });
    const activeId = (canAiTimeOut?: boolean) =>
      calcActiveUser(battle, "reader", 0, { canAiTimeOut }).actor.userId;
    expect(activeId()).toBe(waits ? "late" : "reader");
    expect(activeId(true)).toBe("reader");
  });
});
