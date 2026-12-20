/**
 * Database access for reports; authorization and transaction scopes stay in callers.
 */

import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  ActiveBanStates,
  ActiveSilenceStates,
  type AutomoderationCategory,
  type BanState,
  MODERATION_PROMPT_VERSION,
  OPENAI_MODERATION_MODEL,
  OPENAI_REPORT_EMBEDDING_MODEL,
} from "@/drizzle/constants";
import type { ReportAction } from "@/drizzle/schema";
import {
  accountDeletion,
  actionLog,
  automatedModeration,
  battleAction,
  conversationComment,
  historicalAvatar,
  historicalIp,
  moderationScan,
  reportLog,
  type SanctionTombstone,
  sanctionTombstone,
  storeUserIdAlias,
  supportTicket,
  supportTicketActivity,
  userData,
  userReport,
  userReportComment,
  userReportEmbedding,
  userReview,
} from "@/drizzle/schema";
import type { ModerationEvidence } from "@/libs/moderation/evidence";
import { insertValuesWhere } from "@/queries/concurrency";
import { userCardColumns } from "@/queries/userColumns";
import type { DrizzleClient } from "@/server/db";
import { DELETED_STORE_USER_PREFIX } from "@/server/utils/purchases/storeIdentity";
import sanitize from "@/utils/sanitize";
import type { getReportStatisticsWindow } from "@/utils/time";
import { secondsFromNow } from "@/utils/time";
import type { ModerationDecision } from "@/validators/moderation";
import type { AdditionalContext } from "@/validators/reports";

/** Build the `userReport` listing for `GET`, using predicates on `status` and `banEnd`. */
export const listUserReportForGET = (client: Pick<DrizzleClient, "query">) =>
  client.query.userReport.findMany({
    where: and(
      inArray(userReport.status, [
        ...ActiveBanStates,
        ...ActiveSilenceStates,
        "TRADE_BAN_ACTIVATED",
      ]),
      lt(userReport.banEnd, new Date()),
    ),
    with: {
      reportedUser: {
        columns: {
          userId: true,
          isBanned: true,
          isSilenced: true,
          isTradeBanned: true,
        },
      },
    },
  });

/** Build the `userReport` listing for `GET`, using predicates on `reportedUserId`, `status`, `banEnd`. */
export const listUserReportForGET2 = (
  client: Pick<DrizzleClient, "query">,
  bannedUsers: Set<string>,
  silencedUsers: Set<string>,
  tradeBannedUsers: Set<string>,
) =>
  client.query.userReport.findMany({
    where: and(
      inArray(userReport.reportedUserId, [
        ...bannedUsers,
        ...silencedUsers,
        ...tradeBannedUsers,
      ]),
      inArray(userReport.status, [
        ...ActiveBanStates,
        ...ActiveSilenceStates,
        "TRADE_BAN_ACTIVATED",
      ]),
      gt(userReport.banEnd, new Date()),
    ),
  });

/** Build the oldest 50 reports marked needsAiSummary, retaining the summary-input projection and createdAt ordering. */
export const listUserReportForSummaryIndexer = (client: Pick<DrizzleClient, "query">) =>
  client.query.userReport.findMany({
    columns: {
      id: true,
      system: true,
      reportedUserId: true,
      infraction: true,
      additionalContext: true,
    },
    where: eq(userReport.needsAiSummary, true),
    limit: 50,
    orderBy: asc(userReport.createdAt),
  });

/** Build the `userReport` update for `GET`, setting `aiInterpretation`, using predicates on `id` and `aiInterpretation`. */
export const updateUserReportForGET = (
  client: Pick<DrizzleClient, "update">,
  aiInterpretation: string,
  report: { id: string },
) =>
  client
    .update(userReport)
    .set({
      aiInterpretation: aiInterpretation,
    })
    .where(and(eq(userReport.id, report.id), eq(userReport.aiInterpretation, "")));

/** Build the `userData` listing for `GET`, using predicates on `role`. */
export const listUserDataForGET = (client: Pick<DrizzleClient, "query">) =>
  client.query.userData.findMany({
    where: ne(userData.role, "USER"),
  });

/** List written reviews for one staff member after the previous monthly claim time. */
export const listUserReviewForGET = (
  client: Pick<DrizzleClient, "select">,
  since: Date,
  user: { userId: string },
) =>
  client
    .select({ id: userReview.id, review: userReview.review })
    .from(userReview)
    .where(
      and(
        gt(userReview.createdAt, since),
        ne(userReview.review, ""),
        eq(userReview.targetUserId, user.userId),
        latestStaffReview(client),
      ),
    );

/** Build the `userReportComment` selection for `comment`, using predicates on `reportId`, `id`, `decision`. */
export const selectUserReportCommentForComment = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({ content: userReportComment.content })
    .from(userReportComment)
    .where(
      and(
        eq(userReportComment.reportId, userReport.id),
        isNotNull(userReportComment.decision),
      ),
    )
    .orderBy(desc(userReportComment.createdAt), desc(userReportComment.id))
    .limit(1);

/** Build the `userReportComment` selection for `eligibleReports`, using predicates on `reportId`, `id`, `decision`. */
export const selectUserReportCommentForEligibleReports = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({ id: userReportComment.id })
    .from(userReportComment)
    .where(
      and(
        eq(userReportComment.reportId, userReport.id),
        isNotNull(userReportComment.decision),
      ),
    );

/** Build the `userReportEmbedding` selection for `supportsReportVectorSearch`. */
export const selectUserReportEmbeddingForSupportsReportVectorSearch = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({
      distance: sql<number>`DISTANCE(TO_VECTOR('[1,0]'), TO_VECTOR('[1,0]'), 'cosine')`,
    })
    .from(userReportEmbedding)
    .limit(1);

/**
 * Build the `userReportEmbedding` deletion for `deleteUserReportEmbeddings`, including
 * predicates on `reportId`, `id`, `reporterUserId`.
 */
export const deleteUserReportEmbeddingForDeleteUserReportEmbeddings = (
  client: Pick<DrizzleClient, "delete" | "select">,
  userId: string,
) =>
  client.delete(userReportEmbedding).where(
    inArray(
      userReportEmbedding.reportId,
      client
        .select({ id: userReport.id })
        .from(userReport)
        .where(
          or(
            eq(userReport.reporterUserId, userId),
            eq(userReport.reportedUserId, userId),
          ),
        ),
    ),
  );

