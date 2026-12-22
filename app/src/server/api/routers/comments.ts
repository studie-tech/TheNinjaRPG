import { and, eq, inArray, isNull, like, not, or } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { nanoid } from "nanoid";
import { after } from "next/server";
import { z } from "zod";
import { getOnboardingTaskUserUpdate } from "@/deltas/quests";
import {
  IMG_AVATAR_DEFAULT,
  type SupportTicketStatus,
  type UserRole,
} from "@/drizzle/constants";
import {
  type Conversation,
  conversationComment,
  type UserData,
  userBlackList,
  userData,
} from "@/drizzle/schema";
import { resolveSenderId } from "@/libs/comments";
import {
  conversationChannel,
  conversationIdFromChannel,
  inboxChannel,
} from "@/libs/conversationEvents";
import { fetchForumThreadPage, getForumContext } from "@/libs/forum";
import { createForumReply, editForumPost, removeForumPost } from "@/libs/forumActions";
import { deferModeration, deferReportReassessment } from "@/libs/moderation/defer";
import {
  conversationReadRestriction,
  privateConversationRestriction,
} from "@/libs/parentalControls";
import {
  authorizePrivateChannel,
  getServerPusher,
  PUSHER_SOCKET_ID_PATTERN,
} from "@/libs/pusher";
import { isRaidChatConversationId } from "@/libs/raids";
import { getStatusAfterComment } from "@/libs/support";
import {
  deleteConversationCommentForDeleteConversationComment,
  deleteConversationCommentForExitConversation,
  deleteConversationForExitConversation,
  deleteConversationMembership,
  fetchComments,
  fetchPrivateConversationSenders,
  findConversationByTitle,
  findConversationCommentById,
  findConversationCommentForEditConversationComment,
  findConversationForGetConvo,
  findSupportTicketForConversation,
  findUserDataForCreateConversationComment,
  findUserDataForGetConversationComments,
  findUserDataForGetUserConversations,
  findUserDataForPostAsSender,
  findUserDataForReactConversationComment,
  insertConversationComment,
  insertConversationForCreateConvo,
  insertSupportTicketActivityForUpdateSupportTicketStatusAfterComment,
  insertUser2conversationForCreateConvo,
  insertUserReportCommentForCreateReportComment,
  isBattleAnnouncement,
  listNotificationUserCandidates,
  listPublicConversationsByTitle,
  listUserReportCommentForGetReportComments,
  noConversationMembersLeft,
  selectConversationCommentForFetchConversationComment,
  selectConversationCommentForGetConversationComments,
  selectTypingContextForSendTypingIndicator,
  updateConversationCommentForEditConversationComment,
  updateConversationCommentForReactConversationComment,
  updateConversationForCreateConversationComment,
  updateSupportTicketForUpdateSupportTicketStatusAfterComment,
  updateUserConversationReadAt,
  updateUserDataForCreateConversationComment,
  updateUserDataForCreateConversationComment2,
  updateUserDataForGetUserConversations,
} from "@/queries/comments";
import { fetchCommunicationPolicies } from "@/queries/parentalControls";
import { fetchUser } from "@/queries/profile";
import {
  baseServerResponse,
  createTRPCRouter,
  errorResponse,
  protectedProcedure,
  publicProcedure,
  ratelimitMiddleware,
  serverError,
} from "@/server/api/trpc";
import type { DrizzleClient } from "@/server/db";
import { recordOnboardingTask } from "@/server/utils/onboardingTasks";
import { offsetPage } from "@/server/utils/pagination";
import {
  notifyConversationMentions,
  notifyPrivateConversation,
} from "@/server/utils/push/social";
import { fetchUserReport } from "@/server/utils/reports";
import { missingUserMessage } from "@/server/utils/sentry";
import { deferStaffConcern } from "@/server/utils/staffConcern";
import { getNewReactions, processMentions } from "@/utils/chat";
import {
  canDeleteComment,
  canModerateRoles,
  canPostReportComment,
  canSeeReport,
  canSeeSecretData,
  canViewConversation,
  getBanOrSilenceRestriction,
  getContentRole,
  getConversationComposeRestriction,
  getMessagingRestriction,
  isStaffRole,
} from "@/utils/permissions";
import { checkForBadWords, moderateUserText } from "@/utils/profanity";
import { splitQuotedReply } from "@/utils/richText";
import sanitize, {
  buildQuoteBlock,
  sanitizeForStaffView,
  sanitizeStoredForStaffView,
} from "@/utils/sanitize";
import {
  createConversationSchema,
  deleteCommentSchema,
  mutateCommentSchema,
} from "@/validators/comments";
import { reportCommentSchema } from "@/validators/reports";
import { userDeltaResponseSchema } from "@/validators/userCache";

