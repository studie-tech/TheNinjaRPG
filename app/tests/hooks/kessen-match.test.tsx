import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import { useKessenMatch } from "@/hooks/kessen/useKessenMatch";
import { useQuestDuelLosses } from "@/hooks/kessen/useQuestDuelLosses";
import type { KessenHub, KessenMatchPayload } from "@/validators/kessen";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const CHALLENGE = { questId: "q-1", objectiveId: "obj-1" } as const;
const LOSSES_INPUT = { ...CHALLENGE, npcKey: "lemu" } as const;
const LOSSES_KEY = getQueryKey(
  testApi.kessen.getQuestDuelLosses,
  LOSSES_INPUT,
  "query",
);
const HUB_KEY = getQueryKey(testApi.kessen.getHub, undefined, "query");
const MATCH_KEY = getQueryKey(testApi.kessen.getMatch, { matchId: "m-1" }, "query");

let client: QueryClient;
let calls: string[];
const updateUser = vi.fn(async () => true);

const matchPayload = (patch: Partial<KessenMatchPayload> = {}): KessenMatchPayload =>
  ({
    id: "m-1",
    version: 2,
    status: "ACTIVE",
    npcKey: "lemu",
    mode: "standard",
    lesson: null,
    tier: "GENIN",
    startedAt: new Date(),
    challenge: CHALLENGE,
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
    ...patch,
  }) as KessenMatchPayload;

const finishedLoss = (startedAt: Date): KessenMatchPayload =>
  matchPayload({
    version: 3,
    status: "FINISHED",
    startedAt,
    result: {
      winner: 1,
      rewarded: false,
      reason: null,
      ryo: 0,
      drops: [],
      firstWin: null,
      weeklyFirstWinPack: false,
      lessonCompleted: false,
      academy: null,
    },
  });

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
    minigame: testApi.minigame,
    useUtils: testApi.useUtils,
  });
  client.setQueryData(HUB_KEY, {
    activeMatch: { id: "m-1" },
    pendingPicks: [],
    owned: {},
    today: { rewarded: 0, rewardedCap: 12, drops: 0, dropsCap: 5 },
    week: { firstWinPack: true },
  } as unknown as KessenHub);
  client.setQueryData(LOSSES_KEY, { losses: 1 });
  client.setQueryData(getQueryKey(testApi.item.getUserItems, undefined, "query"), []);
  client.setQueryData(
    getQueryKey(testApi.item.getUserItemsWithVariants, undefined, "query"),
    [],
  );
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  setSystemTime();
  vi.restoreAllMocks();
});

const mountMatch = (
  initial: KessenMatchPayload,
  respond: (path: string) => unknown,
  options: { mountLosses?: boolean } = {},
) => {
  const { mountLosses = true } = options;
  client.setQueryData(MATCH_KEY, { match: initial });
  const transport = fakeTrpcClient((path) => {
    calls.push(path);
    return respond(path);
  });
  const useWithLosses = () => {
    testApi.kessen.getQuestDuelLosses.useQuery(LOSSES_INPUT);
    return useKessenMatch(initial.id);
  };
  const useMatchOnly = () => useKessenMatch(initial.id);
  return renderHook(mountLosses ? useWithLosses : useMatchOnly, {
    wrapper: ({ children }) => (
      <TrpcTestProviders client={transport} queryClient={client}>
        {children}
      </TrpcTestProviders>
    ),
  });
};