/** Build the `userReport` selection for `getRelatedReports`, using the configured predicates. */
export const selectUserReportForGetRelatedReports = (
  client: Pick<DrizzleClient, "select">,
  distance: SQL<number>,
  eligible: undefined | SQL<unknown>,
) =>
  client
    .select({
      ...reportColumns(client),
      score: sql<number>`1 - ${distance}`.mapWith(Number),
    })
    .from(userReport)
    .innerJoin(
      userReportEmbedding,
      and(
        eq(userReportEmbedding.reportId, userReport.id),
        eq(userReport.embeddedTextHash, embeddedTextHash),
        eq(userReportEmbedding.model, OPENAI_REPORT_EMBEDDING_MODEL),
      ),
    )
    .where(eligible)
    .orderBy(asc(distance), desc(userReport.createdAt), asc(userReport.id))
    .limit(10);

/** Build the `userReport` selection for `getRelatedReports`, using the configured predicates. */
export const selectUserReportForGetRelatedReports2 = (
  client: Pick<DrizzleClient, "select">,
  score: SQL<number>,
  eligible: undefined | SQL<unknown>,
) =>
  client
    .select({ ...reportColumns(client), score })
    .from(userReport)
    .where(and(eligible, gt(score, 0)))
    .orderBy(desc(score), desc(userReport.createdAt), asc(userReport.id))
    .limit(10);

/** Build the `userReport` selection for `getRelatedReports`, using the configured predicates. */
export const selectUserReportForGetRelatedReports3 = (
  client: Pick<DrizzleClient, "select">,
  score: SQL<number>,
  eligible: undefined | SQL<unknown>,
  matches: SQL<unknown>[],
) =>
  client
    .select({ ...reportColumns(client), score })
    .from(userReport)
    .where(and(eligible, or(...matches)))
    .orderBy(desc(score), desc(userReport.createdAt), asc(userReport.id))
    .limit(10);

/** Build the `userReport` selection for `deleteOrphanedReportEmbeddings`, using predicates on `id` and `reportId`. */
export const selectUserReportForDeleteOrphanedReportEmbeddings = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({ id: userReport.id })
    .from(userReport)
    .where(eq(userReport.id, userReportEmbedding.reportId));

/** Build the `userReportEmbedding` selection for `deleteOrphanedReportEmbeddings`, using the configured predicates. */
export const selectUserReportEmbeddingForDeleteOrphanedReportEmbeddings = (
  client: Pick<DrizzleClient, "select">,
  hasNoReport: SQL<unknown>,
) =>
  client
    .select({ reportId: userReportEmbedding.reportId })
    .from(userReportEmbedding)
    .where(hasNoReport);

/** Build the `userReportEmbedding` deletion for `deleteOrphanedReportEmbeddings`, using predicates on `reportId`. */
export const deleteUserReportEmbeddingForDeleteOrphanedReportEmbeddings = (
  client: Pick<DrizzleClient, "delete">,
  batch: Pick<import("@/drizzle/schema").UserReportComment, "reportId">[],
  hasNoReport: SQL<unknown>,
) =>
  client.delete(userReportEmbedding).where(
    and(
      inArray(
        userReportEmbedding.reportId,
        batch.map(({ reportId }) => reportId),
      ),
      // A parent restored since the read must keep its embedding.
      hasNoReport,
    ),
  );

/**
 * Build the `userReport` selection for `indexReportEmbeddings`: eligible reports whose
 * summary changed since it was embedded, or whose vector came from another model.
 * Both arms start from an index, so a run with nothing to embed reads only the
 * flagged reports.
 */
export const selectUserReportForIndexReportEmbeddings = (
  client: Pick<DrizzleClient, "select">,
  eligible: SQL<unknown> | undefined,
) => {
  const columns = {
    id: userReport.id,
    text: userReport.aiInterpretation,
    createdAt: userReport.createdAt,
  };
  return client
    .select(columns)
    .from(userReport)
    .where(and(eq(userReport.needsEmbedding, true), eligible))
    .union(
      client
        .select(columns)
        .from(userReport)
        .innerJoin(userReportEmbedding, eq(userReportEmbedding.reportId, userReport.id))
        .where(
          and(ne(userReportEmbedding.model, OPENAI_REPORT_EMBEDDING_MODEL), eligible),
        ),
    )
    .orderBy(asc(sql`createdAt`), asc(sql`id`))
    .limit(50);
};

/**
 * Ensure a row exists for atomic vector publication without replacing a published vector.
 * An interrupted insert remains retryable and unsearchable because its model is unset.
 */
export const insertUserReportEmbeddingForIndexReportEmbeddings = (
  client: Pick<DrizzleClient, "insert" | "select">,
  embedding: SQL<unknown>,
  report: { id: string; text: string },
) =>
  client
    .insert(userReportEmbedding)
    .select(
      client
        .select({
          reportId: userReport.id,
          model: sql`${""}`.as("model"),
          embedding: embedding.as("embedding"),
        })
        .from(userReport)
        .where(
          and(
            eq(userReport.id, report.id),
            eq(embeddedTextHash, sql`SHA2(${report.text}, 256)`),
          ),
        ),
    )
    .onDuplicateKeyUpdate({
      set: { reportId: sql`${userReportEmbedding.reportId}` },
    });

/**
 * Publish the vector and its source hash together, only while the exact source is current.
 * A joined UPDATE keeps both tables consistent without a transaction; Drizzle's update
 * builder cannot assign columns in multiple tables.
 */
export const updateUserReportForIndexReportEmbeddings = (
  client: Pick<DrizzleClient, "execute">,
  report: { id: string; text: string },
  embedding: SQL<unknown>,
) =>
  client.execute(sql`
    UPDATE ${userReport} INNER JOIN ${userReportEmbedding}
      ON ${userReportEmbedding.reportId} = ${userReport.id}
    SET ${userReport.embeddedTextHash} = SHA2(${report.text}, 256),
      ${userReportEmbedding.model} = ${OPENAI_REPORT_EMBEDDING_MODEL},
      ${userReportEmbedding.embedding} = ${embedding}
    WHERE ${userReport.id} = ${report.id}
      AND ${embeddedTextHash} = SHA2(${report.text}, 256)
  `);

/** SHA-256 of the current summary, matching what `embeddedTextHash` records. */
const embeddedTextHash = sql<string>`SHA2(${userReport.aiInterpretation}, 256)`;

/** Build report columns, omitting reporterUserId for ordinary viewers and retaining the lazy comment subquery. */
const reportColumns = (client: Pick<DrizzleClient, "select">) => ({
  id: userReport.id,
  createdAt: userReport.createdAt,
  aiInterpretation: userReport.aiInterpretation,
  reason: userReport.reason,
  infraction:
    sql`JSON_REMOVE(${userReport.infraction}, '$.moderationEvidence', '$.moderationDecision', '$.moderationReview')`.mapWith(
      userReport.infraction,
    ),
  status: userReport.status,
  system: userReport.system,
  predictedStatus: userReport.predictedStatus,
  // A report contributes one precedent, even when it has several comments.
  comment: sql<string>`(${selectUserReportCommentForComment(client)})`,
});

