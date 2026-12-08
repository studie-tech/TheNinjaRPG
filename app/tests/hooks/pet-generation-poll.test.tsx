import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { focusManager, QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { PropsWithChildren } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as appClient from "@/app/_trpc/client";
import {
  PET_GENERATION_LEASE_MS,
  PET_MAX_GENERATION_ATTEMPTS,
} from "@/drizzle/constants";
import { usePetGenerationPoll } from "@/hooks/usePetGenerationPoll";
import { getChargedGenerationAttempts } from "@/libs/pets/progression";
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
const setup = (
  source: "pet" | "collection" = "pet",
  timeDiff = 0,
  expiresIn = PET_GENERATION_LEASE_MS,
  secondExpiresIn?: number,
) => {
  let status: Progress = [
    {
      id: "pet",
      rank: 1,
      artRank: 0,
      avatar: null,
      generationStatus: "GENERATING",
      generationAttempts: PET_MAX_GENERATION_ATTEMPTS,
      generationStartedAt: new Date(
        now - timeDiff - PET_GENERATION_LEASE_MS + expiresIn,
      ),
    },
  ];
  if (secondExpiresIn !== undefined) {
    status.push({
      ...status[0]!,
      id: "second-pet",
      generationStartedAt: new Date(
        now - timeDiff - PET_GENERATION_LEASE_MS + secondExpiresIn,
      ),
    });
  }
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
    const pet = status[0];
    return {
      pet,
      pets: structuredClone(status),
      remainingGenerations: pet
        ? PET_MAX_GENERATION_ATTEMPTS -
          getChargedGenerationAttempts(pet, new Date(now - timeDiff))
        : 0,
    };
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
      usePetGenerationPoll(true, pets, timeDiff);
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
    petKey: getQueryKey(testApi.pets.getPet, { petId: "pet" }, "query"),
    remaining: () =>
      client.getQueryData<{ remainingGenerations: number }>(
        getQueryKey(testApi.pets.getPet, { petId: "pet" }, "query"),
      )?.remainingGenerations,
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

it.each(["pet", "collection"] as const)(
  "restores the final abandoned attempt once in the %s view with unchanged progress",
  async (source) => {
    const view = setup(source, 60_000, 6_000);
    await settle();
    expect(view.remaining()).toBe(0);
    await poll();
    expect(view.petRead).toHaveBeenCalledTimes(1);
    const snapshot = view.client.getQueryData(view.statusKey);
    await poll();
    expect(view.client.getQueryData(view.statusKey)).toBe(snapshot);
    expect(view.remaining()).toBe(1);
    expect(view.petRead).toHaveBeenCalledTimes(2);
    expect(view.collectionRead).toHaveBeenCalledTimes(2);
    await poll();
    await poll();
    expect(view.petRead).toHaveBeenCalledTimes(2);
    expect(view.collectionRead).toHaveBeenCalledTimes(2);
  },
);

it.each(["pet", "collection"] as const)(
  "retries a failed %s expiry refresh on the next slim poll without latching",
  async (source) => {
    const view = setup(source, 0, 3_000);
    await settle();
    view.fail(true);
    await poll();
    expect(view.petRead).toHaveBeenCalledTimes(2);
    view.fail(false);
    await poll();
    expect(view.remaining()).toBe(1);
    expect(view.petRead).toHaveBeenCalledTimes(3);
    await poll();
    expect(view.petRead).toHaveBeenCalledTimes(3);
  },
);

it("coalesces expired-lease refreshes and refreshes each companion's lease", async () => {
  const view = setup("pet", -60_000, 9_000, 18_000);
  await settle();
  const pending = view.hold();
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(1);
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(1);
  await poll();
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(2);
  await act(async () => pending.resolve(undefined));
  await settle();
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(2);
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(3);
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(3);
});

it("retries a cancelled expiry refresh", async () => {
  const view = setup("pet", 0, 3_000);
  await settle();
  const pending = view.hold();
  await poll();
  await act(async () => view.client.cancelQueries({ queryKey: view.petKey }));
  await act(async () => pending.resolve(undefined));
  await settle();
  expect(view.remaining()).toBe(0);
  await poll();
  expect(view.remaining()).toBe(1);
  expect(view.petRead).toHaveBeenCalledTimes(3);
  await poll();
  expect(view.petRead).toHaveBeenCalledTimes(3);
});
