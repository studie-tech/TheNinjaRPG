import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq, sql } from "drizzle-orm";
import {
  quest,
  questHistory,
  recruitmentRewards,
  recruitRankMilestone,
  recruitReferral,
  staffAudit,
  storeUserIdAlias,
  userData,
} from "@/drizzle/schema";
import { incrementRecruiterPrestigeWithAudit } from "@/queries/recruitment";
import { listPublicStaffAudit } from "@/queries/staffAudit";
import { questsRouter } from "@/server/api/routers/quests";
import type { DrizzleClient } from "@/server/db";
import { invalidatePvpExperienceAverage } from "@/server/utils/caches/pvpExperienceAverage";
import { retireStoreUserId } from "@/server/utils/purchases/storeIdentity";
import { updateRewards } from "@/server/utils/questRewards";
import { awardRecruitRankMilestones } from "@/server/utils/recruitment";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import { ObjectiveReward, PostProcessedRewardSchema } from "@/validators/rewards";
import { insertQuestHistory, insertQuests, insertUsers } from "../../setup/factories";
import {
  aroundStatements,
  beforeStatements,
  inTransactions,
  interceptExecute,
  oneStatementPerTransaction,
  sqlText,
  withoutTransactions,
} from "../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const recipients = [
  { role: "CONTENT" as const },
  { role: "USER" as const, staffAccount: true },
  { role: "USER" as const, staffAuditTracked: true },
];