export const commentsRouter = createTRPCRouter({
  /**
   * USER REPORTS
   * Creating, editing, deleting and getting comments on user reports
   */
  getReportComments: protectedProcedure
    .meta({ mcp: { description: "Get comments on a user report" } })
    .input(
      z.object({
        id: z.string(),
        cursor: z.number().nullish(),
        limit: z.number().min(1).max(100),
      }),
    )
    .query(async ({ ctx, input }) => {
      // Query
      const [report, user] = await Promise.all([
        fetchUserReport(ctx.drizzle, input.id, ctx.userId),
        fetchUser(ctx.drizzle, ctx.userId),
      ]);
      if (!report || !canSeeReport(user, report)) {
        throw serverError("NOT_FOUND", "Report not found");
      }
      // Get comments
      const { skip, cursorAfter } = offsetPage(input);
      const comments = await listUserReportCommentForGetReportComments(
        ctx.drizzle,
        skip,
        input,
        report,
      );
      const nextCursor = cursorAfter(comments);
      // If not able to see secret data, hide reporter. The case against the viewer opens on
      // their own ban screen; every other one opens on the staff's report pages.
      const viewerRole =
        report.reportedUserId === ctx.userId ? getContentRole(user) : user.role;
      if (!canSeeSecretData(viewerRole)) maskStaffReportCommentAuthors(comments);
      return {
        data: comments,
        nextCursor: nextCursor,
      };
    }),
  createReportComment: protectedProcedure
    .meta({ mcp: { description: "Add a comment to a user report" } })
    .use(ratelimitMiddleware)
    .output(baseServerResponse)
    .input(reportCommentSchema)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, report] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchUserReport(ctx.drizzle, input.object_id, ctx.userId),
      ]);
      // Guard
      if (!report) return errorResponse("Report not found");
      if (!canPostReportComment(report)) return errorResponse("Already resolved");
      if (!canSeeReport(user, report)) return errorResponse("No access to report");
      // Update
      await insertUserReportCommentForCreateReportComment(ctx.drizzle, ctx, input);
      if (ctx.userId === report.reportedUserId || isStaffRole(user.role))
        deferReportReassessment(ctx.drizzle, report.id);
      return { success: true, message: "Comment posted" };
    }),
  /**
   * FORUM POSTS
   * Creating, editing, deleting and getting comments on forum threads
   */
  getForumComments: publicProcedure
    .meta({ mcp: { description: "Get comments on a forum thread" } })
    .input(
      z.object({
        thread_id: z.string(),
        cursor: z.number().int().min(0).nullish(),
        limit: z.number().int().min(1).max(100),
      }),
    )
    .query(async ({ ctx, input }) => {
      return await fetchForumThreadPage(
        ctx.drizzle,
        input,
        getForumContext(ctx.drizzle, ctx.userId),
      );
    }),
  createForumComment: protectedProcedure
    .use(ratelimitMiddleware)
    .input(mutateCommentSchema)
    .output(baseServerResponse)
    .mutation(({ ctx, input }) => createForumReply(ctx.drizzle, ctx.userId, input)),
  editForumComment: protectedProcedure
    .input(mutateCommentSchema)
    .output(baseServerResponse)
    .mutation(({ ctx, input }) => editForumPost(ctx.drizzle, ctx.userId, input)),
  deleteForumComment: protectedProcedure
    .input(deleteCommentSchema)
    .output(baseServerResponse)
    .mutation(({ ctx, input }) => removeForumPost(ctx.drizzle, ctx.userId, input.id)),
  /**
   * Conversation POSTS
   * Creating, editing, deleting and getting comments on forum threads
   */
  getUserConversations: protectedProcedure
    .meta({ mcp: { description: "Get user's conversations" } })
    .query(async ({ ctx }) => {
      // Query
      const [data, policies, senders] = await Promise.all([
        findUserDataForGetUserConversations(ctx.drizzle, ctx),
        fetchCommunicationPolicies(ctx.drizzle, [ctx.userId]),
        fetchPrivateConversationSenders(ctx.drizzle, ctx.userId),
        // Remove the counter of new conversations
        updateUserDataForGetUserConversations(ctx.drizzle, ctx),
      ]);
      // Filter off blacklisted conversations
      const filteredConverations = data?.conversations
        .filter(
          (c) =>
            c.conversation &&
            !conversationReadRestriction(
              policies[0],
              c.conversation,
              senders
                .filter((sender) => sender.conversationId === c.conversation.id)
                .map((sender) => sender.userId),
            ) &&
            !onlyBlacklistedOthers(
              c.conversation.users.filter((u) => u.userData && u.userId !== ctx.userId),
              data.creatorBlacklist,
            ),
        )
        .map((c) => ({
          ...c.conversation,
          // Unread when the conversation changed after this player last read it.
          lastReadAt: c.lastReadAt,
          users: c.conversation?.users.filter((u) => u.userData),
        }))
        .sort((a, b) => (a.updatedAt > b.updatedAt ? -1 : 1));
      // Return filtered conversations
      return filteredConverations ?? [];
    }),
  getTavernIds: protectedProcedure
    .meta({ mcp: { description: "Get the conversation ids of taverns by name" } })
    .input(z.object({ titles: z.array(z.string().min(1).max(30)).min(1).max(50) }))
    .query(async ({ ctx, input }) => {
      const [taverns, policies] = await Promise.all([
        listPublicConversationsByTitle(ctx.drizzle, input.titles),
        fetchCommunicationPolicies(ctx.drizzle, [ctx.userId]),
      ]);
      const tavernRules = { isPublic: true, isStaffAvailable: false, users: [] };
      if (conversationReadRestriction(policies[0], tavernRules)) return [];
      return taverns.flatMap(({ id, title }) => (title ? [{ id, title }] : []));
    }),
  createConversation: protectedProcedure
    .meta({ mcp: { description: "Create a new private conversation" } })
    .use(ratelimitMiddleware)
    .input(createConversationSchema)
    .output(baseServerResponse.extend({ conversationId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, sender, titleCheck, moderationResult, policies] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        input.senderId ? fetchUser(ctx.drizzle, input.senderId) : null,
        checkForBadWords(input.title),
        checkForBadWords(input.comment),
        fetchCommunicationPolicies(ctx.drizzle, [
          ctx.userId,
          ...input.users,
          ...(input.senderId ? [input.senderId] : []),
        ]),
      ]);
      // Guard
      const messagingRestriction = getMessagingRestriction(user);
      if (messagingRestriction) return errorResponse(messagingRestriction);
      const effectiveUserId = resolveSenderId(user, sender);
      const parentalRestriction = privateConversationRestriction(policies, [
        ...new Set([ctx.userId, effectiveUserId, ...input.users]),
      ]);
      if (parentalRestriction) return errorResponse(parentalRestriction);
      if (!titleCheck.success) return titleCheck;
      if (!moderationResult.success) return moderationResult;
      const { processedContent } = processMentions(input.comment);
      // Mutate
      const convoId = await createConvo({
        client: ctx.drizzle,
        authorUserId: ctx.userId,
        senderUserId: effectiveUserId,
        receiverUserIds: input.users,
        title: input.title,
        content: processedContent,
        shouldClassifyStaffConcern: true,
      });
      return { success: true, message: "Message sent.", conversationId: convoId };
    }),
  exitConversation: protectedProcedure
    .meta({ mcp: { description: "Leave a conversation" } })
    .input(z.object({ convo_id: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      if (isRaidChatConversationId(input.convo_id)) {
        return errorResponse("Raid chat membership is managed by the raid queue");
      }
      const [user, convo] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        fetchConversation({
          client: ctx.drizzle,
          id: input.convo_id,
          userId: ctx.userId,
          includeSupportTicket: true,
        }),
      ]);
      // Guard
      if (!convo) return errorResponse("Conversation not found");
      if (!canViewConversation(convo, ctx.userId, user.role)) {
        return errorResponse("You are not allowed to view this conversation");
      }
      // Mutate
      const membershipDeleteResult = await deleteConversationMembership(
        ctx.drizzle,
        convo.id,
        ctx.userId,
      );

      // A support ticket's conversation is its message history with staff, and
      // its creator is its only member, so it must outlive the membership.
      if (membershipDeleteResult.rowsAffected === 1 && !convo.supportTicket) {
        // Both cleanup deletes only need to know that no membership rows remain,
        // which the awaited membership delete above already settled. Guarding
        // each one on that condition keeps a concurrent exit from wiping a
        // conversation someone still belongs to, without serializing them.
        const noMembersLeft = noConversationMembersLeft(ctx.drizzle, convo);
        await Promise.all([
          deleteConversationForExitConversation(ctx.drizzle, convo, noMembersLeft),
          deleteConversationCommentForExitConversation(
            ctx.drizzle,
            convo,
            noMembersLeft,
          ),
        ]);
      }
      return { success: true, message: "Conversation exited" };
    }),
  fetchConversationComment: protectedProcedure
    .meta({
      mcp: { description: "Fetch a single conversation comment" },
    })
    .input(
      z.object({
        commentId: z.string(),
        conversationId: z.string().min(1).optional(),
        markRead: z.boolean().optional(),
        /** The client's view of the conversation; it only skips the member lookup. */
        isPublic: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const loadConvo = (id: string) =>
        fetchConversation({ client: ctx.drizzle, id, userId: ctx.userId });
      // A public conversation's visibility and the reader's policy arrive with the
      // comment, so only a conversation the client knows as private loads its members.
      const preload = input.conversationId && !input.isPublic;
      const [comment, initialConvo] = await Promise.all([
        selectConversationCommentForFetchConversationComment(ctx.drizzle, ctx, input),
        preload && input.conversationId ? loadConvo(input.conversationId) : undefined,
      ]);
      const found = comment[0];
      if (
        !found?.conversationId ||
        (input.conversationId && found.conversationId !== input.conversationId)
      )
        return null;
      const { readerRole, conversation: joined, readerPolicy, ...result } = found;
      const answer = (lastReadAt?: Date) => ({
        ...result,
        content: joined?.isStaffAvailable
          ? sanitizeStoredForStaffView(result.content)
          : result.content,
        ...(lastReadAt && { lastReadAt }),
      });
      // Everyone may read a public conversation unless their own rules close it, and
      // reading one records no read position.
      if (joined?.isPublic) {
        const restriction = conversationReadRestriction(readerPolicy ?? undefined, {
          ...joined,
          users: [],
        });
        return restriction ? null : answer();
      }
      // Open tabs may still send only the comment ID; preserve their authorized read path.
      const convo = preload ? initialConvo : await loadConvo(found.conversationId);
      if (
        !convo ||
        convo.readRestriction ||
        !canViewConversation(convo, ctx.userId, readerRole)
      )
        return null;
      const lastReadAt = input.markRead && !convo.isPublic ? new Date() : undefined;
      if (lastReadAt) {
        await updateUserConversationReadAt(ctx.drizzle, ctx, convo, lastReadAt);
      }
      return answer(lastReadAt);
    }),
  getConversationComments: protectedProcedure
    .meta({ mcp: { description: "Get messages in a conversation" } })
    .input(
      z
        .object({
          convo_id: z.string().optional(),
          convo_title: z.string().min(1).max(30).optional(),
          cursor: z.number().nullish(),
          limit: z.number().min(1).max(100),
          refreshKey: z.number().optional(),
          searchQuery: z.string().optional(),
        })
        .refine(
          (data) => !!data.convo_id || !!data.convo_title,
          "Either convo_id or convo_title is required",
        ),
    )
    .query(async ({ ctx, input }) => {
      const { skip, cursorAfter } = offsetPage(input);
      // Fetch data
      const [user, convo] = await Promise.all([
        findUserDataForGetConversationComments(ctx.drizzle, ctx),
        fetchConversation({
          client: ctx.drizzle,
          id: input.convo_id,
          title: input.convo_title,
          userId: ctx.userId,
        }),
      ]);
      // Guard
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      if (!convo || !canViewConversation(convo, ctx.userId, user.role)) {
        return {
          restrictionMessage: null,
          convo: null,
          data: [],
          nextCursor: null,
        };
      }

      if (convo.readRestriction) {
        return {
          convo: null,
          data: [],
          nextCursor: null,
          restrictionMessage: convo.readRestriction,
        };
      }
      // Build aliases
      const posterBlacklist = alias(userBlackList, "posterBlacklist");
      const readerBlacklist = alias(userBlackList, "readerBlacklist");

      // Automatic battle notices have no public account attribution; filtering by the
      // backing poster would let names and blacklist membership reveal that account.
      let whereConditions = and(
        eq(conversationComment.conversationId, convo.id),
        or(
          isBattleAnnouncement,
          isNull(readerBlacklist.id),
          inArray(userData.role, canModerateRoles),
        ),
        or(isBattleAnnouncement, isNull(posterBlacklist.id)),
      );

      // Escape LIKE metacharacters so loaded results match the literal live/optimistic filter.
      if (input.searchQuery && input.searchQuery.trim() !== "") {
        const pattern = `%${input.searchQuery.replace(/[\\%_]/g, "\\$&")}%`;
        whereConditions = and(
          whereConditions,
          or(
            like(conversationComment.content, pattern),
            and(not(isBattleAnnouncement), like(userData.username, pattern)),
          ),
        );
      }

      const lastReadAt = convo.isPublic ? undefined : new Date();
      // A banned/silenced player may still reply to their own private ticket from any
      // view, so the composer needs the ticket's creator even where the client does not
      // know it. Public tickets are never replyable while restricted and mask staff IDs.
      const needsTicketCreator =
        convo.isStaffAvailable &&
        !convo.isPublic &&
        !convo.supportTicketCreatorId &&
        (user.isBanned || user.isSilenced);
      const [comments, linkedSupportTicket] = await Promise.all([
        selectConversationCommentForGetConversationComments(
          ctx.drizzle,
          user,
          ctx,
          whereConditions,
          input,
          skip,
        ),
        needsTicketCreator
          ? findSupportTicketForConversation(ctx.drizzle, convo)
          : undefined,
        // Update last read
        ...(lastReadAt
          ? [updateUserConversationReadAt(ctx.drizzle, ctx, convo, lastReadAt)]
          : []),
      ]);
      const supportTicketCreatorId =
        convo.supportTicketCreatorId ?? linkedSupportTicket?.createdByUserId ?? null;
      const nextCursor = cursorAfter(comments);
      // Staff read these in private: messages stored with media from hosts their author
      // chose show those as links.
      const shownComments = convo.isStaffAvailable
        ? comments.map((comment) => ({
            ...comment,
            content: sanitizeStoredForStaffView(comment.content),
          }))
        : comments;
      return {
        restrictionMessage: null,
        convo: { ...convo, supportTicketCreatorId, ...(lastReadAt && { lastReadAt }) },
        data: shownComments,
        nextCursor: nextCursor,
      };
    }),
  createConversationComment: protectedProcedure
    .meta({ mcp: { description: "Send a message in a conversation" } })
    .use(ratelimitMiddleware)
    .input(mutateCommentSchema)
    .output(
      userDeltaResponseSchema.extend({
        commentId: z.string().optional(),
        content: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch data
      const [convo, user, quotes, sender, moderationResult] = await Promise.all([
        fetchConversation({
          client: ctx.drizzle,
          id: input.object_id,
          userId: ctx.userId,
          includeSupportTicket: true,
        }),
        findUserDataForCreateConversationComment(ctx.drizzle, ctx),
        fetchComments(ctx.drizzle, input.quoteIds || []),
        input.senderId
          ? findUserDataForPostAsSender(ctx.drizzle, input.senderId)
          : null,
        checkForBadWords(input.comment),
      ]);
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      if (input.senderId && !sender)
        throw serverError("NOT_FOUND", missingUserMessage(input.senderId));

      // Resolve effective poster (allow staff to post as AI)
      const effectiveUserId = resolveSenderId(user, sender);
      const effectiveUsername =
        sender && effectiveUserId === sender.userId ? sender.username : user.username;
      // Guard
      if (!convo) return errorResponse("Conversation not found");
      const composeRestriction = getConversationComposeRestriction(
        user,
        convo,
        convo.supportTicket?.createdByUserId,
      );
      if (composeRestriction) return errorResponse(composeRestriction);
      if (!canViewConversation(convo, ctx.userId, user.role)) {
        return errorResponse("You are not allowed to view this conversation");
      }
      // A disabled conversation is closed to players. Support and application threads
      // answer to the staff role itself.
      const postingRole = convo.isStaffAvailable ? user.role : getContentRole(user);
      if (!convo.isEnabled && postingRole === "USER") {
        return errorResponse("This conversation is currently disabled.");
      }
      if (quotes.some((quote) => quote.conversationId !== convo.id)) {
        return errorResponse("Quote not found");
      }
      if (
        !convo.isPublic &&
        !convo.isStaffAvailable &&
        effectiveUserId !== ctx.userId
      ) {
        // The history guard has passed; an authorized AI reply also needs approval
        // from current participants before its new sender enters retained history.
        const participantIds = [
          ...new Set([ctx.userId, ...convo.users.map((u) => u.userId)]),
        ];
        const policies = await fetchCommunicationPolicies(ctx.drizzle, participantIds);
        const restriction = privateConversationRestriction(policies, [
          ...participantIds,
          effectiveUserId,
        ]);
        if (restriction) return errorResponse(restriction);
      }

      const commentId = nanoid();
      const pusher = getServerPusher();

      // Reject offensive language
      if (!moderationResult.success) return moderationResult;

      // Sanitize authored content before attaching trusted quote metadata.
      const { processedContent, mentionedUserNames } = processMentions(input.comment);
      const quoteContent = quotes
        .map((q) =>
          buildQuoteBlock({
            ...q,
            content: convo.isStaffAvailable
              ? sanitizeStoredForStaffView(q.content)
              : q.content,
            username:
              q.challengeMatch?.type === "BATTLE"
                ? "Battle announcer"
                : q.user?.username,
          }),
        )
        .join("");
      // Staff read support tickets and applications in private: no player-chosen hosts.
      const sanitizeReply = convo.isStaffAvailable ? sanitizeForStaffView : sanitize;
      const sanitized = `${quoteContent}${quoteContent ? "\n\n" : ""}${sanitizeReply(processedContent)}`;

      // Derived
      const usersIdsInConvo = convo.users.map((u) => u.userId);
      // Raid-chat conversations use user2conversation only for read scoping;
      // messages are ephemeral team coordination and must not bump teammates'
      // inboxNews counter or fan out `newInbox` pusher events.
      const skipInboxNotifications = isRaidChatConversationId(convo.id);
      // The author has read their own message, also when staff send it as an AI, so only the
      // other members get inbox news.
      const inboxRecipientIds = usersIdsInConvo.filter(
        (id) => id !== effectiveUserId && id !== ctx.userId,
      );

      // Extract quoted user IDs - filter out null/undefined values
      const quotedUserIds = quotes.flatMap((q) =>
        q.challengeMatch?.type !== "BATTLE" && q.user?.userId ? [q.user.userId] : [],
      );

      // A profile read after counting begins may already include this message.
      const countedAt = Date.now();
      const [notifiedUserIds] = await Promise.all([
        fetchUsersToNotify(
          ctx.drizzle,
          ctx.userId,
          mentionedUserNames,
          quotedUserIds,
          convo,
        ),
        // Insert into DB
        insertConversationComment(
          ctx.drizzle,
          commentId,
          sanitized,
          effectiveUserId,
          ctx.userId,
          convo.id,
        ).then(() => {
          if (!convo.isStaffAvailable && !isRaidChatConversationId(convo.id)) {
            deferStaffConcern(ctx.drizzle, {
              commentId,
              conversationId: convo.id,
              content: sanitized,
            });
          }
          if (convo.isPublic) {
            deferModeration(ctx.drizzle, {
              content: sanitized,
              userId: ctx.userId,
              relationType: "comment",
              relationId: commentId,
              contextId: convo.id,
            });
          }
        }),
        // Update conversation
        updateConversationForCreateConversationComment(ctx.drizzle, convo),
        // Inbox news (database update)
        ...(inboxRecipientIds.length > 0 && !convo.isPublic && !skipInboxNotifications
          ? [
              updateUserDataForCreateConversationComment(
                ctx.drizzle,
                inboxRecipientIds,
                convo.id,
              ),
            ]
          : []),
        // Public conversation stats
        ...(convo.isPublic
          ? [updateUserDataForCreateConversationComment2(ctx.drizzle, effectiveUserId)]
          : []),
      ]);

      // A reply on a support ticket moves it along the staff/creator workflow
      if (convo.supportTicket) {
        await updateSupportTicketStatusAfterComment(ctx.drizzle, convo.supportTicket, {
          userId: ctx.userId,
          isStaff: isStaffRole(user.role),
        });
      }

      // Pusher notifications (fire after DB commit, don't await)
      notifyPrivateConversation(ctx.drizzle, {
        conversationId: convo.id,
        isPublic: convo.isPublic,
        senderId: effectiveUserId,
        authorId: ctx.userId,
        recipientIds: usersIdsInConvo,
      });
      notifyConversationMentions(ctx.drizzle, {
        conversationId: convo.id,
        isPublic: convo.isPublic,
        senderId: effectiveUserId,
        authorId: ctx.userId,
        recipientIds: notifiedUserIds
          .filter(({ type }) => type === "mentioned")
          .map(({ userId }) => userId),
      });
      // Recipients sharing a payload receive it through one multi-channel request.
      after(() =>
        Promise.all([
          // Ping users (both mentioned and quoted, only those not in a blacklist relationship)
          ...(["mentioned", "quoted"] as const).map((type) => {
            const userIds = notifiedUserIds
              .filter((notified) => notified.type === type)
              .map(({ userId }) => userId);
            return userIds.length > 0
              ? pusher.trigger(userIds.map(inboxChannel), "event", {
                  type: "pinged",
                  conversationId: convo.id,
                  isPublic: convo.isPublic,
                  message: `${effectiveUsername} ${type === "mentioned" ? "pinged" : "quoted"} you in ${convo.title}`,
                })
              : undefined;
          }),
          // Trigger new comment event
          pusher.trigger(conversationChannel(convo.id), "event", {
            message: "new",
            fromId: effectiveUserId,
            commentId: commentId,
          }),
          // Inbox news (pusher notifications)
          inboxRecipientIds.length > 0 && !convo.isPublic && !skipInboxNotifications
            ? pusher.trigger(inboxRecipientIds.map(inboxChannel), "event", {
                type: "newInbox",
                conversationId: convo.id,
                countedAt,
              })
            : undefined,
        ]),
      );

      // Saying hello is a story objective; the patch lets the open guide move on at once.
      const questData = await recordOnboardingTask({
        client: ctx.drizzle,
        userId: ctx.userId,
        task: "send_message",
        questData: user.questData,
      });
      return {
        success: true,
        message: "Comment posted",
        commentId: commentId,
        content: sanitized,
        ...getOnboardingTaskUserUpdate(questData),
      };
    }),
  reactConversationComment: protectedProcedure
    .meta({ mcp: { description: "Add emoji reaction to a message" } })
    .input(z.object({ commentId: z.string(), emoji: z.string() }))
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, comment] = await Promise.all([
        findUserDataForReactConversationComment(ctx.drizzle, ctx),
        findConversationCommentById(ctx.drizzle, input.commentId),
      ]);
      // Guard
      if (!user) throw serverError("NOT_FOUND", missingUserMessage(ctx.userId));
      const restriction = getBanOrSilenceRestriction(user);
      if (restriction) return errorResponse(restriction);
      if (!comment) return errorResponse("Comment not found");
      const convo = comment.conversationId
        ? await fetchConversation({
            client: ctx.drizzle,
            id: comment.conversationId,
            userId: ctx.userId,
          })
        : null;
      if (!convo || !canViewConversation(convo, ctx.userId, user.role))
        return errorResponse("Conversation not found");
      if (convo.sendRestriction) return errorResponse(convo.sendRestriction);
      // Figure out new reactions
      const newReactions = getNewReactions(
        comment.reactions,
        input.emoji,
        user.username,
      );
      // Update the conversation & mutate
      const pusher = getServerPusher();
      await Promise.all([
        updateConversationCommentForReactConversationComment(
          ctx.drizzle,
          newReactions,
          input,
        ),
        pusher.trigger(conversationChannel(convo.id), "event", {
          message: "reaction",
          fromId: ctx.userId,
          commentId: comment.id,
          emoji: input.emoji,
          username: user.username,
        }),
      ]);
      return { success: true, message: "Reaction added" };
    }),
  sendTypingIndicator: protectedProcedure
    .meta({
      mcp: { description: "Send typing indicator to conversation" },
    })
    .input(z.object({ conversationId: z.string() }))
    .use(ratelimitMiddleware)
    .mutation(async ({ ctx, input }) => {
      const [typist] = await selectTypingContextForSendTypingIndicator(
        ctx.drizzle,
        ctx,
        input.conversationId,
      );
      if (!typist?.conversation) return errorResponse("Conversation not found");
      // Anyone may type in a public conversation unless their own rules close it; other
      // conversations check membership and every participant's rules.
      const restriction = typist.conversation.isPublic
        ? conversationReadRestriction(typist.policy ?? undefined, {
            ...typist.conversation,
            users: [],
          })
        : await privateMemberRestriction(
            ctx.drizzle,
            ctx.userId,
            typist.role,
            typist.conversation.id,
            "sendRestriction",
          );
      if (restriction) return errorResponse(restriction);
      const pusher = getServerPusher();
      after(() =>
        pusher.trigger(conversationChannel(input.conversationId), "event", {
          message: "typing",
          fromId: ctx.userId,
          username: typist.username,
        }),
      );
      return { success: true };
    }),
  /**
   * Signs a socket's subscription to the caller's own inbox notifications, or to a
   * conversation's events only for accounts that may read it.
   */
  authorizeConversationChannel: protectedProcedure
    .meta({
      mcp: {
        description:
          "Authorize a live-update subscription to your inbox or a conversation",
      },
    })
    .input(
      z.object({
        socketId: z.string().max(64).regex(PUSHER_SOCKET_ID_PATTERN),
        channelName: z.string().max(200),
      }),
    )
    .output(baseServerResponse.extend({ auth: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (input.channelName === inboxChannel(ctx.userId)) {
        return {
          success: true,
          message: "Subscription authorized",
          auth: authorizePrivateChannel(input.socketId, input.channelName),
        };
      }
      const conversationId = conversationIdFromChannel(input.channelName);
      if (!conversationId) return errorResponse("Conversation not found");
      const [reader] = await selectTypingContextForSendTypingIndicator(
        ctx.drizzle,
        ctx,
        conversationId,
      );
      if (!reader?.conversation) return errorResponse("Conversation not found");
      // The same rules as reading its history: a public conversation is open unless the
      // reader's own rules close it; any other needs membership or staff access.
      const restriction = reader.conversation.isPublic
        ? conversationReadRestriction(reader.policy ?? undefined, {
            ...reader.conversation,
            users: [],
          })
        : await privateMemberRestriction(
            ctx.drizzle,
            ctx.userId,
            reader.role,
            reader.conversation.id,
            "readRestriction",
          );
      if (restriction) return errorResponse(restriction);
      return {
        success: true,
        message: "Subscription authorized",
        auth: authorizePrivateChannel(input.socketId, input.channelName),
      };
    }),
  editConversationComment: protectedProcedure
    .meta({ mcp: { description: "Edit your conversation message" } })
    .use(ratelimitMiddleware)
    .input(mutateCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, comment, moderated] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findConversationCommentForEditConversationComment(ctx.drizzle, input, ctx),
        moderateUserText(input.comment),
      ]);
      // Guard
      const restriction = getBanOrSilenceRestriction(user);
      if (restriction) return errorResponse(restriction);
      if (!comment) return errorResponse("Comment not found");
      const convo = comment.conversationId
        ? await fetchConversation({
            client: ctx.drizzle,
            id: comment.conversationId,
            userId: ctx.userId,
          })
        : null;
      if (!convo || !canViewConversation(convo, ctx.userId, user.role))
        return errorResponse("Conversation not found");
      if (convo.sendRestriction) return errorResponse(convo.sendRestriction);
      if (comment.challengeMatch?.type === "BATTLE")
        return errorResponse("Automatic battle announcements cannot be edited");
      if (!moderated.success) return moderated;
      // Mutate
      const commentId = input.object_id;
      // An edit replaces only the author's own text; the quotes attached when the message was
      // sent stay as stored, so they neither count toward the reply limit nor change.
      const { reply } = splitQuotedReply(moderated.sanitized);
      const sanitized = `${splitQuotedReply(comment.content).quotes}${convo.isStaffAvailable ? sanitizeForStaffView(reply) : reply}`;
      await updateConversationCommentForEditConversationComment(
        ctx.drizzle,
        sanitized,
        commentId,
      );
      if (!convo.isStaffAvailable && !isRaidChatConversationId(convo.id)) {
        deferStaffConcern(ctx.drizzle, {
          commentId,
          conversationId: convo.id,
          content: sanitized,
        });
      }
      deferModeration(ctx.drizzle, {
        content: sanitized,
        userId: ctx.userId,
        relationType: convo.isPublic ? "comment" : "privateMessage",
        relationId: commentId,
        contextId: comment.conversationId ?? undefined,
        createdAt: comment.createdAt,
      });
      return { success: true, message: "Comment edited" };
    }),
  deleteConversationComment: protectedProcedure
    .meta({ mcp: { description: "Delete your conversation message" } })
    .input(deleteCommentSchema)
    .output(baseServerResponse)
    .mutation(async ({ ctx, input }) => {
      // Query
      const [user, comment] = await Promise.all([
        fetchUser(ctx.drizzle, ctx.userId),
        findConversationCommentById(ctx.drizzle, input.id),
      ]);
      // Guard
      const restriction = getBanOrSilenceRestriction(user);
      if (restriction) return errorResponse(restriction);
      if (!comment) return errorResponse("Comment not found");
      if (!canDeleteComment(user, comment.userId)) {
        return errorResponse("You can only delete own comments");
      }
      // Mutate
      await deleteConversationCommentForDeleteConversationComment(ctx.drizzle, input);
      return { success: true, message: "Comment deleted" };
    }),
});

