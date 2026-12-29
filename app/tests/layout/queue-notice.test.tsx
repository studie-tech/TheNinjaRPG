import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import * as combatEntry from "@/hooks/combatEntry";
import * as navigation from "@/hooks/navigation";
import { useShrineQueueSeat } from "@/hooks/useQueueSeat";
import * as quick from "@/hooks/useQuickPvp";
import * as queueCount from "@/hooks/useRankedQueueCount";
import * as Link from "@/layout/Link";
import { QueueNotice } from "@/layout/QueueNotice";
import { ShrineBattleLobby } from "@/layout/ShrineBattleLobby";
import type { QueuedActivity } from "@/libs/queuedActivity";
import * as toast from "@/libs/toast";
import { shareUserCache } from "@/utils/userCacheSharing";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const leave = {
  raid: vi.fn(),
  shrine: vi.fn(),
  clan: vi.fn(),
  territory: vi.fn(),
  cypher: vi.fn(),
  quick: vi.fn(),
  ranked: vi.fn(),
};
let activity: QueuedActivity;
let status: string;
let rankedOptions: {
  onSuccess: (
    data: RouterOutputs["pvpRank"]["leaveRankedPvpQueue"],
    input: undefined,
    revision: number,
  ) => Promise<void>;
  onError: (error: unknown, input: undefined, revision: number) => void;
  onSettled: (data: { success: boolean } | undefined) => void;
};
const updateUser = vi.fn(async () => true);
const refreshRankedQueueCount = vi.fn(async () => true);
const refreshRankedQueue = vi.fn();
const refreshActivity = vi.fn();
const refreshUser = vi.fn(async () => true);
const readCypherSeat = vi.fn(
  (_input: undefined, _options: { initialData: string; refetchInterval: number }) => ({
    data: "c" as string | null,
    dataUpdatedAt: 1,
    isFetchedAfterMount: true,
    isSuccess: true,
  }),
);
type ReadOptions = {
  refetchInterval: (query: { state: { data: QueuedActivity } }) => number | false;
};
const read = vi.fn((_input: undefined, _options: ReadOptions) => ({ data: activity }));

