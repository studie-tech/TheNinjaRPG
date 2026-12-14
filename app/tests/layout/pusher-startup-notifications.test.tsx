import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as clerk from "@clerk/nextjs";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import { getDefaultStore } from "jotai";
import * as navigation from "next/navigation";
import * as Pusher from "pusher-js";
import * as client from "@/app/_trpc/client";
import * as mastery from "@/hooks/useMasteryQueueRefresh";
import * as refresh from "@/hooks/useRefreshAt";
import { chatMentionsAtom } from "@/libs/chatPanel";
import * as toast from "@/libs/toast";
import * as routing from "@/utils/routing";
import * as userContext from "@/utils/UserContext";
import { UserContextProvider, useUserData } from "@/utils/UserContext";
import { actualUserContext } from "../setup/preload";
import { TrpcTestProviders, testApi } from "../setup/trpc";

const clients: QueryClient[] = [];
let userId = "player";
beforeEach(() => {
  // Bun retains other suites' module mocks; exercise the provider's real cache observers.
  vi.spyOn(userContext, "useUserData").mockImplementation(
    actualUserContext.useUserData,
  );
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(
    actualUserContext.useUserDataSelector,
  );
  userId = "player";
  vi.spyOn(clerk, "useUser").mockImplementation(
    () => ({ isSignedIn: true, isLoaded: true, user: { id: userId } }) as never,
  );
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
    bfcacheId: "startup-notifications",
  });
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/profile");
  vi.spyOn(routing, "pushToCombat").mockImplementation(() => {});
  vi.spyOn(mastery, "useMasteryQueueRefresh").mockImplementation(() => {});
  vi.spyOn(refresh, "useRefreshAt").mockImplementation(() => {});
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: testApi.profile,
    item: testApi.item,
    comments: testApi.comments,
    tournament: testApi.tournament,
    useUtils: testApi.useUtils,
  });
  getDefaultStore().set(chatMentionsAtom, {});
});
afterEach(() => {
  cleanup();
  for (const qc of clients.splice(0)) qc.clear();
  getDefaultStore().set(chatMentionsAtom, {});
  vi.restoreAllMocks();
});

const muteSettings = [
  { chatMuted: true, mutedConversationIds: [], unmutedTavernIds: [] },
  { chatMuted: false, mutedConversationIds: ["global"], unmutedTavernIds: [] },
];

it.each([false, true])(
  "recovers battle admission missed before subscription with initial loading %s",
  async (isInitiallyLoading) => {
    const test = await mount({
      refreshUser: { status: "BATTLE", battleId: "missed-battle" },
    });
    if (!isInitiallyLoading) {
      await act(async () => test.finish());
      await test.view.findByText("Profile loaded");
    }
    let pending!: Promise<void>;
    act(() => {
      pending = test.subscribed();
    });
    if (isInitiallyLoading) await act(async () => test.finish());
    await act(async () => pending);
    expect(test.reads()).toBe(2);
    expect(test.qc.getQueryData(test.key)).toMatchObject({
      userData: { status: "BATTLE", battleId: "missed-battle" },
    });
    expect(routing.pushToCombat).toHaveBeenCalledWith(
      navigation.useRouter(),
      "missed-battle",
    );
  },
);

it("preserves deliberate navigation away from an already-known battle", async () => {
  const battle = { status: "BATTLE", battleId: "known-battle" };
  const test = await mount({ initialUser: battle, refreshUser: battle });
  await act(async () => test.finish());
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(2);
  expect(routing.pushToCombat).not.toHaveBeenCalled();
});

it("uses a profile request started after subscription without another refresh", async () => {
  const test = await mount();
  await act(async () => test.qc.cancelQueries({ queryKey: test.key }));
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(2);
});

it("recovers admission after a pre-subscription profile snapshot misses a battle event", async () => {
  const options = {
    refreshUser: { status: "AWAKE", battleId: undefined as string | undefined },
  };
  const test = await mount(options);
  await act(async () => test.finish());
  await test.view.findByText("Profile loaded");
  // The transport is connected, but the account subscription is not installed yet.
  await act(async () => test.qc.refetchQueries({ queryKey: test.key }));
  expect(test.reads()).toBe(2);
  // Admission commits while the socket server cannot deliver its event to this account.
  options.refreshUser = { status: "BATTLE", battleId: "missed-during-subscribe" };
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(3);
  expect(test.qc.getQueryData(test.key)).toMatchObject({
    userData: { status: "BATTLE", battleId: "missed-during-subscribe" },
  });
  expect(routing.pushToCombat).toHaveBeenCalledWith(
    navigation.useRouter(),
    "missed-during-subscribe",
  );
});

