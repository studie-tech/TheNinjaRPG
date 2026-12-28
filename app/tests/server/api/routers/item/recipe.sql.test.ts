import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { MAX_EXTRA_JUTSU_SLOTS, PET_MAX_COLLECTION_SLOTS } from "@/drizzle/constants";
import {
  actionLog,
  craftingRequirement,
  item,
  itemHistory,
  petSpecies,
  storeUserIdAlias,
  userCraftingRecipe,
  userData,
  userItem,
  userPet,
  userVote,
} from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import { occupationRouter } from "@/server/api/routers/occupation";
import { deleteUser } from "@/server/utils/accountDeletion/deleteUserData";
import {
  IncreaseJutsuSlots,
  IncreasePetSlots,
  NonCombatConsumeRewardTag,
  UnlockRecipeTag,
} from "@/validators/combat";
import {
  insertItems,
  insertPetSpecies,
  insertUserItems,
  insertUsers,
  insertUserVotes,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  beforeStatements,
  beforeTransaction,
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

describeWithDatabase("crafting recipe ownership", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(
      actionLog,
      itemHistory,
      storeUserIdAlias,
      userPet,
      petSpecies,
      userCraftingRecipe,
      craftingRequirement,
      userItem,
      item,
      userVote,
      userData,
    );
    const db = await getTestDatabase();
    await insertUsers([
      {
        userId: "hero",
        occupation: "CRAFTING",
        rank: "CHUNIN",
        status: "AWAKE",
        level: 50,
        regeneration: 0,
      },
    ]);
    await insertUserVotes([{ userId: "hero" }]);
    const ids = ["sword", "bow", "free"];
    await insertItems([
      ...ids.map((id) => ({
        id,
        name: id,
        hidden: false,
        canBeCrafted: true,
        requiresRecipe: id !== "free",
      })),
      {
        id: "scroll",
        name: "Recipes",
        itemType: "CONSUMABLE",
        destroyOnUse: true,
        preventBattleUsage: true,
        target: "SELF",
        method: "SINGLE",
        effects: [UnlockRecipeTag.parse({ itemIds: [...ids, "bow"] })],
      },
    ]);
    await db
      .insert(craftingRequirement)
      .values(ids.map((id) => ({ id, craftItemId: id, requirementItemId: "scroll" })));
    await insertUserItems([
      { id: "stack", userId: "hero", itemId: "scroll", quantity: 5 },
    ]);
  });
  afterEach(() => vi.restoreAllMocks());
  const consume = async (requestId: string) =>
    callerForDatabase(itemRouter, "hero", await getTestDatabase()).consume({
      userItemId: "stack",
      requestId,
    });
  it("shows free recipes immediately and only consumes a scroll for new unlocks", async () => {
    const db = await getTestDatabase();
    const jobs = callerForDatabase(occupationRouter, "hero", db);
    expect((await jobs.getRecipeBook()).map((row) => row.id)).toEqual(["free"]);
    const catalog = await jobs.getCraftableItems();
    expect(catalog).toHaveLength(3);
    expect(catalog[0]?.craftingRequirements[0]?.requirementItem).toEqual({
      name: "Recipes",
      image: "/item.png",
      rarity: "COMMON",
    });
    expect(await jobs.craftItem({ itemId: "bow", quantity: 1 })).toMatchObject({
      success: false,
      message: "Learn this recipe before crafting the item",
    });
    await db.insert(userCraftingRecipe).values({ userId: "hero", itemId: "sword" });
    const result = await consume("learn-recipes");
    const feedback = {
      success: true,
      message: "Learned recipes: bow",
      recipesChanged: true,
    };
    expect(result).toMatchObject({
      ...feedback,
      userDelta: {},
      inventoryChanges: [
        { id: "stack", itemId: "scroll", beforeQuantity: 5, quantity: 4 },
      ],
      bloodlineRollsChanged: false,
      raidBuffsChanged: false,
    });
    expect(result.userPatch).toBeDefined();
    const receipt = await db.query.actionLog.findFirst({
      where: eq(actionLog.relatedMsg, "RecipeConsumption"),
    });
    if (!Array.isArray(receipt?.changes)) throw new Error("Missing recipe receipt");
    const saved = JSON.parse(receipt.changes[0]).response;
    const replay = await consume("learn-recipes");
    expect(replay).toMatchObject(feedback);
    expect(saved).toEqual(replay);
    for (const key of [
      "userPatch",
      "userDelta",
      "inventoryChanges",
      "userRecovery",
      "achievementProgress",
    ]) {
      expect(replay).not.toHaveProperty(key);
    }
    expect((await consume("duplicate-recipes")).success).toBe(false);
    expect(await jobs.getRecipeBook()).toHaveLength(3);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });
  it("keeps a scroll whose stored effect lacks recipe IDs", async () => {
    const db = await getTestDatabase();
    await db
      .update(item)
      .set({ effects: sql`JSON_REMOVE(${item.effects}, '$[0].itemIds')` })
      .where(eq(item.id, "scroll"));
    expect((await consume("missing-recipes")).success).toBe(false);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
  });
  it("keeps evolutions and crafts without materials out of the player's book", async () => {
    const db = await getTestDatabase();
    const jobs = callerForDatabase(occupationRouter, "hero", db);
    await db.update(item).set({ parentItemId: "bow" }).where(eq(item.id, "sword"));
    await db
      .delete(craftingRequirement)
      .where(eq(craftingRequirement.craftItemId, "bow"));
    await db.insert(userCraftingRecipe).values([
      { userId: "hero", itemId: "sword" },
      { userId: "hero", itemId: "bow" },
    ]);
    expect((await jobs.getRecipeBook()).map((row) => row.id)).toEqual(["free"]);
    expect(await jobs.getCraftableItems()).toHaveLength(3);
  });
  // The parallel receipt read sees the pre-commit state, other reads see the grants.
  const replayAfterMissedReceipt = async (requestId: string) => {
    const db = await getTestDatabase();
    let firstRead = true;
    const overlapping = overrideQuery(db, "actionLog", {
      findFirst: (read, ...args) => {
        if (!firstRead) return read(...args);
        firstRead = false;
        return undefined;
      },
    });
    return callerForDatabase(itemRouter, "hero", overlapping).consume({
      userItemId: "stack",
      requestId,
    });
  };
  it.each([
    {
      grant: IncreaseJutsuSlots.parse({}),
      slots: { extraJutsuSlots: MAX_EXTRA_JUTSU_SLOTS - 1 },
    },
    {
      grant: IncreasePetSlots.parse({}),
      slots: { petSlots: PET_MAX_COLLECTION_SLOTS - 1 },
    },
  ])(
    "replays a recipe receipt when $grant.type fills the last slot",
    async ({ grant, slots }) => {
      const db = await getTestDatabase();
      await db.update(userData).set(slots).where(eq(userData.userId, "hero"));
      await db
        .update(item)
        .set({
          effects: [UnlockRecipeTag.parse({ itemIds: ["bow"] }), grant],
        })
        .where(eq(item.id, "scroll"));
      const requestId = "last-slot-recipe";
      expect((await consume(requestId)).success).toBe(true);
      expect(await replayAfterMissedReceipt(requestId)).toEqual(
        await consume(requestId),
      );
      expect((await consume("another-slot")).message).toContain("maximum");
      expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
    },
  );
  it("replays a receipt missed by the first read when the last scroll is gone", async () => {
    const db = await getTestDatabase();
    await db.update(userItem).set({ quantity: 1 }).where(eq(userItem.id, "stack"));
    const requestId = "last-scroll";
    expect((await consume(requestId)).success).toBe(true);
    expect(await db.query.userItem.findFirst()).toBeUndefined();
    const result = await replayAfterMissedReceipt(requestId);
    expect(result).toEqual(await consume(requestId));
    expect((await consume("missing-stack")).message).toBe("User item not found");
  });
  it("replays a missed receipt when a recipe is hidden after the grant", async () => {
    const db = await getTestDatabase();
    const requestId = "hidden-recipe";
    expect((await consume(requestId)).success).toBe(true);
    await db.update(item).set({ hidden: true }).where(eq(item.id, "bow"));
    expect(await replayAfterMissedReceipt(requestId)).toEqual(await consume(requestId));
    expect(await consume("new-request")).toMatchObject({
      success: false,
      message: "A recipe on this item is unavailable",
    });
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });
  it("replays a matching request that commits before the ownership read", async () => {
    const db = await getTestDatabase();
    const requestId = "overlap-recipes";
    const overlapping = beforeStatements(
      db,
      userCraftingRecipe,
      [() => consume(requestId)],
      { operations: ["select"] },
    );
    const result = await callerForDatabase(itemRouter, "hero", overlapping).consume({
      userItemId: "stack",
      requestId,
    });
    expect(result.success).toBe(true);
    expect(result).toEqual(await consume(requestId));
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });
  it("replays a recipe grant that fills the collection after the ownership read", async () => {
    const db = await getTestDatabase();
    await insertPetSpecies([{ id: "fox" }]);
    await db
      .update(item)
      .set({
        effects: [
          UnlockRecipeTag.parse({ itemIds: ["bow"] }),
          NonCombatConsumeRewardTag.parse({ reward_pets: ["fox"] }),
        ],
      })
      .where(eq(item.id, "scroll"));
    const requestId = "recipe-companion";
    const overlapping = overrideQuery(db, "userPet", {
      findMany: async (read, ...args) => {
        expect((await consume(requestId)).success).toBe(true);
        return read(...args);
      },
    });
    const result = await callerForDatabase(itemRouter, "hero", overlapping).consume({
      userItemId: "stack",
      requestId,
    });
    expect(result).toEqual(await consume(requestId));
    expect(await db.query.userPet.findMany()).toHaveLength(1);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });
  it.each(["scroll", "bow"])(
    "keeps the scroll if %s changes before the claim",
    async (id) => {
      const db = await getTestDatabase();
      const edited = beforeTransaction(db, () =>
        db
          .update(item)
          .set({
            hidden: true,
            updatedAt: sql`DATE_ADD(${item.updatedAt}, INTERVAL 1 SECOND)`,
          })
          .where(eq(item.id, id)),
      );
      const result = await callerForDatabase(itemRouter, "hero", edited).consume({
        userItemId: "stack",
        requestId: "edited-recipe",
      });
      expect(result.success).toBe(false);
      expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
      expect(await db.query.userCraftingRecipe.findMany()).toHaveLength(0);
      expect(await db.query.actionLog.findMany()).toHaveLength(0);
    },
  );
  it("debits only once for racing unlocks", async () => {
    const db = await getTestDatabase();
    const results = await Promise.all([
      consume("race-recipes-a"),
      consume("race-recipes-b"),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
    expect(await db.query.userCraftingRecipe.findMany()).toHaveLength(2);
  });
  it("removes earlier scroll history and suppresses new entries during deletion", async () => {
    const db = await getTestDatabase();
    await db.update(item).set({ trackHistory: true }).where(eq(item.id, "scroll"));
    expect((await consume("before-deletion")).success).toBe(true);
    const history = await db.query.itemHistory.findMany();
    expect(history).toMatchObject([
      { userId: "hero", itemId: "scroll", kind: "CONSUME" },
    ]);

    // Give the second scroll a new recipe to unlock while deletion waits for inventory.
    await db.update(item).set({ requiresRecipe: true }).where(eq(item.id, "free"));
    const deleting = beforeStatements(db, userItem, [
      async () => {
        expect((await consume("delete-recipe")).success).toBe(true);
        expect(await db.query.itemHistory.findMany()).toEqual(history);
      },
    ]);
    await deleteUser(deleting, "hero");
    expect(await db.query.itemHistory.findMany()).toHaveLength(0);
  });
  it("rolls back the debit and receipt if learning fails", async () => {
    const db = await getTestDatabase();
    const failing = inTransactions(db, (tx) =>
      failStatements(tx, userCraftingRecipe, 1, { operations: ["insert"] }),
    );
    await expect(
      callerForDatabase(itemRouter, "hero", failing).consume({
        userItemId: "stack",
        requestId: "recipe-rollback",
      }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 5 });
    expect(await db.query.userCraftingRecipe.findMany()).toHaveLength(0);
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
  });
});
