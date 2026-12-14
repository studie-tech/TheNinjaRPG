import { expect, it, vi } from "bun:test";
import type Pusher from "pusher-js";
import {
  type ConversationEvent,
  conversationChannel,
  conversationIdFromChannel,
  subscribeConversation,
} from "@/libs/conversationEvents";
import { getNewReactions } from "@/utils/chat";

it("shares cache updates and keeps the conversation live until its last surface closes", () => {
  let receive!: (event: ConversationEvent) => void;
  const channel = {
    bind: vi.fn((event, handler) => {
      if (event === "event") receive = handler;
    }),
    unbind: vi.fn(),
  };
  const pusher = { subscribe: vi.fn(() => channel), unsubscribe: vi.fn() };
  let reactions: Record<string, string[]> = {};
  const typing = [vi.fn(), vi.fn()];
  const handler =
    (index: number) => (event: ConversationEvent, ownsCacheUpdate: boolean) => {
      if (event.message === "reaction" && ownsCacheUpdate) {
        reactions = getNewReactions(reactions, event.emoji!, event.username!);
      }
      if (event.message === "typing") typing[index]!();
    };
  const closePage = subscribeConversation(
    pusher as never as Pusher,
    "chat",
    "same-query",
    handler(0),
  );
  const closePanel = subscribeConversation(
    pusher as never as Pusher,
    "chat",
    "same-query",
    handler(1),
  );
  expect(channel.bind).toHaveBeenCalledTimes(2);
  receive({ message: "reaction", emoji: "👍", username: "Friend" });
  expect(reactions).toEqual({ "👍": ["Friend"] });
  receive({ message: "typing" });
  expect(typing[0]).toHaveBeenCalledTimes(1);
  expect(typing[1]).toHaveBeenCalledTimes(1);

  closePage();
  expect(pusher.unsubscribe).not.toHaveBeenCalled();
  receive({ message: "reaction", emoji: "👍", username: "Friend" });
  expect(reactions).toEqual({});
  closePanel();
  expect(channel.unbind).toHaveBeenCalledWith("event", receive);
  expect(pusher.subscribe).toHaveBeenCalledWith(conversationChannel("chat"));
  expect(pusher.unsubscribe).toHaveBeenCalledWith(conversationChannel("chat"));
});

it("updates distinct query caches independently on a shared channel", () => {
  let receive!: (event: ConversationEvent) => void;
  const channel = {
    bind: (event: string, handler: typeof receive) => {
      if (event === "event") receive = handler;
    },
    unbind: vi.fn(),
  };
  const pusher = { subscribe: () => channel, unsubscribe: vi.fn() } as never as Pusher;
  const page = vi.fn();
  const team = vi.fn();
  const closePage = subscribeConversation(pusher, "chat", "page-query", page);
  const closeTeam = subscribeConversation(pusher, "chat", "team-query", team);
  const event = { message: "new" };
  receive(event);
  expect(page).toHaveBeenCalledWith(event, true);
  expect(team).toHaveBeenCalledWith(event, true);
  closePage();
  closeTeam();
});

it("names private conversation channels and reads them back", () => {
  expect(conversationChannel("chat")).toBe("private-conversation-chat");
  expect(conversationIdFromChannel(conversationChannel("chat"))).toBe("chat");
  expect(conversationIdFromChannel("private-conversation-")).toBeNull();
  expect(conversationIdFromChannel("chat")).toBeNull();
  expect(conversationIdFromChannel("private-user-chat")).toBeNull();
});

it("reconciles each history cache after authorization and reconnect until its last view closes", () => {
  const handlers = new Map<string, () => void>();
  const channel = {
    subscribed: false,
    bind: (event: string, handler: () => void) => handlers.set(event, handler),
    unbind: vi.fn((event: string) => handlers.delete(event)),
  };
  const pusher = { subscribe: () => channel, unsubscribe: vi.fn() } as never as Pusher;
  const page = vi.fn();
  const floating = vi.fn();
  const team = vi.fn();
  // Event-only observers do not own another view's history reconciliation.
  const closeActivity = subscribeConversation(pusher, "chat", "page", vi.fn());
  const closePage = subscribeConversation(pusher, "chat", "page", vi.fn(), page);
  const closeFloating = subscribeConversation(
    pusher,
    "chat",
    "page",
    vi.fn(),
    floating,
  );
  const closeTeam = subscribeConversation(pusher, "chat", "team", vi.fn(), team);
  expect(page).not.toHaveBeenCalled();
  const subscribed = handlers.get("pusher:subscription_succeeded")!;
  subscribed();
  expect(page).toHaveBeenCalledTimes(1);
  expect(floating).not.toHaveBeenCalled();
  expect(team).toHaveBeenCalledTimes(1);
  subscribed();
  expect(page).toHaveBeenCalledTimes(2);
  expect(team).toHaveBeenCalledTimes(2);
  closePage();
  subscribed();
  expect(page).toHaveBeenCalledTimes(2);
  expect(floating).toHaveBeenCalledTimes(1);
  closeFloating();
  closeTeam();
  expect(pusher.unsubscribe).not.toHaveBeenCalled();
  closeActivity();
  expect(handlers.size).toBe(0);
  expect(channel.unbind).toHaveBeenCalledWith(
    "pusher:subscription_succeeded",
    subscribed,
  );
  subscribed();
  expect(floating).toHaveBeenCalledTimes(1);
  expect(team).toHaveBeenCalledTimes(3);
});

it("catches up a history view joining an already subscribed channel once per shared cache", () => {
  const channel = { subscribed: true, bind: vi.fn(), unbind: vi.fn() };
  const pusher = { subscribe: () => channel, unsubscribe: vi.fn() } as never as Pusher;
  const closeActivity = subscribeConversation(pusher, "chat", "activity", vi.fn());
  const page = vi.fn();
  const floating = vi.fn();
  const team = vi.fn();
  const closePage = subscribeConversation(pusher, "chat", "page", vi.fn(), page);
  const closeFloating = subscribeConversation(
    pusher,
    "chat",
    "page",
    vi.fn(),
    floating,
  );
  const closeTeam = subscribeConversation(pusher, "chat", "team", vi.fn(), team);
  expect(page).toHaveBeenCalledTimes(1);
  expect(floating).not.toHaveBeenCalled();
  expect(team).toHaveBeenCalledTimes(1);
  closePage();
  closeFloating();
  closeTeam();
  closeActivity();
});
