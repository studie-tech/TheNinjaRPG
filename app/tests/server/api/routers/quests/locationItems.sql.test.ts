import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import { getInventoryQuantities } from "@/deltas/item";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  item,
  quest,
  questHistory,
  sectorMap,
  type UserItemWithRelations,
  userData,
  userItem,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { combatRouter, initiateBattle } from "@/routers/combat";
import { itemRouter } from "@/routers/item";
import { questsRouter } from "@/routers/quests";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import { CollectItem, DeliverItem } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertDefaultAiProfile,
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUserItems,
  insertUsers,
} from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "location-merge-player";

describeWithDatabase("location quest inventory recovery", () => {
  beforeEach(async () => {
    await resetTables(userItem, item, questHistory, quest, sectorMap, userData);
    invalidatePublishedMapCache();
    const now = new Date();
    setSystemTime(now);
    await insertUsers([
      {
        userId,
        username: userId,
        rank: "GENIN",
        level: 20,
        status: "AWAKE",
        isOutlaw: true,
        regeneration: 0,
        updatedAt: now,
        regenAt: now,
        primaryElement: "Fire",
        secondaryElement: "Water",
      },
    ]);
    await insertItems([{ id: "merge-herb", stackSize: 100 }]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setSystemTime();
    invalidatePublishedMapCache();
  });

  const preparePickup = async (seconds: number) => {
    const db = await getTestDatabase();
    const questId = "village-pickup";
    const objectiveId = "package";
    const location = { sector: 1062, longitude: 8, latitude: 6 };
    await db
      .update(userData)
      .set({ ...location, tutorialOn: false })
      .where(eq(userData.userId, userId));
    const greeting = { line: "A parcel for you.", questions: [], anchor: "counter" };
    await insertQuests([
      {
        id: questId,
        questType: "mission",
        requiredVillage: VILLAGE_SYNDICATE_ID,
        consecutiveObjectives: true,
        content: {
          objectives: [
            CollectItem.parse({
              ...location,
              sectorType: "specific",
              locationType: "specific",
              id: objectiveId,
              task: "collect_item",
              collectItemIds: ["merge-herb"],
              collect_time_minutes: seconds / 60,
            }),
          ],
          encounter: {
            briefing: greeting,
            steps: [
              {
                ...greeting,
                objectiveId,
                label: "Visit",
                seconds: 0,
                action: "Collect",
                followUp: "",
              },
            ],
            handIn: { line: "Thanks.", questions: [], objectiveId, label: "Return" },
          },
        },
      },
    ]);
    await insertQuestHistory([
      { userId, questId, questType: "mission", startedAt: new Date() },
    ]);
    const quests = await callerFor(questsRouter, userId);
    expect((await quests.checkLocationQuest()).itemsChanged).toBe(false);
    const start = () =>
      quests.interactAtPost({ questId, objectiveId, action: "start" });
    const pickup = (started?: string) =>
      quests.interactAtPost({
        questId,
        objectiveId,
        action: "finish",
        start: started,
      });
    return { db, quests, questId, objectiveId, start, pickup };
  };

  it("rejects a preloaded solo battle when a post pickup commits before admission", async () => {
    await resetTables(aiProfile, battle, battleHistory, battleAction);
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    stubRateLimitTransport({ answerOtherRequests: true });
    const { db, pickup } = await preparePickup(0);
    await insertUsers([{ userId: "enemy", isAi: true, inArena: true }]);
    await insertDefaultAiProfile();
    let collected = false;
    const paused = beforeStatements(
      db,
      userData,
      [
        async () => {
          collected = (await pickup()).success;
        },
      ],
      { when: (set) => set.status === "BATTLE" },
    );
    const participants = { userIds: [userId], targetIds: ["enemy"] };
    const stale = await initiateBattle({ client: paused, ...participants }, "ARENA");
    expect(collected).toBe(true);
    expect(stale.success).toBe(false);
    expect(await db.query.battle.findFirst()).toBeUndefined();
    expect(await db.query.battleHistory.findFirst()).toBeUndefined();
    expect(await db.query.battleAction.findFirst()).toBeUndefined();
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
    ).toMatchObject({ status: "AWAKE", battleId: null });

    const fresh = await initiateBattle({ client: db, ...participants }, "ARENA");
    expect(fresh.success).toBe(true);
    const fight = await db.query.battle.findFirst();
    if (!fight) throw new Error("Missing arena battle");
    for (const actor of fight.usersState) if (actor.isAi) actor.curHealth = 0;
    await db
      .update(battle)
      .set({ usersState: fight.usersState })
      .where(eq(battle.id, fight.id));
    const result = await (await callerFor(combatRouter, userId)).getBattle({
      battleId: fight.id,
    });
    expect(result.result?.outcome).toBe("Won");
    expect((await pickup()).success).toBe(false);
    expect(
      await db.query.userItem.findMany({ where: eq(userItem.userId, userId) }),
    ).toMatchObject([{ itemId: "merge-herb", quantity: 1 }]);
  });

  it.each([0, 30])(
    "grants one pickup when two sessions finish a %is post",
    async (seconds) => {
      const { db, quests, questId, objectiveId, start, pickup } =
        await preparePickup(seconds);
      let started: string | undefined;
      // An invalid timer cannot wake the player. A valid action recovers on its own claim.
      await db
        .update(userData)
        .set({ status: "ASLEEP", autoWakeUp: true })
        .where(eq(userData.userId, userId));
      const status = async () =>
        (
          await db.query.userData.findFirst({
            columns: { status: true },
            where: eq(userData.userId, userId),
          })
        )?.status;
      if (seconds) {
        expect((await pickup(started)).success).toBe(false);
        expect(await status()).toBe("ASLEEP");
        const first = await start();
        if (!first.success || !first.start) throw new Error("Missing pickup start");
        expect(first.userRecovery?.userId).toBe(userId);
        started = first.start;
        expect((await pickup(started)).success).toBe(false);
        expect(
          (
            await quests.interactAtPost({
              questId,
              objectiveId,
              action: "cancel",
              start: started,
            })
          ).success,
        ).toBe(true);
        setSystemTime(new Date(Date.parse(started) + seconds * 1000));
        expect((await pickup(started)).success).toBe(false);
        const again = await start();
        if (!again.success || !again.start) throw new Error("Missing restart");
        started = again.start;
        setSystemTime(new Date(Date.parse(started) + seconds * 1000));
        expect((await quests.checkLocationQuest()).itemsChanged).toBe(false);
      }
      const results = await Promise.all([pickup(started), pickup(started)]);
      expect(await status()).toBe("AWAKE");
      expect(results.filter((r) => r.success)).toHaveLength(1);
      expect((await pickup(started)).success).toBe(false);
      const items = await db
        .select({ id: userItem.itemId, quantity: userItem.quantity })
        .from(userItem)
        .where(eq(userItem.userId, userId));
      expect(items).toEqual([{ id: "merge-herb", quantity: 1 }]);
    },
  );

  const prepareDelivery = async () => {
    const db = await getTestDatabase();
    const user = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    await insertQuests([
      {
        id: "delivery",
        questType: "mission",
        content: {
          objectives: [
            DeliverItem.parse({
              id: "deliver",
              task: "deliver_item",
              sector: user.sector,
              longitude: user.longitude,
              latitude: user.latitude,
              deliverItemIds: ["merge-herb"],
            }),
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    await insertQuestHistory([{ userId, questId: "delivery", questType: "mission" }]);
    await insertUserItems([
      { id: "delivery-stack", userId, itemId: "merge-herb", quantity: 3 },
    ]);
    return db;
  };

  it("refreshes the saved route and inventory when another action won the delivery snapshot", async () => {
    const db = await prepareDelivery();
    const competing = await callerFor(questsRouter, userId);
    let deliveries = 0;
    const raced = beforeStatements(
      db,
      userData,
      [
        async () => {
          const winner = await competing.checkLocationQuest();
          expect(winner.inventoryChanges).toEqual([
            {
              id: "delivery-stack",
              itemId: "merge-herb",
              beforeQuantity: 3,
              quantity: 2,
            },
          ]);
          deliveries++;
        },
      ],
      { when: (set) => "questData" in set },
    );
    const result = await callerForDatabase(
      questsRouter,
      userId,
      raced,
    ).checkLocationQuest();
    expect(deliveries).toBe(1);
    expect(result).toMatchObject({
      success: true,
      itemsChanged: true,
      requiresUserRefresh: true,
      notifications: [],
    });
    expect(result.questData).toBeUndefined();
    expect(result.questIdsUpdated).toBeUndefined();
    expect(result.inventoryChanges).toBeUndefined();
    const saved = await db.query.userItem.findFirst({
      where: eq(userItem.id, "delivery-stack"),
    });
    expect(saved?.quantity).toBe(2);
  });

  it("projects a confirmed delivery against the canonical inventory", async () => {
    await prepareDelivery();
    const items = await callerFor(itemRouter, userId),
      before = await items.getUserItems();
    const result = await (await callerFor(questsRouter, userId)).checkLocationQuest();
    expect(result.success).toBe(true);
    expect(result.itemsChanged).toBe(true);
    expect(result.inventoryChanges).toEqual([
      { id: "delivery-stack", itemId: "merge-herb", beforeQuantity: 3, quantity: 2 },
    ]);
    expect(getInventoryQuantities(before, result.inventoryChanges)).toEqual(
      await items.getUserItems(),
    );
  });

  it("does not complete a delivery whose item is only stored at home", async () => {
    const db = await getTestDatabase();
    const user = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    await insertQuests([
      {
        id: "delivery",
        questType: "mission",
        content: {
          objectives: [
            DeliverItem.parse({
              id: "deliver",
              task: "deliver_item",
              sector: user.sector,
              longitude: user.longitude,
              latitude: user.latitude,
              deliverItemIds: ["merge-herb"],
            }),
          ],
          reward: ObjectiveReward.parse({}),
          sceneBackground: "",
          sceneCharacters: [],
        },
      },
    ]);
    await insertQuestHistory([{ userId, questId: "delivery", questType: "mission" }]);
    await insertUserItems([
      {
        id: "stored-herb",
        userId,
        itemId: "merge-herb",
        quantity: 3,
        storedAtHome: true,
      },
    ]);
    const result = await (await callerFor(questsRouter, userId)).checkLocationQuest();
    expect(result.itemsChanged).toBe(false);
    const history = await db.query.questHistory.findFirst({
      where: eq(questHistory.questId, "delivery"),
    });
    expect(history?.completed).toBe(0);
    const [stored] = await db
      .select({ quantity: userItem.quantity })
      .from(userItem)
      .where(eq(userItem.id, "stored-herb"));
    expect(stored?.quantity).toBe(3);
  });

  it.each(["empty", "fresh", "stale"] as const)(
    "refreshes active inventory caches only when recovering a stale merge claim (%s)",
    async (claim) => {
      const db = await getTestDatabase();
      const now = new Date();
      const items = await callerFor(itemRouter, userId);
      const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
      });
      const queries = [
        {
          queryKey: ["item", "getUserItems"],
          queryFn: vi.fn(() => items.getUserItems()),
        },
        {
          queryKey: ["item", "getUserItemsWithVariants"],
          queryFn: vi.fn(() => items.getUserItemsWithVariants()),
        },
      ];
      const unsubscribe = queries.map((query) =>
        new QueryObserver<UserItemWithRelations[]>(client, query).subscribe(() => {}),
      );
      try {
        expect(
          await Promise.all(
            queries.map((query) => client.fetchQuery<UserItemWithRelations[]>(query)),
          ),
        ).toEqual([[], []]);
        // The cached views precede the concurrent merge claim at the next crossing.
        if (claim !== "empty") {
          await insertUserItems([
            {
              id: "claimed-herbs",
              userId,
              itemId: "merge-herb",
              quantity: -4,
              updatedAt: now,
            },
          ]);
        }
        setSystemTime(new Date(now.getTime() + (claim === "stale" ? 31_000 : 1_000)));
        const quests = await callerFor(questsRouter, userId);
        const { result, statements } = await recordQueries(() =>
          quests.checkLocationQuest(),
        );
        expect(result.success).toBe(true);
        const restored = await db.query.userItem.findFirst({
          where: eq(userItem.id, "claimed-herbs"),
        });
        expect(restored?.quantity).toBe(
          claim === "empty" ? undefined : claim === "stale" ? 4 : -4,
        );

        // Match Sector's conditional invalidation with both inventory queries actively observed.
        if (result.itemsChanged) {
          await Promise.all(
            queries.map((query) =>
              client.invalidateQueries({ queryKey: query.queryKey }),
            ),
          );
        }
        for (const query of queries) {
          const inventory = client.getQueryData<UserItemWithRelations[]>(
            query.queryKey,
          );
          expect(inventory).toHaveLength(claim === "stale" ? 1 : 0);
          if (claim === "stale")
            expect(inventory?.[0]).toMatchObject({ itemId: "merge-herb", quantity: 4 });
          expect(query.queryFn).toHaveBeenCalledTimes(claim === "stale" ? 2 : 1);
        }
        expect(result.itemsChanged).toBe(claim === "stale");
        // Recovery reuses the existing read/refetch; normal crossings keep one inventory read.
        expect(
          statements.filter((statement) =>
            /^select .* from `UserItem` /i.test(statement),
          ),
        ).toHaveLength(claim === "stale" ? 2 : 1);
      } finally {
        for (const stop of unsubscribe) stop();
        client.clear();
      }
    },
  );
});
