import { afterEach, beforeEach, expect, it, setSystemTime } from "bun:test";
import { asc, eq } from "drizzle-orm";
import { item, userCookingJob, userData, userItem } from "@/drizzle/schema";
import { isNewItem } from "@/libs/itemsPage";
import { updateUserItemForFinishCraftingImmediately } from "@/queries/occupation";
import { itemRouter, splitItemStack } from "@/server/api/routers/item";
import { occupationRouter } from "@/server/api/routers/occupation";
import { grantUserItems } from "@/server/utils/itemGrants";
import {
  joinFinishedCrafts,
  mergeUserItemStacks,
  ownerOutOfBattle,
} from "@/server/utils/itemStacks";
import { deferred } from "../../../../setup/deferred";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import {
  aroundStatements,
  beforeStatements,
  overrideQuery,
} from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "crafter";
const minute = 60_000;

/** Each of the crafter's stacks as [id, quantity, whether its craft time is still set]. */
const stacks = async () =>
  (
    await (
      await getTestDatabase()
    ).query.userItem.findMany({
      where: eq(userItem.userId, userId),
      orderBy: asc(userItem.id),
    })
  )
    .filter((row) => row.quantity > 0)
    .map((row) => [row.id, row.quantity, row.craftingFinishedAt !== null]);

/**
 * A repair kit crafted into its own row, finishing at the given offset from now; like a real
 * craft, it is received when it finishes.
 */
const craftedKits = (quantity: number, finishesInMs: number, id = "kit-crafted") => ({
  id,
  userId,
  itemId: "kit",
  quantity,
  craftingFinishedAt: new Date(Date.now() + finishesInMs),
  receivedAt: new Date(Date.now() + finishesInMs),
});

