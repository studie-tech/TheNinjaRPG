import {
  RECRUIT_RANK_MILESTONES,
  type RecruitEligibilityReason,
  type RecruitMilestoneRank,
  type RecruitMilestoneStatus,
  type UserRank,
} from "@/drizzle/constants";
import type { RecruitReferral as RecruitReferralRow } from "@/drizzle/schema";
import { findCompletedPaypalReferral } from "@/queries/paypal";
import {
  findLiveRecruitmentRewardParticipants,
  findRecruiterMilestoneRecipient,
  findRecruitReferralForAwardRecruitRankMilestones,
  findUserDataForAwardRecruitRankMilestones2,
  incrementRecruiterScalarReward,
  insertActionLogForAwardRecruitRankMilestones,
  insertRecruitmentRewardsForAwardRecruitRankMilestones,
  insertRecruitRankMilestoneForAwardRecruitRankMilestones,
  markRecruitMilestoneRecipientUnavailable,
  selectHistoricalIpForIsIpSharedWithOtherAccount,
  selectRecruitRankMilestoneForAwardRecruitRankMilestones,
  selectRecruitRankMilestoneForFetchRecruitMilestoneSummary,
  selectRecruitReferralForFetchRecruitMilestoneSummary,
  selectUserDataForIsIpSharedWithOtherAccount,
  updateUserDataForAwardRecruitRankMilestones,
} from "@/queries/recruitment";
import type { DrizzleClient } from "@/server/db";
import { runRewardTasks } from "@/server/utils/concurrency";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { logError } from "@/server/utils/sentry";
import { prepareStaffAudit, requireStaffAuditWrite } from "@/server/utils/staffAudit";

/** Deliver the exact recruiter benefit, publishing a receipt when staff entitlement requires one. */
export const deliverRecruiterScalarReward = async (
  client: DrizzleClient,
  input: Parameters<typeof incrementRecruiterScalarReward>[1] & { sourceId: string },
) => {
  // Admission at the ordinary UPDATE orders the whole reward before a concurrent promotion.
  const ordinary = await incrementRecruiterScalarReward(client, input);
  if (ordinary.rowsAffected) return true;
  const isDelivered = async () =>
    input.paypalReferralId &&
    (await findCompletedPaypalReferral(client, input.paypalReferralId)).length > 0;
  if (await isDelivered()) return false;
  const isRecruiterUnavailable = async () => {
    const [participants] = await findLiveRecruitmentRewardParticipants(
      client,
      input.actorId,
      input.recruiterId,
    );
    return !!participants && participants.recruiterId === null;
  };
  const auditId = await prepareStaffAudit(client, {
    actorId: input.actorId,
    targetId: input.recruiterId,
    allowBannedActor: true,
    kind: "RECRUITMENT_REWARD",
    sourceId: input.sourceId,
    changes: [
      {
        field: input.field,
        effect: "delta",
        party: "target",
        before: null,
        after: input.amount,
      },
    ],
  });
  if (!auditId) {
    if (await isRecruiterUnavailable()) return false;
    throw new Error("Recruitment reward participants changed");
  }
  const paid = await incrementRecruiterScalarReward(client, input, auditId);
  if (!paid.rowsAffected && ((await isDelivered()) || (await isRecruiterUnavailable())))
    return false;
  requireStaffAuditWrite(paid.rowsAffected);
  return true;
};

/**
 * How many milestones of RECRUIT_RANK_MILESTONES a shinobi rank holds.
 */
const MILESTONE_LADDER_POSITION: Record<UserRank, number> = {
  STUDENT: 0,
  GENIN: 1,
  CHUNIN: 2,
  JONIN: 3,
  "ELITE JONIN": 4,
  NONE: 0,
};

/**
 * Milestones a player holding `rank` has reached, lowest first. A promotion that skips a rank
 * still reaches the milestones below it.
 */
export const milestonesReachedAt = (rank: UserRank) =>
  RECRUIT_RANK_MILESTONES.slice(0, MILESTONE_LADDER_POSITION[rank] ?? 0);

/** True when the value is a real client IP rather than a missing-header placeholder. */
export const isKnownIp = (ip: string | null | undefined): ip is string =>
  !!ip && ip.trim() !== "" && ip !== "unknown";

export type RecruitEligibility = {
  isEligible: boolean;
  reason: RecruitEligibilityReason;
};

/**
 * Whether an IP is already recorded for any account other than `userId`, in HistoricalIp or
 * as UserData.lastIp. Anonymous VisitorLog tracking is ignored, since every visitor hits it
 * before signing up. Signup uses it to tell a player's first account from a further one.
 */
export const isIpSharedWithOtherAccount = async (
  client: DrizzleClient,
  ip: string,
  userId: string,
) => {
  const [historical, lastIp] = await Promise.all([
    selectHistoricalIpForIsIpSharedWithOtherAccount(client, ip, userId),
    selectUserDataForIsIpSharedWithOtherAccount(client, ip, userId),
  ]);
  return historical.length > 0 || lastIp.length > 0;
};

