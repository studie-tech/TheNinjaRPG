import { beforeEach, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import {
  badge,
  item,
  itemHistory,
  quest,
  questHistory,
  questParty,
  title,
  userBadge,
  userData,
  userItem,
  userTitle,
  userVote,
} from "@/drizzle/schema";
import { getNewTrackers } from "@/libs/quest";
import { fetchUpdatedUser, profileRouter } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import { claimUserSnapshot } from "@/server/utils/concurrency";
import { handleQuestConsequences } from "@/server/utils/questConsequences";
import {
  type AllObjectivesType,
  DialogObjective,
  InstantWinLoseObjective,
  ObjectiveTracker,
  QuestTracker,
} from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUsers,
  insertUserVotes,
} from "../../setup/factories";
import {
  callerFor,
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

const insertFailStoryQuest = (
  id: string,
  name: string,
  failObjective: AllObjectivesType,
) =>
  insertQuests([
    {
      id,
      name,
      questType: "story",
      consecutiveObjectives: true,
      requiredLevel: 1,
      content: {
        objectives: [dialogObjective, failObjective],
        reward: ObjectiveReward.parse({}),
      },
    },
  ]);

const openStoryAttempt = async (
  attemptId: string,
  questId: string,
  routeToObjectiveId?: string,
) => {
  await insertQuestHistory([
    {
      id: attemptId,
      userId: playerId,
      questId,
      questType: "story",
      completed: 0,
      endAt: null,
    },
  ]);
  if (routeToObjectiveId) {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({
        questData: [
          QuestTracker.parse({
            id: questId,
            goals: [
              ObjectiveTracker.parse({
                id: "choice-obj",
                done: true,
                selectedNextObjectiveId: routeToObjectiveId,
              }),
            ],
          }),
        ],
      })
      .where(eq(userData.userId, playerId));
  }
};

const setupTitleFailQuest = async ({
  titleId,
  titleName,
  questId,
  questName,
  objectiveId,
  description,
  attemptId,
}: {
  titleId: string;
  titleName: string;
  questId: string;
  questName: string;
  objectiveId: string;
  description: string;
  attemptId: string;
}) => {
  const db = await getTestDatabase();
  await db.insert(title).values({ id: titleId, name: titleName, effects: [] });
  await insertFailStoryQuest(questId, questName, {
    id: objectiveId,
    task: "fail_quest",
    description,
    reward_titles: [titleId],
  } as unknown as AllObjectivesType);
  await openStoryAttempt(attemptId, questId);
};

describeWithDatabase("fail_quest objective reward payouts on real SQL", () => {
  beforeEach(async () => {
    await resetTables(
      itemHistory,
      userItem,
      item,
      userTitle,
      title,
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
    await insertFailStoryQuest("story-fail", "Doomed Story", sparseFailObjective);
  });

  it.each([false, true])(
    "confirms only the selected failure of a claim (paid: %p)",
    async (paid) => {
      const questId = paid ? "story-fail" : "story-loss";
      if (!paid) {
        await insertFailStoryQuest(questId, "Lost", {
          id: "fail-obj",
          task: "fail_quest",
          description: "The ferry leaves.",
        } as AllObjectivesType);
      }
      await openStoryAttempt("attempt-answer", questId);
      const api = await callerFor(questsRouter, playerId);
      const progress = await api.checkRewards({ questId });
      expect(progress.success).toBe(true);
      expect(progress.failed).toBeUndefined();
      const result = await api.checkRewards({ questId, nextObjectiveId: "fail-obj" });
      expect(result.success).toBe(true);
      expect(result.resolved).toBe(false);
      expect(result.failed).toBe(true);
      expect(result.notifications).toContain(
        paid ? sparseFailObjective.description : "The ferry leaves.",
      );
      if (paid)
        expect(result.notifications).toContain("Received: Failure Badge, 150 ryo");
      const db = await getTestDatabase();
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, playerId),
      });
      expect(user?.money).toBe(paid ? 250 : 100);
    },
  );

  it("closes the quest, pays sparse fail_quest badge and ryo, and appends Received notification", async () => {
    const db = await getTestDatabase();
    await openStoryAttempt("attempt-open", "story-fail", "fail-obj");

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

  it.each([
    { occupation: "HUNTER", huntClosed: false, questId: "hunt" },
    { occupation: "GATHERING", huntClosed: false, questId: null },
    { occupation: "GATHERING", huntClosed: true, questId: "search" },
  ] as const)(
    "attributes a $occupation material roll only to a unique failed quest (hunt already closed: $huntClosed)",
    async ({ occupation, huntClosed, questId }) => {
      const db = await getTestDatabase();
      await insertItems([
        {
          id: "material",
          name: "Material",
          rarity: "COMMON",
          canBeHunted: true,
          canBeGathered: true,
          trackHistory: true,
        },
        { id: "token", name: "Token", trackHistory: true },
      ]);
      await insertFailStoryQuest(
        "hunt",
        "Failed hunt",
        InstantWinLoseObjective.parse({
          id: "fail-obj",
          task: "fail_quest",
          reward_hunter_items: true,
          reward_gathering_items: true,
        }),
      );
      await insertFailStoryQuest(
        "search",
        "Failed search",
        InstantWinLoseObjective.parse({
          id: "fail-obj",
          task: "fail_quest",
          reward_gathering_items: true,
          reward_items: [{ ids: ["token"], number: 100, quantity: 1 }],
        }),
      );
      await openStoryAttempt("attempt-hunt", "hunt");
      await openStoryAttempt("attempt-search", "search");
      const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
      if (huntClosed) {
        await db
          .update(questHistory)
          .set({ endAt: new Date() })
          .where(eq(questHistory.id, "attempt-hunt"));
      }
      await handleQuestConsequences(
        db,
        { ...user!, occupation },
        [
          { type: "fail_quest", ids: ["hunt"], objectiveId: "fail-obj" },
          { type: "fail_quest", ids: ["search"], objectiveId: "fail-obj" },
        ],
        [],
      );
      const history = await db.select().from(itemHistory).orderBy(itemHistory.itemId);
      expect(history).toMatchObject([
        { itemId: "material", questId },
        { itemId: "token", questId: "search" },
      ]);
    },
  );

  it("attributes each material to the failed quests eligible for that roll", async () => {
    const db = await getTestDatabase();
    await insertItems(
      ["a", "b", "shared"].map((id) => ({
        id,
        name: id,
        rarity: "COMMON" as const,
        canBeGathered: true,
        trackHistory: true,
      })),
    );
    const ids = ["a", "b"];
    for (const id of ids) {
      await insertFailStoryQuest(
        id,
        `Gather ${id}`,
        InstantWinLoseObjective.parse({
          id: "fail-obj",
          task: "fail_quest",
          reward_gathering_items: true,
          reward_gathering_items_ids: [id, "shared"],
        }),
      );
      await openStoryAttempt(`attempt-${id}`, id);
    }
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    await handleQuestConsequences(
      db,
      { ...user!, occupation: "GATHERING" },
      ids.map((id) => ({ type: "fail_quest", ids: [id], objectiveId: "fail-obj" })),
      [],
    );
    expect(
      await db.select().from(itemHistory).orderBy(itemHistory.itemId),
    ).toMatchObject([
      { itemId: "a", questId: "a" },
      { itemId: "b", questId: "b" },
      { itemId: "shared", questId: null },
    ]);
  });

  it("appends Received notification when handleQuestConsequences closes a rewarded fail_quest", async () => {
    const db = await getTestDatabase();
    await openStoryAttempt("attempt-direct", "story-fail");
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    const result = await handleQuestConsequences(
      db,
      user!,
      [{ type: "fail_quest", ids: ["story-fail"], objectiveId: "fail-obj" }],
      ["The mission ended in failure."],
    );

    expect(result.claimed).toBe(true);
    expect(result.failRewardsGranted).toBe(true);
    expect(result.failRewardItemsGranted).toBe(false);
    expect(result.notifications).toEqual([
      "The mission ended in failure.",
      "Received: Failure Badge, 150 ryo",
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
      await openStoryAttempt("attempt-stale", "story-fail");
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
        },
      },
    ]);
    await openStoryAttempt("attempt-unrewarded", "unrewarded-fail");
    await openStoryAttempt("attempt-rewarded", "story-fail");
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
    const tracking = getNewTrackers(user!, [
      { task: "dialog", text: "team-fail-quest", contentId: "fail-obj" },
    ]);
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

  it("refreshes user.updatedAt after a fail_quest title grant so later snapshot claims succeed", async () => {
    const db = await getTestDatabase();
    const titleId = "fail-title";
    await setupTitleFailQuest({
      titleId,
      titleName: "Fallen Title",
      questId: "title-fail-quest",
      questName: "Titled Failure",
      objectiveId: "fail-title-obj",
      description: "Failed with a title.",
      attemptId: "attempt-title-fail",
    });
    await insertQuests([
      {
        id: "isolated-replacement",
        name: "Replacement Pyramid",
        questType: "battlepyramid",
        consecutiveObjectives: true,
        requiredLevel: 1,
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          isolated: true,
          entryItems: [],
          objectives: [dialogObjective],
          reward: ObjectiveReward.parse({}),
        },
      },
    ]);

    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    const result = await handleQuestConsequences(
      db,
      user!,
      [
        {
          type: "fail_quest",
          ids: ["title-fail-quest"],
          objectiveId: "fail-title-obj",
        },
        { type: "start_quest", ids: ["isolated-replacement"] },
      ],
      [],
    );

    expect(result.claimed).toBe(true);
    expect(result.notifications).toContain("Received: Fallen Title");
    expect(result.notifications).toContain("Started new quest: Replacement Pyramid");

    const grantedTitles = await db.query.userTitle.findMany({
      where: eq(userTitle.userId, playerId),
    });
    expect(grantedTitles.map((entry) => entry.titleId)).toEqual([titleId]);

    const savedUser = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    expect(user!.updatedAt.getTime()).toBe(savedUser!.updatedAt.getTime());

    // A follow-up snapshot claim (like a caller after fetchUpdatedUser) succeeds with user.updatedAt.
    const nextClaim = await claimUserSnapshot({
      client: db,
      userId: playerId,
      updatedAt: user!.updatedAt,
    });
    expect(nextClaim.success).toBe(true);
  });

  it("refreshes user.updatedAt after a standalone fail_quest title grant", async () => {
    const db = await getTestDatabase();
    await setupTitleFailQuest({
      titleId: "fail-title-solo",
      titleName: "Solo Fallen Title",
      questId: "title-fail-solo",
      questName: "Solo Titled Failure",
      objectiveId: "fail-title-solo-obj",
      description: "Failed with a solo title.",
      attemptId: "attempt-title-fail-solo",
    });

    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    expect(user).toBeDefined();

    const result = await handleQuestConsequences(
      db,
      user!,
      [
        {
          type: "fail_quest",
          ids: ["title-fail-solo"],
          objectiveId: "fail-title-solo-obj",
        },
      ],
      [],
    );

    expect(result.claimed).toBe(true);
    expect(result.notifications).toContain("Received: Solo Fallen Title");

    const savedUser = await db.query.userData.findFirst({
      where: eq(userData.userId, playerId),
    });
    expect(user!.updatedAt.getTime()).toBe(savedUser!.updatedAt.getTime());

    const nextClaim = await claimUserSnapshot({
      client: db,
      userId: playerId,
      updatedAt: user!.updatedAt,
    });
    expect(nextClaim.success).toBe(true);
  });

  it.each([false, true])(
    "removes a closed attempt from the first profile and keeps the other story active (paid: %p)",
    async (paid) => {
      const id = "lost-at-sea";
      await insertFailStoryQuest(id, "Rescue", {
        id: "fail-obj",
        task: "fail_quest",
        description: "The team takes over.",
        reward_money: paid ? 150 : 0,
      } as AllObjectivesType);
      await openStoryAttempt("failure", id, "fail-obj");
      await openStoryAttempt("active", "story-fail");
      const api = await callerFor(profileRouter, playerId);
      const first = await api.getUser();
      expect(first.notifications.map((n) => n.name)).toContain("The team takes over.");
      for (const { userData: profile } of [first, await api.getUser()]) {
        expect(profile?.money).toBe(paid ? 250 : 100);
        const active = profile?.userQuests
          .filter((q) => !q.endAt)
          .map((q) => q.questId);
        expect(active).not.toContain(id);
        expect(active).toContain("story-fail");
        const tracked = profile?.questData?.map((q) => q.id);
        expect(tracked).not.toContain(id);
        expect(tracked).toContain("story-fail");
      }
    },
  );

  it.each([false, true])(
    "keeps the active story but drops a full reset from the first profile (checkpoint: %p)",
    async (checkpoint) => {
      const id = "reset-at-sea";
      await insertFailStoryQuest(id, "Rescue", {
        id: "fail-obj",
        task: "reset_quest",
        resetObjectiveId: checkpoint ? "choice-obj" : undefined,
      } as AllObjectivesType);
      await openStoryAttempt("reset", id, "fail-obj");
      await openStoryAttempt("active", "story-fail");
      const api = await callerFor(profileRouter, playerId);
      const { userData: first } = await api.getUser();
      expect(first?.userQuests.some((q) => !q.endAt && q.questId === id)).toBe(true);
      const tracker = first?.questData?.find((q) => q.id === id);
      if (checkpoint) expect(tracker?.goals).toEqual([]);
      else expect(tracker).toBeUndefined();
      expect(first?.questData?.some((q) => q.id === "story-fail")).toBe(true);
      const { userData: next } = await api.getUser();
      const choice = next?.questData
        ?.find((q) => q.id === id)
        ?.goals.find((g) => g.id === "choice-obj");
      expect(choice?.done).toBe(false);
    },
  );

  it("refreshes profile.getUser after a fail_quest payout and includes stacked items and scalar rewards in its toast", async () => {
    const db = await getTestDatabase();
    const titleId = "fail-title-profile";
    const itemId = "fail-kunai";
    await db.insert(title).values({
      id: titleId,
      name: "Fallen Strategist",
      effects: [],
    });
    await insertItems([{ id: itemId, name: "Kunai", canStack: true, stackSize: 10 }]);
    await insertFailStoryQuest("story-fail-full", "Doomed Full Payout", {
      id: "fail-full-obj",
      task: "fail_quest",
      description: "The plan collapsed.",
      reward_badges: [badgeId],
      reward_titles: [titleId],
      reward_items: [{ ids: [itemId], number: 100, quantity: 3 }],
      reward_money: 150,
    } as unknown as AllObjectivesType);
    await openStoryAttempt(
      "attempt-profile-refresh",
      "story-fail-full",
      "fail-full-obj",
    );

    const profile = await (await callerFor(profileRouter, playerId)).getUser();
    expect(profile.userData?.money).toBe(250);
    expect(profile.userData?.titles.map((entry) => entry.titleId)).toContain(titleId);
    expect(
      profile.userData?.userQuests.find((q) => q.questId === "story-fail-full")?.endAt,
    ).not.toBeNull();
    expect(profile.notifications.map((n) => n.name)).toContain("The plan collapsed.");
    expect(profile.notifications.map((n) => n.name)).toContain(
      "Received: Failure Badge, Fallen Strategist, 3x Kunai, 150 ryo",
    );

    const grantedItems = await db.query.userItem.findMany({
      where: eq(userItem.userId, playerId),
    });
    expect(
      grantedItems.map((row) => ({ itemId: row.itemId, quantity: row.quantity })),
    ).toEqual([{ itemId, quantity: 3 }]);
  });

  it("signals inventory and profile refresh from checkLocationQuest when a fail_quest pays rewards", async () => {
    const itemId = "fail-loc-kunai";
    await insertItems([{ id: itemId, name: "Kunai", canStack: true, stackSize: 10 }]);
    await insertFailStoryQuest("story-fail-loc", "Location Fail Payout", {
      id: "fail-loc-obj",
      task: "fail_quest",
      description: "Ambushed on the road.",
      reward_items: [{ ids: [itemId], number: 100, quantity: 3 }],
      reward_money: 150,
    } as unknown as AllObjectivesType);
    await openStoryAttempt("attempt-loc-refresh", "story-fail-loc", "fail-loc-obj");

    const result = await (await callerFor(questsRouter, playerId)).checkLocationQuest();
    expect(result.success).toBe(true);
    expect(result.itemsChanged).toBe(true);
    expect(result.requiresUserRefresh).toBe(true);
    expect(result.inventoryChanges).toBeUndefined();
    expect(result.notifications).toContain("Received: 3x Kunai, 150 ryo");
  });

  it("signals only profile refresh from checkLocationQuest when a fail_quest pays non-item rewards", async () => {
    await openStoryAttempt("attempt-loc-badge-only", "story-fail", "fail-obj");

    const result = await (await callerFor(questsRouter, playerId)).checkLocationQuest();
    expect(result.success).toBe(true);
    expect(result.itemsChanged).toBe(false);
    expect(result.requiresUserRefresh).toBe(true);
    expect(result.notifications).toContain("Received: Failure Badge, 150 ryo");
  });
});
