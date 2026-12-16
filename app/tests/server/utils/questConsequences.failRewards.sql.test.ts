import { beforeEach, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import {
  badge,
  quest,
  questHistory,
  questParty,
  userBadge,
  userData,
  userVote,
} from "@/drizzle/schema";
import { getNewTrackers } from "@/libs/quest";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { handleQuestConsequences } from "@/server/utils/questConsequences";
import {
  type AllObjectivesType,
  DialogObjective,
  ObjectiveTracker,
  QuestTracker,
} from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertQuestHistory,
  insertQuests,
  insertUsers,
  insertUserVotes,
} from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const playerId = "fail-reward-player";
const badgeId = "fail-badge";

/** Sparse fail_quest objective omitting reward_rank and reward_village_membership, like raw DB JSON. */
const sparseFailObjective = {
  id: "fail-obj",
  task: "fail_quest",
  description: "The mission ended in failure.",
  reward_badges: [badgeId],
  reward_money: 150,
} as unknown as AllObjectivesType;

const dialogObjective = DialogObjective.parse({
  id: "choice-obj",
  task: "dialog",
  nextObjectiveId: [{ text: "Give up", nextObjectiveId: "fail-obj" }],
});

describeWithDatabase("fail_quest objective reward payouts on real SQL", () => {
  beforeEach(async () => {
    await resetTables(
      userBadge,
      badge,
      questParty,
      questHistory,
      quest,
      userVote,
      userData,
    );
    const db = await getTestDatabase();
    await insertUsers([
      {
        userId: playerId,
        username: "failtester",
        rank: "JONIN",
        level: 50,
        money: 100,
        isOutlaw: true,
        status: "AWAKE",
      },
    ]);
    await insertUserVotes([{ userId: playerId }]);
    await db.insert(badge).values({
      id: badgeId,
      name: "Failure Badge",
      image: "https://example.com/badge.png",
      description: "Awarded for taking the failed branch.",
    });
    await insertQuests([
      {
        id: "story-fail",
        name: "Doomed Story",
        questType: "story",
        consecutiveObjectives: true,
        requiredLevel: 1,
        content: {
          objectives: [dialogObjective, sparseFailObjective],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
  });

  it("closes the quest, pays sparse fail_quest badge and ryo, and appends Received notification", async () => {
    const db = await getTestDatabase();
    await insertQuestHistory([
      {
        id: "attempt-open",
        userId: playerId,
        questId: "story-fail",
        questType: "story",
        completed: 0,
        endAt: null,
      },
    ]);
    await db
      .update(userData)
      .set({
        questData: [
          QuestTracker.parse({
            id: "story-fail",
            goals: [
              ObjectiveTracker.parse({
                id: "choice-obj",
                done: true,
                selectedNextObjectiveId: "fail-obj",
              }),
            ],
          }),
        ],
      })
      .where(eq(userData.userId, playerId));

    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    // fetchUpdatedUser already ran getNewTrackers and handleQuestConsequences for the loaded quest.
    const savedHistory = await db.query.questHistory.findFirst({
      where: eq(questHistory.id, "attempt-open"),
    });
    expect(savedHistory?.completed).toBe(0);
    expect(savedHistory?.endAt).not.toBeNull();

    const savedUser = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    expect(savedUser?.money).toBe(250);
    expect(savedUser?.rank).toBe("JONIN");

    const grantedBadges = await db.query.userBadge.findMany({
      where: eq(userBadge.userId, playerId),
    });
    expect(grantedBadges.map((b) => b.badgeId)).toEqual([badgeId]);
  });

  it("appends Received notification when handleQuestConsequences closes a rewarded fail_quest", async () => {
    const db = await getTestDatabase();
    await insertQuestHistory([
      {
        id: "attempt-direct",
        userId: playerId,
        questId: "story-fail",
        questType: "story",
        completed: 0,
        endAt: null,
      },
    ]);
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    const result = await handleQuestConsequences(
      db,
      user!,
      [{ type: "fail_quest", ids: ["story-fail"], objectiveId: "fail-obj" }],
      ["The mission ended in failure."],
    );

    expect(result.claimed).toBe(true);
    expect(result.notifications).toEqual([
      "The mission ended in failure.",
      "Received: Failure Badge",
    ]);

    const savedUser = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    expect(savedUser?.money).toBe(250);
    const grantedBadges = await db.query.userBadge.findMany({
      where: eq(userBadge.userId, playerId),
    });
    expect(grantedBadges.map((b) => b.badgeId)).toEqual([badgeId]);
  });

  it.each([
    ["already ended", { completed: 0, endAt: new Date("2026-01-01T00:00:00.000Z") }],
    [
      "already completed",
      { completed: 1, endAt: new Date("2026-01-01T00:00:00.000Z") },
    ],
  ])(
    "grants nothing when questHistory is %s in DB despite stale in-memory state",
    async (_, persistedState) => {
      const db = await getTestDatabase();
      await insertQuestHistory([
        {
          id: "attempt-stale",
          userId: playerId,
          questId: "story-fail",
          questType: "story",
          completed: 0,
          endAt: null,
        },
      ]);
      // Load open state into memory, then close/complete the row concurrently in DB.
      const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
      expect(user).toBeDefined();

      await db
        .update(questHistory)
        .set(persistedState)
        .where(eq(questHistory.id, "attempt-stale"));

      const result = await handleQuestConsequences(
        db,
        user!,
        [{ type: "fail_quest", ids: ["story-fail"], objectiveId: "fail-obj" }],
        [],
      );

      expect(result.claimed).toBe(true);
      expect(result.notifications).toEqual([]);

      const savedHistory = await db.query.questHistory.findFirst({
        where: eq(questHistory.id, "attempt-stale"),
      });
      expect(savedHistory?.completed).toBe(persistedState.completed);
      expect(savedHistory?.endAt?.toISOString()).toBe(
        persistedState.endAt.toISOString(),
      );

      const savedUser = await db.query.userData.findFirst({
        where: eq(userData.userId, playerId),
      });
      expect(savedUser?.money).toBe(100);
      const grantedBadges = await db.query.userBadge.findMany({
        where: eq(userBadge.userId, playerId),
      });
      expect(grantedBadges).toEqual([]);
    },
  );

  it("does not pay rewards for an already-closed quest when another unrewarded quest closes in the same batch", async () => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "unrewarded-fail",
        name: "Unrewarded Story",
        questType: "story",
        requiredLevel: 1,
        content: {
          objectives: [
            {
              id: "plain-fail",
              task: "fail_quest",
              description: "Failed without reward.",
            } as unknown as AllObjectivesType,
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    await insertQuestHistory([
      {
        id: "attempt-unrewarded",
        userId: playerId,
        questId: "unrewarded-fail",
        questType: "story",
        completed: 0,
        endAt: null,
      },
      {
        id: "attempt-rewarded",
        userId: playerId,
        questId: "story-fail",
        questType: "story",
        completed: 0,
        endAt: null,
      },
    ]);
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    // Concurrently close only the rewarded quest before consequences execute.
    await db
      .update(questHistory)
      .set({ endAt: new Date("2026-01-01T00:00:00.000Z") })
      .where(eq(questHistory.id, "attempt-rewarded"));

    const result = await handleQuestConsequences(
      db,
      user!,
      [
        { type: "fail_quest", ids: ["unrewarded-fail"] },
        { type: "fail_quest", ids: ["story-fail"], objectiveId: "fail-obj" },
      ],
      [],
    );

    expect(result.claimed).toBe(true);
    expect(result.notifications).toEqual([]);

    const unrewardedHistory = await db.query.questHistory.findFirst({
      where: eq(questHistory.id, "attempt-unrewarded"),
    });
    expect(unrewardedHistory?.endAt).not.toBeNull();

    const savedUser = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    expect(savedUser?.money).toBe(100);
    expect(
      await db.query.userBadge.findMany({ where: eq(userBadge.userId, playerId) }),
    ).toEqual([]);
  });

  it("pays nothing to a completed quest-party helper and retains their completion receipt", async () => {
    const db = await getTestDatabase();
    const completedAt = new Date("2026-01-02T00:00:00.000Z");
    await insertQuests([
      {
        id: "team-fail-quest",
        name: "Team Fail Quest",
        questType: "event",
        teamEnabled: true,
        consecutiveObjectives: true,
        requiredLevel: 1,
        content: {
          objectives: [dialogObjective, sparseFailObjective],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    await insertQuestHistory([
      {
        id: "helper-receipt",
        userId: playerId,
        questId: "team-fail-quest",
        questType: "event",
        completed: 1,
        previousCompletes: 1,
        endAt: completedAt,
      },
    ]);
    await db.insert(questParty).values({
      id: "team-1",
      questId: "team-fail-quest",
      leaderId: playerId,
      isPublic: true,
      memberIds: [playerId],
      invitedUserIds: [],
      tracker: QuestTracker.parse({
        id: "team-fail-quest",
        goals: [ObjectiveTracker.parse({ id: "choice-obj" })],
      }),
      contributions: {},
    });
    await db
      .update(userData)
      .set({ questPartyId: "team-1" })
      .where(eq(userData.userId, playerId));

    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    // Advance the party helper's dialog into the fail_quest objective (evaluated in the same pass).
    const tracking = getNewTrackers(user!, [{ task: "dialog", contentId: "fail-obj" }]);
    expect(tracking.consequences).toContainEqual({
      type: "fail_quest",
      ids: ["team-fail-quest"],
      objectiveId: "fail-obj",
    });

    user!.questData = tracking.trackers;
    const result = await handleQuestConsequences(
      db,
      user!,
      tracking.consequences,
      tracking.notifications,
      { partyTrackers: tracking.trackers },
    );

    expect(result.claimed).toBe(true);
    expect(result.notifications.some((n) => n.startsWith("Received:"))).toBe(false);

    const receipt = await db.query.questHistory.findFirst({
      where: and(
        eq(questHistory.userId, playerId),
        eq(questHistory.questId, "team-fail-quest"),
      ),
    });
    expect(receipt?.completed).toBe(1);
    expect(receipt?.endAt?.toISOString()).toBe(completedAt.toISOString());

    const savedUser = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    expect(savedUser?.money).toBe(100);
    expect(
      await db.query.userBadge.findMany({ where: eq(userBadge.userId, playerId) }),
    ).toEqual([]);
  });
});
