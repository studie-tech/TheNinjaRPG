import { beforeEach, expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import { userData } from "@/drizzle/schema";
import { broadcastAnnouncement } from "@/server/utils/announcementBroadcast";
import { insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  queryRawSql,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const counters = async () => {
  const db = await getTestDatabase();
  return (
    await db.query.userData.findMany({ orderBy: (row, { asc }) => asc(row.userId) })
  ).map((row) => [row.userId, row.unreadNotifications, row.unreadNotificationIds]);
};

describeWithDatabase("Batched announcement broadcast", () => {
  beforeEach(async () => {
    await resetTables(userData);
    await insertUsers([
      ...["a", "b", "c", "d", "e"].map((id) => ({ userId: `player-${id}` })),
      { userId: "player-ai", isAi: true },
    ]);
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ unreadNotifications: 3, unreadNotificationIds: [1] });
  });

  it("queues the announcement once for every player across keyset pages and UPDATE chunks, skipping AI", async () => {
    const db = await getTestDatabase();
    const { result, statements } = await recordQueries(() =>
      broadcastAnnouncement(db, 42, { selectBatchSize: 3, updateBatchSize: 2 }),
    );
    expect(result).toBe(5);
    expect(await counters()).toEqual([
      ["player-a", 4, [1, 42]],
      ["player-ai", 3, [1]],
      ["player-b", 4, [1, 42]],
      ["player-c", 4, [1, 42]],
      ["player-d", 4, [1, 42]],
      ["player-e", 4, [1, 42]],
    ]);
    const selects = statements.filter((statement) => /^select\b/i.test(statement));
    const updates = statements.filter((statement) => /^update\b/i.test(statement));
    // 5 players with SELECT page size 3 and UPDATE chunk size 2: 2 keyset pages and 3 writes.
    expect(selects).toHaveLength(2);
    expect(updates).toHaveLength(3);
    expect(
      updates.map(
        (statement) => statement.match(/`UserData`\.`userId` in \(([^)]*)\)/)?.[1],
      ),
    ).toEqual(["'player-a', 'player-b'", "'player-c'", "'player-d', 'player-e'"]);
  });

  it("includes AI rows for staff broadcasts across keyset pages and UPDATE chunks", async () => {
    const db = await getTestDatabase();
    const { result, statements } = await recordQueries(() =>
      broadcastAnnouncement(db, 7, {
        players: false,
        selectBatchSize: 4,
        updateBatchSize: 2,
      }),
    );
    expect(result).toBe(6);
    expect((await counters()).map(([, unread, ids]) => [unread, ids])).toEqual(
      Array.from({ length: 6 }, () => [4, [1, 7]]),
    );
    expect(statements.filter((statement) => /^select\b/i.test(statement))).toHaveLength(
      2,
    );
    expect(statements.filter((statement) => /^update\b/i.test(statement))).toHaveLength(
      3,
    );
  });

  it("keeps each default-size UPDATE batch on a primary-key range plan for both audiences", async () => {
    // Seed enough rows that a 200-key batch is selective, so a full table/index scan is never
    // chosen unless the IN list overflows MySQL's range_optimizer_max_mem_size.
    await resetTables(userData);
    await insertUsers(
      Array.from({ length: 4500 }, (_, index) => ({
        userId: `plan-${String(index).padStart(4, "0")}`,
        username: `plan-${index}`,
        isAi: index >= 4450,
      })),
    );
    const db = await getTestDatabase();
    await db.execute(sql`ANALYZE TABLE ${userData}`);

    const playerRun = await recordQueries(() =>
      broadcastAnnouncement(db, 100, { players: true }),
    );
    expect(playerRun.result).toBe(4450);
    const playerSelects = playerRun.statements.filter((s) => /^select\b/i.test(s));
    const playerUpdates = playerRun.statements.filter((s) => /^update\b/i.test(s));
    // 4450 players: 3 keyset SELECT pages (2000 + 2000 + 450), 23 UPDATE batches (22x200 + 1x50).
    expect(playerSelects).toHaveLength(3);
    expect(playerUpdates).toHaveLength(23);
    const [playerPlan] = await queryRawSql<{ type: string; key: string }>(
      `EXPLAIN FORMAT=TRADITIONAL ${playerUpdates[0]}`,
    );
    expect(playerPlan).toMatchObject({ type: "range", key: "PRIMARY" });

    const allRun = await recordQueries(() =>
      broadcastAnnouncement(db, 101, { players: false }),
    );
    expect(allRun.result).toBe(4500);
    const allSelects = allRun.statements.filter((s) => /^select\b/i.test(s));
    const allUpdates = allRun.statements.filter((s) => /^update\b/i.test(s));
    // 4500 rows: 3 keyset SELECT pages (2000 + 2000 + 500), 23 UPDATE batches (22x200 + 1x100).
    expect(allSelects).toHaveLength(3);
    expect(allUpdates).toHaveLength(23);
    const [allPlan] = await queryRawSql<{ type: string; key: string }>(
      `EXPLAIN FORMAT=TRADITIONAL ${allUpdates[0]}`,
    );
    expect(allPlan).toMatchObject({ type: "range", key: "PRIMARY" });
  }, 20_000);

  it("is a no-op without recipients", async () => {
    const db = await getTestDatabase();
    await resetTables(userData);
    expect(await broadcastAnnouncement(db, 9)).toBe(0);
  });
});
