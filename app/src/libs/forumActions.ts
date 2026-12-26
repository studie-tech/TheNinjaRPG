import * as Sentry from "@sentry/nextjs";
import { and, eq, isNull } from "drizzle-orm";
import { nanoid } from "nanoid";
import { after } from "next/server";
import { FORUM_MIN_LEVEL, forumLevelMessage } from "@/drizzle/constants";
import { forumPost, forumRead } from "@/drizzle/schema";
import { resolveSenderId } from "@/libs/comments";
import { forumWriteSnapshotMatches, getForumContext } from "@/libs/forum";
import { forumBoardAncestors, forumBoardPermissions } from "@/libs/forumAccess";
import { forumMentionNames, hasForumContent } from "@/libs/forumContent";
import { deferModeration } from "@/libs/moderation/defer";
import { findUserDataForPostAsSender } from "@/queries/comments";
import {
  fetchThread,
  findForumPost,
  insertForumAlerts,
  insertForumAudit,
  insertForumReplyIfOpen,
  insertForumRevision,
  lastForumPostByAuthor,
  listForumBoards,
  listForumNotificationActors,
  listForumNotificationBlocks,
  listForumNotificationGrants,
  listForumWatchers,
  lockForumBoard,
  lockForumSection,
  lockForumThread,
  previousVisibleForumPost,
  repairForumBoard,
  repairForumThread,
  rewindForumReads,
  updateForumPost,
} from "@/queries/forum";
import { errorResponse, serverError } from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { sendPushToUsers } from "@/server/utils/push";
import { missingUserMessage } from "@/server/utils/sentry";
import { processMentions } from "@/utils/chat";
import { getContentRole } from "@/utils/permissions";
import { moderateUserText } from "@/utils/profanity";
import type { MutateCommentSchema } from "@/validators/comments";

/** Create a moderated reply with separate actual-author/displayed-sender identities and visibility-aware counters. */
export const createForumReply = async (
  db: DrizzleClient,
  userId: string,
  input: MutateCommentSchema,
) => {
  const [context, thread, sender, moderated] = await Promise.all([
    getForumContext(db, userId),
    fetchThread(db, input.object_id),
    input.senderId ? findUserDataForPostAsSender(db, input.senderId) : null,
    moderateUserText(input.comment),
  ]);
  // The forum context already carries the author's identity, role and level.
  const user = context.actor;
  if (!user) throw serverError("NOT_FOUND", missingUserMessage(userId));
  if (input.senderId && !sender)
    throw serverError("NOT_FOUND", missingUserMessage(input.senderId));
  const board = context.boards.find((b) => b.id === thread?.boardId);
  if (!thread || thread.deletedAt || !thread.isApproved || !board?.permissions.read)
    return errorResponse("Topic not found");
  if (!board.permissions.reply)
    return errorResponse(
      board.restriction
        ? `Forum posting restricted: ${board.restriction.reason}`
        : "You cannot reply in this board",
    );
  if (user.level < FORUM_MIN_LEVEL) return errorResponse(forumLevelMessage);
  if (thread.isLocked) return errorResponse("This topic is locked");
  if (!moderated.success) return moderated;
  if (!hasForumContent(moderated.sanitized))
    return errorResponse("Write a message or add an image before posting");
  if (
    !board.permissions.upload &&
    /<(?:img|iframe|video|audio)\b/i.test(moderated.sanitized)
  )
    return errorResponse("Attachments are disabled in this board");
  const effectiveUserId = resolveSenderId(user, sender);
  const { processedContent: content } = processMentions(moderated.sanitized);
  const id = nanoid();
  const isApproved = !board.requireApproval || board.permissions.approve;
  const slowModeSeconds = board.permissions.moderate ? 0 : board.slowModeSeconds;
  // One guarded INSERT stands in for locks: it writes only while the topic stays open in
  // this board and the board's hierarchy, policies and posting rules equal the snapshot
  // its permissions came from.
  const inserted = await insertForumReplyIfOpen(
    db,
    { id, content, isApproved, userId: effectiveUserId, authorId: userId },
    {
      threadId: thread.id,
      board,
      ancestors: forumBoardAncestors(board, context.boards).ancestors,
      slowModeSeconds,
    },
  );
  if (inserted.rowsAffected !== 1) {
    const last = slowModeSeconds
      ? await lastForumPostByAuthor(db, thread.id, userId)
      : undefined;
    return last && Date.now() - last.createdAt.getTime() < slowModeSeconds * 1000
      ? errorResponse(
          `Slow mode is enabled. Wait ${board.slowModeSeconds} seconds between replies.`,
        )
      : errorResponse("This topic changed or is locked. Refresh and try again.");
  }
  // The stored reply is scanned even if a counter write below fails.
  deferModeration(db, {
    content,
    userId,
    relationType: "forumPost",
    relationId: id,
    contextId: thread.id,
  });
  // Recount committed visibility so a concurrent moderation recount cannot count this
  // reply twice. Board totals depend on the topic's reconciled count and activity.
  if (isApproved) {
    await repairForumThread(db, thread.id);
    await repairForumBoard(db, board.id);
  }
  if (isApproved)
    deferForumAlerts(db, {
      boardId: board.id,
      threadId: thread.id,
      postId: id,
      actorId: userId,
      mentionedUserNames: forumMentionNames(content),
    });
  return {
    success: true,
    message: isApproved ? "Reply posted" : "Reply submitted for staff approval",
  };
};

