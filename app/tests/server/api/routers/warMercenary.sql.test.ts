import { afterAll, afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  IMG_AVATAR_DEFAULT,
  RAID_CLAIMING_TIMEOUT_MS,
  SHRINE_BATTLE_LOBBY_SECONDS,
  VILLAGE_SYNDICATE_ID,
  WAR_ESPIONAGE_TARGET,
} from "@/drizzle/constants";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  clan,
  jutsuLoadout,
  mpvpBattleQueue,
  mpvpBattleUser,
  quest,
  questHistory,
  sector,
  userData,
  village,
  villageAlliance,
  war,
  warActionReceipt,
  warAlly,
  warCamp,
  warContribution,
  warCypherHunt,
  warKill,
  warMercenary,
} from "@/drizzle/schema";
import { updateBattle, updateWars } from "@/libs/combat/database";
import { maskBattle } from "@/libs/combat/masking";
import { settleObjectiveWarCombat } from "@/libs/combat/objectiveWar";
import { calcBattleResult, getBattleTeamWars } from "@/libs/combat/settlement";
import type {
  CombatQueryUser,
  CombatResult,
  CompleteBattle,
} from "@/libs/combat/types";
import { getWarSide } from "@/libs/objectiveWar";
import { Pusher } from "@/libs/pusher";
import { isWarMissionAvailable } from "@/libs/quest/missionHall";
import { createBattleClaimId, isBattleClaimId } from "@/libs/raids";
import { fetchBattleEssentials } from "@/queries/combat";
import { listWarForFetchWarCampEntry } from "@/queries/war";
import { combatRouter } from "@/server/api/routers/combat";
import { fetchUpdatedUser, type UserWithRelations } from "@/server/api/routers/profile";
import { shrineRouter } from "@/server/api/routers/shrine";
import { travelRouter } from "@/server/api/routers/travel";
import { fetchActiveWars, warRouter } from "@/server/api/routers/war";
import type { DrizzleClient } from "@/server/db";
import { updateRewards } from "@/server/utils/questRewards";
import * as sentry from "@/server/utils/sentry";
import { canEnterWarCampSector } from "@/server/utils/warMercenary";
import { SimpleObjective } from "@/validators/objectives";
import { ObjectiveReward, PostProcessedRewardSchema } from "@/validators/rewards";
import { defaultWarRules } from "@/validators/war";
import { insertLobbyBattle, preloadLobby } from "../../../libs/combat/helpers/preload";
import { storedBattle } from "../../../setup/battles";
import {
  insertClans,
  insertDefaultAiProfile,
  insertUsers,
} from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  aroundStatements,
  beforeStatements,
  failStatements,
  inTransactions,
} from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

const seed = async () => {
  const db = await getTestDatabase();
  await resetTables(
    mpvpBattleUser,
    mpvpBattleQueue,
    warCypherHunt,
    warActionReceipt,
    warContribution,
    warKill,
    questHistory,
    quest,
    warMercenary,
    warCamp,
    warAlly,
    war,
    clan,
    village,
    userData,
  );
  await db.insert(village).values([
    { id: "a", name: "A", sector: 1, kageId: "kage", tokens: 20 },
    { id: "b", kageId: "enemy-kage", name: "B", sector: 2 },
    { id: "c", kageId: "neutral-kage", name: "C", sector: 3 },
  ]);
  await insertUsers([
    { userId: "kage", villageId: "a" },
    ...["merc", "merc2", "merc3", "merc4"].map((userId) => ({
      userId,
      villageId: "c",
      money: 10,
    })),
    { userId: "enemy", villageId: "b" },
  ]);
  await db.insert(war).values({
    id: "w",
    type: "VILLAGE_WAR",
    status: "ACTIVE",
    attackerVillageId: "a",
    defenderVillageId: "b",
    combatStartedAt: new Date(Date.now() - 3600000),
    rules: defaultWarRules,
    objectiveState: { attackerEspionage: 0, defenderEspionage: 0, objectives: [] },
  });
  return db;
};
/** `merc` accepts a paid contract from `kage`. */
const hireMerc = async (db: DrizzleClient, tokens: number) => {
  const invited = await callerForDatabase(warRouter, "kage", db).inviteMercenary({
    warId: "w",
    userId: "merc",
    tokens,
  });
  expect(invited.success).toBe(true);
  const contract = (await db.query.warMercenary.findFirst())!;
  expect(
    (
      await callerForDatabase(warRouter, "merc", db).acceptMercenary({
        contractId: contract.id,
      })
    ).success,
  ).toBe(true);
  return contract;
};
const seedCypherHunt = async (db: DrizzleClient) => {
  await db.update(userData).set({ sector: 101, status: "AWAKE" });
  await db.insert(warCypherHunt).values({
    id: "hunt",
    warId: "w",
    attackerSector: 101,
    attackerDecryptedAt: new Date(),
    attackerBossId: "boss",
    attackerBossMaxHealth: 100,
    attackerBossCurrentHealth: 100,
    startsAt: new Date(Date.now() - 60000),
    endsAt: new Date(Date.now() + 60000),
  });
};
const queueCypherMercenary = async (db: DrizzleClient) => {
  await seedCypherHunt(db);
  const result = await callerForDatabase(warRouter, "merc", db).joinCypherQueue({
    huntId: "hunt",
  });
  if (!result.success || !result.teamId) throw new Error(result.message);
  await db.update(mpvpBattleQueue).set({
    createdAt: new Date(
      Date.now() - (defaultWarRules.cypherHuntLobbySeconds + 1) * 1000,
    ),
  });
  return result.teamId;
};
const prepareCypherGroup = async (db: DrizzleClient) => {
  await resetTables(aiProfile, battle, battleAction, battleHistory);
  await insertDefaultAiProfile();
  await insertUsers([
    { userId: "boss", username: "CypherBoss", isAi: true, isSummon: false },
  ]);
  const trigger = vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  const contract = await hireMerc(db, 1);
  const teamId = await queueCypherMercenary(db);
  const kage = callerForDatabase(warRouter, "kage", db);
  expect((await kage.joinCypherQueue({ huntId: "hunt", teamId })).success).toBe(true);
  return { contract, teamId, kage, trigger };
};
const beforeCypherClaim = (db: DrizzleClient, hook: () => Promise<unknown>) =>
  inTransactions(db, (tx) =>
    beforeStatements(tx, userData, [hook], {
      when: (values) => values.status === "BATTLE",
    }),
  );
const insertEspionageQuest = async (db: DrizzleClient) => {
  await db.insert(quest).values({
    id: "espionage",
    name: "Spy",
    description: "<p>Watch the gates.</p>",
    questType: "war",
    questRank: "C",
    hidden: false,
    content: {
      objectives: [
        SimpleObjective.parse({
          id: "spy",
          task: "espionage",
          durationSeconds: 1,
          value: 10,
        }),
      ],
      reward: ObjectiveReward.parse({}),
      sceneBackground: "",
      sceneCharacters: [],
    },
  });
};
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await resetTables(warMercenary);
});

