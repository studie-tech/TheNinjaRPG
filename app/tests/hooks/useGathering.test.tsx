import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as appClient from "@/app/_trpc/client";
import { type FieldSite, useGathering } from "@/hooks/useGathering";
import * as toast from "@/libs/toast";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const sitesKey = (sector: number) =>
  getQueryKey(testApi.gathering.sources, { sector }, "query");
const site: FieldSite = {
  questId: "mine",
  mapId: "map",
  revision: 1,
  generation: 1,
  sector: 301,
  x: 2,
  y: 1,
  seconds: 12,
  timer: undefined,
  appearance: {
    name: "Ore",
    kind: "ore",
    habitat: "rock",
    color: "#fff",
    accent: "#eef",
  },
};
let cache: QueryClient;
afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});

const harvest = async (
  action: "start" | "cancel" | "finish",
  outcome: "paid" | "lost" | "early" | "timer",
) => {
  Object.assign(vi.spyOn(appClient, "api" as never), {
    gathering: testApi.gathering,
    item: testApi.item,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  mockUserContextValue({
    data: { status: "AWAKE", sector: 301, longitude: 2, latitude: 1 },
  });
  cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  cache.setQueryData(sitesKey(301), [site]);
  cache.setQueryData(sitesKey(302), [{ ...site, sector: 302 }]);
  cache.setQueryData(sitesKey(303), []);
  const pins = getQueryKey(testApi.gathering.pinOptions, { sector: 301 }, "query");
  cache.setQueryData(pins, ["staff"]);
  const pending = deferred<FieldSite[]>();
  const late = cache
    .fetchQuery({ queryKey: sitesKey(304), queryFn: () => pending.promise })
    .catch(() => undefined);
  const reads: number[] = [];
  const client = fakeTrpcClient((path, input) => {
    if (path === "gathering.sources") {
      reads.push((input as { sector: number }).sector);
      return [];
    }
    if (path !== "gathering.work") throw Error(path);
    if (outcome === "lost") throw Error("No response");
    return {
      success: outcome !== "early",
      message: "Ore",
      timer:
        action === "start" ? { id: "timer", start: 0, deadline: 12000 } : undefined,
    };
  });
  const { result } = renderHook(
    () => {
      const { data } = testApi.gathering.sources.useQuery({ sector: 301 });
      return useGathering(301, data ?? []);
    },
    {
      wrapper: ({ children }) => (
        <TrpcTestProviders client={client} queryClient={cache}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  act(() => result.current.interact(site, action));
  await waitFor(() =>
    expect(cache.getMutationCache().getAll()[0]?.state.status).toBe(
      outcome === "lost" ? "error" : "success",
    ),
  );
  pending.resolve([site]);
  await late;
  expect(cache.getQueryData(pins)).toEqual(["staff"]);
  return reads;
};

it.each(["paid", "lost"] as const)(
  "rechecks the active map once and retires other sectors on a %s harvest receipt",
  async (outcome) => {
    expect(await harvest("finish", outcome)).toEqual([301]);
    expect(cache.getQueryData(sitesKey(301))).toEqual([]);
    for (const sector of [302, 303, 304])
      expect(cache.getQueryData(sitesKey(sector))).toBeUndefined();
  },
);

it.each(["start", "cancel", "finish"] as const)(
  "retains other sectors after %s without a harvest",
  async (action) => {
    expect(await harvest(action, action === "finish" ? "early" : "timer")).toEqual(
      action === "finish" ? [301] : [],
    );
    expect(cache.getQueryData(sitesKey(302))).toEqual([{ ...site, sector: 302 }]);
    expect(cache.getQueryData(sitesKey(303))).toEqual([]);
    expect(cache.getQueryData(sitesKey(304))).toEqual([site]);
  },
);