describeWithDatabase("staff recruitment reward receipts", () => {
  beforeEach(async () => {
    await resetTables(
      questHistory,
      quest,
      staffAudit,
      storeUserIdAlias,
      recruitmentRewards,
      recruitRankMilestone,
      recruitReferral,
      userData,
    );
    await invalidatePvpExperienceAverage();
    await insertUsers([
      {
        userId: "recruiter",
        role: "USER",
        villagePrestige: 7,
        reputationPoints: 3,
        reputationPointsTotal: 4,
      },
      {
        userId: "recruit",
        role: "USER",
        recruiterId: "recruiter",
        rank: "STUDENT",
        money: 0,
        villagePrestige: 0,
      },
    ]);
    await (await getTestDatabase()).insert(recruitReferral).values({
      recruitUserId: "recruit",
      recruiterId: "recruiter",
      isEligible: true,
      eligibilityReason: "IP_NOT_SHARED",
    });
  });
  afterEach(async () => {
    await (await getTestDatabase()).execute(
      sql`DROP TRIGGER IF EXISTS reject_recruitment_receipt`,
    );
    await invalidatePvpExperienceAverage();
  });
  const recipient = async () =>
    (await getTestDatabase()).query.userData.findFirst({
      where: eq(userData.userId, "recruiter"),
    });
  const prestige = async (database?: DrizzleClient) => {
    const client = database ?? (await getTestDatabase());
    const user = await client.query.userData.findFirst({
      where: eq(userData.userId, "recruit"),
    });
    return updateRewards({
      client,
      user: user!,
      auditSourceId: "quest-source",
      reason: "Private reward reason",
      rewards: PostProcessedRewardSchema.parse({ reward_prestige: 100 }),
    });
  };
  const milestone = async (database?: DrizzleClient) =>
    awardRecruitRankMilestones({
      client: database ?? (await getTestDatabase()),
      recruitUserId: "recruit",
      recruiterId: "recruiter",
      rank: "GENIN",
    });

  it("pays a rank reward and recruiter milestone inside one serialized audit transaction", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ role: "CONTENT" });
    const recruit = (await db.query.userData.findFirst({
      where: eq(userData.userId, "recruit"),
    }))!;
    const serial = oneStatementPerTransaction(
      inTransactions(db, (tx) => withoutTransactions(tx)),
    );
    await updateRewards({
      client: serial.client,
      user: recruit,
      auditSourceId: "rank-quest",
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({ reward_rank: "GENIN" }),
    });
    expect(serial.overlaps).toEqual([]);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "recruit") }))
        ?.rank,
    ).toBe("GENIN");
    expect(await recipient()).toMatchObject({
      reputationPoints: 4,
      unreadRecruitRewards: 1,
    });
    expect(await db.select().from(recruitRankMilestone)).toHaveLength(1);
    expect(await db.select().from(recruitmentRewards)).toHaveLength(1);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(2);
  });

  it("rolls a staff promotion back when its recruiter milestone receipt cannot publish", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ role: "CONTENT" });
    const recruit = (await db.query.userData.findFirst({
      where: eq(userData.userId, "recruit"),
    }))!;
    await db.execute(
      sql`CREATE TRIGGER reject_recruitment_receipt BEFORE UPDATE ON StaffAudit FOR EACH ROW BEGIN IF NEW.kind = 'RECRUITMENT_REWARD' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Receipt rejected'; END IF; END`,
    );
    await expect(
      updateRewards({
        client: db,
        user: recruit,
        auditSourceId: "rank-quest",
        reason: "QUEST",
        rewards: PostProcessedRewardSchema.parse({ reward_rank: "GENIN" }),
      }),
    ).rejects.toThrow();
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "recruit") }))
        ?.rank,
    ).toBe("STUDENT");
    expect((await recipient())?.reputationPoints).toBe(3);
    expect(await db.select().from(recruitRankMilestone)).toHaveLength(0);
    expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(0);
  });

  for (const recipientFields of [
    { role: "CONTENT" as const },
    { staffAuditTracked: true },
    {},
  ]) {
    it(`records a retired rank recipient as unpaid while granting a consumed rank choice (${JSON.stringify(recipientFields)})`, async () => {
      const db = await getTestDatabase();
      if (Object.keys(recipientFields).length)
        await db
          .update(userData)
          .set(recipientFields)
          .where(eq(userData.userId, "recruiter"));
      await db
        .update(userData)
        .set({ role: "CONTENT" })
        .where(eq(userData.userId, "recruit"));
      await db
        .insert(storeUserIdAlias)
        .values({ oldUserId: "recruiter", newUserId: "retired-recruiter" });
      await insertQuests([{ id: "rank-choice", questType: "mission" }]);
      await insertQuestHistory([
        {
          userId: "recruit",
          questId: "rank-choice",
          questType: "mission",
          completed: 1,
          pendingRewardChoice: {
            id: "rank-choice",
            pickCount: 1,
            cards: [
              {
                id: "rank",
                field: "reward_package",
                amount: 1,
                rewards: ObjectiveReward.parse({ reward_rank: "GENIN" }),
              },
            ],
          },
        },
      ]);
      const api = callerForDatabase(questsRouter, "recruit", db);
      expect(
        (
          await api.claimRewardChoice({
            questId: "rank-choice",
            choiceId: "rank-choice",
            cardIds: ["rank"],
          })
        ).success,
      ).toBe(true);
      expect(
        await db.query.userData.findFirst({ where: eq(userData.userId, "recruit") }),
      ).toMatchObject({ rank: "GENIN" });
      expect(await db.query.recruitRankMilestone.findFirst()).toMatchObject({
        status: "NO_RECRUITER",
        reputationAwarded: 0,
      });
      expect((await recipient())?.reputationPoints).toBe(3);
      expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
      expect(
        await listPublicStaffAudit(db, { kind: "RECRUITMENT_REWARD", limit: 50 }),
      ).toHaveLength(0);
    });
  }
  for (const phase of ["admission", "delivery"] as const) {
    for (const unavailable of ["recruiter", "actor", "live conflict"] as const) {
      it(`handles a milestone ${unavailable} conflict at ${phase}`, async () => {
        const db = await getTestDatabase();
        await db
          .update(userData)
          .set({ role: "CONTENT" })
          .where(eq(userData.userId, "recruiter"));
        let intercepted = false;
        const client = inTransactions(db, (tx) =>
          interceptExecute(tx, async (statement, run) => {
            const text = sqlText(statement);
            const matches =
              phase === "admission"
                ? text.startsWith("INSERT INTO `StaffAudit`")
                : text.startsWith("UPDATE `UserData`") &&
                  text.includes("'RECRUITMENT_REWARD'");
            if (!intercepted && matches) {
              intercepted = true;
              if (unavailable === "live conflict")
                return { rowsAffected: 0 } as Awaited<
                  ReturnType<DrizzleClient["execute"]>
                >;
              await tx.insert(storeUserIdAlias).values({
                oldUserId: unavailable === "actor" ? "recruit" : "recruiter",
                newUserId: "retired",
              });
            }
            return run();
          }),
        );
        if (unavailable === "recruiter") {
          expect(await milestone(client)).toEqual([
            { rank: "GENIN", status: "NO_RECRUITER", reputation: 0 },
          ]);
          expect(await db.query.recruitRankMilestone.findFirst()).toMatchObject({
            status: "NO_RECRUITER",
            reputationAwarded: 0,
          });
        } else {
          await expect(milestone(client)).rejects.toThrow();
          expect(await db.select().from(recruitRankMilestone)).toHaveLength(0);
        }
        expect(intercepted).toBe(true);
        expect((await recipient())?.reputationPoints).toBe(3);
        expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
        expect(
          await listPublicStaffAudit(db, { kind: "RECRUITMENT_REWARD", limit: 50 }),
        ).toHaveLength(0);
      });
    }
  }
  it("preserves a staff rank reward when its recruiter retires on another connection after lookup", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ role: "CONTENT" });
    // Bound the existing receipt admission's alias reads away from the recruiter's key.
    await db.insert(storeUserIdAlias).values([
      { oldUserId: "0", newUserId: "other-0" },
      { oldUserId: "B", newUserId: "other-b" },
      { oldUserId: "recruit0", newUserId: "other-bound" },
    ]);
    const recruit = (await db.query.userData.findFirst({
      where: eq(userData.userId, "recruit"),
    }))!;
    let retired = false;
    const client = inTransactions(db, (tx) =>
      beforeStatements(tx, staffAudit, [
        () => {},
        async () => {
          await retireStoreUserId(db, "recruiter");
          retired = true;
        },
      ]),
    );
    await updateRewards({
      client,
      user: recruit,
      reason: "QUEST",
      rewards: PostProcessedRewardSchema.parse({ reward_rank: "GENIN" }),
    });
    expect(retired).toBe(true);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "recruit") }),
    ).toMatchObject({ rank: "GENIN" });
    expect(await db.query.recruitRankMilestone.findFirst()).toMatchObject({
      status: "NO_RECRUITER",
      reputationAwarded: 0,
    });
    expect((await recipient())?.reputationPoints).toBe(3);
    expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
    expect(
      await listPublicStaffAudit(db, { kind: "RECRUITMENT_REWARD", limit: 50 }),
    ).toHaveLength(0);
  });

  it("guards ordinary milestone delivery against recipient retirement", async () => {
    const db = await getTestDatabase();
    const client = inTransactions(db, (tx) =>
      aroundStatements(
        tx,
        userData,
        async (run) => {
          await tx
            .insert(storeUserIdAlias)
            .values({ oldUserId: "recruiter", newUserId: "retired" });
          return run();
        },
        { when: (values) => "reputationPoints" in values },
      ),
    );
    expect(await milestone(client)).toEqual([
      { rank: "GENIN", status: "NO_RECRUITER", reputation: 0 },
    ]);
    expect((await recipient())?.reputationPoints).toBe(3);
    expect(await db.query.recruitRankMilestone.findFirst()).toMatchObject({
      status: "NO_RECRUITER",
      reputationAwarded: 0,
    });
    expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
  });
  it("pays an owed milestone after its actor is banned", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "CONTENT" })
      .where(eq(userData.userId, "recruiter"));
    await db
      .update(userData)
      .set({ isBanned: true })
      .where(eq(userData.userId, "recruit"));
    expect(await milestone()).toEqual([
      { rank: "GENIN", status: "PAID", reputation: 1 },
    ]);
    expect((await recipient())?.reputationPoints).toBe(4);
    expect(
      await listPublicStaffAudit(db, { kind: "RECRUITMENT_REWARD", limit: 50 }),
    ).toHaveLength(1);
  });

  for (const phase of ["admission", "delivery"] as const) {
    for (const removal of ["retired", "deleted"] as const) {
      it(`grants a consumed quest choice when its recruiter is ${removal} before ${phase}`, async () => {
        const db = await getTestDatabase();
        await db
          .update(userData)
          .set({ role: "CONTENT" })
          .where(eq(userData.userId, "recruiter"));
        await insertQuests([
          { id: "choice-quest", name: "Recruit choice", questType: "mission" },
        ]);
        await insertQuestHistory([
          {
            userId: "recruit",
            questId: "choice-quest",
            questType: "mission",
            completed: 1,
            pendingRewardChoice: {
              id: "choice",
              pickCount: 2,
              cards: [
                { id: "money", field: "reward_money", amount: 500 },
                { id: "prestige", field: "reward_prestige", amount: 100 },
              ],
            },
          },
        ]);
        let removed = false;
        const client = interceptExecute(
          withoutTransactions(db),
          async (statement, run) => {
            const text = sqlText(statement);
            const matches =
              phase === "admission"
                ? text.startsWith("INSERT INTO `StaffAudit`")
                : text.startsWith("UPDATE `UserData`") &&
                  text.includes("'RECRUITMENT_REWARD'");
            if (!removed && matches) {
              removed = true;
              if (removal === "retired") {
                await db
                  .insert(storeUserIdAlias)
                  .values({ oldUserId: "recruiter", newUserId: "retired-recruiter" });
              } else {
                await db.delete(userData).where(eq(userData.userId, "recruiter"));
              }
            }
            return run();
          },
        );
        const api = callerForDatabase(questsRouter, "recruit", client);
        const pick = {
          questId: "choice-quest",
          choiceId: "choice",
          cardIds: ["money", "prestige"],
        };
        const result = await api.claimRewardChoice(pick);
        expect(removed).toBe(true);
        expect(result.success).toBe(true);
        expect(result.userDelta).toMatchObject({ money: 500, villagePrestige: 100 });
        const recruit = await db.query.userData.findFirst({
          where: eq(userData.userId, "recruit"),
        });
        expect(recruit).toMatchObject({ money: 500, villagePrestige: 100 });
        expect(
          (await db.query.questHistory.findFirst({
            where: eq(questHistory.userId, "recruit"),
          }))!.pendingRewardChoice,
        ).toBeNull();
        if (removal === "retired") expect((await recipient())!.villagePrestige).toBe(7);
        expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
        expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(0);
        expect(await api.claimRewardChoice(pick)).toMatchObject({
          success: false,
          message: "No reward choice is waiting for this quest",
        });
        expect(
          await db.query.userData.findFirst({ where: eq(userData.userId, "recruit") }),
        ).toMatchObject({ money: 500, villagePrestige: 100 });
      });
    }
  }

  for (const phase of ["admission", "delivery"] as const) {
    for (const conflict of [
      "retired actor",
      "deleted actor",
      "live participants",
    ] as const) {
      it(`rejects ${conflict} conflicts at recruiter ${phase}`, async () => {
        const db = await getTestDatabase();
        await db
          .update(userData)
          .set({ role: "CONTENT" })
          .where(eq(userData.userId, "recruiter"));
        let conflicted = false;
        const client = interceptExecute(
          withoutTransactions(db),
          async (statement, run) => {
            const text = sqlText(statement);
            const matches =
              phase === "admission"
                ? text.startsWith("INSERT INTO `StaffAudit`")
                : text.startsWith("UPDATE `UserData`") &&
                  text.includes("'RECRUITMENT_REWARD'");
            if (!conflicted && matches) {
              conflicted = true;
              if (conflict === "retired actor") {
                await db
                  .insert(storeUserIdAlias)
                  .values({ oldUserId: "recruit", newUserId: "renamed-recruit" });
              } else if (conflict === "deleted actor") {
                await db.delete(userData).where(eq(userData.userId, "recruit"));
              } else if (phase === "admission") {
                return { rowsAffected: 0 };
              } else {
                await db.delete(staffAudit);
              }
            }
            return run();
          },
        );
        await expect(prestige(client)).rejects.toThrow();
        expect(conflicted).toBe(true);
        expect((await recipient())!.villagePrestige).toBe(7);
        expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
        expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(0);
      });
    }
  }

  it.each(recipients)(
    "records incoming prestige for each staff entitlement %p",
    async (entitlement) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set(entitlement)
        .where(eq(userData.userId, "recruiter"));
      const recorded = await recordQueries(() => prestige(withoutTransactions(db)));
      expect((await recipient())!.villagePrestige).toBe(17);
      const rows = await listPublicStaffAudit(db, {
        participantId: "recruiter",
        limit: 50,
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "RECRUITMENT_REWARD",
        actorId: "recruit",
        actorRole: "USER",
        targetId: "recruiter",
        sourceId: "quest-source",
        changes: [
          {
            field: "villagePrestige",
            effect: "delta",
            party: "target",
            before: null,
            after: 10,
          },
        ],
      });
      expect(JSON.stringify(rows)).not.toContain("Private reward reason");
      expect(JSON.stringify(rows)).not.toContain("IP_NOT_SHARED");
      expect(
        recorded.statements.filter(
          (statement) =>
            statement.startsWith("select") &&
            statement.includes("weeklyPvpKills") &&
            statement.includes("'recruiter'"),
        ),
      ).toHaveLength(1);
      const history = await db.select().from(recruitmentRewards);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({ amount: 10, type: "PRESTIGE" });
    },
  );
  it.each(recipients)(
    "records each claimed rank milestone exactly once for %p",
    async (entitlement) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set(entitlement)
        .where(eq(userData.userId, "recruiter"));
      await Promise.all([milestone(), milestone()]);
      expect(await milestone()).toEqual([]);
      expect(await recipient()).toMatchObject({
        reputationPoints: 4,
        reputationPointsTotal: 5,
        unreadRecruitRewards: 1,
      });
      const rows = await listPublicStaffAudit(db, {
        participantId: "recruiter",
        limit: 50,
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        kind: "RECRUITMENT_REWARD",
        actorId: "recruit",
        targetId: "recruiter",
        sourceId: "GENIN",
        changes: [
          {
            field: "reputationPoints",
            effect: "delta",
            party: "target",
            before: null,
            after: 1,
          },
        ],
      });
      expect(await db.select().from(recruitmentRewards)).toHaveLength(1);
      expect(await db.select().from(recruitRankMilestone)).toHaveLength(1);
    },
  );
  it("records the rounded recruiter PvP share actually credited", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "CONTENT", weeklyPvpKills: 80, weeklyPvpKillsAt: new Date() })
      .where(eq(userData.userId, "recruiter"));
    await prestige(withoutTransactions(db));
    expect((await recipient())!.villagePrestige).toBe(19);
    expect((await listPublicStaffAudit(db, { limit: 50 }))[0]!.changes).toEqual([
      {
        field: "villagePrestige",
        effect: "delta",
        party: "target",
        before: null,
        after: 12,
      },
    ]);
  });

  it("does not publish an ineligible milestone as a staff benefit", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "CONTENT" })
      .where(eq(userData.userId, "recruiter"));
    await db
      .update(recruitReferral)
      .set({ isEligible: false, eligibilityReason: "SHARED_IP" })
      .where(eq(recruitReferral.recruitUserId, "recruit"));
    expect(await milestone()).toEqual([
      { rank: "GENIN", status: "INELIGIBLE", reputation: 0 },
    ]);
    expect((await recipient())!.reputationPoints).toBe(3);
    expect(await db.select().from(staffAudit)).toHaveLength(0);
  });

  it("preserves ordinary recipient credits without audit writes or a prestige transaction", async () => {
    const db = await getTestDatabase();
    const recorded = await recordQueries(() => prestige(withoutTransactions(db)));
    expect(
      recorded.statements.some((statement) => statement.includes("StaffAudit")),
    ).toBe(false);
    await milestone();
    expect(await recipient()).toMatchObject({
      villagePrestige: 17,
      reputationPoints: 4,
    });
    expect(await db.select().from(staffAudit)).toHaveLength(0);
  });
  it("atomically rejects prestige delivery when its receipt cannot publish", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "CONTENT" })
      .where(eq(userData.userId, "recruiter"));
    await db.execute(
      sql`CREATE TRIGGER reject_recruitment_receipt BEFORE UPDATE ON StaffAudit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Receipt rejected'`,
    );
    await expect(prestige(withoutTransactions(db))).rejects.toThrow();
    expect((await recipient())!.villagePrestige).toBe(7);
    expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(0);
  });
  it("guards the same prepared prestige receipt against repeated delivery", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "CONTENT" })
      .where(eq(userData.userId, "recruiter"));
    const id = await prepareStaffAudit(db, {
      actorId: "recruit",
      targetId: "recruiter",
      kind: "RECRUITMENT_REWARD",
      changes: [
        {
          field: "villagePrestige",
          effect: "delta",
          party: "target",
          before: null,
          after: 10,
        },
      ],
    });
    await Promise.all([
      incrementRecruiterPrestigeWithAudit(db, id!, "recruiter", 10),
      incrementRecruiterPrestigeWithAudit(db, id!, "recruiter", 10),
    ]);
    expect((await recipient())!.villagePrestige).toBe(17);
    expect(
      (await incrementRecruiterPrestigeWithAudit(db, id!, "recruiter", 10))
        .rowsAffected,
    ).toBe(0);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(1);
  });
  it("rolls milestone claims and reputation back if receipt publication fails, then pays on retry", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ staffAuditTracked: true })
      .where(eq(userData.userId, "recruiter"));
    await db.execute(
      sql`CREATE TRIGGER reject_recruitment_receipt BEFORE UPDATE ON StaffAudit FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Receipt rejected'`,
    );
    await expect(milestone()).rejects.toThrow();
    expect(await recipient()).toMatchObject({
      reputationPoints: 3,
      reputationPointsTotal: 4,
      unreadRecruitRewards: 0,
    });
    expect(await db.select().from(recruitRankMilestone)).toHaveLength(0);
    expect(await db.select().from(recruitmentRewards)).toHaveLength(0);
    expect(await db.select().from(staffAudit)).toHaveLength(0);
    await db.execute(sql`DROP TRIGGER reject_recruitment_receipt`);
    expect(await milestone()).toEqual([
      { rank: "GENIN", status: "PAID", reputation: 1 },
    ]);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(1);
  });
  it("retries a rolled-back milestone deadlock without duplicating its credit or receipt", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ role: "CONTENT" })
      .where(eq(userData.userId, "recruiter"));
    let failed = false;
    const client = inTransactions(db, (tx) =>
      interceptExecute(tx, async (statement, run) => {
        if (!failed && sqlText(statement).startsWith("INSERT INTO `StaffAudit`")) {
          failed = true;
          throw new Error("Deadlock found");
        }
        return run();
      }),
    );
    expect(await milestone(client)).toEqual([
      { rank: "GENIN", status: "PAID", reputation: 1 },
    ]);
    expect(failed).toBe(true);
    expect((await recipient())!.reputationPoints).toBe(4);
    expect(await db.select().from(recruitRankMilestone)).toHaveLength(1);
    expect(await listPublicStaffAudit(db, { limit: 50 })).toHaveLength(1);
  });
});
