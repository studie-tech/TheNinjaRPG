import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import * as useSize from "@radix-ui/react-use-size";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render as renderView,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import {
  VILLAGE_SYNDICATE_ID,
  WAR_CAMP_SCORE_PER_WIN,
  WAR_ESPIONAGE_TARGET,
} from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as navigation from "@/hooks/navigation";
import { WorldWarCard } from "@/layout/WorldWarCard";
import { WorldWarPanel } from "@/layout/WorldWarPanel";
import type { UserWithRelations } from "@/routers/profile";
import * as userContext from "@/utils/UserContext";
import { defaultWorldWarRules } from "@/validators/war";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";

const NOW = Date.parse("2026-06-01T12:00:00Z");

const espionageMission = {
  questId: "mission",
  name: "Mission",
  objective: { task: "espionage", id: "obj", value: 10, durationSeconds: 60 },
};

const makeWorldWarInfo = (overrides: Record<string, unknown> = {}) => ({
  war: {
    id: "ww-1",
    type: "WORLD_WAR" as const,
    status: "ACTIVE" as const,
    startedAt: new Date(NOW - 3_600_000),
    combatStartedAt: new Date(NOW - 3_600_000),
    endedAt: null,
    rules: { ...defaultWorldWarRules },
    attackerVillageId: "",
    defenderVillageId: "",
    winnerVillageId: null,
    winnerVillage: null,
    warAllies: [],
    warMercenaries: [],
    participants: [
      {
        id: "wp-1",
        warId: "ww-1",
        villageId: "v-1",
        warHealth: 18_500,
        warHealthMax: 20_000,
        espionage: WAR_ESPIONAGE_TARGET,
        eliminatedAt: null,
        village: {
          id: "v-1",
          name: "Konoki",
          sector: 10,
          type: "VILLAGE",
        },
      },
      {
        id: "wp-2",
        warId: "ww-1",
        villageId: "v-2",
        warHealth: 12_000,
        warHealthMax: 20_000,
        espionage: 25,
        eliminatedAt: null,
        village: {
          id: "v-2",
          name: "Shroud",
          sector: 20,
          type: "VILLAGE",
        },
      },
      {
        id: "wp-3",
        warId: "ww-1",
        villageId: VILLAGE_SYNDICATE_ID,
        warHealth: 0,
        warHealthMax: 20_000,
        espionage: 0,
        eliminatedAt: new Date(NOW - 600_000),
        village: {
          id: VILLAGE_SYNDICATE_ID,
          name: "Syndicate",
          sector: 484,
          type: "OUTLAW",
        },
      },
    ],
    warObjectives: [
      {
        id: "wo-3",
        warId: "ww-1",
        villageId: VILLAGE_SYNDICATE_ID,
        sector: 303,
        hp: 5000,
        maxHp: 5000,
        isTemporary: true,
        destroyed: false,
      },
      {
        id: "wo-1",
        warId: "ww-1",
        villageId: "v-1",
        sector: 101,
        hp: 5000,
        maxHp: 5000,
        isTemporary: true,
        destroyed: false,
      },
      {
        id: "wo-2",
        warId: "ww-1",
        villageId: "v-2",
        sector: 202,
        hp: 3000,
        maxHp: 5000,
        isTemporary: true,
        destroyed: false,
      },
    ],
  },
  missions: [],
  camps: [
    {
      id: "camp-1",
      warId: "ww-1",
      guardianId: "g-1",
      sector: 300,
      startsAt: new Date(NOW - 60_000),
      endsAt: new Date(NOW + 3_600_000),
      attackerScore: 0,
      defenderScore: 0,
      resolvedAt: null,
      scores: [
        { campId: "camp-1", villageId: "v-1", score: 15 },
        { campId: "camp-1", villageId: "v-2", score: 10 },
      ],
    },
  ],
  cypherHunts: [
    {
      id: "hunt-1",
      warId: "ww-1",
      startsAt: new Date(NOW - 60_000),
      endsAt: new Date(NOW + 3_600_000),
      target: 100,
      ownProgress: 60,
      activeTeamCount: 0,
      enemyProgress: 80,
      decryptedAt: null,
      enemyDecrypted: false,
      sector: null,
      ownBossMaxHealth: 1000,
      ownBossCurrentHealth: 1000,
      enemyBossMaxHealth: 100,
      enemyBossCurrentHealth: 100,
      winnerVillageId: null,
      resolvedAt: null,
      rivals: [
        {
          villageId: VILLAGE_SYNDICATE_ID,
          villageName: "Syndicate",
          progress: 100,
          decrypted: true,
          bossHpPercent: 12,
        },
        {
          villageId: "v-2",
          villageName: "Shroud",
          progress: 80,
          decrypted: false,
          bossHpPercent: 100,
        },
      ],
    },
  ],
  cypherTeams: [],
  canDecrypt: false,
  userCypherTeamId: null,
  dailyKills: { "v-1": 12, "v-2": 4 },
  isPartialFirstDay: false,
  nextResetAt: new Date(NOW + 43_200_000),
  viewerParticipant: {
    id: "wp-1",
    warId: "ww-1",
    villageId: "v-1",
    warHealth: 18_500,
    warHealthMax: 20_000,
    espionage: WAR_ESPIONAGE_TARGET,
    eliminatedAt: null,
  },
  contributions: [],
  combatContributions: [],
  attempt: null,
  ...overrides,
});

