import type React from "react";
import type { UserReport } from "@/drizzle/schema";
import Image from "@/layout/Image";
import type { UserWithRelations } from "@/routers/profile";
import { parseHtml } from "@/utils/parse";
import { canSeeSecretData } from "@/utils/permissions";
import type { ModerationDecision } from "@/validators/moderation";

type InfractionData = {
  title?: string;
  summary?: string;
  content?: string;
  image?: string;
  moderationOutcome?: string;
  moderationDecision?: ModerationDecision;
  moderationReview?: { decision: ModerationDecision; observedAt: string };
  moderationEvidence?: { observedAt?: string; sourceObservedAt?: string };
};

const ParsedReportJson: React.FC<{
  report: Pick<
    UserReport,
    | "id"
    | "reason"
    | "infraction"
    | "aiInterpretation"
    | "predictedStatus"
    | "system"
    | "createdAt"
  >;
  viewer: NonNullable<UserWithRelations>;
}> = (props) => {
  const infraction = props.report.infraction as InfractionData | null;
  const assessmentObservedAt =
    infraction?.moderationReview?.observedAt ??
    infraction?.moderationEvidence?.observedAt;
  const sourceObservedAt = infraction?.moderationEvidence?.sourceObservedAt;
  return (
    <div>
      <b>Report Reason:</b> {parseHtml(props.report.reason)}
      <br />
      {infraction?.title && (
        <div className="py-5">
          <b>Reported Title:</b>
          <hr />
          {parseHtml(infraction.title)}
          <br />
          <br />
        </div>
      )}
      {infraction?.summary && (
        <div className="py-5">
          <b>Reported Summary:</b>
          <hr />
          {parseHtml(infraction.summary)}
          <br />
          <br />
        </div>
      )}
      {infraction?.content && (
        <div className="py-5">
          <b>Reported Content:</b>
          <hr />
          {parseHtml(infraction.content)}
        </div>
      )}
      {(props.report.aiInterpretation || infraction?.moderationOutcome) && (
        <div className="py-5">
          <b>AI Interpretation:</b>
          <hr />
          {props.report.aiInterpretation}
          {canSeeSecretData(props.viewer.role) && (
            <div>
              <b>AI Review:</b>{" "}
              {infraction?.moderationOutcome === "INSUFFICIENT_EVIDENCE"
                ? "Insufficient evidence — human investigation needed"
                : (infraction?.moderationOutcome ?? props.report.predictedStatus)}
            </div>
          )}
        </div>
      )}
      {(infraction?.moderationReview?.decision ?? infraction?.moderationDecision) && (
        <div className="py-5">
          <b>AI assessment:</b>
          {assessmentObservedAt && (
            <p className="text-muted-foreground text-sm">
              Review cutoff: {new Date(assessmentObservedAt).toLocaleString()}
            </p>
          )}
          {sourceObservedAt && (
            <p className="text-muted-foreground text-sm">
              Source captured: {new Date(sourceObservedAt).toLocaleString()}
            </p>
          )}
          <p>
            {
              (infraction?.moderationReview?.decision ?? infraction?.moderationDecision)
                ?.reasoning
            }
          </p>
          {(
            infraction?.moderationReview?.decision ?? infraction?.moderationDecision
          )?.missingEvidence.map((item) => (
            <p key={item}>Needs verification: {item}</p>
          ))}
        </div>
      )}
      {infraction?.image && (
        <div className="py-5">
          <b>Image:</b>
          <hr />
          <Image
            src={infraction.image}
            width={100}
            className="w-full"
            alt="ReportingImage"
          />
        </div>
      )}
      <b>System:</b> {props.report.system}
      <br />
      <b>Report time</b> {props.report.createdAt.toLocaleString()}
      <br />
      <b>Report ID</b> {props.report.id}
    </div>
  );
};

export default ParsedReportJson;
