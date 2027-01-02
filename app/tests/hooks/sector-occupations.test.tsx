import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { useFieldSites, useGathering } from "@/hooks/useGathering";
import { useHuntTrails } from "@/hooks/useHuntTrails";
import { useSectorOccupationCrossing } from "@/hooks/useSectorOccupationCrossing";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

for (const procedure of ["hunting.getTrails", "gathering.sources"] as const) {
  it.each(["during walk", "after walk", "rejected"] as const)(
    `${procedure} discards a pending read across a border (%s) and reuses settled sectors`,
    async (timing) => {
      const occupation = procedure === "hunting.getTrails" ? "HUNTER" : "GATHERING";
      mockUserContextValue({ timeDiff: 0 });
      Object.assign(vi.spyOn(client, "api" as never), {
        hunting: testApi.hunting,
        gathering: testApi.gathering,
      });
      const cache = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: Infinity } },
      });
      const delayed = deferred();
      const reads: number[] = [];
      const trpc = fakeTrpcClient(async (path, input) => {
        if (path !== procedure) throw Error(path);
        const { sector } = input as { sector: number };
        const first = reads.push(sector) === 1;
        if (first) await delayed.promise;
        // The server sees a different sector if the move commits before its user lookup.
        const sites = first ? [] : [{ sector }];
        return path === "hunting.getTrails"
          ? { trails: sites, serverTime: new Date(), cooldowns: [] }
          : sites;
      });
      const view = renderHook(
        (sector: number) => {
          const crossing = useSectorOccupationCrossing();
          const active = crossing.departing !== sector;
          const { trails } = useHuntTrails(
            sector,
            active && occupation === "HUNTER",
            undefined,
            vi.fn(),
          );
          const { fieldSites } = useFieldSites(
            sector,
            active && occupation === "GATHERING",
          );
          return { crossing, sites: trails ?? fieldSites };
        },
        {
          initialProps: 337,
          wrapper: ({ children }) => (
            <TrpcTestProviders client={trpc} queryClient={cache}>
              {children}
            </TrpcTestProviders>
          ),
        },
      );
      const cross = (sector: number) =>
        act(() => view.result.current.crossing.pause(sector, occupation));
      const visit = async (sector: number) => {
        view.rerender(sector);
        act(() => view.result.current.crossing.resume());
        await waitFor(() =>
          expect(view.result.current.sites?.map((site) => site.sector)).toEqual([
            sector,
          ]),
        );
      };
      if (timing !== "after walk") {
        expect(cache.isFetching()).toBe(1);
        cross(337);
        expect(cache.isFetching()).toBe(0);
        await act(async () => delayed.resolve());
        // A level or contract change can also land before the walk ends.
        if (timing === "rejected") {
          await act(() => cache.resetQueries());
          expect(reads).toEqual([337]);
        }
      }
      if (timing !== "rejected") {
        await visit(336);
        if (timing === "after walk") await act(async () => delayed.resolve());
        cross(336);
      }
      await visit(337);
      cross(337);
      await visit(336);
      expect(reads).toEqual(timing === "rejected" ? [337, 337, 336] : [337, 336, 337]);
      view.unmount();
      cache.clear();
    },
  );
}

it.each(["before", "after"])("clears timers confirmed %s crossing", async (timing) => {
  const deposit = {
    sector: 337,
    questId: "ore",
    x: 2,
    y: 1,
    generation: 0,
    mapId: "map",
    revision: 1,
  };
  const timer = { id: "timer", start: 0, deadline: 12000 };
  const user = { sector: 337, longitude: 2, latitude: 1, status: "AWAKE" };
  mockUserContextValue({ data: user });
  Object.assign(vi.spyOn(client, "api" as never), {
    gathering: testApi.gathering,
    item: testApi.item,
    useUtils: testApi.useUtils,
  });
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const reads: number[] = [];
  const started = deferred();
  const response = deferred();
  const trpc = fakeTrpcClient(async (path, input) => {
    if (path === "gathering.work") {
      started.resolve();
      await response.promise;
      return { success: true, timer };
    }
    if (path !== "gathering.sources") throw Error(path);
    const { sector } = input as { sector: number };
    reads.push(sector);
    if (sector !== deposit.sector) return [];
    return [{ ...deposit, timer: undefined }];
  });
  const view = renderHook(
    () => {
      const crossing = useSectorOccupationCrossing();
      const { fieldSites } = useFieldSites(
        user.sector,
        crossing.departing !== user.sector,
      );
      const { near, interact } = useGathering(user.sector, fieldSites ?? []);
      return { crossing, near, interact, fieldSites };
    },
    {
      wrapper: ({ children }) => (
        <TrpcTestProviders client={trpc} queryClient={cache}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  const cross = (sector: number) => {
    act(() => view.result.current.crossing.pause(user.sector, "GATHERING"));
    user.sector = sector;
    act(() => view.result.current.crossing.resume());
  };
  await waitFor(() => expect(view.result.current.near?.at).toBe(true));
  const { near, interact } = view.result.current;
  if (!near) throw Error("Missing deposit");
  act(() => interact(near.site, "start"));
  await started.promise;
  const confirm = async () => {
    response.resolve();
    await waitFor(() =>
      expect(cache.getMutationCache().getAll()[0]?.state.status).toBe("success"),
    );
  };
  if (timing === "before") {
    await confirm();
    await waitFor(() =>
      expect(view.result.current.near?.site.timer).toMatchObject(timer),
    );
  }
  cross(336);
  await waitFor(() => expect(view.result.current.fieldSites).toEqual([]));
  if (timing === "after") await confirm();
  expect(reads).toEqual([337, 336]);
  cross(337);
  await waitFor(() =>
    expect(view.result.current.near).toMatchObject({
      at: true,
      site: { ...deposit, timer: undefined },
    }),
  );
  cross(336);
  expect(view.result.current.fieldSites).toEqual([]);
  expect(reads).toEqual([337, 336, 337]);
  view.unmount();
  cache.clear();
});