let cache: QueryClient;
const render = (ui: ReactNode) =>
  renderView(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    ),
  });

let info: ReturnType<typeof makeWorldWarInfo>;
let isRemoved: boolean;
const invalidateActive = vi.fn();
const invalidateEnded = vi.fn();
const invalidatePreview = vi.fn();
const invalidateCamps = vi.fn();
const invalidateCyphers = vi.fn();
const invalidateVillage = vi.fn();
const setCyphers = vi.fn();
const objectiveRefetch = vi.fn();
const refreshUser = vi.fn(async () => true);
let profileWarId: string;
let viewerVillageId: string;
let viewerSector: number;
let timeDiff: number;

const settleWorldWar = (winnerVillageId: string | null, winnerHealth = 0) => {
  const participants = info.war.participants.map((p) => {
    const won = p.villageId === winnerVillageId;
    return {
      ...p,
      warHealth: won ? winnerHealth : 0,
      eliminatedAt: won ? null : (p.eliminatedAt ?? new Date(NOW)),
      placement: p.eliminatedAt ? 3 : won || !winnerVillageId ? 1 : 2,
    };
  });
  info = makeWorldWarInfo({
    war: {
      ...info.war,
      participants,
      endedAt: new Date(NOW),
      status: winnerVillageId ? "COMPLETED" : "DRAW",
      winnerVillageId,
      winnerVillage: participants.find((p) => p.villageId === winnerVillageId)?.village,
    },
    dailyKills: { ...info.dailyKills, [VILLAGE_SYNDICATE_ID]: 30 },
    viewerParticipant: participants.find((p) => p.villageId === viewerVillageId),
  });
};

beforeEach(() => {
  installBrowserGlobals();
  vi.clearAllMocks();
  vi.useFakeTimers();
  setSystemTime(NOW);
  viewerSector = 202;
  timeDiff = 0;
  viewerVillageId = "v-1";
  profileWarId = "ww-1";
  isRemoved = false;
  info = makeWorldWarInfo();
  cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const noopMutation = () => ({ mutate: vi.fn(), isPending: false });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      village: { get: { invalidate: invalidateVillage } },
      war: {
        getObjectiveWarInfo: { invalidate: vi.fn() },
        getActiveWars: { invalidate: invalidateActive },
        getEndedWars: { invalidate: invalidateEnded },
        getWorldWarPreview: { invalidate: invalidatePreview },
        getRaidOptions: { invalidate: vi.fn() },
        getAllyOffers: { invalidate: vi.fn() },
        getWarCampNotices: { invalidate: invalidateCamps },
        getWarCypherNotices: {
          invalidate: invalidateCyphers,
          getData: () => [{ id: "hunt-1" }],
          setData: setCyphers,
        },
      },
    }),
    war: {
      getObjectiveWarInfo: {
        _def: () => ({ path: ["war", "getObjectiveWarInfo"] }),
        useQuery: vi.fn(() => ({
          data: isRemoved ? null : info,
          dataUpdatedAt: Date.now(),
          error: null,
          isPending: false,
          refetch: objectiveRefetch,
        })),
      },
      adminEndWar: { useMutation: noopMutation },
      startWarMission: { useMutation: noopMutation },
      completeWarMission: { useMutation: noopMutation },
      cancelWarMission: { useMutation: noopMutation },
      attackWarCamp: { useMutation: noopMutation },
      decryptCypherHunt: { useMutation: noopMutation },
      joinCypherQueue: { useMutation: noopMutation },
      leaveCypherQueue: { useMutation: noopMutation },
      startCypherBattle: { useMutation: noopMutation },
    },
    combat: {
      startShrineBattle: { useMutation: noopMutation },
    },
  });
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(
    (select) =>
      ({
        data: select({
          activeWorldWarId: profileWarId,
          villageId: viewerVillageId,
        } as NonNullable<UserWithRelations>),
        refreshUser,
      }) as never,
  );
  vi.spyOn(userContext, "useRequiredUserDataSelector").mockImplementation(
    (select) =>
      ({
        data: select({
          userId: "u-1",
          sector: viewerSector,
          villageId: viewerVillageId,
          activeWars: [{ id: profileWarId, type: "WORLD_WAR" }],
        } as NonNullable<UserWithRelations>),
        refreshUser,
        pusher: undefined,
        updateUser: vi.fn(),
        prepareUserUpdate: vi.fn(),
        timeDiff,
      }) as never,
  );
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
  } as never);
  vi.spyOn(useSize, "useSize").mockReturnValue({ width: 0, height: 0 });
});

