import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as dynamic from "next/dynamic";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import {
  VILLAGE_LEAVE_REQUIRED_RANK,
  WAR_DAILY_TOKEN_DECAY_PERCENT_BASE,
  WAR_DAILY_TOKEN_DECAY_PERCENT_DAY_5,
  WAR_DAILY_TOKEN_DECAY_PERCENT_DAY_8,
  WAR_FUNDS_COST,
  WAR_PURCHASE_SHRINE_TOKEN_COST,
} from "@/drizzle/constants";
import type { Village, VillageAlliance, VillageStructure } from "@/drizzle/schema";
import * as map from "@/hooks/map";
import * as guidance from "@/hooks/useStoryGuidance";
import { AllianceHall } from "@/layout/AllianceHall";
import * as building from "@/layout/Building";
import * as ContentBox from "@/layout/ContentBox";
import * as Image from "@/layout/Image";
import * as GlobalMap from "@/layout/Map";
import * as panel from "@/layout/ObjectiveWarPanel";
import * as worldWarRules from "@/layout/WorldWarRulesForm";
import * as toast from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import type { FetchActiveWarsReturnType } from "@/routers/war";
import { VillageOverviewScreen } from "@/screens/village/VillageOverviewScreen";
import * as UserContext from "@/utils/UserContext";
import { calcStructureUpgrade } from "@/utils/village";
import { defaultWarRules } from "@/validators/war";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { testRouter } from "../setup/router";
import { controllableMutation, stubSelect } from "./helpers/warUi";

// Exercise declarations through WarMap while isolating map rendering and transport.
vi.spyOn(dynamic, "default").mockImplementation(
  () =>
    ((props: { onTileClick: (sector: number) => void }) => (
      <>
        <button type="button" onClick={() => props.onTileClick(102)}>
          Target tile
        </button>
        <button type="button" onClick={() => props.onTileClick(103)}>
          Alliance tile
        </button>
        <button type="button" onClick={() => props.onTileClick(105)}>
          Sector tile
        </button>
      </>
    )) as never,
);
const { WarRoom } = await import("@/layout/WarSystem");
const { WarMap } = await import("@/layout/WarMap");
const { SectorWar } = await import("@/layout/SectorWar");
const { VillageWar } = await import("@/layout/VillageWar");
const activeWarsDefinition = () => ({ path: ["war", "getActiveWars"] });

type MutationResult = { success: boolean; message: string };
const mutation = () => controllableMutation<MutationResult>();

const declarations = mutation();
const declare = declarations.mutate;
const releaseSector = mutation();
const leaveAlliance = mutation();
const declareEnemy = mutation();
const sectorWar = mutation();
const buildShrine = mutation();
const adminEndWar = mutation();
const invalidateAllSectors = vi.fn(async () => {});
const own = {
  id: "own",
  name: "Own",
  leaderUpdatedAt: new Date(0),
  sector: 101,
  type: "VILLAGE",
  allianceSystem: true,
} as Village;
const target = {
  id: "target",
  name: "Target",
  sector: 102,
  type: "VILLAGE",
  allianceSystem: true,
} as Village;
const allied = { ...target, id: "allied", name: "Allied", sector: 103 };
const structures = [
  { id: "mission", name: "Mission Hall", route: "/missionhall" },
  { id: "training", name: "Training Grounds", route: "/traininggrounds" },
  { id: "town", name: "Town Hall", route: "/townhall" },
] as VillageStructure[];
const queryStructures = vi.fn(() => ({ data: structures }));
let user: NonNullable<UserWithRelations>;
let ownsSector = false;
let relationshipStatus: VillageAlliance["status"] = "ENEMY";
let raidOptions: { route: string; block?: string }[] = [];

beforeEach(() => {
  // Isolate globe rendering when another page has already loaded WarMap.
  vi.spyOn(GlobalMap, "default").mockImplementation((props) => (
    <>
      <button type="button" onClick={() => props.onTileClick?.(102)}>
        Target tile
      </button>
      <button type="button" onClick={() => props.onTileClick?.(103)}>
        Alliance tile
      </button>
      <button type="button" onClick={() => props.onTileClick?.(105)}>
        Sector tile
      </button>
    </>
  ));
  installBrowserGlobals();
  vi.clearAllMocks();
  ownsSector = false;
  relationshipStatus = "ENEMY";
  raidOptions = [];
  user = {
    userId: "leader",
    villageId: own.id,
    village: own,
    isOutlaw: false,
  } as NonNullable<UserWithRelations>;
  const invalidate = vi.fn(async () => {});
  invalidateAllSectors.mockClear();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      village: { getSectorOwnerships: { invalidate }, getAlliances: { invalidate } },
      travel: { getAllSectors: { invalidate: invalidateAllSectors } },
      war: { getActiveWars: { invalidate }, getRaidOptions: { invalidate } },
    }),
    travel: {
      getAllSectors: {
        useQuery: () => ({
          data: ownsSector ? [{ villageId: own.id, sectors: [102] }] : [],
        }),
      },
    },
    village: {
      getVillageStructures: { useQuery: queryStructures },
      releaseSector,
      leaveAlliance,
      declareEnemy,
    },
    war: {
      getRules: { useQuery: () => ({ data: undefined }) },
      getRaidOptions: {
        useQuery: () => ({ data: raidOptions, isFetching: false }),
      },
      declareSectorWar: sectorWar,
      declareVillageWarOrRaid: declarations,
      buildShrine,
      adminEndWar,
    },
  });
  vi.spyOn(map, "useMap").mockReturnValue({ globe: {} as never, mapError: false });
  vi.spyOn(UserContext, "useRequiredUserData").mockImplementation(
    () => ({ data: user }) as never,
  );
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select(user) }) as never,
  );
  vi.spyOn(Image, "default").mockImplementation(() => <span />);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  stubSelect("Structure");
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const mount = (hasActiveWorldWar = false) =>
  render(
    <WarMap
      user={user}
      isKage
      hasActiveWorldWar={hasActiveWorldWar}
      villages={ownsSector ? [user.village!] : [user.village!, target, allied]}
      relationships={[
        {
          id: "enemies",
          villageIdA: own.id,
          villageIdB: target.id,
          status: relationshipStatus,
        } as VillageAlliance,
        {
          id: "allies",
          villageIdA: own.id,
          villageIdB: allied.id,
          status: "ALLY",
        } as VillageAlliance,
      ]}
    />,
  );

