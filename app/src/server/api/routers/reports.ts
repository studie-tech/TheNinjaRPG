import { gt } from "drizzle-orm";
import { escapeText } from "entities";
import { z } from "zod";
import {
  ActiveBanStates,
  ActiveSilenceStates,
  type BanState,
  BanStates,
  REPORT_TIMEOUT_HOURS,
} from "@/drizzle/constants";
import type { UserReport } from "@/drizzle/schema";
import { findReadableForumPost, getForumContext } from "@/libs/forum";
import {
  deferReportPrediction,
  deferReportReassessment,
} from "@/libs/moderation/defer";
import { buildModerationEvidence } from "@/libs/moderation/evidence";
import { reportForViewer } from "@/libs/moderation/reportPrivacy";
import { getRelatedReports } from "@/libs/moderation/reportSearch";
import { loadBattleModerationEvidence } from "@/libs/moderation/sources";
import { buildModBotStats } from "@/libs/moderation/stats";
import { getAdditionalContext } from "@/libs/moderator";
import { conversationReadRestriction } from "@/libs/parentalControls";
import { getServerPusher } from "@/libs/pusher";
import { buildReportStatistics } from "@/libs/reportStatistics";
import { buildStaffReviewOverview } from "@/libs/staffReviews";
import {
  fetchPrivateConversationSenders,
  findConversationCommentById,
  findConversationForGetConvo,
  findSupportTicketForConversation,
} from "@/queries/comments";
import { fetchImage } from "@/queries/conceptart";
import {
  findProfileForModeration,
  markConversationCommentReported,
  markForumPostReported,
} from "@/queries/moderator";
import { fetchCommunicationPolicies } from "@/queries/parentalControls";
import { deleteUserNindo, fetchAttributes, fetchUser } from "@/queries/profile";
import {
  clearUserBanWithoutActiveReport,
  clearUserSilenceWithoutActiveReport,
  clearUserTradeBanWithoutActiveReport,
  insertHistoricalAvatarForUpdateUserAvatar,
  insertReportLogForClearNindo,
  insertReportLogForUpdateUserAvatar,
  insertUserReport,
  insertUserReportDecisionComment,
  insertUserReviewForUpsertStaffReview,
  listReviewedStaff,
  listStaffReviewFeedback,
  listStaffReviewRatings,
  listUserReportForGetUserReports,
  listUserReportForLoadReports,
  listUserReviewForGetUserStaffReviews,
  noActiveReportGuard,
  selectAutomatedModerationForGetUserModerationSummary,
  selectDistinctUserReportForGetReportSystemNames,
  selectModerationScanForGetModBotPerformance,
  selectStaffDecisionEvents,
  selectStaffReportEvents,
  selectStaffSupportTicketEvents,
  selectUserDataForGetReportStatistics,
  selectUserReportForGetAll,
  selectUserReportForGetModBotPerformance,
  updateBattleActionForCreate,
  updateUserDataForAcceptWarning,
  updateUserDataForBan,
  updateUserDataForSilence,
  updateUserDataForTradeBan,
  updateUserDataForUpdateUserAvatar,
  updateUserDataForWarn,
  updateUserReportForEscalate,
} from "@/queries/reports";
import { createUserAvatar } from "@/routers/avatar";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { battleViewRestriction } from "@/server/utils/battleSpectating";
import { invalidateOverworldSectorPlacements } from "@/server/utils/caches/overworldSectorPlacements";
import { scheduleDiscordSync } from "@/server/utils/discord/sync";
import { offsetPage } from "@/server/utils/pagination";
import { fetchUserReport } from "@/server/utils/reports";
import { updateSanctionReport } from "@/server/utils/sanctionTombstone";
import {
  canBanUsers,
  canClearReport,
  canClearUserNindo,
  canEscalateBan,
  canMarkAdminResolved,
  canModerate,
  canModerateReports,
  canSeeReport,
  canSeeSecretData,
  canSilenceUsers,
  canTimeoutUsers,
  canViewConversation,
  canViewStaffReviews,
  canWarnUsers,
  getContentRole,
  isStaffRole,
} from "@/utils/permissions";
import { htmlToModerationText } from "@/utils/sanitize";
import {
  getMillisecondsFromTimeUnit,
  getReportStatisticsWindow,
  getUtcDayWindowStart,
  HOUR_S,
  secondsFromNow,
} from "@/utils/time";
import { dateInputSchema, idSchema } from "@/validators/misc";
import type { ReportCommentSchema } from "@/validators/reports";
import {
  modBotPerformanceSchema,
  reportCommentSchema,
  reportStatisticsSchema,
  userReportSchema,
  userReviewSchema,
} from "@/validators/reports";

