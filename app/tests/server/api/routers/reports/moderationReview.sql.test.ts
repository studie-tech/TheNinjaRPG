import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  conversation,
  conversationComment,
  moderationReview,
  moderationShadow,
  userData,
  userReport,
  userReportComment,
} from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import { moderationReviewSnapshot } from "@/libs/moderation/review";
import * as moderator from "@/libs/moderator";
import {
  claimModerationShadow,
  insertModerationReview,
  listModerationLabelSummaries,
  listModerationShadowSummaries,
} from "@/queries/moderationReview";
import {
  deleteUserDataForDeleteUserInternal,
  deleteUserReportsForDeleteUserInternal,
} from "@/queries/staff";
import { reportsRouter } from "@/server/api/routers/reports";
import * as budget from "@/server/utils/moderationShadow";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { MODERATION_SHADOW_POLICY } from "@/validators/moderationReview";
import { insertUsers } from "../../../../setup/factories";
import { aroundStatements, failStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const initialFlag = env.MODERATION_SHADOW_ENABLED;
afterEach(() => {
  Object.assign(env, { MODERATION_SHADOW_ENABLED: initialFlag });
  vi.restoreAllMocks();
});
describe("moderation evaluation access", () => {
  it.each(["USER", "CONTENT", "JR_MODERATOR"])(
    "does not disclose case data to %s",
    async (role) => {
      const read = vi.fn();
      const database = {
        query: {
          userData: {
            findFirst: async () => ({ userId: "viewer", role, isBanned: false }),
          },
          userReport: { findFirst: read, findMany: read },
        },
      };
      const caller = callerForDatabase(reportsRouter, "viewer", database as never);
      await expect(caller.getModerationReviewCases({})).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        caller.getModerationReviewCase({ id: "private" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(read).not.toHaveBeenCalled();
    },
  );
  it("rejects signed-out review requests", async () => {
    const caller = callerForDatabase(reportsRouter, "", {} as never);
    await expect(caller.getModerationReviewCases({})).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});

describeWithDatabase("independent moderation review and shadow evaluation", () => {
  beforeEach(async () => {
    const db = await getTestDatabase();
    await resetTables(
      moderationReview,
      moderationShadow,
      conversationComment,
      conversation,
      userReportComment,
      userReport,
      userData,
    );
    await insertUsers([
      { userId: "reviewer", role: "MODERATOR", username: "Independent" },
      { userId: "second", role: "MODERATOR", username: "Second" },
      { userId: "reporter", role: "MODERATOR", username: "Reporter" },
      { userId: "subject", username: "Subject" },
    ]);
    await db.insert(userReport).values({
      id: "case",
      reporterUserId: "reporter",
      reportedUserId: "subject",
      system: "conversation_comment",
      infraction: {
        content: "attributable target content",
        moderationVisibility: "public",
      },
      reason: "Reported behavior",
      aiInterpretation: "original summary",
      status: "REPORT_CLEARED",
      predictedStatus: "OFFICIAL_WARNING",
      predictedAt: new Date(),
      promptVersion: "original-v1",
      predictionModel: "original-model",
    });
    Object.assign(env, { MODERATION_SHADOW_ENABLED: "true" });
    vi.spyOn(budget, "claimModerationShadowBudget").mockResolvedValue(true);
  });
  const caller = async (id = "reviewer") =>
    callerForDatabase(reportsRouter, id, await getTestDatabase());
  const detail = async () =>
    (await (await caller()).getModerationReviewCase({ id: "case" }))!;
  const label = async (id = "reviewer", hash?: string) =>
    (await caller(id)).labelModerationReviewCase({
      id: "case",
      evidenceHash: hash ?? (await detail()).evidenceHash,
      outcome: "VIOLATION",
      rule: "HARASSMENT",
      rationale: "The target is attributable and violates the harassment rule.",
    });
  it.each([true, false])(
    "retains report-time conversation visibility when public=%s",
    async (isPublic) => {
      const db = await getTestDatabase();
      await db.insert(conversation).values({ id: "source", isPublic });
      await db.insert(conversationComment).values({
        id: "source-comment",
        conversationId: "source",
        userId: "subject",
        authorId: "subject",
        content: "Reported conversation content",
      });
      vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
        decision: { createReport: "REPORT_CLEARED", reasoning: "Ordinary content" },
        aiInterpretation: "Conversation content",
      });
      const reason = "Conversation visibility regression report";
      expect(
        (
          await (
            await caller("reporter")
          ).create({
            system: "conversation_comment",
            system_id: "source-comment",
            reported_userId: "subject",
            reason,
          })
        ).success,
      ).toBe(true);
      await db.update(conversation).set({ isPublic: !isPublic });
      const stored = await db.query.userReport.findFirst({
        where: eq(userReport.reason, reason),
      });
      expect(moderationReviewSnapshot(stored!).evidence.visibility).toBe(
        isPublic ? "public" : "private",
      );
    },
  );
  it("records one immutable independent label and leaves sanctions untouched", async () => {
    const saved = await label();
    expect(saved.success).toBe(true);
    expect(saved.change?.review).toEqual(
      (await (await getTestDatabase()).select().from(moderationReview))[0],
    );
    expect((await label()).success).toBe(false);
    const db = await getTestDatabase();
    expect(await db.select().from(moderationReview)).toHaveLength(1);
    expect((await db.select().from(userReport))[0]?.status).toBe("REPORT_CLEARED");
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "subject")))[0]
        ?.isBanned,
    ).toBe(false);
  });
  it("requires recusal by the reporter and prior decision makers", async () => {
    expect(
      await (await caller("reporter")).getModerationReviewCase({ id: "case" }),
    ).toMatchObject({ eligible: false, canRunShadow: true });
    expect(await label("reporter")).toMatchObject({ success: false, reconcile: true });
    const db = await getTestDatabase();
    await db.insert(userReportComment).values({
      id: "decision",
      reportId: "case",
      userId: "reviewer",
      content: "Prior decision",
      decision: "REPORT_CLEARED",
    });
    expect(await detail()).toMatchObject({ eligible: false, canRunShadow: true });
    expect((await label()).success).toBe(false);
    expect((await label("second")).success).toBe(true);
  });
  it("returns shadow permission for escalated cases separately from read access", async () => {
    const db = await getTestDatabase();
    await db
      .update(userReport)
      .set({ status: "BAN_ESCALATED" })
      .where(eq(userReport.id, "case"));
    const restricted = await detail();
    expect(restricted).toMatchObject({ eligible: false, canRunShadow: false });
    expect(
      (
        await (
          await caller()
        ).runModerationShadow({
          id: "case",
          evidenceHash: restricted.evidenceHash,
        })
      ).success,
    ).toBe(false);
    expect(budget.claimModerationShadowBudget).not.toHaveBeenCalled();
    await db
      .update(userData)
      .set({ role: "HEAD_MODERATOR" })
      .where(eq(userData.userId, "second"));
    expect(
      await (await caller("second")).getModerationReviewCase({ id: "case" }),
    ).toMatchObject({ eligible: true, canRunShadow: true });
  });
  it("refuses stale evidence before saving an independent outcome", async () => {
    const hash = (await detail()).evidenceHash;
    await (await getTestDatabase())
      .update(userReport)
      .set({ reason: "Changed report evidence" })
      .where(eq(userReport.id, "case"));
    expect(await label("reviewer", hash)).toMatchObject({
      success: false,
      reconcile: true,
    });
  });
  it("guards the final INSERT against a change after the server read", async () => {
    const db = await getTestDatabase();
    const report = (await db.select().from(userReport))[0]!;
    const { evidenceHash } = moderationReviewSnapshot(report);
    await db
      .update(userReport)
      .set({ status: "UNVIEWED" })
      .where(eq(userReport.id, "case"));
    expect(
      (
        await insertModerationReview(db, report, {
          id: "stale",
          reportId: "case",
          reviewerId: "reviewer",
          evidenceHash,
          policyVersion: MODERATION_SHADOW_POLICY,
          outcome: "VIOLATION",
          rule: "HARASSMENT",
          rationale: "Stale source must not be independently labeled",
        })
      ).rowsAffected,
    ).toBe(0);
  });
  it("admits one model call under concurrent evaluation requests, without punitive writes", async () => {
    const model = vi
      .spyOn(moderator, "generateShadowModerationDecision")
      .mockResolvedValue({
        disposition: "REVIEW",
        rule: "HARASSMENT",
        reasoning: "Targeted attributable abuse",
      });
    const hash = (await detail()).evidenceHash;
    const api = await caller();
    const results = await Promise.all([
      api.runModerationShadow({ id: "case", evidenceHash: hash }),
      api.runModerationShadow({ id: "case", evidenceHash: hash }),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(model).toHaveBeenCalledTimes(1);
    const db = await getTestDatabase();
    expect(await db.select().from(moderationShadow)).toHaveLength(1);
    expect((await db.select().from(userReport))[0]?.status).toBe("REPORT_CLEARED");
    expect(
      (await db.select().from(userData).where(eq(userData.userId, "subject")))[0],
    ).toMatchObject({ isBanned: false, isSilenced: false, isWarned: false });
  });
  it("records a deterministic abstention for account abuse without sending the case to AI", async () => {
    const db = await getTestDatabase();
    await db
      .update(userReport)
      .set({ system: "user_profile" })
      .where(eq(userReport.id, "case"));
    const model = vi.spyOn(moderator, "generateShadowModerationDecision");
    const hash = (await detail()).evidenceHash;
    expect(
      (await (await caller()).runModerationShadow({ id: "case", evidenceHash: hash }))
        .success,
    ).toBe(true);
    expect(model).not.toHaveBeenCalled();
    expect((await db.select().from(moderationShadow))[0]).toMatchObject({
      disposition: "ABSTAIN",
      model: "deterministic-evidence-gate",
      state: "COMPLETE",
    });
  });
  it("keeps full rationale in detail while returning compact cohort shadow state", async () => {
    const api = await caller();
    await label();
    vi.spyOn(moderator, "generateShadowModerationDecision").mockResolvedValue({
      disposition: "REVIEW",
      rule: "HARASSMENT",
      reasoning: "r".repeat(4000),
    });
    const result = await api.runModerationShadow({
      id: "case",
      evidenceHash: (await detail()).evidenceHash,
    });
    expect(result.change?.shadow).toEqual(
      (await (await getTestDatabase()).select().from(moderationShadow))[0],
    );
    const cohort = await api.getModerationReviewCases({ category: "all" });
    expect(cohort.cases[0]?.shadow).toEqual({ state: "COMPLETE" });
    expect(cohort.evaluation).toMatchObject({ supportedReview: 1, evaluated: 1 });
    const full = await detail();
    const db = await getTestDatabase();
    const storedReview = (await db.select().from(moderationReview))[0]!;
    const storedShadow = (await db.select().from(moderationShadow))[0]!;
    await db.insert(moderationReview).values([
      {
        ...storedReview,
        id: "old-evidence-label",
        reviewerId: "second",
        evidenceHash: "b".repeat(64),
      },
      { ...storedReview, id: "old-policy-label", policyVersion: "old-policy" },
    ]);
    await db.insert(moderationShadow).values([
      { ...storedShadow, id: "old-evidence-shadow", evidenceHash: "b".repeat(64) },
      { ...storedShadow, id: "old-policy-shadow", policyVersion: "old-policy" },
      { ...storedShadow, id: "old-model-shadow", model: "retired-model" },
    ]);
    const selection = [
      { id: full.id, evidenceHash: full.evidenceHash, shadowModel: full.shadowModel },
    ];
    const [labels, shadows] = await Promise.all([
      listModerationLabelSummaries(db, selection),
      listModerationShadowSummaries(db, selection),
    ]);
    expect(labels).toHaveLength(1);
    expect(shadows).toHaveLength(1);
    expect(labels[0]).not.toHaveProperty("rationale");
    expect(shadows[0]).not.toHaveProperty("reasoning");
    expect(full.shadows[0]?.reasoning).toHaveLength(4000);
    expect(full.labels[0]?.rationale).toContain("harassment rule");
  });

  it.each([1, 3])(
    "retains one generated decision across %s failed completion writes",
    async (failures) => {
      const db = await getTestDatabase();
      const model = vi
        .spyOn(moderator, "generateShadowModerationDecision")
        .mockResolvedValue({
          disposition: "REVIEW",
          rule: "HARASSMENT",
          reasoning: "One valid generated decision",
        });
      const api = callerForDatabase(
        reportsRouter,
        "reviewer",
        failStatements(db, moderationShadow, failures, { operations: ["update"] }),
      );
      const result = await api.runModerationShadow({
        id: "case",
        evidenceHash: (await detail()).evidenceHash,
      });
      expect(model).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject(
        failures === 1
          ? {
              success: true,
              change: {
                shadow: {
                  state: "COMPLETE",
                  reasoning: "One valid generated decision",
                },
              },
            }
          : { success: false, reconcile: true },
      );
      const rows = await db.select().from(moderationShadow);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.state).toBe(failures === 1 ? "COMPLETE" : "PENDING");
      expect(rows[0]?.state).not.toBe("ERROR");
    },
  );
  it("reconciles an ambiguous committed completion without overwriting its decision", async () => {
    const db = await getTestDatabase();
    const model = vi
      .spyOn(moderator, "generateShadowModerationDecision")
      .mockResolvedValue({
        disposition: "CLEAR",
        rule: "NONE",
        reasoning: "One committed decision",
      });
    let lost = false;
    const client = aroundStatements(
      db,
      moderationShadow,
      async (run) => {
        const result = await run();
        if (!lost) {
          lost = true;
          throw new Error("Response lost after commit");
        }
        return result;
      },
      { operations: ["update"] },
    );
    const api = callerForDatabase(reportsRouter, "reviewer", client);
    expect(
      await api.runModerationShadow({
        id: "case",
        evidenceHash: (await detail()).evidenceHash,
      }),
    ).toMatchObject({ success: false, reconcile: true });
    expect(model).toHaveBeenCalledTimes(1);
    expect((await db.select().from(moderationShadow))[0]).toMatchObject({
      state: "COMPLETE",
      disposition: "CLEAR",
      reasoning: "One committed decision",
    });
  });
  it.each(["report", "reviewer"])(
    "serializes evaluation admissions with final %s cleanup",
    async (source) => {
      const db = await getTestDatabase();
      const report = (await db.select().from(userReport))[0]!;
      const evidenceHash = moderationReviewSnapshot(report).evidenceHash;
      const review = {
        id: "late-review",
        reportId: report.id,
        reviewerId: "reviewer",
        evidenceHash,
        policyVersion: MODERATION_SHADOW_POLICY,
        outcome: "VIOLATION",
        rule: "HARASSMENT",
        rationale: "An admitted review must be removed with its source",
      } as const;
      const shadow = {
        id: "late-shadow",
        reportId: report.id,
        requestedById: "reviewer",
        evidenceHash,
        policyVersion: MODERATION_SHADOW_POLICY,
        model: "model",
      };
      const cleanup = () =>
        source === "report"
          ? deleteUserReportsForDeleteUserInternal(db, "subject")
          : deleteUserDataForDeleteUserInternal(db, "reviewer");
      // Both statement orders must converge: admitted children go with the source,
      // and admissions after the source disappears have no matching source row.
      await Promise.all([
        insertModerationReview(db, report, review),
        claimModerationShadow(db, report, shadow),
      ]);
      const racingReport = { ...report, id: "racing-case" };
      await db.insert(userReport).values(racingReport);
      const racingHash = moderationReviewSnapshot(racingReport).evidenceHash;
      await insertModerationReview(db, report, {
        ...review,
        id: "other-reviewer",
        reviewerId: "second",
      });
      await Promise.all([
        retryOnDeadlock(async () => await cleanup()),
        retryOnDeadlock(() =>
          insertModerationReview(db, racingReport, {
            ...review,
            id: "concurrent-review",
            reportId: racingReport.id,
            evidenceHash: racingHash,
          }),
        ),
        retryOnDeadlock(() =>
          claimModerationShadow(db, racingReport, {
            ...shadow,
            id: "concurrent-shadow",
            reportId: racingReport.id,
            evidenceHash: racingHash,
          }),
        ),
      ]);
      expect((await insertModerationReview(db, report, review)).rowsAffected).toBe(0);
      expect((await claimModerationShadow(db, report, shadow)).rowsAffected).toBe(0);
      const labels = await db.select().from(moderationReview);
      const shadows = await db.select().from(moderationShadow);
      if (source === "report") {
        expect(labels).toHaveLength(0);
        expect(shadows).toHaveLength(0);
      } else {
        expect(labels.some((row) => row.reviewerId === "reviewer")).toBe(false);
        expect(shadows).toHaveLength(0);
        expect(labels).toHaveLength(1);
      }
    },
  );

  it("fails closed when the pilot is disabled or its shared allowance is exhausted", async () => {
    const model = vi.spyOn(moderator, "generateShadowModerationDecision");
    const hash = (await detail()).evidenceHash;
    Object.assign(env, { MODERATION_SHADOW_ENABLED: "false" });
    expect(
      (await (await caller()).runModerationShadow({ id: "case", evidenceHash: hash }))
        .success,
    ).toBe(false);
    Object.assign(env, { MODERATION_SHADOW_ENABLED: "true" });
    vi.spyOn(budget, "claimModerationShadowBudget").mockResolvedValue(false);
    expect(
      (await (await caller()).runModerationShadow({ id: "case", evidenceHash: hash }))
        .success,
    ).toBe(false);
    expect(model).not.toHaveBeenCalled();
    expect(
      await (await getTestDatabase()).select().from(moderationShadow),
    ).toHaveLength(0);
  });
  it("retains failed attempts and does not infer a clear result or charge twice", async () => {
    const model = vi
      .spyOn(moderator, "generateShadowModerationDecision")
      .mockRejectedValue(new Error("provider unavailable"));
    const hash = (await detail()).evidenceHash;
    const api = await caller();
    expect(
      await api.runModerationShadow({ id: "case", evidenceHash: hash }),
    ).toMatchObject({
      success: false,
      change: { shadow: { state: "ERROR", disposition: null } },
      reconcile: false,
    });
    expect(
      await api.runModerationShadow({ id: "case", evidenceHash: hash }),
    ).toMatchObject({ success: false, reconcile: true });
    expect(model).toHaveBeenCalledTimes(1);
    expect(
      (await (await getTestDatabase()).select().from(moderationShadow))[0],
    ).toMatchObject({ state: "ERROR", disposition: null });
  });
});
