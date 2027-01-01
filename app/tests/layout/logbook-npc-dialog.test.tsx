import { afterEach, beforeEach, describe, expect, it, mock, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import * as dialog from "@/components/ui/dialog";
import {
  IMG_SCENE_BACKGROUND,
  IMG_URL_ASSISTANT,
  LEMU_SCENE_CHARACTER_IDS,
  TUTORIAL_STARTER_QUEST_ID,
} from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as navigation from "@/hooks/navigation";
import * as logbook from "@/layout/Logbook";
import * as Modal from "@/layout/Modal";
import { NpcDialogModal } from "@/layout/NpcDialogModal";
import { openActivityJournalsAtom } from "@/libs/activityDock";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import { getActiveObjectives, getNewTrackers } from "@/libs/quest";
import { fieldRoute } from "@/libs/quest/fieldJourney";
import {
  missionEncounterAtom,
  missionFocusAtom,
  selectMissionAtom,
} from "@/libs/quest/missionEncounter";
import {
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_CAPTURE_SECTOR,
  TUTORIAL_WAKE_SECTOR,
} from "@/libs/tutorial";
import * as tutorialSteps from "@/libs/tutorialSteps";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import { DAY_S } from "@/utils/time";
import { DefeatOpponents, ObjectiveTracker } from "@/validators/objectives";
import {
  activeDutyUser,
  coldTrailUser,
  letterQuest,
  sparringClearanceUser,
  trackerQuest,
  trackerUser,
} from "../setup/quest";
import { testRouter } from "../setup/router";
import { sectorMap } from "../setup/sectorMap";
import { mockUserContextValue } from "../setup/userContext";

// Assistant suites replace the lesson definitions, and Bun shares module mocks.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const realSteps = (await import(realStepsPath)) as typeof tutorialSteps;
let previousSteps: typeof tutorialSteps;

const procedure = {
  useQuery: () => ({ data: undefined }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
};
/** Router whose procedures are idle, so the entry renders without a server. */
const router = (): unknown =>
  new Proxy(procedure, {
    get: (target, name) => target[name as keyof typeof procedure] ?? router(),
  });

beforeEach(() => {
  previousSteps = { ...tutorialSteps };
  mock.module("@/libs/tutorialSteps", () => realSteps);
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  vi.spyOn(combatEntry, "useCombatPreload").mockImplementation(() => {});
  vi.clearAllMocks();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => router(),
    gameAsset: router(),
    travel: router(),
    quests: router(),
    coop: router(),
  });
  vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
    checkRewards: vi.fn(),
    isCheckingRewards: false,
  } as never);
  vi.spyOn(Modal, "default").mockImplementation((({
    isOpen,
    onAccept,
    proceed_label,
    children,
  }: {
    isOpen: boolean;
    onAccept?: (event: { preventDefault: () => void }) => void;
    proceed_label?: string;
    children: ReactNode;
  }) =>
    isOpen ? (
      <section>
        {children}
        <button type="button" onClick={(event) => onAccept?.(event)}>
          {proceed_label}
        </button>
      </section>
    ) : null) as never);
});

afterEach(() => {
  cleanup();
  getDefaultStore().set(selectMissionAtom, undefined);
  vi.restoreAllMocks();
  mock.module("@/libs/tutorialSteps", () => previousSteps);
});

/** Render a consecutive quest whose active step is a dialog, optionally bound to an NPC. */
const renderDialogStep = (
  overworldPlacementId?: string,
  /** A finished training objective before the dialog, with its reward claimed or not. */
  trainingCollected?: boolean,
  tutorialOn = false,
  /** The conversation's objective, and the saved lesson the tutorial is on. */
  lesson: {
    dialogId?: string;
    compact?: boolean;
    tutorialStep?: number;
    questId?: string;
    sector?: number;
    status?: "AWAKE" | "TRAVEL";
  } = {},
) => {
  const dialogId = lesson.dialogId ?? "greet";
  const training = trainingCollected !== undefined;
  mockUserContextValue({
    data: {
      userId: "viewer",
      role: "USER",
      status: lesson.status ?? "AWAKE",
      dailyMissions: 0,
      tutorialOn,
      tutorialStep: lesson.tutorialStep ?? 5,
      sector: lesson.sector,
    },
    prepareUserUpdate: () => 1,
    updateUser: vi.fn(),
  } as never);
  const quest = {
    id: lesson.questId ?? (tutorialOn ? TUTORIAL_STARTER_QUEST_ID : "larry"),
    name: "Overland",
    questType: "event",
    description: "",
    consecutiveObjectives: true,
    content: {
      objectives: [
        ...(training
          ? [
              {
                id: "train",
                task: "stats_trained",
                value: 1,
                reward_exp: 1000,
                nextObjectiveId: dialogId,
              },
            ]
          : []),
        {
          id: dialogId,
          task: "dialog",
          description: "Hello there",
          overworldPlacementId,
          nextObjectiveId: [{ text: "Tell me more", nextObjectiveId: "ask" }],
        },
      ],
      reward: { reward_money: 1234 },
    },
  };
  return render(
    <logbook.LogbookEntry
      compact={lesson.compact}
      userQuest={
        {
          id: "larry",
          questId: quest.id,
          quest,
          startedAt: new Date(0),
          completed: 0,
        } as never
      }
      tracker={
        {
          id: quest.id,
          goals: training
            ? [
                {
                  id: "train",
                  done: true,
                  collected: trainingCollected,
                  value: 1,
                  selectedNextObjectiveId: dialogId,
                },
              ]
            : [],
        } as never
      }
      hideTitle
    />,
  );
};

