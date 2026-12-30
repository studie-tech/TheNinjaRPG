import { afterEach, beforeEach, describe, expect, it, mock, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as combatEntry from "@/hooks/combatEntry";
import * as countdown from "@/layout/Countdown";
import * as image from "@/layout/Image";
import * as link from "@/layout/Link";
import { Objective } from "@/layout/Objective";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import { AllObjectives, QuestTracker } from "@/validators/objectives";
import { mockUserContextValue } from "../setup/userContext";

// Assistant suites replace the steps module, and Bun keeps module mocks across files.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const steps = (await import(realStepsPath)) as typeof TutorialSteps;
mock.module("@/libs/tutorialSteps", () => steps);
const { TUTORIAL_LAST_TRAVEL_LESSON, TUTORIAL_STEPS } = steps;

describe("collection objective countdown", () => {
  let actor: Record<string, unknown>;
  beforeEach(() => {
    vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
      prepareCombatEntry: vi.fn(),
      loadBattle: vi.fn(),
    });
    Object.assign(vi.spyOn(client, "api" as never), {
      useUtils: () => ({}),
      quests: {
        retryBattle: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      },
    });
    actor = { userId: "collector", role: "USER", status: "AWAKE", autoWakeUp: true };
    mockUserContextValue({
      data: actor,
      timeDiff: 0,
    } as never);
    vi.spyOn(image, "default").mockImplementation(() => null);
    vi.spyOn(link, "default").mockImplementation(({ children }) => (
      <span>{children}</span>
    ));
    vi.spyOn(countdown, "default").mockImplementation(({ targetDate, onFinish }) => (
      <button type="button" onClick={onFinish}>
        {targetDate.toISOString()}
      </button>
    ));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it.each([true, false])(
    "uses the authoritative deadline with saved deadline=%s and requests server completion",
    (hasDeadline) => {
      const timestamp = "2026-10-01T00:00:00.000Z";
      const collectDeadline = "2026-10-01T00:00:50.000Z";
      const tracker = QuestTracker.parse({
        id: "quest",
        goals: [
          { id: "collect", timestamp, ...(hasDeadline ? { collectDeadline } : {}) },
        ],
      });
      const objective = AllObjectives.parse({
        id: "collect",
        task: "collect_item",
        sector: 1,
        longitude: 1,
        latitude: 1,
        collect_time_minutes: 1,
        collectItemIds: ["herb"],
        item_name: "Herb",
      });
      const checkRewards = vi.fn();
      const view = render(
        <Objective
          objective={objective}
          tracker={tracker}
          checkRewards={checkRewards}
        />,
      );
      fireEvent.click(
        view.getByRole("button", {
          name: hasDeadline ? collectDeadline : "2026-10-01T00:01:00.000Z",
        }),
      );
      expect(checkRewards).toHaveBeenCalledTimes(1);
      if (hasDeadline && objective.task === "collect_item") {
        view.rerender(
          <Objective
            objective={{ ...objective, collectProp: "blacksteelShard" }}
            tracker={tracker}
            checkRewards={checkRewards}
          />,
        );
        fireEvent.click(view.getByRole("button", { name: collectDeadline }));
        expect(checkRewards).toHaveBeenCalledTimes(1);
      }
      actor.tutorialOn = false;
      actor.userQuests = [{ questId: "quest", quest: { content: { encounter: {} } } }];
      view.rerender(
        <Objective
          objective={objective}
          tracker={tracker}
          checkRewards={checkRewards}
        />,
      );
      expect(view.queryByRole("button", { name: /2026-10-01/ })).toBeNull();
    },
  );
  it.each([
    ["AWAKE", null, "quest", true, 1],
    ["BATTLE", null, "quest", true, 1],
    ["BATTLE", null, "other", true, 0],
    ["BATTLE", "fight", "quest", true, 0],
    ["BATTLE", null, "quest", false, 0],
    ["ASLEEP", null, "quest", true, 0],
    ["HOSPITALIZED", null, "quest", true, 0],
    ["TRAVEL", null, "quest", true, 0],
  ] as const)(
    "automatically collects for %s battle=%s quest=%s isolated=%s only when already available",
    (status, battleId, questId, isolated, calls) => {
      Object.assign(actor, {
        status,
        battleId,
        userQuests: [{ questId, isolated, completed: false, endAt: null }],
      });
      const tracker = QuestTracker.parse({
        id: "quest",
        goals: [{ id: "collect", timestamp: "2026-10-01T00:00:00Z" }],
      });
      const objective = AllObjectives.parse({
        id: "collect",
        task: "collect_item",
        sector: 1,
        longitude: 1,
        latitude: 1,
        collect_time_minutes: 1,
        collectItemIds: ["herb"],
        item_name: "Herb",
      });
      const checkRewards = vi.fn();
      const view = render(
        <Objective
          objective={objective}
          tracker={tracker}
          checkRewards={checkRewards}
        />,
      );
      fireEvent.click(view.getByRole("button", { name: "2026-10-01T00:01:00.000Z" }));
      expect(checkRewards).toHaveBeenCalledTimes(calls);
    },
  );

  describe("claim control", () => {
    const objective = AllObjectives.parse({
      id: "train",
      task: "stats_trained",
      value: 1,
      reward_exp: 1000,
    });
    const done = QuestTracker.parse({
      id: "quest",
      goals: [{ id: "train", done: true, collected: false, value: 1 }],
    });

    it("keeps an earlier objective only while it has a reward to collect", () => {
      const row = (reward_exp: number) => (
        <Objective
          objective={{ ...objective, reward_exp }}
          tracker={done}
          checkRewards={vi.fn()}
          hideIfNoRewards
        />
      );
      const view = render(row(0));
      expect(view.container.textContent).toBe("");
      view.rerender(row(1000));
      expect(view.getByRole("button", { name: /Claim/ })).toBeTruthy();
    });

    it("labels the claim with the reward and claims on click", () => {
      const checkRewards = vi.fn();
      const view = render(
        <Objective objective={objective} tracker={done} checkRewards={checkRewards} />,
      );
      const claim = view.getByRole("button", { name: "Claim 1,000 XP" });
      expect(claim.id).toBe("tutorial-objective-claim");
      // A claim names every reward, so a long one wraps in a narrow column.
      expect(claim.className).toContain("whitespace-normal");
      expect(claim.className).not.toContain("whitespace-nowrap");
      fireEvent.click(claim);
      expect(checkRewards).toHaveBeenCalledTimes(1);
    });

    it("offers no claim while asleep, grayed out or already collected", () => {
      const collected = QuestTracker.parse({
        id: "quest",
        goals: [{ id: "train", done: true, collected: true, value: 1 }],
      });
      const cases = [
        () => (
          <Objective
            objective={objective}
            tracker={done}
            checkRewards={vi.fn()}
            grayedOut
          />
        ),
        () => (
          <Objective objective={objective} tracker={collected} checkRewards={vi.fn()} />
        ),
        () => {
          Object.assign(actor, { status: "ASLEEP", autoWakeUp: false });
          return (
            <Objective objective={objective} tracker={done} checkRewards={vi.fn()} />
          );
        },
      ];
      for (const element of cases) {
        const view = render(element());
        expect(view.queryByRole("button", { name: /^Claim/ })).toBeNull();
        cleanup();
      }
    });
  });

  describe("travel shortcut", () => {
    const objective = AllObjectives.parse({
      id: "walk",
      task: "move_to_location",
      sector: 227,
      longitude: 9,
      latitude: 6,
    });
    const tracker = QuestTracker.parse({ id: "quest", goals: [] });

    it("offers a trip to the objective once the tutorial is over", () => {
      Object.assign(actor, { tutorialOn: true, tutorialStep: 9999 });
      const view = render(
        <Objective objective={objective} tracker={tracker} checkRewards={vi.fn()} />,
      );
      expect(view.getByText("Take me there")).toBeTruthy();
    });

    it("leaves the way there to the tutorial's lesson", () => {
      Object.assign(actor, { tutorialOn: true, tutorialStep: 0 });
      const view = render(
        <Objective objective={objective} tracker={tracker} checkRewards={vi.fn()} />,
      );
      expect(view.queryByText("Take me there")).toBeNull();
      // The sector still shows, as text rather than an auto-travel link.
      expect(view.getByText("227")).toBeTruthy();
    });

    it("offers the trip again on the closing lessons, which teach no travel", () => {
      // The last lesson, the Dashboard tour: its Finish button may never be pressed.
      Object.assign(actor, {
        tutorialOn: true,
        tutorialStep: TUTORIAL_STEPS.findIndex((step) => step.id === "exam-dashboard"),
      });
      const view = render(
        <Objective objective={objective} tracker={tracker} checkRewards={vi.fn()} />,
      );
      expect(view.getByText("Take me there")).toBeTruthy();
    });

    it("holds the shortcut back through the last travel lesson", () => {
      Object.assign(actor, {
        tutorialOn: true,
        tutorialStep: TUTORIAL_LAST_TRAVEL_LESSON,
      });
      const view = render(
        <Objective objective={objective} tracker={tracker} checkRewards={vi.fn()} />,
      );
      expect(view.queryByText("Take me there")).toBeNull();
    });
  });
});
