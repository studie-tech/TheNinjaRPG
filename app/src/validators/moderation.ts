import { z } from "zod";

export const moderationOutcomeSchema = z.enum([
  "REPORT_CLEARED",
  "OFFICIAL_WARNING",
  "SILENCE_ACTIVATED",
  "BAN_ACTIVATED",
  "INSUFFICIENT_EVIDENCE",
]);

export const moderationDecisionSchema = z
  .object({
    outcome: moderationOutcomeSchema,
    reasoning: z.string().min(1),
    missingEvidence: z.array(z.string().min(1)),
  })
  .refine(
    (decision) =>
      decision.outcome !== "INSUFFICIENT_EVIDENCE" ||
      decision.missingEvidence.length > 0,
    {
      message: "Insufficient evidence must identify the missing checks",
      path: ["missingEvidence"],
    },
  );
export type ModerationDecision = z.infer<typeof moderationDecisionSchema>;
export type ModerationOutcome = z.infer<typeof moderationOutcomeSchema>;

export const nsfwClassificationSchema = z.object({
  isNsfw: z.boolean(),
  reason: z.string(),
});

export const updateReasonValidationSchema = z.object({
  allowUpdate: z.boolean(),
  comment: z.string(),
});
