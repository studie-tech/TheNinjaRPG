import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { item, userData } from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import {
  DEFAULT_FURNITURE_DATA,
  FURNITURE_ITEM_DEFAULTS,
} from "@/validators/itemFurniture";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const staffId = "item-creator";
const playerId = "item-player";

describeWithDatabase("item.create", () => {
  beforeEach(async () => {
    await resetTables(item, userData);
    await insertUsers([
      { userId: staffId, username: "ItemCreator", role: "CONTENT-ADMIN" },
      { userId: playerId, username: "ItemPlayer", role: "USER" },
    ]);
  });

  it("creates hidden furniture with the furniture defaults and no effects", async () => {
    const result = await (await callerFor(itemRouter, staffId)).create({
      type: "FURNITURE",
    });
    expect(result.success).toBe(true);
    const created = await (await getTestDatabase()).query.item.findFirst({
      where: eq(item.id, result.message),
    });
    expect(created).toMatchObject({
      itemType: "FURNITURE",
      hidden: true,
      effects: [],
      furnitureData: DEFAULT_FURNITURE_DATA,
      inShop: false,
      cost: 0,
      repsCost: 0,
      seichiSilverCost: 0,
      slot: FURNITURE_ITEM_DEFAULTS.slot,
      target: FURNITURE_ITEM_DEFAULTS.target,
    });
  });

  it("rejects players without content permissions and writes nothing", async () => {
    const result = await (await callerFor(itemRouter, playerId)).create({
      type: "WEAPON",
    });
    expect(result).toEqual({ success: false, message: "Not allowed to create item" });
    expect(await (await getTestDatabase()).query.item.findMany()).toHaveLength(0);
  });

  it("clones the same long-named item concurrently without a name collision", async () => {
    const caller = await callerFor(itemRouter, staffId);
    const database = await getTestDatabase();
    const source = await caller.create({ type: "WEAPON" });
    const name = "a".repeat(191);
    await database.update(item).set({ name }).where(eq(item.id, source.message));
    const copies = await Promise.all([
      caller.clone({ id: source.message }),
      caller.clone({ id: source.message }),
    ]);
    for (const copy of copies) {
      expect(copy.success).toBe(true);
      const saved = await database.query.item.findFirst({
        where: eq(item.id, copy.message),
      });
      expect(saved?.name).toHaveLength(191);
      expect(saved?.name).toEndWith(` - copy ${copy.message}`);
      expect(saved?.hidden).toBe(true);
    }
    expect(copies[0]!.message).not.toBe(copies[1]!.message);
    expect(await database.query.item.findMany()).toHaveLength(3);
  });
});
