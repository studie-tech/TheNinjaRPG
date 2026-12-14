import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type Pusher from "pusher-js";
import * as client from "@/app/_trpc/client";
import { MESSAGING_MIN_LEVEL, messagingLevelMessage } from "@/drizzle/constants";
import { TeamChatPanel } from "@/layout/TeamChatPanel";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;
let user: { userId: string; level: number; isBanned: boolean; isSilenced: boolean };

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  user = {
    userId: "me",
    level: MESSAGING_MIN_LEVEL - 1,
    isBanned: false,
    isSilenced: false,
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    comments: testApi.comments,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(() => ({ data: user }) as never);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

const mount = (
  rows: { id: string; content: string; username: string; createdAt: Date }[] = [],
  firstRead?: Promise<void>,
) => {
  let reads = 0;
  const trpcClient = fakeTrpcClient(async (path) => {
    if (path === "comments.getConversationComments") {
      const history = {
        data: [...rows],
        nextCursor: null,
        restrictionMessage: null,
        convo: { sendRestriction: null },
      };
      if (reads++ === 0) await firstRead;
      return history;
    }
    throw new Error(`Unexpected procedure ${path}`);
  });
  return render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <TeamChatPanel conversationId="chat" />
    </TrpcTestProviders>,
  );
};

it("explains the messaging level gate beside a disabled composer", async () => {
  const view = mount();
  expect((await view.findByRole("alert")).textContent).toBe(messagingLevelMessage);
  expect(
    (view.getByRole("textbox", { name: "Team message" }) as HTMLTextAreaElement)
      .disabled,
  ).toBe(true);
  expect(
    (view.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it("explains a silence beside a disabled composer", async () => {
  user = { ...user, level: 50, isSilenced: true };
  const view = mount();
  expect((await view.findByRole("alert")).textContent).toBe("You are silenced");
  expect(
    (view.getByRole("textbox", { name: "Team message" }) as HTMLTextAreaElement)
      .disabled,
  ).toBe(true);
});

it("leaves the composer open to eligible players", async () => {
  user = { ...user, level: 50 };
  const view = mount();
  await view.findByText("No messages yet. Say hello to your team.");
  expect(view.queryByRole("alert")).toBeNull();
  expect(
    (view.getByRole("textbox", { name: "Team message" }) as HTMLTextAreaElement)
      .disabled,
  ).toBe(false);
});

it("loads messages missed during team chat authorization and reconnect", async () => {
  user = { ...user, level: 50 };
  const handlers = new Map<string, () => void>();
  const channel = {
    bind: (event: string, handler: () => void) => handlers.set(event, handler),
    unbind: (event: string) => handlers.delete(event),
  };
  const pusher = { subscribe: () => channel, unsubscribe: vi.fn() } as never as Pusher;
  mockUserContextValue(() => ({ data: user, pusher }) as never);
  const rows: { id: string; content: string; username: string; createdAt: Date }[] = [];
  const view = mount(rows);
  await view.findByText("No messages yet. Say hello to your team.");
  await waitFor(() => expect(handlers.has("pusher:subscription_succeeded")).toBe(true));
  rows.unshift({
    id: "auth-gap",
    content: "During authorization",
    username: "Peer",
    createdAt: new Date(),
  });
  await act(async () => handlers.get("pusher:subscription_succeeded")!());
  await view.findByText("During authorization");
  rows.unshift({
    id: "offline-gap",
    content: "While offline",
    username: "Peer",
    createdAt: new Date(),
  });
  await act(async () => handlers.get("pusher:subscription_succeeded")!());
  await view.findByText("While offline");
  view.unmount();
  expect(handlers.size).toBe(0);
});

it("catches up an already subscribed team channel after initial history finishes", async () => {
  user = { ...user, level: 50 };
  const channel = { subscribed: true, bind: vi.fn(), unbind: vi.fn() };
  const pusher = { subscribe: vi.fn(() => channel), unsubscribe: vi.fn() };
  mockUserContextValue(() => ({ data: user, pusher }) as never);
  let finishHistory!: () => void;
  const firstRead = new Promise<void>((resolve) => {
    finishHistory = resolve;
  });
  const rows: { id: string; content: string; username: string; createdAt: Date }[] = [];
  const view = mount(rows, firstRead);
  await act(async () => {});
  expect(pusher.subscribe).not.toHaveBeenCalled();
  rows.unshift({
    id: "history-gap",
    content: "During initial history",
    username: "Peer",
    createdAt: new Date(),
  });
  await act(async () => finishHistory());
  await view.findByText("During initial history");
  expect(pusher.subscribe).toHaveBeenCalledTimes(1);
});
