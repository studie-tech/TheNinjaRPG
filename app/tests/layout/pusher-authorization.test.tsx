import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import * as navigation from "next/navigation";
import type { ChannelAuthorizationHandler } from "pusher-js";
import * as Pusher from "pusher-js";
import type { PropsWithChildren } from "react";
import * as client from "@/app/_trpc/client";
import { usePusherHandler } from "@/layout/PusherHandler";
import { conversationChannel, subscribeConversation } from "@/libs/conversationEvents";
import { SESSION_CHANGED_MESSAGE, SESSION_EXPIRED_MESSAGE } from "@/libs/trpcSession";
import * as audio from "@/utils/audio";
import * as routing from "@/utils/routing";
import { deferred } from "../setup/deferred";
import { testRouter } from "../setup/router";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

const clients: QueryClient[] = [];
const PusherClient = Pusher.default;
const sockets: Pusher.default[] = [];
beforeEach(() => {
  vi.spyOn(navigation, "useRouter").mockReturnValue(testRouter("authorization"));
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/inbox");
  vi.spyOn(audio, "preloadAudioBuffers").mockResolvedValue(undefined);
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: testApi.profile,
    item: testApi.item,
    comments: testApi.comments,
    tournament: testApi.tournament,
    useUtils: testApi.useUtils,
  });
});
afterEach(() => {
  cleanup();
  for (const qc of clients.splice(0)) qc.clear();
  for (const socket of sockets.splice(0))
    PusherClient.instances.splice(PusherClient.instances.indexOf(socket), 1);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each(["private-inbox-player", "private-conversation-open"])(
  "recovers %s on the same socket after a transient authorization failure",
  async (channelName) => {
    const test = await mount();
    test.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const callback = await test.authorize(channelName);
    expect(callback).not.toHaveBeenCalled();
    await advance(999);
    expect(test.respond).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(test.respond).toHaveBeenCalledTimes(2);
    expect(callback).toHaveBeenCalledWith(null, { auth: "signed" });
    expect(test.socket.connection.socket_id).toBe("socket-player");
  },
);

it.each(["INTERNAL_SERVER_ERROR", "TIMEOUT", "TOO_MANY_REQUESTS"])(
  "retries a transient %s response with bounded exponential backoff",
  async (code) => {
    const test = await mount();
    test.respond.mockRejectedValue(serverError(code));
    const callback = await test.authorize();
    for (const delay of [1000, 2000, 4000]) await advance(delay);
    expect(test.respond).toHaveBeenCalledTimes(4);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0]?.[0]).toBeInstanceOf(TRPCClientError);
    await advance(30_000);
    expect(test.respond).toHaveBeenCalledTimes(4);
  },
);

it("returns a conversation permission refusal without retrying", async () => {
  const test = await mount();
  test.respond.mockResolvedValue({ success: false, message: "Conversation not found" });
  const callback = await test.authorize("private-conversation-refused");
  expect(callback.mock.calls[0]?.[0]?.message).toBe("Conversation not found");
  await advance(30_000);
  expect(test.respond).toHaveBeenCalledTimes(1);
});

it.each(["UNAUTHORIZED", "FORBIDDEN", "BAD_REQUEST"])(
  "does not retry a deterministic %s error even with a network-like message",
  async (code) => {
    const test = await mount();
    test.respond.mockRejectedValue(serverError(code, "Failed to fetch"));
    const callback = await test.authorize();
    expect(callback).toHaveBeenCalledTimes(1);
    await advance(30_000);
    expect(test.respond).toHaveBeenCalledTimes(1);
  },
);

it.each([SESSION_CHANGED_MESSAGE, SESSION_EXPIRED_MESSAGE])(
  "does not retry the session rejection %s",
  async (message) => {
    const test = await mount();
    test.respond.mockRejectedValue(new Error(message));
    const callback = await test.authorize();
    expect(callback).toHaveBeenCalledTimes(1);
    await advance(30_000);
    expect(test.respond).toHaveBeenCalledTimes(1);
  },
);