describe("useKessenMatch quest duel loss cache", () => {
  it("increments losses once on a confirmed loss and invalidates on duplicate/stale rejection", async () => {
    const started = new Date();
    const ended = finishedLoss(started);
    let turnCalls = 0;
    const hook = mountMatch(matchPayload({ startedAt: started }), (path) => {
      if (path === "kessen.playTurn") {
        turnCalls += 1;
        return turnCalls === 1
          ? { success: true, message: "You lost.", match: ended, events: [] }
          : { success: false, message: "This match is over.", match: ended };
      }
      if (path === "kessen.getQuestDuelLosses") return { losses: 2 };
      return { success: true };
    });

    await act(async () => {
      await hook.result.current.play({ t: "pass" });
    });
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 2 });
    expect(calls).not.toContain("kessen.getQuestDuelLosses");

    await act(async () => {
      await hook.result.current.play({ t: "pass" });
    });
    await waitFor(() => expect(calls).toContain("kessen.getQuestDuelLosses"));
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 2 });
  });

  it("invalidates losses instead of incrementing when a match crosses UTC midnight", async () => {
    setSystemTime(new Date("2026-11-20T00:05:00.000Z"));
    const yesterday = new Date("2026-11-19T23:55:00.000Z");
    const ended = finishedLoss(yesterday);
    const hook = mountMatch(matchPayload({ startedAt: yesterday }), (path) => {
      if (path === "kessen.playTurn")
        return { success: true, message: "You lost.", match: ended, events: [] };
      if (path === "kessen.getQuestDuelLosses") return { losses: 1 };
      return { success: true };
    });

    await act(async () => {
      await hook.result.current.play({ t: "pass" });
    });
    await waitFor(() => expect(calls).toContain("kessen.getQuestDuelLosses"));
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 1 });
  });

  it("invalidates instead of incrementing a previous-day unmounted loss cache on a new-day loss", async () => {
    const day1 = new Date("2026-11-19T23:55:00.000Z");
    setSystemTime(day1);
    client.setQueryData(LOSSES_KEY, { losses: 2 });
    const day1UpdatedAt = client.getQueryState(LOSSES_KEY)?.dataUpdatedAt;

    const day2Start = new Date("2026-11-20T00:01:00.000Z");
    setSystemTime(new Date("2026-11-20T00:05:00.000Z"));
    const ended = finishedLoss(day2Start);
    const hook = mountMatch(
      matchPayload({ startedAt: day2Start }),
      (path) => {
        if (path === "kessen.playTurn")
          return { success: true, message: "You lost.", match: ended, events: [] };
        return { success: true };
      },
      { mountLosses: false },
    );

    await act(async () => {
      await hook.result.current.play({ t: "pass" });
    });
    const state = client.getQueryState(LOSSES_KEY);
    expect(state?.data).toEqual({ losses: 2 });
    expect(state?.dataUpdatedAt).toBe(day1UpdatedAt);
    expect(state?.isInvalidated).toBe(true);
  });

  it("keeps an invalidated unmounted loss cache invalidated on a same-day loss", async () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    setSystemTime(now);
    client.setQueryData(LOSSES_KEY, { losses: 1 });
    const initialUpdatedAt = client.getQueryState(LOSSES_KEY)?.dataUpdatedAt;
    await client.invalidateQueries({ queryKey: LOSSES_KEY });

    const ended = finishedLoss(now);
    const hook = mountMatch(
      matchPayload({ startedAt: now }),
      (path) => {
        if (path === "kessen.playTurn")
          return { success: true, message: "You lost.", match: ended, events: [] };
        return { success: true };
      },
      { mountLosses: false },
    );

    await act(async () => {
      await hook.result.current.play({ t: "pass" });
    });
    const state = client.getQueryState(LOSSES_KEY);
    expect(state?.data).toEqual({ losses: 1 });
    expect(state?.dataUpdatedAt).toBe(initialUpdatedAt);
    expect(state?.isInvalidated).toBe(true);
  });

  it.each([
    [
      "win",
      (startedAt: Date) =>
        matchPayload({
          version: 3,
          status: "FINISHED",
          startedAt,
          result: { ...finishedLoss(startedAt).result!, winner: 0 },
        }),
    ],
    [
      "concession",
      (startedAt: Date) =>
        matchPayload({
          version: 3,
          status: "CONCEDED",
          startedAt,
          result: { ...finishedLoss(startedAt).result!, winner: 1 },
        }),
    ],
  ] as const)(
    "leaves an invalidated previous-day loss cache untouched on a confirmed %s",
    async (label, buildEnded) => {
      const day1 = new Date("2026-11-19T23:55:00.000Z");
      setSystemTime(day1);
      client.setQueryData(LOSSES_KEY, { losses: 2 });
      const day1UpdatedAt = client.getQueryState(LOSSES_KEY)?.dataUpdatedAt;
      await client.invalidateQueries({ queryKey: LOSSES_KEY });

      const day2Start = new Date("2026-11-20T00:01:00.000Z");
      setSystemTime(new Date("2026-11-20T00:05:00.000Z"));
      const ended = buildEnded(day2Start);
      const hook = mountMatch(
        matchPayload({ startedAt: day2Start }),
        (path) => {
          if (path === "kessen.playTurn" || path === "kessen.concede")
            return { success: true, message: "Done.", match: ended, events: [] };
          return { success: true };
        },
        { mountLosses: false },
      );

      await act(async () => {
        if (label === "concession") await hook.result.current.concede();
        else await hook.result.current.play({ t: "pass" });
      });
      const state = client.getQueryState(LOSSES_KEY);
      expect(state?.data).toEqual({ losses: 2 });
      expect(state?.dataUpdatedAt).toBe(day1UpdatedAt);
      expect(state?.isInvalidated).toBe(true);
      expect(calls).not.toContain("kessen.getQuestDuelLosses");
    },
  );

  it("aligns UTC day checks with server timeDiff on skewed client clocks", async () => {
    // Fast client clock: client is Day 2 00:05Z while server is Day 1 23:55Z.
    const fastDiff = 10 * 60_000;
    mockUserContextValue({ updateUser, timeDiff: fastDiff });
    setSystemTime(new Date("2026-11-20T00:00:00.000Z"));
    client.setQueryData(LOSSES_KEY, { losses: 1 });
    setSystemTime(new Date("2026-11-20T00:05:00.000Z"));
    const day1Start = new Date("2026-11-19T23:50:00.000Z");
    const endedFast = finishedLoss(day1Start);
    const fastHook = mountMatch(matchPayload({ startedAt: day1Start }), (path) => {
      if (path === "kessen.playTurn")
        return { success: true, message: "You lost.", match: endedFast, events: [] };
      return { success: true };
    });

    await act(async () => {
      await fastHook.result.current.play({ t: "pass" });
    });
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 2 });
    expect(calls).not.toContain("kessen.getQuestDuelLosses");
    fastHook.unmount();

    // Slow client clock: client is Day 1 23:55Z while server is Day 2 00:05Z.
    const slowDiff = -10 * 60_000;
    mockUserContextValue({ updateUser, timeDiff: slowDiff });
    setSystemTime(new Date("2026-11-19T23:45:00.000Z"));
    client.setQueryData(LOSSES_KEY, { losses: 2 });
    setSystemTime(new Date("2026-11-19T23:55:00.000Z"));
    const endedSlow = finishedLoss(day1Start);
    const slowHook = mountMatch(matchPayload({ startedAt: day1Start }), (path) => {
      if (path === "kessen.playTurn")
        return { success: true, message: "You lost.", match: endedSlow, events: [] };
      if (path === "kessen.getQuestDuelLosses") return { losses: 1 };
      return { success: true };
    });

    await act(async () => {
      await slowHook.result.current.play({ t: "pass" });
    });
    await waitFor(() => expect(calls).toContain("kessen.getQuestDuelLosses"));
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 1 });
  });

  it("invalidates instead of patching when losses revision changes while a turn is in flight", async () => {
    const now = new Date("2026-11-20T12:00:00.000Z");
    setSystemTime(now);
    client.setQueryData(LOSSES_KEY, { losses: 1 });
    const ended = finishedLoss(now);
    let resolveTurn!: (value: unknown) => void;
    const pendingTurn = new Promise((resolve) => {
      resolveTurn = resolve;
    });

    const hook = mountMatch(matchPayload({ startedAt: now }), (path) => {
      if (path === "kessen.playTurn") return pendingTurn;
      if (path === "kessen.getQuestDuelLosses") return { losses: 2 };
      return { success: true };
    });

    let playPromise!: Promise<unknown>;
    await act(async () => {
      playPromise = hook.result.current.play({ t: "pass" });
      await Promise.resolve();
      // A concurrent read lands before the turn resolves, advancing the query revision.
      client.setQueryData(LOSSES_KEY, { losses: 2 });
      resolveTurn({ success: true, message: "You lost.", match: ended, events: [] });
      await playPromise;
    });
    await waitFor(() => expect(calls).toContain("kessen.getQuestDuelLosses"));
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 2 });
  });

  it("invalidates quest duel losses during transport error recovery", async () => {
    const hook = mountMatch(matchPayload(), (path) => {
      if (path === "kessen.playTurn") throw new Error("Network down");
      if (path === "kessen.getQuestDuelLosses") return { losses: 2 };
      if (path === "kessen.getMatch") return { match: matchPayload() };
      if (path === "kessen.getHub") return client.getQueryData(HUB_KEY);
      return [];
    });

    await act(async () => {
      const outcome = await hook.result.current.play({ t: "pass" });
      expect(outcome.ok).toBe(false);
    });
    await waitFor(() => expect(calls).toContain("kessen.getQuestDuelLosses"));
    expect(client.getQueryData(LOSSES_KEY)).toEqual({ losses: 2 });
  });
});