afterEach(() => {
  cleanup();
  cache.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("WorldWarCard", () => {
  const user = { role: "OWNER" } as NonNullable<UserWithRelations>;

  it("closes the participant's World War cancellation in player view", () => {
    const card = (playsAsPlayer: boolean) => (
      <WorldWarCard
        war={info.war}
        user={{ ...user, role: "MODERATOR-ADMIN", playsAsPlayer }}
      />
    );
    const view = render(card(false));
    const name = "End World War";
    fireEvent.click(view.getByRole("button", { name }));
    expect(view.getByRole("dialog")).toBeTruthy();
    view.rerender(card(true));
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(view.getByRole("tab", { name: /Standings/ })).toBeDefined();
    view.rerender(card(false));
    expect(view.getByRole("button", { name })).toBeTruthy();
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it("keeps World War cancellation unavailable to ordinary war managers", () => {
    const view = render(
      <WorldWarCard war={info.war} user={{ ...user, role: "CONTENT" }} />,
    );
    expect(view.queryByRole("button", { name: "End World War" })).toBeNull();
  });

  it.each(["settlement", "cancellation"])(
    "refreshes the war room once on remote %s",
    (end) => {
      const activeWar = info.war;
      const view = render(<WorldWarCard war={activeWar} user={user} />);
      expect(view.getByRole("button", { name: "End World War" })).toBeDefined();
      expect(invalidateActive).not.toHaveBeenCalled();
      expect(invalidateVillage).not.toHaveBeenCalled();
      expect(refreshUser).not.toHaveBeenCalled();
      if (end === "settlement") settleWorldWar(viewerVillageId);
      else isRemoved = true;
      view.rerender(<WorldWarCard war={activeWar} user={user} />);
      view.rerender(<WorldWarCard war={activeWar} user={user} />);
      expect(view.queryByRole("button", { name: "End World War" })).toBeNull();
      expect(view.queryByText("ACTIVE")).toBeNull();
      if (end === "settlement") {
        expect(view.getByText("COMPLETED")).toBeDefined();
        expect(view.getByRole("alert").textContent).toContain("Konoki won");
      } else {
        expect(view.getByText(/no longer active/)).toBeDefined();
      }
      expect(invalidateActive).toHaveBeenCalledTimes(1);
      expect(invalidateEnded).toHaveBeenCalledTimes(1);
      expect(invalidatePreview).toHaveBeenCalledTimes(1);
      expect(invalidateCamps).toHaveBeenCalledTimes(1);
      expect(invalidateCyphers).toHaveBeenCalledTimes(1);
      expect(invalidateVillage).toHaveBeenCalledTimes(1);
      expect(invalidateVillage).toHaveBeenCalledWith({ id: viewerVillageId });
      expect(refreshUser).toHaveBeenCalledTimes(1);
    },
  );

  it("keeps the profile when the removed war is unrelated", () => {
    profileWarId = "ww-2";
    const view = render(<WorldWarCard war={info.war} user={user} />);
    isRemoved = true;
    view.rerender(<WorldWarCard war={info.war} user={user} />);
    expect(invalidateActive).toHaveBeenCalledTimes(1);
    expect(invalidateVillage).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
  });

  it("polls only the visible tab and observes settlement on Contributions", async () => {
    vi.useRealTimers();
    const read = vi.fn(async () => info);
    Object.assign(client.api.war.getObjectiveWarInfo, {
      useQuery: (input: { isFieldView?: boolean }, options: object) =>
        useQuery({ queryKey: [input], queryFn: read, ...options }),
    });
    const activeKeys = () =>
      cache
        .getQueryCache()
        .findAll({ type: "active" })
        .map((q) => q.queryKey);
    const view = render(<WorldWarCard war={info.war} user={user} />);
    const contributions = await view.findByRole("tab", { name: "Contributions" });
    expect(activeKeys()).toEqual([[{ warId: "ww-1", isFieldView: true }]]);
    expect(read).toHaveBeenCalledTimes(1);

    settleWorldWar(viewerVillageId);
    fireEvent.mouseDown(contributions, { button: 0 });
    expect(view.getByText("Loading contributions...")).toBeDefined();
    expect(activeKeys()).toEqual([[{ warId: "ww-1" }]]);
    await view.findByText("COMPLETED");
    expect(view.getByText("Combat Record")).toBeDefined();
    expect(invalidateActive).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);

    fireEvent.mouseDown(view.getByRole("tab", { name: /Standings/ }), { button: 0 });
    expect(view.getByText("Winner")).toBeDefined();
    expect(activeKeys()).toEqual([[{ warId: "ww-1", isFieldView: true }]]);
    view.unmount();
  });

  it("loads historical standings only on expansion without refreshing the war room", () => {
    settleWorldWar(null);
    const view = render(<WorldWarCard war={info.war} user={user} />);
    expect(view.getByText("DRAW")).toBeDefined();
    expect(client.api.war.getObjectiveWarInfo.useQuery).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: true }),
    );
    fireEvent.click(view.getByRole("button", { name: "Standings and contributions" }));
    expect(view.getByText(/ended in a draw/)).toBeDefined();
    expect(invalidateActive).not.toHaveBeenCalled();
    expect(refreshUser).not.toHaveBeenCalled();
  });
});

