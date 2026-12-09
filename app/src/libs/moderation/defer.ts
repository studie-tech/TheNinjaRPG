import * as Sentry from "@sentry/nextjs";
import { after } from "next/server";
import { MODERATION_PROMPT_VERSION } from "@/drizzle/constants";
import { enrichModerationEvidence } from "@/libs/moderation/accountContext";
import {
  buildModerationEvidence,
  type ModerationEvidence,
} from "@/libs/moderation/evidence";
import { MODERATION_POLICY } from "@/libs/moderation/policy";
import { generateModerationDecision, moderateContent } from "@/libs/moderator";
import {
  findUserReportWithUsers,
  updateUserReportForCreate,
  updateUserReportReassessment,
} from "@/queries/reports";
import type { DrizzleClient } from "@/server/db";
import { flushSafe } from "@/server/utils/sentry";

/** Schedule only after the content write succeeds; scans must not delay posting. */
export const deferModeration = (
  client: DrizzleClient,
  info: Parameters<typeof moderateContent>[1],
) => {
  // Anchor conversation context to posting time, even if the callback starts later.
  const snapshot = {
    ...info,
    createdAt: info.createdAt ?? new Date(),
    observedAt: new Date(),
  };
  after(async () => {
    try {
      await moderateContent(client, snapshot);
    } catch (error) {
      Sentry.captureException(error, {
        tags: { source: "deferredModeration", relationType: snapshot.relationType },
        extra: { relationId: snapshot.relationId },
      });
      await flushSafe();
    }
  });
};

/** Schedule only after the report is saved; staff review it whether or not the prediction arrives. */
export const deferReportPrediction = (
  client: DrizzleClient,
  evidence: ModerationEvidence,
  reportId: string,
) => {
  after(async () => {
    try {
      const enriched = await enrichModerationEvidence(client, evidence, {
        excludeReportId: reportId,
      });
      const prediction = await generateModerationDecision(client, enriched, {
        excludeReportId: reportId,
      });
      await updateUserReportForCreate(
        client,
        { ...prediction, evidence: enriched },
        reportId,
      );
    } catch (error) {
      Sentry.captureException(error, {
        tags: { source: "deferredReportPrediction", surface: evidence.surface },
        extra: { reportId },
      });
      await flushSafe();
    }
  });
};

/** Revisit new party responses without overwriting the original prediction used by evaluation. */
export const deferReportReassessment = (client: DrizzleClient, reportId: string) => {
  after(async () => {
    try {
      const report = await findUserReportWithUsers(client, reportId);
      if (!report || report.status === "REPORT_CLEARED" || !report.reportedUserId)
        return;
      const observedAt = new Date().toISOString();
      const stored =
        report.infraction && typeof report.infraction === "object"
          ? (report.infraction as Record<string, unknown>).moderationEvidence
          : undefined;
      const source =
        stored &&
        typeof stored === "object" &&
        "target" in stored &&
        "conversation" in stored
          ? {
              ...(stored as ModerationEvidence),
              version: MODERATION_PROMPT_VERSION,
              policy: MODERATION_POLICY,
              sourceObservedAt:
                (stored as ModerationEvidence).sourceObservedAt ??
                (stored as ModerationEvidence).observedAt ??
                report.createdAt.toISOString(),
              observedAt,
            }
          : buildModerationEvidence({
              infraction: report.infraction,
              context: report.additionalContext,
              system: report.system,
              reportedUserId: report.reportedUserId,
              reporterReason: report.reason,
              observedAt: new Date(observedAt),
              sourceObservedAt: report.createdAt,
            });
      const evidence = await enrichModerationEvidence(client, source, {
        excludeReportId: reportId,
      });
      const { decision } = await generateModerationDecision(client, evidence, {
        excludeReportId: reportId,
      });
      await updateUserReportReassessment(client, report, {
        observedAt,
        evidence,
        decision,
      });
    } catch (error) {
      Sentry.captureException(error, {
        tags: { source: "deferredReportReassessment" },
        extra: { reportId },
      });
      await flushSafe();
    }
  });
};
