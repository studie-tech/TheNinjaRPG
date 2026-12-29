import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { RefreshCw, Search, X } from "lucide-react";
import { nanoid } from "nanoid";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Quote } from "@/components/ui/quote";
import { Skeleton } from "@/components/ui/skeleton";
import { matchesConversationSearch } from "@/deltas/chat";
import {
  CONVERSATION_MAX_QUOTES,
  CONVERSATION_PAUSE_HIDDEN_MINS,
  conversationQuoteLimitMessage,
} from "@/drizzle/constants";
import { useConversationCacheUpdate } from "@/hooks/useConversationCacheUpdate";
import { useConversationViewing } from "@/hooks/useConversationViewing";
import {
  loadChatHelpers,
  loadHtmlSanitizer,
  useHtmlSanitizer,
} from "@/hooks/useHtmlSanitizer";
import { useNativeShell } from "@/hooks/useNativeShell";
import { usePageActive } from "@/hooks/usePageActive";
import { usePlayerDraft } from "@/hooks/usePlayerDraft";
import { useStaffRole } from "@/hooks/useStaffRole";
import { useTypingIndicators } from "@/hooks/useTypingIndicators";
import { AiSenderSelect } from "@/layout/AiSenderSelect";
import ContentBox from "@/layout/ContentBox";
import { ConversationComments } from "@/layout/ConversationComments";
import Loader from "@/layout/Loader";
import { PlayerDraftNotice } from "@/layout/PlayerDraftNotice";
import RichInput from "@/layout/RichInput";
import { subscribeConversation } from "@/libs/conversationEvents";
import { useInfinitePagination } from "@/libs/pagination";
import { showMutationToast } from "@/libs/toast";
import { canPostAsAi, getConversationComposeRestriction } from "@/utils/permissions";
import { useSenderPicker } from "@/utils/search";
import type { ArrayElement } from "@/utils/typeutils";
import { selectUserWithoutPosition, useUserDataSelector } from "@/utils/UserContext";
import { type SearchFormSchema, searchFormSchema } from "@/validators/chat";
import type { MutateCommentSchema } from "@/validators/comments";
import { mutateCommentSchema } from "@/validators/comments";

/** Props that select a conversation and react to its events. */
export interface ConversationLogicProps {
  convo_title?: string;
  availableTaverns?: readonly string[];
  convo_id?: string;
  refreshKey: number;
  /** The compact panel remains visible while its phone dialog covers the full page. */
  isInChatPanel?: boolean;
  onCommentPosted?: (comment: string) => void;
  /** When set, banned/silenced users may only compose if they created this ticket */
  supportTicketCreatedByUserId?: string;
}

interface ConversationProps extends ConversationLogicProps {
  defaultBackHref?: string;
  title: string;
  subtitle: string;
  initialBreak?: boolean;
  topRightContent?: React.ReactNode;
  onBack?: () => void;
  /** Enables persisted username/title colors only for tavern conversations. */
  tavernStyling?: boolean;
  /** Offers the challenge shortcut on other players' messages, where players meet. */
  allowChallenge?: boolean;
}

export const ConversationSkeleton: React.FC<ConversationProps> = (props) => {
  return (
    <ContentBox
      title={props.title}
      subtitle={props.subtitle}
      defaultBackHref={props.defaultBackHref}
      initialBreak={props.initialBreak}
      topRightContent={props.topRightContent}
      onBack={props.onBack}
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="flex h-[100px] w-full items-center justify-center bg-popover">
          <Loader explanation="Loading conversation" />
        </Skeleton>
        {Array.from({ length: 10 }, (_, idx) => `conversation-skeleton-${idx}`).map(
          (key) => (
            <div className="flex flex-row gap-2" key={key}>
              <Skeleton className="h-[110px] w-1/4 bg-popover lg:h-[150px]" />
              <Skeleton className="h-[110px] w-3/4 bg-popover lg:h-[150px]" />
            </div>
          ),
        )}
      </div>
    </ContentBox>
  );
};

