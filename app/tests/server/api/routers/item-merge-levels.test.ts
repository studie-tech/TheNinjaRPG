import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { getInventoryQuantities } from "@/deltas/item";
import { HOSPITAL_BASE_HEAL_SECONDS } from "@/drizzle/constants";
import { item, userData, userItem } from "@/drizzle/schema";
import { AUTO_CHECKOUT_MESSAGE, AUTO_WAKE_MESSAGE } from "@/libs/actionReadiness";
import { itemRouter } from "@/server/api/routers/item";
import { deferred } from "../../../setup/deferred";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { aroundStatements, beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("consumable merges across ownership levels", () => {
  beforeEach(async () => {
    await resetTables(userItem, item, userData);
    await insertUsers([{ userId: "merge-user", status: "AWAKE" }]);
    await insertItems([
      { id: "consumable", itemType: "CONSUMABLE", canStack: true, stackSize: 10 },
      { id: "weapon", itemType: "WEAPON", canStack: true, stackSize: 10 },
    ]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setSystemTime();
  });

  it.each([false, true])(
    "retains the highest-level keeper and stack cap (home: %s)",
    async (storedAtHome) => {
      await insertUserItems([
        {
          id: "a-low",
          userId: "merge-user",
          itemId: "consumable",
          quantity: 8,
          level: 1,
          storedAtHome,
          receivedAt: new Date("2026-03-01T00:00:00Z"),
        },
        {
          id: "z-high",
          userId: "merge-user",
          itemId: "consumable",
          quantity: 7,
          level: 15,
          experience: 91,
          storedAtHome,
          receivedAt: new Date("2026-01-01T00:00:00Z"),
        },
        {
          id: "b-middle",
          userId: "merge-user",
          itemId: "consumable",
          quantity: 3,
          level: 9,
          storedAtHome,
          receivedAt: new Date("2026-02-01T00:00:00Z"),
        },
      ]);
      const api = await callerFor(itemRouter, "merge-user");
      const before = await (await getTestDatabase())
        .select()
        .from(userItem)
        .where(eq(userItem.userId, "merge-user"));
      const result = storedAtHome
        ? await api.mergeAllStacks({ storedAtHome: true })
        : await api.mergeStacks({ itemId: "consumable" });
      expect(result.success).toBe(true);
      const database = await getTestDatabase();
      const rows = await database
        .select()
        .from(userItem)
        .where(eq(userItem.userId, "merge-user"));
      expect(
        getInventoryQuantities(before, result.inventoryChanges)?.sort((a, b) =>
          a.id.localeCompare(b.id),
        ),
      ).toEqual(rows.sort((a, b) => a.id.localeCompare(b.id)));
      expect(rows).toHaveLength(2);
      expect(rows.reduce((total, row) => total + row.quantity, 0)).toBe(18);
      expect(rows.find((row) => row.id === "z-high")).toMatchObject({
        quantity: 10,
        level: 15,
        experience: 91,
      });
      // Keepers that take in units take the newest receipt time of the stack giving them up;
      // the cache patch above carries it too.
      expect(rows.find((row) => row.id === "b-middle")).toMatchObject({
        quantity: 8,
        level: 9,
      });
      expect(rows.map((row) => row.receivedAt)).toEqual([
        new Date("2026-03-01T00:00:00Z"),
        new Date("2026-03-01T00:00:00Z"),
      ]);
    },
  );

  it.each([3, 9])(
    "keeps the strongest progression and the star when merging %s starred units",
    async (quantity) => {
      const shared = { userId: "merge-user", itemId: "consumable" };
      await insertUserItems([
        { ...shared, id: "a-starred", quantity, level: 1, isFavorite: true },
        { ...shared, id: "z-high", quantity: 3, level: 15, experience: 91 },
      ]);
      const database = await getTestDatabase();
      const read = () =>
        database.select().from(userItem).where(eq(userItem.userId, "merge-user"));
      const before = await read();
      const api = await callerFor(itemRouter, "merge-user");
      const result = await api.mergeStacks({ itemId: "consumable" });
      expect(result.success).toBe(true);
      const rows = await read();
      // With both stacks left, both hold units of the starred one.
      expect(
        rows.map(({ id, level, experience, isFavorite }) => [
          id,
          level,
          experience,
          isFavorite,
        ]),
      ).toEqual(
        quantity === 3
          ? [["z-high", 15, 91, true]]
          : [
              ["a-starred", 1, 0, true],
              ["z-high", 15, 91, true],
            ],
      );
      expect(getInventoryQuantities(before, result.inventoryChanges)).toEqual(rows);
    },
  );

  it("stars only the player's own stacks, and both halves of a split", async () => {
    stubRateLimitTransport();
    await insertUserItems([
      { id: "own", userId: "merge-user", itemId: "consumable", quantity: 4 },
      { id: "other", userId: "someone", itemId: "consumable", quantity: 4 },
    ]);
    const api = await callerFor(itemRouter, "merge-user");
    const starred = async (id: string) =>
      (await api.setFavorite({ userItemId: id, isFavorite: true })).success;
    const saved = await recordQueries(() => starred("own"));
    expect(saved.result).toBe(true);
    expect(
      saved.statements.filter((statement) => statement.includes("`UserItem`")),
    ).toHaveLength(1);
    expect(await starred("other")).toBe(false);
    await api.splitStack({ userItemId: "own", quantityToKeep: 1 });
    const rows = await (await getTestDatabase()).select().from(userItem);
    expect(
      rows.map((row) => [row.userId, row.quantity, row.isFavorite]).sort(),
    ).toEqual([
      ["merge-user", 1, true],
      ["merge-user", 3, true],
      ["someone", 4, false],
    ]);
  });

  it("accepts a zero-row favorite update only for a matching owned stack", async () => {
    stubRateLimitTransport();
    const own = { userId: "merge-user", itemId: "consumable", isFavorite: true };
    await insertUserItems([
      { ...own, id: "own" },
      { ...own, id: "empty", quantity: 0 },
      { ...own, id: "other", userId: "someone" },
    ]);
    // Drivers that count only changed rows report zero when the value is unchanged.
    const db = aroundStatements(await getTestDatabase(), userItem, async () => ({
      rowsAffected: 0,
    }));
    const api = callerForDatabase(itemRouter, "merge-user", db);
    const save = async (userItemId: string, isFavorite = true) =>
      (await api.setFavorite({ userItemId, isFavorite })).success;
    expect(await save("own")).toBe(true);
    expect(await save("own", false)).toBe(false);
    expect(await save("empty")).toBe(false);
    expect(await save("other")).toBe(false);
  });

  it.each(["split", "merge"] as const)(
    "preserves a star saved just before a %s claim",
    async (action) => {
      stubRateLimitTransport();
      const shared = { userId: "merge-user", itemId: "consumable", quantity: 3 };
      await insertUserItems([
        { ...shared, id: "a" },
        { ...shared, id: "b" },
      ]);
      const db = await getTestDatabase();
      const other = await callerFor(itemRouter, "merge-user");
      const star = async () => {
        const result = await other.setFavorite({ userItemId: "b", isFavorite: true });
        expect(result.success).toBe(true);
      };
      // A merge runs stale-claim recovery before claiming the loaded stacks.
      const raced = beforeStatements(
        db,
        userItem,
        action === "merge" ? [() => {}, star] : [star],
        {
          when: (values) => "quantity" in values,
        },
      );
      const api = callerForDatabase(itemRouter, "merge-user", raced);
      const result =
        action === "merge"
          ? await api.mergeStacks({ itemId: "consumable" })
          : await api.splitStack({ userItemId: "b", quantityToKeep: 1 });
      expect(result.success).toBe(false);
      expect(await db.select().from(userItem).orderBy(userItem.id)).toMatchObject([
        { id: "a", quantity: 3, isFavorite: false },
        { id: "b", quantity: 3, isFavorite: true },
      ]);
    },
  );

  it("withholds no-op merge metadata after recovering a stale claim", async () => {
    await insertUserItems([
      {
        id: "stale",
        userId: "merge-user",
        itemId: "consumable",
        quantity: -3,
        updatedAt: new Date(Date.now() - 60000),
      },
    ]);
    const api = await callerFor(itemRouter, "merge-user"),
      result = await api.mergeStacks({ itemId: "consumable" });
    expect(result.success).toBe(true);
    expect(result.inventoryChanges).toBeUndefined();
    expect((await api.getUserItems()).find((row) => row.id === "stale")?.quantity).toBe(
      3,
    );
  });

  it("keeps different-level gear separate", async () => {
    await insertUserItems([
      { id: "low", userId: "merge-user", itemId: "weapon", quantity: 3, level: 1 },
      { id: "high", userId: "merge-user", itemId: "weapon", quantity: 3, level: 15 },
    ]);
    const api = await callerFor(itemRouter, "merge-user");
    expect(await api.mergeAllStacks({ storedAtHome: false })).toMatchObject({
      success: true,
      message: "Nothing to merge",
    });
    const database = await getTestDatabase();
    const rows = await database
      .select()
      .from(userItem)
      .where(eq(userItem.userId, "merge-user"));
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.quantity)).toEqual([3, 3]);
  });

  it("reports nothing to merge for an empty, unstackable or orphaned inventory", async () => {
    const api = await callerFor(itemRouter, "merge-user");
    const empty = await api.mergeAllStacks({ storedAtHome: false });
    expect(empty).toEqual({
      success: true,
      message: "Nothing to merge",
      inventoryChanges: [],
      userPatch: {},
      userDelta: {},
    } as never);
    await resetTables(item);
    await insertItems([{ id: "single", itemType: "WEAPON", stackSize: 1 }]);
    await insertUserItems([
      { id: "single-a", userId: "merge-user", itemId: "single", quantity: 1 },
      { id: "single-b", userId: "merge-user", itemId: "single", quantity: 1 },
      { id: "orphan-a", userId: "merge-user", itemId: "deleted-item", quantity: 2 },
      { id: "orphan-b", userId: "merge-user", itemId: "deleted-item", quantity: 2 },
    ]);
    expect(await api.mergeAllStacks({ storedAtHome: false })).toEqual(empty);
    expect(await (await getTestDatabase()).select().from(userItem)).toHaveLength(4);
  });

  it("merges every stackable item type in one request and leaves others alone", async () => {
    await insertItems([
      {
        id: "potion",
        name: "Potion",
        itemType: "CONSUMABLE",
        canStack: true,
        stackSize: 10,
      },
    ]);
    await insertUserItems([
      { id: "c1", userId: "merge-user", itemId: "consumable", quantity: 2 },
      { id: "c2", userId: "merge-user", itemId: "consumable", quantity: 2 },
      { id: "p1", userId: "merge-user", itemId: "potion", quantity: 5 },
      { id: "p2", userId: "merge-user", itemId: "potion", quantity: 5 },
      {
        id: "listed",
        userId: "merge-user",
        itemId: "potion",
        quantity: 4,
        isInAuction: true,
      },
    ]);
    const result = await (await callerFor(itemRouter, "merge-user")).mergeAllStacks({
      storedAtHome: false,
    });
    expect(result).toMatchObject({
      success: true,
      message: "Merged stacks for 2 item types",
    });
    const rows = await (await getTestDatabase()).select().from(userItem);
    expect(rows.map((row) => [row.itemId, row.quantity]).sort()).toEqual([
      ["consumable", 4],
      ["potion", 10],
      ["potion", 4],
    ]);
  });

  it("leaves separated card stacks apart while merging other items", async () => {
    await insertItems([
      { id: "card", name: "Card", itemType: "CARD", canStack: true, stackSize: 99 },
    ]);
    await insertUserItems([
      { id: "deck", userId: "merge-user", itemId: "card", quantity: 3 },
      { id: "surplus", userId: "merge-user", itemId: "card", quantity: 3 },
      { id: "c1", userId: "merge-user", itemId: "consumable", quantity: 2 },
      { id: "c2", userId: "merge-user", itemId: "consumable", quantity: 2 },
    ]);
    const result = await (await callerFor(itemRouter, "merge-user")).mergeAllStacks({
      storedAtHome: false,
    });
    expect(result).toMatchObject({
      success: true,
      message: "Merged stacks for 1 item type",
    });
    expect(new Set(result.inventoryChanges?.map((change) => change.itemId))).toEqual(
      new Set(["consumable"]),
    );
    const rows = await (await getTestDatabase()).select().from(userItem);
    expect(rows.map((row) => [row.id, row.quantity]).sort()).toEqual([
      ["c1", 4],
      ["deck", 3],
      ["surplus", 3],
    ]);
  });

  it("lists card stacks in the Items page read but not the shared backpack read", async () => {
    await insertItems([
      { id: "card", name: "Card", itemType: "CARD", canStack: true, stackSize: 99 },
    ]);
    await insertUserItems([
      { id: "deck", userId: "merge-user", itemId: "card", quantity: 3 },
      { id: "c1", userId: "merge-user", itemId: "consumable", quantity: 2 },
    ]);
    const api = await callerFor(itemRouter, "merge-user");
    expect((await api.getUserItems()).map((row) => row.id)).toEqual(["c1"]);
    expect((await api.getUserItemsWithVariants()).map((row) => row.id).sort()).toEqual([
      "c1",
      "deck",
    ]);
  });

  it.each(["ASLEEP", "HOSPITALIZED"] as const)(
    "reports confirmed %s recovery when only one item type merges",
    async (status) => {
      const database = await getTestDatabase();
      await database
        .update(userData)
        .set({
          status,
          curHealth: 1,
          maxHealth: 1000,
          regeneration: 0,
          regenAt: new Date(Date.now() - (HOSPITAL_BASE_HEAL_SECONDS + 5) * 1000),
        })
        .where(eq(userData.userId, "merge-user"));
      await insertUserItems([
        { id: "a1", userId: "merge-user", itemId: "consumable", quantity: 3 },
        { id: "a2", userId: "merge-user", itemId: "consumable", quantity: 3 },
        { id: "b1", userId: "merge-user", itemId: "weapon", quantity: 3 },
        { id: "b2", userId: "merge-user", itemId: "weapon", quantity: 3 },
      ]);
      // Change one group after preload so its atomic claim fails while the other group merges.
      const raced = beforeStatements(database, userItem, [
        async () => {},
        async () => {},
        async () => {
          await database
            .update(userItem)
            .set({ quantity: 4 })
            .where(eq(userItem.id, "a1"));
        },
      ]);
      const result = await callerForDatabase(
        itemRouter,
        "merge-user",
        raced,
      ).mergeAllStacks({ storedAtHome: false });

      expect(result).toMatchObject({
        success: false,
        message: expect.stringContaining("Merged 1 item type"),
        actionNotice: status === "ASLEEP" ? AUTO_WAKE_MESSAGE : AUTO_CHECKOUT_MESSAGE,
      });
      expect(result.inventoryChanges).toBeUndefined();
      expect(
        await database.query.userData.findFirst({
          where: eq(userData.userId, "merge-user"),
        }),
      ).toMatchObject({ status: "AWAKE" });
      const rows = await database
        .select()
        .from(userItem)
        .where(eq(userItem.userId, "merge-user"));
      expect(
        rows
          .filter((row) => row.itemId === "consumable")
          .sort((a, b) => a.id.localeCompare(b.id)),
      ).toMatchObject([
        { id: "a1", quantity: 4 },
        { id: "a2", quantity: 3 },
      ]);
      expect(rows.filter((row) => row.itemId === "weapon")).toMatchObject([
        { quantity: 6 },
      ]);
    },
  );

  it.each([
    ["one stack above the stack size", [25]],
    ["more units than its rows can hold at the stack size", [25, 3]],
  ])("keeps every unit of %s", async (_, quantities) => {
    await insertUserItems(
      quantities.map((quantity, index) => ({
        id: `oversized-${index}`,
        userId: "merge-user",
        itemId: "consumable",
        quantity,
      })),
    );
    const api = await callerFor(itemRouter, "merge-user");
    expect((await api.mergeStacks({ itemId: "consumable" })).success).toBe(true);
    expect(
      (
        await (
          await getTestDatabase()
        )
          .select({ quantity: userItem.quantity })
          .from(userItem)
          .where(eq(userItem.userId, "merge-user"))
      )
        .map((row) => row.quantity)
        .sort((a, b) => b - a),
    ).toEqual(quantities);
  });

  it("keeps a merge that claims first when a second merge claims in the same millisecond", async () => {
    await insertUserItems(
      [3, 3].map((quantity, index) => ({
        id: `twin-${index}`,
        userId: "merge-user",
        itemId: "consumable",
        quantity,
      })),
    );
    // Both merges stamp their claims with the same time.
    setSystemTime(new Date());
    const database = await getTestDatabase();
    const first = await callerFor(itemRouter, "merge-user");
    // The second merge read [3, 3]; the first merge completes after its stale-claim recovery
    // and before its claim.
    const raced = beforeStatements(
      database,
      userItem,
      [
        async () => {},
        async () =>
          expect((await first.mergeStacks({ itemId: "consumable" })).success).toBe(
            true,
          ),
      ],
      { when: (values) => "updatedAt" in values },
    );
    expect(
      (
        await callerForDatabase(itemRouter, "merge-user", raced).mergeStacks({
          itemId: "consumable",
        })
      ).success,
    ).toBe(false);
    expect(
      (
        await database
          .select({ quantity: userItem.quantity })
          .from(userItem)
          .where(eq(userItem.userId, "merge-user"))
      )
        .map((row) => row.quantity)
        .filter((quantity) => quantity > 0),
    ).toEqual([6]);
  });

  it("keeps another merge's published stack when its publish affects no rows", async () => {
    await insertUserItems(
      [3, 3].map((quantity, index) => ({
        id: `twin-${index}`,
        userId: "merge-user",
        itemId: "consumable",
        quantity,
      })),
    );
    setSystemTime(new Date());
    const database = await getTestDatabase();
    const ready = deferred<void>();
    const resume = deferred<void>();
    // Hold a stale reader before its claim, then let it restore the active merge's
    // negatives. A third merge can publish before that active merge sends its publish.
    const staleReader = beforeStatements(
      database,
      userItem,
      [
        async () => {},
        async () => {
          ready.resolve();
          await resume.promise;
        },
      ],
      { when: (values) => "updatedAt" in values },
    );
    const staleMerge = callerForDatabase(
      itemRouter,
      "merge-user",
      staleReader,
    ).mergeStacks({ itemId: "consumable" });
    await ready.promise;
    const raced = beforeStatements(
      database,
      userItem,
      [
        async () => {},
        async () => {},
        async () => {
          resume.resolve();
          expect((await staleMerge).success).toBe(false);
          const api = await callerFor(itemRouter, "merge-user");
          expect((await api.mergeStacks({ itemId: "consumable" })).success).toBe(true);
        },
      ],
      { operations: ["update"] },
    );
    expect(
      (
        await callerForDatabase(itemRouter, "merge-user", raced).mergeStacks({
          itemId: "consumable",
        })
      ).success,
    ).toBe(false);
    expect(
      await database
        .select({ quantity: userItem.quantity })
        .from(userItem)
        .where(eq(userItem.userId, "merge-user")),
    ).toEqual([{ quantity: 6 }]);
  }, 30000);

  it("rejects a receipt changed after preload even when its quantity returns to the snapshot", async () => {
    const oldest = new Date("2026-01-01T00:00:00Z");
    const newest = new Date("2026-03-01T00:00:00Z");
    await insertUserItems([
      {
        id: "a",
        userId: "merge-user",
        itemId: "consumable",
        quantity: 2,
        receivedAt: oldest,
      },
      {
        id: "b",
        userId: "merge-user",
        itemId: "consumable",
        quantity: 1,
        receivedAt: new Date("2026-02-01T00:00:00Z"),
      },
    ]);
    const database = await getTestDatabase();
    const raced = beforeStatements(
      database,
      userItem,
      [
        () => {},
        async () => {
          // A split and a receipt restore the quantity while replacing the loaded receipt.
          await database
            .update(userItem)
            .set({ quantity: 1 })
            .where(eq(userItem.id, "a"));
          await database
            .update(userItem)
            .set({ quantity: 2, receivedAt: newest, updatedAt: new Date() })
            .where(eq(userItem.id, "a"));
        },
      ],
      { when: (values) => "quantity" in values && "updatedAt" in values },
    );
    const result = await callerForDatabase(itemRouter, "merge-user", raced).mergeStacks(
      {
        itemId: "consumable",
      },
    );
    expect(result.success).toBe(false);
    const rows = await database.select().from(userItem).orderBy(userItem.id);
    expect(rows).toMatchObject([
      { id: "a", quantity: 2, receivedAt: newest },
      { id: "b", quantity: 1, receivedAt: new Date("2026-02-01T00:00:00Z") },
    ]);
  });

  it("restores receipt times and stars with quantities when a publish falls short", async () => {
    const oldest = new Date("2026-01-01T00:00:00Z");
    const newest = new Date("2026-02-01T00:00:00Z");
    await insertUserItems([
      {
        id: "a",
        userId: "merge-user",
        itemId: "consumable",
        quantity: 3,
        receivedAt: oldest,
      },
      {
        id: "b",
        userId: "merge-user",
        itemId: "consumable",
        quantity: 3,
        receivedAt: newest,
        isFavorite: true,
      },
    ]);
    const database = await getTestDatabase();
    // Before the publish, another writer changes the claimed row "b", so only "a" publishes.
    const raced = beforeStatements(
      database,
      userItem,
      [
        () =>
          database.update(userItem).set({ quantity: -2 }).where(eq(userItem.id, "b")),
      ],
      { when: (values) => "receivedAt" in values },
    );
    expect(
      (
        await callerForDatabase(itemRouter, "merge-user", raced).mergeStacks({
          itemId: "consumable",
        })
      ).success,
    ).toBe(false);
    const [kept] = await database.select().from(userItem).where(eq(userItem.id, "a"));
    expect([kept?.quantity, kept?.receivedAt, kept?.isFavorite]).toEqual([
      3,
      oldest,
      false,
    ]);
  });

  it("merges a stack above the stack size when the total exactly fills the rows", async () => {
    await insertUserItems(
      [25, 3, 1].map((quantity, index) => ({
        id: `fitting-${index}`,
        userId: "merge-user",
        itemId: "consumable",
        quantity,
      })),
    );
    const api = await callerFor(itemRouter, "merge-user");
    expect(await api.mergeStacks({ itemId: "consumable" })).toMatchObject({
      success: true,
    });
    expect(
      (
        await (
          await getTestDatabase()
        )
          .select({ quantity: userItem.quantity })
          .from(userItem)
          .where(eq(userItem.userId, "merge-user"))
      )
        .map((row) => row.quantity)
        .filter((quantity) => quantity > 0)
        .sort((a, b) => b - a),
    ).toEqual([10, 10, 9]);
  });
});
