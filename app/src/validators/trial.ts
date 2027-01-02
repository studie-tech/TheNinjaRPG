import { z } from "zod";
import {
  IMG_AVATAR_DEFAULT,
  TRIAL_MAX_BOSSES,
  TRIAL_MAX_LEVEL,
  TRIAL_MIN_BOSSES,
  TrialStatuses,
} from "@/drizzle/constants";
import { ObjectiveReward, type ObjectiveRewardType } from "@/validators/rewards";

/** Empty reward template for initializing Trial level or completion rewards. */
export const emptyTrialReward = (): ObjectiveRewardType => ObjectiveReward.parse({});

export const TrialBossEntrySchema = z.object({
  aiId: z.string().min(1, "Select an AI opponent"),
  isFinalBoss: z.boolean(),
  levelRewards: z
    .array(ObjectiveReward)
    .length(TRIAL_MAX_LEVEL, `Each boss must define ${TRIAL_MAX_LEVEL} level rewards`),
});

export type TrialBossEntry = z.infer<typeof TrialBossEntrySchema>;
export type TrialBossEntryInput = z.input<typeof TrialBossEntrySchema>;

export const TrialValidatorRawSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(191),
  description: z.string().trim().min(1, "Description is required").max(5000),
  image: z.string().url().prefault(IMG_AVATAR_DEFAULT),
  status: z.enum(TrialStatuses).prefault("HIDDEN"),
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
  completionReward: ObjectiveReward.prefault(() => ObjectiveReward.parse({})),
});

export const TrialValidator = TrialValidatorRawSchema.superRefine((data, ctx) => {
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
