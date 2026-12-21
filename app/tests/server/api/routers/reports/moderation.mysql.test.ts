import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import * as ai from "ai";
import { eq, sql } from "drizzle-orm";
import { Moderations } from "openai/resources/moderations";
import { GET as runIndexer } from "@/app/api/indexer/route";
import {
  MODERATION_BATTLE_ACTION_LIMIT,
  MODERATION_PROMPT_VERSION,
  OPENAI_MODERATION_MODEL,
  TERR_BOT_ID,
} from "@/drizzle/constants";
import {
  automatedModeration,
  battleAction,
  battleHistory,
  conceptImage,
  conversation,
  conversationComment,
  forumBoard,
  forumGrant,
  forumPost,
  forumSection,
  forumThread,
  moderationScan,
  parentalControl,
  supportTicket,
  user2conversation,
  userData,
  userNindo,
  userReport,
  userReportComment,
} from "@/drizzle/schema";
import * as gameSettings from "@/libs/gamesettings";
import { buildModerationEvidence } from "@/libs/moderation/evidence";
import { AUTOMATED_REPORT_REASON } from "@/libs/moderation/reportPrivacy";
import * as reportSearch from "@/libs/moderation/reportSearch";
import { loadBattleModerationEvidence } from "@/libs/moderation/sources";
import * as moderator from "@/libs/moderator";
import {
  selectUserReportForGetRelatedReports2,
  updateUserReportForCreate,
  updateUserReportReassessment,
} from "@/queries/reports";
import { forumRouter } from "@/routers/forum";
import { commentsRouter } from "@/server/api/routers/comments";
import { reportsRouter } from "@/server/api/routers/reports";
import { afterTasks } from "../../../../setup/after";
import { insertUsers } from "../../../../setup/factories";
import { unflaggedModeration } from "../../../../setup/moderation";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import { resetServerModuleStubs, stubCronAuth } from "../../../../setup/serverModules";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const reportInput = {
  system: "forum_comment" as const,
  system_id: "target-post",
  reported_userId: "target",
  reason: "Reporter allegation, separate from the post.",
};