it.each(["unmount", "account switch", "disconnect", "new socket"])(
  "cancels a pending retry after %s",
  async (change) => {
    const test = await mount();
    test.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const callback = await test.authorize();
    act(() => test.change(change));
    await advance(30_000);
    expect(test.respond).toHaveBeenCalledTimes(1);
    expect(callback).not.toHaveBeenCalled();
  },
);

it.each(["response", "retry"])(
  "keeps a closed conversation out of reconnect subscriptions while its %s is pending",
  async (pending) => {
    const test = await mount();
    const finish = deferred<object>();
    test.respond.mockImplementationOnce(() =>
      pending === "retry"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : finish.promise,
    );
    let close!: () => void;
    await act(async () => {
      close = subscribeConversation(test.socket, "closed", "history", vi.fn());
    });
    close();
    test.disconnect();
    await act(async () => finish.resolve({ success: true, auth: "closed" }));
    await advance(30_000);
    expect(test.socket.channel(conversationChannel("closed"))).toBeUndefined();
    await act(async () => test.reconnect());
    expect(
      test.respond.mock.calls.filter(
        ([, input]) =>
          (input as { channelName: string }).channelName ===
          conversationChannel("closed"),
      ),
    ).toHaveLength(1);
    expect(test.respond).toHaveBeenLastCalledWith(
      "comments.authorizeConversationChannel",
      { socketId: "reconnected-player", channelName: "private-inbox-player" },
    );
  },
);

it.each(["response", "retry"])(
  "authorizes a rapidly reopened conversation independently of its closed %s",
  async (pending) => {
    const test = await mount();
    const finish = deferred<object>();
    test.respond.mockImplementationOnce(() =>
      pending === "retry"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : finish.promise,
    );
    let close!: () => void;
    await act(async () => {
      close = subscribeConversation(test.socket, "reopened", "history", vi.fn());
    });
    const oldChannel = test.socket.channel(conversationChannel("reopened"));
    close();
    const onEvent = vi.fn();
    await act(async () => {
      close = subscribeConversation(test.socket, "reopened", "history", onEvent);
    });
    const channel = test.socket.channel(conversationChannel("reopened"))!;
    expect(channel).not.toBe(oldChannel);
    await act(async () => finish.resolve({ success: true, auth: "stale" }));
    await advance(30_000);
    expect(test.respond).toHaveBeenCalledTimes(2);
    expect(
      test.send.mock.calls.filter(
        ([event, data]) =>
          event === "pusher:subscribe" && data.channel === channel.name,
      ),
    ).toEqual([
      [
        "pusher:subscribe",
        { auth: "signed", channel_data: undefined, channel: channel.name },
      ],
    ]);
    channel.emit("event", { message: "new" });
    expect(onEvent).toHaveBeenCalledWith({ message: "new" }, true);
    close();
  },
);

it("unsubscribes an authorized conversation awaiting confirmation only after its last view closes", async () => {
  const test = await mount();
  const liveEvent = vi.fn();
  let closeLive!: () => void;
  let closePage!: () => void;
  let closePanel!: () => void;
  await act(async () => {
    closeLive = subscribeConversation(test.socket, "live", "other", liveEvent);
    closePage = subscribeConversation(test.socket, "shared", "history", vi.fn());
    closePanel = subscribeConversation(test.socket, "shared", "history", vi.fn());
  });
  const live = test.socket.channel(conversationChannel("live"))!;
  live.handleEvent({ event: "pusher_internal:subscription_succeeded", data: {} });
  const shared = test.socket.channel(conversationChannel("shared"))!;
  expect(shared.subscriptionPending).toBe(true);
  closePage();
  expect(test.socket.channel(shared.name)).toBe(shared);
  expect(test.send).not.toHaveBeenCalledWith("pusher:unsubscribe", {
    channel: shared.name,
  });
  closePanel();
  expect(test.socket.channel(shared.name)).toBeUndefined();
  expect(
    test.send.mock.calls.filter(([, data]) => data.channel === shared.name),
  ).toEqual([
    [
      "pusher:subscribe",
      { auth: "signed", channel_data: undefined, channel: shared.name },
    ],
    ["pusher:unsubscribe", { channel: shared.name }],
  ]);
  live.emit("event", { message: "new" });
  expect(liveEvent).toHaveBeenCalledWith({ message: "new" }, true);
  expect(test.socket.channel(live.name)).toBe(live);
  test.disconnect();
  await act(async () => test.reconnect());
  expect(test.socket.channel(live.name)).toBe(live);
  expect(test.respond).toHaveBeenCalledWith("comments.authorizeConversationChannel", {
    socketId: "reconnected-player",
    channelName: live.name,
  });
  live.emit("event", { message: "reconnected" });
  expect(liveEvent).toHaveBeenCalledWith({ message: "reconnected" }, true);
  closeLive();
  expect(test.send).toHaveBeenCalledWith("pusher:unsubscribe", { channel: live.name });
});

