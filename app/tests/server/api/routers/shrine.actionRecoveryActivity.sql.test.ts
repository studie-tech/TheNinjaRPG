import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { eq } from "drizzle-orm";
import {
  mpvpBattleQueue,
  mpvpBattleUser,
  sector,
  userData,
  village,
  villageAlliance,
  war,
  warAlly,
} from "@/drizzle/schema";
import { AUTO_WAKE_MESSAGE } from "@/libs/actionReadiness";
import { Pusher } from "@/libs/pusher";
import { shrineRouter } from "@/server/api/routers/shrine";
import { fetchActionUser } from "@/server/utils/profileDefinitions";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import { beforeStatements } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "shrine-recovery-player";
const lobbyId = "shrine-recovery-lobby";
const sectorNumber = 101;

describeWithDatabase("shrine recovery committed activity", () => {
  beforeEach(async () => {
    await resetTables(
      mpvpBattleUser,
      mpvpBattleQueue,
      warAlly,
      war,
      sector,
      userData,
      villageAlliance,
      village,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected HTTP request in shrine recovery tests",
    });
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "shrine-recovery-attacker", name: "Attacker", sector: 100, kageId: userId },
      { id: "shrine-recovery-defender", name: "Defender", sector: 200, kageId: "foe" },
    ]);
    await db.insert(villageAlliance).values({
      id: "shrine-recovery-enemy",
      villageIdA: "shrine-recovery-attacker",
      villageIdB: "shrine-recovery-defender",
      status: "ENEMY",
    });
    await db
      .insert(sector)
      .values({ sector: sectorNumber, villageId: "shrine-recovery-defender" });
    await db.insert(mpvpBattleQueue).values({
      id: lobbyId,
      battleType: "SHRINE_BATTLE",
      attackerEntityId: "shrine-recovery-attacker",
      defenderEntityId: "shrine-recovery-defender",
      sector: sectorNumber,
    });
    const now = new Date();
    await insertUsers([
      {
        userId,
        username: "ShrineRecovery",
        status: "ASLEEP",
        autoWakeUp: true,
        villageId: "shrine-recovery-attacker",
        rank: "JONIN",
        level: 50,
        sector: sectorNumber,
        updatedAt: now,
        regenAt: now,
        regeneration: 0,
      },
    ]);
    stubProfile("fetchUpdatedUser", async () => ({
      user: await fetchActionUser(db, userId),
      settings: [],
      requiresUserRefresh: true,
    }));
  });

  afterEach(() => {
    resetServerModuleStubs();
    vi.restoreAllMocks();
  });

  it.each(["challengeShrine", "joinShrineBattle"] as const)(
    "%s projects QUEUED when the action patch is withheld",
    async (endpoint) => {
      const db = await getTestDatabase();
      const initial = {
        userData: await fetchActionUser(db, userId),
        notifications: [],
      };
      const client = new QueryClient();
      const key = ["shrine-recovery", endpoint];
      client.setQueryData(key, initial);
      try {
        const revision = prepareUserUpdate(client, key);
        const caller = callerForDatabase(shrineRouter, userId, db);
        const response =
          endpoint === "challengeShrine"
            ? await caller.challengeShrine({ sectorNumber })
            : await caller.joinShrineBattle({
                shrineBattleId: lobbyId,
                side: "ATTACKER",
              });
        expect(response).toMatchObject({
          success: true,
          actionNotice: AUTO_WAKE_MESSAGE,
          userRecovery: { activity: { status: "QUEUED" } },
        });
        expect(response.userPatch).toBeUndefined();
        await updateUserCache(client, key, response, { revision });
        expect(client.getQueryData<typeof initial>(key)?.userData.status).toBe(
          "QUEUED",
        );
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
        ).toMatchObject({ status: "QUEUED" });
      } finally {
        client.clear();
      }
    },
  );

  it.each(["challengeShrine", "joinShrineBattle"] as const)(
    "%s rejects travel racing the queue claim without waking the player",
    async (endpoint) => {
      const db = await getTestDatabase();
      const delayed = beforeStatements(db, userData, [
        () => db.update(userData).set({ sector: sectorNumber + 1 }),
      ]);
      const caller = callerForDatabase(shrineRouter, userId, delayed);
      const response =
        endpoint === "challengeShrine"
          ? await caller.challengeShrine({ sectorNumber })
          : await caller.joinShrineBattle({
              shrineBattleId: lobbyId,
              side: "ATTACKER",
            });
      expect(response.success).toBe(false);
      expect(response.actionNotice).toBeUndefined();
      expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(1);
      expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(0);
      expect(await db.query.userData.findFirst()).toMatchObject({ status: "ASLEEP" });
    },
  );

  it("retains a lobby when another player takes the last seat during cleanup", async () => {
    const db = await getTestDatabase();
    const input = { shrineBattleId: lobbyId };
    const caller = callerForDatabase(shrineRouter, userId, db);
    expect(
      (await caller.joinShrineBattle({ ...input, side: "ATTACKER" })).success,
    ).toBe(true);
    const delayed = beforeStatements(db, mpvpBattleQueue, [
      () =>
        db.insert(mpvpBattleUser).values({
          id: "replacement",
          userId: "slot-racer",
          clanBattleId: lobbyId,
          side: "ATTACKER",
          slot: 0,
        }),
    ]);
    const result = await callerForDatabase(
      shrineRouter,
      userId,
      delayed,
    ).leaveShrineBattle(input);
    expect(result.success, result.message).toBe(true);
    expect(await db.query.mpvpBattleQueue.findFirst()).toMatchObject({ id: lobbyId });
    expect(await db.query.mpvpBattleUser.findFirst()).toMatchObject({
      id: "replacement",
    });
    expect(await db.query.userData.findFirst()).toMatchObject({ status: "AWAKE" });
  });

  it("reports the wake when a battle claim closes the lobby before seat insertion", async () => {
    const db = await getTestDatabase();
    const delayed = beforeStatements(db, mpvpBattleUser, [
      () => db.update(mpvpBattleQueue).set({ battleId: "claimed" }),
    ]);
    const result = await callerForDatabase(
      shrineRouter,
      userId,
      delayed,
    ).joinShrineBattle({
      shrineBattleId: lobbyId,
      side: "ATTACKER",
    });
    expect(result).toMatchObject({
      success: false,
      actionNotice: AUTO_WAKE_MESSAGE,
      userRecovery: { activity: { status: "AWAKE" } },
    });
    expect(await db.query.mpvpBattleUser.findFirst()).toBeUndefined();
    expect(await db.query.userData.findFirst()).toMatchObject({ status: "AWAKE" });
  });

  it.each([
    "existing entry",
    "compensated",
    "lost compensation",
    "concurrent battle",
  ] as const)(
    "reports only known duplicate-insert activity for %s",
    async (scenario) => {
      const db = await getTestDatabase();
      const racedInsert = beforeStatements(db, mpvpBattleUser, [
        async () => {
          await db.insert(mpvpBattleUser).values({
            id: "shrine-recovery-racer",
            userId: scenario === "existing entry" ? userId : "slot-racer",
            clanBattleId: lobbyId,
            side: "ATTACKER",
            slot: 0,
          });
          if (scenario === "concurrent battle") {
            await db
              .update(userData)
              .set({ status: "BATTLE", battleId: "concurrent-shrine-battle" })
              .where(eq(userData.userId, userId));
          }
        },
      ]);
      const client =
        scenario === "lost compensation"
          ? beforeStatements(racedInsert, userData, [
              async () => {},
              async () => {
                await db
                  .update(userData)
                  .set({ status: "BATTLE", battleId: "concurrent-shrine-battle" })
                  .where(eq(userData.userId, userId));
              },
            ])
          : racedInsert;
      const response = await callerForDatabase(
        shrineRouter,
        userId,
        client,
      ).joinShrineBattle({ shrineBattleId: lobbyId, side: "ATTACKER" });
      expect(response).toMatchObject({
        success: false,
        actionNotice: AUTO_WAKE_MESSAGE,
      });
      const expectedStatus =
        scenario === "existing entry"
          ? "QUEUED"
          : scenario === "compensated"
            ? "AWAKE"
            : "BATTLE";
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, userId) }),
      ).toMatchObject({ status: expectedStatus });
      if (expectedStatus === "BATTLE") expect(response.userRecovery).toBeUndefined();
      else expect(response.userRecovery?.activity?.status).toBe(expectedStatus);
    },
  );
});
