/**
 * Database access for recruitment; authorization and transaction scopes stay in callers.
 */

import {
  and,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  ne,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import {
  REFERRAL_REPUTATION_SHARE,
  type RecruitMilestoneRank,
  type RecruitMilestoneStatus,
} from "@/drizzle/constants";
import {
  actionLog,
  historicalIp,
  paypalTransaction,
  recruitmentRewards,
  recruitRankMilestone,
  recruitReferral,
  staffAudit,
  storeUserIdAlias,
  stripePayment,
  userData,
} from "@/drizzle/schema";
import { env } from "@/env/server.mjs";
import { liveStaffAuditParticipantJoins } from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";
import { stripeIsLive } from "@/server/utils/stripe/client";

/** Table alias for buyer user joins, keeping its columns distinct from other participants. */
const buyerUser = alias(userData, "buyerUserData");

/** Table alias for ref transaction joins, keeping its columns distinct from other participants. */
const refTransaction = alias(paypalTransaction, "refTransaction");

/** Table alias for recruiter user joins, keeping its columns distinct from other participants. */
const recruiterUser = alias(userData, "recruiterUserData");

/** Table alias for main transaction joins, keeping its columns distinct from other participants. */
const mainTransaction = alias(paypalTransaction, "mainTransaction");

/** Table alias for recruiter joins, keeping its columns distinct from other participants. */
const recruiter = alias(userData, "stripeReferralRecruiter");

/** Table alias for buyer joins, keeping its columns distinct from other participants. */
const buyer = alias(userData, "stripeReferralBuyer");

/** Build the `mainTransaction` selection for `GET`, including predicates on `reputationPoints`, `amount`, `type`. */
export const selectMainTransactionForGET = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      originalTransactionId: mainTransaction.transactionId,
      referralId: sql<string>`COALESCE(${refTransaction.id}, CONCAT('paypal-referral:', SHA2(${mainTransaction.id}, 256)))`,
      referralAmount: refTransaction.reputationPoints,
      createdById: mainTransaction.createdById,
      transactionUpdatedDate: mainTransaction.transactionUpdatedDate,
      invoiceId: mainTransaction.invoiceId,
      amount: mainTransaction.amount,
      reputationPoints: mainTransaction.reputationPoints,
      currency: mainTransaction.currency,
      recruiterId: recruiterUser.userId,
      referalTransactionId: refTransaction.transactionId,
    })
    .from(mainTransaction)
    .leftJoin(buyerUser, eq(mainTransaction.createdById, buyerUser.userId))
    .leftJoin(recruiterUser, eq(buyerUser.recruiterId, recruiterUser.userId))
    .leftJoin(
      refTransaction,
      and(
        eq(mainTransaction.invoiceId, refTransaction.invoiceId),
        eq(refTransaction.affectedUserId, buyerUser.recruiterId),
        eq(refTransaction.type, "REFERRAL"),
      ),
    )
    .leftJoin(recruitmentRewards, eq(recruitmentRewards.id, refTransaction.id))
    .where(
      and(
        gt(
          sql`COALESCE(${refTransaction.reputationPoints}, FLOOR(${mainTransaction.reputationPoints} * ${REFERRAL_REPUTATION_SHARE}))`,
          0,
        ),
        gt(mainTransaction.amount, 0),
        eq(mainTransaction.type, "REP_PURCHASE"),
        eq(mainTransaction.status, "COMPLETED"),
        isNotNull(mainTransaction.invoiceId),
        isNotNull(buyerUser.recruiterId),
        or(
          isNull(refTransaction.id),
          and(
            like(refTransaction.id, "paypal-referral:%"),
            eq(refTransaction.type, "REFERRAL"),
            or(
              eq(refTransaction.status, "PENDING"),
              and(
                eq(refTransaction.status, "COMPLETED"),
                isNull(recruitmentRewards.id),
              ),
            ),
          ),
        ),
        gte(mainTransaction.createdAt, buyerUser.createdAt),
      ),
    );