const reportTimeoutSchema = z.object({
  comment: z.string().min(10).max(5000),
  object_id: z.string(),
});

const reportFilteringSchema = z.object({
  reportedUser: z.string().optional(),
  reporterUser: z.string().optional(),
  status: z.enum(BanStates).optional(),
  startDate: dateInputSchema.optional(),
  endDate: dateInputSchema.optional(),
  system: z.string().optional(),
});

const pusher = getServerPusher();
const SANCTION_UNAVAILABLE_MESSAGE =
  "Report or account is no longer available for this decision. Please refresh.";

export const reportsRouter = createTRPCRouter({
  getReportSystemNames: protectedProcedure.query(async ({ ctx }) => {
    return await selectDistinctUserReportForGetReportSystemNames(ctx.drizzle);
  }),
  getReportStatistics: protectedProcedure
    .input(reportStatisticsSchema)
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!isStaffRole(user.role))
        throw serverError("UNAUTHORIZED", "You cannot view this page");
      const now = new Date();
      if (new Date(input.startDate) > now)
        throw serverError("BAD_REQUEST", "Start date cannot be in the future");
      const window = getReportStatisticsWindow(input, now);
      const [staff, received, filed, decisions, support] = await Promise.all([
        selectUserDataForGetReportStatistics(ctx.drizzle),
        selectStaffReportEvents(ctx.drizzle, window, "received"),
        selectStaffReportEvents(ctx.drizzle, window, "filed"),
        selectStaffDecisionEvents(ctx.drizzle, window),
        selectStaffSupportTicketEvents(ctx.drizzle, window),
      ]);
      return buildReportStatistics(
        staff,
        received,
        filed,
        decisions,
        support,
        input,
        window,
      );
    }),
  getModBotPerformance: protectedProcedure
    .input(modBotPerformanceSchema)
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!isStaffRole(user.role))
        throw serverError("UNAUTHORIZED", "Only staff can view bot performance");
      const now = new Date();
      const start = getUtcDayWindowStart(input.days, now);
      const [reports, scans] = await Promise.all([
        selectUserReportForGetModBotPerformance(ctx.drizzle, start, now),
        selectModerationScanForGetModBotPerformance(ctx.drizzle, start, now),
      ]);
      return buildModBotStats(reports, scans, input, now);
    }),
  getUserReports: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .query(async ({ ctx, input }) => {
      // Query
      const [user, reports] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        listUserReportForGetUserReports(ctx.drizzle, input),
      ]);
      // Guard
      if (!canSeeSecretData(user.role)) {
        throw serverError("UNAUTHORIZED", "You cannot view this user's reports");
      }
      // Return reports
      return reports;
    }),
  // Let moderators and higher see all reports, let users see reports associated with them
  getAll: protectedProcedure
    .input(
      reportFilteringSchema.extend({
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(100),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);
      const user = await fetchUser(ctx.drizzle, ctx.userId);

      const staffUser = canModerate(user.role);
      const timeoutOnlyStaff = canTimeoutUsers(user);
      const reports = await selectUserReportForGetAll(
        ctx.drizzle,
        staffUser,
        input,
        ctx,
        timeoutOnlyStaff,
        skip,
      );

      const nextCursor = cursorAfter(reports);
      return {
        data: staffUser
          ? reports
          : reports.map((row) => ({
              ...row,
              UserReport: reportForViewer(row.UserReport, user),
            })),
        nextCursor,
      };
    }),
  // Get user report
  getBan: protectedProcedure.query(async ({ ctx }) => {
    const loadReports = () => listUserReportForLoadReports(ctx.drizzle, ctx);
    const [user, initialReports] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      loadReports(),
    ]);
    let allReports = initialReports;
    const activeReport = (...statuses: BanState[]) =>
      allReports.find(
        (report) =>
          statuses.includes(report.status) &&
          report.banEnd &&
          report.banEnd > new Date(),
      );
    // Parallel reads can straddle registration or moderation. Recheck in the write;
    // a rejected reset reloads the cases so the sanction screen has a current report.
    const noActiveReport = noActiveReportGuard(ctx.drizzle, ctx.userId, gt);
    const resets = await Promise.all([
      ...(!activeReport(...ActiveSilenceStates) && user.isSilenced
        ? [
            clearUserSilenceWithoutActiveReport(
              ctx.drizzle,
              [ctx.userId],
              noActiveReport,
            ),
          ]
        : []),
      ...(!activeReport(...ActiveBanStates) && user.isBanned
        ? [clearUserBanWithoutActiveReport(ctx.drizzle, [ctx.userId], noActiveReport)]
        : []),
    ]);
    if (
      resets.some((result) => result.rowsAffected === 0) ||
      allReports.some((report) => !report.reportedUser)
    )
      allReports = await loadReports();
    const warningReport = user.isWarned
      ? allReports.find((report) => report.status === "OFFICIAL_WARNING")
      : null;
    const report =
      warningReport ??
      activeReport(...ActiveBanStates) ??
      activeReport("SILENCE_ACTIVATED") ??
      activeReport("TIMEOUT_ACTIVATED") ??
      null;
    const viewer = { userId: user.userId, role: getContentRole(user) };
    if (report && !canSeeSecretData(viewer.role)) report.reporterUser = null;
    return report ? reportForViewer(report, viewer) : null;
  }),
  // Accept warning
  acceptWarning: protectedProcedure
    .output(baseServerResponse)
    .mutation(async ({ ctx }) => {
      await updateUserDataForAcceptWarning(ctx.drizzle, ctx);
      return { success: true, message: "Warning accepted" };
    }),
  // Get a single report
  get: protectedProcedure.input(idSchema).query(async ({ ctx, input }) => {
    // Query. A missing report is the same result as one this player cannot read.
    const [user, report] = await Promise.all([
      fetchUser(ctx.drizzle, ctx.userId),
      fetchUserReport(ctx.drizzle, input.id, ctx.userId),
    ]);
    if (!report || !canSeeReport(user, report)) return null;
    const visibleReport = reportForViewer(report, user);
    const prevReports = canSeeSecretData(user.role)
      ? await getRelatedReports(ctx.drizzle, visibleReport.aiInterpretation, {
          excludeReportId: report.id,
        })
      : [];
    // Return
    return {
      report: visibleReport,
      prevReports: canModerate(user.role)
        ? prevReports
        : prevReports.filter((related) => related.system !== "battle_log"),
    };
  }),
  // Create a new user report
  create: protectedProcedure
    .input(userReportSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Fetch
      const observedAt = new Date();
      const getInfraction = async (system: typeof input.system) => {
        switch (system) {
          case "forum_comment": {
            // Authorize the current destination before including post content or nearby evidence.
            const post = await findReadableForumPost(
              ctx.drizzle,
              input.system_id,
              getForumContext(ctx.drizzle, ctx.userId),
            );
            if (!post) return { infraction: undefined, context: [] };
            const { thread, ...forumPostData } = post;
            const threadContext = await getAdditionalContext(
              ctx.drizzle,
              system,
              forumPostData.createdAt,
              thread.id,
              input.system_id,
              observedAt,
            );
            return {
              infraction: forumPostData,
              context: threadContext,
              topic: { id: thread.id, title: thread.title },
              targetAt: forumPostData.createdAt,
            };
          }
          case "conversation_comment": {
            const [commentData, viewer, policies] = await Promise.all([
              findConversationCommentById(ctx.drizzle, input.system_id),
              fetchUser(ctx.drizzle, ctx.userId),
              fetchCommunicationPolicies(ctx.drizzle, [ctx.userId]),
            ]);
            if (!commentData?.conversationId)
              return { infraction: undefined, context: [] };
            const sourceConversation = await findConversationForGetConvo(
              ctx.drizzle,
              commentData.conversationId,
            );
            const [linkedTicket, senders] = await Promise.all([
              sourceConversation?.isStaffAvailable &&
              !canViewConversation(sourceConversation, ctx.userId, viewer.role)
                ? findSupportTicketForConversation(ctx.drizzle, sourceConversation)
                : undefined,
              sourceConversation &&
              !sourceConversation.isPublic &&
              !sourceConversation.isStaffAvailable
                ? fetchPrivateConversationSenders(
                    ctx.drizzle,
                    ctx.userId,
                    sourceConversation.id,
                  )
                : [],
            ]);
            if (
              !sourceConversation ||
              conversationReadRestriction(
                policies[0],
                sourceConversation,
                senders.map((sender) => sender.userId),
              ) ||
              !canViewConversation(
                {
                  ...sourceConversation,
                  supportTicketCreatorId: linkedTicket?.createdByUserId,
                },
                ctx.userId,
                viewer.role,
              ) ||
              (commentData.isStaffOnly && !isStaffRole(viewer.role))
            )
              return { infraction: undefined, context: [] };
            const convoContext = await getAdditionalContext(
              ctx.drizzle,
              system,
              commentData.createdAt,
              commentData.conversationId,
              input.system_id,
              observedAt,
            );
            return {
              infraction: commentData,
              context: convoContext,
              topic: { id: sourceConversation.id, title: sourceConversation.title },
              targetAt: commentData.createdAt,
              visibility: sourceConversation.isPublic
                ? ("public" as const)
                : ("private" as const),
            };
          }
          case "user_profile": {
            const profile = await findProfileForModeration(
              ctx.drizzle,
              input.system_id,
            );
            return {
              infraction: profile
                ? {
                    userId: profile.userId,
                    username: profile.username,
                    avatar: profile.avatar,
                    avatarLight: profile.avatarLight,
                    createdAt: profile.createdAt,
                    isAi: profile.isAi,
                    nindo: profile.nindo?.content ?? "",
                    title: profile.activeTitle?.name ?? "",
                  }
                : undefined,
              context: [],
            };
          }
          case "concept_art":
            return {
              infraction: await fetchImage(ctx.drizzle, input.system_id, ""),
              context: [],
            };
          case "battle_log": {
            // Only snapshot the log for someone allowed to read it.
            if (await battleViewRestriction(ctx.drizzle, ctx.userId, input.system_id))
              return { infraction: undefined, context: [] };
            const battle = await loadBattleModerationEvidence(
              ctx.drizzle,
              input.system_id,
            );
            return {
              infraction: {
                id: input.system_id,
                content: `<a href="/battlelog/${encodeURIComponent(input.system_id)}">Reported battle log</a>`,
              },
              context: [],
              battle,
            };
          }
          default:
            throw serverError("INTERNAL_SERVER_ERROR", "Invalid report system");
        }
      };
      const source = await getInfraction(input.system);
      const { infraction, context } = source;
      // Guard
      if (!infraction) return errorResponse("Infraction not found");
      if ("isReported" in infraction && infraction.isReported) {
        return errorResponse("This infraction has already been reported");
      }
      // Figure out who was reported. If there is an authorId, use that first, otherwise infraction userId, otherwise input
      const reportedUserId =
        "authorId" in infraction && typeof infraction.authorId === "string"
          ? infraction.authorId
          : "userId" in infraction && typeof infraction.userId === "string"
            ? infraction.userId
            : input.reported_userId;
      const evidence = buildModerationEvidence({
        infraction,
        context,
        system: input.system,
        sourceId: input.system_id,
        reportedUserId,
        reporterReason: input.reason,
        visibility: "visibility" in source ? source.visibility : undefined,
        topic: "topic" in source ? source.topic : undefined,
        targetAt: "targetAt" in source ? source.targetAt : undefined,
        observedAt,
        battle: "battle" in source ? source.battle : undefined,
      });
      // Save evidence before optional AI enrichment so provider failures cannot lose a human report.
      // Mutate
      // The source is flagged only once its report exists, so a failed insert never blocks re-reporting.
      const reportId = await insertUserReport(ctx.drizzle, {
        userId: ctx.userId,
        reportedUserId: reportedUserId,
        system: input.system,
        infraction: { ...infraction, moderationEvidence: evidence },
        reason: input.reason,
        aiInterpretation: "",
        prediction: null,
        additionalContext: context,
      });
      if (input.system === "forum_comment") {
        await markForumPostReported(ctx.drizzle, input.system_id);
      } else if (input.system === "conversation_comment") {
        await markConversationCommentReported(ctx.drizzle, input.system_id);
      } else if (input.system === "battle_log") {
        await updateBattleActionForCreate(ctx.drizzle, input);
      }
      deferReportPrediction(ctx.drizzle, evidence, reportId);
      // Return
      return {
        success: true,
        message: "Your report has been submitted. A moderator will review it asap.",
      };
    }),
  // Ban a user. If no escalation: moderator-only. If escalated: admin-only
  ban: protectedProcedure
    .input(reportCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard
      if (!report) return errorResponse("Report not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      const hasModRights = canModerateReports(user, report);
      if (!hasModRights) return errorResponse("You cannot resolve this report");
      if (!canBanUsers(user)) return errorResponse("You cannot ban users");
      if (!input.banTime || input.banTime <= 0) {
        return errorResponse("Ban time must be specified.");
      }
      const banEnd = getBanEndDate(input);
      // Update
      const applied = await applySanction(
        ctx,
        report,
        input,
        {
          status: "BAN_ACTIVATED",
          adminResolved: canMarkAdminResolved(user.role),
          banEnd,
        },
        updateUserDataForBan,
      );
      if (!applied) return errorResponse(SANCTION_UNAVAILABLE_MESSAGE);
      // An indefinite ban or silence also bans the linked Discord account.
      scheduleDiscordSync(ctx.drizzle, report.reportedUserId);
      return { success: true, message: "User banned" };
    }),
  // Silence a user. If no escalation: moderator-only. If escalated: admin-only
  silence: protectedProcedure
    .input(reportCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard
      if (!report) return errorResponse("Report not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      const hasModRights = canModerateReports(user, report);
      if (!hasModRights) return errorResponse("You cannot resolve this report");
      if (!canSilenceUsers(user)) return errorResponse("You cannot silence users");
      if (!input.banTime || input.banTime <= 0) {
        return errorResponse("Ban time must be specified.");
      }
      const banEnd = getBanEndDate(input);
      // Update
      const applied = await applySanction(
        ctx,
        report,
        input,
        {
          status: "SILENCE_ACTIVATED",
          adminResolved: canMarkAdminResolved(user.role),
          banEnd,
        },
        updateUserDataForSilence,
      );
      if (!applied) return errorResponse(SANCTION_UNAVAILABLE_MESSAGE);
      // An indefinite ban or silence also bans the linked Discord account.
      scheduleDiscordSync(ctx.drizzle, report.reportedUserId);
      return { success: true, message: "User silenced" };
    }),
  // Timeout: timed silence. CONTENT-ADMIN and EVENT-ADMIN only.
  timeout: protectedProcedure
    .input(reportTimeoutSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      if (!report) return errorResponse("Report not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      const hasModRights = canModerateReports(user, report);
      if (!hasModRights) return errorResponse("You cannot resolve this report");
      if (!canTimeoutUsers(user)) return errorResponse("You cannot timeout users");
      const timeoutEnd = secondsFromNow(REPORT_TIMEOUT_HOURS * HOUR_S);
      const applied = await applySanction(
        ctx,
        report,
        input,
        {
          status: "TIMEOUT_ACTIVATED",
          adminResolved: true,
          banEnd: timeoutEnd,
        },
        updateUserDataForSilence,
      );
      if (!applied) return errorResponse(SANCTION_UNAVAILABLE_MESSAGE);
      return {
        success: true,
        message: `User timed out (${REPORT_TIMEOUT_HOURS} hour)`,
      };
    }),
  // Issue warning to user
  warn: protectedProcedure
    .input(reportCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard
      if (!report) return errorResponse("Report not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      const hasModRights = canModerateReports(user, report);
      if (!report.reportedUserId) return errorResponse("No user to warn");
      if (!hasModRights) return errorResponse("No permission to warn");
      if (!canWarnUsers(user)) return errorResponse("You cannot warn users");
      // Update
      const applied = await applySanction(
        ctx,
        report,
        input,
        {
          status: "OFFICIAL_WARNING",
          adminResolved: canMarkAdminResolved(user.role),
          banEnd: null,
        },
        updateUserDataForWarn,
      );
      if (!applied) return errorResponse(SANCTION_UNAVAILABLE_MESSAGE);
      void pusher.trigger(report.reportedUserId, "event", {
        type: "userMessage",
        message: `You have been given a warning`,
        route: "/reports",
        routeText: "To Report",
      });
      return { success: true, message: "User warned" };
    }),
  // Escalate a report to admin. Only if already banned, and no previous escalation
  escalate: protectedProcedure
    .input(reportCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard. Only the banned user can escalate their own ban, so the banned-moderator
      // guard of the other procedures does not apply here.
      if (!report) return errorResponse("Report not found");
      if (!canEscalateBan(user, report)) return errorResponse("You cannot escalate");
      // Update
      const escalated = await updateUserReportForEscalate(ctx.drizzle, report, ctx);
      if (escalated.rowsAffected === 0) {
        return errorResponse("Report changed. Refresh and try again");
      }
      await insertUserReportDecisionComment(ctx.drizzle, ctx, {
        reportId: input.object_id,
        comment: input.comment,
        decision: "BAN_ESCALATED",
      });
      deferReportReassessment(ctx.drizzle, report.id);
      return { success: true, message: "Report escalated" };
    }),
  clear: protectedProcedure
    .input(reportCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard
      if (!report) return errorResponse("Report not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      if (!canClearReport(user, report)) return errorResponse("No permission");
      if (
        !(await updateSanctionReport(ctx.drizzle, report, {
          adminResolved: canMarkAdminResolved(user.role),
          status: "REPORT_CLEARED",
        }))
      )
        return errorResponse(SANCTION_UNAVAILABLE_MESSAGE);
      const mutations: PromiseLike<unknown>[] = [];
      // If someone was reported
      if (report.reportedUserId) {
        const targetIds = [report.reportedUserId];
        // Each reset applies only while no current report enforces that restriction.
        const noActiveReport = noActiveReportGuard(
          ctx.drizzle,
          report.reportedUserId,
          gt,
        );
        mutations.push(
          clearUserBanWithoutActiveReport(ctx.drizzle, targetIds, noActiveReport),
          clearUserSilenceWithoutActiveReport(ctx.drizzle, targetIds, noActiveReport),
          clearUserTradeBanWithoutActiveReport(ctx.drizzle, targetIds, noActiveReport),
        );
      }
      mutations.push(
        insertUserReportDecisionComment(ctx.drizzle, ctx, {
          reportId: report.id,
          comment: input.comment,
          decision: "REPORT_CLEARED",
        }),
      );
      await Promise.all(mutations);
      // Lifts the Discord ban once no other indefinite sanction remains.
      scheduleDiscordSync(ctx.drizzle, report.reportedUserId);
      return { success: true, message: "Report cleared" };
    }),
  updateUserAvatar: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, target, attributes] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUser(ctx.drizzle, input.userId),
        fetchAttributes(ctx.drizzle, input.userId),
      ]);
      // Guard
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      if (!canClearUserNindo(user))
        return errorResponse("You cannot regenerate avatars");
      // Mutate
      const { avatarUrl, thumbnailUrl } = await createUserAvatar(
        ctx.drizzle,
        target,
        false,
        attributes,
      );
      if (!avatarUrl) return errorResponse("Failed to create avatar");
      // Mutate
      await Promise.all([
        insertReportLogForUpdateUserAvatar(ctx.drizzle, ctx, input),
        updateUserDataForUpdateUserAvatar(ctx.drizzle, avatarUrl, thumbnailUrl, input),
        insertHistoricalAvatarForUpdateUserAvatar(
          ctx.drizzle,
          input,
          avatarUrl,
          thumbnailUrl,
        ),
      ]);
      if (target.isAi) await invalidateOverworldSectorPlacements();
      return { success: true, message: "Avatar update request sent" };
    }),
  clearNindo: protectedProcedure
    .input(z.object({ userId: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, target] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUser(ctx.drizzle, input.userId),
      ]);
      // Guard
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      if (!canClearUserNindo(user)) return errorResponse("You cannot clear nindos");
      // Mutate
      await Promise.all([
        insertReportLogForClearNindo(ctx.drizzle, ctx, input),
        deleteUserNindo(ctx.drizzle, target.userId),
      ]);
      return { success: true, message: "Nindo cleared" };
    }),
  getStaffReviewOverview: protectedProcedure
    .input(z.object({ days: z.union([z.literal(30), z.literal(90), z.literal(365)]) }))
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      // Review records must never be fetched speculatively alongside authorization.
      if (!canViewStaffReviews(user.role))
        throw serverError("FORBIDDEN", "Only the owner can view staff reviews");
      const [staff, ratings] = await Promise.all([
        listReviewedStaff(ctx.drizzle),
        listStaffReviewRatings(ctx.drizzle),
      ]);
      // Reviewer identifiers are used only to count each person's latest vote, never returned.
      return buildStaffReviewOverview(staff, ratings, input.days, new Date());
    }),
  getStaffReviewFeedback: protectedProcedure
    .input(
      z.object({
        staffUserId: z.string().min(1),
        positive: z.boolean().optional(),
        cursor: z.object({ id: z.string(), createdAt: z.date() }).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const user = await fetchUser(ctx.drizzle, ctx.userId);
      if (!canViewStaffReviews(user.role))
        throw serverError("FORBIDDEN", "Only the owner can view staff reviews");
      const rows = await listStaffReviewFeedback(ctx.drizzle, input);
      // Plain text prevents feedback from loading tracking images, embeds or executable markup.
      const data = rows.slice(0, 20).map((row) => ({
        ...row,
        review: htmlToModerationText(row.review, { preserveWhitespace: true }),
      }));
      const last = data.at(-1);
      return {
        data,
        nextCursor:
          rows.length > 20 && last
            ? { id: last.id, createdAt: last.createdAt }
            : undefined,
      };
    }),
  getUserStaffReviews: protectedProcedure.query(async ({ ctx }) => {
    const rows = await listUserReviewForGetUserStaffReviews(ctx.drizzle, ctx);
    return rows.map((row) => ({
      ...row,
      review: htmlToModerationText(row.review, { preserveWhitespace: true }),
    }));
  }),
  upsertStaffReview: protectedProcedure
    .input(userReviewSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, target] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUser(ctx.drizzle, input.staffUserId),
      ]);
      if (user.isBanned) return errorResponse("You are banned and cannot post reviews");
      if (!isStaffRole(target.role)) return errorResponse("You cannot review users");
      const result = await insertUserReviewForUpsertStaffReview(
        ctx.drizzle,
        // Store textarea text as HTML text so legacy rich reviews share the same read path.
        { ...input, review: escapeText(input.review) },
        ctx,
      );
      if (!result.rowsAffected)
        return errorResponse("Your review could not be saved. Try again.");
      return { success: true, message: "Staff review saved" };
    }),
  getUserModerationSummary: protectedProcedure
    .input(z.object({ userId: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      // Query
      const targetUserId = input.userId ?? ctx.userId;
      const [user, results] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        selectAutomatedModerationForGetUserModerationSummary(ctx.drizzle, targetUserId),
      ]);

      // Only allow users to see their own moderation data or staff to see anyone's
      if (targetUserId !== ctx.userId && !canSeeSecretData(user.role)) {
        throw serverError(
          "UNAUTHORIZED",
          "You cannot view this user's moderation data",
        );
      }
      return results;
    }),
  // Trade ban a user - moderators can ban users from blackmarket and auction house
  tradeBan: protectedProcedure
    .input(reportCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard
      if (!report) return errorResponse("Report not found");
      if (user.isBanned)
        return errorResponse("You are banned and cannot perform moderation actions");
      const hasModRights = canModerateReports(user, report);
      if (!hasModRights) return errorResponse("You cannot resolve this report");
      if (!canBanUsers(user)) return errorResponse("You cannot ban users");
      if (!input.banTime || input.banTime <= 0) {
        return errorResponse("Ban time must be specified.");
      }
      // Create a system report for the trade ban
      const applied = await applySanction(
        ctx,
        report,
        input,
        {
          status: "TRADE_BAN_ACTIVATED",
          adminResolved: canMarkAdminResolved(user.role),
          banEnd: getBanEndDate(input),
        },
        updateUserDataForTradeBan,
      );
      if (!applied) return errorResponse(SANCTION_UNAVAILABLE_MESSAGE);
      return { success: true, message: "User trade banned" };
    }),
});

/** Records a decision on the report and its author, then applies it to the reported user. */
const applySanction = async (
  ctx: { drizzle: DrizzleClient; userId: string },
  report: Pick<UserReport, "id" | "reportedUserId" | "status">,
  input: { object_id: string; comment: string },
  decision: Pick<UserReport, "status" | "adminResolved"> & { banEnd: Date | null },
  flagUser: (
    client: DrizzleClient,
    target: { reportedUserId: string },
  ) => PromiseLike<unknown>,
) => {
  if (!(await updateSanctionReport(ctx.drizzle, report, decision))) return false;
  await Promise.all([
    ...(report.reportedUserId
      ? [flagUser(ctx.drizzle, { reportedUserId: report.reportedUserId })]
      : []),
    insertUserReportDecisionComment(ctx.drizzle, ctx, {
      reportId: input.object_id,
      comment: input.comment,
      decision: decision.status,
    }),
  ]);
  return true;
};

export const getBanEndDate = (input: ReportCommentSchema) => {
  return input.banTime !== undefined && input.banTimeUnit !== undefined
    ? new Date(
        Date.now() + input.banTime * getMillisecondsFromTimeUnit(input.banTimeUnit),
      )
    : null;
};
