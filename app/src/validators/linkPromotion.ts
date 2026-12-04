import { z } from "zod";
import {
  MAX_LINK_PROMOTION_DESCRIPTION_LENGTH,
  MAX_LINK_PROMOTION_POINTS,
} from "@/drizzle/constants";

export const linkPromotionSchema = z.object({
  description: z
    .string()
    .trim()
    .max(
      MAX_LINK_PROMOTION_DESCRIPTION_LENGTH,
      `The description must be at most ${MAX_LINK_PROMOTION_DESCRIPTION_LENGTH} characters`,
    )
    .optional(),
  url: z
    .string()
    .trim()
    .max(191, "The link must be at most 191 characters")
    .pipe(
      z.url({
        protocol: /^https?$/,
        error: "Please enter a valid http:// or https:// URL",
      }),
    ),
  isPublic: z.boolean().refine((value) => value, {
    message:
      "Check the link while signed out and confirm that the promotion is public.",
  }),
});

export const linkPromotionReviewSchema = z.object({
  id: z.string().min(1, "Promotion ID is required"),
  points: z
    .int("Points must be a whole number")
    .min(0, "Points must be at least 0")
    .max(
      MAX_LINK_PROMOTION_POINTS,
      `Points cannot exceed ${MAX_LINK_PROMOTION_POINTS}`,
    ),
});

export type LinkPromotionInput = z.infer<typeof linkPromotionSchema>;
export type LinkPromotionReviewInput = z.infer<typeof linkPromotionReviewSchema>;
