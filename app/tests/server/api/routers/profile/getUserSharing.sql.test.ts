import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { gameSetting, quest, questHistory, userData, userVote } from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { profileRouter } from "@/server/api/routers/profile";
import { MoveToObjective, SimpleObjective } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertQuests,
  insertUsers,
  insertUserVotes,
} from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "unchanged-profile";
const NOW = new Date();
const scene = {
  reward: ObjectiveReward.parse({}),
  sceneBackground: "",
  sceneCharacters: [],
};

describeWithDatabase("profile.getUser for an unchanged user", () => {
  beforeEach(async () => {
    setSystemTime(NOW);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(questHistory, quest, userVote, userData, gameSetting);
    await insertUsers([
      {
        userId,
        username: "Unchanged",
        rank: "JONIN",
        level: 50,
        primaryElement: "Fire",
        secondaryElement: "Water",
        status: "AWAKE",
        isOutlaw: true,
        regeneration: 0,
        updatedAt: NOW,
        regenAt: NOW,
        lastActiveAt: NOW,
        joinedVillageAt: new Date(NOW.getTime() - 100 * 86_400_000),
      },
    ]);
    await insertUserVotes([{ userId }]);
    await insertQuests([
      {
        id: "counter-achievement",
        questType: "achievement",
        hidden: false,
        content: {
          ...scene,
          objectives: [
            SimpleObjective.parse({ id: "level", task: "user_level", value: 100 }),
            SimpleObjective.parse({ id: "wait", task: "minutes_passed", value: 60 }),
          ],
        },
      },
      {
        id: "overworld-achievement",
        questType: "achievement",
        hidden: false,
        content: {
          ...scene,
          objectives: [
            MoveToObjective.parse({
              id: "visit",
              task: "move_to_location",
              sector: 4,
              longitude: 2,
              latitude: 3,
            }),
          ],
        },
      },
    ]);
  });
  afterEach(() => {
    setSystemTime();
    vi.restoreAllMocks();
  });

  it("answers deep-equal reads apart from their timestamps", async () => {
    const profile = await callerFor(profileRouter, userId);
    const { snapshotAt: _, serverTime: __, ...first } = await profile.getUser();
    setSystemTime(new Date(NOW.getTime() + 30_000));
    const { snapshotAt: ___, serverTime: ____, ...second } = await profile.getUser();

    expect(first.achievementProgress.map((entry) => entry.questId)).toEqual([
      "counter-achievement",
    ]);
    expect(first.userData?.userQuests.map((entry) => entry.questId)).toContain(
      "overworld-achievement",
    );
    expect(
      first.userData?.questData
        ?.find((tracker) => tracker.id === "counter-achievement")
        ?.goals.find((goal) => goal.id === "wait")?.value,
    ).toBe(0);
    expect(second).toEqual(first);
  });
});
