import type Pusher from "pusher-js";

/** Events shared by the full conversation, floating chat and team chat. */
export type ConversationEvent = {
  message: string;
  fromId?: string;
  commentId?: string;
  emoji?: string;
  username?: string;
  contentHash?: string;
};

/**
 * Conversation events travel on private channels: the socket server admits a subscriber
 * only with a signature from `comments.authorizeConversationChannel`, which checks that
 * the account may read the conversation.
 */
const CONVERSATION_CHANNEL_PREFIX = "private-conversation-";

/** The websocket channel carrying a conversation's events. */
export const conversationChannel = (conversationId: string) =>
  `${CONVERSATION_CHANNEL_PREFIX}${conversationId}`;

/** The conversation a channel name belongs to, or null for any other channel. */
export const conversationIdFromChannel = (channelName: string) =>
  channelName.startsWith(CONVERSATION_CHANNEL_PREFIX) &&
  channelName.length > CONVERSATION_CHANNEL_PREFIX.length
    ? channelName.slice(CONVERSATION_CHANNEL_PREFIX.length)
    : null;

/**
 * The private channel carrying an account's inbox and mention notifications, which name
 * its conversations, their titles and senders. Only the account itself is authorized.
 */
export const inboxChannel = (userId: string) => `private-inbox-${userId}`;

/** Fingerprint exact saved text without placing private message bodies on socket channels. */
export const conversationCommentContentHash = async (content: string) => {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
};

type Listener = {
  cacheKey: string;
  onEvent: (event: ConversationEvent, ownsCacheUpdate: boolean) => void;
  onSubscribed?: () => void;
};

type Subscription = {
  listeners: Set<Listener>;
  onEvent: (event: ConversationEvent) => void;
  onSubscribed: () => void;
};

const subscriptions = new WeakMap<Pusher, Map<string, Subscription>>();

/** Keep a shared channel alive and update each query cache once per incoming event. */
export const subscribeConversation = (
  pusher: Pusher,
  conversationId: string,
  cacheKey: string,
  onEvent: Listener["onEvent"],
  onSubscribed?: Listener["onSubscribed"],
) => {
  let channels = subscriptions.get(pusher);
  if (!channels) {
    channels = new Map();
    subscriptions.set(pusher, channels);
  }
  let subscription = channels.get(conversationId);
  const channelName = conversationChannel(conversationId);
  const channel = pusher.subscribe(channelName);
  if (!subscription) {
    const listeners = new Set<Listener>();
    subscription = {
      listeners,
      onEvent: (event) => {
        const updated = new Set<string>();
        for (const listener of listeners) {
          listener.onEvent(event, !updated.has(listener.cacheKey));
          updated.add(listener.cacheKey);
        }
      },
      onSubscribed: () => {
        const refreshed = new Set<string>();
        for (const listener of listeners) {
          if (!listener.onSubscribed || refreshed.has(listener.cacheKey)) continue;
          listener.onSubscribed();
          refreshed.add(listener.cacheKey);
        }
      },
    };
    channels.set(conversationId, subscription);
    channel.bind("event", subscription.onEvent);
    // Private authorization finishes after connection; confirmation closes the
    // history/subscribe gap initially and after every reconnect.
    channel.bind("pusher:subscription_succeeded", subscription.onSubscribed);
  }
  const { listeners } = subscription;
  const isCacheFollowed = [...listeners].some(
    (listener) => listener.cacheKey === cacheKey && listener.onSubscribed,
  );
  const listener = { cacheKey, onEvent, onSubscribed };
  listeners.add(listener);
  // Another surface may already hold this channel open when its history view joins.
  if (channel.subscribed && !isCacheFollowed) onSubscribed?.();
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    channel.unbind("event", subscription.onEvent);
    channel.unbind("pusher:subscription_succeeded", subscription.onSubscribed);
    // A pending channel stays registered for reconnects until its confirmation arrives.
    // Send the unsubscribe even if its subscribe frame is still awaiting confirmation.
    if (channel.subscriptionPending) {
      channel.unsubscribe();
      channel.disconnect();
    }
    pusher.unsubscribe(channelName);
    channels.delete(conversationId);
  };
};
