import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import { getInventoryQuantities } from "@/deltas/item";
import type { UserPatch, UserUpdateOptions } from "@/deltas/profile";
import { OVERWORLD_QUEST_ROLLS_PER_DAY } from "@/drizzle/constants";
import {
  aiProfile,
  anbuSquad,
  battle,
  battleHistory,
  item,
  overworldAiPlacement,
  overworldAiPlacementQuest,
  quest,
  questHistory,
  trainingLog,
  userCookingJob,
  userData,
  userItem,
  userQuestAttempt,
  userQueue,
} from "@/drizzle/schema";
import {
  refreshQuestProgress,
  refreshQuestView,
} from "@/hooks/useQuestRewardCacheUpdate";
import { updateUserDataForDailyCounters } from "@/queries/profile";
import { overworldAiRouter } from "@/server/api/routers/overworldAi";
import { fetchUpdatedUser, profileRouter } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { AllObjectives } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertDefaultAiProfile,
  insertItems,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import {
  evaluateExpression,
  readSource,
  sliceExpressionAfter,
} from "../../../setup/sourceSlice";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("overworld interaction profile updates", () => {
  beforeEach(async () => {
    await resetTables(
      aiProfile,
      anbuSquad,
      battle,
      battleHistory,
      trainingLog,
      userCookingJob,
      userQueue,
      overworldAiPlacementQuest,
      overworldAiPlacement,
      questHistory,
      quest,
      userQuestAttempt,
      userItem,
      item,
      userData,
    );
    await insertUsers([
      {
        userId: "npc-cache-actor",
        rank: "JONIN",
        status: "AWAKE",
        sector: 0,
        longitude: 0,
        latitude: 0,
        primaryElement: "Fire",
        secondaryElement: "Water",
      },
      { userId: "npc-cache-template", isAi: true },
    ]);
    const db = await getTestDatabase();
    await db.insert(overworldAiPlacement).values({
      id: "cache-giver",
      aiTemplateUserId: "npc-cache-template",
      interactionType: "FRIENDLY",
      sectorList: [],
      sector: 0,
      longitude: 0,
      latitude: 0,
    });
  });
  afterEach(() => {
    resetServerModuleStubs();
    vi.restoreAllMocks();
    setSystemTime();
  });

  const prepared = async () => {
    const db = await getTestDatabase();
    const snapshot = await fetchUpdatedUser({ client: db, userId: "npc-cache-actor" });
    stubProfile("fetchUpdatedUser", async () => ({
      ...snapshot,
      requiresUserRefresh: false,
      requiresProgressionRefresh: false,
    }));
    return {
      db,
      snapshot,
      caller: callerForDatabase(overworldAiRouter, "npc-cache-actor", db),
    };
  };

  /** Capture the production NPC callback with the real profile cache updater. */
  const npcCallbacks = (cache: QueryClient, key: string[]) => {
    const callbacks = sliceExpressionAfter(
      readSource("layout/Sector.tsx"),
      /api\.overworldAi\.interactWithOverworldAi\.useMutation\(\s*/,
    );
    return evaluateExpression(callbacks, {
      prepareUserUpdate: () => prepareUserUpdate(cache, key),
      updateUser: (patch: UserPatch | undefined, options: UserUpdateOptions) =>
        updateUserCache(cache, key, patch, options),
      showOverworldInteractionToast: vi.fn(),
      setNpcDialog: vi.fn(),
      refreshQuestProgress,
      refreshQuestView,
      utils: {
        travel: { getSectorData: { invalidate: vi.fn() } },
        profile: { getDashboard: { cancel: vi.fn(), invalidate: vi.fn() } },
        quests: {
          getQuestHistory: { cancel: vi.fn(), invalidate: vi.fn() },
          getPendingRewardChoices: { cancel: vi.fn(), invalidate: vi.fn() },
        },
      },
      openRewardChoice: vi.fn(),
      prepareInventoryUpdate: vi.fn(),
      updateInventory: vi.fn(async () => undefined),
      getInventoryQuantities,
      sector: 0,
    }) as {
      onMutate: () => unknown;
      onSuccess: (data: unknown, input: unknown, snapshot: unknown) => Promise<void>;
    };
  };

  it.each(["safe", "upfront", "progression", "queue", "cooking"] as const)(
    "preserves admission recovery after upfront hydration (%s)",
    async (settlement) => {
      const db = await getTestDatabase();
      stubRateLimitTransport({ answerOtherRequests: true });
      await insertDefaultAiProfile();
      await db
        .update(userData)
        .set({ rank: "JONIN", level: 50, isOutlaw: true, regeneration: 0 })
        .where(eq(userData.userId, "npc-cache-actor"));
      await db
        .update(overworldAiPlacement)
        .set({ interactionType: "HOSTILE" })
        .where(eq(overworldAiPlacement.id, "cache-giver"));
      const { caller, snapshot } = await prepared();
      stubProfile("fetchUpdatedUser", async () => ({
        ...snapshot,
        requiresUserRefresh: settlement === "upfront",
        requiresProgressionRefresh: settlement === "progression",
      }));
      // The admission preload must also account for work that became due after hydration.
      if (settlement === "queue")
        await db.insert(userQueue).values({
          id: "npc-deleted-job",
          userId: "npc-cache-actor",
          kind: "JUTSU",
          position: 1,
          jutsuId: "deleted-jutsu",
          reservedRyo: 321,
          durationSeconds: 1,
          startsAt: new Date(0),
          finishesAt: new Date(1000),
        });
      if (settlement === "cooking")
        await db.insert(userCookingJob).values({
          id: "npc-cooking",
          userId: "npc-cache-actor",
          experience: 99,
          finishesAt: new Date(0),
        });
      const response = await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      });
      expect(response.success).toBe(true);
      expect(
        await db.query.userData.findFirst({
          where: eq(userData.userId, "npc-cache-actor"),
        }),
      ).toHaveProperty("status", "BATTLE");
      if (settlement === "safe")
        expect(response.userPatch).toHaveProperty("status", "BATTLE");
      else {
        expect(response.userPatch).toBeUndefined();
        expect(response.userDelta).toBeUndefined();
      }
    },
  );
  it("refuses ambient placements, which are scenery, without touching the player", async () => {
    const db = await getTestDatabase();
    await db
      .update(overworldAiPlacement)
      .set({ interactionType: "AMBIENT" })
      .where(eq(overworldAiPlacement.id, "cache-giver"));
    const { caller } = await prepared();
    expect(
      await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      }),
    ).toEqual({ success: false, message: "It pays you no attention" });
    expect(
      await db.query.userData.findFirst({
        where: eq(userData.userId, "npc-cache-actor"),
      }),
    ).toHaveProperty("status", "AWAKE");
  });

  it("finds a roaming NPC's first copy on its stored tile when its sector has no map", async () => {
    const { caller } = await prepared();
    // The fixture placement keeps the default five-hex roam; the test database publishes no maps.
    expect(
      await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      }),
    ).toMatchObject({ success: true });
    expect(
      await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
        copy: 1,
      }),
    ).toEqual({ success: false, message: "You are not standing on the NPC's tile" });
  });

  it("acknowledges a friendly NPC with no available work without changing the profile", async () => {
    const { caller } = await prepared();
    expect(
      await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      }),
    ).toMatchObject({ success: true, userPatch: {} });
  });

  it.each([
    ["USER", true, "Christmas Tree has nothing for you yet. Check back later."],
    ["USER", false, "The NPC has nothing available for you right now."],
    ["EVENT", true, "The NPC has nothing available for you right now."],
  ] as const)(
    "explains an empty quest giver to a %s when its pool is hidden=%s",
    async (role, hidden, message) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ username: "Christmas Tree" })
        .where(eq(userData.userId, "npc-cache-template"));
      await db
        .update(userData)
        .set({ role })
        .where(eq(userData.userId, "npc-cache-actor"));
      await insertQuests([
        {
          id: "cache-npc-quest",
          // NPCs cannot hand out errands, so the quest is ineligible whether published or not.
          questType: "errand",
          hidden,
          content: {
            objectives: [
              AllObjectives.parse({ id: "train", task: "stats_trained", value: 50 }),
            ],
            reward: ObjectiveReward.parse({}),
          },
        },
      ]);
      await db.insert(overworldAiPlacementQuest).values({
        placementId: "cache-giver",
        questId: "cache-npc-quest",
        chance: 100,
      });
      const { caller } = await prepared();
      expect(
        await caller.interactWithOverworldAi({
          placementId: "cache-giver",
          positionVersion: 0,
        }),
      ).toMatchObject({ success: true, message, userPatch: {} });
    },
  );

  it.each([false, true])(
    "reconciles an empty NPC interaction through Sector with deferred ANBU cleanup=%s",
    async (cleanup) => {
      const db = await getTestDatabase();
      setSystemTime(new Date("2026-10-30T14:00:00Z"));
      await db
        .update(userData)
        .set({
          level: 50,
          isOutlaw: true,
          anbuId: cleanup ? "old-anbu" : null,
          regeneration: 0,
          updatedAt: new Date(),
          regenAt: new Date(),
        })
        .where(eq(userData.userId, "npc-cache-actor"));
      if (cleanup)
        await db.insert(anbuSquad).values({
          id: "old-anbu",
          name: "Old squad",
          image: "",
          villageId: "former-home",
          memberCount: 1,
          kageOrderId: "",
          leaderOrderId: "",
        });
      const profile = callerForDatabase(profileRouter, "npc-cache-actor", db);
      const initial = await profile.getUser();
      expect(initial.userData?.anbuId).toBe(cleanup ? "old-anbu" : null);
      if (cleanup) {
        // The final-member guard preserves the retry marker until another member joins.
        await insertUsers([
          {
            userId: "npc-cache-member",
            username: "npc-cache-member",
            anbuId: "old-anbu",
          },
        ]);
        await db
          .update(anbuSquad)
          .set({ memberCount: 2 })
          .where(eq(anbuSquad.id, "old-anbu"));
      }
      const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const key = ["npc-membership-profile"];
      const getUser = vi.fn(() => profile.getUser());
      cache.setQueryData(key, initial);
      const observer = new QueryObserver(cache, {
        queryKey: key,
        queryFn: getUser,
        staleTime: Infinity,
      });
      const stop = observer.subscribe(() => {});
      const options = npcCallbacks(cache, key);
      try {
        const revision = options.onMutate();
        const result = await callerForDatabase(
          overworldAiRouter,
          "npc-cache-actor",
          db,
        ).interactWithOverworldAi({ placementId: "cache-giver", positionVersion: 0 });
        expect(result).toMatchObject({
          success: true,
          message: "The NPC has nothing for you.",
        });
        expect(
          (
            await db.query.userData.findFirst({
              where: eq(userData.userId, "npc-cache-actor"),
            })
          )?.anbuId,
        ).toBeNull();
        if (cleanup)
          expect(
            (
              await db.query.anbuSquad.findFirst({
                where: eq(anbuSquad.id, "old-anbu"),
              })
            )?.memberCount,
          ).toBe(1);
        await options.onSuccess(result, {}, revision);
        expect(cache.getQueryData<typeof initial>(key)?.userData).toMatchObject({
          anbuId: null,
          anbuSquad: null,
        });
        expect(getUser).toHaveBeenCalledTimes(cleanup ? 1 : 0);
        expect(result.userPatch).toEqual(cleanup ? undefined : {});
      } finally {
        stop();
        cache.clear();
      }
    },
  );

  it.each([0, 100])(
    "returns the committed roll and active quest slot for chance %s",
    async (chance) => {
      const db = await getTestDatabase();
      await insertQuests([
        {
          id: "cache-npc-quest",
          questType: "overworld",
          hidden: false,
          attemptDelay: "daily",
          maxAttempts: 10,
          maxCompletes: 10,
          content: {
            objectives: [
              AllObjectives.parse({ id: "train", task: "stats_trained", value: 50 }),
            ],
            reward: ObjectiveReward.parse({}),
          },
        },
      ]);
      await db
        .insert(overworldAiPlacementQuest)
        .values({ placementId: "cache-giver", questId: "cache-npc-quest", chance });
      const { caller } = await prepared();
      vi.spyOn(Math, "random").mockReturnValue(0.5);
      const result = await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      });
      expect(result.success).toBe(true);
      expect(result.userDelta?.dailyOverworldQuestRolls ?? 0).toBe(chance ? 1 : 0);
      if (chance)
        expect(result.userPatch).toMatchObject({ activeNpcQuestId: "cache-npc-quest" });
      else expect(result.userPatch).toEqual({});
      if (chance)
        expect(result.userPatch?.userQuests).toContainEqual(
          expect.objectContaining({ questId: "cache-npc-quest" }),
        );
      const saved = await db.query.userData.findFirst({
        where: eq(userData.userId, "npc-cache-actor"),
      });
      expect(result.userDelta?.dailyOverworldQuestRolls ?? 0).toBe(
        saved!.dailyOverworldQuestRolls,
      );
      if (chance)
        expect(result.userPatch?.activeNpcQuestId).toBe(saved?.activeNpcQuestId);
      expect(await db.select().from(userQuestAttempt)).toHaveLength(1);
    },
  );

  it("grants nothing when the daily allowance ran out after the profile read", async () => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "cache-npc-quest",
        questType: "overworld",
        hidden: false,
        attemptDelay: "daily",
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          objectives: [
            AllObjectives.parse({ id: "train", task: "stats_trained", value: 50 }),
          ],
          reward: ObjectiveReward.parse({}),
        },
      },
    ]);
    await db
      .insert(overworldAiPlacementQuest)
      .values({ placementId: "cache-giver", questId: "cache-npc-quest", chance: 100 });
    const { caller } = await prepared();
    await db
      .update(userData)
      .set({ dailyOverworldQuestRolls: OVERWORLD_QUEST_ROLLS_PER_DAY })
      .where(eq(userData.userId, "npc-cache-actor"));
    expect(
      await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      }),
    ).toEqual({
      success: false,
      message: "You've reached your daily mission allowance.",
    });
    expect(
      await db.query.userData.findFirst({
        where: eq(userData.userId, "npc-cache-actor"),
      }),
    ).toMatchObject({
      activeNpcQuestId: null,
      dailyOverworldQuestRolls: OVERWORLD_QUEST_ROLLS_PER_DAY,
    });
    expect(await db.select().from(questHistory)).toEqual([]);
    expect(await db.select().from(userQuestAttempt)).toEqual([]);
  });

  it("returns the committed assignment without a cache confirmation SELECT", async () => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "cache-npc-quest",
        questType: "overworld",
        hidden: false,
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          objectives: [
            AllObjectives.parse({ id: "train", task: "stats_trained", value: 50 }),
          ],
          reward: ObjectiveReward.parse({}),
        },
      },
    ]);
    await db
      .insert(overworldAiPlacementQuest)
      .values({ placementId: "cache-giver", questId: "cache-npc-quest", chance: 100 });
    const { caller } = await prepared();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { result, statements } = await recordQueries(() =>
      caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      }),
    );
    const lastWrite = statements.reduce(
      (last, statement, index) =>
        /^\s*(update|insert|delete)/i.test(statement) ? index : last,
      -1,
    );
    expect(
      statements
        .slice(lastWrite + 1)
        .some((statement) => /^\s*select/i.test(statement)),
    ).toBe(false);
    expect(result.success).toBe(true);
    expect(result.userPatch).toHaveProperty("activeNpcQuestId", "cache-npc-quest");
    expect(result.userDelta).toEqual({ dailyOverworldQuestRolls: 1 });
    expect(
      await db.query.userData.findFirst({
        where: eq(userData.userId, "npc-cache-actor"),
      }),
    ).toMatchObject({
      dailyOverworldQuestRolls: 1,
      activeNpcQuestId: "cache-npc-quest",
    });
    expect(await db.query.questHistory.findMany()).toHaveLength(1);
  });
  it.each([false, true])(
    "applies the SQL roll through Sector's actual callback across a UTC cron reset=%s",
    async (resetDay) => {
      const db = await getTestDatabase();
      setSystemTime(new Date("2026-10-30T23:59:59Z"));
      await db
        .update(userData)
        .set({
          level: 50,
          isOutlaw: true,
          regeneration: 0,
          dailyOverworldQuestRolls: 1,
          updatedAt: new Date(),
          regenAt: new Date(),
        })
        .where(eq(userData.userId, "npc-cache-actor"));
      await insertQuests([
        {
          id: "cache-npc-quest",
          questType: "overworld",
          hidden: false,
          maxAttempts: 10,
          maxCompletes: 10,
          content: {
            objectives: [
              AllObjectives.parse({ id: "train", task: "stats_trained", value: 50 }),
            ],
            reward: ObjectiveReward.parse({}),
          },
        },
      ]);
      await db.insert(overworldAiPlacementQuest).values({
        placementId: "cache-giver",
        questId: "cache-npc-quest",
        chance: 100,
      });
      const profile = callerForDatabase(profileRouter, "npc-cache-actor", db);
      const initial = await profile.getUser();
      expect(initial.userData?.dailyOverworldQuestRolls).toBe(1);
      const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const key = ["npc-roll-profile"];
      const getUser = vi.fn(() => profile.getUser());
      cache.setQueryDefaults(key, { queryFn: getUser });
      cache.setQueryData(key, initial);
      const observer = new QueryObserver(cache, {
        queryKey: key,
        queryFn: getUser,
        staleTime: Infinity,
      });
      const stop = observer.subscribe(() => {});
      if (resetDay) {
        setSystemTime(new Date("2026-10-31T00:00:01Z"));
        // The row's insert default is the database clock, not the frozen test clock.
        await db
          .update(userData)
          .set({ dailyCountersResetAt: new Date("2026-10-30T00:00:00Z") })
          .where(eq(userData.userId, "npc-cache-actor"));
        await updateUserDataForDailyCounters(db, new Date("2026-10-31T00:00:00Z"), [
          "npc-cache-actor",
        ]);
        // Another settled request can advance updatedAt before this tab learns the reset.
        await db
          .update(userData)
          .set({ updatedAt: new Date(), regenAt: new Date() })
          .where(eq(userData.userId, "npc-cache-actor"));
      }
      const options = npcCallbacks(cache, key);
      try {
        const revision = options.onMutate();
        const result = await callerForDatabase(
          overworldAiRouter,
          "npc-cache-actor",
          db,
        ).interactWithOverworldAi({ placementId: "cache-giver", positionVersion: 0 });
        expect(result).toMatchObject({
          success: true,
          userDelta: { dailyOverworldQuestRolls: 1 },
          userExpected: { dailyOverworldQuestRolls: resetDay ? 0 : 1 },
        });
        await options.onSuccess(result, {}, revision);
        const saved = await db.query.userData.findFirst({
          where: eq(userData.userId, "npc-cache-actor"),
        });
        expect(saved?.dailyOverworldQuestRolls).toBe(resetDay ? 1 : 2);
        expect(
          cache.getQueryData<typeof initial>(key)?.userData?.dailyOverworldQuestRolls,
        ).toBe(saved?.dailyOverworldQuestRolls);
        expect(getUser).toHaveBeenCalledTimes(resetDay ? 1 : 0);
      } finally {
        stop();
        cache.clear();
      }
    },
  );

  it("publishes a dialog objective's confirmed payout and updated trackers", async () => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "cache-dialog-quest",
        questType: "overworld",
        hidden: false,
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          objectives: [
            AllObjectives.parse({
              id: "talk",
              task: "dialog",
              overworldPlacementId: "cache-giver",
              reward_money: 11,
              nextObjectiveId: [{ text: "Continue", nextObjectiveId: "train" }],
            }),
            AllObjectives.parse({ id: "train", task: "stats_trained", value: 1000 }),
          ],
          reward: ObjectiveReward.parse({}),
        },
      },
    ]);
    await db.insert(overworldAiPlacementQuest).values({
      placementId: "cache-giver",
      questId: "cache-dialog-quest",
      chance: 100,
    });
    const { caller, snapshot } = await prepared();
    expect(
      (
        await caller.interactWithOverworldAi({
          placementId: "cache-giver",
          positionVersion: 0,
        })
      ).success,
    ).toBe(true);
    snapshot.user!.activeNpcQuestId = "cache-dialog-quest";
    expect(
      (
        await caller.interactWithOverworldAi({
          placementId: "cache-giver",
          positionVersion: 0,
        })
      ).dialog?.objectiveId,
    ).toBe("talk");
    const moneyBefore = (await db.query.userData.findFirst({
      where: eq(userData.userId, "npc-cache-actor"),
    }))!.money;
    const result = await caller.interactWithOverworldAi({
      placementId: "cache-giver",
      positionVersion: 0,
      dialogContentId: "train",
    });
    expect(result).toMatchObject({ success: true, userDelta: { money: 11 } });
    expect(
      result.userPatch?.questData
        ?.find((tracker) => tracker.id === "cache-dialog-quest")
        ?.goals.find((goal) => goal.id === "talk")?.done,
    ).toBe(true);
    expect(
      (await db.query.userData.findFirst({
        where: eq(userData.userId, "npc-cache-actor"),
      }))!.money,
    ).toBe(moneyBefore + 11);
  });

  /** Take an overworld quest whose objective delivers a herb to the NPC. */
  const assignDelivery = async () => {
    const db = await getTestDatabase();
    await insertItems([{ id: "npc-herb", canStack: true, stackSize: 10 }]);
    await insertQuests([
      {
        id: "cache-delivery-quest",
        questType: "overworld",
        hidden: false,
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          objectives: [
            AllObjectives.parse({
              id: "deliver",
              task: "deliver_item",
              overworldPlacementId: "cache-giver",
              deliverItemIds: ["npc-herb"],
            }),
          ],
          reward: ObjectiveReward.parse({}),
        },
      },
    ]);
    await db.insert(overworldAiPlacementQuest).values({
      placementId: "cache-giver",
      questId: "cache-delivery-quest",
      chance: 100,
    });
    const { caller, snapshot } = await prepared();
    expect(
      (
        await caller.interactWithOverworldAi({
          placementId: "cache-giver",
          positionVersion: 0,
        })
      ).success,
    ).toBe(true);
    snapshot.user!.activeNpcQuestId = "cache-delivery-quest";
    return { db, caller };
  };
  const herbs = async () =>
    Object.fromEntries(
      (
        await (
          await getTestDatabase()
        ).query.userItem.findMany({
          where: eq(userItem.itemId, "npc-herb"),
        })
      ).map((row) => [row.id, row.quantity]),
    );
  const delivered = async () =>
    (
      await (
        await getTestDatabase()
      ).query.questHistory.findFirst({
        where: eq(questHistory.questId, "cache-delivery-quest"),
      })
    )?.completed;

  it("delivers a herb from the backpack, not from home storage or a listing", async () => {
    const { caller } = await assignDelivery();
    await insertUserItems([
      {
        id: "a-stored",
        userId: "npc-cache-actor",
        itemId: "npc-herb",
        storedAtHome: true,
      },
      {
        id: "b-listed",
        userId: "npc-cache-actor",
        itemId: "npc-herb",
        isInAuction: true,
      },
      { id: "c-carried", userId: "npc-cache-actor", itemId: "npc-herb", quantity: 3 },
    ]);
    expect(
      (
        await caller.interactWithOverworldAi({
          placementId: "cache-giver",
          positionVersion: 0,
        })
      ).success,
    ).toBe(true);
    expect(await delivered()).toBe(1);
    expect(await herbs()).toEqual({ "a-stored": 1, "b-listed": 1, "c-carried": 2 });
  });

  it("does not take a delivery the backpack cannot make", async () => {
    const { caller } = await assignDelivery();
    await insertUserItems([
      {
        id: "a-stored",
        userId: "npc-cache-actor",
        itemId: "npc-herb",
        storedAtHome: true,
      },
    ]);
    await caller.interactWithOverworldAi({
      placementId: "cache-giver",
      positionVersion: 0,
    });
    expect(await delivered()).toBe(0);
    expect(await herbs()).toEqual({ "a-stored": 1 });
  });

  const dialogChain = async (
    liveSpeaker: boolean | "giver" = false,
    end: "loop" | "win" | "train" | "battle" = "train",
  ) => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "cache-dialog-chain",
        questType: "overworld",
        consecutiveObjectives: true,
        hidden: false,
        maxAttempts: 10,
        maxCompletes: 10,
        content: {
          entryItems: end === "battle" ? [{ ids: ["ticket"], number: 2 }] : [],
          objectives: [
            AllObjectives.parse({
              id: "greet",
              task: "dialog",
              liveSpeaker: !!liveSpeaker,
              overworldPlacementId: liveSpeaker === "giver" ? undefined : "cache-giver",
              nextObjectiveId: [{ text: "Tell me more", nextObjectiveId: "ask" }],
            }),
            AllObjectives.parse({
              id: "ask",
              task: "dialog",
              liveSpeaker: liveSpeaker === true,
              overworldPlacementId: liveSpeaker === "giver" ? undefined : "cache-giver",
              description: "Second question",
              nextObjectiveId: [{ text: "I will help", nextObjectiveId: "train" }],
            }),
            AllObjectives.parse(
              end === "battle"
                ? {
                    id: "train",
                    task: "start_battle",
                    opponentAIs: [{ ids: ["npc-cache-template"], number: 1 }],
                  }
                : end === "win"
                  ? { id: "train", task: "win_quest" }
                  : end === "loop"
                    ? {
                        id: "train",
                        task: "reset_quest",
                        resetObjectiveId: "greet",
                      }
                    : {
                        id: "train",
                        task: "stats_trained",
                        value: 1000,
                      },
            ),
          ],
          reward: ObjectiveReward.parse({}),
        },
      },
    ]);
    await db.insert(overworldAiPlacementQuest).values({
      placementId: "cache-giver",
      questId: "cache-dialog-chain",
      chance: 100,
    });
  };

  it("reconciles the profile when crafting settles during a grant or dialog reward", async () => {
    await dialogChain(true);
    const { caller, snapshot } = await prepared();
    stubProfile("fetchUpdatedUser", async () => ({
      ...snapshot,
      requiresUserRefresh: true,
      requiresProgressionRefresh: false,
      craftingItemsChanged: true,
    }));
    const input = { placementId: "cache-giver", positionVersion: 0 };
    const grant = await caller.interactWithOverworldAi(input);
    expect(grant.grantedQuestId).toBe("cache-dialog-chain");
    snapshot.user!.activeNpcQuestId = grant.grantedQuestId!;
    const reply = await caller.interactWithOverworldAi({
      ...input,
      visit: grant.dialog?.speaker?.visit,
      dialogContentId: "ask",
    });
    expect(reply.dialog?.objectiveId).toBe("ask");
    for (const result of [grant, reply]) {
      expect(result.itemsChanged).toBe(true);
      expect(result.userPatch).toBeUndefined();
      expect(result.userDelta).toBeUndefined();
    }
  });

  it("refreshes inventory only on the visit that restores an abandoned merge", async () => {
    await dialogChain("giver", "battle");
    await insertItems([
      { id: "ticket" },
      { id: "herb", canStack: true, stackSize: 10 },
    ]);
    const userId = "npc-cache-actor";
    await insertUserItems([
      { id: "stack", itemId: "ticket", userId, quantity: 3 },
      { id: "merge", itemId: "herb", userId, quantity: -4, updatedAt: new Date(1000) },
    ]);
    const { caller, db, snapshot } = await prepared();
    const input = { placementId: "cache-giver", positionVersion: 0 };
    const grant = await caller.interactWithOverworldAi(input);
    expect(grant.grantedQuestId).toBe("cache-dialog-chain");
    expect(grant.itemsChanged).toBe(true);
    expect(grant.inventoryChanges).toBeUndefined();
    expect(grant.userPatch?.activeNpcQuestId).toBe(grant.grantedQuestId);
    expect(
      await db.query.userItem.findFirst({ where: eq(userItem.id, "merge") }),
    ).toHaveProperty("quantity", 4);
    snapshot.user!.activeNpcQuestId = grant.grantedQuestId!;
    const reopened = await caller.interactWithOverworldAi(input);
    expect(reopened.dialog?.objectiveId).toBe("greet");
    expect(reopened.itemsChanged).toBeUndefined();
  });

  it("reports the paid entry stack with a giver's opening question", async () => {
    await dialogChain("giver", "battle");
    await insertItems([{ id: "ticket", name: "Ticket", itemType: "WEAPON" }]);
    await insertUserItems([
      { id: "stack", itemId: "ticket", userId: "npc-cache-actor", quantity: 3 },
    ]);
    const { caller, db } = await prepared();
    const result = await caller.interactWithOverworldAi({
      placementId: "cache-giver",
      positionVersion: 0,
    });
    expect(result).toMatchObject({
      grantedQuestId: "cache-dialog-chain",
      dialog: { objectiveId: "greet" },
      inventoryChanges: [
        { id: "stack", itemId: "ticket", beforeQuantity: 3, quantity: 1 },
      ],
    });
    expect(
      await db.query.userItem.findFirst({ where: eq(userItem.id, "stack") }),
    ).toHaveProperty("quantity", 1);
  });

  it("resumes a saved opening without an NPC slot or another daily roll", async () => {
    await dialogChain("giver");
    const db = await getTestDatabase();
    const userId = "npc-cache-actor";
    const questId = "cache-dialog-chain";
    await db.insert(questHistory).values({
      id: "open-dialog",
      userId,
      questId,
      questType: "overworld",
    });
    const caller = callerForDatabase(overworldAiRouter, userId, db);
    const result = await caller.interactWithOverworldAi({
      placementId: "cache-giver",
      positionVersion: 0,
    });
    expect(result.dialog?.objectiveId).toBe("greet");
    expect(result.grantedQuestId).toBeUndefined();
    const player = await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(player?.dailyOverworldQuestRolls).toBe(0);
    expect(player?.activeNpcQuestId).toBeNull();
    expect(await db.select().from(userQuestAttempt)).toHaveLength(0);
  });

  it.each(["slotted", "unslotted", "bound"] as const)(
    "reports passive item settlement while reopening a %s dialog",
    async (opening) => {
      await dialogChain(opening === "bound" ? true : "giver");
      const db = await getTestDatabase();
      const userId = "npc-cache-actor";
      const questId = "cache-dialog-chain";
      await db.insert(questHistory).values({
        id: "open-dialog",
        userId,
        questId,
        questType: "overworld",
      });
      if (opening === "slotted")
        await db
          .update(userData)
          .set({ activeNpcQuestId: questId })
          .where(eq(userData.userId, userId));
      const { caller, snapshot } = await prepared();
      stubProfile("fetchUpdatedUser", async () => ({
        ...snapshot,
        requiresUserRefresh: true,
        failRewardItemsGranted: opening === "slotted",
        craftingItemsChanged: opening !== "slotted",
      }));
      const result = await caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
      });
      expect(result.dialog?.objectiveId).toBe("greet");
      expect(result.grantedQuestId).toBeUndefined();
      expect(result.itemsChanged).toBe(true);
      expect(result.userPatch).toBeUndefined();
    },
  );

  it("reopens a giver's question without another roll and accepts the Logbook reply after relocation", async () => {
    await dialogChain("giver");
    const db = await getTestDatabase();
    const actor = "npc-cache-actor";
    const caller = callerForDatabase(overworldAiRouter, actor, db);
    const book = callerForDatabase(questsRouter, actor, db);
    const placementId = "cache-giver";
    const questId = "cache-dialog-chain";
    const approach = (positionVersion: number) =>
      caller.interactWithOverworldAi({ placementId, positionVersion });
    const first = await approach(0);
    expect(first.grantedQuestId).toBe(questId);
    expect(first.dialog?.logbookQuestId).toBe(questId);
    expect(first.dialog?.speaker?.at).toBeGreaterThan(0);
    expect(first.dialog?.speaker?.visit).toBeUndefined();
    const reopened = await approach(0);
    expect(reopened.grantedQuestId).toBeUndefined();
    expect(reopened.itemsChanged).toBeUndefined();
    expect(reopened.dialog?.objectiveId).toBe("greet");
    await db
      .update(overworldAiPlacement)
      .set({ longitude: 1, positionVersion: 1 })
      .where(eq(overworldAiPlacement.id, placementId));
    expect((await approach(0)).success).toBe(false);
    expect((await book.checkRewards({ questId, nextObjectiveId: "ask" })).success).toBe(
      true,
    );
    await db.update(userData).set({ longitude: 1 }).where(eq(userData.userId, actor));
    expect((await approach(1)).dialog).toBeUndefined();
    const player = await db.query.userData.findFirst({
      where: eq(userData.userId, actor),
    });
    expect(player?.dailyOverworldQuestRolls).toBe(1);
    expect(
      player?.questData
        ?.find((t) => t.id === questId)
        ?.goals.find((g) => g.id === "greet")?.selectedNextObjectiveId,
    ).toBe("ask");
  });

  it("returns a confirmed empty receipt only on the last live choice", async () => {
    await dialogChain(true, "win");
    const db = await getTestDatabase();
    const caller = callerForDatabase(overworldAiRouter, "npc-cache-actor", db);
    const ask = (dialogContentId?: string, visit?: string) =>
      caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
        dialogContentId,
        visit,
      });
    const first = await ask();
    const second = await ask("ask", first.dialog!.speaker!.visit);
    expect(first.rewards).toBeUndefined();
    expect(second.rewards).toBeUndefined();
    const paid = await ask("train", second.dialog!.speaker!.visit);
    expect(paid.success).toBe(true);
    expect(paid.resolved).toBe(true);
    expect(paid.userQuest?.questId).toBe("cache-dialog-chain");
    expect(paid.rewards?.reward_items).toEqual([]);
    const delayed = await ask("train", second.dialog!.speaker!.visit);
    expect(delayed.success).toBe(false);
    expect(delayed.rewards).toBeUndefined();
  });

  it("rejects a delayed reply on returning to the same question after a reset", async () => {
    await dialogChain(true, "loop");
    const db = await getTestDatabase();
    const caller = callerForDatabase(overworldAiRouter, "npc-cache-actor", db);
    const ask = (dialogContentId?: string, visit?: string) =>
      caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
        dialogContentId,
        visit,
      });
    const first = (await ask()).dialog!.speaker!;
    const second = (await ask("ask", first.visit)).dialog!.speaker!;
    const repeated = (await ask("train", second.visit)).dialog!;
    expect(repeated.objectiveId).toBe("greet");
    expect(repeated.speaker!.at).toBe(first.at);
    expect((await ask("ask", first.visit)).success).toBe(false);
    expect((await ask("ask", repeated.speaker!.visit)).dialog?.objectiveId).toBe("ask");
    const player = await db.query.userData.findFirst({
      where: eq(userData.userId, "npc-cache-actor"),
    });
    expect(player?.dailyOverworldQuestRolls).toBe(1);
    expect(
      player?.questData?.find((t) => t.id === "cache-dialog-chain")?.speakerResets,
    ).toBe(1);
  });

  it("binds the speaker to one player, attempt, reply and tile through a long read", async () => {
    await dialogChain(true);
    const db = await getTestDatabase();
    const caller = callerForDatabase(overworldAiRouter, "npc-cache-actor", db);
    const ask = (dialogContentId?: string, visit?: string) =>
      caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
        dialogContentId,
        visit,
      });
    const initial = await ask();
    expect(initial.dialog?.objectiveId).toBe("greet");
    const started = initial.dialog!.speaker!;
    expect(started.visit).toBeTruthy();
    expect((await ask("ask")).success).toBe(false);
    expect((await ask("train", started.visit)).success).toBe(false);
    expect((await ask(undefined, started.visit)).success).toBe(false);
    setSystemTime(started.at + 60_000);
    const response = await ask("ask", started.visit);
    expect(response.dialog?.objectiveId).toBe("ask");
    const next = response.dialog!.speaker!;
    expect(next.at).toBe(started.at);
    expect((await ask("train", started.visit)).success).toBe(false);
    setSystemTime(started.at + 121_000);
    expect((await ask("train", next.visit)).success).toBe(false);
    const again = await ask();
    expect(again.dialog?.objectiveId).toBe("ask");
    const resumed = again.dialog!.speaker!;
    expect(resumed.at).toBeGreaterThan(started.at);
    await db
      .update(userData)
      .set({ longitude: 1 })
      .where(eq(userData.userId, "npc-cache-actor"));
    expect((await ask("train", resumed.visit)).success).toBe(false);
    await db
      .update(userData)
      .set({ longitude: 0 })
      .where(eq(userData.userId, "npc-cache-actor"));
    await db
      .update(userData)
      .set({ sector: 1 })
      .where(eq(userData.userId, "npc-cache-actor"));
    expect((await ask("train", resumed.visit)).success).toBe(false);
    await db
      .update(userData)
      .set({ sector: 0 })
      .where(eq(userData.userId, "npc-cache-actor"));
    expect(
      (
        await caller.interactWithOverworldAi({
          placementId: "cache-giver",
          positionVersion: 1,
          visit: resumed.visit,
          dialogContentId: "train",
        })
      ).success,
    ).toBe(false);
    await db
      .update(questHistory)
      .set({ previousAttempts: 2 })
      .where(eq(questHistory.questId, "cache-dialog-chain"));
    expect((await ask("train", resumed.visit)).success).toBe(false);
    const reopened = await ask();
    expect((await ask("train", reopened.dialog!.speaker!.visit)).success).toBe(true);
    expect((await ask("train", reopened.dialog!.speaker!.visit)).success).toBe(false);
    const actor = await db.query.userData.findFirst({
      where: eq(userData.userId, "npc-cache-actor"),
    });
    expect(actor?.dailyOverworldQuestRolls).toBe(1);
  });

  it("never spends a mission roll on an orphaned reply", async () => {
    await dialogChain();
    const db = await getTestDatabase();
    const caller = callerForDatabase(overworldAiRouter, "npc-cache-actor", db);
    const stale = await caller.interactWithOverworldAi({
      placementId: "cache-giver",
      positionVersion: 0,
      dialogContentId: "ask",
    });
    expect(stale.success).toBe(false);
    expect(await db.select().from(questHistory)).toEqual([]);
    expect(await db.select().from(userQuestAttempt)).toEqual([]);
    const actor = await db.query.userData.findFirst({
      where: eq(userData.userId, "npc-cache-actor"),
    });
    expect(actor?.dailyOverworldQuestRolls).toBe(0);
    expect(actor?.activeNpcQuestId).toBeNull();
  });

  it("returns the NPC's next dialog after a branch that continues at the same NPC", async () => {
    await dialogChain();
    const { caller, snapshot } = await prepared();
    const interact = (dialogContentId?: string) =>
      caller.interactWithOverworldAi({
        placementId: "cache-giver",
        positionVersion: 0,
        dialogContentId,
      });
    expect((await interact()).success).toBe(true);
    snapshot.user!.activeNpcQuestId = "cache-dialog-chain";
    expect((await interact()).dialog?.objectiveId).toBe("greet");

    const next = await interact("ask");
    expect(next).toMatchObject({
      success: true,
      dialog: {
        objectiveId: "ask",
        description: "Second question",
        branches: [{ text: "I will help", nextObjectiveId: "train" }],
      },
    });
  });
});
