import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { war, warKill } from "@/drizzle/schema";
import { updateWars } from "@/libs/combat/database";
import { calcBattleResult } from "@/libs/combat/settlement";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("battle team war credit", () => {
  beforeEach(async () => resetTables(war, warKill));

  it("persists shared faction credit without treating a politically opposing teammate as a victim", async () => {
    const db = await getTestDatabase();
    const saved = await insertTeamWar("VILLAGE_WAR");
    const hero = makeBattleUser("hero", {
      direction: "left",
      isAggressor: true,
      villageId: "a",
      sector: 10,
    });
    const ally = makeBattleUser("ally", {
      direction: "left",
      villageId: "c",
      sector: 10,
    });
    const politicalEnemyAlly = makeBattleUser("ally-b", {
      direction: "left",
      villageId: "b",
      sector: 10,
    });
    const foe = makeBattleUser("foe", {
      direction: "right",
      villageId: "b",
      curHealth: 0,
      sector: 10,
    });
    const battle = makeCompleteBattle({
      battleType: "COMBAT",
      rewardScaling: 1,
      usersState: [politicalEnemyAlly, ally, foe, hero],
      extraState: {
        wars: { [saved.id]: saved },
      },
    });
    const result = calcBattleResult(battle, ally.userId)!;
    expect(result.warHealthChange).toBeGreaterThan(0);
    await updateWars(db, {} as never, battle, result, ally.userId);
    const kills = await db.query.warKill.findMany();
    expect(
      kills.map((kill) => ({ killer: kill.killerId, victim: kill.victimId })),
    ).toEqual([{ killer: "ally", victim: "foe" }]);
    const updated = await db.query.war.findFirst({ where: eq(war.id, "team-war") });
    expect(updated?.attackerWarHealth).toBe(10 + result.warHealthChange);
    expect(updated?.defenderWarHealth).toBe(saved.defenderWarHealth);
  });

  it("records only defeated enemies when a defense succeeds on time", async () => {
    const db = await getTestDatabase();
    const saved = await insertTeamWar("WAR_RAID");
    const battle = makeCompleteBattle({
      battleType: "QUEST",
      rewardScaling: 1,
      usersState: [
        makeBattleUser("hero", { direction: "left", villageId: "a", sector: 10 }),
        makeBattleUser("guide", { direction: "left", villageId: "a", isAi: true }),
        makeBattleUser("survivor", { villageId: "b", isAi: true }),
        makeBattleUser("downed", { villageId: "b", isAi: true, curHealth: 0 }),
      ],
      extraState: {
        wars: { [saved.id]: saved },
        protection: {
          allyIds: ["guide"],
          waves: 1,
          survivalRounds: 1,
          deadlineReached: true,
        },
      },
    });
    const result = calcBattleResult(battle, "hero");
    expect(result?.outcome).toBe("Won");
    await updateWars(db, {} as never, battle, result, "hero");
    const kills = await db.query.warKill.findMany();
    expect(kills.map((kill) => kill.victimId)).toEqual(["downed"]);
  });
});

const insertTeamWar = async (type: "VILLAGE_WAR" | "WAR_RAID") => {
  const db = await getTestDatabase();
  await db.insert(war).values({
    id: "team-war",
    attackerVillageId: "a",
    defenderVillageId: "b",
    type,
    status: "ACTIVE",
    attackerWarHealth: 10,
    attackerWarHealthMax: 100,
  });
  const saved = (await db.query.war.findFirst({ where: eq(war.id, "team-war") }))!;
  return {
    ...saved,
    warAllies: [],
    attackerVillage: { name: "A" },
    defenderVillage: { name: "B" },
  };
};
