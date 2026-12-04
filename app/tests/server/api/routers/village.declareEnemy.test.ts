import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { KAGE_WAR_DECLARE_COST, WAR_FUNDS_COST } from "@/drizzle/constants";
import {
  notification,
  userData,
  userRequest,
  village,
  villageAlliance,
} from "@/drizzle/schema";
import { villageRouter } from "@/server/api/routers/village";
import { insertUsers } from "../../../setup/factories";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import {
  aroundStatements,
  beforeStatements,
  failStatements,
} from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const kage = "declaring-kage";

const seed = async () => {
  const database = await getTestDatabase();
  await database.insert(village).values(
    ["declaring", "target", "bystander"].map((id, index) => ({
      id,
      name: id,
      sector: 101 + index,
      kageId: id === "declaring" ? kage : `${id}-kage`,
      tokens: WAR_FUNDS_COST * 2,
    })),
  );
  await insertUsers([
    {
      userId: kage,
      username: kage,
      villageId: "declaring",
      villagePrestige: KAGE_WAR_DECLARE_COST * 2,
    },
    {
      userId: "declaring-member",
      username: "declaring-member",
      villageId: "declaring",
    },
    { userId: "target-member", username: "target-member", villageId: "target" },
    {
      userId: "bystander-member",
      username: "bystander-member",
      villageId: "bystander",
    },
  ]);
  stubProfile("fetchUpdatedUser", async () => ({
    user: await database.query.userData.findFirst({
      where: eq(userData.userId, kage),
      with: { village: true },
    }),
    requiresUserRefresh: false,
  }));
  return database;
};

describeWithDatabase("declare enemy", () => {
  beforeEach(async () => {
    await resetTables(notification, userRequest, villageAlliance, userData, village);
  });
  afterEach(resetServerModuleStubs);

  it("only bumps unread notifications for the two villages involved", async () => {
    const database = await seed();
    const result = await callerForDatabase(villageRouter, kage, database).declareEnemy({
      villageId: "target",
    });
    expect(result.success).toBe(true);

    const users = await database.query.userData.findMany({
      columns: {
        userId: true,
        unreadNotifications: true,
        unreadNotificationIds: true,
        villagePrestige: true,
      },
    });
    const unread = Object.fromEntries(
      users.map((u) => [u.userId, u.unreadNotifications]),
    );
    expect(unread).toEqual({
      [kage]: 1,
      "declaring-member": 1,
      "target-member": 1,
      "bystander-member": 0,
    });
    expect(users.find((u) => u.userId === kage)?.villagePrestige).toBe(
      KAGE_WAR_DECLARE_COST,
    );
    const announcements = await database.query.notification.findMany();
    expect(announcements).toHaveLength(1);
    expect(
      Object.fromEntries(
        users.map((entry) => [entry.userId, entry.unreadNotificationIds]),
      ),
    ).toEqual({
      [kage]: [announcements[0]!.id],
      "declaring-member": [announcements[0]!.id],
      "target-member": [announcements[0]!.id],
      "bystander-member": [],
    });
  });

  it("rejects the declaration when the war funds are spent after the funds check", async () => {
    const database = await seed();
    const raced = beforeStatements(database, village, [
      async () => {
        await database
          .update(village)
          .set({ tokens: WAR_FUNDS_COST - 1 })
          .where(eq(village.id, "declaring"));
      },
    ]);
    const result = await callerForDatabase(villageRouter, kage, raced).declareEnemy({
      villageId: "target",
    });
    expect(result).toEqual({ success: false, message: "Insufficient funds" });
    expect(
      (await database.query.village.findFirst({ where: eq(village.id, "declaring") }))
        ?.tokens,
    ).toBe(WAR_FUNDS_COST - 1);
    expect(await database.query.villageAlliance.findMany()).toEqual([]);
    expect(await database.query.notification.findMany()).toEqual([]);
  });

  it("completes paid diplomacy writes when the announcement insert fails", async () => {
    const database = await seed();
    const paidWrites: Promise<unknown>[] = [];
    const track = (run: () => Promise<unknown>) => {
      const pending = run();
      paidWrites.push(pending);
      return pending;
    };
    const failing = failStatements(
      aroundStatements(
        aroundStatements(database, villageAlliance, track),
        userData,
        track,
        { when: (values) => "villagePrestige" in values },
      ),
      notification,
    );
    const caller = callerForDatabase(villageRouter, kage, failing);
    await expect(caller.declareEnemy({ villageId: "target" })).rejects.toThrow(
      "Statement failed on purpose",
    );
    // Promise.all can reject while independent paid writes are still running.
    await Promise.all(paidWrites);
    expect(await database.query.villageAlliance.findMany()).toEqual([
      expect.objectContaining({
        villageIdA: "declaring",
        villageIdB: "target",
        status: "ENEMY",
      }),
    ]);
    expect(
      (await database.query.userData.findFirst({ where: eq(userData.userId, kage) }))
        ?.villagePrestige,
    ).toBe(KAGE_WAR_DECLARE_COST);
    expect((await caller.declareEnemy({ villageId: "target" })).success).toBe(false);
    expect(
      (await database.query.village.findFirst({ where: eq(village.id, "declaring") }))
        ?.tokens,
    ).toBe(WAR_FUNDS_COST);
    expect(await database.query.notification.findMany()).toEqual([]);
    const users = await database.query.userData.findMany();
    expect(users.every((entry) => entry.unreadNotifications === 0)).toBe(true);
    expect(users.every((entry) => entry.unreadNotificationIds.length === 0)).toBe(true);
  });
});
