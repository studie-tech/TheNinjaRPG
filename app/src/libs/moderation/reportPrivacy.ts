import type { UserRole } from "@/drizzle/constants";
import { canModerate, canSeeIps } from "@/utils/permissions";

export const AUTOMATED_REPORT_REASON =
  "Automated content review. A moderator must review the source evidence before taking action.";

/** Account investigations use the existing IP-investigation permission and are withheld from the case's subject. */
export const reportForViewer = <
  T extends {
    system: string;
    aiInterpretation: string;
    infraction: unknown;
    reportedUserId: string | null;
    reporterUserId?: string | null;
    reason: string;
  },
>(
  source: T,
  viewer: { userId: string; role: UserRole },
): T => {
  // A battle summary can quote retained actions even after the log and access rule expire.
  const report =
    source.system === "battle_log" && !canModerate(viewer.role)
      ? { ...source, aiInterpretation: "" }
      : source;
  if (
    !report.infraction ||
    typeof report.infraction !== "object" ||
    Array.isArray(report.infraction)
  )
    return report;
  const evidenceRecord = report.infraction as Record<string, unknown>;
  const authorized = viewer.userId !== report.reportedUserId && canSeeIps(viewer.role);
  if (authorized) return report;
  const {
    moderationDecision: _decision,
    moderationReview: _review,
    moderationEvidence,
    ...infraction
  } = evidenceRecord;
  if (
    moderationEvidence &&
    typeof moderationEvidence === "object" &&
    !Array.isArray(moderationEvidence)
  ) {
    const { accountContext: _accounts, ...sourceEvidence } =
      moderationEvidence as Record<string, unknown>;
    // A report subject can be named by the reporter without having fought in the battle.
    // Leave the battle link subject to the live access check, even after the log expires.
    if (!canModerate(viewer.role)) delete sourceEvidence.battle;
    infraction.moderationEvidence = sourceEvidence;
  }
  return { ...report, infraction };
};
