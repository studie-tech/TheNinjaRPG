import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  PET_COLLECTION_SLOT_COST,
  PET_MAX_COLLECTION_SLOTS,
} from "@/drizzle/constants";
import {
  actionLog,
  item,
  userData,
  userItem,
  userItemImbuement,
  userVote,
} from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import { petsRouter } from "@/server/api/routers/pets";
import { IncreasePetSlots, NonCombatConsumeRewardTag } from "@/validators/combat";
import { insertItems, insertUserItems, insertUsers } from "../../../setup/factories";
import { beforeStatements } from "../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "slot-owner";
const readUser = async () =>
  (await getTestDatabase()).query.userData.findFirst({
    where: eq(userData.userId, userId),
  });
const readScroll = async () =>
  (await getTestDatabase()).query.userItem.findFirst({
    where: eq(userItem.id, "owned-scroll"),
  });

describeWithDatabase("purchased and consumed pet slots", () => {
  beforeEach(async () => {
    await resetTables(actionLog, userItemImbuement, userItem, item, userVote, userData);
    await insertUsers([
      {
        userId,
        level: 50,
        rank: "JONIN",
        status: "AWAKE",
        isOutlaw: true,
        reputationPoints: PET_COLLECTION_SLOT_COST * 3,
        petSlots: PET_MAX_COLLECTION_SLOTS - 2,
      },
    ]);
    await insertItems([
      {
        id: "slot-scroll",
        name: "Slot scroll",
        itemType: "CONSUMABLE",
        target: "SELF",
        method: "SINGLE",
        preventBattleUsage: true,
        destroyOnUse: true,
        effects: [IncreasePetSlots.parse({ power: 1 })],
      },
    ]);
    await insertUserItems([
      { id: "owned-scroll", itemId: "slot-scroll", userId, quantity: 3 },
    ]);
  });

  it.each(["purchase first", "consume first"])(
    "shares the cap in either order: %s",
    async (order) => {
      const market = await callerFor(petsRouter, userId);
      const items = await callerFor(itemRouter, userId);
      if (order === "purchase first") {
        expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(
          true,
        );
        expect((await items.consume({ userItemId: "owned-scroll" })).success).toBe(
          true,
        );
      } else {
        expect((await items.consume({ userItemId: "owned-scroll" })).success).toBe(
          true,
        );
        expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(
          true,
        );
      }
      expect((await readUser())?.petSlots).toBe(PET_MAX_COLLECTION_SLOTS);
      expect(await items.consume({ userItemId: "owned-scroll" })).toMatchObject({
        success: false,
        message: expect.stringContaining(
          "maximum of 6 permanent companion collection slots",
        ),
      });
      expect((await readScroll())?.quantity).toBe(2);
      expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(false);
    },
  );

  it("retains the item and all sibling rewards after two purchases", async () => {
    const db = await getTestDatabase();
    const market = await callerFor(petsRouter, userId);
    expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(true);
    expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(true);
    await db
      .update(item)
      .set({
        effects: [
          IncreasePetSlots.parse({}),
          NonCombatConsumeRewardTag.parse({ reward_money: 100 }),
        ],
      })
      .where(eq(item.id, "slot-scroll"));
    const before = await readUser();
    expect(
      await (await callerFor(itemRouter, userId)).consume({
        userItemId: "owned-scroll",
      }),
    ).toMatchObject({ success: false, message: expect.stringContaining("maximum") });
    expect((await readUser())?.money).toBe(before?.money);
    expect((await readScroll())?.quantity).toBe(3);
  });

  it("checks the total grant and rejects partial capacity", async () => {
    const db = await getTestDatabase();
    await db
      .update(item)
      .set({ effects: [IncreasePetSlots.parse({}), IncreasePetSlots.parse({})] })
      .where(eq(item.id, "slot-scroll"));
    await db
      .update(userData)
      .set({ petSlots: PET_MAX_COLLECTION_SLOTS - 1 })
      .where(eq(userData.userId, userId));
    const items = await callerFor(itemRouter, userId);
    expect((await items.consume({ userItemId: "owned-scroll" })).success).toBe(false);
    expect((await readScroll())?.quantity).toBe(3);
    await db
      .update(userData)
      .set({ petSlots: PET_MAX_COLLECTION_SLOTS - 2 })
      .where(eq(userData.userId, userId));
    expect((await items.consume({ userItemId: "owned-scroll" })).success).toBe(true);
    expect((await readUser())?.petSlots).toBe(PET_MAX_COLLECTION_SLOTS);
    expect((await readScroll())?.quantity).toBe(2);
  });

  it("retains the item when a purchase fills the final slot after consumption preloads", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ petSlots: PET_MAX_COLLECTION_SLOTS - 1 })
      .where(eq(userData.userId, userId));
    const market = await callerFor(petsRouter, userId);
    const client = beforeStatements(db, userItem, [
      async () => {
        expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(
          true,
        );
      },
    ]);
    expect(
      await callerForDatabase(itemRouter, userId, client).consume({
        userItemId: "owned-scroll",
      }),
    ).toMatchObject({
      success: false,
      message: expect.stringContaining("Your item was not consumed"),
    });
    expect((await readUser())?.petSlots).toBe(PET_MAX_COLLECTION_SLOTS);
    expect((await readScroll())?.quantity).toBe(3);
  });

  it("retries safely when a purchase advances the account snapshot", async () => {
    const db = await getTestDatabase();
    const market = await callerFor(petsRouter, userId);
    const client = beforeStatements(db, userItem, [
      async () => {
        expect((await market.unlockSlot({ currency: "REPUTATION" })).success).toBe(
          true,
        );
      },
    ]);
    expect(
      (
        await callerForDatabase(itemRouter, userId, client).consume({
          userItemId: "owned-scroll",
        })
      ).success,
    ).toBe(false);
    expect((await readUser())?.petSlots).toBe(PET_MAX_COLLECTION_SLOTS - 1);
    expect((await readScroll())?.quantity).toBe(3);
    expect(
      (
        await (
          await callerFor(itemRouter, userId)
        ).consume({
          userItemId: "owned-scroll",
        })
      ).success,
    ).toBe(true);
    expect((await readUser())?.petSlots).toBe(PET_MAX_COLLECTION_SLOTS);
    expect((await readScroll())?.quantity).toBe(2);
  });

  it("grants only the last remaining slot when consumptions race", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ petSlots: PET_MAX_COLLECTION_SLOTS - 1 })
      .where(eq(userData.userId, userId));
    const items = await callerFor(itemRouter, userId);
    // Let the competing consumption finish after this request has preloaded its
    // account and stack, so the test exercises the stale claim deterministically.
    const client = beforeStatements(db, userItem, [
      async () => {
        expect((await items.consume({ userItemId: "owned-scroll" })).success).toBe(
          true,
        );
      },
    ]);
    const result = await callerForDatabase(itemRouter, userId, client).consume({
      userItemId: "owned-scroll",
    });
    expect(result.success).toBe(false);
    expect((await readUser())?.petSlots).toBe(PET_MAX_COLLECTION_SLOTS);
    expect((await readScroll())?.quantity).toBe(2);
  });
  it("keeps federal bonus slots separate from permanent consumable capacity", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ federalStatus: "GOLD", petSlots: 5 })
      .where(eq(userData.userId, userId));
    const caller = await callerFor(itemRouter, userId);
    expect(await caller.consume({ userItemId: "owned-scroll" })).toMatchObject({
      success: true,
      petSlotsChanged: true,
    });
    expect(await (await callerFor(petsRouter, userId)).getPet()).toMatchObject({
      permanentSlots: 6,
      bonusSlots: 3,
      slots: 9,
    });
    expect((await caller.consume({ userItemId: "owned-scroll" })).success).toBe(false);
    expect((await readScroll())?.quantity).toBe(2);
  });
});