/**
 * Decide at signup whether a referral may earn rank milestone rewards.
 *
 * The recruit is ineligible when its signup IP is shared with another account (recruiter
 * included; see `isIpSharedWithOtherAccount`). Without a client IP there is nothing to
 * compare (`isSignupIpShared` is null), so the referral stays eligible and the reason
 * records that it was not checked.
 */
export const recruitSignupEligibility = (props: {
  recruitUserId: string;
  recruiterId: string;
  isSignupIpShared: boolean | null;
}): RecruitEligibility => {
  const { recruitUserId, recruiterId, isSignupIpShared } = props;
  if (recruiterId === recruitUserId)
    return { isEligible: false, reason: "SELF_REFERRAL" };
  if (isSignupIpShared === null) return { isEligible: true, reason: "IP_UNKNOWN" };
  if (isSignupIpShared) return { isEligible: false, reason: "SHARED_IP" };
  return { isEligible: true, reason: "IP_NOT_SHARED" };
};

export type RecruitMilestoneOutcome = {
  rank: RecruitMilestoneRank;
  status: RecruitMilestoneStatus;
  reputation: number;
};

/**
 * Record the rank milestones a recruit reaches by holding `rank`, paying the recruiter for
 * each one the first time it is reached by an eligible referral.
 *
 * Call after any write that sets a recruit's rank. Every milestone is a row keyed on
 * (recruit, rank); the INSERT IGNORE of that row is the claim, and the reputation increment,
 * the RecruitmentRewards history row and the ActionLog entry commit in the same transaction,
 * so concurrent promotions, retries, demotion and re-promotion, or a recreated character can
 * never pay a milestone twice. Milestones that are not paid (ineligible referral, missing
 * referral record, deleted recruiter) are still recorded so they can never pay later.
 *
 * Returns the milestones recorded by this call.
 */
export const awardRecruitRankMilestones = async (props: {
  client: DrizzleClient;
  recruitUserId: string;
  recruiterId: string | null | undefined;
  rank: UserRank;
  /** Reuse the promotion transaction and leave retries and rollback to its caller. */
  inTransaction?: boolean;
}): Promise<RecruitMilestoneOutcome[]> => {
  const { client, recruitUserId, recruiterId, rank, inTransaction = false } = props;
  const reached = milestonesReachedAt(rank);
  if (!recruiterId || reached.length === 0) return [];

  // Query
  const [referral, recorded, recruit] = await runRewardTasks(inTransaction)([
    () => findRecruitReferralForAwardRecruitRankMilestones(client, recruitUserId),
    () =>
      selectRecruitRankMilestoneForAwardRecruitRankMilestones(
        client,
        recruitUserId,
        reached,
      ),
    () => findUserDataForAwardRecruitRankMilestones2(client, recruitUserId),
  ]);
  const recordedRanks = new Set(recorded.map((r) => r.rank));
  const pending = reached.filter((m) => !recordedRanks.has(m.rank));
  if (pending.length === 0) return [];

  // Mutate
  const award = async (tx: DrizzleClient) => {
    // Classification and payment share the existing claim lock, so promotion cannot hide a staff benefit.
    const [recruiter] = await findRecruiterMilestoneRecipient(tx, recruiterId);
    const isRecruiterUnavailable = async () => {
      // Promotion may already have established a read view before the recipient retired.
      const [participants] = await findLiveRecruitmentRewardParticipants(
        tx,
        recruitUserId,
        recruiterId,
        true,
      );
      if (!participants) throw new Error("Recruitment reward participants changed");
      return participants.recruiterId === null;
    };
    if (!recruiter && referral?.isEligible) await isRecruiterUnavailable();
    const outcomes: RecruitMilestoneOutcome[] = pending.map((m) => {
      const status: RecruitMilestoneStatus = !referral?.isEligible
        ? "INELIGIBLE"
        : !recruiter
          ? "NO_RECRUITER"
          : "PAID";
      return {
        rank: m.rank,
        status,
        reputation: status === "PAID" ? m.reputation : 0,
      };
    });
    const applied: RecruitMilestoneOutcome[] = [];
    for (const outcome of outcomes) {
      const claim = await insertRecruitRankMilestoneForAwardRecruitRankMilestones(
        tx,
        recruitUserId,
        recruiterId,
        outcome,
      );
      // Another request recorded this milestone first.
      if (claim.rowsAffected === 0) continue;
      applied.push(outcome);
      if (outcome.status !== "PAID") continue;
      const auditId =
        recruiter &&
        (recruiter.role !== "USER" ||
          recruiter.staffAccount ||
          recruiter.staffAuditTracked)
          ? await prepareStaffAudit(tx, {
              actorId: recruitUserId,
              targetId: recruiterId,
              allowBannedActor: true,
              kind: "RECRUITMENT_REWARD",
              sourceId: outcome.rank,
              changes: [
                {
                  field: "reputationPoints",
                  effect: "delta",
                  party: "target",
                  before: null,
                  after: outcome.reputation,
                },
              ],
            })
          : undefined;
      const recordUnavailable = async () => {
        if (!(await isRecruiterUnavailable())) return false;
        await markRecruitMilestoneRecipientUnavailable(tx, recruitUserId, outcome.rank);
        outcome.status = "NO_RECRUITER";
        outcome.reputation = 0;
        return true;
      };
      if (auditId === null) {
        if (await recordUnavailable()) continue;
        throw new Error("Recruitment reward participants changed");
      }
      const paid = await updateUserDataForAwardRecruitRankMilestones(
        tx,
        outcome,
        recruiterId,
        auditId,
      );
      if (paid.rowsAffected === 0) {
        if (await recordUnavailable()) continue;
        throw new Error("Recruiter disappeared while paying a rank milestone");
      }
      await insertRecruitmentRewardsForAwardRecruitRankMilestones(
        tx,
        recruiterId,
        recruitUserId,
        outcome,
      );
      await insertActionLogForAwardRecruitRankMilestones(
        tx,
        recruitUserId,
        outcome,
        recruiterId,
        recruit,
      );
    }
    return applied;
  };
  return inTransaction
    ? award(client)
    : retryOnDeadlock(() => client.transaction((tx) => award(tx)));
};

