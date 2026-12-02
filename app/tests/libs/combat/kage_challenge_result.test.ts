import { beforeEach, describe, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  battle,
  battleHistory,
  dataBattleAction,
  userData,
  village,
} from "@/drizzle/schema";
import { settlementWrites } from "@/libs/combat/database";
import { calcBattleResult, didKageChallengerWin } from "@/libs/combat/settlement";
import type { PusherClient } from "@/libs/pusher";
import { updateVillageForUpdateKage } from "@/queries/combat";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { deferred } from "../../setup/deferred";
import { insertUsers } from "../../setup/factories";
import { aroundStatements } from "../../setup/statements";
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

describeWithDatabase("Kage office settlement", () => {
  const tenure = new Date("2026-01-01T00:00:00Z");
  beforeEach(async () => {
    await resetTables(battle, battleHistory, dataBattleAction, userData, village);
  });

  it.each(["current tenure", "stale tenure", "departed challenger", "changed office"])(
    "clears Elder office only with a confirmed seat transfer (%s)",
    async (scenario) => {
      const db = await getTestDatabase();
      const transfers = scenario === "current tenure";
      const currentVillage =
        scenario === "departed challenger" ? "elsewhere" : "challenged";
      await db.insert(village).values({
        id: "challenged",
        name: "Challenged",
        kageId: "kage",
        leaderUpdatedAt:
          scenario === "stale tenure" || scenario === "changed office"
            ? new Date(tenure.getTime() + 1000)
            : tenure,
      });
      await insertUsers([
        {
          userId: "challenger",
          villageId: currentVillage,
          rank: "ELITE JONIN",
          isElder: scenario !== "changed office",
          status: "BATTLE",
          battleId: "kage-settlement",
          regeneration: 0,
        },
      ]);
      const snapshot = makeCompleteBattle({
        id: "kage-settlement",
        battleType: "KAGE_PVP",
        rewardScaling: 1,
        usersState: [
          makeBattleUser("challenger", {
            isAggressor: true,
            villageId: "challenged",
            rank: "ELITE JONIN",
            isElder: true,
            curHealth: 100,
            sector: 1,
          }),
          makeBattleUser("kage", {
            isAggressor: false,
            villageId: "challenged",
            curHealth: 0,
          }),
        ],
        extraState: {
          kageMatch: {
            id: "challenge",
            villageId: "challenged",
            kageId: "kage",
            tenure: tenure.toISOString(),
            ai: false,
          },
        },
      });
      await db.insert(battle).values(snapshot);
      const result = calcBattleResult(snapshot, "challenger")!;
      expect(result.outcome).toBe("Won");
      const userSaved = deferred();
      // Hold succession until the ordinary user save commits: both writes still start together.
      const client = aroundStatements(
        aroundStatements(
          db,
          userData,
          async (run) => {
            const saved = await run();
            userSaved.resolve();
            return saved;
          },
          { when: (values) => values.battleId === null },
        ),
        village,
        async (run) => {
          await userSaved.promise;
          return run();
        },
        { operations: ["execute"] },
      );
      const trigger = vi.fn<PusherClient["trigger"]>(async () => {});
      await Promise.all(
        settlementWrites(
          client,
          { trigger } as unknown as PusherClient,
          snapshot,
          result,
          "challenger",
          true,
        ),
      );
      expect(await db.query.village.findFirst()).toMatchObject({
        kageId: transfers ? "challenger" : "kage",
      });
      expect(await db.query.userData.findFirst()).toMatchObject({
        rank: "ELITE JONIN",
        villageId: currentVillage,
        isElder: !transfers && scenario !== "changed office",
        battleId: null,
        status: "AWAKE",
      });
      expect(snapshot.usersState[0]?.isElder).toBe(!transfers);
      expect(result.profileUpdate).toBeUndefined();
      expect(trigger).toHaveBeenCalledTimes(1);
      const presence = trigger.mock.calls[0]?.[2];
      expect(presence).toMatchObject({ userId: "challenger" });
      if (transfers) expect(presence).toMatchObject({ isElder: false });
      else expect(presence).not.toHaveProperty("isElder");
    },
  );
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