/**
 * Build the report lookup with raw reporter and subject relations. Use fetchUserReport
 * to apply subject-facing reporter redaction.
 */
export const findUserReportWithUsers = (client: DrizzleClient, userReportId: string) =>
  client.query.userReport.findFirst({
    where: eq(userReport.id, userReportId),
    with: reportUsersRelations,
  });

/** Table alias for reporter user joins, keeping its columns distinct from other participants. */
const reporterUser = alias(userData, "reporterUser");

/** Table alias for reported user joins, keeping its columns distinct from other participants. */
const reportedUser = alias(userData, "reportedUser");

/** Build the `userReport` distinct selection for `getReportSystemNames`. */
export const selectDistinctUserReportForGetReportSystemNames = (
  client: Pick<DrizzleClient, "selectDistinct">,
) => client.selectDistinct({ system: userReport.system }).from(userReport);

/** Build the `userData` selection for `getReportStatistics`, using predicates on `role`. */
export const selectUserDataForGetReportStatistics = (
  client: Pick<DrizzleClient, "select">,
) =>
  client
    .select({
      userId: userData.userId,
      username: userData.username,
      avatar: userData.avatar,
      role: userData.role,
      rank: userData.rank,
    })
    .from(userData)
    .where(ne(userData.role, "USER"));

/** Count submitted reports by the participant's current staff membership and UTC day. */
export const selectStaffReportEvents = (
  client: Pick<DrizzleClient, "select">,
  window: ReturnType<typeof getReportStatisticsWindow>,
  direction: "received" | "filed",
) => {
  const participant =
    direction === "received" ? userReport.reportedUserId : userReport.reporterUserId;
  const date = sql<string>`DATE_FORMAT(${userReport.createdAt}, '%Y-%m-%d')`;
  const period = sql<
    "current" | "previous"
  >`CASE WHEN ${userReport.createdAt} >= ${window.start} THEN 'current' ELSE 'previous' END`;
  return client
    .select({ userId: userData.userId, date, period, count: count() })
    .from(userReport)
    .innerJoin(userData, eq(userData.userId, participant))
    .where(
      and(
        ne(userData.role, "USER"),
        gte(userReport.createdAt, window.previousStart),
        lt(userReport.createdAt, window.end),
      ),
    )
    .groupBy(userData.userId, date, period);
};

/** Count recorded decision events by decision time, including repeat decisions on one report. */
export const selectStaffDecisionEvents = (
  client: Pick<DrizzleClient, "select">,
  window: ReturnType<typeof getReportStatisticsWindow>,
) => {
  const date = sql<string>`DATE_FORMAT(${userReportComment.createdAt}, '%Y-%m-%d')`;
  const period = sql<
    "current" | "previous"
  >`CASE WHEN ${userReportComment.createdAt} >= ${window.start} THEN 'current' ELSE 'previous' END`;
  return client
    .select({
      userId: userData.userId,
      date,
      period,
      decision: userReportComment.decision,
      count: count(),
    })
    .from(userReportComment)
    .innerJoin(userData, eq(userData.userId, userReportComment.userId))
    .where(
      and(
        ne(userData.role, "USER"),
        gte(userReportComment.createdAt, window.previousStart),
        lt(userReportComment.createdAt, window.end),
        ne(userReportComment.decision, "UNVIEWED"),
      ),
    )
    .groupBy(userData.userId, date, period, userReportComment.decision);
};

/** Count each retained ticket once per staff actor and comparison window, at its first reply or resolution. */
export const selectStaffSupportTicketEvents = (
  client: Pick<DrizzleClient, "select">,
  window: ReturnType<typeof getReportStatisticsWindow>,
) => {
  // Replies use the real author, including staff posting through an AI sender.
  const actions = client
    .select({
      userId: conversationComment.authorId,
      ticketId: supportTicket.id,
      createdAt: conversationComment.createdAt,
    })
    .from(supportTicket)
    .innerJoin(
      conversationComment,
      eq(conversationComment.conversationId, supportTicket.conversationId),
    )
    .where(
      and(
        ne(conversationComment.authorId, supportTicket.createdByUserId),
        gte(conversationComment.createdAt, window.previousStart),
        lt(conversationComment.createdAt, window.end),
      ),
    )
    .unionAll(
      client
        .select({
          userId: supportTicketActivity.authorId,
          ticketId: supportTicket.id,
          createdAt: supportTicketActivity.createdAt,
        })
        .from(supportTicketActivity)
        .innerJoin(supportTicket, eq(supportTicket.id, supportTicketActivity.ticketId))
        .where(
          and(
            ne(supportTicketActivity.authorId, supportTicket.createdByUserId),
            gte(supportTicketActivity.createdAt, window.previousStart),
            lt(supportTicketActivity.createdAt, window.end),
            ne(
              sql<string>`COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${supportTicketActivity.metadata}, '$.source')), '')`,
              "github_webhook",
            ),
            or(
              inArray(supportTicketActivity.action, ["COMMENTED", "CLOSED"]),
              and(
                eq(supportTicketActivity.action, "STATUS_CHANGED"),
                inArray(supportTicketActivity.newValue, ["RESOLVED", "CLOSED"]),
              ),
            ),
          ),
        ),
    )
    .as("support_ticket_actions");
  const period = sql<
    "current" | "previous"
  >`CASE WHEN ${actions.createdAt} >= ${window.start} THEN 'current' ELSE 'previous' END`.as(
    "period",
  );
  // Deduplicate across comments, resolution logs, repeat replies and days before aggregating daily counts.
  const tickets = client
    .select({
      userId: actions.userId,
      date: sql<string>`DATE_FORMAT(MIN(${actions.createdAt}), '%Y-%m-%d')`.as("date"),
      period,
    })
    .from(actions)
    .innerJoin(userData, eq(userData.userId, actions.userId))
    .where(ne(userData.role, "USER"))
    .groupBy(actions.userId, actions.ticketId, period)
    .as("staff_support_tickets");
  return client
    .select({
      userId: tickets.userId,
      date: tickets.date,
      period: tickets.period,
      count: count(),
    })
    .from(tickets)
    .groupBy(tickets.userId, tickets.date, tickets.period);
};

