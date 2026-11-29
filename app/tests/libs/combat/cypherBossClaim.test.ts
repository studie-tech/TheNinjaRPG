import { afterEach, expect, it, vi } from "bun:test";
import { updateBattle } from "@/libs/combat/database";
import type { CombatResult } from "@/libs/combat/types";
import type { DrizzleClient } from "@/server/db";
import * as objectiveWar from "@/server/utils/objectiveWar";
import { cypherRaid } from "../../setup/cypherBoss";

afterEach(() => {
  vi.restoreAllMocks();
});

it.each([false, true])(
  "keeps the Cypher payout inside the winning version claim (World War: %s)",
  async (isWorldWar) => {
    const battle = cypherRaid(
      "raid",
      "player",
      {
        warId: "war",
        huntId: "hunt",
        isWorldWar,
        sideVillageId: "a",
        isAttacker: true,
        initialBossHp: 100,
      },
      100,
    );
    const result = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
    let deleted = false;
    const tx = {
      delete: () => ({ where: async () => ({ rowsAffected: deleted ? 0 : 1 }) }),
    } as unknown as DrizzleClient;
    const transaction = vi.fn(
      async (run: (database: DrizzleClient) => Promise<unknown>) => {
        const value = await run(tx);
        deleted = true;
        return value;
      },
    );
    const client = { transaction } as unknown as DrizzleClient;
    const settle = vi
      .spyOn(objectiveWar, "applyCypherBossBattleResult")
      .mockRejectedValueOnce(new Error("payout failed"))
      .mockResolvedValue(undefined);
    const claim = () => updateBattle(client, result, "player", battle, battle.version);

    await expect(claim()).rejects.toThrow("payout failed");
    expect(deleted).toBe(false);
    expect(settle.mock.calls[0]?.[0]).toBe(tx);
    expect(settle.mock.calls[0]?.[1]).toMatchObject({
      totalDamage: 100,
      receiptId: "cypher-boss:raid",
    });
    expect((await claim())?.battleOver).toBe(true);
    expect(deleted).toBe(true);
    expect(await claim()).toBeNull();
    expect(settle).toHaveBeenCalledTimes(2);
    expect(transaction).toHaveBeenCalledTimes(3);
  },
);

it("commits Cypher queue wake and deletions sequentially inside one transaction", async () => {
  const steps: string[] = [];
  let inFlight = 0;
  const runTxStep = async (step: string) => {
    if (inFlight > 0) throw new Error("transaction in use");
    inFlight++;
    steps.push(step);
    try {
      await Promise.resolve();
      return { rowsAffected: 1 };
    } finally {
      inFlight--;
    }
  };
  let executeIndex = 0;
  const tx = {
    execute: () => runTxStep(executeIndex++ === 0 ? "wake" : "deleteMembers"),
    delete: () => ({ where: () => runTxStep("deleteQueues") }),
  } as unknown as DrizzleClient;
  const transaction = vi.fn(
    async (run: (database: DrizzleClient) => Promise<unknown>) => run(tx),
  );
  const client = {
    query: {
      mpvpBattleQueue: { findMany: async () => [{ id: "q-1" }] },
    },
    transaction,
  } as unknown as DrizzleClient;

  await objectiveWar.cleanupCypherHuntQueues(client, "hunt-1");
  expect(transaction).toHaveBeenCalledTimes(1);
  expect(steps).toEqual(["wake", "deleteMembers", "deleteQueues"]);
});
