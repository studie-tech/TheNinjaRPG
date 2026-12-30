import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  userCookingJob,
  userData,
  userQueue,
  village,
  villageAlliance,
  villageStructure,
  war,
  warParticipant,
} from "@/drizzle/schema";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { villageRouter } from "@/server/api/routers/village";
import { calcRamenPrice } from "@/utils/ramen";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { defaultWorldWarRules, resolveWarRules } from "@/validators/war";
import { insertUsers } from "../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "ramen-cache-player";
const key = [["profile", "getUser"], { type: "query" }];
describeWithDatabase("confirmed ramen cache updates", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  beforeEach(async () => {
    await resetTables(
      warParticipant,
      war,
      villageAlliance,
      userCookingJob,
      userQueue,
      villageStructure,
      village,
      userData,
    );
    await insertUsers([
      {
        userId,
        username: "RamenCache",
        isOutlaw: true,
        rank: "JONIN",
        primaryElement: "Fire",
        secondaryElement: "Water",
        money: 1000,
        status: "AWAKE",
        maxHealth: 625,
        maxChakra: 115,
        maxStamina: 105,
        curChakra: 1,
        curStamina: 1,
        regeneration: 0,
      },
    ]);
  });
  it.each([624, 625, 626])(
    "matches SQL rounding and healed pools at %s max HP without a profile refetch",
    async (maxHealth) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ maxHealth }).where(eq(userData.userId, userId));
      const before = (await db.query.userData.findFirst({
        where: eq(userData.userId, userId),
      }))!;
      const receipt = {
        id: "completed-cooking",
        userId,
        experience: 23,
        finishesAt: new Date(Date.now() - 1000),
      };
      await db.insert(userCookingJob).values(receipt);
      const client = new QueryClient();
      client.setQueryData(key, {
        userData: {
          ...before,
          cookingJobs: [receipt],
        } as unknown as NonNullable<UserWithRelations>,
      });
      let reads = 0;
      const observer = new QueryObserver(client, {
        queryKey: key,
        staleTime: Infinity,
        queryFn: async () => {
          reads++;
          return { userData: before };
        },
      });
      const unsubscribe = observer.subscribe(() => undefined);
      try {
        const revision = prepareUserUpdate(client, key);
        const response = await (await callerFor(villageRouter, userId)).buyFood({
          ramen: "small",
        });
        expect(response.success).toBe(true);
        expect(response.userDelta).toBeDefined();
        await updateUserCache(client, key, response.userPatch, {
          revision,
          delta: response.userDelta,
          achievementProgress: response.achievementProgress,
        });
        const saved = (await db.query.userData.findFirst({
          where: eq(userData.userId, userId),
        }))!;
        const cached = client.getQueryData<{
          userData: typeof before & { cookingJobs: (typeof receipt)[] };
        }>(key)!.userData;
        expect(cached).toEqual(
          expect.objectContaining({
            money: saved.money,
            curHealth: saved.curHealth,
            curStamina: saved.curStamina,
            curChakra: saved.curChakra,
            regenAt: saved.regenAt,
            curEnergy: saved.curEnergy,
          }),
        );
        expect(saved.cookingExperience).toBe(23);
        expect(cached.cookingExperience).toBe(saved.cookingExperience);
        expect(cached.cookingJobs).toEqual(await db.query.userCookingJob.findMany());
        expect(reads).toBe(0);
      } finally {
        unsubscribe();
        client.clear();
      }
    },
  );

  it("charges the menu's undiscounted price in a sector without a village", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: VILLAGE_SYNDICATE_ID,
      name: "Syndicate",
      sector: 200,
      type: "OUTLAW",
      kageId: "",
    });
    await db.insert(villageStructure).values({
      id: "syndicate-ramen",
      name: "Ramen Shop",
      image: "",
      villageId: VILLAGE_SYNDICATE_ID,
      level: 5,
      ramenDiscountPerLvl: 10,
    });
    await db
      .update(userData)
      .set({ isOutlaw: false, sector: 77, maxHealth: 1000 })
      .where(eq(userData.userId, userId));
    const before = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    const menuPrice = calcRamenPrice("small", before);
    expect(menuPrice).toBe(20);
    const response = await (await callerFor(villageRouter, userId)).buyFood({
      ramen: "small",
    });
    expect(response.success).toBe(true);
    const saved = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    expect(saved.money).toBe(before.money - menuPrice);
  });

  it("blocks discounted ramen from a permanent ally only while both World War sides are alive", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", name: "Home", sector: 87, kageId: "" },
      { id: "host", name: "Host", sector: 88, kageId: "" },
    ]);
    await db.insert(villageAlliance).values({
      id: "ally",
      villageIdA: "home",
      villageIdB: "host",
      status: "ALLY",
    });
    await db.insert(villageStructure).values({
      id: "host-ramen",
      name: "Ramen Shop",
      image: "",
      villageId: "host",
      route: "/ramenshop",
      allyAccess: 1,
      level: 5,
      ramenDiscountPerLvl: 10,
    });
    await db
      .update(userData)
      .set({
        villageId: "home",
        isOutlaw: false,
        sector: 88,
        maxHealth: 1000,
      })
      .where(eq(userData.userId, userId));
    await db.insert(war).values({
      id: "world",
      type: "WORLD_WAR",
      status: "ACTIVE",
      combatStartedAt: new Date(Date.now() - 60000),
      rules: resolveWarRules(defaultWorldWarRules),
    });
    await db.insert(warParticipant).values(
      ["home", "host", "other"].map((villageId) => ({
        id: villageId,
        warId: "world",
        villageId,
        warHealth: 100,
        warHealthMax: 100,
      })),
    );
    const caller = await callerFor(villageRouter, userId);
    expect(await caller.buyFood({ ramen: "small" })).toMatchObject({
      success: false,
      message: "This is not a safe area for you to eat ramen",
    });
    expect(await db.query.userData.findFirst()).toMatchObject({
      money: 1000,
      curStamina: 1,
      curChakra: 1,
    });
    await db
      .update(warParticipant)
      .set({ warHealth: 0, eliminatedAt: new Date() })
      .where(eq(warParticipant.villageId, "host"));
    expect((await caller.buyFood({ ramen: "small" })).success).toBe(true);
  });

  it("discounts by the own village's ramen shop without reading the sector again", async () => {
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: "home-village",
      name: "Home",
      sector: 88,
      type: "VILLAGE",
      kageId: "",
    });
    await db.insert(villageStructure).values({
      id: "home-ramen",
      name: "Ramen Shop",
      image: "",
      villageId: "home-village",
      level: 5,
      ramenDiscountPerLvl: 10,
    });
    await db
      .update(userData)
      .set({ isOutlaw: false, sector: 88, villageId: "home-village", maxHealth: 1000 })
      .where(eq(userData.userId, userId));
    const before = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    const structures = await db.query.villageStructure.findMany();
    const menuPrice = calcRamenPrice("small", before, structures);
    expect(menuPrice).toBeLessThan(calcRamenPrice("small", before));
    const villageReads = vi.spyOn(db.query.village, "findFirst");
    const response = await (await callerFor(villageRouter, userId)).buyFood({
      ramen: "small",
    });
    expect(response.success, response.message).toBe(true);
    expect(villageReads).not.toHaveBeenCalled();
    const saved = (await db.query.userData.findFirst({
      where: eq(userData.userId, userId),
    }))!;
    expect(saved.money).toBe(before.money - menuPrice);
  });
});