/** Build the `userReport` selection for `getModBotPerformance`, using predicates on `createdAt`. */
export const selectUserReportForGetModBotPerformance = (
  client: Pick<DrizzleClient, "select">,
  start: Date,
  now: Date,
) =>
  client
    .select({
      createdAt: userReport.createdAt,
      reporterUserId: userReport.reporterUserId,
      status: userReport.status,
      system: userReport.system,
      moderationOutcome: sql<
        string | null
      >`JSON_UNQUOTE(JSON_EXTRACT(${userReport.infraction}, '$.moderationDecision.outcome'))`,
      predictedStatus: userReport.predictedStatus,
      predictedAt: userReport.predictedAt,
      promptVersion: userReport.promptVersion,
    })
    .from(userReport)
    .where(and(gte(userReport.createdAt, start), lte(userReport.createdAt, now)));

/** Build the `moderationScan` selection for `getModBotPerformance`, using predicates on `createdAt`. */
export const selectModerationScanForGetModBotPerformance = (
  client: Pick<DrizzleClient, "select">,
  start: Date,
  now: Date,
) =>
  client
    .select({
      createdAt: sql<Date>`MIN(${moderationScan.createdAt})`.mapWith(
        moderationScan.createdAt,
      ),
      count: count(),
      relationType: moderationScan.relationType,
      outcome: moderationScan.outcome,
      flagged: moderationScan.flagged,
      promptVersion: moderationScan.promptVersion,
    })
    .from(moderationScan)
    .where(
      and(gte(moderationScan.createdAt, start), lte(moderationScan.createdAt, now)),
    )
    .groupBy(
      sql`DATE(${moderationScan.createdAt})`,
      moderationScan.relationType,
      moderationScan.outcome,
      moderationScan.flagged,
      moderationScan.promptVersion,
    );

/** Load profile report summaries without case evidence or investigation details. */
export const listUserReportForGetUserReports = (
  client: Pick<DrizzleClient, "query">,
  input: { userId: string },
) =>
  client.query.userReport.findMany({
    columns: {
      id: true,
      system: true,
      reason: true,
      status: true,
    },
    where: and(
      eq(userReport.reportedUserId, input.userId),
      ne(userReport.status, "REPORT_CLEARED"),
    ),
    with: {
      reporterUser: {
        columns: {
          username: true,
          avatar: true,
        },
      },
    },
  });

/** Build the `userReport` selection for `getAll`, including predicates on `system`, `createdAt`, `reportedUserId`. */
export const selectUserReportForGetAll = (
  client: Pick<DrizzleClient, "select">,
  staffUser: false | true,
  input: {
    system?: undefined | string;
    startDate?: undefined | Date;
    endDate?: undefined | Date;
    status?: BanState | undefined;
    reportedUser?: undefined | string;
    reporterUser?: undefined | string;
    limit: number;
  },
  ctx: { userId: string },
  timeoutOnlyStaff: false | true,
  skip: number,
) => {
  const { reporterUserId, ...rest } = getTableColumns(userReport);
  return client
    .select({
      // Evidence snapshots are available on case detail; the report feed does not render them.
      UserReport: {
        ...(staffUser ? getTableColumns(userReport) : rest),
        infraction:
          sql`JSON_REMOVE(${userReport.infraction}, '$.moderationEvidence', '$.moderationDecision', '$.moderationReview')`.mapWith(
            userReport.infraction,
          ),
      },
      reportedUser: getTableColumns(reportedUser),
    })
    .from(userReport)
    .where(
      and(
        ...(input.system !== undefined ? [eq(userReport.system, input.system)] : []),
        ...(input.startDate !== undefined
          ? [gte(userReport.createdAt, new Date(input.startDate))]
          : []),
        ...(input.endDate !== undefined
          ? [lte(userReport.createdAt, new Date(input.endDate))]
          : []),
        ...(!staffUser
          ? [
              and(
                eq(userReport.reportedUserId, ctx.userId),
                inArray(userReport.status, [
                  ...ActiveBanStates,
                  "OFFICIAL_WARNING",
                  "SILENCE_ACTIVATED",
                  "TIMEOUT_ACTIVATED",
                ]),
              ),
            ]
          : timeoutOnlyStaff
            ? [inArray(userReport.status, ["UNVIEWED", "TIMEOUT_ACTIVATED"])] // Aligned with canSeeReport: no reporter/reported exception
            : [input.status ? eq(userReport.status, input.status) : undefined]),
        // Reporters are hidden from players, so only staff may filter by them
        ...(staffUser && input.reporterUser !== undefined
          ? [like(reporterUser.username, `%${input.reporterUser}%`)]
          : []),
      ),
    )
    .innerJoin(
      reportedUser,
      and(
        eq(reportedUser.userId, userReport.reportedUserId),
        ...(input.reportedUser !== undefined
          ? [like(reportedUser.username, `%${input.reportedUser}%`)]
          : []),
      ),
    )
    .leftJoin(reporterUser, eq(reporterUser.userId, userReport.reporterUserId))
    .limit(input.limit)
    .orderBy(desc(userReport.updatedAt))
    .offset(skip);
};

/** Build the `userReport` listing for `loadReports`, using predicates on `status` and `reportedUserId`. */
export const listUserReportForLoadReports = (
  client: Pick<DrizzleClient, "query">,
  ctx: { userId: string },
) =>
  client.query.userReport.findMany({
    where: and(
      inArray(userReport.status, [
        ...ActiveBanStates,
        "SILENCE_ACTIVATED",
        "TIMEOUT_ACTIVATED",
        "OFFICIAL_WARNING",
      ]),
      eq(userReport.reportedUserId, ctx.userId),
    ),
    with: reportUsersRelations,
  });

/**
 * Build a guard matching users with no running report in the given statuses, so a flag
 * reset rechecks them in its own write. `userId` is one user or the column of the updated
 * row; `isRunning` compares a report's end with now.
 */
export const noActiveReportGuard =
  (
    client: Pick<DrizzleClient, "select">,
    userId: string | typeof userData.userId,
    isRunning: typeof gt,
  ) =>
  (statuses: BanState[]) =>
    notExists(
      client
        .select({ id: userReport.id })
        .from(userReport)
        .where(
          and(
            eq(userReport.reportedUserId, userId),
            inArray(userReport.status, statuses),
            isRunning(userReport.banEnd, sql`CURRENT_TIMESTAMP(3)`),
          ),
        ),
    );

/** Build the `userData` update for `acceptWarning`, setting `isWarned`, using predicates on `userId`. */
export const updateUserDataForAcceptWarning = (
  client: Pick<DrizzleClient, "update">,
  ctx: { userId: string },
) =>
  client
    .update(userData)
    .set({ isWarned: false })
    .where(eq(userData.userId, ctx.userId));

/** Build the `battleAction` update for `create`, setting `updatedAt`, using predicates on `id`. */
export const updateBattleActionForCreate = (
  client: Pick<DrizzleClient, "update">,
  input: { system_id: string },
) =>
  client
    .update(battleAction)
    .set({ updatedAt: secondsFromNow(72 * 3600) })
    .where(eq(battleAction.id, input.system_id));

