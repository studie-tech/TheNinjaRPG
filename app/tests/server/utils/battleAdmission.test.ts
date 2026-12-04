import { describe, expect, it } from "bun:test";
import { MySqlTransaction } from "drizzle-orm/mysql-core";
import type { DrizzleClient } from "@/server/db";
import { commitBattleAdmission, runBattleWrites } from "@/server/utils/battleAdmission";

/** Runs the callback directly and counts how often a transaction was opened. */
const fakeClient = (failFirst?: Error) => {
  const state = { attempts: 0 };
  const client = {
    transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      state.attempts += 1;
      if (failFirst && state.attempts === 1) throw failFirst;
      return run({});
    },
  } as unknown as DrizzleClient;
  return { client, state };
};

const claimFailedMessage = "Claim failed";

describe("commitBattleAdmission", () => {
  it("returns the created battle when admission and claim succeed", async () => {
    const { client } = fakeClient();
    const steps: string[] = [];
    const committed = await commitBattleAdmission({
      client,
      admit: async () => {
        steps.push("admit");
      },
      createBattle: async () => {
        steps.push("create");
        return "battle";
      },
      didClaim: () => true,
      claimFailedMessage,
    });
    expect(committed).toEqual({ success: true, result: "battle" });
    expect(steps).toEqual(["admit", "create"]);
  });

  it("rolls back with the admission's own message before creating the battle", async () => {
    const { client } = fakeClient();
    let created = false;
    const committed = await commitBattleAdmission({
      client,
      admit: async (_tx, reject) => reject("Receipt changed"),
      createBattle: async () => {
        created = true;
      },
      didClaim: () => true,
      claimFailedMessage,
    });
    expect(committed).toEqual({ success: false, message: "Receipt changed" });
    expect(created).toBe(false);
  });

  it("rolls back with the claim message on a partial claim", async () => {
    const { client } = fakeClient();
    const committed = await commitBattleAdmission({
      client,
      createBattle: async () => "battle",
      didClaim: () => false,
      claimFailedMessage,
    });
    expect(committed).toEqual({ success: false, message: claimFailedMessage });
  });

  it("restarts the whole transaction on a deadlock", async () => {
    const { client, state } = fakeClient(new Error("Deadlock found"));
    const committed = await commitBattleAdmission({
      client,
      createBattle: async () => "battle",
      didClaim: () => true,
      claimFailedMessage,
    });
    expect(committed).toEqual({ success: true, result: "battle" });
    expect(state.attempts).toBe(2);
  });

  it("propagates unexpected errors", async () => {
    const { client } = fakeClient(new Error("Connection lost"));
    await expect(
      commitBattleAdmission({
        client,
        createBattle: async () => "battle",
        didClaim: () => true,
        claimFailedMessage,
      }),
    ).rejects.toThrow("Connection lost");
  });
});

/**
 * Writes against a mock session that, like PlanetScale, rejects a statement sent while
 * another one of the same transaction is still running.
 */
const sessionWrites = () => {
  const started: string[] = [];
  let inFlight = 0;
  const write = (name: string, fail?: Error) => async () => {
    started.push(name);
    if (++inFlight > 1) throw new Error(`transaction in use: ${name}`);
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlight -= 1;
    if (fail) throw fail;
    return name;
  };
  return { started, write };
};

const mockTransaction = () =>
  Object.create(MySqlTransaction.prototype) as unknown as DrizzleClient;

describe("runBattleWrites", () => {
  it("runs a transaction's writes one at a time in order", async () => {
    const { started, write } = sessionWrites();
    const results = await runBattleWrites(mockTransaction(), [
      write("battle"),
      write("history"),
      write("claim"),
      write("start action"),
    ]);
    expect(started).toEqual(["battle", "history", "claim", "start action"]);
    expect(results.map((result) => result.status)).toEqual([
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
    ]);
    expect(results[2]).toEqual({ status: "fulfilled", value: "claim" });
  });

  it("stops a transaction at its first failed write so it rolls back", async () => {
    const { started, write } = sessionWrites();
    const failure = new Error("Duplicate entry");
    await expect(
      runBattleWrites(mockTransaction(), [
        write("battle"),
        write("history", failure),
        write("claim"),
      ]),
    ).rejects.toBe(failure);
    expect(started).toEqual(["battle", "history"]);
  });

  it("sends a pooled client's writes together and settles every sibling", async () => {
    const started: string[] = [];
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const write = (name: string, fail?: Error) => async () => {
      started.push(name);
      await gate;
      if (fail) throw fail;
      return name;
    };
    const failure = new Error("Lost connection");
    const pending = runBattleWrites({} as DrizzleClient, [
      write("battle"),
      write("history", failure),
      write("claim"),
    ]);
    // Every write is in flight before any of them finishes.
    expect(started).toEqual(["battle", "history", "claim"]);
    release();
    expect(await pending).toEqual([
      { status: "fulfilled", value: "battle" },
      { status: "rejected", reason: failure },
      { status: "fulfilled", value: "claim" },
    ]);
  });
});
