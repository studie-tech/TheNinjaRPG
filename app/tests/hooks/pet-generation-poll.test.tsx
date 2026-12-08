import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { focusManager, QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { PropsWithChildren } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as appClient from "@/app/_trpc/client";
import { usePetGenerationPoll } from "@/hooks/usePetGenerationPoll";
import { shareUserCache } from "@/utils/userCacheSharing";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";

type Progress = RouterOutputs["pets"]["getGenerationStatus"];
const clients: QueryClient[] = [];
let now = 0;
beforeEach(() => {
  now = Date.UTC(2026, 10, 2, 12);
  vi.useFakeTimers();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  Object.assign(vi.spyOn(appClient, "api" as never), {
    pets: testApi.pets,
    useUtils: testApi.useUtils,
  });
  focusManager.setFocused(true);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Complete transport and batched query notifications without advancing the poll deadline. */
const settle = async () => {
  await act(async () => {
    for (let batch = 0; batch < 4; batch++) {
      for (let index = 0; index < 30; index++) await Promise.resolve();
      vi.advanceTimersByTime(1);
    }
  });
};
const poll = async () => {
  await act(async () => {
    now += 3000;
    vi.advanceTimersByTime(3000);
  });
  await settle();
};

/** Use real tRPC hooks, view refetches and the application's Date-aware structural sharing. */
const setup = (source: "pet" | "collection" = "pet") => {
  let status: Progress = [
    {
      id: "pet",
      rank: 1,
      artRank: 0,
      avatar: null,
      generationStatus: "GENERATING",
      generationAttempts: 1,
      generationStartedAt: new Date(now),
    },
  ];
  let fail = false;
  let pending: ReturnType<typeof deferred> | undefined;
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity, structuralSharing: shareUserCache },
    },
  });
  clients.push(client);
  const progressRead = vi.fn(() => structuredClone(status));
  const petRead = vi.fn(async () => {
    await pending?.promise;
    if (fail && source === "pet") throw new Error("Portrait read unavailable");
    return { pet: status[0], pets: structuredClone(status) };
  });
  const collectionRead = vi.fn(async () => {
    await pending?.promise;
    if (fail && source === "collection") throw new Error("Collection read unavailable");
    return { pets: structuredClone(status) };
  });
  const trpc = fakeTrpcClient((path) => {
    if (path === "pets.getGenerationStatus") return progressRead();
    if (path === "pets.getPet") return petRead();
    if (path === "pets.getCollection") return collectionRead();
    throw new Error(`Unexpected procedure ${path}`);
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const view = renderHook(
    () => {
      const pet = testApi.pets.getPet.useQuery({ petId: "pet" });
      const collection = testApi.pets.getCollection.useQuery();
      const pets = source === "pet" ? pet.data?.pets : collection.data?.pets;
      usePetGenerationPoll(true, pets);
      return pets;
    },
    { wrapper },
  );
  return {
    ...view,
    client,
    progressRead,
    petRead,
    collectionRead,
    statusKey: getQueryKey(testApi.pets.getGenerationStatus, undefined, "query"),
    ready: () => {
      status = status.map((pet) => ({ ...pet, generationStatus: "READY" }));
    },
    fail: (value: boolean) => {
      fail = value;
    },
    hold: () => {
      pending = deferred();
      return pending;
    },
  };
};

it.each(["pet", "collection"] as const)(
  "retries an exhausted %s refresh after an unchanged completed poll, then stops full reads",
  async (source) => {
    const view = setup(source);
    await settle();
    expect(view.result.current?.[0]?.generationStatus).toBe("GENERATING");
    expect(view.petRead).toHaveBeenCalledTimes(1);
    view.ready();
    view.fail(true);
    await poll();
    expect(view.result.current?.[0]?.generationStatus).toBe("GENERATING");
    expect(view.petRead).toHaveBeenCalledTimes(2);
    const status = view.client.getQueryData(view.statusKey);
    // Invalidation resolves even when the requested view cannot be refreshed.
    view.fail(false);
    await poll();
    expect(view.client.getQueryData(view.statusKey)).toBe(status);
    expect(view.result.current?.[0]?.generationStatus).toBe("READY");
    expect(view.petRead).toHaveBeenCalledTimes(3);
    expect(view.collectionRead).toHaveBeenCalledTimes(3);
    await poll();
    await poll();
    expect(view.progressRead).toHaveBeenCalledTimes(5);
    expect(view.petRead).toHaveBeenCalledTimes(3);
    expect(view.collectionRead).toHaveBeenCalledTimes(3);
  },
);

it("coalesces overlapping changed polls while full reads are pending", async () => {
  const view = setup();
  await settle();
  const pending = view.hold();
  view.ready();
  await poll();
  await poll();
  view.rerender();
  await settle();
  expect(view.petRead).toHaveBeenCalledTimes(2);
  expect(view.collectionRead).toHaveBeenCalledTimes(2);
  expect(view.result.current?.[0]?.generationStatus).toBe("GENERATING");
  await act(async () => pending.resolve(undefined));
  await settle();
  expect(view.result.current?.[0]?.generationStatus).toBe("READY");
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(2);
  expect(view.collectionRead).toHaveBeenCalledTimes(2);
});

it("keeps unchanged generating snapshots on slim polls without full view reads", async () => {
  const view = setup();
  await settle();
  await poll();
  await poll();
  expect(view.progressRead).toHaveBeenCalledTimes(3);
  expect(view.petRead).toHaveBeenCalledTimes(1);
  expect(view.collectionRead).toHaveBeenCalledTimes(1);
});
