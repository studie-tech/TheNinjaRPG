import { afterEach, beforeEach, expect, it, setSystemTime } from "bun:test";
import { eq, sql } from "drizzle-orm";
import {
  COST_CHANGE_GENDER,
  COST_CHANGE_USERNAME,
  COST_TAVERN_COLOR_CHANGE,
} from "@/drizzle/constants";
import { actionLog, userData, village } from "@/drizzle/schema";
import { blackMarketRouter } from "@/server/api/routers/blackmarket";
import { occupationRouter } from "@/server/api/routers/occupation";
import { profileRouter } from "@/server/api/routers/profile";
import type { DrizzleClient } from "@/server/db";
import { insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";
import { countUserReads } from "../../../../setup/userReads";

const userId = "cosmetic-cache-user";
const reputationPoints = 100;
// 10.7 is stored in the FLOAT column as 10.69999980926513671875 and read back as 10.7,
// so snapshot guards must tolerate MySQL FLOAT rounding instead of using exact equality.
const fractionalReputationPoints = 10.7;
const reputationGuardedPurchases = [
  {
    name: "username",
    cost: COST_CHANGE_USERNAME,
    run: (client: DrizzleClient) =>
      callerForDatabase(profileRouter, userId, client).updateUsername({
        username: "CacheName",
      }),
    changedField: { username: "CacheName" },
    userPatch: {
      username: "CacheName",
      reputationPoints: reputationPoints - COST_CHANGE_USERNAME,
    },
    reads: 2,
  },
  {
    name: "gender",
    cost: COST_CHANGE_GENDER,
    run: (client: DrizzleClient) =>
      callerForDatabase(blackMarketRouter, userId, client).changeUserGender({
        gender: "Female",
      }),
    changedField: { gender: "Female" },
    userPatch: {
      gender: "Female",
      reputationPoints: reputationPoints - COST_CHANGE_GENDER,
    },
    reads: 1,
  },
];
const purchases = [
  ...reputationGuardedPurchases,
  {
    name: "tavern username color",
    run: (client: DrizzleClient) =>
      callerForDatabase(profileRouter, userId, client).updateTavernColor({
        target: "username",
        currentColor: "DEFAULT",
        color: "NAVY",
      }),
    userPatch: { tavernUsernameColor: "NAVY" as const },
    reads: 1,
  },
];

describeWithDatabase("Committed cosmetic cache patches", () => {
  beforeEach(async () => {
    await resetTables(actionLog, userData, village);
    await insertUsers([
      { userId, username: "CacheUser", gender: "Other", reputationPoints } as never,
    ]);
  });

  afterEach(() => setSystemTime());

  it.each(["unchanged", "combat", "combat race", "banned"] as const)(
    "rejects a gender change without charging during %s",
    async (reason) => {
      const database = await getTestDatabase();
      if (reason === "combat")
        await database
          .update(userData)
          .set({ status: "BATTLE" })
          .where(eq(userData.userId, userId));
      if (reason === "banned")
        await database
          .update(userData)
          .set({ isBanned: true })
          .where(eq(userData.userId, userId));
      const client =
        reason === "combat race"
          ? beforeStatements(database, userData, [
              async () => {
                await database
                  .update(userData)
                  .set({ status: "BATTLE" })
                  .where(eq(userData.userId, userId));
              },
            ])
          : database;
      const response = await callerForDatabase(
        blackMarketRouter,
        userId,
        client,
      ).changeUserGender({ gender: reason === "unchanged" ? "Other" : "Female" });
      expect(response.success).toBe(false);
      expect(response.userPatch).toBeUndefined();
      const saved = await database.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(saved?.gender).toBe("Other");
      expect(saved?.reputationPoints).toBe(reputationPoints);
    },
  );

  it.each([...purchases])(
    "returns only changed $name fields without another user read",
    async (purchase) => {
      const database = await getTestDatabase();
      const counted = countUserReads(database);
      const result = await purchase.run(counted.client);
      expect(result.success).toBe(true);
      expect(result.userPatch).toEqual<typeof purchase.userPatch>(purchase.userPatch);
      if (purchase.name === "tavern username color") {
        expect(result.userDelta).toEqual({
          reputationPoints: -COST_TAVERN_COLOR_CHANGE,
        });
      }
      expect(counted.getReads()).toBe(purchase.reads);
      const saved = await database.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      for (const [field, value] of Object.entries(purchase.userPatch)) {
        expect(saved?.[field as keyof NonNullable<typeof saved>]).toEqual(value);
      }
    },
  );

  it.each(reputationGuardedPurchases)(
    "debits a fractional balance for $name without float noise",
    async (purchase) => {
      const database = await getTestDatabase();
      await database
        .update(userData)
        .set({ reputationPoints: fractionalReputationPoints })
        .where(eq(userData.userId, userId));
      const expectedBalance = Number(
        (fractionalReputationPoints - purchase.cost).toFixed(6),
      );
      const result = await purchase.run(database);
      expect(result.success).toBe(true);
      expect(result.userPatch).toEqual({
        ...purchase.changedField,
        reputationPoints: expectedBalance,
      });
      const saved = await database.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      for (const [field, value] of Object.entries(purchase.changedField)) {
        expect(saved?.[field as keyof NonNullable<typeof saved>]).toEqual(value);
      }
      expect(saved?.reputationPoints).toBeCloseTo(expectedBalance, 4);
    },
  );

  it.each(reputationGuardedPurchases)(
    "refuses $name when a fractional balance is below cost",
    async (purchase) => {
      const database = await getTestDatabase();
      const belowCost = Number((purchase.cost - 0.3).toFixed(6));
      await database
        .update(userData)
        .set({ reputationPoints: belowCost })
        .where(eq(userData.userId, userId));
      const result = await purchase.run(database);
      expect(result.success).toBe(false);
      expect(result.userPatch).toBeUndefined();
      const saved = await database.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(saved?.username).toBe("CacheUser");
      expect(saved?.gender).toBe("Other");
      expect(saved?.reputationPoints).toBeCloseTo(belowCost, 4);
      const logs = await database.query.actionLog.findMany({
        where: eq(actionLog.userId, userId),
      });
      expect(logs).toHaveLength(0);
    },
  );

  it.each(
    reputationGuardedPurchases.flatMap((purchase) => [
      { ...purchase, startingBalance: reputationPoints, label: "integer" },
      { ...purchase, startingBalance: fractionalReputationPoints, label: "fractional" },
    ]),
  )(
    "rejects a concurrent $label balance change before the $name debit",
    async (purchase) => {
      const database = await getTestDatabase();
      if (purchase.startingBalance !== reputationPoints) {
        await database
          .update(userData)
          .set({ reputationPoints: purchase.startingBalance })
          .where(eq(userData.userId, userId));
      }
      const result = await purchase.run(
        beforeStatements(database, userData, [
          async () => {
            await database
              .update(userData)
              .set({
                reputationPoints: sql`${userData.reputationPoints} + 1`,
              })
              .where(eq(userData.userId, userId));
          },
        ]),
      );
      expect(result.success).toBe(false);
      expect(result.userPatch).toBeUndefined();
      const saved = await database.query.userData.findFirst({
        where: eq(userData.userId, userId),
      });
      expect(saved?.username).toBe("CacheUser");
      expect(saved?.gender).toBe("Other");
      expect(saved?.reputationPoints).toBeCloseTo(purchase.startingBalance + 1, 4);
      const logs = await database.query.actionLog.findMany({
        where: eq(actionLog.userId, userId),
      });
      expect(logs).toHaveLength(0);
    },
  );

  it("returns the committed occupation timestamp to the millisecond without another user read", async () => {
    const database = await getTestDatabase();
    const counted = countUserReads(database);
    const signupAt = new Date("2026-01-02T03:04:05.999Z");
    setSystemTime(signupAt);
    const result = await callerForDatabase(
      occupationRouter,
      userId,
      counted.client,
    ).selectOccupation({ occupation: "CRAFTING" });
    expect(result.success).toBe(true);
    expect(result.userPatch?.occupationSignupAt).toEqual(signupAt);
    expect(counted.getReads()).toBe(1);
    const saved = await database.query.userData.findFirst({
      columns: { occupation: true, occupationSignupAt: true },
      where: eq(userData.userId, userId),
    });
    expect(result.userPatch).toEqual<typeof saved>(saved);
  });

  it("rejects an intervening occupation change", async () => {
    const database = await getTestDatabase();
    const signupAt = new Date("2026-01-02T03:04:05.000Z");
    const client = beforeStatements(database, userData, [
      async () => {
        await database
          .update(userData)
          .set({ occupation: "CRAFTING", occupationSignupAt: signupAt })
          .where(eq(userData.userId, userId));
      },
    ]);
    const result = await callerForDatabase(
      occupationRouter,
      userId,
      client,
    ).selectOccupation({ occupation: "CRAFTING" });
    expect(result.success).toBe(false);
    expect(result.userPatch).toBeUndefined();
    const saved = await database.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    expect(saved?.occupationSignupAt).toEqual(signupAt);
  });
});
