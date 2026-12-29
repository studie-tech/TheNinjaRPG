import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import { act, cleanup, render, renderHook } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { PropsWithChildren } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { WAR_POINT_CONVERSION_DAYS } from "@/drizzle/constants";
import { useActiveWars, useWarField, useWarRoomWars } from "@/hooks/useActiveWars";
import { useAdminEndWar, useWarEndDialog } from "@/hooks/useWarActions";
import { WarDashboardNotices } from "@/layout/WarDashboardNotices";
import { WarFieldActions } from "@/layout/WarFieldActions";
import { defaultWarRules } from "@/validators/war";
import { deferred } from "../setup/deferred";
import { testRouter } from "../setup/router";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

type Wars = RouterOutputs["war"]["getActiveWars"];
type Props = {
  villageId: string;
  enabled: boolean;
  polling: "discovery" | "live" | false;
  timeDiff: number;
};
const clients: QueryClient[] = [];
let now = 0;

beforeEach(() => {
  now = Date.UTC(2026, 10, 1, 12);
  vi.useFakeTimers();
  vi.spyOn(Date, "now").mockImplementation(() => now);
  Object.assign(vi.spyOn(client, "api" as never), {
    war: testApi.war,
    useUtils: testApi.useUtils,
  });
  focusManager.setFocused(true);
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((queryClient) => queryClient.clear());
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = async () => {
  await act(async () => {
    for (let index = 0; index < 30; index++) await Promise.resolve();
    vi.advanceTimersByTime(1);
  });
};

const advance = async (ms: number) => {
  await act(async () => {
    now += ms;
    vi.advanceTimersByTime(ms);
  });
  await settle();
};

/** Exercise the production hook through its real tRPC binding and a tab-local QueryClient. */
const warClient = (
  initial: Wars = [],
  readNotices: (path: string) => unknown = () => [],
) => {
  let authoritative = initial;
  let shouldFail = false;
  const read = vi.fn((_input: unknown): Wars | Promise<Wars> => {
    if (shouldFail) throw new Error("War data unavailable");
    return authoritative;
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  clients.push(queryClient);
  const trpcClient = fakeTrpcClient((path, input) =>
    path === "war.getActiveWars" ? read(input) : readNotices(path),
  );
  const wrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      {children}
    </TrpcTestProviders>
  );
  return {
    queryClient,
    wrapper,
    read,
    set: (wars: Wars) => {
      authoritative = wars;
    },
    fail: (value: boolean) => {
      shouldFail = value;
    },
    invalidate: () =>
      queryClient.invalidateQueries({
        queryKey: getQueryKey(testApi.war.getActiveWars),
      }),
  };
};

const setup = (initial: Wars = [], props: Partial<Props> = {}) => {
  const tab = warClient(initial);
  const initialProps: Props = {
    villageId: "own",
    enabled: true,
    polling: "discovery",
    timeDiff: 0,
    ...props,
  };
  const view = renderHook(
    ({ villageId, ...options }: Props) => useActiveWars(villageId, options),
    { wrapper: tab.wrapper, initialProps },
  );
  return { ...view, ...tab, initialProps };
};

/** The query transports the server's masked rows without rebuilding participation on the client. */
const war = (combatStartedAt = now - 3_600_000): Wars[number] =>
  ({
    id: "war",
    status: "ACTIVE",
    endedAt: null,
    combatStartedAt: new Date(combatStartedAt),
    rules: { ...defaultWarRules, durationDays: 1 },
    attackerWarHealth: 10_000,
    defenderWarHealth: 10_000,
    warAllies: [],
    warMercenaries: [],
    mercenaryWarIds: {},
    objectiveState: null,
  }) as unknown as Wars[number];

const fieldProfile = (activeWorldWarId?: string) => {
  const user = {
    villageId: "own",
    village: { id: "own", type: "VILLAGE", allianceSystem: true, pvpDisabled: false },
    activeWorldWarId,
    activeWars: activeWorldWarId ? [{ id: activeWorldWarId, type: "WORLD_WAR" }] : [],
  };
  const refreshUser = vi.fn(async () => true);
  mockUserContextValue(() => ({ data: user, refreshUser, timeDiff: 0 }));
  return { user, refreshUser };
};

const participant = (
  villageId: string,
  warHealth: number,
  eliminatedAt: Date | null = null,
) => ({
  id: villageId,
  warId: "war",
  villageId,
  warHealth,
  warHealthMax: 10_000,
  espionage: 0,
  eliminatedAt,
  penaltyAppliedAt: eliminatedAt,
  placement: null,
  village: { name: villageId, sector: 1 },
});

it("keeps the war summary live but silences field notices while spectating", async () => {
  fieldProfile("war");
  const world = { ...war(), type: "WORLD_WAR" as const };
  const notices = vi.fn((_path: string) => [{ endsAt: new Date(now + 5000) }]);
  const tab = warClient(
    [{ ...world, participants: [participant("own", 100)] }],
    notices,
  );
  const view = render(<WarFieldActions />, { wrapper: tab.wrapper });
  await settle();
  await settle();
  expect(view.getByRole("button", { name: "War, 2 updates" })).toBeDefined();

  notices.mockClear();
  tab.set([{ ...world, participants: [participant("own", 0)] }]);
  await act(async () => {
    await tab.invalidate();
  });
  await settle();
  expect(view.getByRole("button", { name: "War" })).toBeDefined();
  for (let minute = 0; minute < 60; minute++) await advance(60_000);
  expect(notices).not.toHaveBeenCalled();
  expect(tab.read).toHaveBeenCalledTimes(62);

  tab.set([{ ...war(), id: "next", type: "VILLAGE_WAR" }]);
  await advance(60_000);
  expect(notices).toHaveBeenCalledWith("war.getWarCampNotices");
  expect(notices).toHaveBeenCalledWith("war.getWarCypherNotices");
});

const dashboard = () => (
  <AppRouterContext.Provider value={testRouter("dashboard")}>
    <WarDashboardNotices />
  </AppRouterContext.Provider>
);

it("keeps cancelled offers hidden in excluded villages and resumes discovery after a World War", async () => {
  const { user } = fieldProfile();
  user.village.pvpDisabled = true;
  const invitation = {
    id: "contract",
    tokens: 1,
    acceptedAt: null,
    village: { name: "Ally" },
    war: { attackerVillage: { name: "Ally" }, defenderVillage: { name: "Enemy" } },
  };
  const offers = vi.fn(() => [invitation]);
  const tab = warClient([], (path) =>
    path === "war.getMercenaryOffers" ? offers() : [],
  );
  const view = render(dashboard(), { wrapper: tab.wrapper });
  await settle();
  expect(view.getByText("Accept contract")).toBeDefined();
  view.unmount();

  offers.mockClear().mockReturnValue([]);
  user.activeWorldWarId = "world";
  const reopened = render(dashboard(), { wrapper: tab.wrapper });
  expect(reopened.queryByText("Accept contract")).toBeNull();
  await advance(60_000);
  expect(offers).not.toHaveBeenCalled();

  user.activeWorldWarId = undefined;
  reopened.rerender(dashboard());
  expect(reopened.queryByText("Accept contract")).toBeNull();
  await settle();
  expect(offers).toHaveBeenCalledTimes(1);
  expect(reopened.queryByText("Accept contract")).toBeNull();

  offers.mockReturnValue([{ ...invitation, id: "new" }]);
  await advance(60_000);
  expect(offers).toHaveBeenCalledTimes(2);
  expect(reopened.getByText("Accept contract")).toBeDefined();
});

it("pauses dashboard notices during elimination and resumes discovery when the World War ends", async () => {
  const { user, refreshUser } = fieldProfile("war");
  const endsAt = new Date(now + 5000);
  const endedAt = new Date(now - WAR_POINT_CONVERSION_DAYS * 86_400_000 + 10_000);
  const read = vi.fn((path: string) => {
    if (path === "war.getWarPointClaims") return [{ warId: "old", points: 2, endedAt }];
    if (path === "war.getMercenaryOffers") return [];
    return [{ id: "notice", sector: 20, warType: "WORLD_WAR", endsAt }];
  });
  const tab = warClient([], read);
  const view = render(dashboard(), { wrapper: tab.wrapper });
  await settle();
  expect(view.getAllByRole("link")).toHaveLength(2);
  expect(read).not.toHaveBeenCalledWith("war.getMercenaryOffers");

  read.mockClear();
  user.activeWars = [];
  view.rerender(dashboard());
  expect(view.queryAllByRole("link")).toHaveLength(0);
  expect(view.getByText("Convert all war points")).toBeDefined();
  await advance(6000);
  expect(read).not.toHaveBeenCalled();
  await advance(5000);
  expect(read).toHaveBeenCalledWith("war.getWarPointClaims");
  await advance(60_000);
  expect(read).not.toHaveBeenCalledWith("war.getWarCampNotices");
  expect(read).not.toHaveBeenCalledWith("war.getWarCypherNotices");
  expect(read).not.toHaveBeenCalledWith("war.getMercenaryOffers");
  expect(refreshUser).not.toHaveBeenCalled();

  user.activeWorldWarId = undefined;
  view.rerender(dashboard());
  expect(view.queryAllByRole("link")).toHaveLength(0);
  await settle();
  expect(read).toHaveBeenCalledWith("war.getWarCampNotices");
  expect(read).toHaveBeenCalledWith("war.getWarCypherNotices");
});

it("reconciles own elimination once on the closed field while keeping the global war lock", async () => {
  const { refreshUser } = fieldProfile("war");
  const world = { ...war(), type: "WORLD_WAR" as const };
  const tab = warClient([{ ...world, participants: [participant("own", 100)] }]);
  const own = getQueryKey(testApi.village.get, { id: "own" }, "query");
  const other = getQueryKey(testApi.village.get, { id: "other" }, "query");
  for (const key of [own, other]) tab.queryClient.setQueryData(key, {});
  const view = renderHook(() => useWarField(false), { wrapper: tab.wrapper });
  await settle();
  tab.set([
    {
      ...world,
      participants: [participant("own", 50), participant("other", 0, new Date(now))],
    },
  ]);
  await advance(60_000);
  expect(refreshUser).not.toHaveBeenCalled();
  expect(tab.queryClient.getQueryState(own)?.isInvalidated).toBe(false);
  tab.set([{ ...world, participants: [participant("own", 0)] }]);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
  expect(tab.queryClient.getQueryState(own)?.isInvalidated).toBe(true);
  expect(tab.queryClient.getQueryState(other)?.isInvalidated).toBe(false);
  tab.queryClient.setQueryData(own, {});
  expect(view.result.current.user?.activeWorldWarId).toBe("war");
  tab.set([{ ...world, participants: [participant("own", 0, new Date(now))] }]);
  await advance(60_000);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
  expect(tab.queryClient.getQueryState(own)?.isInvalidated).toBe(false);
  expect(tab.read).toHaveBeenCalledTimes(5);
});

it.each([true, false])(
  "only handles elimination after closing a panel if the profile is stale (reconciled %s)",
  async (reconciled) => {
    const { user, refreshUser } = fieldProfile("war");
    const tab = warClient([
      {
        ...war(),
        type: "WORLD_WAR",
        participants: [participant("own", 0, new Date(now))],
      },
    ]);
    const view = renderHook((open: boolean) => useWarField(open), {
      wrapper: tab.wrapper,
      initialProps: true,
    });
    await settle();
    await advance(10_000);
    expect(refreshUser).not.toHaveBeenCalled();
    if (reconciled) user.activeWars = [];
    view.rerender(false);
    await advance(60_000);
    expect(refreshUser).toHaveBeenCalledTimes(reconciled ? 0 : 1);
  },
);

it("reconciles one profile and both notices per World War change on the field", async () => {
  const { user, refreshUser } = fieldProfile();
  const tab = warClient();
  const village = getQueryKey(testApi.village.get, { id: "own" }, "query");
  tab.queryClient.setQueryData(village, {});
  const notices = [
    getQueryKey(testApi.war.getWarCampNotices, undefined, "query"),
    getQueryKey(testApi.war.getWarCypherNotices, undefined, "query"),
  ];
  for (const key of notices) tab.queryClient.setQueryData(key, []);
  const view = renderHook((open: boolean) => useWarField(open), {
    wrapper: tab.wrapper,
    initialProps: false,
  });
  await settle();
  expect(refreshUser).not.toHaveBeenCalled();
  tab.set([{ ...war(), type: "WORLD_WAR" }]);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
  for (const key of notices) {
    expect(tab.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    tab.queryClient.setQueryData(key, []);
  }
  view.rerender(true);
  await settle();
  await advance(10_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
  user.activeWorldWarId = "war";
  view.rerender(true);
  expect(tab.queryClient.getQueryState(village)?.isInvalidated).toBe(false);
  tab.set([]);
  await advance(10_000);
  await advance(10_000);
  expect(refreshUser).toHaveBeenCalledTimes(2);
  expect(tab.queryClient.getQueryState(village)?.isInvalidated).toBe(true);
  for (const key of notices)
    expect(tab.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
});

it("waits for a successful field read even when the empty cache and result match", async () => {
  const { refreshUser } = fieldProfile("war");
  const tab = warClient();
  tab.queryClient.setQueryData(
    getQueryKey(
      testApi.war.getActiveWars,
      { villageId: "own", isSummary: true },
      "query",
    ),
    [],
  );
  renderHook(() => useWarField(false), { wrapper: tab.wrapper });
  await settle();
  tab.fail(true);
  await advance(60_000);
  expect(refreshUser).not.toHaveBeenCalled();
  tab.fail(false);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
});

it("confirms a short-lived World War ended with a read begun after the profile changed", async () => {
  const { user, refreshUser } = fieldProfile();
  const tab = warClient();
  const view = renderHook(() => useWarField(false), { wrapper: tab.wrapper });
  await settle();
  const pending = deferred<Wars>();
  tab.read.mockReturnValueOnce(pending.promise);
  await advance(60_000);
  user.activeWorldWarId = "short-lived";
  view.rerender();
  pending.resolve([]);
  await settle();
  tab.fail(true);
  await advance(60_000);
  expect(refreshUser).not.toHaveBeenCalled();
  tab.fail(false);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
});

it("keeps a current profile and detects a replacement World War between field reads", async () => {
  const { refreshUser } = fieldProfile("war");
  const tab = warClient([{ ...war(), type: "WORLD_WAR" }]);
  renderHook(() => useWarField(false), { wrapper: tab.wrapper });
  expect(refreshUser).not.toHaveBeenCalled();
  await settle();
  expect(refreshUser).not.toHaveBeenCalled();
  tab.set([{ ...war(), type: "WORLD_WAR", id: "replacement" }]);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
});

it("ignores ineligible settlements and other villages' war lists", async () => {
  const { user, refreshUser } = fieldProfile("war");
  user.village.pvpDisabled = true;
  const tab = warClient();
  renderHook(() => useWarField(false), { wrapper: tab.wrapper });
  await settle();
  user.village.pvpDisabled = false;
  setup([], { villageId: "other" });
  await settle();
  expect(refreshUser).not.toHaveBeenCalled();
});

it.each(["War Room", "field"])(
  "retries a failed %s profile refresh on the next identical summary",
  async (surface) => {
    const { user, refreshUser } = fieldProfile("world");
    const tab = warClient();
    const retry = deferred<boolean>();
    refreshUser.mockResolvedValueOnce(false).mockReturnValueOnce(retry.promise);
    const useSurface =
      surface === "War Room"
        ? () => useWarRoomWars("own", user.activeWorldWarId, true, 0)
        : () => useWarField(false);
    renderHook(() => useSurface(), { wrapper: tab.wrapper });
    await settle();
    await advance(12_000);
    expect(refreshUser).toHaveBeenCalledTimes(1);

    for (let focus = 1; focus <= 3; focus++) {
      await act(async () => {
        now += 1000;
        focusManager.setFocused(false);
        focusManager.setFocused(true);
      });
      await settle();
      expect(tab.read).toHaveBeenCalledTimes(focus + 1);
      expect(refreshUser).toHaveBeenCalledTimes(2);
      if (focus === 2) retry.resolve(true);
    }
  },
);

it("retries a cancelled elimination refresh on the next successful field poll", async () => {
  const { refreshUser } = fieldProfile("war");
  const tab = warClient([
    { ...war(), type: "WORLD_WAR", participants: [participant("own", 0)] },
  ]);
  refreshUser.mockResolvedValueOnce(false);
  renderHook(() => useWarField(false), { wrapper: tab.wrapper });
  await settle();
  tab.fail(true);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(1);
  tab.fail(false);
  await advance(60_000);
  await advance(60_000);
  expect(refreshUser).toHaveBeenCalledTimes(2);
});

it.each(["empty", "SECTOR_WAR"] as const)(
  "refreshes a stale World War lock once when the War Room opens to a confirmed %s summary",
  async (type) => {
    const { user, refreshUser } = fieldProfile("world");
    const wars: Wars = type === "empty" ? [] : [{ ...war(), type }];
    const tab = warClient(wars);
    const view = renderHook(
      () => useWarRoomWars("own", user.activeWorldWarId, true, 0),
      {
        wrapper: tab.wrapper,
      },
    );
    expect(refreshUser).not.toHaveBeenCalled();
    await settle();
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(view.result.current.hasActiveWorldWar).toBe(true);
    await tab.invalidate();
    await settle();
    expect(refreshUser).toHaveBeenCalledTimes(1);

    user.activeWorldWarId = undefined;
    view.rerender();
    await settle();
    expect(view.result.current.hasActiveWorldWar).toBe(false);
    expect(view.result.current.activeWars).toEqual(wars);
    expect(tab.read).toHaveBeenCalledTimes(2);
  },
);

it.each(["started", "cancelled", "replaced"])(
  "refreshes the profile once when focus confirms a World War was %s",
  async (change) => {
    const { user, refreshUser } = fieldProfile(
      change === "started" ? undefined : "world",
    );
    const world = { ...war(), type: "WORLD_WAR" as const, id: "world" };
    const tab = warClient(change === "started" ? [] : [world]);
    const view = renderHook(
      () => useWarRoomWars("own", user.activeWorldWarId, true, 0),
      {
        wrapper: tab.wrapper,
      },
    );
    await settle();
    expect(view.result.current.hasWorldWarCard).toBe(change !== "started");
    expect(refreshUser).not.toHaveBeenCalled();

    await act(async () => {
      focusManager.setFocused(false);
      tab.set(change === "cancelled" ? [] : [{ ...world, id: "replacement" }]);
      focusManager.setFocused(true);
    });
    await settle();
    expect(view.result.current.hasWorldWarCard).toBe(change !== "cancelled");
    expect(refreshUser).toHaveBeenCalledTimes(1);
    await tab.invalidate();
    await settle();
    expect(refreshUser).toHaveBeenCalledTimes(1);
  },
);

it.each(["cold", "warm"])(
  "refreshes a pre-war profile once after confirming a World War on a %s open",
  async (cache) => {
    const { user, refreshUser } = fieldProfile();
    const world = { ...war(), type: "WORLD_WAR" as const };
    const tab = warClient([world]);
    if (cache === "warm")
      tab.queryClient.setQueryData(
        getQueryKey(
          testApi.war.getActiveWars,
          { villageId: "own", isSummary: true },
          "query",
        ),
        [world],
      );
    const view = renderHook(
      () => useWarRoomWars("own", user.activeWorldWarId, true, 0),
      {
        wrapper: tab.wrapper,
      },
    );
    expect(refreshUser).not.toHaveBeenCalled();
    await settle();
    expect(view.result.current.hasWorldWarCard).toBe(true);
    expect(refreshUser).toHaveBeenCalledTimes(1);
    user.activeWorldWarId = world.id;
    view.rerender();
    await advance(300_000);
    expect(tab.read).toHaveBeenCalledTimes(1);
    expect(refreshUser).toHaveBeenCalledTimes(1);
  },
);

it.each(["Active", "Ended"])(
  "shares one profile refresh and unlocks the map when a World War ends on %s",
  async (tabName) => {
    const { user, refreshUser } = fieldProfile("war");
    const tab = warClient([{ ...war(), type: "WORLD_WAR" }]);
    const view = renderHook(
      (active: boolean) => {
        const room = useWarRoomWars("own", user.activeWorldWarId, active, 0);
        const dialog = useWarEndDialog(
          "war",
          tabName === "Ended",
          room.refreshWarProfile,
        );
        return { room, dialog };
      },
      { wrapper: tab.wrapper, initialProps: true },
    );
    await settle();
    view.rerender(tabName === "Active");
    expect(view.result.current.room.hasActiveWorldWar).toBe(true);
    tab.set([]);
    await act(async () => {
      await view.result.current.dialog.onWarEnded();
    });
    await settle();
    user.activeWorldWarId = undefined;
    view.rerender(tabName === "Active");
    await settle();
    expect(view.result.current.room.hasActiveWorldWar).toBe(false);
    expect(refreshUser).toHaveBeenCalledTimes(1);
    view.rerender(true);
    await settle();
    expect(tab.read).toHaveBeenCalledTimes(2);
  },
);

it("shares the objective cancellation refresh when a World War replaces it", async () => {
  const { user, refreshUser } = fieldProfile();
  const tab = warClient([war()]);
  const view = renderHook(
    () => {
      const room = useWarRoomWars("own", user.activeWorldWarId, true, 0);
      const dialog = useAdminEndWar(
        war(),
        { role: "USER", playsAsPlayer: false },
        room.refreshWarProfile,
      );
      return { room, dialog };
    },
    { wrapper: tab.wrapper },
  );
  await settle();
  tab.set([{ ...war(), type: "WORLD_WAR", id: "next" }]);
  const pending = deferred<boolean>();
  refreshUser.mockReturnValueOnce(pending.promise);
  let closed: Promise<void> | undefined;
  await act(async () => {
    closed = view.result.current.dialog.onWarEnded({ refreshProfile: true });
  });
  await settle();
  expect(view.result.current.room.hasWorldWarCard).toBe(true);
  expect(tab.read).toHaveBeenCalledTimes(2);
  pending.resolve(true);
  await closed;
  expect(refreshUser).toHaveBeenCalledTimes(1);
});

it("allows later cancellations and World War starts while a pre-war profile refresh is pending", async () => {
  const { user, refreshUser } = fieldProfile();
  const second = { ...war(), id: "second" };
  const tab = warClient([war(), second]);
  const view = renderHook(() => useWarRoomWars("own", user.activeWorldWarId, true, 0), {
    wrapper: tab.wrapper,
  });
  await settle();
  const pending = deferred<boolean>();
  refreshUser.mockReturnValueOnce(pending.promise);
  const first = view.result.current.refreshWarProfile();
  tab.set([second]);
  await tab.invalidate();
  await settle();
  expect(refreshUser).toHaveBeenCalledTimes(1);
  await view.result.current.refreshWarProfile();
  tab.set([]);
  await tab.invalidate();
  await settle();
  expect(refreshUser).toHaveBeenCalledTimes(2);
  tab.set([{ ...war(), type: "WORLD_WAR", id: "world" }]);
  await tab.invalidate();
  await settle();
  expect(refreshUser).toHaveBeenCalledTimes(3);
  // A cancelled older read must not release the World War refresh for the same profile.
  pending.resolve(false);
  await first;
  await advance(1000);
  await tab.invalidate();
  await settle();
  expect(refreshUser).toHaveBeenCalledTimes(3);
});

it("keeps the War Room lock until a successful read confirms a cached empty list", async () => {
  const { refreshUser } = fieldProfile("world");
  const tab = setup();
  await settle();
  tab.unmount();
  tab.fail(true);
  renderHook(() => useWarRoomWars("own", "world", true, 0), { wrapper: tab.wrapper });
  await settle();
  expect(refreshUser).not.toHaveBeenCalled();
  tab.fail(false);
  await tab.invalidate();
  await settle();
  expect(refreshUser).toHaveBeenCalledTimes(1);
});

it.each(["started", "cancelled", "replaced"])(
  "rechecks an in-flight summary once when a newer profile shows a World War %s",
  async (change) => {
    const { user, refreshUser } = fieldProfile(
      change === "started" ? undefined : "world",
    );
    const world = { ...war(), type: "WORLD_WAR" as const, id: "world" };
    const pending = deferred<Wars>();
    const current = change === "cancelled" ? [] : [{ ...world, id: "new" }];
    const tab = warClient(current);
    tab.read.mockReturnValueOnce(pending.promise);
    const view = renderHook(
      () => useWarRoomWars("own", user.activeWorldWarId, true, 0),
      {
        wrapper: tab.wrapper,
      },
    );
    user.activeWorldWarId = current[0]?.id;
    view.rerender();
    await settle();
    expect(tab.read).toHaveBeenCalledTimes(1);
    pending.resolve(change === "started" ? [] : [world]);
    await settle();
    await settle();
    expect(view.result.current.activeWars).toEqual(current);
    expect(view.result.current.hasWorldWarCard).toBe(change !== "cancelled");
    expect(view.result.current.hasActiveWorldWar).toBe(change !== "cancelled");
    await advance(300_000);
    expect(tab.read).toHaveBeenCalledTimes(2);
    expect(refreshUser).not.toHaveBeenCalled();
  },
);

it.each([
  ["cold", undefined, "world"],
  ["warm", undefined, "world"],
  ["cold", "world", undefined],
  ["cold", "world", "replacement"],
  ["cold", "world", "world"],
] as const)(
  "rechecks a %s Travel read only if its war (%s) differs from the War Room profile (%s)",
  async (cache, inheritedId, currentId) => {
    const world = { ...war(), type: "WORLD_WAR" as const };
    const list = (id?: string): Wars => (id ? [{ ...world, id }] : []);
    const { user, refreshUser } = fieldProfile();
    const tab = warClient();
    const pending = deferred<Wars>();
    const travelReads = cache === "warm" ? 2 : 1;
    if (cache === "cold") tab.read.mockReturnValueOnce(pending.promise);
    const travel = renderHook(() => useWarField(false), { wrapper: tab.wrapper });
    if (cache === "warm") {
      await settle();
      tab.read.mockReturnValueOnce(pending.promise);
      await advance(60_000);
    }
    travel.unmount();
    user.activeWorldWarId = currentId;
    tab.set(list(currentId));
    const room = renderHook(
      () => useWarRoomWars("own", user.activeWorldWarId, true, 0),
      { wrapper: tab.wrapper },
    );
    await settle();
    expect(tab.read).toHaveBeenCalledTimes(travelReads);
    pending.resolve(list(inheritedId));
    await settle();
    await settle();
    await advance(300_000);
    expect(room.result.current.activeWars).toEqual(list(currentId));
    expect(room.result.current.hasActiveWorldWar).toBe(!!currentId);
    expect(tab.read).toHaveBeenCalledTimes(
      travelReads + (inheritedId === currentId ? 0 : 1),
    );
    expect(refreshUser).not.toHaveBeenCalled();
  },
);

it.each(["empty", "WAR_RAID"] as const)(
  "replaces a fresh %s summary on opening the War Room after a World War starts",
  async (type) => {
    const tab = setup(type === "empty" ? [] : [{ ...war(), type, rules: null }]);
    await settle();
    tab.unmount();
    tab.set([{ ...war(), id: "world", type: "WORLD_WAR" }]);
    const open = () => useWarRoomWars("own", "world", true, 0);
    const room = renderHook(open, { wrapper: tab.wrapper });
    expect(room.result.current.activeWars).toEqual([]);
    await settle();
    expect(room.result.current.activeWars?.[0]?.id).toBe("world");
    room.unmount();
    renderHook(open, { wrapper: tab.wrapper });
    await advance(60_000);
    expect(tab.read).toHaveBeenCalledTimes(2);
  },
);

it.each(["WAR_RAID", "SECTOR_WAR"] as const)(
  "replaces an open %s on a profile transition without polling the War Room",
  async (type) => {
    const { refreshUser } = fieldProfile();
    const tab = warClient([{ ...war(), type, rules: null }]);
    let activeWorldWarId: string | undefined;
    const view = renderHook(() => useWarRoomWars("own", activeWorldWarId, true, 0), {
      wrapper: tab.wrapper,
    });
    await settle();
    expect(view.result.current.activeWars?.[0]?.type).toBe(type);
    activeWorldWarId = "world";
    tab.set([{ ...war(), id: activeWorldWarId, type: "WORLD_WAR" }]);
    view.rerender();
    expect(view.result.current.hasActiveWorldWar).toBe(true);
    expect(view.result.current.activeWars).toEqual([]);
    await settle();
    expect(view.result.current.activeWars?.[0]?.id).toBe("world");
    expect(tab.read).toHaveBeenLastCalledWith({ villageId: "own", isSummary: true });
    await advance(60_000);
    expect(tab.read).toHaveBeenCalledTimes(2);

    activeWorldWarId = undefined;
    tab.set([]);
    view.rerender();
    await settle();
    expect(view.result.current.hasActiveWorldWar).toBe(false);
    expect(tab.read).toHaveBeenCalledTimes(3);
    expect(refreshUser).not.toHaveBeenCalled();
  },
);

it("shares an objective cancellation read and skips an already reconciled list", async () => {
  const tab = warClient([war()]);
  let activeWorldWarId: string | undefined;
  const view = renderHook(() => useWarRoomWars("own", activeWorldWarId, true, 0), {
    wrapper: tab.wrapper,
  });
  await settle();
  tab.set([{ ...war(), type: "WORLD_WAR" }]);
  activeWorldWarId = "war";
  const cancellation = tab.invalidate();
  view.rerender();
  await cancellation;
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  tab.set([]);
  await tab.invalidate();
  await settle();
  activeWorldWarId = undefined;
  view.rerender();
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(3);
});

it("rechecks a stale map summary when returning to Active without polling Ended", async () => {
  fieldProfile();
  const tab = warClient();
  const view = renderHook(
    (active: boolean) => useWarRoomWars("own", undefined, active, 0),
    { wrapper: tab.wrapper, initialProps: true },
  );
  await settle();
  view.rerender(false);
  await advance(300_000);
  expect(tab.read).toHaveBeenCalledTimes(1);
  tab.set([war()]);
  view.rerender(true);
  await settle();
  expect(view.result.current.activeWars?.[0]?.id).toBe("war");
  expect(tab.read).toHaveBeenCalledTimes(2);
});

it("rechecks an unchanged in-flight list when returning from Ended with a new war", async () => {
  const { user, refreshUser } = fieldProfile();
  const tab = warClient();
  const view = renderHook(
    (active: boolean) => useWarRoomWars("own", user.activeWorldWarId, active, 0),
    { wrapper: tab.wrapper, initialProps: true },
  );
  await settle();
  const pending = deferred<Wars>();
  tab.read.mockReturnValueOnce(pending.promise);
  const invalidation = tab.invalidate();
  view.rerender(false);
  user.activeWorldWarId = "war";
  tab.set([{ ...war(), type: "WORLD_WAR" }]);
  view.rerender(true);
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  pending.resolve([]);
  await invalidation;
  await settle();
  await settle();
  expect(view.result.current.activeWars?.[0]?.id).toBe("war");
  expect(tab.read).toHaveBeenCalledTimes(3);
  expect(refreshUser).not.toHaveBeenCalled();
});

it("keeps excluded villages locked without retrying a missing participant card", async () => {
  const { refreshUser } = fieldProfile("world");
  const tab = warClient();
  let activeWorldWarId: string | undefined;
  const room = () => useWarRoomWars("own", activeWorldWarId, true, 0, false);
  const view = renderHook(room, { wrapper: tab.wrapper });
  await settle();
  activeWorldWarId = "world";
  view.rerender();
  await settle();
  view.unmount();
  const reopened = renderHook(room, { wrapper: tab.wrapper });
  await advance(60_000);
  expect(reopened.result.current.hasActiveWorldWar).toBe(true);
  expect(reopened.result.current.hasWorldWarCard).toBe(false);
  expect(tab.read).toHaveBeenCalledTimes(2);
  expect(refreshUser).not.toHaveBeenCalled();
});

it("bounds closed discovery to 181 reads per tab over three quiet hours", async () => {
  const tabs = [setup(), setup()];
  await settle();
  for (let index = 0; index < 180; index++) await advance(60_000);
  tabs.forEach((tab) => expect(tab.read).toHaveBeenCalledTimes(181));
});

it("keeps the field and shrine observers quiet through an unchanged live read", async () => {
  fieldProfile();
  const tab = warClient();
  const field = vi.fn();
  const shrine = vi.fn();
  renderHook(() => field(useWarField(true).wars), { wrapper: tab.wrapper });
  renderHook(() => shrine(useActiveWars("own", { polling: "live" }).data), {
    wrapper: tab.wrapper,
  });
  await settle();
  field.mockClear();
  shrine.mockClear();
  const pending = deferred<Wars>();
  tab.read.mockReturnValueOnce(pending.promise);
  await advance(10_000);
  pending.resolve([]);
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  expect(field).not.toHaveBeenCalled();
  expect(shrine).not.toHaveBeenCalled();
});

it("discovers remote participation changes without a notification, including the first war", async () => {
  const tab = setup([], { villageId: "" });
  await settle();
  expect(tab.read).toHaveBeenCalledWith({ villageId: "", isSummary: true });
  tab.set([war()]);
  await advance(59_000);
  expect(tab.result.current.data).toEqual([]);
  await advance(1000);
  expect(tab.result.current.data?.[0]?.id).toBe("war");
  tab.set([]);
  await advance(60_000);
  expect(tab.result.current.data).toEqual([]);
});

it("refreshes immediately on opening, polls live health every 10 seconds and slows on close", async () => {
  const tab = setup([war()]);
  await settle();
  await advance(20_000);
  tab.set([{ ...war(), defenderWarHealth: 9000 }]);
  tab.rerender({ ...tab.initialProps, polling: "live" });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  expect(tab.result.current.data?.[0]?.defenderWarHealth).toBe(9000);
  tab.set([{ ...war(), defenderWarHealth: 8000 }]);
  await advance(10_000);
  expect(tab.read).toHaveBeenCalledTimes(3);
  expect(tab.result.current.data?.[0]?.defenderWarHealth).toBe(8000);
  tab.rerender(tab.initialProps);
  await advance(59_000);
  expect(tab.read).toHaveBeenCalledTimes(3);
  await advance(1000);
  expect(tab.read).toHaveBeenCalledTimes(4);
});

it("deduplicates the initial live read and leaves nonpolling overview queries quiet", async () => {
  const live = setup([war()], { polling: "live" });
  const overview = setup([war()], { polling: false });
  await settle();
  expect(live.read).toHaveBeenCalledTimes(1);
  for (let index = 0; index < 6; index++) await advance(10_000);
  expect(live.read).toHaveBeenCalledTimes(7);
  expect(overview.read).toHaveBeenCalledTimes(1);
});

it.each([-120_000, 120_000])(
  "refreshes preparation and duration deadlines with clock offset %s",
  async (timeDiff) => {
    const startsAt = now - timeDiff + 5000;
    const tab = setup([war(startsAt)], { timeDiff });
    await settle();
    await advance(6000);
    expect(tab.read).toHaveBeenCalledTimes(2);
    // Moving combat to its final seconds also moves the duration boundary.
    tab.set([war(now - timeDiff - 86_400_000 + 5000)]);
    await act(async () => {
      await tab.invalidate();
    });
    await settle();
    expect(tab.read).toHaveBeenCalledTimes(3);
    tab.set([]);
    await advance(6000);
    expect(tab.read).toHaveBeenCalledTimes(4);
    expect(tab.result.current.data).toEqual([]);
  },
);

it("retries missed remote changes after a failed discovery request", async () => {
  const tab = setup([war()]);
  await settle();
  tab.fail(true);
  await advance(60_000);
  expect(tab.read).toHaveBeenCalledTimes(2);
  expect(tab.result.current.data?.[0]?.id).toBe("war");
  tab.fail(false);
  tab.set([]);
  await advance(60_000);
  expect(tab.read).toHaveBeenCalledTimes(3);
  expect(tab.result.current.data).toEqual([]);
});

it("skips hidden and offline interval requests and refreshes on focus and reconnect", async () => {
  const tab = setup([war()]);
  await settle();
  await act(async () => {
    focusManager.setFocused(false);
  });
  await advance(120_000);
  expect(tab.read).toHaveBeenCalledTimes(1);
  tab.set([]);
  await act(async () => {
    focusManager.setFocused(true);
  });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  expect(tab.result.current.data).toEqual([]);
  await act(async () => {
    onlineManager.setOnline(false);
  });
  await advance(120_000);
  expect(tab.read).toHaveBeenCalledTimes(2);
  tab.set([war()]);
  await act(async () => {
    onlineManager.setOnline(true);
  });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(3);
  expect(tab.result.current.data?.[0]?.id).toBe("war");
});

it("refreshes a fresh snapshot on focus/reconnect and invalidates immediately after local actions", async () => {
  const tab = setup([war()]);
  await settle();
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(2);
  await act(async () => {
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
  });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(3);
  tab.set([]);
  await act(async () => {
    await tab.invalidate();
  });
  await settle();
  expect(tab.read).toHaveBeenCalledTimes(4);
  expect(tab.result.current.data).toEqual([]);
});

it("changes the exact village key, preserves server masks and stops disabled or unmounted queries", async () => {
  const masked = war();
  const tab = setup([masked]);
  await settle();
  expect(tab.result.current.data).toEqual([masked]);
  tab.set([]);
  tab.rerender({ ...tab.initialProps, villageId: "other" });
  await settle();
  expect(tab.read).toHaveBeenLastCalledWith({ villageId: "other", isSummary: true });
  expect(tab.result.current.data).toEqual([]);
  tab.rerender({
    ...tab.initialProps,
    villageId: "other",
    enabled: false,
    polling: "live",
  });
  await advance(120_000);
  expect(tab.read).toHaveBeenCalledTimes(2);
  tab.unmount();
  await advance(120_000);
  expect(tab.read).toHaveBeenCalledTimes(2);
});