describeWithDatabase("finished crafts in the backpack", () => {
  beforeEach(async () => {
    await resetTables(userCookingJob, userItem, item, userData);
    await insertUsers([{ userId, username: userId, status: "AWAKE" }]);
    await insertItems([
      {
        id: "kit",
        name: "Repair Kit",
        itemType: "CONSUMABLE",
        canStack: true,
        stackSize: 10,
      },
    ]);
  });
  afterEach(() => setSystemTime());

  it.each(["getUserItems", "getUserItemsWithVariants"] as const)(
    "joins a finished craft to the stack already carried (%s)",
    async (procedure) => {
      await insertUserItems([
        { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
        craftedKits(4, -minute),
      ]);
      const inventory = await (await callerFor(itemRouter, userId))[procedure]();
      expect(inventory.map((row) => [row.itemId, row.quantity])).toEqual([["kit", 7]]);
      expect(await stacks()).toEqual([["kit-carried", 7, false]]);
    },
  );

  it("clears the craft time of a crafted stack the carried one joins", async () => {
    // The merge keeps the lowest ID, so the crafted row holds the joined stack.
    await insertUserItems([
      { id: "kit-z-carried", userId, itemId: "kit", quantity: 3 },
      craftedKits(4, -minute, "kit-a-crafted"),
    ]);
    await (await callerFor(itemRouter, userId)).getUserItems();
    expect(await stacks()).toEqual([["kit-a-crafted", 7, false]]);
  });

  it("clears the craft time of a finished craft stored at home without joining it", async () => {
    await insertUserItems([
      { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
      { ...craftedKits(4, -minute), storedAtHome: true },
    ]);
    await (await callerFor(itemRouter, userId)).getUserItems();
    expect(await stacks()).toEqual([
      ["kit-carried", 3, false],
      ["kit-crafted", 4, false],
    ]);
  });

  it("keeps a craft that is still running apart", async () => {
    await insertUserItems([
      { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
      craftedKits(4, minute),
    ]);
    await (await callerFor(itemRouter, userId)).getUserItems();
    expect(await stacks()).toEqual([
      ["kit-carried", 3, false],
      ["kit-crafted", 4, true],
    ]);
  });

  it("leaves a stack split after its craft finished as the player split it", async () => {
    await insertUserItems([craftedKits(6, -minute)]);
    const api = await callerFor(itemRouter, userId);
    await api.getUserItems();
    expect(await stacks()).toEqual([["kit-crafted", 6, false]]);
    const split = await splitItemStack(
      await getTestDatabase(),
      "kit-crafted",
      userId,
      4,
    );
    expect(split.success).toBe(true);
    await api.getUserItems();
    expect((await stacks()).map(([, quantity]) => quantity).sort()).toEqual([2, 4]);
  });

  it.each([-2 * minute, -minute / 2])(
    "acknowledges a concurrently settled craft kept by the merge (finish offset %s)",
    async (finishesInMs) => {
      await insertUserItems([
        { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
        craftedKits(2, -3 * minute, "kit-z-crafted"),
      ]);
      const db = await getTestDatabase();
      const seen = await db.query.userItem.findMany({
        where: eq(userItem.userId, userId),
      });
      const snapshotAt = new Date(Date.now() - minute);
      // Another request settles the queued craft before this read's merge reload.
      await insertUserItems([craftedKits(2, finishesInMs, "kit-a-crafted")]);
      expect(await joinFinishedCrafts(db, userId, seen, snapshotAt)).toBe(true);
      expect(await stacks()).toEqual([["kit-a-crafted", 7, false]]);
      expect((await splitItemStack(db, "kit-a-crafted", userId, 4)).success).toBe(true);
      await (await callerFor(itemRouter, userId)).getUserItems();
      expect((await stacks()).map(([, quantity]) => quantity).sort()).toEqual([3, 4]);
    },
  );

  it("joins a craft that finished during a battle once the battle is over", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ battleId: "fight" })
      .where(eq(userData.userId, userId));
    await insertUserItems([
      { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
      craftedKits(4, -minute),
    ]);
    const api = await callerFor(itemRouter, userId);
    const inBattle = await api.getUserItems();
    expect(inBattle.map((row) => `${row.id}:${row.quantity}`).sort()).toEqual([
      "kit-carried:3",
      "kit-crafted:4",
    ]);
    expect(await stacks()).toEqual([
      ["kit-carried", 3, false],
      ["kit-crafted", 4, true],
    ]);
    await db
      .update(userData)
      .set({ battleId: null })
      .where(eq(userData.userId, userId));
    await api.getUserItems();
    expect(await stacks()).toEqual([["kit-carried", 7, false]]);
  });
  it("keeps the craft time of a finished craft another read has claimed for its merge", async () => {
    // Another read's merge has claimed the craft (negative quantity) after this read saw it.
    await insertUserItems([
      { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
      craftedKits(-4, -minute),
    ]);
    const db = await getTestDatabase();
    const seen = [
      {
        id: "kit-crafted",
        itemId: "kit",
        storedAtHome: false,
        craftingFinishedAt: new Date(Date.now() - minute),
      },
    ];
    // Nothing joined here, so the rows already read stay this read's answer.
    expect(await joinFinishedCrafts(db, userId, seen)).toBe(false);
    // The claiming merge fails and restores the quantity: a later read still joins the craft.
    await db
      .update(userItem)
      .set({ quantity: 4 })
      .where(eq(userItem.id, "kit-crafted"));
    await (await callerFor(itemRouter, userId)).getUserItems();
    expect(await stacks()).toEqual([["kit-carried", 7, false]]);
  });
  it.each(["getUserItems", "getUserItemsWithVariants"] as const)(
    "recovers an abandoned craft merge before returning the inventory (%s)",
    async (procedure) => {
      await insertUserItems([
        {
          id: "kit-carried",
          userId,
          itemId: "kit",
          quantity: -3,
          updatedAt: new Date(Date.now() - minute),
        },
        { ...craftedKits(-4, -minute), updatedAt: new Date(Date.now() - minute) },
      ]);
      const inventory = await (await callerFor(itemRouter, userId))[procedure]();
      expect(inventory.reduce((sum, row) => sum + row.quantity, 0)).toBe(7);
      expect(await stacks()).toEqual([["kit-carried", 7, false]]);
    },
  );
  it.each(["getUserItems", "getUserItemsWithVariants"] as const)(
    "returns the complete inventory when a read starts during a craft merge (%s)",
    async (procedure) => {
      await insertUserItems([
        { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
        craftedKits(4, -minute),
      ]);
      const db = await getTestDatabase();
      const claimed = deferred();
      const publish = deferred();
      const observed = deferred();
      const merging = callerForDatabase(
        itemRouter,
        userId,
        aroundStatements(
          db,
          userItem,
          async (run) => {
            const result = await run();
            claimed.resolve();
            await publish.promise;
            return result;
          },
          { when: (values) => values.updatedAt instanceof Date && !!values.quantity },
        ),
      ).getUserItems();
      await claimed.promise;
      const reader = callerForDatabase(
        itemRouter,
        userId,
        overrideQuery(db, "userItem", {
          findMany: async (read, ...args) => {
            const rows = await read(...args);
            observed.resolve();
            return rows;
          },
        }),
      )[procedure]();
      // The second read has fetched the claimed rows before the first may publish them.
      await observed.promise;
      publish.resolve();
      const answers = await Promise.all([merging, reader]);
      for (const inventory of answers) {
        expect(inventory.reduce((sum, row) => sum + row.quantity, 0)).toBe(7);
      }
      expect(await stacks()).toEqual([["kit-carried", 7, false]]);
    },
  );
  it("answers both inventory reads in full while they join the same craft", async () => {
    const api = await callerFor(itemRouter, userId);
    const db = await getTestDatabase();
    for (let round = 0; round < 15; round++) {
      await db.delete(userItem).where(eq(userItem.userId, userId));
      await insertUserItems([
        { id: "kit-carried", userId, itemId: "kit", quantity: 3 },
        craftedKits(4, -minute),
      ]);
      const answers = await Promise.all([
        api.getUserItems(),
        api.getUserItemsWithVariants(),
      ]);
      for (const inventory of answers) {
        expect(inventory.reduce((sum, row) => sum + row.quantity, 0)).toBe(7);
      }
      // Concurrent claims may both conflict; the retained craft time retries on a later read.
      await api.getUserItems();
      expect(await stacks()).toEqual([["kit-carried", 7, false]]);
    }
  });

  it("gives the stack a finished craft joins the craft's receipt time", async () => {
    const longAgo = new Date("2026-01-01T00:00:00Z");
    const crafted = craftedKits(4, -minute);
    await insertUserItems([
      { id: "kit-carried", userId, itemId: "kit", quantity: 3, receivedAt: longAgo },
      crafted,
    ]);
    await (await callerFor(itemRouter, userId)).getUserItems();
    const rows = await (await getTestDatabase()).query.userItem.findMany({
      where: eq(userItem.userId, userId),
    });
    expect(
      rows
        .filter((row) => row.quantity > 0)
        .map((row) => [row.id, row.quantity, row.receivedAt]),
    ).toEqual([["kit-carried", 7, crafted.receivedAt]]);
  });

  it("gives a merged stack that takes in units the newest receipt time of the stacks giving up units", async () => {
    const longAgo = new Date("2026-01-01T00:00:00Z");
    const lately = new Date("2026-02-01T00:00:00Z");
    // Merging keeps the lowest IDs: a full stack, then one that takes in the newer units.
    await insertUserItems([
      { id: "kit-a", userId, itemId: "kit", quantity: 10, receivedAt: longAgo },
      { id: "kit-b", userId, itemId: "kit", quantity: 2, receivedAt: longAgo },
      { id: "kit-c", userId, itemId: "kit", quantity: 3, receivedAt: lately },
    ]);
    const db = await getTestDatabase();
    expect(
      await mergeUserItemStacks(db, userId, ["kit"], false, ownerOutOfBattle()),
    ).toBeDefined();
    const rows = await db.query.userItem.findMany({
      where: eq(userItem.userId, userId),
      orderBy: asc(userItem.id),
    });
    expect(
      rows
        .filter((row) => row.quantity > 0)
        .map((row) => [row.id, row.quantity, row.receivedAt]),
    ).toEqual([
      ["kit-a", 10, longAgo],
      ["kit-b", 5, lately],
    ]);
  });

  it("finishing a craft immediately makes it received now", async () => {
    const crafted = craftedKits(4, 10 * minute);
    await insertUserItems([crafted]);
    const db = await getTestDatabase();
    const before = Date.now() - 1000;
    await updateUserItemForFinishCraftingImmediately(
      db,
      { userItemId: "kit-crafted" },
      crafted,
    );
    const [row] = await db
      .select()
      .from(userItem)
      .where(eq(userItem.id, "kit-crafted"));
    expect(row?.receivedAt).toEqual(row?.craftingFinishedAt ?? undefined);
    expect(row?.receivedAt.getTime()).toBeGreaterThan(before);
    expect(row?.receivedAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it.each(["CONSUMABLE", "MEAL"] as const)(
    "rejects immediate completion after a merge claims the %s, before queue side effects",
    async (itemType) => {
      const db = await getTestDatabase();
      const startedAt = new Date("2026-03-01T00:00:00Z");
      const receivedAt = new Date(startedAt.getTime() - minute);
      const finishesAt = new Date(startedAt.getTime() + 1000);
      setSystemTime(startedAt);
      await db
        .update(userData)
        .set({ role: "OWNER" })
        .where(eq(userData.userId, userId));
      await db.update(item).set({ itemType }).where(eq(item.id, "kit"));
      // A craft in progress when receipt tracking starts has an earlier receipt default.
      await insertUserItems([
        { ...craftedKits(4, 1000), receivedAt },
        { id: "kit-z-carried", userId, itemId: "kit", quantity: 3, receivedAt },
      ]);
      await db.insert(userCookingJob).values({
        id: "cooking-receipt",
        userId,
        experience: 10,
        finishesAt,
      });

      const reachedWrite = deferred();
      const releaseWrite = deferred();
      let queueReads = 0;
      const completionClient = beforeStatements(
        overrideQuery(db, "userQueue", {
          findMany: (read, ...args) => {
            queueReads += 1;
            return read(...args);
          },
        }),
        userItem,
        [
          async () => {
            reachedWrite.resolve();
            await releaseWrite.promise;
          },
        ],
        { when: (values) => "craftingFinishedAt" in values },
      );
      const completion = callerForDatabase(
        occupationRouter,
        userId,
        completionClient,
      ).finishCraftingImmediately({ userItemId: "kit-crafted" });
      await reachedWrite.promise;
      setSystemTime(new Date(finishesAt.getTime() + 1000));
      const mergeClient = aroundStatements(
        db,
        userItem,
        async (run) => {
          const result = await run();
          const claimed = await db.query.userItem.findFirst({
            where: eq(userItem.id, "kit-crafted"),
          });
          if (claimed?.quantity === -4) {
            releaseWrite.resolve();
            expect(await completion).toEqual({
              success: false,
              message: "Crafting item changed, please try again",
            });
            expect(queueReads).toBe(0);
          }
          return result;
        },
        { when: (values) => "quantity" in values && "updatedAt" in values },
      );
      const merged = await callerForDatabase(
        itemRouter,
        userId,
        mergeClient,
      ).mergeStacks({
        itemId: "kit",
      });
      expect(merged.success).toBe(true);
      expect(await stacks()).toEqual([["kit-crafted", 7, true]]);
      expect(
        await db.query.userItem.findFirst({ where: eq(userItem.id, "kit-crafted") }),
      ).toMatchObject({ receivedAt, craftingFinishedAt: finishesAt });
      expect(
        await db.query.userCookingJob.findFirst({
          where: eq(userCookingJob.id, "cooking-receipt"),
        }),
      ).toMatchObject({ finishesAt });
    },
  );

  it.each([
    [true, false],
    [true, true],
    [false, true],
  ] as const)(
    "rejects stale immediate completion (acknowledged=%s, granted=%s)",
    async (acknowledged, granted) => {
      const db = await getTestDatabase();
      const startedAt = new Date("2026-03-01T00:00:00Z");
      const finishesAt = new Date(startedAt.getTime() + 1000);
      const lastVisit = new Date(startedAt.getTime() + 2000);
      const grantAt = new Date(startedAt.getTime() + 3000);
      setSystemTime(startedAt);
      await db
        .update(userData)
        .set({ role: "OWNER" })
        .where(eq(userData.userId, userId));
      await insertUserItems([craftedKits(1, 1000)]);

      const reachedWrite = deferred();
      const releaseWrite = deferred();
      let queueReads = 0;
      const completion = callerForDatabase(
        occupationRouter,
        userId,
        beforeStatements(
          overrideQuery(db, "userQueue", {
            findMany: (read, ...args) => {
              queueReads += 1;
              return read(...args);
            },
          }),
          userItem,
          [
            async () => {
              reachedWrite.resolve();
              await releaseWrite.promise;
            },
          ],
          { when: (values) => "craftingFinishedAt" in values },
        ),
      ).finishCraftingImmediately({ userItemId: "kit-crafted" });
      await reachedWrite.promise;
      const inventory = await callerFor(itemRouter, userId);
      let completed: Awaited<typeof completion>;
      try {
        setSystemTime(lastVisit);
        if (acknowledged) await inventory.getUserItemsWithVariants();
        if (granted) {
          setSystemTime(grantAt);
          const grant = await grantUserItems(db, userId, [
            { itemId: "kit", quantity: 1 },
          ]);
          expect(grant.stacks).toHaveLength(1);
        }
      } finally {
        releaseWrite.resolve();
        completed = await completion;
      }
      expect(completed).toEqual({
        success: false,
        message: "Crafting item changed, please try again",
      });
      expect(queueReads).toBe(0);
      expect(
        await db.query.userItem.findFirst({ where: eq(userItem.id, "kit-crafted") }),
      ).toMatchObject({
        quantity: granted ? 2 : 1,
        craftingFinishedAt: acknowledged ? null : finishesAt,
        receivedAt: granted ? grantAt : finishesAt,
      });
      const [row] = await inventory.getUserItemsWithVariants();
      expect(row?.receivedAt).toEqual(granted ? grantAt : finishesAt);
      expect(row && isNewItem(row.receivedAt, lastVisit)).toBe(granted);
    },
  );

  it("a split keeps its source stack's receipt time", async () => {
    const longAgo = new Date("2026-01-01T00:00:00Z");
    await insertUserItems([
      { id: "kit-carried", userId, itemId: "kit", quantity: 6, receivedAt: longAgo },
    ]);
    const db = await getTestDatabase();
    const split = await splitItemStack(db, "kit-carried", userId, 4);
    expect(split.success).toBe(true);
    const rows = await db.query.userItem.findMany({
      where: eq(userItem.userId, userId),
    });
    expect(rows.map((row) => [row.quantity, row.receivedAt])).toEqual(
      expect.arrayContaining([
        [4, longAgo],
        [2, longAgo],
      ]),
    );
  });
});