describeWithDatabase("war mercenary contracts", () => {
  beforeEach(seed);

  it("loads camp notices in one statement with village, ally and mercenary authorization intact", async () => {
    const db = await getTestDatabase();
    await db.insert(warCamp).values({
      id: "camp",
      warId: "w",
      sector: 5,
      guardianId: "guardian",
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 3600000),
    });
    const kage = callerForDatabase(warRouter, "kage", db);
    const merc = callerForDatabase(warRouter, "merc", db);
    const measured = await recordQueries(() => kage.getWarCampNotices());
    expect(measured.statements).toHaveLength(1);
    expect(measured.result.map(({ id }) => id)).toEqual(["camp"]);
    expect(await merc.getWarCampNotices()).toEqual([]);
    await db.insert(warAlly).values({
      id: "ally",
      warId: "w",
      villageId: "c",
      supportVillageId: "a",
      tokensPaid: 0,
      acceptedAt: new Date(),
    });
    expect((await merc.getWarCampNotices()).map(({ id }) => id)).toEqual(["camp"]);
    await db.update(warAlly).set({ endedAt: new Date() }).where(eq(warAlly.id, "ally"));
    expect(await merc.getWarCampNotices()).toEqual([]);
    await db
      .update(userData)
      .set({ villageId: null })
      .where(eq(userData.userId, "merc"));
    await db.insert(warMercenary).values({
      id: "contract",
      warId: "w",
      sideVillageId: "a",
      userId: "merc",
      invitedById: "kage",
      tokens: 0,
      slot: 0,
      acceptedAt: new Date(),
    });
    expect((await merc.getWarCampNotices()).map(({ id }) => id)).toEqual(["camp"]);
    await db
      .update(warCamp)
      .set({ resolvedAt: new Date() })
      .where(eq(warCamp.id, "camp"));
    expect(await merc.getWarCampNotices()).toEqual([]);
  });

  it("accepts and pays once across concurrent retries, then releases the slot on resignation", async () => {
    const db = await getTestDatabase();
    const kage = callerForDatabase(warRouter, "kage", db);
    expect(
      (await kage.inviteMercenary({ warId: "w", userId: "merc", tokens: 4 })).success,
    ).toBe(true);
    const contract = (await db.query.warMercenary.findFirst())!;
    const merc = callerForDatabase(warRouter, "merc", db);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        merc.acceptMercenary({ contractId: contract.id }),
      ),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
        ?.money,
    ).toBe(4010);
    expect(
      (await db.query.village.findFirst({ where: eq(village.id, "a") }))?.tokens,
    ).toBe(16);
    expect(
      (await merc.getObjectiveWarInfo({ warId: "w" }))?.war.warMercenaries,
    ).toEqual([{ userId: "merc", sideVillageId: "a" }]);
    await db
      .update(userData)
      .set({
        warMission: {
          id: "mission",
          warId: "w",
          questId: "q",
          objectiveId: "o",
          villageId: "c",
          sideVillageId: "a",
          sector: 1,
          task: "espionage",
          value: 1,
          endsAt: new Date().toISOString(),
        },
      })
      .where(eq(userData.userId, "merc"));
    expect((await merc.leaveMercenary({ contractId: contract.id })).success).toBe(true);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
        ?.warMission,
    ).toBeNull();
    expect((await db.query.warMercenary.findFirst())?.activeUserId).toBeNull();
    expect(await merc.getObjectiveWarInfo({ warId: "w" })).toBeNull();
  });

  it("reads faction leadership and joins only the viewer's completed mission prerequisites", async () => {
    const db = await getTestDatabase();
    await db.update(village).set({ type: "HIDEOUT" }).where(eq(village.id, "a"));
    await insertClans([
      { id: "f", villageId: "a", leaderId: "kage", coLeader3: "merc" },
    ]);
    await db
      .update(userData)
      .set({ rank: "JONIN", villageId: "a", clanId: "f" })
      .where(eq(userData.userId, "merc"));
    await insertEspionageQuest(db);
    await db
      .update(quest)
      .set({ prerequisiteQuestId: "training" })
      .where(eq(quest.id, "espionage"));
    const prerequisite = { questId: "training", questType: "war" } as const;
    await db.insert(questHistory).values([
      { ...prerequisite, id: "history", userId: "merc", completed: 0 },
      { ...prerequisite, id: "other", userId: "merc2", completed: 1 },
    ]);
    const caller = callerForDatabase(warRouter, "merc", db);
    const panel = () => caller.getObjectiveWarInfo({ warId: "w", isFieldView: true });
    expect(await panel()).toMatchObject({ canDecrypt: true, missions: [] });
    await db
      .update(questHistory)
      .set({ completed: 1 })
      .where(eq(questHistory.id, "history"));
    await db.update(clan).set({ coLeader3: null }).where(eq(clan.id, "f"));
    const measured = await recordQueries(panel);
    expect(measured.result?.canDecrypt).toBe(false);
    expect(measured.result?.missions).toEqual([
      {
        questId: "espionage",
        name: "Spy",
        briefing: "Watch the gates.",
        objective: { id: "spy", task: "espionage", durationSeconds: 1, value: 10 },
      },
    ]);
    expect(measured.roundTrips).toBe(1);
    expect(
      measured.statements.filter((query) =>
        /`(UserData|Quest|QuestHistory)`/.test(query),
      ),
    ).toHaveLength(2);
    expect(
      measured.statements.filter((query) => query.includes("`QuestHistory`")),
    ).toEqual([expect.stringContaining("`Quest`")]);
  });

  it("masks hired players in Cypher groups while keeping their own name and seat visible", async () => {
    const db = await getTestDatabase();
    await hireMerc(db, 1);
    await db
      .update(userData)
      .set({ username: "PrivateNinja" })
      .where(eq(userData.userId, "merc"));
    const teamId = await queueCypherMercenary(db);
    const panel = (id: string) =>
      callerForDatabase(warRouter, id, db).getObjectiveWarInfo({ warId: "w" });
    const leaderView = await panel("kage");
    expect(leaderView?.cypherHunts[0]?.activeTeamCount).toBe(1);
    expect(leaderView?.cypherTeams[0]?.queue).toEqual([
      { user: { username: "Mercenary" } },
    ]);
    const field = await callerForDatabase(warRouter, "kage", db).getObjectiveWarInfo({
      warId: "w",
      isFieldView: true,
    });
    expect(field?.cypherTeams).toEqual(leaderView?.cypherTeams);
    const self = await panel("merc");
    expect(self?.cypherTeams[0]?.queue).toEqual([
      { user: { username: "PrivateNinja" } },
    ]);
    expect(self?.userCypherTeamId).toBe(teamId);
    const notices = (userId: string) =>
      callerForDatabase(warRouter, userId, db).getWarCypherNotices();
    expect(await notices("merc")).toMatchObject([{ id: "hunt", sector: 101 }]);
    expect(await notices("enemy")).toMatchObject([{ id: "hunt", sector: null }]);
    expect(await notices("merc2")).toEqual([]);
  });

  it("counts claimed and fighting groups per side and hunt without exposing their seats", async () => {
    const db = await getTestDatabase();
    await hireMerc(db, 1);
    const teamId = await queueCypherMercenary(db);
    await db
      .update(mpvpBattleQueue)
      .set({ battleId: createBattleClaimId("launch"), raidClaimedAt: new Date() })
      .where(eq(mpvpBattleQueue.id, teamId));
    await db.insert(warCypherHunt).values({
      id: "other",
      warId: "w",
      attackerDecryptedAt: new Date(),
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 60000),
    });
    const group = { battleType: "CYPHER_HUNT" as const, attackerEntityId: "hunt" };
    await db.insert(mpvpBattleQueue).values([
      { ...group, id: "fighting", defenderEntityId: "a", battleId: "battle" },
      { ...group, id: "rival", defenderEntityId: "b" },
    ]);
    const merc = callerForDatabase(warRouter, "merc", db);
    const seat = await recordQueries(() => merc.getCypherQueue());
    expect(seat.statements).toHaveLength(1);
    expect(seat.result).toBe(teamId);
    const panel = await merc.getObjectiveWarInfo({ warId: "w" });
    expect(panel?.cypherHunts.find((h) => h.id === "hunt")?.activeTeamCount).toBe(2);
    expect(panel?.cypherHunts.find((h) => h.id === "other")?.activeTeamCount).toBe(0);
    expect(panel?.cypherTeams).toEqual([]);
    expect(panel?.userCypherTeamId).toBeNull();
    await db
      .update(userData)
      .set({ status: "AWAKE" })
      .where(eq(userData.userId, "merc"));
    expect(await merc.getCypherQueue()).toBeNull();
  });

  it("only lets seated players see and retry a stalled Cypher launch", async () => {
    const db = await getTestDatabase();
    const { teamId, kage } = await prepareCypherGroup(db);
    await insertUsers([{ userId: "ally", username: "Ally", villageId: "a" }]);
    const ally = callerForDatabase(warRouter, "ally", db);
    const claim = createBattleClaimId("stalled");
    await db.update(mpvpBattleQueue).set({
      battleId: claim,
      raidClaimedAt: new Date(Date.now() - RAID_CLAIMING_TIMEOUT_MS - 1000),
    });
    const panel = await kage.getObjectiveWarInfo({ warId: "w", isFieldView: true });
    expect(panel?.userCypherTeamId).toBe(teamId);
    expect(panel?.cypherTeams[0]).toMatchObject({ id: teamId });
    expect(panel?.cypherTeams[0]).not.toHaveProperty("battleId");
    expect(panel?.cypherTeams[0]).not.toHaveProperty("raidClaimedAt");
    expect((await ally.getObjectiveWarInfo({ warId: "w" }))?.cypherTeams).toEqual([]);
    expect((await ally.startCypherBattle({ teamId })).success).toBe(false);
    expect((await db.query.mpvpBattleQueue.findFirst())?.battleId).toBe(claim);

    const retry = await kage.startCypherBattle({ teamId });
    expect(retry.success, retry.message).toBe(true);
    expect((await db.query.mpvpBattleQueue.findFirst())?.battleId).toBe(retry.battleId);
  });

  it.each(["another claim", "admission"])(
    "does not reset a timed-out Cypher claim when %s wins the retry race",
    async (winner) => {
      const db = await getTestDatabase();
      await hireMerc(db, 1);
      const teamId = await queueCypherMercenary(db);
      const claim = createBattleClaimId("stalled");
      const replacement = createBattleClaimId("replacement");
      await db.update(mpvpBattleQueue).set({ battleId: claim });
      const raced = beforeStatements(db, mpvpBattleQueue, [
        () =>
          winner === "another claim"
            ? db
                .update(mpvpBattleQueue)
                .set({ battleId: replacement, raidClaimedAt: new Date() })
            : db
                .update(userData)
                .set({ status: "BATTLE", battleId: "admitted" })
                .where(eq(userData.userId, "merc")),
      ]);
      const merc = callerForDatabase(warRouter, "merc", raced);
      const retry = await merc.startCypherBattle({ teamId });
      expect(retry.success).toBe(false);
      expect((await db.query.mpvpBattleQueue.findFirst())?.battleId).toBe(
        winner === "another claim" ? replacement : claim,
      );
      expect((await merc.getObjectiveWarInfo({ warId: "w" }))?.cypherTeams).toEqual([]);
    },
  );

  it.each(["full group", "duplicate key"])(
    "keeps an occupied Cypher group when its creator cannot take a seat (%s)",
    async (reason) => {
      const db = await getTestDatabase();
      await hireMerc(db, 1);
      await seedCypherHunt(db);
      const cypherHuntMaxPlayers = reason === "full group" ? 1 : 2;
      await db.update(war).set({ rules: { ...defaultWarRules, cypherHuntMaxPlayers } });
      const kage = callerForDatabase(warRouter, "kage", db);
      const raced = beforeStatements(db, mpvpBattleUser, [
        async () => {
          const panel = await kage.getObjectiveWarInfo({ warId: "w" });
          const teamId = panel?.cypherTeams[0]?.id;
          if (!teamId) throw new Error("Missing Cypher group");
          const joined = await kage.joinCypherQueue({ huntId: "hunt", teamId });
          expect(joined.success, joined.message).toBe(true);
          if (reason === "duplicate key")
            throw new Error("Duplicate entry for MpvpBattleUser_userId_key");
        },
      ]);
      const merc = callerForDatabase(warRouter, "merc", raced);
      expect((await merc.joinCypherQueue({ huntId: "hunt" })).success).toBe(false);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }),
      ).toMatchObject({ status: "AWAKE" });
      expect(await kage.getCypherQueue()).not.toBeNull();
      const leave = await recordQueries(() => kage.leaveCypherQueue());
      expect(leave.result.success).toBe(true);
      expect(leave.roundTrips).toBe(3);
      expect(await db.query.mpvpBattleQueue.findMany()).toEqual([]);
    },
  );

  it("preserves a replacement Cypher seat when a committed wake loses its response", async () => {
    const db = await getTestDatabase();
    await seedCypherHunt(db);
    const kage = callerForDatabase(warRouter, "kage", db);
    let replacement: string | undefined;
    const raced = aroundStatements(
      db,
      userData,
      async (run) => {
        const wake = await run();
        if (replacement) return wake;
        const joined = await kage.joinCypherQueue({ huntId: "hunt" });
        expect(joined.success, joined.message).toBe(true);
        replacement = joined.teamId;
        throw new Error("Wake response lost");
      },
      { when: ({ status }) => status === "AWAKE" },
    );
    const first = callerForDatabase(warRouter, "kage", raced);
    await expect(
      first.joinCypherQueue({ huntId: "hunt", teamId: "gone" }),
    ).rejects.toThrow("Wake response lost");
    if (!replacement) throw new Error("Missing replacement Cypher group");
    expect(await kage.getCypherQueue()).toBe(replacement);
  });

  it("rejects a banned Cypher launcher without loading the combat profile", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ isBanned: true })
      .where(eq(userData.userId, "kage"));
    const kage = callerForDatabase(warRouter, "kage", db);
    const launch = await recordQueries(() =>
      kage.startCypherBattle({ teamId: "missing" }),
    );
    expect(launch.result).toMatchObject({
      success: false,
      message: "Unable to start battle",
    });
    const userReads = launch.statements.filter((query) => query.includes("`UserData`"));
    expect(userReads).toHaveLength(1);
    expect(userReads[0]).toContain("`isBanned`");
    expect(userReads[0]).not.toContain("`questData`");
  });

  it.each(["merc", "kage"])(
    "removes a dismissed mercenary when %s tries to launch a Cypher group",
    async (launcher) => {
      const db = await getTestDatabase();
      const contract = await hireMerc(db, 1);
      const teamId = await queueCypherMercenary(db);
      const kage = callerForDatabase(warRouter, "kage", db);
      if (launcher === "kage") {
        expect((await kage.joinCypherQueue({ huntId: "hunt", teamId })).success).toBe(
          true,
        );
      }
      expect((await kage.leaveMercenary({ contractId: contract.id })).success).toBe(
        true,
      );
      const launched = await callerForDatabase(
        warRouter,
        launcher,
        db,
      ).startCypherBattle({ teamId });
      expect(launched.success).toBe(false);
      if (launcher === "merc") {
        expect(launched.userRecovery).toMatchObject({
          userId: "merc",
          activity: { status: "AWAKE", battleId: null },
        });
      } else {
        expect(launched.userRecovery).toBeUndefined();
      }
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }),
      ).toMatchObject({ status: "AWAKE", battleId: null });
      expect(
        await db.query.mpvpBattleUser.findMany({ columns: { userId: true } }),
      ).toEqual(launcher === "kage" ? [{ userId: "kage" }] : []);
      expect(
        await db.query.mpvpBattleQueue.findMany({
          columns: { id: true, battleId: true },
        }),
      ).toEqual(launcher === "kage" ? [{ id: teamId, battleId: null }] : []);
    },
  );

  it.each(["resolved", "expired"])(
    "wakes the claimed Cypher group when the hunt is %s during admission",
    async (reason) => {
      const db = await getTestDatabase();
      const { teamId } = await prepareCypherGroup(db);
      const raced = beforeCypherClaim(db, () =>
        db
          .update(warCypherHunt)
          .set(
            reason === "resolved"
              ? { resolvedAt: new Date() }
              : { endsAt: new Date(Date.now() - 1000) },
          ),
      );
      const result = await callerForDatabase(
        warRouter,
        "kage",
        raced,
      ).startCypherBattle({ teamId });
      expect(result).toMatchObject({
        success: false,
        message: "This Cypher Hunt has ended",
        userRecovery: { userId: "kage", activity: { status: "AWAKE", battleId: null } },
      });
      expect(await db.query.battle.findMany()).toEqual([]);
      expect(await db.query.mpvpBattleQueue.findMany()).toEqual([]);
      expect(await db.query.mpvpBattleUser.findMany()).toEqual([]);
      for (const id of ["kage", "merc"]) {
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, id) }),
        ).toMatchObject({ status: "AWAKE", battleId: null });
      }
    },
  );

  it.each(["history", "opening replay"])(
    "keeps the Cypher group queued without counting a fight if the %s insert fails",
    async (write) => {
      const db = await getTestDatabase();
      const { teamId, kage } = await prepareCypherGroup(db);
      const table = write === "history" ? battleHistory : battleAction;
      const failing = inTransactions(db, (tx) =>
        failStatements(tx, table, 1, { operations: ["insert"] }),
      );
      const player = (id: string) =>
        db.query.userData.findFirst({
          where: eq(userData.userId, id),
          columns: { status: true, battleId: true, pveFights: true },
        });
      await expect(
        callerForDatabase(warRouter, "kage", failing).startCypherBattle({ teamId }),
      ).rejects.toThrow("Statement failed on purpose");

      expect(await db.query.battle.findMany()).toEqual([]);
      expect(await db.query.battleHistory.findMany()).toEqual([]);
      expect(await db.query.battleAction.findMany()).toEqual([]);
      for (const id of ["kage", "merc"]) {
        expect(await player(id)).toEqual({
          status: "QUEUED",
          battleId: null,
          pveFights: 0,
        });
        expect(await callerForDatabase(warRouter, id, db).getCypherQueue()).toBe(
          teamId,
        );
      }

      const retry = await kage.startCypherBattle({ teamId });
      if (!retry.success || !retry.battleId) throw new Error(retry.message);
      for (const id of ["kage", "merc"]) {
        expect(await player(id)).toEqual({
          status: "BATTLE",
          battleId: retry.battleId,
          pveFights: 1,
        });
      }
    },
  );

  it("admits every member of an eligible Cypher group to the same battle", async () => {
    const db = await getTestDatabase();
    const { teamId, kage, trigger } = await prepareCypherGroup(db);
    trigger.mockClear();
    const started = await kage.startCypherBattle({ teamId, originSocketId: "1.2" });
    expect(started.success, started.message).toBe(true);
    const raid = (await storedBattle(db, started.battleId))!;
    expect(started.battle).toEqual(maskBattle(raid, "kage"));
    expect(started.userPatch).toMatchObject({ status: "BATTLE", battleId: raid.id });
    expect(started.userDelta).toEqual({ pveFights: 1 });
    const { usersState } = raid;
    expect(usersState.find((user) => user.userId === "merc")).toMatchObject({
      isMasked: true,
      username: "Mercenary",
      avatar: IMG_AVATAR_DEFAULT,
      avatarLight: IMG_AVATAR_DEFAULT,
    });
    expect(usersState.find((user) => user.userId === "kage")!.isMasked).toBeFalsy();
    for (const id of ["kage", "merc"]) {
      const events = trigger.mock.calls.filter(([channel]) => channel === id);
      expect(events).toMatchObject([
        [id, "event", { type: "battle", battleId: started.battleId }],
      ]);
      if (id === "kage")
        expect(events[0]?.[2]).toMatchObject({ originSocketId: "1.2" });
      else expect(events[0]?.[2]).not.toHaveProperty("originSocketId");
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, id) }),
      ).toMatchObject({ status: "BATTLE", battleId: started.battleId, pveFights: 1 });
      expect(await callerForDatabase(warRouter, id, db).getCypherQueue()).toBeNull();
    }
  });

  it("returns the Cypher battle even when immunity changes prevent a profile update", async () => {
    const db = await getTestDatabase();
    const { teamId, kage } = await prepareCypherGroup(db);
    await db
      .update(userData)
      .set({ bracketImmunityLiftedUntil: new Date(Date.now() + 60_000) })
      .where(eq(userData.userId, "kage"));
    const started = await kage.startCypherBattle({ teamId });
    expect(started.success, started.message).toBe(true);
    expect(started.battle?.id).toBe(started.battleId);
    expect(started.userPatch).toBeUndefined();
    expect(started.userDelta).toBeUndefined();
  });

  it.each(["published", "failed", "replaced"])(
    "keeps Cypher admission and cleanup bound to the launching claim (%s)",
    async (publication) => {
      const db = await getTestDatabase();
      const { teamId, kage } = await prepareCypherGroup(db);
      const replacement = createBattleClaimId("replacement");
      const raced = beforeStatements(
        db,
        mpvpBattleQueue,
        [
          async () => {
            if (publication === "failed") throw new Error("Publication failed");
            if (publication === "replaced")
              await db.update(mpvpBattleQueue).set({ battleId: replacement });
          },
        ],
        {
          when: ({ battleId }) =>
            typeof battleId === "string" && !isBattleClaimId(battleId),
        },
      );
      const report = vi.spyOn(sentry, "logError").mockImplementation(() => {});
      const started = await callerForDatabase(warRouter, "kage", raced)
        .startCypherBattle({ teamId })
        .finally(() => report.mockRestore());
      expect(started.success, started.message).toBe(true);
      const raid = await storedBattle(db, started.battleId);
      const claim = raid?.extraState.cypherBoss?.queueClaim;
      if (!raid || !claim) throw new Error("Missing Cypher battle claim");
      expect(claim.teamId).toBe(teamId);
      expect(isBattleClaimId(claim.claimId)).toBe(true);
      expect(JSON.stringify(started)).not.toContain(claim.claimId);
      const queue = await db.query.mpvpBattleQueue.findFirst();
      if (!queue) throw new Error("Missing Cypher group");
      const seat = await recordQueries(() => kage.getCypherQueue());
      expect(seat.statements).toHaveLength(1);
      expect(seat.result).toBeNull();
      if (publication === "failed") {
        expect(queue.battleId).toBe(claim.claimId);
        await db.update(mpvpBattleQueue).set({
          raidClaimedAt: new Date(Date.now() - RAID_CLAIMING_TIMEOUT_MS - 1000),
        });
        expect((await kage.startCypherBattle({ teamId })).success).toBe(false);
        await insertUsers([
          { userId: "ally", username: "Ally", villageId: "a", sector: 101 },
        ]);
        const ally = callerForDatabase(warRouter, "ally", db);
        expect((await ally.getObjectiveWarInfo({ warId: "w" }))?.cypherTeams).toEqual(
          [],
        );
        expect(await ally.joinCypherQueue({ huntId: "hunt", teamId })).toMatchObject({
          success: false,
          message: "This group is full or no longer available",
        });
      } else {
        expect(queue.battleId).toBe(publication === "replaced" ? replacement : raid.id);
      }

      for (const player of raid.usersState) if (!player.isAi) player.curHealth = 0;
      const loss = { didWin: 0, friendsLeft: 0, targetsLeft: 1 } as CombatResult;
      const finish = await updateBattle(db, loss, "kage", raid, raid.version);
      expect(finish?.battleOver).toBe(true);
      await finish?.finishBattle();
      expect(await updateBattle(db, loss, "kage", raid, raid.version)).toBeNull();
      const replaced = publication === "replaced";
      expect(await db.query.mpvpBattleQueue.findMany()).toEqual(
        replaced ? [queue] : [],
      );
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(replaced ? 2 : 0);
    },
  );

  it.each(["a contract ends", "a player leaves the queue", "a player switches groups"])(
    "keeps the remaining Cypher group playable if %s during admission",
    async (change) => {
      const db = await getTestDatabase();
      const { contract, teamId, kage } = await prepareCypherGroup(db);
      const merc = callerForDatabase(warRouter, "merc", db);
      const switchesGroups = change === "a player switches groups";
      const raced = beforeCypherClaim(db, async () => {
        const result =
          change === "a contract ends"
            ? await kage.leaveMercenary({ contractId: contract.id })
            : await merc.leaveCypherQueue();
        expect(result.success, result.message).toBe(true);
        if (switchesGroups) {
          const joined = await merc.joinCypherQueue({ huntId: "hunt" });
          expect(joined.success, joined.message).toBe(true);
          expect(joined.teamId).not.toBe(teamId);
        }
      });
      const rejected = await callerForDatabase(
        warRouter,
        "kage",
        raced,
      ).startCypherBattle({ teamId });
      expect(rejected.success).toBe(false);
      expect(await db.query.battle.findMany()).toEqual([]);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }),
      ).toMatchObject({
        status: switchesGroups ? "QUEUED" : "AWAKE",
        battleId: null,
        pveFights: 0,
      });
      expect(
        await db.query.userData.findFirst({
          where: eq(userData.userId, "kage"),
          columns: { status: true, battleId: true, pveFights: true },
        }),
      ).toEqual({ status: "QUEUED", battleId: null, pveFights: 0 });
      const retry = await kage.startCypherBattle({ teamId });
      expect(retry.success, retry.message).toBe(true);
    },
  );

  it("closes contracts, missions and Cypher groups when staff end the war", async () => {
    const db = await getTestDatabase();
    await insertUsers([{ userId: "staff", username: "Staff", role: "OWNER" }]);
    await db.insert(warMercenary).values({
      id: "contract",
      warId: "w",
      sideVillageId: "a",
      userId: "merc",
      invitedById: "kage",
      tokens: 0,
      slot: 0,
      acceptedAt: new Date(),
    });
    await db
      .update(userData)
      .set({
        warMission: {
          id: "mission",
          warId: "w",
          questId: "q",
          objectiveId: "o",
          villageId: "c",
          sideVillageId: "a",
          sector: 1,
          task: "espionage",
          value: 1,
          endsAt: new Date().toISOString(),
        },
      })
      .where(eq(userData.userId, "merc"));
    const teamId = await queueCypherMercenary(db);
    const merc = callerForDatabase(warRouter, "merc", db);
    expect(await merc.getCypherQueue()).toBe(teamId);
    expect(
      (await callerForDatabase(warRouter, "staff", db).adminEndWar({ warId: "w" }))
        .success,
    ).toBe(true);
    expect(await merc.getCypherQueue()).toBeNull();
    expect(await db.query.mpvpBattleQueue.findMany()).toEqual([]);
    expect(await db.query.mpvpBattleUser.findMany()).toEqual([]);
    expect((await db.query.warCypherHunt.findFirst())?.resolvedAt).toBeInstanceOf(Date);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
        ?.status,
    ).toBe("AWAKE");
    const contract = await db.query.warMercenary.findFirst();
    expect(contract?.endedAt).not.toBeNull();
    expect(contract?.activeUserId).toBeNull();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
        ?.warMission,
    ).toBeNull();
  });
  it.each(["kage", "merc"])(
    "preserves an ally mission when %s closes an unaccepted invitation",
    async (actor) => {
      const db = await getTestDatabase();
      await db.insert(warAlly).values({
        id: "ally",
        warId: "w",
        villageId: "c",
        supportVillageId: "a",
        tokensPaid: 1,
        acceptedAt: new Date(),
      });
      await db
        .update(userData)
        .set({ rank: "JONIN", sector: 2 })
        .where(eq(userData.userId, "merc"));
      await insertEspionageQuest(db);
      const merc = callerForDatabase(warRouter, "merc", db);
      expect(
        (
          await merc.startWarMission({
            warId: "w",
            questId: "espionage",
            objectiveId: "spy",
          })
        ).success,
      ).toBe(true);
      const mission = (await db.query.userData.findFirst({
        where: eq(userData.userId, "merc"),
      }))!.warMission;
      expect(
        (
          await callerForDatabase(warRouter, "kage", db).inviteMercenary({
            warId: "w",
            userId: "merc",
            tokens: 1,
          })
        ).success,
      ).toBe(true);
      const offer = (await db.query.warMercenary.findFirst())!;
      expect(offer.acceptedAt).toBeNull();
      expect(
        (
          await callerForDatabase(warRouter, actor, db).leaveMercenary({
            contractId: offer.id,
          })
        ).success,
      ).toBe(true);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
          ?.warMission,
      ).toEqual(mission);
      expect((await db.query.warMercenary.findFirst())?.endedAt).not.toBeNull();
    },
  );
  it("reserves at most three slots even when invitations race", async () => {
    const db = await getTestDatabase();
    const kage = callerForDatabase(warRouter, "kage", db);
    await Promise.all(
      ["merc", "merc2", "merc3", "merc4"].map((userId) =>
        kage.inviteMercenary({ warId: "w", userId, tokens: 1 }),
      ),
    );
    for (const userId of ["merc", "merc2", "merc3", "merc4"])
      await kage.inviteMercenary({ warId: "w", userId, tokens: 1 });
    expect(await db.query.warMercenary.findMany()).toHaveLength(3);
  });
  it("carries the existing identity mask into contributions and sector profiles, except for self", async () => {
    const db = await getTestDatabase();
    await db.insert(warMercenary).values([
      {
        id: "contract",
        warId: "w",
        sideVillageId: "a",
        userId: "merc",
        invitedById: "kage",
        tokens: 1,
        slot: 0,
        acceptedAt: new Date(),
      },
      {
        id: "contract2",
        warId: "w",
        sideVillageId: "a",
        userId: "merc2",
        invitedById: "kage",
        tokens: 1,
        slot: 1,
        acceptedAt: new Date(),
      },
    ]);
    await db.insert(warContribution).values([
      { warId: "w", userId: "merc", damage: 100 },
      { warId: "w", userId: "merc2", damage: 75 },
      { warId: "w", userId: "kage", damage: 50 },
    ]);
    await db.insert(warKill).values(
      ["merc", "merc", "merc2"].map((killerId, index) => ({
        id: `kill-${index}`,
        warId: "w",
        killerId,
        victimId: "enemy",
        killerVillageId: "a",
        victimVillageId: "b",
      })),
    );
    await db
      .update(userData)
      .set({ status: "AWAKE", sector: 1, updatedAt: new Date() });
    for (const viewer of ["kage", "enemy", "merc"]) {
      const info = (await callerForDatabase(warRouter, viewer, db).getObjectiveWarInfo({
        warId: "w",
      }))!;
      for (const rows of [info.contributions, info.combatContributions]) {
        expect(rows).toHaveLength(3);
        expect(rows.filter((row) => row.userId === null)).toHaveLength(
          viewer === "merc" ? 1 : 2,
        );
        const mercenary = rows.find((row) =>
          "damage" in row ? row.damage === 100 : row.kills === 2,
        )!;
        expect(mercenary.userId).toBe(viewer === "merc" ? "merc" : null);
        expect(mercenary.isMasked).toBe(viewer !== "merc");
        expect(mercenary.username === "Mercenary").toBe(viewer !== "merc");
        expect(
          rows.find((row) => row.userId === ("damage" in mercenary ? "kage" : "enemy")),
        ).toMatchObject({
          isMasked: false,
          userId: "damage" in mercenary ? "kage" : "enemy",
        });
      }
      const sectorData = await callerForDatabase(
        travelRouter,
        viewer,
        db,
      ).getSectorData({ sector: 1 });
      const mercenary = sectorData.users.find((row) => row.userId === "merc")!;
      expect(mercenary.isMasked).toBe(viewer !== "merc");
      expect(mercenary.username === "Mercenary").toBe(viewer !== "merc");
      // The shrine page's slim read applies the same war masking as the sector map.
      const shrine = await callerForDatabase(shrineRouter, viewer, db).getSectorShrine({
        sector: 1,
      });
      expect(sectorData.warData).toEqual(
        shrine.warData?.map(({ warObjectives, ...row }) => {
          expect(warObjectives).toEqual([]);
          return row;
        }) ?? null,
      );
      expect(shrine.sectorData).toEqual(sectorData.sectorData);
      expect(shrine.isHome).toBe(!!sectorData.villageRevision);
    }
    const kage = callerForDatabase(warRouter, "kage", db);
    expect(
      (await kage.getMercenaries({ warId: "w" })).roster[0]!.user?.username,
    ).not.toBe("Mercenary");
    await kage.leaveMercenary({ contractId: "contract" });
    expect(
      (await kage.getObjectiveWarInfo({ warId: "w" }))!.contributions.find(
        (row) => row.damage === 100,
      ),
    ).toMatchObject({ isMasked: true, username: "Mercenary", userId: null });
  });
  it("masks accepted mercenary kill history while preserving self, ordinary players and credited sides", async () => {
    const db = await getTestDatabase();
    for (const userId of ["merc", "merc2", "merc3", "kage", "enemy"]) {
      await db
        .update(userData)
        .set({
          username: `Real_${userId}`,
          avatar: `https://example.com/${userId}.png`,
        })
        .where(eq(userData.userId, userId));
    }
    await db.insert(warMercenary).values([
      {
        id: "killer-contract",
        warId: "w",
        sideVillageId: "a",
        userId: "merc",
        invitedById: "kage",
        tokens: 1,
        slot: 0,
        acceptedAt: new Date(),
      },
      {
        id: "victim-contract",
        warId: "w",
        sideVillageId: "b",
        userId: "merc2",
        invitedById: "enemy",
        tokens: 1,
        slot: 0,
        acceptedAt: new Date(),
      },
      {
        id: "pending-contract",
        warId: "w",
        sideVillageId: "a",
        userId: "merc3",
        invitedById: "kage",
        tokens: 1,
        slot: 1,
      },
    ]);
    await db.insert(warKill).values([
      {
        id: "merc-kill",
        warId: "w",
        killerId: "merc",
        victimId: "merc2",
        killerVillageId: "a",
        victimVillageId: "b",
        townhallHpChange: 15,
        shrineHpChange: 8,
        killedAt: new Date(3000),
      },
      {
        id: "native-kill",
        warId: "w",
        killerId: "kage",
        victimId: "enemy",
        killerVillageId: "a",
        victimVillageId: "b",
        townhallHpChange: -5,
        shrineHpChange: -5,
        killedAt: new Date(2000),
      },
      {
        id: "pending-kill",
        warId: "w",
        killerId: "merc3",
        victimId: "enemy",
        killerVillageId: "c",
        victimVillageId: "b",
        killedAt: new Date(1000),
      },
    ]);
    for (const dismissed of [false, true]) {
      if (dismissed) await db.update(warMercenary).set({ endedAt: new Date() });
      for (const viewer of ["kage", "merc4", "merc", "merc2"]) {
        const caller = callerForDatabase(warRouter, viewer, db);
        const kills = await caller.getWarKills({ warId: "w" });
        expect(kills.map((kill) => kill.id)).toEqual([
          "merc-kill",
          "native-kill",
          "pending-kill",
        ]);
        const kill = kills[0]!;
        expect(kill.killer).toEqual({
          userId: viewer === "merc" ? "merc" : null,
          username: viewer === "merc" ? "Real_merc" : "Mercenary",
          avatar:
            viewer === "merc" ? "https://example.com/merc.png" : IMG_AVATAR_DEFAULT,
        });
        expect(kill.victim).toEqual({
          userId: viewer === "merc2" ? "merc2" : null,
          username: viewer === "merc2" ? "Real_merc2" : "Mercenary",
          avatar:
            viewer === "merc2" ? "https://example.com/merc2.png" : IMG_AVATAR_DEFAULT,
        });
        expect(kill.killerId).toBe(viewer === "merc" ? "merc" : null);
        expect(kill.victimId).toBe(viewer === "merc2" ? "merc2" : null);
        expect(kill.killerVillage).toEqual({ id: "a", name: "A" });
        expect(kill.victimVillage).toEqual({ id: "b", name: "B" });
        expect(kills[1]!).toMatchObject({
          killerId: "kage",
          victimId: "enemy",
          killer: { userId: "kage" },
          victim: { userId: "enemy" },
        });
        expect(kills[1]!.killer.username).toBe("Real_kage");
        expect(kills[1]!.killer.avatar).toBe("https://example.com/kage.png");
        expect(kills[2]!).toMatchObject({
          killerId: "merc3",
          killer: { userId: "merc3", username: "Real_merc3" },
        });
        for (const aggregateBy of [
          "totalKills",
          "townhallHpChange",
          "shrineHpChange",
        ] as const) {
          const stats = await caller.getWarKillStats({ warId: "w", aggregateBy });
          const row = stats.find(
            (entry) => entry.killerId === (viewer === "merc" ? "merc" : null),
          )!;
          expect(row).toMatchObject({
            killerId: viewer === "merc" ? "merc" : null,
            killerUsername: viewer === "merc" ? "Real_merc" : "Mercenary",
            killerAvatar:
              viewer === "merc" ? "https://example.com/merc.png" : IMG_AVATAR_DEFAULT,
            villageId: viewer === "merc" ? "c" : null,
            villageName: viewer === "merc" ? "C" : null,
          });
          expect(Number(row.count)).toBe(
            aggregateBy === "totalKills"
              ? 1
              : aggregateBy === "townhallHpChange"
                ? 15
                : 8,
          );
          expect(stats.find((entry) => entry.killerId === "kage")).toMatchObject({
            killerUsername: "Real_kage",
            killerAvatar: "https://example.com/kage.png",
            villageId: "a",
            villageName: "A",
          });
          expect(stats.find((entry) => entry.killerId === "merc3")).toMatchObject({
            killerUsername: "Real_merc3",
            villageId: "c",
            villageName: "C",
          });
        }
      }
    }
  });
  it("rechecks funds, leadership, war lifetime and enemy eligibility before payment", async () => {
    const db = await getTestDatabase();
    const kage = callerForDatabase(warRouter, "kage", db);
    expect(
      (await kage.inviteMercenary({ warId: "w", userId: "enemy", tokens: 1 })).success,
    ).toBe(false);
    expect(
      (await kage.inviteMercenary({ warId: "w", userId: "merc", tokens: 4 })).success,
    ).toBe(true);
    const offer = (await db.query.warMercenary.findFirst())!;
    const merc = callerForDatabase(warRouter, "merc", db);
    await db.update(village).set({ tokens: 0 }).where(eq(village.id, "a"));
    expect((await merc.acceptMercenary({ contractId: offer.id })).success).toBe(false);
    await db
      .update(village)
      .set({ tokens: 20, kageId: "replacement" })
      .where(eq(village.id, "a"));
    expect((await merc.acceptMercenary({ contractId: offer.id })).success).toBe(false);
    await db.update(village).set({ kageId: "kage" }).where(eq(village.id, "a"));
    await db
      .update(userData)
      .set({ villageId: "b" })
      .where(eq(userData.userId, "merc"));
    expect((await merc.acceptMercenary({ contractId: offer.id })).success).toBe(false);
    await db
      .update(userData)
      .set({ villageId: "c" })
      .where(eq(userData.userId, "merc"));
    await db
      .update(war)
      .set({ endedAt: new Date(), status: "DRAW" })
      .where(eq(war.id, "w"));
    expect((await merc.acceptMercenary({ contractId: offer.id })).success).toBe(false);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
        ?.money,
    ).toBe(10);
  });
  it("omits closed wars from travel admission reads even while a Cypher hunt is open", async () => {
    const db = await getTestDatabase();
    await seedCypherHunt(db);
    expect(await listWarForFetchWarCampEntry(db, 101)).toHaveLength(1);
    await db.update(war).set({ status: "DRAW" }).where(eq(war.id, "w"));
    expect(await listWarForFetchWarCampEntry(db, 101)).toHaveLength(0);
    await db
      .update(war)
      .set({ status: "ACTIVE", endedAt: new Date() })
      .where(eq(war.id, "w"));
    expect(await listWarForFetchWarCampEntry(db, 101)).toHaveLength(0);
  });
  it("permits camp entry only for participants and keeps existing occupants free to leave", async () => {
    const db = await getTestDatabase();
    await db.insert(warCamp).values({
      id: "camp",
      warId: "w",
      sector: 12,
      guardianId: "guardian",
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600000),
    });
    const outsider = { userId: "merc", villageId: "c", sector: 11 };
    expect(await canEnterWarCampSector(db, outsider, 12)).toBe(false);
    expect(
      await canEnterWarCampSector(
        db,
        { userId: "kage", villageId: "a", sector: 11 },
        12,
      ),
    ).toBe(true);
    expect(await canEnterWarCampSector(db, { ...outsider, sector: 12 }, 11)).toBe(true);
    await hireMerc(db, 1);
    expect(await canEnterWarCampSector(db, outsider, 12)).toBe(true);
  });
});

