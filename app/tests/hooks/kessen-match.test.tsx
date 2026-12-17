import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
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
) => {
  client.setQueryData(MATCH_KEY, { match: initial });
  const transport = fakeTrpcClient((path) => {
    calls.push(path);
    return respond(path);
  });
  return renderHook(
    () => {
      testApi.kessen.getQuestDuelLosses.useQuery(LOSSES_INPUT);
      return useKessenMatch(initial.id);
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
  it("refreshes today's losses across UTC midnight", async () => {
    vi.useFakeTimers();
    setSystemTime(new Date("2026-11-19T23:59:59.000Z"));
    let reads = 0;
    const refetch = vi.fn(async () => {
      reads += 1;
      return {};
    });
    Object.assign(vi.spyOn(appClient, "api" as never), {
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
    });
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(refetch).toHaveBeenCalledWith({ cancelRefetch: false });
  });
});
