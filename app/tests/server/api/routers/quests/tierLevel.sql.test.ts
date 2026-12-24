import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { actionLog, quest, questHistory, userData } from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import * as socials from "@/libs/socials";
import { questsRouter } from "@/server/api/routers/quests";
import { QuestValidator, SimpleObjective } from "@/validators/objectives";
import { insertQuests, insertUsers } from "../../../../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const questData = (questType: "event" | "tier", tierLevel: number | null) =>
  QuestValidator.parse({
    name: `Quest ${questType}`,
    description: "Train",
    successDescription: "Done",
    questType,
    hidden: false,
    consecutiveObjectives: false,
    tierLevel,
    startsAt: null,
    endsAt: null,
    content: {
      objectives: [
        SimpleObjective.parse({ id: "train", task: "stats_trained", value: 10 }),
      ],
      reward: {},
      sceneCharacters: ["character"],
    },
  });

describeWithDatabase("quest tierLevel uniqueness", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(socials, "callDiscordContent").mockResolvedValue(undefined);
    await resetTables(actionLog, questHistory, quest, userData);
    await insertUsers([{ userId: "editor", role: "OWNER" }]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("copies a non-tier quest holding tierLevel 0 repeatedly, storing NULL", async () => {
    const db = await getTestDatabase();
    await insertQuests([{ id: "event", ...questData("event", 0) }]);
    const caller = callerForDatabase(questsRouter, "editor", db);

    const first = await caller.clone({ id: "event" });
    const second = await caller.clone({ id: "event" });

    expect(first.success).toBe(true);
    expect(second.success).toBe(true);
    for (const copy of [first, second]) {
      const saved = await db.query.quest.findFirst({
        where: eq(quest.id, copy.message),
      });
      expect(saved?.tierLevel).toBeNull();
    }
  });

  it("copies a tier quest without its tier level and hides the copy", async () => {
    const db = await getTestDatabase();
    await insertQuests([{ id: "tier", ...questData("tier", 3) }]);

    const copy = await callerForDatabase(questsRouter, "editor", db).clone({
      id: "tier",
    });

    expect(copy.success).toBe(true);
    const saved = await db.query.quest.findFirst({ where: eq(quest.id, copy.message) });
    expect(saved).toMatchObject({ questType: "tier", tierLevel: null, hidden: true });
  });

  it("stores NULL when a non-tier quest is saved with a tier level", async () => {
    const db = await getTestDatabase();
    await insertQuests([{ id: "event", ...questData("event", null) }]);
    const original = (await db.query.quest.findFirst({
      where: eq(quest.id, "event"),
    }))!;

    const saved = await callerForDatabase(questsRouter, "editor", db).update({
      id: "event",
      data: QuestValidator.parse({ ...original, name: "Renamed", tierLevel: 0 }),
    });

    expect(saved.success).toBe(true);
    const row = await db.query.quest.findFirst({ where: eq(quest.id, "event") });
    expect(row).toMatchObject({ name: "Renamed", tierLevel: null });
  });
});
