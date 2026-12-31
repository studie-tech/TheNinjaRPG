import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  craftingRequirement,
  item,
  itemHistory,
  quest,
  questHistory,
  userCraftingRecipe,
  userData,
  userItem,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { itemRouter } from "@/server/api/routers/item";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import { commitQuestObjectiveRewards } from "@/server/utils/questConsequences";
import {
  NonCombatConsumeRewardTag,
  NonCombatQuestTag,
  UnlockRecipeTag,
} from "@/validators/combat";
import { DialogObjective, QuestTracker } from "@/validators/objectives";
import { ObjectiveReward, PostProcessedRewardSchema } from "@/validators/rewards";
import {
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import {
  aroundStatements,
  failStatements,
  inTransactions,
  overrideQuery,
} from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

// Validate the shared content fixture even when SQL tests are skipped locally.
const contractObjective = DialogObjective.parse({ id: "wait", task: "dialog" });

describeWithDatabase("item-only Special quest grants", () => {
  beforeEach(async () => {
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      actionLog,
      questHistory,
      quest,
      userCraftingRecipe,
      craftingRequirement,
      userItem,
      itemHistory,
      item,
      userData,
    );
    await insertUsers([
      {
        userId: "hero",
        status: "AWAKE",
        rank: "CHUNIN",
        level: 50,
        isOutlaw: true,
        regeneration: 0,
      },
    ]);
    await insertQuests([
      {
        id: "special",
        name: "Secret Contract",
        questType: "special",
        questRank: "D",
        hidden: false,
        maxAttempts: 0,
        maxCompletes: 0,
        retryDelay: "daily",
        content: {
          objectives: [contractObjective],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    await insertItems([
      {
        id: "scroll",
        name: "Secret Scroll",
        itemType: "CONSUMABLE",
        destroyOnUse: true,
        preventBattleUsage: true,
        target: "SELF",
        method: "SINGLE",
        effects: [
          NonCombatQuestTag.parse({ questId: "special" }),
          NonCombatConsumeRewardTag.parse({ reward_money: 100 }),
        ],
      },
    ]);
    await insertUserItems([
      { id: "scroll-stack", userId: "hero", itemId: "scroll", quantity: 5 },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  const consume = async (requestId = "special-opening") => {
    const db = await getTestDatabase();
    return callerForDatabase(itemRouter, "hero", db).consume({
      userItemId: "scroll-stack",
      requestId: `quest-${requestId}`,
    });
  };

  it("quotes the current extra stacks and declines a changed cost before spending", async () => {
    const db = await getTestDatabase();
    const board = callerForDatabase(questsRouter, "hero", db);
    const quote = () => board.specialEntry({ id: "special" });
    const original = await quote();
    expect(original).toMatchObject({ name: "Secret Contract", extra: [] });
    const row = await db.query.quest.findFirst();
    await insertItems([{ id: "wax", name: "Wax" }]);
    await insertUserItems([
      { id: "wax-stack", userId: "hero", itemId: "wax", quantity: 3 },
    ]);
    await db
      .update(quest)
      .set({ content: { ...row!.content, entryItems: [{ ids: ["wax"], number: 2 }] } })
      .where(eq(quest.id, "special"));
    const revised = await quote();
    expect(revised).toEqual({
      name: "Secret Contract",
      isolated: false,
      revision: expect.any(String),
      extra: [{ quantity: 2, name: "Wax" }],
    });
    const enter = (expectedQuestRevision: string, requestId: string) =>
      callerForDatabase(itemRouter, "hero", db).consume({
        userItemId: "scroll-stack",
        expectedQuestRevision,
        requestId,
      });
    expect(await consume("old-client")).toMatchObject({
      success: false,
      message: expect.stringContaining("Reload"),
    });
    expect(await enter(original!.revision, "stale-request")).toMatchObject({
      success: false,
      message: expect.stringContaining("changed"),
    });
    const stacks = async () =>
      Object.fromEntries(
        (await db.query.userItem.findMany()).map((v) => [v.itemId, v.quantity]),
      );
    expect(await stacks()).toEqual({ scroll: 5, wax: 3 });
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
    const receipt = await enter(revised!.revision, "fresh-request");
    expect(receipt.success).toBe(true);
    expect(await enter(revised!.revision, "fresh-request")).toEqual(receipt);
    expect(
      await callerForDatabase(itemRouter, "hero", db).consume({
        userItemId: "scroll-stack",
        requestId: "fresh-request",
      }),
    ).toEqual(receipt);
    expect(await stacks()).toEqual({ scroll: 4, wax: 1 });
  });

  it.each([
    { hidden: true },
    { startsAt: "2999-01-01" },
    { endsAt: "2000-01-01" },
    { questType: "event" as const },
  ])("withholds unavailable Special costs for %j", async (change) => {
    const db = await getTestDatabase();
    await db.update(quest).set(change).where(eq(quest.id, "special"));
    expect(
      await callerForDatabase(questsRouter, "hero", db).specialEntry({ id: "special" }),
    ).toBeNull();
  });

  it("grants the quest and other effects atomically, and replays a successful request", async () => {
    const db = await getTestDatabase();
    await db.update(item).set({ trackHistory: true }).where(eq(item.id, "scroll"));
    const before = await db.query.userData.findFirst({
      where: eq(userData.userId, "hero"),
    });
    const response = await consume();
    expect(response).toMatchObject({
      success: true,
      message: "Quest started: Secret Contract",
    });
    expect(await consume()).toEqual(response);
    expect(await db.query.itemHistory.findMany()).toMatchObject([
      {
        itemId: "scroll",
        kind: "CONSUME",
        quantity: 1,
        referenceId: "scroll-stack",
        questId: "special",
      },
    ]);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      questId: "special",
      questType: "special",
      completed: 0,
      previousAttempts: 1,
    });
    expect(await db.query.userData.findFirst()).toMatchObject({
      money: before!.money + 100,
    });
    expect(
      (await db.query.userData.findFirst())?.questData?.some(
        (tracker) => tracker.id === "special",
      ),
    ).toBe(true);
  });

  it("keeps a cancelled gathering attempt alongside the new Special tracker", async () => {
    const db = await getTestDatabase();
    const startedAt = new Date();
    await insertQuests([{ id: "ore", questType: "gathering", hidden: false }]);
    await insertQuestHistory([
      {
        id: "attempt",
        userId: "hero",
        questId: "ore",
        questType: "gathering",
        startedAt,
      },
    ]);
    const gathering = QuestTracker.parse({
      id: "ore",
      fieldWork: {
        historyId: "attempt",
        startedAt: startedAt.getTime(),
        mapId: "mine",
        revision: 1,
      },
    });
    await db
      .update(userData)
      .set({ questData: [gathering] })
      .where(eq(userData.userId, "hero"));

    expect(await consume()).toMatchObject({ success: true });
    expect((await db.query.userData.findFirst())?.questData).toEqual(
      expect.arrayContaining([gathering, expect.objectContaining({ id: "special" })]),
    );
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });

  it("rolls back the scroll and quest history when the tracker write loses its guard", async () => {
    const db = await getTestDatabase();
    const conflict = inTransactions(db, (tx) =>
      aroundStatements(tx, userData, async () => ({ rowsAffected: 0 }), {
        when: (values) => "questData" in values,
      }),
    );
    const result = await callerForDatabase(itemRouter, "hero", conflict).consume({
      userItemId: "scroll-stack",
      requestId: "tracker-conflict",
    });
    expect(result).toMatchObject({ success: false });
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });

  it("replays both grants when a matching recipe scroll commits before the quest history read", async () => {
    const db = await getTestDatabase();
    await insertItems([
      {
        id: "bow",
        name: "Bow",
        hidden: false,
        canBeCrafted: true,
        requiresRecipe: true,
      },
    ]);
    await db.insert(craftingRequirement).values({
      id: "bow-material",
      craftItemId: "bow",
      requirementItemId: "scroll",
    });
    await db
      .update(item)
      .set({
        trackHistory: true,
        effects: [
          UnlockRecipeTag.parse({ itemIds: ["bow"] }),
          NonCombatQuestTag.parse({ questId: "special" }),
        ],
      })
      .where(eq(item.id, "scroll"));
    const feedback = {
      success: true,
      message: "Learned recipes: Bow · Quest started: Secret Contract",
      recipesChanged: true,
    };
    const overlapping = overrideQuery(db, "questHistory", {
      findFirst: async (read, ...args) => {
        // The isolation middleware reads only the history ID before the handler.
        if (args[0]?.columns) return read(...args);
        expect(await consume("mixed")).toMatchObject(feedback);
        return read(...args);
      },
    });
    const response = await callerForDatabase(itemRouter, "hero", overlapping).consume({
      userItemId: "scroll-stack",
      requestId: "quest-mixed",
    });
    expect(response).toMatchObject(feedback);
    expect(await consume("mixed")).toEqual(response);
    expect(await db.query.itemHistory.findMany()).toMatchObject([
      { kind: "CONSUME", itemId: "scroll", quantity: 1, questId: "special" },
    ]);
    expect(await db.query.userCraftingRecipe.findFirst()).toMatchObject({
      itemId: "bow",
    });
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      questId: "special",
    });
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });

  it("rejects an already active quest before consuming inventory or applying rewards", async () => {
    const db = await getTestDatabase();
    await insertQuestHistory([
      {
        userId: "hero",
        questId: "special",
        questType: "special",
        completed: 0,
        endAt: null,
      },
    ]);
    const before = await db.query.userData.findFirst();
    expect(await consume()).toMatchObject({
      success: false,
      message: expect.stringContaining("already on this quest"),
    });
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
    expect(await db.query.userData.findFirst()).toMatchObject({ money: before!.money });
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });

  it("protects a waiting choice through the debit and permits a restart after picking", async () => {
    const db = await getTestDatabase();
    const offer = {
      id: "award",
      pickCount: 1,
      cards: [{ id: "money", field: "reward_money" as const, amount: 40 }],
    };
    await insertQuestHistory([
      {
        userId: "hero",
        questId: "special",
        questType: "special",
        completed: 1,
        previousAttempts: 1,
        previousCompletes: 1,
        endAt: new Date(),
        pendingRewardChoice: offer,
      },
    ]);
    const before = await db.query.userData.findFirst();
    expect(await consume()).toMatchObject({
      success: false,
      message: expect.stringContaining("Logbook"),
    });
    // The pending choice may arrive between the initial read and the item claim.
    const stale = overrideQuery(db, "questHistory", {
      findFirst: async (read, ...args) => {
        const row = await read(...args);
        return args[0]?.columns || !row ? row : { ...row, pendingRewardChoice: null };
      },
    });
    const retry = await callerForDatabase(itemRouter, "hero", stale).consume({
      userItemId: "scroll-stack",
      requestId: "quest-stale",
    });
    expect(retry.success).toBe(false);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
    expect(await db.query.userData.findFirst()).toMatchObject({ money: before!.money });
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      completed: 1,
      previousAttempts: 1,
      pendingRewardChoice: offer,
    });
    const pick = await callerForDatabase(questsRouter, "hero", db).claimRewardChoice({
      questId: "special",
      choiceId: offer.id,
      cardIds: ["money"],
    });
    expect(pick.success).toBe(true);
    const started = await consume();
    expect(started.success).toBe(true);
    expect(await consume()).toEqual(started);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      completed: 0,
      previousAttempts: 2,
      previousCompletes: 1,
      pendingRewardChoice: null,
    });
  });

  it("can complete and restart repeatedly in the same period despite zero caps", async () => {
    const db = await getTestDatabase();
    for (let i = 0; i < 3; i++) {
      expect(await consume(`repeat-${i}`)).toMatchObject({ success: true });
      const { user } = await fetchUpdatedUser({ client: db, userId: "hero" });
      const active = user!.userQuests.find((row) => row.questId === "special")!;
      const result = await commitQuestObjectiveRewards({
        client: db,
        userId: "hero",
        user: user!,
        userQuest: active,
        resolved: true,
        rewards: PostProcessedRewardSchema.parse({}),
        trackers: [],
        notifications: [],
        consequences: [],
        existingHistory: active,
      });
      expect(result.outcome).toBe("claimed");
    }
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      previousAttempts: 3,
      previousCompletes: 3,
      completed: 1,
    });
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 2 });
  });

  it.each([
    { requiredLevel: 100 },
    { prerequisiteQuestId: "uncompleted" },
    { startsAt: "2999-01-01" },
    { endsAt: "2000-01-01" },
    { questRank: "S" as const },
    { questType: "mission" as const },
  ])(
    "retains the item and other effects when the quest is ineligible: %j",
    async (change) => {
      const db = await getTestDatabase();
      await db.update(quest).set(change).where(eq(quest.id, "special"));
      const before = await db.query.userData.findFirst();
      expect(await consume()).toMatchObject({ success: false });
      expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
      expect(await db.query.userData.findFirst()).toMatchObject({
        money: before!.money,
      });
      expect(await db.query.questHistory.findMany()).toHaveLength(0);
      expect(await db.query.actionLog.findMany()).toHaveLength(0);
    },
  );

  it("rejects a deleted quest and keeps the scroll", async () => {
    const db = await getTestDatabase();
    await db.delete(quest).where(eq(quest.id, "special"));
    expect(await consume()).toMatchObject({ success: false });
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
  });

  it("rolls back history, rewards and debit when writing the new quest fails", async () => {
    const db = await getTestDatabase();
    const failing = inTransactions(db, (tx) =>
      failStatements(tx, questHistory, 1, { operations: ["insert"] }),
    );
    const before = await db.query.userData.findFirst();
    await expect(
      callerForDatabase(itemRouter, "hero", failing).consume({
        userItemId: "scroll-stack",
        requestId: "rollback-request",
      }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
    expect(await db.query.userData.findFirst()).toMatchObject({ money: before!.money });
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });

  it("permits only one concurrent grant across distinct consumption requests", async () => {
    const db = await getTestDatabase();
    const results = await Promise.all([consume("race-a"), consume("race-b")]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      previousAttempts: 1,
    });
  });

  it("does not expose Special quests as startable choices or allow a direct UI start", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(questsRouter, "hero", db);
    expect(await caller.specificQuests({ questType: "special", level: 50 })).toEqual(
      [],
    );
    expect(
      await caller.startQuest({ questId: "special", userSector: 0 }),
    ).toMatchObject({ success: false });
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
  });
});