/**
 * Build the `stripePayment` selection for `awardStripeReferralReputation`, including
 * predicates on `id`, `grantedAt`, `reviewRequired`.
 */
export const selectStripePaymentForAwardStripeReferralReputation = (
  client: Pick<DrizzleClient, "select">,
  rewardId: SQL<string>,
) =>
  client
    .select({
      rewardId,
      buyerId: buyer.userId,
      buyerCreatedAt: buyer.createdAt,
      recruiterId: recruiter.userId,
      recruiterCreatedAt: recruiter.createdAt,
      reputationPoints: stripePayment.reputationPoints,
    })
    .from(stripePayment)
    .innerJoin(buyer, eq(buyer.userId, stripePayment.createdById))
    .innerJoin(recruiter, eq(recruiter.userId, buyer.recruiterId))
    .leftJoin(recruitmentRewards, eq(recruitmentRewards.id, rewardId))
    .where(
      and(
        isNull(recruitmentRewards.id),
        isNotNull(stripePayment.grantedAt),
        eq(stripePayment.reviewRequired, false),
        eq(stripePayment.federalStatus, "NONE"),
        eq(
          stripePayment.isSandbox,
          env.NODE_ENV === "production" ? false : !stripeIsLive(),
        ),
        gt(stripePayment.reputationPoints, 0),
        gt(stripePayment.amountCents, 0),
        gte(stripePayment.purchasedAt, buyer.createdAt),
        gte(stripePayment.purchasedAt, recruiter.createdAt),
      ),
    );

/** Build the `recruitmentRewards` insert for `awardStripeReferralReputation`. */
export const insertRecruitmentRewardsForAwardStripeReferralReputation = (
  client: Pick<DrizzleClient, "insert">,
  receipt: { rewardId: string; recruiterId: string; buyerId: string },
  amount: number,
) =>
  client.insert(recruitmentRewards).ignore().values({
    id: receipt.rewardId,
    userId: receipt.recruiterId,
    recruitedUserId: receipt.buyerId,
    amount,
    type: "REPUTATION",
  });

/** Admit an ordinary reward or atomically deliver and publish a pending recruitment receipt. */
export const incrementRecruiterScalarReward = (
  client: Pick<DrizzleClient, "execute">,
  input: {
    actorId: string;
    recruiterId: string;
    field: "bank" | "reputationPoints";
    amount: number;
    actorCreatedAt?: Date;
    recruiterCreatedAt?: Date;
    paypalReferralId?: string;
  },
  auditId?: string,
) => {
  const column =
    input.field === "bank" ? sql`recipient.bank` : sql`recipient.reputationPoints`;
  return client.execute(sql`UPDATE ${userData} AS recipient
    INNER JOIN ${userData} AS recruit ON recruit.userId = ${input.actorId}
      ${input.field === "reputationPoints" ? sql`AND recruit.recruiterId = recipient.userId` : sql``}
    ${
      input.paypalReferralId
        ? sql`INNER JOIN ${paypalTransaction} referral
      ON referral.id = ${input.paypalReferralId} AND referral.type = 'REFERRAL'
      AND referral.status = 'PENDING' AND referral.reputationPoints = ${input.amount}
      AND referral.createdById = recruit.userId
      AND referral.affectedUserId = recipient.userId`
        : sql``
    }
    ${
      auditId
        ? sql`INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${auditId}
      AND ${staffAudit.targetId} = recipient.userId
      AND ${staffAudit.actorId} = recruit.userId
      AND ${staffAudit.kind} = 'RECRUITMENT_REWARD' AND ${staffAudit.appliedAt} IS NULL
      ${liveStaffAuditParticipantJoins()}`
        : sql``
    }
    SET ${column} = ${column} + ${input.amount}
      ${input.paypalReferralId ? sql`, referral.status = 'COMPLETED'` : sql``}
      ${input.field === "reputationPoints" ? sql`, recipient.reputationPointsTotal = recipient.reputationPointsTotal + ${input.amount}` : sql``}
      ${auditId ? sql`, ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)` : sql``}
    WHERE recipient.userId = ${input.recruiterId}
      ${input.actorCreatedAt ? sql`AND recruit.createdAt = ${input.actorCreatedAt}` : sql``}
      ${input.recruiterCreatedAt ? sql`AND recipient.createdAt = ${input.recruiterCreatedAt}` : sql``}
      ${auditId ? sql`` : sql`AND recipient.role = 'USER' AND recipient.staffAccount = false AND recipient.staffAuditTracked = false`}
      AND NOT EXISTS (SELECT 1 FROM ${storeUserIdAlias}
        WHERE ${storeUserIdAlias.oldUserId} IN (recipient.userId, recruit.userId))`);
};