beforeEach(() => {
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({} as never);
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  vi.spyOn(quick, "useQuickMatch").mockReturnValue(undefined);
  status = "QUEUED";
  for (const mock of [
    ...Object.values(leave),
    read,
    updateUser,
    refreshRankedQueueCount,
    refreshRankedQueue,
    refreshActivity,
    refreshUser,
    readCypherSeat,
  ])
    mock.mockClear();
  vi.spyOn(queueCount, "useRankedQueueCountCache").mockReturnValue({
    refreshRankedQueueCount,
  });
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined as never);
  vi.spyOn(Link, "default").mockImplementation((({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>) as never);
  mockUserContextValue(
    () =>
      ({
        data: { userId: "player", status },
        prepareUserUpdate: () => 7,
        updateUser,
        refreshUser,
      }) as never,
  );
  const mutation = (mutate: () => void) => ({
    useMutation: () => ({ mutate, isPending: false }),
  });
  const utils = {
    pvpRank: { getRankedPvpQueue: { invalidate: refreshRankedQueue } },
    raids: {
      getQueuedActivity: { getData: () => activity, invalidate: refreshActivity },
    },
    war: { getObjectiveWarInfo: { invalidate: vi.fn() } },
    profile: {
      getUser: { getData: () => ({ userData: { userId: "player", status } }) },
    },
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => utils,
    raids: {
      getQueuedActivity: { useQuery: read },
      leaveRaidQueue: mutation(leave.raid),
    },
    quickPvp: { leave: mutation(leave.quick) },
    shrine: { leaveShrineBattle: mutation(leave.shrine) },
    clan: { leaveClanBattle: mutation(leave.clan) },
    territoryWar: { leaveTeam: mutation(leave.territory) },
    war: {
      getCypherQueue: { useQuery: readCypherSeat },
      leaveCypherQueue: mutation(leave.cypher),
    },
    pvpRank: {
      leaveRankedPvpQueue: {
        useMutation: (options: typeof rankedOptions) => {
          rankedOptions = options;
          return { mutate: leave.ranked, isPending: false };
        },
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("queue notice", () => {
  it("stays out of the page, without a read, unless the player is queued", () => {
    status = "AWAKE";
    const view = render(<QueueNotice />);
    expect(view.container.textContent).toBe("");
    expect(read).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: "RAID", sector: 7 }, "raid", "/travel", []],
    [
      { kind: "SHRINE", lobbyId: "l", sector: 7 },
      "shrine",
      "/shrine",
      [{ shrineBattleId: "l" }],
    ],
    [{ kind: "CYPHER_HUNT", lobbyId: "c", sector: 201 }, "cypher", "/travel", []],
    [{ kind: "CLAN", lobbyId: "l" }, "clan", "/clanhall", [{ clanBattleId: "l" }]],
    [
      { kind: "TERRITORY", lobbyId: "l" },
      "territory",
      "/territory-war",
      [{ teamId: "l" }],
    ],
    [{ kind: "QUICK" }, "quick", "/battlearena#Quick%20PvP", []],
    [{ kind: "RANKED" }, "ranked", "/battlearena#PVP%20Rank", []],
  ] as const)("links %j and leaves it", (queued, exit, href, input) => {
    activity = queued;
    const view = render(<QueueNotice />);
    expect(view.getByRole("link").getAttribute("href")).toBe(href);
    fireEvent.click(view.getByRole("button", { name: "Leave queue" }));
    for (const [kind, mock] of Object.entries(leave))
      expect(mock).toHaveBeenCalledTimes(kind === exit ? 1 : 0);
    expect(leave[exit].mock.calls[0]).toEqual([...input]);
  });

  it.each([
    ["DUNGEON", "/dungeon"],
    ["CARAVAN", "/warehouse"],
  ] as const)("only links a %s, which has its own rules for leaving", (kind, href) => {
    activity = { kind };
    const view = render(<QueueNotice />);
    expect(view.getByRole("link").getAttribute("href")).toBe(href);
    expect(view.queryByRole("button")).toBeNull();
  });

  it("uses the confirmed ranked exit patch and shared count reconciliation", async () => {
    activity = { kind: "RANKED" };
    render(<QueueNotice />);
    const result = {
      success: true,
      message: "Left ranked PvP queue",
      userPatch: { status: "AWAKE" as const },
    };
    await rankedOptions.onSuccess(result, undefined, 7);
    expect(updateUser).toHaveBeenCalledWith(result, { revision: 7 });
    expect(refreshRankedQueue).toHaveBeenCalledTimes(1);
    expect(refreshRankedQueueCount).toHaveBeenCalledTimes(1);
  });

  it("reconciles an unconfirmed ranked exit against the captured profile", () => {
    activity = { kind: "RANKED" };
    render(<QueueNotice />);
    rankedOptions.onError(new Error("Connection lost"), undefined, 7);
    rankedOptions.onSettled(undefined);
    expect(updateUser).toHaveBeenCalledWith(undefined, { revision: 7 });
    expect(refreshActivity).toHaveBeenCalledTimes(1);
  });

  it.each(["AWAKE", "BATTLE"])(
    "retries a failed profile read after Cypher seat loss and accepts %s",
    async (confirmedStatus) => {
      activity = { kind: "CYPHER_HUNT", lobbyId: "c", sector: 201 };
      const lostSeat = {
        data: null,
        dataUpdatedAt: 2,
        isFetchedAfterMount: true,
        isSuccess: true,
      };
      readCypherSeat.mockReturnValueOnce({ ...lostSeat, isFetchedAfterMount: false });
      const view = render(<QueueNotice />);
      expect(readCypherSeat.mock.calls[0]![1].initialData).toBe("c");
      expect(readCypherSeat.mock.calls[0]![1].refetchInterval).toBeGreaterThan(0);
      view.rerender(<QueueNotice />);
      expect(refreshUser).not.toHaveBeenCalled();

      refreshUser.mockResolvedValueOnce(false);
      readCypherSeat.mockReturnValueOnce(lostSeat);
      view.rerender(<QueueNotice />);
      await Promise.resolve();
      expect(refreshUser).toHaveBeenCalledTimes(1);
      expect(refreshActivity).not.toHaveBeenCalled();

      readCypherSeat.mockReturnValueOnce({ ...lostSeat, dataUpdatedAt: 3 });
      view.rerender(<QueueNotice />);
      status = confirmedStatus;
      await Promise.resolve();
      view.rerender(<QueueNotice />);
      expect(refreshUser).toHaveBeenCalledTimes(2);
      expect(refreshActivity).not.toHaveBeenCalled();
      expect(updateUser).not.toHaveBeenCalled();
      expect(view.container.textContent).toBe("");
    },
  );

  it("identifies a replacement queue when the profile is still queued", async () => {
    activity = { kind: "CYPHER_HUNT", lobbyId: "other", sector: 201 };
    render(<QueueNotice />);
    await Promise.resolve();
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(refreshActivity).toHaveBeenCalledTimes(1);
  });

  const shrinePage = (team = true) => (
    <>
      <QueueNotice />
      {team && (
        <ShrineBattleLobby
          sectorNumber={7}
          userId="player"
          sideVillageId="own"
          defenderVillageId="target"
        />
      )}
    </>
  );

  it("applies the confirmed wake when a shrine lobby closes during a join", async () => {
    status = "ASLEEP";
    Object.assign(client.api, { shrine: testApi.shrine, useUtils: testApi.useUtils });
    const result: RouterOutputs["shrine"]["joinShrineBattle"] = {
      success: false,
      message: "This shrine battle is no longer available.",
      userRecovery: { userId: "player", activity: { status: "AWAKE" } },
    };
    const cache = new QueryClient();
    const trpc = fakeTrpcClient((path) => {
      if (path === "shrine.joinShrineBattle") return result;
      if (path === "shrine.getShrineBattles")
        return [
          { id: "party", queue: [], createdAt: new Date(), viewerSide: "ATTACKER" },
        ];
      throw new Error(`Unexpected request to ${path}`);
    });
    const view = render(
      <TrpcTestProviders client={trpc} queryClient={cache}>
        {shrinePage()}
      </TrpcTestProviders>,
    );
    try {
      const join = await view.findByRole("button", { name: "Join Attack" });
      await act(async () => fireEvent.click(join));
      expect(toast.showMutationToast).toHaveBeenCalledWith(result, {
        hideSuccess: true,
      });
      expect(updateUser).toHaveBeenCalledWith(result, { revision: 7 });
      expect(refreshUser).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      cache.clear();
    }
  });

  it.each([
    ["AWAKE", "open"],
    ["AWAKE", "remounted"],
    ["BATTLE", "remounted"],
    ["QUEUED", "remounted"],
  ] as const)(
    "reconciles %s once after losing a seat in the %s shrine lobby",
    async (confirmedStatus, lobby) => {
      activity = { kind: "SHRINE", lobbyId: "party", sector: 7 };
      let lobbyId: string | undefined = activity.lobbyId;
      let isSuccess = true;
      let isFetchedAfterMount = true;
      let dataUpdatedAt = 1;
      const mutation = { useMutation: () => ({ mutate: vi.fn() }) };
      Object.assign(client.api.shrine, {
        challengeShrine: mutation,
        joinShrineBattle: mutation,
        initiateShrineBattle: mutation,
        getShrineBattles: {
          useQuery: () => ({
            isSuccess,
            isFetchedAfterMount,
            dataUpdatedAt,
            data: lobbyId ? [{ id: lobbyId, queue: [{ userId: "player" }] }] : [],
          }),
        },
      });
      const view = render(shrinePage());
      expect(view.getByRole("button", { name: "Leave" })).toBeDefined();
      if (lobby === "remounted") {
        // Switching to Solo Battle unmounts only the team lobby.
        view.rerender(shrinePage(false));
        isFetchedAfterMount = false;
      }
      lobbyId = undefined;
      if (!isFetchedAfterMount) view.rerender(shrinePage());
      isFetchedAfterMount = true;
      isSuccess = false;
      view.rerender(shrinePage());
      expect(refreshUser).not.toHaveBeenCalled();

      refreshUser.mockImplementationOnce(async () => {
        status = confirmedStatus;
        return true;
      });
      if (confirmedStatus === "QUEUED")
        refreshActivity.mockImplementationOnce(() => {
          activity = { kind: "SHRINE", lobbyId: "replacement", sector: 7 };
        });
      isSuccess = true;
      dataUpdatedAt++;
      view.rerender(shrinePage());
      await Promise.resolve();
      dataUpdatedAt++;
      view.rerender(shrinePage());
      expect(refreshUser).toHaveBeenCalledTimes(1);
      expect(
        view.getByRole("button", { name: "Create Shrine Attack Party" }),
      ).toBeDefined();
      if (confirmedStatus !== "QUEUED") {
        expect(refreshActivity).not.toHaveBeenCalled();
        expect(view.queryByRole("button", { name: "Leave queue" })).toBeNull();
        return;
      }
      expect(refreshActivity).toHaveBeenCalledTimes(1);
      lobbyId = "replacement";
      dataUpdatedAt++;
      view.rerender(shrinePage());
      fireEvent.click(view.getByRole("button", { name: "Leave queue" }));
      fireEvent.click(view.getByRole("button", { name: "Leave" }));
      expect(leave.shrine.mock.calls).toEqual([
        [{ shrineBattleId: lobbyId }],
        [{ shrineBattleId: lobbyId }],
      ]);
      status = "AWAKE";
      lobbyId = undefined;
      dataUpdatedAt++;
      view.rerender(shrinePage());
      expect(refreshUser).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps a shrine seat across reconnect and retries a failed refresh on the next Team read", async () => {
    Object.assign(client.api, {
      raids: testApi.raids,
      shrine: testApi.shrine,
      useUtils: testApi.useUtils,
    });
    const cache = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: Infinity,
          retry: false,
          structuralSharing: shareUserCache,
        },
      },
    });
    const profileKey = getQueryKey(testApi.profile.getUser, undefined, "query");
    const writeProfile = () =>
      cache.setQueryData(profileKey, { userData: { userId: "player", status } });
    writeProfile();
    refreshUser.mockResolvedValueOnce(false);
    refreshUser.mockImplementationOnce(async () => {
      status = "AWAKE";
      writeProfile();
      return true;
    });
    activity = { kind: "SHRINE", lobbyId: "party", sector: 7 };
    const readActivity = vi.fn(() => activity);
    const readLobby = vi.fn(() =>
      activity.kind === "SHRINE"
        ? [{ id: activity.lobbyId, queue: [{ userId: "player" }] }]
        : [],
    );
    const trpc = fakeTrpcClient((path) =>
      path === "raids.getQueuedActivity" ? readActivity() : readLobby(),
    );
    const page = (team: boolean) => (
      <TrpcTestProviders client={trpc} queryClient={cache}>
        {shrinePage(team)}
      </TrpcTestProviders>
    );
    const view = render(page(true));
    try {
      await view.findByRole("button", { name: "Leave queue" });
      await view.findByRole("button", { name: "Leave" });
      view.rerender(page(false));
      await act(async () => {
        focusManager.setFocused(false);
        activity = { kind: "UNKNOWN" };
        focusManager.setFocused(true);
      });
      await act(async () => {
        onlineManager.setOnline(false);
        onlineManager.setOnline(true);
      });
      view.rerender(page(true));
      // The lobby's next foreground poll confirms the party has disappeared.
      const readTeam = () =>
        act(async () =>
          cache.refetchQueries({
            queryKey: getQueryKey(testApi.shrine.getShrineBattles),
          }),
        );
      await readTeam();
      await view.findByRole("button", { name: "Create Shrine Attack Party" });
      view.rerender(page(true));
      expect(refreshUser).toHaveBeenCalledTimes(1);
      expect(view.getByRole("region", { name: "Queue status" })).toBeDefined();
      await readTeam();
      await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(2));
      expect(readActivity).toHaveBeenCalledTimes(1);
      expect(readLobby).toHaveBeenCalledTimes(3);
      view.rerender(page(true));
      expect(view.queryByRole("region", { name: "Queue status" })).toBeNull();
    } finally {
      view.unmount();
      cache.clear();
      focusManager.setFocused(undefined);
      onlineManager.setOnline(true);
    }
  });

  it.each([
    { kind: "SHRINE", lobbyId: "party", sector: 8 },
    { kind: "CYPHER_HUNT", lobbyId: "boss", sector: 7 },
  ] as const)("ignores an empty shrine lobby for %j", (queued) => {
    activity = queued;
    renderHook(() =>
      useShrineQueueSeat({
        userId: "player",
        sectorNumber: 7,
        confirmedAt: 1,
        isExiting: false,
      }),
    );
    expect(refreshUser).not.toHaveBeenCalled();
  });

  it("waits for details while the queued activity is unknown", () => {
    activity = { kind: "UNKNOWN" };
    const view = render(<QueueNotice />);
    expect(view.getByText("Waiting for queue details...")).toBeTruthy();
    expect(readCypherSeat).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
    expect(view.queryByRole("button")).toBeNull();
    // A seat stored just after the status claim must replace this text with its exit.
    const interval = read.mock.calls[0]![1].refetchInterval;
    expect(interval({ state: { data: { kind: "UNKNOWN" } } })).toBeGreaterThan(0);
    expect(interval({ state: { data: { kind: "RANKED" } } })).toBe(false);
  });
});
