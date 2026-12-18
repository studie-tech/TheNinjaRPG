import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { TUTORIAL_STARTER_QUEST_ID } from "@/drizzle/constants";
import * as navigation from "@/hooks/navigation";
import { CombatResultScreen } from "@/layout/CombatResultScreen";
import * as logbook from "@/layout/Logbook";
import { getSpotlightPanel } from "@/layout/tutorial/Spotlight";
import type { CombatResult, ReturnedBattle } from "@/libs/combat/types";
import { STARTER_QUEST_OBJECTIVES, TUTORIAL_FIGHT_CLAIM_ID } from "@/libs/tutorial";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { mockUserContextValue } from "../setup/userContext";

const originalInnerHeight = window.innerHeight;
const originalInnerWidth = window.innerWidth;

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ profile: { getUser: { fetch: vi.fn() } } }),
  });
  mockUserContextValue({
    data: { isOutlaw: false, tutorialOn: true, userQuests: [] },
  });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    value: originalInnerWidth,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    value: originalInnerHeight,
  });
  vi.restoreAllMocks();
});

describe("the result screen of a tutorial fight", () => {
  it("stays lit around its Continue while a lesson points at it", () => {
    const battle = {
      battleType: "QUEST",
      extraState: { tutorialGuided: true },
    } as unknown as ReturnedBattle;
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: battle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward")}
        setBattleState={vi.fn()}
      />,
    );
    const resultBox = { top: 100, left: 10, width: 370, height: 340 };
    const screen = view.container.firstElementChild!;
    screen.getBoundingClientRect = () => rectOf(resultBox);
    const proceed = view.getByRole("link", { name: "Continue" });
    expect(proceed.id).toBe("return");
    // The win and its rewards around Continue are the lit panel, padded by the spotlight.
    expect(getSpotlightPanel(proceed)).toEqual({
      top: resultBox.top - 6,
      left: resultBox.left - 6,
      width: resultBox.width + 12,
      height: resultBox.height + 12,
    });
  });

  it("hands out the first win's reward on the spot, through the logbook's claim", () => {
    const checkRewards = vi.fn();
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards,
      isCheckingRewards: false,
    } as never);
    const double = STARTER_QUEST_OBJECTIVES.double;
    mockUserContextValue({
      data: {
        isOutlaw: false,
        tutorialOn: true,
        userQuests: [
          {
            questId: TUTORIAL_STARTER_QUEST_ID,
            endAt: null,
            quest: {
              content: {
                objectives: [{ id: double, task: "defeat_opponents", reward_exp: 100 }],
                reward: {},
              },
              consecutiveObjectives: true,
            },
          },
        ],
        questData: [
          { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: double, done: true }] },
        ],
      },
    });
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward")}
        setBattleState={vi.fn()}
      />,
    );
    const claim = view.getByRole("button", { name: "Claim 100 XP" });
    expect(claim.id).toBe(TUTORIAL_FIGHT_CLAIM_ID);
    expect(claim.getAttribute("type")).toBe("button");
    expect(claim.getAttribute("aria-busy")).toBeNull();
    // The claim is the gold call to action; Continue stays beside it and stretches to match.
    const proceed = view.getByRole("link", { name: "Continue" });
    expect(isGold(claim)).toBe(true);
    expect(isGold(proceed)).toBe(false);
    expect(proceed.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-14"]),
    );
    expect(proceed.className.split(/\s+/)).not.toContain("h-14");
    fireEvent.click(claim);
    expect(checkRewards).toHaveBeenCalledWith({ questId: TUTORIAL_STARTER_QUEST_ID });
  });

  it("returns to the profile after claiming on the result screen unmounts the claim button", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const assignStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-assign-notice",
    );
    const fetchUser = vi.fn(async () => ({
      userData: {
        tutorialOn: true,
        tutorialStep: assignStepIndex,
        status: "AWAKE",
      },
    }));
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const double = STARTER_QUEST_OBJECTIVES.double;
    const starterQuest = {
      questId: TUTORIAL_STARTER_QUEST_ID,
      endAt: null,
      quest: {
        content: {
          objectives: [{ id: double, task: "defeat_opponents", reward_exp: 100 }],
          reward: {},
        },
        consecutiveObjectives: true,
      },
    };
    const claimStep = TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward");
    const assignStep = TUTORIAL_STEPS[assignStepIndex];
    mockUserContextValue({
      data: {
        isOutlaw: false,
        tutorialOn: true,
        userQuests: [starterQuest],
        questData: [
          { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: double, done: true }] },
        ],
      },
    });
    // Simulate useCheckRewards updating the profile cache before any per-call callback runs,
    // which unmounts TutorialFightClaim and advances the tutorial to combat-assign-notice.
    let rerenderScreen: (step: typeof claimStep) => void = () => {};
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(() => {
        mockUserContextValue({
          data: {
            isOutlaw: false,
            tutorialOn: true,
            userQuests: [starterQuest],
            questData: [
              {
                id: TUTORIAL_STARTER_QUEST_ID,
                goals: [{ id: double, done: true, collected: true }],
              },
            ],
          },
        });
        rerenderScreen(assignStep);
      }),
      isCheckingRewards: false,
    } as never);
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={claimStep}
        setBattleState={vi.fn()}
      />,
    );
    rerenderScreen = (step) =>
      view.rerender(
        <CombatResultScreen
          result={wonResult}
          battleRef={{ current: guidedBattle }}
          userId="u1"
          currentStep={step}
          setBattleState={vi.fn()}
        />,
      );

    fireEvent.click(view.getByRole("button", { name: "Claim 100 XP" }));
    expect(view.container.querySelector(`#${TUTORIAL_FIGHT_CLAIM_ID}`)).toBeNull();
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("still routes to the hospital when the confirmed profile is hospitalized after a claim", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const assignStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-assign-notice",
    );
    const fetchUser = vi.fn(async () => ({
      userData: {
        tutorialOn: true,
        tutorialStep: assignStepIndex,
        status: "HOSPITALIZED",
      },
    }));
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const double = STARTER_QUEST_OBJECTIVES.double;
    mockUserContextValue({
      data: {
        isOutlaw: false,
        tutorialOn: true,
        userQuests: [
          {
            questId: TUTORIAL_STARTER_QUEST_ID,
            endAt: null,
            quest: {
              content: {
                objectives: [{ id: double, task: "defeat_opponents", reward_exp: 100 }],
                reward: {},
              },
              consecutiveObjectives: true,
            },
          },
        ],
        questData: [
          { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: double, done: true }] },
        ],
      },
    });
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(),
      isCheckingRewards: false,
    } as never);
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward")}
        setBattleState={vi.fn()}
      />,
    );
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/hospital"));
  });

  it("disables Continue while Claim is pending and re-enables it when Claim unmounts", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const assignStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-assign-notice",
    );
    const fetchUser = vi.fn(async () => ({
      userData: {
        tutorialOn: true,
        tutorialStep: assignStepIndex,
        status: "AWAKE",
      },
    }));
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const double = STARTER_QUEST_OBJECTIVES.double;
    const starterQuest = {
      questId: TUTORIAL_STARTER_QUEST_ID,
      endAt: null,
      quest: {
        content: {
          objectives: [{ id: double, task: "defeat_opponents", reward_exp: 100 }],
          reward: {},
        },
        consecutiveObjectives: true,
      },
    };
    mockUserContextValue({
      data: {
        isOutlaw: false,
        tutorialOn: true,
        userQuests: [starterQuest],
        questData: [
          { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: double, done: true }] },
        ],
      },
    });
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(),
      isCheckingRewards: true,
    } as never);
    const claimStep = TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward");
    const assignStep = TUTORIAL_STEPS[assignStepIndex];
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={claimStep}
        setBattleState={vi.fn()}
      />,
    );

    const claim = view.getByRole("button", { name: "Claiming" });
    expect((claim as HTMLButtonElement).disabled).toBe(true);
    expect(claim.getAttribute("aria-busy")).toBe("true");
    const proceed = view.getByRole("link", { name: "Continue" });
    await waitFor(() => expect(proceed.getAttribute("aria-disabled")).toBe("true"));
    expect(proceed.getAttribute("aria-busy")).toBeNull();
    expect(proceed.getAttribute("tabindex")).toBe("-1");
    fireEvent.click(proceed);
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    // Unmounting TutorialFightClaim while still marked pending must clear Continue's lock.
    mockUserContextValue({
      data: {
        isOutlaw: false,
        tutorialOn: true,
        userQuests: [starterQuest],
        questData: [
          {
            id: TUTORIAL_STARTER_QUEST_ID,
            goals: [{ id: double, done: true, collected: true }],
          },
        ],
      },
    });
    view.rerender(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={assignStep}
        setBattleState={vi.fn()}
      />,
    );
    await waitFor(() =>
      expect(
        view.getByRole("link", { name: "Continue" }).getAttribute("aria-disabled"),
      ).toBeNull(),
    );
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("disables Claim while Continue is refreshing the tutorial profile", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    let resolveFetch!: (value: unknown) => void;
    const fetchUser = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const checkRewards = vi.fn();
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards,
      isCheckingRewards: false,
    } as never);
    const double = STARTER_QUEST_OBJECTIVES.double;
    mockUserContextValue({
      data: {
        isOutlaw: false,
        tutorialOn: true,
        userQuests: [
          {
            questId: TUTORIAL_STARTER_QUEST_ID,
            endAt: null,
            quest: {
              content: {
                objectives: [{ id: double, task: "defeat_opponents", reward_exp: 100 }],
                reward: {},
              },
              consecutiveObjectives: true,
            },
          },
        ],
        questData: [
          { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: double, done: true }] },
        ],
      },
    });
    const claimStep = TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward");
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={claimStep}
        setBattleState={vi.fn()}
      />,
    );

    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    const returning = await view.findByRole("link", { name: "Returning..." });
    expect(returning.getAttribute("aria-disabled")).toBe("true");
    expect(returning.getAttribute("aria-busy")).toBe("true");
    const claim = view.getByRole("button", { name: "Claim 100 XP" });
    expect((claim as HTMLButtonElement).disabled).toBe(true);
    expect(claim.getAttribute("aria-busy")).toBeNull();
    fireEvent.click(claim);
    expect(checkRewards).not.toHaveBeenCalled();

    resolveFetch({
      userData: {
        tutorialOn: true,
        tutorialStep: TUTORIAL_STEPS.findIndex(
          (step) => step.id === "combat-claim-reward",
        ),
        status: "AWAKE",
      },
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("leaves Continue as the only way on once the reward is claimed", () => {
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward")}
        setBattleState={vi.fn()}
      />,
    );
    expect(view.container.querySelector(`#${TUTORIAL_FIGHT_CLAIM_ID}`)).toBeNull();
    expect(view.getByRole("link", { name: "Continue" })).toBeTruthy();
  });

  it("reuses a settled non-BATTLE profile on Continue after claiming without refetching", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const fetchUser = vi.fn();
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const double = STARTER_QUEST_OBJECTIVES.double;
    const starterQuest = {
      questId: TUTORIAL_STARTER_QUEST_ID,
      endAt: null,
      quest: {
        content: {
          objectives: [{ id: double, task: "defeat_opponents", reward_exp: 100 }],
          reward: {},
        },
        consecutiveObjectives: true,
      },
    };
    const claimStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-claim-reward",
    );
    const assignStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-assign-notice",
    );
    mockUserContextValue({
      prepareUserUpdate: () => 1,
      data: {
        isOutlaw: false,
        status: "AWAKE",
        battleId: null,
        tutorialOn: true,
        tutorialStep: claimStepIndex,
        userQuests: [starterQuest],
        questData: [
          { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: double, done: true }] },
        ],
      },
    });
    let rerenderScreen: (step: (typeof TUTORIAL_STEPS)[number] | undefined) => void =
      () => {};
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(() => {
        mockUserContextValue({
          prepareUserUpdate: () => 2,
          data: {
            isOutlaw: false,
            status: "AWAKE",
            battleId: null,
            tutorialOn: true,
            tutorialStep: assignStepIndex,
            userQuests: [starterQuest],
            questData: [
              {
                id: TUTORIAL_STARTER_QUEST_ID,
                goals: [{ id: double, done: true, collected: true }],
              },
            ],
          },
        });
        rerenderScreen(TUTORIAL_STEPS[assignStepIndex]);
      }),
      isCheckingRewards: false,
    } as never);
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS[claimStepIndex]}
        setBattleState={vi.fn()}
      />,
    );
    rerenderScreen = (step) =>
      view.rerender(
        <CombatResultScreen
          result={wonResult}
          battleRef={{ current: guidedBattle }}
          userId="u1"
          currentStep={step}
          setBattleState={vi.fn()}
        />,
      );

    fireEvent.click(view.getByRole("button", { name: "Claim 100 XP" }));
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/profile");
  });

  it("reuses a settled non-BATTLE profile on non-claim tutorial fights without refetching", () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const fetchUser = vi.fn();
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const arenaStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "arena-fight",
    );
    mockUserContextValue({
      prepareUserUpdate: () => 3,
      data: {
        isOutlaw: false,
        status: "AWAKE",
        battleId: null,
        tutorialOn: true,
        tutorialStep: arenaStepIndex,
        userQuests: [],
      },
    });
    const arenaBattle = {
      battleType: "ARENA",
      extraState: { tutorialGuided: true },
    } as unknown as ReturnedBattle;
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: arenaBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS[arenaStepIndex]}
        setBattleState={vi.fn()}
      />,
    );

    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/battlearena");
  });

  it("still refetches when a settled cache still reports BATTLE or a lingering battleId", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const claimStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-claim-reward",
    );
    const fetchUser = vi.fn(async () => ({
      userData: {
        tutorialOn: true,
        tutorialStep: claimStepIndex,
        status: "AWAKE",
      },
    }));
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    mockUserContextValue({
      prepareUserUpdate: () => 4,
      data: {
        isOutlaw: false,
        status: "BATTLE",
        battleId: "b1",
        tutorialOn: true,
        tutorialStep: claimStepIndex,
        userQuests: [],
      },
    });
    const view = render(
      <CombatResultScreen
        result={wonResult}
        battleRef={{ current: guidedBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS[claimStepIndex]}
        setBattleState={vi.fn()}
      />,
    );

    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(fetchUser).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("refetches when a hospitalizing loss still shows AWAKE, and reuses settled HOSPITALIZED", async () => {
    const push = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
    const rematchStepIndex = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-rematch",
    );
    const fetchUser = vi.fn(async () => ({
      userData: {
        tutorialOn: true,
        tutorialStep: rematchStepIndex,
        status: "HOSPITALIZED",
      },
    }));
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
    });
    const lostResult: CombatResult = {
      ...wonResult,
      outcome: "Lost",
      didWin: 0,
      curHealth: 0,
    };
    const hospitalBattle = {
      battleType: "QUEST",
      forceKeepPools: false,
      extraState: { tutorialGuided: true },
    } as unknown as ReturnedBattle;

    mockUserContextValue({
      prepareUserUpdate: () => 5,
      data: {
        isOutlaw: false,
        status: "AWAKE",
        battleId: null,
        tutorialOn: true,
        tutorialStep: rematchStepIndex,
        userQuests: [],
      },
    });
    const view = render(
      <CombatResultScreen
        result={lostResult}
        battleRef={{ current: hospitalBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS[rematchStepIndex]}
        setBattleState={vi.fn()}
      />,
    );
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(fetchUser).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/hospital"));

    fetchUser.mockClear();
    push.mockClear();
    mockUserContextValue({
      prepareUserUpdate: () => 6,
      data: {
        isOutlaw: false,
        status: "HOSPITALIZED",
        battleId: null,
        tutorialOn: true,
        tutorialStep: rematchStepIndex,
        userQuests: [],
      },
    });
    view.rerender(
      <CombatResultScreen
        result={lostResult}
        battleRef={{ current: hospitalBattle }}
        userId="u1"
        currentStep={TUTORIAL_STEPS[rematchStepIndex]}
        setBattleState={vi.fn()}
      />,
    );
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/hospital");
  });
});