/** Build the `userReport` update for `create`, using predicates on `id` and `predictedAt`. */
export const updateUserReportForCreate = (
  client: Pick<DrizzleClient, "update">,
  prediction: {
    aiInterpretation: string;
    evidence: ModerationEvidence;
    decision: ModerationDecision;
  },
  reportId: string,
) =>
  client
    .update(userReport)
    .set({
      infraction: sql`JSON_SET(${userReport.infraction}, '$.moderationEvidence', CAST(${JSON.stringify(prediction.evidence)} AS JSON), '$.moderationDecision', CAST(${JSON.stringify(prediction.decision)} AS JSON), '$.moderationOutcome', CASE WHEN JSON_EXTRACT(${userReport.infraction}, '$.moderationReview.observedAt') IS NOT NULL THEN JSON_UNQUOTE(JSON_EXTRACT(${userReport.infraction}, '$.moderationReview.decision.outcome')) ELSE ${prediction.decision.outcome} END)`,
      aiInterpretation: prediction.aiInterpretation,
      predictedStatus:
        prediction.decision.outcome === "INSUFFICIENT_EVIDENCE"
          ? null
          : prediction.decision.outcome,
      predictedAt: new Date(),
      predictionModel: OPENAI_MODERATION_MODEL,
      promptVersion: MODERATION_PROMPT_VERSION,
    })
    .where(and(eq(userReport.id, reportId), isNull(userReport.predictedAt)));

/** Build the `userData` update for `ban`, using predicates on `userId`. */
export const updateUserDataForBan = (
  client: Pick<DrizzleClient, "update">,
  report: { reportedUserId: string },
) =>
  client
    .update(userData)
    .set({ isBanned: true, status: "AWAKE", travelFinishAt: null })
    .where(eq(userData.userId, report.reportedUserId));

/** Build the `userReportComment` insert recording a moderation decision. */
export const insertUserReportDecisionComment = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  entry: {
    reportId: string;
    comment: string;
    decision: ReportAction;
  },
) =>
  client.insert(userReportComment).values({
    id: nanoid(),
    userId: ctx.userId,
    reportId: entry.reportId,
    content: sanitize(entry.comment),
    decision: entry.decision,
  });

/** Build the `userData` update for `silence`, setting `isSilenced` and `status`, using predicates on `userId`. */
export const updateUserDataForSilence = (
  client: Pick<DrizzleClient, "update">,
  report: { reportedUserId: string },
) =>
  client
    .update(userData)
    .set({ isSilenced: true, status: "AWAKE" })
    .where(eq(userData.userId, report.reportedUserId));

/** Build the `userData` update for `warn`, setting `isWarned`, using predicates on `userId`. */
export const updateUserDataForWarn = (
  client: Pick<DrizzleClient, "update">,
  report: { reportedUserId: string },
) =>
  client
    .update(userData)
    .set({ isWarned: true })
    .where(eq(userData.userId, report.reportedUserId ?? ""));

/** Build the `userReport` escalation, applied only to the caller's own active, unresolved ban. */
export const updateUserReportForEscalate = (
  client: Pick<DrizzleClient, "update">,
  report: { id: string },
  ctx: { userId: string },
) =>
  client
    .update(userReport)
    .set({ status: "BAN_ESCALATED", updatedAt: new Date() })
    .where(
      and(
        eq(userReport.id, report.id),
        eq(userReport.reportedUserId, ctx.userId),
        eq(userReport.status, "BAN_ACTIVATED"),
        eq(userReport.adminResolved, false),
        gt(userReport.banEnd, sql`CURRENT_TIMESTAMP(3)`),
      ),
    );

/** Build a ban reset guarded by the caller’s active-report predicate. */
export const clearUserBanWithoutActiveReport = (
  client: Pick<DrizzleClient, "update">,
  userIds: string[],
  noActiveReport: (statuses: BanState[]) => SQL<unknown>,
) =>
  client
    .update(userData)
    .set({ isBanned: false })
    .where(and(inArray(userData.userId, userIds), noActiveReport(ActiveBanStates)));

/** Build a silence reset guarded by the caller’s active-report predicate. */
export const clearUserSilenceWithoutActiveReport = (
  client: Pick<DrizzleClient, "update">,
  userIds: string[],
  noActiveReport: (statuses: BanState[]) => SQL<unknown>,
) =>
  client
    .update(userData)
    .set({ isSilenced: false })
    .where(and(inArray(userData.userId, userIds), noActiveReport(ActiveSilenceStates)));

/** Build a trade ban reset guarded by the caller’s active-report predicate. */
export const clearUserTradeBanWithoutActiveReport = (
  client: Pick<DrizzleClient, "update">,
  userIds: string[],
  noActiveReport: (statuses: BanState[]) => SQL<unknown>,
) =>
  client
    .update(userData)
    .set({ isTradeBanned: false })
    .where(
      and(inArray(userData.userId, userIds), noActiveReport(["TRADE_BAN_ACTIVATED"])),
    );

/** Build the `reportLog` insert for `updateUserAvatar`. */
export const insertReportLogForUpdateUserAvatar = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { userId: string },
) =>
  client.insert(reportLog).values({
    id: nanoid(),
    staffUserId: ctx.userId,
    action: "AVATAR_CHANGE",
    targetUserId: input.userId,
  });

/** Build the `userData` update for `updateUserAvatar`, setting `avatar` and `avatarLight`, using predicates on `userId`. */
export const updateUserDataForUpdateUserAvatar = (
  client: Pick<DrizzleClient, "update">,
  avatarUrl: string,
  thumbnailUrl: null | string,
  input: { userId: string },
) =>
  client
    .update(userData)
    .set({ avatar: avatarUrl, avatarLight: thumbnailUrl ?? null })
    .where(eq(userData.userId, input.userId));

/** Build the `historicalAvatar` insert for `updateUserAvatar`. */
export const insertHistoricalAvatarForUpdateUserAvatar = (
  client: Pick<DrizzleClient, "insert">,
  input: { userId: string },
  avatarUrl: string,
  thumbnailUrl: null | string,
) =>
  client.insert(historicalAvatar).values({
    userId: input.userId,
    avatar: avatarUrl,
    avatarLight: thumbnailUrl ?? null,
    status: "success",
    done: true,
  });

/** Build the `reportLog` insert for `clearNindo`. */
export const insertReportLogForClearNindo = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { userId: string },
) =>
  client.insert(reportLog).values({
    id: nanoid(),
    staffUserId: ctx.userId,
    action: "NINDO_CLEARED",
    targetUserId: input.userId,
  });