it.each(["unmount", "account switch", "disconnect", "new socket"])(
  "discards an authorization response after %s",
  async (change) => {
    const test = await mount();
    let finish!: (value: object) => void;
    test.respond.mockImplementationOnce(
      () =>
        new Promise<object>((resolve) => {
          finish = resolve;
        }),
    );
    const callback = await test.authorize();
    act(() => test.change(change));
    await act(async () => finish({ success: true, auth: "stale" }));
    expect(callback).not.toHaveBeenCalled();
    expect(test.respond).toHaveBeenCalledTimes(1);
  },
);

const serverError = (code: string, message = "Temporarily unavailable") =>
  TRPCClientError.from({ error: { code: -32603, message, data: { code } } });

const advance = (milliseconds: number) =>
  act(async () => {
    vi.advanceTimersByTime(milliseconds);
  });

async function mount() {
  let authorize!: ChannelAuthorizationHandler;
  const callbacks = new Map<
    string,
    ReturnType<typeof vi.fn<Parameters<ChannelAuthorizationHandler>[1]>>
  >();
  // Keep the SDK's channel lifecycle while preventing any socket connection or sends.
  vi.spyOn(PusherClient.prototype, "connect").mockImplementation(() => undefined);
  const socket = new PusherClient("test-key", {
    cluster: "mt1",
    disableStats: true,
    channelAuthorization: {
      customHandler: (params, callback) => {
        const tracked = vi.fn(callback);
        callbacks.set(params.channelName, tracked);
        authorize(params, tracked);
      },
    },
  });
  sockets.push(socket);
  const send = vi.spyOn(socket, "send_event").mockReturnValue(true);
  vi.spyOn(socket, "disconnect").mockImplementation(() => undefined);
  vi.spyOn(Pusher, "default").mockImplementation(((
    _key: string,
    options: {
      channelAuthorization: { customHandler: ChannelAuthorizationHandler };
    },
  ) => {
    authorize = options.channelAuthorization.customHandler;
    return socket;
  }) as never);
  const respond = vi.fn(
    async (_path: string, _input: unknown): Promise<unknown> => ({
      success: true,
      auth: "signed",
    }),
  );
  const trpcClient = fakeTrpcClient(respond);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(qc);
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpcClient} queryClient={qc}>
      {children}
    </TrpcTestProviders>
  );
  const view = renderHook(({ userId }) => usePusherHandler(userId), {
    wrapper,
    initialProps: { userId: "player" },
  });
  await act(async () => {
    await import("pusher-js");
  });
  socket.connection.state = "connected";
  socket.connection.socket_id = "socket-player";
  vi.useFakeTimers();
  return {
    respond,
    socket,
    send,
    disconnect: () => {
      socket.connection.state = "disconnected";
      socket.connection.emit("disconnected", {});
    },
    reconnect: () => {
      socket.connection.state = "connected";
      socket.connection.socket_id = "reconnected-player";
      socket.connection.emit("connected", {});
    },
    change: (change: string) => {
      if (change === "unmount") view.unmount();
      else if (change === "account switch") {
        socket.connection.state = "disconnected";
        view.rerender({ userId: "other-player" });
      } else if (change === "disconnect") socket.connection.state = "disconnected";
      else if (change === "new socket") socket.connection.socket_id = "new-socket";
    },
    authorize: async (channelName = "private-inbox-player") => {
      await act(async () => socket.subscribe(channelName));
      return callbacks.get(channelName)!;
    },
  };
}
