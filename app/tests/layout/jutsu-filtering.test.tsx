import { afterEach, describe, expect, it } from "bun:test";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { getFilter, useFiltering } from "@/layout/JutsuFiltering";

afterEach(cleanup);

describe("jutsu filter defaults", () => {
  it("requests the unfiltered list once on a cold mount", async () => {
    const requests: Record<string, unknown>[] = [];
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const view = renderHook(
      () => {
        const state = useFiltering();
        const filter = getFilter(state);
        const query = useQuery({
          queryKey: ["jutsus", filter],
          queryFn: async () => {
            requests.push(filter);
            return [];
          },
        });
        return { state, query };
      },
      { wrapper },
    );

    await waitFor(() => expect(view.result.current.query.isSuccess).toBe(true));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(requests).toEqual([{}]);
    view.unmount();
    client.clear();
  });

  it("retains edited filters across rerenders and joins them", async () => {
    const view = renderHook(() => useFiltering());

    act(() => view.result.current.cf.setters.name("Clone"));
    view.rerender();
    await waitFor(
      () => expect(getFilter(view.result.current)).toEqual({ name: "Clone" }),
      { timeout: 2_000 },
    );
    expect(view.result.current.rank).toEqual([]);
    expect(view.result.current.name).toBe("Clone");

    act(() => view.result.current.cf.setters.rank(["JONIN"]));
    view.rerender();
    await waitFor(
      () =>
        expect(getFilter(view.result.current)).toEqual({
          name: "Clone",
          rank: ["JONIN"],
        }),
      { timeout: 2_000 },
    );
  });
});