it("skips recovery for a profile read after account subscription, and recovers after a reconnect", async () => {
  const test = await mount();
  await act(async () => test.finish());
  await test.view.findByText("Profile loaded");
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(2);
  await act(async () => test.qc.refetchQueries({ queryKey: test.key }));
  expect(test.reads()).toBe(3);
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(3);
  test.reconnect("startup-notifications-reconnected");
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(4);
});

it("reconciles once the private inbox channel listens or is refused", async () => {
  const test = await mount({
    refreshUser: { status: "BATTLE", battleId: "missed-battle" },
  });
  await act(async () => test.finish());
  await test.view.findByText("Profile loaded");
  test.holdInbox();
  await act(async () => test.subscribed());
  // Events on the inbox channel could still be missed, so the snapshot waits.
  expect(test.reads()).toBe(1);
  await act(async () => test.refuseInbox());
  expect(test.reads()).toBe(2);
  expect(routing.pushToCombat).toHaveBeenCalledWith(
    navigation.useRouter(),
    "missed-battle",
  );
});

it.each([false, true])(
  "recovers inbox activity after a refused subscription with reconnect %s",
  async (reconnect) => {
    const test = await mount({
      initialCount: 0,
      refreshCounts: reconnect ? [0, 0, 1] : [0, 1],
    });
    await act(async () => test.finish());
    await test.view.findByText("Profile loaded");
    test.holdInbox();
    await act(async () => test.publicSubscribed());
    expect(test.reads()).toBe(1);
    await act(async () => test.refuseInbox());
    expect(test.reads()).toBe(2);
    // A terminal inbox denial still permits account recovery without repeated reads.
    await act(async () => test.publicSubscribed());
    expect(test.reads()).toBe(2);
    if (reconnect) {
      test.reconnect("after-refusal");
      await act(async () => test.publicSubscribed());
      expect(test.reads()).toBe(3);
    }
    // A message commits after the profile snapshot but before inbox confirmation.
    test.releaseInbox();
    await act(async () => test.subscribed());
    expect(test.inboxCount()).toBe(1);
    const expectedReads = reconnect ? 4 : 3;
    expect(test.reads()).toBe(expectedReads);
    await act(async () => test.subscribed());
    expect(test.reads()).toBe(expectedReads);
  },
);

it("recovers inbox activity while a refused subscription's profile read is pending", async () => {
  const test = await mount({
    initialCount: 0,
    deferredRefresh: true,
    refreshCounts: [0, 1],
  });
  await act(async () => test.finish());
  await test.view.findByText("Profile loaded");
  test.holdInbox();
  await act(async () => test.publicSubscribed());
  let refused!: Promise<void>;
  act(() => {
    refused = test.refuseInbox();
  });
  await waitFor(() => expect(test.reads()).toBe(2));
  test.releaseInbox();
  let subscribed!: Promise<void>;
  act(() => {
    subscribed = test.subscribed();
  });
  // The pending fallback read began before the inbox could deliver the message.
  await act(async () => test.finishRefresh());
  await waitFor(() => expect(test.reads()).toBe(3));
  await act(async () => {
    test.finishRefresh();
    await Promise.all([refused, subscribed]);
  });
  expect(test.inboxCount()).toBe(1);
  await act(async () => test.subscribed());
  expect(test.reads()).toBe(3);
});

it("keeps one connection while the profile adds and changes membership channels", async () => {
  const test = await mount();
  const channels = () => test.socket.subscribe.mock.calls.map(([name]) => name);
  expect(test.construct).toHaveBeenCalledTimes(1);
  expect(channels()).toEqual(["player", "private-inbox-player"]);
  await act(async () => test.finish());
  await test.view.findByText("Profile loaded");
  expect(channels()).toEqual([
    "player",
    "private-inbox-player",
    "clan",
    "village-village",
  ]);
  await act(async () =>
    test.qc.setQueryData(test.key, (old: { userData: object } | undefined) =>
      old ? { ...old, userData: { ...old.userData, clanId: "other-clan" } } : old,
    ),
  );
  await waitFor(() => expect(test.socket.unsubscribe).toHaveBeenCalledWith("clan"));
  expect(test.socket.unsubscribe).not.toHaveBeenCalledWith("village-village");
  expect(channels()).toEqual([
    "player",
    "private-inbox-player",
    "clan",
    "village-village",
    "other-clan",
  ]);
  expect(test.construct).toHaveBeenCalledTimes(1);
  expect(test.socket.disconnect).not.toHaveBeenCalled();
});