/** CAS-guard an authorized edit and retain the exact replaced content, actor and reason in revision/audit history. */
export const editForumPost = async (
  db: DrizzleClient,
  userId: string,
  input: MutateCommentSchema & { reason?: string },
) => {
  const [context, post, moderated] = await Promise.all([
    getForumContext(db, userId),
    findForumPost(db, input.object_id),
    moderateUserText(input.comment),
  ]);
  const thread = post ? await fetchThread(db, post.threadId) : null;
  const board = context.boards.find((b) => b.id === thread?.boardId);
  const own = post?.authorId === userId;
  if (
    !post ||
    post.deletedAt ||
    !thread ||
    thread.deletedAt ||
    !board?.permissions.read
  )
    return errorResponse("Post not found");
  if (
    !context.actor ||
    context.actor.isBanned ||
    context.actor.isSilenced ||
    (!own && !board.permissions.editOthers) ||
    (own && !board.permissions.edit && !board.permissions.editOthers)
  )
    return errorResponse("You cannot edit this post");
  if ((post.isLocked || thread.isLocked) && !board.permissions.moderate)
    return errorResponse("This post is locked");
  if (!own && !input.reason?.trim())
    return errorResponse("A reason is required when editing another player's post");
  if (!moderated.success) return moderated;
  if (!hasForumContent(moderated.sanitized))
    return errorResponse("Write a message or add an image before posting");
  if (
    !board.permissions.upload &&
    /<(?:img|iframe|video|audio)\b/i.test(moderated.sanitized)
  )
    return errorResponse("Attachments are disabled in this board");
  const content = processMentions(moderated.sanitized).processedContent;
  const reason = input.reason?.trim() || "Author edit";
  // A guarded MySQL UPDATE cannot also INSERT the replaced content and its audit event.
  // Keep the edit and both history records atomic under section -> board -> topic locks.
  const result = await retryOnDeadlock(() =>
    db.transaction(async (tx) => {
      await lockForumSection(tx, board.sectionId);
      const [currentBoard] = await lockForumBoard(tx, board.id);
      const [currentThread] = await lockForumThread(tx, thread.id);
      if (
        !(await forumWriteSnapshotMatches(tx, context, board.id)) ||
        currentBoard?.archived ||
        currentBoard?.sectionArchived ||
        !currentThread ||
        currentThread.boardId !== board.id ||
        currentThread.deletedAt ||
        (currentThread.isLocked && !board.permissions.moderate)
      )
        return errorResponse("This topic changed. Refresh and try again.");
      const updated = await updateForumPost(
        tx,
        post.id,
        { content, editedAt: new Date() },
        and(
          eq(forumPost.content, post.content),
          eq(forumPost.threadId, thread.id),
          isNull(forumPost.deletedAt),
          board.permissions.moderate ? undefined : eq(forumPost.isLocked, false),
        ),
      );
      if (!updated.rowsAffected)
        return errorResponse("This post changed. Refresh before editing it again.");
      await insertForumRevision(tx, {
        postId: post.id,
        actorId: userId,
        content: post.content,
        reason,
      });
      await insertForumAudit(tx, {
        actorId: userId,
        boardId: board.id,
        action: own ? "post.author-edit" : "post.edit",
        targetId: post.id,
        reason,
        before: { content: post.content },
        after: { content },
      });
      return { success: true, message: "Post updated" };
    }),
  );
  if (result.success)
    deferModeration(db, {
      content,
      userId,
      relationType: "forumPost",
      relationId: post.id,
      contextId: thread.id,
      createdAt: post.createdAt,
    });
  return result;
};

