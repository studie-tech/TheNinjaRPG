import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import * as nextServer from "next/server";
import { battle, battleAction, userData } from "@/drizzle/schema";
import { AWAY_TAKEOVER_SECONDS, COMBAT_SECONDS } from "@/libs/combat/constants";
import type { BattleUserState, ExtraState } from "@/libs/combat/types";
import { Pusher } from "@/libs/pusher";
import { combatRouter } from "@/server/api/routers/combat";
import { makeBattleUser, makeCompleteBattle } from "../../../../setup/combat";
import { insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const BATTLE = "away-battle";

describeWithDatabase("an attacked player who never shows up", () => {
  beforeEach(async () => {
    await resetTables(battleAction, battle, userData);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(nextServer, "after").mockImplementation(() => {});
    stubRateLimitTransport({ answerOtherRequests: true });
  });
  afterEach(() => vi.restoreAllMocks());

  /** The defender's turn has been running for `idleSeconds` without an action. */
  const seed = async (
    idleSeconds: number,
    defender: Partial<BattleUserState> = {},
    extraState: Partial<ExtraState> = {},
  ) => {
    const client = await getTestDatabase();
    const turnStart = new Date(Date.now() - idleSeconds * 1000);
    const fighter = (id: string, overrides: Partial<BattleUserState>) =>
      makeBattleUser(id, {
        isAi: false,
        controllerId: id,
        username: id,
        curHealth: 100,
        maxHealth: 100,
        actionPoints: 100,
        latitude: 4,
        iAmHere: false,
        ...overrides,
      });
    await insertUsers(
      ["attacker", "defender"].map((userId) => ({
        userId,
        username: userId,
        status: "BATTLE",
        battleId: BATTLE,
      })),
    );
    await client.insert(battle).values(
      makeCompleteBattle({
        id: BATTLE,
        battleType: "COMBAT",
        activeUserId: "defender",
        width: 13,
        height: 9,
        version: 1,
        round: 1,
        rewardScaling: 1,
        background: "default",
        createdAt: turnStart,
        roundStartAt: turnStart,
        updatedAt: turnStart,
        usersState: [
          fighter("attacker", {
            initiative: 20,
            actionPoints: 0,
            longitude: 3,
            direction: "left",
            isAggressor: true,
            iAmHere: true,
          }),
          fighter("defender", {
            initiative: 10,
            longitude: 8,
            direction: "right",
            ...defender,
          }),
        ],
        usersEffects: [],
        groundEffects: [],
        extraState,
      }),
    );
    const stored = async () => {
      const row = await client.query.battle.findFirst({ where: eq(battle.id, BATTLE) });
      if (!row) throw new Error("missing battle");
      return row;
    };
    return { client, stored };
  };
  const defenderOf = (row: { usersState: BattleUserState[] }) =>
    row.usersState.find((u) => u.userId === "defender");

  it("starts their AI on the opponent's poll and logs it once", async () => {
    const { client, stored } = await seed(AWAY_TAKEOVER_SECONDS + 1);
    const caller = await callerFor(combatRouter, "attacker");
    const { battle: seen } = await caller.getBattle({ battleId: BATTLE });
    expect(seen?.usersState.find((u) => u.userId === "defender")).toMatchObject({
      isAutoCombat: true,
      isAwayTakeover: true,
    });
    const row = await stored();
    expect(row.version).toBe(2);
    expect(row.activeUserId).toBe("defender");
    expect(defenderOf(row)).toMatchObject({ isAutoCombat: true, isAwayTakeover: true });
    await caller.getBattle({ battleId: BATTLE });
    expect((await stored()).version).toBe(2);
    const log = await client.query.battleAction.findMany();
    expect(log.map((entry) => entry.description)).toEqual([
      "defender has not moved, so their AI takes over.",
    ]);
    expect(log[0]?.userId).toBe("defender");
  });

  it("keeps waiting before the idle time is up and for a confirmed defender", async () => {
    const early = await seed(AWAY_TAKEOVER_SECONDS - 5);
    const caller = await callerFor(combatRouter, "attacker");
    await caller.getBattle({ battleId: BATTLE });
    expect((await early.stored()).version).toBe(1);

    await resetTables(battleAction, battle, userData);
    const ready = await seed(AWAY_TAKEOVER_SECONDS + 5, { iAmHere: true });
    await caller.getBattle({ battleId: BATTLE });
    expect((await ready.stored()).version).toBe(1);
    expect(defenderOf(await ready.stored())?.isAutoCombat).toBeFalsy();
  });

  it("does not lose the turn when the opponent stays away until it ran out", async () => {
    const { client, stored } = await seed(COMBAT_SECONDS + 5);
    const caller = await callerFor(combatRouter, "attacker");
    // Acting straight away cannot skip past the defense either
    expect(
      await caller.performAction({
        battleId: BATTLE,
        actionId: "move",
        longitude: 4,
        latitude: 4,
        version: 1,
      }),
    ).toMatchObject({
      updateClient: true,
      notification: "Battle state changed. Choose your action again.",
    });
    expect((await stored()).version).toBe(1);
    const before = Date.now();
    await caller.getBattle({ battleId: BATTLE });
    const row = await stored();
    expect(row.activeUserId).toBe("defender");
    expect(row.round).toBe(1);
    expect(row.roundStartAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(defenderOf(row)).toMatchObject({ isAwayTakeover: true, actionPoints: 100 });
    const log = await client.query.battleAction.findMany();
    expect(log.map((entry) => entry.description)).toEqual([
      "defender has not moved, so their AI takes over.",
    ]);
  });

  it("never lets an action skip the expired turn of a player already taken over", async () => {
    const { client, stored } = await seed(
      COMBAT_SECONDS + 5,
      { isAutoCombat: true, isAwayTakeover: true },
      { replayVersion: -1 },
    );
    const caller = await callerFor(combatRouter, "attacker");
    expect(await caller.performAction({ battleId: BATTLE })).toEqual({
      updateClient: true,
    });
    expect(await stored()).toMatchObject({ version: 1, activeUserId: "defender" });
    await caller.getBattle({ battleId: BATTLE });
    expect(await stored()).toMatchObject({ version: 2, activeUserId: "defender" });
    expect(await client.query.battleAction.findMany()).toMatchObject([
      {
        userId: "defender",
        description: "defender's turn ran out, so it starts again.",
      },
    ]);
  });

  it("accepts the player's own late action instead of taking over", async () => {
    const { stored } = await seed(AWAY_TAKEOVER_SECONDS + 5);
    const caller = await callerFor(combatRouter, "defender");
    await caller.performAction({
      battleId: BATTLE,
      actionId: "move",
      longitude: 7,
      latitude: 4,
      version: 1,
    });
    const saved = defenderOf(await stored());
    expect(saved).toMatchObject({ longitude: 7, isPresent: true });
    expect(saved?.isAutoCombat).toBeFalsy();
  });

  it("counts an explicit choice to stay manual before the AI takes over", async () => {
    const { stored } = await seed(AWAY_TAKEOVER_SECONDS + 1);
    const defender = await callerFor(combatRouter, "defender");
    const attacker = await callerFor(combatRouter, "attacker");
    const { roundStartAt, updatedAt } = await stored();
    const manual = { battleId: BATTLE, enabled: false };
    expect(await defender.toggleAutoCombat(manual)).toMatchObject({ success: true });
    const row = await stored();
    expect(defenderOf(row)?.isPresent).toBe(true);
    expect(row).toMatchObject({ version: 2, roundStartAt, updatedAt });

    expect(await defender.toggleAutoCombat(manual)).toMatchObject({ success: true });
    await attacker.getBattle({ battleId: BATTLE });
    const saved = await stored();
    expect(saved.version).toBe(2);
    expect(defenderOf(saved)?.isAutoCombat).toBeFalsy();
  });

  it("gives control back for good once the player asks for it", async () => {
    const { client, stored } = await seed(AWAY_TAKEOVER_SECONDS + 1);
    const attacker = await callerFor(combatRouter, "attacker");
    const defender = await callerFor(combatRouter, "defender");
    await attacker.getBattle({ battleId: BATTLE });
    expect(
      await defender.toggleAutoCombat({ battleId: BATTLE, enabled: false }),
    ).toMatchObject({ success: true });
    const row = await stored();
    expect(row.updatedAt).toEqual(row.roundStartAt);
    expect(defenderOf(row)).toMatchObject({ isAutoCombat: false, isPresent: true });
    expect(defenderOf(row)?.isAwayTakeover).toBeUndefined();
    // Idle again for longer than the limit, but known to be there
    const later = new Date(Date.now() - (AWAY_TAKEOVER_SECONDS + 5) * 1000);
    await client
      .update(battle)
      .set({ roundStartAt: later, updatedAt: later })
      .where(eq(battle.id, BATTLE));
    await attacker.getBattle({ battleId: BATTLE });
    expect(defenderOf(await stored())?.isAutoCombat).toBe(false);
  });

  it("makes the takeover the player's own choice when they confirm auto combat", async () => {
    const { stored } = await seed(AWAY_TAKEOVER_SECONDS + 1);
    const attacker = await callerFor(combatRouter, "attacker");
    const defender = await callerFor(combatRouter, "defender");
    await attacker.getBattle({ battleId: BATTLE });
    await defender.toggleAutoCombat({ battleId: BATTLE, enabled: true });
    const row = await stored();
    expect(row.updatedAt).toEqual(row.roundStartAt);
    const saved = defenderOf(row);
    expect(saved).toMatchObject({ isAutoCombat: true, isPresent: true });
    expect(saved?.isAwayTakeover).toBeUndefined();
  });

  it("counts a Ready press that lands after the countdown", async () => {
    const { stored } = await seed(AWAY_TAKEOVER_SECONDS + 1);
    const attacker = await callerFor(combatRouter, "attacker");
    const defender = await callerFor(combatRouter, "defender");
    const { roundStartAt, updatedAt } = await stored();
    const ready = await defender.iAmHere({ battleId: BATTLE });
    const row = await stored();
    expect(ready).toMatchObject({
      success: true,
      message: "The fight has already started. You are marked as present.",
      battle: { id: BATTLE, version: row.version },
    });
    expect(defenderOf(row)).toMatchObject({ isPresent: true, iAmHere: false });
    // The running turn keeps its clock
    expect(row.roundStartAt).toEqual(roundStartAt);
    expect(row.updatedAt).toEqual(updatedAt);
    await attacker.getBattle({ battleId: BATTLE });
    expect(defenderOf(await stored())?.isAutoCombat).toBeFalsy();
  });

  it("counts an action as being there", async () => {
    const { stored } = await seed(5);
    const defender = await callerFor(combatRouter, "defender");
    const { battle: seen } = await defender.getBattle({ battleId: BATTLE });
    await defender.performAction({
      battleId: BATTLE,
      actionId: "move",
      longitude: 7,
      latitude: 4,
      version: seen?.version,
    });
    expect(defenderOf(await stored())).toMatchObject({ longitude: 7, isPresent: true });
  });
});
