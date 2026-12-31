import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleHistory,
  craftingRequirement,
  huntingHabitat,
  huntingSession,
  item,
  quest,
  questHistory,
  userCraftingRecipe,
  userData,
  userItem,
  userItemImbuement,
  userQueue,
  userVote,
} from "@/drizzle/schema";
import { AUTO_CHECKOUT_MESSAGE, AUTO_WAKE_MESSAGE } from "@/libs/actionReadiness";
import { Pusher } from "@/libs/pusher";
import {
  listSupplyRequestStacks,
  submitSupplyRequestAtomically,
} from "@/queries/supplyRequest";
import { occupationRouter } from "@/server/api/routers/occupation";
import { profileRouter } from "@/server/api/routers/profile";
import { periodStart } from "@/utils/time";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { AllObjectives, QuestTracker } from "@/validators/objectives";
import { QuestReward } from "@/validators/rewardPackages";
import {
  insertDefaultAiProfile,
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
  insertUserVotes,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  barrier,
  beforeStatements,
  beforeTransaction,
  withoutTransactions,
} from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";
import { requireUser } from "../../../../setup/userReads";

const owner = "supply-owner";
const readStack = async () =>
  (await getTestDatabase()).query.userItem.findFirst({
    where: eq(userItem.id, "stock"),
  });
const reviewed = async () => {
  const caller = await callerFor(occupationRouter, owner);
  const view = await caller.getSupplyRequest();
  const stack = view.stacks.find((row) => row.id === "stock")!;
  return {
    caller,
    input: {
      userItemId: stack.id,
      quantity: 200,
      expectedQuantity: stack.quantity,
      expectedUpdatedAt: stack.updatedAt,
      occupation: "GATHERING" as const,
      auctionMaxPrice: stack.auctionMaxPrice,
    },
  };
};