describe("logbook dialog steps", () => {
  it.each(["default", "sector"] as const)(
    "offers Go solo beside the open clan objective in %s",
    (layout) => {
      const user = coldTrailUser();
      const { questId } = user.userQuests[0]!;
      mockUserContextValue({ data: user } as never);
      const checkRewards = vi.fn();
      vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
        checkRewards,
        isCheckingRewards: false,
      } as never);
      render(
        <LayoutContextProvider value={layout} isPixelLanding={false}>
          <logbook.LogbookEntry
            userQuest={user.userQuests[0]!}
            tracker={user.questData![0]!}
            compact={layout === "sector"}
          />
        </LayoutContextProvider>,
      );
      expect(screen.getByRole("link", { name: "Visit the clan hall" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Go solo" }));
      expect(checkRewards).toHaveBeenCalledWith({ questId, changeRoute: true });
    },
  );

  it.each(["default", "sector"] as const)(
    "offers the medical route to an outlaw on patrol duty in %s",
    (layout) => {
      const user = activeDutyUser();
      const { questId } = user.userQuests[0]!;
      mockUserContextValue({ data: user } as never);
      const checkRewards = vi.fn();
      vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
        checkRewards,
        isCheckingRewards: false,
      } as never);
      render(
        <LayoutContextProvider value={layout} isPixelLanding={false}>
          <logbook.LogbookEntry
            userQuest={user.userQuests[0]!}
            tracker={user.questData![0]!}
            compact={layout === "sector"}
          />
        </LayoutContextProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Switch to medical duty" }));
      expect(checkRewards).toHaveBeenCalledWith({ questId, changeRoute: true });
    },
  );

  it.each(["default", "sector"] as const)(
    "explains the one-way switch to fresh Arena wins in %s",
    (layout) => {
      const user = sparringClearanceUser();
      const { questId } = user.userQuests[0]!;
      mockUserContextValue({ data: user } as never);
      const checkRewards = vi.fn();
      vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
        checkRewards,
        isCheckingRewards: false,
      } as never);
      render(
        <LayoutContextProvider value={layout} isPixelLanding={false}>
          <logbook.LogbookEntry
            userQuest={user.userQuests[0]!}
            tracker={user.questData![0]!}
            compact={layout === "sector"}
          />
        </LayoutContextProvider>,
      );
      expect(screen.getByText(/8 new Arena wins/).textContent).toContain(
        "Spar wins don’t carry over. Pending invitations stay open. You can’t switch back.",
      );
      fireEvent.click(screen.getByRole("button", { name: "Switch to solo Arena" }));
      expect(checkRewards).toHaveBeenCalledWith({ questId, changeRoute: true });
    },
  );

  it("sends a live choice to its saved post and leaves ordinary fallback replies available", () => {
    const quest = {
      id: "copies",
      name: "Copies",
      questType: "mission",
      consecutiveObjectives: true,
      content: {
        objectives: [
          { id: "arrival", task: "move_to_location", nextObjectiveId: "ask" },
          {
            id: "ask",
            task: "dialog",
            description: "Who signed it?",
            nextObjectiveId: [{ text: "The clerk.", nextObjectiveId: "report" }],
          },
          { id: "report", task: "move_to_location" },
        ],
        encounter: {
          briefing: {},
          steps: [{ objectiveId: "ask", label: "Meet the archivist" }],
        },
        reward: {},
      },
    };
    const goals = [
      { id: "arrival", done: true, selectedNextObjectiveId: "ask" },
      { id: "ask", done: false, sector: 177, longitude: 0, latitude: 9 },
    ];
    const entry = (tutorialOn: boolean, isOutlaw: boolean) => {
      mockUserContextValue({
        data: { userId: "viewer", role: "USER", status: "AWAKE", tutorialOn, isOutlaw },
      } as never);
      return render(
        <logbook.LogbookEntry
          userQuest={{ quest, questId: quest.id, completed: 0 } as never}
          tracker={{ id: quest.id, goals } as never}
          hideTitle
        />,
      );
    };
    const live = entry(false, false);
    expect(
      screen.getByRole("link", { name: "Meet the archivist" }).getAttribute("href"),
    ).toBe("/travel?sector=177&longitude=0&latitude=9");
    expect(screen.queryByText("Who signed it?")).toBeNull();
    expect(screen.queryByRole("button", { name: "The clerk." })).toBeNull();
    live.unmount();
    for (const tutorialOn of [true, false]) {
      const fallback = entry(tutorialOn, !tutorialOn);
      expect(screen.getByRole("button", { name: "The clerk." })).toBeTruthy();
      expect(screen.queryByText("Meet the archivist")).toBeNull();
      fallback.unmount();
    }
  });

  it("offers the choices of a dialog that is not bound to an NPC", () => {
    renderDialogStep();
    expect(screen.getByRole("button", { name: "Tell me more" })).toBeTruthy();
    expect(screen.queryByText(/continues in person/)).toBeNull();
  });

  it("shows what the dialog says beside its choices", () => {
    renderDialogStep();
    expect(screen.getByText("Hello there")).toBeTruthy();
  });

  it("does not give away what an NPC will say", () => {
    renderDialogStep("larry-placement");
    expect(screen.queryByText("Hello there")).toBeNull();
  });

  it("sends the player to the NPC for a dialog bound to an overworld placement", () => {
    renderDialogStep("larry-placement");
    expect(screen.queryByRole("button", { name: "Tell me more" })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("continues in person");
  });

  it("keeps the next conversation in the compact quest details until the lesson reward is claimed", () => {
    renderDialogStep(undefined, false, true, { compact: true });
    const details = screen.getByText("Quest details").closest("details");
    expect(details?.open).toBe(false);
    expect(details?.contains(screen.getByText("Hello there"))).toBe(true);
    expect(
      details?.contains(screen.getByRole("button", { name: "Claim 1,000 XP" })),
    ).toBe(false);
  });

  it("leads a tutorial claim with the earned reward, keeps dialogue visible and folds the final payout", () => {
    const { container } = renderDialogStep(undefined, false, true);
    const claim = screen.getByRole("button", { name: "Claim 1,000 XP" });
    const finalRewards = screen.getByText("Final quest rewards").closest("details");
    expect(finalRewards?.open).toBe(false);
    expect(
      claim.compareDocumentPosition(finalRewards!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("Hello there")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tell me more" })).toBeNull();
    expect(
      claim.compareDocumentPosition(
        screen.getByRole("region", { name: "Quest dialogue" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(container.querySelectorAll("#tutorial-objective-claim")).toHaveLength(1);
    cleanup();
    // The lesson the trials are on does not tell this conversation, so it waits for it.
    renderDialogStep(undefined, true, true);
    expect(screen.queryByText("Final quest rewards")).toBeNull();
    expect(screen.getByText("Hello there")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tell me more" })).toBeNull();
    expect(screen.getByText(/tutorial picks this conversation up/)).toBeTruthy();
  });

  it("answers a trials conversation in the logbook at the lesson that tells it", () => {
    renderDialogStep(undefined, true, true, {
      dialogId: STARTER_QUEST_OBJECTIVES.accept,
      tutorialStep: tutorialSteps.TUTORIAL_STEPS.findIndex(
        (step) => step.id === "academy-accept-trials",
      ),
    });
    expect(screen.getByRole("button", { name: "Tell me more" })).toBeTruthy();
  });

  it("offers travel for the handover after the claim and answers on Wake", () => {
    const step = {
      questId: TUTORIAL_STARTER_QUEST_ID,
      dialogId: STARTER_QUEST_OBJECTIVES.sanctuary,
      sector: TUTORIAL_CAPTURE_SECTOR,
    };
    const travel = () => screen.queryByRole("link", { name: "Travel to Wake Island" });
    const answer = () => screen.queryByRole("button", { name: "Tell me more" });
    renderDialogStep(undefined, false, false, step);
    expect(screen.getByRole("button", { name: "Claim 1,000 XP" })).toBeTruthy();
    expect(travel()).toBeNull();
    expect(answer()).toBeNull();
    cleanup();
    renderDialogStep(undefined, true, true, {
      ...step,
      tutorialStep: tutorialSteps.TUTORIAL_STEPS.findIndex(
        (lesson) => lesson.id === "bond-travel-wake",
      ),
    });
    expect(travel()).toBeNull();
    expect(answer()).toBeNull();
    cleanup();
    renderDialogStep(undefined, true, false, step);
    expect(travel()?.getAttribute("href")).toBe(
      `/travel?sector=${TUTORIAL_WAKE_SECTOR}`,
    );
    expect(answer()).toBeNull();
    cleanup();
    const wake = { ...step, sector: TUTORIAL_WAKE_SECTOR };
    renderDialogStep(undefined, true, false, { ...wake, status: "TRAVEL" });
    expect(screen.getByRole("status").textContent).toContain("travelling");
    expect(answer()).toBeNull();
    cleanup();
    renderDialogStep(undefined, true, false, wake);
    expect(travel()).toBeNull();
    expect(answer()).toBeTruthy();
  });

  it("holds the next answer until the finished objective's reward is claimed", () => {
    renderDialogStep(undefined, false);
    expect(screen.queryByRole("button", { name: "Tell me more" })).toBeNull();
    expect(screen.getByRole("button", { name: "Claim 1,000 XP" })).toBeTruthy();
    cleanup();
    renderDialogStep(undefined, true);
    expect(screen.getByRole("button", { name: "Tell me more" })).toBeTruthy();
  });
});

/** Render an entry of `objectives` with these finished goals, as the dock shows it. */
const renderCompactEntry = (
  objectives: Record<string, unknown>[],
  goals: Record<string, unknown>[],
  reward: Record<string, unknown> = {},
  questType:
    | "starter"
    | "tier"
    | "daily"
    | "battlepyramid"
    | "overworld"
    | "special" = "starter",
  maxLevel = 100,
  rewardMode?: "choose",
  state?: { tutorialOn?: boolean; pendingChoice?: boolean },
) => {
  mockUserContextValue({
    data: {
      userId: "viewer",
      role: "USER",
      status: "AWAKE",
      dailyMissions: 0,
      tutorialOn: state?.tutorialOn ?? questType !== "overworld",
    },
    prepareUserUpdate: () => 1,
    updateUser: vi.fn(),
  } as never);
  const quest = {
    id: "road",
    name: "Road",
    maxLevel,
    questType,
    description: "",
    consecutiveObjectives: true,
    content: { objectives, reward, rewardMode },
  };
  return render(
    <logbook.LogbookEntry
      userQuest={
        {
          id: "road",
          questId: "road",
          pendingRewardChoice: state?.pendingChoice ? { pickCount: 1 } : null,
          quest,
          startedAt: new Date(0),
          completed: 0,
        } as never
      }
      tracker={{ id: "road", goals } as never}
      hideTitle
      compact
    />,
  );
};

describe("claims in the dock", () => {
  it("shows a daily claim deadline and only calls out restrictive level caps", () => {
    const tasks = [{ id: "tr", task: "minutes_training", value: 30 }];
    renderCompactEntry(tasks, [], {}, "daily", 6);
    expect(screen.getByText("Claim before 00:00 UTC · through level 6")).toBeTruthy();
    cleanup();
    renderCompactEntry(tasks, [], {}, "daily");
    expect(screen.getByText("Claim before 00:00 UTC")).toBeTruthy();
  });

  it("leads with an older unclaimed reward, ahead of the next answer", () => {
    renderCompactEntry(
      [
        {
          id: "level",
          task: "user_level",
          value: 5,
          reward_exp: 2500,
          nextObjectiveId: "exam",
        },
        { id: "exam", task: "stats_trained", value: 1, nextObjectiveId: "tour" },
        {
          id: "tour",
          task: "dialog",
          nextObjectiveId: [{ text: "Choose my village", nextObjectiveId: "choose" }],
        },
      ],
      [
        {
          id: "level",
          done: true,
          collected: false,
          value: 5,
          selectedNextObjectiveId: "exam",
        },
        {
          id: "exam",
          done: true,
          collected: true,
          value: 1,
          selectedNextObjectiveId: "tour",
        },
      ],
    );
    const claim = screen.getByRole("button", { name: "Claim 2,500 XP" });
    const answer = screen.getByRole("button", { name: "Choose my village" });
    expect(
      claim.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The answer wears the same style as the claims around it.
    expect(answer.className).not.toContain("bg-blue-600");
  });

  it("puts the answer before the objectives behind the player and the quest's reward", () => {
    renderCompactEntry(
      [
        {
          id: "level",
          task: "user_level",
          value: 5,
          reward_exp: 2500,
          nextObjectiveId: "arrive",
        },
        {
          id: "arrive",
          task: "move_to_location",
          sector: 222,
          nextObjectiveId: "tour",
        },
        {
          id: "tour",
          task: "dialog",
          nextObjectiveId: [{ text: "Choose my village", nextObjectiveId: "choose" }],
        },
      ],
      [
        {
          id: "level",
          done: true,
          collected: false,
          value: 5,
          selectedNextObjectiveId: "arrive",
        },
        {
          id: "arrive",
          done: true,
          collected: false,
          value: 0,
          sector: 222,
          selectedNextObjectiveId: "tour",
        },
      ],
      { reward_exp: 5000 },
    );
    const claim = screen.getByRole("button", { name: "Claim 2,500 XP" });
    const answer = screen.getByRole("button", { name: "Choose my village" });
    const arrived = screen.getByText(
      (_, element) =>
        element?.tagName === "P" && element.textContent === "Objective: Travel",
    );
    const rewards = screen.getByText("Rewards");
    const follows = (first: Node, second: Node) =>
      !!(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(claim, answer)).toBe(true);
    expect(follows(answer, arrived)).toBe(true);
    expect(follows(arrived, rewards)).toBe(true);
    // The finished trip takes one line: no location or map details in the dock.
    expect(screen.queryByText("Sector:")).toBeNull();
    expect(arrived.querySelector('[aria-label="Done"]')).toBeTruthy();
  });

  it("offers the current floor alone, then one claim with only the unpaid final floor", () => {
    const floor = {
      id: "first",
      task: "start_battle",
      completionOutcome: "Win",
      nextObjectiveId: "last",
      reward_pet_experience: 1000,
    };
    const steps = [
      floor,
      { ...floor, id: "last", nextObjectiveId: "finish" },
      { id: "finish", task: "win_quest" },
    ];
    const first = { id: "first", done: true, selectedNextObjectiveId: "last" };
    const goals = [
      { ...first, collected: true },
      { id: "last", done: true, selectedNextObjectiveId: "finish" },
      { id: "finish", done: true },
    ];
    const reward = { reward_pet_experience: 5000 };
    renderCompactEntry(steps, [first], reward, "battlepyramid");
    expect(screen.getByRole("button", { name: /^Claim/ }).textContent).toContain(
      "Claim 1,000 pet XP if your active companion is ready for battle",
    );
    cleanup();
    renderCompactEntry(steps, goals, reward, "battlepyramid");
    expect(screen.getByRole("button", { name: /^Claim/ }).textContent).toContain(
      "Claim 6,000 pet XP if your active companion is ready for battle",
    );
    cleanup();
    renderCompactEntry(
      steps,
      goals,
      { reward_exp: 25, reward_money: 30 },
      "battlepyramid",
      100,
      "choose",
    );
    expect(screen.getByRole("button", { name: "Choose your reward" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Claim/ })).toBeNull();
  });

  it("collects an overworld win with its unpaid steps and guaranteed units once", () => {
    const steps = [
      {
        id: "paid",
        task: "stats_trained",
        value: 1,
        reward_money: 10,
        nextObjectiveId: "next",
      },
      {
        id: "next",
        task: "stats_trained",
        value: 1,
        reward_money: 50,
        nextObjectiveId: "last",
      },
      {
        id: "last",
        task: "win_quest",
        reward_exp: 1000,
        reward_items: [
          { ids: ["scrap"], number: 100, quantity: 3 },
          { ids: ["rare"], number: 3, quantity: 2 },
        ],
      },
    ];
    const goals = [
      { id: "paid", done: true, collected: true, selectedNextObjectiveId: "next" },
      { id: "next", done: true, selectedNextObjectiveId: "last" },
      { id: "last", done: true },
    ];
    renderCompactEntry(steps, goals, { reward_money: 25 }, "overworld");
    const claims = screen.getAllByRole("button", { name: /^Claim/ });
    expect(claims).toHaveLength(1);
    expect(claims[0]?.textContent).toContain("Claim 1,000 XP + 75 ryo + 3 items");
    cleanup();
    for (const state of [{ tutorialOn: true }, { pendingChoice: true }]) {
      renderCompactEntry(steps, goals, {}, "overworld", 100, undefined, state);
      expect(screen.getByRole("button", { name: "Claim 50 ryo" })).toBeTruthy();
      cleanup();
    }
    renderCompactEntry(steps, goals.slice(0, 2), {}, "overworld");
    expect(screen.getByRole("button", { name: "Claim 50 ryo" })).toBeTruthy();
    cleanup();
    renderCompactEntry(steps, goals, { reward_money: 25 }, "overworld", 100, "choose");
    expect(screen.getByRole("button", { name: "Choose your reward" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Claim 50 ryo" })).toBeTruthy();
  });

  it("opens a special quest's prize picker without a duplicate terminal claim", () => {
    const steps = [
      {
        id: "first",
        task: "stats_trained",
        value: 1,
        reward_money: 50,
        nextObjectiveId: "last",
      },
      {
        id: "last",
        task: "win_quest",
        reward_exp: 4000,
        reward_items: [
          { ids: ["salvage"], quantity: 1, number: 100 },
          { ids: ["shard"], quantity: 1, number: 50 },
        ],
      },
    ];
    const goals = [
      { id: "first", done: true, selectedNextObjectiveId: "last" },
      { id: "last", done: true },
    ];
    renderCompactEntry(steps, goals, {}, "special", 110, "choose", {
      tutorialOn: false,
    });
    expect(screen.getByRole("button", { name: "Choose your reward" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Claim 50 ryo" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Claim 4,000 XP" })).toBeNull();
    expect(
      screen.getByText(/1 item, chance of up to 1 extra item, 4000 exp/),
    ).toBeTruthy();
    cleanup();
    renderCompactEntry(steps, goals, {}, "special", 110, "choose", {
      tutorialOn: true,
    });
    expect(screen.getByRole("button", { name: "Claim 4,000 XP" })).toBeTruthy();
  });

  it("counts guaranteed units only on the fixed tower claim", () => {
    const steps = [{ id: "last", task: "win_quest" }];
    const goals = [{ id: "last", done: true }];
    const reward = {
      reward_money: 100000,
      reward_items: [
        { ids: ["heart"], number: 100, quantity: 10 },
        { ids: ["optional"], number: 40, quantity: 20 },
      ],
    };
    renderCompactEntry(steps, goals, reward, "battlepyramid");
    expect(
      screen.getByRole("button", { name: "Claim 100,000 ryo + 10 items" }),
    ).toBeTruthy();
    cleanup();
    renderCompactEntry(steps, goals, reward, "battlepyramid", 100, "choose");
    expect(screen.getByRole("button", { name: "Choose your reward" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Claim/ })).toBeNull();
  });

  it("offers one tier claim for the final reward and only the unpaid steps", () => {
    renderCompactEntry(
      [
        {
          id: "first",
          task: "stats_trained",
          value: 1,
          reward_exp: 800,
          nextObjectiveId: "last",
        },
        {
          id: "last",
          task: "stats_trained",
          value: 1,
          reward_packages: [
            { id: "training", name: "Training", rewards: { reward_exp: 2000 } },
          ],
        },
      ],
      [
        {
          id: "first",
          done: true,
          collected: true,
          value: 1,
          selectedNextObjectiveId: "last",
        },
        { id: "last", done: true, collected: false, value: 1 },
      ],
      { reward_exp: 2000, reward_money: 5000 },
      "tier",
    );
    const claims = screen.getAllByRole("button", { name: /^Claim/ });
    expect(claims).toHaveLength(1);
    expect(claims[0]?.textContent).toContain("Claim 4,000 XP + 5,000 ryo");
  });

  it("puts the finished quest's claim first, named like the objective claims", () => {
    renderCompactEntry(
      [{ id: "train", task: "stats_trained", value: 1 }],
      [{ id: "train", done: true, collected: true, value: 1 }],
      { reward_exp: 5000, reward_money: 20000, reward_rank: "GENIN" },
    );
    const claim = screen.getByRole("button", {
      name: "Claim Genin rank + 5,000 XP + 20,000 ryo",
    });
    const rewards = screen.getByText("Rewards");
    expect(
      claim.compareDocumentPosition(rewards) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Its long label wraps in the narrow dock instead of pushing the card sideways.
    expect(claim.className).toContain("whitespace-normal");
    expect(claim.className).not.toContain("whitespace-nowrap");
    expect(claim.className).toContain("h-auto");
  });
});

/** Render a quest whose player has answered three dialogs and reached a fourth. */
const renderLongConversation = (
  compact?: boolean,
  description = "",
  reader: boolean | "medical" | "giver" = false,
) => {
  mockUserContextValue({
    data: { userId: "viewer", role: "USER", status: "AWAKE", dailyMissions: 0 },
    prepareUserUpdate: () => 1,
    updateUser: vi.fn(),
  } as never);
  const steps = ["first", "second", "third", "fourth"];
  const quest = {
    id: "saga",
    name: "Saga",
    questType:
      reader === "giver"
        ? "overworld"
        : reader === "medical"
          ? "medical"
          : reader
            ? "special"
            : "event",
    description,
    consecutiveObjectives: true,
    content: {
      postDialogue:
        reader === "medical"
          ? {
              topics: [
                {
                  objectiveId: "first",
                  greetings: [{ villageId: "town", anchor: "hall", line: "A letter." }],
                },
              ],
              field: { after: ["second", "third"], resident: {} },
            }
          : reader
            ? {
                topics: [],
                meeting: {
                  reader: {},
                  sector: 42,
                  longitude: 5,
                  latitude: 2,
                  label: "Visit the officer",
                },
              }
            : undefined,
      objectives: steps.map((id, i) => ({
        id,
        task: reader === "medical" && i === 2 ? "move_to_location" : "dialog",
        liveSpeaker: reader === "giver" && i === 0,
        description: `${id} words`,
        nextObjectiveId: [
          {
            text: `After ${id}`,
            nextObjectiveId: steps[i + 1] ?? (reader ? "end" : undefined),
          },
        ],
      })),
      reward: {},
    },
  };
  const goals = steps.slice(0, reader === "giver" ? 0 : 3).map((id, i) => ({
    id,
    done: true,
    selectedNextObjectiveId: steps[i + 1],
  }));
  return render(
    <logbook.LogbookEntry
      userQuest={
        {
          id: "saga",
          questId: "saga",
          quest,
          startedAt: new Date(0),
          completed: 0,
        } as never
      }
      tracker={{ id: "saga", goals } as never}
      compact={compact}
      showScene={!!reader}
      hideTitle
    />,
  );
};

describe("logbook earlier dialogue", () => {
  it("shows a roaming giver’s first reply without sending an old attempt to a later speaker", () => {
    renderLongConversation(false, "Terms", "giver");
    expect(screen.getByText("first words")).toBeTruthy();
    expect(screen.getByText("After first")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Visit the officer/ })).toBeNull();
  });

  it("keeps the private reader’s conditions in the same scroll as the choices", () => {
    renderLongConversation(false, "Terms", true);
    const words = screen.getByText("fourth words");
    expect(
      words.closest("[data-reading-text]")?.classList.contains("overflow-y-auto"),
    ).toBe(false);
    expect(screen.getByText("After fourth")).toBeTruthy();
    const visit = screen.getByRole("link", { name: /Visit the officer/ });
    expect(visit.getAttribute("href")).toBe(
      "/travel?sector=42&longitude=5&latitude=2&reader=saga",
    );
    expect(visit.classList.contains("whitespace-normal")).toBe(true);
    expect(visit.classList.contains("h-auto")).toBe(true);
  });

  it("keeps medical case illustrations and their choices on one scroll with a visiting reader", () => {
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
      testRouter("medical") as never,
    );
    renderLongConversation(false, "Terms", "medical");
    expect(
      screen.getByText("fourth words").closest("[data-reading-text]"),
    ).toBeTruthy();
    expect(screen.getByText("After fourth")).toBeTruthy();
  });

  it("keeps earlier dialogue folded behind a link until the player opens it", () => {
    renderLongConversation();
    const toggle = screen.getByRole("button", { name: "Show dialogue (3)" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("first words")).toBeNull();
    expect(
      screen.getByRole("region", { name: "Quest dialogue" }).textContent,
    ).toContain("fourth words");
  });

  it("opens earlier dialogue in a capped scroll area, oldest first", () => {
    renderLongConversation();
    fireEvent.click(screen.getByRole("button", { name: "Show dialogue (3)" }));
    const region = screen.getByRole("region", { name: "Earlier quest dialogue" });
    const toggle = screen.getByRole("button", { name: "Hide dialogue" });
    expect(toggle.getAttribute("aria-controls")).toBe(region.id);
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.className).toContain("max-h-96");
    expect(region.className).toContain("overflow-y-auto");
    expect(region.textContent).toMatch(/first words.*second words.*third words/);
    fireEvent.click(toggle);
    expect(screen.queryByText("first words")).toBeNull();
  });

  it("keeps it folded in the compact dock too", () => {
    renderLongConversation(true);
    expect(
      screen
        .getByRole("button", { name: "Show dialogue (3)" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.queryByText("first words")).toBeNull();
  });

  it("colours the briefing and dialogue toggles with the link token", () => {
    renderLongConversation(false, "<p>Briefing words</p>");
    const briefing = screen.getByRole("button", { name: "Read briefing" });
    const dialogue = screen.getByRole("button", { name: "Show dialogue (3)" });
    for (const link of [briefing, dialogue]) {
      expect(link.className).toContain("text-link");
      expect(link.className).not.toContain("text-primary");
    }
    fireEvent.click(briefing);
    expect(screen.getByText("Briefing words")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Hide briefing" }).className).toContain(
      "text-link",
    );
  });
});

describe("quest scene cast", () => {
  const sceneCharacters = () =>
    screen.getAllByAltText("Character").map((image) => ({
      src: decodeURIComponent(image.getAttribute("src") ?? ""),
      left: (image.parentElement as HTMLElement).style.left,
    }));

  it("spreads a cast across the scene instead of stacking it", () => {
    render(
      <logbook.QuestDialogScene
        background="https://example.test/hall.webp"
        characters={["https://example.test/a.webp", "https://example.test/b.webp"]}
      />,
    );
    expect(sceneCharacters().map(({ left }) => left)).toEqual(["0%", "60%"]);
  });

  const scout = {
    id: "scout",
    type: "SCENE_CHARACTER",
    image: "https://example.test/scout.webp",
  };
  const takashi = {
    id: LEMU_SCENE_CHARACTER_IDS[1] ?? "",
    type: "SCENE_CHARACTER",
    image: "https://example.test/takashi.webp",
  };
  const stranger = {
    id: "stranger",
    type: "SCENE_CHARACTER",
    image: "https://example.test/stranger.webp",
  };

  /** Render an Academy Trials dialog naming `cast`, in a quest whose own cast is a stranger. */
  const renderTrialsScene = (cast: string[]) => {
    mockUserContextValue({
      data: { userId: "viewer", role: "USER", status: "AWAKE", dailyMissions: 0 },
    } as never);
    (client.api as unknown as { gameAsset: unknown }).gameAsset = {
      getSceneAssets: {
        useQuery: ({ assetIds }: { assetIds: string[] }) => ({
          data: [scout, stranger, takashi].filter((asset) =>
            assetIds.includes(asset.id),
          ),
        }),
      },
    };
    render(
      <logbook.LogbookEntry
        userQuest={
          {
            id: TUTORIAL_STARTER_QUEST_ID,
            questId: TUTORIAL_STARTER_QUEST_ID,
            quest: {
              id: TUTORIAL_STARTER_QUEST_ID,
              name: "Academy Trials",
              questType: "starter",
              description: "",
              consecutiveObjectives: true,
              content: {
                sceneCharacters: [stranger.id],
                objectives: [
                  {
                    id: "brief",
                    task: "dialog",
                    description: "A scout bursts in.",
                    sceneCharacters: cast,
                    nextObjectiveId: [{ text: "I'll find it.", nextObjectiveId: "go" }],
                  },
                ],
                reward: {},
              },
            },
            startedAt: new Date(0),
            completed: 0,
          } as never
        }
        tracker={{ id: TUTORIAL_STARTER_QUEST_ID, goals: [] } as never}
        hideTitle
        showScene
      />,
    );
    return sceneCharacters().map(({ src }) => src);
  };

  it("opens an Academy Trials scene with Lemu, then the rest of its cast", () => {
    const cast = renderTrialsScene([takashi.id, scout.id]);
    expect(cast).toHaveLength(2);
    expect(cast[0]).toContain(new URL(IMG_URL_ASSISTANT).pathname);
    expect(cast[1]).toContain("scout.webp");
  });

  it("leaves Lemu alone in a trials scene whose objective names no cast", () => {
    const cast = renderTrialsScene([]);
    expect(cast).toHaveLength(1);
    expect(cast[0]).toContain(new URL(IMG_URL_ASSISTANT).pathname);
  });
});

describe("quest scene backgrounds", () => {
  const ship = "https://ui0arpl8sm.ufs.sh/f/ship.webp";
  const deck = "https://uploadthing.b-cdn.net/f/deck.webp";

  it.each([
    [ship, "ship.webp"],
    [deck, "deck.webp"],
    ["https://ui0arpl8sm.ufs.sh.example.org/f/other.webp", IMG_SCENE_BACKGROUND],
    ["http://ui0arpl8sm.ufs.sh/f/other.webp", IMG_SCENE_BACKGROUND],
    ["https://utfs.io/f/other.webp", IMG_SCENE_BACKGROUND],
  ] as const)(
    "resolves the logbook background %s and fetches only the cast",
    (background, expected) => {
      const quest = trackerQuest(
        "chart",
        [
          {
            id: "opening",
            task: "dialog",
            description: "Go aboard.",
            sceneBackground: background,
            sceneCharacters: ["pilot"],
            nextObjectiveId: [{ text: "Begin", nextObjectiveId: "end" }],
          },
          { id: "end", task: "win_quest" },
        ],
        "special",
        { consecutiveObjectives: true, content: { sceneBackground: "shore" } },
      );
      const user = trackerUser([quest], [], { status: "AWAKE", tutorialOn: false });
      mockUserContextValue({ data: user });
      const queried: string[][] = [];
      (client.api as unknown as { gameAsset: unknown }).gameAsset = {
        getSceneAssets: {
          useQuery: ({ assetIds }: { assetIds: string[] }) => {
            queried.push(assetIds);
            return { data: [{ id: "pilot", type: "SCENE_CHARACTER", image: deck }] };
          },
        },
      };
      render(
        <logbook.LogbookEntry
          userQuest={user.userQuests[0]!}
          tracker={{ id: quest.id, goals: [] } as never}
          hideTitle
          showScene
        />,
      );
      const art = screen.getByAltText("SceneBackground") as HTMLImageElement;
      expect(decodeURIComponent(art.src)).toContain(
        expected.startsWith("https:") ? new URL(expected).pathname : expected,
      );
      expect(art.src).not.toContain("other.webp");
      expect(queried.at(-1)).toEqual(["pilot"]);
      expect(screen.getByAltText("Character").getAttribute("src")).toContain(
        "deck.webp",
      );
    },
  );

  it("uses a direct NPC backdrop without requesting it as an asset, and resolves a scene ID", () => {
    const getScene = vi.fn(
      ({ assetIds }: { assetIds: string[] }, { enabled }: { enabled: boolean }) => ({
        data:
          enabled && assetIds.includes("harbour")
            ? [{ id: "harbour", type: "SCENE_BACKGROUND", image: deck }]
            : [],
      }),
    );
    (client.api as unknown as { gameAsset: unknown }).gameAsset = {
      getSceneAssets: { useQuery: getScene },
    };
    const scene = (sceneBackground: string) => (
      <NpcDialogModal
        dialog={{ sceneBackground }}
        answers={[]}
        isPending={false}
        onClose={() => undefined}
      />
    );
    const view = render(scene(ship));
    expect(getScene).toHaveBeenLastCalledWith({ assetIds: [] }, { enabled: false });
    expect(screen.getByAltText("SceneBackground").getAttribute("src")).toContain(
      "ship.webp",
    );
    view.rerender(scene("harbour"));
    expect(getScene).toHaveBeenLastCalledWith(
      { assetIds: ["harbour"] },
      { enabled: true },
    );
    expect(screen.getByAltText("SceneBackground").getAttribute("src")).toContain(
      "deck.webp",
    );
  });
});

it("reconciles an open loyalty card once when the last membership day elapses", () => {
  vi.useFakeTimers();
  try {
    const quest = trackerQuest(
      "loyalty",
      [{ id: "days", task: "days_in_village", value: 120 }],
      "achievement",
    );
    const user = trackerUser(
      [quest],
      [{ id: quest.id, goals: [{ id: "days", value: 119, done: false }] }],
      {
        status: "AWAKE",
        joinedVillageAt: new Date(Date.now() - 120 * DAY_S * 1000 + 5000),
      },
    );
    const refreshUser = vi.fn(async () => true);
    mockUserContextValue({ data: user, refreshUser, timeDiff: 2000 });
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
      testRouter("profile") as never,
    );
    render(
      <logbook.LogbookEntry
        userQuest={user.userQuests[0]!}
        tracker={user.questData![0]!}
      />,
    );
    act(() => vi.advanceTimersByTime(6000));
    expect(refreshUser).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(2500));
    expect(refreshUser).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(60000));
    expect(refreshUser).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ["u1", "v1", 1],
  ["someone-else", "v1", 0],
  ["u1", "v2", 0],
] as const)(
  "reconciles Kage tenure only for the current matching leader (%s, %s)",
  (kageId, requiredVillage, calls) => {
    vi.useFakeTimers();
    try {
      const quest = trackerQuest(
        "kage",
        [{ id: "days", task: "days_as_kage", value: 7 }],
        "achievement",
        { requiredVillage },
      );
      const user = trackerUser(
        [quest],
        [{ id: quest.id, goals: [{ id: "days", value: 6, done: false }] }],
        {
          status: "AWAKE",
          joinedVillageAt: new Date(Date.now() - 70 * DAY_S * 1000),
          village: {
            id: "v1",
            kageId,
            leaderUpdatedAt: new Date(Date.now() - 7 * DAY_S * 1000 + 5000),
          },
        },
      );
      const refreshUser = vi.fn(async () => true);
      mockUserContextValue({ data: user, refreshUser, timeDiff: 2000 });
      vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
        testRouter("profile") as never,
      );
      render(
        <logbook.LogbookEntry
          userQuest={user.userQuests[0]!}
          tracker={user.questData![0]!}
        />,
      );
      act(() => vi.advanceTimersByTime(6000));
      expect(refreshUser).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(2500));
      expect(refreshUser).toHaveBeenCalledTimes(calls);
      act(() => vi.advanceTimersByTime(60000));
      expect(refreshUser).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  },
);

describe("quest update travel", () => {
  const letterEntry = (layout: "default" | "sector", quest = letterQuest()) => {
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
      testRouter("notes") as never,
    );
    const user = trackerUser([quest], [{ id: quest.id, goals: [] }], {
      status: "AWAKE",
      tutorialOn: false,
      village: { id: "v1", type: "VILLAGE", sector: 1 },
    });
    mockUserContextValue({ data: user });
    const entry = () => (
      <LayoutContextProvider value={layout} isPixelLanding={false}>
        <logbook.LogbookEntry
          userQuest={user.userQuests[0]!}
          tracker={user.questData![0]!}
          showScene
        />
      </LayoutContextProvider>
    );
    return { entry, quest, user, store: getDefaultStore() };
  };

  it("follows the selected independent walk until completion or a mission switch", () => {
    const stops = ["bridge", "gate"].map((id, index) => ({
      id,
      task: "move_to_location",
      sector: 1,
      longitude: 2 + index,
      latitude: 3,
      journey: { label: `Reach the ${id}` },
    }));
    const { user, entry, store } = letterEntry(
      "sector",
      trackerQuest("patrol", stops, "story"),
    );
    const tracker = user.questData![0]!;
    tracker.goals = stops.map(({ id }) => ObjectiveTracker.parse({ id }));
    const walk = () =>
      fieldRoute(
        sectorMap(7, 7),
        getActiveObjectives(user, "map"),
        user.userQuests,
        [tracker],
        [],
        store.get(missionFocusAtom),
      );
    render(
      <RouterContext.Provider value={testRouter("walk") as never}>
        {entry()}
      </RouterContext.Provider>,
    );
    expect(walk()?.objectiveId).toBe("bridge");
    const links = screen.getAllByRole("link", { name: "Show walking route" });
    fireEvent.click(links[1]!);
    expect(walk()?.objectiveId).toBe("gate");
    tracker.goals[1]!.sector = 2;
    expect(walk()).toBeUndefined();
    tracker.goals[1]!.done = true;
    expect(walk()?.objectiveId).toBe("bridge");
    store.set(selectMissionAtom, "another");
    expect(store.get(missionFocusAtom)?.objectiveId).toBeUndefined();
    expect(walk()).toBeUndefined();
  });

  it.each(["dialog", "defeat_opponents"])(
    "uses the current viewer's loaded %s placement until the roster changes",
    (task) => {
      const stop = {
        id: "guard",
        task,
        overworldPlacementId: "guard",
        journey: {
          label: "Find the guard",
          via: { sector: 2, longitude: 2, latitude: 2, label: "Meet the scouts" },
        },
      };
      const objective =
        task === "dialog"
          ? { ...stop, nextObjectiveId: [{ text: "Ask about the gate" }] }
          : DefeatOpponents.parse({
              ...stop,
              opponentAIs: [{ ids: ["guard"], number: 1 }],
            });
      const { user, entry } = letterEntry(
        "sector",
        trackerQuest("gate", [objective], "story", { consecutiveObjectives: true }),
      );
      user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
      const viewer = { userId: user.userId, sector: user.sector };
      const guard = {
        npcPlacementId: "guard",
        sector: viewer.sector,
        longitude: 5,
        latitude: 4,
        npcCopy: 0,
        npcMember: 0,
      };
      const roster = {
        users: [viewer],
        overworldAis: [{ ...guard, npcCopy: 1 }],
        questPlacements: [
          { npcPlacementId: "guard", sector: 0, longitude: 5, latitude: 4 },
        ],
      };
      const useQuery = vi.fn(
        (_input: unknown, options: { select: (data: typeof roster) => unknown }) => ({
          data: options.select(roster),
        }),
      );
      Object.assign(vi.spyOn(client, "api" as never), {
        travel: { getSectorData: { useQuery } },
      });
      const view = render(entry());
      expect(useQuery).toHaveBeenCalledWith(
        { sector: user.sector },
        expect.objectContaining({ enabled: false }),
      );
      const link = () =>
        screen.getByRole("link", { name: /^Travel to sector/ }).getAttribute("href");
      expect(link()).toBe("/travel?sector=0");
      expect(screen.queryByText("Position:")).toBeNull();
      roster.users = [{ ...viewer, sector: 3 }];
      view.rerender(entry());
      expect(link()).toBe("/travel?sector=2");
      roster.users = [{ ...viewer, userId: "another" }];
      view.rerender(entry());
      expect(link()).toBe("/travel?sector=2");
      roster.users = [viewer];
      // Without structure artwork the guard appears only in the sector's NPC roster.
      roster.questPlacements = [];
      roster.overworldAis = [guard];
      view.rerender(entry());
      expect(
        screen.getByRole("link", { name: "Show walking route" }).getAttribute("href"),
      ).toBe("/travel");
      roster.overworldAis = [
        { ...guard, npcCopy: 1 },
        { ...guard, npcMember: 1 },
        { ...guard, sector: 3 },
      ];
      view.rerender(entry());
      expect(link()).toBe("/travel?sector=2");
    },
  );

  it.each([
    { pickup: 2, speaker: undefined, sector: 2 },
    { pickup: 0, speaker: 1, sector: 0 },
    { pickup: undefined, speaker: 2, sector: 2 },
    { pickup: 1, speaker: undefined, sector: 1 },
    { pickup: undefined, speaker: undefined, sector: undefined },
  ])(
    "offers the same sector as the globe for a bound dialogue %j",
    ({ pickup, speaker, sector }) => {
      const quest = trackerQuest(
        "river",
        [
          {
            id: "ask",
            task: "dialog",
            overworldPlacementId: "scout",
            sector: speaker,
            nextObjectiveId: [
              { text: "Ask about the bridge", nextObjectiveId: "finish" },
            ],
            journey: {
              label: "Walk to the river",
              via: {
                sector: pickup,
                longitude: 2,
                latitude: 2,
                label: "Meet the scouts",
              },
            },
          },
          { id: "finish", task: "win_quest" },
        ],
        "story",
        { consecutiveObjectives: true },
      );
      const { user, entry } = letterEntry("sector", quest);
      render(entry());
      expect(getGlobeQuestGoals(user)).toMatchObject(
        sector === undefined ? [] : [{ sector, tile: undefined }],
      );
      const local = sector === user.sector;
      const name =
        sector === undefined
          ? "Open travel map"
          : local
            ? "Show walking route"
            : `Travel to sector ${sector}`;
      expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(
        local || sector === undefined ? "/travel" : `/travel?sector=${sector}`,
      );
      expect(
        getGlobeQuestGoals(user, null, [
          { npcPlacementId: "scout", sector: 3, longitude: 5, latitude: 4 },
        ]),
      ).toMatchObject([{ sector: 3, tile: { col: 5, row: 4 } }]);
    },
  );

  it.each(["dialog", "defeat_opponents"])(
    "opens the map without targeting a bound %s walk's default origin",
    (task) => {
      const origin = { sector: 0, longitude: 0, latitude: 0 };
      const stop = {
        id: "guard",
        task,
        overworldPlacementId: "guard",
        journey: { label: "Find the guard" },
      };
      const objectives =
        task === "dialog"
          ? [{ ...stop, ...origin, nextObjectiveId: [{ text: "Ask about the gate" }] }]
          : [
              DefeatOpponents.parse({
                ...stop,
                opponentAIs: [{ ids: ["guard"], number: 1 }],
              }),
            ];
      const { user, entry, store } = letterEntry(
        "sector",
        trackerQuest("gate", objectives, "story", { consecutiveObjectives: true }),
      );
      user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
      const goal = user.questData[0]!.goals[0]!;
      if (task === "dialog") Object.assign(goal, origin);
      expect(goal).toMatchObject(origin);
      render(
        <RouterContext.Provider value={testRouter("walk") as never}>
          {entry()}
        </RouterContext.Provider>,
      );
      const link = screen.getByRole("link", { name: "Open travel map" });
      expect(link.getAttribute("href")).toBe("/travel");
      store.set(confirmedTravelHrefAtom, null);
      fireEvent.click(link);
      expect(store.get(confirmedTravelHrefAtom)).toBeNull();
      expect(store.get(missionFocusAtom)?.objectiveId).toBe("guard");
      expect(screen.queryByText("Sector:")).toBeNull();
      expect(screen.queryByText("Position:")).toBeNull();
      expect(getGlobeQuestGoals(user)).toEqual([]);
      expect(
        getGlobeQuestGoals(user, null, [
          { npcPlacementId: "guard", sector: 3, longitude: 5, latitude: 4 },
        ]),
      ).toMatchObject([{ sector: 3, tile: { col: 5, row: 4 } }]);
    },
  );

  it.each([
    { sectorType: "from_list", sectorList: ["0"] },
    { sector: 0, longitude: 2, latitude: 3 },
  ])("keeps a bound fight's known sector zero with %j", (location) => {
    const fight = DefeatOpponents.parse({
      id: "fight",
      task: "defeat_opponents",
      overworldPlacementId: "guard",
      ...location,
      opponentAIs: [{ ids: ["guard"], number: 1 }],
      journey: { label: "Find the guard" },
    });
    const { user, entry } = letterEntry(
      "sector",
      trackerQuest("gate", [fight], "story"),
    );
    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    render(entry());
    expect(
      screen.getByRole("link", { name: "Travel to sector" }).getAttribute("href"),
    ).toBe("/travel?sector=0");
    expect(getGlobeQuestGoals(user)).toMatchObject([{ sector: 0, tile: undefined }]);
  });

  it.each([2, 0, 1])(
    "routes a bound fight to its pickup in sector %i until the NPC loads",
    (sector) => {
      const fight = DefeatOpponents.parse({
        id: "fight",
        task: "defeat_opponents",
        overworldPlacementId: "guard",
        sector: sector === 0 ? 1 : undefined,
        opponentAIs: [{ ids: ["guard"], number: 1 }],
        journey: {
          label: "Find the guard",
          via: { sector, longitude: 2, latitude: 2, label: "Meet the scouts" },
        },
      });
      const { user, entry } = letterEntry(
        "sector",
        trackerQuest("gate", [fight], "story"),
      );
      user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
      render(entry());
      const local = sector === user.sector;
      const name = local ? "Show walking route" : "Travel to sector";
      expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(
        local ? "/travel" : `/travel?sector=${sector}`,
      );
      expect(screen.queryByText("Position:")).toBeNull();
      expect(getGlobeQuestGoals(user)).toMatchObject([{ sector, tile: undefined }]);
      expect(
        getGlobeQuestGoals(user, null, [
          { npcPlacementId: "guard", sector: 3, longitude: 5, latitude: 4 },
        ]),
      ).toMatchObject([{ sector: 3, tile: { col: 5, row: 4 } }]);
    },
  );

  it("offers travel to a dialogue pickup even at the matching tile in another sector", () => {
    const quest = trackerQuest(
      "river",
      [
        {
          id: "ask",
          task: "dialog",
          nextObjectiveId: [{ text: "Ask about the bridge" }],
          journey: {
            label: "Walk to the river",
            via: { sector: 0, longitude: 2, latitude: 2, label: "Meet the scouts" },
            destination: { longitude: 4, latitude: 6 },
          },
        },
      ],
      "story",
      { consecutiveObjectives: true },
    );
    const { user, entry } = letterEntry("sector", quest);
    user.longitude = 4;
    user.latitude = 6;
    render(entry());
    expect(
      screen.getByRole("link", { name: "Travel to sector 0" }).getAttribute("href"),
    ).toBe("/travel?sector=0");
  });

  it.each<[boolean, boolean]>([
    [true, true],
    [false, true],
    [true, false],
    [false, false],
  ])(
    "shows a solo reader event’s selected ending before one claim (compact %s, quest payout %s)",
    (compact, questPayout) => {
      const prize = {
        reward_items: [{ ids: ["silver"], number: 80, quantity: 1 }],
        reward_money: 5,
      };
      const quest = trackerQuest(
        "ball",
        [
          {
            id: "ask",
            task: "dialog",
            nextObjectiveId: [
              { text: "Stay", nextObjectiveId: "fight" },
              { text: "Leave", nextObjectiveId: "left" },
            ],
          },
          {
            id: "fight",
            task: "start_battle",
            completionOutcome: "Win",
            opponentAIs: [{ ids: ["guard"], number: 1 }],
            nextObjectiveId: "win",
          },
          { id: "left", task: "win_quest", description: "The room is empty." },
          {
            id: "win",
            task: "win_quest",
            description: "The servant catches the forks.",
            ...(questPayout ? {} : prize),
            sceneBackground: "hall",
            sector: 180,
            longitude: 5,
            latitude: 23,
          },
        ],
        "event",
        {
          consecutiveObjectives: true,
          content: {
            reward: questPayout ? prize : {},
            postDialogue: { topics: [], meeting: { reader: {} } },
          },
        },
      );
      const { user } = letterEntry("sector", quest);
      user.questData = trackerUser(
        [quest],
        [
          {
            id: quest.id,
            goals: [
              {
                id: "ask",
                done: true,
                collected: true,
                selectedNextObjectiveId: "fight",
              },
              { id: "fight", done: true, selectedNextObjectiveId: "win" },
              { id: "win", done: true },
            ],
          },
        ],
      ).questData;
      const view = render(
        <logbook.LogbookEntry
          userQuest={user.userQuests[0]!}
          tracker={user.questData![0]!}
          compact={compact}
          showScene={!compact}
        />,
      );
      const line = screen.getByText("The servant catches the forks.");
      expect(screen.queryByText("The room is empty.")).toBeNull();
      expect(screen.queryByText(/Start Battle|Sector:/)).toBeNull();
      const claims = screen.getAllByRole("button", { name: /^Claim/ });
      expect(claims).toHaveLength(1);
      expect(claims[0]?.textContent).toContain("5 ryo");
      expect(screen.getAllByText(/chance of up to 1 item/)).toHaveLength(1);
      expect(view.container.querySelector("p:empty")).toBeNull();
      expect(
        line.compareDocumentPosition(claims[0]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it.each<["sector" | "default", string, boolean]>([
    ["sector", "reader", true],
    ["default", "reader", true],
    ["sector", "giver", true],
    ["default", "giver", true],
    ["sector", "team", false],
    ["sector", "unbound", false],
    ["sector", "silent", false],
  ])(
    "%s with %s dialogue offers the earned reward and displays its ending when %s",
    (layout, source, showsEnding) => {
      const reader = source === "reader";
      const quest = trackerQuest(
        "letter",
        [
          {
            id: "open",
            task: "dialog",
            liveSpeaker: !reader && source !== "silent",
            overworldPlacementId: reader || source === "unbound" ? undefined : "post",
            nextObjectiveId: [
              { text: "Withdraw", nextObjectiveId: "leave" },
              { text: "Finish", nextObjectiveId: "fight" },
            ],
          },
          {
            id: "fight",
            task: "start_battle",
            completionOutcome: "Win",
            opponentAIs: [{ ids: ["guard"], number: 1 }],
            nextObjectiveId: "win",
          },
          { id: "leave", task: "win_quest", description: "An empty room." },
          {
            id: "win",
            task: "win_quest",
            description: "The last pane moves.",
            reward_exp: 1000,
          },
        ],
        reader ? "special" : "overworld",
        {
          description: "Open the door.",
          consecutiveObjectives: true,
          teamEnabled: source === "team",
          content: reader
            ? { postDialogue: { topics: [], meeting: { reader: {} } } }
            : {},
        },
      );
      const { entry, user } = letterEntry(layout, quest);
      user.questData = trackerUser(
        [quest],
        [
          {
            id: quest.id,
            goals: [
              { id: "open", done: true, selectedNextObjectiveId: "fight" },
              { id: "fight", done: true, selectedNextObjectiveId: "win" },
              { id: "win", done: true },
            ],
          },
        ],
      ).questData;
      const view = render(entry());
      expect(view.container.querySelector("[data-quest-claim]:enabled")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Claim 1,000 XP" })).toBeTruthy();
      expect(screen.getAllByRole("button", { name: /^Claim/ })).toHaveLength(
        reader || source === "team" ? 2 : 1,
      );
      expect(screen.queryByText("An empty room.")).toBeNull();
      if (showsEnding) {
        expect(screen.getByText("The last pane moves.")).toBeTruthy();
        expect(screen.queryByText(/Start Battle/)).toBeNull();
        expect(screen.queryByText("Open the door.")).toBeNull();
      } else {
        expect(screen.getByText("Open the door.")).toBeTruthy();
        expect(screen.getByText(/Start Battle/)).toBeTruthy();
      }
    },
  );

  const lead = {
    ...letterQuest(),
    id: "blacksteel-lead-arena-whispers",
    name: "Arena Whispers",
    questType: "story" as const,
  };

  it("offers a Lead letter beside the win without replacing an open conversation", () => {
    const { store } = letterEntry("sector", lead);
    const onClose = vi.fn();
    store.set(missionEncounterAtom, "briefing");
    render(
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <logbook.QuestUpdateModal questId={lead.id} onClose={onClose} battleWon />
      </LayoutContextProvider>,
    );
    const letter = () => screen.queryByText("Read the letter · Arena Whispers");
    expect(store.get(missionEncounterAtom)).toBe("briefing");
    expect(letter()).toBeNull();
    act(() => store.set(missionEncounterAtom, null));
    expect(screen.queryByText("Turn it over")).toBeNull();
    fireEvent.click(letter()!);
    expect(store.get(missionEncounterAtom)).toMatchObject({
      post: "academy.tutor",
      selection: { questId: lead.id, letter: true },
    });
    expect(letter()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps the dock handoff outside combat and for Leads without Field notes", () => {
    for (const battleWon of [false, true]) {
      const quest = battleWon ? trackerQuest(lead.id, [], "story") : lead;
      letterEntry("sector", quest);
      const onClose = vi.fn();
      const view = render(
        <logbook.QuestUpdateModal
          questId={quest.id}
          onClose={onClose}
          battleWon={battleWon}
        />,
      );
      expect(view.container.textContent).toBe("");
      expect(onClose).toHaveBeenCalledTimes(1);
      view.unmount();
    }
  });

  it("opens a management letter in the existing Travel map and clears the covering quest update", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
    vi.spyOn(dialog, "Dialog").mockImplementation(() => <div>Village map</div>);
    const { store, quest } = letterEntry("default");
    const onClose = vi.fn();
    render(
      <LayoutContextProvider value="default" isPixelLanding={false}>
        <logbook.QuestUpdateModal questId={quest.id} onClose={onClose} />
      </LayoutContextProvider>,
    );
    fireEvent.click(screen.getByText("Read the letter"));
    expect(screen.queryByText("Village map")).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
    const visit = store.get(missionEncounterAtom);
    expect(visit).toMatchObject({ selection: { letter: true } });
    expect(visit).not.toHaveProperty("returnToCard");
  });

  it("releases only the management panel's own letter when leaving the page", () => {
    vi.spyOn(dialog, "Dialog").mockImplementation(() => <div>Village map</div>);
    const { entry, store } = letterEntry("default");
    const first = render(entry());
    fireEvent.click(screen.getByText("Read the letter"));
    expect(screen.getByText("Village map")).toBeTruthy();
    const visit = store.get(missionEncounterAtom);
    expect(visit).toMatchObject({ selection: { letter: true }, returnToCard: true });
    first.unmount();
    expect(store.get(missionEncounterAtom)).toBeNull();

    const next = render(entry());
    fireEvent.click(screen.getByText("Read the letter"));
    expect(screen.getByText("Village map")).toBeTruthy();
    // Another panel can take over even at the same post on the same quest attempt.
    act(() => store.set(missionEncounterAtom, visit));
    expect(screen.queryByText("Village map")).toBeNull();
    next.unmount();
    expect(store.get(missionEncounterAtom)).toBe(visit);
  });

  it.each(["sector", "default"] as const)(
    "keeps an illustrated medical reply behind the local visit in %s",
    (layout) => {
      const checkRewards = vi.fn();
      vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
        checkRewards,
        isCheckingRewards: false,
      } as never);
      const { entry, quest } = letterEntry(layout, {
        ...letterQuest(),
        questType: "medical",
      });
      render(entry());
      expect(screen.getByText("Read the letter")).toBeTruthy();
      const summary = screen.getByText("Read and answer here");
      const fallback = summary.closest("details");
      expect(fallback?.open).toBe(false);
      expect(fallback?.contains(screen.getByText("your eyes only"))).toBe(true);
      fireEvent.click(summary);
      expect(fallback?.open).toBe(true);
      fireEvent.click(screen.getByText("Turn it over"));
      expect(checkRewards).toHaveBeenCalledTimes(1);
      expect(checkRewards).toHaveBeenCalledWith({
        questId: quest.id,
        nextObjectiveId: "read",
      });
    },
  );

  it.each(["hidden", "away", "no home", "missing local greeting", "tutorial"] as const)(
    "offers the illustrated reply directly for a medical letter with %s",
    (reason) => {
      const quest = {
        ...letterQuest(),
        questType: "medical" as const,
        hidden: reason === "hidden",
      };
      const { entry, user } = letterEntry("sector", quest);
      if (reason === "away") user.sector = 2;
      if (reason === "tutorial") {
        user.tutorialOn = true;
        user.tutorialStep = 1;
      }
      if (reason === "no home") user.village = null;
      if (reason === "missing local greeting")
        user.villageId = user.village!.id = "other";
      render(entry());
      expect(screen.queryByText("Read the letter")).toBeNull();
      expect(screen.queryByText("Read and answer here")).toBeNull();
      expect(screen.getByText("Turn it over").closest("details")).toBeNull();
      expect(screen.getByText("your eyes only")).toBeTruthy();
    },
  );

  it.each(["sector", "default"] as const)(
    "reopens a field report at the confirmed battle stop in %s",
    (layout) => {
      vi.spyOn(dialog, "Dialog").mockImplementation(() => <div>Field map</div>);
      const quest = letterQuest();
      const visit = "postDialogue" in quest.content && quest.content.postDialogue;
      if (!visit) throw new Error("Missing local letter");
      Object.assign(visit, {
        field: { after: "work", resident: { name: "Scout" } },
      });
      Object.assign(quest.content.objectives[2]!, {
        task: "defeat_opponents",
        completionOutcome: "Win",
      });
      const { entry, user, store } = letterEntry(layout, {
        ...quest,
        questType: "anbu",
      });
      const stop = { sector: 34, longitude: 9, latitude: 0 };
      Object.assign(user.questData![0]!, {
        goals: [
          { id: "open", done: true, selectedNextObjectiveId: "read" },
          { id: "read", done: true, selectedNextObjectiveId: "work" },
          { id: "work", done: true, selectedNextObjectiveId: "note", ...stop },
        ],
      });
      const view = render(entry());
      expect(
        screen
          .getByText("Talk to Scout · Sector 34")
          .closest("a")
          ?.getAttribute("href"),
      ).toBe("/travel?sector=34&longitude=9&latitude=0&reader=letter");
      user.sector = 34;
      view.rerender(entry());
      expect(screen.getByText("File them")).toBeTruthy();
      fireEvent.click(screen.getByText("Talk to Scout"));
      expect(store.get(missionEncounterAtom)).toMatchObject({
        post: "field:letter",
        selection: { questId: "letter", letter: true },
      });
    },
  );

  it.each(["sector", "default"] as const)(
    "offers the field event illustration without folding its reply in %s",
    async (layout) => {
      const quest = letterQuest();
      const visit = "postDialogue" in quest.content && quest.content.postDialogue;
      if (!visit) throw new Error("Missing local letter");
      Object.assign(visit, { field: { after: "work" } });
      Object.assign(quest.content.objectives[0]!, { sceneCharacters: ["cook"] });
      const { entry } = letterEntry(layout, { ...quest, questType: "event" });
      render(entry());
      expect(screen.getByText("Field notes")).toBeTruthy();
      expect(screen.getByText("Read the letter")).toBeTruthy();
      expect(screen.getByText("Turn it over").closest("details")).toBeNull();
      const summary = screen.getByText("View illustration");
      expect(screen.queryByAltText("SceneBackground")).toBeNull();
      fireEvent.click(summary);
      expect(await screen.findByAltText("SceneBackground")).toBeTruthy();
      expect(screen.getAllByText("Turn it over")).toHaveLength(1);
      expect(screen.getByText("your eyes only")).toBeTruthy();
    },
  );

  it("reopens a home letter and keeps its notes and answer available away from home", () => {
    const checkRewards = vi.fn();
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards,
      isCheckingRewards: false,
    } as never);
    const { entry, quest, user, store } = letterEntry("sector");
    const view = render(entry());
    expect(screen.queryByAltText("SceneBackground")).toBeNull();
    expect(screen.getByText("Field notes")).toBeTruthy();
    fireEvent.click(screen.getByText("Read the letter"));
    expect(store.get(missionEncounterAtom)).toMatchObject({
      post: "academy.tutor",
      selection: { questId: quest.id, letter: true },
    });
    view.unmount();
    expect(store.get(missionEncounterAtom)).toBeTruthy();
    user.sector = 2;
    store.set(missionEncounterAtom, null);
    render(entry());
    expect(screen.queryByText("Read the letter")).toBeNull();
    expect(screen.queryByText(/Return to/)).toBeNull();
    expect(screen.getByText("your eyes only")).toBeTruthy();
    fireEvent.click(screen.getByText("Turn it over"));
    expect(checkRewards).toHaveBeenCalledWith({
      questId: quest.id,
      nextObjectiveId: "read",
    });
  });

  it.each(["direct", "linked", "active", "any", "loss", "missing link"] as const)(
    "archives the fight order only for a confirmed terminal victory (%s)",
    (route) => {
      vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
        testRouter("guards") as never,
      );
      const linked = ["linked", "loss", "missing link"].includes(route);
      const quest = trackerQuest(
        "guards",
        [
          {
            id: "fight",
            task: "defeat_opponents",
            description: "Win the fight.",
            completionOutcome: route === "any" ? "Any" : "Win",
            successDescription: route === "linked" ? "" : "The guard bows.",
            ...(linked && { nextObjectiveId: "win", failObjectiveId: "loss" }),
          },
          ...(linked
            ? [
                { id: "win", task: "win_quest" },
                { id: "loss", task: "fail_quest" },
              ]
            : []),
        ],
        "event",
        { consecutiveObjectives: true },
      );
      const selectedNextObjectiveId =
        route === "linked" ? "win" : route === "loss" ? "loss" : undefined;
      const user = trackerUser(
        [quest],
        [
          {
            id: quest.id,
            goals: [
              { id: "fight", done: route !== "active", selectedNextObjectiveId },
              ...(selectedNextObjectiveId
                ? [{ id: selectedNextObjectiveId, done: true }]
                : []),
            ],
          },
        ],
        { status: "AWAKE", tutorialOn: false },
      );
      mockUserContextValue({ data: user });
      render(
        <logbook.LogbookEntry
          userQuest={user.userQuests[0]!}
          tracker={user.questData![0]!}
        />,
      );
      expect(!!screen.queryByText("The guard bows.")).toBe(route === "direct");
      if (route === "linked" || route === "direct") {
        expect(screen.queryByText("Win the fight.")).toBeNull();
        fireEvent.click(screen.getByText("Show dialogue (1)"));
      }
      expect(screen.getByText("Win the fight.")).toBeTruthy();
    },
  );

  it("keeps the illustration at claim with the earned final victory in its caption", () => {
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
      testRouter("patrol") as never,
    );
    const quest = trackerQuest(
      "patrol",
      [
        {
          id: "last",
          task: "defeat_opponents",
          completionOutcome: "Win",
          sectorType: "specific",
          locationType: "specific",
          description: "Win the fight.",
          successDescription: "She drops the rope.",
        },
      ],
      "event",
      {
        description: "Find the missing crew.",
        consecutiveObjectives: true,
        content: {
          sceneBackground: "forest",
          postDialogue: {
            briefing: { anchor: "hall", line: "A report.", questions: [] },
            topics: [
              { objectiveId: "last", label: "Ask", line: "A name.", questions: [] },
            ],
            ending: { label: "Visit", line: "Thanks.", questions: [] },
          },
        },
      },
    );
    const user = trackerUser(
      [quest],
      [{ id: quest.id, goals: [{ id: "last", done: true }] }],
      {
        status: "AWAKE",
        tutorialOn: false,
        sector: 2,
        village: { id: "v1", name: "Home", type: "VILLAGE", sector: 1 },
      },
    );
    mockUserContextValue({ data: user });
    render(
      <logbook.LogbookEntry
        userQuest={user.userQuests[0]!}
        tracker={user.questData![0]!}
        hideTitle
        showScene
      />,
    );
    expect(screen.getByAltText("SceneBackground")).toBeTruthy();
    expect(screen.getByText("She drops the rope.")).toBeTruthy();
    expect(screen.queryByText("Win the fight.")).toBeNull();
    expect(screen.queryByText("Find the missing crew.")).toBeNull();
    expect(screen.getByText("Return to Home · Visit")).toBeTruthy();
  });

  it.each(["notes", "quest", "stop"])(
    "uses a field briefing or its authored %s scene",
    (art) => {
      vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
        testRouter("tally") as never,
      );
      const quest = trackerQuest(
        "tally",
        [
          {
            id: "mark",
            task: "move_to_location",
            description: "A slate in the sand.",
            sector: 2,
            longitude: 5,
            latitude: 5,
            sceneCharacters: art === "stop" ? ["spirit"] : [],
          },
        ],
        "starter",
        {
          consecutiveObjectives: true,
          content: {
            sceneBackground: art === "quest" ? "office" : "",
            postDialogue: {
              briefing: { anchor: "hall", line: "A report.", questions: [] },
              topics: [
                { objectiveId: "mark", label: "Ask", line: "A name.", questions: [] },
              ],
            },
          },
        },
      );
      const user = trackerUser([quest], [{ id: quest.id, goals: [{ id: "mark" }] }], {
        status: "AWAKE",
        tutorialOn: false,
        sector: 2,
        village: { id: "v1", type: "VILLAGE", sector: 1 },
      });
      mockUserContextValue({ data: user });
      render(
        <LayoutContextProvider value="sector" isPixelLanding={false}>
          <logbook.LogbookEntry
            userQuest={user.userQuests[0]!}
            tracker={user.questData![0]!}
            showScene
          />
        </LayoutContextProvider>,
      );
      expect(!!screen.queryByAltText("SceneBackground")).toBe(art !== "notes");
      expect(!!screen.queryByRole("region", { name: "Field notes" })).toBe(
        art === "notes",
      );
      expect(screen.getByText("A slate in the sand.")).toBeTruthy();
    },
  );

  it("keeps a timed pickup visible without suggesting a trip home until it ends", () => {
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
      testRouter("pickup") as never,
    );
    const quest = trackerQuest(
      "chapter",
      [{ id: "pick", task: "collect_item", sector: 2, collect_time_minutes: 1 }],
      "starter",
      {
        consecutiveObjectives: true,
        content: {
          postDialogue: {
            briefing: { anchor: "hall", line: "A letter.", questions: [] },
            topics: [
              { objectiveId: "pick", label: "Ask", line: "Look.", questions: [] },
            ],
            ending: { label: "Report", line: "Signed.", questions: [] },
          },
        },
      },
    );
    const start = new Date().toISOString();
    const entry = (timestamp?: string, done = false, gathering = false) => {
      const user = trackerUser(
        [quest],
        [
          { id: quest.id, goals: [{ id: "pick", timestamp, done }] },
          {
            id: "mine",
            goals: [{ id: "copper", done: false }],
            fieldWork: {
              historyId: "attempt",
              mapId: "home",
              revision: 1,
              startedAt: 0,
              timer: gathering
                ? {
                    id: "swing",
                    start: Date.now(),
                    deadline: Date.now() + 60000,
                    bonus: 0,
                  }
                : undefined,
            },
          },
        ],
        {
          status: "AWAKE",
          tutorialOn: false,
          sector: 2,
          village: { id: "v1", name: "Home", type: "VILLAGE", sector: 1 },
        },
      );
      mockUserContextValue({ data: user, timeDiff: 0 });
      return (
        <logbook.LogbookEntry
          userQuest={user.userQuests[0]!}
          tracker={user.questData![0]!}
          hideTitle
        />
      );
    };
    const travel = () => screen.queryByRole("link", { name: /Return to Home/ });
    const view = render(entry(start));
    expect(screen.getByText("Time left:")).toBeTruthy();
    expect(travel()).toBeNull();
    view.rerender(entry(undefined, false, true));
    expect(travel()).toBeNull();
    view.rerender(entry());
    expect(travel()?.textContent).toContain("Ask");
    view.rerender(entry(start, true));
    expect(travel()?.textContent).toContain("Report");
  });

  it("closes the dialog when the player follows an objective to the map", () => {
    const quest = {
      id: "errand",
      name: "Lost cat",
      questType: "event",
      description: "",
      consecutiveObjectives: true,
      content: {
        objectives: [
          {
            id: "find",
            task: "move_to_location",
            description: "Find the cat.",
            sector: 177,
            longitude: 7,
            latitude: 9,
          },
        ],
        reward: {},
      },
    };
    mockUserContextValue({
      data: {
        userId: "viewer",
        role: "USER",
        status: "AWAKE",
        dailyMissions: 0,
        tutorialOn: false,
        userQuests: [{ id: "errand", questId: "errand", quest, completed: 0 }],
        questData: [{ id: "errand", goals: [{ id: "find", done: false, value: 0 }] }],
      },
    } as never);
    const onClose = vi.fn();
    const router = testRouter("quest-update-travel");
    render(
      <RouterContext.Provider value={router as never}>
        <logbook.QuestUpdateModal questId="errand" onClose={onClose} />
      </RouterContext.Provider>,
    );
    const travel = screen.getByRole("link", { name: "Take me there" });
    expect(travel.getAttribute("href")).toBe(
      "/travel?sector=177&longitude=7&latitude=9",
    );
    getDefaultStore().set(confirmedTravelHrefAtom, null);
    fireEvent.click(travel, { metaKey: true });
    expect(onClose).not.toHaveBeenCalled();
    expect(getDefaultStore().get(confirmedTravelHrefAtom)).toBeNull();
    fireEvent.click(travel);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(getDefaultStore().get(confirmedTravelHrefAtom)).toBe(
      "/travel?sector=177&longitude=7&latitude=9",
    );
  });
});

it("shows the speaker, scene and dialogue together in World Centric", () => {
  const view = render(
    <LayoutContextProvider value="sector" isPixelLanding={false}>
      <logbook.QuestDialogScene
        background="/scene.png"
        characters={["/scout.png"]}
        description="Meet the <b>scout</b>."
      />
    </LayoutContextProvider>,
  );
  expect(view.container.textContent).toContain("Meet the scout.");
  expect(view.getByAltText("SceneBackground")).toBeTruthy();
  expect(view.getByAltText("Character")).toBeTruthy();
});

it.each([true, false])(
  "keeps a roaming journal illustrated between replies without a flash of the default room (compact %s)",
  async (compact) => {
    const quest = trackerQuest(
      "journal",
      [
        {
          id: "opening",
          task: "dialog",
          liveSpeaker: true,
          description: "On the road",
          sceneBackground: "forest",
          nextObjectiveId: [{ text: "Open the book", nextObjectiveId: "page" }],
        },
        {
          id: "page",
          task: "dialog",
          description: "A boat",
          sceneBackground: "harbour",
          nextObjectiveId: [{ text: "Read on", nextObjectiveId: "end" }],
        },
        { id: "end", task: "win_quest" },
      ],
      "overworld",
      { consecutiveObjectives: true },
    );
    const user = trackerUser([quest], [], { status: "AWAKE", tutorialOn: false });
    mockUserContextValue({ data: user });
    let loading = true;
    (client.api as unknown as { gameAsset: unknown }).gameAsset = {
      getSceneAssets: {
        useQuery: ({ assetIds }: { assetIds: string[] }) => ({
          isLoading: loading,
          data: loading
            ? undefined
            : [
                {
                  id: assetIds[0],
                  type: "SCENE_BACKGROUND",
                  image: `https://example.test/${assetIds[0]}.webp`,
                },
              ],
        }),
      },
    };
    const entry = (goals: object[]) => (
      <logbook.LogbookEntry
        userQuest={user.userQuests[0]!}
        tracker={{ id: quest.id, goals } as never}
        compact={compact}
        hideTitle
      />
    );
    const view = render(entry([]));
    const journals = () => getDefaultStore().get(openActivityJournalsAtom);
    expect(journals()).toBe(0);
    expect(screen.queryByAltText("SceneBackground")).toBeNull();
    fireEvent.click(screen.getByText("View illustrations"));
    expect(await screen.findByLabelText("Loading illustration")).toBeTruthy();
    expect(screen.queryByAltText("SceneBackground")).toBeNull();
    expect(screen.getByText("Open the book")).toBeTruthy();
    loading = false;
    view.rerender(
      entry([{ id: "opening", done: true, selectedNextObjectiveId: "page" }]),
    );
    expect(screen.getByAltText("SceneBackground").getAttribute("src")).toContain(
      "harbour",
    );
    expect(screen.getByText("Read on").closest("details")).toBeNull();
    expect(journals()).toBe(compact ? 1 : 0);
    if (compact) {
      fireEvent.click(screen.getByText("View illustrations"));
      await waitFor(() => expect(journals()).toBe(0));
      fireEvent.click(screen.getByText("View illustrations"));
      await waitFor(() => expect(journals()).toBe(1));
    }
    view.unmount();
    expect(journals()).toBe(0);
  },
);
