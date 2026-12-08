import { z } from "zod";

export const MODERATION_REVIEW_OUTCOMES = [
  "VIOLATION",
  "NO_VIOLATION",
  "HANDLED_ELSEWHERE",
  "INSUFFICIENT_EVIDENCE",
] as const;
export const MODERATION_REVIEW_RULES = [
  "HARASSMENT",
  "THREATS",
  "HATE",
  "SEXUAL",
  "DOXXING",
  "MALICIOUS_LINKS",
  "PUBLIC_TOPICS",
  "IMPERSONATION",
  "LANGUAGE",
  "TROLLING",
  "ACCOUNT_ABUSE",
  "EXPLOIT",
  "OTHER",
  "NONE",
] as const;
export const MODERATION_SHADOW_POLICY = "content-triage-shadow-v1";
export const shadowDecisionSchema = z.object({
  disposition: z.enum(["REVIEW", "CLEAR", "ABSTAIN"]),
  rule: z.enum(MODERATION_REVIEW_RULES),
  reasoning: z.string().min(1).max(4000),
});
export type ShadowDecision = z.infer<typeof shadowDecisionSchema>;
