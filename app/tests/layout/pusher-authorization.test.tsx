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
import { SESSION_CHANGED_MESSAGE, SESSION_EXPIRED_MESSAGE } from "@/libs/trpcSession";
import * as audio from "@/utils/audio";
import * as routing from "@/utils/routing";
import { testRouter } from "../setup/router";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

const clients: QueryClient[] = [];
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

it.each(["unmount", "account switch", "disconnect", "new socket", "unsubscribe"])(
  "cancels a pending retry after %s",
  async (change) => {
    const test = await mount();
    test.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const callback = await test.authorize();
    act(() => test.change(change));
    await advance(30_000);
    expect(test.respond).toHaveBeenCalledTimes(1);
    if (change === "unsubscribe")
      expect(callback).toHaveBeenCalledWith(expect.any(Error), null);
    else expect(callback).not.toHaveBeenCalled();
  },
);

it("settles a cancelled pending subscription and authorizes when the conversation reopens", async () => {
  const test = await mount();
  test.respond.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const cancelled = await test.authorize("private-conversation-open");
  test.socket.unsubscribe("private-conversation-open");
  await advance(1000);
  expect(cancelled).toHaveBeenCalledWith(expect.any(Error), null);
  expect(test.respond).toHaveBeenCalledTimes(1);
  const reopened = await test.authorize("private-conversation-open");
  expect(reopened).toHaveBeenCalledWith(null, { auth: "signed" });
  expect(test.respond).toHaveBeenCalledTimes(2);
});

it.each(["unmount", "account switch", "disconnect", "new socket", "unsubscribe"])(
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
    if (change === "unsubscribe")
      expect(callback).toHaveBeenCalledWith(expect.any(Error), null);
    else expect(callback).not.toHaveBeenCalled();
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
  const channels = new Map<
    string,
    { subscriptionCancelled: boolean; bind: () => void }
  >();
  const socket = {
    connection: { socket_id: "socket-player", state: "connected" },
    channel: (name: string) => channels.get(name),
    subscribe: (name: string) => {
      let channel = channels.get(name);
      if (!channel) {
        channel = { subscriptionCancelled: false, bind: () => undefined };
        channels.set(name, channel);
      }
      channel.subscriptionCancelled = false;
      return channel;
    },
    unsubscribe: (name: string) => {
      const channel = channels.get(name);
      if (channel) channel.subscriptionCancelled = true;
    },
    disconnect: vi.fn(),
  };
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
  const initialAuthorize = authorize;
  vi.useFakeTimers();
  return {
    respond,
    socket,
    change: (change: string) => {
      if (change === "unmount") view.unmount();
      else if (change === "account switch") view.rerender({ userId: "other-player" });
      else if (change === "disconnect") socket.connection.state = "disconnected";
      else if (change === "new socket") socket.connection.socket_id = "new-socket";
      else socket.unsubscribe("private-inbox-player");
    },
    authorize: async (channelName = "private-inbox-player") => {
      socket.subscribe(channelName);
      const callback = vi.fn<Parameters<ChannelAuthorizationHandler>[1]>();
      await act(async () =>
        initialAuthorize({ socketId: "socket-player", channelName }, callback),
      );
      return callback;
    },
  };
}
