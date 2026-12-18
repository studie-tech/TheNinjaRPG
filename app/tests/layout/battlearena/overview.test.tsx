import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as combatHooks from "@/hooks/combat";
import * as loadoutNames from "@/hooks/useLoadoutNames";
import { ArenaOverview } from "@/layout/battlearena/ArenaOverview";
import * as setupPanel from "@/layout/battlearena/BattleSetupPanel";
import { mockUserContextValue } from "../../setup/userContext";

let towers: unknown[] = [];
let userQuests: unknown[] = [];
let rankedLp = 180;
let tutorialOn = false;
let tutorialStep = 0;
const quickStatusQuery = vi.fn(() => ({ data: { enabled: true, count: 3 } }));

beforeEach(() => {
  quickStatusQuery.mockClear();
  tutorialOn = false;
  tutorialStep = 0;
  rankedLp = 180;
  towers = [{ id: "t-1" }, { id: "t-2" }];
  userQuests = [];
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: {
      getAllAiNames: {
        useQuery: () => ({
          data: [
            { userId: "ai-2", username: "Drazir", level: 85, avatar: null },
            { userId: "ai-1", username: "Yama", level: 20, avatar: null },
          ],
        }),
      },
    },
    sparring: {
      getUserChallenges: {
        useQuery: () => ({
          data: [
            { id: "c1", senderId: "kaito", receiverId: "me", status: "PENDING" },
            { id: "c2", senderId: "hana", receiverId: "me", status: "PENDING" },
            { id: "c3", senderId: "me", receiverId: "rin", status: "PENDING" },
            { id: "c4", senderId: "sora", receiverId: "me", status: "REJECTED" },
          ],
        }),
      },
    },
    quests: { specificQuests: { useQuery: () => ({ data: towers }) } },
    quickPvp: { status: { useQuery: quickStatusQuery } },
    pvpRank: {
      getCurrentTopPlayers: {
        useQuery: () => ({
          data: [1200, 1190, 1180, 1170, 1160, 1150, 1140, 1130, 1120, 1110],
        }),
      },
      getCurrentSeason: {
        useQuery: () => ({ data: { name: "Season 4", paused: false } }),
      },
      getRankedQueueCount: { useQuery: () => ({ data: 4 }) },
    },
  });
  mockUserContextValue(
    () =>
      ({
        data: {
          userId: "me",
          tutorialOn,
          tutorialStep,
          level: 25,
          rankedLp,
          dailyArenaFights: 3,
          userQuests,
          questData: [],
        },
      }) as never,
  );
  vi.spyOn(combatHooks, "useAutoCombatSetting").mockReturnValue([true, vi.fn()]);
  vi.spyOn(setupPanel, "BattleSetupControls").mockImplementation(() => (
    <p>Setup controls</p>
  ));
  vi.spyOn(loadoutNames, "useLoadoutNames").mockReturnValue({
    jutsu: "PvE build",
    item: "Item loadout 1",
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

it("lists the six modes with their status", () => {
  render(<ArenaOverview onOpen={vi.fn()} />);
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual([
    "Arena",
    "Sparring",
    "Battle Pyramid",
    "Ranked PvP",
    "Quick PvP",
    "Training dummy",
  ]);
  expect(screen.getByText("Best match: Yama · Lv 20").className).toContain(
    "text-primary",
  );
  expect(screen.getByText("Fights today: 3")).toBeDefined();
  expect(screen.getByText("2 challenges waiting").className).toContain("text-primary");
  expect(screen.getByText("2 towers open to you").className).toContain("text-primary");
  expect(screen.getByText("Wood · 180 LP · 4 in queue").className).toContain(
    "text-primary",
  );
  expect(screen.getByText("3 in queue").className).toContain("text-primary");
  expect(screen.getByText("Practice, no rewards").className).toContain(
    "text-muted-foreground",
  );
});

it("names the tower being climbed", () => {
  userQuests = [
    {
      endAt: null,
      quest: {
        id: "t-1",
        name: "Ritual of Sotek",
        questType: "battlepyramid",
        content: { objectives: [] },
      },
    },
  ];
  render(<ArenaOverview onOpen={vi.fn()} />);
  expect(screen.getByText("Climbing Ritual of Sotek")).toBeDefined();
});

it("bounds Quick PvP status freshness without polling the overview", () => {
  render(<ArenaOverview onOpen={vi.fn()} />);
  expect(quickStatusQuery).toHaveBeenLastCalledWith(undefined, {
    enabled: true,
    staleTime: 15000,
  });
});

it("opens a mode from its card", () => {
  const onOpen = vi.fn();
  render(<ArenaOverview onOpen={onOpen} />);
  fireEvent.click(screen.getByRole("button", { name: "Choose opponent" }));
  fireEvent.click(screen.getByRole("button", { name: "Find opponents" }));
  fireEvent.click(screen.getByRole("button", { name: "See towers" }));
  fireEvent.click(screen.getByRole("button", { name: "Open ranked" }));
  expect(document.getElementById("tutorial-battlearena-mode-Arena")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open Quick PvP" }));
  fireEvent.click(screen.getByRole("button", { name: "Set up dummy" }));
  expect(onOpen.mock.calls.map((call) => call[0])).toEqual([
    "Arena",
    "Sparring",
    "Battle Pyramid",
    "PVP Rank",
    "Quick PvP",
    "Training",
  ]);
});

it("summarises the selected loadouts and auto combat", () => {
  render(<ArenaOverview onOpen={vi.fn()} />);
  expect(
    screen.getByText("Jutsu: PvE build · Items: Item loadout 1 · Auto combat on"),
  ).toBeDefined();
});

it("leaves out loadouts a player cannot switch", () => {
  vi.spyOn(loadoutNames, "useLoadoutNames").mockReturnValue({
    jutsu: null,
    item: null,
  });
  render(<ArenaOverview onOpen={vi.fn()} />);
  expect(screen.getByText("Auto combat on")).toBeDefined();
});

it("distinguishes manual guided fights from the saved auto combat preference", () => {
  tutorialOn = true;
  tutorialStep = 25;
  render(<ArenaOverview onOpen={vi.fn()} />);
  expect(
    screen.getByText(/Tutorial fights: manual · Other fights: auto on/),
  ).toBeDefined();
});

it("holds each status line while its read loads", () => {
  const loading = { useQuery: () => ({ data: undefined }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: { getAllAiNames: loading },
    sparring: { getUserChallenges: loading },
    quests: { specificQuests: loading },
    quickPvp: { status: loading },
    pvpRank: {
      getCurrentTopPlayers: loading,
      getCurrentSeason: loading,
      getRankedQueueCount: loading,
    },
  });
  const { container } = render(<ArenaOverview onOpen={vi.fn()} />);
  // Arena, Sparring, Battle Pyramid, Ranked PvP and Quick PvP wait for their reads.
  const placeholders = container.querySelectorAll('article p[aria-hidden="true"]');
  expect(placeholders).toHaveLength(5);
  for (const placeholder of placeholders) {
    expect(placeholder.className).toContain("select-none");
    const bar = placeholder.querySelector("span");
    expect(bar?.className).toContain("bg-foreground/15");
    expect(bar?.className).toContain("motion-reduce:animate-none");
  }
  expect(screen.queryByText("No season running")).toBeNull();
  expect(screen.getByText("Practice, no rewards")).toBeDefined();
});

it("mutes empty and inactive mode statuses", () => {
  towers = [];
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: { getAllAiNames: { useQuery: () => ({ data: [] }) } },
    sparring: { getUserChallenges: { useQuery: () => ({ data: [] }) } },
    quickPvp: {
      status: { useQuery: () => ({ data: { enabled: false, count: 0 } }) },
    },
    pvpRank: {
      getCurrentTopPlayers: { useQuery: () => ({ data: [] }) },
      getCurrentSeason: { useQuery: () => ({ data: null }) },
      getRankedQueueCount: { useQuery: () => ({ data: 0 }) },
    },
  });
  const { rerender } = render(<ArenaOverview onOpen={vi.fn()} />);
  for (const text of [
    "No opponents listed",
    "No challenges waiting",
    "0 towers open to you",
    "No season running",
    "Queue closed",
  ]) {
    expect(screen.getByText(text).className).toContain("text-muted-foreground");
  }

  Object.assign(vi.spyOn(client, "api" as never), {
    pvpRank: {
      getCurrentTopPlayers: { useQuery: () => ({ data: [] }) },
      getCurrentSeason: {
        useQuery: () => ({ data: { name: "Season 4", paused: true } }),
      },
      getRankedQueueCount: { useQuery: () => ({ data: 0 }) },
    },
  });
  rerender(<ArenaOverview onOpen={vi.fn()} />);
  expect(screen.getByText("Season paused").className).toContain(
    "text-muted-foreground",
  );

  rankedLp = 0;
  Object.assign(vi.spyOn(client, "api" as never), {
    pvpRank: {
      getCurrentTopPlayers: { useQuery: () => ({ data: [] }) },
      getCurrentSeason: {
        useQuery: () => ({ data: { name: "Season 4", paused: false } }),
      },
      getRankedQueueCount: { useQuery: () => ({ data: 0 }) },
    },
  });
  rerender(<ArenaOverview onOpen={vi.fn()} />);
  expect(screen.getByText("Not entered this season").className).toContain(
    "text-muted-foreground",
  );
});

it("resolves status placeholders when overview reads fail", () => {
  const failed = { useQuery: () => ({ data: undefined, isError: true }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: { getAllAiNames: failed },
    sparring: { getUserChallenges: failed },
    quests: { specificQuests: failed },
    quickPvp: { status: failed },
    pvpRank: {
      getCurrentTopPlayers: failed,
      getCurrentSeason: failed,
      getRankedQueueCount: failed,
    },
  });
  const { container } = render(<ArenaOverview onOpen={vi.fn()} />);
  expect(container.querySelectorAll('article p[aria-hidden="true"]')).toHaveLength(0);
  expect(screen.getAllByText("Status unavailable")).toHaveLength(5);
  expect(screen.getByText("Practice, no rewards")).toBeDefined();
});
