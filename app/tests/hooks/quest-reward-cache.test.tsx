import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  InfiniteQueryObserver,
  QueryClient,
  QueryClientProvider,
  QueryObserver,
} from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createTRPCReact, getQueryKey } from "@trpc/react-query";
import type { ReactNode } from "react";
import type { AppRouter } from "@/api/root";
import * as appClient from "@/app/_trpc/client";
import { getQuestRewardCacheUpdate } from "@/deltas/quests";
import { useQuestRewardCacheUpdate } from "@/hooks/useQuestRewardCacheUpdate";
import { PostProcessedRewardSchema } from "@/validators/rewards";
import { deferred } from "../setup/deferred";

const api = createTRPCReact<AppRouter>();
const clients: QueryClient[] = [];
const stops: (() => void)[] = [];
beforeEach(() =>
  Object.assign(vi.spyOn(appClient, "api" as never), {
    profile: api.profile,
    farming: api.farming,
    quests: api.quests,
    item: api.item,
    useUtils: api.useUtils,
  }),
);
afterEach(() => {
  cleanup();
  stops.splice(0).forEach((stop) => stop());
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

/** Observe the actual feature keys to count server recovery requested by the hook. */
const setup = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  clients.push(client);
  const before = { previousCompletes: 0, periodCompletes: 0, periodStartAt: null };
  const current = {
    candidates: [{ id: "quest", previousAttempts: 0, ...before }],
    raidProgress: [],
    raidRewards: [],
  };
  const keys = [
    getQueryKey(api.profile.getDashboard, undefined, "query"),
    getQueryKey(api.quests.missionHall, { villageId: "leaf", level: 50 }, "query"),
    getQueryKey(api.quests.specificQuests, { questType: "story", level: 50 }, "query"),
    getQueryKey(api.quests.getQuestHistory, { limit: 10 }, "query"),
    getQueryKey(api.quests.allianceBuilding, { level: 50 }, "query"),
    getQueryKey(api.quests.upcomingQuests, { questType: "battlepyramid" }, "query"),
    getQueryKey(api.item.getUserItems, undefined, "query"),
    getQueryKey(api.item.getUserItemsWithVariants, undefined, "query"),
  ];
  const reads = keys.map((queryKey, i) => {
    const value = i === 0 ? current : [];
    client.setQueryData(queryKey, value);
    const queryFn = vi.fn(async () => value);
    stops.push(new QueryObserver(client, { queryKey, queryFn }).subscribe(() => {}));
    return queryFn;
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <api.Provider client={api.createClient({ links: [] })} queryClient={client}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </api.Provider>
  );
  const view = renderHook(useQuestRewardCacheUpdate, { wrapper });
  const update = getQuestRewardCacheUpdate(
    { questId: "quest", ...before, quest: { retryDelay: "none" } },
    null,
    PostProcessedRewardSchema.parse({}),
    false,
  );
  return {
    client,
    keys,
    current,
    reads,
    view,
    result: {
      success: true,
      message: "Progress",
      rewards: PostProcessedRewardSchema.parse({}),
      questCacheUpdate: update,
    },
  };
};

it("keeps reward-free objective progress local without discovery/history reads", async () => {
  const test = setup();
  const snapshot = test.view.result.current.prepareQuestRewardUpdate();
  await act(async () =>
    test.view.result.current.updateQuestRewards(test.result, snapshot, true),
  );
  test.reads.forEach((read) => expect(read).not.toHaveBeenCalled());
  expect(test.client.getQueryData(test.keys[0]!)).toEqual(test.current);
});

it("patches confirmed completion counters while retaining list-membership refreshes", async () => {
  const test = setup();
  test.result.questCacheUpdate = {
    ...test.result.questCacheUpdate,
    after: { ...test.result.questCacheUpdate.after, previousCompletes: 1 },
    discoveryUnchanged: false,
  };
  await act(async () =>
    test.view.result.current.updateQuestRewards(
      test.result,
      test.view.result.current.prepareQuestRewardUpdate(),
      true,
    ),
  );
  expect(test.reads[0]).not.toHaveBeenCalled();
  test.reads.slice(1, 6).forEach((read) => expect(read).toHaveBeenCalledTimes(1));
  test.reads.slice(6).forEach((read) => expect(read).not.toHaveBeenCalled());
  expect(
    test.client.getQueryData<{ candidates: { previousCompletes: number }[] }>(
      test.keys[0]!,
    )?.candidates[0]?.previousCompletes,
  ).toBe(1);
});

it.each(["item", "hunter items", "gathering items", "missing rewards"] as const)(
  "refreshes both inventories after an accepted profile projection with %s",
  async (reward) => {
    const test = setup();
    const inventory = [{ id: "quest-gift" }];
    test.reads
      .slice(6)
      .forEach((read) => read.mockResolvedValueOnce(inventory as never));
    const rewards =
      reward === "missing rewards"
        ? undefined
        : PostProcessedRewardSchema.parse({
            reward_items: reward === "item" ? ["Quest gift"] : [],
            reward_hunter_items: reward === "hunter items",
            reward_gathering_items: reward === "gathering items",
          });
    await act(async () =>
      test.view.result.current.updateQuestRewards(
        { ...test.result, rewards },
        test.view.result.current.prepareQuestRewardUpdate(),
        true,
      ),
    );
    test.reads.slice(0, 6).forEach((read) => expect(read).not.toHaveBeenCalled());
    test.reads.slice(6).forEach((read) => expect(read).toHaveBeenCalledTimes(1));
    test.keys
      .slice(6)
      .forEach((key) => expect(test.client.getQueryData(key)).toEqual(inventory));
  },
);

it.each(["profile recovery", "missing projection", "rejected claim"])(
  "preserves full fan-out after %s",
  async (reason) => {
    const test = setup();
    const result = {
      ...test.result,
      success: reason !== "rejected claim",
      questCacheUpdate:
        reason === "missing projection" ? undefined : test.result.questCacheUpdate,
    };
    await act(async () =>
      test.view.result.current.updateQuestRewards(
        result,
        test.view.result.current.prepareQuestRewardUpdate(),
        reason !== "profile recovery",
      ),
    );
    test.reads.forEach((read) => expect(read).toHaveBeenCalledTimes(1));
  },
);

it("refreshes cached history and related views after a lost claim response", async () => {
  const { client, view, reads } = setup();
  const history = getQueryKey(api.quests.getQuestHistory, { limit: 10 }, "infinite");
  const choices = getQueryKey(api.quests.getPendingRewardChoices, undefined, "query");
  client.setQueryData(choices, []);
  client.setQueryData(history, {
    pages: [{ data: [{ questId: "quest", completed: 0 }] }],
    pageParams: [undefined],
  });
  const snapshot = view.result.current.prepareQuestRewardUpdate();
  await act(async () => {
    await view.result.current.updateQuestRewards(undefined, snapshot, false);
  });
  expect(client.getQueryState(history)?.isInvalidated).toBe(true);
  expect(client.getQueryState(choices)?.isInvalidated).toBe(true);
  reads.forEach((read) => expect(read).toHaveBeenCalledTimes(1));
});

it("restarts history and reward choice reads opened during a claim whose reply is lost", async () => {
  const { client, view, reads } = setup();
  const snapshot = view.result.current.prepareQuestRewardUpdate();
  const pending = deferred();
  for (const read of reads) {
    read.mockImplementationOnce(async () => {
      await pending.promise;
      return [];
    });
  }
  const firstReads = client.resetQueries();
  const offer = { choiceId: "offer" };
  const choices = getQueryKey(api.quests.getPendingRewardChoices, undefined, "query");
  const readChoices = vi.fn(async () => [offer]);
  readChoices.mockImplementationOnce(async () => {
    await pending.promise;
    return [];
  });
  stops.push(
    new QueryObserver(client, { queryKey: choices, queryFn: readChoices }).subscribe(
      () => {},
    ),
  );
  expect(readChoices).toHaveBeenCalledTimes(1);
  const queryFn = vi.fn(async () => ({ data: [{ questId: "quest", completed: 1 }] }));
  queryFn.mockImplementationOnce(async () => {
    await pending.promise;
    return { data: [{ questId: "quest", completed: 0 }] };
  });
  const observer = new InfiniteQueryObserver(client, {
    queryKey: getQueryKey(api.quests.getQuestHistory, { limit: 10 }, "infinite"),
    queryFn,
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
  });
  stops.push(observer.subscribe(() => {}));
  expect(queryFn).toHaveBeenCalledTimes(1);
  await act(async () => {
    const recovery = view.result.current.updateQuestRewards(undefined, snapshot, false);
    pending.resolve();
    await Promise.all([firstReads, recovery]);
  });
  reads.forEach((read) => expect(read).toHaveBeenCalledTimes(2));
  expect(readChoices).toHaveBeenCalledTimes(2);
  expect(client.getQueryData(choices)).toEqual([offer]);
  expect(queryFn).toHaveBeenCalledTimes(2);
  expect(observer.getCurrentResult().data?.pages).toEqual([
    { data: [{ questId: "quest", completed: 1 }] },
  ]);
});

it.each(["revision", "counter"])(
  "recovers a mismatching dashboard %s",
  async (mismatch) => {
    const test = setup();
    const snapshot = test.view.result.current.prepareQuestRewardUpdate();
    if (mismatch === "revision") test.client.setQueryData(test.keys[0]!, test.current);
    else test.result.questCacheUpdate.before.previousCompletes = 99;
    await act(async () =>
      test.view.result.current.updateQuestRewards(test.result, snapshot, true),
    );
    expect(test.reads[0]).toHaveBeenCalledTimes(1);
  },
);

it("refreshes the mounted farm only for a supply grant or an uncertain lesson response", async () => {
  const { client, view, result } = setup();
  const key = getQueryKey(api.farming.getFarmState, undefined, "query");
  const profile = getQueryKey(api.profile.getUser, undefined, "query");
  client.setQueryData(profile, {
    userData: {
      userQuests: [
        {
          questId: "farm",
          quest: {
            questType: "starter",
            content: { objectives: [{ task: "seeds_planted" }] },
          },
        },
      ],
    },
  });
  client.setQueryData(key, {});
  const queryFn = vi.fn(async () => ({}));
  stops.push(new QueryObserver(client, { queryKey: key, queryFn }).subscribe(() => {}));
  const snapshot = view.result.current.prepareQuestRewardUpdate("farm");
  client.removeQueries({ queryKey: profile });
  const update = view.result.current.updateQuestRewards;
  await act(async () => update(result, snapshot, true));
  expect(queryFn).not.toHaveBeenCalled();
  await act(async () =>
    update(
      {
        ...result,
        rewards: PostProcessedRewardSchema.parse({ reward_items: ["Seed"] }),
      },
      snapshot,
      true,
    ),
  );
  expect(queryFn).toHaveBeenCalledTimes(1);
  await act(async () => update(result, snapshot, false));
  expect(queryFn).toHaveBeenCalledTimes(2);
  const sector = getQueryKey(api.gathering.sources, { sector: 301 }, "query");
  client.setQueryData(sector, []);
  await act(async () => {
    await view.result.current.updateQuestRewards(undefined, snapshot, false);
  });
  expect(client.getQueryData(sector)).toEqual([]);
  expect(queryFn).toHaveBeenCalledTimes(3);
});

it("restores gathering sites after a closed contract or an uncertain claim", async () => {
  const { client, view, result } = setup();
  const key = getQueryKey(api.gathering.sources, { sector: 301 }, "query");
  const profile = getQueryKey(api.profile.getUser, undefined, "query");
  client.setQueryData(profile, {
    userData: {
      userQuests: [
        {
          questId: "ore",
          quest: { questType: "gathering", content: { objectives: [] } },
        },
      ],
    },
  });
  client.setQueryData(key, []);
  const snapshot = view.result.current.prepareQuestRewardUpdate("ore");
  client.removeQueries({ queryKey: profile });
  const update = view.result.current.updateQuestRewards;
  await act(async () =>
    update(
      { ...result, resolved: true },
      view.result.current.prepareQuestRewardUpdate(),
      true,
    ),
  );
  expect(client.getQueryData(key)).toEqual([]);
  await act(async () => update({ ...result, resolved: false }, snapshot, true));
  expect(client.getQueryData(key)).toEqual([]);
  await act(async () => update({ ...result, resolved: true }, snapshot, true));
  expect(client.getQueryData(key)).toBeUndefined();
  client.setQueryData(key, []);
  await act(async () => {
    await view.result.current.updateQuestRewards(undefined, snapshot, false);
  });
  expect(client.getQueryData(key)).toBeUndefined();
});
