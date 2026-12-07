import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";

/**
 * Who else is typing in a conversation, and announcing the player's own typing in
 * public ones. Live "typing" events report other players through `markTyping`.
 */
export const useTypingIndicators = (
  conversation: { id: string; isPublic: boolean } | null | undefined,
  commentValue: string | undefined,
  userId: string | undefined,
) => {
  // Typing indicator state
  type TypingUser = { username: string; timestamp: number };
  const [typingUsers, setTypingUsers] = useState<Map<string, TypingUser>>(
    () => new Map(),
  );
  const lastTypingSentRef = useRef<number>(0);

  // Mutation for typing indicator
  const { mutate: sendTypingIndicator } =
    api.comments.sendTypingIndicator.useMutation();

  // Announce typing at most once per interval; receivers keep a name for longer than it.
  useEffect(() => {
    if (
      userId &&
      conversation?.isPublic &&
      commentValue &&
      commentValue.length > 0 &&
      Date.now() - lastTypingSentRef.current > TYPING_SEND_INTERVAL_MS
    ) {
      lastTypingSentRef.current = Date.now();
      sendTypingIndicator({ conversationId: conversation.id });
    }
  }, [
    commentValue,
    conversation?.isPublic,
    conversation?.id,
    sendTypingIndicator,
    userId,
  ]);

  // Cleanup stale typing indicators every second
  useEffect(() => {
    const interval = setInterval(() => {
      setTypingUsers((prev) => {
        const now = Date.now();
        const next = new Map(prev);
        let changed = false;
        for (const [userId, data] of next) {
          if (now - data.timestamp > TYPING_TIMEOUT_MS) {
            next.delete(userId);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const markTyping = useCallback((fromId: string, username: string) => {
    setTypingUsers((prev) => {
      const next = new Map(prev);
      next.set(fromId, {
        username: username,
        timestamp: Date.now(),
      });
      return next;
    });
  }, []);

  return { typingUsers, markTyping };
};

/** How often a typing player announces it. */
const TYPING_SEND_INTERVAL_MS = 4000;
/** How long a typing name stays after its last announcement; longer than the interval. */
const TYPING_TIMEOUT_MS = 6000;
