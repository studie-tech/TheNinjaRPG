import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import type { UserCache } from "@/deltas/profile";
import * as navigation from "@/hooks/navigation";
import { useQuickMatch } from "@/hooks/useQuickPvp";
import { pushToCombat } from "@/utils/routing";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { deferred } from "../setup/deferred";
import { testRouter } from "../setup/router";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const dispose: (() => void)[] = [];
afterEach(() => {
  cleanup();
  dispose.splice(0).forEach((close) => close());
  vi.restoreAllMocks();
});

/** Hold the match response while real mutation revisions and profile reconciliation run. */
const mountMatch = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = getQueryKey(testApi.profile.getUser, undefined, "query");
  const queued = {
    userData: { userId: "player", status: "QUEUED", pvpFights: 7 },
  } as UserCache;
  client.setQueryData(key, queued);
  const reads = vi.fn(async () => queued);
  const observer = new QueryObserver(client, {
    queryKey: key,
    queryFn: reads,
    staleTime: Infinity,
  });
  const unsubscribe = observer.subscribe(() => {});
  dispose.push(() => {
    unsubscribe();
    client.clear();
  });
  const response = deferred<unknown>();
  const request = vi.fn(() => response.promise);
  const trpc = fakeTrpcClient(request);
  Object.assign(vi.spyOn(appClient, "api" as never), {
    quickPvp: testApi.quickPvp,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({
    data: queued.userData,
    pusher: { connection: { socket_id: "polling-tab" } },
    prepareUserUpdate: () => prepareUserUpdate(client, key),
    updateUser: (update, options) => updateUserCache(client, key, update, options),
  } as Parameters<typeof mockUserContextValue>[0]);
  const router = testRouter("quick-pvp");
  const { push } = router;
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(router);
  let poll!: () => void;
  const interval = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((
    callback: () => void,
    delay: number,
  ) => {
    if (delay === 5000) poll = callback;
    return interval(callback, delay);
  }) as typeof setInterval);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const view = renderHook(useQuickMatch, { wrapper });
  return {
    client,
    key,
    reads,
    response,
    request,
    push,
    router,
    poll: () => poll(),
    view,
  };
};

it("applies confirmed admission without reading the profile or navigating twice", async () => {
  const test = mountMatch();
  const battleId = "quick-local-admission";
  await act(async () => test.poll());
  expect(test.request).toHaveBeenCalledWith("quickPvp.match", {
    originSocketId: "polling-tab",
  });
  await act(async () => {
    test.response.resolve({
      success: true,
      inQueue: false,
      battleId,
      userPatch: { status: "BATTLE", battleId },
      userDelta: { pvpFights: 1 },
    });
  });
  await waitFor(() => expect(test.push).toHaveBeenCalledTimes(1));
  expect(test.client.getQueryData(test.key)).toMatchObject({
    userData: { status: "BATTLE", battleId, pvpFights: 8 },
  });
  expect(test.reads).not.toHaveBeenCalled();
  // The socket shares this navigation guard with the mutation response.
  pushToCombat(test.router, battleId);
  expect(test.push).toHaveBeenCalledTimes(1);
});

it.each(["withheld", "revision changed", "already started", "transport error"])(
  "recovers the profile when admission is %s",
  async (scenario) => {
    const test = mountMatch();
    await act(async () => test.poll());
    expect(test.request).toHaveBeenCalledTimes(1);
    if (scenario === "revision changed")
      test.client.setQueryData(test.key, {
        userData: { userId: "player", status: "QUEUED", pvpFights: 9 },
      });
    await act(async () => {
      if (scenario === "transport error") test.response.reject(new Error("Offline"));
      else
        test.response.resolve({
          inQueue: false,
          battleId: `quick-recovery-${scenario}`,
          ...(scenario === "already started"
            ? {}
            : {
                success: true,
                userPatch:
                  scenario === "withheld"
                    ? undefined
                    : { status: "BATTLE", battleId: "quick-recovery" },
                userDelta: scenario === "withheld" ? undefined : { pvpFights: 1 },
              }),
        });
    });
    await waitFor(() => expect(test.reads).toHaveBeenCalledTimes(1));
    if (scenario === "transport error") {
      expect(test.push).not.toHaveBeenCalled();
      await waitFor(() => expect(test.view.result.current).toContain("Retrying"));
    } else await waitFor(() => expect(test.push).toHaveBeenCalledTimes(1));
  },
);

it("keeps the settled profile untouched while waiting for an opponent", async () => {
  const test = mountMatch();
  await act(async () => {
    test.poll();
    test.poll();
  });
  expect(test.request).toHaveBeenCalledTimes(1);
  await act(async () => test.response.resolve({ inQueue: true }));
  expect(test.reads).not.toHaveBeenCalled();
  expect(test.push).not.toHaveBeenCalled();
  expect(test.client.getQueryData(test.key)).toMatchObject({
    userData: { status: "QUEUED", pvpFights: 7 },
  });
});
