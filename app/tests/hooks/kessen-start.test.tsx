import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as appClient from "@/app/_trpc/client";
import { useStartKessenMatch } from "@/hooks/kessen/useKessenHub";
import type { KessenHub, KessenMatchPayload } from "@/validators/kessen";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let client: QueryClient;
let calls: string[];
const updateUser = vi.fn(async () => true);
const hubKey = getQueryKey(testApi.kessen.getHub, undefined, "query");
const input = {
  npcKey: "lemu",
  mode: "standard",
  deck: { source: "loaner", faction: "AKASUMI" },
} as const;
const currentHub = {
  activeMatch: { id: "replaced" },
  today: { rewarded: 2 },
} as KessenHub;
const payload = (status: KessenMatchPayload["status"]): KessenMatchPayload =>
  ({
    id: "started",
    status,
    version: 2,
    npcKey: "lemu",
    mode: "standard",
    lesson: null,
    tier: "GENIN",
    startedAt: new Date(0),
    mercy: false,
    borrowed: [],
    result: null,
    view: {
      me: 0,
      round: 1,
      phase: "play",
      turn: 0,
      history: [],
      seats: [{ mullPending: false }, { mullPending: false }],
    } as unknown as KessenMatchPayload["view"],
  }) as KessenMatchPayload;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  calls = [];
  updateUser.mockClear();
  mockUserContextValue({ updateUser });
  Object.assign(vi.spyOn(appClient, "api" as never), {
    kessen: testApi.kessen,
    item: testApi.item,
    useUtils: testApi.useUtils,
  });
  client.setQueryData(hubKey, currentHub);
  client.setQueryData(getQueryKey(testApi.item.getUserItems, undefined, "query"), []);
  client.setQueryData(
    getQueryKey(testApi.item.getUserItemsWithVariants, undefined, "query"),
    [],
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

const mount = (respond: (path: string) => unknown) => {
  const transport = fakeTrpcClient((path) => {
    calls.push(path);
    return respond(path);
  });
  return renderHook(
    () => {
      testApi.kessen.getHub.useQuery();
      testApi.item.getUserItems.useQuery();
      testApi.item.getUserItemsWithVariants.useQuery();
      return useStartKessenMatch();
    },
    {
      wrapper: ({ children }) => (
        <TrpcTestProviders client={transport} queryClient={client}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
};

it("seeds an active start without reading the hub, profile or inventory", async () => {
  const match = payload("ACTIVE");
  const hook = mount(() => ({ success: true, message: "Match started.", match }));
  await act(async () => {
    expect(await hook.result.current.start(input)).toMatchObject({ ok: true, match });
  });
  expect(client.getQueryData(hubKey)).toMatchObject({ activeMatch: { id: match.id } });
  expect(
    client.getQueryData(
      getQueryKey(testApi.kessen.getMatch, { matchId: match.id }, "query"),
    ),
  ).toEqual({ match });
  expect(calls).toEqual(["kessen.startMatch"]);
  expect(updateUser).not.toHaveBeenCalled();
});

it.each(["FINISHED", "CONCEDED"] as const)(
  "opens a %s result without a phantom active match or waiting for recovery reads",
  async (status) => {
    const match = payload(status);
    let resolveHub!: (hub: KessenHub) => void;
    const hubRead = new Promise<KessenHub>((resolve) => {
      resolveHub = resolve;
    });
    const hook = mount((path) =>
      path === "kessen.startMatch"
        ? { success: true, message: "Match started.", match }
        : path === "kessen.getHub"
          ? hubRead
          : [],
    );
    await act(async () => {
      expect(await hook.result.current.start(input)).toMatchObject({ ok: true, match });
    });
    expect(client.getQueryData<KessenHub>(hubKey)?.activeMatch).toBeNull();
    await waitFor(() => expect(hook.result.current.isStarting).toBe(false));
    expect(calls.sort()).toEqual([
      "item.getUserItems",
      "item.getUserItemsWithVariants",
      "kessen.getHub",
      "kessen.startMatch",
    ]);
    expect(updateUser).toHaveBeenCalledTimes(1);
    expect(updateUser).toHaveBeenCalledWith(undefined);
    const refreshed = { ...currentHub, activeMatch: null, today: { rewarded: 3 } };
    await act(async () => resolveHub(refreshed as KessenHub));
    await waitFor(() => expect(client.getQueryData(hubKey)).toEqual(refreshed));
  },
);

it("releases a terminal start when the hub snapshot already needs recovery", async () => {
  const match = payload("FINISHED");
  let resolveHub!: (hub: KessenHub) => void;
  const hubRead = new Promise<KessenHub>((resolve) => {
    resolveHub = resolve;
  });
  await client.invalidateQueries({ queryKey: hubKey });
  const hook = mount((path) =>
    path === "kessen.startLesson"
      ? { success: true, message: "Lesson started.", match }
      : path === "kessen.getHub"
        ? hubRead
        : [],
  );
  await waitFor(() => expect(client.isFetching({ queryKey: hubKey })).toBe(1));
  await act(async () => {
    expect(await hook.result.current.startLesson({ lessonKey: "first-blood" })).toEqual(
      {
        ok: true,
        message: "Lesson started.",
        match,
      },
    );
  });
  await waitFor(() => expect(hook.result.current.isStarting).toBe(false));
  expect(client.getQueryData<KessenHub>(hubKey)?.activeMatch?.id).not.toBe(match.id);
  expect(updateUser).toHaveBeenCalledWith(undefined);
  await act(async () => resolveHub({ ...currentHub, activeMatch: null }));
  await waitFor(() =>
    expect(client.getQueryData<KessenHub>(hubKey)?.activeMatch).toBeNull(),
  );
});

it("releases a rejected lesson start and keeps its actionable message", async () => {
  const hook = mount(() => ({ success: false, message: "Finish the first lesson." }));
  await act(async () => {
    expect(await hook.result.current.startLesson({ lessonKey: "first-blood" })).toEqual(
      {
        ok: false,
        message: "Finish the first lesson.",
        activeMatchId: undefined,
        activeDuelId: undefined,
      },
    );
  });
  await waitFor(() => expect(hook.result.current.isStarting).toBe(false));
  expect(client.getQueryData(hubKey)).toBe(currentHub);
  expect(calls).toEqual(["kessen.startLesson"]);
  expect(updateUser).not.toHaveBeenCalled();
});
