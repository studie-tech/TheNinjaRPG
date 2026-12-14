import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as navigation from "@/hooks/navigation";
import { CombatResultScreen } from "@/layout/CombatResultScreen";
import { getSpotlightPanel } from "@/layout/tutorial/Spotlight";
import type { CombatResult, ReturnedBattle } from "@/libs/combat/types";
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
});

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
