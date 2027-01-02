import { afterEach, describe, expect, it, setSystemTime } from "bun:test";
import type { Quest } from "@/drizzle/schema";
import { filterQuestTrackersForDbPersist, getNewTrackers } from "@/libs/quest";
import { mockAchievementHistoryEntries } from "@/libs/quest/projection";
import { MoveToObjective, SimpleObjective } from "@/validators/objectives";
import { trackerGoal, trackerQuest, trackerUser } from "../../setup/quest";

const CREATED_AT = new Date("2025-01-01T00:00:00.000Z");
const NOW = new Date("2026-12-01T12:00:00.000Z");

const achievement = (id: string, objectives: object[]) =>
  trackerQuest(id, objectives, "achievement", {
    maxAttempts: 0,
    maxCompletes: 1,
    createdAt: CREATED_AT,
  }) as unknown as Quest;

const minutesAchievement = achievement("minutes", [
  SimpleObjective.parse({ id: "wait", task: "minutes_passed", value: 60 }),
]);
const levelAchievement = achievement("level", [
  SimpleObjective.parse({ id: "reach", task: "user_level", value: 100 }),
]);

/** A fresh profile read: loaded user, placeholders and trackers projected from scratch. */
const project = (achievements: Quest[]) => {
  const user = trackerUser([], [], { userId: "player" });
  user.userQuests.push(...mockAchievementHistoryEntries(achievements, user));
  const { trackers } = getNewTrackers(user, [{ task: "any" }]);
  return { user, trackers };
};

afterEach(() => setSystemTime());

describe("achievement placeholders", () => {
  it("project deep-equal placeholders and trackers for an unchanged user", () => {
    setSystemTime(NOW);
    const first = project([minutesAchievement, levelAchievement]);
    setSystemTime(new Date(NOW.getTime() + 90_000));
    const second = project([minutesAchievement, levelAchievement]);
    expect(second.user.userQuests).toEqual(first.user.userQuests);
    expect(second.trackers).toEqual(first.trackers);
    expect(first.user.userQuests.map((entry) => entry.startedAt)).toEqual([
      CREATED_AT,
      CREATED_AT,
    ]);
  });

  it("keeps an unstarted minutes_passed achievement at zero despite its fixed start", () => {
    setSystemTime(NOW);
    const { trackers } = project([minutesAchievement]);
    expect(trackerGoal({ trackers }, "minutes", "wait")).toMatchObject({
      value: 0,
      done: false,
    });
  });

  it("keeps a projected tracker unstarted when evaluated again for an action", () => {
    setSystemTime(NOW);
    const { user, trackers } = project([minutesAchievement]);
    expect(filterQuestTrackersForDbPersist(trackers, user)).toEqual([]);
    user.questData = trackers;

    for (let pass = 0; pass < 3; pass++) {
      setSystemTime(new Date(NOW.getTime() + pass * 90_000));
      const next = getNewTrackers(user, [{ task: "stats_trained", increment: 10 }]);
      expect(trackerGoal(next, "minutes", "wait")).toMatchObject({
        value: 0,
        done: false,
      });
      expect(next.consequences).toEqual([]);
      expect(next.notifications).toEqual([]);
      expect(filterQuestTrackersForDbPersist(next.trackers, user)).toEqual([]);
      user.questData = next.trackers;
    }
  });

  it("keeps a completed Kage term claimable after a change of leadership", () => {
    setSystemTime(NOW);
    const office = achievement("office", [
      SimpleObjective.parse({ id: "term", task: "days_as_kage", value: 7 }),
    ]);
    const user = trackerUser([], [], {
      village: {
        id: "v1",
        kageId: "u1",
        leaderUpdatedAt: new Date("2026-11-25T00:00:00.000Z"),
      },
    });
    user.userQuests.push(...mockAchievementHistoryEntries([office], user));
    const partial = getNewTrackers(user, [{ task: "any" }]);
    expect(trackerGoal(partial, "office", "term")?.value).toBe(6);
    expect(filterQuestTrackersForDbPersist(partial.trackers, user)).toEqual([]);
    setSystemTime(new Date(NOW.getTime() + 86_400_000));
    const earned = getNewTrackers(user, [{ task: "any" }]);
    expect(earned.consequences).toContainEqual({
      type: "update_user",
      ids: ["activity_completion"],
    });
    const saved = filterQuestTrackersForDbPersist(earned.trackers, user);
    const former = trackerUser([], saved);
    former.userQuests.push(...mockAchievementHistoryEntries([office], former));
    const later = getNewTrackers(former, [{ task: "any" }]);
    expect(trackerGoal(later, "office", "term")).toMatchObject({
      value: 7,
      done: true,
    });
    expect(later.consequences).toEqual([]);
  });

  it("starts a placeholder tracker's clock when it is first persisted", () => {
    setSystemTime(NOW);
    const located = achievement("located", [
      MoveToObjective.parse({
        id: "go",
        task: "move_to_location",
        sector: 4,
        longitude: 2,
        latitude: 3,
      }),
      SimpleObjective.parse({ id: "wait", task: "minutes_passed", value: 60 }),
    ]);
    const { user, trackers } = project([located]);
    const [persisted] = filterQuestTrackersForDbPersist(trackers, user);
    expect(persisted?.startAt).toBe(NOW.toISOString());
    // The response built from these trackers shows the start that was stored.
    expect(trackers.find((tracker) => tracker.id === "located")?.startAt).toBe(
      NOW.toISOString(),
    );

    // Once stored, the tracker is no longer a placeholder and keeps counting from that save.
    setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
    const later = trackerUser([], [persisted], { userId: "player" });
    later.userQuests.push(...mockAchievementHistoryEntries([located], later));
    const next = getNewTrackers(later, [{ task: "any" }]);
    expect(trackerGoal(next, "located", "wait")?.value).toBe(5);
    expect(filterQuestTrackersForDbPersist(next.trackers, later)[0]?.startAt).toBe(
      NOW.toISOString(),
    );
  });
});