/**
 * State, live events and actions of one conversation. The tavern page and the
 * compact chat panel render the same conversation logic in different layouts.
 */
export const useConversation = (props: ConversationLogicProps) => {
  const isNativeShell = useNativeShell();
  const {
    data: userData,
    pusher,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector(selectUserWithoutPosition);
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  const [editorKey, setEditorKey] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [deletedCommentIds, setDeletedCommentIds] = useState<Set<string>>(
    () => new Set(),
  );
  // A conversation left in a hidden tab or backgrounded app stops following live
  // events once the pause delay passes; showing the page again resumes and catches up.
  const isPageActive = usePageActive();
  // Live events read visibility when they arrive, so showing or hiding the page keeps
  // the channel subscription and cannot drop messages published in between.
  const isPageActiveRef = useRef(isPageActive);
  useEffect(() => {
    isPageActiveRef.current = isPageActive;
  }, [isPageActive]);
  const [isPaused, setIsPaused] = useState(false);
  useEffect(() => {
    if (isPageActive) return;
    const timeout = setTimeout(
      () => setIsPaused(true),
      CONVERSATION_PAUSE_HIDDEN_MINS * 60 * 1000,
    );
    return () => clearTimeout(timeout);
  }, [isPageActive]);

  const queryKey = useMemo(
    () => ({
      convo_id: props.convo_id,
      convo_title: props.convo_title,
      limit: 10,
      refreshKey: props.refreshKey,
      searchQuery,
    }),
    [props.convo_id, props.convo_title, props.refreshKey, searchQuery],
  );

  // Fetch comments
  const {
    data: comments,
    fetchNextPage,
    hasNextPage,
    isPending,
    refetch,
  } = api.comments.getConversationComments.useInfiniteQuery(queryKey, {
    enabled: props.convo_id !== undefined || props.convo_title !== undefined,
    // Preserve the immutable writer's row identities: index-based sharing rebuilds
    // unchanged comments when new messages are prepended.
    structuralSharing: false,
    // Recheck permissions after missed cross-tab events, even while cached history is fresh.
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    // Access to the last loaded tavern can change while another tab is loading.
    placeholderData: (previousData) => {
      if (!props.availableTaverns) return previousData;
      const title = previousData?.pages[0]?.convo?.title;
      return title && props.availableTaverns.includes(title) ? previousData : undefined;
    },
  });
  const conversation = comments?.pages[0]?.convo;
  useConversationViewing(conversation?.id, isPageActive, props.isInChatPanel);
  const requestedConversation = props.convo_id
    ? conversation?.id === props.convo_id
    : conversation?.title === props.convo_title;
  // Unrestricted reads omit `supportTicketCreatorId`; if a user is banned or silenced
  // while viewing a private staff thread, refetch once so the composer recognizes their
  // own support ticket without adding lookups to normal reads.
  const isBanOrSilenceRestricted = userData
    ? userData.isBanned || userData.isSilenced
    : undefined;
  const wasBanOrSilenceRestrictedRef = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (isBanOrSilenceRestricted === undefined) return;
    if (!requestedConversation) {
      if (!isBanOrSilenceRestricted) {
        wasBanOrSilenceRestrictedRef.current = false;
      }
      return;
    }
    const becameRestricted =
      wasBanOrSilenceRestrictedRef.current === false && isBanOrSilenceRestricted;
    wasBanOrSilenceRestrictedRef.current = isBanOrSilenceRestricted;
    if (
      becameRestricted &&
      conversation?.isStaffAvailable &&
      !conversation.isPublic &&
      !props.supportTicketCreatedByUserId &&
      !conversation.supportTicketCreatorId
    ) {
      void refetch();
    }
  }, [
    isBanOrSilenceRestricted,
    requestedConversation,
    conversation?.isStaffAvailable,
    conversation?.isPublic,
    conversation?.supportTicketCreatorId,
    props.supportTicketCreatedByUserId,
    refetch,
  ]);
  // Cached history stays visible while switching, but writing waits for its exact destination.
  const composeRestrictionMessage = requestedConversation
    ? getConversationComposeRestriction(
        userData,
        conversation,
        props.supportTicketCreatedByUserId,
      )
    : "Loading conversation…";
  const canComposeMessage = !!userData && !composeRestrictionMessage;
  // Quote previews need the sanitizer; it loads with the composer, after the page itself.
  const { sanitizer, failed: sanitizerFailed } = useHtmlSanitizer(canComposeMessage);
  type ReturnedComment = ArrayElement<
    NonNullable<typeof comments>["pages"][number]["data"]
  >;

  const utils = api.useUtils();
  const {
    refreshConversationComments,
    recordConversationRead,
    confirmPostedComment,
    applyStaffConcern,
  } = useConversationCacheUpdate();
  const lastReadAt = conversation?.lastReadAt;
  useEffect(() => {
    if (conversation?.id && lastReadAt) {
      void recordConversationRead(conversation.id, lastReadAt);
    }
  }, [conversation?.id, lastReadAt, recordConversationRead]);

  /**
   * Shared infinite-query cache writer for conversation comments. It applies the
   * `pages[0].convo` guard and ValidPage cast, so callers just map each page's
   * `data` array.
   */
  const updateCachedComments = useCallback(
    (
      mapPageData: (data: ReturnedComment[], pageIndex: number) => ReturnedComment[],
    ) => {
      utils.comments.getConversationComments.setInfiniteData(queryKey, (old) => {
        if (!old?.pages[0]?.convo) return old;
        type ValidPage = Extract<(typeof old.pages)[number], { convo: object }>;
        return {
          pageParams: old.pageParams,
          pages: (old.pages as ValidPage[]).map((page, i) => ({
            ...page,
            data: mapPageData(page.data, i),
          })),
        };
      });
    },
    [utils, queryKey],
  );

  // Search functionality
  const [isSearchOpen, setIsSearchOpen] = useState<boolean>(false);

  // Create form for search
  const searchForm = useForm<SearchFormSchema>({
    resolver: zodResolver(searchFormSchema),
    defaultValues: { searchTerm: "" },
  });

  // A changed term selects a new query key, which loads its own results; `refetch`
  // belongs to the current key, so it only repeats an unchanged search.
  const onSearchSubmit = useCallback(
    (values: SearchFormSchema) => {
      if (values.searchTerm === searchQuery) void refetch();
      else setSearchQuery(values.searchTerm);
    },
    [refetch, searchQuery],
  );

  const clearSearch = useCallback(() => {
    searchForm.reset({ searchTerm: "" });
    if (searchQuery === "") void refetch();
    else setSearchQuery("");
  }, [searchForm, refetch, searchQuery]);

  // Create search button element
  const searchButtonElement = useMemo(
    () => (
      <Popover open={isSearchOpen} onOpenChange={setIsSearchOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="ml-2"
            aria-label="Search messages"
          >
            <Search className="h-4 w-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80">
          <Form {...searchForm}>
            <form
              onSubmit={searchForm.handleSubmit(onSearchSubmit)}
              className="flex flex-col gap-2"
            >
              <div className="font-medium text-sm">Search in conversation</div>
              <FormField
                control={searchForm.control}
                name="searchTerm"
                render={({ field }) => (
                  <FormItem className="flex-1">
                    <div className="flex items-center gap-2">
                      <FormControl>
                        <Input
                          placeholder="Search for messages..."
                          {...field}
                          className="flex-1"
                          autoComplete="off"
                          onFocus={(e) => {
                            // Prevent automatic selection of text on focus
                            const target = e.target;
                            const length = target.value.length;
                            setTimeout(() => {
                              target.setSelectionRange(length, length);
                            }, 0);
                          }}
                        />
                      </FormControl>
                      {searchQuery && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={clearSearch}
                          className="h-8 w-8"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                      <Button type="submit" size="sm">
                        Search
                      </Button>
                    </div>
                  </FormItem>
                )}
              />
            </form>
          </Form>
          {searchQuery && (
            <div className="mt-1 text-muted-foreground text-xs">
              Showing results for: <span className="font-medium">{searchQuery}</span>
            </div>
          )}
        </PopoverContent>
      </Popover>
    ),
    [isSearchOpen, searchForm, searchQuery, clearSearch, onSearchSubmit],
  );

  /** Toggle a cached reaction, reconciling remote events when the cache changes during loading. */
  const optimisticReactionUpdate = async (
    commentId: string,
    emoji: string,
    username: string,
    isRemote = false,
  ) => {
    const snapshot = utils.comments.getConversationComments.getInfiniteData(queryKey);
    // Without the reaction helpers the caller refetches to show the reaction.
    const chat = await loadChatHelpers().catch(() => null);
    if (!chat) return { reactionSkipped: true };
    await utils.comments.getConversationComments.cancel(queryKey);
    const cached = utils.comments.getConversationComments.getInfiniteData(queryKey);
    // A refresh may already include a remote reaction; local mutations have not reached the server yet.
    if (isRemote && cached !== snapshot) return { reactionSkipped: true };
    const comment = cached?.pages
      .flatMap((page) => page.data)
      .find((c) => c.id === commentId);
    if (!comment) return;

    const newReactions = chat.getNewReactions(comment.reactions, emoji, username);
    updateCachedComments((data) =>
      data.map((c) => (c.id === commentId ? { ...c, reactions: newReactions } : c)),
    );
  };

  // Mutation for reactions
  const { mutate: reactConversationComment } =
    api.comments.reactConversationComment.useMutation({
      onMutate: async (data) => {
        if (!userData) return;
        return await optimisticReactionUpdate(
          data.commentId,
          data.emoji,
          userData.username,
        );
      },
      onSuccess: (result, _input, context) => {
        if (!result.success) showMutationToast(result);
        if (!result.success || context?.reactionSkipped) void refetch();
      },
      onError: () => void refetch(),
    });

  // infinite pagination
  useInfinitePagination({ fetchNextPage, hasNextPage, lastElement });

  // Handle for submission of comment
  const commentForm = useForm<MutateCommentSchema>({
    defaultValues: {
      object_id: props.convo_id ?? "",
      comment: "",
      quoteIds: null,
      senderId: null,
    },
    resolver: zodResolver(mutateCommentSchema),
  });
  const {
    handleSubmit,
    setError,
    clearErrors,
    getValues,
    setValue,
    control,
    formState: { errors },
  } = commentForm;

  // User search for sender selection (AI posting)
  const staffRole = useStaffRole();
  const canPostAsAI = canPostAsAi(staffRole ?? "USER");
  const { methods: userSearchMethods, user: senderUser } = useSenderPicker(canPostAsAI);

  // Current quote ID
  const quoteIds = useWatch({
    control,
    name: "quoteIds",
    defaultValue: [],
  });

  const toggleQuoteId = useCallback(
    (quoteId: string) => {
      // A quote needs its preview, so it retries a sanitizer load that failed earlier.
      if (sanitizerFailed) void loadHtmlSanitizer().catch(() => undefined);
      clearErrors("quoteIds");
      const currentQuoteIds = getValues("quoteIds") ?? [];
      if (currentQuoteIds.includes(quoteId)) {
        setValue(
          "quoteIds",
          currentQuoteIds.filter((id) => id !== quoteId),
        );
      } else if (currentQuoteIds.length >= CONVERSATION_MAX_QUOTES) {
        // Removing a quote stays available, so the player can swap which ones to keep.
        setError("quoteIds", { message: conversationQuoteLimitMessage });
      } else {
        setValue("quoteIds", [...currentQuoteIds, quoteId]);
      }
    },
    [getValues, setValue, setError, clearErrors, sanitizerFailed],
  );

  // A proven-successful delete remains hidden even if the subsequent
  // best-effort invalidation fails or briefly returns stale data.
  const handleConversationCommentDeleted = useCallback(
    (commentId: string) => {
      setDeletedCommentIds((current) => {
        if (current.has(commentId)) return current;
        const next = new Set(current);
        next.add(commentId);
        return next;
      });
      updateCachedComments((data) =>
        data.filter((comment) => comment.id !== commentId),
      );
      if (getValues("quoteIds")?.includes(commentId)) toggleQuoteId(commentId);
    },
    [getValues, toggleQuoteId, updateCachedComments],
  );

  // Watch comment field for typing indicator
  const commentValue = useWatch({
    control,
    name: "comment",
    defaultValue: "",
  });

  const { typingUsers, markTyping } = useTypingIndicators(
    conversation,
    commentValue,
    userData?.userId,
  );

  // Set the object_id to the conversation id, and drop quotes from the previous one
  useEffect(() => {
    if (conversation) {
      setValue("object_id", conversation.id);
      setValue("quoteIds", null);
    }
  }, [conversation?.id]);

  const draft = usePlayerDraft({
    form: commentForm,
    ownerId: userData?.userId,
    scope:
      conversation?.id && canComposeMessage ? `conversation:${conversation.id}` : null,
    fields: ["comment", "quoteIds"],
    validate: (values) =>
      values.quoteIds == null ||
      (Array.isArray(values.quoteIds) &&
        values.quoteIds.every((id) => typeof id === "string")),
  });

  /** Prepend a comment another player posted, fetched after its live event. */
  const prependFetchedComment = async (comment: ReturnedComment) => {
    if (!userData || !conversation) return;
    if (!matchesConversationSearch(searchQuery, comment)) return;
    await utils.comments.getConversationComments.cancel(queryKey);
    updateCachedComments((data, pageIndex) =>
      pageIndex === 0 ? [comment, ...data] : data,
    );
  };

  /**
   * Show the player's own submission at the top before the server confirms it. The
   * returned temp id lets success and failure reconcile exactly that row.
   */
  const insertOptimisticComment = async (newMessage: MutateCommentSchema) => {
    if (!userData || !conversation) return {};
    // Without the sanitizer the message still sends; success then refetches this view too.
    const html = await Promise.all([loadHtmlSanitizer(), loadChatHelpers()]).catch(
      () => null,
    );
    if (!html) return { optimisticSkipped: true };
    const [{ buildQuoteBlock }, { processMentions }] = html;

    const cached = utils.comments.getConversationComments.getInfiniteData(queryKey);
    const cachedComments = cached?.pages.flatMap((page) => page.data);

    const quoteText =
      quoteIds
        ?.map((id) => {
          const quote = cachedComments?.find((c) => c.id === id);
          return quote ? buildQuoteBlock(quote) : "";
        })
        .join("") || "";

    // An AI sender's missing optional fields take defaults, never the poster's values.
    const author = senderUser ?? userData;
    const optimisticComment = {
      id: nanoid(),
      createdAt: new Date(),
      conversationId: conversation.id,
      content: quoteText + processMentions(newMessage.comment).processedContent,
      reactions: {},
      isPinned: false,
      isReported: false,
      staffConcern: false,
      isStaffOnly: false,
      challengeMatch: null,
      villageName: author.village?.name ?? null,
      villageHexColor: author.village?.hexColor ?? null,
      villageKageId: author.village?.kageId ?? null,
      userId: author.userId,
      authorId: userData.userId,
      username: author.username,
      avatar: author.avatar ?? null,
      rank: author.rank,
      isElder: author.isElder ?? false,
      isOutlaw: author.isOutlaw ?? false,
      level: author.level,
      role: author.role ?? "USER",
      displayTitle: author.displayTitle ?? "",
      federalStatus: author.federalStatus,
      tavernUsernameColor: author.tavernUsernameColor ?? "DEFAULT",
      tavernTitleColor: author.tavernTitleColor ?? "DEFAULT",
      nRecruited: author.nRecruited ?? 0,
      tavernMessages: author.tavernMessages ?? 0,
    };
    // During a search, a new message only shows when it matches the search
    if (!matchesConversationSearch(searchQuery, optimisticComment)) return {};
    if (!cached?.pages[0]?.convo) return {};

    // Optimistic update
    await utils.comments.getConversationComments.cancel(queryKey);
    updateCachedComments((data, pageIndex) =>
      pageIndex === 0 ? [optimisticComment, ...data] : data,
    );
    return { optimisticCommentId: optimisticComment.id };
  };

  /** Remove a single optimistic comment by temp id without discarding later cache updates. */
  const removeOptimisticComment = (optimisticCommentId: string | undefined) => {
    if (!optimisticCommentId) return;
    updateCachedComments((data) => data.filter((c) => c.id !== optimisticCommentId));
  };

  // Create comment & optimistically update the interface
  const { mutate: createComment, isPending: isCommenting } =
    api.comments.createConversationComment.useMutation({
      onMutate: async (newMessage) => {
        const input = queryKey;
        const revision = prepareUserUpdate();
        const draftSnapshot = draft.prepare(
          newMessage,
          `conversation:${newMessage.object_id}`,
        );
        return {
          ...(await insertOptimisticComment(newMessage)),
          input,
          revision,
          draftSnapshot,
        };
      },
      onSuccess: async (data, newComment, context) => {
        if (data.success) {
          // A message can finish a story objective.
          void updateUser(data, { revision: context?.revision });
          if (context?.draftSnapshot && draft.complete(context.draftSnapshot))
            setEditorKey((prev) => prev + 1);
          if (props.onCommentPosted) {
            props.onCommentPosted(newComment.comment);
          }
          if (data.commentId && context?.optimisticCommentId) {
            await confirmPostedComment(context.input, context.optimisticCommentId, {
              commentId: data.commentId,
              content: data.content,
            });
          }
          void refreshConversationComments(
            newComment.object_id,
            context?.optimisticSkipped ? undefined : context?.input,
          );
        } else {
          removeOptimisticComment(context?.optimisticCommentId);
          showMutationToast({ success: false, message: data.message });
        }
      },
      onError: (error, _newComment, context) => {
        removeOptimisticComment(context?.optimisticCommentId);
        showMutationToast({ success: false, message: error.message });
      },
    });

  // Fetch a comment announced over the websocket and prepend it to the cache
  const { mutate: fetchComment } = api.comments.fetchConversationComment.useMutation({
    onSuccess: async (data) => {
      if (!data) return;
      await prependFetchedComment(data);
      if (data.lastReadAt && data.conversationId)
        await recordConversationRead(data.conversationId, data.lastReadAt);
    },
  });

  /**
   * Websockets event listener
   */
  // Keyed on the id: a refetch replaces the cached conversation object, and
  // resubscribing would drop events published during the switch.
  const conversationId = conversation?.id;
  const isPublicConversation = conversation?.isPublic;
  useEffect(() => {
    if (conversationId && pusher && !isPaused) {
      const ownUserId = userData?.userId;
      return subscribeConversation(
        pusher,
        conversationId,
        JSON.stringify(queryKey),
        (data, ownsCacheUpdate) => {
          switch (data.message) {
            case "staffConcern":
              if (ownsCacheUpdate && data.commentId && data.contentHash) {
                void applyStaffConcern(
                  queryKey,
                  conversationId,
                  data.commentId,
                  data.contentHash,
                ).catch(() => undefined); // A later history read carries the saved flag.
              }
              break;
            case "new":
              if (ownsCacheUpdate && data.fromId !== ownUserId && data.commentId) {
                fetchComment({
                  commentId: data.commentId,
                  conversationId,
                  isPublic: isPublicConversation,
                  markRead: isPageActiveRef.current,
                });
              }
              break;
            case "reaction":
              if (
                ownsCacheUpdate &&
                data.fromId !== ownUserId &&
                data.commentId &&
                data.username &&
                data.emoji
              ) {
                void optimisticReactionUpdate(
                  data.commentId,
                  data.emoji,
                  data.username,
                  true,
                ).then((update) => {
                  if (update?.reactionSkipped) void refetch();
                });
              }
              break;
            case "typing":
              if (data.fromId && data.fromId !== ownUserId && data.username) {
                markTyping(data.fromId, data.username);
              }
              break;
          }
        },
        () => void refetch(),
      );
    }
  }, [isPaused, conversationId, isPublicConversation, pusher, queryKey]);

  // Subscription confirmation catches up once the resumed channel is listening.
  useEffect(() => {
    if (isPageActive && isPaused) setIsPaused(false);
  }, [isPageActive, isPaused]);

  /**
   * Submit comment. The handler is built on submit, not during render: the compiler
   * cannot memoize what a render-time `handleSubmit(...)` captures.
   */
  const handleSubmitComment = (event?: React.BaseSyntheticEvent) =>
    handleSubmit((data) => {
      if (!canComposeMessage) return;
      createComment({
        ...data,
        ...(senderUser?.userId ? { senderId: senderUser.userId } : {}),
      });
    })(event);

  /**
   * Invalidate comments & allow refetches again
   */
  const invalidateComments = async () => {
    // Clear search when refreshing comments manually
    setSearchQuery("");
    searchForm.reset({ searchTerm: "" });
    await utils.comments.getConversationComments.invalidate();
  };

  const allComments = comments?.pages.flatMap((page) => page.data);

  return {
    draft,
    userData,
    isNativeShell,
    comments,
    allComments,
    conversation,
    isPending,
    searchQuery,
    clearSearch,
    searchButtonElement,
    invalidateComments,
    deletedCommentIds,
    setLastElement,
    canComposeMessage,
    composeRestrictionMessage,
    canPostAsAI,
    userSearchMethods,
    senderUser,
    quoteIds,
    sanitizer,
    setValue,
    getValues,
    toggleQuoteId,
    control,
    errors,
    editorKey,
    isCommenting,
    handleSubmitComment,
    reactConversationComment,
    handleConversationCommentDeleted,
    typingUsers,
  };
};

const Conversation: React.FC<ConversationProps> = (props) => {
  const {
    draft,
    userData,
    isNativeShell,
    comments,
    allComments,
    conversation,
    isPending,
    searchQuery,
    clearSearch,
    searchButtonElement,
    invalidateComments,
    deletedCommentIds,
    setLastElement,
    canComposeMessage,
    composeRestrictionMessage,
    canPostAsAI,
    userSearchMethods,
    senderUser,
    quoteIds,
    sanitizer,
    toggleQuoteId,
    control,
    errors,
    editorKey,
    isCommenting,
    handleSubmitComment,
    reactConversationComment,
    handleConversationCommentDeleted,
    typingUsers,
  } = useConversation(props);

  return (
    <div key={`${props.refreshKey}-${senderUser?.userId}`}>
      {isPending && <ConversationSkeleton {...props} />}
      {!isPending && (
        <ContentBox
          title={props.title}
          subtitle={props.subtitle}
          defaultBackHref={props.defaultBackHref}
          initialBreak={props.initialBreak}
          topRightContent={
            <div className="flex items-center gap-1">
              {conversation && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Refresh messages"
                  title="Refresh messages"
                  onClick={() => void invalidateComments()}
                >
                  <RefreshCw className="h-4 w-4" />
                </Button>
              )}
              {searchButtonElement}
              {props.topRightContent}
            </div>
          }
          onBack={props.onBack}
        >
          {searchQuery && (
            <div className="mb-4 flex items-center gap-2 rounded-md bg-popover p-2">
              <p className="text-sm">
                Showing messages containing: <strong>{searchQuery}</strong>
              </p>
              <Button
                variant="ghost"
                size="sm"
                onClick={clearSearch}
                className="ml-auto"
              >
                Clear search
              </Button>
            </div>
          )}
          {!conversation && (
            <div className="text-center text-muted-foreground">
              {comments?.pages[0]?.restrictionMessage ?? "Conversation not found"}
            </div>
          )}
          {conversation &&
            !conversation.isLocked &&
            userData &&
            !canComposeMessage &&
            composeRestrictionMessage && (
              <p className="mb-2 text-center text-muted-foreground text-sm">
                {composeRestrictionMessage}
              </p>
            )}
          {conversation && !conversation.isLocked && canComposeMessage && (
            <div className="relative mb-2">
              {errors.quoteIds?.message && (
                <p role="alert" className="text-destructive text-sm">
                  {errors.quoteIds.message}
                </p>
              )}
              {canPostAsAI && (
                <div className="mb-3">
                  <AiSenderSelect methods={userSearchMethods} />
                </div>
              )}
              {quoteIds &&
                quoteIds.length > 0 &&
                quoteIds.map((quoteId) => {
                  const quote = allComments?.find((c) => c.id === quoteId);
                  if (!quote) return null;
                  return (
                    <Quote
                      key={quoteId}
                      author={quote.username || "Unknown"}
                      date={format(quote.createdAt, "MM/dd/yyyy")}
                      onRemove={() => toggleQuoteId(quoteId)}
                    >
                      {sanitizer?.stripBlockquotes(quote.content)}
                    </Quote>
                  );
                })}
              <PlayerDraftNotice draft={draft} disabled={isCommenting} />
              <div id="tutorial-conversation-composer" className="relative">
                {isNativeShell !== undefined && (
                  <RichInput
                    id="comment"
                    autoFocus={isNativeShell === false}
                    refreshKey={editorKey}
                    height="120"
                    disabled={isCommenting}
                    placeholder="Write comment..."
                    control={control}
                    error={errors.comment?.message}
                    onSubmit={handleSubmitComment}
                    // Support replies tend to run over several paragraphs.
                    submitOnEnter={
                      props.supportTicketCreatedByUserId ? "never" : "desktop"
                    }
                    enableMentions={true}
                    allowClipboardPaste={true}
                    chatPaste={true}
                  />
                )}
                <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 transform flex-row-reverse">
                  {isCommenting && <Loader />}
                </div>
              </div>
              {/* Reserve the line's height even when nobody is typing, so the indicator
                  appearing and disappearing in a busy chat does not shift the messages below. */}
              {conversation?.isPublic && (
                <div className="mt-1 min-h-4 text-muted-foreground text-xs italic">
                  {typingUsers.size > 0 &&
                    (() => {
                      const names = Array.from(typingUsers.values()).map(
                        (u) => u.username,
                      );
                      if (names.length === 1) {
                        return `${names[0]} is typing...`;
                      } else if (names.length === 2) {
                        return `${names[0]} and ${names[1]} are typing...`;
                      } else {
                        return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more are typing...`;
                      }
                    })()}
                </div>
              )}
            </div>
          )}
          <ConversationComments
            pages={comments?.pages}
            conversationId={conversation?.id}
            isPublic={conversation?.isPublic}
            allowChallenge={props.allowChallenge}
            deletedCommentIds={deletedCommentIds}
            quoteIds={quoteIds}
            username={userData?.username}
            tavernStyling={props.tavernStyling}
            setLastElement={setLastElement}
            onReact={reactConversationComment}
            onToggleQuote={toggleQuoteId}
            onDeleted={handleConversationCommentDeleted}
            canInteract={canComposeMessage}
          />
        </ContentBox>
      )}
    </div>
  );
};

export default Conversation;