describeWithDatabase("mercenary exclusivity", () => {
  beforeEach(seed);
  it("accepts only one war contract even when different offers are accepted together", async () => {
    const db = await getTestDatabase();
    const activeWar = (await db.query.war.findFirst())!;
    await db.insert(war).values({ ...activeWar, id: "w2" });
    await db.insert(warMercenary).values(
      ["w", "w2"].map((warId) => ({
        id: warId,
        warId,
        sideVillageId: "a",
        userId: "merc",
        invitedById: "kage",
        tokens: 2,
        slot: 0,
      })),
    );
    const caller = callerForDatabase(warRouter, "merc", db);
    const results = await Promise.all(
      ["w", "w2"].map((contractId) => caller.acceptMercenary({ contractId })),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
        ?.money,
    ).toBe(2010);
  });
});

describeWithDatabase("mercenary strategic participation", () => {
  beforeEach(seed);
  it.each([false, true])(
    "requires village-less shrine parties to belong to the hired war (objective: %s)",
    async (isObjective) => {
      const db = await getTestDatabase();
      await resetTables(mpvpBattleUser, mpvpBattleQueue, sector);
      vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
      await db
        .update(userData)
        .set({ villageId: null, status: "AWAKE", sector: isObjective ? 102 : 101 })
        .where(eq(userData.userId, "merc"));
      await db.insert(warMercenary).values({
        id: "contract",
        warId: "w",
        sideVillageId: "a",
        userId: "merc",
        invitedById: "kage",
        tokens: 1,
        slot: 0,
        acceptedAt: new Date(),
      });
      await db
        .update(war)
        .set({
          objectiveState: {
            attackerEspionage: WAR_ESPIONAGE_TARGET,
            defenderEspionage: 0,
            objectives: [
              {
                sector: 102,
                villageId: "b",
                hp: 100,
                maxHp: 100,
                destroyed: false,
                isReserve: false,
              },
            ],
          },
        })
        .where(eq(war.id, "w"));
      await db.insert(sector).values({
        sector: isObjective ? 102 : 101,
        villageId: isObjective ? "b" : VILLAGE_SYNDICATE_ID,
        shrineLevel: 1,
      });
      const result = await callerForDatabase(shrineRouter, "merc", db).challengeShrine({
        sectorNumber: isObjective ? 102 : 101,
      });
      expect(result.success).toBe(isObjective);
      expect(
        (await db.query.userData.findFirst({ where: eq(userData.userId, "merc") }))
          ?.status,
      ).toBe(isObjective ? "QUEUED" : "AWAKE");
      expect((await db.query.mpvpBattleQueue.findFirst())?.attackerEntityId).toBe(
        isObjective ? "a" : undefined,
      );
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(
        isObjective ? 1 : 0,
      );
    },
  );
  it.each([false, true])(
    "restricts village-less mercenary joins to their objective war and preserves village joins (objective: %s)",
    async (isObjective) => {
      const db = await getTestDatabase();
      await resetTables(mpvpBattleUser, mpvpBattleQueue, sector, villageAlliance);
      vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
      await db.update(userData).set({ status: "AWAKE", sector: 101 });
      await db
        .update(userData)
        .set({ villageId: null })
        .where(eq(userData.userId, "merc"));
      await db
        .update(userData)
        .set({ villageId: null })
        .where(eq(userData.userId, "merc2"));
      await db
        .update(userData)
        .set({ villageId: "a" })
        .where(eq(userData.userId, "merc3"));
      await db.insert(warMercenary).values([
        {
          id: "attacker-contract",
          warId: "w",
          sideVillageId: "a",
          userId: "merc",
          invitedById: "kage",
          tokens: 1,
          slot: 0,
          acceptedAt: new Date(),
        },
        {
          id: "defender-contract",
          warId: "w",
          sideVillageId: "b",
          userId: "merc2",
          invitedById: "enemy",
          tokens: 1,
          slot: 0,
          acceptedAt: new Date(),
        },
      ]);
      await db
        .update(war)
        .set({
          objectiveState: {
            attackerEspionage: WAR_ESPIONAGE_TARGET,
            defenderEspionage: WAR_ESPIONAGE_TARGET,
            objectives: [
              {
                sector: isObjective ? 101 : 102,
                villageId: "b",
                hp: 100,
                maxHp: 100,
                destroyed: false,
                isReserve: false,
              },
            ],
          },
        })
        .where(eq(war.id, "w"));
      await db
        .insert(villageAlliance)
        .values({ id: "enemy", villageIdA: "a", villageIdB: "b", status: "ENEMY" });
      await db.insert(sector).values({ sector: 101, villageId: "b", shrineLevel: 1 });
      const hero = callerForDatabase(shrineRouter, "kage", db);
      expect((await hero.challengeShrine({ sectorNumber: 101 })).success).toBe(true);
      const lobby = (await db.query.mpvpBattleQueue.findFirst())!;
      for (const [userId, side] of [
        ["merc", "ATTACKER"],
        ["merc2", "DEFENDER"],
      ] as const) {
        const caller = callerForDatabase(shrineRouter, userId, db);
        expect(
          (await caller.getShrineBattles({ sectorNumber: 101 }))[0]!.viewerSide,
        ).toBe(isObjective ? side : null);
        const joined = await caller.joinShrineBattle({
          shrineBattleId: lobby.id,
          side,
        });
        expect(joined.success, joined.message).toBe(isObjective);
        expect(
          (await db.query.userData.findFirst({ where: eq(userData.userId, userId) }))!
            .status,
        ).toBe(isObjective ? "QUEUED" : "AWAKE");
        expect(
          !!(await db.query.mpvpBattleUser.findFirst({
            where: eq(mpvpBattleUser.userId, userId),
          })),
        ).toBe(isObjective);
      }
      for (const [userId, side] of [
        ["merc3", "ATTACKER"],
        ["enemy", "DEFENDER"],
      ] as const) {
        const caller = callerForDatabase(shrineRouter, userId, db);
        expect(
          (await caller.getShrineBattles({ sectorNumber: 101 }))[0]!.viewerSide,
        ).toBe(side);
        expect(
          (await caller.joinShrineBattle({ shrineBattleId: lobby.id, side })).success,
        ).toBe(true);
      }
    },
  );
  it("completes a village-less mercenary mission and retains battle credit after dismissal", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ villageId: null, rank: "JONIN", sector: 2 })
      .where(eq(userData.userId, "merc"));
    const kage = callerForDatabase(warRouter, "kage", db);
    const offer = await hireMerc(db, 2);
    const merc = callerForDatabase(warRouter, "merc", db);
    await insertEspionageQuest(db);
    const started = await merc.startWarMission({
      warId: "w",
      questId: "espionage",
      objectiveId: "spy",
    });
    expect(started.success, started.message).toBe(true);
    const attempt = (await db.query.userData.findFirst({
      where: eq(userData.userId, "merc"),
    }))!.warMission!;
    expect(await merc.getObjectiveWarInfo({ warId: "w" })).toMatchObject({
      attempt,
      canDecrypt: false,
    });
    await db
      .update(userData)
      .set({
        warMission: { ...attempt, endsAt: new Date(Date.now() - 1000).toISOString() },
      })
      .where(eq(userData.userId, "merc"));
    const completed = await merc.completeWarMission({ attemptId: attempt.id });
    expect(completed.success, completed.message).toBe(true);
    expect((await db.query.war.findFirst())?.objectiveState?.attackerEspionage).toBe(
      10,
    );
    const w = (await db.query.war.findFirst())!;
    const winner = {
      userId: "merc",
      villageId: null,
      direction: "left",
      sector: 2,
      curHealth: 100,
    };
    const snapshot = {
      id: "fight",
      battleType: "COMBAT",
      usersState: [
        winner,
        { userId: "enemy", villageId: "b", direction: "right", curHealth: 0 },
      ],
      extraState: {
        villages: {},
        clans: {},
        wars: {
          w: {
            ...w,
            warAllies: [],
            warMercenaries: [{ userId: "merc", sideVillageId: "a" }],
          },
        },
      },
    } as unknown as CompleteBattle;
    expect((await kage.leaveMercenary({ contractId: offer.id })).success).toBe(true);
    await settleObjectiveWarCombat(
      db,
      snapshot,
      { didWin: 1 } as CombatResult,
      snapshot.usersState[0]!,
    );
    expect((await db.query.warContribution.findFirst())?.damage).toBe(
      defaultWarRules.anbuDamage,
    );
    expect((await db.query.warKill.findFirst())?.killerVillageId).toBe("a");
  });
  it("blocks a newly declared home-village war while the hired contract is live", async () => {
    const db = await getTestDatabase();
    await hireMerc(db, 2);
    const merc = callerForDatabase(warRouter, "merc", db);
    const w = (await db.query.war.findFirst())!;
    await db
      .insert(war)
      .values({ ...w, id: "home-war", attackerVillageId: "c", defenderVillageId: "b" });
    expect(await merc.getObjectiveWarInfo({ warId: "home-war" })).toBeNull();
    const activeWars = await fetchActiveWars(db, "c", "merc");
    expect(activeWars.map((w) => w.id)).toEqual(["w"]);
    const { user } = await fetchUpdatedUser({ client: db, userId: "merc" });
    expect((user as UserWithRelations)?.activeWars).toEqual([]);
    expect(
      isWarMissionAvailable({
        questType: "war",
        villageId: "c",
        dailyWarMissions: 0,
        activeWars,
      }),
    ).toBe(false);
    await updateRewards({
      client: db,
      user: user!,
      rewards: PostProcessedRewardSchema.parse({ reward_war_damage: 10 }),
      reason: "QUEST",
    });
    const homeWar = (await db.query.war.findFirst({ where: eq(war.id, "home-war") }))!;
    const hiredWar = (await db.query.war.findFirst({ where: eq(war.id, "w") }))!;
    expect(homeWar.defenderWarHealth).toBe(w.defenderWarHealth);
    expect(hiredWar.defenderWarHealth).toBe(w.defenderWarHealth - 10);
    await db.insert(warCamp).values({
      id: "home-camp",
      warId: "home-war",
      sector: 22,
      guardianId: "guardian",
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600000),
    });
    expect(
      await canEnterWarCampSector(
        db,
        { userId: "merc", villageId: "c", sector: 11 },
        22,
      ),
    ).toBe(false);
  });
  it.each(["none", "merc", "enemy"])(
    "preserves dismissed mercenary allegiance and ANBU credit with loadout switch by %s",
    async (switchingUserId) => {
      const db = await getTestDatabase();
      await resetTables(battle, aiProfile, jutsuLoadout);
      vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
      await db.update(userData).set({
        rank: "JONIN",
        level: 20,
        experience: 1000,
        sector: 10,
        curHealth: 100,
        maxHealth: 100,
        curChakra: 100,
        maxChakra: 100,
        curStamina: 100,
        maxStamina: 100,
      });
      await db.update(war).set({ attackerWarHealth: 9000 }).where(eq(war.id, "w"));
      await insertDefaultAiProfile();
      const kage = callerForDatabase(warRouter, "kage", db);
      const offer = await hireMerc(db, 1);
      const essentials = await fetchBattleEssentials(db);
      const users = await db.query.userData.findMany();
      const combatants = users
        .filter((user) => ["merc", "enemy"].includes(user.userId))
        .map((user) => ({
          ...user,
          items: [],
          jutsus: [],
          userSkills: [],
          bloodline: null,
          village:
            essentials.villages.find((village) => village.id === user.villageId) ??
            null,
          aiProfile: essentials.defaultProfile,
        })) as CombatQueryUser[];
      const processed = await preloadLobby(db, combatants, essentials, "COMBAT", {
        leftSideUserIds: ["merc"],
      });
      await insertLobbyBattle(db, "lobby", "COMBAT", processed);
      const before = (await storedBattle(db, "lobby"))!;
      expect(getWarSide(before.extraState.wars.w!, "c", "merc")).toBe("a");
      expect((await kage.leaveMercenary({ contractId: offer.id })).success).toBe(true);
      expect((await fetchBattleEssentials(db)).activeWars[0]?.warMercenaries).toEqual(
        [],
      );
      if (switchingUserId !== "none") {
        await db
          .insert(jutsuLoadout)
          .values({ id: "new-loadout", userId: switchingUserId, jutsuIds: [] });
        const switched = await callerForDatabase(
          combatRouter,
          switchingUserId,
          db,
        ).updateCombatLoadout({ battleId: "lobby", jutsuLoadoutId: "new-loadout" });
        expect(switched.success, switched.message).toBe(true);
      }
      const snapshot = (await storedBattle(db, "lobby"))!;
      if (switchingUserId !== "none") {
        expect(
          snapshot.usersState.find((user) => user.userId === switchingUserId)
            ?.jutsuLoadout,
        ).toBe("new-loadout");
      }
      const mercenary = snapshot.usersState.find((user) => user.userId === "merc")!;
      expect(mercenary.username).toBe("Mercenary");
      expect(mercenary.isMasked).toBe(true);
      expect(snapshot.extraState.wars).toEqual(before.extraState.wars);
      expect(
        getWarSide(snapshot.extraState.wars.w!, mercenary.villageId, mercenary.userId),
      ).toBe("a");
      expect(getBattleTeamWars(snapshot, mercenary).map(({ war }) => war.id)).toEqual([
        "w",
      ]);
      snapshot.usersState.find((user) => user.userId === "enemy")!.curHealth = 0;
      await settleObjectiveWarCombat(
        db,
        snapshot,
        { didWin: 1 } as CombatResult,
        mercenary,
      );
      const contribution = (await db.query.warContribution.findFirst())!;
      expect(contribution.damage).toBe(defaultWarRules.anbuDamage);
      expect(contribution.recovery).toBe(defaultWarRules.anbuRecovery);
      expect((await db.query.warKill.findFirst())?.killerVillageId).toBe("a");
    },
  );
  it("keeps a native shrine teammate from granting mercenary credit in another war after dismissal", async () => {
    const db = await getTestDatabase();
    await resetTables(
      battleHistory,
      battle,
      mpvpBattleUser,
      mpvpBattleQueue,
      aiProfile,
      sector,
      villageAlliance,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    stubRateLimitTransport({ answerOtherRequests: true });
    const kage = callerForDatabase(warRouter, "kage", db);
    const offer = await hireMerc(db, 1);
    await db
      .insert(village)
      .values({ id: "d", name: "D", sector: 4, kageId: "d-kage", tokens: 1000 });
    await db.update(village).set({ tokens: 1000 }).where(eq(village.id, "c"));
    await db.update(userData).set({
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
    });
    await db
      .update(userData)
      .set({ villageId: "d" })
      .where(eq(userData.userId, "enemy"));
    await db.insert(war).values({
      id: "home-war",
      type: "SECTOR_WAR",
      status: "ACTIVE",
      attackerVillageId: "c",
      defenderVillageId: "d",
      sector: 101,
      defenderShrineHp: 100,
      defenderShrineMaxHp: 100,
    });
    await db.insert(sector).values({ sector: 101, villageId: "d", shrineLevel: 1 });
    await db
      .insert(villageAlliance)
      .values({ id: "enemies", villageIdA: "c", villageIdB: "d", status: "ENEMY" });
    await insertDefaultAiProfile();
    const shrineMerc = callerForDatabase(shrineRouter, "merc", db);
    expect((await shrineMerc.challengeShrine({ sectorNumber: 101 })).success).toBe(
      true,
    );
    const queue = (await db.query.mpvpBattleQueue.findFirst())!;
    for (const [userId, side] of [
      ["merc2", "ATTACKER"],
      ["enemy", "DEFENDER"],
    ] as const) {
      expect(
        (
          await callerForDatabase(shrineRouter, userId, db).joinShrineBattle({
            shrineBattleId: queue.id,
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
      .where(eq(mpvpBattleQueue.id, queue.id));
    const started = await shrineMerc.initiateShrineBattle({ shrineBattleId: queue.id });
    expect(started.success, started.message).toBe(true);
    expect(started.battleId).toBeTruthy();
    const snapshot = (await storedBattle(db, started.battleId!))!;
    expect((await kage.leaveMercenary({ contractId: offer.id })).success).toBe(true);
    const merc = snapshot.usersState.find((u) => u.userId === "merc")!;
    const native = snapshot.usersState.find((u) => u.userId === "merc2")!;
    snapshot.usersState.find((u) => u.userId === "enemy")!.curHealth = 0;
    expect(
      getWarSide(snapshot.extraState.wars["home-war"]!, merc.villageId, merc.userId),
    ).toBeNull();
    expect(getBattleTeamWars(snapshot, merc).map(({ war }) => war.id)).toEqual(["w"]);
    const result = calcBattleResult(snapshot, merc.userId)!;
    expect(result.shrineChangeHp).toBe(0);
    await updateWars(db, {} as never, snapshot, result, merc.userId);
    expect(
      (await db.query.war.findFirst({ where: eq(war.id, "home-war") }))
        ?.defenderShrineHp,
    ).toBe(100);
    const nativeResult = calcBattleResult(snapshot, native.userId)!;
    expect(nativeResult.shrineChangeHp).toBeLessThan(0);
    await updateWars(db, {} as never, snapshot, nativeResult, native.userId);
    expect(
      (await db.query.war.findFirst({ where: eq(war.id, "home-war") }))
        ?.defenderShrineHp,
    ).toBe(100 + nativeResult.shrineChangeHp);
  });
});
