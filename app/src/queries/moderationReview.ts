import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { UserReport } from "@/drizzle/schema";
import {
  moderationReview,
  moderationShadow,
  userData,
  userReport,
  userReportComment,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { getModerationEvaluationRoles } from "@/utils/permissions";

/** The candidate cohort contains reported cases only; it is not a sample of all scanned posts. */
export const listModerationReviewCases = (
  client: Pick<DrizzleClient, "query">,
  start: Date,
  end: Date,
  surface: string,
) =>
  client.query.userReport.findMany({
    where: and(
      gte(userReport.createdAt, start),
      lt(userReport.createdAt, end),
      surface === "conversation"
        ? inArray(userReport.system, [
            "comment",
            "privateMessage",
            "conversation_comment",
            "tavern_comment",
          ])
        : surface === "forum"
          ? inArray(userReport.system, ["forumPost", "forum_comment"])
          : surface === "profile"
            ? inArray(userReport.system, ["user_profile", "userNindo", "userAvatar"])
            : surface === "other"
              ? notInArray(userReport.system, [
                  "comment",
                  "privateMessage",
                  "conversation_comment",
                  "tavern_comment",
                  "forumPost",
                  "forum_comment",
                  "user_profile",
                  "userNindo",
                  "userAvatar",
                ])
              : undefined,
    ),
    orderBy: [desc(userReport.createdAt), desc(userReport.id)],
    limit: 200,
  });

/** Read immutable labels and shadow attempts for the selected cases. */
export const listModerationLabels = (
  client: Pick<DrizzleClient, "query">,
  ids: string[],
) =>
  client.query.moderationReview.findMany({
    where: inArray(moderationReview.reportId, ids),
    orderBy: [desc(moderationReview.createdAt), desc(moderationReview.id)],
  });
export const listModerationShadows = (
  client: Pick<DrizzleClient, "query">,
  ids: string[],
) =>
  client.query.moderationShadow.findMany({
    where: inArray(moderationShadow.reportId, ids),
    orderBy: [desc(moderationShadow.createdAt), desc(moderationShadow.id)],
  });
export const findModerationReviewReport = (
  client: Pick<DrizzleClient, "query">,
  id: string,
) => client.query.userReport.findFirst({ where: eq(userReport.id, id) });
export const listModerationDecisionMakers = (
  client: Pick<DrizzleClient, "selectDistinct">,
  reportId: string,
) =>
  client
    .selectDistinct({ userId: userReportComment.userId })
    .from(userReportComment)
    .where(
      and(
        eq(userReportComment.reportId, reportId),
        isNotNull(userReportComment.decision),
      ),
    );

/** Reopened, edited or reattributed cases cannot acquire a label against an obsolete snapshot. */
const reviewSnapshotGuard = (report: UserReport) =>
  and(
    eq(userReport.id, report.id),
    eq(userReport.updatedAt, report.updatedAt),
    eq(userReport.status, report.status),
    eq(userReport.system, report.system),
    eq(userReport.reason, report.reason),
    sql`${userReport.infraction} = CAST(${JSON.stringify(report.infraction)} AS JSON)`,
    sql`${userReport.additionalContext} = CAST(${JSON.stringify(report.additionalContext)} AS JSON)`,
    sql`${userReport.reporterUserId} <=> ${report.reporterUserId}`,
    sql`${userReport.reportedUserId} <=> ${report.reportedUserId}`,
    sql`${userReport.predictedStatus} <=> ${report.predictedStatus}`,
    sql`${userReport.predictedAt} <=> ${report.predictedAt}`,
    sql`${userReport.predictionModel} <=> ${report.predictionModel}`,
    sql`${userReport.promptVersion} <=> ${report.promptVersion}`,
  );

/** Labels have one immutable row per independent reviewer and evidence version; duplicates never replace a label. */
export const insertModerationReview = (
  client: Pick<DrizzleClient, "execute">,
  report: UserReport,
  row: typeof moderationReview.$inferInsert,
) =>
  client.execute(sql`
 INSERT INTO ${moderationReview} (id,reportId,reviewerId,evidenceHash,policyVersion,outcome,\`rule\`,rationale)
 SELECT ${row.id},${row.reportId},${row.reviewerId},${row.evidenceHash},${row.policyVersion},${row.outcome},${row.rule},${row.rationale}
 FROM ${userReport} JOIN ${userData} reviewer ON reviewer.userId = ${row.reviewerId}
 WHERE ${reviewSnapshotGuard(report)} AND reviewer.isBanned = false
 AND reviewer.role IN (${sql.join(
   getModerationEvaluationRoles(report.status).map((role) => sql`${role}`),
   sql`, `,
 )})
 AND NOT (${userReport.reporterUserId} <=> reviewer.userId) AND NOT (${userReport.reportedUserId} <=> reviewer.userId)
 AND NOT EXISTS (SELECT 1 FROM ${userReportComment} c WHERE c.reportId = ${userReport.id} AND c.userId = reviewer.userId AND c.decision IS NOT NULL)`);

/** A unique evidence/policy key admits one paid attempt across concurrent requests. */
export const claimModerationShadow = (
  client: Pick<DrizzleClient, "execute">,
  report: UserReport,
  row: typeof moderationShadow.$inferInsert,
) =>
  client.execute(sql`
 INSERT INTO ${moderationShadow} (id,reportId,requestedById,evidenceHash,policyVersion,model)
 SELECT ${row.id},${row.reportId},${row.requestedById},${row.evidenceHash},${row.policyVersion},${row.model}
 FROM ${userReport} JOIN ${userData} requester ON requester.userId = ${row.requestedById}
 WHERE ${reviewSnapshotGuard(report)} AND requester.isBanned = false
 AND requester.role IN (${sql.join(
   getModerationEvaluationRoles(report.status).map((role) => sql`${role}`),
   sql`, `,
 )})
 AND NOT (${userReport.reportedUserId} <=> requester.userId)`);

/** Only the claimed attempt can finish, and a repeated callback cannot rewrite its result. */
export const finishModerationShadow = (
  client: Pick<DrizzleClient, "update">,
  id: string,
  values: Pick<
    typeof moderationShadow.$inferInsert,
    "state" | "disposition" | "rule" | "reasoning"
  >,
) =>
  client
    .update(moderationShadow)
    .set({ ...values, completedAt: new Date() })
    .where(and(eq(moderationShadow.id, id), eq(moderationShadow.state, "PENDING")));

/** Remove moderation artifacts before their source reports or reviewer/requester accounts are deleted. */
export const deleteModerationReviewsForUser = (
  client: Pick<DrizzleClient, "delete" | "select">,
  id: string,
) =>
  client.delete(moderationReview).where(
    or(
      eq(moderationReview.reviewerId, id),
      inArray(
        moderationReview.reportId,
        client
          .select({ id: userReport.id })
          .from(userReport)
          .where(
            or(eq(userReport.reporterUserId, id), eq(userReport.reportedUserId, id)),
          ),
      ),
    ),
  );
export const deleteModerationShadowsForUser = (
  client: Pick<DrizzleClient, "delete" | "select">,
  id: string,
) =>
  client.delete(moderationShadow).where(
    or(
      eq(moderationShadow.requestedById, id),
      inArray(
        moderationShadow.reportId,
        client
          .select({ id: userReport.id })
          .from(userReport)
          .where(
            or(eq(userReport.reporterUserId, id), eq(userReport.reportedUserId, id)),
          ),
      ),
    ),
  );
/** Evaluation ownership follows a staff character ID rename. */
export const renameModerationReviewUser = (
  client: Pick<DrizzleClient, "update">,
  from: string,
  to: string,
) =>
  client
    .update(moderationReview)
    .set({ reviewerId: to })
    .where(eq(moderationReview.reviewerId, from));
export const renameModerationShadowUser = (
  client: Pick<DrizzleClient, "update">,
  from: string,
  to: string,
) =>
  client
    .update(moderationShadow)
    .set({ requestedById: to })
    .where(eq(moderationShadow.requestedById, from));
