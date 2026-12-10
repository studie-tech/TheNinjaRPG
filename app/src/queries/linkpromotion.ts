/**
 * Database access for linkpromotion; authorization and transaction scopes stay in callers.
 */
import { desc, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import type { UserRole } from "@/drizzle/constants";
import { linkPromotion, staffAudit, userData } from "@/drizzle/schema";
import { liveStaffAuditParticipantJoins } from "@/queries/staffAudit";
import type { DrizzleClient } from "@/server/db";
import { canReviewLinkPromotions } from "@/utils/permissions";

/** Build the `linkPromotion` listing for `getLinkPromotions`, using predicates on `reviewed` and `userId`. */
export const listLinkPromotionForGetLinkPromotions = (
  client: Pick<DrizzleClient, "query">,
  user: {
    role: UserRole;
  },
  input: { userId: string; limit: number },
  skip: number,
) =>
  client.query.linkPromotion.findMany({
    where: canReviewLinkPromotions(user.role)
      ? eq(linkPromotion.reviewed, false)
      : eq(linkPromotion.userId, input.userId),
    with: {
      user: {
        columns: { username: true },
      },
    },
    offset: skip,
    limit: input.limit,
    orderBy: desc(linkPromotion.createdAt),
  });

/** Build the `linkPromotion` lookup for `submitLinkPromotion`, using predicates on `url`. */
export const findLinkPromotionForSubmitLinkPromotion = (
  client: Pick<DrizzleClient, "query">,
  input: { url: string },
) =>
  client.query.linkPromotion.findFirst({
    where: eq(linkPromotion.url, input.url),
  });

/** Build the `linkPromotion` insert for `submitLinkPromotion`. */
export const insertLinkPromotionForSubmitLinkPromotion = (
  client: Pick<DrizzleClient, "insert">,
  ctx: { userId: string },
  input: { url: string; description?: string },
) =>
  client.insert(linkPromotion).values({
    id: nanoid(),
    userId: ctx.userId,
    url: input.url,
    description: input.description ?? "",
    points: 0,
    reviewed: false,
  });

/** Build the `linkPromotion` lookup for `reviewLinkPromotion`, using predicates on `id`. */
export const findLinkPromotionForReviewLinkPromotion = (
  client: Pick<DrizzleClient, "query">,
  input: { id: string },
) =>
  client.query.linkPromotion.findFirst({
    where: eq(linkPromotion.id, input.id),
  });

/** Review, reputation grant and receipt commit once under the same unreviewed-link guard. */
export const updateLinkPromotionForReviewLinkPromotion = (
  client: Pick<DrizzleClient, "execute">,
  input: { points: number; id: string },
  ctx: { userId: string },
  receiptId: string,
) =>
  client.execute(sql`UPDATE ${linkPromotion}
    JOIN ${userData} ON ${userData.userId} = ${linkPromotion.userId}
    JOIN ${staffAudit} ON ${staffAudit.id} = ${receiptId} AND ${staffAudit.actorId} = ${ctx.userId}
      AND ${staffAudit.targetId} = ${userData.userId} AND ${staffAudit.appliedAt} IS NULL
    ${liveStaffAuditParticipantJoins()}
    SET ${linkPromotion.points} = ${input.points}, ${linkPromotion.reviewed} = true,
      ${linkPromotion.reviewedBy} = ${ctx.userId}, ${linkPromotion.reviewedAt} = CURRENT_TIMESTAMP(3),
      ${userData.reputationPoints} = ${userData.reputationPoints} + ${input.points},
      ${userData.reputationPointsTotal} = ${userData.reputationPointsTotal} + ${input.points},
      ${staffAudit.appliedAt} = CURRENT_TIMESTAMP(3)
    WHERE ${linkPromotion.id} = ${input.id} AND ${linkPromotion.reviewed} = false`);
