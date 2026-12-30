import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { HUNTING_REQUIRED_EXP } from "@/drizzle/constants";
import {
  huntingHabitat,
  huntingProgress,
  huntingSession,
  quest,
  questHistory,
  userData,
  userItem,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { huntingRouter } from "@/routers/hunting";
import { questsRouter } from "@/routers/quests";
import { getUtcDayKey } from "@/utils/time";
import { postDialogue } from "@/validators/encounter";
import { DialogObjective, InstantWinLoseObjective } from "@/validators/objectives";
import { insertQuests, insertUsers } from "../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const adventure = {
  id: "crossing",
  questType: "hunting",
  huntingRank: "S RANK",
  questRank: "D",
  hidden: false,
  teamEnabled: false,
  consecutiveObjectives: true,
  requiredLevel: 1,
  content: {
    postDialogue: postDialogue.parse({
      topics: [],
      meeting: {
        label: "Visit the watch",
        sector: 1,
        longitude: 2,
        latitude: 2,
        reader: { side: 1, resident: dutyOfficer },
      },
    }),
    objectives: [
      DialogObjective.parse({
        id: "report",
        task: "dialog",
        nextObjectiveId: [{ text: "Report the tracks", nextObjectiveId: "done" }],
      }),
      InstantWinLoseObjective.parse({ id: "done", task: "win_quest" }),
    ],
  },
} satisfies Parameters<typeof insertQuests>[0][number];

describeWithDatabase("Hunter board adventures", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      huntingHabitat,
      huntingProgress,
      huntingSession,
      quest,
      questHistory,
      userItem,
      userData,
    );
    const hunter = {
      status: "AWAKE",
      occupation: "HUNTER",
      rank: "JONIN",
      huntingExperience: HUNTING_REQUIRED_EXP["S RANK"],
      sector: 1,
      level: 50,
      tutorialOn: false,
    } as const;
    await insertUsers([
      { ...hunter, userId: "hunter" },
      { ...hunter, userId: "rookie", huntingExperience: hunter.huntingExperience - 1 },
      { ...hunter, userId: "other", occupation: "GATHERING" },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("keeps closed stories and routine contracts off the adventure list", async () => {
    await insertQuests([
      { ...adventure, id: "hidden", hidden: true },
      { ...adventure, id: "closed", endsAt: getUtcDayKey() },
      { ...adventure, id: "future", startsAt: "2099-12-01" },
      { ...adventure, id: "routine", content: {}, petTaskMinutes: 5 },
      { ...adventure, id: "team", teamEnabled: true },
      { ...adventure, id: "parallel", consecutiveObjectives: false },
    ]);
    const board = await callerFor(huntingRouter, "hunter");
    expect((await board.getBoard()).user?.hasAdventure).toBe(false);
    const jobs = await callerFor(questsRouter, "hunter");
    const list = await jobs.specificQuests({ level: 50, questType: "hunting" });
    expect(list.filter((q) => q.huntingAdventure)).toHaveLength(0);
    expect(list.find((q) => q.id === "routine")?.petTaskMinutes).toBe(5);
    for (const questId of [
      "hidden",
      "closed",
      "future",
      "routine",
      "team",
      "parallel",
    ]) {
      expect((await jobs.startQuest({ questId, userSector: 1 })).success).toBe(false);
    }
    const db = await getTestDatabase();
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
  });

  it("lists and starts a published story only for an eligible Hunter", async () => {
    await insertQuests([{ ...adventure, startsAt: getUtcDayKey() }]);
    const board = await callerFor(huntingRouter, "hunter");
    expect((await board.getBoard()).user?.hasAdventure).toBe(true);
    for (const player of ["rookie", "other", "hunter"]) {
      const jobs = await callerFor(questsRouter, player);
      const list = await jobs.specificQuests({ level: 50, questType: "hunting" });
      expect(list.filter((q) => q.huntingAdventure)).toHaveLength(
        player === "hunter" ? 1 : 0,
      );
      const start = await jobs.startQuest({ questId: adventure.id, userSector: 1 });
      expect(start.success).toBe(player === "hunter");
    }
    const db = await getTestDatabase();
    expect(await db.query.questHistory.findMany()).toMatchObject([
      { questId: adventure.id, userId: "hunter", completed: 0 },
    ]);
    expect((await board.getBoard()).session).toBeFalsy();
  });
});