describeWithDatabase("moderation report evidence and dashboard", () => {
  beforeEach(async () => {
    const db = await getTestDatabase();
    await resetTables(
      supportTicket,
      parentalControl,
      userReportComment,
      automatedModeration,
      conversationComment,
      user2conversation,
      conversation,
      userNindo,
      conceptImage,
      supportTicket,
      userReportComment,
      battleAction,
      battleHistory,
      moderationScan,
      userReport,
      forumGrant,
      forumPost,
      forumThread,
      forumBoard,
      forumSection,
      userData,
    );
    await insertUsers([
      { userId: "reporter" },
      { userId: "target" },
      { userId: "staff", role: "MODERATOR" },
    ]);
    await db
      .insert(forumSection)
      .values({ id: "section", name: "General", summary: "", policy: {} });
    await db
      .insert(forumBoard)
      .values({ id: "board", name: "Discussion", summary: "", sectionId: "section" });
    await db.insert(forumThread).values({
      id: "thread",
      boardId: "board",
      title: "Discussion",
      userId: "target",
    });
    await db.insert(forumPost).values([
      {
        id: "context-post",
        threadId: "thread",
        userId: "reporter",
        authorId: "staff",
        content: "Earlier conversation",
        createdAt: new Date(Date.now() - 60_000),
      },
      {
        id: "target-post",
        threadId: "thread",
        userId: "target",
        authorId: "target",
        content: "The actual reported message",
        createdAt: new Date(Date.now() - 30_000),
      },
    ]);
  });
  afterEach(() => {
    resetServerModuleStubs();
    vi.restoreAllMocks();
  });

  it("passes source evidence and full context, then stores an original prediction", async () => {
    const db = await getTestDatabase();
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Ordinary conversation",
      },
      aiInterpretation: "Source summary",
    });
    expect(
      (await callerForDatabase(reportsRouter, "reporter", db).create(reportInput))
        .success,
    ).toBe(true);
    const evidence = decide.mock.calls[0]![1];
    expect(evidence.target.content).toBe("The actual reported message");
    expect(evidence.reporterAllegation).toBe(reportInput.reason);
    expect(evidence.conversation[0]?.content).toBe("Earlier conversation");
    expect(evidence.conversation[0]?.authorId).toBe("staff");
    expect(evidence.conversation[0]?.displayedSpeakerId).toBe("reporter");
    const stored = await db.query.userReport.findFirst();
    expect(stored?.predictedAt).toBeInstanceOf(Date);
    expect(stored?.predictionModel).toBe(OPENAI_MODERATION_MODEL);
    expect(stored?.promptVersion).toBe(MODERATION_PROMPT_VERSION);
    expect(decide.mock.calls[0]![2]?.excludeReportId).toBe(stored?.id);
    expect(stored?.infraction).toMatchObject({ id: "target-post", threadId: "thread" });
    expect(stored?.infraction).not.toHaveProperty("thread");
    const staff = callerForDatabase(reportsRouter, "staff", db);
    const feed = await staff.getAll({ limit: 20 });
    expect(feed.data[0]?.UserReport.infraction).not.toHaveProperty(
      "moderationEvidence",
    );
    expect((await staff.get({ id: stored!.id }))?.report.infraction).toHaveProperty(
      "moderationEvidence.version",
      MODERATION_PROMPT_VERSION,
    );
  });

  it("withholds private investigation context from players and ordinary moderators while retaining source evidence", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "investigator", username: "Investigator", role: "HEAD_MODERATOR" },
      { userId: TERR_BOT_ID, username: "TerrBot" },
    ]);
    await db
      .update(userData)
      .set({ isWarned: true })
      .where(eq(userData.userId, "target"));
    const privateContext = {
      relatedAccounts: [{ accountId: "private-associated-account" }],
    };
    const assessment = "Private investigation reasoning";
    await db.insert(userReport).values({
      id: "private-investigation",
      reporterUserId: TERR_BOT_ID,
      reportedUserId: "target",
      system: "forumPost",
      status: "OFFICIAL_WARNING",
      reason: AUTOMATED_REPORT_REASON,
      aiInterpretation: "Source-only summary",
      infraction: {
        content: "Primary evidence",
        moderationEvidence: {
          version: MODERATION_PROMPT_VERSION,
          accountContext: privateContext,
        },
        moderationDecision: {
          outcome: "OFFICIAL_WARNING",
          reasoning: assessment,
          missingEvidence: [],
        },
      },
    });
    const relatedPreview = await selectUserReportForGetRelatedReports2(
      db,
      sql<number>`1`,
      eq(userReport.id, "private-investigation"),
    );
    expect(JSON.stringify(relatedPreview)).not.toContain(assessment);
    expect(JSON.stringify(relatedPreview)).not.toContain("private-associated-account");
    const subject = callerForDatabase(reportsRouter, "target", db);
    const ordinary = callerForDatabase(reportsRouter, "staff", db);
    for (const result of [
      (await subject.get({ id: "private-investigation" }))?.report,
      await subject.getBan(),
      (await ordinary.get({ id: "private-investigation" }))?.report,
    ]) {
      expect(result?.infraction).toHaveProperty(
        "moderationEvidence.version",
        MODERATION_PROMPT_VERSION,
      );
      expect(result?.reason).toBe(AUTOMATED_REPORT_REASON);
      expect(JSON.stringify(result)).not.toContain("private-associated-account");
      expect(JSON.stringify(result)).not.toContain(assessment);
    }
    const investigator = callerForDatabase(reportsRouter, "investigator", db);
    for (const caller of [ordinary, investigator]) {
      expect(await caller.getUserReports({ userId: "target" })).toEqual([
        {
          id: "private-investigation",
          system: "forumPost",
          reason: AUTOMATED_REPORT_REASON,
          status: "OFFICIAL_WARNING",
          reporterUser: { username: "TerrBot", avatar: null },
        },
      ]);
    }
    const detail = await investigator.get({ id: "private-investigation" });
    expect(detail?.report.infraction).toHaveProperty(
      "moderationDecision.reasoning",
      assessment,
    );
    expect(detail?.report.infraction).toHaveProperty(
      "moderationEvidence.accountContext",
      privateContext,
    );
    for (const caller of [subject, ordinary, investigator]) {
      const feed = await caller.getAll({ limit: 20 });
      expect(JSON.stringify(feed)).not.toContain(assessment);
      expect(JSON.stringify(feed)).not.toContain("private-associated-account");
    }
    // Investigation permission cannot expose another account's data when reviewing one's own case.
    await db
      .update(userData)
      .set({ role: "HEAD_MODERATOR" })
      .where(eq(userData.userId, "target"));
    expect(
      JSON.stringify(await subject.get({ id: "private-investigation" })),
    ).not.toContain("private-associated-account");
  });

  it("queues insufficient evidence for human investigation without recording a clear or applying sanctions", async () => {
    const db = await getTestDatabase();
    const gate = unflaggedModeration();
    gate.results[0]!.flagged = true;
    vi.spyOn(Moderations.prototype, "create").mockResolvedValue(gate);
    vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "INSUFFICIENT_EVIDENCE",
        reasoning: "Ownership and original ban timing need verification",
        missingEvidence: ["Verify the original owner during the active ban"],
      },
      aiInterpretation: "Reported allegation",
    });
    await moderator.moderateContent(db, {
      userId: "target",
      relationType: "forumPost",
      relationId: "target-post",
      contextId: "thread",
      content: "An allegation needing investigation",
    });
    const stored = await db.query.userReport.findFirst();
    expect(stored?.status).toBe("UNVIEWED");
    expect(stored?.predictedStatus).toBeNull();
    expect(stored?.predictedAt).toBeInstanceOf(Date);
    expect(stored?.infraction).toHaveProperty(
      "moderationDecision.outcome",
      "INSUFFICIENT_EVIDENCE",
    );
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "target"),
    });
    expect(user?.isBanned || user?.isSilenced || user?.isWarned).toBe(false);
    const stats = await callerForDatabase(
      reportsRouter,
      "staff",
      db,
    ).getModBotPerformance({ days: 7, interval: "daily", surface: "all" });
    expect(stats.summary.insufficientEvidence).toBe(1);
    expect(stats.summary.evaluated).toBe(0);
  });

  it("reassesses a subject reply using the explanation while preserving the original prediction and staff outcome", async () => {
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected HTTP request in report reply test",
    });
    const db = await getTestDatabase();
    const decide = vi
      .spyOn(moderator, "generateModerationDecision")
      .mockResolvedValueOnce({
        decision: {
          outcome: "OFFICIAL_WARNING",
          reasoning: "Initial allegation",
          missingEvidence: [],
        },
        aiInterpretation: "Source summary",
      })
      .mockResolvedValueOnce({
        decision: {
          outcome: "REPORT_CLEARED",
          reasoning: "The supplied explanation clarifies the quotation",
          missingEvidence: [],
        },
        aiInterpretation: "Source summary",
      });
    await callerForDatabase(reportsRouter, "reporter", db).create(reportInput);
    const original = await db.query.userReport.findFirst();
    await callerForDatabase(commentsRouter, "target", db).createReportComment({
      object_id: original!.id,
      banTime: 1,
      banTimeUnit: "hours",
      comment:
        "This sentence quotes what another player said; please check the attribution.",
    });
    const saved = await db.query.userReport.findFirst();
    expect(saved?.status).toBe("UNVIEWED");
    expect(saved?.predictedStatus).toBe("OFFICIAL_WARNING");
    expect(saved?.predictedAt).toEqual(original?.predictedAt);
    expect(saved?.infraction).toHaveProperty(
      "moderationDecision.outcome",
      "OFFICIAL_WARNING",
    );
    expect(saved?.infraction).toHaveProperty(
      "moderationReview.decision.outcome",
      "REPORT_CLEARED",
    );
    expect(
      decide.mock.calls[1]?.[1].accountContext?.exculpatoryContext?.responses[0]
        ?.excerpt.text,
    ).toContain("please check the attribution");
    expect(decide.mock.calls[1]?.[1].sourceObservedAt).toBe(
      (original!.infraction as { moderationEvidence: { observedAt: string } })
        .moderationEvidence.observedAt,
    );
    const publicReport = (
      await callerForDatabase(reportsRouter, "target", db).get({ id: saved!.id })
    )?.report;
    expect(publicReport?.infraction).not.toHaveProperty("moderationReview");
    expect(publicReport?.infraction).toHaveProperty(
      "moderationOutcome",
      "REPORT_CLEARED",
    );
  });

  it("includes a formal ban appeal without letting an AI review lift the existing sanction", async () => {
    const db = await getTestDatabase();
    const now = new Date();
    await db
      .update(userData)
      .set({ isBanned: true })
      .where(eq(userData.userId, "target"));
    await db.insert(userReport).values({
      id: "appealed-ban",
      reporterUserId: "staff",
      reportedUserId: "target",
      system: "forumPost",
      infraction: { content: "The original reported message" },
      reason: "Staff decision",
      aiInterpretation: "Original summary",
      status: "BAN_ACTIVATED",
      banEnd: new Date(+now + 86400_000),
      predictedStatus: "BAN_ACTIVATED",
      predictedAt: now,
    });
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        reasoning: "The appeal raises a material attribution issue",
        missingEvidence: [],
      },
      aiInterpretation: "Source summary",
    });
    expect(
      (
        await callerForDatabase(reportsRouter, "target", db).escalate({
          object_id: "appealed-ban",
          comment:
            "The threat was quoted from someone else; please inspect the original attribution.",
          banTime: 1,
          banTimeUnit: "hours",
        })
      ).success,
    ).toBe(true);
    expect(
      decide.mock.calls[0]?.[1].accountContext?.exculpatoryContext?.responses[0],
    ).toMatchObject({ author: "subject", decision: "BAN_ESCALATED" });
    const saved = await db.query.userReport.findFirst({
      where: eq(userReport.id, "appealed-ban"),
    });
    expect(saved?.status).toBe("BAN_ESCALATED");
    expect(saved?.predictedStatus).toBe("BAN_ACTIVATED");
    expect(saved?.infraction).toHaveProperty(
      "moderationReview.decision.outcome",
      "REPORT_CLEARED",
    );
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "target") }))
        ?.isBanned,
    ).toBe(true);
  });

  it("retains a subject's explanation and original prediction if reassessment fails", async () => {
    stubRateLimitTransport({
      unexpectedRequestMessage: "Unexpected HTTP request in report reply test",
    });
    const db = await getTestDatabase();
    vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    vi.spyOn(Sentry, "flush").mockResolvedValue(true);
    vi.spyOn(moderator, "generateModerationDecision")
      .mockResolvedValueOnce({
        decision: {
          outcome: "OFFICIAL_WARNING",
          reasoning: "Initial prediction",
          missingEvidence: [],
        },
        aiInterpretation: "Summary",
      })
      .mockRejectedValueOnce(new Error("Provider unavailable"));
    await callerForDatabase(reportsRouter, "reporter", db).create(reportInput);
    const original = await db.query.userReport.findFirst();
    expect(
      (
        await callerForDatabase(commentsRouter, "target", db).createReportComment({
          object_id: original!.id,
          comment: "Please consider my explanation of the quotation.",
          banTime: 1,
          banTimeUnit: "hours",
        })
      ).success,
    ).toBe(true);
    expect((await db.query.userReportComment.findFirst())?.content).toContain(
      "Please consider my explanation",
    );
    const saved = await db.query.userReport.findFirst();
    expect(saved?.predictedStatus).toBe("OFFICIAL_WARNING");
    expect(saved?.infraction).not.toHaveProperty("moderationReview");
    expect(saved?.status).toBe("UNVIEWED");
  });

  it("preserves a newer reassessment when the original prediction finishes late and rejects stale review writes", async () => {
    const db = await getTestDatabase();
    const updatedAt = new Date(Date.now() - 10_000);
    await db.insert(userReport).values({
      id: "review-race",
      reporterUserId: "reporter",
      reportedUserId: "target",
      system: "forumPost",
      reason: "Allegation",
      aiInterpretation: "",
      infraction: { content: "Primary source" },
      updatedAt,
    });
    const evidence = buildModerationEvidence({
      system: "forumPost",
      infraction: { content: "Primary source" },
      reportedUserId: "target",
    });
    const newer = {
      observedAt: new Date().toISOString(),
      evidence,
      decision: {
        outcome: "REPORT_CLEARED" as const,
        reasoning: "New explanation",
        missingEvidence: [],
      },
    };
    await updateUserReportReassessment(db, { id: "review-race", updatedAt }, newer);
    await updateUserReportForCreate(
      db,
      {
        evidence,
        aiInterpretation: "Original summary",
        decision: {
          outcome: "OFFICIAL_WARNING",
          reasoning: "Initial interpretation",
          missingEvidence: [],
        },
      },
      "review-race",
    );
    const stored = await db.query.userReport.findFirst({
      where: eq(userReport.id, "review-race"),
    });
    expect(stored?.predictedStatus).toBe("OFFICIAL_WARNING");
    expect(stored?.infraction).toHaveProperty("moderationOutcome", "REPORT_CLEARED");
    const stale = await updateUserReportReassessment(
      db,
      { id: "review-race", updatedAt },
      {
        ...newer,
        observedAt: updatedAt.toISOString(),
        decision: {
          outcome: "BAN_ACTIVATED",
          reasoning: "Stale result",
          missingEvidence: [],
        },
      },
    );
    expect(stale.rowsAffected).toBe(0);
    await db
      .update(userReport)
      .set({ status: "REPORT_CLEARED", updatedAt: new Date(+updatedAt + 1) })
      .where(eq(userReport.id, "review-race"));
    expect(
      (
        await updateUserReportReassessment(
          db,
          { id: "review-race", updatedAt },
          { ...newer, observedAt: new Date(Date.now() + 1).toISOString() },
        )
      ).rowsAffected,
    ).toBe(0);
  });

  it("snapshots later forum clarifications, source times and the thread topic", async () => {
    const db = await getTestDatabase();
    await db.insert(forumPost).values({
      id: "later-clarification",
      threadId: "thread",
      userId: "reporter",
      authorId: "reporter",
      content: "This was a quote from the game story.",
      createdAt: new Date(Date.now() - 1000),
    });
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    await callerForDatabase(reportsRouter, "reporter", db).create(reportInput);
    const evidence = decide.mock.calls[0]![1];
    expect(evidence.topic).toMatchObject({ id: "thread", title: "Discussion" });
    expect(evidence.conversation.map((row) => row.content)).toContain(
      "This was a quote from the game story.",
    );
    expect(evidence.targetAt).toBeDefined();
    expect(evidence.observedAt).toBeDefined();
    const stored = await db.query.userReport.findFirst();
    expect(stored?.infraction).toMatchObject({
      moderationEvidence: { topic: evidence.topic, observedAt: evidence.observedAt },
    });
  });

  it("rejects inaccessible private sources and records actual privacy for authorized reports and scans", async () => {
    const db = await getTestDatabase();
    await db
      .insert(conversation)
      .values({ id: "private-source", title: "Private discussion", isPublic: false });
    await db.insert(conversationComment).values({
      id: "private-target",
      conversationId: "private-source",
      userId: "target",
      authorId: "target",
      content: "Reported private words",
    });
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    const caller = callerForDatabase(reportsRouter, "reporter", db);
    const input = {
      ...reportInput,
      system: "conversation_comment" as const,
      system_id: "private-target",
    };
    expect((await caller.create(input)).success).toBe(false);
    expect(decide).not.toHaveBeenCalled();
    expect(await db.query.userReport.findMany()).toHaveLength(0);
    await db
      .insert(user2conversation)
      .values({ conversationId: "private-source", userId: "reporter" });
    expect((await caller.create(input)).success).toBe(true);
    expect(decide.mock.calls[0]?.[1]).toMatchObject({
      visibility: "private",
      topic: { title: "Private discussion" },
    });
    const gate = unflaggedModeration();
    gate.results[0]!.flagged = true;
    vi.spyOn(Moderations.prototype, "create").mockResolvedValue(gate);
    await moderator.moderateContent(db, {
      content: "Reported private words",
      userId: "target",
      relationType: "comment",
      relationId: "private-target",
      contextId: "private-source",
    });
    expect(decide.mock.calls.at(-1)?.[1].visibility).toBe("private");
  });

  it("rejects sources hidden by the reporter's parental read policy before saving neighboring evidence", async () => {
    const db = await getTestDatabase();
    await db.insert(parentalControl).values({
      userId: "reporter",
      enabled: true,
      tavernDisabled: true,
      privateMessages: "APPROVED",
      approvedUserIds: ["reporter"],
    });
    await db.insert(conversation).values([
      { id: "blocked-public", title: "Global", isPublic: true },
      { id: "blocked-private", title: "Private", isPublic: false },
    ]);
    await db
      .insert(user2conversation)
      .values({ conversationId: "blocked-private", userId: "reporter" });
    await db.insert(conversationComment).values([
      {
        id: "public-target",
        conversationId: "blocked-public",
        userId: "target",
        authorId: "target",
        content: "Blocked public source",
      },
      {
        id: "private-target",
        conversationId: "blocked-private",
        userId: "target",
        authorId: "target",
        content: "Retained sender who left",
      },
    ]);
    const caller = callerForDatabase(reportsRouter, "reporter", db);
    for (const id of ["public-target", "private-target"]) {
      const result = await caller.create({
        ...reportInput,
        system: "conversation_comment",
        system_id: id,
      });
      expect(result.success).toBe(false);
    }
    expect(await db.query.userReport.findMany()).toHaveLength(0);
  });

  it("allows a support-ticket creator to report readable replies after leaving its conversation", async () => {
    const db = await getTestDatabase();
    await db.insert(parentalControl).values({
      userId: "reporter",
      enabled: true,
      tavernDisabled: true,
      privateMessages: "NONE",
    });
    await db.insert(conversation).values({
      id: "ticket-conversation",
      title: "Support",
      isPublic: false,
      isStaffAvailable: true,
    });
    await db.insert(supportTicket).values({
      id: "ticket",
      title: "Account",
      description: "Account question",
      category: "ACCOUNT_ISSUE",
      createdByUserId: "reporter",
      conversationId: "ticket-conversation",
    });
    await db.insert(conversationComment).values({
      id: "ticket-reply",
      conversationId: "ticket-conversation",
      userId: "target",
      authorId: "target",
      content: "Reported reply",
    });
    vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    const input = {
      ...reportInput,
      system: "conversation_comment" as const,
      system_id: "ticket-reply",
    };
    expect(
      (await callerForDatabase(reportsRouter, "target", db).create(input)).success,
    ).toBe(false);
    expect(
      (await callerForDatabase(reportsRouter, "reporter", db).create(input)).success,
    ).toBe(true);
  });

  it("keeps a private Commander log out of unauthorized reports and case details", async () => {
    const db = await getTestDatabase();
    await db.insert(battleHistory).values({
      battleId: "private-camp",
      attackedId: "target",
      defenderId: "guardian",
      battleType: "SHRINE_WAR",
      privateWarCamp: true,
    });
    const input = {
      ...reportInput,
      system: "battle_log" as const,
      system_id: "private-camp",
    };
    const reporter = callerForDatabase(reportsRouter, "reporter", db);
    expect((await reporter.create(input)).success).toBe(false);
    expect(await db.query.userReport.findFirst()).toBeUndefined();
    vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    const fighter = callerForDatabase(reportsRouter, "target", db);
    expect(
      (await fighter.create({ ...input, reported_userId: "reporter" })).success,
    ).toBe(true);
    const report = await db.query.userReport.findFirst();
    expect(report?.aiInterpretation).toBe("Summary");
    await db
      .update(userReport)
      .set({ status: "OFFICIAL_WARNING" })
      .where(eq(userReport.id, report!.id));
    await db
      .update(userData)
      .set({ isWarned: true })
      .where(eq(userData.userId, "reporter"));
    const subjectDetail = await reporter.get({ id: report!.id });
    expect(subjectDetail?.report.infraction).not.toHaveProperty(
      "moderationEvidence.battle",
    );
    expect(subjectDetail?.report.aiInterpretation).toBe("");
    expect((await reporter.getBan())?.aiInterpretation).toBe("");
    expect(
      (await reporter.getAll({ limit: 10 })).data[0]?.UserReport.aiInterpretation,
    ).toBe("");
    const staff = callerForDatabase(reportsRouter, "staff", db);
    const staffDetail = await staff.get({ id: report!.id });
    expect(staffDetail?.report.infraction).toHaveProperty("moderationEvidence.battle");
    expect(staffDetail?.report.aiInterpretation).toBe("Summary");
    expect(
      (await staff.getAll({ limit: 10 })).data[0]?.UserReport.aiInterpretation,
    ).toBe("Summary");
  });

  it("retains all bounded battle participants and outcomes, including fighters without actions", async () => {
    const db = await getTestDatabase();
    await db.insert(battleHistory).values([
      {
        battleId: "team-battle",
        attackedId: "target",
        defenderId: "reporter",
        attackerOutcome: "Won",
        defenderOutcome: "Lost",
      },
      {
        battleId: "team-battle",
        attackedId: "staff",
        defenderId: "reporter",
        attackerOutcome: "Won",
        defenderOutcome: "Lost",
      },
    ]);
    const battle = await loadBattleModerationEvidence(db, "team-battle");
    expect(battle.history).toHaveLength(2);
    expect(battle.history).toContainEqual(
      expect.objectContaining({ attackerId: "staff", attackerOutcome: "Won" }),
    );
    const evidence = buildModerationEvidence({
      system: "battle_log",
      infraction: {},
      reportedUserId: "staff",
      battle,
    });
    expect(evidence.evidenceLimitations.join(" ")).not.toContain(
      "participation is not verified",
    );
  });

  it("supplies profile nindo and avatar evidence without private account fields", async () => {
    const db = await getTestDatabase();
    const avatar = "https://uploadthing.b-cdn.net/f/profile.webp";
    await db
      .update(userData)
      .set({ avatar, lastIp: "private-address" })
      .where(eq(userData.userId, "target"));
    await db.insert(userNindo).values({
      id: "nindo",
      userId: "target",
      content: "<p>The reported ninja way</p>",
    });
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    await callerForDatabase(reportsRouter, "reporter", db).create({
      ...reportInput,
      system: "user_profile",
      system_id: "target",
    });
    const evidence = decide.mock.calls[0]![1];
    expect(evidence.target.nindo).toBe("The reported ninja way");
    expect(evidence.images[0]?.url).toBe(avatar);
    expect(JSON.stringify(evidence)).not.toContain("private-address");
    expect(
      JSON.stringify((await db.query.userReport.findFirst())?.infraction),
    ).not.toContain("private-address");
  });

  it("includes art pixels and retained battle actions rather than treating prompts or links as their contents", async () => {
    const db = await getTestDatabase();
    const image = "https://uploadthing.b-cdn.net/f/concept.webp";
    await db.insert(conceptImage).values({
      id: "art",
      userId: "target",
      prompt: "An unverified generation prompt",
      image,
      status: "succeeded",
    });
    await db.insert(battleAction).values([
      {
        id: "action-first",
        battleId: "case-battle",
        battleVersion: 1,
        battleRound: 1,
        userId: "target",
        actionId: "strike",
        description: "<p>Target used a normal strike.</p>",
        appliedEffects: [],
      },
      {
        id: "action-later",
        battleId: "case-battle",
        battleVersion: 2,
        battleRound: 2,
        userId: "reporter",
        actionId: "wait",
        description: "Opponent waited.",
        appliedEffects: [],
      },
    ]);
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    const caller = callerForDatabase(reportsRouter, "reporter", db);
    await caller.create({ ...reportInput, system: "concept_art", system_id: "art" });
    expect(decide.mock.calls[0]?.[1].images[0]?.url).toBe(image);
    await caller.create({
      ...reportInput,
      system: "battle_log",
      system_id: "case-battle",
    });
    const feed = await callerForDatabase(reportsRouter, "staff", db).getAll({
      limit: 20,
    });
    const battleReport = feed.data.find(
      (entry) => entry.UserReport.system === "battle_log",
    );
    expect(battleReport?.UserReport.infraction).not.toHaveProperty("battleEvidence");
    expect(battleReport?.UserReport.infraction).not.toHaveProperty(
      "moderationEvidence",
    );
    expect(decide.mock.calls[1]?.[1].battle?.actions).toMatchObject([
      { actorId: "target", round: 1, description: "Target used a normal strike." },
      { actorId: "reporter", round: 2 },
    ]);
    await caller.create({
      ...reportInput,
      system: "battle_log",
      system_id: "expired-battle",
    });
    expect(decide.mock.calls[2]?.[1].evidenceLimitations.join(" ")).toContain(
      "expired",
    );
  });

  it("excludes the battle start marker from primary actions while retaining history", async () => {
    const db = await getTestDatabase();
    await db.insert(battleAction).values({
      id: "start-only",
      battleId: "unplayed",
      battleVersion: 0,
      battleRound: 0,
      userId: "target",
      actionId: "start",
      description: "Battle begins",
      appliedEffects: [],
    });
    await db
      .insert(battleHistory)
      .values({ battleId: "unplayed", attackedId: "target", defenderId: "reporter" });
    const battle = await loadBattleModerationEvidence(db, "unplayed");
    expect(battle.actions).toHaveLength(0);
    expect(battle.history).toHaveLength(1);
    const generate = vi.spyOn(ai, "generateText");
    const decision = await moderator.generateModerationDecision(
      db,
      buildModerationEvidence({
        system: "battle_log",
        battle,
        infraction: { content: "Battle log" },
      }),
    );
    expect(decision.decision.outcome).toBe("INSUFFICIENT_EVIDENCE");
    expect(generate).not.toHaveBeenCalled();
  });

  it("bounds large battle snapshots and marks the omitted narration", async () => {
    const db = await getTestDatabase();
    await db.insert(battleAction).values(
      Array.from({ length: MODERATION_BATTLE_ACTION_LIMIT + 1 }, (_, round) => ({
        id: `round-${round}`,
        battleId: "large-battle",
        battleVersion: 1,
        battleRound: round,
        userId: "target",
        actionId: "wait",
        description: `Round ${round}`,
        appliedEffects: [],
      })),
    );
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Context",
      },
      aiInterpretation: "Summary",
    });
    await callerForDatabase(reportsRouter, "reporter", db).create({
      ...reportInput,
      system: "battle_log",
      system_id: "large-battle",
    });
    const evidence = decide.mock.calls[0]![1];
    expect(evidence.battle?.actions).toHaveLength(MODERATION_BATTLE_ACTION_LIMIT);
    expect(evidence.battle?.actions[0]?.round).toBe(1);
    expect(evidence.battle?.actions.at(-1)?.round).toBe(MODERATION_BATTLE_ACTION_LIMIT);
    expect(evidence.battle?.truncated).toBe(true);
    expect(evidence.evidenceLimitations.join(" ")).toContain("retained battle actions");
  });

  it("answers the player with the report saved before the prediction runs", async () => {
    const db = await getTestDatabase();
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Ordinary conversation",
      },
      aiInterpretation: "Source summary",
    });
    const tasks: Array<() => unknown> = [];
    const caller = reportsRouter.createCaller({
      drizzle: db,
      userId: "reporter",
    } as Parameters<typeof reportsRouter.createCaller>[0]);
    const result = await afterTasks.run(tasks, () => caller.create(reportInput));
    expect(result.success).toBe(true);
    expect(decide).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);
    const saved = await db.query.userReport.findFirst();
    expect(saved?.aiInterpretation).toBe("");
    expect(saved?.predictedAt).toBeNull();
    expect(
      (await db.query.forumPost.findFirst({ where: eq(forumPost.id, "target-post") }))
        ?.isReported,
    ).toBe(true);
    for (const task of tasks) await task();
    const predicted = await db.query.userReport.findFirst();
    expect(predicted?.aiInterpretation).toBe("Source summary");
    expect(predicted?.predictedStatus).toBe("REPORT_CLEARED");
  });

  it("saves a human report before a failed provider, without inventing a prediction", async () => {
    const db = await getTestDatabase();
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event");
    vi.spyOn(Sentry, "flush").mockResolvedValue(true);
    vi.spyOn(moderator, "generateModerationDecision").mockImplementation(async () => {
      expect(await db.query.userReport.findFirst()).toBeDefined();
      throw new Error("provider unavailable");
    });
    expect(
      (await callerForDatabase(reportsRouter, "reporter", db).create(reportInput))
        .success,
    ).toBe(true);
    const stored = await db.query.userReport.findFirst();
    expect(stored?.predictedStatus).toBeNull();
    expect(stored?.predictedAt).toBeNull();
    expect(capture).toHaveBeenCalledTimes(1);
    expect(
      (await db.query.forumPost.findFirst({ where: eq(forumPost.id, "target-post") }))
        ?.isReported,
    ).toBe(true);
  });

  it("keeps automated and human forum reports in Reports rather than approvals and recovery", async () => {
    const db = await getTestDatabase();
    const gate = unflaggedModeration();
    gate.results[0]!.flagged = true;
    vi.spyOn(Moderations.prototype, "create").mockResolvedValue(gate);
    vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "OFFICIAL_WARNING",
        missingEvidence: [],
        reasoning: "Review this flagged message",
      },
      aiInterpretation: "Flagged forum message",
    });
    expect(
      (await callerForDatabase(reportsRouter, "reporter", db).create(reportInput))
        .success,
    ).toBe(true);
    await moderator.moderateContent(db, {
      userId: "target",
      relationId: "target-post",
      relationType: "forumPost",
      contextId: "thread",
      content: "The actual reported message",
    });
    const reports = await db.query.userReport.findMany();
    expect(reports.map((r) => r.system).sort()).toEqual(["forumPost", "forum_comment"]);
    await db.insert(forumGrant).values({
      id: "scoped-reviewer",
      userId: "reporter",
      scope: "BOARD",
      scopeId: "board",
      permissions: ["moderate"],
      denies: [],
    });
    const reviewer = callerForDatabase(forumRouter, "reporter", db);
    expect((await reviewer.administration({ query: "" }))?.posts).toEqual([]);
    expect(
      (await callerForDatabase(forumRouter, "staff", db).administration({ query: "" }))
        ?.posts,
    ).toEqual([]);
    const staff = callerForDatabase(reportsRouter, "staff", db);
    for (const report of reports)
      expect((await staff.get({ id: report.id }))?.report.id).toBe(report.id);
    expect(await db.query.userReport.findMany()).toEqual(reports);
  });

  it("records gate clears and missing-provider-result failures as different scan outcomes", async () => {
    const db = await getTestDatabase();
    const gate = vi
      .spyOn(Moderations.prototype, "create")
      .mockResolvedValue(unflaggedModeration());
    const input = {
      userId: "target",
      relationId: "target-post",
      relationType: "forumPost" as const,
      content: '<a href="https://example.com">Game guide</a>',
    };
    await moderator.moderateContent(db, input);
    expect(gate.mock.calls[0]![0].input).toContain("https://example.com");
    gate.mockResolvedValue({
      id: "test",
      model: "omni-moderation-latest",
      results: [],
    });
    await expect(moderator.moderateContent(db, input)).rejects.toThrow("no result");
    const rows = await db.query.moderationScan.findMany();
    expect(
      rows.find((row) => row.outcome === "GATE_CLEAR")?.completedAt,
    ).toBeInstanceOf(Date);
    expect(rows.find((row) => row.outcome === "ERROR")?.errorStage).toBe("gate");
  });

  it("sends trusted embedded images through the gate and preserves them for the decision model", async () => {
    const db = await getTestDatabase();
    const image = "https://uploadthing.b-cdn.net/f/posted.webp";
    const gateResult = unflaggedModeration();
    gateResult.results[0]!.flagged = true;
    const gate = vi
      .spyOn(Moderations.prototype, "create")
      .mockResolvedValue(gateResult);
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: {
        outcome: "REPORT_CLEARED",
        missingEvidence: [],
        reasoning: "Normal game image",
      },
      aiInterpretation: "Summary",
    });
    await moderator.moderateContent(db, {
      content: `<img src="${image}" />`,
      userId: "target",
      relationType: "forumPost",
      relationId: "target-post",
      contextId: "thread",
    });
    expect(gate.mock.calls[0]?.[0].input).toEqual(
      expect.arrayContaining([{ type: "image_url", image_url: { url: image } }]),
    );
    expect(decide.mock.calls[0]?.[1].images[0]?.url).toBe(image);
    const target = await db.query.forumPost.findFirst({
      where: eq(forumPost.id, "target-post"),
    });
    expect(decide.mock.calls[0]?.[1].targetAt).toBe(target?.createdAt.toISOString());
  });

  it("still creates a flagged-text report when image screening rejects an unavailable attachment", async () => {
    const db = await getTestDatabase();
    const image = "https://uploadthing.b-cdn.net/f/unavailable.webp";
    const gateResult = unflaggedModeration();
    gateResult.results[0]!.flagged = true;
    const gate = vi
      .spyOn(Moderations.prototype, "create")
      .mockRejectedValueOnce(new Error("Image unavailable"))
      .mockResolvedValueOnce(gateResult);
    const generate = vi
      .spyOn(ai, "generateText")
      .mockResolvedValueOnce({ text: "Flagged text" } as never)
      .mockResolvedValueOnce({
        output: {
          outcome: "OFFICIAL_WARNING",
          reasoning: "Harassing text",
          missingEvidence: [],
        },
      } as never);
    vi.spyOn(reportSearch, "getRelatedReports").mockResolvedValue([]);
    await moderator.moderateContent(db, {
      content: `<p>Reported text</p><img src="${image}" />`,
      userId: "target",
      relationType: "forumPost",
      relationId: "target-post",
      contextId: "thread",
    });
    expect(gate).toHaveBeenCalledTimes(2);
    expect(typeof gate.mock.calls[1]?.[0].input).toBe("string");
    const report = await db.query.userReport.findFirst();
    expect(report?.predictedStatus).toBe("OFFICIAL_WARNING");
    expect(report?.infraction).toHaveProperty("moderationEvidence.images", []);
    expect(report?.infraction).toHaveProperty(
      "moderationEvidence.evidenceLimitations",
      expect.arrayContaining([expect.stringContaining("Image screening failed")]),
    );
    const request = generate.mock.calls[1]?.[0];
    expect(JSON.stringify(request?.messages)).not.toContain('"type":"file"');
  });

  it("records a gate error instead of reporting clear text when image screening fails", async () => {
    const db = await getTestDatabase();
    const gate = vi
      .spyOn(Moderations.prototype, "create")
      .mockRejectedValueOnce(new Error("Image unavailable"))
      .mockResolvedValueOnce(unflaggedModeration());
    const generate = vi.spyOn(ai, "generateText");
    await moderator.moderateContent(db, {
      content:
        '<p>Ordinary text</p><img src="https://uploadthing.b-cdn.net/f/unavailable.webp" />',
      userId: "target",
      relationType: "forumPost",
      relationId: "target-post",
      contextId: "thread",
    });
    expect(gate).toHaveBeenCalledTimes(2);
    expect(typeof gate.mock.calls[1]?.[0].input).toBe("string");
    expect(generate).not.toHaveBeenCalled();
    const scan = await db.query.moderationScan.findFirst();
    expect(scan).toMatchObject({
      flagged: false,
      outcome: "ERROR",
      errorStage: "gate",
      reportId: null,
    });
    expect(scan?.completedAt).toBeInstanceOf(Date);
    expect(await db.query.userReport.findMany()).toHaveLength(0);
    expect(await db.query.automatedModeration.findMany()).toHaveLength(0);
    const post = await db.query.forumPost.findFirst({
      where: eq(forumPost.id, "target-post"),
    });
    expect(post?.isReported).toBe(false);
  });

  it("screens each attached image separately so one rejected image keeps the others", async () => {
    const db = await getTestDatabase();
    const images = [1, 2, 3].map(
      (n) => `https://uploadthing.b-cdn.net/f/posted-${n}.png`,
    );
    const flaggedResult = unflaggedModeration();
    flaggedResult.results[0]!.flagged = true;
    flaggedResult.results[0]!.categories.sexual = true;
    flaggedResult.results[0]!.category_scores.sexual = 0.9;
    // The posted text carries every image URL, so route on the attached image part.
    const gate = vi.spyOn(Moderations.prototype, "create").mockImplementation(((body: {
      input: { type: string; image_url?: { url: string } }[];
    }) => {
      const url = body.input.find((part) => part.type === "image_url")?.image_url?.url;
      if (url === images[1]) return Promise.reject(new Error("Unsupported image"));
      return Promise.resolve(url === images[2] ? flaggedResult : unflaggedModeration());
    }) as never);
    const decide = vi.spyOn(moderator, "generateModerationDecision").mockResolvedValue({
      decision: { outcome: "REPORT_CLEARED", missingEvidence: [], reasoning: "Fine" },
      aiInterpretation: "Summary",
    });
    await moderator.moderateContent(db, {
      content: `<p>Look</p>${images.map((src) => `<img src="${src}" />`).join("")}`,
      userId: "target",
      relationType: "forumPost",
      relationId: "target-post",
      contextId: "thread",
    });
    expect(gate).toHaveBeenCalledTimes(3);
    for (const call of gate.mock.calls) {
      const input = call[0].input as { type: string; text?: string }[];
      expect(input.filter((part) => part.type === "image_url")).toHaveLength(1);
      expect(input[0]).toEqual({ type: "text", text: expect.stringContaining("Look") });
    }
    const scan = await db.query.moderationScan.findFirst();
    expect(scan?.flagged).toBe(true);
    expect(scan?.categoryScores?.sexual).toBe(0.9);
    // The decision sees the screened images but never the one the provider rejected.
    expect(decide.mock.calls[0]?.[1].images.map((image) => image.url)).toEqual([
      images[0]!,
      images[2]!,
    ]);
  });

  it("backfills a summary without rewriting the historical prediction", async () => {
    const db = await getTestDatabase();
    stubCronAuth(() => null);
    vi.spyOn(gameSettings, "lockWithGameTimer").mockResolvedValue(false);
    vi.spyOn(gameSettings, "updateGameSetting").mockResolvedValue(undefined);
    vi.spyOn(reportSearch, "indexReportEmbeddings").mockResolvedValue(undefined);
    vi.spyOn(moderator, "generateAiSummary").mockResolvedValue(
      "Neutral source summary",
    );
    const decide = vi.spyOn(moderator, "generateModerationDecision");
    await db.insert(userReport).values({
      id: "backfill-case",
      reporterUserId: TERR_BOT_ID,
      reportedUserId: "target",
      system: "forumPost",
      infraction: { content: "Original post" },
      reason: "Old report",
      aiInterpretation: "",
      status: "OFFICIAL_WARNING",
      predictedStatus: "REPORT_CLEARED",
      additionalContext: [
        {
          userId: "reporter",
          username: "Reporter",
          avatar: null,
          level: 1,
          rank: "STUDENT",
          federalStatus: "NONE",
          isOutlaw: false,
          role: "USER",
          content: "Original context",
          createdAt: new Date(),
        },
      ],
    });
    expect((await runIndexer(new Request("http://localhost/api/indexer"))).status).toBe(
      200,
    );
    const stored = await db.query.userReport.findFirst({
      where: eq(userReport.id, "backfill-case"),
    });
    expect(stored?.aiInterpretation).toBe("Neutral source summary");
    expect(stored?.predictedStatus).toBe("REPORT_CLEARED");
    expect(stored?.predictedAt).toBeNull();
    expect(decide).not.toHaveBeenCalled();
  });

  it("includes legacy bot clears and aggregates scan counts across outcomes and dates", async () => {
    const db = await getTestDatabase();
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 3600_000);
    await db.insert(userReport).values({
      id: "legacy-bot",
      reporterUserId: TERR_BOT_ID,
      reportedUserId: "target",
      system: "forumPost",
      infraction: {},
      reason: "Legacy case",
      aiInterpretation: "Summary",
      status: "REPORT_CLEARED",
      predictedStatus: "REPORT_CLEARED",
    });
    await db.insert(moderationScan).values([
      {
        id: "gate-1",
        userId: "target",
        relationId: "post",
        relationType: "forumPost",
        gateModel: "omni-moderation-latest",
        decisionModel: OPENAI_MODERATION_MODEL,
        promptVersion: "evidence-v1",
        outcome: "GATE_CLEAR",
        flagged: false,
        createdAt: yesterday,
      },
      {
        id: "gate-2",
        userId: "target",
        relationId: "post",
        relationType: "forumPost",
        gateModel: "omni-moderation-latest",
        decisionModel: OPENAI_MODERATION_MODEL,
        promptVersion: "evidence-v1",
        outcome: "GATE_CLEAR",
        flagged: false,
        createdAt: yesterday,
      },
      {
        id: "error",
        userId: "target",
        relationId: "post",
        relationType: "comment",
        gateModel: "omni-moderation-latest",
        decisionModel: OPENAI_MODERATION_MODEL,
        promptVersion: "evidence-v1",
        outcome: "ERROR",
        flagged: null,
        createdAt: now,
      },
    ]);
    const data = await callerForDatabase(
      reportsRouter,
      "staff",
      db,
    ).getModBotPerformance({ days: 7, interval: "daily", surface: "all" });
    expect(data.summary.botTotal).toBe(1);
    expect(data.summary.botCleared).toBe(1);
    expect(data.summary.excludedPredictions).toBe(1);
    expect(data.summary.scans).toBe(3);
    expect(data.summary.GATE_CLEAR).toBe(2);
    expect(data.summary.ERROR).toBe(1);
    expect(
      data.trend.find((row) => row.date === yesterday.toISOString().slice(0, 10))
        ?.scans,
    ).toBe(2);
    await expect(
      callerForDatabase(reportsRouter, "reporter", db).getModBotPerformance({
        days: 7,
        interval: "daily",
        surface: "all",
      }),
    ).rejects.toThrow("Only staff");
  });
});
