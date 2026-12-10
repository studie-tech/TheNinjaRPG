/**
 * Database access for moderator; authorization and transaction scopes stay in callers.
 */
import { and, asc, desc, eq, gte, isNull, lt, lte, ne } from "drizzle-orm";
import type { Moderation } from "openai/resources/moderations";
import type { AutomoderationCategory } from "@/drizzle/constants";
import {
  MODERATION_BATTLE_ACTION_LIMIT,
  MODERATION_PROMPT_VERSION,
  OPENAI_MODERATION_MODEL,
  REPORT_CONTEXT_WINDOW,
} from "@/drizzle/constants";
import {
  battleAction,
  battleHistory,
  conversation,
  conversationComment,
  forumPost,
  forumThread,
  moderationScan,
  userData,
  userReportComment,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Build the `moderationScan` insert for `moderateContent`. */
export const insertModerationScanForModerateContent = (
  client: Pick<DrizzleClient, "insert">,
  scanId: string,
  userId: string,
  relationId: string,
  relationType: AutomoderationCategory,
  gateModel: string,
) =>
  client.insert(moderationScan).values({
    id: scanId,
    userId,
    relationId,
    relationType,
    gateModel,
    decisionModel: OPENAI_MODERATION_MODEL,
    promptVersion: MODERATION_PROMPT_VERSION,
  });

/** Build the `moderationScan` update for `moderateContent`, using predicates on `id`. */
export const updateModerationScanForModerateContent = (
  client: Pick<DrizzleClient, "update">,
  result: Pick<Moderation, "flagged" | "category_scores">,
  scanId: string,
) =>
  client
    .update(moderationScan)
    .set({
      flagged: result.flagged,
      categoryScores: { ...result.category_scores },
      outcome: result.flagged ? "CHECKING" : "GATE_CLEAR",
      completedAt: result.flagged ? null : new Date(),
    })
    .where(eq(moderationScan.id, scanId));

/** Build the `moderationScan` update for `moderateContent`, using predicates on `id`. */
export const updateModerationScanForModerateContent2 = (
  client: Pick<DrizzleClient, "update">,
  reportId: null | string,
  scanId: string,
) =>
  client
    .update(moderationScan)
    .set({
      outcome: reportId ? "REPORTED" : "DECISION_CLEAR",
      reportId,
      completedAt: new Date(),
    })
    .where(eq(moderationScan.id, scanId));

/** Build the `moderationScan` update for `moderateContent`, using predicates on `id`. */
export const updateModerationScanForModerateContent3 = (
  client: Pick<DrizzleClient, "update">,
  stage: "decision" | "gate" | "report",
  reportId: null | string,
  scanId: string,
) =>
  client
    .update(moderationScan)
    .set({
      outcome: "ERROR",
      errorStage: stage,
      reportId,
      completedAt: new Date(),
    })
    .where(eq(moderationScan.id, scanId));

/** The author and message columns moderation context reads from either comment table. */
const additionalContextColumns = (
  table: typeof conversationComment | typeof forumPost,
) => ({
  id: table.id,
  userId: table.userId,
  authorId: table.authorId,
  username: userData.username,
  avatar: userData.avatar,
  level: userData.level,
  rank: userData.rank,
  isElder: userData.isElder,
  federalStatus: userData.federalStatus,
  isOutlaw: userData.isOutlaw,
  role: userData.role,
  content: table.content,
  createdAt: table.createdAt,
});

/**
 * Build the `conversationComment` selection for `getAdditionalContext`, using
 * predicates on `conversationId`, `id`, `createdAt`.
 */
export const selectConversationCommentForGetAdditionalContext = (
  client: Pick<DrizzleClient, "select">,
  conversationId: string,
  excludeId: undefined | string,
  timestamp: undefined | null | Date,
  followingUntil?: Date,
) =>
  client
    .select(additionalContextColumns(conversationComment))
    .from(conversationComment)
    .innerJoin(userData, eq(conversationComment.userId, userData.userId))
    .where(
      and(
        eq(conversationComment.conversationId, conversationId),
        // Match notices contain no player-written evidence and must not consume the context window.
        isNull(conversationComment.challengeMatch),
        eq(conversationComment.isStaffOnly, false),
        excludeId ? ne(conversationComment.id, excludeId) : undefined,
        followingUntil
          ? and(
              gte(conversationComment.createdAt, timestamp || new Date()),
              lte(conversationComment.createdAt, followingUntil),
            )
          : lt(conversationComment.createdAt, timestamp || new Date()),
      ),
    )
    .orderBy(
      followingUntil
        ? asc(conversationComment.createdAt)
        : desc(conversationComment.createdAt),
      followingUntil ? asc(conversationComment.id) : desc(conversationComment.id),
    )
    .limit(REPORT_CONTEXT_WINDOW);

/**
 * Build the `forumPost` selection for `getAdditionalContext`, using
 * predicates on `threadId`, `id`, `createdAt`.
 */
export const selectForumPostForGetAdditionalContext = (
  client: Pick<DrizzleClient, "select">,
  conversationId: string,
  excludeId: undefined | string,
  timestamp: undefined | null | Date,
  followingUntil?: Date,
) =>
  client
    .select(additionalContextColumns(forumPost))
    .from(forumPost)
    .innerJoin(userData, eq(forumPost.userId, userData.userId))
    .where(
      and(
        eq(forumPost.threadId, conversationId),
        eq(forumPost.isApproved, true),
        isNull(forumPost.deletedAt),
        excludeId ? ne(forumPost.id, excludeId) : undefined,
        followingUntil
          ? and(
              gte(forumPost.createdAt, timestamp || new Date()),
              lte(forumPost.createdAt, followingUntil),
            )
          : lt(forumPost.createdAt, timestamp || new Date()),
      ),
    )
    .orderBy(
      followingUntil ? asc(forumPost.createdAt) : desc(forumPost.createdAt),
      followingUntil ? asc(forumPost.id) : desc(forumPost.id),
    )
    .limit(REPORT_CONTEXT_WINDOW);

/** Build the reported-flag update for one conversation comment. */
export const markConversationCommentReported = (
  client: Pick<DrizzleClient, "update">,
  commentId: string,
) =>
  client
    .update(conversationComment)
    .set({ isReported: true })
    .where(eq(conversationComment.id, commentId));

/** Build the reported-flag update for one forum post. */
export const markForumPostReported = (
  client: Pick<DrizzleClient, "update">,
  postId: string,
) => client.update(forumPost).set({ isReported: true }).where(eq(forumPost.id, postId));

/** Build the `userReportComment` update for `updateReportedStatus`, setting `isReported`, using predicates on `id`. */
export const updateUserReportCommentForUpdateReportedStatus = (
  client: Pick<DrizzleClient, "update">,
  relationId: string,
) =>
  client
    .update(userReportComment)
    .set({ isReported: true })
    .where(eq(userReportComment.id, relationId));

/** Read only public-facing profile fields needed to inspect the reported account presentation. */
export const findProfileForModeration = (
  client: Pick<DrizzleClient, "query">,
  userId: string,
) =>
  client.query.userData.findFirst({
    where: eq(userData.userId, userId),
    columns: {
      userId: true,
      username: true,
      avatar: true,
      avatarLight: true,
      createdAt: true,
      isAi: true,
    },
    with: {
      nindo: { columns: { content: true } },
      activeTitle: { columns: { name: true } },
    },
  });

/** Resolve actual conversation visibility and membership before collecting report context. */
export const findConversationForModeration = (
  client: Pick<DrizzleClient, "query">,
  id: string,
) =>
  client.query.conversation.findFirst({
    where: eq(conversation.id, id),
    with: { users: true },
  });

/** Give the model the thread topic rather than treating every post as a detached statement. */
export const findThreadForModeration = (
  client: Pick<DrizzleClient, "query">,
  id: string,
) =>
  client.query.forumThread.findFirst({
    where: eq(forumThread.id, id),
    columns: { id: true, title: true },
  });

/** Bound the retained battle narration; replay snapshots and private player state are excluded. */
export const listBattleActionsForModeration = (
  client: Pick<DrizzleClient, "select">,
  battleId: string,
) =>
  client
    .select({
      id: battleAction.id,
      userId: battleAction.userId,
      createdAt: battleAction.createdAt,
      round: battleAction.battleRound,
      version: battleAction.battleVersion,
      actionId: battleAction.actionId,
      description: battleAction.description,
    })
    .from(battleAction)
    .where(eq(battleAction.battleId, battleId))
    .orderBy(
      desc(battleAction.battleRound),
      desc(battleAction.battleVersion),
      desc(battleAction.id),
    )
    .limit(MODERATION_BATTLE_ACTION_LIMIT + 1);

/** Retained participants and recorded outcomes contextualize battle actions without inferring an exploit. */
export const listBattleHistoryForModeration = (
  client: Pick<DrizzleClient, "query">,
  battleId: string,
) =>
  client.query.battleHistory.findMany({
    where: eq(battleHistory.battleId, battleId),
    orderBy: [desc(battleHistory.createdAt), desc(battleHistory.id)],
    limit: MODERATION_BATTLE_ACTION_LIMIT + 1,
  });

/** Resolve the original source timestamp so deferred scans anchor context to the message, not callback timing. */
export const findModerationSourceTime = (
  client: Pick<DrizzleClient, "query">,
  system: AutomoderationCategory,
  id: string,
) => {
  if (system === "comment" || system === "privateMessage")
    return client.query.conversationComment.findFirst({
      where: eq(conversationComment.id, id),
      columns: { createdAt: true, userId: true, authorId: true },
    });
  if (system === "forumPost")
    return client.query.forumPost.findFirst({
      where: eq(forumPost.id, id),
      columns: { createdAt: true, userId: true, authorId: true },
    });
  return Promise.resolve(undefined);
};
