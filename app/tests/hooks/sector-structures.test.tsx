import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { PropsWithChildren } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { useSectorStructures } from "@/hooks/useSectorStructures";
import { SECTOR_POLL_RETRY_MS } from "@/libs/travel";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

type Village = NonNullable<RouterOutputs["travel"]["getSectorVillage"]>;
const clients: QueryClient[] = [];
let now = 0;
beforeEach(() => {
  now = Date.UTC(2026, 10, 2, 12);
  vi.useFakeTimers();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  Object.assign(vi.spyOn(client, "api" as never), {
    travel: testApi.travel,
    useUtils: testApi.useUtils,
  });
  focusManager.setFocused(true);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Flush the real tRPC transport and query notifications without advancing recovery deadlines. */
const settle = async () => {
  await act(async () => {
    for (let index = 0; index < 30; index++) await Promise.resolve();
    vi.advanceTimersByTime(1);
  });
};
/** Let one recovery read finish before advancing the next interval. */
const advance = async (ms: number) => {
  await act(async () => {
    now += ms;
    vi.advanceTimersByTime(ms);
  });
  await settle();
};

/** Observe production hook behavior with actual input-specific tRPC keys and exhausted retries. */
const setup = ({ fail = false, isActive = true } = {}) => {
  let village: Village = { revision: "first", structures: [] };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(queryClient);
  const read = vi.fn(() => {
    if (fail) throw new Error("Village structures unavailable");
    return village;
  });
  const trpc = fakeTrpcClient((path) => {
    expect(path).toBe("travel.getSectorVillage");
    return read();
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpc} queryClient={queryClient}>
      {children}
    </TrpcTestProviders>
  );
  const view = renderHook(
    ({ sector, revision, isActive }) => useSectorStructures(sector, revision, isActive),
    {
      initialProps: {
        sector: 1,
        revision: "first" as string | null | undefined,
        isActive,
      },
      wrapper,
    },
  );
  return {
    ...view,
    read,
    queryClient,
    key: getQueryKey(testApi.travel.getSectorVillage, { sector: 1 }, "query"),
    set: (value: Village) => {
      village = value;
    },
    fail: (value: boolean) => {
      fail = value;
    },
  };
};

it("recovers an exhausted initial read despite unchanged sector snapshots", async () => {
  const tab = setup({ fail: true });
  await settle();
  expect(tab.queryClient.getQueryState(tab.key)?.status).toBe("error");
  expect(tab.result.current).toBeUndefined();
  tab.fail(false);
  for (let snapshot = 0; snapshot < 10; snapshot++) {
    tab.rerender({ sector: 1, revision: "first", isActive: true });
    await settle();
  }
  expect(tab.read).toHaveBeenCalledTimes(1);
  await advance(SECTOR_POLL_RETRY_MS);
  expect(tab.result.current).toEqual([]);
  expect(tab.queryClient.getQueryState(tab.key)?.status).toBe("success");
  expect(tab.read).toHaveBeenCalledTimes(2);
  for (let interval = 0; interval < 3; interval++) await advance(SECTOR_POLL_RETRY_MS);
  expect(tab.read).toHaveBeenCalledTimes(2);
});

it("recovers a failed revision replacement while retaining the held structures", async () => {
  const tab = setup();
  await settle();
  tab.fail(true);
  tab.set({ revision: "second", structures: [] });
  tab.rerender({ sector: 1, revision: "second", isActive: true });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  expect(tab.queryClient.getQueryState(tab.key)?.status).toBe("error");
  expect(tab.result.current).toEqual([]);
  expect(tab.queryClient.getQueryData(tab.key)).toMatchObject({ revision: "first" });
  tab.fail(false);
  await advance(SECTOR_POLL_RETRY_MS);
  expect(tab.queryClient.getQueryData(tab.key)).toMatchObject({ revision: "second" });
  expect(tab.read).toHaveBeenCalledTimes(3);
  await advance(SECTOR_POLL_RETRY_MS * 3);
  expect(tab.read).toHaveBeenCalledTimes(3);
});

it("prepares hidden structures once, pausing failed recovery until the sector is active", async () => {
  const tab = setup({ fail: true, isActive: false });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(1);
  await advance(SECTOR_POLL_RETRY_MS * 3);
  expect(tab.read).toHaveBeenCalledTimes(1);
  tab.fail(false);
  tab.rerender({ sector: 1, revision: "first", isActive: true });
  await advance(SECTOR_POLL_RETRY_MS);
  expect(tab.result.current).toEqual([]);
  expect(tab.read).toHaveBeenCalledTimes(2);
});

it("cancels scheduled recovery when the sector becomes inactive or has no village", async () => {
  const tab = setup({ fail: true });
  await settle();
  tab.rerender({ sector: 1, revision: "first", isActive: false });
  await advance(SECTOR_POLL_RETRY_MS * 3);
  expect(tab.read).toHaveBeenCalledTimes(1);
  tab.rerender({ sector: 1, revision: null, isActive: true });
  await advance(SECTOR_POLL_RETRY_MS * 3);
  expect(tab.read).toHaveBeenCalledTimes(1);
  expect(tab.result.current).toBeUndefined();
});

it("keeps successful structures without polling across snapshots, focus and reconnect", async () => {
  const tab = setup();
  await settle();
  for (let snapshot = 0; snapshot < 10; snapshot++) {
    tab.rerender({ sector: 1, revision: "first", isActive: true });
    await advance(SECTOR_POLL_RETRY_MS);
  }
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(1);
  expect(tab.result.current).toEqual([]);
});
