import { z } from "zod";
import {
  IMG_AVATAR_DEFAULT,
  TRIAL_LEADERBOARD_LIMIT,
  TRIAL_MAX_BOSSES,
  TRIAL_MIN_BOSSES,
  TrialStatuses,
} from "@/drizzle/constants";
import { ObjectiveReward, type ObjectiveRewardType } from "@/validators/rewards";

/** Empty reward template for initializing Trial level or completion rewards. */
export const emptyTrialReward = (): ObjectiveRewardType => ObjectiveReward.parse({});

/** Default array of 10 empty leaderboard rewards (index 0 = Rank #1 .. index 9 = Rank #10). */
export const emptyTrialLeaderboardRewards = (): ObjectiveRewardType[] =>
  Array.from({ length: TRIAL_LEADERBOARD_LIMIT }, () => emptyTrialReward());

export const TrialBossEntrySchema = z.object({
  aiId: z.string().min(1, "Select an AI opponent"),
  isFinalBoss: z.boolean(),
});

export type TrialBossEntry = z.infer<typeof TrialBossEntrySchema>;
export type TrialBossEntryInput = z.input<typeof TrialBossEntrySchema>;

export const TrialValidatorRawSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(191),
  description: z.string().trim().min(1, "Description is required").max(5000),
  image: z.string().url().prefault(IMG_AVATAR_DEFAULT),
  status: z.enum(TrialStatuses).prefault("HIDDEN"),
  startsAt: z.coerce.date().nullable().prefault(null),
  endsAt: z.coerce.date().nullable().prefault(null),
  statScalingPercent: z.coerce.number().min(0).max(500).prefault(10),
  tagScalingPercent: z.coerce.number().min(0).max(500).prefault(10),
  bosses: z
    .array(TrialBossEntrySchema)
    .min(
      TRIAL_MIN_BOSSES,
      `A Trial needs at least ${TRIAL_MIN_BOSSES - 1} sub-bosses and 1 final boss`,
    )
    .max(
      TRIAL_MAX_BOSSES,
      `A Trial can have at most ${TRIAL_MAX_BOSSES - 1} sub-bosses and 1 final boss`,
    ),
  levelReward: ObjectiveReward.prefault(() => ObjectiveReward.parse({})),
  completionReward: ObjectiveReward.prefault(() => ObjectiveReward.parse({})),
  leaderboardRewards: z
    .array(ObjectiveReward)
    .length(
      TRIAL_LEADERBOARD_LIMIT,
      `Leaderboard rewards must define ${TRIAL_LEADERBOARD_LIMIT} rank slots (1–${TRIAL_LEADERBOARD_LIMIT})`,
    )
    .prefault(() => emptyTrialLeaderboardRewards()),
});

export const TrialValidator = TrialValidatorRawSchema.superRefine((data, ctx) => {
  if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "End date must be after the start date",
    });
  }
  const finalCount = data.bosses.filter((boss) => boss.isFinalBoss).length;
  if (finalCount !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["bosses"],
      message: "A Trial must have exactly one final boss",
    });
  }
  const lastBoss = data.bosses[data.bosses.length - 1];
  if (lastBoss && !lastBoss.isFinalBoss) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["bosses"],
      message: "The final boss must be the last boss in the Trial",
    });
  }
});

export type TrialValidatorType = z.infer<typeof TrialValidator>;
export type TrialValidatorInput = z.input<typeof TrialValidator>;
