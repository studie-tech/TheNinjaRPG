import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  gameAsset,
  userData,
  village,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { initiateBattle } from "@/server/api/routers/combat";
import type { DrizzleClient } from "@/server/db";
import { withAfterTasks } from "../../../../setup/after";
import { insertDefaultAiProfile, insertUsers } from "../../../../setup/factories";
import { beforeStatements } from "../../../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const attackerId = "mg-attacker";
const defenderId = "mg-defender";
const sector = 100;
const MIN = 60_000;

const patch = async (
  userIds: string[],
  values: Partial<typeof userData.$inferInsert>,
) =>
  (await getTestDatabase())
    .update(userData)
    .set(values)
    .where(inArray(userData.userId, userIds));

const statusOf = async (userId: string) =>
  (
    await (
      await getTestDatabase()
    )
      .select({ status: userData.status })
      .from(userData)
      .where(eq(userData.userId, userId))
  )[0]?.status;

const attack = async (client?: DrizzleClient) => {
  const database = client ?? (await getTestDatabase());
  return withAfterTasks({
    start: () =>
      initiateBattle(
        {
          client: database,
          userIds: [attackerId],
          targetIds: [defenderId],
          actionUserId: attackerId,
          sector,
        },
        "COMBAT",
      ),
  }).start();
};

describeWithDatabase("minigame protection and PvP starts", () => {
  beforeEach(async () => {
    await resetTables(
      battleAction,
      battleHistory,
      battle,
      aiProfile,
      gameAsset,
      village,
      userData,
    );
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", name: "Home", sector: 1, kageId: "home-kage" },
      { id: "enemy", name: "Enemy", sector: 2, kageId: "enemy-kage" },
    ]);
    await insertUsers(
      [attackerId, defenderId].map((userId) => ({
        userId,
        username: userId,
        villageId: userId === defenderId ? "enemy" : "home",
        status: "AWAKE" as const,
        rank: "JONIN" as const,
        level: 100,
        experience: 1_000,
        sector,
        curHealth: 100,
        maxHealth: 100,
        curStamina: 100,
        maxStamina: 100,
        curChakra: 100,
        maxChakra: 100,
        regeneration: 0,
        warParticipantUntil: new Date(0),
        bracketImmunityLiftedUntil: new Date(0),
      })),
    );
    await insertDefaultAiProfile();
  });
  afterEach(() => vi.restoreAllMocks());

  it("refuses an incoming attack while the target's run is protected", async () => {
    await patch([defenderId], {
      towerDefenseActiveRun: "run",
      minigameRunId: "towerDefense:run",
      minigameProtectionUntil: new Date(Date.now() + MIN),
    });
    expect(await attack()).toMatchObject({
      success: false,
      message: "That player is protected while playing a minigame.",
    });
    expect(await statusOf(defenderId)).toBe("AWAKE");
  });

  it("allows an attack after the run is claimed even while its lease timestamp remains", async () => {
    await patch([defenderId], {
      towerDefenseActiveRun: null,
      minigameRunId: "towerDefense:run",
      minigameProtectionUntil: new Date(Date.now() + MIN),
    });
    expect((await attack()).success).toBe(true);
  });

  it("rejects protection acquired between the participant read and the final battle claim", async () => {
    const db = await getTestDatabase();
    const racing = beforeStatements(
      db,
      userData,
      [
        () =>
          patch([defenderId], {
            towerDefenseActiveRun: "run",
            minigameRunId: "towerDefense:run",
            minigameProtectionUntil: new Date(Date.now() + MIN),
          }),
      ],
      { when: (values) => values.status === "BATTLE" },
    );
    expect((await attack(racing)).success).toBe(false);
    expect(await statusOf(defenderId)).toBe("AWAKE");
    expect(await statusOf(attackerId)).toBe("AWAKE");
  });

  it("an attack started by the protected player ends their protection", async () => {
    await patch([attackerId], {
      towerDefenseActiveRun: "run",
      minigameRunId: "towerDefense:run",
      minigameProtectionUntil: new Date(Date.now() + MIN),
    });
    expect((await attack()).success).toBe(true);
    const found = await (await getTestDatabase()).query.userData.findFirst({
      where: eq(userData.userId, attackerId),
    });
    expect(found?.minigameRunId).toBeNull();
  });
});
