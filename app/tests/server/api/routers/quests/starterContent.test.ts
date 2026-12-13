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

const questOfType = (id: string, questType: "starter" | "mission") => ({
  id,
  ...QuestValidator.parse({
    name: id,
    description: "Train",
    successDescription: "Done",
    questType,
    hidden: false,
    consecutiveObjectives: false,
    tierLevel: null,
    startsAt: null,
    endsAt: null,
    content: {
      objectives: [
        SimpleObjective.parse({ id: "train", task: "stats_trained", value: 10 }),
      ],
      reward: {},
      sceneCharacters: ["character"],
    },
  }),
});

describeWithDatabase("starter quest content permissions", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    vi.spyOn(socials, "callDiscordContent").mockResolvedValue(undefined);
    await resetTables(actionLog, questHistory, quest, userData);
    await insertUsers([
      { userId: "content", role: "CONTENT" },
      { userId: "content-admin", role: "CONTENT-ADMIN" },
    ]);
    await insertQuests([
      questOfType("starter-quest", "starter"),
      questOfType("mission-quest", "mission"),
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("refuses cloning or deleting a starter quest without starter permission", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(questsRouter, "content", db);

    expect(await caller.clone({ id: "starter-quest" })).toEqual({
      success: false,
      message: "Not allowed to clone starter quests",
    });
    expect(await caller.delete({ id: "starter-quest" })).toEqual({
      success: false,
      message: "Not allowed to delete starter quests",
    });
    expect(await db.query.quest.findMany({ columns: { id: true } })).toHaveLength(2);
    expect(await db.query.actionLog.findMany()).toEqual([]);
  });

  it("lets content editors clone and delete other quests", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(questsRouter, "content", db);

    expect(await caller.clone({ id: "mission-quest" })).toMatchObject({
      success: true,
    });
    expect(await caller.delete({ id: "mission-quest" })).toEqual({
      success: true,
      message: "Quest deleted",
    });
    expect(
      await db.query.quest.findFirst({ where: eq(quest.id, "mission-quest") }),
    ).toBeUndefined();
  });

  it("lets starter editors clone and delete starter quests", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(questsRouter, "content-admin", db);

    const cloned = await caller.clone({ id: "starter-quest" });
    expect(cloned).toMatchObject({ success: true });
    expect(
      await db.query.quest.findFirst({ where: eq(quest.id, cloned.message) }),
    ).toMatchObject({ questType: "starter", name: "starter-quest - copy" });
    expect(await caller.delete({ id: "starter-quest" })).toEqual({
      success: true,
      message: "Quest deleted",
    });
  });
});
