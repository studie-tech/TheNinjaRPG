import { describe, expect, it } from "bun:test";
import type { BattleType } from "@/drizzle/constants";
import {
  defendAwayPlayer,
  findAwayDefender,
  setAutoCombat,
} from "@/libs/combat/awayTakeover";
import {
  AWAY_TAKEOVER_SECONDS,
  AWAY_TURN_RESTARTS,
  COMBAT_SECONDS,
} from "@/libs/combat/constants";
import { maskBattle } from "@/libs/combat/masking";
import type { BattleUserState, ExtraState } from "@/libs/combat/types";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

const TURN_START = 1_000_000;
const DUE = TURN_START + AWAY_TAKEOVER_SECONDS * 1000;

/** An attacker on the left and an unconfirmed defender on the right, whose turn it is. */
const mkBattle = (
  options: {
    defender?: Partial<BattleUserState>;
    attacker?: Partial<BattleUserState>;
    others?: BattleUserState[];
    battleType?: BattleType;
    extraState?: Partial<ExtraState>;
    activeUserId?: string;
  } = {},
) =>
  makeCompleteBattle({
    battleType: options.battleType ?? "COMBAT",
    activeUserId: options.activeUserId ?? "defender",
    roundStartAt: new Date(TURN_START),
    updatedAt: new Date(TURN_START),
    createdAt: new Date(TURN_START),
    extraState: options.extraState ?? {},
    usersState: [
      makeBattleUser("attacker", {
        isAi: false,
        controllerId: "attacker",
        direction: "left",
        isAggressor: true,
        iAmHere: false,
        curHealth: 100,
        ...options.attacker,
      }),
      makeBattleUser("defender", {
        isAi: false,
        controllerId: "defender",
        direction: "right",
        isAggressor: false,
        iAmHere: false,
        curHealth: 100,
        ...options.defender,
      }),
      ...(options.others ?? []),
    ],
  });

describe("findAwayDefender", () => {
  it("waits out the idle time exactly", () => {
    expect(findAwayDefender(mkBattle(), DUE - 1)).toBeUndefined();
    expect(findAwayDefender(mkBattle(), DUE)?.userId).toBe("defender");
  });

  it("gives an opponent's masked view the same answer as the server", () => {
    const masked = maskBattle(mkBattle(), "attacker");
    expect(findAwayDefender(masked, DUE - 1)).toBeUndefined();
    expect(findAwayDefender(masked, DUE)?.userId).toBe("defender");
  });

  it.each([
    ["confirmed the lobby", { iAmHere: true }],
    ["did something in the battle", { isPresent: true }],
    ["already fights on auto", { isAutoCombat: true }],
    ["is a computer opponent", { isAi: true }],
    ["is defeated", { curHealth: 0 }],
    ["fled", { fledBattle: true }],
    ["left the battle", { leftBattle: true }],
    ["stands on the attacker's side", { direction: "left" as const }],
  ])("leaves a defender alone who %s", (_reason, defender) => {
    expect(findAwayDefender(mkBattle({ defender }), DUE)).toBeUndefined();
  });

  it.each([
    ["fled", { fledBattle: true }],
    ["was defeated", { curHealth: 0 }],
    ["left", { leftBattle: true }],
  ])("waits for settlement when the attacker %s", (_reason, attacker) => {
    expect(findAwayDefender(mkBattle({ attacker }), DUE)).toBeUndefined();
  });

  it("never takes over for the attacker", () => {
    expect(
      findAwayDefender(mkBattle({ activeUserId: "attacker" }), DUE),
    ).toBeUndefined();
  });

  it.each(["QUICK_PVP", "SPARRING", "RANKED_PVP", "KAGE_PVP", "ARENA"] as const)(
    "leaves %s alone, which the player chose to enter",
    (battleType) => {
      expect(findAwayDefender(mkBattle({ battleType }), DUE)).toBeUndefined();
    },
  );
});