it.each(["unmount", "account switch"])(
  "ignores a delayed subscription success after %s",
  async (change) => {
    const test = await mount();
    await act(async () => test.finish());
    if (change === "unmount") test.view.unmount();
    else {
      userId = "other-player";
      test.rerender();
    }
    await act(async () => test.subscribed());
    expect(test.reads()).toBe(1);
  },
);

it.each(muteSettings)(
  "waits for the profile, then delivers a ping whatever is muted (%j)",
  async (mute) => {
    const test = await mount({ mute });
    await waitFor(() => expect(test.reads()).toBe(1));
    let pending!: Promise<void>;
    act(() => {
      pending = test.receive({
        type: "pinged",
        conversationId: "global",
        isPublic: true,
      });
    });
    expect(test.showToast).not.toHaveBeenCalled();
    expect(getDefaultStore().get(chatMentionsAtom)).toEqual({});
    await act(async () => {
      test.finish();
      await pending;
    });
    await test.view.findByText("Profile loaded");
    expect(test.showToast).toHaveBeenCalledTimes(1);
    expect(getDefaultStore().get(chatMentionsAtom)).toEqual({ global: 1 });
  },
);

it("retains unmuted startup pings through same-account membership-channel rebinding", async () => {
  const test = await mount();
  let pending!: Promise<void>;
  act(() => {
    pending = test.receive({
      type: "pinged",
      conversationId: "global",
      isPublic: true,
    });
  });
  expect(test.showToast).not.toHaveBeenCalled();
  await act(async () => {
    test.finish();
    await pending;
  });
  await test.view.findByText("Profile loaded");
  expect(test.showToast).toHaveBeenCalledTimes(1);
  expect(getDefaultStore().get(chatMentionsAtom)).toEqual({ global: 1 });
});

it.each([0, 1])(
  "reconciles startup inbox activity when the initial snapshot contains %i event messages",
  async (initialCount) => {
    const test = await mount({ initialCount, deferredRefresh: true });
    let pending!: Promise<void>;
    act(() => {
      pending = test.receive({ type: "newInbox", conversationId: "private" });
    });
    expect(test.qc.getQueryState(test.key)?.fetchStatus).toBe("fetching");
    expect(test.showToast).not.toHaveBeenCalled();
    await act(async () => {
      test.finish();
    });
    await test.view.findByText("Profile loaded");
    await waitFor(() => expect(test.reads()).toBe(2));
    // Let the provider rebind its membership channels while reconciliation remains pending.
    await act(async () => {
      test.finishRefresh();
      await pending;
    });
    expect(test.inboxCount()).toBe(1);
    expect(test.showToast).toHaveBeenCalledTimes(1);
    expect(test.qc.getQueryState(test.key)?.status).toBe("success");
  },
);

it("retains the authoritative count when the profile includes a message before its socket delivery", async () => {
  const test = await mount({ initialCount: 1 });
  await act(async () => {
    test.finish();
  });
  await test.view.findByText("Profile loaded");
  await act(async () => test.receive({ type: "newInbox", conversationId: "private" }));
  expect(test.inboxCount()).toBe(1);
  expect(test.reads()).toBe(2);
  expect(test.showToast).toHaveBeenCalledTimes(1);
});

it.each([0, 1])(
  "reconciles overlapping startup inbox events with initial count %i",
  async (initialCount) => {
    const test = await mount({
      initialCount,
      deferredRefresh: true,
      refreshCounts: [1, 2],
    });
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = test.receive({ type: "newInbox", conversationId: "private" });
    });
    await act(async () => {
      test.finish();
    });
    await waitFor(() => expect(test.reads()).toBe(2));
    act(() => {
      second = test.receive({ type: "newInbox", conversationId: "private" });
    });
    await act(async () => {
      test.finishRefresh();
    });
    // The in-flight snapshot predates the second event, so it needs another authoritative read.
    await waitFor(() => expect(test.reads()).toBe(3));
    await act(async () => {
      test.finishRefresh();
      await Promise.all([first, second]);
    });
    expect(test.inboxCount()).toBe(2);
    expect(test.showToast).toHaveBeenCalledTimes(2);
  },
);

