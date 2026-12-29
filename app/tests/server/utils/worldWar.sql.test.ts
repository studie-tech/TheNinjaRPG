import { beforeEach, expect, it, spyOn } from "bun:test";
import { and, eq, gt, inArray } from "drizzle-orm";
import {
  ELDER_MIN_VOTING_COUNT,
  TERR_BOT_ID,
  VILLAGE_SYNDICATE_ID,
  WAR_CAMP_SCORE_PER_WIN,
  WAR_ESPIONAGE_TARGET,
  WAR_MINIMUM_MEMBERS_REQUIRED,
  WAR_VICTORY_STRUCTURE_BOOST_LEVELS,
  WAR_VICTORY_TOKEN_BONUS,
  WAR_WINNING_BOOST_REGEN_PERC,
  WAR_WINNING_BOOST_TRAINING_PERC,
  WORLD_WAR_SHRINES_PER_SIDE,
} from "@/drizzle/constants";
import {
  actionLog,
  aiProfile,
  battle,
  battleHistory,
  clan,
  gameSetting,
  logBattleLengths,
  mpvpBattleQueue,
  mpvpBattleUser,
  notification,
  quest,
  questHistory,
  sector,
  userData,
  userRequest,
  userVote,
  village,
  villageAlliance,
  villageElderVote,
  villageStructure,
  war,
  warActionReceipt,
  warAlly,
  warCamp,
  warCampScore,
  warContribution,
  warCypherHunt,
  warCypherHuntParticipant,
  warehouseMember,
  warKill,
  warMercenary,
  warObjective,
  warParticipant,
} from "@/drizzle/schema";
import { getAttackerRole, getTradeBlock } from "@/libs/caravan";
import { updateBattle } from "@/libs/combat/database";
import { settleObjectiveWarCombat } from "@/libs/combat/objectiveWar";
import type { CombatResult } from "@/libs/combat/types";
import { isObjectiveWarActive } from "@/libs/objectiveWar";
import { Pusher } from "@/libs/pusher";
import { deleteWarKillForRemoveFromClan2 } from "@/queries/clan";
import { fetchBattleEssentials } from "@/queries/combat";
import { ANNOUNCEMENT_SELECT_BATCH_SIZE } from "@/queries/notifications";
import { deleteWarKillForDeleteUserInternal2 } from "@/queries/staff";
import { listWarForGetSectorData } from "@/queries/travel";
import {
  executeCreateCypherQueue,
  fetchActiveWar,
  fetchSettlementWar,
  findWarForCompleteWarMission,
  findWarForStartWarMission,
  findWarForUserWarMission,
  insertWorldWarCypherHunt,
  listActiveWarsWithRules,
  updateUserDataForStartWarMission,
} from "@/queries/war";
import { listOpenWars } from "@/queries/warehouse";
import { lockActiveWorldWar } from "@/queries/worldWar";
import { clanRouter } from "@/server/api/routers/clan";
import { kageRouter } from "@/server/api/routers/kage";
import { questsRouter } from "@/server/api/routers/quests";
import { shrineRouter } from "@/server/api/routers/shrine";
import { villageRouter } from "@/server/api/routers/village";
import {
  fetchActiveWars,
  fetchActiveWarsForShrine,
  warRouter,
} from "@/server/api/routers/war";
import { warehouseRouter } from "@/server/api/routers/warehouse";
import * as gameSettings from "@/server/utils/caches/gameSettings";
import { syncWarCamps } from "@/server/utils/objectiveWar";
import * as warPush from "@/server/utils/push/war";
import * as sentry from "@/server/utils/sentry";
import { canEnterWarCampSector } from "@/server/utils/warMercenary";
import {
  adminEndWorldWar,
  applyWorldWarAction,
  applyWorldWarDailyReset,
  fetchWorldWarRules,
  finishWorldWarSettlement,
  handleWorldWarEnd,
  resolveWorldWarCamp,
  settleWorldWarSchedule,
  spawnWorldWarCypherHunt,
  startWorldWar,
} from "@/server/utils/worldWar";
import { getUtcDayKey, nextUtcDayAt, periodStart } from "@/utils/time";
import { SimpleObjective } from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";
import { defaultWarRules, defaultWorldWarRules } from "@/validators/war";
import { makeCompleteBattle, makeUser } from "../../setup/combat";
import { cypherRaid } from "../../setup/cypherBoss";
import {
  insertClans,
  insertDefaultAiProfile,
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../setup/factories";
import {
  aroundStatements,
  beforeStatements,
  failStatements,
  inTransactions,
  interceptExecute,
  pollUntil,
  sqlText,
} from "../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  lockWaitObserved,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const seedWorld = async () => {
  const db = await getTestDatabase();
  await db.insert(village).values([
    {
      id: "v-konoki",
      name: "Konoki",
      type: "VILLAGE",
      sector: 10,
      kageId: "kage-konoki",
      allianceSystem: true,
      pvpDisabled: false,
      tokens: 1_000_000,
    },
    {
      id: "v-shroud",
      name: "Shroud",
      type: "VILLAGE",
      sector: 20,
      kageId: "kage-shroud",
      allianceSystem: true,
      pvpDisabled: false,
      tokens: 1_000_000,
    },
    {
      id: "f-hideout",
      name: "Shadow Hideout",
      type: "HIDEOUT",
      sector: 30,
      kageId: "leader-hideout",
      allianceSystem: false,
      pvpDisabled: false,
      tokens: 500_000,
    },
    {
      id: VILLAGE_SYNDICATE_ID,
      name: "Syndicate",
      type: "OUTLAW",
      sector: 484,
      kageId: "syn-leader",
      allianceSystem: false,
      pvpDisabled: false,
      tokens: 500_000,
    },
    // Excluded settlements
    {
      id: "v-horizon",
      name: "Horizon",
      type: "VILLAGE",
      sector: 40,
      kageId: "kage-horizon",
      allianceSystem: false,
      pvpDisabled: false,
    },
    {
      id: "v-freedom",
      name: "Freedom State",
      type: "SAFEZONE",
      sector: 50,
      kageId: "kage-freedom",
      allianceSystem: false,
      pvpDisabled: false,
    },
    {
      id: "v-wake",
      name: "Wake Island",
      type: "VILLAGE",
      sector: 60,
      kageId: "kage-wake",
      allianceSystem: true,
      pvpDisabled: true,
    },
  ]);

  await db.insert(villageStructure).values([
    {
      id: "s-k-1",
      villageId: "v-konoki",
      name: "Town Hall",
      route: "/townhall",
      image: "",
      level: 8,
    },
    {
      id: "s-k-2",
      villageId: "v-konoki",
      name: "Unbuilt",
      route: "/unbuilt",
      image: "",
      level: 0,
    },
    {
      id: "s-s-1",
      villageId: "v-shroud",
      name: "Town Hall",
      route: "/townhall",
      image: "",
      level: 7,
    },
    {
      id: "s-s-2",
      villageId: "v-shroud",
      name: "Unbuilt",
      route: "/unbuilt",
      image: "",
      level: 0,
    },
    {
      id: "s-f-1",
      villageId: "f-hideout",
      name: "Faction Hall",
      route: "/clanhall",
      image: "",
      level: 6,
    },
    {
      id: "s-syn-1",
      villageId: VILLAGE_SYNDICATE_ID,
      name: "Town Hall",
      route: "/townhall",
      image: "",
      level: 5,
    },
  ]);

  await insertUsers([
    { userId: "owner-1", username: "Owner", role: "OWNER", villageId: "v-konoki" },
    { userId: "mod-1", username: "Mod", role: "MODERATOR", villageId: "v-konoki" },
    { userId: "kage-konoki", username: "KageK", villageId: "v-konoki", sector: 10 },
    { userId: "kage-shroud", username: "KageS", villageId: "v-shroud", sector: 20 },
    { userId: "leader-hideout", username: "LeadH", villageId: "f-hideout", sector: 30 },
    {
      userId: "outlaw-1",
      username: "Outlaw1",
      villageId: VILLAGE_SYNDICATE_ID,
      sector: 484,
    },
    {
      userId: "cypher-boss",
      username: "CypherBoss",
      isAi: true,
      isSummon: false,
      maxHealth: 1000,
      curHealth: 1000,
      villageId: null,
    },
  ]);

  // Seed normal owned shrines that must remain untouched by World War temporary shrines
  await db.insert(sector).values([
    { sector: 11, villageId: "v-konoki", shrineLevel: 2 },
    { sector: 12, villageId: "v-konoki", shrineLevel: 1 },
    { sector: 21, villageId: "v-shroud", shrineLevel: 3 },
  ]);

  return db;
};

const seedWarCouncils = () =>
  insertUsers(
    ["v-konoki", "v-shroud"].flatMap((villageId) =>
      Array.from({ length: WAR_MINIMUM_MEMBERS_REQUIRED }, (_, index) => ({
        userId: `${villageId}-${index}`,
        username: `${villageId}-${index}`,
        villageId,
        isElder: index < ELDER_MIN_VOTING_COUNT,
      })),
    ),
  );