describe("defendAwayPlayer", () => {
  it("starts the defender's AI once and tells it apart from a chosen handover", () => {
    const battle = mkBattle();
    expect(defendAwayPlayer(battle, DUE)?.takenOver?.userId).toBe("defender");
    expect(battle.usersState[1]).toMatchObject({
      isAutoCombat: true,
      isAwayTakeover: true,
    });
    expect(battle.usersState[0]?.isAutoCombat).toBeFalsy();
    expect(defendAwayPlayer(battle, DUE)).toBeUndefined();
  });

  it("hands over and returns the player's piloted summon with them", () => {
    const summon = makeBattleUser("summon", {
      isSummon: true,
      isPiloted: true,
      controllerId: "defender",
      direction: "right",
    });
    const battle = mkBattle({ others: [summon] });
    defendAwayPlayer(battle, DUE);
    expect(battle.usersState[2]?.isAutoCombat).toBe(true);
    const defender = battle.usersState[1];
    if (!defender) throw new Error("missing defender");
    setAutoCombat(battle, defender, false);
    expect(battle.usersState[2]?.isAutoCombat).toBe(false);
    expect(defender.isAwayTakeover).toBeUndefined();
  });

  const EXPIRED = COMBAT_SECONDS * 1000 + 1;

  it("restarts a turn that ran out before anyone opened the battle again", () => {
    const battle = mkBattle();
    const now = TURN_START + EXPIRED;
    expect(defendAwayPlayer(battle, now)?.takenOver?.userId).toBe("defender");
    expect(battle.roundStartAt.getTime()).toBe(now);
    // Within the time limit the turn runs on undisturbed
    expect(defendAwayPlayer(battle, now + (COMBAT_SECONDS - 2) * 1000)).toBeUndefined();
    expect(battle.roundStartAt.getTime()).toBe(now);
  });

  it.each(["active", "idle"])(
    "preserves an %s turn through the restart limit and resets it next round",
    (activity) => {
      const battle = mkBattle({
        defender: { isAutoCombat: true, isAwayTakeover: true },
      });
      if (activity === "active") battle.updatedAt = new Date(TURN_START + 1);
      let now = TURN_START;
      for (let i = 0; i < AWAY_TURN_RESTARTS; i++) {
        now += EXPIRED;
        expect(defendAwayPlayer(battle, now)?.missed).toBeDefined();
        expect(battle.roundStartAt.getTime()).toBeGreaterThanOrEqual(now - 1);
        expect(battle.updatedAt > battle.roundStartAt).toBe(activity === "active");
      }
      now += EXPIRED;
      expect(defendAwayPlayer(battle, now)).toBeUndefined();
      battle.round += 1;
      expect(defendAwayPlayer(battle, now)).toBeDefined();
    },
  );

  it("lets the turn of a player on auto combat by choice time out", () => {
    const battle = mkBattle({ defender: { isAutoCombat: true } });
    expect(defendAwayPlayer(battle, TURN_START + EXPIRED)).toBeUndefined();
  });

  it("restarts the turn of a summon whose master was taken over", () => {
    const battle = mkBattle({ defender: { isAutoCombat: true, isAwayTakeover: true } });
    const master = battle.usersState.find((u) => u.userId === "defender")!;
    battle.usersState.push({
      ...master,
      userId: "summon",
      controllerId: "defender",
      isSummon: true,
      isAi: true,
      isAwayTakeover: undefined,
    });
    battle.activeUserId = "summon";
    const now = TURN_START + EXPIRED;
    expect(defendAwayPlayer(battle, now)).toBeDefined();
    expect(battle.roundStartAt.getTime()).toBe(now);
  });

  it("frees summons and clones from the takeover when the player takes control", () => {
    const battle = mkBattle({ defender: { isAutoCombat: true, isAwayTakeover: true } });
    const master = battle.usersState.find((u) => u.userId === "defender")!;
    const clone = {
      ...master,
      userId: "clone",
      controllerId: "defender",
      isSummon: true,
      isAi: true,
    };
    battle.usersState.push(clone);
    setAutoCombat(battle, master, false);
    expect(master.isAwayTakeover).toBeUndefined();
    expect(clone.isAwayTakeover).toBeUndefined();
    // A summon nobody pilots keeps acting on its own
    expect(clone.isAutoCombat).toBe(true);
  });
});