/**
 * `awardRecruitRankMilestones` for callers whose own write has already committed (quest and
 * item rewards, staff edits). A failure is reported rather than thrown so it cannot fail the
 * player's request after their promotion landed; nothing is recorded in that case, and the
 * next promotion records every milestone still missing below it. Existing transaction
 * callers propagate failures so the promotion and its milestone payment roll back together.
 */
export const awardRecruitRankMilestonesSafely = async (
  props: Parameters<typeof awardRecruitRankMilestones>[0],
) => {
  if (props.inTransaction) return awardRecruitRankMilestones(props);
  try {
    return await awardRecruitRankMilestones(props);
  } catch (error) {
    logError(error, "Failed to record recruit rank milestones", {
      recruitUserId: props.recruitUserId,
      rank: props.rank,
    });
    return [];
  }
};

/** What the recruiter is told about a recruit's eligibility; never which account or IP. */
export type RecruitEligibilityDisplay = "ELIGIBLE" | "SHARED_IP" | "UNVERIFIED";

/**
 * Reduce a referral's internal eligibility reason to what the recruitment page shows. A recruit
 * without a referral record was never checked and is treated like an unverified one.
 */
export const toRecruitEligibilityDisplay = (
  referral: Pick<RecruitReferralRow, "isEligible" | "eligibilityReason"> | undefined,
): RecruitEligibilityDisplay => {
  if (referral?.isEligible) return "ELIGIBLE";
  if (
    referral?.eligibilityReason === "SHARED_IP" ||
    referral?.eligibilityReason === "BACKFILL_SHARED_IP"
  ) {
    return "SHARED_IP";
  }
  return "UNVERIFIED";
};

/**
 * Eligibility and milestone ledger for every recruit of `recruiterId`, shaped for the
 * recruitment page. Milestones list every rank on the ladder, marking the ones reached.
 */
export const fetchRecruitMilestoneSummary = async (
  client: DrizzleClient,
  recruiterId: string,
) => {
  const [referrals, milestones] = await Promise.all([
    selectRecruitReferralForFetchRecruitMilestoneSummary(client, recruiterId),
    selectRecruitRankMilestoneForFetchRecruitMilestoneSummary(client, recruiterId),
  ]);
  const referralByRecruit = new Map(referrals.map((r) => [r.recruitUserId, r]));
  const milestonesByRecruit = new Map<string, typeof milestones>();
  for (const milestone of milestones) {
    const list = milestonesByRecruit.get(milestone.recruitUserId) ?? [];
    list.push(milestone);
    milestonesByRecruit.set(milestone.recruitUserId, list);
  }
  const recruitIds = new Set([
    ...referralByRecruit.keys(),
    ...milestonesByRecruit.keys(),
  ]);
  return [...recruitIds].map((recruitUserId) => {
    const recorded = milestonesByRecruit.get(recruitUserId) ?? [];
    return {
      recruitUserId,
      eligibility: toRecruitEligibilityDisplay(referralByRecruit.get(recruitUserId)),
      milestones: RECRUIT_RANK_MILESTONES.map((m) => {
        const row = recorded.find((r) => r.rank === m.rank);
        return {
          rank: m.rank,
          reputation: m.reputation,
          reached: !!row,
          paid: row?.status === "PAID",
          status: row?.status ?? null,
          reputationAwarded: row?.reputationAwarded ?? 0,
        };
      }),
    };
  });
};