/** Build the `historicalIp` selection for `isIpSharedWithOtherAccount`, using predicates on `ip` and `userId`. */
export const selectHistoricalIpForIsIpSharedWithOtherAccount = (
  client: Pick<DrizzleClient, "select">,
  ip: string,
  userId: string,
) =>
  client
    .select({ userId: historicalIp.userId })
    .from(historicalIp)
    .where(and(eq(historicalIp.ip, ip), ne(historicalIp.userId, userId)))
    .limit(1);

/** Build the `userData` selection for `isIpSharedWithOtherAccount`, using predicates on `lastIp` and `userId`. */
export const selectUserDataForIsIpSharedWithOtherAccount = (
  client: Pick<DrizzleClient, "select">,
  ip: string,
  userId: string,
) =>
  client
    .select({ userId: userData.userId })
    .from(userData)
    .where(and(eq(userData.lastIp, ip), ne(userData.userId, userId)))
    .limit(1);

/** Build the `recruitReferral` lookup for `awardRecruitRankMilestones`, using predicates on `recruitUserId`. */
export const findRecruitReferralForAwardRecruitRankMilestones = (
  client: Pick<DrizzleClient, "query">,
  recruitUserId: string,
) =>
  client.query.recruitReferral.findFirst({
    where: eq(recruitReferral.recruitUserId, recruitUserId),
  });

/**
 * Build the `recruitRankMilestone` selection for `awardRecruitRankMilestones`, using
 * predicates on `recruitUserId` and `rank`.
 */
export const selectRecruitRankMilestoneForAwardRecruitRankMilestones = (
  client: Pick<DrizzleClient, "select">,
  recruitUserId: string,
  reached: (
    | { rank: "GENIN"; reputation: 1 }
    | { rank: "CHUNIN"; reputation: 5 }
    | { rank: "JONIN"; reputation: 10 }
    | { rank: "ELITE JONIN"; reputation: 10 }
  )[],
) =>
  client
    .select({ rank: recruitRankMilestone.rank })
    .from(recruitRankMilestone)
    .where(
      and(
        eq(recruitRankMilestone.recruitUserId, recruitUserId),
        inArray(
          recruitRankMilestone.rank,
          reached.map((m) => m.rank),
        ),
      ),
    );

/**
 * Build the `userData` lookup for `awardRecruitRankMilestones`, selecting only
 * `username` and `avatarLight`, using predicates on `userId`.
 */
export const findUserDataForAwardRecruitRankMilestones2 = (
  client: Pick<DrizzleClient, "query">,
  recruitUserId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, recruitUserId),
    columns: { username: true, avatarLight: true },
  });

/** Build the `recruitRankMilestone` insert for `awardRecruitRankMilestones`. */
export const insertRecruitRankMilestoneForAwardRecruitRankMilestones = (
  client: Pick<DrizzleClient, "insert">,
  recruitUserId: string,
  recruiterId: string,
  outcome: {
    rank: RecruitMilestoneRank;
    status: RecruitMilestoneStatus;
    reputation: number;
  },
) =>
  client.insert(recruitRankMilestone).ignore().values({
    recruitUserId,
    recruiterId,
    rank: outcome.rank,
    status: outcome.status,
    reputationAwarded: outcome.reputation,
  });

