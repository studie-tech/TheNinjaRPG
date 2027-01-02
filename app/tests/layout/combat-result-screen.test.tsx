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
import type * as TutorialSteps from "@/libs/tutorialSteps";
import {
  ScreenDismissContext,
  type ScreenDismissGuard,
} from "@/screens/ScreenNavigationContext";
import * as LayoutContext from "@/utils/LayoutContext";
import { mockUserContextValue } from "../setup/userContext";

// Assistant suites install a synthetic lesson; this screen needs the authored reward step.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const { TUTORIAL_STEPS } = (await import(realStepsPath)) as typeof TutorialSteps;

const originalInnerHeight = window.innerHeight;
const originalInnerWidth = window.innerWidth;

let push: ReturnType<typeof vi.fn>;
let fetchUser: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
  push = vi.fn();
  fetchUser = vi.fn();
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({ profile: { getUser: { fetch: fetchUser } } }),
  });
  mockTutorialUser();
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
    const view = renderResultScreen();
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
    mockTutorialUser({}, { claim: "ready" });
    const view = renderResultScreen();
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
    fetchUser.mockResolvedValue({
      userData: { tutorialOn: true, tutorialStep: assignStepIndex, status: "AWAKE" },
    });
    mockTutorialUser({}, { claim: "ready" });
    // Simulate useCheckRewards updating the profile cache before any per-call callback runs,
    // which unmounts TutorialFightClaim and advances the tutorial to combat-assign-notice.
    let rerenderToAssign = () => {};
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(() => {
        mockTutorialUser({}, { claim: "collected" });
        rerenderToAssign();
      }),
      isCheckingRewards: false,
    } as never);
    const view = renderResultScreen();
    rerenderToAssign = () => view.rerenderScreen({ currentStep: assignStep });

    fireEvent.click(view.getByRole("button", { name: "Claim 100 XP" }));
    expect(view.container.querySelector(`#${TUTORIAL_FIGHT_CLAIM_ID}`)).toBeNull();
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("still routes to the hospital when the confirmed profile is hospitalized after a claim", async () => {
    fetchUser.mockResolvedValue({
      userData: {
        tutorialOn: true,
        tutorialStep: assignStepIndex,
        status: "HOSPITALIZED",
      },
    });
    mockTutorialUser({}, { claim: "ready" });
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(),
      isCheckingRewards: false,
    } as never);
    const view = renderResultScreen();
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/hospital"));
  });

  it("disables Continue while Claim is pending and re-enables it when Claim unmounts", async () => {
    fetchUser.mockResolvedValue({
      userData: { tutorialOn: true, tutorialStep: assignStepIndex, status: "AWAKE" },
    });
    mockTutorialUser({}, { claim: "ready" });
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(),
      isCheckingRewards: true,
    } as never);
    const view = renderResultScreen();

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
    mockTutorialUser({}, { claim: "collected" });
    view.rerenderScreen({ currentStep: assignStep });
    await waitFor(() =>
      expect(
        view.getByRole("link", { name: "Continue" }).getAttribute("aria-disabled"),
      ).toBeNull(),
    );
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it.each([
    ["AWAKE", "/travel"],
    ["HOSPITALIZED", "/hospital"],
  ])("closes a world result after settling a %s character", async (status, href) => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    const replace = vi.fn();
    vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
      push,
      replace,
    } as never);
    mockTutorialUser({ status: "BATTLE", battleId: "intercept" });
    fetchUser.mockResolvedValue({ userData: { status } });
    const view = renderResultScreen();
    const close = view.getByRole("link", { name: "Close" });
    expect(close.getAttribute("href")).toBe("/travel");
    fireEvent.click(close);
    await waitFor(() => expect(replace).toHaveBeenCalledWith(href, { scroll: false }));
    expect(push).not.toHaveBeenCalled();
  });

  it("holds the window open during a claim and collapses the extra quest notes", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    mockTutorialUser({}, { claim: "ready" });
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(),
      isCheckingRewards: true,
    } as never);
    const guard = { current: null as ScreenDismissGuard | null };
    const view = render(
      <ScreenDismissContext value={guard}>
        <CombatResultScreen
          result={{ ...wonResult, notifications: ["The smoke clears."] }}
          battleRef={{ current: guidedBattle }}
          currentStep={claimStep}
          userId="u1"
          setBattleState={vi.fn()}
        />
      </ScreenDismissContext>,
    );
    expect(view.getByText("The smoke clears.").closest("details")?.open).toBe(false);
    expect(guard.current).toBeFunction();
    guard.current?.(vi.fn());
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    view.unmount();
    expect(guard.current).toBeNull();
  });

  it("offers a single way back to the world after an ordinary quest fight", () => {
    vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    const view = renderResultScreen({
      battle: {
        ...guidedBattle,
        extraState: { ...guidedBattle.extraState, tutorialGuided: false },
      },
      currentStep: undefined,
    });
    expect(view.getByRole("link", { name: "Close" }).getAttribute("href")).toBe(
      "/travel",
    );
    expect(view.queryByRole("link", { name: "To Map" })).toBeNull();
  });

  it("settles a quest battle before returning to the map", async () => {
    mockTutorialUser({ tutorialOn: false, status: "BATTLE", battleId: "intercept" });
    fetchUser.mockResolvedValue({ userData: { status: "AWAKE" } });
    const view = renderResultScreen({
      battle: {
        ...guidedBattle,
        extraState: { ...guidedBattle.extraState, tutorialGuided: false },
      },
      currentStep: undefined,
    });
    const map = view.getByRole("link", { name: "To Map" });
    fireEvent.click(map);
    expect(map.getAttribute("aria-busy")).toBe("true");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/travel"));
    expect(fetchUser).toHaveBeenCalledTimes(1);
  });

  it("disables the ordinary quest map link while returning to the profile", async () => {
    fetchUser.mockResolvedValue({ userData: { status: "AWAKE" } });
    const view = renderResultScreen({
      battle: {
        ...guidedBattle,
        extraState: { ...guidedBattle.extraState, tutorialGuided: false },
      },
    });
    const map = view.getByRole("link", { name: "To Map" });
    fireEvent.click(view.getByRole("link", { name: "Return to Profile" }));
    expect(map.getAttribute("aria-disabled")).toBe("true");
    expect(fireEvent.click(map)).toBe(false);
    expect(map.getAttribute("tabindex")).toBe("-1");
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
    expect(map.hasAttribute("tabindex")).toBe(false);
  });

  it("disables Claim while Continue is refreshing the tutorial profile", async () => {
    let resolveFetch!: (value: unknown) => void;
    fetchUser.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const checkRewards = vi.fn();
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards,
      isCheckingRewards: false,
    } as never);
    mockTutorialUser({}, { claim: "ready" });
    const view = renderResultScreen();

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
      userData: { tutorialOn: true, tutorialStep: claimStepIndex, status: "AWAKE" },
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("leaves Continue as the only way on once the reward is claimed", () => {
    const view = renderResultScreen();
    expect(view.container.querySelector(`#${TUTORIAL_FIGHT_CLAIM_ID}`)).toBeNull();
    expect(view.getByRole("link", { name: "Continue" })).toBeTruthy();
  });

  it("reuses a settled non-BATTLE profile on Continue after claiming without refetching", () => {
    mockTutorialUser(
      { status: "AWAKE", battleId: null, tutorialStep: claimStepIndex },
      { claim: "ready", prepareUserUpdate: () => 1 },
    );
    let rerenderToAssign = () => {};
    vi.spyOn(logbook, "useCheckRewards").mockReturnValue({
      checkRewards: vi.fn(() => {
        mockTutorialUser(
          { status: "AWAKE", battleId: null, tutorialStep: assignStepIndex },
          { claim: "collected", prepareUserUpdate: () => 2 },
        );
        rerenderToAssign();
      }),
      isCheckingRewards: false,
    } as never);
    const view = renderResultScreen();
    rerenderToAssign = () => view.rerenderScreen({ currentStep: assignStep });

    fireEvent.click(view.getByRole("button", { name: "Claim 100 XP" }));
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/profile");
  });

  it("reuses a settled non-BATTLE profile on non-claim tutorial fights without refetching", () => {
    mockTutorialUser(
      { status: "AWAKE", battleId: null, tutorialStep: arenaStepIndex },
      { prepareUserUpdate: () => 3 },
    );
    const arenaBattle = {
      battleType: "ARENA",
      extraState: { tutorialGuided: true },
    } as unknown as ReturnedBattle;
    const view = renderResultScreen({
      battle: arenaBattle,
      currentStep: TUTORIAL_STEPS[arenaStepIndex],
    });

    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/battlearena");
  });

  it("still refetches when a settled cache still reports BATTLE or a lingering battleId", async () => {
    fetchUser.mockResolvedValue({
      userData: { tutorialOn: true, tutorialStep: claimStepIndex, status: "AWAKE" },
    });
    mockTutorialUser(
      { status: "BATTLE", battleId: "b1", tutorialStep: claimStepIndex },
      { prepareUserUpdate: () => 4 },
    );
    const view = renderResultScreen();

    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(fetchUser).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/profile"));
  });

  it("refetches when a hospitalizing loss still shows AWAKE, and reuses settled HOSPITALIZED", async () => {
    fetchUser.mockResolvedValue({
      userData: {
        tutorialOn: true,
        tutorialStep: rematchStepIndex,
        status: "HOSPITALIZED",
      },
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

    mockTutorialUser(
      { status: "AWAKE", battleId: null, tutorialStep: rematchStepIndex },
      { prepareUserUpdate: () => 5 },
    );
    const view = renderResultScreen({
      result: lostResult,
      battle: hospitalBattle,
      currentStep: TUTORIAL_STEPS[rematchStepIndex],
    });
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    await waitFor(() => expect(fetchUser).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/hospital"));

    fetchUser.mockClear();
    push.mockClear();
    mockTutorialUser(
      { status: "HOSPITALIZED", battleId: null, tutorialStep: rematchStepIndex },
      { prepareUserUpdate: () => 6 },
    );
    view.rerenderScreen();
    fireEvent.click(view.getByRole("link", { name: "Continue" }));
    expect(fetchUser).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/hospital");
  });
});

describe("the quick heal hint after an open-world PvP win", () => {
  const pvpBattle = {
    id: "pvp",
    battleType: "COMBAT",
    forceKeepPools: false,
    extraState: { items: {} },
    usersState: [
      { userId: "u1", controllerId: "u1", isAi: false, isSummon: false, items: [] },
      { userId: "u2", controllerId: "u2", isAi: false, isSummon: false, items: [] },
    ],
  } as unknown as ReturnedBattle;
  const hint = /equip a healing potion/;

  it("explains how to prepare a heal when no healing item was equipped", () => {
    mockTutorialUser({ tutorialOn: false });
    const view = renderResultScreen({
      result: { ...wonResult, preparedHealingSettlement: new Date() },
      battle: pvpBattle,
      currentStep: undefined,
    });
    expect(view.getByText(hint)).toBeTruthy();
    const slot = view.getByRole("link", { name: "battle pouch" });
    expect(slot.getAttribute("href")).toBe("/items");
  });

  it("stays hidden when the fight did not settle a quick heal", () => {
    mockTutorialUser({ tutorialOn: false });
    const view = renderResultScreen({
      battle: pvpBattle,
      currentStep: undefined,
    });
    expect(view.queryByText(hint)).toBeNull();
  });
});

const doubleObjectiveId = STARTER_QUEST_OBJECTIVES.double;

const starterQuest = {
  questId: TUTORIAL_STARTER_QUEST_ID,
  endAt: null,
  quest: {
    content: {
      objectives: [
        { id: doubleObjectiveId, task: "defeat_opponents", reward_exp: 100 },
      ],
      reward: {},
    },
    consecutiveObjectives: true,
  },
};

const stepIndex = (id: string) => TUTORIAL_STEPS.findIndex((step) => step.id === id);
const claimStepIndex = stepIndex("combat-claim-reward");
const assignStepIndex = stepIndex("combat-assign-notice");
const arenaStepIndex = stepIndex("arena-fight");
const rematchStepIndex = stepIndex("combat-rematch");
const claimStep = TUTORIAL_STEPS[claimStepIndex];
const assignStep = TUTORIAL_STEPS[assignStepIndex];

const guidedBattle = {
  battleType: "QUEST",
  extraState: { tutorialGuided: true },
} as unknown as ReturnedBattle;

const mockTutorialUser = (
  data: Record<string, unknown> = {},
  options: { claim?: "ready" | "collected"; prepareUserUpdate?: () => number } = {},
) => {
  const claimData = options.claim
    ? {
        userQuests: [starterQuest],
        questData: [
          {
            id: TUTORIAL_STARTER_QUEST_ID,
            goals: [
              {
                id: doubleObjectiveId,
                done: true,
                ...(options.claim === "collected" ? { collected: true } : {}),
              },
            ],
          },
        ],
      }
    : { userQuests: [] };
  mockUserContextValue({
    ...(options.prepareUserUpdate
      ? { prepareUserUpdate: options.prepareUserUpdate }
      : {}),
    data: {
      isOutlaw: false,
      tutorialOn: true,
      ...claimData,
      ...data,
    },
  });
};

type ResultScreenOptions = {
  result?: CombatResult;
  battle?: ReturnedBattle;
  currentStep?: (typeof TUTORIAL_STEPS)[number];
};

const renderResultScreen = (initial: ResultScreenOptions = {}) => {
  const build = (overrides: ResultScreenOptions = {}) => {
    const merged = {
      result: wonResult,
      battle: guidedBattle,
      currentStep: claimStep,
      ...initial,
      ...overrides,
    };
    return (
      <CombatResultScreen
        result={merged.result}
        battleRef={{ current: merged.battle }}
        userId="u1"
        currentStep={merged.currentStep}
        setBattleState={vi.fn()}
      />
    );
  };
  const view = render(build());
  return {
    ...view,
    rerenderScreen: (overrides: ResultScreenOptions = {}) =>
      view.rerender(build(overrides)),
  };
};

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
