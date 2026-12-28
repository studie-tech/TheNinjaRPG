import { expect, it } from "bun:test";
import { economyDaily } from "@/drizzle/schema";
import { recordFlow } from "@/server/utils/economy";
import { afterTasks } from "../../setup/after";
import { deferred } from "../../setup/deferred";
import { planetScaleFixture } from "../../setup/planetscale";
import { aroundStatements } from "../../setup/statements";

it("starts the counter once and lets the request finish while the write is pending", async () => {
  const { database, statements } = planetScaleFixture(() => ({ rowsAffected: 1 }));
  const gate = deferred();
  let started = false;
  const db = aroundStatements(database, economyDaily, async (run) => {
    started = true;
    await gate.promise;
    return run();
  });
  const tasks: Array<() => unknown> = [];
  await afterTasks.run(tasks, () => recordFlow(db, "one", "Combat", 0, 1));
  expect(started).toBe(true);
  expect(tasks).toHaveLength(1);
  gate.resolve();
  for (const task of tasks) await task();
  expect(statements).toHaveLength(1);
});

it("finishes the counter once before returning outside a request", async () => {
  const { database, statements } = planetScaleFixture(() => ({ rowsAffected: 1 }));
  let finished = false;
  const db = aroundStatements(database, economyDaily, async (run) => {
    await run();
    finished = true;
  });
  await recordFlow(db, "one", "Votes", 1);
  expect(finished).toBe(true);
  expect(statements).toHaveLength(1);
});

it("propagates a failed counter inside the credit transaction", async () => {
  const { database, statements } = planetScaleFixture((query) => {
    if (query.startsWith("insert")) throw new Error("Counter failed");
    return {};
  });
  const tasks: Array<() => unknown> = [];
  await expect(
    afterTasks.run(tasks, () =>
      database.transaction((tx) => recordFlow(tx, "one", "PayPal", 10)),
    ),
  ).rejects.toThrow();
  expect(tasks).toHaveLength(0);
  expect(statements).toEqual([
    "BEGIN",
    expect.stringContaining("EconomyDaily"),
    "ROLLBACK",
  ]);
});
