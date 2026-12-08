import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { UserCache } from "@/deltas/profile";
import { useStatTrainingCacheUpdate } from "@/hooks/useStatTrainingCacheUpdate";
import type { useUserInfo } from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import {
  statTrainingUser,
  trainingNow,
  trainingRegenAt,
  trainingTimeDiff,
} from "../setup/statTraining";
import { mockUserContextValue } from "../setup/userContext";

const key = [["profile", "getUser"], { type: "query" }];
const clients: QueryClient[] = [];
const stops: (() => void)[] = [];
beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(trainingNow + trainingTimeDiff);
});
afterEach(() => {
  cleanup();
  stops.splice(0).forEach((stop) => stop());
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

/** Exercise production prepare/reconcile/rollback through the revision-guarded profile cache. */
const setup = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const user = statTrainingUser();
  const initial: UserCache = { userData: user, notifications: [] };
  client.setQueryData(key, initial);
  const recoveredFrom: unknown[] = [];
  const read = vi.fn(async () => {
    recoveredFrom.push(client.getQueryData<UserCache>(key)?.userData);
    return initial;
  });
  stops.push(
    new QueryObserver(client, {
      queryKey: key,
      staleTime: Infinity,
      queryFn: read,
    }).subscribe(() => {}),
  );
  mockUserContextValue({
    data: user,
    timeDiff: trainingTimeDiff,
    prepareUserUpdate: () => prepareUserUpdate(client, key),
    updateUser: ((patch, options) =>
      updateUserCache(client, key, patch, options)) as ReturnType<
      typeof useUserInfo
    >["updateUser"],
  });
  const view = renderHook(() => useStatTrainingCacheUpdate());
  const value = () => client.getQueryData<UserCache>(key)?.userData;
  return { client, user, read, view, value, recoveredFrom };
};

it.each(["rejection", "transport"] as const)(
  "restores every settled pool and its clock after %s failure",
  async (failure) => {
    const test = setup();
    let context: Awaited<
      ReturnType<typeof test.view.result.current.prepareStatTraining>
    >;
    await act(async () => {
      context = await test.view.result.current.prepareStatTraining(test.user, 30);
    });
    expect(test.value()).toMatchObject({
      curHealth: 61,
      curChakra: 100,
      curStamina: 46,
      curEnergy: 51,
    });
    await act(async () => {
      if (failure === "transport")
        await test.view.result.current.rollbackStatTraining(context);
      else
        await test.view.result.current.updateStatTraining(
          { success: false, message: "Training unavailable" } as never,
          context,
        );
    });
    expect(test.value()).toEqual(test.user);
    expect(test.value()?.regenAt).toEqual(trainingRegenAt);
    expect(test.read).toHaveBeenCalledTimes(failure === "rejection" ? 1 : 0);
    if (failure === "rejection") expect(test.recoveredFrom).toEqual([test.user]);
  },
);

it("replaces projected pools with capped confirmed balances without a profile read", async () => {
  const test = setup();
  const context = await test.view.result.current.prepareStatTraining(test.user, 30);
  // Stat caps spend less than requested, and committed recovery can change pool capacities.
  const userPatch = {
    curHealth: 55,
    maxHealth: 55,
    curChakra: 90,
    maxChakra: 90,
    curStamina: 40,
    maxStamina: 40,
    curEnergy: 76,
    maxEnergy: 80,
    regenAt: new Date(trainingNow),
  };
  await test.view.result.current.updateStatTraining(
    { success: true, message: "Trained", userPatch } as never,
    context,
  );
  expect(test.value()).toMatchObject(userPatch);
  expect(test.read).not.toHaveBeenCalled();
});

it("does not roll back a newer profile revision", async () => {
  const test = setup();
  const context = await test.view.result.current.prepareStatTraining(test.user, 30);
  const newer = {
    ...test.user,
    curHealth: 9,
    curEnergy: 7,
    regenAt: new Date(trainingNow),
  };
  test.client.setQueryData(key, { userData: newer, notifications: [] });
  await test.view.result.current.rollbackStatTraining(context);
  expect(test.value()).toEqual(newer);
  expect(test.read).not.toHaveBeenCalled();
});