/** Select only the latest submission for each reviewer/staff pair, including equal-time ties. */
const latestStaffReview = (client: Pick<DrizzleClient, "select">) => {
  const newer = alias(userReview, "newerStaffReview");
  return notExists(
    client
      .select({ id: newer.id })
      .from(newer)
      .where(
        and(
          eq(newer.authorUserId, userReview.authorUserId),
          eq(newer.targetUserId, userReview.targetUserId),
          or(
            gt(newer.createdAt, userReview.createdAt),
            and(eq(newer.createdAt, userReview.createdAt), gt(newer.id, userReview.id)),
          ),
        ),
      ),
  );
};

/** Read the signed-in player's current submissions without identifiers or IP addresses. */
export const listUserReviewForGetUserStaffReviews = (
  client: Pick<DrizzleClient, "select">,
  ctx: { userId: string },
) =>
  client
    .select({
      targetUserId: userReview.targetUserId,
      positive: userReview.positive,
      review: userReview.review,
    })
    .from(userReview)
    .where(and(eq(userReview.authorUserId, ctx.userId), latestStaffReview(client)));

/** Append a submission so changing a rating preserves its history. One statement owns the write. */
export const insertUserReviewForUpsertStaffReview = (
  client: Pick<DrizzleClient, "insert">,
  input: { staffUserId: string; positive: boolean; review: string },
  ctx: { userId: string; userIp: string },
) =>
  client.insert(userReview).values({
    id: nanoid(),
    targetUserId: input.staffUserId,
    authorUserId: ctx.userId,
    authorIp: ctx.userIp ?? "unknown",
    positive: input.positive,
    review: input.review,
  });

/** Read rating revisions for owner analytics; written feedback and IP addresses are unnecessary. */
export const listStaffReviewRatings = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      authorUserId: userReview.authorUserId,
      targetUserId: userReview.targetUserId,
      positive: userReview.positive,
      createdAt: userReview.createdAt,
    })
    .from(userReview)
    .orderBy(asc(userReview.createdAt), asc(userReview.id));

/** Read current staff for the owner review overview, including those without ratings. */
export const listReviewedStaff = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      userId: userData.userId,
      username: userData.username,
      role: userData.role,
      avatar: userData.avatar,
    })
    .from(userData)
    .where(ne(userData.role, "USER"))
    .orderBy(asc(userData.username));

