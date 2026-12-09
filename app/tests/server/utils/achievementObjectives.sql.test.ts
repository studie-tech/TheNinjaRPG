import { beforeEach, expect, it } from "bun:test";
import {
  dungeon,
  dungeonMember,
  dungeonRun,
  huntingReceipt,
  quest,
  raidParticipation,
  userData,
} from "@/drizzle/schema";
import { activityCompletionExtras } from "@/server/utils/achievementObjectives";
import { dungeonContent } from "../../setup/dungeon";
import { insertQuests, insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("achievement completion receipts", () => {
  beforeEach(async () =>
    resetTables(
      dungeon,
      dungeonMember,
      dungeonRun,
      huntingReceipt,
      quest,
      raidParticipation,
      userData,
    ),
  );

  it("counts each successful dungeon and defeated raid once for its contributors", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "hero" }, { userId: "other" }]);
    const content = dungeonContent();
    await db.insert(dungeon).values({ id: "dungeon", content, updatedAt: new Date() });
    for (const [id, status] of [
      ["clear", "COMPLETED"],
      ["failed", "ENDED"],
      ["running", "BETWEEN"],
    ] as const) {
      await db.insert(dungeonRun).values({
        id,
        dungeonId: "dungeon",
        leaderId: "hero",
        content,
        state: {
          memberIds: ["hero"],
          readyIds: [],
          floor: 0,
          clearedFloors: [],
          invitedIds: [],
          message: "",
        },
        status,
        createdAt: new Date(),
      });
      await db.insert(dungeonMember).values({ runId: id, userId: "hero" });
    }
    await insertQuests([
      { id: "defeated", questType: "raid", raidBossCurrentHealth: 0 },
      { id: "alive", questType: "raid", raidBossCurrentHealth: 100 },
      { id: "no-damage", questType: "raid", raidBossCurrentHealth: 0 },
    ]);
    await db.insert(raidParticipation).values([
      {
        id: "a",
        userId: "hero",
        questId: "defeated",
        damageDealt: 30,
        battleCount: 3,
        rewardsClaimed: ["threshold"],
      },
      { id: "b", userId: "other", questId: "defeated", damageDealt: 10 },
      { id: "c", userId: "hero", questId: "alive", damageDealt: 50 },
      { id: "d", userId: "hero", questId: "no-damage", damageDealt: 0 },
    ]);
    for (let read = 0; read < 2; read++) {
      const users = await db.query.userData.findMany({
        extras: (table) => activityCompletionExtras(table.userId),
      });
      const hero = users.find((user) => user.userId === "hero");
      const other = users.find((user) => user.userId === "other");
      expect(Number(hero?.dungeonsCompleted)).toBe(1);
      expect(Number(hero?.raidsCompleted)).toBe(1);
      expect(Number(other?.dungeonsCompleted)).toBe(0);
      expect(Number(other?.raidsCompleted)).toBe(1);
    }
  });

  it("counts each hunting contract finished by its last allowed victory", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "hunter" }, { userId: "other" }]);
    const receipt = (
      battleId: string,
      userId: string,
      outcome: "Won" | "Lost",
      remaining: number,
    ) => ({
      battleId,
      userId,
      contractId: "contract",
      createdAt: new Date(),
      result: {
        battleId,
        outcome,
        contractName: "Boar",
        experience: 0,
        totalExperience: 0,
        remaining,
        cooldownUntil: null,
        materials: [],
      },
    });
    await db
      .insert(huntingReceipt)
      .values([
        receipt("b1", "hunter", "Won", 1),
        receipt("b2", "hunter", "Won", 0),
        receipt("b3", "hunter", "Lost", 0),
        receipt("b4", "hunter", "Won", 0),
        receipt("b5", "other", "Won", 2),
      ]);
    const users = await db.query.userData.findMany({
      extras: (table) => activityCompletionExtras(table.userId),
    });
    const hunter = users.find((user) => user.userId === "hunter");
    const other = users.find((user) => user.userId === "other");
    expect(Number(hunter?.huntingContractsCompleted)).toBe(2);
    expect(Number(other?.huntingContractsCompleted)).toBe(0);
  });
});
