import { beforeEach, expect, it } from "bun:test";
import { asc, eq } from "drizzle-orm";
import {
  item,
  itemHistory,
  quest,
  questHistory,
  sectorMap,
  userData,
  userItem,
  userVote,
} from "@/drizzle/schema";
import { fetchUpdatedUser, profileRouter } from "@/server/api/routers/profile";
import { questsRouter } from "@/server/api/routers/quests";
import { handleQuestConsequences } from "@/server/utils/questConsequences";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import { CollectItem, DeliverItem } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
  insertUserVotes,
} from "../../setup/factories";
import { beforeStatements, failStatements } from "../../setup/statements";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const playerId = "collecting-player";

describeWithDatabase("collected quest items", () => {
  beforeEach(async () => {
    // A map another suite published for sector 0 would move the objectives' positions.
    await resetTables(
      userItem,
      item,
      itemHistory,
      questHistory,
      quest,
      sectorMap,
      userVote,
      userData,
    );
    invalidatePublishedMapCache();
    await insertUsers([
      {
        userId: playerId,
        username: "collector",
        rank: "JONIN",
        level: 50,
        isOutlaw: true,
        status: "AWAKE",
        sector: 0,
        longitude: 10,
        latitude: 7,
      },
    ]);
    await insertUserVotes([{ userId: playerId }]);
    await insertItems([
      { id: "herb", name: "Herb", canStack: true, stackSize: 100, trackHistory: true },
    ]);
    await insertUserItems([
      { id: "herb-stack", userId: playerId, itemId: "herb", quantity: 10 },
    ]);
    await insertQuests([
      {
        id: "herb-collection",
        name: "Herb collection",
        questType: "achievement",
        requiredLevel: 1,
        content: {
          objectives: [
            CollectItem.parse({
              id: "collect",
              task: "collect_item",
              sector: 0,
              longitude: 10,
              latitude: 7,
              collectItemIds: ["herb"],
            }),
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
  });

  it("adds a collected item to the stack already carried", async () => {
    await (await callerFor(profileRouter, playerId)).getUser();
    const rows = await (await getTestDatabase())
      .select({ id: userItem.id, quantity: userItem.quantity })
      .from(userItem)
      .where(eq(userItem.userId, playerId))
      .orderBy(asc(userItem.id));
    expect(rows).toEqual([{ id: "herb-stack", quantity: 11 }]);
    expect(await (await getTestDatabase()).select().from(itemHistory)).toMatchObject([
      { itemId: "herb", questId: "herb-collection", kind: "REWARD", quantity: 1 },
    ]);
  });

  it("keeps each quest's share of a collection that fills one stack", async () => {
    const db = await getTestDatabase();
    await db.delete(quest);
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    const result = await handleQuestConsequences(
      db,
      user!,
      [
        { type: "add_item", questId: "garden", ids: ["herb"] },
        { type: "add_item", questId: "forest", ids: ["herb"] },
        { type: "add_item", questId: "garden", ids: ["herb"] },
      ],
      [],
    );
    expect(result.claimed).toBe(true);
    expect(await db.select().from(userItem)).toMatchObject([
      { id: "herb-stack", quantity: 13 },
    ]);
    expect(
      await db.select().from(itemHistory).orderBy(asc(itemHistory.questId)),
    ).toMatchObject([
      { itemId: "herb", questId: "forest", kind: "REWARD", quantity: 1 },
      { itemId: "herb", questId: "garden", kind: "REWARD", quantity: 2 },
    ]);
  });

  it.each([1, 2])(
    "delivers %i herbs from the carried stack and keeps the rest",
    async (deliveries) => {
      await (await getTestDatabase()).delete(quest);
      const questIds = Array.from(
        { length: deliveries },
        (_, index) => `delivery-${index}`,
      );
      await insertQuests(
        questIds.map((id) => ({
          id,
          name: "Herb delivery",
          questType: "mission",
          requiredLevel: 1,
          content: {
            objectives: [
              DeliverItem.parse({
                id: "deliver",
                task: "deliver_item",
                sector: 0,
                longitude: 10,
                latitude: 7,
                item_name: "Herb",
                deliverItemIds: ["herb"],
              }),
            ],
            reward: ObjectiveReward.parse({}),
            sceneBackground: "",
            sceneCharacters: [],
          },
        })),
      );
      await insertQuestHistory(
        questIds.map((questId) => ({
          userId: playerId,
          questId,
          questType: "mission",
        })),
      );
      await (await callerFor(questsRouter, playerId)).checkLocationQuest();
      const rows = await (await getTestDatabase())
        .select({ id: userItem.id, quantity: userItem.quantity })
        .from(userItem)
        .where(eq(userItem.userId, playerId));
      expect(rows).toEqual([{ id: "herb-stack", quantity: 10 - deliveries }]);
      expect(
        await (await getTestDatabase())
          .select()
          .from(itemHistory)
          .orderBy(asc(itemHistory.questId)),
      ).toMatchObject(
        questIds.map((questId) => ({
          itemId: "herb",
          questId,
          kind: "CONSUME",
          quantity: 1,
          referenceId: "herb-stack",
        })),
      );
    },
  );

  it("delivers from the backpack before an equipped stack", async () => {
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ equipped: "ITEM_1", quantity: 1 })
      .where(eq(userItem.id, "herb-stack"));
    await insertUserItems([
      { id: "herb-tote", userId: playerId, itemId: "herb", quantity: 9 },
    ]);
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    const result = await handleQuestConsequences(
      db,
      user!,
      [{ type: "remove_item", ids: ["herb"] }],
      [],
    );
    expect(result.claimed).toBe(true);
    const rows = await db
      .select({
        id: userItem.id,
        quantity: userItem.quantity,
        equipped: userItem.equipped,
      })
      .from(userItem)
      .where(eq(userItem.userId, playerId));
    expect(rows.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: "herb-stack", quantity: 1, equipped: "ITEM_1" },
      // The visit collects one herb onto the backpack stack before the delivery takes one.
      { id: "herb-tote", quantity: 9, equipped: "NONE" },
    ]);
  });

  it.each([
    [
      "grew past the units delivered, it keeps the rest",
      1,
      3,
      ["delete"] as const,
      [2],
    ],
    ["shrank to the units delivered, it is removed", 3, 1, ["update"] as const, []],
  ])(
    "takes one unit from a stack that %s",
    async (_, read, current, operations, expected) => {
      const db = await getTestDatabase();
      const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
      await db
        .update(userItem)
        .set({ quantity: read })
        .where(eq(userItem.id, "herb-stack"));
      // The stack changes between the delivery's read and its first write.
      const changes = beforeStatements(
        db,
        userItem,
        [
          () =>
            db
              .update(userItem)
              .set({ quantity: current })
              .where(eq(userItem.id, "herb-stack")),
        ],
        { operations: [...operations] },
      );
      const result = await handleQuestConsequences(
        changes,
        user!,
        [{ type: "remove_item", ids: ["herb"] }],
        [],
      );
      expect(result.claimed).toBe(true);
      const rows = await db
        .select({ quantity: userItem.quantity })
        .from(userItem)
        .where(eq(userItem.id, "herb-stack"));
      expect(rows.map((row) => row.quantity)).toEqual(expected);
      expect(result.inventoryChanges).toBeUndefined();
    },
  );

  it.each([
    [1, 1],
    [2, 2],
    [1, 2],
    [2, 1],
  ] as const)(
    "skips a delivery when the stack changes item between read (%i) and debit (%i)",
    async (read, current) => {
      const db = await getTestDatabase();
      await db.delete(quest);
      const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
      await insertItems([{ id: "leaf", name: "Leaf" }]);
      await db
        .update(userItem)
        .set({ quantity: read })
        .where(eq(userItem.id, "herb-stack"));
      const changed = beforeStatements(
        db,
        userItem,
        [
          () =>
            db
              .update(userItem)
              .set({ itemId: "leaf", quantity: current })
              .where(eq(userItem.id, "herb-stack")),
        ],
        { operations: ["delete", "update"] },
      );
      const result = await handleQuestConsequences(
        changed,
        user!,
        [{ type: "remove_item", ids: ["herb"] }],
        [],
      );
      expect(await db.select().from(userItem)).toMatchObject([
        { id: "herb-stack", itemId: "leaf", quantity: current },
      ]);
      expect(await db.select().from(itemHistory)).toEqual([]);
      expect(result.inventoryChanges).toBeUndefined();
    },
  );

  it("logs a successful delivery even if another stack debit fails", async () => {
    const db = await getTestDatabase();
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    await insertItems([{ id: "leaf", name: "Leaf", trackHistory: true }]);
    await insertUserItems([
      { id: "leaf-stack", userId: playerId, itemId: "leaf", quantity: 1 },
    ]);
    await db.delete(itemHistory);
    await expect(
      handleQuestConsequences(
        failStatements(db, userItem, 1, { operations: ["delete"] }),
        user!,
        [{ type: "remove_item", ids: ["leaf", "herb"] }],
        [],
      ),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await db.select().from(itemHistory)).toMatchObject([
      { userId: playerId, itemId: "herb", kind: "CONSUME", quantity: 1 },
    ]);
  });

  it("takes what the backpack lacks from the equipped stack", async () => {
    const db = await getTestDatabase();
    await db
      .update(userItem)
      .set({ equipped: "ITEM_1" })
      .where(eq(userItem.id, "herb-stack"));
    await insertUserItems([
      { id: "herb-tote", userId: playerId, itemId: "herb", quantity: 1 },
    ]);
    const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
    // The visit collected a herb into the backpack; start from one there and three equipped.
    await db.update(userItem).set({ quantity: 1 }).where(eq(userItem.id, "herb-tote"));
    await db.update(userItem).set({ quantity: 3 }).where(eq(userItem.id, "herb-stack"));
    const result = await handleQuestConsequences(
      db,
      user!,
      [
        { type: "remove_item", ids: ["herb"] },
        { type: "remove_item", ids: ["herb"] },
      ],
      [],
    );
    expect(result.claimed).toBe(true);
    const rows = await db
      .select({ id: userItem.id, quantity: userItem.quantity })
      .from(userItem)
      .where(eq(userItem.userId, playerId));
    expect(rows).toEqual([{ id: "herb-stack", quantity: 2 }]);
    expect(
      result.inventoryChanges?.map(({ id, beforeQuantity, quantity }) => [
        id,
        beforeQuantity,
        quantity,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["herb-tote", 1, 0],
        ["herb-stack", 3, 2],
      ]),
    );
  });

  it.each([
    ["the quantity it was read at", 10, 9, true],
    ["a stack that grew since it was read", 14, 13, false],
  ] as const)(
    "takes one unit from %s and projects the client inventory only then",
    async (_, current, expected, projected) => {
      const db = await getTestDatabase();
      const { user } = await fetchUpdatedUser({ client: db, userId: playerId });
      // The visit collected a herb onto the stack; start the delivery from ten.
      await db
        .update(userItem)
        .set({ quantity: 10 })
        .where(eq(userItem.id, "herb-stack"));
      // The stack changes between the delivery's read and its write.
      const grows = beforeStatements(
        db,
        userItem,
        [
          () =>
            db
              .update(userItem)
              .set({ quantity: current })
              .where(eq(userItem.id, "herb-stack")),
        ],
        { when: (values) => "quantity" in values },
      );
      const result = await handleQuestConsequences(
        grows,
        user!,
        [{ type: "remove_item", ids: ["herb"] }],
        [],
      );
      expect(result.claimed).toBe(true);
      expect(
        (await db.query.userItem.findFirst({ where: eq(userItem.id, "herb-stack") }))
          ?.quantity,
      ).toBe(expected);
      expect(result.inventoryChanges !== undefined).toBe(projected);
    },
  );
});
