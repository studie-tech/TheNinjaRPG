import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { useJutsuTraining } from "@/hooks/useJutsuTraining";
import { closeMyJutsu, openMyJutsu, server } from "../setup/myJutsu";
import { fakeTrpcClient, TrpcTestProviders } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const START = Date.UTC(2026, 0, 1);
let queries: QueryClient;

beforeEach(() => {
  openMyJutsu();
  vi.useFakeTimers();
  setSystemTime(START);
  queries = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  mockUserContextValue({ data: server.user });
});
afterEach(async () => {
  vi.useRealTimers();
  setSystemTime();
  queries.clear();
  await closeMyJutsu();
});

it("moves its clock when a territory war's bonus begins and when it ends", async () => {
  const client = fakeTrpcClient((path) =>
    path === "jutsu.getTrainingQueue" ? { waiting: [], capacity: 2 } : [],
  );
  const userJutsus: never[] = [];
  const { result, rerender } = renderHook(
    ({ boostUntil }: { boostUntil: Date | null }) =>
      useJutsuTraining({
        userData: {
          ...server.user,
          isOutlaw: false,
          village: { territoryWarBoostUntil: boostUntil },
        } as never,
        timeDiff: 0,
        userJutsus,
        ownedAt: START,
        onLessonDone: () => undefined,
      }),
    {
      initialProps: { boostUntil: null as Date | null },
      wrapper: ({ children }) => (
        <TrpcTestProviders client={client} queryClient={queries}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  expect(result.current.serverNow).toBe(START);
  const begin = START + 5 * 60_000;
  setSystemTime(begin);
  rerender({ boostUntil: new Date(begin + 3_600_000) });
  expect(result.current.serverNow).toBe(begin);
  await act(async () => void vi.advanceTimersByTime(3_600_000 + 2000));
  expect(result.current.serverNow).toBeGreaterThanOrEqual(begin + 3_600_000);
});