/** Page through current anonymous feedback after the caller has verified owner access. */
export const listStaffReviewFeedback = (
  client: Pick<DrizzleClient, "select">,
  input: {
    staffUserId: string;
    positive?: boolean;
    cursor?: { id: string; createdAt: Date };
  },
) =>
  client
    .select({
      id: userReview.id,
      positive: userReview.positive,
      review: userReview.review,
      createdAt: userReview.createdAt,
    })
    .from(userReview)
    .where(
      and(
        eq(userReview.targetUserId, input.staffUserId),
        latestStaffReview(client),
        input.positive === undefined
          ? undefined
          : eq(userReview.positive, input.positive),
        input.cursor
          ? or(
              lt(userReview.createdAt, input.cursor.createdAt),
              and(
                eq(userReview.createdAt, input.cursor.createdAt),
                lt(userReview.id, input.cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(userReview.createdAt), desc(userReview.id))
    .limit(21);

/** Build the `automatedModeration` selection for `getUserModerationSummary`, using predicates on `userId`. */
export const selectAutomatedModerationForGetUserModerationSummary = (
  client: Pick<DrizzleClient, "select">,
  targetUserId: string,
) =>
  client
    .select({
      totalEntries: count(),
      sexual:
        sql<number>`SUM(CASE WHEN ${automatedModeration.sexual} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      sexual_minors:
        sql<number>`SUM(CASE WHEN ${automatedModeration.sexual_minors} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      harassment:
        sql<number>`SUM(CASE WHEN ${automatedModeration.harassment} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      harassment_threatening:
        sql<number>`SUM(CASE WHEN ${automatedModeration.harassment_threatening} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      hate: sql<number>`SUM(CASE WHEN ${automatedModeration.hate} = true THEN 1 ELSE 0 END)`.mapWith(
        Number,
      ),
      hate_threatening:
        sql<number>`SUM(CASE WHEN ${automatedModeration.hate_threatening} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      illicit:
        sql<number>`SUM(CASE WHEN ${automatedModeration.illicit} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      illicit_violent:
        sql<number>`SUM(CASE WHEN ${automatedModeration.illicit_violent} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      self_harm:
        sql<number>`SUM(CASE WHEN ${automatedModeration.self_harm} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      self_harm_intent:
        sql<number>`SUM(CASE WHEN ${automatedModeration.self_harm_intent} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      self_harm_instructions:
        sql<number>`SUM(CASE WHEN ${automatedModeration.self_harm_instructions} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      violence:
        sql<number>`SUM(CASE WHEN ${automatedModeration.violence} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
      violence_graphic:
        sql<number>`SUM(CASE WHEN ${automatedModeration.violence_graphic} = true THEN 1 ELSE 0 END)`.mapWith(
          Number,
        ),
    })
    .from(automatedModeration)
    .where(eq(automatedModeration.userId, targetUserId));

/** Build the `userData` update for `tradeBan`, setting `isTradeBanned`, using predicates on `userId`. */
export const updateUserDataForTradeBan = (
  client: Pick<DrizzleClient, "update">,
  report: { reportedUserId: string },
) =>
  client
    .update(userData)
    .set({ isTradeBanned: true })
    .where(eq(userData.userId, report.reportedUserId));

/** Build the `userReport` insert for `insertUserReport`. */
export const insertUserReportForInsertUserReport = (
  client: Pick<DrizzleClient, "insert">,
  id: string,
  info: {
    userId: string;
    reportedUserId: string;
    system: string;
    infraction: unknown;
    aiInterpretation: string;
    reason: string;
    prediction: ModerationDecision | null;
    additionalContext: AdditionalContext[];
  },
) =>
  client.insert(userReport).values({
    id,
    reporterUserId: info.userId,
    reportedUserId: info.reportedUserId,
    system: info.system,
    infraction: info.infraction,
    aiInterpretation: info.aiInterpretation,
    reason: sanitize(info.reason),
    predictedStatus:
      info.prediction && info.prediction.outcome !== "INSUFFICIENT_EVIDENCE"
        ? info.prediction.outcome
        : null,
    predictedAt: info.prediction ? new Date() : null,
    predictionModel: info.prediction ? OPENAI_MODERATION_MODEL : null,
    promptVersion: info.prediction ? MODERATION_PROMPT_VERSION : null,
    additionalContext: info.additionalContext,
  });

/** Persist a moderation report with a generated ID and return that ID after the insert completes. */
export const insertUserReport = async (
  client: DrizzleClient,
  info: {
    userId: string;
    reportedUserId: string;
    system: string;
    infraction: unknown;
    additionalContext: AdditionalContext[];
    reason: string;
    aiInterpretation: string;
    prediction: ModerationDecision | null;
  },
) => {
  const id = nanoid();
  await insertUserReportForInsertUserReport(client, id, info);
  return id;
};

/**
 * Insert an automated moderation report
 * @param client - The database client
 * @param info - The information to insert
 */
export const insertAutomatedModeration = async (
  client: DrizzleClient,
  info: {
    userId: string;
    content: string;
    relationType: AutomoderationCategory;
    categories: {
      sexual: boolean;
      sexual_minors: boolean;
      harassment: boolean;
      harassment_threatening: boolean;
      hate: boolean;
      hate_threatening: boolean;
      illicit: boolean;
      illicit_violent: boolean;
      self_harm: boolean;
      self_harm_intent: boolean;
      self_harm_instructions: boolean;
      violence: boolean;
      violence_graphic: boolean;
    };
  },
) => {
  await client.insert(automatedModeration).values({
    id: nanoid(),
    userId: info.userId,
    content: info.content,
    relationType: info.relationType,
    ...info.categories,
  });
};

/** Table alias for captured source joins, keeping its columns distinct from other participants. */
const capturedSource = alias(sanctionTombstone, "capturedSource");

/** Build the `userReport` lookup for `recordSanctionTombstone`, selecting only `id`, using the configured predicates. */
export const findUserReportForRecordSanctionTombstone = (
  client: Pick<DrizzleClient, "query">,

  userId: string,
) =>
  client.query.userReport.findFirst({
    columns: { id: true },
    where: activeSanctionReportsWhere(userId),
  });

/** Build the `userData` lookup for `recordSanctionTombstone`, selecting only `lastIp`, using predicates on `userId`. */
export const findUserDataForRecordSanctionTombstone = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    columns: { lastIp: true },
    where: eq(userData.userId, userId),
  });

/**
 * Build the `sanctionTombstone` insert from `userReport` for `recordSanctionTombstone`,
 * using the configured predicates, updating duplicate keys.
 */
export const insertSanctionTombstoneForRecordSanctionTombstone = (
  client: Pick<DrizzleClient, "insert" | "select">,
  userId: string,
  sanction: SQL<"BAN" | "SILENCE">,
  hashes: { emailHash: null | string; accountHashes: string[] },
) =>
  client
    .insert(sanctionTombstone)
    .select(
      client
        .select({
          userId: sql`${userId}`.as("userId"),
          sourceId: userReport.id,
          sanction: sanction.as("sanction"),
          sanctionEndsAt: userReport.banEnd,
          emailHash: sql`${hashes.emailHash}`.as("emailHash"),
          // INSERT SELECT bypasses column encoders; produce SQL JSON for arrays.
          accountHashes: sql`CAST(${JSON.stringify(hashes.accountHashes)} AS JSON)`.as(
            "accountHashes",
          ),
          ipHashes: sql`JSON_ARRAY()`.as("ipHashes"),
          carryoverReportIds: sql`JSON_ARRAY()`.as("carryoverReportIds"),
          createdAt: sql`CURRENT_TIMESTAMP(3)`.as("createdAt"),
        })
        .from(userReport)
        .where(activeSanctionReportsWhere(userId)),
    )
    .onDuplicateKeyUpdate({
      set: {
        emailHash: hashes.emailHash,
        accountHashes: hashes.accountHashes,
      },
    });

/** Build the `historicalIp` listing for `recordSanctionTombstone`, selecting only `ip`, using predicates on `userId`. */
export const listHistoricalIpForRecordSanctionTombstone = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.historicalIp.findMany({
    columns: { ip: true },
    where: eq(historicalIp.userId, userId),
  });

/**
 * Build the `sanctionTombstone` update for `retainSanctionIps`, setting `ipHashes`,
 * using predicates on `userId` and `sanctionEndsAt`.
 */
export const updateSanctionTombstoneForRetainSanctionIps = (
  client: Pick<DrizzleClient, "update">,
  hashes: string[],
  userId: string,
) =>
  client
    .update(sanctionTombstone)
    .set({
      ipHashes: sql`JSON_MERGE_PRESERVE(${sanctionTombstone.ipHashes}, ${sql.join(
        hashes.map(
          (hash) =>
            sql`IF(JSON_CONTAINS(${sanctionTombstone.ipHashes}, JSON_QUOTE(${hash})), JSON_ARRAY(), JSON_ARRAY(${hash}))`,
        ),
        sql`, `,
      )})`,
    })
    .where(
      and(
        eq(sanctionTombstone.userId, userId),
        gt(sanctionTombstone.sanctionEndsAt, sql`CURRENT_TIMESTAMP(3)`),
      ),
    );

/** Unexpired tombstones; registration matches them in memory. */
export const fetchActiveSanctionTombstones = (client: DrizzleClient) =>
  client.query.sanctionTombstone.findMany({
    where: gt(sanctionTombstone.sanctionEndsAt, new Date()),
  });

/**
 * Build the `sanctionTombstone` update for `discardUnpublishedSanctions`, setting
 * `carryoverReportIds`, using predicates on `carryoverReportIds`.
 */
export const updateSanctionTombstoneForDiscardUnpublishedSanctions = (
  client: Pick<DrizzleClient, "update">,
  reportId: string,
  accountAbsent: (userId: string) => SQL<unknown>,
  userId: string,
) =>
  client
    .update(sanctionTombstone)
    .set({
      carryoverReportIds: sql`JSON_REMOVE(${sanctionTombstone.carryoverReportIds}, JSON_UNQUOTE(JSON_SEARCH(${sanctionTombstone.carryoverReportIds}, 'one', ${reportId})))`,
    })
    .where(
      and(
        accountAbsent(userId),
        sql`JSON_CONTAINS(${sanctionTombstone.carryoverReportIds}, JSON_QUOTE(${reportId}))`,
      ),
    );

/** Execute the database statement for `discardUnpublishedSanctions`. */
export const executeRowsForDiscardUnpublishedSanctions = (
  client: Pick<DrizzleClient, "execute">,
  userId: string,
  reportIds: string[],
  accountAbsent: (userId: string) => SQL<unknown>,
) =>
  client.execute(sql`
    DELETE ${userReport}, ${userReportComment}, ${actionLog} FROM ${userReport}
    LEFT JOIN ${userReportComment} ON ${eq(userReportComment.reportId, userReport.id)}
    LEFT JOIN ${actionLog} ON ${and(eq(actionLog.relatedId, userReport.id), eq(actionLog.tableName, "userReport"), eq(actionLog.userId, userId))}
    WHERE ${and(eq(userReport.reportedUserId, userId), eq(userReport.system, "sanction_carryover"), inArray(userReport.id, reportIds), accountAbsent(userId))}
  `);

/** Execute the database statement for `insertRecord`. */
export const executeRowsForInsertRecord = (
  client: Pick<DrizzleClient, "execute">,
  table: typeof userReport | typeof userReportComment | typeof actionLog,
  values: Record<string, unknown>,
  guard: undefined | SQL<unknown>,
) => insertValuesWhere(client, table, values, guard, { ignoreDuplicate: true });

/**
 * Build the `sanctionTombstone` update for `reapplySanctions`, setting
 * `carryoverReportIds`, using predicates on `carryoverReportIds`.
 */
export const updateSanctionTombstoneForReapplySanctions = (
  client: Pick<DrizzleClient, "update">,
  reportId: string,
  accountAbsent: (userId: string) => SQL<unknown>,
  userId: string,
  reportExists: SQL<unknown>,
  match: { tombstones: import("@/drizzle/schema").SanctionTombstone[] },
  unchangedSource: (source: SanctionTombstone) => SQL<unknown> | undefined,
) =>
  client
    .update(sanctionTombstone)
    .set({
      carryoverReportIds: sql`JSON_ARRAY_APPEND(${sanctionTombstone.carryoverReportIds}, '$', ${reportId})`,
    })
    .where(
      and(
        accountAbsent(userId),
        reportExists,
        or(...match.tombstones.map(unchangedSource)),
        sql`NOT JSON_CONTAINS(${sanctionTombstone.carryoverReportIds}, JSON_QUOTE(${reportId}))`,
      ),
    );

/** Match the authorized status so a pending dismissal cannot overwrite a concurrent sanction. */
export const executeResultForUpdateSanctionReport = (
  client: Pick<DrizzleClient, "execute">,
  sources: undefined | SQL<unknown>,
  decision: {
    status: import("@/drizzle/schema").ReportAction;
    adminResolved: false | true;
    banEnd?: undefined | null | Date;
  },
  activeEnd: undefined | null | Date,
  sanction: "BAN" | "SILENCE",
  endsAt: Date,
  report: { id: string; status: BanState },
) =>
  client.execute(sql`
    UPDATE ${userReport}
    LEFT JOIN ${sanctionTombstone} ON ${sources}
    LEFT JOIN ${accountDeletion} ON ${and(eq(accountDeletion.userId, userReport.reportedUserId), ne(accountDeletion.phase, "COMPLETE"))}
    LEFT JOIN ${storeUserIdAlias} ON ${and(eq(storeUserIdAlias.oldUserId, userReport.reportedUserId), sql`LEFT(${storeUserIdAlias.newUserId}, ${DELETED_STORE_USER_PREFIX.length}) = BINARY ${DELETED_STORE_USER_PREFIX}`)}
    LEFT JOIN ${sanctionTombstone} capturedSource ON ${and(eq(capturedSource.userId, userReport.reportedUserId), eq(capturedSource.sourceId, userReport.id))}
    SET ${userReport.status} = ${decision.status},
        ${userReport.adminResolved} = ${decision.adminResolved},
        ${userReport.updatedAt} = CURRENT_TIMESTAMP(3),
        ${decision.banEnd !== undefined ? sql`${userReport.banEnd} = ${sql.param(decision.banEnd, userReport.banEnd)},` : sql``}
        ${sanctionTombstone.sanction} = ${activeEnd ? sql`${sanction}` : sanctionTombstone.sanction},
        ${sanctionTombstone.sanctionEndsAt} = ${sql.param(endsAt, sanctionTombstone.sanctionEndsAt)}
    WHERE ${and(eq(userReport.id, report.id), eq(userReport.status, report.status), ne(userReport.status, "REPORT_CLEARED"), activeEnd ? or(and(isNull(accountDeletion.userId), isNull(storeUserIdAlias.oldUserId)), isNotNull(capturedSource.sourceId)) : undefined)}
  `);

/** Execute the database statement for `removeExpiredSanctionTombstones`. */
export const executeRowsForRemoveExpiredSanctionTombstones = (
  client: Pick<DrizzleClient, "execute">,
  expired: undefined | SQL<unknown>,
) =>
  client.execute(sql`
      UPDATE ${userReport}
      INNER JOIN ${sanctionTombstone} ON ${and(eq(userReport.id, sanctionTombstone.sourceId), eq(userReport.reportedUserId, sanctionTombstone.userId))}
      SET ${userReport.status} = 'REPORT_CLEARED', ${userReport.adminResolved} = TRUE, ${userReport.updatedAt} = CURRENT_TIMESTAMP(3)
      WHERE ${and(expired, inArray(userReport.status, [...ActiveBanStates, ...ActiveSilenceStates]), gt(userReport.banEnd, sql`CURRENT_TIMESTAMP(3)`))}
    `);

/** Build the `sanctionTombstone` deletion for `removeExpiredSanctionTombstones`, using the configured predicates. */
export const deleteSanctionTombstoneForRemoveExpiredSanctionTombstones = (
  client: Pick<DrizzleClient, "delete">,
  expired: undefined | SQL<unknown>,
) => client.delete(sanctionTombstone).where(expired);

/** Current bans and silences, including timeouts, at both preflight and persistence. */
const activeSanctionReportsWhere = (userId: string) =>
  and(
    eq(userReport.reportedUserId, userId),
    inArray(userReport.status, [...ActiveBanStates, ...ActiveSilenceStates]),
    gt(userReport.banEnd, new Date()),
  );

/** Raw reporter and subject relations; subject-facing reads redact the reporter. */
const reportUsersRelations = {
  reporterUser: { columns: userCardColumns },
  reportedUser: { columns: userCardColumns },
} as const;

/** Save a later evidence-based review without changing the original prediction, staff outcome or sanctions. */
export const updateUserReportReassessment = (
  client: Pick<DrizzleClient, "update">,
  report: { id: string; updatedAt: Date },
  review: {
    observedAt: string;
    evidence: ModerationEvidence;
    decision: ModerationDecision;
  },
) =>
  client
    .update(userReport)
    .set({
      infraction: sql`JSON_SET(${userReport.infraction}, '$.moderationReview', CAST(${JSON.stringify(review)} AS JSON), '$.moderationOutcome', ${review.decision.outcome})`,
    })
    .where(
      and(
        eq(userReport.id, report.id),
        eq(userReport.updatedAt, report.updatedAt),
        or(
          sql`JSON_EXTRACT(${userReport.infraction}, '$.moderationReview.observedAt') IS NULL`,
          sql`JSON_UNQUOTE(JSON_EXTRACT(${userReport.infraction}, '$.moderationReview.observedAt')) < ${review.observedAt}`,
        ),
      ),
    );