interface FetchConvoOptions {
  client: DrizzleClient;
  id?: string;
  title?: string;
  userId: string;
  /** Adds the linked ticket for callers that act on it; it never reaches a response. */
  includeSupportTicket?: boolean;
}

/**
 * Replaces staff authors of report comments with an anonymous moderator profile.
 * Comments whose author has no user row (deleted accounts, system bots) have a null
 * `user` and are left unchanged; the report UI renders them without an author.
 */
export const maskStaffReportCommentAuthors = (
  comments: {
    user: Pick<
      UserData,
      | "username"
      | "avatar"
      | "rank"
      | "isElder"
      | "isOutlaw"
      | "level"
      | "role"
      | "federalStatus"
    > | null;
  }[],
) => {
  for (const comment of comments) {
    if (!comment.user || comment.user.role === "USER") continue;
    comment.user.username = "moderator";
    comment.user.avatar = IMG_AVATAR_DEFAULT;
    comment.user.rank = "STUDENT";
    comment.user.isElder = false;
    comment.user.isOutlaw = false;
    comment.user.level = 0;
    comment.user.role = "MODERATOR";
    comment.user.federalStatus = "NONE";
  }
};

/**
 * Loads a conversation with the requesting account's read and participant-wide send restrictions.
 * Callers still enforce conversation membership or staff authorization before returning data.
 * Returns undefined when absent; throws BAD_REQUEST when neither an ID nor a title is supplied.
 */