describe("WorldWarPanel", () => {
  it("renders standings with kill quota badges, temporary shrines, and FFA events", () => {
    const view = render(<WorldWarPanel warId="ww-1" />);
    expect(client.api.war.getObjectiveWarInfo.useQuery).toHaveBeenLastCalledWith(
      { warId: "ww-1", isFieldView: true },
      expect.objectContaining({ enabled: true }),
    );
    expect(view.getByText("2 / 3 alive")).toBeDefined();
    expect(view.getByText("#1 · 18,500 / 20,000 HP")).toBeDefined();
    expect(view.getByRole("progressbar", { name: "Konoki townhall HP" })).toBeDefined();
    expect(view.getByText("Quota Met (-400)")).toBeDefined();
    expect(view.getByText("Low Kills (-3,000)")).toBeDefined();
    expect(view.getByText("Eliminated")).toBeDefined();

    // Switch to Shrines tab (Radix Tabs activates on mouseDown + focus/click)
    const shrinesTab = view.getByRole("tab", { name: /Shrines/ });
    fireEvent.mouseDown(shrinesTab, { button: 0, ctrlKey: false });
    fireEvent.click(shrinesTab);
    expect(shrinesTab.textContent).toContain("Shrines (2)");
    expect(view.queryByText("Sector 303")).toBeNull();
    expect(view.getByText("Sector 202")).toBeDefined();
    expect(view.getByText("Temporary")).toBeDefined();

    // Switch to Events tab
    const eventsTab = view.getByRole("tab", { name: /Events/ });
    fireEvent.mouseDown(eventsTab, { button: 0, ctrlKey: false });
    fireEvent.click(eventsTab);
    expect(view.getByText(/War Camp · Sector 300/)).toBeDefined();
    expect(view.getByText("15 pts")).toBeDefined();
    expect(view.getByText("Rival Progress (sectors hidden)")).toBeDefined();
    expect(view.getByText("Shroud")).toBeDefined();
    expect(view.queryByText("Syndicate")).toBeNull();
  });

  it("pages ranked war points and combat records independently and preserves profile links", () => {
    const contributions = Array.from({ length: 200 }, (_, i) => ({
      userId: i ? `u-${i}` : null,
      username: i ? `Ninja ${i}` : "Unknown ninja",
      damage: i,
      recovery: 0,
    }));
    const combatContributions = contributions.map(({ userId, username }, i) => ({
      userId,
      username,
      kills: 200 - i,
      losses: i,
    }));
    info = makeWorldWarInfo({ contributions, combatContributions });
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Contributions" }), {
      button: 0,
    });
    const strategic = within(
      view.getByRole("region", { name: "Strategic Contributions" }),
    );
    const combat = within(view.getByRole("region", { name: "Combat Record" }));
    expect(strategic.getAllByRole("row")).toHaveLength(11);
    expect(combat.getAllByRole("row")).toHaveLength(11);
    expect(strategic.getAllByRole("link")[0]?.getAttribute("href")).toBe(
      "/userid/u-199",
    );
    expect(combat.getByText("Unknown ninja").closest("a")).toBeNull();
    expect(contributions[0]?.damage).toBe(0);

    fireEvent.click(strategic.getByRole("button", { name: "Page 20" }));
    expect(strategic.getByText("Unknown ninja").closest("a")).toBeNull();
    expect(combat.getByText("Unknown ninja")).toBeDefined();
    fireEvent.click(combat.getByRole("button", { name: "Page 20" }));
    expect(combat.getByRole("link", { name: "Ninja 199" })).toBeDefined();
    expect(strategic.getByText("Unknown ninja")).toBeDefined();

    info = makeWorldWarInfo({ contributions: contributions.slice(0, 3) });
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(strategic.getAllByRole("row")).toHaveLength(4);
    expect(combat.getByText("No PvP kills recorded yet.")).toBeDefined();
    expect(view.queryByRole("navigation")).toBeNull();
  });

  it("pages shrine cards after filtering and keeps the local attack on the first page", () => {
    const enemy = info.war.warObjectives[2]!;
    const targets = Array.from({ length: 290 }, (_, i) => ({
      ...enemy,
      id: `target-${i}`,
      sector: i + 1,
    }));
    info.war.warObjectives = targets;
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.getByRole("tab", { name: "Shrines (290)" })).toBeDefined();
    expect(view.getAllByRole("progressbar", { name: /shrine HP/ })).toHaveLength(12);
    expect(view.getByRole("button", { name: "Attack Shrine" })).toBeDefined();
    expect(view.queryByText("Sector 290")).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Next" }));
    expect(view.queryByText("Sector 1")).toBeNull();
    expect(view.getByRole("link", { name: "Travel to Sector 12" })).toBeDefined();
    const search = view.getByRole("textbox", {
      name: "Filter shrines by settlement or sector",
    });
    expect(view.getByRole("button", { name: "Enemy", pressed: true })).toBeDefined();
    fireEvent.change(search, { target: { value: "290" } });
    expect(view.getByRole("link", { name: "Travel to Sector 290" })).toBeDefined();
    expect(view.queryByRole("navigation")).toBeNull();
    fireEvent.change(search, { target: { value: "shroud" } });
    expect(view.getByText("Sector 1")).toBeDefined();
    fireEvent.click(view.getByRole("button", { name: "Next" }));
    fireEvent.click(view.getByRole("button", { name: "All" }));
    expect(view.getByRole("button", { name: "All", pressed: true })).toBeDefined();
    expect(view.getByRole("button", { name: "Enemy", pressed: false })).toBeDefined();
    expect(view.getByText("Sector 1")).toBeDefined();

    fireEvent.click(view.getByRole("button", { name: "Next" }));
    info = makeWorldWarInfo({
      war: { ...info.war, warObjectives: targets.slice(0, 3) },
    });
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.getAllByRole("progressbar", { name: /shrine HP/ })).toHaveLength(3);
    expect(view.queryByRole("navigation")).toBeNull();
  });

  it("distinguishes hidden shrines from an empty list after espionage", () => {
    info.war.warObjectives = [];
    info.war.participants[0]!.espionage = 0;
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.getByText("Objective shrines are hidden")).toBeDefined();
    info = makeWorldWarInfo();
    info.war.warObjectives = [];
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.getByText("No objective shrines are available.")).toBeDefined();
    expect(view.queryByText(/Reach .* espionage/)).toBeNull();
  });

  it("stops directing players to destroyed shrines and keeps cancellation available", () => {
    info = makeWorldWarInfo({
      missions: [
        {
          questId: "mission",
          name: "Mission",
          objective: { task: "sabotage", id: "obj", value: 10, durationSeconds: 60 },
        },
      ],
    });
    info.war.warObjectives[2]!.destroyed = true;
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.getByText(/No intact enemy shrines/)).toBeDefined();
    fireEvent.mouseDown(view.getByRole("tab", { name: "Missions" }), { button: 0 });
    expect(view.getByText(/No intact enemy shrines/)).toBeDefined();
    expect(view.queryByText(/Travel to an intact enemy shrine/)).toBeNull();
    expect(view.getByRole("button", { name: "Start" }).hasAttribute("disabled")).toBe(
      true,
    );

    info = makeWorldWarInfo({
      ...info,
      attempt: {
        id: "attempt",
        warId: "ww-1",
        task: "sabotage",
        sector: viewerSector,
        endsAt: new Date(NOW - 3000).toISOString(),
      },
    });
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(
      view.getByRole("button", { name: "Complete" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(view.getByRole("button", { name: "Cancel" }).hasAttribute("disabled")).toBe(
      false,
    );
  });

  it("shows a settlement's camp score below the top six", () => {
    const rival = info.war.participants[1]!;
    for (let i = 1; i <= 5; i++) {
      const villageId = `rival-${i}`;
      info.war.participants.push({
        ...rival,
        id: `wp-${villageId}`,
        villageId,
        village: { ...rival.village, id: villageId, name: `Rival ${i}` },
      });
    }
    const camp = info.camps[0]!;
    camp.scores = info.war.participants.map(({ villageId }) => ({
      campId: camp.id,
      villageId,
      score: (villageId === viewerVillageId ? 1 : 2) * WAR_CAMP_SCORE_PER_WIN,
    }));

    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: /Events/ }), { button: 0 });
    expect(view.getByText("7. Konoki (You)").parentElement?.textContent).toContain(
      `${WAR_CAMP_SCORE_PER_WIN} pts`,
    );
    expect(view.getByText("Tied (0 damage)")).toBeDefined();
  });

  it("ranks a zero-HP tie-break winner first without a defeat penalty", () => {
    viewerVillageId = "v-2";
    settleWorldWar(viewerVillageId);
    const view = render(<WorldWarPanel warId="ww-1" />);
    expect(view.getByRole("alert").textContent).toContain("Shroud won the World War");
    expect(view.getByText("#1 · 0 / 20,000 HP")).toBeDefined();
    expect(view.getByText("Winner")).toBeDefined();
    expect(view.getAllByText("Eliminated")).toHaveLength(2);
    expect(
      view.getAllByRole("progressbar").map((el) => el.getAttribute("aria-label")),
    ).toEqual(["Shroud townhall HP", "Konoki townhall HP", "Syndicate townhall HP"]);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Contributions" }), {
      button: 0,
    });
    expect(view.getByText("Combat Record")).toBeDefined();
  });

  it("hides a disbanded faction's shrine before elimination is recorded", () => {
    const [viewer, disbanded, rival] = info.war.participants;
    info = makeWorldWarInfo({
      war: {
        ...info.war,
        participants: [
          viewer,
          { ...disbanded, village: null },
          { ...rival, warHealth: 500, eliminatedAt: null },
        ],
      },
      missions: [
        {
          questId: "mission",
          name: "Mission",
          objective: { task: "sabotage", id: "obj", value: 10, durationSeconds: 60 },
        },
      ],
    });
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.queryByText("Sector 202")).toBeNull();
    expect(view.queryByRole("button", { name: "Attack Shrine" })).toBeNull();
    expect(view.getByRole("link", { name: "Travel to Sector 303" })).toBeDefined();
    fireEvent.mouseDown(view.getByRole("tab", { name: "Missions" }), { button: 0 });
    const start = view.getByRole("button", { name: "Start" });
    expect(start.hasAttribute("disabled")).toBe(true);
    viewerSector = 303;
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(start.hasAttribute("disabled")).toBe(false);
  });

  it("keeps a disbanded faction's winning placement visible in history", () => {
    settleWorldWar("v-2");
    info = makeWorldWarInfo({
      war: {
        ...info.war,
        winnerVillage: null,
        participants: info.war.participants.map((p) =>
          p.villageId === "v-2" ? { ...p, village: null } : p,
        ),
      },
    });
    const view = render(<WorldWarPanel warId="ww-1" />);
    expect(view.getByText(/won the World War/).textContent).toContain(
      "Disbanded faction won",
    );
    expect(view.getByText("#1").parentElement?.textContent).toContain(
      "Disbanded faction",
    );
    expect(view.getAllByRole("progressbar")).toHaveLength(3);
  });

  it("keeps shared placements and recorded penalties in a draw", () => {
    viewerVillageId = "v-2";
    info.war.rules.defeatPenaltyDays = 1;
    info.war.rules.defeatPenaltyLevelCap = 4;
    settleWorldWar(null);
    setSystemTime(NOW + 2 * 86_400_000);
    const view = render(<WorldWarPanel warId="ww-1" />);
    expect(view.getByText(/ended in a draw/)).toBeDefined();
    expect(view.getByText(/Your settlement has been eliminated/).textContent).toContain(
      "Structures were capped at Level 4 for 1 day.",
    );
    expect(view.queryByText("Winner")).toBeNull();
    expect(view.getByText("#1 · 0 / 20,000 HP")).toBeDefined();
    expect(view.getAllByText("#1")).toHaveLength(2);
    expect(view.getByText("#3")).toBeDefined();
  });

  it("returns an open field view to standings and removes daily goals and travel when the war ends", () => {
    viewerSector = 10;
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(client.api.war.getObjectiveWarInfo.useQuery).toHaveBeenLastCalledWith(
      { warId: "ww-1", isFieldView: true },
      expect.anything(),
    );
    expect(view.getByRole("link", { name: "Travel to Sector 202" })).toBeDefined();
    settleWorldWar(viewerVillageId, 500);
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(view.getByRole("tab", { name: /Standings/, selected: true })).toBeDefined();
    expect(view.getAllByRole("tab")).toHaveLength(1);
    expect(view.queryByRole("link")).toBeNull();
    expect(
      view.queryByText(/Next UTC Daily Reset|Kills today|Quota Met|Low Kills/),
    ).toBeNull();
    expect(view.queryByText(/HP \(≥/)).toBeNull();
  });

  it("uses server time to remove expired events and their actions", () => {
    timeDiff = 60_000;
    setSystemTime(NOW + 3_600_000);
    viewerSector = 300;
    const view = render(<WorldWarPanel warId="ww-1" />);
    const events = view.getByRole("tab", { name: "Events (2)" });
    fireEvent.mouseDown(events, { button: 0 });
    expect(view.getByRole("button", { name: "Fight Guardian" })).toBeDefined();
    setSystemTime(NOW + 3_660_000);
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(events.textContent).toBe("Events (0)");
    expect(view.queryByRole("button", { name: "Fight Guardian" })).toBeNull();
    expect(view.queryByText("Cypher Hunt · Live")).toBeNull();
  });

  it("shows a resolved hunt result without a countdown or boss actions", () => {
    info = makeWorldWarInfo({
      camps: [],
      cypherHunts: [
        {
          ...info.cypherHunts[0],
          sector: viewerSector,
          decryptedAt: new Date(NOW),
          resolvedAt: new Date(NOW),
          winnerVillageId: "v-2",
        },
      ],
    });
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Events (0)" }), { button: 0 });
    expect(view.getByText("Cypher Hunt · Won by Shroud")).toBeDefined();
    expect(setCyphers).toHaveBeenCalledWith(undefined, []);
    expect(view.getByText("Syndicate")).toBeDefined();
    expect(view.queryByText(/Ends in/)).toBeNull();
    expect(view.queryByText("Create boss group")).toBeNull();
  });

  it("explains decryption and limits simultaneous boss groups", () => {
    const hunt = { ...info.cypherHunts[0]!, ownProgress: info.cypherHunts[0]!.target };
    info = makeWorldWarInfo({ cypherHunts: [hunt] });
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: /Events/ }), { button: 0 });
    expect(view.getByText(/Waiting for a settlement leader/)).toBeDefined();
    info = makeWorldWarInfo({
      cypherHunts: [
        {
          ...hunt,
          sector: viewerSector,
          decryptedAt: new Date(NOW),
          activeTeamCount: 1,
        },
      ],
      cypherTeams: [
        {
          id: "team",
          attackerEntityId: hunt.id,
          queue: [{ user: { username: "Ninja" } }],
          raidMaxPlayers: 3,
          createdAt: new Date(NOW),
        },
      ],
    });
    info.war.rules.cypherHuntMaxConcurrentTeams = 1;
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(
      view.getByRole("button", { name: "Create boss group" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      view.getByRole("button", { name: "Join group" }).hasAttribute("disabled"),
    ).toBe(false);
    info = makeWorldWarInfo({ ...info, userCypherTeamId: "team" });
    view.rerender(<WorldWarPanel warId="ww-1" />);
    const start = view.getByRole("button", { name: "Start battle" });
    expect(start.hasAttribute("disabled")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(info.war.rules.cypherHuntLobbySeconds * 1000 + 1000);
    });
    expect(objectiveRefetch).not.toHaveBeenCalled();
    expect(start.hasAttribute("disabled")).toBe(false);
    info = makeWorldWarInfo({ ...info, userCypherTeamId: null, cypherTeams: [] });
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(view.getByText("Active boss groups (1 / 1)")).toBeDefined();
    expect(view.queryByRole("button", { name: "Join group" })).toBeNull();
    expect(
      view.getByRole("button", { name: "Create boss group" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("unlocks the mission locally and still refreshes at the next event boundary", () => {
    timeDiff = 5000;
    info = makeWorldWarInfo({
      attempt: {
        id: "attempt",
        warId: "ww-1",
        task: "sabotage",
        sector: viewerSector,
        endsAt: new Date(NOW - 3000).toISOString(),
      },
      camps: [{ ...info.camps[0], endsAt: new Date(NOW + 1000) }],
    });
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Missions" }), { button: 0 });
    const complete = view.getByRole("button", { name: "Complete" });
    expect(complete.hasAttribute("disabled")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(complete.hasAttribute("disabled")).toBe(false);
    expect(objectiveRefetch).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(objectiveRefetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { task: "espionage", wrong: 484, correct: 20 },
    { task: "sabotage", wrong: 101, correct: 202 },
  ])("enables $task only at a living enemy target", ({ task, wrong, correct }) => {
    info = makeWorldWarInfo({
      missions: [
        {
          questId: "mission",
          name: "Mission",
          objective: { task, id: "obj", value: 10, durationSeconds: 60 },
        },
      ],
    });
    if (task === "espionage") info.war.participants[0]!.espionage = 0;
    viewerSector = wrong;
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Missions" }), { button: 0 });
    const start = view.getByRole("button", { name: "Start" });
    expect(start.hasAttribute("disabled")).toBe(true);
    viewerSector = correct;
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(start.hasAttribute("disabled")).toBe(false);
  });

  it("only shows espionage destinations while choosing an available mission", () => {
    info.war.participants[0]!.espionage = 0;
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Missions" }), { button: 0 });
    expect(view.getByText(/No war missions available/)).toBeDefined();
    expect(view.queryByText(/Start espionage/)).toBeNull();
    expect(view.queryByRole("link", { name: /Shroud/ })).toBeNull();

    info = makeWorldWarInfo({ ...info, missions: [espionageMission] });
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(view.getByRole("link", { name: /Shroud/ }).getAttribute("href")).toBe(
      "/travel?sector=20",
    );

    viewerSector = 20;
    info = makeWorldWarInfo({
      ...info,
      attempt: {
        id: "attempt",
        warId: "ww-1",
        task: "espionage",
        sector: viewerSector,
        endsAt: new Date(NOW + 60_000).toISOString(),
      },
    });
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(view.getByText(/Active espionage mission/)).toBeDefined();
    expect(view.queryByText(/Start espionage/)).toBeNull();
    expect(view.queryByRole("link", { name: /Shroud/ })).toBeNull();
  });

  it("returns to standings on elimination and keeps events and contributions readable", () => {
    viewerVillageId = VILLAGE_SYNDICATE_ID;
    const eliminated = info.war.participants[2]!;
    const active = { ...eliminated, warHealth: 500, eliminatedAt: null };
    info = makeWorldWarInfo({
      war: {
        ...info.war,
        participants: info.war.participants.map((p) => (p === eliminated ? active : p)),
      },
      missions: [espionageMission],
      viewerParticipant: active,
    });
    const view = render(<WorldWarPanel warId="ww-1" />);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Missions" }), { button: 0 });
    expect(view.getByText(/Start espionage/)).toBeDefined();
    expect(invalidateCamps).not.toHaveBeenCalled();
    expect(invalidateCyphers).not.toHaveBeenCalled();

    info = makeWorldWarInfo({ viewerParticipant: eliminated });
    view.rerender(<WorldWarPanel warId="ww-1" />);
    view.rerender(<WorldWarPanel warId="ww-1" />);
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(invalidateCamps).toHaveBeenCalledTimes(1);
    expect(invalidateCyphers).toHaveBeenCalledTimes(1);
    expect(invalidateVillage).toHaveBeenCalledTimes(1);
    expect(invalidateVillage).toHaveBeenCalledWith({ id: viewerVillageId });
    expect(view.getByRole("tab", { name: /Standings/, selected: true })).toBeDefined();
    expect(view.queryByRole("tab", { name: /Shrines|Missions/ })).toBeNull();
    expect(view.queryByText(/Start espionage/)).toBeNull();
    fireEvent.mouseDown(view.getByRole("tab", { name: /Events/ }), { button: 0 });
    expect(view.getByText(/War Camp · Sector 300/)).toBeDefined();
    expect(view.queryByRole("link")).toBeNull();
    fireEvent.mouseDown(view.getByRole("tab", { name: "Contributions" }), {
      button: 0,
    });
    expect(view.getByText("Combat Record")).toBeDefined();
  });

  it("retries a cancelled elimination refresh only on a fresh panel read", async () => {
    viewerVillageId = VILLAGE_SYNDICATE_ID;
    info = makeWorldWarInfo({ viewerParticipant: info.war.participants[2] });
    const pending = deferred<boolean>();
    refreshUser.mockReturnValueOnce(pending.promise);
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    setSystemTime(NOW + 10_000);
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    pending.resolve(false);
    await pending.promise;
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(refreshUser).toHaveBeenCalledTimes(1);

    setSystemTime(NOW + 20_000);
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(refreshUser).toHaveBeenCalledTimes(2);
    await Promise.resolve();
    setSystemTime(NOW + 30_000);
    view.rerender(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(refreshUser).toHaveBeenCalledTimes(2);
    expect(invalidateVillage).toHaveBeenCalledTimes(1);
    expect(invalidateCamps).toHaveBeenCalledTimes(1);
    expect(invalidateCyphers).toHaveBeenCalledTimes(1);
  });

  it("shows read-only elimination banner when viewer's settlement has been eliminated", () => {
    viewerVillageId = VILLAGE_SYNDICATE_ID;
    info = makeWorldWarInfo({
      viewerParticipant: {
        id: "wp-3",
        warId: "ww-1",
        villageId: VILLAGE_SYNDICATE_ID,
        warHealth: 0,
        warHealthMax: 20_000,
        espionage: 0,
        eliminatedAt: new Date(NOW - 600_000),
      },
    });
    const view = render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(view.getByRole("tab", { name: /Standings/, selected: true })).toBeDefined();
    expect(view.getByRole("alert").textContent).toContain(
      "Your settlement has been eliminated from this World War",
    );
    expect(view.getByRole("alert").textContent).toContain("Level 1 for 3 days");
  });

  it("keeps a profile that already omits the eliminated settlement's war", () => {
    profileWarId = "ww-2";
    viewerVillageId = VILLAGE_SYNDICATE_ID;
    info = makeWorldWarInfo({ viewerParticipant: info.war.participants[2] });
    render(<WorldWarPanel warId="ww-1" isFieldView />);
    expect(refreshUser).not.toHaveBeenCalled();
  });
});