/** Soft-remove an authorized post, retaining recoverable content while reconciling answers, counts and affected readers. */
export const removeForumPost = async (
  db: DrizzleClient,
  userId: string,
  id: string,
  reason?: string,
) => {
  const [context, post] = await Promise.all([
    getForumContext(db, userId),
    findForumPost(db, id),
  ]);
  const thread = post ? await fetchThread(db, post.threadId) : null;
  const board = context.boards.find((b) => b.id === thread?.boardId);
  if (
    !post ||
    !thread ||
    !board?.permissions.read ||
    post.deletedAt ||
    thread.deletedAt
  )
    return errorResponse("Post not found");
  const own = post.authorId === userId;
  const removalReason =
    reason?.trim() || (own ? "Author removal" : "Moderator removal");
  if (
    !context.actor ||
    context.actor.isBanned ||
    context.actor.isSilenced ||
    (!own && !board.permissions.removeOthers) ||
    (own && !board.permissions.remove && !board.permissions.removeOthers)
  )
    return errorResponse("You cannot remove this post");
  if (!board.permissions.moderate && (thread.isLocked || post.isLocked))
    return errorResponse("This post is locked");
  // MySQL cannot combine the removal/read-cursor UPDATEs or DELETE with a new audit INSERT.
  // Keep cross-account read positions, answer validity and counts atomic with that evidence.
  return retryOnDeadlock(() =>
    db.transaction(async (tx) => {
      await lockForumSection(tx, board.sectionId);
      await lockForumBoard(tx, board.id);
      const [currentThread] = await lockForumThread(tx, thread.id);
      if (
        !(await forumWriteSnapshotMatches(tx, context, board.id)) ||
        !currentThread ||
        currentThread.boardId !== board.id ||
        currentThread.deletedAt ||
        (!board.permissions.moderate && currentThread.isLocked)
      )
        return errorResponse("This topic changed. Refresh and try again.");
      const result = await updateForumPost(
        tx,
        post.id,
        { deletedAt: new Date(), removedBy: userId, removalReason },
        and(
          isNull(forumPost.deletedAt),
          eq(forumPost.threadId, thread.id),
          board.permissions.moderate ? undefined : eq(forumPost.isLocked, false),
        ),
      );
      if (!result.rowsAffected)
        return errorResponse(
          "This post changed, is locked or was already removed. Refresh and try again.",
        );
      await rewindForumReads(
        tx,
        post,
        await previousVisibleForumPost(tx, post),
        eq(forumRead.postId, post.id),
      );
      await repairForumThread(tx, thread.id);
      await repairForumBoard(tx, board.id);
      await insertForumAudit(tx, {
        actorId: userId,
        boardId: board.id,
        action: own ? "post.author-remove" : "post.moderator-remove",
        targetId: post.id,
        reason: removalReason,
      });
      return { success: true, message: "Post removed. Staff can restore it." };
    }),
  );
};

/** Notifications are created after commit and readers are re-authorized when opening the inbox. */
export const deferForumAlerts = (
  db: DrizzleClient,
  input: {
    boardId: string;
    threadId: string;
    postId: string;
    actorId: string;
    mentionedUserNames?: string[];
  },
) => {
  after(async () => {
    try {
      const [watchers, boards, actors, blocks] = await Promise.all([
        listForumWatchers(db, input.boardId, input.threadId),
        listForumBoards(db),
        listForumNotificationActors(
          db,
          input.boardId,
          input.threadId,
          input.mentionedUserNames ?? [],
        ),
        listForumNotificationBlocks(db, input.actorId),
      ]);
      const board = boards.find((b) => b.id === input.boardId);
      if (!board || !actors.length) return;
      const grants = await listForumNotificationGrants(
        db,
        actors.map((a) => a.userId),
      );
      const recipients = actors
        .filter(
          (actor) =>
            actor.userId !== input.actorId &&
            !actor.isBanned &&
            !blocks.some(
              (b) =>
                b.creatorUserId === actor.userId || b.targetUserId === actor.userId,
            ) &&
            forumBoardPermissions(
              { ...actor, role: getContentRole(actor) },
              board,
              boards,
              grants,
            ).read,
        )
        .map((actor) => actor.userId);
      if (!recipients.length) return;
      await insertForumAlerts(
        db,
        recipients.map((userId) => ({
          id: nanoid(),
          userId,
          threadId: input.threadId,
          postId: input.postId,
        })),
      );
      const push = recipients.filter((id) =>
        watchers.some((w) => w.userId === id && w.push),
      );
      if (push.length)
        await sendPushToUsers(db, push, {
          category: "social",
          title: "Forum activity",
          body: "A discussion you watch has a new post.",
          url: `/forum/${input.boardId}/${input.threadId}?post=${input.postId}`,
        });
    } catch (error) {
      Sentry.captureException(error, { tags: { source: "forum-notifications" } });
    }
  });
};
