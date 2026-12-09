import { z } from "zod";
import { TimeUnits } from "@/drizzle/constants";
import type { UserCard } from "@/queries/userColumns";
import { DAY_S } from "@/utils/time";

export const systems = [
  "forum_comment",
  "conversation_comment",
  "user_profile",
  "concept_art",
  "battle_log",
] as const;

export const userReportSchema = z.object({
  system: z.enum(systems),
  system_id: z.string(),
  reported_userId: z.string(),
  reason: z.string().min(1).max(10000),
});

export type UserReportSchema = z.infer<typeof userReportSchema>;

export const reportCommentSchema = z.object({
  comment: z.string().min(10).max(5000),
  object_id: z.string(),
  banTime: z.number().min(0).max(100),
  banTimeUnit: z.enum(TimeUnits),
});

export type ReportCommentSchema = z.infer<typeof reportCommentSchema>;

export const userReviewSchema = z.object({
  staffUserId: z.string(),
  review: z.string().trim().max(10000),
  positive: z.boolean(),
});
export type UserReviewSchema = z.infer<typeof userReviewSchema>;

export type AdditionalContext = Omit<UserCard, "isElder"> & {
  isElder?: boolean;
  authorId?: string;
  id?: string;
  content: string;
  createdAt: Date;
};

export const modBotPerformanceSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]).default(30),
  interval: z.enum(["daily", "weekly"]).default("daily"),
  surface: z.enum(["all", "conversation", "forum", "profile", "other"]).default("all"),
});
export type ModBotPerformanceInput = z.infer<typeof modBotPerformanceSchema>;

/** UTC calendar dates shared by the activity filters and server aggregation. */
export const reportStatisticsSchema = z
  .object({
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    interval: z.enum(["daily", "weekly"]).default("daily"),
  })
  // UTC calendar helpers interpret years below 0100 as years in the twentieth century.
  .refine((value) => value.startDate >= "0100-01-01", {
    message: "Choose dates in year 0100 or later.",
    path: ["startDate"],
  })
  .refine((value) => value.startDate <= value.endDate, {
    message: "Start date must be on or before end date.",
    path: ["endDate"],
  })
  .refine(
    (value) =>
      new Date(value.endDate).getTime() - new Date(value.startDate).getTime() <
      366 * DAY_S * 1000,
    { message: "Choose a range of at most 366 days.", path: ["endDate"] },
  );
export type ReportStatisticsInput = z.infer<typeof reportStatisticsSchema>;
