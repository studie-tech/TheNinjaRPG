import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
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
const ago = (ms: number) => new Date(Date.now() - ms);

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

  describe("the attacker", () => {
    it("is refused while protected", async () => {
      await patch([attackerId], { status: "MINIGAME", minigameSeenAt: ago(MIN) });
      expect(await attack()).toMatchObject({
        success: false,
        message: "You are in a minigame. Leave the minigame first.",
      });
      expect(await statusOf(attackerId)).toBe("MINIGAME");
      expect(await statusOf(defenderId)).toBe("AWAKE");
    });

    it("waits out the delay after a leave", async () => {
      await patch([attackerId], { minigameSeenAt: ago(1000) });
      expect(await attack()).toMatchObject({
        success: false,
        message: expect.stringContaining("You left a minigame a moment ago."),
      });
      await patch([attackerId], { minigameSeenAt: ago(61_000) });
      expect((await attack()).success).toBe(true);
    });

    it("waits out the delay after a lapse, then leaves through readiness", async () => {
      await patch([attackerId], {
        status: "MINIGAME",
        minigameSeenAt: ago(8 * MIN + 1000),
      });
      expect((await attack()).success).toBe(false);
      await patch([attackerId], { minigameSeenAt: ago(8 * MIN + 61_000) });
      expect((await attack()).success).toBe(true);
      expect(await statusOf(attackerId)).toBe("BATTLE");
    });

    it("is refused when a leave lands between the read and the claim", async () => {
      const db = await getTestDatabase();
      const racing = beforeStatements(
        db,
        userData,
        [() => patch([attackerId], { minigameSeenAt: new Date() })],
        { when: (values) => values.status === "BATTLE" },
      );
      expect((await attack(racing)).success).toBe(false);
      expect(await statusOf(attackerId)).toBe("AWAKE");
      expect(await statusOf(defenderId)).toBe("AWAKE");
    });
  });

  describe("the target", () => {
    it("cannot be attacked while protected", async () => {
      await patch([defenderId], { status: "MINIGAME", minigameSeenAt: ago(MIN) });
      expect(await attack()).toMatchObject({
        success: false,
        message: `${defenderId} is in a minigame and cannot be attacked right now.`,
      });
      expect(await statusOf(defenderId)).toBe("MINIGAME");
    });

    it("can be attacked once the presence lapsed", async () => {
      await patch([defenderId], { status: "MINIGAME", minigameSeenAt: ago(9 * MIN) });
      expect((await attack()).success).toBe(true);
      expect(await statusOf(defenderId)).toBe("BATTLE");
    });

    it("is never held to the PvP delay", async () => {
      await patch([defenderId], { minigameSeenAt: ago(1000) });
      expect((await attack()).success).toBe(true);
    });
  });
});