describeWithDatabase("daily supply requests", () => {
  beforeEach(async () => {
    await resetTables(
      aiProfile,
      battle,
      battleHistory,
      craftingRequirement,
      huntingHabitat,
      huntingSession,
      userCraftingRecipe,
      userQueue,
      userItemImbuement,
      userItem,
      item,
      questHistory,
      quest,
      userVote,
      userData,
    );
    await insertUsers([
      {
        userId: owner,
        username: "Supplier",
        occupation: "GATHERING",
        sector: MAP_WAKE_ISLAND_SECTOR,
        status: "AWAKE",
        rank: "JONIN",
        money: 1000,
        gatheringExperience: 10,
      },
      { userId: "other", username: "Other", status: "AWAKE" },
    ]);
    await insertUserVotes([{ userId: owner }]);
    await insertItems([
      {
        id: "herb",
        name: "Herb",
        canBeGathered: true,
        auctionMaxPrice: 11,
        stackSize: 9999,
      },
      { id: "craft", name: "Craft", canBeCrafted: true, auctionMaxPrice: 20 },
      { id: "unpriced", name: "Unpriced", canBeGathered: true },
    ]);
    await insertUserItems([
      { id: "stock", userId: owner, itemId: "herb", quantity: 250 },
      { id: "craft-stock", userId: owner, itemId: "craft", quantity: 200 },
      { id: "unpriced-stock", userId: owner, itemId: "unpriced", quantity: 200 },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());

  it("allows a first job and enforces the 72-hour delay between changes", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(occupationRouter, owner);
    await db
      .update(userData)
      .set({ occupation: null, occupationSignupAt: null })
      .where(eq(userData.userId, owner));
    expect((await caller.selectOccupation({ occupation: "CRAFTING" })).success).toBe(
      true,
    );
    expect((await caller.selectOccupation({ occupation: "HUNTER" })).success).toBe(
      false,
    );
    expect((await requireUser(owner)).occupation).toBe("CRAFTING");
    await db
      .update(userData)
      .set({ occupationSignupAt: new Date(Date.now() - 72 * 60 * 60 * 1000) })
      .where(eq(userData.userId, owner));
    expect((await caller.selectOccupation({ occupation: "HUNTER" })).success).toBe(
      true,
    );
    expect((await caller.selectOccupation({ occupation: "GATHERING" })).success).toBe(
      false,
    );
  });

  it("lets content staff change jobs during the 72-hour delay", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(occupationRouter, owner);
    await db
      .update(userData)
      .set({ role: "CONTENT", occupationSignupAt: new Date() })
      .where(eq(userData.userId, owner));
    expect((await caller.selectOccupation({ occupation: "HUNTER" })).success).toBe(
      true,
    );
    expect((await caller.selectOccupation({ occupation: "CRAFTING" })).success).toBe(
      true,
    );
    expect((await requireUser(owner)).occupation).toBe("CRAFTING");
  });

  const craftingTask = async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(occupationRouter, owner);
    await caller.selectOccupation({ occupation: "CRAFTING" });
    await db
      .update(item)
      .set({ craftingExperience: 100, craftingOutputQuantity: 5, hidden: false })
      .where(eq(item.id, "craft"));
    await db
      .insert(craftingRequirement)
      .values({ id: "ingredients", craftItemId: "craft", requirementItemId: "herb" });
    const task = (await caller.getProfessionTask({ occupation: "CRAFTING" })).task!;
    expect(task.rank).toBe("NOVICE");
    expect(task.quantity).toBe(1);
    expect(task.rollCost).toBeNull();
    expect(task.experience).toBe(task.quantity * 12);
    expect(task.ryo).toBe(task.quantity * 12);
    return {
      db,
      caller,
      task,
      input: {
        taskDay: task.day,
        itemId: task.itemId,
        occupation: task.occupation,
        quantity: task.quantity,
        experience: task.experience,
        auctionMaxPrice: task.auctionMaxPrice,
      },
    };
  };

  const withAlternative = async () => {
    const { db, caller, input } = await craftingTask();
    await db.update(userData).set({ money: 100000 }).where(eq(userData.userId, owner));
    const roll = { ...input, rolls: 0, rollCost: 10000 };
    expect((await caller.rollProfessionTask(roll)).success).toBe(false);
    expect((await requireUser(owner)).money).toBe(100000);
    await insertItems([
      {
        id: "other-craft",
        name: "Other craft",
        canBeCrafted: true,
        auctionMaxPrice: 20,
        hidden: false,
        craftingExperience: 100,
        craftingOutputQuantity: 5,
      },
    ]);
    await db.insert(craftingRequirement).values({
      id: "other-ingredients",
      craftItemId: "other-craft",
      requirementItemId: "herb",
    });
    return { db, caller, input, roll };
  };
  it("charges one concurrent roll and persists its new target and price", async () => {
    const { caller, roll, input } = await withAlternative();
    const outcomes = await Promise.all([
      caller.rollProfessionTask(roll),
      caller.rollProfessionTask(roll),
    ]);
    expect(outcomes.filter((result) => result.success)).toHaveLength(1);
    expect(
      (await caller.getProfessionTask({ occupation: "CRAFTING" })).task,
    ).toMatchObject({ itemId: "other-craft", rolls: 1, rollCost: 15000 });
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    expect((await requireUser(owner)).money).toBe(90000);
  });
  it("rejects a changed price or an unaffordable roll without replacing the offer", async () => {
    const { db, caller, roll } = await withAlternative();
    expect((await caller.rollProfessionTask({ ...roll, rollCost: 1 })).success).toBe(
      false,
    );
    await db.update(userData).set({ money: 9999 }).where(eq(userData.userId, owner));
    expect((await caller.rollProfessionTask(roll)).success).toBe(false);
    expect(
      (await caller.getProfessionTask({ occupation: "CRAFTING" })).task,
    ).toMatchObject({ itemId: "craft", rolls: 0, rollCost: 10000 });
    expect((await requireUser(owner)).money).toBe(9999);
  });
  it("charges 55,000 Ryo for the tenth roll and refuses an eleventh", async () => {
    const { db, caller, roll } = await withAlternative();
    const targets = { CRAFTING: { day: roll.taskDay, itemId: roll.itemId, rolls: 9 } };
    await db
      .update(userData)
      .set({ professionTaskTargets: targets })
      .where(eq(userData.userId, owner));
    expect(
      (await caller.rollProfessionTask({ ...roll, rolls: 9, rollCost: 55000 })).success,
    ).toBe(true);
    const { task } = await caller.getProfessionTask({ occupation: "CRAFTING" });
    expect(task).toMatchObject({ rolls: 10, rollCost: null, itemId: "other-craft" });
    expect(
      (
        await caller.rollProfessionTask({
          ...roll,
          itemId: "other-craft",
          rolls: 10,
          rollCost: 60000,
        })
      ).success,
    ).toBe(false);
    expect((await requireUser(owner)).money).toBe(45000);
  });
  it("allows only one winner between a paid roll and a turn-in", async () => {
    const { caller, roll, input } = await withAlternative();
    const [rolled, paid] = await Promise.all([
      caller.rollProfessionTask(roll),
      caller.submitSupplyRequest(input),
    ]);
    expect(rolled.success).toBe(!paid.success);
    expect(await requireUser(owner)).toMatchObject({
      money: rolled.success ? 90000 : 100012,
      seichiSilver: rolled.success ? 0 : 2,
    });
  });
  it("only offers a recipe-locked task once the requesting crafter has learned it", async () => {
    const { db, caller, input } = await craftingTask();
    const getTask = () => caller.getProfessionTask({ occupation: "CRAFTING" });
    await db.update(item).set({ requiresRecipe: true }).where(eq(item.id, "craft"));
    await db.insert(userCraftingRecipe).values({ userId: "other", itemId: "craft" });
    expect((await getTask()).task).toBeUndefined();
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    await db.insert(userCraftingRecipe).values({ userId: owner, itemId: "craft" });
    expect((await getTask()).task?.itemId).toBe("craft");
  });

  it("rejects stale task terms and pays a concurrent turn-in only once, independently of supplies", async () => {
    const { db, caller, task, input } = await craftingTask();
    expect((await caller.getProfessionTask({ occupation: "CRAFTING" })).task).toEqual(
      task,
    );
    for (const patch of [
      { quantity: task.quantity + 1 },
      { experience: task.experience + 1 },
      { auctionMaxPrice: 99 },
      { itemId: "herb" },
      { taskDay: "2000-01-01" },
    ]) {
      expect((await caller.submitSupplyRequest({ ...input, ...patch })).success).toBe(
        false,
      );
    }
    const results = await Promise.all([
      caller.submitSupplyRequest(input),
      caller.submitSupplyRequest(input),
    ]);
    expect(results.filter((row) => row.success)).toHaveLength(1);
    const paid = results.find((row) => row.success)!;
    expect(paid.userDelta).toEqual({ money: task.ryo, seichiSilver: 2 });
    expect(paid.userPatch?.craftingExperience).toBe(task.experience);
    expect(paid.inventoryChanges?.[0]?.quantity).toBe(200 - task.quantity);
    expect(await requireUser(owner)).toMatchObject({
      money: 1000 + task.ryo,
      seichiSilver: 2,
      craftingExperience: task.experience,
    });
    expect((await caller.getSupplyRequest()).remaining).toBe(3);
    await db
      .update(userData)
      .set({ occupationSignupAt: new Date(0) })
      .where(eq(userData.userId, owner));
    await caller.selectOccupation({ occupation: "GATHERING" });
    expect(
      (await caller.getProfessionTask({ occupation: "GATHERING" })).blocked,
    ).toContain("completed");
    await db
      .update(userData)
      .set({ professionTaskAt: new Date(0), occupationSignupAt: new Date(0) })
      .where(eq(userData.userId, owner));
    await caller.selectOccupation({ occupation: "CRAFTING" });
    expect((await caller.getProfessionTask({ occupation: "CRAFTING" })).task).toEqual(
      task,
    );
  });

  it("combines only eligible stacks and leaves the exact remainder", async () => {
    const { db, caller, task, input } = await gatheringTask();
    await db
      .update(userItem)
      .set({ quantity: task.quantity - 2 })
      .where(eq(userItem.id, "stock"));
    await insertUserItems([
      { id: "extra", userId: owner, itemId: "herb", quantity: 3, storedAtHome: true },
    ]);
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    expect((await requireUser(owner)).professionTaskAt).toBeNull();
    await db
      .update(userItem)
      .set({ storedAtHome: false })
      .where(eq(userItem.id, "extra"));
    const result = await caller.submitSupplyRequest(input);
    expect(result.success).toBe(true);
    expect(result.inventoryChanges?.map((row) => row.quantity)).toEqual([0, 1]);
    expect((await requireUser(owner)).seichiSilver).toBe(2);
  });

  it("rolls back a partial delivery when one stack is stored before the guarded update", async () => {
    const { db, task, input } = await gatheringTask();
    await db
      .update(userItem)
      .set({ quantity: task.quantity - 2 })
      .where(eq(userItem.id, "stock"));
    await insertUserItems([
      { id: "extra", userId: owner, itemId: "herb", quantity: 3 },
    ]);
    const client = beforeTransaction(db, async () => {
      await db
        .update(userItem)
        .set({ storedAtHome: true })
        .where(eq(userItem.id, "extra"));
    });
    const caller = callerForDatabase(occupationRouter, owner, client);
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    expect(await requireUser(owner)).toMatchObject({
      money: 1000,
      gatheringExperience: 10,
      seichiSilver: 0,
      professionTaskAt: null,
    });
    expect(
      (await db.query.userItem.findFirst({ where: eq(userItem.id, "stock") }))
        ?.quantity,
    ).toBe(task.quantity - 2);
  });

  const gatheringTask = async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(occupationRouter, owner);
    const getTask = () => caller.getProfessionTask({ occupation: "GATHERING" });
    await db.update(item).set({ hidden: false }).where(eq(item.id, "herb"));
    await insertQuests([
      {
        id: "herbs",
        questType: "gathering",
        gatheringRank: "C RANK",
        content: {
          reward: QuestReward.parse({
            reward_gathering_experience: 400,
            reward_items: [{ ids: ["herb"], quantity: 4, number: 100 }],
          }),
        },
      },
    ]);
    expect((await getTask()).task).toBeUndefined();
    await db.update(quest).set({ gatheringRank: "D RANK" });
    const { task, owned } = await getTask();
    if (!task) throw new Error("Missing gathering task");
    return {
      db,
      caller,
      getTask,
      task,
      owned,
      input: {
        taskDay: task.day,
        itemId: task.itemId,
        occupation: task.occupation,
        quantity: task.quantity,
        experience: task.experience,
        auctionMaxPrice: task.auctionMaxPrice,
      },
    };
  };
  it("uses accessible gathering quests and preserves the target after a promotion", async () => {
    const { db, getTask, task, owned } = await gatheringTask();
    expect(task.itemId).toBe("herb");
    expect(task.quantity).toBeGreaterThanOrEqual(50);
    expect(task.quantity).toBeLessThanOrEqual(100);
    expect(task.experience).toBe(task.quantity * 60);
    expect(owned).toBe(250);
    expect((await requireUser(owner)).professionTaskTargets?.GATHERING?.itemId).toBe(
      "herb",
    );
    await db
      .update(userData)
      .set({ gatheringExperience: 400000 })
      .where(eq(userData.userId, owner));
    expect((await getTask()).task).toEqual({ ...task, rank: "C RANK" });
  });

  it("uses enabled hunting contracts within rank and their expected material yield", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(occupationRouter, owner);
    await caller.selectOccupation({ occupation: "HUNTER" });
    await db
      .update(item)
      .set({ canBeHunted: true, hidden: false })
      .where(eq(item.id, "herb"));
    const contract = {
      id: "target",
      name: "Wolf",
      aiId: "ai",
      difficulty: "easy",
      enabled: true,
      sectors: [1],
      preparationSeconds: 1,
      hunts: 3,
      cooldownSeconds: 60,
      experience: 200,
      rewards: [
        { itemId: "herb", quantity: 2, chance: 100 },
        { itemId: "herb", quantity: 4, chance: 50 },
      ],
    };
    await db.insert(huntingHabitat).values({
      id: "forest",
      updatedAt: new Date(),
      content: {
        name: "Forest",
        description: "",
        sectors: [1],
        enabled: true,
        contracts: [
          { ...contract, rank: "D RANK" },
          { ...contract, id: "high", rank: "A RANK", experience: 10 },
          { ...contract, id: "off", rank: "D RANK", enabled: false, experience: 5 },
        ],
      },
    });
    const { task } = await caller.getProfessionTask({ occupation: "HUNTER" });
    expect(task?.quantity).toBeGreaterThanOrEqual(50);
    expect(task?.quantity).toBeLessThanOrEqual(100);
    expect(task?.experience).toBe(task!.quantity * 30);
    expect(task?.ryo).toBe(Math.round(task!.quantity * 11 * 0.6));
    expect(task?.silver).toBe(2);
  });

  it("lists only matching priced stock and pays bundles with a partial remainder", async () => {
    const { caller, input } = await reviewed();
    expect((await caller.getSupplyRequest()).stacks.map((row) => row.id)).toEqual([
      "stock",
    ]);
    const result = await caller.submitSupplyRequest(input);
    expect(result.success).toBe(true);
    expect(result.userDelta).toEqual({ money: 1320 });
    expect(result.userPatch?.gatheringExperience).toBe(4010);
    expect(result.userPatch?.craftingExperience).toBe(0);
    expect(result.userPatch?.huntingExperience).toBe(0);
    expect(result.userPatch?.supplyRequestAt).toBeInstanceOf(Date);
    expect(result.inventoryChanges?.[0]?.quantity).toBe(50);
    expect((await readStack())?.quantity).toBe(50);
    const user = await requireUser(owner);
    expect(user.money).toBe(2320);
    expect(user.gatheringExperience).toBe(4010);
    expect(user.huntingExperience).toBe(0);
    expect(user.craftingExperience).toBe(0);
    expect(user.supplyRequestAt).not.toBeNull();
  });

  it("loads only the selected carried stack for its owner", async () => {
    const db = await getTestDatabase();
    const stacks = await listSupplyRequestStacks(db, owner);
    expect(stacks).toHaveLength(3);
    expect(await listSupplyRequestStacks(db, owner, "stock")).toEqual(
      stacks.filter((stack) => stack.id === "stock"),
    );
    expect(await listSupplyRequestStacks(db, "other", "stock")).toEqual([]);
    expect(await listSupplyRequestStacks(db, owner, "missing")).toEqual([]);
  });

  it.each([
    { userId: "other" },
    { quantity: 0 },
    { storedAtHome: true },
    { equipped: "HAND_1" as const },
    { isInAuction: true },
    { craftingFinishedAt: new Date("2099-01-01") },
    { activeVariantId: "variant" },
    { fortification: { power: { type: "damage" as const, level: 3, failures: 2 } } },
    { level: 2 },
    { experience: 1 },
    { durability: 1 },
  ])("rejects a selected stack that became unavailable: %j", async (patch) => {
    const { caller, input } = await reviewed();
    const db = await getTestDatabase();
    await db.update(userItem).set(patch).where(eq(userItem.id, "stock"));
    expect((await caller.getSupplyRequest()).stacks).toEqual([]);
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    expect((await requireUser(owner)).money).toBe(1000);
    expect((await requireUser(owner)).supplyRequestAt).toBeNull();
  });

  it("excludes imbued stacks from both review and selected submission", async () => {
    const { caller, input } = await reviewed();
    const db = await getTestDatabase();
    await db.insert(userItemImbuement).values({
      id: "imbued",
      userItemId: "stock",
      imbuementItemId: "craft",
      craftingFinishedAt: new Date(0),
    });
    expect((await caller.getSupplyRequest()).stacks).toEqual([]);
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    expect((await readStack())?.quantity).toBe(250);
    expect((await requireUser(owner)).money).toBe(1000);
    expect((await requireUser(owner)).supplyRequestAt).toBeNull();
  });

  it("rejects partial bundles, multiple stacks and excess stock", async () => {
    const { caller, input } = await reviewed();
    for (const quantity of [0, 99, 101, 250])
      await expect(
        caller.submitSupplyRequest({ ...input, quantity }),
      ).rejects.toThrow();
    expect(
      (await caller.submitSupplyRequest({ ...input, quantity: 300 })).success,
    ).toBe(false);
    expect((await readStack())?.quantity).toBe(250);
    expect((await requireUser(owner)).money).toBe(1000);
  });

  it("rejects stale reviews and item prices without consuming the daily claim", async () => {
    const { caller, input } = await reviewed();
    expect(
      (await caller.submitSupplyRequest({ ...input, expectedQuantity: 251 })).success,
    ).toBe(false);
    expect(
      (await caller.submitSupplyRequest({ ...input, auctionMaxPrice: 99 })).success,
    ).toBe(false);
    expect(
      (await caller.submitSupplyRequest({ ...input, expectedUpdatedAt: new Date(0) }))
        .success,
    ).toBe(false);
    expect((await requireUser(owner)).supplyRequestAt).toBeNull();
  });

  it("pays a concurrent duplicate only once", async () => {
    const { caller, input } = await reviewed();
    const results = await Promise.all([
      caller.submitSupplyRequest(input),
      caller.submitSupplyRequest(input),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect((await readStack())?.quantity).toBe(50);
    expect((await requireUser(owner)).money).toBe(2320);
  });

  it("shares three daily submissions across job changes away from Wake Island", async () => {
    const { caller, input } = await reviewed();
    expect((await caller.submitSupplyRequest(input)).success).toBe(true);
    const db = await getTestDatabase();
    await db.update(userData).set({ sector: 1 }).where(eq(userData.userId, owner));
    await db
      .update(userItem)
      .set({ quantity: 400 })
      .where(eq(userItem.id, "craft-stock"));
    for (const occupation of ["HUNTER", "GATHERING", "CRAFTING"] as const) {
      await db
        .update(userData)
        .set({ occupationSignupAt: new Date(0) })
        .where(eq(userData.userId, owner));
      expect((await caller.selectOccupation({ occupation })).success).toBe(true);
    }
    for (const remaining of [2, 1, 0]) {
      const view = await caller.getSupplyRequest();
      expect(view.remaining).toBe(remaining);
      const stack = view.stacks[0]!;
      const result = await caller.submitSupplyRequest({
        userItemId: stack.id,
        quantity: 100,
        expectedQuantity: stack.quantity,
        expectedUpdatedAt: stack.updatedAt,
        occupation: "CRAFTING",
        auctionMaxPrice: stack.auctionMaxPrice,
      });
      expect(result.success).toBe(remaining > 0);
    }
    expect((await requireUser(owner)).supplyRequestCount).toBe(3);
  });

  it.each(["CRAFTING", "HUNTER"] as const)(
    "rewards only the matched %s profession",
    async (occupation) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ occupation }).where(eq(userData.userId, owner));
      await db
        .update(item)
        .set({
          canBeCrafted: occupation === "CRAFTING",
          canBeHunted: occupation === "HUNTER",
        })
        .where(eq(item.id, "herb"));
      const { caller, input } = await reviewed();
      expect((await caller.submitSupplyRequest({ ...input, occupation })).success).toBe(
        true,
      );
      const user = await requireUser(owner);
      expect(user.craftingExperience).toBe(occupation === "CRAFTING" ? 4000 : 0);
      expect(user.huntingExperience).toBe(occupation === "HUNTER" ? 4000 : 0);
      expect(user.gatheringExperience).toBe(10);
    },
  );

  it("accepts yesterday's claim after the UTC reset", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({
        supplyRequestAt: new Date(periodStart("daily", new Date()).getTime() - 1),
      })
      .where(eq(userData.userId, owner));
    const { caller, input } = await reviewed();
    expect((await caller.getSupplyRequest()).blocked).toBeNull();
    expect((await caller.submitSupplyRequest(input)).success).toBe(true);
  });

  it("advances profession XP objectives without counting a supply exchange as production", async () => {
    const db = await getTestDatabase();
    await insertQuests([
      {
        id: "supply-xp",
        questType: "mission",
        content: {
          objectives: [
            AllObjectives.parse({
              id: "xp",
              task: "gathering_experience_gained",
              value: 8000,
            }),
            AllObjectives.parse({
              id: "gathered",
              task: "herbs_gathered",
              value: 1000,
            }),
          ],
        },
      },
    ]);
    await insertQuestHistory([
      { userId: owner, questId: "supply-xp", questType: "mission" },
    ]);
    await db
      .update(userData)
      .set({
        questData: [
          QuestTracker.parse({
            id: "supply-xp",
            goals: [
              { id: "xp", value: 0, done: false },
              { id: "gathered", value: 0, done: false },
            ],
          }),
        ],
      })
      .where(eq(userData.userId, owner));
    const { caller, input } = await reviewed();
    expect((await caller.submitSupplyRequest(input)).success).toBe(true);
    const goals = (await requireUser(owner)).questData?.find(
      (entry) => entry.id === "supply-xp",
    )?.goals;
    expect(goals?.find((goal) => goal.id === "xp")?.value).toBe(4000);
    expect(goals?.find((goal) => goal.id === "gathered")?.value).toBe(0);
  });

  const seedSupplyFollowup = async () => {
    await insertQuests([
      {
        id: "supply-chain",
        questType: "mission",
        consecutiveObjectives: true,
        content: {
          objectives: [
            AllObjectives.parse({
              id: "xp",
              task: "gathering_experience_gained",
              value: 2000,
              nextObjectiveId: "start-next",
            }),
            AllObjectives.parse({
              id: "start-next",
              task: "new_quest",
              newQuestIds: ["followup"],
            }),
          ],
        },
      },
      {
        id: "followup",
        questType: "story",
        content: {
          objectives: [
            AllObjectives.parse({ id: "later", task: "herbs_gathered", value: 5 }),
          ],
        },
      },
      {
        id: "unloaded-achievement",
        questType: "achievement",
        content: {
          objectives: [
            AllObjectives.parse({
              id: "saved-counter",
              task: "ranked_wins",
              value: 100,
            }),
          ],
        },
      },
    ]);
    await insertQuestHistory([
      { userId: owner, questId: "supply-chain", questType: "mission" },
    ]);
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({
        questData: [
          QuestTracker.parse({
            id: "supply-chain",
            goals: [
              { id: "xp", value: 0, done: false },
              { id: "start-next", done: false },
            ],
          }),
          QuestTracker.parse({
            id: "unloaded-achievement",
            goals: [{ id: "saved-counter", value: 3, done: false }],
          }),
        ],
      })
      .where(eq(userData.userId, owner));
  };

  it("starts a follow-up quest once for concurrent submissions and preserves sparse counters", async () => {
    await seedSupplyFollowup();
    const { input } = await reviewed();
    const db = await getTestDatabase();
    const arrive = barrier(2);
    const observed = beforeStatements(db, userItem, [arrive, arrive], {
      operations: ["execute"],
    });
    const caller = callerForDatabase(
      occupationRouter,
      owner,
      withoutTransactions(observed),
    );
    const results = await Promise.all([
      caller.submitSupplyRequest(input),
      caller.submitSupplyRequest(input),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => result.success)?.message).toContain(
      "Started new quest:",
    );
    const after = await requireUser(owner);
    expect(after.questData?.find((row) => row.id === "supply-chain")?.goals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "xp", value: 4000, done: true }),
        expect.objectContaining({ id: "start-next", done: true }),
      ]),
    );
    expect(
      after.questData?.find((row) => row.id === "unloaded-achievement")?.goals[0]
        ?.value,
    ).toBe(3);
    const historyBefore = await db.query.questHistory.findMany({
      where: eq(questHistory.questId, "followup"),
    });
    expect(historyBefore).toHaveLength(1);
    expect(await caller.submitSupplyRequest(input)).toMatchObject({ success: false });
    const profile = await callerFor(profileRouter, owner);
    await profile.getUser();
    await profile.getUser();
    expect(
      await db.query.questHistory.findMany({
        where: eq(questHistory.questId, "followup"),
      }),
    ).toEqual(historyBefore);
    expect((await requireUser(owner)).gatheringExperience).toBe(
      after.gatheringExperience,
    );
    expect((await requireUser(owner)).money).toBe(2320);
    expect((await readStack())?.quantity).toBe(50);
  });

  it("does not execute follow-up effects for stale reviews", async () => {
    await seedSupplyFollowup();
    const { caller, input } = await reviewed();
    const before = await requireUser(owner);
    expect(
      await caller.submitSupplyRequest({ ...input, expectedQuantity: 251 }),
    ).toMatchObject({ success: false });
    const db = await getTestDatabase();
    expect(
      await db.query.questHistory.findMany({
        where: eq(questHistory.questId, "followup"),
      }),
    ).toHaveLength(0);
    expect((await requireUser(owner)).questData).toEqual(before.questData);
    expect((await requireUser(owner)).supplyRequestAt).toBeNull();
  });

  it.each(["ban", "snapshot"] as const)(
    "does not execute quest effects when the atomic supply claim loses a %s race",
    async (race) => {
      await seedSupplyFollowup();
      const { input } = await reviewed();
      const db = await getTestDatabase();
      const before = await requireUser(owner);
      let injected = false;
      const observed = beforeStatements(
        db,
        userItem,
        [
          async () => {
            injected = true;
            await db
              .update(userData)
              .set(
                race === "ban"
                  ? { isBanned: true }
                  : { updatedAt: new Date(before.updatedAt.getTime() + 1000) },
              )
              .where(eq(userData.userId, owner));
          },
        ],
        { operations: ["execute"] },
      );
      const caller = callerForDatabase(
        occupationRouter,
        owner,
        withoutTransactions(observed),
      );
      expect(await caller.submitSupplyRequest(input)).toMatchObject({ success: false });
      expect(injected).toBe(true);
      expect(
        await db.query.questHistory.findMany({
          where: eq(questHistory.questId, "followup"),
        }),
      ).toHaveLength(0);
      const after = await requireUser(owner);
      expect(after.questData).toEqual(before.questData);
      expect(after.money).toBe(1000);
      expect(after.gatheringExperience).toBe(10);
      expect(after.supplyRequestAt).toBeNull();
      expect((await readStack())?.quantity).toBe(250);
    },
  );

  it("persists quest resets in the atomic supply claim", async () => {
    await seedSupplyFollowup();
    const db = await getTestDatabase();
    const current = (await db.query.quest.findFirst({
      where: eq(quest.id, "supply-chain"),
    }))!;
    await db
      .update(quest)
      .set({
        content: {
          ...current.content,
          objectives: [
            current.content.objectives[0]!,
            AllObjectives.parse({
              id: "start-next",
              task: "reset_quest",
              resetObjectiveId: "xp",
            }),
          ],
        },
      })
      .where(eq(quest.id, "supply-chain"));
    const { caller, input } = await reviewed();
    expect(await caller.submitSupplyRequest(input)).toMatchObject({ success: true });
    expect(
      (await requireUser(owner)).questData
        ?.find((row) => row.id === "supply-chain")
        ?.goals.some((row) => row.id === "xp"),
    ).toBe(false);
    expect(
      await db.query.questHistory.findMany({
        where: eq(questHistory.questId, "followup"),
      }),
    ).toHaveLength(0);
    expect((await requireUser(owner)).money).toBe(2320);
  });

  it.each(["ASLEEP", "HOSPITALIZED"] as const)(
    "reports the committed quest battle after recovering the %s supplier",
    async (status) => {
      vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
      stubRateLimitTransport({
        unexpectedRequestMessage: "Unexpected HTTP request in supply battle tests",
      });
      vi.spyOn(Math, "random").mockReturnValue(0.9999);
      const db = await getTestDatabase();
      await insertUsers([{ userId: "supply-foe", isAi: true }]);
      await insertDefaultAiProfile({ userId: "supply-foe" });
      await insertQuests([
        {
          id: "supply-battle",
          questType: "mission",
          consecutiveObjectives: true,
          content: {
            objectives: [
              AllObjectives.parse({
                id: "xp",
                task: "gathering_experience_gained",
                value: 2000,
                nextObjectiveId: "fight",
              }),
              AllObjectives.parse({
                id: "fight",
                task: "start_battle",
                opponentAIs: [{ ids: ["supply-foe"], number: 1 }],
              }),
            ],
          },
        },
      ]);
      await insertQuestHistory([
        { userId: owner, questId: "supply-battle", questType: "mission" },
      ]);
      await db
        .update(userData)
        .set({
          status,
          autoWakeUp: true,
          curHealth: 1000,
          maxHealth: 1000,
          questData: [
            QuestTracker.parse({
              id: "supply-battle",
              goals: [{ id: "xp", value: 0, done: false }],
            }),
          ],
        })
        .where(eq(userData.userId, owner));
      const profile = await callerFor(profileRouter, owner);
      const initial = await profile.getUser();
      expect(initial.userData?.status).toBe(status);
      const client = new QueryClient();
      const key = ["supply-battle-profile"];
      client.setQueryData(key, initial);
      try {
        const revision = prepareUserUpdate(client, key);
        const { caller, input } = await reviewed();
        const response = await caller.submitSupplyRequest(input);
        expect(response).toMatchObject({
          success: true,
          actionNotice: status === "ASLEEP" ? AUTO_WAKE_MESSAGE : AUTO_CHECKOUT_MESSAGE,
        });
        const saved = await requireUser(owner);
        expect(saved.status).toBe("BATTLE");
        expect(saved.battleId).toEqual(expect.any(String));
        const activity = { status: "BATTLE", battleId: saved.battleId };
        expect(response.userRecovery?.activity).toMatchObject(activity);
        expect(response.userPatch).toBeUndefined();
        expect(response.userDelta).toBeUndefined();
        await updateUserCache(client, key, response, { revision });
        expect(client.getQueryData<typeof initial>(key)?.userData).toMatchObject(
          activity,
        );
        expect(saved.money).toBe(2320);
        expect(saved.gatheringExperience).toBe(4010);
        expect((await readStack())?.quantity).toBe(50);
      } finally {
        client.clear();
      }
    },
  );

  it("commits automatic wake only together with an accepted supply payment", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ status: "ASLEEP", autoWakeUp: true })
      .where(eq(userData.userId, owner));
    const { caller, input } = await reviewed();
    expect(
      (await caller.submitSupplyRequest({ ...input, auctionMaxPrice: 999 })).success,
    ).toBe(false);
    expect((await requireUser(owner)).status).toBe("ASLEEP");
    const result = await caller.submitSupplyRequest(input);
    expect(result.success).toBe(true);
    expect(result.actionNotice).toBe(AUTO_WAKE_MESSAGE);
    const user = await requireUser(owner);
    expect(user.status).toBe("AWAKE");
    expect(user.money).toBe(2320);
    expect((await readStack())?.quantity).toBe(50);
  });

  it("leaves a sleeping character untouched when automatic wake is disabled", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ status: "ASLEEP", autoWakeUp: false })
      .where(eq(userData.userId, owner));
    const { caller, input } = await reviewed();
    expect((await caller.submitSupplyRequest(input)).success).toBe(false);
    const user = await requireUser(owner);
    expect(user.status).toBe("ASLEEP");
    expect(user.money).toBe(1000);
    expect(user.supplyRequestAt).toBeNull();
  });

  it("guards inventory, price, character location and profession again in the atomic write", async () => {
    const db = await getTestDatabase();
    const user = await requireUser(owner);
    const stack = (await readStack())!;
    const request = {
      supplyUsed: 0,
      auctionMaxPrice: 11,
      ryo: 1320,
      experience: 4000,
      claimedAt: new Date(),
      updatedAt: new Date(Date.now() + 100),
      questData: [],
    };
    const claim = () =>
      submitSupplyRequestAtomically(
        db,
        { ...user, occupation: "GATHERING" },
        [{ stack, take: 200 }],
        request,
      );
    for (const patch of [
      { isInAuction: true },
      { equipped: "HAND_1" as const },
      { storedAtHome: true },
      { quantity: 249 },
      { activeVariantId: "variant" },
      { fortification: { power: { type: "damage" as const, level: 3, failures: 2 } } },
    ]) {
      await db.update(userItem).set(patch).where(eq(userItem.id, stack.id));
      expect((await claim()).rowsAffected).toBe(0);
      await db.update(userItem).set(stack).where(eq(userItem.id, stack.id));
    }
    await db.insert(userItemImbuement).values({
      id: "imbued",
      userItemId: stack.id,
      imbuementItemId: "craft",
      craftingFinishedAt: new Date(0),
    });
    expect((await claim()).rowsAffected).toBe(0);
    await db.delete(userItemImbuement);
    await db.update(item).set({ auctionMaxPrice: 99 }).where(eq(item.id, stack.itemId));
    expect((await claim()).rowsAffected).toBe(0);
    await db.update(item).set({ auctionMaxPrice: 11 }).where(eq(item.id, stack.itemId));
    for (const patch of [
      { occupation: "HUNTER" as const },
      { status: "ASLEEP" as const },
      { isBanned: true },
      { supplyRequestAt: new Date(), supplyRequestCount: 3 },
    ]) {
      await db.update(userData).set(patch).where(eq(userData.userId, owner));
      expect((await claim()).rowsAffected).toBe(0);
      await db.update(userData).set(user).where(eq(userData.userId, owner));
    }
    expect((await requireUser(owner)).money).toBe(1000);
    expect((await readStack())?.quantity).toBe(250);
    expect((await claim()).rowsAffected).toBe(2);
  });
});
