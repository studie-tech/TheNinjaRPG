import { beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import { asc, eq } from "drizzle-orm";
import { item, itemHistory, userData, userItem } from "@/drizzle/schema";
import { getReward } from "@/libs/quest/rewards";
import { nameGrantedRewards, updateRewards } from "@/server/utils/questRewards";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { insertItems, insertUserItems, insertUsers } from "../../setup/factories";
import { rewardUser } from "../../setup/quest";
import { failStatements } from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("updateRewards item stacks", () => {
  beforeEach(async () => {
    await resetTables(itemHistory, userItem, item, userData);
    await insertUsers([{ userId: "player" }]);
    await insertItems([{ id: "ore", name: "Ore", canStack: true, stackSize: 100 }]);
    await insertUserItems([
      { id: "ore-stack", userId: "player", itemId: "ore", quantity: 10 },
    ]);
  });

  it("records tracked offers and misses without delivering them or logging unrelated items", async () => {
    await insertItems([{ id: "rare", name: "Rare", trackHistory: true }]);
    const client = await getTestDatabase();
    const user = await client.query.userData.findFirst({
      where: eq(userData.userId, "player"),
    });
    const { rewards, rewardChoice, itemRolls } = getReward(
      rewardUser(
        {
          rewardMode: "choose",
          rewardPickCount: 1,
          reward: {
            reward_items: [
              { ids: ["rare", "ore"], quantity: 3, number: 100 },
              { ids: ["rare"], quantity: 2, number: 0 },
            ],
          },
        },
        "event",
      ),
      "q1",
    );
    const result = await updateRewards({
      client,
      user: user!,
      rewards,
      itemRolls,
      questId: "q1",
      referenceId: rewardChoice!.id,
      reason: "QUEST",
    });
    expect(result.items).toEqual([]);
    expect(await client.select().from(userItem)).toMatchObject([
      { itemId: "ore", quantity: 10 },
    ]);
    const rows = await client
      .select()
      .from(itemHistory)
      .orderBy(asc(itemHistory.chance));
    const common = {
      itemId: "rare",
      questId: "q1",
      referenceId: rewardChoice!.id,
      userId: "player",
    };
    // MySQL can round a DOUBLE by one representable step on the way back.
    expect(rows).toMatchObject([
      {
        ...common,
        kind: "ROLL_MISS",
        quantity: 2,
        chance: 0,
        roll: expect.closeTo(itemRolls[1]!.roll!, 12),
      },
      {
        ...common,
        kind: "OFFER",
        quantity: 3,
        chance: 100,
        roll: expect.closeTo(itemRolls[0]!.roll!, 12),
      },
    ]);
  });

  it.each([
    { inTransaction: false, grant: false, paid: 25 },
    { inTransaction: false, grant: true, paid: 0 },
    { inTransaction: true, grant: false, paid: 0 },
  ])(
    "only tolerates a failed audit lookup for standalone payouts (transaction $inTransaction, grant $grant)",
    async ({ inTransaction, grant, paid }) => {
      const db = await getTestDatabase();
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "player"),
      });
      const pay = (client: typeof db) =>
        updateRewards({
          client: failStatements(client, item, 1, { operations: ["select"] }),
          user: user!,
          inTransaction,
          rewards: PostProcessedRewardSchema.parse({
            reward_money: 25,
            reward_items: grant ? ["ore"] : [],
          }),
          itemRolls: [
            {
              kind: "ROLL_MISS",
              roll: 95,
              entry: { ids: ["rare"], number: 10, quantity: 1 },
            },
          ],
          reason: "QUEST",
        });
      const report = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
      try {
        const payout = inTransaction
          ? db.transaction((tx) => pay(tx as typeof db))
          : pay(db);
        if (paid) {
          expect((await payout).items).toEqual([]);
          expect(report).toHaveBeenCalledTimes(1);
        } else {
          await expect(payout).rejects.toThrow("Statement failed on purpose");
          expect(report).not.toHaveBeenCalled();
        }
      } finally {
        report.mockRestore();
      }
      expect(await db.select({ money: userData.money }).from(userData)).toEqual([
        { money: user!.money + paid },
      ]);
      expect(await db.select().from(itemHistory)).toEqual([]);
    },
  );

  it.each([
    { occupation: "HUNTER", roll: 0.15, quantity: 1, kind: "ROLL_MISS" },
    { occupation: "GATHERING", roll: 0.125, quantity: 3, kind: "REWARD" },
  ] as const)(
    "records a single tracked $occupation roll with its rank chance and quantity",
    async ({ occupation, roll, quantity, kind }) => {
      await insertItems([
        {
          id: "material",
          name: "Material",
          rarity: "COMMON",
          canBeHunted: occupation === "HUNTER",
          canBeGathered: occupation === "GATHERING",
          trackHistory: true,
          canStack: true,
          stackSize: 10,
        },
      ]);
      const client = await getTestDatabase();
      const user = await client.query.userData.findFirst({
        where: eq(userData.userId, "player"),
      });
      const random = vi.spyOn(Math, "random").mockReturnValue(roll);
      try {
        await updateRewards({
          client,
          user: { ...user!, occupation, huntingExperience: 0, gatheringExperience: 0 },
          rewards: PostProcessedRewardSchema.parse({
            reward_hunter_items: true,
            reward_gathering_items: true,
          }),
          gatheringBonusQuantity: 2,
          questId: "q1",
          reason: "QUEST",
        });
      } finally {
        random.mockRestore();
      }
      expect(await client.select().from(itemHistory)).toMatchObject([
        {
          itemId: "material",
          questId: "q1",
          kind,
          quantity,
          chance: 15,
          roll: roll * 100,
        },
      ]);
      const inventory = await client
        .select()
        .from(userItem)
        .where(eq(userItem.itemId, "material"));
      expect(inventory.map((row) => row.quantity)).toEqual(
        kind === "REWARD" ? [quantity] : [],
      );
    },
  );

  it.each([
    { initial: 10, delivered: 3, detail: "QUEST" },
    { initial: 99, delivered: 1, detail: "Partial item grant" },
  ])(
    "preserves the material roll when opening a stack fails (delivered $delivered)",
    async ({ initial, delivered, detail }) => {
      const db = await getTestDatabase();
      await db
        .update(item)
        .set({ trackHistory: true, canBeGathered: true, rarity: "COMMON" })
        .where(eq(item.id, "ore"));
      await db
        .update(userItem)
        .set({ quantity: initial })
        .where(eq(userItem.id, "ore-stack"));
      await insertItems([{ id: "rare", name: "Rare", trackHistory: true }]);
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "player"),
      });
      const random = vi.spyOn(Math, "random").mockReturnValue(0.125);
      try {
        await expect(
          updateRewards({
            client: failStatements(db, userItem, 1, { operations: ["insert"] }),
            user: { ...user!, occupation: "GATHERING", gatheringExperience: 0 },
            rewards: PostProcessedRewardSchema.parse({
              reward_gathering_items: true,
              reward_items: ["rare"],
            }),
            gatheringBonusQuantity: 2,
            questId: "q1",
            reason: "QUEST",
          }),
        ).rejects.toThrow("Statement failed on purpose");
      } finally {
        random.mockRestore();
      }
      expect(await db.select().from(userItem)).toMatchObject([
        { id: "ore-stack", quantity: initial + delivered },
      ]);
      expect(await db.select().from(itemHistory)).toMatchObject([
        {
          itemId: "ore",
          questId: "q1",
          kind: "REWARD",
          quantity: delivered,
          referenceId: expect.any(String),
          detail,
          chance: 15,
          roll: 12.5,
        },
      ]);
    },
  );

  it.each([
    { questId: "q1", referenceId: "offer", sources: [], expectedQuest: "q1" },
    { sources: ["q1", "q1"], expectedQuest: "q1" },
    { sources: ["q1", "q2"], expectedQuest: null },
  ])(
    "records only committed units with their known source ($expectedQuest, $sources)",
    async ({ questId, referenceId, sources, expectedQuest }) => {
      const db = await getTestDatabase();
      await insertItems([{ id: "rare", name: "Rare", trackHistory: true }]);
      await db.update(item).set({ trackHistory: true }).where(eq(item.id, "ore"));
      await db
        .update(userItem)
        .set({ quantity: 99 })
        .where(eq(userItem.id, "ore-stack"));
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "player"),
      });
      const miss = {
        kind: "ROLL_MISS" as const,
        roll: 95,
        entry: { ids: ["rare"], quantity: 3, number: 10 },
      };
      const drops = sources.map((source) => ({
        kind: "REWARD" as const,
        questId: source,
        roll: 5,
        entry: { ids: ["ore"], quantity: 1, number: 100 },
      }));
      await expect(
        updateRewards({
          client: failStatements(db, userItem, 1, { operations: ["insert"] }),
          user: user!,
          rewards: PostProcessedRewardSchema.parse({ reward_items: ["ore", "ore"] }),
          itemRewardKind: referenceId ? "GRANT" : "REWARD",
          itemRolls: sources.length
            ? [...drops, miss]
            : [
                {
                  kind: "OFFER",
                  roll: 5,
                  entry: { ids: ["rare"], quantity: 2, number: 10 },
                },
                miss,
                {
                  kind: "REWARD",
                  roll: null,
                  entry: { ids: ["ore"], quantity: 2, number: 100 },
                },
              ],
          questId,
          referenceId,
          reason: "QUEST",
        }),
      ).rejects.toThrow("Statement failed on purpose");
      expect(await db.select().from(userItem)).toMatchObject([
        { id: "ore-stack", quantity: 100 },
      ]);
      const history = await db
        .select()
        .from(itemHistory)
        .orderBy(asc(itemHistory.quantity));
      const payoutId = referenceId ?? history.at(-1)?.referenceId;
      expect(payoutId).toBeString();
      const choice = {
        itemId: "rare",
        questId: questId ?? null,
        referenceId: payoutId,
        chance: 10,
      };
      expect(history).toMatchObject([
        {
          itemId: "ore",
          quantity: 1,
          kind: referenceId ? "GRANT" : "REWARD",
          questId: expectedQuest,
          referenceId: payoutId,
          chance: null,
          roll: null,
        },
        ...(referenceId ? [{ ...choice, kind: "OFFER", quantity: 2, roll: 5 }] : []),
        { ...choice, kind: "ROLL_MISS", quantity: 3, roll: 95 },
      ]);
    },
  );

  it.each([false, true])(
    "adds rewarded items to the stack already carried (transaction %p)",
    async (inTransaction) => {
      const client = await getTestDatabase();
      const user = await client.query.userData.findFirst({
        where: eq(userData.userId, "player"),
      });
      const pay = (tx: typeof client) =>
        updateRewards({
          client: tx,
          user: user!,
          inTransaction,
          rewards: PostProcessedRewardSchema.parse({
            reward_items: ["ore", "ore", "ore"],
          }),
          reason: "QUEST",
        });
      const granted = inTransaction
        ? await client.transaction((tx) => pay(tx as typeof client))
        : await pay(client);
      const rows = await client
        .select({ id: userItem.id, quantity: userItem.quantity })
        .from(userItem)
        .orderBy(asc(userItem.id));
      expect(rows).toEqual([{ id: "ore-stack", quantity: 13 }]);
      expect(granted.items).toMatchObject([{ id: "ore", quantity: 3 }]);
      expect(await client.select().from(itemHistory)).toEqual([]);
      const receipt = PostProcessedRewardSchema.parse({});
      nameGrantedRewards(receipt, granted);
      expect(receipt.reward_items).toEqual(["Ore ×3"]);
    },
  );
});
