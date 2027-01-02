import { expect, it } from "bun:test";
import {
  getSupplyRequestInventoryUpdate,
  getSupplyRequestUserUpdate,
  getTaskRollUserUpdate,
} from "@/deltas/supplyRequest";
import {
  CRAFTING_REQUIRED_EXP,
  DURABILITY_MAX_DEFAULT,
  type ItemRarity,
  type ItemType,
  ItemTypes,
  SUPPLY_REQUEST_DAILY_LIMIT,
} from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";
import { getProfessionTaskOffer } from "@/libs/professionTask";
import {
  getSupplyRequestReward,
  isSupplyStackAvailable,
  matchesSupplyProfession,
  supplyRequestBlockMessage,
} from "@/libs/supplyRequest";

const today = new Date("2026-12-31T12:00:00Z");
const craft = (id: string, itemType: ItemType, rarity: ItemRarity = "COMMON") => ({
  id,
  itemType,
  rarity,
  name: id,
  image: "",
  updatedAt: today,
  auctionMaxPrice: 20,
  craftingExperience: 100,
  craftingOutputQuantity: 5,
});
const offer = (
  items: ReturnType<typeof craft>[],
  patch: Partial<UserData> = {},
  now = today,
) =>
  getProfessionTaskOffer(
    {
      userId: "crafter",
      occupation: "CRAFTING",
      craftingExperience: 0,
      ...patch,
    } as UserData,
    { items, quests: [], completedQuests: [], habitats: [] },
    now,
  );
it.each(ItemTypes.filter((type) => type !== "MEAL" && type !== "CONSUMABLE"))(
  "requests exactly one crafted %s",
  (type) => {
    expect(offer([craft("first", type)])?.task).toMatchObject({
      quantity: 1,
      experience: 12,
      ryo: 12,
      rollCost: null,
    });
  },
);
it("uses a stable inclusive 1–5 consumable quantity and pays for that amount", () => {
  const quantities = new Set<number>();
  for (let i = 0; i < 100; i++) {
    const items = [craft("potion", "CONSUMABLE")];
    const patch = { userId: String(i) };
    const task = offer(items, patch)?.task;
    if (!task) throw new Error("Missing consumable offer");
    expect(offer(items, patch)?.task).toEqual(task);
    expect(task.experience).toBe(12 * task.quantity);
    expect(task.ryo).toBe(12 * task.quantity);
    quantities.add(task.quantity);
  }
  expect([...quantities].sort()).toEqual([1, 2, 3, 4, 5]);
});
it("excludes higher ranks from initial and replacement offers while retaining lower ranks", () => {
  const items = [
    craft("first", "ARMOR"),
    craft("second", "WEAPON", "RARE"),
    craft("third", "CRYSTAL", "EPIC"),
  ];
  const saved = { day: "2026-12-31", itemId: "second" };
  const professionTaskTargets = { CRAFTING: saved };
  const novice = offer(items, { professionTaskTargets });
  expect(novice?.task.itemId).toBe("first");
  expect(novice?.replacement).toBeUndefined();
  const apprentice = offer(items, {
    professionTaskTargets,
    craftingExperience: CRAFTING_REQUIRED_EXP.APPRENTICE,
  });
  expect(apprentice?.task.itemId).toBe("second");
  expect(apprentice?.replacement?.itemId).toBe("first");
});
it("shares roll pricing and the ten-roll cap across professions until midnight UTC", () => {
  const items = [craft("first", "ARMOR"), craft("second", "WEAPON")];
  for (let rolls = 0; rolls <= 10; rolls++) {
    const professionTaskTargets = {
      HUNTER: { day: "2026-12-31", itemId: "hide", rolls },
      CRAFTING: { day: "2026-12-31", itemId: "first" },
    };
    const result = offer(items, { professionTaskTargets });
    expect(result?.task.rollCost).toBe(rolls === 10 ? null : 10000 + 5000 * rolls);
    expect(result?.replacement?.itemId).toBe("second");
    expect(
      offer(items, { professionTaskTargets }, new Date("2027-01-01T00:00:00Z"))?.task
        .rollCost,
    ).toBe(10000);
  }
});
it("matches only the active profession's authored toggle", () => {
  const item = { canBeCrafted: false, canBeGathered: true, canBeHunted: false };
  expect(matchesSupplyProfession(item, "GATHERING")).toBe(true);
  for (const occupation of ["CRAFTING", "HUNTER", null] as const)
    expect(matchesSupplyProfession(item, occupation)).toBe(false);
});

it("rounds the entire payout normally and awards flat XP for each bundle", () => {
  expect(getSupplyRequestReward(1.234, 100)).toEqual({ ryo: 74, experience: 2000 });
  expect(getSupplyRequestReward(1.236, 100)).toEqual({ ryo: 74, experience: 2000 });
  expect(getSupplyRequestReward(10.009, 300)).toEqual({ ryo: 1802, experience: 6000 });
});