export const fetchConversation = async (params: FetchConvoOptions) => {
  const { client, id, title, userId, includeSupportTicket } = params;
  const getConvo = async () => {
    if (id) {
      return await findConversationForGetConvo(client, id);
    } else if (title) {
      return await findConversationByTitle(client, title);
    } else {
      throw serverError("BAD_REQUEST", "Invalid request");
    }
  };
  // The reader is known before either lookup, including public title lookups.
  const [convo, initialPolicies] = await Promise.all([
    getConvo(),
    fetchCommunicationPolicies(client, [userId]),
  ]);
  if (!convo) return undefined;
  const participantIds = [...new Set([userId, ...convo.users.map((u) => u.userId)])];
  // Only private, non-staff send restrictions need the other participants' policies.
  const otherParticipantIds =
    convo.isPublic || convo.isStaffAvailable
      ? []
      : participantIds.filter((participantId) => participantId !== userId);
  // A support ticket's creator keeps access to its conversation through the
  // ticket after leaving it, so only non-members of private staff threads need
  // the lookup.
  const needsTicketLookup =
    convo.isStaffAvailable &&
    (includeSupportTicket ||
      (!convo.isPublic && !convo.users.some((u) => u.userId === userId)));
  const [participantPolicies, senders, linkedSupportTicket] = await Promise.all([
    otherParticipantIds.length > 0
      ? fetchCommunicationPolicies(client, otherParticipantIds)
      : [],
    convo.isPublic || convo.isStaffAvailable
      ? []
      : fetchPrivateConversationSenders(client, userId, convo.id),
    needsTicketLookup ? findSupportTicketForConversation(client, convo) : undefined,
  ]);
  const policies = [...initialPolicies, ...participantPolicies];
  const senderIds = senders.map((sender) => sender.userId);
  const readRestriction = conversationReadRestriction(
    policies.find((p) => p.userId === userId),
    convo,
    senderIds,
  );
  const sendRestriction =
    convo.isPublic || convo.isStaffAvailable
      ? readRestriction
      : privateConversationRestriction(policies, [...participantIds, ...senderIds]);
  return {
    ...convo,
    readRestriction,
    sendRestriction,
    supportTicketCreatorId: linkedSupportTicket?.createdByUserId ?? null,
    ...(includeSupportTicket && { supportTicket: linkedSupportTicket }),
  };
};

