import { beforeEach, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import type { ItemSlot } from "@/drizzle/constants";
import { item, userData, userItem } from "@/drizzle/schema";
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
    await resetTables(userItem, item, userData);
    await insertUsers([
      { userId: "six", username: "six" },
      { userId: "ring-last", username: "ring-last" },
      { userId: "five", username: "five" },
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
});