/** Build the `userData` update for `awardRecruitRankMilestones`, using predicates on `userId`. */
export const updateUserDataForAwardRecruitRankMilestones = (
  client: Pick<DrizzleClient, "update" | "execute" | "select">,
  outcome: { reputation: number },
  recruiterId: string,
  auditId?: string,
) =>
  auditId
    ? client.execute(sql`UPDATE ${userData}
        INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${auditId}
          AND ${staffAudit.targetId} = ${userData.userId}
          AND ${staffAudit.kind} = 'RECRUITMENT_REWARD' AND ${staffAudit.appliedAt} IS NULL
        ${liveStaffAuditParticipantJoins()}
        SET ${userData.reputationPoints} = ${userData.reputationPoints} + ${outcome.reputation},
          ${userData.reputationPointsTotal} = ${userData.reputationPointsTotal} + ${outcome.reputation},
          ${userData.unreadRecruitRewards} = LEAST(${userData.unreadRecruitRewards} + 1, 1000),
          ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
        WHERE ${userData.userId} = ${recruiterId}`)
    : client
        .update(userData)
        .set({
          reputationPoints: sql`${userData.reputationPoints} + ${outcome.reputation}`,
          reputationPointsTotal: sql`${userData.reputationPointsTotal} + ${outcome.reputation}`,
          unreadRecruitRewards: sql`LEAST(${userData.unreadRecruitRewards} + 1, 1000)`,
        })
        .where(
          and(
            eq(userData.userId, recruiterId),
            notExists(
              client
                .select({ id: storeUserIdAlias.oldUserId })
                .from(storeUserIdAlias)
                .where(eq(storeUserIdAlias.oldUserId, recruiterId)),
            ),
          ),
        );

/** Build the `recruitmentRewards` insert for `awardRecruitRankMilestones`. */
export const insertRecruitmentRewardsForAwardRecruitRankMilestones = (
  client: Pick<DrizzleClient, "insert">,
  recruiterId: string,
  recruitUserId: string,
  outcome: { reputation: number },
) =>
  client.insert(recruitmentRewards).values({
    id: nanoid(),
    userId: recruiterId,
    recruitedUserId: recruitUserId,
    amount: outcome.reputation,
    type: "RANK_MILESTONE",
  });

/** Build the `actionLog` insert for `awardRecruitRankMilestones`. */
export const insertActionLogForAwardRecruitRankMilestones = (
  client: Pick<DrizzleClient, "insert">,
  recruitUserId: string,
  outcome: { rank: RecruitMilestoneRank; reputation: number },
  recruiterId: string,
  recruit:
    | { username: undefined | string; avatarLight: undefined | null | string }
    | undefined,
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId: recruitUserId,
    tableName: "user",
    changes: [
      `Recruit reached ${outcome.rank}`,
      `Recruiter ${recruiterId} awarded ${outcome.reputation} reputation points`,
    ],
    relatedId: recruiterId,
    relatedMsg: `Recruit rank milestone: ${recruit?.username ?? recruitUserId} reached ${outcome.rank}`,
    relatedImage: recruit?.avatarLight,
    relatedValue: outcome.reputation,
  });

/** Build the `recruitReferral` selection for `fetchRecruitMilestoneSummary`, using predicates on `recruiterId`. */
export const selectRecruitReferralForFetchRecruitMilestoneSummary = (
  client: Pick<DrizzleClient, "select">,
  recruiterId: string,
) =>
  client
    .select({
      recruitUserId: recruitReferral.recruitUserId,
      isEligible: recruitReferral.isEligible,
      eligibilityReason: recruitReferral.eligibilityReason,
    })
    .from(recruitReferral)
    .where(eq(recruitReferral.recruiterId, recruiterId));

/** Build the `recruitRankMilestone` selection for `fetchRecruitMilestoneSummary`, using predicates on `recruiterId`. */
export const selectRecruitRankMilestoneForFetchRecruitMilestoneSummary = (
  client: Pick<DrizzleClient, "select">,
  recruiterId: string,
) =>
  client
    .select({
      recruitUserId: recruitRankMilestone.recruitUserId,
      rank: recruitRankMilestone.rank,
      status: recruitRankMilestone.status,
      reputationAwarded: recruitRankMilestone.reputationAwarded,
    })
    .from(recruitRankMilestone)
    .where(eq(recruitRankMilestone.recruiterId, recruiterId));

