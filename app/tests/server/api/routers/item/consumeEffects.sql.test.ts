import { beforeEach, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { REGEN_SECONDS } from "@/drizzle/constants";
import {
  actionLog,
  bloodline,
  bloodlineRolls,
  item,
  itemHistory,
  sageMode,
  sageModeRolls,
  userData,
  userItem,
} from "@/drizzle/schema";
import { itemRouter } from "@/server/api/routers/item";
import { HealTag, RollRandomBloodline, RollRandomSageMode } from "@/validators/combat";
import { insertItems, insertUserItems, insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "consume-effects-player";
const consumable = {
  itemType: "CONSUMABLE",
  target: "SELF",
  method: "SINGLE",
  destroyOnUse: true,
  preventBattleUsage: true,
} as const;

/** Stored effects are raw JSON, so these reach the router without the tag defaults. */
const stored = (effect: Record<string, unknown>) => effect as never;

const consumeWith = async (effects: unknown[], trackHistory = false) => {
  await insertItems([
    { id: "consumable", ...consumable, trackHistory, effects: effects as never },
  ]);
  await insertUserItems([{ id: "carried", userId, itemId: "consumable", quantity: 1 }]);
  const api = await callerFor(itemRouter, userId);
  return api.consume({ userItemId: "carried" });
};

const savedUser = async () => {
  const db = await getTestDatabase();
  return (await db.query.userData.findFirst({ where: eq(userData.userId, userId) }))!;
};

const carriedStacks = async () => (await getTestDatabase()).select().from(userItem);

describeWithDatabase("item.consume effect planning", () => {
  beforeEach(async () => {
    await resetTables(
      actionLog,
      bloodlineRolls,
      sageModeRolls,
      bloodline,
      sageMode,
      userItem,
      item,
      itemHistory,
      userData,
    );
    await insertUsers([
      {
        userId,
        username: "ConsumeEffects",
        rank: "JONIN",
        status: "AWAKE",
        regeneration: 0,
        curHealth: 10,
        maxHealth: 200,
        curChakra: 10,
        maxChakra: 33,
        curStamina: 10,
        maxStamina: 100,
      },
    ]);
  });

  describe("heals", () => {
    it("heals a percentage of the maximum and reports the rounded-up gain", async () => {
      const result = await consumeWith([
        HealTag.parse({
          power: 50,
          calculation: "percentage",
          poolsAffected: ["Chakra"],
        }),
      ]);
      expect(result.notifications).toEqual(["You healed 17 CP"]);
      // The pool column is an integer: 26.5 stores as 27.
      expect((await savedUser()).curChakra).toBe(27);
    });

    it("caps each pool at its maximum", async () => {
      const result = await consumeWith([
        HealTag.parse({
          power: 150,
          calculation: "static",
          poolsAffected: ["Stamina", "Health"],
        }),
      ]);
      expect(result.notifications).toEqual(["You healed 90 SP", "You healed 150 HP"]);
      expect(await savedUser()).toMatchObject({
        curStamina: 100,
        curHealth: 160,
        curChakra: 10,
      });
    });

    it("treats a stored effect without a calculation as a flat heal", async () => {
      const result = await consumeWith([
        stored({ type: "heal", power: 25, poolsAffected: ["Health"] }),
      ]);
      expect(result.notifications).toEqual(["You healed 25 HP"]);
      expect((await savedUser()).curHealth).toBe(35);
    });

    it("heals health when a stored effect names no pools", async () => {
      const result = await consumeWith([
        stored({ type: "heal", power: 10, calculation: "percentage" }),
      ]);
      expect(result.notifications).toEqual(["You healed 20 HP"]);
      expect((await savedUser()).curHealth).toBe(30);
    });

    it("computes repeated heals from the snapshot and reports each against the one before", async () => {
      const result = await consumeWith([
        HealTag.parse({ power: 30, calculation: "static", poolsAffected: ["Health"] }),
        HealTag.parse({ power: 10, calculation: "static", poolsAffected: ["Health"] }),
      ]);
      expect(result.notifications).toEqual(["You healed 30 HP", "You healed -20 HP"]);
      expect((await savedUser()).curHealth).toBe(20);
    });

    it("rejects a stored pool outside the tag before consuming the item", async () => {
      await expect(
        consumeWith([stored({ type: "heal", power: 10, poolsAffected: ["Energy"] })]),
      ).rejects.toThrow();
      expect(await carriedStacks()).toHaveLength(1);
    });
  });

  describe("prepared PvP healing", () => {
    const settlement = new Date("2026-01-02T03:04:05.000Z");
    const prepare = async () => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ stealthCooldownAt: settlement })
        .where(eq(userData.userId, userId));
      await insertItems([
        {
          id: "potion",
          ...consumable,
          updatedAt: settlement,
          effects: [HealTag.parse({ power: 25, calculation: "static" })],
        },
      ]);
      await insertUserItems([
        { id: "first", userId, itemId: "potion", equipped: "ITEM_1", quantity: 2 },
        { id: "second", userId, itemId: "potion", equipped: "ITEM_2", quantity: 2 },
      ]);
      return {
        userItemId: "first",
        preparedHealing: {
          settlement,
          slot: "ITEM_1" as const,
          quantity: 2,
          itemUpdatedAt: settlement,
        },
      };
    };

    it("debits the named stack once and rejects a repeat against the same quantity", async () => {
      const input = await prepare();
      const api = await callerFor(itemRouter, userId);
      const result = await api.consume(input);
      expect(result.success, result.message).toBe(true);
      expect(result.notifications).toEqual(["You healed 25 HP"]);
      expect((await api.consume(input)).success).toBe(false);
      expect((await savedUser()).curHealth).toBe(35);
      expect(await carriedStacks()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "first", quantity: 1 }),
          expect.objectContaining({ id: "second", quantity: 2 }),
        ]),
      );
    });

    it("keeps the stack when full health, a new activity or a different settlement makes the result stale", async () => {
      const input = await prepare();
      const db = await getTestDatabase();
      const api = await callerFor(itemRouter, userId);
      await db
        .update(userData)
        .set({ curHealth: 200 })
        .where(eq(userData.userId, userId));
      expect((await api.consume(input)).success).toBe(false);
      await db
        .update(userData)
        .set({ curHealth: 10, status: "BATTLE", battleId: "next" })
        .where(eq(userData.userId, userId));
      expect((await api.consume(input)).success).toBe(false);
      await db
        .update(userData)
        .set({ status: "AWAKE", battleId: null, stealthCooldownAt: new Date() })
        .where(eq(userData.userId, userId));
      expect((await api.consume(input)).success).toBe(false);
      expect((await savedUser()).curHealth).toBe(10);
      expect((await carriedStacks()).map((row) => row.quantity)).toEqual([2, 2]);
    });

    it.each([
      { curHealth: 170, healed: 25, storedHealth: 195 },
      { curHealth: 190, healed: 5, storedHealth: 200 },
    ])(
      "counts queued regeneration for healing feedback and repeat use at %j",
      async ({ curHealth, healed, storedHealth }) => {
        const input = await prepare();
        const db = await getTestDatabase();
        const api = await callerFor(itemRouter, userId);
        const regenAt = new Date(Date.now() - 1.5 * REGEN_SECONDS * 1000);
        await db
          .update(userData)
          .set({
            curHealth,
            regeneration: 5,
            regenAt,
            energyQueueHead: 0,
            energyQueueTail: 1,
          })
          .where(eq(userData.userId, userId));
        const first = await api.consume(input);
        expect(first.success).toBe(true);
        expect(first.notifications).toEqual([`You healed ${healed} HP`]);
        const second = await api.consume({
          ...input,
          preparedHealing: { ...input.preparedHealing, quantity: 1 },
        });
        expect(second.success).toBe(false);
        expect(await savedUser()).toMatchObject({ curHealth: storedHealth, regenAt });
        expect(await carriedStacks()).toContainEqual(
          expect.objectContaining({ id: "first", quantity: 1 }),
        );
      },
    );

    it("atomically rejects a move out of the prepared slot after validation", async () => {
      const input = await prepare();
      const db = await getTestDatabase();
      const interleaved = beforeStatements(
        db,
        userItem,
        [
          () =>
            db
              .update(userItem)
              .set({ equipped: "NONE" })
              .where(eq(userItem.id, input.userItemId)),
        ],
        { operations: ["execute"] },
      );
      const api = callerForDatabase(itemRouter, userId, interleaved);
      expect((await api.consume(input)).success).toBe(false);
      expect((await savedUser()).curHealth).toBe(10);
      expect(await carriedStacks()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "first", equipped: "NONE", quantity: 2 }),
        ]),
      );
    });
  });

  describe("passive regeneration", () => {
    const regenAt = () => new Date(Date.now() - 10.5 * REGEN_SECONDS * 1000);
    const setRegeneration = async (values: Partial<typeof userData.$inferInsert>) =>
      (await getTestDatabase())
        .update(userData)
        .set({ regeneration: 5, curEnergy: 10, ...values })
        .where(eq(userData.userId, userId));

    it("heals the regenerated pools and settles the ticks in the consumption claim", async () => {
      const lastRegen = regenAt();
      await setRegeneration({ regenAt: lastRegen });
      const result = await consumeWith([
        HealTag.parse({ power: 25, calculation: "static", poolsAffected: ["Health"] }),
      ]);
      expect(result.notifications).toEqual(["You healed 25 HP"]);
      const saved = await savedUser();
      // Every pool gained the same ten ticks; Chakra and Stamina did not cap.
      const gain = saved.curStamina - 10;
      expect(gain).toBeGreaterThan(0);
      expect(saved.curChakra).toBe(Math.min(10 + gain, 33));
      expect(saved.curHealth).toBe(10 + gain + 25);
      expect(saved.curEnergy).toBe(Math.min(10 + gain, saved.maxEnergy));
      expect(saved.regenAt.getTime()).toBe(
        lastRegen.getTime() + 10 * REGEN_SECONDS * 1000,
      );
      expect(result.userPatch).toMatchObject({
        curHealth: saved.curHealth,
        curStamina: saved.curStamina,
        regenAt: saved.regenAt,
      });
    });

    it("leaves the account untouched when the item is missing", async () => {
      const lastRegen = regenAt();
      await setRegeneration({ regenAt: lastRegen });
      const before = await savedUser();
      const api = await callerFor(itemRouter, userId);
      expect(await api.consume({ userItemId: "missing" })).toMatchObject({
        success: false,
        message: "User item not found",
      });
      expect(await savedUser()).toEqual(before);
    });

    it("defers regeneration to queued Energy training", async () => {
      const lastRegen = regenAt();
      await setRegeneration({
        regenAt: lastRegen,
        energyQueueHead: 0,
        energyQueueTail: 1,
      });
      const result = await consumeWith([
        HealTag.parse({ power: 25, calculation: "static", poolsAffected: ["Health"] }),
      ]);
      expect(result.success).toBe(true);
      const saved = await savedUser();
      expect(saved).toMatchObject({ curHealth: 35, curStamina: 10, curEnergy: 10 });
      expect(saved.regenAt.getTime()).toBe(lastRegen.getTime());
    });
  });

  describe("bloodline rolls", () => {
    const insertBloodlines = async (...ranks: ("S" | "A" | "B" | "C" | "D")[]) =>
      (await getTestDatabase()).insert(bloodline).values(
        ranks.map((rank) => ({
          id: `bloodline-${rank}`,
          name: `Bloodline ${rank}`,
          image: "https://example.com/bloodline.webp",
          description: "A bloodline",
          rank,
          effects: [],
        })),
      );

    it("rejects before consuming when any rolled rank has an empty pool", async () => {
      await insertBloodlines("A");
      const result = await consumeWith([
        RollRandomBloodline.parse({ rank: "A", power: 100 }),
        RollRandomBloodline.parse({ rank: "B", power: 100 }),
      ]);
      expect(result).toMatchObject({
        success: false,
        message: "No bloodline is available to roll",
      });
      expect(await carriedStacks()).toHaveLength(1);
    });

    it("rejects a stored roll without a rank before consuming", async () => {
      await insertBloodlines("D");
      const result = await consumeWith([stored({ type: "rollbloodline", power: 100 })]);
      expect(result).toMatchObject({
        success: false,
        message: "No bloodline is available to roll",
      });
      expect(await carriedStacks()).toHaveLength(1);
    });

    it("draws each roll from its own rank", async () => {
      await insertBloodlines("A", "B");
      const result = await consumeWith([
        RollRandomBloodline.parse({ rank: "A", power: 100 }),
        RollRandomBloodline.parse({ rank: "B", power: 100 }),
      ]);
      expect(result.notifications).toEqual([
        "You rolled a new bloodline: Bloodline A. ",
        "You rolled a new bloodline: Bloodline B. ",
      ]);
      expect((await savedUser()).bloodlineId).toBe("bloodline-B");
      const rolls = await (await getTestDatabase()).select().from(bloodlineRolls);
      expect(rolls.map((roll) => roll.bloodlineId).sort()).toEqual([
        "bloodline-A",
        "bloodline-B",
      ]);
      expect(await carriedStacks()).toHaveLength(0);
    });

    it("records a failed roll against the goal rank", async () => {
      await insertBloodlines("A");
      const result = await consumeWith(
        [RollRandomBloodline.parse({ rank: "A", power: 0 })],
        true,
      );
      expect(result.notifications).toEqual([
        "You rolled for a new bloodline, but none was found. ",
      ]);
      expect((await savedUser()).bloodlineId).toBeNull();
      const rolls = await (await getTestDatabase()).select().from(bloodlineRolls);
      expect(rolls).toMatchObject([{ goal: "A", bloodlineId: null }]);
      const api = await callerFor(itemRouter, userId);
      expect((await api.consume({ userItemId: "carried" })).success).toBe(false);
      expect(await (await getTestDatabase()).select().from(itemHistory)).toMatchObject([
        {
          userId,
          itemId: "consumable",
          kind: "CONSUME",
          quantity: 1,
          detail: result.notifications?.[0],
          referenceId: "carried",
        },
      ]);
    });
  });

  describe("sage mode rolls", () => {
    const insertSageModes = async (...ids: string[]) =>
      (await getTestDatabase()).insert(sageMode).values(
        ids.map((id) => ({
          id,
          name: `Sage ${id}`,
          image: "https://example.com/sage.webp",
          description: "A sage mode",
          level: 1,
        })) as never,
      );

    it("rejects before consuming when no mode can be rolled", async () => {
      const result = await consumeWith([RollRandomSageMode.parse({ power: 100 })]);
      expect(result).toMatchObject({
        success: false,
        message: "No sage mode is available to roll",
      });
      expect(await carriedStacks()).toHaveLength(1);
    });

    it("excludes a mode the player has already rolled from the pool", async () => {
      await insertSageModes("rolled");
      await (await getTestDatabase())
        .insert(sageModeRolls)
        .values({ id: "history", userId, sageModeId: "rolled", used: 1 } as never);
      const result = await consumeWith([RollRandomSageMode.parse({ power: 100 })]);
      expect(result).toMatchObject({
        success: false,
        message: "No sage mode is available to roll",
      });
    });

    it("grants the first successful roll and stops a second effect replacing it", async () => {
      await insertSageModes("granted");
      const result = await consumeWith([
        RollRandomSageMode.parse({ power: 100 }),
        RollRandomSageMode.parse({ power: 100 }),
      ]);
      expect(result.notifications).toEqual([
        "You rolled a new sage mode: Sage granted. ",
        "You already channel a sage mode; the natural energies find no room for another. ",
      ]);
      expect((await savedUser()).sageModeId).toBe("granted");
      expect(await (await getTestDatabase()).select().from(sageModeRolls)).toHaveLength(
        1,
      );
    });

    it("lets a later effect roll again after a failed roll", async () => {
      await insertSageModes("granted");
      const result = await consumeWith([
        RollRandomSageMode.parse({ power: 0 }),
        RollRandomSageMode.parse({ power: 100 }),
      ]);
      expect(result.notifications).toEqual([
        "You rolled for a new sage mode, but none was found. ",
        "You rolled a new sage mode: Sage granted. ",
      ]);
      expect((await savedUser()).sageModeId).toBe("granted");
    });

    it("skips the pool check for a player who already channels a mode", async () => {
      await (await getTestDatabase())
        .update(userData)
        .set({ sageModeId: "owned" })
        .where(eq(userData.userId, userId));
      const result = await consumeWith([
        RollRandomSageMode.parse({ power: 100 }),
        HealTag.parse({ power: 5, calculation: "static", poolsAffected: ["Health"] }),
      ]);
      expect(result.notifications).toEqual([
        "You already channel a sage mode; the natural energies find no room for another. ",
        "You healed 5 HP",
      ]);
      expect((await savedUser()).sageModeId).toBe("owned");
    });
  });
});