const guidedBattle = {
  battleType: "QUEST",
  extraState: { tutorialGuided: true },
} as unknown as ReturnedBattle;

/** Whether a button wears the gold decoration, which frames it with ornaments. */
const isGold = (element: HTMLElement) =>
  !!element.parentElement?.querySelector(':scope > img[alt="signup-decor-left"]');

/** The first fight's win, with nothing but its outcome to show. */
const wonResult: CombatResult = {
  outcome: "Won",
  didWin: 1,
  eloDiff: 0,
  lpDiff: 0,
  experience: 0,
  earnedExperience: 0,
  pvpStreak: 0,
  curHealth: 100,
  curStamina: 100,
  curChakra: 100,
  strength: 0,
  intelligence: 0,
  willpower: 0,
  speed: 0,
  money: 0,
  seichiSilver: 0,
  offence: 0,
  defence: 0,
  villagePrestige: 0,
  friendsLeft: 0,
  targetsLeft: 0,
  villageTokens: 0,
  anbuPoints: 0,
  warHealthChange: 0,
  shrineChangeHp: 0,
  warHealthInfo: {},
  shrineInfo: {},
  villageWarShrineInfo: {},
  villageWarShrineDisplay: {},
  clanPoints: 0,
  notifications: [],
  bountiesClaimed: [],
  droppedItems: [],
};

/** A DOMRect at this box. */
const rectOf = (box: { top: number; left: number; width: number; height: number }) =>
  ({
    ...box,
    x: box.left,
    y: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
    toJSON: () => box,
  }) as DOMRect;
