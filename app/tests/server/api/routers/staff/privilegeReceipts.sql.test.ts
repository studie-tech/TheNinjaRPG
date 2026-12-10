import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  actionLog,
  bloodline,
  bloodlineRolls,
  forumAudit,
  forumGrant,
  jutsu,
  jutsuReskin,
  linkPromotion,
  quest,
  questHistory,
  staffAudit,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import * as moderator from "@/libs/moderator";
import {
  listPublicStaffAudit,
  listPublicStaffAuditSubjects,
} from "@/queries/staffAudit";
import { bloodlineRouter } from "@/server/api/routers/bloodline";
import { forumRouter } from "@/server/api/routers/forum";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { linkPromotionRouter } from "@/server/api/routers/linkpromotion";
import { questsRouter } from "@/server/api/routers/quests";
import {
  insertJutsus,
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../../setup/factories";
import {
  beforeStatements,
  beforeTransaction,
  failStatements,
  inTransactions,
  oneStatementPerTransaction,
} from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/** Privileged variable-row changes retain receipts only when every required write commits. */
describeWithDatabase("staff privilege receipt atomicity", () => {
  beforeEach(async () => {
    await resetTables(
      staffAudit,
      linkPromotion,
      actionLog,
      bloodlineRolls,
      bloodline,
      questHistory,
      quest,
      forumAudit,
      forumGrant,
      jutsuReskin,
      userJutsu,
      jutsu,
      userData,
    );
    await insertUsers([
      { userId: "privilege-staff", username: "PrivilegeStaff", role: "OWNER" },
      {
        userId: "privilege-player",
        username: "PrivilegePlayer",
        questData: [
          { id: "support-quest", startAt: "2026-01-01T00:00:00.000Z", goals: [] },
        ],
      },
    ]);
    vi.spyOn(moderator, "validateUserUpdateReason").mockResolvedValue({
      allowUpdate: true,
      comment: "",
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("publishes a quest-history reset to the actual recipient without exposing support evidence", async () => {
    const db = await getTestDatabase();
    await insertQuests([{ id: "support-quest", questType: "special" }]);
    await insertQuestHistory([
      {
        id: "support-attempt",
        questId: "support-quest",
        userId: "privilege-player",
        questType: "special",
        completed: 1,
        endAt: new Date(),
      },
    ]);
    const serial = oneStatementPerTransaction(db);
    const result = await callerForDatabase(
      questsRouter,
      "privilege-staff",
      serial.client,
    ).deleteUserQuest({ userId: "privilege-player", questId: "support-quest" });
    expect(result.success).toBe(true);
    expect(serial.overlaps).toEqual([]);
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
    const [receipt] = await listPublicStaffAudit(db, {
      participantId: "privilege-player",
      limit: 10,
    });
    expect(receipt).toMatchObject({
      kind: "QUEST_HISTORY_RESET",
      targetId: "privilege-player",
      sourceId: "support-quest",
      appliedAt: expect.any(Date),
    });
    expect(receipt).not.toHaveProperty("privateReason");
  });

  it("rolls back the tracker and receipt when quest-history deletion fails", async () => {
    const db = await getTestDatabase();
    await insertQuests([{ id: "support-quest", questType: "special" }]);
    await insertQuestHistory([
      {
        id: "support-attempt",
        questId: "support-quest",
        userId: "privilege-player",
        questType: "special",
        completed: 1,
        endAt: new Date(),
      },
    ]);
    const failed = inTransactions(db, (tx) => failStatements(tx, questHistory));
    await expect(
      callerForDatabase(questsRouter, "privilege-staff", failed).deleteUserQuest({
        userId: "privilege-player",
        questId: "support-quest",
      }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await db.query.questHistory.findMany()).toHaveLength(1);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
    expect(
      (
        await db.query.userData.findFirst({
          where: eq(userData.userId, "privilege-player"),
        })
      )?.questData,
    ).toEqual([
      { id: "support-quest", startAt: "2026-01-01T00:00:00.000Z", goals: [] },
    ]);
  });

  it.each([
    { failRetention: false, hidden: false },
    { failRetention: false, hidden: true },
    { failRetention: true, hidden: false },
  ])(
    "keeps pool removal and natural-roll retention atomic (%p)",
    async ({ failRetention, hidden }) => {
      const db = await getTestDatabase();
      await db.insert(bloodline).values({
        id: "support-line",
        name: "Support line",
        hidden,
        rank: "D",
        description: "Fixture",
        image: "",
        effects: [],
      });
      await db.insert(bloodlineRolls).values([
        {
          id: "support-natural",
          userId: "privilege-player",
          bloodlineId: "support-line",
          type: "NATURAL",
        },
        {
          id: "support-direct",
          userId: "privilege-player",
          bloodlineId: "support-line",
          type: "DIRECT",
        },
      ]);
      const serial = oneStatementPerTransaction(
        inTransactions(db, (tx) =>
          failRetention
            ? failStatements(tx, bloodlineRolls, 1, { operations: ["update"] })
            : tx,
        ),
      );
      const removal = callerForDatabase(
        bloodlineRouter,
        "privilege-staff",
        serial.client,
      ).removeBloodlineFromPool({
        userId: "privilege-player",
        bloodlineId: "support-line",
        reason: "Correct a support ownership grant",
      });
      if (failRetention) {
        await expect(removal).rejects.toThrow("Statement failed on purpose");
        expect(await db.query.bloodlineRolls.findMany()).toHaveLength(2);
        expect(await db.query.staffAudit.findMany()).toHaveLength(0);
        expect(await db.query.actionLog.findMany()).toHaveLength(0);
        expect(serial.overlaps).toEqual([]);
        return;
      }
      const result = await removal;
      expect(result.success).toBe(true);
      expect(serial.overlaps).toEqual([]);
      expect(await db.query.bloodlineRolls.findMany()).toEqual([
        expect.objectContaining({ id: "support-natural", bloodlineId: null }),
      ]);
      if (hidden) {
        const receipt = await db.query.staffAudit.findFirst();
        expect(receipt?.sourceId).toMatch(/^[a-f0-9]{64}$/);
        expect(
          JSON.stringify({ sourceId: receipt?.sourceId, assets: receipt?.assets }),
        ).not.toMatch(/support-line|Support line/);
      }
      expect(await db.query.staffAudit.findFirst()).toMatchObject({
        targetId: "privilege-player",
        isPublic: true,
        appliedAt: expect.any(Date),
        assets: [
          {
            type: "bloodline",
            operation: "remove",
            ...(hidden
              ? { definitionId: expect.stringMatching(/^[a-f0-9]{64}$/) }
              : { definitionId: "support-line", name: "Support line" }),
            instanceId: null,
            quantity: 1,
          },
        ],
      });
    },
  );

  it("rejects a free reskin when its definition becomes hidden before delivery", async () => {
    const db = await getTestDatabase();
    await insertJutsus([{ id: "support-jutsu", hidden: false }]);
    await db.insert(userJutsu).values({
      id: "support-owned-jutsu",
      userId: "privilege-staff",
      jutsuId: "support-jutsu",
    });
    const racing = beforeTransaction(db, async () => {
      await db.update(jutsu).set({ hidden: true }).where(eq(jutsu.id, "support-jutsu"));
    });
    const result = await callerForDatabase(
      jutsuRouter,
      "privilege-staff",
      racing,
    ).createReskin({
      jutsuId: "support-jutsu",
      name: "Support reskin",
      description: "Fixture",
      battleDescription: "Fixture",
    });
    expect(result.success).toBe(false);
    expect(await db.query.jutsuReskin.findMany()).toHaveLength(0);
    expect((await db.query.userJutsu.findFirst())?.reskinId).toBeNull();
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it("rolls back a free reskin and attachment if its receipt cannot finish", async () => {
    const db = await getTestDatabase();
    await insertJutsus([{ id: "support-jutsu" }]);
    await db.insert(userJutsu).values({
      id: "support-owned-jutsu",
      userId: "privilege-staff",
      jutsuId: "support-jutsu",
    });
    const failed = inTransactions(db, (tx) =>
      failStatements(tx, staffAudit, 1, { operations: ["update"] }),
    );
    await expect(
      callerForDatabase(jutsuRouter, "privilege-staff", failed).createReskin({
        jutsuId: "support-jutsu",
        name: "Support reskin",
        description: "Fixture",
        battleDescription: "Fixture",
      }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await db.query.jutsuReskin.findMany()).toHaveLength(0);
    expect((await db.query.userJutsu.findFirst())?.reskinId).toBeNull();
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });

  it("rolls back a forum capability grant when its retained evidence fails", async () => {
    const db = await getTestDatabase();
    const failed = inTransactions(db, (tx) => failStatements(tx, forumAudit));
    await expect(
      callerForDatabase(forumRouter, "privilege-staff", failed).saveGrant({
        userId: "privilege-player",
        scope: "GLOBAL",
        scopeId: "*",
        permissions: ["manage"],
        denies: [],
        reason: "Approved forum administration",
      }),
    ).rejects.toThrow("Statement failed on purpose");
    expect(await db.query.forumGrant.findMany()).toHaveLength(0);
    expect(await db.query.staffAudit.findMany()).toHaveLength(0);
  });
  it("keeps delegated USER forum administrators and their grants publicly discoverable", async () => {
    const db = await getTestDatabase();
    await db.insert(forumGrant).values({
      id: "delegated-administrator",
      userId: "privilege-player",
      scope: "GLOBAL",
      scopeId: "*",
      permissions: ["manage"],
      denies: [],
    });
    await insertUsers([
      { userId: "delegated-recipient", username: "DelegatedRecipient" },
    ]);
    const input = {
      userId: "delegated-recipient",
      scope: "GLOBAL" as const,
      scopeId: "*",
      permissions: ["manage" as const],
      denies: [],
      reason: "Delegate forum administration",
    };
    const api = callerForDatabase(forumRouter, "privilege-player", db);
    expect((await api.saveGrant(input)).success).toBe(true);
    const grant = (await db.query.forumGrant.findMany()).find(
      (row) => row.userId === input.userId,
    );
    if (!grant) throw new Error("Expected delivered forum grant");
    expect(
      (await api.saveGrant({ ...input, id: grant.id, remove: true })).success,
    ).toBe(true);
    expect(
      (await db.query.userData.findMany())
        .filter((row) => ["privilege-player", input.userId].includes(row.userId))
        .every((row) => row.staffAuditTracked),
    ).toBe(true);
    const receipts = await listPublicStaffAudit(db, {
      participantId: input.userId,
      limit: 10,
    });
    expect(receipts).toHaveLength(2);
    expect(
      receipts.every(
        (row) => row.kind === "FORUM_PERMISSION" && row.actorRole === "USER",
      ),
    ).toBe(true);
    expect((await listPublicStaffAuditSubjects(db)).map((row) => row.userId)).toEqual([
      "delegated-recipient",
      "privilege-player",
    ]);
  });

  it("does not grant link reputation or publish a receipt after the actor is retired", async () => {
    const db = await getTestDatabase();
    await db.insert(linkPromotion).values({
      id: "support-link",
      userId: "privilege-player",
      url: "https://example.com/public-post",
    });
    const before = (
      await db.query.userData.findFirst({
        where: eq(userData.userId, "privilege-player"),
      })
    )?.reputationPoints;
    const retired = beforeStatements(db, linkPromotion, [
      async () => {
        await db.delete(userData).where(eq(userData.userId, "privilege-staff"));
      },
    ]);
    const result = await callerForDatabase(
      linkPromotionRouter,
      "privilege-staff",
      retired,
    ).reviewLinkPromotion({ id: "support-link", points: 50 });
    expect(result.success).toBe(false);
    expect((await db.query.linkPromotion.findFirst())?.reviewed).toBe(false);
    expect(
      (
        await db.query.userData.findFirst({
          where: eq(userData.userId, "privilege-player"),
        })
      )?.reputationPoints,
    ).toBe(before);
    expect(
      await listPublicStaffAudit(db, { participantId: "privilege-player", limit: 10 }),
    ).toHaveLength(0);
  });
});
