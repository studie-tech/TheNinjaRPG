import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { useFieldSites } from "@/hooks/useGathering";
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
