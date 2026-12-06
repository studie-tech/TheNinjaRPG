import { ChevronRight, Swords } from "lucide-react";
import { memo, type ReactNode, useMemo, useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import { CommentOnConversation } from "@/layout/Comment";
import type { ChatStartUser } from "@/libs/chatPanel";
import { cn } from "@/libs/shadui";
import { parseHtml } from "@/utils/parse";

export const ConversationComments = ({
  canInteract,
  pages,
  conversationId,
  isPublic,
  allowChallenge,
  deletedCommentIds,
  quoteIds,
  username,
  tavernStyling,
  setLastElement,
  onReact,
  onToggleQuote,
  onDeleted,
  compact,
  onMentionUser,
  onMessageUser,
}: ConversationCommentsProps) => {
  const unique = new Set<string>();
  const visibleComments = pages
    ?.flatMap((page) => page.data)
    .filter((comment) => comment.conversationId === conversationId)
    .filter((comment) => !deletedCommentIds.has(comment.id))
    .filter((comment) => {
      const duplicate = unique.has(comment.id);
      unique.add(comment.id);
      return !duplicate;
    });

  // Pages arrive newest first. Compact chat reads top to bottom, oldest first, and
  // its pagination sentinel (the oldest loaded message) moves to the top.
  const ordered =
    compact && visibleComments ? [...visibleComments].reverse() : visibleComments;
  // Retain a disclosure's identity as either end of its paginated run grows.
  const [previousGroups, setPreviousGroups] = useState<CommentGroup[]>([]);
  const groups = groupMatchNotices(ordered ?? [], previousGroups);
  if (groups !== previousGroups) setPreviousGroups(groups);
  const updateDisclosure = (
    key: string,
    field: "isOpen" | "isFocused",
    value: boolean,
  ) =>
    setPreviousGroups((current) => {
      const target = current.find((group) => group.key === key);
      if (!target || target[field] === value) return current;
      return current.map((group) =>
        group === target ? { ...group, [field]: value } : group,
      );
    });
  const sentinelIndex = compact ? 0 : groups.length - 1;
  const renderComment = (
    comment: ReturnedComment,
    ref?: ConversationCommentsProps["setLastElement"],
  ) => (
    <div key={comment.id} data-comment-id={comment.id} ref={ref}>
      <ConversationCommentRow
        comment={comment}
        allowChallenge={allowChallenge}
        challengeConversationId={isPublic ? comment.conversationId : null}
        isQuoted={quoteIds?.includes(comment.id) ?? false}
        isHighlighted={
          comment.content.includes(`quote author="${username}`) ||
          comment.content.includes(`@${username}`)
        }
        tavernStyling={tavernStyling}
        canInteract={canInteract}
        onReact={onReact}
        onToggleQuote={onToggleQuote}
        onDeleted={onDeleted}
        compact={compact}
        onMentionUser={onMentionUser}
        onMessageUser={onMessageUser}
      />
    </div>
  );

  return (
    <div data-conversation-comments className="contents">
      {groups.map((group, i) => {
        const first = group.comments[0];
        if (!first) return null;
        const ref = i === sentinelIndex ? setLastElement : undefined;
        if (!first.challengeMatch) return renderComment(first, ref);
        return (
          // Pagination must observe a visible wrapper even when its notices are collapsed.
          <div key={group.key} ref={ref}>
            <MatchNoticeGroup
              count={group.comments.length}
              compact={compact}
              isOpen={group.isOpen}
              onOpenChange={(value) => updateDisclosure(group.key, "isOpen", value)}
              onFocusChange={(value) => updateDisclosure(group.key, "isFocused", value)}
            >
              {group.comments.map((comment) => renderComment(comment))}
            </MatchNoticeGroup>
          </div>
        );
      })}
    </div>
  );
};

/** One disclosure for consecutive notices, leaving player messages in their chronological positions. */
function MatchNoticeGroup({
  count,
  compact,
  children,
  isOpen,
  onOpenChange,
  onFocusChange,
}: {
  count: number;
  compact?: boolean;
  children: ReactNode;
  isOpen: boolean;
  onOpenChange: (value: boolean) => void;
  onFocusChange: (value: boolean) => void;
}) {
  return (
    <details
      data-match-notices
      open={isOpen}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
      onFocusCapture={() => onFocusChange(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onFocusChange(false);
      }}
      className={cn(
        "group rounded-md border border-dashed text-[12px]",
        compact ? "mx-[8px]" : "bg-popover mb-3",
      )}
    >
      <summary className="hover:bg-accent focus-visible:outline-ring flex min-h-[28px] cursor-pointer list-none items-center gap-[6px] rounded-md px-[8px] py-[4px] focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
        <Swords className="h-[14px] w-[14px] shrink-0 text-orange-600" aria-hidden />
        <span className="min-w-0 flex-1">
          {count} battle {count === 1 ? "notification" : "notifications"}
        </span>
        <ChevronRight
          className="h-[14px] w-[14px] shrink-0 transition-transform group-open:rotate-90"
          aria-hidden
        />
      </summary>
      <div className="divide-y divide-dashed border-t border-dashed">{children}</div>
    </details>
  );
}

// Cache updates preserve unchanged comment objects. Keep row-local callbacks and
// parsed content behind this boundary so a chat event only renders changed rows.
const ConversationCommentRow = memo(function ConversationCommentRow({
  comment,
  allowChallenge,
  challengeConversationId,
  isQuoted,
  isHighlighted,
  tavernStyling,
  canInteract,
  onReact,
  onToggleQuote,
  onDeleted,
  compact,
  onMentionUser,
  onMessageUser,
}: ConversationCommentRowProps) {
  const content = useMemo(() => parseHtml(comment.content), [comment.content]);

  return (
    <CommentOnConversation
      user={comment}
      hover_effect={false}
      comment={comment}
      challengeFrom={
        allowChallenge ? { conversationId: challengeConversationId } : undefined
      }
      quoteIds={isQuoted ? [comment.id] : null}
      tavernStyling={tavernStyling}
      color={isHighlighted ? "poppopover" : undefined}
      toggleReaction={
        canInteract ? (emoji) => onReact({ commentId: comment.id, emoji }) : undefined
      }
      canEdit={canInteract}
      setQuoteId={canInteract ? onToggleQuote : undefined}
      onDeleted={onDeleted}
      compact={compact}
      onMentionUser={onMentionUser}
      onMessageUser={onMessageUser}
    >
      {content}
    </CommentOnConversation>
  );
});

/** Combine adjacent generated notices across page boundaries after visibility filtering. */
function groupMatchNotices(
  comments: ReturnedComment[],
  previous: CommentGroup[],
): CommentGroup[] {
  const groups: [ReturnedComment, ...ReturnedComment[]][] = [];
  for (const comment of comments) {
    const last = groups[groups.length - 1];
    if (comment.challengeMatch && last?.[0]?.challengeMatch) last.push(comment);
    else groups.push([comment]);
  }
  const previousKeys = new Map(
    previous.flatMap((group) =>
      group.comments.map((comment) => [comment.id, group] as const),
    ),
  );
  const usedKeys = new Set<string>();
  const next = groups.map((comments) => {
    const contributors = Array.from(
      new Set(
        comments
          .map((comment) => previousKeys.get(comment.id))
          .filter((group): group is CommentGroup => group !== undefined),
      ),
    );
    const candidates = contributors.filter((group) => !usedKeys.has(group.key));
    // Keep an active disclosure when removing a player message joins two runs.
    const retained =
      candidates.find((group) => group.isFocused) ??
      candidates.find((group) => group.isOpen) ??
      candidates[0];
    let key = retained?.key ?? comments[0].id;
    // Deleting a message can merge runs; inserting one can split a run into two.
    while (usedKeys.has(key)) key = `notices-${key}`;
    usedKeys.add(key);
    return {
      key,
      comments,
      isOpen: contributors.some((group) => group.isOpen),
      isFocused: retained?.isFocused ?? false,
    };
  });
  return next.length === previous.length &&
    next.every((group, i) => {
      const old = previous[i];
      return (
        old?.key === group.key &&
        old.isOpen === group.isOpen &&
        old.isFocused === group.isFocused &&
        old.comments.length === group.comments.length &&
        group.comments.every((comment, index) => comment === old.comments[index])
      );
    })
    ? previous
    : next;
}

type CommentGroup = {
  key: string;
  comments: ReturnedComment[];
  isOpen: boolean;
  isFocused: boolean;
};

type ReturnedComment =
  RouterOutputs["comments"]["getConversationComments"]["data"][number];

interface ConversationCommentsProps {
  pages?: RouterOutputs["comments"]["getConversationComments"][];
  conversationId?: string;
  /** A public conversation, such as a tavern, announces the challenges sent from it. */
  isPublic?: boolean;
  /** Offers the challenge shortcut on other players' messages, where players meet. */
  allowChallenge?: boolean;
  deletedCommentIds: Set<string>;
  quoteIds: string[] | null;
  username?: string;
  tavernStyling?: boolean;
  setLastElement: (element: HTMLDivElement | null) => void;
  onReact: (reaction: { commentId: string; emoji: string }) => void;
  onToggleQuote: (quoteId: string) => void;
  onDeleted: (commentId: string) => void;
  canInteract: boolean;
  /** Dense chat rows, oldest first, for the chat panel. */
  compact?: boolean;
  onMentionUser?: (username: string) => void;
  onMessageUser?: (user: ChatStartUser) => void;
}

type ConversationCommentRowProps = Pick<
  ConversationCommentsProps,
  | "allowChallenge"
  | "tavernStyling"
  | "canInteract"
  | "onReact"
  | "onToggleQuote"
  | "onDeleted"
  | "compact"
  | "onMentionUser"
  | "onMessageUser"
> & {
  comment: RouterOutputs["comments"]["getConversationComments"]["data"][number];
  challengeConversationId: string | null;
  isQuoted: boolean;
  isHighlighted: boolean;
};