/**
 * The reason a member may not read or type in a conversation that is not public, or null.
 * Non-members are told the conversation does not exist.
 */
const privateMemberRestriction = async (
  client: DrizzleClient,
  userId: string,
  role: UserRole,
  conversationId: string,
  restriction: "readRestriction" | "sendRestriction",
) => {
  const convo = await fetchConversation({ client, id: conversationId, userId });
  if (!convo || !canViewConversation(convo, userId, role))
    return "Conversation not found";
  return convo[restriction];
};

/**
 * Sets the status of the support ticket on a conversation after a comment; see
 * `getStatusAfterComment`. Done here rather than by the client because the creator
 * may not edit a ticket staff has picked up.
 */
const updateSupportTicketStatusAfterComment = async (
  client: DrizzleClient,
  ticket: { id: string; status: SupportTicketStatus; createdByUserId: string },
  input: { userId: string; isStaff: boolean },
) => {
  const nextStatus = getStatusAfterComment(ticket.status, {
    isCreator: ticket.createdByUserId === input.userId,
    isStaff: input.isStaff,
  });
  if (!nextStatus) return;
  // Guard on the status read so a concurrent staff change is not overwritten
  const result = await updateSupportTicketForUpdateSupportTicketStatusAfterComment(
    client,
    nextStatus,
    ticket,
  );
  if (result.rowsAffected === 0) return;
  await insertSupportTicketActivityForUpdateSupportTicketStatusAfterComment(
    client,
    ticket,
    input,
    nextStatus,
  );
};

