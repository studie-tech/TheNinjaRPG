import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { useFieldSites } from "@/hooks/useGathering";
import { useHuntTrails } from "@/hooks/useHuntTrails";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each(["hunting.getTrails", "gathering.sources"] as const)(
  "%s discards a late empty response across a border and reuses settled sectors",
  async (procedure) => {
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
        const { trails } = useHuntTrails(
          sector,
          procedure === "hunting.getTrails",
          undefined,
          vi.fn(),
        );
        const { fieldSites } = useFieldSites(sector, procedure === "gathering.sources");
        return trails ?? fieldSites;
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
    const visit = async (sector: number) => {
      view.rerender(sector);
      await waitFor(() =>
        expect(view.result.current?.map((site) => site.sector)).toEqual([sector]),
      );
    };
    await visit(336);
    await act(async () => delayed.resolve());
    await visit(337);
    await visit(336);
    expect(reads).toEqual([337, 336, 337]);
    view.unmount();
    cache.clear();
  },
);
