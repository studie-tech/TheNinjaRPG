import { afterEach, expect, it, setSystemTime } from "bun:test";
import { quest, questHistory, userData } from "@/drizzle/schema";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { handleQuestConsequences } from "@/server/utils/questConsequences";
import { insertQuestHistory, insertQuests, insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("event invitations from quest objectives", () => {
  afterEach(() => setSystemTime());

  it("observes the UTC window, allows hidden invitations and keeps existing attempts", async () => {
    const client = await getTestDatabase();
    await resetTables(questHistory, quest, userData);
    const userId = "invited";
    await insertUsers([{ userId, status: "AWAKE", rank: "JONIN", level: 100 }]);
    const day = "2030-07-14";
    const existing = {
      id: "open",
      questId: "ongoing",
      questType: "event",
      userId,
      startedAt: new Date("2030-07-12T10:00:00Z"),
    } as const;
    const entries = [
      { id: "opens", startsAt: day, endsAt: "2030-07-15", hidden: true },
      { id: "future", startsAt: "2030-07-15" },
      { id: "expires", endsAt: day },
      { id: "closed", endsAt: "2030-07-13", hidden: true },
      { id: "ongoing", endsAt: "2030-07-13" },
      { id: "always", startsAt: null, endsAt: null },
    ];
    await insertQuests(entries.map((q) => ({ ...q, name: q.id, questType: "event" })));
    await insertQuestHistory([existing]);
    const { user } = await fetchUpdatedUser({ client, userId });
    setSystemTime(new Date(day));
    const result = await handleQuestConsequences(
      client,
      user!,
      [{ type: "start_quest", ids: entries.map((q) => q.id) }],
      [],
    );
    expect(result.notifications.sort()).toEqual([
      "Started new quest: always",
      "Started new quest: opens",
    ]);
    const rows = await client.query.questHistory.findMany();
    expect(rows.map((r) => r.questId).sort()).toEqual(["always", "ongoing", "opens"]);
    expect(rows.find((r) => r.questId === "ongoing")).toMatchObject({
      ...existing,
      completed: 0,
      endAt: null,
    });
  });
});
