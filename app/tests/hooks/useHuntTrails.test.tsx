import { afterEach, expect, it, vi } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { type LocalHunt, useHuntTrails } from "@/hooks/useHuntTrails";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("allows retry after an empty trail list fails to refresh when cooldown expires", () => {
  vi.useFakeTimers();
  mockUserContextValue({ timeDiff: 0 });
  const refetch = vi.fn();
  const data = {
    serverTime: new Date(),
    cooldowns: [new Date(Date.now() + 2400)],
    trails: [] as LocalHunt[],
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
  hook.result.current.retry?.();
  expect(refetch).toHaveBeenCalledTimes(2);
  hook.rerender(false);
  expect(hook.result.current.retry).toBeUndefined();
  query.isFetching = true;
  hook.rerender(true);
  expect(hook.result.current.retry).toBeUndefined();
  query.isFetching = false;
  data.trails.push({ session: null } as LocalHunt);
  hook.rerender(true);
  expect(hook.result.current.retry).toBeUndefined();
});