it("excludes unavailable and modified stacks without combining smaller stacks", () => {
  const stack = {
    quantity: 250,
    equipped: "NONE" as const,
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    activeVariantId: null,
    imbuements: [],
    level: 1,
    experience: 0,
    durability: DURABILITY_MAX_DEFAULT,
  };
  expect(isSupplyStackAvailable(stack)).toBe(true);
  for (const change of [
    { quantity: 99 },
    { equipped: "HAND_1" as const },
    { storedAtHome: true },
    { isInAuction: true },
    { craftingFinishedAt: new Date(Date.now() + 60000) },
    { activeVariantId: "variant" },
    { imbuements: [{}] },
    { level: 2 },
    { experience: 1 },
    { durability: 0 },
  ])
    expect(isSupplyStackAvailable({ ...stack, ...change })).toBe(false);
  expect(isSupplyStackAvailable({ ...stack, craftingFinishedAt: new Date(0) })).toBe(
    true,
  );
});

it("opens on the UTC reset and shares a claim across occupations", () => {
  const now = new Date("2026-11-21T00:00:00.000Z");
  const user = {
    occupation: "GATHERING" as const,
    supplyRequestCount: SUPPLY_REQUEST_DAILY_LIMIT,
    professionTaskAt: null,
    status: "AWAKE" as const,
    isBanned: false,
    supplyRequestAt: new Date("2026-11-20T23:59:59.999Z"),
  };
  expect(supplyRequestBlockMessage(user, now)).toBeNull();
  expect(
    supplyRequestBlockMessage(
      { ...user, supplyRequestAt: now, occupation: "HUNTER" },
      now,
    ),
  ).toContain("already");
  expect(supplyRequestBlockMessage({ ...user, occupation: null }, now)).toContain(
    "Choose",
  );
  expect(
    supplyRequestBlockMessage(
      { ...user, supplyRequestAt: now, supplyRequestCount: 2 },
      now,
    ),
  ).toBeNull();
  expect(supplyRequestBlockMessage({ ...user, status: "ASLEEP" }, now)).toContain(
    "awake",
  );
});

it("withholds inventory projection when queue settlement changed other stacks", () => {
  const stack = { id: "stock", itemId: "herb", quantity: 250 };
  const updatedAt = new Date();
  expect(
    getSupplyRequestInventoryUpdate([{ stack, take: 200 }], updatedAt, {
      craftingItemsChanged: false,
      startedQueuedJobs: 0,
    }),
  ).toEqual([
    { id: "stock", itemId: "herb", beforeQuantity: 250, quantity: 50, updatedAt },
  ]);
  expect(
    getSupplyRequestInventoryUpdate([{ stack, take: 200 }], updatedAt, {
      craftingItemsChanged: true,
      startedQueuedJobs: 0,
    }),
  ).toBeUndefined();
  expect(
    getSupplyRequestInventoryUpdate([{ stack, take: 200 }], updatedAt, {
      craftingItemsChanged: false,
      startedQueuedJobs: 1,
    }),
  ).toBeUndefined();
  expect(
    getSupplyRequestInventoryUpdate([{ stack, take: 200 }], updatedAt, {
      craftingItemsChanged: false,
      startedQueuedJobs: 0,
      failRewardItemsGranted: true,
    }),
  ).toBeUndefined();
  expect(
    getSupplyRequestInventoryUpdate(
      [{ stack, take: 200 }],
      updatedAt,
      {
        craftingItemsChanged: false,
        startedQueuedJobs: 0,
        failRewardItemsGranted: false,
      },
      [{ type: "fail_quest", ids: ["quest-target"] }],
    ),
  ).toEqual([
    { id: "stock", itemId: "herb", beforeQuantity: 250, quantity: 50, updatedAt },
  ]);
});

it("withholds the task roll debit when user or progression settlement requires a refresh", () => {
  expect(getTaskRollUserUpdate(10000, today, false, false)).toEqual({
    userDelta: { money: -10000 },
    userPatch: { updatedAt: today },
  });
  expect(getTaskRollUserUpdate(10000, today, true, false)).toEqual({});
  expect(getTaskRollUserUpdate(10000, today, false, true)).toEqual({});
  expect(getTaskRollUserUpdate(10000, today, undefined, false)).toEqual({});
  expect(getTaskRollUserUpdate(10000, today, false, undefined)).toEqual({});
});

it("withholds the entire profile projection when progression needs reconciliation", () => {
  expect(
    getSupplyRequestUserUpdate(
      {
        user: {} as never,
        updatedUser: { requiresProgressionRefresh: true, publishedAchievementIds: [] },
        consequences: [],
        questIdsUpdated: [],
        allConsumptions: [],
      },
      600,
    ),
  ).toEqual({});
});

it.each(["add_item", "remove_item", "combat", "random_encounter"] as const)(
  "withholds inventory projection for %s quest effects",
  (type) => {
    expect(
      getSupplyRequestInventoryUpdate(
        [{ stack: { id: "stock", itemId: "herb", quantity: 250 }, take: 200 }],
        new Date(),
        { craftingItemsChanged: false, startedQueuedJobs: 0 },
        [{ type, ids: ["quest-target"] }],
      ),
    ).toBeUndefined();
  },
);
