import { createHash } from "node:crypto";
import type { UserReport } from "@/drizzle/schema";
import type { ModerationEvidence } from "@/libs/moderation/evidence";
import { buildModerationEvidence } from "@/libs/moderation/evidence";
import type { ShadowDecision } from "@/validators/moderationReview";

/** Fingerprint the supplied evidence and original prediction without retaining another copy of private messages. */
export const moderationReviewSnapshot = (report: UserReport) => {
  const visibility =
    report.infraction &&
    typeof report.infraction === "object" &&
    "moderationVisibility" in report.infraction
      ? report.infraction.moderationVisibility
      : undefined;
  const evidence = buildModerationEvidence({
    infraction: report.infraction,
    context: report.additionalContext,
    system: report.system,
    sourceId: report.id,
    reportedUserId: report.reportedUserId ?? undefined,
    reporterReason: report.reason,
    visibility:
      visibility === "public" || visibility === "private" ? visibility : undefined,
  });
  const evidenceHash = createHash("sha256")
    .update(
      JSON.stringify({
        evidence,
        status: report.status,
        updatedAt: report.updatedAt.toISOString(),
        reporterUserId: report.reporterUserId,
        predictedStatus: report.predictedStatus,
        predictedAt: report.predictedAt?.toISOString(),
        predictionModel: report.predictionModel,
        promptVersion: report.promptVersion,
      }),
    )
    .digest("hex");
  return { evidence, evidenceHash };
};

/** Text-only account, image and battle evidence cannot authorize a shadow content recommendation. */
export const constrainShadowDecision = (
  system: string,
  decision: ShadowDecision,
): ShadowDecision => {
  if (
    ["user_profile", "concept_art", "battle_log"].includes(system) ||
    ["ACCOUNT_ABUSE", "EXPLOIT"].includes(decision.rule)
  ) {
    return {
      disposition: "ABSTAIN",
      rule: decision.rule,
      reasoning:
        "Restricted account, image or battle evidence requires human verification. No action proposed.",
    };
  }
  return decision;
};

/** Missing evidence is a deterministic abstention and does not spend a model call. */
export const shadowEvidenceGate = (
  evidence: ModerationEvidence,
): ShadowDecision | null => {
  // Legacy conversation reports cannot establish which public-topic rules applied.
  if (evidence.surface === "conversation_comment" && evidence.visibility === "unknown")
    return {
      disposition: "ABSTAIN",
      rule: "OTHER",
      reasoning:
        "Report-time conversation visibility is unavailable. Human verification is required; no action proposed.",
    };
  if (["user_profile", "concept_art", "battle_log"].includes(evidence.surface))
    return constrainShadowDecision(evidence.surface, {
      disposition: "ABSTAIN",
      rule: evidence.surface === "user_profile" ? "ACCOUNT_ABUSE" : "OTHER",
      reasoning: "Missing verified evidence",
    });
  if (!Object.values(evidence.target).some((value) => value.trim()))
    return {
      disposition: "ABSTAIN",
      rule: "OTHER",
      reasoning:
        "The target content is unavailable. Human verification is required; no action proposed.",
    };
  return null;
};
