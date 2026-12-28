import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq, sql } from "drizzle-orm";
import { userData, userRequest, village, war } from "@/drizzle/schema";
import { selectAllVillagesForUpdate } from "@/queries/worldWar";
import { villageRouter } from "@/server/api/routers/village";
import { insertUsers } from "../../../setup/factories";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import { beforeStatements, withoutTransactions } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  lockWaitObserved,
  resetTables,
} from "../../../setup/testDatabase";
import { readUser } from "../../../setup/userReads";

const MEMBER = "moving-member";

describeWithDatabase("village membership changes", () => {
  beforeEach(async () => {
    await resetTables(war, userData, userRequest, village);
    const db = await getTestDatabase();
    await db.insert(village).values(
      ["home", "destination"].map((id, index) => ({
        id,
        name: id,
        sector: 201 + index,
        kageId: `${id}-kage`,
        joinable: true,
      })),
    );
    stubProfile("fetchUpdatedUser", async () => ({
      user: await db.query.userData.findFirst({
        where: eq(userData.userId, MEMBER),
        with: { village: true },
      }),
      settings: [],
      requiresUserRefresh: false,
    }));
  });
  afterEach(resetServerModuleStubs);

  it.each(["joinVillage", "leaveVillage", "kickMember"] as const)(
    "prevents %s when a World War starts while the write waits on the village",
    async (operation) => {
      const db = await getTestDatabase();
      const isOutlaw = operation === "joinVillage";
      await insertUsers([
        { userId: "home-kage", villageId: "home", isOutlaw: false },
        {
          userId: MEMBER,
          villageId: "home",
          rank: "JONIN",
          isOutlaw,
          tutorialOn: false,
        },
        { userId: "student", rank: "GENIN", senseiId: MEMBER },
      ]);
      const caller = callerForDatabase(
        villageRouter,
        operation === "kickMember" ? "home-kage" : MEMBER,
        withoutTransactions(db),
      );
      const { write, waited } = await db.transaction(async (tx) => {
        await selectAllVillagesForUpdate(tx);
        const write =
          operation === "joinVillage"
            ? caller.joinVillage({ villageId: "destination" })
            : operation === "leaveVillage"
              ? caller.leaveVillage()
              : caller.kickMember({
                  userId: MEMBER,
                  reason: "Repeated harassment of village members",
                });
        const waited = await lockWaitObserved({ table: "Village" });
        await tx
          .insert(war)
          .values({ id: "world", type: "WORLD_WAR", status: "ACTIVE" });
        return { write, waited };
      });
      const result = await write;
      expect(waited).toBe(true);
      expect(result.success).toBe(false);
      expect(result.message).toContain("World War");
      expect(await readUser(MEMBER)).toMatchObject({ villageId: "home", isOutlaw });
      expect((await readUser("home-kage"))?.lastKageKickAt).toBeNull();
      expect((await readUser("student"))?.senseiId).toBe(MEMBER);
    },
  );

  for (const status of ["ASLEEP", "HOSPITALIZED"] as const) {
    it(`recovers a ${status.toLowerCase()} actor in the village join's own guarded write`, async () => {
      await insertUsers([
        {
          userId: MEMBER,
          username: MEMBER,
          villageId: "home",
          isOutlaw: true,
          rank: "JONIN",
          status,
          autoWakeUp: true,
          money: 123,
          curHealth: 20,
          maxHealth: 100,
          regenAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
        },
      ]);
      const db = await getTestDatabase();
      const result = await callerForDatabase(villageRouter, MEMBER, db).joinVillage({
        villageId: "destination",
      });
      expect(result.success).toBe(true);
      expect(result.actionNotice).toContain(
        status === "ASLEEP" ? "woke you up" : "hospital for free",
      );
      expect(result.message).toContain(
        result.actionNotice ?? "missing recovery notice",
      );
      expect(await readUser(MEMBER)).toMatchObject({
        status: "AWAKE",
        villageId: "destination",
        money: 123,
        curHealth: 100,
      });
    });
  }

  it("preserves sleep opt-out and paid hospital admission without joining", async () => {
    const db = await getTestDatabase();
    for (const status of ["ASLEEP", "HOSPITALIZED"] as const) {
      await resetTables(userData);
      await insertUsers([
        {
          userId: MEMBER,
          username: MEMBER,
          villageId: "home",
          isOutlaw: true,
          rank: "JONIN",
          status,
          autoWakeUp: false,
          money: 123,
          curHealth: 20,
          maxHealth: 100,
          regenAt: new Date(),
        },
      ]);
      const result = await callerForDatabase(villageRouter, MEMBER, db).joinVillage({
        villageId: "destination",
      });
      expect(result.success).toBe(false);
      expect(result.actionNotice).toBeUndefined();
      expect(await readUser(MEMBER)).toMatchObject({
        status,
        villageId: "home",
        money: 123,
      });
    }
  });

  it("does not join or detach relationships when automatic wake-up loses its preference guard", async () => {
    await insertUsers([
      {
        userId: MEMBER,
        username: MEMBER,
        villageId: "home",
        isOutlaw: true,
        rank: "JONIN",
        status: "ASLEEP",
        autoWakeUp: true,
      },
      {
        userId: "student",
        username: "student",
        villageId: "home",
        rank: "GENIN",
        senseiId: MEMBER,
      },
    ]);
    const db = await getTestDatabase();
    const raced = beforeStatements(db, userData, [
      async () => {
        await db
          .update(userData)
          .set({ autoWakeUp: false })
          .where(eq(userData.userId, MEMBER));
      },
    ]);
    const result = await callerForDatabase(villageRouter, MEMBER, raced).joinVillage({
      villageId: "destination",
    });
    expect(result.success).toBe(false);
    expect(result.actionNotice).toBeUndefined();
    expect(await readUser(MEMBER)).toMatchObject({
      status: "ASLEEP",
      villageId: "home",
      autoWakeUp: false,
    });
    expect((await readUser("student"))?.senseiId).toBe(MEMBER);
  });

  it("keeps reputation credited while a village swap is in flight", async () => {
    await insertUsers([
      {
        userId: MEMBER,
        username: MEMBER,
        villageId: "home",
        role: "MODERATOR",
        reputationPoints: 40,
      },
    ]);
    const db = await getTestDatabase();
    const raced = beforeStatements(db, userData, [
      async () => {
        await db
          .update(userData)
          .set({ reputationPoints: sql`${userData.reputationPoints} + 100` })
          .where(eq(userData.userId, MEMBER));
      },
    ]);
    const result = await callerForDatabase(villageRouter, MEMBER, raced).swapVillage({
      villageId: "destination",
    });
    expect(result.success).toBe(true);
    expect(await readUser(MEMBER)).toMatchObject({
      villageId: "destination",
      reputationPoints: 140,
    });
  });

  it("leaves sensei requests and students untouched when the join loses its status guard", async () => {
    await insertUsers([
      {
        userId: MEMBER,
        username: MEMBER,
        villageId: "home",
        isOutlaw: true,
        rank: "JONIN",
      },
      {
        userId: "student",
        username: "student",
        villageId: "home",
        rank: "GENIN",
        senseiId: MEMBER,
      },
    ]);
    const db = await getTestDatabase();
    await db.insert(userRequest).values({
      id: "sensei-request",
      senderId: "student",
      receiverId: MEMBER,
      status: "PENDING",
      type: "SENSEI",
    });
    const raced = beforeStatements(db, userData, [
      async () => {
        await db
          .update(userData)
          .set({ status: "BATTLE" })
          .where(eq(userData.userId, MEMBER));
      },
    ]);
    const result = await callerForDatabase(villageRouter, MEMBER, raced).joinVillage({
      villageId: "destination",
    });
    expect(result.success).toBe(false);
    expect((await readUser("student"))?.senseiId).toBe(MEMBER);
    expect(await db.query.userRequest.findMany()).toHaveLength(1);
  });

  it("rejects a banned outlaw's join in terms of joining", async () => {
    await insertUsers([
      {
        userId: MEMBER,
        username: MEMBER,
        villageId: "home",
        isOutlaw: true,
        rank: "JONIN",
        isBanned: true,
      },
    ]);
    const result = await callerForDatabase(
      villageRouter,
      MEMBER,
      await getTestDatabase(),
    ).joinVillage({ villageId: "destination" });
    expect(result).toMatchObject({
      success: false,
      message: "Cannot join while banned",
    });
  });

  it("releases students and non-HOME requests on leave, join and swap", async () => {
    for (const operation of ["leaveVillage", "joinVillage", "swapVillage"] as const) {
      await resetTables(war, userData, userRequest);
      await insertUsers([
        {
          userId: MEMBER,
          username: MEMBER,
          villageId: "home",
          isOutlaw: operation === "joinVillage",
          rank: "JONIN",
          role: "MODERATOR",
          reputationPoints: 1000,
        },
        {
          userId: "student",
          username: "student",
          villageId: "home",
          rank: "GENIN",
          senseiId: MEMBER,
        },
      ]);
      const db = await getTestDatabase();
      await db.insert(userRequest).values({
        id: "clan-request",
        senderId: MEMBER,
        receiverId: "other",
        status: "PENDING",
        type: "CLAN",
      });
      await db.insert(userRequest).values({
        id: "home-request",
        senderId: MEMBER,
        receiverId: "other",
        status: "PENDING",
        type: "HOME",
      });
      const caller = callerForDatabase(villageRouter, MEMBER, db);
      const result =
        operation === "leaveVillage"
          ? await caller.leaveVillage()
          : await caller[operation]({ villageId: "destination" });
      expect(result.success).toBe(true);
      expect((await readUser("student"))?.senseiId).toBeNull();
      expect(
        (await db.query.userRequest.findMany()).map((request) => request.id),
      ).toEqual(["home-request"]);
    }
  });
});
