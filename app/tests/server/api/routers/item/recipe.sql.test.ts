import { beforeEach, expect, it } from "bun:test";
import {
  actionLog,
  craftingRequirement,
  item,
  userCraftingRecipe,
  userData,
  userItem,
} from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import { occupationRouter } from "@/server/api/routers/occupation";
import { UnlockRecipeTag } from "@/validators/combat";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import { failStatements, inTransactions } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("crafting recipe ownership", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      userCraftingRecipe,
      craftingRequirement,
      userItem,
      item,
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
        effects: [UnlockRecipeTag.parse({ itemIds: ids })],
      },
    ]);
    await db
      .insert(craftingRequirement)
      .values(ids.map((id) => ({ id, craftItemId: id, requirementItemId: "scroll" })));
    await insertUserItems([
      { id: "stack", userId: "hero", itemId: "scroll", quantity: 5 },
    ]);
  });
  const consume = async (requestId: string) =>
    callerForDatabase(itemRouter, "hero", await getTestDatabase()).consume({
      userItemId: "stack",
      requestId,
    });
  it("shows free recipes immediately and only consumes a scroll for new unlocks", async () => {
    const db = await getTestDatabase();
    const jobs = callerForDatabase(occupationRouter, "hero", db);
    expect((await jobs.getRecipeBook()).map((row) => row.id)).toEqual(["free"]);
    expect(await jobs.getCraftableItems()).toHaveLength(3);
    expect(await jobs.craftItem({ itemId: "bow", quantity: 1 })).toMatchObject({
      success: false,
      message: "Learn this recipe before crafting the item",
    });
    await db.insert(userCraftingRecipe).values({ userId: "hero", itemId: "sword" });
    const result = await consume("learn-recipes");
    expect(result).toMatchObject({ success: true, message: "Learned recipes: bow" });
    expect(await consume("learn-recipes")).toEqual(result);
    expect((await consume("duplicate-recipes")).success).toBe(false);
    expect(await jobs.getRecipeBook()).toHaveLength(3);
    expect(await db.query.userItem.findFirst()).toMatchObject({ quantity: 4 });
  });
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