describe("war room participation", () => {
  const setupRoom = (villages: Village[] = []) => {
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ title, children, topRightContent }) => (
        <>
          <h1>{title}</h1>
          {topRightContent}
          {children}
        </>
      ),
    );
    const activeWars = vi.fn(() => ({ data: [] }));
    const endedWars = vi.fn(() => ({ data: undefined }));
    Object.assign(client.api.village, {
      getAlliances: { useQuery: () => ({ data: { villages, relationships: [] } }) },
    });
    Object.assign(client.api.war, {
      getActiveWars: { useQuery: activeWars, _def: activeWarsDefinition },
      getEndedWars: { useQuery: endedWars },
      getAllyOffers: { useQuery: () => ({ data: [] }) },
      acceptAllyOffer: declarations,
      rejectAllyOffer: declarations,
      cancelAllyOffer: declarations,
    });
    const queryClient = new QueryClient();
    const room = () => (
      <AppRouterContext.Provider value={testRouter("war-room")}>
        <QueryClientProvider client={queryClient}>
          <WarRoom user={user} />
        </QueryClientProvider>
      </AppRouterContext.Provider>
    );
    return { room, activeWars, endedWars };
  };

  it("loads active wars without village membership and keeps village history unavailable", () => {
    user = { ...user, villageId: null, village: null };
    const { room, activeWars, endedWars } = setupRoom();
    const view = render(room());
    expect(activeWars).toHaveBeenCalledWith(
      { villageId: "", isSummary: true },
      expect.objectContaining({ enabled: true }),
    );
    expect(endedWars).toHaveBeenCalledWith(
      { villageId: "" },
      expect.objectContaining({ enabled: false }),
    );
    expect(view.getByRole("heading", { name: "Active Wars" })).toBeDefined();
    expect(view.getByRole("button", { name: "Active" })).toBeDefined();
    expect(view.getByText("No active wars")).toBeDefined();
    expect(view.queryByText("Join a village first")).toBeNull();
    expect(view.queryByRole("button", { name: "Ended" })).toBeNull();
  });

  it.each([
    ["Trigger World War", undefined],
    ["End World War", "world"],
  ] as const)(
    "closes %s in player view without a participant card",
    (name, activeWorldWarId) => {
      user = {
        ...user,
        role: "OWNER",
        playsAsPlayer: false,
        activeWorldWarId,
        village: null,
        villageId: null,
      };
      const { room } = setupRoom();
      Object.assign(client.api.war, {
        triggerWorldWar: mutation(),
        getWorldWarPreview: {
          useQuery: () => ({
            data: { activeWorldWarId, eligibleVillages: [own, target] },
            fetchStatus: "fetching",
            refetch: vi.fn(),
          }),
        },
      });
      const view = render(room());
      fireEvent.click(view.getByRole("button", { name }));
      expect(view.getByRole("dialog")).toBeTruthy();
      user = { ...user, playsAsPlayer: true };
      view.rerender(room());
      expect(view.queryByRole("dialog")).toBeNull();
      expect(view.queryByRole("button", { name })).toBeNull();
      user = { ...user, playsAsPlayer: false };
      view.rerender(room());
      expect(view.getByRole("button", { name })).toBeTruthy();
      expect(view.queryByRole("dialog")).toBeNull();
    },
  );

  it.each([
    ["missing", null],
    ["expired", new Date(0)],
  ] as const)(
    "shows the refreshed profile's cooldown when the alliance list's cooldown is %s",
    (_, warExhaustionEndedAt) => {
      const { room } = setupRoom([{ ...own, warExhaustionEndedAt }]);
      const view = render(room());
      expect(view.queryByText("War Exhaustion")).toBeNull();

      const end = new Date(Date.now() + 60_000);
      user = { ...user, village: { ...own, warExhaustionEndedAt: end } };
      view.rerender(room());
      expect(view.getByText(`Exhaustion ends: ${end.toLocaleString()}`)).toBeDefined();

      user = { ...user, villageId: target.id };
      view.rerender(room());
      expect(view.queryByText("War Exhaustion")).toBeNull();
    },
  );

  it("shows a newer alliance cooldown until it expires with the room open", () => {
    vi.useFakeTimers();
    try {
      user = { ...user, village: { ...own, warExhaustionEndedAt: new Date(0) } };
      const end = new Date(Date.now() + 60_000);
      const { room } = setupRoom([{ ...own, warExhaustionEndedAt: end }]);
      const view = render(room());
      expect(view.getByText(`Exhaustion ends: ${end.toLocaleString()}`)).toBeDefined();
      act(() => {
        vi.advanceTimersByTime(61_000);
      });
      expect(view.queryByText("War Exhaustion")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("World War village restrictions", () => {
  beforeEach(() => {
    user = { ...user, activeWars: [], activeWorldWarId: "world" };
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ children, topRightContent }) => (
        <>
          {topRightContent}
          {children}
        </>
      ),
    );
  });

  it("blocks sending and accepting requests but keeps other diplomacy available", () => {
    const home = { ...own, kageId: user.userId, tokens: WAR_FUNDS_COST };
    user = { ...user, village: home };
    const data = {
      villages: [home, target, allied, { ...target, id: "neutral", name: "Neutral" }],
      relationships: [
        { villageIdA: own.id, villageIdB: target.id, status: "ENEMY" },
        { villageIdA: own.id, villageIdB: allied.id, status: "ALLY" },
      ],
      requests: [
        {
          receiverId: user.userId,
          senderId: "rival",
          sender: { username: "Rival", rank: "JONIN", level: 50 },
          type: "SURRENDER",
          status: "PENDING",
          createdAt: new Date(),
        },
      ],
    };
    Object.assign(client.api.village, {
      getAlliances: { useQuery: () => ({ data }) },
      acceptRequest: mutation(),
      rejectRequest: mutation(),
      cancelRequest: mutation(),
      createRequest: mutation(),
    });
    const hall = () => (
      <AppRouterContext.Provider value={testRouter("alliance")}>
        <AllianceHall user={user} navTabs={null} />
      </AppRouterContext.Provider>
    );
    const view = render(hall());
    const disabled = (name: string) =>
      view.getByRole("button", { name }).hasAttribute("disabled");
    const requests = ["Request Alliance", "Request Surrender", "Accept"];
    expect(view.getByRole("status").textContent).toContain("World War");
    for (const name of requests) expect(disabled(name)).toBe(true);
    for (const name of ["Leave Alliance", "Declare Enemy", "Reject"])
      expect(disabled(name)).toBe(false);
    user = { ...user, activeWorldWarId: undefined };
    view.rerender(hall());
    for (const name of requests) expect(disabled(name)).toBe(false);
  });

  const trainingGrounds = {
    ...structures[1]!,
    villageId: own.id,
    level: 3,
    maxLevel: 10,
    showInVillagePage: true,
    allyAccess: 1,
  };
  const setupOverview = (
    sectorVillage: Village,
    buildings: VillageStructure[] = [],
    timeDiff = 0,
  ) => {
    const villageData = {
      ...sectorVillage,
      tokens: 1_000_000,
      populationCount: 0,
      structureMaintenanceDue: 0,
      structures: buildings,
    };
    vi.spyOn(UserContext, "useRequiredUserDataSelector").mockImplementation(
      (select) => ({ data: select(user) }) as never,
    );
    vi.spyOn(UserContext, "useRequireInVillage").mockImplementation(
      () => ({ userData: user, sectorVillage, access: true, timeDiff }) as never,
    );
    vi.spyOn(guidance, "useStoryGuidance").mockReturnValue({ item: null } as never);
    vi.spyOn(guidance, "useNewSystemBadges").mockReturnValue([]);
    const upgrade = mutation();
    const invalidate = vi.fn(async () => {});
    Object.assign(client.api, {
      kage: { upgradeStructure: upgrade, upsertNotice: mutation() },
      useUtils: () => ({ village: { get: { invalidate } } }),
    });
    const query = {
      data: { villageData },
      dataUpdatedAt: Date.now(),
      isStale: false,
      isFetchedAfterMount: false,
      isFetching: false,
      isSuccess: true,
      refetch: vi.fn(),
    };
    const useQuery = vi.fn(() => query);
    Object.assign(client.api.village, {
      get: { useQuery },
      leaveVillage: mutation(),
    });
    return { villageData, query, useQuery, upgrade, invalidate };
  };

  it("withholds the leave confirmation until the World War ends", () => {
    user = { ...user, rank: VILLAGE_LEAVE_REQUIRED_RANK };
    setupOverview(own);
    const view = render(<VillageOverviewScreen />);
    expect(view.getByRole("status").textContent).toContain("cannot leave");
    expect(view.queryByRole("button", { name: "Leave village" })).toBeNull();
    user = { ...user, activeWorldWarId: undefined };
    view.rerender(<VillageOverviewScreen />);
    expect(view.getByRole("button", { name: "Leave village" })).toBeDefined();
  });

  it("lets a visiting Kage use allied buildings without offering upgrades", () => {
    user = {
      ...user,
      village: { ...own, kageId: user.userId, lastWarEndedAt: new Date() },
    };
    const { query } = setupOverview({ ...allied, kageId: "ally" }, [
      { ...trainingGrounds, villageId: allied.id },
    ]);
    const view = render(<VillageOverviewScreen />);
    expect(view.getByRole("link", { name: "Training Grounds" })).toBeDefined();
    expect(view.queryByRole("button", { name: "Upgrade Training Grounds" })).toBeNull();
    expect(query.refetch).not.toHaveBeenCalled();
  });

  it("refreshes a cached village when the profile sees a new Kage", () => {
    const { query, villageData } = setupOverview({ ...own, kageId: "previous" }, [
      trainingGrounds,
    ]);
    user = { ...user, village: villageData, activeWorldWarId: undefined };
    const view = render(<VillageOverviewScreen />);
    const successor = {
      ...villageData,
      kageId: user.userId,
      leaderUpdatedAt: new Date(),
    };
    user = { ...user, village: successor };
    view.rerender(<VillageOverviewScreen />);
    const name = "Upgrade Training Grounds";
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(query.refetch).toHaveBeenCalledTimes(1);
    query.data.villageData = successor;
    view.rerender(<VillageOverviewScreen />);
    expect(view.getByRole("button", { name })).toBeDefined();
    expect(query.refetch).toHaveBeenCalledTimes(1);
  });

  const setupStronghold = () => {
    const overview = setupOverview({ ...own, type: "STRONGHOLD", kageId: "previous" }, [
      trainingGrounds,
    ]);
    user = {
      ...user,
      isOutlaw: true,
      clanId: "clan",
      clan: { id: "clan", points: 1_000_000 } as typeof user.clan,
      village: overview.villageData,
      activeWorldWarId: undefined,
    };
    return { ...overview, successor: { ...overview.villageData, kageId: user.userId } };
  };

  it("updates Stronghold upgrades on promotion and demotion without a tenure change", () => {
    const { query, villageData, successor } = setupStronghold();
    const view = render(<VillageOverviewScreen />);
    const name = "Upgrade Training Grounds";
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(query.refetch).not.toHaveBeenCalled();

    user = { ...user, village: successor };
    view.rerender(<VillageOverviewScreen />);
    expect(query.refetch).toHaveBeenCalledTimes(1);
    query.data.villageData = successor;
    query.isFetchedAfterMount = true;
    view.rerender(<VillageOverviewScreen />);
    fireEvent.click(view.getByRole("button", { name }));
    expect(view.getByRole("dialog").textContent).toContain("clan points");

    user = { ...user, village: villageData };
    view.rerender(<VillageOverviewScreen />);
    expect(query.refetch).toHaveBeenCalledTimes(2);
    query.isFetching = true;
    view.rerender(<VillageOverviewScreen />);
    expect(view.queryByRole("dialog")).toBeNull();
    query.data.villageData = villageData;
    query.isFetching = false;
    view.rerender(<VillageOverviewScreen />);
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(query.refetch).toHaveBeenCalledTimes(2);
  });

  it("trusts a confirmed Stronghold leader when the profile is behind", () => {
    const { query, successor } = setupStronghold();
    query.data.villageData = successor;
    const view = render(<VillageOverviewScreen />);
    const name = "Upgrade Training Grounds";
    expect(view.queryByRole("button", { name })).toBeNull();
    query.isFetchedAfterMount = true;
    query.isSuccess = false;
    view.rerender(<VillageOverviewScreen />);
    expect(view.queryByRole("button", { name })).toBeNull();
    query.isSuccess = true;
    view.rerender(<VillageOverviewScreen />);
    expect(view.getByRole("button", { name })).toBeDefined();
    expect(query.refetch).toHaveBeenCalledTimes(1);
  });

  it("refreshes each remote payout and a delayed Town Hall discount once", () => {
    const hall = {
      ...structures[2]!,
      level: 2,
      temporaryLevelBonus: 0,
      structureDiscountPerLvl: 2,
    };
    const { query, villageData } = setupOverview({ ...own, kageId: user.userId }, [
      hall,
      trainingGrounds,
    ]);
    const winnings = { ...villageData, lastWarEndedAt: new Date() };
    villageData.tokens = 0;
    const view = render(<VillageOverviewScreen />);
    const name = "Upgrade Training Grounds";
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(query.refetch).not.toHaveBeenCalled();
    user = { ...user, village: { ...winnings, lastWarEndedAt: new Date(1) } };
    view.rerender(<VillageOverviewScreen />);
    expect(query.refetch).toHaveBeenCalledTimes(1);
    // The second payout supersedes a pending read for the first.
    user = { ...user, village: winnings };
    view.rerender(<VillageOverviewScreen />);
    expect(query.refetch).toHaveBeenLastCalledWith();
    expect(query.refetch).toHaveBeenCalledTimes(2);
    query.data.villageData = winnings;
    view.rerender(<VillageOverviewScreen />);
    fireEvent.click(view.getByRole("button", { name }));
    expect(query.refetch).toHaveBeenCalledTimes(2);

    const boostedHall = {
      ...hall,
      temporaryLevelBonus: 6,
      temporaryLevelBonusExpiresAt: new Date(Date.now() + 60_000),
    };
    const boosted = { ...winnings, structures: [boostedHall, trainingGrounds] };
    user = { ...user, village: boosted };
    view.rerender(<VillageOverviewScreen />);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.queryByRole("button", { name })).toBeNull();
    // A failed background read leaves the previous village stale until focus or reconnect.
    query.isStale = true;
    view.rerender(<VillageOverviewScreen />);
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(query.refetch).toHaveBeenCalledTimes(3);
    query.isStale = false;
    query.data.villageData = boosted;
    view.rerender(<VillageOverviewScreen />);
    fireEvent.click(view.getByRole("button", { name }));
    const { total } = calcStructureUpgrade(trainingGrounds, boosted);
    expect(view.getByRole("dialog").textContent).toContain(`total of ${total}`);
    expect(query.refetch).toHaveBeenCalledTimes(3);
  });

  it("keeps the maintenance link available while the village refreshes", () => {
    const { query, villageData } = setupOverview({ ...own, kageId: user.userId }, [
      trainingGrounds,
    ]);
    villageData.structureMaintenanceDue = 100;
    query.isStale = true;
    const view = render(<VillageOverviewScreen />);
    const name = "Pay maintenance to upgrade Training Grounds";
    expect(view.getByRole("link", { name }).getAttribute("href")).toBe(
      "/townhall#Village%20Mission",
    );
    expect(view.queryByRole("button", { name: "Upgrade Training Grounds" })).toBeNull();
  });

  it("withholds stale upgrade quotes and shows when a capped bonus takes effect", () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const hall = {
      ...structures[2]!,
      villageId: own.id,
      level: 1,
      maxLevel: 5,
      showInVillagePage: true,
      structureDiscountPerLvl: 2,
      temporaryLevelCap: 1,
      temporaryLevelBonusExpiresAt: expiresAt,
    };
    const { query, useQuery } = setupOverview({ ...own, kageId: user.userId }, [hall]);
    query.isStale = true;
    const view = render(<VillageOverviewScreen />);
    const name = "Upgrade Town Hall";
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(useQuery).toHaveBeenCalledTimes(1);
    query.isStale = false;
    view.rerender(<VillageOverviewScreen />);
    fireEvent.click(view.getByRole("button", { name }));
    const dialog = view.getByRole("dialog");
    expect(dialog.textContent).toContain(expiresAt.toLocaleString());
    expect(dialog.textContent).toContain("+2% Structure Discount");
    query.data.villageData.structures = [
      { ...hall, temporaryLevelBonusExpiresAt: new Date(0) },
    ];
    view.rerender(<VillageOverviewScreen />);
    expect(dialog.textContent).toContain("Next level provides");
  });

  it("removes the raid notice before the war bonus expires without refetching", () => {
    vi.useFakeTimers();
    try {
      const timeDiff = -120_000;
      const now = Date.now() - timeDiff;
      const grounds = {
        ...trainingGrounds,
        raidBoostExpiresAt: new Date(now + 20_000),
        temporaryLevelBonus: 3,
        temporaryLevelBonusExpiresAt: new Date(now + 60_000),
      };
      const { query } = setupOverview(own, [grounds], timeDiff);
      const view = render(<VillageOverviewScreen />);
      expect(view.getByText(/Raid bonus:/)).toBeDefined();
      act(() => vi.advanceTimersByTime(21_000));
      expect(view.queryByText(/Raid bonus:/)).toBeNull();
      expect(view.getByText("(+3)")).toBeDefined();
      act(() => vi.advanceTimersByTime(40_000));
      expect(view.queryByText("(+3)")).toBeNull();
      expect(query.refetch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("retires an open quote when the Town Hall boost expires and reconciles a rejected price", async () => {
    vi.useFakeTimers();
    try {
      const timeDiff = -120_000;
      const now = new Date(Date.now() - timeDiff);
      const hall = {
        ...structures[2]!,
        villageId: own.id,
        level: 5,
        maxLevel: 10,
        structureDiscountPerLvl: 2,
        temporaryLevelBonus: 6,
        temporaryLevelBonusExpiresAt: new Date(now.getTime() + 60_000),
      };
      const { upgrade, invalidate, villageData } = setupOverview(
        { ...own, kageId: user.userId },
        [hall, trainingGrounds],
        timeDiff,
      );
      const view = render(<VillageOverviewScreen />);
      const open = () => {
        fireEvent.click(view.getByRole("button", { name: "Upgrade Training Grounds" }));
        return view.getByRole("dialog");
      };
      const quoted = calcStructureUpgrade(trainingGrounds, villageData, now).total;
      expect(open().textContent).toContain(`total of ${quoted}`);
      act(() => vi.advanceTimersByTime(61_000));
      expect(view.queryByRole("dialog")).toBeNull();
      expect(upgrade.mutate).not.toHaveBeenCalled();
      expect(invalidate).not.toHaveBeenCalled();
      const fresh = calcStructureUpgrade(
        trainingGrounds,
        villageData,
        hall.temporaryLevelBonusExpiresAt,
      ).total;
      const dialog = open();
      expect(dialog.textContent).toContain(`total of ${fresh}`);
      fireEvent.click(within(dialog).getByRole("button", { name: "Upgrade" }));
      expect(upgrade.mutate.mock.lastCall?.[0]).toMatchObject({ expectedTotal: fresh });
      const rejection = { success: false, message: "The upgrade cost changed." };
      await act(() => upgrade.respond(rejection));
      expect(toast.showMutationToast).toHaveBeenCalledWith(rejection, {
        hideSuccess: true,
      });
      expect(invalidate).toHaveBeenCalledWith({ id: own.id });
      expect(upgrade.mutate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("war declaration targets", () => {
  it.each(["HIDEOUT", "STRONGHOLD"] as const)(
    "explains why %s cannot acquire another sector while retaining owned-sector release",
    (type) => {
      user = { ...user, isOutlaw: true, village: { ...own, type } };
      const view = mount();
      fireEvent.click(view.getByRole("button", { name: "Sector tile" }));
      expect(view.getByText("Factions cannot purchase sectors.")).toBeDefined();
      expect(view.queryByRole("button", { name: "Declare War" })).toBeNull();
      expect(sectorWar.mutate).not.toHaveBeenCalled();
      fireEvent.click(view.getAllByRole("button", { name: /^Close$/ })[0]!);
      ownsSector = true;
      view.rerender(
        <WarMap user={user} isKage villages={[user.village!]} relationships={[]} />,
      );
      fireEvent.click(view.getByRole("button", { name: "Target tile" }));
      fireEvent.click(view.getByRole("button", { name: "Release Sector" }));
      expect(releaseSector.mutate).toHaveBeenCalledWith({ sector: 102 });
    },
  );

  it.each(["Target tile", "Sector tile"])(
    "blocks declarations on %s during a World War",
    (name) => {
      const view = mount(true);
      fireEvent.click(view.getByRole("button", { name }));
      expect(
        view.getByText("New wars and raids cannot start during a World War."),
      ).toBeDefined();
      expect(view.queryByRole("button", { name: "Declare War" })).toBeNull();
    },
  );

  it("continues offering sector declarations to ordinary villages", () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Sector tile" }));
    fireEvent.click(view.getByRole("button", { name: "Declare War" }));
    expect(sectorWar.mutate).toHaveBeenCalledWith({
      sectorId: 105,
      userVillageId: own.id,
    });
  });

  it("declares ordinary village wars against the Town Hall", () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    expect(queryStructures).toHaveBeenLastCalledWith(
      { villageId: target.id },
      expect.objectContaining({ enabled: false }),
    );
    fireEvent.click(view.getByRole("button", { name: "Declare War" }));
    expect(declare).toHaveBeenCalledTimes(1);
    expect(declare).toHaveBeenCalledWith({
      userVillageId: own.id,
      targetVillageId: target.id,
      targetStructureRoute: "/townhall",
    });
  });

  it("explains the daily token decay before sector and village wars", () => {
    const decay = `Each day at war reduces your tokens by ${WAR_DAILY_TOKEN_DECAY_PERCENT_BASE}% (increasing to ${WAR_DAILY_TOKEN_DECAY_PERCENT_DAY_5}% after 5 days and ${WAR_DAILY_TOKEN_DECAY_PERCENT_DAY_8}% after 8 days).`;
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    expect(view.getByRole("dialog").textContent).toContain(`Village Tokens. ${decay}`);
    cleanup();
    const sector = mount();
    fireEvent.click(sector.getByRole("button", { name: "Sector tile" }));
    expect(sector.getByRole("dialog").textContent).toContain(
      `Village Tokens. ${decay}`,
    );
  });

  it("lists the alliances an enemy declaration breaks and the enemies it adds", () => {
    relationshipStatus = "NEUTRAL";
    const rich = { ...own, tokens: 1_000_000_000 } as Village;
    const third = { ...target, id: "third", name: "Third", sector: 104 };
    user = { ...user, village: rich };
    const view = render(
      <WarMap
        user={user}
        isKage
        villages={[rich, target, allied, third]}
        relationships={
          [
            {
              id: "own-target",
              villageIdA: own.id,
              villageIdB: target.id,
              status: "NEUTRAL",
            },
            {
              id: "own-allied",
              villageIdA: own.id,
              villageIdB: allied.id,
              status: "ALLY",
            },
            {
              id: "allied-target",
              villageIdA: allied.id,
              villageIdB: target.id,
              status: "ALLY",
            },
            {
              id: "third-target",
              villageIdA: third.id,
              villageIdB: target.id,
              status: "ALLY",
            },
          ] as VillageAlliance[]
        }
      />,
    );
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    expect(view.getByText("Additional Enemies:").parentElement?.textContent).toBe(
      "Additional Enemies: Third will become enemies",
    );
    expect(view.getByText("Broken Alliances:").parentElement?.textContent).toBe(
      "Broken Alliances: Allied will become neutral",
    );
  });

  it("shows a structure's raid block and holds the raid until another structure is chosen", () => {
    raidOptions = [
      { route: "/missionhall", block: "Raided too recently" },
      { route: "/traininggrounds" },
    ];
    user = { ...user, isOutlaw: true, village: { ...own, type: "HIDEOUT" } };
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    expect(view.getByRole("status").textContent).toBe("Raided too recently");
    expect(
      (view.getByRole("button", { name: "Start Raid" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    const selector = view.getAllByRole("combobox", { name: "Structure" }).at(-1)!;
    fireEvent.change(selector, { target: { value: "/traininggrounds" } });
    expect(view.queryByRole("status")).toBeNull();
    expect(
      (view.getByRole("button", { name: "Start Raid" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("keeps the faction raid default and submits the selected structure", () => {
    user = { ...user, isOutlaw: true, village: { ...own, type: "HIDEOUT" } };
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    expect(queryStructures).toHaveBeenLastCalledWith(
      { villageId: target.id },
      expect.objectContaining({ enabled: true }),
    );
    const selector = view.getAllByRole("combobox", { name: "Structure" }).at(-1)!;
    expect((selector as HTMLSelectElement).value).toBe("/missionhall");
    expect(view.queryByRole("option", { name: "Town Hall" })).toBeNull();
    fireEvent.change(selector, { target: { value: "/traininggrounds" } });
    fireEvent.click(view.getByRole("button", { name: "Start Raid" }));
    expect(declare).toHaveBeenCalledTimes(1);
    expect(declare).toHaveBeenCalledWith({
      userVillageId: own.id,
      targetVillageId: target.id,
      targetStructureRoute: "/traininggrounds",
    });
  });
});

describe("paid sector shrine claims", () => {
  const mountShrine = () =>
    render(
      <SectorWar
        user={user}
        isKage
        war={
          {
            id: "claim-sector",
            attackerVillageId: own.id,
            defenderVillageId: target.id,
            attackerVillage: { ...own, structures: [] },
            defenderVillage: { ...target, structures: [] },
            type: "SECTOR_WAR",
            status: "ACTIVE",
            sector: 105,
            defenderShrineHp: 0,
            startedAt: new Date(),
            endedAt: null,
            lastTokenReductionAt: new Date(),
            warAllies: [],
            attackerShrineHp: 0,
            attackerShrineMaxHp: 0,
            attackerShrineStatus: "CAPTURED",
            defenderShrineMaxHp: 500,
            defenderShrineStatus: "CAPTURED",
            attackerWarHealth: 10000,
            attackerWarHealthMax: 10000,
            defenderWarHealth: 10000,
            defenderWarHealthMax: 10000,
            targetStructureRoute: "/townhall",
            settlement: null,
            settlementPending: false,
            rules: null,
            objectiveState: null,
            combatStartedAt: null,
            winnerVillageId: null,
          } satisfies FetchActiveWarsReturnType
        }
      />,
    );

  it.each(["HIDEOUT", "STRONGHOLD"] as const)(
    "does not offer %s a paid shrine claim from an existing war",
    (type) => {
      user = {
        ...user,
        isOutlaw: true,
        village: { ...own, type, tokens: WAR_PURCHASE_SHRINE_TOKEN_COST },
      };
      const view = mountShrine();
      expect(
        view.getByText(
          "This shrine has been destroyed. Factions cannot purchase sectors.",
        ),
      ).toBeDefined();
      expect(view.queryByRole("button", { name: /Build Shrine/ })).toBeNull();
      expect(buildShrine.mutate).not.toHaveBeenCalled();
    },
  );

  it("continues offering ordinary villages a paid shrine claim", () => {
    user = { ...user, village: { ...own, tokens: WAR_PURCHASE_SHRINE_TOKEN_COST } };
    const view = mountShrine();
    fireEvent.click(view.getAllByRole("button", { name: /Build Shrine/ })[0]!);
    fireEvent.click(view.getByRole("button", { name: "Proceed" }));
    expect(buildShrine.mutate).toHaveBeenCalledWith({ warId: "claim-sector" });
  });

  it("refreshes the war map's sector owners after claiming a shrine", async () => {
    user = { ...user, village: { ...own, tokens: WAR_PURCHASE_SHRINE_TOKEN_COST } };
    mountShrine();
    await act(() => buildShrine.respond({ success: true, message: "Claimed" }));
    expect(invalidateAllSectors).toHaveBeenCalledTimes(1);
  });
});

describe("war map confirmations", () => {
  it("clears a rejected declaration when opening another target from the map", async () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    fireEvent.click(view.getByRole("button", { name: "Declare War" }));
    await act(() =>
      declarations.respond({ success: false, message: "Declaration rejected" }),
    );
    expect(view.getByRole("alert").textContent).toBe("Declaration rejected");
    fireEvent.click(view.getAllByRole("button", { name: /^Close$/ })[0]!);
    expect(view.queryByRole("dialog")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Alliance tile" }));
    expect(view.getByRole("button", { name: "Break Alliance" })).toBeDefined();
    expect(view.queryByRole("alert")?.textContent ?? null).toBeNull();
  });

  for (const scenario of [
    { label: "Declare Enemy", status: "NEUTRAL", action: declareEnemy },
    { label: "Break Alliance", status: "ALLY", action: leaveAlliance },
    { label: "Release Sector", status: "ENEMY", action: releaseSector },
  ] as const) {
    it(`dismisses ${scenario.label} after acceptance and successful completion`, async () => {
      relationshipStatus = scenario.status;
      ownsSector = scenario.action === releaseSector;
      const view = mount();
      fireEvent.click(view.getByRole("button", { name: "Target tile" }));
      expect(view.getByRole("dialog")).toBeDefined();
      fireEvent.click(view.getByRole("button", { name: scenario.label }));
      expect(scenario.action.mutate).toHaveBeenCalledTimes(1);
      expect(view.queryByRole("dialog")).toBeNull();
      await act(() => scenario.action.respond({ success: true, message: "Success" }));
      expect(view.queryByRole("dialog")).toBeNull();
    });
  }

  for (const isOutlaw of [false, true]) {
    it(`keeps a rejected ${isOutlaw ? "raid" : "village war"} open for retry and closes on success`, async () => {
      if (isOutlaw) user = { ...user, isOutlaw, village: { ...own, type: "HIDEOUT" } };
      const label = isOutlaw ? "Start Raid" : "Declare War";
      const view = mount();
      fireEvent.click(view.getByRole("button", { name: "Target tile" }));
      fireEvent.click(view.getByRole("button", { name: label }));
      expect(view.getByRole("dialog").getAttribute("aria-busy")).toBe("true");
      expect(
        view
          .getAllByRole("button", { name: /^Close$/ })
          .every((button) => (button as HTMLButtonElement).disabled),
      ).toBe(true);
      await act(() =>
        declarations.respond({ success: false, message: "Declaration rejected" }),
      );
      expect(view.getByRole("alert").textContent).toBe("Declaration rejected");
      expect(view.getByRole("dialog").getAttribute("aria-busy")).toBe("false");
      expect(
        (view.getByRole("button", { name: label }) as HTMLButtonElement).disabled,
      ).toBe(false);
      fireEvent.click(view.getByRole("button", { name: label }));
      expect(view.queryByRole("alert")).toBeNull();
      expect(declare).toHaveBeenCalledTimes(2);
      await act(() => declarations.respond({ success: true, message: "Success" }));
      expect(view.queryByRole("dialog")).toBeNull();
    });
  }

  it("keeps a transport failure open with feedback and usable controls", async () => {
    const view = mount();
    fireEvent.click(view.getByRole("button", { name: "Target tile" }));
    fireEvent.click(view.getByRole("button", { name: "Declare War" }));
    await act(() => declarations.fail());
    expect(view.getByRole("alert").textContent).toBe(
      "The declaration could not be completed. Please try again.",
    );
    expect(
      (view.getByRole("button", { name: "Declare War" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      view
        .getAllByRole("button", { name: /^Close$/ })
        .every((button) => !(button as HTMLButtonElement).disabled),
    ).toBe(true);
  });
});

describe("objective war townhall health", () => {
  const war = {
    id: "objective-war",
    type: "VILLAGE_WAR",
    status: "ACTIVE",
    rules: defaultWarRules,
    attackerVillageId: "attacker",
    defenderVillageId: "defender",
    warAllies: [
      {
        villageId: "attacker-ally",
        supportVillageId: "attacker",
        village: { name: "Attacking ally" },
      },
      {
        villageId: "defender-ally",
        supportVillageId: "defender",
        village: { name: "Defending ally" },
      },
    ],
    attackerVillage: {
      id: "attacker",
      name: "Attacker",
      structures: [{ route: "/townhall" }],
    },
    defenderVillage: {
      id: "defender",
      name: "Defender",
      structures: [{ route: "/townhall" }],
    },
    startedAt: new Date(),
    lastTokenReductionAt: new Date(),
    targetStructureRoute: "/townhall",
    attackerWarHealth: 10000,
    defenderWarHealth: 10000,
    attackerWarHealthMax: 10000,
    defenderWarHealthMax: 10000,
  } as FetchActiveWarsReturnType;
  const freshWar = { ...war, attackerWarHealth: 9700, defenderWarHealth: 8200 };
  const invalidateActive = vi.fn();
  const refreshUser = vi.fn();
  let response: FetchActiveWarsReturnType | null | undefined;
  let pollInterval: (query: {
    state: { data?: { war: FetchActiveWarsReturnType } | null };
  }) => number | false;

  beforeEach(() => {
    response = undefined;
    vi.spyOn(UserContext, "useUserDataSelector").mockImplementation(
      (select) => ({ data: select(user), refreshUser }) as never,
    );
    const mutation = {
      useMutation: () => ({ mutate: vi.fn(), isPending: false }),
    };
    const cache = { invalidate: vi.fn() };
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({
        war: {
          getActiveWars: { invalidate: invalidateActive },
          getRaidOptions: cache,
          getEndedWars: cache,
          getAllyOffers: cache,
          getWarCampNotices: cache,
          getWarCypherNotices: cache,
          getWorldWarPreview: cache,
        },
      }),
      war: {
        getObjectiveWarInfo: {
          useQuery: (
            _input: unknown,
            options: { refetchInterval: typeof pollInterval },
          ) => {
            pollInterval = options.refetchInterval;
            return { data: response ? { war: response } : response };
          },
        },
        getWarKills: { useQuery: () => ({}) },
        getWarKillStats: { useQuery: () => ({}) },
        getAllyOffers: { useQuery: () => ({ data: [] }) },
        acceptAllyOffer: mutation,
        rejectAllyOffer: mutation,
        cancelAllyOffer: mutation,
        createAllyOffer: mutation,
        surrender: mutation,
        buildShrine: mutation,
        adminEndWar: mutation,
      },
    });
    vi.spyOn(panel, "ObjectiveWarPanel").mockImplementation(() => null);
    vi.spyOn(building, "default").mockImplementation(() => null);
    vi.spyOn(Image, "default").mockImplementation(() => null);
  });

  it.each(["SECTOR_WAR", "VILLAGE_WAR"] as const)(
    "closes the administrative end confirmation for %s in player view",
    (type) => {
      const Card = type === "SECTOR_WAR" ? SectorWar : VillageWar;
      const card = (playsAsPlayer: boolean) => (
        <Card
          war={{ ...war, type }}
          user={{ ...user, role: "CONTENT", playsAsPlayer }}
          isKage={false}
        />
      );
      const view = render(card(false));
      const name = /end (sector|village) war objective-war/i;
      fireEvent.click(view.getByRole("button", { name }));
      expect(view.getByRole("dialog")).toBeTruthy();
      view.rerender(card(true));
      expect(view.queryByRole("dialog")).toBeNull();
      expect(view.queryByRole("button", { name })).toBeNull();
      view.rerender(card(false));
      expect(view.getByRole("button", { name })).toBeTruthy();
      expect(view.queryByRole("dialog")).toBeNull();
    },
  );

  const expectHealth = (view: ReturnType<typeof render>, health: number[]) => {
    const labels = view.getAllByText(/^HP \(/);
    expect(labels.map((label) => label.textContent)).toEqual(
      health.map((current) => `HP (${current} / 10000)`),
    );
    labels.forEach((label, index) => {
      const width = (
        label.closest(".group")!.querySelector(".bg-red-500") as HTMLElement
      ).style.width;
      expect(width.endsWith("%")).toBe(true);
      expect(Number.parseFloat(width)).toBeCloseTo((health[index]! / 10000) * 100, 10);
    });
  };

  const viewers = [
    ["attacker", true],
    ["attacker-ally", true],
    ["defender", false],
    ["defender-ally", false],
  ] as const;

  it("keeps masked kill history and statistics readable while preserving ordinary and self navigation", () => {
    const push = vi.fn();
    const router = {
      back: vi.fn(),
      forward: vi.fn(),
      refresh: vi.fn(),
      push,
      replace: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: "war-history",
    };
    // Bun preserves module mocks across files, so bind the hook to this test's router.
    vi.spyOn(navigation, "useRouter").mockReturnValue(router);
    const identities = [
      { userId: null, username: "Mercenary" },
      { userId: "ordinary", username: "Ordinary" },
      { userId: user.userId, username: "Self" },
    ];
    Object.assign(client.api.war, {
      getWarKills: {
        useQuery: () => ({
          data: identities.map((identity, index) => ({
            id: `kill-${index}`,
            killerId: identity.userId,
            killer: { ...identity, avatar: "" },
            victim: { userId: "victim", username: "Victim", avatar: "" },
            killerVillage: { name: "Attacker" },
            victimVillage: { name: "Defender" },
            killedAt: new Date(),
            sector: 1,
            shrineHpChange: 0,
            townhallHpChange: 0,
          })),
        }),
      },
      getWarKillStats: {
        useQuery: () => ({
          data: identities.map((identity) => ({
            killerId: identity.userId,
            killerUsername: identity.username,
            killerAvatar: "",
            villageName: null,
            count: 1,
          })),
        }),
      },
    });
    const view = render(
      <AppRouterContext.Provider value={router}>
        <VillageWar war={{ ...war, rules: null }} user={user} isKage={false} />
      </AppRouterContext.Provider>,
    );
    for (const icon of ["swords", "trophy"]) {
      fireEvent.click(
        view.container.querySelector(`.lucide-${icon}`)!.closest("button")!,
      );
      const rows = within(view.getByRole("dialog")).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(3);
      expect(rows[0]!.textContent).toContain("Mercenary");
      expect(rows[0]!.classList.contains("cursor-pointer")).toBe(false);
      expect(within(rows[0]!).queryByRole("link")).toBeNull();
      for (const index of [1, 2]) {
        expect(within(rows[index]!).getByRole("link").getAttribute("href")).toBe(
          `/userid/${identities[index]!.userId}`,
        );
      }
      fireEvent.click(
        within(view.getByRole("dialog")).getAllByRole("button", { name: "Close" })[0]!,
      );
    }
  });

  it.each(viewers)(
    "shows the latest initial snapshot to %s",
    (villageId, isAttacker) => {
      response = freshWar;
      const user = {
        userId: "viewer",
        villageId,
        role: "USER",
      } as NonNullable<UserWithRelations>;
      const view = render(<VillageWar war={war} user={user} isKage={false} />);
      expectHealth(view, isAttacker ? [9700, 8200] : [8200, 9700]);
    },
  );

  it.each([
    ["neutral", "attacker", true],
    [null, "attacker", true],
    ["defender", "attacker", true],
    ["neutral", "defender", false],
    [null, "defender", false],
  ] as const)(
    "uses the hired %s player's %s side for the heading and health order",
    (villageId, sideVillageId, isAttacker) => {
      response = {
        ...freshWar,
        warMercenaries: [
          {
            id: "contract",
            warId: war.id,
            sideVillageId,
            userId: "viewer",
            invitedById: "kage",
            tokens: 4,
            slot: 1,
            createdAt: new Date(),
            acceptedAt: new Date(),
            endedAt: null,
            activeSlot: 1,
            activeUserId: "viewer",
            invitedUserId: "viewer",
          },
        ],
      };
      const user = {
        userId: "viewer",
        villageId,
        role: "USER",
      } as NonNullable<UserWithRelations>;
      const view = render(<VillageWar war={war} user={user} isKage={false} />);
      expect(
        view.getByRole("heading", {
          name: `${isAttacker ? "Attacking Defender" : "Defending Against Attacker"} - Village war`,
        }),
      ).toBeDefined();
      expectHealth(view, isAttacker ? [9700, 8200] : [8200, 9700]);
    },
  );

  it.each(viewers)(
    "refreshes visible health after polling for %s",
    (villageId, isAttacker) => {
      const user = {
        userId: "viewer",
        villageId,
        role: "USER",
      } as NonNullable<UserWithRelations>;
      const view = render(<VillageWar war={war} user={user} isKage={false} />);
      expectHealth(view, [10000, 10000]);

      response = freshWar;
      view.rerender(<VillageWar war={war} user={user} isKage={false} />);
      expectHealth(view, isAttacker ? [9700, 8200] : [8200, 9700]);

      response = { ...freshWar, attackerWarHealth: 9740, defenderWarHealth: 7900 };
      view.rerender(<VillageWar war={war} user={user} isKage={false} />);
      expectHealth(view, isAttacker ? [9740, 7900] : [7900, 9740]);
    },
  );

  it("shows the polled outcome, removes active actions and stops polling when a war ends", () => {
    const user = {
      userId: "viewer",
      villageId: "attacker",
      role: "OWNER",
    } as NonNullable<UserWithRelations>;
    const view = render(<VillageWar war={war} user={user} isKage />);
    expect(
      view.getByRole("button", { name: "Surrender war objective-war" }),
    ).toBeDefined();
    expect(view.getByRole("button", { name: /Administratively end/ })).toBeDefined();
    expect(pollInterval({ state: {} })).toBe(10000);

    response = { ...freshWar, status: "ATTACKER_VICTORY", endedAt: new Date() };
    view.rerender(<VillageWar war={war} user={user} isKage />);
    expect(view.getByText("Outcome: Victory")).toBeDefined();
    expect(view.getByText(/^Ended:/)).toBeDefined();
    expect(
      view.queryByRole("button", { name: "Surrender war objective-war" }),
    ).toBeNull();
    expect(view.queryByRole("button", { name: /Administratively end/ })).toBeNull();
    expect(view.queryByText(/^HP \(/)).toBeNull();
    expect(pollInterval({ state: { data: { war: response } } })).toBe(false);
    expect(refreshUser).not.toHaveBeenCalled();
  });

  it.each(["attacker", "defender"])(
    "shows a remote cancellation to the %s and refreshes the active list once",
    (villageId) => {
      const viewer = { ...user, villageId };
      response = freshWar;
      const view = render(<VillageWar war={war} user={viewer} isKage />);
      expect(invalidateActive).not.toHaveBeenCalled();
      expect(refreshUser).not.toHaveBeenCalled();
      response = { ...freshWar, status: "CANCELLED", endedAt: new Date() };
      view.rerender(<VillageWar war={war} user={viewer} isKage />);
      view.rerender(<VillageWar war={war} user={viewer} isKage />);
      expect(view.getByText("Outcome: Cancelled")).toBeDefined();
      expect(view.queryByRole("button", { name: /Surrender war/ })).toBeNull();
      expect(pollInterval({ state: { data: { war: response } } })).toBe(false);
      expect(invalidateActive).toHaveBeenCalledTimes(1);
      expect(refreshUser).toHaveBeenCalledTimes(1);
    },
  );

  it("refreshes the active list when a cancelled war no longer includes the viewer", () => {
    response = freshWar;
    const view = render(<VillageWar war={war} user={user} isKage={false} />);
    response = null;
    view.rerender(<VillageWar war={war} user={user} isKage={false} />);
    expect(view.queryByText(/^HP \(/)).toBeNull();
    expect(pollInterval({ state: { data: null } })).toBe(false);
    expect(invalidateActive).toHaveBeenCalledTimes(1);
    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it.each(
    viewers.flatMap(([villageId, isAttacker]) =>
      (
        [
          ["ATTACKER_VICTORY", isAttacker ? "Victory" : "Defeat"],
          ["DEFENDER_VICTORY", isAttacker ? "Defeat" : "Victory"],
          ["DRAW", "War ended in a Draw"],
        ] as const
      ).map(([status, label]) => [villageId, status, label] as const),
    ),
  )("shows %s the %s outcome as %s", (villageId, status, label) => {
    const user = {
      userId: "viewer",
      villageId,
      role: "USER",
    } as NonNullable<UserWithRelations>;
    response = { ...war, status, endedAt: new Date() };
    const view = render(<VillageWar war={war} user={user} isKage={false} />);
    const colour = {
      Victory: "text-green-500",
      Defeat: "text-red-500",
      "War ended in a Draw": "text-yellow-500",
    }[label];
    expect(view.getByText(`Outcome: ${label}`).className).toBe(`font-bold ${colour}`);
  });

  it.each(viewers)(
    "lists the viewer's side first on shrines and supporting forces for %s",
    (villageId, isAttacker) => {
      const user = {
        userId: "viewer",
        villageId,
        role: "USER",
      } as NonNullable<UserWithRelations>;
      const shrineWar = {
        ...war,
        rules: null,
        attackerWarHealth: 9000,
        defenderWarHealth: 8000,
        attackerShrineHp: 400,
        attackerShrineMaxHp: 500,
        attackerShrineStatus: "ACTIVE",
        defenderShrineHp: 0,
        defenderShrineMaxHp: 500,
        defenderShrineStatus: "CAPTURED",
      } as unknown as FetchActiveWarsReturnType;
      const view = render(<VillageWar war={shrineWar} user={user} isKage={false} />);
      const order = isAttacker ? ["Attacker", "Defender"] : ["Defender", "Attacker"];
      expect(view.getAllByText(/ Shrine$/).map((label) => label.textContent)).toEqual(
        order.map((name) => `${name} Shrine`),
      );
      expect(
        view
          .getAllByText(/^(Captured|Damaged|Active)$/)
          .map((badge) => badge.textContent),
      ).toEqual(isAttacker ? ["Active", "Captured"] : ["Captured", "Active"]);
      const own = isAttacker
        ? (["HP (9000 / 10000)", "HP (400 / 500)"] as const)
        : (["HP (8000 / 10000)", "HP (0 / 500)"] as const);
      const enemy = isAttacker
        ? (["HP (8000 / 10000)", "HP (0 / 500)"] as const)
        : (["HP (9000 / 10000)", "HP (400 / 500)"] as const);
      expect(view.getAllByText(/^HP \(/).map((label) => label.textContent)).toEqual([
        own[0],
        enemy[0],
        own[1],
        enemy[1],
      ]);
      const forces = view.getByText("Supporting Forces").parentElement!;
      expect(
        [...forces.querySelectorAll("p.text-muted-foreground")].map(
          (name) => name.textContent,
        ),
      ).toEqual(order);
      expect(
        [...forces.querySelectorAll("span.text-sm")].map((ally) => ally.textContent),
      ).toEqual(
        isAttacker
          ? ["Attacking ally", "Defending ally"]
          : ["Defending ally", "Attacking ally"],
      );
    },
  );

  it("does not poll historical objective wars", () => {
    const user = {
      userId: "viewer",
      villageId: "attacker",
      role: "USER",
    } as NonNullable<UserWithRelations>;
    render(
      <VillageWar
        war={{ ...war, status: "DRAW", endedAt: new Date() }}
        user={user}
        isKage={false}
      />,
    );
    expect(pollInterval({ state: {} })).toBe(false);
  });

  describe("war room offers", () => {
    const person = {
      username: "Kage",
      level: 100,
      rank: "JONIN",
      isElder: true,
      village: null,
    };
    const offer = (id: string, relatedId: string, senderId: string) => ({
      id,
      relatedId,
      senderId,
      receiverId: senderId === "kage" ? "other" : "kage",
      status: "PENDING",
      type: "WAR_ALLY",
      value: 10,
      createdAt: new Date(),
      sender: person,
      receiver: person,
    });
    const mountRoom = (
      requests: ReturnType<typeof offer>[],
      overrides: Partial<NonNullable<UserWithRelations>> = {},
    ) => {
      vi.spyOn(ContentBox, "default").mockImplementation(({ title, children }) => (
        <>
          <h1>{title}</h1>
          {children}
        </>
      ));
      const kage = {
        userId: "kage",
        villageId: "attacker",
        isOutlaw: false,
        village: { id: "attacker", kageId: "kage" },
        ...overrides,
      } as NonNullable<UserWithRelations>;
      const offers = { useQuery: () => ({ data: requests }) };
      Object.assign(client.api, {
        useUtils: () => ({ war: { getAllyOffers: { invalidate: vi.fn() } } }),
        travel: { getAllSectors: { useQuery: () => ({ data: [] }) } },
        village: {
          getAlliances: {
            useQuery: () => ({ data: { villages: [], relationships: [] } }),
          },
          getVillageStructures: { useQuery: () => ({ data: [] }) },
          releaseSector,
          leaveAlliance,
          declareEnemy,
        },
      });
      Object.assign(client.api.war, {
        getActiveWars: {
          useQuery: () => ({ data: [war] }),
          _def: activeWarsDefinition,
        },
        getEndedWars: { useQuery: () => ({ data: undefined }) },
        getAllyOffers: offers,
        getRules: { useQuery: () => ({ data: undefined }) },
        getRaidOptions: { useQuery: () => ({ data: [], isFetching: false }) },
        declareSectorWar: sectorWar,
        declareVillageWarOrRaid: declarations,
        buildShrine,
      });
      return render(
        <AppRouterContext.Provider value={testRouter("war-offers")}>
          <QueryClientProvider client={new QueryClient()}>
            <WarRoom user={kage} />
          </QueryClientProvider>
        </AppRouterContext.Provider>,
      );
    };

    it("lists an offer once, on its war's card", () => {
      const view = mountRoom([offer("sent", war.id, "kage")]);
      expect(view.getAllByRole("button", { name: "Cancel" })).toHaveLength(1);
      expect(view.getByRole("heading", { name: "War Ally Offers" })).toBeDefined();
      expect(view.queryByRole("heading", { name: "War Contract Offers" })).toBeNull();
    });

    it("keeps offers for other wars on the board", () => {
      const view = mountRoom([
        offer("sent", war.id, "kage"),
        offer("received", "other-war", "other"),
      ]);
      expect(view.getAllByRole("button", { name: "Cancel" })).toHaveLength(1);
      expect(view.getAllByRole("button", { name: "Accept" })).toHaveLength(1);
      expect(view.getByRole("heading", { name: "War Contract Offers" })).toBeDefined();
    });

    it("keeps every offer on the board for factions, whose cards list none", () => {
      const view = mountRoom([offer("sent", war.id, "kage")], { isOutlaw: true });
      expect(view.getAllByRole("button", { name: "Cancel" })).toHaveLength(1);
      expect(view.queryByRole("heading", { name: "War Ally Offers" })).toBeNull();
      expect(view.getByRole("heading", { name: "War Contract Offers" })).toBeDefined();
    });

    it("explains an empty board", () => {
      const view = mountRoom([]);
      expect(view.getByText("No pending war participation requests")).toBeDefined();
    });

    it("locks declarations and cancelled offers but keeps administration without a participant card", () => {
      vi.spyOn(worldWarRules, "WorldWarAdminControls").mockReturnValue(
        <p>War controls</p>,
      );
      const view = mountRoom([offer("received", "other-war", "other")], {
        role: "OWNER",
        activeWorldWarId: "world",
        village: { ...own, id: "attacker", kageId: "kage", pvpDisabled: true },
      });
      expect(view.getByText("War controls")).toBeDefined();
      expect(
        view.getByText("No active wars are listed for your settlement."),
      ).toBeDefined();
      expect(view.queryByRole("heading", { name: "War Contract Offers" })).toBeNull();
      expect(view.queryByRole("button", { name: "Accept" })).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Sector tile" }));
      expect(
        view.getByText("New wars and raids cannot start during a World War."),
      ).toBeDefined();
    });
  });
});
