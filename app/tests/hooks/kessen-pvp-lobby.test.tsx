import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as appClient from "@/app/_trpc/client";
import { useKessenPvpLobby } from "@/hooks/kessen/useKessenPvpLobby";
import type { KessenPvpLobby } from "@/validators/kessen";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

let client: QueryClient;
const key = getQueryKey(testApi.kessenPvp.getLobby, undefined, "query");
const queuedAt = new Date(0);
const lobby = { queue: { queuedAt, matchId: "pending" } } as KessenPvpLobby;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  Object.assign(vi.spyOn(appClient, "api" as never), {
    kessenPvp: testApi.kessenPvp,
    useUtils: testApi.useUtils,
  });
  client.setQueryData(key, lobby);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

it.each([true, false])(
  "keeps queue polling only while the server retains a claim (%s)",
  async (inQueue) => {
    const transport = fakeTrpcClient(() => ({
      success: !inQueue,
      message: inQueue
        ? "Your opponent is being prepared; please wait."
        : "You left the queue.",
      ...(inQueue ? { inQueue, queuedAt } : {}),
    }));
    const hook = renderHook(() => useKessenPvpLobby(), {
      wrapper: ({ children }) => (
        <TrpcTestProviders client={transport} queryClient={client}>
          {children}
        </TrpcTestProviders>
      ),
    });
    await act(async () => {
      expect(await hook.result.current.leaveRankedQueue()).toMatchObject({
        ok: !inQueue,
      });
    });
    await waitFor(() => expect(hook.result.current.isLeaving).toBe(false));
    expect(client.getQueryData<KessenPvpLobby>(key)?.queue).toEqual(
      inQueue ? { queuedAt, matchId: null } : null,
    );
  },
);
