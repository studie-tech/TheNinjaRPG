import { z } from "zod";
import {
  SURVEY_DESCRIPTION_MAX_LENGTH,
  SURVEY_MAX_REPUTATION_REWARD,
  SURVEY_SCORE_MAX,
  SURVEY_SCORE_MIN,
} from "@/drizzle/constants";

export const createSurveySchema = z.object({
  title: z.string().trim().min(3).max(255),
  description: z.string().trim().min(3).max(SURVEY_DESCRIPTION_MAX_LENGTH),
  reputationReward: z.number().int().min(0).max(SURVEY_MAX_REPUTATION_REWARD),
});
export type CreateSurveySchema = z.infer<typeof createSurveySchema>;

export const submitSurveySchema = z.object({
  surveyId: z.string().min(1).max(191),
  score: z
    .number({
      error: `Choose a score from ${SURVEY_SCORE_MIN} to ${SURVEY_SCORE_MAX}.`,
    })
    .int()
    .min(SURVEY_SCORE_MIN)
    .max(SURVEY_SCORE_MAX),
  description: z
    .string()
    .trim()
    .min(3, "Please describe your opinion.")
    .max(SURVEY_DESCRIPTION_MAX_LENGTH),
});
export type SubmitSurveySchema = z.infer<typeof submitSurveySchema>;
