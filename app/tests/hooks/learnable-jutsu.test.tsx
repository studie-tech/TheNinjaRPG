import { afterEach, beforeEach, expect, it } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useJutsuListView } from "@/hooks/useJutsuListView";
import { useLearnableJutsu } from "@/hooks/useLearnableJutsu";
import { useFiltering } from "@/layout/JutsuFiltering";
import { getJutsuGroupEffectTypes } from "@/libs/jutsuDisplay";
import { closeMyJutsu, openMyJutsu, server } from "../setup/myJutsu";
import { fakeTrpcClient, TrpcTestProviders } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let inputs: Record<string, unknown>[];
let queries: QueryClient;

beforeEach(() => {
  openMyJutsu();
  inputs = [];
  queries = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  mockUserContextValue({ data: server.user });
});
afterEach(async () => {
  queries.clear();
  await closeMyJutsu();
});

const mount = () => {
  const client = fakeTrpcClient((_path, input) => {
    inputs.push(input as Record<string, unknown>);
    return { data: [], nextCursor: undefined };
  });
  return renderHook(
    ({ rank, favoriteIds }) => {
      const view = useJutsuListView(useFiltering(), "learn", [
        "owned",
        "train",
        "learn",
      ]);
      useLearnableJutsu({
        view,
        userData: { ...server.user, rank } as never,
        userItems: [],
        priorities: { favoriteIds, trainingIds: [] },
      });
      return view;
    },
    {
      initialProps: { rank: "GENIN", favoriteIds: ["a"] },
      wrapper: ({ children }) => (
        <TrpcTestProviders client={client} queryClient={queries}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
};
const last = () => inputs.at(-1)!;

it("sends category and group, but never over the player's own filter", async () => {
  const { result } = mount();
  await waitFor(() => expect(inputs).toHaveLength(1));
  act(() => {
    result.current.setCategory("Ninjutsu");
    result.current.setGroup("Guard");
  });
  await waitFor(() => expect(last().classification).toBe("Ninjutsu"));
  expect(last().effect).toEqual(getJutsuGroupEffectTypes("Guard"));
  act(() => {
    result.current.filter.cf.setters.classification("Genjutsu");
    result.current.filter.cf.setters.effect(["stun"]);
  });
  await waitFor(() => expect(last().classification).toBe("Genjutsu"));
  expect(last().effect).toEqual(["stun"]);
  act(() => result.current.setCategory("bloodline"));
  await waitFor(() => expect(last().jutsuType).toEqual(["BLOODLINE"]));
  act(() => result.current.filter.cf.setters.jutsuType(["CLAN"]));
  await waitFor(() => expect(last().jutsuType).toEqual(["CLAN"]));
});

it("follows a new rank until the player filters by rank, and keeps its opening order", async () => {
  const { result, rerender } = mount();
  await waitFor(() => expect(last().rank).toEqual(["STUDENT", "GENIN"]));
  rerender({ rank: "CHUNIN", favoriteIds: ["a", "b"] });
  await waitFor(() => expect(last().rank).toEqual(["STUDENT", "GENIN", "CHUNIN"]));
  expect(last().favoriteIds).toEqual(["a"]);
  act(() => result.current.filter.cf.setters.rank(["GENIN"]));
  await waitFor(() => expect(last().rank).toEqual(["GENIN"]));
  // The default never was a filter of the player's.
  act(() => result.current.clearAll());
  await waitFor(() => expect(result.current.isNarrowed).toBe(false));
});