/**
 * Creates a conversation with its first message, adds the sender, author and receivers as
 * members, and notifies the receivers. Returns the conversation ID.
 */
export const createConvo = async (info: {
  client: DrizzleClient;
  authorUserId: string;
  senderUserId: string;
  receiverUserIds: string[];
  title: string;
  content: string;
  isStaffAvailable?: boolean;
  convoId?: string;
  isPublic?: boolean;
  shouldClassifyStaffConcern?: boolean;
}) => {
  const {
    client,
    authorUserId,
    senderUserId,
    receiverUserIds,
    title,
    content,
    convoId,
    isStaffAvailable = false,
    isPublic = false,
    shouldClassifyStaffConcern = false,
  } = info;
  const insertId = convoId ?? nanoid();
  // Unique users to insert in conversation
  const uniqueUserIds = [...new Set([...receiverUserIds, senderUserId, authorUserId])];
  // Update DB concurrently
  const messageId = nanoid();
  const sanitized = isStaffAvailable
    ? sanitizeForStaffView(content)
    : sanitize(content);
  // Capture before the counter write, independently of other writes' completion times.
  const countedAt = Date.now();
  await Promise.all([
    insertConversationForCreateConvo(
      client,
      insertId,
      title,
      senderUserId,
      isPublic,
      isStaffAvailable,
    ),
    insertUser2conversationForCreateConvo(client, insertId, uniqueUserIds),
    ...(receiverUserIds.length > 0
      ? [updateUserDataForCreateConversationComment(client, receiverUserIds, insertId)]
      : []),
    insertConversationComment(
      client,
      messageId,
      sanitized,
      senderUserId,
      authorUserId,
      insertId,
    ),
  ]);
  if (
    shouldClassifyStaffConcern &&
    !isStaffAvailable &&
    !isRaidChatConversationId(insertId)
  ) {
    deferStaffConcern(client, {
      commentId: messageId,
      conversationId: insertId,
      content: sanitized,
      title,
    });
  }
  if (receiverUserIds.length > 0) {
    const pusher = getServerPusher();
    after(() =>
      pusher.trigger(receiverUserIds.map(inboxChannel), "event", {
        type: "newInbox",
        conversationId: insertId,
        countedAt,
      }),
    );
  }
  notifyPrivateConversation(client, {
    conversationId: insertId,
    isPublic,
    senderId: senderUserId,
    authorId: authorUserId,
    recipientIds: receiverUserIds,
  });
  return insertId;
};