describeWithDatabase("World War end-to-end SQL lifecycle", () => {
  beforeEach(async () => {
    await resetTables(
      aiProfile,
      battleHistory,
      battle,
      logBattleLengths,
      mpvpBattleUser,
      mpvpBattleQueue,
      warCypherHuntParticipant,
      warCypherHunt,
      warCampScore,
      warCamp,
      warObjective,
      warParticipant,
      warContribution,
      warActionReceipt,
      warKill,
      warMercenary,
      warAlly,
      war,
      warehouseMember,
      villageElderVote,
      userRequest,
      userVote,
      villageAlliance,
      notification,
      questHistory,
      quest,
      actionLog,
      gameSetting,
      sector,
      villageStructure,
      clan,
      userData,
      village,
    );
  });

  it("keeps defender settings private and scopes shrine reads to the viewer's current sector", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const saved = (await fetchSettlementWar(db, started.warId))!;
    expect(saved.participants[0]?.village).toHaveProperty("shrineSettings");
    expect(saved.participants[0]?.village).not.toHaveProperty("structures");
    const wars = callerForDatabase(warRouter, "kage-konoki", db);
    const active = (await wars.getActiveWars({ villageId: "v-konoki" }))[0]!;
    expect(active.participants?.[0]).not.toHaveProperty("killsByDay");
    expect(
      active.participants?.find((p) => p.villageId === "v-konoki")?.village,
    ).toEqual({ name: "Konoki", sector: 10 });
    expect(active.warObjectives).toHaveLength(saved.warObjectives.length);
    const summary = await recordQueries(() =>
      wars.getActiveWars({ villageId: "v-konoki", isSummary: true }),
    );
    expect(summary.result).toEqual([{ ...active, warObjectives: [] }]);
    expect(summary.statements.join("\n")).not.toContain("`WarObjective`");

    const local = saved.warObjectives[0]!;
    const elsewhere = saved.warObjectives[1]!;
    const attack = await recordQueries(() =>
      fetchActiveWarsForShrine(db, local.sector),
    );
    expect(attack.statements).toHaveLength(1);
    expect(attack.result[0]?.warObjectives).toEqual([local]);
    expect(attack.result[0]?.participants).toHaveLength(saved.participants.length);
    expect(attack.result[0]?.participants).toEqual(
      expect.arrayContaining(saved.participants),
    );
    await db.update(userData).set({ status: "AWAKE", sector: local.sector });
    const [mapWar] = await listWarForGetSectorData(db);
    expect(mapWar).not.toHaveProperty("warObjectives");
    const shrine = callerForDatabase(shrineRouter, "kage-konoki", db);
    for (const sector of [local.sector, elsewhere.sector]) {
      const result = await shrine.getSectorShrine({ sector });
      expect(result.warData?.[0]?.warObjectives).toEqual([local]);
    }
    const hidden = await callerForDatabase(shrineRouter, "mod-1", db).getSectorShrine({
      sector: local.sector,
    });
    expect(hidden.warData?.[0]?.warObjectives).toEqual([]);
  });

  it("shows all shrines but allows sabotage only at a living enemy's local shrine", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const userId = "kage-konoki";
    const viewer = callerForDatabase(warRouter, userId, db);
    await db.update(warParticipant).set({ espionage: WAR_ESPIONAGE_TARGET });
    const panel = await viewer.getObjectiveWarInfo({ warId: started.warId });
    if (!panel) throw new Error("Missing World War panel");
    const objectives = panel.war.warObjectives;
    expect(objectives).toHaveLength(
      panel.war.participants.length * WORLD_WAR_SHRINES_PER_SIDE,
    );
    await insertQuests([
      {
        id: "sabotage",
        questType: "war",
        questRank: "C",
        hidden: false,
        content: {
          objectives: [
            SimpleObjective.parse({ id: "target", task: "sabotage", value: 10 }),
          ],
        },
      },
    ]);
    const startAt = async (sector: number) => {
      await db
        .update(userData)
        .set({ sector, status: "AWAKE", rank: "JONIN" })
        .where(eq(userData.userId, userId));
      return viewer.startWarMission({
        warId: started.warId,
        questId: "sabotage",
        objectiveId: "target",
      });
    };
    const readyAt = async (sector: number) => {
      const result = await startAt(sector);
      expect(result.success, result.message).toBe(true);
      const warMission = {
        ...result.userPatch!.warMission!,
        endsAt: new Date(Date.now() - 1000).toISOString(),
      };
      await db.update(userData).set({ warMission }).where(eq(userData.userId, userId));
      return warMission;
    };
    const disbanded = objectives.find((o) => o.villageId === "f-hideout")!;
    const shrineKey = eq(warObjective.sector, disbanded.sector);
    await db.update(warObjective).set({ hp: 1 }).where(shrineKey);
    const pending = await readyAt(disbanded.sector);
    await db.delete(village).where(eq(village.id, "f-hideout"));
    expect(await viewer.completeWarMission({ attemptId: pending.id })).toMatchObject({
      success: false,
      message: "The sabotage target is no longer available",
    });
    expect(await db.query.warObjective.findFirst({ where: shrineKey })).toMatchObject({
      hp: 1,
      destroyed: false,
    });
    expect(await db.query.warActionReceipt.findMany()).toEqual([]);
    const [afterDisband, local] = await Promise.all([
      viewer.getObjectiveWarInfo({ warId: started.warId }),
      callerForDatabase(shrineRouter, userId, db).getSectorShrine({
        sector: disbanded.sector,
      }),
    ]);
    expect(afterDisband?.attempt).toEqual(pending);
    expect(afterDisband?.contributions).toEqual([]);
    expect(afterDisband?.war.warObjectives).toEqual(
      objectives.filter((o) => o.villageId !== "f-hideout"),
    );
    expect(local.warData?.[0]?.warObjectives).toEqual([]);
    await viewer.cancelWarMission({ attemptId: pending.id });
    await db
      .update(warParticipant)
      .set({ eliminatedAt: new Date() })
      .where(eq(warParticipant.villageId, VILLAGE_SYNDICATE_ID));
    for (const owner of ["v-konoki", "f-hideout", VILLAGE_SYNDICATE_ID]) {
      const shrine = objectives.find((o) => o.villageId === owner)!;
      expect(await startAt(shrine.sector)).toMatchObject({
        success: false,
        message: expect.stringContaining("enemy objective shrine"),
      });
    }
    const target = objectives.find((o) => o.villageId === "v-shroud")!;
    const attempt = await readyAt(target.sector);
    const reads = await recordQueries(() =>
      Promise.all([
        findWarForStartWarMission(db, attempt, userId),
        findWarForUserWarMission(db, userId, attempt.id),
        findWarForCompleteWarMission(db, attempt),
      ]),
    );
    expect(reads.statements).toHaveLength(3);
    for (const result of reads.result) expect(result?.warObjectives).toEqual([target]);
    expect(await findWarForUserWarMission(db, userId, "other")).toBeUndefined();
    const completed = await viewer.completeWarMission({ attemptId: attempt.id });
    expect(completed.success, completed.message).toBe(true);
    const damaged = await db.query.warObjective.findFirst({
      where: eq(warObjective.sector, target.sector),
    });
    expect(damaged?.hp).toBe(target.hp - attempt.value);
  });

  it("opens only the local defender lobby while World War objectives are masked", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const saved = (await fetchSettlementWar(db, started.warId))!;
    const [local, elsewhere] = saved.warObjectives.filter(
      (o) => o.villageId === "v-konoki",
    );
    if (!local || !elsewhere) throw new Error("Expected two Konoki shrines");
    const viewer = callerForDatabase(shrineRouter, "mod-1", db);
    const read = () => viewer.getSectorShrine({ sector: local.sector });
    await db.update(userData).set({ status: "AWAKE", sector: local.sector });
    expect((await read()).canDefendHiddenShrine).toBe(false);

    await db.insert(mpvpBattleQueue).values({
      id: "party",
      sector: elsewhere.sector,
      battleType: "SHRINE_BATTLE",
      attackerEntityId: "v-shroud",
      defenderEntityId: "v-konoki",
    });
    const queued = await recordQueries(() =>
      fetchActiveWarsForShrine(db, { shrineBattleId: "party" }),
    );
    expect(queued.statements).toHaveLength(1);
    expect(queued.result[0]?.warObjectives).toEqual([elsewhere]);
    expect(queued.result[0]?.participants).toEqual(
      expect.arrayContaining(saved.participants),
    );
    await db.insert(mpvpBattleUser).values({
      id: "attacker",
      clanBattleId: "party",
      userId: "kage-shroud",
      slot: 0,
      side: "ATTACKER",
    });
    expect((await read()).canDefendHiddenShrine).toBe(false);
    await db.update(mpvpBattleQueue).set({ sector: local.sector });
    const underAttack = await read();
    expect(underAttack.sectorData).toBeUndefined();
    expect(underAttack.warData?.[0]?.warObjectives).toEqual([]);
    expect(underAttack.canDefendHiddenShrine).toBe(true);
    const [lobby] = await viewer.getShrineBattles({ sectorNumber: local.sector });
    expect(lobby?.viewerSide).toBe("DEFENDER");

    await db.update(mpvpBattleQueue).set({ defenderEntityId: "f-hideout" });
    expect((await read()).canDefendHiddenShrine).toBe(false);
    await db.update(mpvpBattleQueue).set({ defenderEntityId: "v-konoki" });
    await db
      .update(warParticipant)
      .set({ warHealth: 0 })
      .where(eq(warParticipant.villageId, "v-konoki"));
    expect((await read()).canDefendHiddenShrine).toBe(false);
  });

  it.each(["challenge", "first seat", "join"] as const)(
    "releases a shrine participant when the World War ends before the %s write",
    async (stage) => {
      const db = await seedWorld();
      const started = await startWorldWar(db, "owner-1");
      if (!started.success) throw new Error(started.message);
      const active = (await fetchSettlementWar(db, started.warId))!;
      const shrine = active.warObjectives.find((o) => o.villageId === "v-shroud")!;
      await db.update(warParticipant).set({ espionage: WAR_ESPIONAGE_TARGET });
      await db.update(userData).set({ status: "AWAKE", sector: shrine.sector });
      if (stage === "join") {
        await db.insert(mpvpBattleQueue).values({
          id: "party",
          sector: shrine.sector,
          battleType: "SHRINE_BATTLE",
          attackerEntityId: "v-konoki",
          defenderEntityId: "v-shroud",
        });
        const teammate = callerForDatabase(shrineRouter, "mod-1", db);
        const joined = await teammate.joinShrineBattle({
          shrineBattleId: "party",
          side: "ATTACKER",
        });
        expect(joined.success, joined.message).toBe(true);
      }
      const delayed = beforeStatements(
        db,
        stage === "challenge" ? mpvpBattleQueue : mpvpBattleUser,
        [async () => expect(await adminEndWorldWar(db, "owner-1", active)).toBe(true)],
      );
      const caller = callerForDatabase(shrineRouter, "kage-konoki", delayed);
      const result =
        stage === "join"
          ? await caller.joinShrineBattle({ shrineBattleId: "party", side: "ATTACKER" })
          : await caller.challengeShrine({ sectorNumber: shrine.sector });
      expect(result.success, result.message).toBe(false);
      expect(await db.query.war.findFirst()).toBeUndefined();
      expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(0);
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(0);
      expect(
        await db.query.userData.findMany({ where: eq(userData.status, "QUEUED") }),
      ).toHaveLength(0);
      expect(
        await db.query.userData.findFirst({
          where: eq(userData.userId, "kage-konoki"),
        }),
      ).toMatchObject({ status: "AWAKE" });
    },
  );

  it.each(["challenger", "shrine owner", "joining attacker"] as const)(
    "rejects shrine admission when the %s falls before the write",
    async (eliminated) => {
      const db = await seedWorld();
      const started = await startWorldWar(db, "owner-1");
      if (!started.success) throw new Error(started.message);
      const active = (await fetchSettlementWar(db, started.warId))!;
      const shrine = active.warObjectives.find((o) => o.villageId === "v-shroud")!;
      await db.update(warParticipant).set({ espionage: WAR_ESPIONAGE_TARGET });
      await db.update(userData).set({ status: "AWAKE", sector: shrine.sector });
      const joining = eliminated === "joining attacker";
      const input = { sectorNumber: shrine.sector };
      if (joining) {
        const hero = callerForDatabase(shrineRouter, "kage-konoki", db);
        const party = await hero.challengeShrine(input);
        expect(party.success, party.message).toBe(true);
      }
      const lobby = await db.query.mpvpBattleQueue.findFirst();
      const delayed = beforeStatements(db, joining ? mpvpBattleUser : mpvpBattleQueue, [
        async () => {
          expect(
            await applyWorldWarAction(db, active, {
              id: "shrine-elimination",
              userId: "outlaw-1",
              sideVillageId: VILLAGE_SYNDICATE_ID,
              targetVillageId: eliminated === "shrine owner" ? "v-shroud" : "f-hideout",
              damage: defaultWorldWarRules.townhallHp,
            }),
          ).toBe(true);
        },
      ]);
      const caller = callerForDatabase(shrineRouter, "leader-hideout", delayed);
      const result = joining
        ? await caller.joinShrineBattle({ shrineBattleId: lobby!.id, side: "ATTACKER" })
        : await caller.challengeShrine(input);
      expect(result.success, result.message).toBe(false);
      expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(joining ? 1 : 0);
      expect(
        (await db.query.mpvpBattleUser.findMany()).map((seat) => seat.userId),
      ).toEqual(joining ? ["kage-konoki"] : []);
      expect(
        await db.query.userData.findFirst({
          where: eq(userData.userId, "leader-hideout"),
        }),
      ).toMatchObject({ status: "AWAKE" });
    },
  );

  it.each(["open", "claimed"])(
    "releases only open shrine lobbies when an attacker from a third village falls (%s)",
    async (state) => {
      const db = await seedWorld();
      const started = await startWorldWar(db, "owner-1");
      if (!started.success) throw new Error(started.message);
      const active = (await fetchSettlementWar(db, started.warId))!;
      const shrine = active.warObjectives.find((o) => o.villageId === "v-shroud")!;
      await db.update(warParticipant).set({ espionage: WAR_ESPIONAGE_TARGET });
      await db.update(userData).set({ status: "AWAKE", sector: shrine.sector });
      await db.insert(mpvpBattleQueue).values({
        id: "party",
        sector: shrine.sector,
        battleType: "SHRINE_BATTLE",
        attackerEntityId: "v-konoki",
        defenderEntityId: "v-shroud",
      });
      const party = ["kage-konoki", "mod-1", "leader-hideout", "kage-shroud"];
      for (const userId of party) {
        const joined = await callerForDatabase(
          shrineRouter,
          userId,
          db,
        ).joinShrineBattle({
          shrineBattleId: "party",
          side: userId === "kage-shroud" ? "DEFENDER" : "ATTACKER",
        });
        expect(joined.success).toBe(true);
      }
      const claimed = state === "claimed";
      if (claimed) await db.update(mpvpBattleQueue).set({ battleId: "battle" });

      expect(
        await applyWorldWarAction(db, active, {
          id: "eliminate-hideout",
          userId: "outlaw-1",
          sideVillageId: VILLAGE_SYNDICATE_ID,
          targetVillageId: "f-hideout",
          damage: defaultWorldWarRules.townhallHp,
        }),
      ).toBe(true);

      expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(claimed ? 1 : 0);
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(
        claimed ? party.length : 0,
      );
      const queued = await db.query.userData.findMany({
        where: eq(userData.status, "QUEUED"),
      });
      expect(queued.map((u) => u.userId).sort()).toEqual(claimed ? party.sort() : []);
    },
  );

  it("reserves active camps and decrypted boss sectors for living World War participants", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const window = {
      warId: started.warId,
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 60000),
    };
    await db
      .insert(warCamp)
      .values({ ...window, id: "camp", sector: 109, guardianId: "cypher-boss" });
    await db.insert(warCypherHunt).values({ ...window, id: "hunt" });
    await db.insert(warCypherHuntParticipant).values({
      huntId: "hunt",
      villageId: "v-konoki",
      sector: 110,
      bossId: "cypher-boss",
      bossCurrentHealth: 1000,
      bossMaxHealth: 1000,
      progress: defaultWorldWarRules.cypherHuntTarget,
    });
    await insertDefaultAiProfile();
    await db.insert(warCypherHunt).values([
      { ...window, id: "resolved", resolvedAt: new Date() },
      { ...window, id: "expired", endsAt: new Date(Date.now() - 1000) },
      { ...window, id: "future", startsAt: new Date(Date.now() + 30000) },
    ]);
    const pvp = await recordQueries(() =>
      fetchBattleEssentials(db, undefined, { battleType: "COMBAT", sector: 110 }),
    );
    expect(pvp.result.activeWars[0]?.warCypherHunts).toEqual([{ id: "hunt" }]);
    expect(pvp.statements.filter((query) => query.includes("`WarCypherHunt`"))).toEqual(
      [expect.stringContaining("`War`")],
    );
    const shrine = await recordQueries(() =>
      fetchBattleEssentials(db, undefined, { battleType: "SHRINE_WAR", sector: 110 }),
    );
    expect(shrine.result.activeWars[0]).not.toHaveProperty("warCypherHunts");
    expect(shrine.statements.join("\n")).not.toContain("`WarCypherHunt`");
    const enter = (villageId: string, destination: number) =>
      canEnterWarCampSector(
        db,
        { userId: "traveler", villageId, sector: 10 },
        destination,
      );
    expect(await enter("v-horizon", 110)).toBe(true);
    const kage = callerForDatabase(warRouter, "kage-konoki", db);
    expect(await kage.getWarCypherNotices()).toEqual([
      {
        id: "hunt",
        warType: "WORLD_WAR",
        endsAt: window.endsAt,
        target: defaultWorldWarRules.cypherHuntTarget,
        ownProgress: defaultWorldWarRules.cypherHuntTarget,
        sector: null,
      },
    ]);
    expect(await kage.decryptCypherHunt({ huntId: "hunt" })).toMatchObject({
      success: true,
      sector: 110,
    });
    expect(await kage.getWarCypherNotices()).toMatchObject([{ sector: 110 }]);
    expect(
      await callerForDatabase(warRouter, "outlaw-1", db).getWarCypherNotices(),
    ).toEqual([]);
    expect((await kage.decryptCypherHunt({ huntId: "hunt" })).success).toBe(false);
    await db
      .update(warParticipant)
      .set({ warHealth: 0 })
      .where(inArray(warParticipant.villageId, ["v-shroud", VILLAGE_SYNDICATE_ID]));
    for (const destination of [109, 110]) {
      expect(await enter("v-horizon", destination)).toBe(false);
      expect(await enter("v-shroud", destination)).toBe(false);
      expect(await enter("v-konoki", destination)).toBe(true);
    }
    await db.update(warCypherHunt).set({ resolvedAt: new Date() });
    expect(await kage.getWarCypherNotices()).toEqual([]);
    expect(await enter("v-horizon", 110)).toBe(true);

    expect(await kage.getWarCampNotices()).toHaveLength(1);
    await db
      .update(userData)
      .set({ sector: 109 })
      .where(eq(userData.userId, "kage-konoki"));
    await db.delete(village).where(eq(village.id, "f-hideout"));
    expect(await kage.attackWarCamp({ campId: "camp" })).toMatchObject({
      success: false,
      message: "War camp is closed",
    });
    expect(await kage.getWarCampNotices()).toEqual([]);
    expect(await enter("v-horizon", 109)).toBe(true);
  });

  it("resumes World War broadcasts once across competing workers and an empty final range", async () => {
    const db = await seedWorld();
    await insertUsers(
      Array.from({ length: ANNOUNCEMENT_SELECT_BATCH_SIZE }, (_, index) => ({
        userId: `zz-${String(index).padStart(5, "0")}`,
        isAi: index === 0,
        villageId: index === 1 ? "v-horizon" : "v-konoki",
      })),
    );
    const { result: started, statements } = await recordQueries(() =>
      startWorldWar(db, "owner-1"),
    );
    if (!started.success) throw new Error(started.message);
    expect(
      statements.filter((s) => /^update .*unreadNotificationIds/i.test(s)),
    ).toHaveLength(2);
    const { warId } = started;
    await db.update(war).set({
      status: "DRAW",
      endedAt: new Date(),
      settlementPending: true,
      settlement: {
        villageIds: ["v-konoki", "v-shroud"],
        winningVillageIds: [],
        warIds: [warId],
        notificationContent: "Draw",
        boostsDelivered: true,
        structuresDelivered: true,
        notified: false,
      },
    });
    const snapshot = async () => (await fetchSettlementWar(db, warId))!;
    const initial = await snapshot();
    const interrupted = interceptExecute(db, async (query, run) => {
      const result = await run();
      if (result.rowsAffected && sqlText(query).includes("unreadNotificationIds"))
        throw new Error("Lost response");
      return result;
    });
    const loseResponse = async (...workers: (typeof initial)[]) => {
      const report = spyOn(sentry, "logError").mockImplementation(() => {});
      try {
        await Promise.all(
          workers.map((row) => finishWorldWarSettlement(interrupted, row)),
        );
        expect(report).toHaveBeenCalledTimes(1);
      } finally {
        report.mockRestore();
      }
    };

    await loseResponse(initial);
    await finishWorldWarSettlement(db, initial);
    const pending = await snapshot();
    expect(pending.settlementPending).toBe(true);
    const cursor = pending.settlement!.notificationCursor!;
    expect(cursor).toStartWith("zz-");
    const viewer = callerForDatabase(warRouter, "kage-konoki", db);
    const [ended] = await viewer.getEndedWars({ villageId: "v-konoki" });
    const panel = await viewer.getObjectiveWarInfo({ warId });
    for (const receipt of [ended?.settlement, panel?.war.settlement]) {
      expect(receipt).toMatchObject({ notified: false });
      expect(receipt).not.toHaveProperty("notificationCursor");
    }

    // The final keys still received the start, but no longer belong to a participating village.
    await db
      .update(userData)
      .set({ villageId: "v-horizon" })
      .where(gt(userData.userId, cursor));
    const resumed = await recordQueries(() =>
      loseResponse(pending, structuredClone(pending)),
    );
    const notified = await snapshot();
    expect(notified).toMatchObject({
      settlementPending: true,
      settlement: { notified: true },
    });
    expect(notified.settlement).not.toHaveProperty("notificationCursor");

    // A Mission Hall start can reach storage after the original cleanup.
    await insertQuestHistory([
      { userId: "kage-konoki", questType: "war", startedAt: initial.endedAt! },
    ]);
    const cleanup = await recordQueries(() => finishWorldWarSettlement(db, notified));
    expect(await db.query.questHistory.findMany()).toEqual([]);
    // Each contender retries the quest cutoff, range lookup and delivery. The
    // final retry only checks quests, expires participation, checks queues and closes.
    expect(resumed.statements).toHaveLength(6);
    expect(cleanup.statements).toHaveLength(4);
    const finished = await snapshot();
    expect(finished).toMatchObject({
      settlementPending: false,
      settlement: { notified: true },
    });
    expect(finished.settlement).not.toHaveProperty("notificationCursor");
    const announcements = await db.select().from(notification).orderBy(notification.id);
    expect(announcements).toHaveLength(2);
    const lastId = `zz-${String(ANNOUNCEMENT_SELECT_BATCH_SIZE - 1).padStart(5, "0")}`;
    const recipients = await db
      .select({
        userId: userData.userId,
        unread: userData.unreadNotifications,
        ids: userData.unreadNotificationIds,
      })
      .from(userData)
      .where(inArray(userData.userId, ["zz-00000", "zz-00001", cursor, lastId]))
      .orderBy(userData.userId);
    const ids = announcements.map((n) => n.id);
    expect(recipients).toEqual([
      { userId: "zz-00000", unread: 2, ids },
      { userId: "zz-00001", unread: 0, ids: [] },
      { userId: cursor, unread: 2, ids },
      { userId: lastId, unread: 1, ids: ids.slice(0, 1) },
    ]);
  }, 30_000);

  it("announces both World War start and elimination if their queue cleanups fail", async () => {
    const db = await seedWorld();
    const failing = failStatements(db, mpvpBattleQueue, 2, { operations: ["select"] });
    const report = spyOn(sentry, "logError").mockImplementation(() => {});
    const push = spyOn(warPush, "notifyWarVillages").mockImplementation(() => {});
    try {
      const started = await startWorldWar(failing, "owner-1");
      if (!started.success) throw new Error(started.message);
      expect(report).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0]?.[2]).toBe(started.warId);
      expect(await db.select().from(actionLog)).toMatchObject([
        { userId: "owner-1", relatedId: started.warId },
      ]);
      expect(await db.select().from(notification)).toMatchObject([
        {
          userId: TERR_BOT_ID,
          content: expect.stringContaining("WORLD WAR HAS BEGUN"),
        },
      ]);

      const shroud = eq(warParticipant.villageId, "v-shroud");
      await db.update(warParticipant).set({ warHealth: 0 }).where(shroud);
      await fetchActiveWars(failing);
      expect(report).toHaveBeenCalledTimes(2);
      expect(await db.query.warParticipant.findFirst({ where: shroud })).toMatchObject({
        penaltyAppliedAt: expect.any(Date),
      });
      await fetchActiveWars(db);
      const alerts = await db.select().from(notification);
      expect(
        alerts.filter((n) => n.content.includes("Shroud has been eliminated")),
      ).toHaveLength(1);
    } finally {
      push.mockRestore();
      report.mockRestore();
    }
  });

  it("waits for mission admissions before clearing holders of all cancelled wars by ID", async () => {
    const db = await seedWorld();
    await db.insert(war).values(
      ["first", "second"].map((id) => ({
        id,
        type: "VILLAGE_WAR" as const,
        status: "ACTIVE" as const,
        attackerVillageId: "v-konoki",
        defenderVillageId: "v-shroud",
        combatStartedAt: new Date(Date.now() - 3600_000),
        rules: defaultWarRules,
      })),
    );
    await db.insert(warAlly).values({
      id: "ally",
      warId: "first",
      villageId: "f-hideout",
      supportVillageId: "v-konoki",
      tokensPaid: 0,
    });
    await insertQuestHistory([
      { userId: "kage-shroud", questType: "war" },
      { userId: "leader-hideout", questType: "war" },
      { userId: "mod-1", questType: "war", completed: 1 },
      { userId: "owner-1", questType: "mission" },
      { userId: "outlaw-1", questType: "war" },
    ]);
    const mission = (warId: string) => ({
      id: `attempt-${warId}`,
      warId,
      questId: "quest",
      objectiveId: "target",
      villageId: "v-konoki",
      sideVillageId: "v-konoki",
      sector: 10,
      task: "espionage" as const,
      value: 1,
      endsAt: new Date().toISOString(),
    });
    await db
      .update(userData)
      .set({ warMission: mission("first") })
      .where(eq(userData.userId, "owner-1"));
    await db
      .update(userData)
      .set({ warMission: mission("unrelated") })
      .where(eq(userData.userId, "mod-1"));
    const { start, waited } = await db.transaction(async (tx) => {
      const attempt = mission("second");
      const admitted = await updateUserDataForStartWarMission(
        tx,
        attempt,
        { userId: "kage-konoki" },
        attempt,
        { id: attempt.warId },
        attempt.sideVillageId,
      );
      expect(admitted.rowsAffected).toBe(1);
      const start = recordQueries(() => startWorldWar(db, "owner-1"));
      const waited = await lockWaitObserved({ table: "War", requestedMode: "X" });
      await tx.insert(questHistory).values({
        id: "admitted",
        userId: "kage-konoki",
        questId: "skirmish",
        questType: "war",
      });
      return { start, waited };
    });
    const { result, statements } = await start;
    expect(waited).toBe(true);
    expect(result.success).toBe(true);
    const cleanup = statements.find((sql) =>
      /update .UserData. set .warMission. = null/i.test(sql),
    );
    expect(cleanup).toMatch(/userId. in .*JSON_EXTRACT/i);
    const kept = await db.select({ userId: questHistory.userId }).from(questHistory);
    expect(kept.map((q) => q.userId).sort()).toEqual(["mod-1", "outlaw-1", "owner-1"]);
    const rows = await db.query.userData.findMany({
      columns: { userId: true, warMission: true },
    });
    expect(rows.filter((row) => row.warMission)).toEqual([
      { userId: "mod-1", warMission: expect.objectContaining({ warId: "unrelated" }) },
    ]);
  });

  it("applies wartime trade, caravan and Warehouse rules until elimination", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const villageId = "v-konoki";
    const rival = "v-shroud";
    const user = { villageId, isOutlaw: false, isBandit: false };
    const warehouse = callerForDatabase(warehouseRouter, "kage-konoki", db);
    const approve = () =>
      warehouse.setApproval({ userId: "mod-1", approve: true, wartime: true });
    const active = await listOpenWars(db);
    expect(getTradeBlock([], active, villageId, rival)).toBe(
      "Villages at war cannot trade",
    );
    expect(getAttackerRole(user, rival, [], active)).toBe("ENEMY");
    expect((await approve()).success).toBe(true);

    await db
      .update(warParticipant)
      .set({ warHealth: 0 })
      .where(eq(warParticipant.villageId, villageId));
    const remaining = await listOpenWars(db);
    expect(getTradeBlock([], remaining, villageId, rival)).toBeNull();
    expect(getAttackerRole(user, rival, [], remaining)).toBeNull();
    expect((await approve()).success).toBe(false);
  });

  it("rolls back admin cancellation when the audit insert fails", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const active = (await fetchSettlementWar(db, started.warId))!;
    await insertQuestHistory([{ userId: "kage-konoki", questType: "war" }]);
    const until = new Date(Date.now() + 3_600_000);
    const participant = eq(userData.userId, "kage-konoki");
    await db.update(userData).set({ warParticipantUntil: until }).where(participant);
    const participation = () =>
      db.query.userData.findFirst({
        columns: { warParticipantUntil: true },
        where: participant,
      });
    const events = ["scored", "empty", "unrelated"].map((id) => ({
      id,
      warId: id === "unrelated" ? "other-war" : active.id,
      startsAt: new Date(0),
      endsAt: new Date(),
    }));
    await db
      .insert(warCamp)
      .values(
        events.map((event) => ({ ...event, sector: 109, guardianId: "guardian" })),
      );
    await db.insert(warCypherHunt).values(events);
    const villageId = "v-konoki";
    await db
      .insert(warCampScore)
      .values(
        ["scored", "unrelated"].map((campId) => ({ campId, villageId, score: 1 })),
      );
    await db.insert(warCypherHuntParticipant).values(
      ["scored", "unrelated"].map((huntId) => ({
        huntId,
        villageId,
        sector: 110,
        bossId: "boss",
        bossMaxHealth: 100,
        bossCurrentHealth: 100,
      })),
    );
    const failing = inTransactions(db, (tx) => failStatements(tx, actionLog));
    await expect(adminEndWorldWar(failing, "owner-1", active)).rejects.toThrow(
      "Statement failed on purpose",
    );
    expect(
      await db.query.war.findFirst({ where: eq(war.id, active.id) }),
    ).toBeDefined();
    expect((await db.query.warObjective.findMany()).length).toBeGreaterThan(0);
    expect((await db.query.warParticipant.findMany()).length).toBeGreaterThan(0);
    expect(await db.query.questHistory.findMany()).toHaveLength(1);
    expect((await participation())?.warParticipantUntil).toEqual(until);
    expect(await adminEndWorldWar(db, "owner-1", active)).toBe(true);
    expect((await participation())?.warParticipantUntil).toEqual(new Date(0));
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
    expect(await db.query.warObjective.findMany()).toHaveLength(0);
    expect(await db.query.warParticipant.findMany()).toHaveLength(0);
    expect(await db.select({ id: warCamp.id }).from(warCamp)).toEqual([
      { id: "unrelated" },
    ]);
    expect(await db.select({ id: warCampScore.campId }).from(warCampScore)).toEqual([
      { id: "unrelated" },
    ]);
    expect(await db.select({ id: warCypherHunt.id }).from(warCypherHunt)).toEqual([
      { id: "unrelated" },
    ]);
    expect(
      await db
        .select({ id: warCypherHuntParticipant.huntId })
        .from(warCypherHuntParticipant),
    ).toEqual([{ id: "unrelated" }]);
    expect(await adminEndWorldWar(db, "owner-1", active)).toBe(false);
  });

  it("rejects a declaration without announcing it when World War starts before the vote insert", async () => {
    const db = await seedWorld();
    await seedWarCouncils();
    await db.insert(villageAlliance).values({
      id: "enemies",
      villageIdA: "v-konoki",
      villageIdB: "v-shroud",
      status: "ENEMY",
    });
    const racing = beforeStatements(db, villageElderVote, [
      () => startWorldWar(db, "owner-1"),
    ]);
    const kage = callerForDatabase(warRouter, "kage-konoki", racing);
    expect(
      await kage.declareVillageWarOrRaid({
        userVillageId: "v-konoki",
        targetVillageId: "v-shroud",
        targetStructureRoute: "/townhall",
      }),
    ).toMatchObject({
      success: false,
      message: "New wars cannot be declared during a World War",
    });
    expect(await db.select().from(villageElderVote)).toHaveLength(0);
    expect(await db.select().from(notification)).toMatchObject([
      { userId: TERR_BOT_ID },
    ]);
  });

  it("refuses an alliance request when World War starts before the insert", async () => {
    const db = await seedWorld();
    const racing = beforeStatements(db, userRequest, [
      () => startWorldWar(db, "owner-1"),
    ]);
    const kage = callerForDatabase(villageRouter, "kage-konoki", racing);
    expect(
      await kage.createRequest({ targetId: "v-shroud", type: "ALLIANCE" }),
    ).toEqual({
      success: false,
      message: "Diplomacy is frozen during a World War",
    });
    expect(await db.select().from(userRequest)).toHaveLength(0);
  });

  it("freezes faction requests at insert time while ordinary clans stay open", async () => {
    const db = await seedWorld();
    await insertClans([
      {
        id: "faction",
        villageId: "f-hideout",
        leaderId: "leader-hideout",
        hasHideout: true,
      },
      { id: "regular", villageId: "v-konoki", leaderId: "kage-konoki" },
    ]);
    await db.update(userData).set({ rank: "JONIN" });
    await db
      .update(userData)
      .set({ isOutlaw: true })
      .where(eq(userData.userId, "outlaw-1"));
    const racing = beforeStatements(db, userRequest, [
      () => startWorldWar(db, "owner-1"),
    ]);
    const outlaw = callerForDatabase(clanRouter, "outlaw-1", racing);
    const member = callerForDatabase(clanRouter, "mod-1", db);
    const trigger = spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    try {
      const request = await outlaw.createRequest({ clanId: "faction" });
      expect(request.success).toBe(false);
      expect(request.message).toContain("World War");
      expect(trigger.mock.calls.some(([channel]) => channel === "faction")).toBe(false);
      expect((await member.createRequest({ clanId: "regular" })).success).toBe(true);
      expect(await db.select().from(userRequest)).toMatchObject([
        {
          senderId: "mod-1",
          receiverId: "kage-konoki",
          type: "CLAN",
          status: "PENDING",
        },
      ]);
    } finally {
      trigger.mockRestore();
    }
  });

  it("cancels existing offers and refuses late offers when World War supersedes their war", async () => {
    const db = await seedWorld();
    await seedWarCouncils();
    await db.insert(war).values({
      id: "old-war",
      type: "VILLAGE_WAR",
      status: "ACTIVE",
      attackerVillageId: "v-konoki",
      defenderVillageId: "v-horizon",
      rules: defaultWarRules,
    });
    const offer = { warId: "old-war", targetVillageId: "v-shroud", tokenOffer: 1000 };
    const kage = callerForDatabase(warRouter, "kage-konoki", db);
    expect((await kage.createAllyOffer(offer)).success).toBe(true);
    const racing = beforeStatements(db, userRequest, [
      () => startWorldWar(db, "owner-1"),
    ]);
    const delayed = callerForDatabase(warRouter, "kage-konoki", racing);
    expect(await delayed.createAllyOffer(offer)).toMatchObject({
      success: false,
      message: "War is not active",
    });
    expect(await db.select().from(userRequest)).toMatchObject([
      {
        type: "WAR_ALLY",
        status: "CANCELLED",
        relatedId: offer.warId,
        receiverId: "kage-shroud",
        value: offer.tokenOffer,
      },
    ]);
  });

  it("requires a registered character for World War administration", async () => {
    const caller = callerForDatabase(warRouter, "missing", await getTestDatabase());
    const missing = {
      code: "NOT_FOUND",
      message: sentry.missingUserMessage("missing"),
    };
    await expect(caller.setWorldWarRules(defaultWorldWarRules)).rejects.toMatchObject(
      missing,
    );
    await expect(caller.getWorldWarPreview()).rejects.toMatchObject(missing);
    await expect(caller.triggerWorldWar()).rejects.toMatchObject(missing);
    await expect(caller.adminEndWar({ warId: "absent" })).rejects.toMatchObject(
      missing,
    );
  });

  it("enforces admin/owner trigger gating, freezes Battle Config rules, cancels active wars, spawns 10 temporary shrines per side, and blocks alliances/surrender", async () => {
    const db = await seedWorld();
    const ownerCaller = callerForDatabase(warRouter, "owner-1", db);
    const modCaller = callerForDatabase(warRouter, "mod-1", db);
    const kageCaller = callerForDatabase(warRouter, "kage-konoki", db);
    const villageKageCaller = callerForDatabase(villageRouter, "kage-konoki", db);

    // Non-admin cannot trigger World War
    const denied = await modCaller.triggerWorldWar();
    expect(denied.success).toBe(false);

    const declaration = {
      type: "WAR_DECLARATION" as const,
      villageId: "v-konoki",
      initiatedByUserId: "kage-konoki",
      targetId: "v-shroud",
      endsAt: new Date(Date.now() + 3600_000),
    };
    await db.insert(villageElderVote).values([
      { ...declaration, id: "pending" },
      { ...declaration, id: "approved", status: "APPROVED" },
      {
        ...declaration,
        id: "removal",
        type: "KAGE_REMOVAL",
        targetId: "kage-konoki",
      },
    ]);

    await db.insert(war).values({
      id: "old-war",
      type: "VILLAGE_WAR",
      status: "ACTIVE",
      attackerVillageId: "v-konoki",
      defenderVillageId: "v-shroud",
      rules: { ...defaultWarRules, enabled: true },
      combatStartedAt: new Date(Date.now() - 3600_000),
    });
    await db.insert(warContribution).values({
      warId: "old-war",
      userId: "kage-konoki",
      damage: 250,
      recovery: 0,
    });

    // Default objectiveDamage derives half of saved regular objective war damage when unset
    await db.insert(gameSetting).values({
      id: "OBJECTIVE_WAR_objectiveDamage",
      name: "OBJECTIVE_WAR_objectiveDamage",
      value: 2000,
      time: new Date(),
    });
    expect((await fetchWorldWarRules(db)).objectiveDamage).toBe(1000);

    const inherited = await fetchWorldWarRules(db);
    expect(
      (await ownerCaller.setWorldWarRules({ ...inherited, townhallHp: 21000 })).success,
    ).toBe(true);
    await db
      .update(gameSetting)
      .set({ value: 2400 })
      .where(eq(gameSetting.name, "OBJECTIVE_WAR_objectiveDamage"));
    expect((await fetchWorldWarRules(db)).objectiveDamage).toBe(1200);

    // Save custom Battle Config World War rule before trigger
    const savedRules = await ownerCaller.setWorldWarRules({
      ...defaultWorldWarRules,
      townhallHp: 22_000,
    });
    expect(savedRules.success).toBe(true);
    expect((await fetchWorldWarRules(db)).townhallHp).toBe(22_000);
    expect((await fetchWorldWarRules(db)).objectiveDamage).toBe(750);

    const preview = await ownerCaller.getWorldWarPreview();
    const started = await ownerCaller.triggerWorldWar();
    expect(started.success).toBe(true);
    expect(started.warId).toBeDefined();
    const votes = await db.query.villageElderVote.findMany({
      columns: { id: true, status: true },
    });
    expect(Object.fromEntries(votes.map((vote) => [vote.id, vote.status]))).toEqual({
      pending: "REJECTED",
      approved: "APPROVED",
      removal: "PENDING",
    });

    // Old war is CANCELLED with no settlement pending, and earned contribution remains convertible
    const oldWarRow = await db.query.war.findFirst({ where: eq(war.id, "old-war") });
    expect(oldWarRow?.status).toBe("CANCELLED");
    expect(oldWarRow?.settlementPending).toBe(false);
    const oldContrib = await db.query.warContribution.findFirst({
      where: eq(warContribution.warId, "old-war"),
    });
    expect(oldContrib?.damage).toBe(250);

    // Verify enrolled participants (4 eligible, 3 excluded)
    const participants = await db.query.warParticipant.findMany({
      where: eq(warParticipant.warId, started.warId!),
    });
    expect(participants.map((p) => p.villageId).sort()).toEqual(
      ["f-hideout", VILLAGE_SYNDICATE_ID, "v-konoki", "v-shroud"].sort(),
    );
    expect(participants.every((p) => p.warHealth === 22_000)).toBe(true);

    // Verify temporary shrines (10 per participant = 40 total, all temporary, avoiding normal owned sectors)
    const objectives = await db.query.warObjective.findMany({
      where: eq(warObjective.warId, started.warId!),
    });
    expect(objectives).toHaveLength(4 * WORLD_WAR_SHRINES_PER_SIDE);
    expect(preview).toMatchObject({
      shrinesPerSide: WORLD_WAR_SHRINES_PER_SIDE,
      temporaryShrineCount: objectives.length,
    });
    expect(preview?.eligibleVillages.map((v) => v.id).sort()).toEqual(
      participants.map((p) => p.villageId).sort(),
    );
    expect(objectives.every((o) => o.isTemporary)).toBe(true);
    expect(
      objectives.filter((o) => o.villageId === "v-konoki" && o.isTemporary),
    ).toHaveLength(WORLD_WAR_SHRINES_PER_SIDE);
    expect(
      objectives.filter((o) => o.villageId === VILLAGE_SYNDICATE_ID && o.isTemporary),
    ).toHaveLength(WORLD_WAR_SHRINES_PER_SIDE);
    expect(objectives.some((o) => [11, 12, 21].includes(o.sector))).toBe(false);

    // Surrender, mercenary invites, and new diplomatic alliances are blocked during World War
    const surrenderRes = await kageCaller.surrender({ warId: started.warId! });
    expect(surrenderRes.success).toBe(false);

    const allyRes = await villageKageCaller.createRequest({
      targetId: "v-shroud",
      type: "ALLIANCE",
    });
    expect(allyRes.success).toBe(false);
    const legacySurrender = await villageKageCaller.createRequest({
      targetId: "v-shroud",
      type: "SURRENDER",
    });
    expect(legacySurrender.message).toContain("World War");

    // Village & faction membership changes are locked during World War, while staff village swap remains allowed
    await insertUsers([
      {
        userId: "member-konoki",
        username: "MemberK",
        villageId: "v-konoki",
        isOutlaw: false,
        rank: "JONIN",
        sector: 10,
      },
      {
        userId: "outlaw-member",
        username: "OutlawM",
        villageId: "f-hideout",
        clanId: "clan-hideout",
        isOutlaw: true,
        rank: "JONIN",
        sector: 30,
      },
    ]);
    await insertClans([
      {
        id: "clan-hideout",
        name: "Shadow Hideout",
        villageId: "f-hideout",
        founderId: "leader-hideout",
        leaderId: "leader-hideout",
        hasHideout: true,
      },
    ]);
    await db
      .update(userData)
      .set({
        isOutlaw: true,
        rank: "JONIN",
        clanId: "clan-hideout",
        villageId: "f-hideout",
      })
      .where(eq(userData.userId, "leader-hideout"));
    await db
      .update(userData)
      .set({ isOutlaw: true, rank: "JONIN" })
      .where(eq(userData.userId, "outlaw-1"));
    await db
      .update(userData)
      .set({ reputationPoints: 100, rank: "JONIN" })
      .where(eq(userData.userId, "owner-1"));

    const memberVillageCaller = callerForDatabase(villageRouter, "member-konoki", db);
    const outlawVillageCaller = callerForDatabase(villageRouter, "outlaw-1", db);
    const ownerVillageCaller = callerForDatabase(villageRouter, "owner-1", db);
    const outlawClanCaller = callerForDatabase(clanRouter, "outlaw-1", db);
    const factionMemberClanCaller = callerForDatabase(clanRouter, "outlaw-member", db);
    const factionLeaderClanCaller = callerForDatabase(clanRouter, "leader-hideout", db);

    const leaveVillageRes = await memberVillageCaller.leaveVillage();
    expect(leaveVillageRes.success).toBe(false);
    expect(leaveVillageRes.message).toContain("World War");

    const joinVillageRes = await outlawVillageCaller.joinVillage({
      villageId: "v-konoki",
    });
    expect(joinVillageRes.success).toBe(false);
    expect(joinVillageRes.message).toContain("World War");

    const kickVillageRes = await villageKageCaller.kickMember({
      userId: "member-konoki",
      reason: "Testing expulsion lock during active World War",
    });
    expect(kickVillageRes.success).toBe(false);
    expect(kickVillageRes.message).toContain("World War");

    const kageOfficeCaller = callerForDatabase(kageRouter, "kage-konoki", db);
    const resignKageRes = await kageOfficeCaller.resignKage({
      villageId: "v-konoki",
    });
    expect(resignKageRes.success).toBe(false);
    expect(resignKageRes.message).toContain("World War");

    const leaveFactionRes = await factionMemberClanCaller.leaveClan({
      clanId: "clan-hideout",
    });
    expect(leaveFactionRes.success).toBe(false);
    expect(leaveFactionRes.message).toContain("World War");

    const joinFactionReqRes = await outlawClanCaller.createRequest({
      clanId: "clan-hideout",
    });
    expect(joinFactionReqRes.success).toBe(false);
    expect(joinFactionReqRes.message).toContain("World War");

    const kickFactionRes = await factionLeaderClanCaller.kickMember({
      clanId: "clan-hideout",
      memberId: "outlaw-member",
    });
    expect(kickFactionRes.success).toBe(false);
    expect(kickFactionRes.message).toContain("World War");

    // Faction member -> assassin promotion and assassin -> member demotion are allowed,
    // while promoting an assassin to co-leader and clearing leadership are blocked
    const promoteToAssassinRes = await factionLeaderClanCaller.promoteMember({
      clanId: "clan-hideout",
      memberId: "outlaw-member",
    });
    expect(promoteToAssassinRes.success).toBe(true);

    const promoteToColeaderRes = await factionLeaderClanCaller.promoteMember({
      clanId: "clan-hideout",
      memberId: "outlaw-member",
    });
    expect(promoteToColeaderRes.success).toBe(false);
    expect(promoteToColeaderRes.message).toContain("World War");

    const demoteAssassinRes = await factionLeaderClanCaller.demoteMember({
      clanId: "clan-hideout",
      memberId: "outlaw-member",
    });
    expect(demoteAssassinRes.success).toBe(true);

    const clearFactionRes = await factionLeaderClanCaller.clearLeadership({
      clanId: "clan-hideout",
    });
    expect(clearFactionRes.success).toBe(false);
    expect(clearFactionRes.message).toContain("World War");

    // Staff village swap and staff instant join/takeover remain permitted during World War
    const staffSwapRes = await ownerVillageCaller.swapVillage({
      villageId: "v-shroud",
    });
    expect(staffSwapRes.success).toBe(true);

    const ownerClanCaller = callerForDatabase(clanRouter, "owner-1", db);
    const staffTakeoverRes = await ownerClanCaller.instantJoinAndLead({
      clanId: "clan-hideout",
    });
    expect(staffTakeoverRes.success).toBe(true);
  });

  it("retires Mission Hall war quests at elimination and victory, preserving later starts", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    await db
      .update(userData)
      .set({
        status: "AWAKE",
        rank: "JONIN",
        level: 50,
        isOutlaw: true,
      })
      .where(eq(userData.userId, "outlaw-1"));
    await insertQuests([
      {
        id: "skirmish",
        questType: "war",
        questRank: "D",
        hidden: false,
        content: {
          objectives: [
            SimpleObjective.parse({ id: "kills", task: "pvp_kills", value: 3 }),
          ],
          reward: ObjectiveReward.parse({ reward_war_healing: 100 }),
        },
      },
    ]);
    const quests = callerForDatabase(questsRouter, "outlaw-1", db);
    const hall = await quests.missionHall({
      villageId: VILLAGE_SYNDICATE_ID,
      level: 50,
    });
    expect(hall.map((q) => q.id)).toEqual(["skirmish"]);
    expect(
      await quests.startQuest({ questId: "skirmish", userSector: 484 }),
    ).toMatchObject({ success: true });
    const attempts = async () =>
      (await db.select({ id: questHistory.questId }).from(questHistory))
        .map((q) => q.id)
        .sort();
    expect(await attempts()).toEqual(["skirmish"]);

    await insertQuestHistory([
      { userId: "kage-konoki", questId: "winner", questType: "war" },
      {
        userId: "owner-1",
        questId: "later",
        questType: "war",
        startedAt: new Date(Date.now() + 3600000),
      },
    ]);
    const wars = callerForDatabase(warRouter, "kage-konoki", db);
    await db
      .update(warParticipant)
      .set({ warHealth: 0 })
      .where(eq(warParticipant.villageId, VILLAGE_SYNDICATE_ID));
    expect(await wars.getActiveWars({ villageId: "v-konoki" })).toHaveLength(1);
    expect(await attempts()).toEqual(["later", "winner"]);
    await db.update(warParticipant).set({ warHealth: 0 });
    await db
      .update(warParticipant)
      .set({ warHealth: 100 })
      .where(eq(warParticipant.villageId, "v-konoki"));
    expect(await wars.getActiveWars({ villageId: "v-konoki" })).toEqual([]);
    expect(await attempts()).toEqual(["later"]);
  });

  it("settles only the attack's defeats until the last survivor wins", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const active = (await fetchSettlementWar(db, started.warId))!;
    const defeat = (targetVillageId: string) =>
      applyWorldWarAction(db, active, {
        id: `attack-${targetVillageId}`,
        userId: "kage-konoki",
        sideVillageId: "v-konoki",
        targetVillageId,
        damage: defaultWorldWarRules.townhallHp,
      });

    // A concurrent hit has committed its damage but hasn't delivered its penalty.
    const pending = eq(warParticipant.villageId, "f-hideout");
    await db.update(warParticipant).set({ warHealth: 0 }).where(pending);
    const elimination = await recordQueries(() => defeat("v-shroud"));
    expect(elimination.result).toBe(true);
    expect(elimination.statements.join("\n")).not.toContain("`WarObjective`");
    const ongoing = (await fetchActiveWar(db, active.id))!;
    expect(ongoing.participants[0]?.village).not.toHaveProperty("shrineSettings");
    expect(ongoing).not.toHaveProperty("warMercenaries");
    expect(ongoing.status).toBe("ACTIVE");
    expect(ongoing.participants.find((p) => p.villageId === "v-shroud")).toMatchObject({
      placement: 3,
      penaltyAppliedAt: expect.any(Date),
    });
    expect(ongoing.participants.find((p) => p.villageId === "f-hideout")).toMatchObject(
      {
        placement: null,
        penaltyAppliedAt: null,
      },
    );

    expect(await defeat(VILLAGE_SYNDICATE_ID)).toBe(true);
    expect(await db.query.warParticipant.findFirst({ where: pending })).toMatchObject({
      placement: 2,
      penaltyAppliedAt: expect.any(Date),
    });
  });

  it("eliminates disbanded factions and retains their placement in completed standings", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const warId = started.warId;
    await db.insert(warCypherHunt).values({
      id: "hunt",
      warId,
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 60000),
    });
    await db.insert(mpvpBattleQueue).values(
      ["v-konoki", "f-hideout"].map((id) => ({
        id,
        battleType: "CYPHER_HUNT" as const,
        attackerEntityId: "hunt",
        defenderEntityId: id,
      })),
    );
    await db.delete(village).where(eq(village.id, "f-hideout"));
    const wars = callerForDatabase(warRouter, "kage-konoki", db);
    const [active] = await wars.getActiveWars({
      villageId: "v-konoki",
      isSummary: true,
    });
    expect(active?.warObjectives).toEqual([]);
    expect(
      active?.participants?.find((p) => p.villageId === "f-hideout"),
    ).toMatchObject({
      warHealth: 0,
      eliminatedAt: expect.any(Date),
      placement: 4,
    });
    expect(await db.select({ id: mpvpBattleQueue.id }).from(mpvpBattleQueue)).toEqual([
      { id: "v-konoki" },
    ]);
    await db.update(warParticipant).set({ warHealth: 0 });
    await db
      .update(warParticipant)
      .set({ warHealth: 100 })
      .where(eq(warParticipant.villageId, "v-konoki"));
    expect(await wars.getActiveWars({ villageId: "v-konoki" })).toEqual([]);
    expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(0);
    const panel = await wars.getObjectiveWarInfo({ warId });
    expect(panel?.war.winnerVillageId).toBe("v-konoki");
    expect(
      panel?.war.participants.find((p) => p.villageId === "f-hideout"),
    ).toMatchObject({
      village: null,
      placement: 4,
    });
  });

  it("spares the last village at midnight when its only rival has disbanded", async () => {
    const db = await seedWorld();
    const midnight = periodStart("daily", new Date());
    const started = await startWorldWar(
      db,
      "owner-1",
      new Date(midnight.getTime() - 3600_000),
    );
    if (!started.success) throw new Error(started.message);
    await db.update(warParticipant).set({ warHealth: 0 });
    await db
      .update(warParticipant)
      .set({ warHealth: 100 })
      .where(eq(warParticipant.villageId, "v-konoki"));
    await db
      .update(warParticipant)
      .set({ warHealth: 200 })
      .where(eq(warParticipant.villageId, "f-hideout"));
    await db.delete(village).where(eq(village.id, "f-hideout"));

    const saved = (await fetchSettlementWar(db, started.warId))!;
    const ended = await handleWorldWarEnd(saved, db);
    expect(ended).toMatchObject({ status: "COMPLETED", winnerVillageId: "v-konoki" });
    expect(ended.participants?.find((p) => p.villageId === "v-konoki")?.warHealth).toBe(
      100,
    );
  });

  it.each(["sole survivor", "tie-break winner"])(
    "settles a draw if the disbanded faction is the %s",
    async (outcome) => {
      const db = await seedWorld();
      const started = await startWorldWar(db, "owner-1");
      if (!started.success) throw new Error(started.message);
      await db.delete(village).where(eq(village.id, "f-hideout"));
      await db.update(warParticipant).set({ warHealth: 0 });
      if (outcome === "sole survivor") {
        await db
          .update(warParticipant)
          .set({ warHealth: 100 })
          .where(eq(warParticipant.villageId, "f-hideout"));
      } else {
        await db.update(war).set({ winnerVillageId: "f-hideout" });
      }
      const saved = (await fetchSettlementWar(db, started.warId))!;
      const ended = await handleWorldWarEnd(saved, db);
      expect(ended).toMatchObject({
        status: "DRAW",
        winnerVillageId: null,
        settlementPending: false,
      });
    },
  );

  it.each(["simultaneous wipe", "sole survivor"])(
    "recovers the winner and placements when settlement is interrupted after a reset (%s)",
    async (outcome) => {
      const db = await seedWorld();
      const { warId } = await startWorldWar(db, "owner-1");
      const active = (await fetchSettlementWar(db, warId!))!;
      await db
        .update(warParticipant)
        .set({ warHealth: 100 })
        .where(eq(warParticipant.warId, active.id));
      const isWipe = outcome === "simultaneous wipe";
      await db
        .update(warParticipant)
        .set({
          warHealth: isWipe ? 200 : defaultWorldWarRules.dailyInactivityDecay + 1,
        })
        .where(
          and(
            eq(warParticipant.warId, active.id),
            eq(warParticipant.villageId, "v-shroud"),
          ),
        );
      const resetAt = new Date(active.combatStartedAt!.getTime() + 6 * 3600_000);
      const reload = spyOn(db.query.war, "findFirst").mockImplementationOnce(() => {
        throw new Error("Settlement interrupted");
      });
      try {
        await expect(
          applyWorldWarDailyReset(db, active, active.lastTokenReductionAt, resetAt),
        ).rejects.toThrow("Settlement interrupted");
      } finally {
        reload.mockRestore();
      }
      const saved = (await fetchSettlementWar(db, active.id))!;
      expect(saved.status).toBe("ACTIVE");
      expect(saved.participants.filter((p) => p.warHealth > 0)).toHaveLength(
        isWipe ? 0 : 1,
      );
      expect(saved.winnerVillageId).toBe(isWipe ? "v-shroud" : null);
      const finished = await handleWorldWarEnd(saved, db);
      expect(finished.status).toBe("COMPLETED");
      expect(finished.winnerVillageId).toBe("v-shroud");
      expect(
        finished.participants
          ?.filter((p) => p.villageId !== "v-shroud")
          .map((p) => p.placement),
      ).toEqual([2, 2, 2]);
      const recipient = await db.query.userData.findFirst({
        where: eq(userData.userId, "kage-shroud"),
      });
      const announcement = await db.query.notification.findFirst({
        where: eq(notification.warId, active.id),
      });
      expect(recipient?.unreadNotificationIds).toContain(announcement!.id);
      expect(recipient?.unreadNotifications).toBe(
        recipient!.unreadNotificationIds.length,
      );
    },
  );

  it.each([
    { killers: [], winner: null },
    { killers: ["v-shroud", "f-hideout", "f-hideout"], winner: "v-shroud" },
    { killers: ["v-shroud", "v-konoki"], winner: null },
    { killers: ["v-shroud", "v-konoki", "v-konoki"], winner: "v-konoki" },
  ])(
    "breaks a wipe by kills among the pre-drain HP leaders only (%o)",
    async ({ killers, winner }) => {
      const db = await seedWorld();
      // Settle an overdue reset without advancing the schedule beyond the wipe.
      const started = await startWorldWar(
        db,
        "owner-1",
        new Date(Date.now() - 2 * 24 * 3600_000),
      );
      if (!started.success) throw new Error(started.message);
      const active = (await fetchSettlementWar(db, started.warId))!;
      await db.update(warParticipant).set({ warHealth: 100 });
      await db
        .update(warParticipant)
        .set({ warHealth: 50 })
        .where(eq(warParticipant.villageId, "f-hideout"));
      for (const villageId of new Set(killers)) {
        const total = killers.filter((id) => id === villageId).length;
        await db
          .update(warParticipant)
          .set({ killsByDay: { "2025-01-01": 1, "2025-01-02": total - 1 } })
          .where(eq(warParticipant.villageId, villageId));
      }

      const resetAt = nextUtcDayAt(active.lastTokenReductionAt);
      await applyWorldWarDailyReset(db, active, active.lastTokenReductionAt, resetAt);
      expect(await db.query.warActionReceipt.findMany()).toHaveLength(1);
      expect(await fetchSettlementWar(db, active.id)).toMatchObject({
        status: winner ? "COMPLETED" : "DRAW",
        winnerVillageId: winner,
        settlementPending: false,
      });
    },
  );

  it("finishes a committed victory when boost cache invalidation fails", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    await db.update(warParticipant).set({ warHealth: 0 });
    await db
      .update(warParticipant)
      .set({ warHealth: 100 })
      .where(eq(warParticipant.villageId, "v-konoki"));
    const active = (await fetchSettlementWar(db, started.warId))!;
    const invalidate = spyOn(
      gameSettings,
      "invalidateGameSettings",
    ).mockRejectedValueOnce(new Error("Cache unavailable"));
    try {
      await handleWorldWarEnd(active, db);
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(await fetchSettlementWar(db, active.id)).toMatchObject({
        settlementPending: false,
        settlement: { boostsDelivered: true, notified: true },
      });
    } finally {
      invalidate.mockRestore();
    }
  });

  it("counts a pre-midnight quota kill that commits while the reset waits for the war", async () => {
    const db = await seedWorld();
    const resetAt = periodStart("daily", new Date());
    const start = new Date(resetAt.getTime() - 24 * 3600_000);
    const started = await startWorldWar(db, "owner-1", start);
    if (!started.success) throw new Error(started.message);
    const active = (await fetchSettlementWar(db, started.warId))!;
    const kill = {
      warId: active.id,
      killerId: "kage-konoki",
      victimId: "kage-shroud",
      killerVillageId: "v-konoki",
      victimVillageId: "v-shroud",
      killedAt: new Date(resetAt.getTime() - 1),
    };
    const day = getUtcDayKey(kill.killedAt);
    await db
      .update(warParticipant)
      .set({ killsByDay: { [day]: defaultWorldWarRules.dailyKillQuota - 1 } })
      .where(eq(warParticipant.villageId, kill.killerVillageId));
    let reset: Promise<void> | undefined;
    let waited = false;
    const racing = inTransactions(db, (tx) =>
      aroundStatements(tx, warKill, async (run) => {
        const inserted = await run();
        reset = applyWorldWarDailyReset(db, active, start, resetAt);
        waited = await lockWaitObserved({ table: "War", requestedMode: "X" });
        return inserted;
      }),
    );
    const applied = await applyWorldWarAction(
      racing,
      active,
      {
        id: "last-attack",
        userId: kill.killerId,
        sideVillageId: kill.killerVillageId,
        targetVillageId: kill.victimVillageId,
        damage: 5,
        kills: [
          { ...kill, id: "quota" },
          { ...kill, id: "midnight", killedAt: resetAt },
        ],
      },
      kill.killedAt,
    );
    await reset;
    expect(applied).toBe(true);
    expect(waited).toBe(true);
    const actor = await db.query.warParticipant.findFirst({
      where: eq(warParticipant.villageId, kill.killerVillageId),
    });
    expect(actor?.killsByDay).toEqual({
      [day]: defaultWorldWarRules.dailyKillQuota,
      [getUtcDayKey(resetAt)]: 1,
    });
    expect(actor?.warHealth).toBe(
      defaultWorldWarRules.townhallHp - defaultWorldWarRules.dailyDecay,
    );
  });

  it("applies first-day grace 400 drain, full-day 10-kill quota (400 vs 3000), immediate level-1 elimination, and 2x victory settlement", async () => {
    const db = await seedWorld();
    const firstReset = periodStart("daily", new Date());
    const started = await startWorldWar(
      db,
      "owner-1",
      new Date(firstReset.getTime() - 6 * 3600_000),
    );
    expect(started.success).toBe(true);
    const warId = started.warId!;

    const ww = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;

    // 1) Partial first UTC day: combatStartedAt is 6 hours before resetAt -> everyone takes 400 grace drain
    await settleWorldWarSchedule(db, ww, firstReset);
    expect(await db.query.warActionReceipt.findFirst()).toMatchObject({
      id: `world-war-reset:${warId}:${getUtcDayKey(firstReset)}`,
    });
    const afterFirst = await db.query.warParticipant.findMany({
      where: eq(warParticipant.warId, warId),
    });
    expect(afterFirst.every((p) => p.warHealth === 19_600)).toBe(true);

    // Idempotent replay of the same UTC day does not double-drain
    await applyWorldWarDailyReset(db, ww, firstReset, firstReset);
    const afterReplay = await db.query.warParticipant.findMany({
      where: eq(warParticipant.warId, warId),
    });
    expect(afterReplay.every((p) => p.warHealth === 19_600)).toBe(true);

    // 2) Full UTC day: Konoki gets 10 kills -> takes 400; Shroud/Hideout/Syndicate get <10 -> take 3000
    const secondReset = new Date(firstReset.getTime() + 24 * 3600_000);
    const killTime = new Date(secondReset.getTime() - 3600_000);
    const attack = {
      id: "quota",
      userId: "kage-konoki",
      sideVillageId: "v-konoki",
      targetVillageId: "f-hideout",
      kills: Array.from({ length: defaultWorldWarRules.dailyKillQuota }, (_, idx) => ({
        id: `k-${idx}`,
        warId,
        killerId: "kage-konoki",
        victimId: idx === 0 ? "departing" : "leader-hideout",
        killerVillageId: "v-konoki",
        victimVillageId: "f-hideout",
        killedAt: killTime,
      })),
    };
    expect(await applyWorldWarAction(db, ww, attack)).toBe(true);
    expect(await applyWorldWarAction(db, ww, attack)).toBe(false);
    // Both character deletion and a faction disband erase individual history.
    await deleteWarKillForDeleteUserInternal2(db, "departing");
    await deleteWarKillForRemoveFromClan2(db, { villageId: "f-hideout" });
    expect(await db.query.warKill.findMany()).toHaveLength(0);
    const field = await recordQueries(() =>
      callerForDatabase(warRouter, "kage-konoki", db).getObjectiveWarInfo({
        warId,
        isFieldView: true,
      }),
    );
    expect(field.result?.dailyKills).toEqual({
      "v-konoki": defaultWorldWarRules.dailyKillQuota,
    });
    expect(field.result?.viewerParticipant).not.toHaveProperty("killsByDay");
    expect(field.result?.war.participants[0]).not.toHaveProperty("killsByDay");
    expect(field.statements.join("\n")).not.toContain("`WarKill`");
    await applyWorldWarDailyReset(db, ww, firstReset, secondReset);
    const afterSecond = await db.query.warParticipant.findMany({
      where: eq(warParticipant.warId, warId),
    });
    const byId = new Map(afterSecond.map((p) => [p.villageId, p]));
    expect(byId.get("v-konoki")?.warHealth).toBe(19_200);
    expect(byId.get("v-shroud")?.warHealth).toBe(16_600);
    expect(byId.get("f-hideout")?.warHealth).toBe(16_600);
    expect(byId.get(VILLAGE_SYNDICATE_ID)?.warHealth).toBe(16_600);

    // 3) Drop Shroud, Hideout, and Konoki to low HP so Syndicate wins and test level-1 cap + 2x rewards!
    await db
      .update(warParticipant)
      .set({ warHealth: 500 })
      .where(
        and(eq(warParticipant.warId, warId), eq(warParticipant.villageId, "v-shroud")),
      );
    await db
      .update(warParticipant)
      .set({ warHealth: 500 })
      .where(
        and(eq(warParticipant.warId, warId), eq(warParticipant.villageId, "f-hideout")),
      );
    await db
      .update(warParticipant)
      .set({ warHealth: 500 })
      .where(
        and(eq(warParticipant.warId, warId), eq(warParticipant.villageId, "v-konoki")),
      );

    const thirdReset = new Date(secondReset.getTime() + 24 * 3600_000);
    await applyWorldWarDailyReset(db, ww, secondReset, thirdReset);

    // Eliminated villages receive upgrade-proof temporaryLevelCap = 1 on built structures (unbuilt stays unbuilt)
    const shroudStructures = await db.query.villageStructure.findMany({
      where: eq(villageStructure.villageId, "v-shroud"),
    });
    expect(
      shroudStructures.find((s) => s.route === "/townhall")?.temporaryLevelCap,
    ).toBe(1);

    // Syndicate is sole survivor -> war COMPLETED with 2x rewards!
    const finishedWar = await db.query.war.findFirst({ where: eq(war.id, warId) });
    expect(finishedWar?.status).toBe("COMPLETED");
    expect(finishedWar?.winnerVillageId).toBe(VILLAGE_SYNDICATE_ID);
    expect(finishedWar?.settlementPending).toBe(false);
    const [ended] = await callerForDatabase(warRouter, "kage-konoki", db).getEndedWars({
      villageId: "v-konoki",
    });
    expect(ended?.winnerVillage).toEqual({
      id: VILLAGE_SYNDICATE_ID,
      name: "Syndicate",
    });
    expect(ended?.participants[0]?.village).not.toHaveProperty("shrineSettings");
    expect(
      ended?.participants
        .filter((p) => p.villageId !== VILLAGE_SYNDICATE_ID)
        .map((p) => p.placement),
    ).toEqual([2, 2, 2]);

    const synVillage = await db.query.village.findFirst({
      where: eq(village.id, VILLAGE_SYNDICATE_ID),
    });
    expect(synVillage?.tokens).toBe(500_000 + WAR_VICTORY_TOKEN_BONUS * 2);

    const synStructure = await db.query.villageStructure.findFirst({
      where: eq(villageStructure.villageId, VILLAGE_SYNDICATE_ID),
    });
    expect(synStructure?.temporaryLevelBonus).toBe(
      WAR_VICTORY_STRUCTURE_BOOST_LEVELS * 2,
    );
    expect(finishedWar?.settlement?.notificationContent).toContain(
      `+${synStructure?.temporaryLevelBonus} structure levels`,
    );

    const regenBoost = await db.query.gameSetting.findFirst({
      where: eq(gameSetting.name, `war-${VILLAGE_SYNDICATE_ID}-regen`),
    });
    const trainBoost = await db.query.gameSetting.findFirst({
      where: eq(gameSetting.name, `war-${VILLAGE_SYNDICATE_ID}-train`),
    });
    expect(regenBoost?.value).toBe(WAR_WINNING_BOOST_REGEN_PERC * 2);
    expect(trainBoost?.value).toBe(WAR_WINNING_BOOST_TRAINING_PERC * 2);
  });

  it.each(["disjoint", "same target", "Cypher", "same camp"])(
    "holds the required locks during concurrent attacks (%s)",
    async (scenario) => {
      const db = await seedWorld();
      const started = await startWorldWar(db, "owner-1");
      if (!started.success) throw new Error(started.message);
      const active = (await fetchSettlementWar(db, started.warId))!;
      const cypher = scenario === "Cypher";
      const camp =
        scenario === "same camp"
          ? {
              id: "camp",
              warId: active.id,
              sector: 300,
              guardianId: "cypher-boss",
              startsAt: new Date(Date.now() - 30000),
              endsAt: new Date(Date.now() + 60000),
              attackerScore: 0,
              defenderScore: 0,
              resolvedAt: null,
            }
          : undefined;
      if (camp) await db.insert(warCamp).values(camp);
      if (cypher) {
        await db.update(war).set({ rules: { ...active.rules!, cypherHuntTarget: 2 } });
        await spawnWorldWarCypherHunt(
          db,
          active,
          [],
          [10, 20, 30, 484],
          [{ userId: "cypher-boss", maxHealth: 1000 }],
          new Date(Date.now() - 30000),
          new Date(Date.now() + 60000),
        );
      }
      const hunt = cypher ? await db.query.warCypherHunt.findFirst() : undefined;
      const progress = hunt && { cypherHuntId: hunt.id, cypherProgress: 3 };
      const attack = (targetVillageId: string, damage: number) =>
        camp ? { camp } : { targetVillageId, damage, ...progress };
      let other: Promise<boolean> | undefined;
      let observed = false;
      const racing = inTransactions(db, (tx) =>
        aroundStatements(
          tx,
          cypher ? warCypherHuntParticipant : camp ? warCampScore : warActionReceipt,
          async (run) => {
            const result = await run();
            other = applyWorldWarAction(db, active, {
              id: "other",
              userId: "leader-hideout",
              sideVillageId: "f-hideout",
              ...attack(
                scenario === "same target" ? "v-shroud" : VILLAGE_SYNDICATE_ID,
                10,
              ),
            });
            // Disjoint attacks can commit while the first still holds its own rows.
            observed =
              scenario === "same target"
                ? await lockWaitObserved({
                    table: "WarParticipant",
                    requestedMode: "X",
                  })
                : await pollUntil(
                    async () => !!(await db.query.warActionReceipt.findFirst()),
                    { intervalMs: 10 },
                  );
            return result;
          },
        ),
      );
      const applied = await applyWorldWarAction(racing, active, {
        id: "first",
        userId: "kage-konoki",
        sideVillageId: "v-konoki",
        ...attack("v-shroud", 5),
      });
      expect(await other).toBe(true);
      expect(applied).toBe(true);
      expect(observed).toBe(true);
      if (cypher) {
        const participants = await db.query.warCypherHuntParticipant.findMany();
        expect(participants.filter((p) => p.progress === 2)).toHaveLength(2);
      }
      if (camp) {
        expect(
          await db.select().from(warCampScore).orderBy(warCampScore.villageId),
        ).toEqual(
          ["f-hideout", "v-konoki"].map((villageId) => ({
            campId: camp.id,
            villageId,
            score: WAR_CAMP_SCORE_PER_WIN,
          })),
        );
      }
    },
  );

  it("checks actor eligibility under participant locks and records the action once", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const ww = (await db.query.war.findFirst({ where: eq(war.id, started.warId) }))!;
    const action = {
      id: "attack",
      userId: "kage-konoki",
      sideVillageId: "v-konoki",
      targetVillageId: "v-shroud",
      damage: 5,
    };
    expect(
      await applyWorldWarAction(db, ww, { ...action, userId: "kage-shroud" }),
    ).toBe(false);
    const actor = eq(userData.userId, action.userId);
    await db.update(userData).set({ isBanned: true }).where(actor);
    expect(await applyWorldWarAction(db, ww, action)).toBe(false);
    expect(await db.query.warActionReceipt.findMany()).toHaveLength(0);
    await db.update(userData).set({ isBanned: false }).where(actor);
    const { result, statements } = await recordQueries(() =>
      applyWorldWarAction(db, ww, action),
    );
    expect(result).toBe(true);
    expect(statements.join("\n")).not.toContain("`WarCamp`");
    expect(statements.filter((query) => query.includes("`UserData`"))).toEqual([
      expect.stringContaining("`WarParticipant`"),
    ]);
    expect(
      statements.filter((query) => query.includes("`WarActionReceipt`")),
    ).toHaveLength(1);
    expect(await db.query.warActionReceipt.findFirst()).toMatchObject({
      id: action.id,
      applied: true,
      damage: action.damage,
      actingVillageId: action.sideVillageId,
      targetVillageId: action.targetVillageId,
    });
    const duplicate = await applyWorldWarAction(db, ww, {
      ...action,
      claim: async (tx) => {
        const claimed = await tx
          .update(userData)
          .set({ dailyWarMissions: 1 })
          .where(actor);
        expect(claimed.rowsAffected).toBe(1);
        return true;
      },
    });
    expect(duplicate).toBe(false);
    expect(await db.query.userData.findFirst({ where: actor })).toMatchObject({
      dailyWarMissions: 0,
    });
  });

  it("rejects hits on a disbanded faction but preserves PvP damage to a living rival", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    await db.update(warParticipant).set({ espionage: WAR_ESPIONAGE_TARGET });
    const snapshot = (await fetchSettlementWar(db, started.warId))!;
    const shrine = snapshot.warObjectives.find((o) => o.villageId === "f-hideout")!;
    const hit = {
      userId: "kage-konoki",
      sideVillageId: "v-konoki",
      objectiveSector: shrine.sector,
      shrineDamage: shrine.hp,
    };
    await db.delete(village).where(eq(village.id, shrine.villageId));
    expect(
      await applyWorldWarAction(db, snapshot, {
        id: "disbanded",
        userId: hit.userId,
        sideVillageId: hit.sideVillageId,
        targetVillageId: shrine.villageId,
        damage: 5,
      }),
    ).toBe(false);
    expect(await applyWorldWarAction(db, snapshot, { ...hit, id: "guardian" })).toBe(
      false,
    );
    expect(await db.query.warActionReceipt.findMany()).toHaveLength(0);
    expect(
      await applyWorldWarAction(db, snapshot, {
        ...hit,
        id: "pvp",
        targetVillageId: "v-shroud",
        damage: 5,
      }),
    ).toBe(true);
    expect(await db.query.warActionReceipt.findMany()).toMatchObject([
      { id: "pvp", damage: 5, shrineDamage: 0, captured: false },
    ]);
    expect(
      await db.query.warObjective.findFirst({
        where: eq(warObjective.sector, shrine.sector),
      }),
    ).toEqual(shrine);
  });

  it("clamps combined PvP and shrine damage once per village and credits only lost HP", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const ww = (await fetchSettlementWar(db, started.warId))!;
    await db
      .update(warParticipant)
      .set({ warHealth: 1000, espionage: WAR_ESPIONAGE_TARGET });
    const attack = (villageId: string) =>
      applyWorldWarAction(db, ww, {
        id: `attack-${villageId}`,
        userId: "kage-konoki",
        sideVillageId: "v-konoki",
        targetVillageId: "v-shroud",
        damage: 200,
        recovery: 100,
        objectiveSector: ww.warObjectives.find((o) => o.villageId === villageId)!
          .sector,
        shrineDamage: defaultWorldWarRules.shrineHp,
      });
    const split = await recordQueries(() => attack("f-hideout"));
    expect(split.result).toBe(true);
    expect(
      split.statements.filter((query) =>
        /UPDATE .WarParticipant.\s+SET .*CASE/i.test(query),
      ),
    ).toHaveLength(1);
    expect(await attack("f-hideout")).toBe(false);
    expect(await attack("v-shroud")).toBe(true);

    const participants = await db.query.warParticipant.findMany();
    const byId = new Map(participants.map((p) => [p.villageId, p]));
    expect(byId.get("v-konoki")?.warHealth).toBe(1200);
    expect(byId.get("f-hideout")?.warHealth).toBe(
      1000 - defaultWorldWarRules.objectiveDamage,
    );
    expect(byId.get("v-shroud")?.warHealth).toBe(0);
    expect(byId.get("v-shroud")?.eliminatedAt).toBeInstanceOf(Date);
    const receipts = await db.query.warActionReceipt.findMany();
    expect(Object.fromEntries(receipts.map((r) => [r.id, r.damage]))).toEqual({
      "attack-f-hideout": 200 + defaultWorldWarRules.objectiveDamage,
      "attack-v-shroud": 800,
    });
    expect(await db.query.warContribution.findFirst()).toMatchObject({
      damage: 1000 + defaultWorldWarRules.objectiveDamage,
      recovery: 200,
    });
  });

  it("opens a Cypher Hunt only for settlements surviving the midnight replay", async () => {
    const db = await seedWorld();
    const midnight = periodStart("daily", new Date());
    const started = await startWorldWar(
      db,
      "owner-1",
      new Date(midnight.getTime() - 3600_000),
    );
    if (!started.success) throw new Error(started.message);
    await db
      .update(userData)
      .set({ isCypherBoss: true })
      .where(eq(userData.userId, "cypher-boss"));
    await db
      .update(warParticipant)
      .set({ warHealth: 1 })
      .where(eq(warParticipant.villageId, "v-shroud"));
    const beforeReset = (await fetchSettlementWar(db, started.warId))!;
    await syncWarCamps(db, [beforeReset], midnight);
    const entrants = await db.query.warCypherHuntParticipant.findMany();
    expect(entrants.map((p) => p.villageId).sort()).toEqual(
      ["v-konoki", "f-hideout", VILLAGE_SYNDICATE_ID].sort(),
    );
  });

  it.each([
    { defeated: [], entrants: ["v-konoki", "v-shroud", VILLAGE_SYNDICATE_ID] },
    { defeated: ["v-shroud", VILLAGE_SYNDICATE_ID], entrants: [] },
  ])(
    "excludes a disbanded faction from a due Cypher Hunt before the next reset (%o)",
    async ({ defeated, entrants }) => {
      const db = await seedWorld();
      const now = new Date();
      const started = await startWorldWar(db, "owner-1", now);
      if (!started.success) throw new Error(started.message);
      await db
        .update(userData)
        .set({ isCypherBoss: true })
        .where(eq(userData.userId, "cypher-boss"));
      await db
        .update(warParticipant)
        .set({ warHealth: 0 })
        .where(inArray(warParticipant.villageId, defeated));
      await db.delete(village).where(eq(village.id, "f-hideout"));

      await syncWarCamps(db, await listActiveWarsWithRules(db), now);
      const bosses = await db.query.warCypherHuntParticipant.findMany();
      expect(bosses.map((p) => p.villageId).sort()).toEqual([...entrants].sort());
      expect(await db.query.warCypherHunt.findMany()).toHaveLength(
        entrants.length ? 1 : 0,
      );
    },
  );

  it("blocks overlapping World War events until an early Cypher kill frees the window", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const { warId } = started;
    const startsAt = new Date();
    const endsAt = new Date(startsAt.getTime() + 60_000);
    const insert = () => insertWorldWarCypherHunt(db, warId, startsAt, endsAt);
    const event = { warId, startsAt: new Date(startsAt.getTime() - 1000), endsAt };
    await db
      .insert(warCamp)
      .values({ ...event, id: "camp", sector: 300, guardianId: "cypher-boss" });
    expect((await insert()).rowsAffected).toBe(0);
    await db.update(warCamp).set({ warId: "another-war" });
    await db.insert(warCypherHunt).values({ ...event, id: "hunt" });
    expect((await insert()).rowsAffected).toBe(0);
    await db.update(warCypherHunt).set({ resolvedAt: startsAt });
    expect((await insert()).rowsAffected).toBe(1);
  });

  const seedCypherRaid = async (
    startedAt?: Date,
    sideVillageId = VILLAGE_SYNDICATE_ID,
  ) => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1", startedAt);
    if (!started.success) throw new Error(started.message);
    const boss = {
      huntId: "hunt",
      warId: started.warId,
      sideVillageId,
      isAttacker: false,
      isWorldWar: true,
      initialBossHp: 1000,
    };
    const startsAt = new Date(Date.now() - 60_000);
    await db.insert(warCypherHunt).values({
      id: boss.huntId,
      warId: boss.warId,
      startsAt,
      endsAt: new Date(Date.now() + 60_000),
    });
    await db.insert(warCypherHuntParticipant).values({
      huntId: boss.huntId,
      villageId: boss.sideVillageId,
      sector: 110,
      bossId: "cypher-boss",
      bossCurrentHealth: boss.initialBossHp,
      bossMaxHealth: boss.initialBossHp,
      decryptedAt: startsAt,
    });
    return { db, boss };
  };

  it("closes Cypher admission when the last rival disbands before settlement", async () => {
    const { db, boss } = await seedCypherRaid();
    const { warId, huntId } = boss;
    const player = callerForDatabase(warRouter, "outlaw-1", db);
    const outsider = { userId: "traveler", villageId: "v-horizon", sector: 10 };
    await db
      .update(userData)
      .set({ sector: 110 })
      .where(eq(userData.userId, "outlaw-1"));
    await db
      .update(warParticipant)
      .set({ warHealth: 0 })
      .where(inArray(warParticipant.villageId, ["v-shroud", "v-konoki"]));
    expect(await player.getWarCypherNotices()).toHaveLength(1);
    expect(await canEnterWarCampSector(db, outsider, 110)).toBe(false);
    await db.delete(village).where(eq(village.id, "f-hideout"));

    const panel = await player.getObjectiveWarInfo({ warId });
    expect(isObjectiveWarActive(panel!.war)).toBe(false);
    expect(await player.getWarCypherNotices()).toEqual([]);
    expect(await canEnterWarCampSector(db, outsider, 110)).toBe(true);
    expect(await player.joinCypherQueue({ huntId })).toMatchObject({
      success: false,
      message: "This Cypher Hunt is closed",
    });
  });

  it("admits a Cypher group while other readers hold the war and hunt open", async () => {
    const { db, boss } = await seedCypherRaid();
    const { huntId, sideVillageId } = boss;
    await insertDefaultAiProfile();
    await db
      .update(userData)
      .set({ sector: 110 })
      .where(eq(userData.userId, "outlaw-1"));
    const teamId = "group";
    await executeCreateCypherQueue(db, teamId, huntId, sideVillageId, 110, 1, 1);
    const player = callerForDatabase(warRouter, "outlaw-1", db);
    const trigger = spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    try {
      const { admission, started } = await db.transaction(async (tx) => {
        await lockActiveWorldWar(tx, boss.warId, "share");
        await tx
          .select()
          .from(warCypherHunt)
          .where(eq(warCypherHunt.id, huntId))
          .for("share");
        let finished = false;
        const admission = player
          .joinCypherQueue({ huntId, teamId })
          .then(async (joined) =>
            joined.success ? player.startCypherBattle({ teamId }) : joined,
          )
          .finally(() => {
            finished = true;
          });
        const started = await pollUntil(() => finished, {
          attempts: 300,
          intervalMs: 10,
        });
        return { admission, started };
      });
      const result = await admission;
      expect(result.success, result.message).toBe(true);
      expect(started).toBe(true);
    } finally {
      trigger.mockRestore();
    }
  });

  it.each(["PvP", "Cypher"])(
    "settles midnight before a lethal %s result from a preloaded battle",
    async (kind) => {
      const resetAt = periodStart("daily", new Date());
      const { db, boss } = await seedCypherRaid(
        new Date(resetAt.getTime() - 6 * 3600_000),
      );
      await db.update(warParticipant).set({ warHealth: 0 });
      await db
        .update(warParticipant)
        .set({ warHealth: 1 })
        .where(eq(warParticipant.villageId, boss.sideVillageId));
      await db
        .update(warParticipant)
        .set({ warHealth: 2 })
        .where(eq(warParticipant.villageId, "v-shroud"));
      const active = (await fetchSettlementWar(db, boss.warId))!;
      // Battle JSON carries the pre-midnight snapshot with ISO date strings.
      const snapshot: typeof active = JSON.parse(JSON.stringify(active));
      if (kind === "PvP") {
        expect(
          await applyWorldWarAction(db, snapshot, {
            id: "after-midnight",
            userId: "outlaw-1",
            sideVillageId: boss.sideVillageId,
            targetVillageId: "v-shroud",
            damage: 5,
          }),
        ).toBe(false);
      } else {
        const raid = cypherRaid("after-midnight", "outlaw-1", boss, boss.initialBossHp);
        raid.extraState.wars = { [snapshot.id]: snapshot };
        await db.insert(battle).values(raid);
        const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
        const claim = await updateBattle(db, win, "outlaw-1", raid, 0);
        expect(claim?.battleOver).toBe(true);
        await claim?.finishBattle();
      }
      expect(await fetchSettlementWar(db, active.id)).toMatchObject({
        status: "COMPLETED",
        winnerVillageId: "v-shroud",
        lastTokenReductionAt: resetAt,
        endedAt: resetAt,
      });
      expect(await db.query.warContribution.findMany()).toHaveLength(0);
      expect(await db.query.warActionReceipt.findMany()).toMatchObject([
        { id: `world-war-reset:${active.id}:${getUtcDayKey(resetAt)}` },
      ]);
    },
  );

  it("does not advance midnight past an unresolved camp for an expired Cypher raid", async () => {
    const resetAt = periodStart("daily", new Date());
    const { db, boss } = await seedCypherRaid(
      new Date(resetAt.getTime() - 6 * 3600_000),
    );
    const active = (await fetchSettlementWar(db, boss.warId))!;
    const hoursBeforeReset = (hours: number) =>
      new Date(resetAt.getTime() - hours * 3600_000);
    await db
      .update(warCypherHunt)
      .set({ startsAt: hoursBeforeReset(6), endsAt: hoursBeforeReset(5) });
    await db.insert(warCamp).values({
      id: "later-camp",
      warId: active.id,
      sector: 301,
      guardianId: "cypher-boss",
      startsAt: hoursBeforeReset(1),
      endsAt: resetAt,
    });
    const raid = cypherRaid("expired", "outlaw-1", boss, boss.initialBossHp);
    raid.extraState.wars = { [active.id]: active };
    await db.insert(battle).values(raid);
    const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
    expect((await updateBattle(db, win, "outlaw-1", raid, 0))?.battleOver).toBe(true);
    expect(await db.query.warActionReceipt.findMany()).toHaveLength(0);
    expect((await db.query.war.findFirst())?.lastTokenReductionAt).toEqual(
      active.lastTokenReductionAt,
    );
  });

  it.each(["queue cleanup", "elimination"])(
    "finishes a victorious Cypher raid and recovers when %s fails after payout",
    async (failure) => {
      const { db, boss } = await seedCypherRaid();
      const raid = cypherRaid("victory", "outlaw-1", boss, boss.initialBossHp);
      await db.insert(battle).values(raid);
      const shroud = eq(warParticipant.villageId, "v-shroud");
      await db.update(warParticipant).set({ warHealth: 1 }).where(shroud);
      const queue = {
        battleType: "CYPHER_HUNT" as const,
        attackerEntityId: boss.huntId,
        defenderEntityId: boss.sideVillageId,
      };
      await db.insert(mpvpBattleQueue).values([
        { ...queue, id: "winning", battleId: raid.id },
        { ...queue, id: "waiting" },
      ]);
      const cleanupFails = failure === "queue cleanup";
      const failing = inTransactions(db, (tx) =>
        failStatements(tx, cleanupFails ? mpvpBattleQueue : villageStructure),
      );
      const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
      const claim = await updateBattle(failing, win, "outlaw-1", raid, 0);
      expect(claim?.battleOver).toBe(true);
      const report = spyOn(sentry, "logError").mockImplementation(() => {});
      try {
        await claim?.finishBattle();
        expect(report).toHaveBeenCalledTimes(1);
      } finally {
        report.mockRestore();
      }

      const queues = () => db.select({ id: mpvpBattleQueue.id }).from(mpvpBattleQueue);
      const defeated = () => db.query.warParticipant.findFirst({ where: shroud });
      expect(await queues()).toEqual(cleanupFails ? [{ id: "waiting" }] : []);
      expect(await defeated()).toMatchObject({
        warHealth: 0,
        penaltyAppliedAt: cleanupFails ? expect.any(Date) : null,
      });
      await syncWarCamps(db, await fetchActiveWars(db));
      expect(await queues()).toEqual([]);
      expect((await defeated())?.penaltyAppliedAt).toBeInstanceOf(Date);
      expect(await db.select().from(warContribution)).toMatchObject([
        { userId: "outlaw-1", damage: defaultWorldWarRules.cypherHuntDamage },
      ]);
    },
  );

  it("rejects a lethal Cypher hit after the last rival falls but before settlement", async () => {
    const { db, boss } = await seedCypherRaid();
    const raid = cypherRaid("late", "outlaw-1", boss, boss.initialBossHp);
    await db.insert(battle).values(raid);
    await db.update(warParticipant).set({ warHealth: 0 });
    await db
      .update(warParticipant)
      .set({ warHealth: 100 })
      .where(eq(warParticipant.villageId, boss.sideVillageId));

    const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
    expect((await updateBattle(db, win, "outlaw-1", raid, 0))?.battleOver).toBe(true);
    expect(await db.query.warActionReceipt.findMany()).toEqual([]);
    expect(await db.query.warContribution.findMany()).toEqual([]);
    expect(
      await db.query.warParticipant.findFirst({
        where: eq(warParticipant.villageId, boss.sideVillageId),
      }),
    ).toMatchObject({ warHealth: 100 });
    expect(await db.query.warCypherHunt.findFirst()).toMatchObject({
      resolvedAt: null,
    });
    expect(await db.query.warCypherHuntParticipant.findFirst()).toMatchObject({
      bossCurrentHealth: boss.initialBossHp,
    });
  });

  it.each(["attacker", "rival"])(
    "excludes a disbanded %s from a lethal Cypher hit",
    async (role) => {
      const attackerDisbanded = role === "attacker";
      const { db, boss } = await seedCypherRaid(
        undefined,
        attackerDisbanded ? "f-hideout" : VILLAGE_SYNDICATE_ID,
      );
      const userId = attackerDisbanded ? "leader-hideout" : "outlaw-1";
      const raid = cypherRaid("late", userId, boss, boss.initialBossHp);
      await db.insert(battle).values(raid);
      await db.delete(village).where(eq(village.id, "f-hideout"));

      const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
      expect((await updateBattle(db, win, userId, raid, 0))?.battleOver).toBe(true);
      expect(await db.query.warActionReceipt.findMany()).toHaveLength(
        attackerDisbanded ? 0 : 1,
      );
      expect((await db.query.warCypherHunt.findFirst())?.winnerVillageId).toBe(
        attackerDisbanded ? null : boss.sideVillageId,
      );
      const { townhallHp, cypherHuntDamage } = defaultWorldWarRules;
      for (const { villageId, warHealth } of await db.select().from(warParticipant)) {
        const isHit =
          !attackerDisbanded && (villageId === "v-konoki" || villageId === "v-shroud");
        expect(warHealth).toBe(isHit ? townhallHp - cypherHuntDamage : townhallHp);
      }
    },
  );

  it("applies partial Cypher boss damage once and skips receipts for expired raids", async () => {
    const { db, boss } = await seedCypherRaid();
    const settle = async (id: string) => {
      const raid = cypherRaid(id, "outlaw-1", boss, 500);
      const loss = { didWin: 0, friendsLeft: 0, targetsLeft: 1 } as CombatResult;
      await db.insert(battle).values(raid);
      const { result, statements } = await recordQueries(() =>
        updateBattle(db, loss, "outlaw-1", raid, 0),
      );
      expect(result?.battleOver).toBe(true);
      return statements.filter((statement) => statement.includes("`WarActionReceipt`"));
    };
    expect(await settle("partial")).toHaveLength(1);
    // Recreate the battle to exercise the receipt guard independently of the version claim.
    expect(await settle("partial")).toHaveLength(1);
    await db.update(warCypherHunt).set({ endsAt: new Date(Date.now() - 1000) });
    expect(await settle("expired")).toHaveLength(0);
    expect(await db.query.warCypherHuntParticipant.findFirst()).toMatchObject({
      bossCurrentHealth: 500,
    });
    expect(await db.query.warActionReceipt.findMany()).toEqual([
      expect.objectContaining({
        id: "cypher-boss:partial",
        applied: true,
        captured: false,
        damage: 0,
        recovery: 0,
        actingVillageId: VILLAGE_SYNDICATE_ID,
      }),
    ]);
    expect(await db.query.warContribution.findMany()).toEqual([]);
    expect(await db.query.battle.findMany()).toEqual([]);
  });

  it("awards the highest unique positive camp score among surviving villages, including late commits", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    if (!started.success) throw new Error(started.message);
    const camp = (id: string) => ({
      id,
      warId: started.warId,
      sector: 300,
      guardianId: "cypher-boss",
      startsAt: new Date(Date.now() - 7200_000),
      endsAt: new Date(Date.now() - 60_000),
      attackerScore: 0,
      defenderScore: 0,
      resolvedAt: null,
    });
    const last = camp("last");
    await db.insert(warCamp).values([camp("empty"), camp("tie"), last]);
    await db.insert(warCampScore).values([
      { campId: "tie", villageId: "v-konoki", score: 5 },
      { campId: "tie", villageId: "v-shroud", score: 5 },
    ]);
    await resolveWorldWarCamp(db, camp("empty"));
    await resolveWorldWarCamp(db, camp("tie"));

    const score = { campId: last.id, villageId: "f-hideout", score: 5 };
    await db.insert(warCampScore).values(score);
    const viewer = callerForDatabase(warRouter, "kage-konoki", db);
    const field = await recordQueries(() =>
      viewer.getObjectiveWarInfo({ warId: started.warId, isFieldView: true }),
    );
    expect(field.result?.camps).toEqual([{ ...last, scores: [score] }]);
    expect(field.result?.war).not.toHaveProperty("warCamps");
    expect(field.statements).toHaveLength(4);

    await db.delete(village).where(eq(village.id, "f-hideout"));
    const { resolution, waited } = await db.transaction(async (tx) => {
      await tx.select().from(warCamp).where(eq(warCamp.id, last.id)).for("share");
      await tx.insert(warCampScore).values({
        campId: last.id,
        villageId: "v-shroud",
        score: 3,
      });
      const resolution = recordQueries(() => resolveWorldWarCamp(db, last));
      const waited = await lockWaitObserved({ table: "WarCamp", requestedMode: "X" });
      return { resolution, waited };
    });
    const { statements } = await resolution;
    expect(waited).toBe(true);
    expect(statements.filter((query) => query.includes("`WarCampScore`"))).toEqual([
      expect.stringContaining("`WarParticipant`"),
    ]);
    const { townhallHp, campDamage } = defaultWorldWarRules;
    for (const { villageId, warHealth } of await db.select().from(warParticipant)) {
      expect(warHealth).toBe(
        villageId === "v-shroud" || villageId === "f-hideout"
          ? townhallHp
          : townhallHp - campDamage,
      );
    }
  });

  it("handles temporary shrine destruction without affecting normal shrines, FFA War Camp, and Cypher Hunt auto-decrypt for Syndicate", async () => {
    const db = await seedWorld();
    const started = await startWorldWar(db, "owner-1");
    expect(started.success).toBe(true);
    const warId = started.warId!;
    const ww = (await db.query.war.findFirst({ where: eq(war.id, warId) }))!;

    // Complete Konoki's espionage so enemy shrines are revealed and attackable
    await db
      .update(warParticipant)
      .set({ espionage: WAR_ESPIONAGE_TARGET })
      .where(
        and(eq(warParticipant.warId, warId), eq(warParticipant.villageId, "v-konoki")),
      );

    // Normal owned shrines (e.g. Shroud's sector 21) are not World War objectives and remain untouched
    const normalShrineRejected = await applyWorldWarAction(db, ww, {
      id: "shrine-normal-rejected",
      userId: "kage-konoki",
      sideVillageId: "v-konoki",
      objectiveSector: 21,
      shrineDamage: 5000,
    });
    expect(normalShrineRejected).toBe(false);
    const shroudOwnedSector = await db.query.sector.findFirst({
      where: eq(sector.sector, 21),
    });
    expect(shroudOwnedSector?.villageId).toBe("v-shroud");

    // Destroy Shroud's temporary shrine -> marks objective destroyed + deals objectiveDamage, leaves Sector rows untouched
    const shroudObj = (await db.query.warObjective.findFirst({
      where: and(eq(warObjective.warId, warId), eq(warObjective.villageId, "v-shroud")),
    }))!;
    expect(shroudObj.isTemporary).toBe(true);
    const shrineKey = and(
      eq(warObjective.warId, warId),
      eq(warObjective.sector, shroudObj.sector),
    );
    await db.update(warObjective).set({ hp: 1 }).where(shrineKey);
    await insertDefaultAiProfile();
    const unbound = await fetchBattleEssentials(db, undefined, {
      battleType: "COMBAT",
    });
    expect(unbound.activeWars[0]?.warObjectives).toHaveLength(
      4 * WORLD_WAR_SHRINES_PER_SIDE,
    );
    const { activeWars } = await fetchBattleEssentials(db, undefined, {
      battleType: "SHRINE_WAR",
      sector: shroudObj.sector,
    });
    expect(activeWars[0]?.warObjectives?.map((o) => o.sector)).toEqual([
      shroudObj.sector,
    ]);
    const attacker = makeUser({
      userId: "kage-konoki",
      villageId: "v-konoki",
      sector: shroudObj.sector,
    });
    const shrineBattle = makeCompleteBattle({
      battleType: "SHRINE_WAR",
      usersState: [attacker],
      extraState: {
        wars: Object.fromEntries(activeWars.map((w) => [w.id, w])),
        villages: {},
        clans: {},
      },
    });
    await settleObjectiveWarCombat(
      db,
      shrineBattle,
      { didWin: 1 } as CombatResult,
      attacker,
    );
    expect(await db.query.warObjective.findFirst({ where: shrineKey })).toMatchObject({
      hp: 0,
      destroyed: true,
    });
    const intactOwnedSector = await db.query.sector.findFirst({
      where: eq(sector.sector, 21),
    });
    expect(intactOwnedSector?.villageId).toBe("v-shroud");
    const shroudAfterTemp = await db.query.warParticipant.findFirst({
      where: and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, "v-shroud"),
      ),
    });
    expect(shroudAfterTemp?.warHealth).toBe(
      20_000 - defaultWorldWarRules.objectiveDamage,
    );

    // Destroy Syndicate's temporary shrine -> marks objective destroyed + deals objectiveDamage, touches no Sector row
    const synObj = (await db.query.warObjective.findFirst({
      where: and(
        eq(warObjective.warId, warId),
        eq(warObjective.villageId, VILLAGE_SYNDICATE_ID),
      ),
    }))!;
    const tempApplied = await applyWorldWarAction(db, ww, {
      id: "shrine-temp-1",
      userId: "kage-konoki",
      sideVillageId: "v-konoki",
      objectiveSector: synObj.sector,
      shrineDamage: 5000,
    });
    expect(tempApplied).toBe(true);
    expect(
      await db.query.warContribution.findFirst({
        where: eq(warContribution.userId, "kage-konoki"),
      }),
    ).toMatchObject({ damage: 2 * defaultWorldWarRules.objectiveDamage, recovery: 0 });
    const synAfterTemp = await db.query.warParticipant.findFirst({
      where: and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, VILLAGE_SYNDICATE_ID),
      ),
    });
    expect(synAfterTemp?.warHealth).toBe(20_000 - defaultWorldWarRules.objectiveDamage);

    // FFA War Camp resolution: unique leader deals campDamage to all other living participants
    const campId = "camp-ffa-1";
    const campStartsAt = new Date(Date.now() - 7200_000);
    const campEndsAt = new Date(Date.now() - 60_000);
    await db.insert(warCamp).values({
      id: campId,
      warId,
      sector: 300,
      guardianId: "cypher-boss",
      startsAt: campStartsAt,
      endsAt: campEndsAt,
    });
    await db.insert(warCampScore).values([
      { campId, villageId: "v-konoki", score: 25 },
      { campId, villageId: "v-shroud", score: 15 },
    ]);
    const campRow = (await db.query.warCamp.findFirst({
      where: eq(warCamp.id, campId),
    }))!;
    await resolveWorldWarCamp(db, campRow);
    const hideoutAfterCamp = await db.query.warParticipant.findFirst({
      where: and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, "f-hideout"),
      ),
    });
    expect(hideoutAfterCamp?.warHealth).toBe(20_000 - defaultWorldWarRules.campDamage);

    // Spawn FFA Cypher Hunt -> Syndicate auto-decrypts when reaching 100% progress, then kills boss
    const wwLoaded = (await db.query.war.findFirst({
      where: eq(war.id, warId),
      with: { participants: true, warObjectives: true },
    }))!;
    const now = new Date();
    await spawnWorldWarCypherHunt(
      db,
      wwLoaded,
      [],
      [10, 20, 30, 484],
      [{ userId: "cypher-boss", maxHealth: 1000 }],
      new Date(now.getTime() - 30_000),
      new Date(now.getTime() + 3600_000),
    );
    const hunt = (await db.query.warCypherHunt.findFirst({
      where: eq(warCypherHunt.warId, warId),
      with: { participants: true },
    }))!;
    expect(hunt.participants).toHaveLength(4);

    // The Syndicate boss unlocks on the kill that reaches the target.
    const target = defaultWorldWarRules.cypherHuntTarget;
    const advance = (id: string, cypherProgress: number) =>
      applyWorldWarAction(db, ww, {
        id,
        userId: "outlaw-1",
        sideVillageId: VILLAGE_SYNDICATE_ID,
        targetVillageId: "v-konoki",
        cypherHuntId: hunt.id,
        cypherProgress,
      });
    const readProgress = () =>
      db.query.warCypherHuntParticipant.findFirst({
        where: and(
          eq(warCypherHuntParticipant.huntId, hunt.id),
          eq(warCypherHuntParticipant.villageId, VILLAGE_SYNDICATE_ID),
        ),
      });
    expect(await advance("syn-cypher-1", target - 1)).toBe(true);
    expect(await readProgress()).toMatchObject({
      progress: target - 1,
      decryptedAt: null,
    });
    expect(await advance("syn-cypher-2", 1)).toBe(true);
    expect(await readProgress()).toMatchObject({
      progress: target,
      decryptedAt: expect.any(Date),
    });
    expect(
      await db.query.warContribution.findFirst({
        where: eq(warContribution.userId, "outlaw-1"),
      }),
    ).toMatchObject({ damage: 0, recovery: 0 });

    // Syndicate defeats its Cypher Boss -> heals Syndicate & damages all other living rivals
    const raid = cypherRaid(
      "cypher-kill-1",
      "outlaw-1",
      {
        huntId: hunt.id,
        warId,
        sideVillageId: VILLAGE_SYNDICATE_ID,
        isAttacker: false,
        isWorldWar: true,
        initialBossHp: 1000,
      },
      1000,
    );
    await db.insert(battle).values(raid);
    const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
    expect((await updateBattle(db, win, "outlaw-1", raid, 0))?.battleOver).toBe(true);
    expect(await updateBattle(db, win, "outlaw-1", raid, 0)).toBeNull();
    expect(
      await db.query.warActionReceipt.findFirst({
        where: eq(warActionReceipt.id, `cypher-boss:${raid.id}`),
      }),
    ).toMatchObject({
      applied: true,
      captured: true,
      damage: defaultWorldWarRules.cypherHuntDamage,
      recovery: defaultWorldWarRules.cypherHuntHealing,
      actingVillageId: VILLAGE_SYNDICATE_ID,
    });
    const konokiAfterCypher = await db.query.warParticipant.findFirst({
      where: and(
        eq(warParticipant.warId, warId),
        eq(warParticipant.villageId, "v-konoki"),
      ),
    });
    expect(konokiAfterCypher?.warHealth).toBe(
      20_000 - defaultWorldWarRules.cypherHuntDamage,
    );
  });
});
