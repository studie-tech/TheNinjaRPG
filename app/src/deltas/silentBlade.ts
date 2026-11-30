import type { SbTraining } from "@/libs/silentBlade/content";
import {
  keepLatestDated,
  type SbProgress,
  type SbRecord,
} from "@/libs/silentBlade/progress";
import type { UserCachePatch, UserDelta } from "@/validators/userCache";

/** Apply a confirmed Shadow Den purchase: the new level and the marks it cost. */
export const getSilentBladeTrainingUpdate =
  (id: SbTraining, result: { level: number; marksSpent: number }) =>
  (current: SbProgress): SbProgress => ({
    ...current,
    marks: current.marks - result.marksSpent,
    training: { ...current.training, [id]: result.level },
  });

/**
 * Apply a verified claim: the marks it brought home, the elusive target it took and, when
 * it improved the contract's record, that record. A daily or elusive contract's record
 * replaces the previous day's or week's.
 */
export const getSilentBladeClaimUpdate =
  (result: {
    marksEarned: number;
    key: string;
    record: SbRecord | null;
    tookElusiveTarget: boolean;
  }) =>
  (current: SbProgress): SbProgress => ({
    ...current,
    marks: current.marks + result.marksEarned,
    elusiveTally: current.elusiveTally + (result.tookElusiveTarget ? 1 : 0),
    contracts: result.record
      ? {
          ...keepLatestDated(current.contracts, result.key),
          [result.key]: result.record,
        }
      : current.contracts,
  });

/**
 * The profile changes of a verified claim: the daily contract's reward for the player and
 * their village, and when it was paid, if this claim paid it. Any other claim leaves the
 * profile as it was.
 */
export const getShadowDenReportUserUpdate = (duty: {
  reward: { ryo: number; prestige: number; villageTokens: number } | null;
  villageId: string | null;
  paidAt: Date;
}): { userDelta: UserDelta; userPatch?: UserCachePatch } =>
  duty.reward
    ? {
        userDelta: rewardDelta(duty.reward, duty.villageId),
        userPatch: { silentBladeDutyAt: duty.paidAt },
      }
    : { userDelta: {} };

/** The profile change of starting the week's elusive contract: its one attempt is spent. */
export const getElusiveAttemptUserUpdate = (
  at: Date,
): { userDelta: UserDelta; userPatch: UserCachePatch } => ({
  userDelta: {},
  userPatch: { silentBladeElusiveAt: at },
});

/** The profile changes of a paid elusive bounty, for the player and their village. */
export const getElusiveBountyUserUpdate = (paid: {
  bounty: { ryo: number; prestige: number; villageTokens: number };
  villageId: string | null;
}): { userDelta: UserDelta; userPatch?: UserCachePatch } => ({
  userDelta: rewardDelta(paid.bounty, paid.villageId),
});

/** A payout's ryo and prestige for the player, and its tokens for their village. */
const rewardDelta = (
  reward: { ryo: number; prestige: number; villageTokens: number },
  villageId: string | null,
): UserDelta => ({
  money: reward.ryo,
  villagePrestige: reward.prestige,
  ...(villageId ? { village: { id: villageId, tokens: reward.villageTokens } } : {}),
});
