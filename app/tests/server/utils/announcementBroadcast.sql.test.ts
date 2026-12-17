import { beforeEach, expect, it } from "bun:test";
import { userData } from "@/drizzle/schema";
import { broadcastAnnouncement } from "@/server/utils/announcementBroadcast";
import { insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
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

  it("queues the announcement once for every player in bounded batches, skipping AI", async () => {
    const db = await getTestDatabase();
    const { result, statements } = await recordQueries(() =>
      broadcastAnnouncement(db, 42, { batchSize: 2 }),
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
    const updates = statements.filter((statement) => /^update\b/i.test(statement));
    // 5 players in batches of 2: every statement names at most two rows.
    expect(updates).toHaveLength(3);
    expect(
      updates.map(
        (statement) => statement.match(/`UserData`\.`userId` in \(([^)]*)\)/)?.[1],
      ),
    ).toEqual(["'player-a', 'player-b'", "'player-c', 'player-d'", "'player-e'"]);
  });

  it("includes AI rows for staff broadcasts, as the single statement did", async () => {
    const db = await getTestDatabase();
    expect(await broadcastAnnouncement(db, 7, { players: false, batchSize: 4 })).toBe(
      6,
    );
    expect((await counters()).map(([, unread, ids]) => [unread, ids])).toEqual(
      Array.from({ length: 6 }, () => [4, [1, 7]]),
    );
  });

  it("is a no-op without recipients", async () => {
    const db = await getTestDatabase();
    await resetTables(userData);
    expect(await broadcastAnnouncement(db, 9)).toBe(0);
  });
});
