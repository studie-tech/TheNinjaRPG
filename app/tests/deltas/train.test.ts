import { expect, it } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { UserCache } from "@/deltas/profile";
import { getStatTrainingSpendPatch } from "@/deltas/train";
import { REGEN_SECONDS } from "@/drizzle/constants";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { userDeltaResponseSchema } from "@/validators/userCache";

const key = [["profile", "getUser"], { type: "query" }];
const regenAt = new Date("2026-01-01T00:00:00Z");

/** Observe stat training through the shared profile cache binding, counting profile reads. */
const setup = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const initial: UserCache = {
    userData: {
      userId: "trainee",
      curEnergy: 40,
      maxEnergy: 100,
      regenAt,
    } as NonNullable<UserWithRelations>,
    notifications: [],
  };
  client.setQueryData(key, initial);
  let reads = 0;
  const observer = new QueryObserver(client, {
    queryKey: key,
    staleTime: Infinity,
    queryFn: async () => {
      reads++;
      return initial;
    },
  });
  const unsubscribe = observer.subscribe(() => {});
  return {
    client,
    reads: () => reads,
    value: () => client.getQueryData<UserCache>(key)?.userData,
    close: () => {
      unsubscribe();
      client.clear();
    },
  };
};

it("spends the requested Energy from the settled balance at the last whole tick", () => {
  expect(
    getStatTrainingSpendPatch({ available: 70.5, requested: 30, regenAt, ticks: 3 }),
  ).toEqual({
    curEnergy: 40.5,
    regenAt: new Date(regenAt.getTime() + 3 * REGEN_SECONDS * 1000),
  });
  expect(
    getStatTrainingSpendPatch({ available: 12, requested: 30, regenAt, ticks: 0 }),
  ).toEqual({ curEnergy: 0, regenAt });
});

it("replaces the projected spend with the confirmed patch without a profile read", async () => {
  const test = setup();
  try {
    await updateUserCache(
      test.client,
      key,
      getStatTrainingSpendPatch({ available: 40, requested: 30, regenAt, ticks: 0 }),
    );
    expect(test.value()?.curEnergy).toBe(10);
    const revision = prepareUserUpdate(test.client, key);
    const response = userDeltaResponseSchema.parse({
      success: true,
      message: "ok",
      userPatch: { curEnergy: 12, regenAt },
    });
    await updateUserCache(test.client, key, response, { revision });
    expect(test.reads()).toBe(0);
    expect(test.value()?.curEnergy).toBe(12);
  } finally {
    test.close();
  }
});

it("restores the projected spend when training is rejected", async () => {
  const test = setup();
  try {
    await updateUserCache(
      test.client,
      key,
      getStatTrainingSpendPatch({ available: 40, requested: 30, regenAt, ticks: 0 }),
    );
    const revision = prepareUserUpdate(test.client, key);
    await updateUserCache(
      test.client,
      key,
      { curEnergy: 40, regenAt },
      { revision, refetch: false },
    );
    expect(test.reads()).toBe(0);
    expect(test.value()?.curEnergy).toBe(40);
  } finally {
    test.close();
  }
});
