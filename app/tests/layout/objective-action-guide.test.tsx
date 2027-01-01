import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import type { ComponentProps } from "react";
import * as client from "@/app/_trpc/client";
import {
  MAP_WAR_TORN_BATTLEGROUND_SECTOR,
  SECTOR_MAP_MAX_DIMENSION,
} from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as image from "@/layout/Image";
import * as link from "@/layout/Link";
import { Objective } from "@/layout/Objective";
import { PvpWinLocations } from "@/layout/PvpWinLocations";
import * as objectives from "@/libs/objectives";
import { AllObjectives, QuestTracker } from "@/validators/objectives";
import { mockUserContextValue } from "../setup/userContext";

const FARM_TASKS = [
  "seeds_planted",
  "plants_watered",
  "plants_fertilized",
  "plants_harvested",
] as const;

describe("objective action guide", () => {
  beforeEach(() => {
    vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
      prepareCombatEntry: vi.fn(),
      loadBattle: vi.fn(),
    });
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({}),
      travel: { getVillageInSector: { useQuery: () => ({}) } },
      quickPvp: { status: { useQuery: () => ({ data: { enabled: true } }) } },
      quests: {
        retryBattle: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      },
    });
    mockUserContextValue({
      data: { userId: "farmer", role: "USER", status: "AWAKE", autoWakeUp: true },
      timeDiff: 0,
    } as never);
    vi.spyOn(image, "default").mockImplementation(() => null);
    vi.spyOn(link, "default").mockImplementation(({ href, children }) => (
      <a href={String(href)}>{children}</a>
    ));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  const renderObjective = (
    task: string,
    value: number,
    grayedOut = false,
    questType?: ComponentProps<typeof Objective>["questType"],
    acceptsQuickPvp = false,
  ) =>
    render(
      <Objective
        objective={AllObjectives.parse({ id: "goal", task, value: 5 })}
        tracker={QuestTracker.parse({ id: "quest", goals: [{ id: "goal", value }] })}
        checkRewards={vi.fn()}
        grayedOut={grayedOut}
        questType={questType}
        acceptsQuickPvp={acceptsQuickPvp}
      />,
    );

  it("distinguishes cleared field fights by the sector the player visited", () => {
    const recap = (sector?: number, overrides = {}, compact = true) => (
      <Objective
        compact={compact}
        titlePrefix="Objective: "
        objective={AllObjectives.parse({
          id: "field",
          task: "defeat_opponents",
          sectorType: "specific",
          locationType: "specific",
          sector: 83,
          longitude: 9,
          latitude: 7,
          ...overrides,
        })}
        questType="story"
        tracker={QuestTracker.parse({
          id: "quest",
          goals: [{ id: "field", done: true, sector }],
        })}
        checkRewards={vi.fn()}
      />
    );
    const view = render(recap(254));
    expect(view.container.textContent).toContain("Defeat · Sector 254");
    expect(view.container.querySelector("a")).toBeNull();
    view.rerender(recap(0));
    expect(view.container.textContent).toContain("Defeat · Sector 0");
    for (const card of [
      recap(),
      recap(254, { hideLocation: true }),
      recap(254, { battleResultOnly: true }),
      recap(254, { overworldPlacementId: "patrol" }),
      recap(254, { completionOutcome: "Lose" }),
      recap(254, {}, false),
    ]) {
      view.rerender(card);
      expect(view.container.textContent).not.toContain("· Sector");
    }
  });

  it("offers a paused field fight in place and directions away from it", () => {
    const tile = { sector: 5, longitude: 2, latitude: 8 };
    const battle = AllObjectives.parse({
      id: "field",
      task: "defeat_opponents",
      completionOutcome: "Win",
      sectorType: "specific",
      locationType: "specific",
      ...tile,
    });
    const card = (goal: object = {}, grayedOut = false) => (
      <Objective
        objective={battle}
        questType="event"
        tracker={QuestTracker.parse({
          id: "quest",
          goals: [{ id: "field", recentlyDied: true, ...goal }],
        })}
        checkRewards={vi.fn()}
        grayedOut={grayedOut}
      />
    );
    const move = (longitude: number) =>
      mockUserContextValue({
        data: {
          userId: "runner",
          role: "USER",
          status: "AWAKE",
          tutorialOn: false,
          ...tile,
          longitude,
        },
        timeDiff: 0,
      } as never);
    move(1);
    const view = render(card());
    const retry = () => view.queryByRole("button", { name: "Retry Battle" });
    expect(retry()).toBeNull();
    expect(view.getByRole("link", { name: "Take me there" })).toBeTruthy();
    move(2);
    view.rerender(card());
    expect(retry()).toBeTruthy();
    expect(view.queryByRole("link")).toBeNull();
    for (const element of [
      card({ done: true }),
      card({ recentlyDied: false }),
      card({}, true),
    ]) {
      view.rerender(element);
      expect(retry()).toBeNull();
    }
  });

  it("offers a concealed search tile only during a visit to its sector", () => {
    const player = {
      userId: "scout",
      role: "USER",
      tutorialOn: false,
      status: "AWAKE",
      sector: 5,
    };
    const visit = (override: object = {}) =>
      mockUserContextValue({
        data: { ...player, ...override },
        timeDiff: 0,
      } as never);
    const card = (goal: object, override: object = {}, grayedOut = false) => (
      <Objective
        objective={AllObjectives.parse({
          id: "search",
          task: "move_to_location",
          sector: 5,
          longitude: 3,
          latitude: 8,
          hideLocation: true,
          ...override,
        })}
        tracker={QuestTracker.parse({
          id: "quest",
          goals: [{ id: "search", ...goal }],
        })}
        checkRewards={vi.fn()}
        grayedOut={grayedOut}
      />
    );
    const tile = { sector: 5, longitude: 0, latitude: 14 };
    visit({ sector: 7 });
    const view = render(card(tile));
    const hidden = () => {
      expect(view.getByText("Location:")).toBeTruthy();
      expect(view.queryByRole("link")).toBeNull();
    };
    hidden();
    visit();
    view.rerender(card(tile));
    expect(view.getByRole("link", { name: "Take me there" }).getAttribute("href")).toBe(
      "/travel?sector=5&longitude=0&latitude=14",
    );
    view.rerender(card({ sector: 5, longitude: 28, latitude: 12 }));
    expect(view.getByRole("link", { name: "Take me there" }).getAttribute("href")).toBe(
      "/travel?sector=5&longitude=28&latitude=12",
    );
    visit({ sector: 7 });
    view.rerender(card(tile));
    hidden();
    for (const override of [{ status: "TRAVEL" }, { tutorialOn: true }]) {
      visit(override);
      view.rerender(card(tile));
      hidden();
    }
    visit();
    for (const goal of [
      {},
      { ...tile, done: true },
      { ...tile, sector: undefined },
      { ...tile, longitude: undefined },
      { ...tile, latitude: undefined },
      { ...tile, longitude: SECTOR_MAP_MAX_DIMENSION },
      { ...tile, latitude: SECTOR_MAP_MAX_DIMENSION },
      { ...tile, longitude: 1337 },
      { ...tile, latitude: 1337 },
    ]) {
      view.rerender(card(goal));
      hidden();
    }
    view.rerender(card(tile, {}, true));
    hidden();
    view.rerender(card(tile, { overworldPlacementId: "roamer" }));
    hidden();
    view.rerender(card(tile, { task: "collect_item" }));
    hidden();
  });

  it("names independent event goals from their topics and keeps objective details", () => {
    const duel = AllObjectives.parse({
      id: "guard",
      task: "defeat_opponents",
      completionOutcome: "Win",
      hideLocation: true,
      sectorType: "specific",
      locationType: "specific",
      description: "Win against the guard.",
    });
    const job = AllObjectives.parse({
      id: "trade",
      task: "complete_specific_quest",
      completeQuestIds: ["supplies"],
      value: 2,
    });
    const quest = {
      questType: "event",
      consecutiveObjectives: false,
      teamEnabled: false,
      content: {
        objectives: [duel, job],
        postDialogue: {
          briefing: { line: "Work to do." },
          topics: [
            { objectiveId: "trade", label: "Bring supplies" },
            { objectiveId: "guard", label: "Challenge the guard" },
          ],
        },
      },
    };
    mockUserContextValue({
      data: {
        userId: "watch",
        role: "USER",
        status: "AWAKE",
        autoWakeUp: true,
        userQuests: [{ questId: "log", quest }],
      },
      timeDiff: 0,
    } as never);
    const card = (objective: typeof duel, id = "log") => (
      <Objective
        questType="event"
        objective={objective}
        tracker={QuestTracker.parse({ id, goals: [{ id: objective.id }] })}
        checkRewards={vi.fn()}
      />
    );
    const view = render(card(duel));
    expect(view.getByText("Challenge the guard")).toBeTruthy();
    expect(view.queryByText("Location:")).toBeNull();
    expect(view.getByLabelText("Objective details")).toBeTruthy();
    view.rerender(card(job));
    expect(view.getByText("Bring supplies")).toBeTruthy();
    view.rerender(card(duel, "other"));
    expect(view.getByText("Location:")).toBeTruthy();
    expect(view.queryByText("Challenge the guard")).toBeNull();
  });

  it("points timed training to the queues that award minutes", () => {
    const v = renderObjective("minutes_training", 0, false, "daily");
    expect(
      v.getByRole("link", { name: "Open the training grounds" }).getAttribute("href"),
    ).toBe("/traininggrounds");
    expect(v.getByText(/Masteries or Elements/)).toBeTruthy();
  });

  it("keeps the defense conditions with one result above the reward", () => {
    const objective = AllObjectives.parse({
      id: "protect",
      task: "protect_ally",
      allyAIs: [{ ids: ["guide"] }],
      opponentAIs: [{ ids: ["raider"] }, { ids: ["archer"] }],
      victoryCondition: "Survive rounds",
      survivalRounds: 1,
      reward_money: 25,
    });
    const card = (done: boolean, target?: number) => (
      <Objective
        objective={objective}
        tracker={QuestTracker.parse({
          id: "quest",
          goals: [{ id: "protect", done, target }],
        })}
        checkRewards={vi.fn()}
      />
    );
    const view = render(card(false));
    const goal = "Keep every protected ally alive. Defeat 2 waves or survive 1 round.";
    expect(view.getByText(goal)).toBeTruthy();
    expect(view.queryByText("Defense successful")).toBeNull();
    for (const target of [undefined, 1]) {
      view.rerender(card(true, target));
      expect(view.getByLabelText("Done")).toBeTruthy();
      expect(view.getByText(goal)).toBeTruthy();
      expect(view.container.textContent).toContain(
        `Defense successful${goal}Claim 25 ryo`,
      );
    }
  });

  it.each([false, true])(
    "shows a failed defense without a success check or gift after recovery (compact=%s)",
    (compact) => {
      const view = render(
        <Objective
          compact={compact}
          objective={AllObjectives.parse({
            id: "protect",
            task: "protect_ally",
            allyAIs: [{ ids: ["guide"] }],
            opponentAIs: [{ ids: ["raider"] }],
            failObjectiveId: "recover",
            reward_money: 500,
          })}
          tracker={QuestTracker.parse({
            id: "quest",
            goals: [
              {
                id: "protect",
                done: true,
                recentlyDied: true,
                collected: true,
                selectedNextObjectiveId: "recover",
              },
              { id: "recover", done: true },
            ],
          })}
          checkRewards={vi.fn()}
        />,
      );
      expect(view.getByText("Defense failed")).toBeTruthy();
      expect(
        !!view.queryByText("Keep every protected ally alive. Defeat all attackers."),
      ).toBe(!compact);
      expect(view.queryByLabelText("Done")).toBeNull();
      expect(view.container.querySelector(".lucide-gift")).toBeNull();
      expect(view.queryByRole("button")).toBeNull();
    },
  );

  it("keeps the first spar informative while the quest update waits for the win", () => {
    const objective = AllObjectives.parse({
      id: "practice",
      task: "start_battle",
      combatLesson: "First Spar",
      opponentAIs: [{ ids: ["academy-instructor"], number: 1 }],
    });
    const card = (done: boolean) => (
      <Objective
        objective={objective}
        tracker={QuestTracker.parse({
          id: "academy-combat-01",
          goals: [{ id: "practice", done }],
        })}
        checkRewards={vi.fn()}
        questType="starter"
        titlePrefix="Objective: "
      />
    );
    const view = render(card(false));
    expect(view.getByText(/Watch the AP bar reset/)).toBeTruthy();
    expect(view.queryByText(/Lesson complete/)).toBeNull();
    view.rerender(card(true));
    expect(view.getByText("Objective: Lesson complete")).toBeTruthy();
    expect(view.getByText(/You moved into range/)).toBeTruthy();
    expect(view.queryByText(/Watch the AP bar reset/)).toBeNull();
  });

  it.each([
    { lesson: "Ground", done: true, visible: true },
    { lesson: "Ground", done: false, visible: false },
    { lesson: "Tinman", done: false, visible: false },
    { lesson: undefined, done: true, visible: false },
  ])(
    "shows the takeaway only on a completed combat lesson ($lesson, $done)",
    ({ lesson, done, visible }) => {
      const view = render(
        <Objective
          objective={AllObjectives.parse({
            id: "practice",
            task: "start_battle",
            combatLesson: lesson,
            opponentAIs: [{ ids: ["academy-instructor"], number: 1 }],
          })}
          tracker={QuestTracker.parse({
            id: "quest",
            goals: [{ id: "practice", done }],
          })}
          checkRewards={vi.fn()}
          questType="starter"
        />,
      );
      expect(!!view.queryByText(/You placed Cinder Field/)).toBe(visible);
      if (lesson === "Tinman") {
        expect(view.getByText(/Guard that stops/)).toBeTruthy();
        expect(view.queryByText(/Clear strips|Clear stripped/)).toBeNull();
      }
    },
  );

  it.each(FARM_TASKS)("points %s to the farm, open to every profession", (task) => {
    const guide = objectives.getObjectiveActionGuide({ task });
    expect(guide?.href).toBe("/farm");
    expect(guide?.hint).toContain("Home");
    expect(guide?.hint).toContain("whatever your profession");

    const view = renderObjective(task, 0);
    const farmLink = view.getByRole("link", { name: /open your farm/i });
    expect(farmLink.getAttribute("href")).toBe("/farm");
    expect(view.getByText(/Go to Home and press Farm/)).toBeTruthy();
  });

  it("tells cooks that meals need crops from the farm or the Auction House", () => {
    const guide = objectives.getObjectiveActionGuide({ task: "cook_meal" });
    expect(guide?.href).toBe("/home?panel=kitchen");
    expect(guide?.hint).toContain("A queued meal counts when cooking starts.");
    expect(guide?.hint).toContain("press Farm to plant, water and harvest");
    expect(guide?.hint).toContain("farm Market");
    expect(guide?.hint).toContain("Auction House");
    expect(guide?.hint).toContain("whatever your profession");

    const view = renderObjective("cook_meal", 0);
    expect(view.getByText(/Meals need crops/)).toBeTruthy();
  });

  it("explains how to plant the Introduction to Farming seeds", () => {
    const view = renderObjective("seeds_planted", 2);
    expect(view.getByText(/tap an empty plot and plant a seed/)).toBeTruthy();
  });

  it("links element discovery to the profile without repeating the quest dialogue", () => {
    const view = renderObjective("roll_element", 0);
    expect(
      view.getByRole("link", { name: "Check your profile" }).getAttribute("href"),
    ).toBe("/profile?tab=character");
    expect(
      view.queryByText(/awakens automatically when you become a Genin/),
    ).toBeNull();
    expect(view.queryByText(/finish your Genin exam first/)).toBeNull();
    expect(view.queryByRole("link", { name: /black market/i })).toBeNull();
  });

  it("hides the pointer once the objective is done or not yet available", () => {
    expect(renderObjective("seeds_planted", 5).queryByRole("link")).toBeNull();
    cleanup();
    expect(renderObjective("seeds_planted", 0, true).queryByRole("link")).toBeNull();
  });

  it("adds no pointer to objectives the quest itself already locates", () => {
    expect(objectives.getObjectiveActionGuide({ task: "pvp_kills" })).toBeNull();
    expect(renderObjective("pvp_kills", 0).queryByRole("link")).toBeNull();
  });

  const mockTerritoryWar = (event: { sector: number; endsAt: Date } | null) =>
    Object.assign(client.api, {
      territoryWar: {
        getNotice: {
          useQuery: () => ({ data: { event, nextStartsAt: null }, dataUpdatedAt: 0 }),
        },
      },
    });

  it("tells PvP mission players where wins count while no Territory War runs", () => {
    mockTerritoryWar({ sector: 100, endsAt: new Date(Date.now() - 1000) });
    const view = renderObjective("pvp_kills", 0, false, "pvp");
    expect(view.container.textContent).toContain(
      `Win in the War-Torn Battleground (sector ${MAP_WAR_TORN_BATTLEGROUND_SECTOR}) or against players in an active Territory War sector.`,
    );
    expect(view.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      `/travel?sector=${MAP_WAR_TORN_BATTLEGROUND_SECTOR}`,
      "/territory-war",
    ]);
  });

  it.each([
    ["CHUNIN", true, true, true],
    ["GENIN", true, true, false],
    ["CHUNIN", false, true, false],
    ["CHUNIN", true, false, false],
  ] as const)(
    "offers the arena shortcut for rank %s, queue %s, access %s",
    (rank, enabled, access, visible) => {
      mockTerritoryWar(null);
      mockUserContextValue({
        data: {
          userId: "fighter",
          role: "USER",
          status: "AWAKE",
          rank,
          isOutlaw: access,
        },
        timeDiff: 0,
      } as never);
      Object.assign(client.api, {
        quickPvp: { status: { useQuery: () => ({ data: { enabled } }) } },
      });
      const view = renderObjective("pvp_kills", 0, false, "pvp", true);
      expect(
        view.queryByRole("link", { name: "Open Quick PvP" })?.getAttribute("href"),
      ).toBe(visible ? "/battlearena#Quick%20PvP" : undefined);
      expect(view.container.textContent?.includes("past hour")).toBe(visible);
    },
  );

  it("explains Quick PvP inline before acceptance without offering the arena shortcut", () => {
    mockTerritoryWar(null);
    mockUserContextValue({
      data: {
        userId: "fighter",
        role: "USER",
        status: "AWAKE",
        rank: "CHUNIN",
        isOutlaw: true,
      },
      timeDiff: 0,
    } as never);
    const view = render(
      <p>
        <PvpWinLocations acceptsQuickPvp />
      </p>,
    );
    expect(view.container.textContent).toContain("past hour");
    expect(view.queryByRole("link", { name: "Open Quick PvP" })).toBeNull();
    expect(view.getAllByRole("link")).toHaveLength(2);
  });

  it("links the sector of the running Territory War", () => {
    mockTerritoryWar({ sector: 100, endsAt: new Date(Date.now() + 60_000) });
    const view = renderObjective("pvp_kills", 0, false, "pvp");
    expect(view.container.textContent).toContain(
      "against players in the active Territory War (sector 100).",
    );
    expect(view.getByText("sector 100").getAttribute("href")).toBe(
      "/travel?sector=100",
    );
  });

  it("keeps the rule off other quest types, other tasks and finished objectives", () => {
    mockTerritoryWar(null);
    for (const [task, value, grayedOut, questType] of [
      ["pvp_kills", 0, false, "mission"],
      ["pvp_kills", 0, false, "war"],
      ["arena_kills", 0, false, "pvp"],
      ["pvp_kills", 5, false, "pvp"],
      ["pvp_kills", 0, true, "pvp"],
    ] as const) {
      const view = renderObjective(task, value, grayedOut, questType);
      expect(view.queryByText(/War-Torn Battleground/)).toBeNull();
      cleanup();
    }
  });

  it("offers a tower defense challenge only at the objective's position", () => {
    const renderChallenge = (position: {
      sector: number;
      longitude: number;
      latitude: number;
    }) => {
      mockUserContextValue({
        data: { userId: "defender", role: "USER", status: "AWAKE", ...position },
        timeDiff: 0,
      } as never);
      return render(
        <Objective
          objective={AllObjectives.parse({
            id: "goal",
            task: "win_tower_defense",
            sector: 5,
            longitude: 3,
            latitude: 4,
          })}
          tracker={QuestTracker.parse({
            id: "quest",
            goals: [{ id: "goal", value: 0 }],
          })}
          checkRewards={vi.fn()}
        />,
      );
    };
    const away = renderChallenge({ sector: 5, longitude: 2, latitude: 4 });
    expect(away.queryByRole("link", { name: /take position/i })).toBeNull();
    expect(away.getByText(/Travel to the position above to start/)).toBeTruthy();
    cleanup();
    const here = renderChallenge({ sector: 5, longitude: 3, latitude: 4 });
    expect(
      here.getByRole("link", { name: /take position/i }).getAttribute("href"),
    ).toBe("/towerDefense?quest=quest&objective=goal");
  });

  it("locates a storm challenge at the position rolled onto the tracker", () => {
    mockUserContextValue({
      data: {
        userId: "scout",
        role: "USER",
        status: "AWAKE",
        sector: 9,
        longitude: 6,
        latitude: 7,
      },
      timeDiff: 0,
    } as never);
    const view = render(
      <Objective
        objective={AllObjectives.parse({
          id: "goal",
          task: "win_chakra_storm",
          sector: 5,
          longitude: 3,
          latitude: 4,
        })}
        tracker={QuestTracker.parse({
          id: "quest",
          goals: [{ id: "goal", value: 0, sector: 9, longitude: 6, latitude: 7 }],
        })}
        checkRewards={vi.fn()}
      />,
    );
    expect(view.getByText("[6, 7]")).toBeTruthy();
    expect(
      view.getByRole("link", { name: /enter the storm/i }).getAttribute("href"),
    ).toBe("/chakraStorm?quest=quest&objective=goal");
  });

  it("sends a Silent Blade contract to its camp from its position", () => {
    mockUserContextValue({
      data: {
        userId: "scout",
        role: "USER",
        status: "AWAKE",
        sector: 9,
        longitude: 6,
        latitude: 7,
      },
      timeDiff: 0,
    } as never);
    const view = render(
      <Objective
        objective={AllObjectives.parse({
          id: "goal",
          task: "win_silent_blade",
          sector: 5,
          longitude: 3,
          latitude: 4,
        })}
        tracker={QuestTracker.parse({
          id: "quest",
          goals: [{ id: "goal", value: 0, sector: 9, longitude: 6, latitude: 7 }],
        })}
        checkRewards={vi.fn()}
      />,
    );
    expect(view.getByText("[6, 7]")).toBeTruthy();
    expect(view.getByRole("link", { name: /infiltrate/i }).getAttribute("href")).toBe(
      "/silentBlade?quest=quest&objective=goal",
    );
  });

  it("seats a Kessen challenge at its position, naming the opponent and tier", () => {
    mockUserContextValue({
      data: {
        userId: "duelist",
        role: "USER",
        status: "AWAKE",
        sector: 5,
        longitude: 3,
        latitude: 4,
      },
      timeDiff: 0,
    } as never);
    const view = render(
      <Objective
        objective={AllObjectives.parse({
          id: "goal",
          task: "win_kessen_challenge",
          sector: 5,
          longitude: 3,
          latitude: 4,
          npcKey: "kimiko",
          tier: "JONIN",
        })}
        tracker={QuestTracker.parse({ id: "quest", goals: [] })}
        checkRewards={vi.fn()}
      />,
    );
    expect(view.getByText(/against Kimiko, played at Jonin difficulty/)).toBeTruthy();
    expect(view.getByRole("link", { name: /take a seat/i }).getAttribute("href")).toBe(
      "/kessen?quest=quest&objective=goal",
    );
  });
});