it("reconciles after an unrelated profile refresh that started before socket delivery", async () => {
  const test = await mount({
    initialCount: 0,
    deferredRefresh: true,
    refreshCounts: [0, 1],
  });
  await act(async () => {
    test.finish();
  });
  await test.view.findByText("Profile loaded");
  let refresh!: Promise<void>;
  act(() => {
    refresh = test.qc.refetchQueries({ queryKey: test.key });
  });
  await waitFor(() => expect(test.reads()).toBe(2));
  let pending!: Promise<void>;
  act(() => {
    pending = test.receive({ type: "newInbox", conversationId: "private" });
  });
  await waitFor(() => expect(test.reads()).toBe(3));
  await act(async () => {
    test.finishRefresh();
    await Promise.all([refresh, pending]);
  });
  expect(test.inboxCount()).toBe(1);
  expect(test.showToast).toHaveBeenCalledTimes(1);
});

it.each(muteSettings)(
  "lets muted startup inbox activity finish loading normally (%j)",
  async (mute) => {
    const test = await mount({ mute });
    let pending!: Promise<void>;
    act(() => {
      pending = test.receive({ type: "newInbox", conversationId: "global" });
    });
    expect(test.qc.getQueryState(test.key)?.fetchStatus).toBe("fetching");
    await act(async () => {
      test.finish();
      await pending;
    });
    await test.view.findByText("Profile loaded");
    expect(test.inboxCount()).toBe(0);
    expect(test.showToast).not.toHaveBeenCalled();
    expect(test.qc.getQueryState(test.key)?.status).toBe("success");
  },
);

it.each(["unmount", "account switch"])(
  "discards pending notifications after %s",
  async (change) => {
    const test = await mount();
    let pending!: Promise<void>;
    act(() => {
      pending = test.receive({
        type: "pinged",
        conversationId: "global",
        isPublic: true,
      });
    });
    if (change === "unmount") test.view.unmount();
    else {
      userId = "other-player";
      test.rerender();
    }
    await act(async () => {
      test.finish();
      await pending;
    });
    expect(test.showToast).not.toHaveBeenCalled();
    expect(getDefaultStore().get(chatMentionsAtom)).toEqual({});
  },
);

it.each(["unmount", "account switch"])(
  "discards an inbox toast if %s happens during count reconciliation",
  async (change) => {
    const test = await mount({ deferredRefresh: true });
    let pending!: Promise<void>;
    act(() => {
      pending = test.receive({ type: "newInbox", conversationId: "private" });
    });
    await act(async () => {
      test.finish();
    });
    await waitFor(() => expect(test.reads()).toBe(2));
    if (change === "unmount") test.view.unmount();
    else {
      userId = "other-player";
      test.rerender();
    }
    await act(async () => {
      test.finishRefresh();
      await pending;
    });
    expect(test.showToast).not.toHaveBeenCalled();
  },
);

it("settles failed initial profiles without rejecting the pending event handler", async () => {
  const test = await mount();
  let pending!: Promise<void>;
  act(() => {
    pending = test.receive({ type: "newInbox", conversationId: "private" });
  });
  await act(async () => {
    test.fail();
    await pending;
  });
  await test.view.findByText("error");
  expect(test.showToast).not.toHaveBeenCalled();
  expect(test.qc.getQueryState(test.key)?.fetchStatus).toBe("idle");
});