/** Lock live recipient entitlement until the surrounding milestone claim and payment commit. */
export const findRecruiterMilestoneRecipient = (
  client: Pick<DrizzleClient, "select">,
  userId: string,
) =>
  client
    .select({
      userId: userData.userId,
      role: userData.role,
      staffAccount: userData.staffAccount,
      staffAuditTracked: userData.staffAuditTracked,
    })
    .from(userData)
    .where(
      and(
        eq(userData.userId, userId),
        notExists(
          client
            .select({ id: storeUserIdAlias.oldUserId })
            .from(storeUserIdAlias)
            .where(eq(storeUserIdAlias.oldUserId, userId)),
        ),
      ),
    )
    .for("update");

/** Admit an ordinary recruiter's share before a concurrent promotion can require a receipt. */
export const incrementOrdinaryRecruiterPrestige = (
  client: Pick<DrizzleClient, "update">,
  recruiterId: string,
  amount: number,
) =>
  client
    .update(userData)
    .set({ villagePrestige: sql`${userData.villagePrestige} + ${amount}` })
    .where(
      and(
        eq(userData.userId, recruiterId),
        eq(userData.role, "USER"),
        eq(userData.staffAccount, false),
        eq(userData.staffAuditTracked, false),
      ),
    );

/** Diagnose recipient availability; current reads observe retirement after an enclosing transaction's read view. */
export const findLiveRecruitmentRewardParticipants = (
  client: Pick<DrizzleClient, "select">,
  actorId: string,
  recruiterId: string,
  currentRead = false,
) => {
  const actorAlias = alias(storeUserIdAlias, "recruitmentActorAlias");
  const recruiterAlias = alias(storeUserIdAlias, "recruitmentRecipientAlias");
  const query = client
    .select({
      recruiterId: sql<
        string | null
      >`IF(${recruiterAlias.oldUserId} IS NULL, ${recruiterUser.userId}, NULL)`,
    })
    .from(userData)
    .leftJoin(recruiterUser, eq(recruiterUser.userId, recruiterId))
    .leftJoin(recruiterAlias, eq(recruiterAlias.oldUserId, recruiterUser.userId))
    .leftJoin(actorAlias, eq(actorAlias.oldUserId, userData.userId))
    .where(and(eq(userData.userId, actorId), isNull(actorAlias.oldUserId)));
  return currentRead ? query.for("update") : query;
};

/** Deliver the uncapped recruiter share and publish its pending receipt in one atomic statement. */
export const incrementRecruiterPrestigeWithAudit = (
  client: Pick<DrizzleClient, "execute">,
  id: string,
  recruiterId: string,
  amount: number,
) =>
  client.execute(sql`UPDATE ${userData}
  INNER JOIN ${staffAudit} ON ${staffAudit.id} = ${id}
    AND ${staffAudit.targetId} = ${userData.userId}
    AND ${staffAudit.kind} = 'RECRUITMENT_REWARD' AND ${staffAudit.appliedAt} IS NULL
  ${liveStaffAuditParticipantJoins()}
  SET ${userData.villagePrestige} = ${userData.villagePrestige} + ${amount},
    ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
  WHERE ${userData.userId} = ${recruiterId}`);

/** Record an unavailable bonus recipient without claiming that reputation was paid. */
export const markRecruitMilestoneRecipientUnavailable = (
  client: Pick<DrizzleClient, "update">,
  recruitUserId: string,
  rank: RecruitMilestoneRank,
) =>
  client
    .update(recruitRankMilestone)
    .set({ status: "NO_RECRUITER", reputationAwarded: 0 })
    .where(
      and(
        eq(recruitRankMilestone.recruitUserId, recruitUserId),
        eq(recruitRankMilestone.rank, rank),
        eq(recruitRankMilestone.status, "PAID"),
      ),
    );
