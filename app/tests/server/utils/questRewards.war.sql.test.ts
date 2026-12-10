import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  gameSetting,
  notification,
  staffAudit,
  userData,
  village,
  villageStructure,
  war,
  warActionReceipt,
  warContribution,
} from "@/drizzle/schema";
import { listPublicStaffAudit } from "@/queries/staffAudit";
import { updateRewards } from "@/server/utils/questRewards";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { defaultWarRules } from "@/validators/war";
import { insertUsers } from "../../setup/factories";
import {
  beforeStatements,
  inTransactions,
  oneStatementPerTransaction,
} from "../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const warRow = (patch: Partial<typeof war.$inferInsert> = {}) => ({
  id: "war",
  type: "VILLAGE_WAR" as const,
  status: "ACTIVE" as const,
  sector: 201,
  attackerVillageId: "attacker",
  defenderVillageId: "defender",
  attackerWarHealth: 100,
  defenderWarHealth: 100,
  attackerWarHealthMax: 120,
  defenderWarHealthMax: 120,
  defenderShrineHp: 0,
  ...patch,
});

/** War rewards hit the enemy's health and heal the player's own side. */
describeWithDatabase("updateRewards war health", () => {
  beforeEach(async () => {
    await resetTables(
      staffAudit,
      warActionReceipt,
      warContribution,
      war,
      gameSetting,
      notification,
      villageStructure,
      village,
      userData,
    );
    await insertUsers([
      { userId: "attacking", villageId: "attacker" },
      { userId: "defending", villageId: "defender" },
    ]);
    const client = await getTestDatabase();
    await client.insert(village).values(
      ["attacker", "defender"].map((id, i) => ({
        id,
        name: id,
        sector: 201 + i,
        kageId: `${id}-kage`,
        tokens: 1000,
      })),
    );
    await client.insert(villageStructure).values(
      ["attacker", "defender"].map((id) => ({
        id: `${id}/townhall`,
        name: "Town Hall",
        route: "/townhall",
        image: "",
        villageId: id,
        curSp: 1000,
      })),
    );
  });

  const payOut = async (
    userId: string,
    rewards: { reward_war_damage?: number; reward_war_healing?: number },
    inTransaction = false,
  ) => {
    const client = await getTestDatabase();
    const user = await client.query.userData.findFirst({
      where: eq(userData.userId, userId),
    });
    await updateRewards({
      client,
      user: user!,
      inTransaction,
      rewards: PostProcessedRewardSchema.parse(rewards),
      reason: "QUEST",
    });
    return client.query.war.findFirst({ where: eq(war.id, "war") });
  };

  it.each([
    ["attacking", { reward_war_damage: 10 }, 100, 90],
    ["defending", { reward_war_damage: 10 }, 90, 100],
    ["attacking", { reward_war_healing: 5 }, 105, 100],
    ["defending", { reward_war_healing: 5 }, 100, 105],
    ["attacking", { reward_war_damage: 10, reward_war_healing: 5 }, 105, 90],
    ["defending", { reward_war_damage: 10, reward_war_healing: 5 }, 90, 105],
    ["attacking", { reward_war_damage: 500 }, 100, 0],
    ["defending", { reward_war_healing: 500 }, 100, 120],
  ])("%s with %j", async (userId, rewards, attackerWarHealth, defenderWarHealth) => {
    await (await getTestDatabase()).insert(war).values(warRow());
    expect(await payOut(userId, rewards)).toMatchObject({
      attackerWarHealth,
      defenderWarHealth,
    });
  });

  it("leaves a finished war untouched", async () => {
    await (await getTestDatabase()).insert(war).values(warRow({ endedAt: new Date() }));
    expect(
      await payOut("attacking", { reward_war_damage: 10, reward_war_healing: 5 }),
    ).toMatchObject({ attackerWarHealth: 100, defenderWarHealth: 100 });
  });

  it("closes a raid before healing once the damage defeats the enemy", async () => {
    await (await getTestDatabase())
      .insert(war)
      .values(warRow({ type: "WAR_RAID", defenderWarHealth: 10 }));
    expect(
      await payOut("attacking", { reward_war_damage: 10, reward_war_healing: 5 }, true),
    ).toMatchObject({ attackerWarHealth: 100, defenderWarHealth: 0 });
  });

  it.each([false, true])(
    "settles due wars before a staff reward transaction (objective rules %p)",
    async (objective) => {
      const db = await getTestDatabase();
      const startedAt = new Date(Date.now() - 2 * 86400000);
      await db.insert(war).values([
        warRow({ attackerWarHealth: 119, defenderWarHealth: 9 }),
        warRow({
          id: "due-war",
          defenderWarHealth: 0,
          ...(objective
            ? {
                rules: { ...defaultWarRules, durationDays: 1 },
                combatStartedAt: startedAt,
                lastTokenReductionAt: startedAt,
                objectiveState: {
                  objectives: [],
                  attackerEspionage: 0,
                  defenderEspionage: 0,
                },
              }
            : {}),
        }),
      ]);
      await db
        .update(userData)
        .set({ role: "CONTENT" })
        .where(eq(userData.userId, "attacking"));
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "attacking"),
      });
      let retried = false;
      const serial = oneStatementPerTransaction(
        inTransactions(db, (tx) =>
          beforeStatements(
            tx,
            war,
            [
              () => {
                if (retried) return;
                retried = true;
                throw new Error("Deadlock found when delivering reward");
              },
            ],
            { operations: ["update"] },
          ),
        ),
      );
      const { statements } = await recordQueries(() =>
        updateRewards({
          client: serial.client,
          user: user!,
          reason: "QUEST",
          rewards: PostProcessedRewardSchema.parse({
            reward_money: 7,
            reward_war_damage: 50,
            reward_war_healing: 50,
          }),
        }),
      );
      expect(retried).toBe(true);
      expect(serial.overlaps).toEqual([]);
      // The broad participation read includes allies; audit snapshots only read health.
      expect(
        statements.filter(
          (query) =>
            query.includes("war_warAllies") &&
            query.includes("`war`.`settlementPending` ="),
        ),
      ).toHaveLength(1);
      expect(
        await db.query.war.findFirst({ where: eq(war.id, "due-war") }),
      ).toMatchObject({ endedAt: expect.any(Date), settlementPending: false });
      expect(await db.query.war.findFirst({ where: eq(war.id, "war") })).toMatchObject({
        attackerWarHealth: 120,
        defenderWarHealth: 0,
      });
      const [receipt] = await listPublicStaffAudit(db, {
        participantId: "attacking",
        limit: 10,
      });
      expect(receipt!.changes).toEqual(
        expect.arrayContaining([
          { field: "money", effect: "delta", before: null, after: 7 },
          { field: "warDamage", effect: "delta", before: null, after: 9 },
          { field: "warHealing", effect: "delta", before: null, after: 1 },
        ]),
      );
    },
  );

  it.each(["USER", "CONTENT"] as const)(
    "does not load wars for %s rewards without war benefits",
    async (role) => {
      const db = await getTestDatabase();
      await db.update(userData).set({ role }).where(eq(userData.userId, "attacking"));
      const user = await db.query.userData.findFirst({
        where: eq(userData.userId, "attacking"),
      });
      const { statements } = await recordQueries(() =>
        updateRewards({
          client: db,
          user: user!,
          reason: "QUEST",
          rewards: PostProcessedRewardSchema.parse({ reward_tokens: 7 }),
        }),
      );
      expect(statements.filter((query) => /\bfrom `War`/i.test(query))).toHaveLength(0);
    },
  );
});
