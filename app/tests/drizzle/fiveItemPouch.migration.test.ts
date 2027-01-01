import { beforeEach, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import type { ItemSlot } from "@/drizzle/constants";
import { item, itemLoadout, userData, userItem } from "@/drizzle/schema";
import { insertItems, insertUserItems, insertUsers } from "../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  runRawSql,
} from "../setup/testDatabase";

const migrations = new URL("../../drizzle/migrations/", import.meta.url);
/** The migration that takes off a sixth pouch item, found by its opening comment. */
const migration = (
  await Promise.all(
    (
      await readdir(migrations)
    )
      .filter((name) => name.endsWith(".sql"))
      .map((name) => readFile(new URL(name, migrations), "utf8")),
  )
).find((sql) => sql.startsWith("-- The battle pouch holds five items")) as string;

/** Six worn ITEM slots: a letter per slot, `a` for the accessory and `p` for a potion. */
const worn = (userId: string, kinds: string) =>
  [...kinds].map((kind, index) => ({
    id: `${userId}-${index + 1}`,
    userId,
    itemId: kind === "a" ? "ring" : "potion",
    equipped: `ITEM_${index + 1}`,
  }));

const slotsOf = async (userId: string) =>
  (await (await getTestDatabase()).query.userItem.findMany())
    .filter((row) => row.userId === userId)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((row) => row.equipped);

describeWithDatabase("five-item battle pouch migration", () => {
  beforeEach(async () => {
    await resetTables(itemLoadout, userItem, item, userData);
    await insertUsers([
      { userId: "six", username: "six", itemLoadout: "six-active" },
      { userId: "ring-last", username: "ring-last" },
      { userId: "five", username: "five", itemLoadout: "five-active" },
      { userId: "ai", username: "ai", isAi: true },
    ]);
    await insertItems([
      { id: "potion", itemType: "CONSUMABLE" },
      { id: "ring", itemType: "ACCESSORY" },
      { id: "helmet", itemType: "ARMOR", slot: "HEAD" },
    ]);
    await insertUserItems([
      ...worn("six", "pppppp"),
      { id: "six-7", userId: "six", itemId: "helmet", equipped: "HEAD" },
      ...worn("ring-last", "pppppa"),
      ...worn("five", "ppppp"),
      ...worn("ai", "pppppp"),
    ] as never);
  });

  it("takes off the last of six pouch items and nothing else, however often it runs", async () => {
    for (let run = 0; run < 2; run++) {
      await runRawSql(migration);
      const five: ItemSlot[] = ["ITEM_1", "ITEM_2", "ITEM_3", "ITEM_4", "ITEM_5"];
      expect(await slotsOf("six")).toEqual([...five, "NONE", "HEAD"]);
      expect(await slotsOf("ring-last")).toEqual([...five, "ITEM_6"]);
      expect(await slotsOf("five")).toEqual(five);
      expect(await slotsOf("ai")).toEqual([...five, "ITEM_6"]);
    }
  });

  it("leaves the gear as it was worn in the active loadout, for the Items page to name", async () => {
    const db = await getTestDatabase();
    const loadout = (id: string, userId: string) => ({
      id,
      userId,
      itemData: [],
      hotkeys: {},
    });
    await db
      .insert(itemLoadout)
      .values([
        loadout("six-active", "six"),
        loadout("six-other", "six"),
        loadout("five-active", "five"),
      ]);
    for (let run = 0; run < 2; run++) await runRawSql(migration);
    const saved = Object.fromEntries(
      (await db.query.itemLoadout.findMany()).map((row) => [row.id, row.itemData]),
    );
    expect(saved["six-active"]).toHaveLength(7);
    expect(saved["six-active"]).toContainEqual({
      userItemId: "six-6",
      itemId: "potion",
      slot: "ITEM_6",
    });
    expect(saved["six-other"]).toEqual([]);
    expect(saved["five-active"]).toEqual([]);
  });
});
