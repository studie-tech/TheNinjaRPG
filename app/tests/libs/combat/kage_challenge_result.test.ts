import { beforeEach, describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { userData, village } from "@/drizzle/schema";
import { didKageChallengerWin, didUserTakeKageSeat } from "@/libs/combat/settlement";
import { updateVillageForUpdateKage } from "@/queries/combat";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describe("Kage challenge outcome", () => {
  it("does not treat the defending Kage's victory as a challenger win", () => {
    const challenger = makeBattleUser("challenger", {
      isAggressor: true,
      curHealth: 0,
    });
    const kage = makeBattleUser("kage", { isAggressor: false, curHealth: 100 });

    expect(didKageChallengerWin(challenger, kage)).toBe(false);
  });

  it("transfers the position only when the challenger survives", () => {
    const challenger = makeBattleUser("challenger", {
      isAggressor: true,
      curHealth: 100,
    });
    const kage = makeBattleUser("kage", { isAggressor: false, curHealth: 0 });

    expect(didKageChallengerWin(challenger, kage)).toBe(true);
  });

  it("does not count a draw or a fleeing challenger as a win", () => {
    const defeatedChallenger = makeBattleUser("challenger", {
      isAggressor: true,
      curHealth: 0,
    });
    const defeatedKage = makeBattleUser("kage", { curHealth: 0 });
    const fleeingChallenger = makeBattleUser("fleeing-challenger", {
      isAggressor: true,
      fledBattle: true,
    });
    const standingKage = makeBattleUser("standing-kage");

    expect(didKageChallengerWin(defeatedChallenger, defeatedKage)).toBe(false);
    expect(didKageChallengerWin(fleeingChallenger, standingKage)).toBe(false);
  });
});

describe("Kage seat change after a challenge", () => {
  const kageBattle = (challengerHealth: number, kageHealth: number) =>
    makeCompleteBattle({
      battleType: "KAGE_PVP",
      usersState: [
        makeBattleUser("challenger", {
          isAggressor: true,
          villageId: "village-1",
          curHealth: challengerHealth,
        }),
        makeBattleUser("kage", {
          isAggressor: false,
          villageId: "village-1",
          curHealth: kageHealth,
        }),
      ],
    });

  it("seats a winning challenger, so only they leave the Elder council", () => {
    const battle = kageBattle(100, 0);

    expect(didUserTakeKageSeat(battle, "challenger")).toBe(true);
    expect(didUserTakeKageSeat(battle, "kage")).toBe(false);
  });

  it("keeps a losing challenger's rank", () => {
    const battle = kageBattle(0, 100);

    expect(didUserTakeKageSeat(battle, "challenger")).toBe(false);
    expect(didUserTakeKageSeat(battle, "kage")).toBe(false);
  });

  it("never seats a summon or a user outside a Kage challenge", () => {
    const withSummon = kageBattle(100, 0);
    withSummon.usersState.push(
      makeBattleUser("summon", {
        isAggressor: true,
        isSummon: true,
        villageId: "village-1",
      }),
    );
    const arena = { ...kageBattle(100, 0), battleType: "ARENA" as const };

    expect(didUserTakeKageSeat(withSummon, "summon")).toBe(false);
    expect(didUserTakeKageSeat(arena, "challenger")).toBe(false);
  });
});

describeWithDatabase("Kage combat succession guard", () => {
  const tenure = new Date("2026-01-01T00:00:00Z");
  beforeEach(async () => {
    await resetTables(userData, village);
    const db = await getTestDatabase();
    await db.insert(village).values({
      id: "challenged",
      name: "Challenged",
      kageId: "kage",
      leaderUpdatedAt: tenure,
    });
    await insertUsers([
      {
        userId: "challenger",
        villageId: "challenged",
        rank: "ELITE JONIN",
        isElder: true,
      },
    ]);
  });
  it.each(["challenged", "elsewhere"])(
    "only seats a challenger who still belongs to the defeated village (%s)",
    async (currentVillage) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ villageId: currentVillage })
        .where(eq(userData.userId, "challenger"));
      const result = await updateVillageForUpdateKage(
        db,
        { userId: "challenger", villageId: "challenged" },
        { kageId: "kage", tenure: tenure.toISOString() },
      );
      expect(result.rowsAffected > 0).toBe(currentVillage === "challenged");
      expect(await db.query.village.findFirst()).toMatchObject({
        kageId: currentVillage === "challenged" ? "challenger" : "kage",
      });
      expect(await db.query.userData.findFirst()).toMatchObject({
        rank: "ELITE JONIN",
        isElder: currentVillage !== "challenged",
      });
    },
  );
});