describe("useQuestDuelLosses", () => {
  it("cancels and refetches today's losses across UTC midnight", async () => {
    vi.useFakeTimers();
    setSystemTime(new Date("2026-11-19T23:59:59.000Z"));
    let reads = 0;
    const order: string[] = [];
    const cancel = vi.fn(async () => {
      order.push("cancel");
    });
    const refetch = vi.fn(async () => {
      order.push("refetch");
      reads += 1;
      return {};
    });
    Object.assign(vi.spyOn(appClient, "api" as never), {
      useUtils: () => ({
        kessen: { getQuestDuelLosses: { cancel } },
      }),
      kessen: {
        getQuestDuelLosses: {
          useQuery: () => ({
            data: { losses: reads === 0 ? 3 : 0 },
            dataUpdatedAt: Date.now(),
            refetch,
          }),
        },
      },
    });

    const hook = renderHook(() => useQuestDuelLosses(CHALLENGE, "lemu", 3));
    expect(hook.result.current).toBe(3);

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await Promise.resolve();
    });
    expect(cancel).toHaveBeenCalledWith({ ...CHALLENGE, npcKey: "lemu" });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ cancelRefetch: true });
    expect(order).toEqual(["cancel", "refetch"]);
  });

  it("cancels an in-flight pre-midnight request before refetching after UTC midnight", async () => {
    vi.useFakeTimers();
    setSystemTime(new Date("2026-11-19T23:59:59.000Z"));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const resolvers: Array<(value: { losses: number }) => void> = [];
    const signals: Array<AbortSignal | undefined> = [];
    const key = [
      ["kessen", "getQuestDuelLosses"],
      { input: { ...CHALLENGE, npcKey: "lemu" }, type: "query" },
    ] as const;

    Object.assign(vi.spyOn(appClient, "api" as never), {
      useUtils: () => ({
        kessen: {
          getQuestDuelLosses: {
            cancel: () => queryClient.cancelQueries({ queryKey: key }),
          },
        },
      }),
      kessen: {
        getQuestDuelLosses: {
          useQuery: (
            _input: unknown,
            options: { enabled?: boolean; staleTime?: number },
          ) =>
            useQuery({
              queryKey: key,
              enabled: options.enabled,
              staleTime: options.staleTime,
              queryFn: ({ signal }) => {
                signals.push(signal);
                return new Promise<{ losses: number }>((resolve) => {
                  resolvers.push(resolve);
                });
              },
            }),
        },
      },
    });

    const hook = renderHook(() => useQuestDuelLosses(CHALLENGE, "lemu", 3), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
    expect(resolvers).toHaveLength(1);
    expect(signals[0]?.aborted).toBe(false);

    // Midnight fires while the pre-midnight read is still in flight.
    await act(async () => {
      vi.advanceTimersByTime(2500);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(signals[0]?.aborted).toBe(true);
    expect(resolvers).toHaveLength(2);

    // Resolving the cancelled pre-midnight response must not overwrite today's count.
    await act(async () => {
      resolvers[0]?.({ losses: 3 });
      resolvers[1]?.({ losses: 0 });
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(1);
    });
    expect(hook.result.current).toBe(0);
    expect(queryClient.getQueryData(key)).toEqual({ losses: 0 });
  });

  it("waits for server UTC midnight when the client clock is fast", async () => {
    vi.useFakeTimers();
    // Client is 60s ahead: 23:59:59Z on client is 23:58:59Z on server.
    setSystemTime(new Date("2026-11-19T23:59:59.000Z"));
    const cancel = vi.fn(async () => {});
    const refetch = vi.fn(async () => ({}));
    const updatedAt = Date.now();
    Object.assign(vi.spyOn(appClient, "api" as never), {
      useUtils: () => ({
        kessen: { getQuestDuelLosses: { cancel } },
      }),
      kessen: {
        getQuestDuelLosses: {
          useQuery: () => ({
            data: { losses: 3 },
            dataUpdatedAt: updatedAt,
            refetch,
          }),
        },
      },
    });

    renderHook(() => useQuestDuelLosses(CHALLENGE, "lemu", 3, 60_000));

    await act(async () => {
      vi.advanceTimersByTime(2500);
      await Promise.resolve();
    });
    expect(cancel).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ cancelRefetch: true });
  });
});