/**
 * Returns mention/quote recipients allowed by their blacklist and parental policy.
 * Staff conversations preserve support access; mentions take priority over quotes.
 */
export const fetchUsersToNotify = async (
  client: DrizzleClient,
  currentUserId: string,
  mentionedUserNames: string[],
  quotedUserIds: string[],
  convo: Pick<Conversation, "isPublic" | "isStaffAvailable">,
) => {
  const notifiedUserIds: NotifiedUser[] = [];

  const hasMentions = mentionedUserNames.length > 0;
  const hasQuotes = quotedUserIds.length > 0;

  if (!hasMentions && !hasQuotes) {
    return notifiedUserIds;
  }

  // Execute the query with the appropriate where conditions
  const usersWithBlacklist = await listNotificationUserCandidates(
    client,
    or(
      hasMentions ? inArray(userData.username, mentionedUserNames) : undefined,
      hasQuotes ? inArray(userData.userId, quotedUserIds) : undefined,
    ),
    currentUserId,
  );

  // Policy reads depend on candidate IDs; skip that round trip when no users matched.
  const policies = usersWithBlacklist.length
    ? await fetchCommunicationPolicies(
        client,
        usersWithBlacklist.map((u) => u.userId),
      )
    : [];
  // Process results - filtering out those who have blacklisted the current user
  for (const user of usersWithBlacklist) {
    // Skip if user has blacklisted the sender or it's the current user
    if (user.creatorBlacklist.length > 0 || user.userId === currentUserId) {
      continue;
    }

    const policy = policies.find((p) => p.userId === user.userId);
    if (
      conversationReadRestriction(policy, {
        ...convo,
        users: [{ userId: currentUserId }, { userId: user.userId }],
      })
    )
      continue;
    // Determine notification type (prioritize mentions over quotes if both apply)
    let type: "mentioned" | "quoted" = "quoted";

    // Check if user was mentioned by username
    if (mentionedUserNames.includes(user.username)) {
      type = "mentioned";
    }

    notifiedUserIds.push({ userId: user.userId, type });
  }

  return notifiedUserIds;
};

/**
 * Whether every other conversation member is on the caller's blacklist; staff never count
 * as blacklisted, and conversations without other members stay visible.
 */
const onlyBlacklistedOthers = (
  others: { userId: string; userData: { role: UserRole } | null }[],
  blacklist: { targetUserId: string }[],
) =>
  others.length > 0 &&
  others.every(
    (u) =>
      !!u.userData &&
      !canSeeSecretData(u.userData.role) &&
      blacklist.some((b) => b.targetUserId === u.userId),
  );

/**
 * Interface for users to be notified in comments
 */
interface NotifiedUser {
  userId: string;
  type: "mentioned" | "quoted";
}