async function mount(
  options: {
    mute?: {
      chatMuted: boolean;
      mutedConversationIds: string[];
      unmutedTavernIds: string[];
    };
    initialCount?: number;
    deferredRefresh?: boolean;
    refreshCounts?: number[];
    initialUser?: { status: string; battleId?: string };
    refreshUser?: { status: string; battleId?: string };
  } = {},
) {
  let receive!: (data: object) => Promise<void>;
  let subscribed!: () => Promise<void>;
  const connection = { socket_id: "startup-notifications", state: "connected" };
  let inboxRefused!: () => Promise<void>;
  let publicSubscribed!: () => Promise<void>;
  const accountChannel = { subscribed: false };
  // The private inbox channel subscribes with the public one unless a test holds it back.
  const inbox = { isHeld: false };
  const accountChannels = new Set(["player", "private-inbox-player"]);
  const socket = {
    subscribe: vi.fn((channel: string) => ({
      get subscribed() {
        if (channel === "private-inbox-player" && inbox.isHeld) return false;
        return accountChannels.has(channel) && accountChannel.subscribed;
      },
      bind: (event: string, handler: typeof receive) => {
        if (!accountChannels.has(channel)) return;
        if (event === "event") receive = handler;
        else if (event === "pusher:subscription_succeeded") {
          subscribed = handler as typeof subscribed;
          if (channel === "player") publicSubscribed = handler as typeof subscribed;
        } else if (event === "pusher:subscription_error")
          inboxRefused = handler as typeof inboxRefused;
      },
      unbind: () => undefined,
    })),
    unsubscribe: vi.fn(),
    disconnect: vi.fn(),
    connection,
  };
  const construct = vi
    .spyOn(Pusher, "default")
    .mockImplementation((() => socket) as never);
  const showToast = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  showToast.mockClear();
  const qc = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  clients.push(qc);
  let reads = 0;
  let finish!: () => void;
  let finishRefresh!: () => void;
  let fail!: () => void;
  const profile = (count = 0, isRefresh = false) => ({
    userData: {
      userId: "player",
      username: "Profile loaded",
      status: "AWAKE",
      clanId: "clan",
      villageId: "village",
      chatMuted: false,
      mutedConversationIds: [],
      unmutedTavernIds: [],
      ...options.mute,
      ...(isRefresh ? options.refreshUser : options.initialUser),
    },
    notifications: count
      ? [{ href: "/inbox", name: `${count} messages`, notificationCount: count }]
      : [],
    serverTime: Date.now(),
  });
  const trpcClient = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((observer) => {
            if (op.path !== "profile.getUser") throw new Error(op.path);
            reads++;
            const isRefresh = reads > 1;
            const count =
              reads === 1
                ? options.initialCount
                : (options.refreshCounts?.[reads - 2] ?? 1);
            const send = () => {
              observer.next({ result: { data: profile(count, isRefresh) } });
              observer.complete();
            };
            if (reads === 1) {
              finish = send;
              fail = () =>
                observer.error(TRPCClientError.from(new Error("Profile unavailable")));
            } else if (options.deferredRefresh) finishRefresh = send;
            else send();
          }),
    ],
  });
  const Probe = () => {
    const { data, status } = useUserData();
    return <p>{data?.username ?? status}</p>;
  };
  const Page = () => (
    <TrpcTestProviders client={trpcClient} queryClient={qc}>
      <UserContextProvider initialIsSignedIn>
        <Probe />
      </UserContextProvider>
    </TrpcTestProviders>
  );
  const page = <Page />;
  const view = render(page);
  // The hook loads pusher-js on demand; bind its channels before events arrive.
  await act(async () => {
    await import("pusher-js");
  });
  const key = getQueryKey(testApi.profile.getUser, undefined, "query");
  return {
    qc,
    view,
    key,
    socket,
    construct,
    /** Replace the transport as pusher-js does after a dropped connection. */
    reconnect: (socketId: string) => {
      connection.socket_id = socketId;
      accountChannel.subscribed = false;
    },
    rerender: () => view.rerender(<Page />),
    showToast,
    reads: () => reads,
    receive: (data: object) => receive(data),
    subscribed: () => {
      accountChannel.subscribed = true;
      return subscribed();
    },
    publicSubscribed: () => {
      accountChannel.subscribed = true;
      return publicSubscribed();
    },
    releaseInbox: () => {
      inbox.isHeld = false;
    },
    holdInbox: () => {
      inbox.isHeld = true;
    },
    refuseInbox: () => inboxRefused(),
    finish: () => finish(),
    finishRefresh: () => finishRefresh(),
    fail: () => fail(),
    inboxCount: () =>
      qc.getQueryData<ReturnType<typeof profile>>(key)?.notifications[0]
        ?.notificationCount ?? 0,
  };
}
