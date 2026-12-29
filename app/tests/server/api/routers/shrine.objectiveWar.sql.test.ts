import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  SHRINE_BATTLE_LOBBY_SECONDS,
  WAR_ESPIONAGE_TARGET,
  WAR_OBJECTIVES_PER_SIDE,
} from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleHistory,
  gameSetting,
  mpvpBattleQueue,
  mpvpBattleUser,
  notification,
  questHistory,
  sector,
  userData,
  village,
  villageAlliance,
  war,
  warAlly,
  warObjective,
  warParticipant,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import * as combatRouter from "@/server/api/routers/combat";
import { shrineRouter } from "@/server/api/routers/shrine";
import { startDeclaredWar } from "@/server/utils/war";
import { defaultWorldWarRules, resolveWarRules } from "@/validators/war";
import { storedBattle } from "../../../setup/battles";
import { insertDefaultAiProfile, insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { beforeStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

describeWithDatabase("shrine lobby objective war eligibility", () => {
  let lobbyId = "";
  let warId = "";

  beforeEach(async () => {
    await resetTables(
      battleHistory,
      battle,
      mpvpBattleUser,
      mpvpBattleQueue,
      aiProfile,
      gameSetting,
      notification,
      warAlly,
      warObjective,
      warParticipant,
      war,
      sector,
      questHistory,
      userData,
      villageAlliance,
      village,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    stubRateLimitTransport({ answerOtherRequests: true });
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "a", name: "a", sector: 100, kageId: "hero", tokens: 1000000 },
      { id: "b", name: "b", sector: 200, kageId: "foe", tokens: 1000000 },
    ]);
    await db.insert(villageAlliance).values({
      id: "enemy",
      villageIdA: "a",
      villageIdB: "b",
      status: "ENEMY",
    });
    await db.insert(sector).values([
      { sector: 101, villageId: "b" },
      { sector: 102, villageId: "b" },
      { sector: 103, villageId: "a" },
      { sector: 104, villageId: "a" },
    ]);
    await insertUsers(
      [
        { userId: "hero", villageId: "a" },
        { userId: "ally", villageId: "a" },
        { userId: "foe", villageId: "b" },
      ].map((user) => ({
        ...user,
        username: user.userId,
        status: "AWAKE",
        rank: "JONIN",
        experience: 1000,
        curHealth: 100,
        maxHealth: 100,
        curStamina: 100,
        maxStamina: 100,
        curChakra: 100,
        maxChakra: 100,
        sector: 101,
      })),
    );
    await insertDefaultAiProfile();

    // An enemy shrine lobby can already exist when elder approval selects its sector.
    const hero = callerForDatabase(shrineRouter, "hero", db);
    expect((await hero.challengeShrine({ sectorNumber: 101 })).success).toBe(true);
    lobbyId = (await db.query.mpvpBattleQueue.findFirst())!.id;
    for (const [userId, side] of [
      ["ally", "ATTACKER"],
      ["foe", "DEFENDER"],
    ] as const) {
      expect(
        (
          await callerForDatabase(shrineRouter, userId, db).joinShrineBattle({
            shrineBattleId: lobbyId,
            side,
          })
        ).success,
      ).toBe(true);
    }
    await db
      .update(mpvpBattleQueue)
      .set({
        createdAt: new Date(Date.now() - (SHRINE_BATTLE_LOBBY_SECONDS + 1) * 1000),
      })
      .where(eq(mpvpBattleQueue.id, lobbyId));
    await db.insert(gameSetting).values({
      id: "OBJECTIVE_WAR_enabled",
      name: "OBJECTIVE_WAR_enabled",
      value: 1,
      time: new Date(),
    });
    expect(
      await startDeclaredWar(db, {
        attackerVillageId: "a",
        attackerVillageName: "a",
        defenderVillageId: "b",
        defenderVillageName: "b",
        initiatedByUserId: "hero",
        warType: "VILLAGE_WAR",
        targetStructureRoute: "/townhall",
      }),
    ).toBe(true);
    const declared = (await db.query.war.findFirst())!;
    warId = declared.id;
    expect(declared.objectiveState?.objectives).toHaveLength(
      WAR_OBJECTIVES_PER_SIDE * 2,
    );
    expect(declared.objectiveState?.objectives).toContainEqual(
      expect.objectContaining({
        sector: 101,
        villageId: "b",
        destroyed: false,
      }),
    );
    expect(declared.objectiveState?.attackerEspionage).toBe(0);
    expect(declared.combatStartedAt!.getTime()).toBeGreaterThan(Date.now());
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await resetTables(gameSetting);
  });

  it.each([
    ["hidden during notice", false, 0],
    ["revealed during notice", false, WAR_ESPIONAGE_TARGET],
    ["hidden during active combat", true, 0],
  ] as const)(
    "rejects an existing lobby when its objective is %s",
    async (_name, active, espionage) => {
      const db = await getTestDatabase();
      const declared = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;
      await db
        .update(war)
        .set({
          combatStartedAt: new Date(Date.now() + (active ? -3600000 : 3600000)),
          objectiveState: { ...declared.objectiveState!, attackerEspionage: espionage },
        })
        .where(eq(war.id, warId));

      const result = await callerForDatabase(
        shrineRouter,
        "hero",
        db,
      ).initiateShrineBattle({
        shrineBattleId: lobbyId,
      });
      expect(result.success).toBe(false);
      expect(result.message).toContain(
        "unavailable until active combat and completed espionage",
      );
      expect(await db.query.battle.findMany()).toHaveLength(0);
      expect(await db.query.battleHistory.findMany()).toHaveLength(0);
      expect(
        (
          await db.query.mpvpBattleQueue.findFirst({
            where: eq(mpvpBattleQueue.id, lobbyId),
          })
        )?.battleId,
      ).toBeNull();
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(3);
      for (const user of await db.query.userData.findMany()) {
        expect(user.status).toBe("QUEUED");
        expect(user.battleId).toBeNull();
      }
    },
  );

  it.each([
    ["ally", "ATTACKER"],
    ["foe", "DEFENDER"],
  ] as const)(
    "requires %s in the shrine sector to join and launch",
    async (userId, side) => {
      const db = await getTestDatabase();
      const declared = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;
      await db.update(war).set({
        combatStartedAt: new Date(Date.now() - 3600000),
        objectiveState: {
          ...declared.objectiveState!,
          attackerEspionage: WAR_ESPIONAGE_TARGET,
        },
      });
      await db.update(userData).set({ sector: 102 }).where(eq(userData.userId, userId));

      const input = { shrineBattleId: lobbyId };
      const hero = callerForDatabase(shrineRouter, "hero", db);
      const launch = await hero.initiateShrineBattle(input);
      expect(launch.success).toBe(false);
      expect(launch.message).toContain("sector");
      expect(await db.query.battle.findFirst()).toBeUndefined();
      const viewer = callerForDatabase(shrineRouter, userId, db);
      expect(await viewer.getShrineBattles({ sectorNumber: 101 })).toEqual([]);
      expect((await viewer.leaveShrineBattle(input)).success).toBe(true);
      const joined = await viewer.joinShrineBattle({ ...input, side });
      expect(joined.success).toBe(false);
      expect(joined.message).toContain("sector");
      if (side === "ATTACKER") {
        const created = await viewer.challengeShrine({ sectorNumber: 101 });
        expect(created.success).toBe(false);
        expect(created.message).toContain("sector");
      }
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(2);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
      ).toMatchObject({ status: "AWAKE" });
    },
  );

  it("rejects a queued attack if its objective was destroyed before launch", async () => {
    const db = await getTestDatabase();
    const declared = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;
    const state = declared.objectiveState!;
    await db
      .update(war)
      .set({
        combatStartedAt: new Date(Date.now() - 3600000),
        objectiveState: {
          ...state,
          attackerEspionage: WAR_ESPIONAGE_TARGET,
          objectives: state.objectives.map((objective) =>
            objective.sector === 101
              ? { ...objective, destroyed: true, hp: 0 }
              : objective,
          ),
        },
      })
      .where(eq(war.id, warId));
    const result = await callerForDatabase(
      shrineRouter,
      "hero",
      db,
    ).initiateShrineBattle({ shrineBattleId: lobbyId });
    expect(result.success).toBe(false);
    expect(result.message).toContain("destroyed");
    expect(await db.query.battle.findMany()).toHaveLength(0);
  });

  const seedTemporaryWorldWarShrine = async () => {
    const db = await getTestDatabase();
    const sectorNumber = 101;
    await db.update(war).set({
      type: "WORLD_WAR",
      combatStartedAt: new Date(Date.now() - 3600000),
      rules: resolveWarRules(defaultWorldWarRules),
      objectiveState: null,
    });
    await db.insert(warParticipant).values(
      ["a", "b"].map((villageId) => ({
        id: villageId,
        warId,
        villageId,
        warHealth: 100,
        warHealthMax: 100,
        espionage: villageId === "a" ? WAR_ESPIONAGE_TARGET : 0,
      })),
    );
    await db.delete(sector).where(eq(sector.sector, sectorNumber));
    await db.insert(warObjective).values({
      warId,
      sector: sectorNumber,
      villageId: "b",
      isTemporary: true,
      hp: 100,
      maxHp: 100,
    });
    return db;
  };

  it.each([
    ["joins", "foe"],
    ["leaves", "guard"],
    ["is replaced", "sub"],
  ] as const)(
    "keeps the World War lobby open if a defender %s before the launch claim",
    async (change, expectedDefender) => {
      const db = await seedTemporaryWorldWarShrine();
      const input = { shrineBattleId: lobbyId };
      await insertUsers([
        { userId: "guard", username: "guard", isAi: true, inShrines: true },
        {
          userId: "sub",
          username: "sub",
          villageId: "b",
          status: "AWAKE",
          sector: 101,
        },
      ]);
      const foe = callerForDatabase(shrineRouter, "foe", db);
      const leave = async () =>
        expect((await foe.leaveShrineBattle(input)).success).toBe(true);
      if (change === "joins") await leave();
      const delayed = beforeStatements(db, mpvpBattleQueue, [
        async () => {
          if (change !== "joins") await leave();
          if (change !== "leaves") {
            const defender = callerForDatabase(shrineRouter, expectedDefender, db);
            const joined = await defender.joinShrineBattle({
              ...input,
              side: "DEFENDER",
            });
            expect(joined.success, joined.message).toBe(true);
          }
        },
      ]);
      const hero = callerForDatabase(shrineRouter, "hero", delayed);
      const launch = await hero.initiateShrineBattle(input);
      expect(launch.success, launch.message).toBe(false);
      expect(launch.message).toContain("roster changed");
      expect(await db.query.battle.findFirst()).toBeUndefined();
      expect((await db.query.mpvpBattleQueue.findFirst())?.battleId).toBeNull();
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "foe") }),
      ).toMatchObject({
        status: change === "joins" ? "QUEUED" : "AWAKE",
        battleId: null,
      });

      const retry = await hero.initiateShrineBattle(input);
      expect(retry.success, retry.message).toBe(true);
      const saved = (await storedBattle(db, retry.battleId!))!;
      expect(saved.usersState.map((u) => u.controllerId).sort()).toEqual(
        ["ally", "hero", expectedDefender].sort(),
      );
    },
  );

  it("keeps exits open but rejects both sides at a destroyed World War shrine", async () => {
    const db = await seedTemporaryWorldWarShrine();
    const input = { shrineBattleId: lobbyId };
    const sectorNumber = 101;
    await db.update(village).set({ kageId: "another" }).where(eq(village.id, "b"));
    const hidden = callerForDatabase(shrineRouter, "foe", db);
    const read = () => hidden.getSectorShrine({ sector: sectorNumber });
    expect((await read()).canDefendHiddenShrine).toBe(true);
    await db.update(warObjective).set({ destroyed: true, hp: 0 });
    const masked = await read();
    expect(masked.canDefendHiddenShrine).toBe(false);
    expect(masked.warData?.[0]?.warObjectives).toEqual([]);
    for (const [userId, side] of [
      ["foe", "DEFENDER"],
      ["ally", "ATTACKER"],
    ] as const) {
      const viewer = callerForDatabase(shrineRouter, userId, db);
      expect((await viewer.leaveShrineBattle(input)).success).toBe(true);
      const result = await viewer.joinShrineBattle({ ...input, side });
      expect(result.success).toBe(false);
      expect(result.message).toContain("destroyed");
      expect(
        (await viewer.getShrineBattles({ sectorNumber }))[0]?.viewerSide,
      ).toBeNull();
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, userId) }))
          ?.status,
      ).toBe("AWAKE");
    }
    expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(1);
  });

  it("reads wars only when the polled lobby lists a battle", async () => {
    const db = await getTestDatabase();
    await db
      .update(mpvpBattleQueue)
      .set({ createdAt: new Date(), sector: 102 })
      .where(eq(mpvpBattleQueue.id, lobbyId));
    const hero = callerForDatabase(shrineRouter, "hero", db);
    const empty = await recordQueries(() =>
      hero.getShrineBattles({ sectorNumber: 101 }),
    );
    expect(empty.result).toEqual([]);
    expect(empty.statements.some((statement) => /`War`/.test(statement))).toBe(false);
    await db
      .update(mpvpBattleQueue)
      .set({ sector: 101 })
      .where(eq(mpvpBattleQueue.id, lobbyId));
    const listed = await recordQueries(() =>
      hero.getShrineBattles({ sectorNumber: 101 }),
    );
    expect(listed.result.map(({ id }) => id)).toEqual([lobbyId]);
    expect(listed.result[0]?.viewerSide).toBe("ATTACKER");
    const warRead = listed.statements.find((query) => query.includes("`War`"));
    expect(warRead).toMatch(/`WarObjective`.*`sector` = 101/);
    expect(warRead).not.toContain("`shrineSettings`");
  });

  it("releases the lobby when battle setup throws", async () => {
    const db = await getTestDatabase();
    const declared = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;
    await db
      .update(war)
      .set({
        combatStartedAt: new Date(Date.now() - 3600000),
        objectiveState: {
          ...declared.objectiveState!,
          attackerEspionage: WAR_ESPIONAGE_TARGET,
        },
      })
      .where(eq(war.id, warId));
    vi.spyOn(combatRouter, "initiateBattle").mockRejectedValue(
      new Error("setup failed"),
    );

    await expect(
      callerForDatabase(shrineRouter, "hero", db).initiateShrineBattle({
        shrineBattleId: lobbyId,
      }),
    ).rejects.toThrow("setup failed");
    expect(
      (
        await db.query.mpvpBattleQueue.findFirst({
          where: eq(mpvpBattleQueue.id, lobbyId),
        })
      )?.battleId,
    ).toBeNull();
  });

  it("allows the rejected lobby to retry after combat starts and espionage completes", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(shrineRouter, "hero", db);
    expect(
      (await caller.initiateShrineBattle({ shrineBattleId: lobbyId })).success,
    ).toBe(false);
    const declared = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;
    await db
      .update(war)
      .set({
        combatStartedAt: new Date(Date.now() - 3600000),
        objectiveState: {
          ...declared.objectiveState!,
          attackerEspionage: WAR_ESPIONAGE_TARGET,
        },
      })
      .where(eq(war.id, warId));

    const result = await caller.initiateShrineBattle({ shrineBattleId: lobbyId });
    expect(result.success, result.message).toBe(true);
    expect(result).not.toHaveProperty("userPatch");
    expect(result).not.toHaveProperty("userDelta");
    expect(result.battleId).toBeTruthy();
    const saved = (await storedBattle(db, result.battleId!))!;
    expect(saved.battleType).toBe("SHRINE_WAR");
    expect(saved.extraState.wars[warId]?.objectiveState?.attackerEspionage).toBe(
      WAR_ESPIONAGE_TARGET,
    );
    expect(
      (
        await db.query.mpvpBattleQueue.findFirst({
          where: eq(mpvpBattleQueue.id, lobbyId),
        })
      )?.battleId,
    ).toBe(saved.id);
    for (const user of await db.query.userData.findMany()) {
      expect(user.status).toBe("BATTLE");
      expect(user.battleId).toBe(saved.id);
    }
  });
});
