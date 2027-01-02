import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import type { ReactNode } from "react";
import * as appClient from "@/app/_trpc/client";
import type { UserCache } from "@/deltas/profile";
import { useFarmController } from "@/hooks/farm-controller";
import { getFarmNotifications } from "@/libs/farming";
import { updateQueryCache } from "@/utils/queryCache";
import type * as userContext from "@/utils/UserContext";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { DecreaseFarmingTime } from "@/validators/combat";
import type {
  FarmMutationResponse,
  FarmPlotState,
  FarmStateResponse,
} from "@/validators/farming";
import { QuestTracker } from "@/validators/objectives";
import { deferred as createDeferred } from "../setup/deferred";
import { TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const clients: QueryClient[] = [];
const cleanups: (() => void)[] = [];
const plot = {
  id: "plot",
  slotIndex: 0,
  seedItemId: "seed",
  seedName: "Seed",
  cropName: "Crop",
  cropImage: "crop.webp",
  plantedAt: new Date(0),
  finishAt: new Date("2030-01-01"),
  lastWateredAt: null,
  fertilizerApplied: false,
  isReady: false,
  canWater: true,
  nextWateringAt: null,
  growthProgress: 0,
  growthStage: 1,
} satisfies FarmPlotState;
const farm = {
  farmingExperience: 0,
  farmingLevel: 1,
  farmCurrency: 100,
  farmPlotsPurchased: 0,
  farmExtractorsOwned: 0,
  totalPlots: 5,
  plots: [plot],
  shopEntries: [],
  availableSeeds: [],
  storedFertilizers: [],
  availableFertilizers: [],
  extractableCrops: [],
  sellableCrops: [],
} as unknown as FarmStateResponse;
const initial = {
  userData: {
    userId: "farmer",
    status: "ASLEEP",
    curEnergy: 10,
    farmingExperience: 0,
    farmCurrency: 100,
    farmPlotsPurchased: 0,
    farmExtractorsOwned: 0,
    questData: [],
  },
} as unknown as UserCache;
const progress = QuestTracker.parse({
  id: "farm-quest",
  goals: [{ id: "water", value: 1 }],
});
const recovered = {
  userId: "farmer",
  activity: { status: "AWAKE" as const },
  userPatch: { status: "AWAKE" as const, curEnergy: 70 },
};

beforeEach(() => {
  Object.assign(vi.spyOn(appClient, "api" as never), {
    farming: testApi.farming,
    useUtils: testApi.useUtils,
  });
});
afterEach(() => {
  cleanup();
  for (const close of cleanups.splice(0)) close();
  for (const client of clients.splice(0)) client.clear();
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Run the real controller/cache pipeline; only server transport and the profile context binding are supplied. */
const harness = (
  /** One answer to everything, or what each request waits for. */
  answer: FarmMutationResponse | Error | ((path: string) => Promise<unknown>),
  deferred = false,
  timeDiff = 0,
) => {
  const response =
    answer instanceof Error || typeof answer === "function"
      ? { success: false, message: "" }
      : answer;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(client);
  const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
  const farmKey = getQueryKey(testApi.farming.getFarmState, undefined, "query");
  client.setQueryData(
    profileKey,
    response.userRecovery
      ? initial
      : { ...initial, userData: { ...initial.userData!, status: "AWAKE" } },
  );
  client.setQueryData(farmKey, farm);
  let profileReads = 0;
  /** The profile on the server, and what a read of it waits for. */
  const server = {
    profile: {
      userData: {
        ...initial.userData!,
        status: "AWAKE",
        farmingExperience: 20,
        farmCurrency: 300,
      },
    } as UserCache,
    ready: Promise.resolve() as Promise<void>,
  };
  const observer = new QueryObserver(client, {
    queryKey: profileKey,
    staleTime: Infinity,
    queryFn: async () => {
      profileReads++;
      const { profile } = server;
      await server.ready;
      return profile;
    },
  });
  cleanups.push(observer.subscribe(() => {}));
  mockUserContextValue(
    () =>
      ({
        timeDiff,
        data: client.getQueryData<UserCache>(profileKey)?.userData,
        notifications: notifications(),
        updateNotifications: async (update) => {
          await updateQueryCache<UserCache>(client, profileKey, (old) => ({
            ...old,
            notifications: update(old.notifications) ?? old.notifications,
          }));
        },
        prepareUserUpdate: () => prepareUserUpdate(client, profileKey),
        updateUser: (result, options) =>
          updateUserCache(client, profileKey, result, options),
        refreshUser: async () => (await observer.refetch()).isSuccess,
      }) as ReturnType<typeof userContext.useRequiredUserData>,
  );
  const notifications = () => client.getQueryData<UserCache>(profileKey)?.notifications;
  let requested = false;
  const { promise: waiting, resolve: release } = createDeferred<void>();
  const requests: string[] = [];
  const trpc = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((sink) => {
            requests.push(op.path);
            if (typeof answer === "function") {
              void answer(op.path).then(
                (data) => {
                  sink.next({ result: { data } });
                  sink.complete();
                },
                (error) => sink.error(TRPCClientError.from(error)),
              );
              return;
            }
            if (op.type === "query") {
              sink.next({ result: { data: farm } });
              sink.complete();
              return;
            }
            requested = true;
            void (deferred ? waiting : Promise.resolve()).then(() => {
              if (answer instanceof Error) {
                sink.error(TRPCClientError.from(answer));
                return;
              }
              sink.next({ result: { data: response } });
              sink.complete();
            });
          }),
    ],
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TrpcTestProviders client={trpc} queryClient={client}>
      {children}
    </TrpcTestProviders>
  );
  const open = () => renderHook(useFarmController, { wrapper });
  const view = open();
  return {
    client,
    view,
    /** The farm closed and opened again, on the same page. */
    reopen: () => {
      view.unmount();
      return open();
    },
    server,
    requests,
    release,
    requested: () => requested,
    profileReads: () => profileReads,
    profile: () => client.getQueryData<UserCache>(profileKey)?.userData,
    notifications,
    profileKey,
  };
};

it("refreshes cached seed previews when a farming meal expires", async () => {
  vi.useFakeTimers();
  const test = harness({ success: true, message: "Ready" });
  const now = Date.now();
  test.client.setQueryData(
    getQueryKey(testApi.farming.getFarmState, undefined, "query"),
    farm,
    { updatedAt: now - 5000 },
  );
  test.client.setQueryData(test.profileKey, {
    userData: {
      ...test.profile(),
      raidBuffs: [
        {
          itemId: "rice",
          effects: [DecreaseFarmingTime.parse({ power: 10 })],
          createdAt: new Date(now - 60_000),
          expiresAt: new Date(now - 1000),
        },
      ],
    },
  });
  test.view.rerender();
  await act(async () => {
    vi.advanceTimersByTime(1100);
  });
  expect(test.requests).toEqual(["farming.getFarmState"]);
  expect(test.profileReads()).toBe(0);
});

it.each([false, true])(
  "applies farm XP and trackers once without fetching the profile (recovery=%p)",
  async (recovers) => {
    const test = harness({
      success: true,
      message: "Watered",
      actionNotice: recovers ? "Woke up" : undefined,
      userRecovery: recovers ? recovered : undefined,
      userPatch: { questData: [progress] },
      userDelta: { farmingExperience: 1 },
      farmingExperienceDelta: 1,
      updatedPlot: { ...plot, canWater: false, lastWateredAt: new Date() },
    });
    await act(async () => {
      test.view.result.current.water(plot);
    });
    await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
    expect(test.profile()).toMatchObject({
      status: "AWAKE",
      curEnergy: recovers ? 70 : 10,
      farmingExperience: 1,
      questData: [progress],
    });
    expect(test.profileReads()).toBe(0);
    expect(test.requests).toEqual(["farming.waterPlot"]);
  },
);

it("applies a confirmed coin debit exactly once with recovery metadata", async () => {
  const test = harness({
    success: true,
    message: "Bought",
    userRecovery: recovered,
    userPatch: {},
    userDelta: { farmCurrency: -20, farmPlotsPurchased: 1 },
    farmCurrencyDelta: -20,
    farmPlotsPurchasedDelta: 1,
  });
  await act(async () => {
    await test.view.result.current.buy(
      { type: "PLOT", cost: 20, label: "Plot" } as never,
      1,
    );
  });
  expect(test.profile()).toMatchObject({
    status: "AWAKE",
    farmCurrency: 80,
    farmPlotsPurchased: 1,
  });
  expect(test.profileReads()).toBe(0);
});

it("retains confirmed recovery when a later plot step rejects", async () => {
  const test = harness({
    success: false,
    message: "Plot changed",
    userRecovery: recovered,
    userPatch: {},
    userDelta: {},
  });
  await act(async () => {
    test.view.result.current.water(plot);
  });
  await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
  expect(test.profile()).toMatchObject({
    status: "AWAKE",
    curEnergy: 70,
    farmingExperience: 0,
  });
  expect(test.profileReads()).toBe(0);
});

it("preserves a newer profile revision without reading or replaying recovery and XP", async () => {
  const test = harness(
    {
      success: true,
      message: "Watered",
      userRecovery: recovered,
      userPatch: { questData: [progress] },
      userDelta: { farmingExperience: 1 },
      farmingExperienceDelta: 1,
      updatedPlot: plot,
    },
    true,
  );
  await act(async () => {
    test.view.result.current.water(plot);
  });
  await waitFor(() => expect(test.requested()).toBe(true));
  test.client.setQueryData(test.profileKey, {
    ...initial,
    userData: { ...initial.userData!, farmCurrency: 200 },
  });
  await act(async () => {
    test.release();
  });
  await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
  expect(test.profileReads()).toBe(0);
  expect(test.profile()).toMatchObject({
    status: "ASLEEP",
    farmingExperience: 0,
    farmCurrency: 200,
  });
});

it("applies confirmed activity on a base-only success without requesting the profile", async () => {
  const test = harness({ success: true, message: "Watered", userRecovery: recovered });
  await act(async () => {
    test.view.result.current.water(plot);
  });
  await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
  expect(test.profileReads()).toBe(0);
  expect(test.profile()).toMatchObject({
    status: "AWAKE",
    curEnergy: 10,
    farmingExperience: 0,
    farmCurrency: 100,
  });
});

it("applies confirmed activity while preserving explicitly unknown progress without requesting the profile", async () => {
  const test = harness({
    success: false,
    message: "Progress changed",
    userRecovery: recovered,
    userPatch: undefined,
    userDelta: undefined,
  });
  await act(async () => {
    test.view.result.current.water(plot);
  });
  await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
  expect(test.profileReads()).toBe(0);
  expect(test.profile()).toMatchObject({
    status: "AWAKE",
    curEnergy: 10,
    farmingExperience: 0,
    farmCurrency: 100,
  });
});

it("keeps confirmed recovery after a partial bulk failure with withheld profile effects", async () => {
  const test = harness({
    success: false,
    message: "Some plots changed",
    userRecovery: recovered,
    userPatch: undefined,
    userDelta: undefined,
    updatedPlots: [{ before: plot, after: { ...plot, canWater: false } }],
  });
  await act(async () => {
    await test.view.result.current.waterAll();
  });
  expect(test.profileReads()).toBe(0);
  expect(test.profile()).toMatchObject({
    status: "AWAKE",
    curEnergy: 10,
    farmingExperience: 0,
    farmCurrency: 100,
  });
  expect(test.view.result.current.pendingBulkAction).toBeNull();
});

it("clears the watering notice once the last thirsty plant is watered", async () => {
  const test = harness({
    success: true,
    message: "Watered",
    userPatch: {},
    userDelta: { farmingExperience: 1 },
    farmingExperienceDelta: 1,
    updatedPlot: { ...plot, canWater: false, lastWateredAt: new Date() },
  });
  const poll = { href: "/manual/polls", name: "Unvoted Polls", color: "blue" } as const;
  test.client.setQueryData<UserCache>(test.profileKey, (old) =>
    old
      ? {
          ...old,
          notifications: [
            {
              href: "/farm",
              name: "1 farm plant is ready to water",
              color: "blue",
              farmPlots: { state: "thirsty", count: 1 },
            },
            poll,
          ],
        }
      : old,
  );
  await act(async () => {
    test.view.result.current.water(plot);
  });
  await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
  expect(test.notifications()).toEqual([poll]);
  expect(test.profileReads()).toBe(0);
});

it.each([false, true])(
  "counts crops confirmed ready despite clock calibration lag (bulk=%p)",
  async (bulk) => {
    const serverNow = new Date();
    vi.spyOn(Date, "now").mockReturnValue(serverNow.getTime());
    const watered = {
      ...plot,
      finishAt: serverNow,
      lastWateredAt: serverNow,
      isReady: true,
      canWater: false,
    };
    const test = harness(
      {
        success: true,
        message: "Watered",
        userPatch: {},
        userDelta: { farmingExperience: 1 },
        farmingExperienceDelta: 1,
        updatedPlot: watered,
        updatedPlots: [{ before: plot, after: watered }],
      },
      false,
      1000,
    );
    test.client.setQueryData<UserCache>(test.profileKey, (old) =>
      old
        ? {
            ...old,
            notifications: [
              {
                href: "/farm",
                name: "1 farm plant is ready to water",
                color: "blue",
                farmPlots: { state: "thirsty", count: 1 },
              },
            ],
          }
        : old,
    );
    await act(async () => {
      if (bulk) await test.view.result.current.waterAll();
      else test.view.result.current.water(plot);
    });
    await waitFor(() => expect(test.view.result.current.pendingPlotSlots.size).toBe(0));
    expect(test.notifications()).toEqual([
      {
        href: "/farm",
        name: "1 farm crop is ready to harvest",
        color: "green",
        farmPlots: { state: "ripe", count: 1 },
      },
    ]);
    expect(test.view.result.current.summary.ready).toBe(1);
    expect(test.profileReads()).toBe(0);
  },
);

describe("after an action that failed", () => {
  const poll = { href: "/manual/polls", name: "Unvoted Polls", color: "blue" } as const;
  const second = { ...plot, id: "second", slotIndex: 1 };
  const lost = () => new Error("Failed to fetch");
  /** What tRPC makes of an error the server answers with, instead of a result. */
  const thrown = (code: string) =>
    TRPCClientError.from({
      error: { code: -32603, message: "Not this time", data: { code } },
    } as never);
  const refused = { success: false, message: "Already harvested" };
  const harvested = (experience: number): FarmMutationResponse => ({
    success: true,
    message: "Harvested",
    userPatch: {},
    userDelta: { farmingExperience: experience },
    farmingExperienceDelta: experience,
  });
  /**
   * Three crops are ripe on the page, while the server's only plot is a thirsty one. Each
   * harvest and each read of the farm waits for its own answer.
   */
  const unreliableFarm = () => {
    const harvests: ReturnType<typeof createDeferred<unknown>>[] = [];
    const farmReads: ReturnType<typeof createDeferred<unknown>>[] = [];
    const test = harness((path) => {
      const waiting = createDeferred<unknown>();
      (path === "farming.getFarmState" ? farmReads : harvests).push(waiting);
      return waiting.promise;
    });
    test.client.setQueryData<UserCache>(test.profileKey, (old) =>
      old ? { ...old, notifications: [...getFarmNotifications(3, 0), poll] } : old,
    );
    test.server.profile = {
      ...test.server.profile,
      notifications: [...getFarmNotifications(0, 1), poll],
    };
    const { result } = test.view;
    return {
      ...test,
      harvests,
      farmReads,
      harvest: (target: FarmPlotState) =>
        act(async () => result.current.harvest(target)),
      settle: (action: () => void) =>
        act(async () => {
          action();
          await new Promise((resolve) => setTimeout(resolve, 5));
        }),
      /** Answer the reads of the farm, also those that follow from an answer. */
      readFarm: async () => {
        for (let round = 0; round < 3; round++)
          await act(async () => {
            for (const read of farmReads) read.resolve(farm);
            await new Promise((resolve) => setTimeout(resolve, 5));
          });
      },
      pending: () => [...result.current.pendingPlotSlots],
      experience: () => test.profile()?.farmingExperience,
    };
  };

  it.each([
    { outcome: "refused", isOpen: true, isOnline: true },
    { outcome: "refused", isOpen: false, isOnline: true },
    { outcome: "refused", isOpen: true, isOnline: false },
    { outcome: "lost", isOpen: true, isOnline: true },
    { outcome: "lost", isOpen: false, isOnline: true },
    { outcome: "lost", isOpen: true, isOnline: false },
  ])("corrects the notices: %o", async ({ outcome, isOpen, isOnline }) => {
    const test = unreliableFarm();
    await test.harvest(plot);
    if (!isOpen) test.view.unmount();
    await test.settle(() => {
      onlineManager.setOnline(isOnline);
      if (outcome === "lost") test.harvests[0]!.reject(lost());
      else test.harvests[0]!.resolve(refused);
    });
    if (!isOnline) {
      expect(test.farmReads).toHaveLength(0);
      expect(test.pending()).toEqual([0]);
      await test.settle(() => onlineManager.setOnline(true));
    }
    await test.readFarm();
    expect(test.notifications()).toEqual([...getFarmNotifications(0, 1), poll]);
    if (isOpen) expect(test.pending()).toEqual([]);
    // Only an unknown outcome is worth the expensive read.
    expect(test.profileReads()).toBe(outcome === "lost" ? 1 : 0);
  });

  it("leaves the notices alone when the farm cannot be read after a refusal", async () => {
    const test = unreliableFarm();
    await test.harvest(plot);
    await test.settle(() => test.harvests[0]!.resolve(refused));
    expect(test.farmReads).toHaveLength(1);
    // One read follows the refusal, another one tries to correct the notices.
    for (const nth of [0, 1])
      await test.settle(() => test.farmReads[nth]!.reject(lost()));
    expect(test.farmReads).toHaveLength(2);
    expect(test.pending()).toEqual([]);
    // The plots on the page are outdated, so they say nothing about what waits.
    expect(test.notifications()).toEqual([...getFarmNotifications(3, 0), poll]);
  });

  const crop = (id: string) => ({
    userItemId: id,
    itemId: `${id}-item`,
    name: id,
    image: "crop.webp",
    quantity: 1,
    sellValue: 5,
  });
  /** Show two sorts of crops for sale. */
  const stockFarm = (client: QueryClient) =>
    act(async () => {
      client.setQueryData(
        getQueryKey(testApi.farming.getFarmState, undefined, "query"),
        {
          ...farm,
          sellableCrops: [crop("rice"), crop("corn")],
        },
      );
    });

  it("reads the farm again when selling everything is refused half way", async () => {
    const test = unreliableFarm();
    const { result } = test.view;
    await stockFarm(test.client);
    await act(async () => {
      void result.current.sellAll([crop("rice"), crop("corn")]);
    });
    await test.settle(() =>
      test.harvests[0]!.resolve({
        success: true,
        message: "Sold",
        userPatch: {},
        userDelta: { farmCurrency: 5 },
        farmCurrencyDelta: 5,
        inventoryDeltas: [{ itemId: "rice-item", quantityDelta: -1 }],
      }),
    );
    expect(test.farmReads).toHaveLength(0);
    await test.settle(() => test.harvests[1]!.resolve(refused));
    // The corn is gone from the server, which the page only learns by reading.
    await test.settle(() => test.farmReads[0]?.resolve(farm));
    expect(result.current.farmState?.sellableCrops).toEqual([]);
    expect(result.current.pendingInventoryKeys.size).toBe(0);
    expect(result.current.announcement).toBe(
      "Sold 1 crop for 5 farm coins. Already harvested",
    );
  });

  it("keeps the plot locked until farm and profile are read, then counts a second try", async () => {
    const test = unreliableFarm();
    const profileReady = createDeferred();
    test.server.ready = profileReady.promise;
    await test.harvest(plot);
    await test.settle(() => test.harvests[0]!.reject(lost()));
    // The reason shows at once.
    expect(test.view.result.current.announcement).toBe("Failed to fetch");
    await test.harvest(plot);
    expect(test.harvests).toHaveLength(1);
    await test.settle(() => test.farmReads[0]!.resolve(farm));
    expect(test.pending()).toEqual([0]);
    await test.settle(() => profileReady.resolve());
    expect(test.pending()).toEqual([]);
    expect(test.experience()).toBe(20);
    await test.harvest(plot);
    await test.settle(() => test.harvests[1]!.resolve(harvested(7)));
    expect(test.experience()).toBe(27);
    expect(test.profileReads()).toBe(1);
  });

  it.each([true, false])(
    "unlocks the plot when the profile cannot be read (farm readable: %p)",
    async (isFarmReadable) => {
      const test = unreliableFarm();
      test.server.ready = Promise.reject(lost());
      test.server.ready.catch(() => {});
      await test.harvest(plot);
      await test.settle(() => test.harvests[0]!.reject(lost()));
      await test.settle(() => {
        if (isFarmReadable) test.farmReads[0]!.resolve(farm);
        else test.farmReads[0]!.reject(lost());
      });
      expect(test.pending()).toEqual([]);
      expect(test.view.result.current.announcement).toBe("Failed to fetch");
      // The server's plots say what waits, even when only they could be read.
      expect(test.notifications()).toEqual([
        ...(isFarmReadable ? getFarmNotifications(0, 1) : getFarmNotifications(3, 0)),
        poll,
      ]);
      expect(test.farmReads).toHaveLength(1);
    },
  );

  it.each([
    { code: "PRECONDITION_FAILED", profileReads: 0 },
    { code: "FORBIDDEN", profileReads: 0 },
    { code: "TOO_MANY_REQUESTS", profileReads: 0 },
    { code: "INTERNAL_SERVER_ERROR", profileReads: 1 },
    { code: "TIMEOUT", profileReads: 1 },
    { code: "GATEWAY_TIMEOUT", profileReads: 1 },
  ])(
    "reads the profile only when the action may have run: %o",
    async ({ code, profileReads }) => {
      for (const kind of ["plot", "bulk", "sale", "sale of everything"]) {
        const test = unreliableFarm();
        const { result } = test.view;
        await act(async () => {
          if (kind === "plot") result.current.harvest(plot);
          else if (kind === "bulk") void result.current.harvestAll();
          else if (kind === "sale") void result.current.sell("crop", 1);
          else
            void result.current.sellAll([
              { userItemId: "crop", quantity: 1, sellValue: 5 },
            ]);
        });
        await test.settle(() => test.harvests[0]!.reject(thrown(code)));
        await test.readFarm();
        expect(result.current.announcement).toBe("Not this time");
        expect(result.current.announcementSuccess).toBe(false);
        expect(test.pending()).toEqual([]);
        expect(result.current.pendingBulkAction).toBeNull();
        expect(result.current.pendingInventoryKeys.size).toBe(0);
        expect(test.notifications()).toEqual([...getFarmNotifications(0, 1), poll]);
        expect(test.farmReads).toHaveLength(1);
        expect(test.profileReads()).toBe(profileReads);
        test.view.unmount();
      }
    },
  );

  it("corrects the notices with the farm closed when the server turned the action away", async () => {
    const test = unreliableFarm();
    await test.harvest(plot);
    test.view.unmount();
    await test.settle(() => test.harvests[0]!.reject(thrown("PRECONDITION_FAILED")));
    await test.readFarm();
    expect(test.notifications()).toEqual([...getFarmNotifications(0, 1), poll]);
    expect(test.profileReads()).toBe(0);
  });

  it.each([
    { first: "lost", refusal: "answered", isProfileReadable: true },
    { first: "refused", refusal: "answered", isProfileReadable: true },
    { first: "lost", refusal: "thrown", isProfileReadable: true },
    { first: "refused", refusal: "thrown", isProfileReadable: true },
    { first: "lost", refusal: "answered", isProfileReadable: false },
  ])(
    "leaves the profile read of a lost harvest alone when another is refused: %o",
    async ({ first, refusal, isProfileReadable }) => {
      const test = unreliableFarm();
      const profileReady = createDeferred();
      test.server.ready = profileReady.promise;
      await test.harvest(plot);
      await test.harvest(second);
      const lose = () => test.harvests[0]!.reject(lost());
      const refuse = () => {
        if (refusal === "thrown") test.harvests[1]!.reject(thrown("FORBIDDEN"));
        else test.harvests[1]!.resolve(refused);
      };
      await test.settle(first === "lost" ? lose : refuse);
      await test.settle(first === "lost" ? refuse : lose);
      await test.readFarm();
      expect(test.profileReads()).toBe(1);
      await test.settle(() =>
        isProfileReadable ? profileReady.resolve() : profileReady.reject(lost()),
      );
      await test.readFarm();
      expect(test.pending()).toEqual([]);
      expect(test.notifications()).toEqual([...getFarmNotifications(0, 1), poll]);
      if (isProfileReadable) {
        expect(test.profileReads()).toBe(1);
        expect(test.experience()).toBe(20);
      }
    },
  );

  it.each(["refused", "lost"])(
    "adds the XP of a harvest that runs beside a %s one",
    async (outcome) => {
      const test = unreliableFarm();
      await test.harvest(plot);
      await test.harvest(second);
      await test.settle(() => {
        if (outcome === "lost") test.harvests[0]!.reject(lost());
        else test.harvests[0]!.resolve(refused);
      });
      await test.settle(() => test.farmReads[0]?.resolve(farm));
      // The server's profile has this XP from here on.
      test.server.profile = {
        ...test.server.profile,
        userData: { ...test.server.profile.userData!, farmingExperience: 27 },
      };
      await test.settle(() => test.harvests[1]!.resolve(harvested(7)));
      await test.readFarm();
      expect(test.experience()).toBe(outcome === "lost" ? 27 : 7);
      expect(test.pending()).toEqual([]);
      expect(test.profileReads()).toBe(outcome === "lost" ? 1 : 0);
    },
  );

  it("reads the profile once for two lost harvests, and sends one pressed meanwhile after it", async () => {
    const test = unreliableFarm();
    const third = { ...plot, id: "third", slotIndex: 2 };
    const profileReady = createDeferred();
    test.server.ready = profileReady.promise;
    await test.harvest(plot);
    await test.harvest(second);
    await test.settle(() => {
      test.harvests[0]!.reject(lost());
      test.harvests[1]!.reject(lost());
    });
    await test.harvest(third);
    expect(test.pending()).toEqual([0, 1, 2]);
    expect(test.harvests).toHaveLength(2);
    await test.settle(() => {
      for (const read of test.farmReads) read.resolve(farm);
      profileReady.resolve();
    });
    expect(test.pending()).toEqual([2]);
    await test.settle(() => test.harvests[2]!.resolve(harvested(7)));
    await test.readFarm();
    expect(test.experience()).toBe(27);
    expect(test.pending()).toEqual([]);
    expect(test.profileReads()).toBe(1);
  });

  it("never sells while the profile is read, whenever a harvest is lost beside a sale", async () => {
    // How many turns the lost harvest and the sale's first part lie apart.
    for (let apart = -12; apart <= 12; apart++) {
      const test = unreliableFarm();
      const { result } = test.view;
      await stockFarm(test.client);
      await act(async () => {
        void result.current.sellAll([crop("rice"), crop("corn")]);
      });
      await test.harvest(plot);
      const turns = async (count: number) => {
        for (let turn = 0; turn < count; turn++) await Promise.resolve();
      };
      await test.settle(() => {
        void turns(apart).then(() => test.harvests[1]!.reject(lost()));
        void turns(-apart).then(() =>
          test.harvests[0]!.resolve({
            success: true,
            message: "Sold",
            userPatch: {},
            userDelta: { farmCurrency: 5 },
            farmCurrencyDelta: 5,
            inventoryDeltas: [{ itemId: "rice-item", quantityDelta: -1 }],
          }),
        );
      });
      // Either the second part was first, and the read waits for it, or the other way round.
      expect([apart, test.profileReads() + test.harvests.length - 2]).toEqual([
        apart,
        1,
      ]);
      test.view.unmount();
    }
  });

  it("reads the profile after the next sale when it could not be read after a lost harvest", async () => {
    const test = unreliableFarm();
    await stockFarm(test.client);
    const { result } = test.view;
    test.server.ready = Promise.reject(lost());
    test.server.ready.catch(() => undefined);
    await test.harvest(plot);
    await test.settle(() => test.harvests[0]!.reject(lost()));
    await test.settle(() => test.farmReads[0]!.reject(lost()));
    expect([test.profileReads(), test.pending()]).toEqual([1, []]);
    test.server.ready = Promise.resolve();
    for (const nth of [1, 2]) {
      await act(async () => void result.current.sell("rice", 1));
      await test.settle(() =>
        test.harvests[nth]!.resolve({
          success: true,
          message: "Sold",
          userPatch: {},
          userDelta: { farmCurrency: 5 },
          farmCurrencyDelta: 5,
        }),
      );
      await test.readFarm();
      // The read brings the first sale; the second needs none.
      expect(test.profile()?.farmCurrency).toBe(nth === 1 ? 300 : 305);
      expect(test.profileReads()).toBe(2);
    }
  });

  it("sends a sale only after the profile read of the farm that was closed", async () => {
    const test = unreliableFarm();
    const profileReady = createDeferred();
    test.server.ready = profileReady.promise;
    await test.harvest(plot);
    await test.settle(() => test.harvests[0]!.reject(lost()));
    const { result } = test.reopen();
    await act(async () => void result.current.sell("crop", 1));
    expect(test.profileReads()).toBe(1);
    expect(test.harvests).toHaveLength(1);
    await test.settle(() => {
      for (const read of test.farmReads) read.resolve(farm);
      profileReady.resolve();
    });
    expect(test.harvests).toHaveLength(2);
    await test.settle(() =>
      test.harvests[1]!.resolve({
        success: true,
        message: "Sold",
        userPatch: {},
        userDelta: { farmCurrency: 5 },
        farmCurrencyDelta: 5,
      }),
    );
    expect(test.profile()?.farmCurrency).toBe(305);
  });

  it.each(["bulk", "sale", "sale of everything"])(
    "keeps a lost %s locked until the profile is read",
    async (kind) => {
      const test = unreliableFarm();
      const { result } = test.view;
      const run = () => {
        if (kind === "bulk") void result.current.harvestAll();
        else if (kind === "sale") void result.current.sell("crop", 1);
        else
          void result.current.sellAll([
            { userItemId: "crop", quantity: 1, sellValue: 5 },
          ]);
      };
      const isLocked = () =>
        !!result.current.pendingBulkAction ||
        result.current.pendingInventoryKeys.size > 0;
      await act(async () => run());
      await test.settle(() => test.harvests[0]!.reject(lost()));
      expect(result.current.announcement).toBe("Failed to fetch");
      expect(isLocked()).toBe(true);
      await act(async () => run());
      expect(test.harvests).toHaveLength(1);
      await test.settle(() => test.farmReads[0]!.resolve(farm));
      expect(isLocked()).toBe(false);
      expect(test.profile()?.farmCurrency).toBe(300);
      expect(test.profileReads()).toBe(1);
    },
  );
});
