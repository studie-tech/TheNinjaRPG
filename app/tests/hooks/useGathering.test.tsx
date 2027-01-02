import { afterEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { PropsWithChildren } from "react";
import * as appClient from "@/app/_trpc/client";
import {
  GATHERING_REQUIRED_EXP,
  HUNTING_REQUIRED_EXP,
  MEDNIN_REQUIRED_EXP,
  SAGE_MASTERY_REQUIRED_EXP,
} from "@/drizzle/constants";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { type FieldSite, useFieldSites, useGathering } from "@/hooks/useGathering";
import { AutomaticLevelUp } from "@/layout/AutomaticLevelUp";
import { AUTO_WAKE_MESSAGE } from "@/libs/actionReadiness";
import { getMapContentRefresh } from "@/libs/mapLocations";
import { calcLevelRequirements } from "@/libs/profile";
import * as toast from "@/libs/toast";
import { deferred } from "../setup/deferred";
import { readSource, runInScope, sliceCall } from "../setup/sourceSlice";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const sitesKey = (sector: number) =>
  getQueryKey(testApi.gathering.sources, { sector }, "query");
const site: FieldSite = {
  questId: "mine",
  mapId: "map",
  revision: 1,
  generation: 1,
  sector: 301,
  x: 2,
  y: 1,
  seconds: 12,
  timer: undefined,
  appearance: {
    name: "Ore",
    kind: "ore",
    habitat: "rock",
    color: "#fff",
    accent: "#eef",
  },
};
const contract = {
  id: "receipt",
  questId: site.questId,
  questType: "gathering",
  startedAt: new Date(100),
};
let cache: QueryClient;
afterEach(() => {
  cleanup();
  cache.clear();
  vi.restoreAllMocks();
});

const observeFieldMap = async () => {
  Object.assign(vi.spyOn(appClient, "api" as never), {
    gathering: testApi.gathering,
    useUtils: testApi.useUtils,
  });
  cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  cache.setQueryData(sitesKey(302), [site], { updatedAt: 1 });
  const read = vi.fn(() => [] as FieldSite[]);
  const client = fakeTrpcClient(read);
  const field = renderHook(
    (enabled) => ({
      ...useFieldSites(site.sector, enabled),
      utils: testApi.useUtils(),
    }),
    {
      initialProps: true,
      wrapper: ({ children }) => (
        <TrpcTestProviders client={client} queryClient={cache}>
          {children}
        </TrpcTestProviders>
      ),
    },
  );
  // Exercise the map's event handler without mounting the WebGL scene.
  const bind = vi.fn();
  runInScope(
    sliceCall(
      readSource("layout/Sector.tsx"),
      /useEffect\(\(\) => \{\s*if \(!pusher\) return;\s*const channel = pusher.subscribe\("map-content"/,
    ),
    {
      useEffect: (run: () => void) => run(),
      pusher: { subscribe: () => ({ bind }) },
      userRef: { current: { userQuests: [] } },
      utils: field.result.current.utils,
      contentHandlers: {
        current: {
          updatePublicLocations: vi.fn(),
          recoverPublicLocations: vi.fn(),
          recoverDungeonEntrances: vi.fn(),
        },
      },
      getMapContentRefresh,
      resetFieldSites,
    },
  );
  const update = bind.mock.calls.find(([name]) => name === "updated")![1];
  const subscribed = bind.mock.calls.find(
    ([name]) => name === "pusher:subscription_succeeded",
  )![1];
  await waitFor(() => expect(field.result.current.fieldSites).toEqual([]));
  return { field, read, update, subscribed };
};

it("recovers publications missed during a slow initial map subscription", async () => {
  const { field, read, subscribed } = await observeFieldMap();
  read.mockReturnValue([site]);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
  act(() => subscribed());
  await waitFor(() => expect(field.result.current.fieldSites).toEqual([site]));
  expect(read).toHaveBeenCalledTimes(2);
});

it("recovers missed deposits even after a recent read and defers inactive sectors", async () => {
  const { field, read, subscribed } = await observeFieldMap();
  act(() => subscribed());
  expect(read).toHaveBeenCalledTimes(1);
  expect(cache.getQueryState(sitesKey(302))?.isInvalidated).toBe(true);
  read.mockReturnValue([site]);
  act(() => subscribed());
  await waitFor(() => expect(field.result.current.fieldSites).toEqual([site]));
  expect(read).toHaveBeenCalledTimes(2);
  expect(cache.getQueryData(sitesKey(302))).toBeUndefined();
  field.rerender(false);
  read.mockReturnValue([]);
  act(() => subscribed());
  expect(read).toHaveBeenCalledTimes(2);
  field.rerender(true);
  await waitFor(() => expect(field.result.current.fieldSites).toEqual([]));
  expect(read).toHaveBeenCalledTimes(3);
});

it("discovers deposits published on an empty map and defers hidden reads until return", async () => {
  const { field, read, update } = await observeFieldMap();
  const edit = { kind: "quest", questId: site.questId, revision: Date.now() };
  read.mockReturnValue([site]);
  act(() => update({ ...edit, affectsGathering: false }));
  expect(read).toHaveBeenCalledTimes(1);
  act(() => update(edit));
  await waitFor(() => expect(field.result.current.fieldSites).toEqual([site]));
  expect(cache.getQueryData(sitesKey(302))).toBeUndefined();
  field.rerender(false);
  read.mockReturnValue([]);
  act(() => update({ ...edit, affectsGathering: true }));
  expect(read).toHaveBeenCalledTimes(2);
  field.rerender(true);
  await waitFor(() => expect(field.result.current.fieldSites).toEqual([]));
  expect(read).toHaveBeenCalledTimes(3);
});

it("expires cached deposits at server midnight without a profile change", () => {
  vi.useFakeTimers();
  const timeDiff = 60_000;
  let now = Date.UTC(2026, 9, 20, 23, 59, 58) + timeDiff;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const data = {
    userId: "miner",
    occupation: "GATHERING",
    completedQuests: [],
    status: "BATTLE",
  };
  mockUserContextValue({ data, userId: data.userId, isSignedIn: true, timeDiff });
  Object.assign(vi.spyOn(appClient, "api" as never), { useUtils: testApi.useUtils });
  cache = new QueryClient();
  cache.setQueryData(sitesKey(301), []);
  cache.setQueryData(sitesKey(302), [site]);
  const read = vi.fn();
  try {
    render(
      <TrpcTestProviders client={fakeTrpcClient(read)} queryClient={cache}>
        <AutomaticLevelUp />
      </TrpcTestProviders>,
    );
    expect(cache.getQueryData(sitesKey(301))).toEqual([]);
    now += 3000;
    act(() => vi.advanceTimersByTime(3000));
    expect(cache.getQueryData(sitesKey(301))).toBeUndefined();
    expect(cache.getQueryData(sitesKey(302))).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

const harvest = async (
  action: "start" | "cancel" | "finish",
  outcome:
    | "paid"
    | "promoted"
    | "stale"
    | "lost"
    | "early"
    | "craft"
    | "rejectedCraft"
    | "rejectedTraining"
    | "timer"
    | "reopen"
    | "resume"
    | "staleResume",
  waking = false,
) => {
  Object.assign(vi.spyOn(appClient, "api" as never), {
    gathering: testApi.gathering,
    profile: testApi.profile,
    item: testApi.item,
    useUtils: testApi.useUtils,
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  const data = {
    userId: "miner",
    occupation: "GATHERING",
    gatheringExperience: 0,
    completedQuests: [],
    level: 1,
    rank: "GENIN",
    experience: 0,
    status: waking ? "ASLEEP" : "AWAKE",
    autoWakeUp: true,
    sector: 301,
    longitude: 2,
    latitude: 1,
  };
  const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
  const updateUser = vi.fn(async () => {
    if (outcome === "promoted") {
      data.gatheringExperience = GATHERING_REQUIRED_EXP["C RANK"];
      cache.setQueryData(profileKey, { userData: { ...data } });
    }
    if (outcome === "timer" || outcome === "resume") {
      // The receipt stays on the profile even when the timer is cancelled.
      Object.assign(data, {
        userQuests: [contract],
        questData: [
          {
            id: site.questId,
            fieldWork: {
              historyId: contract.id,
              startedAt: contract.startedAt.getTime(),
            },
          },
        ],
      });
    }
    return outcome === "timer" || outcome === "resume" || outcome === "reopen";
  });
  mockUserContextValue({
    userId: data.userId,
    isSignedIn: true,
    data,
    prepareUserUpdate: () => 3,
    updateUser,
  });
  cache = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  cache.setQueryData(profileKey, { userData: { ...data } });
  cache.setQueryData(sitesKey(301), [site]);
  cache.setQueryData(sitesKey(302), [{ ...site, sector: 302 }]);
  cache.setQueryData(sitesKey(303), []);
  const pins = getQueryKey(testApi.gathering.pinOptions, { sector: 301 }, "query");
  cache.setQueryData(pins, ["staff"]);
  const pending = deferred<FieldSite[]>();
  const late = cache
    .fetchQuery({ queryKey: sitesKey(304), queryFn: () => pending.promise })
    .catch(() => undefined);
  const starter = { level: data.level, questType: "starter" } as const;
  const history = getQueryKey(
    testApi.quests.getQuestHistory,
    { limit: 10 },
    "infinite",
  );
  const historyPage = (completed: number) => ({
    data: [{ questId: site.questId, completed }],
  });
  // A repeat start can reopen a completed attempt already cached in the Logbook.
  const resume = outcome === "resume" || outcome === "staleResume";
  if (action === "start")
    cache.setQueryData(history, {
      pages: [historyPage(resume ? 0 : 1)],
      pageParams: [undefined],
    });
  const firstQuestReads = deferred();
  const crafted = outcome === "craft" || outcome === "rejectedCraft";
  const rejectedSettlement =
    outcome === "rejectedCraft" || outcome === "rejectedTraining";
  cache.setQueryData(
    getQueryKey(testApi.item.getUserItemsWithVariants, undefined, "query"),
    [],
  );
  // Travel can still be waiting for its first inventory read when the harvest settles.
  const inventory = getQueryKey(testApi.item.getUserItems, undefined, "query");
  const firstRead = deferred<string[]>();
  let variantReads = 0;
  let inventoryReads = 0;
  let listingReads = 0;
  let historyReads = 0;
  let dashboardReads = 0;
  const reads: number[] = [];
  const client = fakeTrpcClient((path, input) => {
    if (path === "item.getUserItems")
      return ++inventoryReads === 1 ? firstRead.promise : ["fresh"];
    if (path === "item.getUserItemsWithVariants") {
      variantReads++;
      return [];
    }
    if (path === "quests.specificQuests")
      return ++listingReads === 1 ? firstQuestReads.promise.then(() => []) : [];
    if (path === "profile.getDashboard")
      return ++dashboardReads === 1 ? firstQuestReads.promise.then(() => ({})) : {};
    if (path === "quests.getQuestHistory")
      return ++historyReads === 1 && action !== "start"
        ? firstQuestReads.promise.then(() => historyPage(0))
        : historyPage(action === "finish" ? 1 : 0);
    if (path === "gathering.sources") {
      reads.push((input as { sector: number }).sector);
      return [];
    }
    if (path !== "gathering.work") throw Error(path);
    if (outcome === "lost") throw Error("No response");
    return {
      success: outcome !== "early" && !rejectedSettlement,
      itemsChanged: crafted,
      requiresUserRefresh: rejectedSettlement,
      message: "Ore",
      bonusUnits: 1,
      resumedTimerOnly: resume,
      reopenedPrerequisite: outcome === "reopen",
      promotedTo: outcome === "promoted" || outcome === "stale" ? "C RANK" : undefined,
      ...(waking
        ? {
            actionNotice: AUTO_WAKE_MESSAGE,
            userRecovery: { userId: "miner", activity: { status: "AWAKE" } },
          }
        : {}),
      timer:
        action === "start" ? { id: "timer", start: 0, deadline: 12000 } : undefined,
    };
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={client} queryClient={cache}>
      {children}
    </TrpcTestProviders>
  );
  const view = render(<AutomaticLevelUp />, { wrapper });
  const { result } = renderHook(
    () => {
      testApi.item.getUserItems.useQuery();
      testApi.item.getUserItemsWithVariants.useQuery();
      testApi.quests.specificQuests.useQuery(starter);
      testApi.profile.getDashboard.useQuery();
      testApi.quests.getQuestHistory.useInfiniteQuery(
        { limit: 10 },
        {
          getNextPageParam: (lastPage) => lastPage.nextCursor,
        },
      );
      const { data } = testApi.gathering.sources.useQuery({ sector: 301 });
      return useGathering(301, data ?? []);
    },
    { wrapper },
  );
  expect(result.current.near?.at).toBe(true);
  const initial = { historyReads, dashboardReads, listingReads };
  act(() => result.current.interact(site, action));
  // Release the pre-mutation snapshots after reconciliation starts.
  if (outcome !== "early") await waitFor(() => expect(updateUser).toHaveBeenCalled());
  firstQuestReads.resolve();
  await waitFor(() =>
    expect(cache.getMutationCache().getAll()[0]?.state.status).toBe(
      outcome === "lost" ? "error" : "success",
    ),
  );
  pending.resolve([site]);
  await late;
  expect(cache.getQueryData(pins)).toEqual(["staff"]);
  const paid = action === "finish" && outcome !== "early" && !rejectedSettlement;
  const reopened = action === "start" && !resume;
  expect(dashboardReads - initial.dashboardReads).toBe(paid ? 1 : 0);
  expect(historyReads - initial.historyReads).toBe(paid || reopened ? 1 : 0);
  if (paid || reopened)
    expect(cache.getQueryData(history)).toMatchObject({
      pages: [historyPage(paid ? 1 : 0)],
    });
  const changed = crafted || paid || outcome === "lost";
  firstRead.resolve(["original"]);
  await waitFor(() =>
    expect(cache.getQueryData(inventory)).toEqual([changed ? "fresh" : "original"]),
  );
  expect(inventoryReads).toBe(changed ? 2 : 1);
  expect(variantReads).toBe(changed ? 1 : 0);
  if (rejectedSettlement || outcome === "lost")
    expect(updateUser).toHaveBeenCalledWith(undefined, { revision: 3 });
  if (outcome === "early") expect(updateUser).not.toHaveBeenCalled();
  if (waking) {
    expect(updateUser).toHaveBeenCalledTimes(action === "finish" ? 2 : 1);
    expect(updateUser).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ actionNotice: AUTO_WAKE_MESSAGE }),
      { revision: 3 },
    );
    if (action === "finish")
      expect(updateUser).toHaveBeenLastCalledWith(undefined, { revision: 3 });
    expect(toast.showMutationToast).toHaveBeenCalledTimes(1);
    expect(toast.showMutationToast).toHaveBeenCalledWith(
      expect.objectContaining(
        action === "finish"
          ? { message: "Ore (includes 1 bonus).", actionNotice: AUTO_WAKE_MESSAGE }
          : { message: AUTO_WAKE_MESSAGE },
      ),
    );
  }
  // Let the shell observe the reconciled profile after the mutation has settled.
  view.rerender(<AutomaticLevelUp />);
  return { reads, listingReads: listingReads - initial.listingReads };
};

it.each(["paid", "lost", "promoted", "stale"] as const)(
  "rechecks the active map once and retires other sectors on a %s harvest receipt",
  async (outcome) => {
    expect(await harvest("finish", outcome)).toEqual({ reads: [301], listingReads: 1 });
    await waitFor(() => expect(cache.getQueryData(sitesKey(301))).toEqual([]));
    for (const sector of [302, 303, 304])
      expect(cache.getQueryData(sitesKey(sector))).toBeUndefined();
  },
);

it.each(["reopen", "lost"] as const)(
  "refreshes dependent deposits on a repeat start (%s)",
  async (outcome) => {
    expect(await harvest("start", outcome)).toEqual({ reads: [301], listingReads: 1 });
    expect(cache.getQueryData(sitesKey(302))).toBeUndefined();
    expect(cache.getQueryData(sitesKey(304))).toBeUndefined();
  },
);

it.each(["craft", "rejectedCraft", "rejectedTraining", "lost"] as const)(
  "reconciles passive changes on cancel without refreshing quest listings (%s)",
  async (outcome) => {
    expect(await harvest("cancel", outcome)).toEqual({
      reads: outcome === "craft" ? [] : [301],
      listingReads: 0,
    });
  },
);

it.each(["resume", "staleResume"] as const)(
  "keeps the mounted Academy listing only for an applied timer update (%s)",
  async (outcome) => {
    expect(await harvest("start", outcome)).toEqual({
      reads: [],
      listingReads: outcome === "resume" ? 0 : 1,
    });
    expect(cache.getQueryData(sitesKey(301))).toMatchObject([
      { timer: { id: "timer" } },
    ]);
  },
);

it.each(["start", "cancel", "finish"] as const)(
  "retains other sectors after %s without a harvest",
  async (action) => {
    expect(await harvest(action, action === "finish" ? "early" : "timer")).toEqual({
      reads: action === "finish" ? [301] : [],
      listingReads: action === "start" ? 1 : 0,
    });
    expect(cache.getQueryData(sitesKey(302))).toEqual([{ ...site, sector: 302 }]);
    expect(cache.getQueryData(sitesKey(303))).toEqual([]);
    expect(cache.getQueryData(sitesKey(304))).toEqual([site]);
  },
);

it.each(["start", "finish"] as const)(
  "shows one wake notice on %s and reconciles the profile only for unknown grants",
  async (action) => {
    const paid = action === "finish";
    expect(await harvest(action, paid ? "paid" : "timer", true)).toEqual({
      reads: paid ? [301] : [],
      listingReads: 1,
    });
  },
);

it.each([
  { userQuests: [contract] },
  { level: 3 },
  { rank: "CHUNIN" },
  { occupation: "HUNTER", rank: "CHUNIN" },
  { villageId: "home" },
  { isOutlaw: true },
  { bloodlineId: "bloodline" },
  { sageModeId: "other" },
  { sageMasteryExperience: SAGE_MASTERY_REQUIRED_EXP.ADEPT },
  { medicalExperience: MEDNIN_REQUIRED_EXP.APPRENTICE },
  { huntingExperience: HUNTING_REQUIRED_EXP["C RANK"] },
  { farmingExperience: calcLevelRequirements(1) },
  { ninjutsuMastery: 1 },
  { masteryRanks: { ninjutsuMastery: "NOVICE" } },
  { gatheringExperience: GATHERING_REQUIRED_EXP["C RANK"] },
  { completedQuests: [{ questId: "intro", questType: "story", completed: 1 }] },
])(
  "refreshes only the observed field when a gatherer's confirmed eligibility changes (%o)",
  async (change) => {
    const data = {
      userId: "miner",
      occupation: "GATHERING",
      gatheringExperience: 0,
      completedQuests: [
        { questId: "intro", questType: "story", completed: 0, previousCompletes: 1 },
      ],
      level: 1,
      rank: "GENIN",
      villageId: "outlaws",
      isOutlaw: false,
      sageModeId: "sage",
      sageMasteryExperience: 0,
      medicalExperience: 0,
      huntingExperience: 0,
      farmingExperience: 0,
      ninjutsuMastery: 0,
      masteryRanks: {},
      experience: 0,
      status: "AWAKE",
    };
    mockUserContextValue(() => ({ data, userId: data.userId, isSignedIn: true }));
    Object.assign(vi.spyOn(appClient, "api" as never), {
      gathering: testApi.gathering,
      useUtils: testApi.useUtils,
    });
    cache = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    cache.setQueryData(sitesKey(301), []);
    cache.setQueryData(sitesKey(302), [site]);
    const reads: number[] = [];
    const client = fakeTrpcClient((_path, input) => {
      reads.push((input as { sector: number }).sector);
      return [site];
    });
    const wrapper = ({ children }: PropsWithChildren) => (
      <TrpcTestProviders client={client} queryClient={cache}>
        {children}
      </TrpcTestProviders>
    );
    const field = renderHook(
      () => useFieldSites(301, data.occupation === "GATHERING"),
      { wrapper },
    );
    const view = render(<AutomaticLevelUp />, { wrapper });
    data.gatheringExperience = GATHERING_REQUIRED_EXP["C RANK"] - 1;
    data.farmingExperience = calcLevelRequirements(1) - 1;
    data.huntingExperience = HUNTING_REQUIRED_EXP["C RANK"] - 1;
    data.medicalExperience = MEDNIN_REQUIRED_EXP.APPRENTICE - 1;
    data.sageMasteryExperience = SAGE_MASTERY_REQUIRED_EXP.ADEPT - 1;
    data.masteryRanks = {};
    data.completedQuests = [...data.completedQuests];
    view.rerender(<AutomaticLevelUp />);
    expect(reads).toEqual([]);
    if ("occupation" in change && change.occupation) {
      data.occupation = change.occupation;
      field.rerender();
      view.rerender(<AutomaticLevelUp />);
      expect(cache.getQueryData(sitesKey(301))).toBeUndefined();
      data.rank = change.rank;
      view.rerender(<AutomaticLevelUp />);
      expect(reads).toEqual([]);
      data.occupation = "GATHERING";
      field.rerender();
    } else {
      Object.assign(data, change);
    }
    view.rerender(<AutomaticLevelUp />);
    await waitFor(() => expect(field.result.current.fieldSites).toEqual([site]));
    expect(cache.getQueryData(sitesKey(302))).toBeUndefined();
    // Closing a Jobs contract is reconciled by the reward or abandon mutation.
    if ("userQuests" in change) Object.assign(data, { userQuests: [] });
    view.rerender(<AutomaticLevelUp />);
    expect(reads).toEqual([301]);
  },
);

it.each([
  "matching",
  "different",
  "stale",
  "unconfirmed",
  "late",
  "restarted",
] as const)(
  "recovers only uncertain gathering timers after a local walk (%s)",
  async (timing) => {
    const data = {
      sector: site.sector,
      longitude: site.x,
      latitude: site.y,
      status: "AWAKE",
    };
    mockUserContextValue({ data });
    Object.assign(vi.spyOn(appClient, "api" as never), {
      gathering: testApi.gathering,
      item: testApi.item,
      useUtils: testApi.useUtils,
    });
    cache = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    const key = sitesKey(site.sector);
    const timer = { id: "work", start: 0, deadline: 12000, bonus: 0 };
    const working = { ...site, timer };
    const pendingStart = timing === "late" || timing === "restarted";
    cache.setQueryData(key, [pendingStart ? site : working]);
    const latest =
      timing === "restarted" ? { ...site, timer: { ...timer, id: "new" } } : site;
    const read = vi.fn(() => [latest]);
    const started = deferred();
    const response = deferred();
    const client = fakeTrpcClient(async (path) => {
      if (path === "gathering.sources") return read();
      if (path !== "gathering.work") throw Error(path);
      started.resolve();
      await response.promise;
      return { success: true, timer };
    });
    const view = renderHook(
      () => {
        const field = useFieldSites(site.sector, true);
        const { interact } = useGathering(site.sector, field.fieldSites ?? []);
        return { ...field, interact };
      },
      {
        wrapper: ({ children }) => (
          <TrpcTestProviders client={client} queryClient={cache}>
            {children}
          </TrpcTestProviders>
        ),
      },
    );
    if (pendingStart) {
      act(() => view.result.current.interact(site, "start"));
      await started.promise;
    }
    const { prepareFieldUpdate, interruptFieldTimer } = view.result.current;
    const snapshot = prepareFieldUpdate?.();
    if (timing === "stale") cache.setQueryData(key, [working]);
    if (snapshot && timing !== "unconfirmed")
      await act(async () => {
        const applied = await interruptFieldTimer(
          timing === "different" ? "other" : "work",
          snapshot,
        );
        expect(applied).toBe(timing === "matching" || pendingStart);
      });
    data.longitude++;
    view.rerender();
    if (pendingStart) {
      // The player is back on the deposit before the interrupted start arrives.
      data.longitude--;
      view.rerender();
      if (timing === "restarted") cache.setQueryData(key, [latest]);
      response.resolve();
      await waitFor(() =>
        expect(cache.getMutationCache().getAll()[0]?.state.status).toBe("success"),
      );
    }
    await waitFor(() => {
      expect(view.result.current.fieldSites).toEqual([latest]);
      expect(read).toHaveBeenCalledTimes(timing === "matching" ? 0 : 1);
    });
  },
);
