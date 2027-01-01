import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import { useHuntingActions } from "@/hooks/useHuntingActions";
import { type LocalHunt, useHuntTrails } from "@/hooks/useHuntTrails";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each(["empty", "partial"])("retries %s trails on cooldown failure", (state) => {
  vi.useFakeTimers();
  mockUserContextValue({ timeDiff: 0 });
  const refetch = vi.fn();
  const data = {
    serverTime: new Date(),
    cooldowns: [new Date(Date.now() + 2400)],
    trails:
      state === "empty" ? [] : [{ name: "Rust Ferret", session: null } as LocalHunt],
  };
  const query = { data, isError: false, isFetching: false, refetch };
  Object.assign(vi.spyOn(client, "api" as never), {
    hunting: { getTrails: { useQuery: () => query } },
  });
  const hook = renderHook(
    (active: boolean) => useHuntTrails(337, active, undefined, vi.fn()),
    { initialProps: true },
  );
  expect(hook.result.current.retry).toBeUndefined();
  act(() => {
    vi.advanceTimersByTime(3500);
  });
  expect(refetch).toHaveBeenCalledTimes(1);
  query.isError = true;
  hook.rerender(true);
  act(() => {
    vi.advanceTimersByTime(5000);
  });
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(hook.result.current.trails).toEqual(data.trails);
  hook.result.current.retry?.();
  expect(refetch).toHaveBeenCalledTimes(2);
  hook.rerender(false);
  expect(hook.result.current.retry).toBeUndefined();
  query.isFetching = true;
  hook.rerender(true);
  expect(hook.result.current.retry).toBeUndefined();
  query.isFetching = false;
  query.isError = false;
  data.trails.push({ name: "Thornelure", session: null } as LocalHunt);
  hook.rerender(true);
  expect(hook.result.current.retry).toBeUndefined();
  expect(hook.result.current.trails?.at(-1)?.name).toBe("Thornelure");
});

it("catches up each sector's cooldown once when revisiting cached trails", async () => {
  vi.useFakeTimers();
  mockUserContextValue({ timeDiff: 0 });
  Object.assign(vi.spyOn(client, "api" as never), { hunting: testApi.hunting });
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const start = Date.now();
  const reads: number[] = [];
  const trpc = fakeTrpcClient((_path, input) => {
    const { sector } = input as { sector: number };
    reads.push(sector);
    const deadline = start + (sector === 330 ? 10_000 : 20_000);
    const cooling = Date.now() < deadline;
    return {
      serverTime: new Date(Date.now()),
      cooldowns: cooling ? [new Date(deadline)] : [],
      trails: cooling ? [] : [{ sector }],
    };
  });
  const view = renderHook(
    (sector: number) => useHuntTrails(sector, true, undefined, vi.fn()),
    {
      initialProps: 330,
      wrapper: ({ children }) => (
        <TrpcTestProviders client={trpc} queryClient={cache}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  const advance = async (ms: number) => {
    await act(async () => {
      vi.advanceTimersByTime(ms);
    });
    // Deliver TanStack's notifications after the transport settles.
    act(() => vi.advanceTimersByTime(1));
  };
  await advance(0);
  expect(view.result.current.trails).toEqual([]);
  view.rerender(331);
  await advance(0);
  expect(view.result.current.trails).toEqual([]);
  await advance(21_000);
  expect(reads).toEqual([330, 331, 331]);
  expect(view.result.current.trails?.map((t) => t.sector)).toEqual([331]);
  view.rerender(330);
  await advance(1000);
  expect(view.result.current.trails?.map((t) => t.sector)).toEqual([330]);
  view.rerender(331);
  await advance(60_000);
  expect(reads).toEqual([330, 331, 331, 330]);
  view.unmount();
  cache.clear();
});

const outcomes = ["confirmed", "lost on map", "lost on board"] as const;
it.each(outcomes)("updates all sectors on accept and finish (%s)", async (outcome) => {
  mockUserContextValue({ timeDiff: 0 });
  vi.spyOn(navigation, "useRouter").mockReturnValue({} as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    hunting: testApi.hunting,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  });
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const key = (sector: number) =>
    getQueryKey(testApi.hunting.getTrails, { sector }, "query");
  const pending = deferred();
  const late = cache
    .fetchQuery({
      queryKey: key(334),
      queryFn: async () => {
        await pending.promise;
        return { trails: [{ sector: 334 }] };
      },
    })
    .catch(() => undefined);
  const reads: number[] = [];
  let hunting = false;
  const trpc = fakeTrpcClient((path, input) => {
    if (path === "hunting.getTrails") {
      const { sector } = input as { sector: number };
      reads.push(sector);
      const trails = hunting && sector !== 337 ? [] : [{ sector }];
      return { trails, cooldowns: [], serverTime: new Date() };
    }
    if (path !== "hunting.accept" && path !== "hunting.sessionAction")
      throw Error(path);
    hunting = path === "hunting.accept";
    if (outcome !== "confirmed") throw new Error("Response lost");
    return { success: true, message: "OK" };
  });
  const view = renderHook(
    (sector: number) => ({
      ...useHuntingActions(undefined, outcome === "lost on board" ? undefined : sector),
      ...useHuntTrails(sector, true, undefined, vi.fn()),
    }),
    {
      initialProps: 336,
      wrapper: ({ children }) => (
        <TrpcTestProviders client={trpc} queryClient={cache}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  const visit = async (sector: number, visible = true) => {
    view.rerender(sector);
    await waitFor(() =>
      expect(view.result.current.trails?.map((t) => t.sector)).toEqual(
        visible ? [sector] : [],
      ),
    );
  };
  const settle = async (mutation: Promise<unknown>) => {
    if (outcome === "confirmed") await mutation;
    else await expect(mutation).rejects.toThrow("Response lost");
  };
  await visit(336);
  await visit(337);
  await act(async () => {
    await settle(
      view.result.current.accept.mutateAsync({
        habitatId: "forest",
        contractId: "ferret",
        version: null,
      }),
    );
  });
  pending.resolve();
  await late;
  expect(cache.getQueryData(key(334))).toBeUndefined();
  expect(reads).toEqual([336, 337, 337]);
  await visit(336, false);
  await visit(337);
  await act(async () => {
    await settle(
      view.result.current.action.mutateAsync({
        action: "finish",
        id: "hunt",
        version: 1,
      }),
    );
  });
  expect(reads).toEqual([336, 337, 337, 336, 337]);
  await visit(336);
  view.unmount();
  cache.clear();
});
