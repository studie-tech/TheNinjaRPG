import { beforeEach, expect, it } from "bun:test";
import { anbuSquad, userData, village, villageStructure } from "@/drizzle/schema";
import { anbuRouter } from "@/server/api/routers/anbu";
import { insertUsers } from "../../../setup/factories";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("ANBU squad capacity", () => {
  beforeEach(async () => {
    await resetTables(anbuSquad, userData, village, villageStructure);
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "home", name: "Home", kageId: "kage", sector: 1 });
    await db.insert(villageStructure).values({
      id: "hall",
      name: "ANBU",
      villageId: "home",
      image: "",
      level: 5,
      maxLevel: 5,
      temporaryLevelBonus: 6,
      temporaryLevelBonusExpiresAt: new Date(Date.now() + 60000),
    });
    await insertUsers(
      ["kage", "first", "second"].map((userId) => ({
        userId,
        username: userId,
        villageId: "home",
        rank: "JONIN" as const,
      })),
    );
    await db.insert(anbuSquad).values(
      Array.from({ length: 4 }, (_, i) => ({
        id: `squad-${i}`,
        name: `Squad ${i}`,
        image: "",
        villageId: "home",
        kageOrderId: `kage-${i}`,
        leaderOrderId: `leader-${i}`,
      })),
    );
  });

  it("allows only one creator to claim the last permanent slot during a World War boost", async () => {
    const db = await getTestDatabase();
    const create = (leaderId: string, name: string) =>
      callerForDatabase(anbuRouter, "kage", db).createSquad({
        villageId: "home",
        leaderId,
        name,
      });
    const results = await Promise.all([
      create("first", "Falcons"),
      create("second", "Ravens"),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.find((result) => !result.success)?.message).toBe(
      "Max squads reached",
    );
    expect(await db.query.anbuSquad.findMany()).toHaveLength(5);
    expect(
      (await db.query.userData.findMany()).filter((user) => user.anbuId),
    ).toHaveLength(1);
  });

  it("preserves temporary penalties without disbanding existing squads", async () => {
    const db = await getTestDatabase();
    await db
      .update(villageStructure)
      .set({ temporaryLevelBonus: 0, temporaryLevelCap: 1 });
    const caller = callerForDatabase(anbuRouter, "kage", db);
    const input = { villageId: "home", leaderId: "first", name: "Falcons" };
    expect((await caller.createSquad(input)).success).toBe(false);
    expect(await db.query.anbuSquad.findMany()).toHaveLength(4);
    await db
      .update(villageStructure)
      .set({ temporaryLevelBonusExpiresAt: new Date(0) });
    expect((await caller.createSquad(input)).success).toBe(true);
  });
});
