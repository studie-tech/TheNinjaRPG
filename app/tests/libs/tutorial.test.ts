import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BLACKSTEEL_COURIER_AI_ID,
  BLACKSTEEL_DOUBLE_AI_ID,
  BLACKSTEEL_PROCTOR_AI_ID,
  TUTORIAL_ARENA_DUMMY_ID,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_JUTSU_ID,
  TUTORIAL_STARTER_QUEST_ID,
  TUTORIAL_STEPS_COUNT,
} from "@/drizzle/constants";
import { maskBattle } from "@/libs/combat/masking";
import { WORLD_LANDMARKS } from "@/libs/sector-map/landmarks";
import {
  canPositionTutorialHighlight,
  GENIN_QUEST_OBJECTIVES,
  getHighlightScrollDirection,
  getMapConversationObjectiveIds,
  getStarterQuestProgress,
  getTrialsMapScene,
  getTutorialBattleReturnPage,
  getTutorialCatchUpStepIndex,
  getTutorialChapterProgress,
  getTutorialCombatCoaching,
  getTutorialCombatGuidance,
  getTutorialFightClaim,
  getTutorialFightNudge,
  getTutorialHighlightedQuestId,
  getTutorialNextLessonPage,
  getTutorialObjectiveSector,
  getTutorialRewindStepIndex,
  getTutorialStartedStepIndex,
  getTutorialStepPath,
  getTutorialStrandedBattleStepId,
  getTutorialTakeQuestId,
  getTutorialTopicsAhead,
  getTutorialTripPhase,
  hasOutgrownTutorial,
  hasStruckThisRound,
  isDialogAheadOfLesson,
  isGeninExamVictory,
  isJutsuAheadOfLesson,
  isStarterObjectiveSatisfied,
  isTrialsRescue,
  isTutorialCaptureStep,
  isTutorialGuidedBattle,
  isTutorialItemBuyStep,
  isTutorialJutsuPickStep,
  isTutorialPageMatch,
  isUsableHighlightRect,
  playableLesson,
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_AMBUSH_STEP_ID,
  TUTORIAL_ANY_PAGE,
  TUTORIAL_ARRIVAL_STEP_ID,
  TUTORIAL_CAPTURE_SECTOR,
  TUTORIAL_CAPTURE_STEP_ID,
  TUTORIAL_CAPTURE_TRAVEL_STEP_ID,
  TUTORIAL_HOME_SECTOR,
  TUTORIAL_ITEM_BUY_STEP_ID,
  TUTORIAL_JUTSU_PICK_STEP_ID,
  TUTORIAL_QUEUE_CHECK_STEP_ID,
  TUTORIAL_VILLAGE_CHOICE_LEAD_STEP_IDS,
  TUTORIAL_VILLAGE_CHOICE_STEP_ID,
  TUTORIAL_WAKE_TRAVEL_STEP_ID,
  TutorialTriggers,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import { makeBattleUser, makeCompleteBattle } from "../setup/combat";

/**
 * Read the step source and slice it to the array, so `id:` keys elsewhere in
 * the file cannot leak in.
 */
const readTutorialStepsSource = () => {
  const tutorialPath = join(
    dirname(fileURLToPath(import.meta.url)),
    "../../src/libs/tutorialSteps.tsx",
  );
  const source = readFileSync(tutorialPath, "utf8");
  const start = source.indexOf("export const TUTORIAL_STEPS");
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf("\n];", start);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
};

const stepIds = () =>
  [...readTutorialStepsSource().matchAll(/^ {4}id: "([^"]+)"/gm)].map(
    (match) => match[1],
  );

/** Source of one step object, from its id to the end of its block. */
const stepBlock = (stepId: string) => {
  const source = readTutorialStepsSource();
  const start = source.indexOf(`id: "${stepId}"`);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("\n  },", start));
};

describe("TUTORIAL_VILLAGE_CHOICE_LEAD_STEP_IDS", () => {
  it("covers the lessons from the proctor's fight through the village choice", () => {
    const ids = stepIds();
    const choice = ids.indexOf(TUTORIAL_VILLAGE_CHOICE_STEP_ID);
    const fight = ids.indexOf("exam-proctor");
    expect(fight).toBeGreaterThan(-1);
    expect(choice).toBeGreaterThan(fight);
    expect(ids.slice(fight, choice + 1)).toEqual([
      ...TUTORIAL_VILLAGE_CHOICE_LEAD_STEP_IDS,
    ]);
  });
});

describe("getHighlightScrollDirection", () => {
  it("points the way to a highlight scrolled out of view", () => {
    expect(getHighlightScrollDirection({ top: -200, height: 100 }, 800)).toBe("up");
    expect(getHighlightScrollDirection({ top: 900, height: 100 }, 800)).toBe("down");
  });

  it("stays quiet while enough of the highlight shows", () => {
    expect(getHighlightScrollDirection({ top: 300, height: 100 }, 800)).toBeNull();
    // Mostly above the screen, but its lower edge is still in view.
    expect(getHighlightScrollDirection({ top: -60, height: 100 }, 800)).toBeNull();
    expect(getHighlightScrollDirection({ top: 760, height: 100 }, 800)).toBeNull();
  });
});

describe("getTutorialStepPath", () => {
  it("strips in-page hashes", () => {
    expect(getTutorialStepPath("/townhall#Kage")).toBe("/townhall");
  });

  it("strips the query used to pick a profile tab", () => {
    expect(getTutorialStepPath("/profile?tab=pet")).toBe("/profile");
  });

  it("returns empty string for missing pages", () => {
    expect(getTutorialStepPath()).toBe("");
  });
});

describe("isTutorialPageMatch", () => {
  it("matches the exact pathname", () => {
    expect(isTutorialPageMatch("/profile", "/profile")).toBe(true);
  });

  it("does not treat /profile as a prefix of /profile/experience", () => {
    expect(isTutorialPageMatch("/profile/experience", "/profile")).toBe(false);
    expect(isTutorialPageMatch("/profile", "/profile/experience")).toBe(false);
  });

  it("matches hashed tab steps against the base route", () => {
    expect(isTutorialPageMatch("/blackmarket#Ryo", "/blackmarket")).toBe(true);
  });
});

describe("getTutorialBattleReturnPage", () => {
  const active = { tutorialOn: true, tutorialStep: 0, status: "AWAKE" };

  it("ends a fight where it began: on the map, or in the arena", () => {
    expect(getTutorialBattleReturnPage(active, "QUEST")).toBe("/travel");
    expect(getTutorialBattleReturnPage(active, "ARENA")).toBe("/battlearena");
  });

  it("opens a lesson waiting on the profile instead of the way back to it", () => {
    expect(getTutorialBattleReturnPage(active, "QUEST", "/profile")).toBe("/profile");
    expect(getTutorialBattleReturnPage(active, "QUEST", "/travel")).toBe("/travel");
    expect(getTutorialBattleReturnPage(active, "ARENA", "/ramenshop")).toBe(
      "/battlearena",
    );
    expect(
      getTutorialBattleReturnPage(
        { ...active, status: "HOSPITALIZED" },
        "QUEST",
        "/profile",
      ),
    ).toBe("/hospital");
  });

  it("sends the first fight's winner straight to the profile to claim its reward", () => {
    const fight = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-fight");
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const rematch = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-rematch");
    // The win's progress write can lag the result; the outcome's step counts then.
    for (const step of [fight, rematch, claim]) {
      const page = getTutorialNextLessonPage(TUTORIAL_STEPS, step, "Won");
      expect(page).toBe("/profile");
      expect(
        getTutorialBattleReturnPage({ ...active, tutorialStep: step }, "QUEST", page),
      ).toBe("/profile");
    }
    // A lost fight is fought again from the map.
    const lost = getTutorialNextLessonPage(TUTORIAL_STEPS, fight, "Lost");
    expect(getTutorialBattleReturnPage(active, "QUEST", lost)).toBe("/travel");
  });

  it("leads a hospitalized player to healing", () => {
    expect(
      getTutorialBattleReturnPage({ ...active, status: "HOSPITALIZED" }, "QUEST"),
    ).toBe("/hospital");
  });

  it("leaves the way back to the result screen once the tutorial is off or finished", () => {
    expect(
      getTutorialBattleReturnPage({ ...active, tutorialOn: false }, "QUEST"),
    ).toBeUndefined();
    expect(
      getTutorialBattleReturnPage(
        { ...active, tutorialStep: TUTORIAL_STEPS_COUNT },
        "QUEST",
      ),
    ).toBeUndefined();
  });
});

describe("Trials map scenes", () => {
  const { stand, double, pup, sanctuary } = STARTER_QUEST_OBJECTIVES;
  const student = (id: string, goal = {}, sector: number = TUTORIAL_HOME_SECTOR) =>
    ({
      userId: "student",
      tutorialOn: false,
      status: "AWAKE",
      sector,
      userQuests: [
        {
          id: "attempt",
          questId: TUTORIAL_STARTER_QUEST_ID,
          completed: 0,
          quest: {
            consecutiveObjectives: true,
            content: {
              objectives: [
                { id, task: "defeat_opponents", nextObjectiveId: sanctuary },
              ],
            },
          },
        },
      ],
      questData: [
        { id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id, done: false, ...goal }] },
      ],
    }) as unknown as Parameters<typeof getTrialsMapScene>[0];

  it("leaves only a won courier quest for Lemu, even if the double fought in the same sector", () => {
    const courier = { isAi: true, controllerId: BLACKSTEEL_COURIER_AI_ID };
    const student = { isAi: false, controllerId: "student" };
    const battle = {
      battleType: "QUEST",
      sector: TUTORIAL_CAPTURE_SECTOR,
      usersState: [student, courier],
    };
    expect(isTrialsRescue(battle, "Won")).toBe(true);
    expect(isTrialsRescue(battle, "Lost")).toBe(false);
    expect(isTrialsRescue({ ...battle, battleType: "ARENA" }, "Won")).toBe(false);
    expect(
      isTrialsRescue(
        {
          ...battle,
          usersState: [student, { ...courier, controllerId: BLACKSTEEL_DOUBLE_AI_ID }],
        },
        "Won",
      ),
    ).toBe(false);
    expect(
      isTrialsRescue({ ...battle, usersState: [{ ...courier, isAi: false }] }, "Won"),
    ).toBe(false);
  });

  it("only opens a live challenge or a lost double battle in Horizon", () => {
    const awake = student(stand);
    const home = TUTORIAL_HOME_SECTOR;
    expect(getTrialsMapScene(awake, home)?.id).toBe(TUTORIAL_AMBUSH_STEP_ID);
    expect(getTrialsMapScene({ ...awake, tutorialOn: true }, home)).toBeUndefined();
    expect(getTrialsMapScene({ ...awake, status: "BATTLE" }, home)).toBeUndefined();
    expect(getTrialsMapScene({ ...awake, userQuests: [] }, home)).toBeUndefined();
    expect(getTrialsMapScene(student(double), home)).toBeUndefined();
    expect(getTrialsMapScene(student(double, { recentlyDied: true }), home)?.id).toBe(
      "combat-rematch",
    );
  });

  it("uses the saved ridge tile until victory, then keeps only the outstanding claim", () => {
    const sector = TUTORIAL_CAPTURE_SECTOR;
    const target = student(pup, { sector, longitude: 7, latitude: 8 }, sector);
    const guided = { ...target, tutorialOn: true };
    expect(getTrialsMapScene(target, sector)?.ridge).toEqual({ x: 7, y: 8 });
    expect(getTrialsMapScene(guided, sector, TUTORIAL_CAPTURE_STEP_ID)?.ridge).toEqual({
      x: 7,
      y: 8,
    });
    expect(
      getTrialsMapScene(guided, sector, TUTORIAL_CAPTURE_TRAVEL_STEP_ID),
    ).toBeUndefined();
    expect(getTrialsMapScene(student(pup, { done: true }, sector), sector)?.id).toBe(
      "mission-claim-pup",
    );
    expect(
      getTrialsMapScene(student(pup, { done: true, collected: true }, sector), sector),
    ).toBeUndefined();
  });
});

describe("getTutorialFightClaim", () => {
  const O = STARTER_QUEST_OBJECTIVES;
  const claimStep = TUTORIAL_STEPS.find((step) => step.id === "combat-claim-reward");
  const starter = {
    content: {
      objectives: [
        { id: O.double, task: "defeat_opponents", reward_money: 50, reward_exp: 100 },
      ],
      reward: {},
    },
    consecutiveObjectives: true,
  } as never;
  const userWith = (goal: { done?: boolean; collected?: boolean }, endAt?: Date) => ({
    userQuests: [{ questId: TUTORIAL_STARTER_QUEST_ID, endAt, quest: starter }],
    questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: O.double, ...goal }] }],
  });

  it("offers the first win's reward on the result screen until it is claimed", () => {
    expect(getTutorialFightClaim(claimStep, userWith({ done: true }) as never)).toEqual(
      {
        questId: TUTORIAL_STARTER_QUEST_ID,
        label: "Claim 100 XP + 50 ryo",
      },
    );
    expect(
      getTutorialFightClaim(
        claimStep,
        userWith({ done: true, collected: true }) as never,
      ),
    ).toBeUndefined();
    // A win the quest does not show yet leaves the claim to the profile.
    expect(getTutorialFightClaim(claimStep, userWith({}) as never)).toBeUndefined();
    expect(
      getTutorialFightClaim(claimStep, userWith({ done: true }, new Date()) as never),
    ).toBeUndefined();
  });

  it("offers nothing for a lesson whose words after the fight hold no claim", () => {
    const user = userWith({ done: true }) as never;
    const { afterFight: _, ...withoutClaim } = claimStep!;
    expect(getTutorialFightClaim(withoutClaim, user)).toBeUndefined();
    for (const step of TUTORIAL_STEPS.filter((entry) => entry.id !== claimStep!.id)) {
      expect(getTutorialFightClaim(step, user)).toBeUndefined();
    }
  });
});

describe("isTutorialJutsuPickStep", () => {
  it("identifies the jutsu-pick step by id", () => {
    expect(isTutorialJutsuPickStep({ id: TUTORIAL_JUTSU_PICK_STEP_ID })).toBe(true);
    expect(isTutorialJutsuPickStep({ id: "other" })).toBe(false);
  });
});

describe("isTutorialItemBuyStep", () => {
  it("identifies the shuriken purchase step by id", () => {
    expect(isTutorialItemBuyStep({ id: TUTORIAL_ITEM_BUY_STEP_ID })).toBe(true);
    expect(isTutorialItemBuyStep({ id: TUTORIAL_JUTSU_PICK_STEP_ID })).toBe(false);
  });
});

describe("TUTORIAL_HOME_SECTOR", () => {
  it("matches the Horizon landmark sector", () => {
    const horizon = WORLD_LANDMARKS.find((landmark) => landmark.name === "Horizon");
    expect(horizon?.sector).toBe(TUTORIAL_HOME_SECTOR);
    expect(TUTORIAL_HOME_SECTOR).not.toBe(296);
  });
});

describe("getTutorialTakeQuestId", () => {
  it("reads the quest id from a take-quest highlight", () => {
    expect(
      getTutorialTakeQuestId({
        elementIds: ["logbook-entry-abc", "tutorial-take-quest-quest-99"],
      }),
    ).toBe("quest-99");
  });
});

describe("getTutorialHighlightedQuestId", () => {
  it("prefers the take-quest button id, then the quest of a dialog or reward step", () => {
    expect(
      getTutorialHighlightedQuestId({
        advanceOn: "questDialog",
        relatedValue: "fallback",
        elementIds: ["tutorial-take-quest-exam-1"],
      }),
    ).toBe("exam-1");
    expect(
      getTutorialHighlightedQuestId({
        advanceOn: "questDialog",
        relatedValue: "quest-2",
      }),
    ).toBe("quest-2");
    expect(
      getTutorialHighlightedQuestId({
        advanceOn: "questReward",
        relatedValue: "quest-3",
      }),
    ).toBe("quest-3");
  });

  it("ignores the sector a travel step targets", () => {
    expect(
      getTutorialHighlightedQuestId({ advanceOn: "travelArrive", relatedValue: 227 }),
    ).toBeUndefined();
  });
});

describe("isTutorialActive", () => {
  it("is active for a freshly registered account", () => {
    // Schema defaults for a new UserData row
    expect(isTutorialActive({ tutorialOn: true, tutorialStep: 0 })).toBe(true);
  });

  it("is inactive once the tutorial is switched off or finished", () => {
    expect(isTutorialActive({ tutorialOn: false, tutorialStep: 0 })).toBe(false);
    expect(
      isTutorialActive({ tutorialOn: true, tutorialStep: TUTORIAL_STEPS_COUNT }),
    ).toBe(false);
  });

  it("is inactive without a user", () => {
    expect(isTutorialActive(undefined)).toBe(false);
    expect(isTutorialActive(null)).toBe(false);
  });
});

describe("isUsableHighlightRect", () => {
  it("rejects unusable highlight rects", () => {
    expect(isUsableHighlightRect({ width: 0, height: 20 })).toBe(false);
    expect(isUsableHighlightRect({ width: 40, height: 20 })).toBe(true);
  });
});

describe("tutorial highlight placement", () => {
  it("brings a desktop battlefield back into view after an action below it is selected", () => {
    expect(canPositionTutorialHighlight(608, 1000, 900)).toBe(true);
  });

  it("keeps the complete mobile sector map above the assistant when there is room", () => {
    expect(canPositionTutorialHighlight(500, 844, 635)).toBe(true);
  });

  it("leaves a map taller than the available area under the player's scroll control", () => {
    expect(canPositionTutorialHighlight(900, 1000, 800)).toBe(false);
  });
});

describe("TUTORIAL_STEPS", () => {
  it("brings World players to the action and preserves the steps that need input", () => {
    const index = (id: string) => TUTORIAL_STEPS.findIndex((step) => step.id === id);
    for (const [from, to] of [
      ["combat-battlefield", "combat-fight"],
      ["combat-turns", "combat-fight"],
      ["tools-energy", "tools-train-stat"],
      ["tools-queue-check", "tools-train-jutsu"],
      ["tools-jutsu-check", "tools-claim-jutsu"],
      ["bond-open-village", "bond-sanctuary-building"],
    ] as const) {
      expect(playableLesson(TUTORIAL_STEPS, index(from))).toBe(index(to));
      expect(playableLesson(TUTORIAL_STEPS, index(to))).toBe(index(to));
    }
    expect(playableLesson(TUTORIAL_STEPS, TUTORIAL_STEPS.length)).toBe(
      TUTORIAL_STEPS.length,
    );
  });

  it("ends on the dashboard with closing words that wait for Finish", () => {
    const last = TUTORIAL_STEPS.at(-1);
    expect(last?.id).toBe("exam-dashboard");
    expect(last?.advanceOn).toBe("claimStreak");
    expect(last?.afterAction?.nextLabel).toBe("Finish tutorial");
    // Finish belongs to the closing words; before the claim the step offers no way on.
    expect(last?.showNextButton).toBeUndefined();
    expect(last?.nextLabel).toBeUndefined();
  });
  it("teaches travel on the globe, pointing at less the second time", () => {
    // Travel steps share one element list defined above the step array.
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../src/libs/tutorialSteps.tsx"),
      "utf8",
    );
    const start = source.indexOf("const globalTravelElements = [");
    expect(start).toBeGreaterThan(-1);
    const ids = [
      ...source.slice(start, source.indexOf("];", start)).matchAll(/"([^"]+)"/g),
    ].map((match) => match[1]);
    // The trip's confirmation and arrival timer win over what leads to them.
    expect(ids).toEqual([
      "tutorial-auto-travel-proceed",
      "tutorial-global-travel-proceed",
      "tutorial-travel-arrival",
    ]);
    const first = stepBlock(TUTORIAL_CAPTURE_TRAVEL_STEP_ID);
    expect(first).toContain('"tutorial-globe-target", "tutorial-Global"');
    // The second trip points at its entry, the Global tab, and the lesson's own trip.
    const second = stepBlock(TUTORIAL_WAKE_TRAVEL_STEP_ID);
    expect(second).toContain(
      'elementIds: ["tutorial-auto-travel-proceed", "tutorial-Global"]',
    );
    expect(second).not.toContain("globalTravelElements");
    expect(second).not.toContain('"tutorial-globe-target"');
    for (const block of [first, second]) {
      expect(block).toContain("teachOnPage: true");
      expect(block).toMatch(/autoTravelLabel: "[^"]+"/);
    }
  });

  it("uses unique ids so findIndex cannot jump to an earlier step", () => {
    const ids = stepIds();
    expect(ids.length).toBe(TUTORIAL_STEPS_COUNT);
    expect(ids).toHaveLength(new Set(ids).size);
  });

  it("keeps the pinned-step constants pointing at real steps", () => {
    const ids = stepIds();
    for (const id of [
      TUTORIAL_ARRIVAL_STEP_ID,
      TUTORIAL_AMBUSH_STEP_ID,
      TUTORIAL_QUEUE_CHECK_STEP_ID,
      TUTORIAL_JUTSU_PICK_STEP_ID,
      TUTORIAL_ITEM_BUY_STEP_ID,
      TUTORIAL_CAPTURE_TRAVEL_STEP_ID,
      TUTORIAL_CAPTURE_STEP_ID,
      TUTORIAL_WAKE_TRAVEL_STEP_ID,
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("travels to the pup and walks up to it in consecutive steps", () => {
    const ids = stepIds();
    expect(ids.indexOf(TUTORIAL_CAPTURE_STEP_ID)).toBe(
      ids.indexOf(TUTORIAL_CAPTURE_TRAVEL_STEP_ID) + 1,
    );
  });

  it("routes every battle outcome to a step that exists", () => {
    const ids = stepIds();
    const targets = [
      ...readTutorialStepsSource().matchAll(/onCombat(?:Win|Loss): "([^"]+)"/g),
    ].map((match) => match[1]);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) expect(ids).toContain(target);
  });

  it("only waits for game actions that a page reports", () => {
    const triggers = [
      ...readTutorialStepsSource().matchAll(/(?:advanceOn|startsOn): "([^"]+)"/g),
    ].map((match) => match[1] ?? "");
    for (const trigger of triggers) {
      expect(TutorialTriggers as readonly string[]).toContain(trigger);
    }
  });

  it("ties quest dialog and reward steps to the quest objective they wait for", () => {
    const source = readTutorialStepsSource();
    const questSteps = stepIds().filter((id) => {
      const block = stepBlock(id ?? "");
      return /advanceOn: "quest(?:Dialog|Reward)"/.test(block);
    });
    expect(questSteps.length).toBeGreaterThan(0);
    for (const id of questSteps) {
      const block = stepBlock(id ?? "");
      const isGeninStep = block.includes("relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID");
      expect(block).toContain(
        isGeninStep
          ? "relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID"
          : "relatedValue: TUTORIAL_STARTER_QUEST_ID",
      );
      expect(block).toContain(
        isGeninStep
          ? "objectiveId: GENIN_QUEST_OBJECTIVES."
          : "objectiveId: STARTER_QUEST_OBJECTIVES.",
      );
    }
    expect(source).not.toContain("hideDialog");
  });

  it("sends the exam's travel steps to the quest's own location", () => {
    for (const stepId of ["exam-walk", "exam-report"]) {
      const block = stepBlock(stepId);
      expect(block).toContain("relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID");
      expect(block).toContain("objectiveId: GENIN_QUEST_OBJECTIVES.");
      expect(block).toContain("autoTravelLabel:");
    }
  });

  it("asks for a purchase or training itself, with the stuck-step skip as the way past", () => {
    // A purchase or training lesson waits for the action; if it fails, the stuck-step
    // skip offers a way past.
    for (const stepId of [
      TUTORIAL_ITEM_BUY_STEP_ID,
      "tools-train-stat",
      "tools-queue-energy",
      "tools-ramen",
      "bond-adopt",
      "exam-dashboard",
    ]) {
      expect(stepBlock(stepId)).not.toContain("showNextButton");
    }
  });

  it("tells a player on a lesson that only shows something to tap Next, not to wait", () => {
    // Outside a fight, Next is the only way on, so the call to action names it.
    const nextLessons = TUTORIAL_STEPS.filter(
      (step) => step.showNextButton && step.page !== "/combat",
    );
    expect(nextLessons.map((step) => step.id)).toEqual([
      "tools-energy",
      "tools-queue-check",
      "tools-jutsu-check",
    ]);
    for (const step of nextLessons) {
      expect(step.action).toMatch(/tap Next/i);
      // A queue trains on its own; how long it takes is the game's to show.
      const words = `${String(step.description)} ${step.action}`.toLowerCase();
      expect(words).not.toMatch(/\b(minute|second|hour)s?\b|once your energy is back/);
    }
  });

  it("has no Next past Sonic Slash, which the starter quest cannot go on without", () => {
    expect(stepBlock(TUTORIAL_JUTSU_PICK_STEP_ID)).not.toContain("showNextButton");
    expect(stepBlock(TUTORIAL_JUTSU_PICK_STEP_ID)).toContain(
      "objectiveId: STARTER_QUEST_OBJECTIVES.jutsu",
    );
    expect(stepBlock("tools-claim-jutsu")).toContain(
      "objectiveStepId: TUTORIAL_JUTSU_PICK_STEP_ID",
    );
  });

  it("never sends a player to a page outside the game shell", () => {
    const pages = [...readTutorialStepsSource().matchAll(/page: "([^"]+)"/g)].map(
      (match) => match[1] ?? "",
    );
    for (const page of pages) expect(page.startsWith("/")).toBe(true);
  });
});

describe("isTutorialCaptureStep", () => {
  it("identifies the walk up to the pup", () => {
    expect(isTutorialCaptureStep({ id: TUTORIAL_CAPTURE_STEP_ID })).toBe(true);
    expect(isTutorialCaptureStep({ id: TUTORIAL_CAPTURE_TRAVEL_STEP_ID })).toBe(false);
  });
});

describe("isTutorialGuidedBattle", () => {
  const learner = { tutorialOn: true, tutorialStep: 4 };

  it("guides the arena dummy and starter quest fights while the tutorial runs", () => {
    expect(
      isTutorialGuidedBattle(learner, { opponentIds: [TUTORIAL_ARENA_DUMMY_ID] }),
    ).toBe(true);
    expect(
      isTutorialGuidedBattle(learner, { questId: TUTORIAL_STARTER_QUEST_ID }),
    ).toBe(true);
  });

  it("guides the Genin exam's practical test", () => {
    expect(
      isTutorialGuidedBattle(learner, { questId: TUTORIAL_GENIN_EXAM_QUEST_ID }),
    ).toBe(true);
    expect(
      isTutorialGuidedBattle(learner, { opponentIds: [BLACKSTEEL_PROCTOR_AI_ID] }),
    ).toBe(true);
  });

  it("leaves other fights, and players past the tutorial, on their own preference", () => {
    expect(isTutorialGuidedBattle(learner, { opponentIds: ["someone"] })).toBe(false);
    expect(isTutorialGuidedBattle(learner, { questId: "another-quest" })).toBe(false);
    expect(
      isTutorialGuidedBattle(
        { isAi: true, tutorialOn: true, tutorialStep: 0 },
        { opponentIds: [TUTORIAL_ARENA_DUMMY_ID] },
      ),
    ).toBe(false);
    expect(
      isTutorialGuidedBattle(
        { tutorialOn: false, tutorialStep: 4 },
        { opponentIds: [TUTORIAL_ARENA_DUMMY_ID] },
      ),
    ).toBe(false);
    expect(
      isTutorialGuidedBattle(
        { tutorialOn: true, tutorialStep: TUTORIAL_STEPS_COUNT },
        { questId: TUTORIAL_STARTER_QUEST_ID },
      ),
    ).toBe(false);
  });
});

describe("getTutorialChapterProgress", () => {
  const steps = [
    { chapter: "a" },
    { chapter: "a" },
    { chapter: "b" },
    { chapter: "b" },
    { chapter: "b" },
  ];

  it("counts the position within the current chapter", () => {
    expect(getTutorialChapterProgress(steps, 0)).toEqual({
      chapter: "a",
      position: 1,
      total: 2,
    });
    expect(getTutorialChapterProgress(steps, 4)).toEqual({
      chapter: "b",
      position: 3,
      total: 3,
    });
  });

  it("has no progress past the last step", () => {
    expect(getTutorialChapterProgress(steps, 5)).toBeUndefined();
  });
});

describe("getTutorialTopicsAhead", () => {
  const steps = [
    { teaches: ["combat"] },
    {},
    { teaches: ["training", "items"] },
    { teaches: ["the exam"] },
    { teaches: ["the Dashboard"] },
  ];

  it("lists each topic until the step that closes it is behind", () => {
    expect(getTutorialTopicsAhead(steps, 0)).toEqual([
      "combat",
      "training",
      "items",
      "the exam",
      "the Dashboard",
    ]);
    expect(getTutorialTopicsAhead(steps, 1)).toEqual([
      "training",
      "items",
      "the exam",
      "the Dashboard",
    ]);
    expect(getTutorialTopicsAhead(steps, 4)).toEqual(["the Dashboard"]);
  });

  it("has no topics past the last step", () => {
    expect(getTutorialTopicsAhead(steps, 5)).toEqual([]);
  });

  it("names only what the last lesson teaches on the last lesson", () => {
    const last = TUTORIAL_STEPS.length - 1;
    expect(TUTORIAL_STEPS[last]?.id).toBe("exam-dashboard");
    expect(getTutorialTopicsAhead(TUTORIAL_STEPS, last)).toEqual([
      "your Dashboard and daily streak",
    ]);
  });
});

describe("starter quest progress", () => {
  const O = STARTER_QUEST_OBJECTIVES;
  const activeQuest = { questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null };
  const user = (
    goals: {
      id: string;
      done?: boolean;
      collected?: boolean;
      selectedNextObjectiveId?: string;
    }[],
  ) => ({
    userQuests: [activeQuest],
    questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals }],
  });

  it("follows the chain to the first objective that is not done", () => {
    const progress = getStarterQuestProgress(
      user([
        { id: O.stand, done: true, selectedNextObjectiveId: O.double },
        {
          id: O.double,
          done: true,
          collected: true,
          selectedNextObjectiveId: O.accept,
        },
        { id: O.accept },
      ]),
    );
    expect(progress).toMatchObject({ finished: false, activeIndex: 2 });
  });

  it("places a player by the path their tracker took, not the current chain", () => {
    // The previous chain went straight from the opening dialog to the pup.
    const progress = getStarterQuestProgress(
      user([
        { id: O.stand, done: true, selectedNextObjectiveId: O.pup },
        { id: O.pup },
      ]),
    );
    if (!progress) throw new Error("expected progress");
    expect(progress.activeIndex).toBe(Object.values(O).indexOf(O.pup));
    expect(isStarterObjectiveSatisfied(O.arena, progress, true)).toBe(true);
    expect(isStarterObjectiveSatisfied(O.brief, progress)).toBe(true);
    expect(isStarterObjectiveSatisfied(O.pup, progress)).toBe(false);
  });

  it("waits for a completed objective's reward to be claimed on reward steps", () => {
    const progress = getStarterQuestProgress(
      user([
        { id: O.accept, done: true, selectedNextObjectiveId: O.arena },
        { id: O.arena, done: true, selectedNextObjectiveId: O.jutsu },
      ]),
    );
    if (!progress) throw new Error("expected progress");
    expect(isStarterObjectiveSatisfied(O.arena, progress)).toBe(true);
    expect(isStarterObjectiveSatisfied(O.arena, progress, true)).toBe(false);
  });

  it("reports a finished quest, and nothing while quest data is loading", () => {
    expect(getStarterQuestProgress({ userQuests: [], questData: [] })).toMatchObject({
      finished: true,
    });
    expect(getStarterQuestProgress({})).toBeUndefined();
    expect(getStarterQuestProgress({ userQuests: [activeQuest], questData: [] })).toBe(
      undefined,
    );
  });
});

describe("hasOutgrownTutorial", () => {
  const graduate = { tutorialOn: true, tutorialStep: 0, rank: "GENIN", userQuests: [] };
  const exam = { questId: TUTORIAL_GENIN_EXAM_QUEST_ID, endAt: null, completed: 0 };

  it("is true for a running tutorial whose player already graduated", () => {
    expect(hasOutgrownTutorial(graduate)).toBe(true);
  });

  it("waits for the exam quest and for quest data", () => {
    expect(hasOutgrownTutorial({ ...graduate, rank: "STUDENT" })).toBe(false);
    expect(hasOutgrownTutorial({ ...graduate, userQuests: [exam] })).toBe(false);
    expect(hasOutgrownTutorial({ ...graduate, userQuests: undefined })).toBe(false);
  });

  it("leaves a finished or switched-off tutorial alone", () => {
    expect(hasOutgrownTutorial({ ...graduate, tutorialOn: false })).toBe(false);
    expect(
      hasOutgrownTutorial({ ...graduate, tutorialStep: TUTORIAL_STEPS_COUNT }),
    ).toBe(false);
  });
});

describe("getTutorialRewindStepIndex", () => {
  const O = STARTER_QUEST_OBJECTIVES;
  const steps = [
    { id: "pick", objectiveId: O.jutsu },
    { id: "claim", objectiveId: O.jutsu, objectiveStepId: "pick" },
    { id: "after" },
  ];
  const activeQuest = { questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null };
  const withGoals = (goals: object[]) => ({
    userQuests: [activeQuest],
    questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals }] as never,
  });
  const reachedJutsu = [
    { id: O.stand, done: true, selectedNextObjectiveId: O.double },
    { id: O.double, done: true, collected: true, selectedNextObjectiveId: O.accept },
    { id: O.accept, done: true, selectedNextObjectiveId: O.jutsu },
  ];

  it("sends a player who skipped the lesson back from the empty claim step", () => {
    const user = withGoals([
      ...reachedJutsu,
      { id: O.jutsu, done: false, value: 0, selectedNextObjectiveId: O.brief },
    ]);
    expect(getTutorialRewindStepIndex(steps, 1, user)).toBe(0);
    expect(getTutorialCatchUpStepIndex(steps, 1, user)).toBeUndefined();
  });

  it("stays on the claim step once there is something to claim", () => {
    const user = withGoals([...reachedJutsu, { id: O.jutsu, done: true }]);
    expect(getTutorialRewindStepIndex(steps, 1, user)).toBeUndefined();
  });

  it("does not bounce a player the quest has not brought this far", () => {
    const user = withGoals([{ id: O.accept, done: true }, { id: O.arena }]);
    expect(getTutorialRewindStepIndex(steps, 1, user)).toBeUndefined();
  });

  it("leaves steps without a lesson to return to, and finished quests, alone", () => {
    const user = withGoals([...reachedJutsu, { id: O.jutsu, done: false }]);
    expect(getTutorialRewindStepIndex(steps, 0, user)).toBeUndefined();
    expect(getTutorialRewindStepIndex(steps, 2, user)).toBeUndefined();
    expect(
      getTutorialRewindStepIndex(steps, 1, { userQuests: [], questData: [] }),
    ).toBeUndefined();
    expect(getTutorialRewindStepIndex(steps, 1, {})).toBeUndefined();
  });
});

describe("getTutorialStartedStepIndex", () => {
  const steps = [
    { showNextButton: true },
    { showNextButton: true },
    { startsOn: "combatAction" as const },
    { showNextButton: true, advanceOn: "trainStats" as const },
    { startsOn: "combatAction" as const },
  ];

  it("moves a player on the Next-only steps in front of the step their action begins", () => {
    expect(getTutorialStartedStepIndex(steps, 0, "combatAction")).toBe(2);
    expect(getTutorialStartedStepIndex(steps, 1, "combatAction")).toBe(2);
  });

  it("leaves the step itself, other actions and steps waiting for an action alone", () => {
    expect(getTutorialStartedStepIndex(steps, 2, "combatAction")).toBeUndefined();
    expect(getTutorialStartedStepIndex(steps, 0, "trainStats")).toBeUndefined();
    expect(getTutorialStartedStepIndex(steps, 3, "combatAction")).toBeUndefined();
  });

  it("carries a player acting in the first fight from its introductions to its guidance", () => {
    const index = (id: string) => TUTORIAL_STEPS.findIndex((step) => step.id === id);
    const fight = index("combat-fight");
    for (const id of ["combat-battlefield", "combat-turns"]) {
      expect(
        getTutorialStartedStepIndex(TUTORIAL_STEPS, index(id), "combatAction"),
      ).toBe(fight);
    }
    for (const id of [
      "combat-fight",
      "combat-rematch",
      "arena-fight",
      "mission-find-pup",
    ]) {
      expect(
        getTutorialStartedStepIndex(TUTORIAL_STEPS, index(id), "combatAction"),
      ).toBeUndefined();
    }
  });
});

describe("getTutorialCatchUpStepIndex", () => {
  const O = STARTER_QUEST_OBJECTIVES;
  const steps = [
    { objectiveId: O.accept, advanceOn: "questDialog" as const },
    {},
    { objectiveId: O.arena, advanceOn: "questReward" as const },
    { objectiveId: O.pup, advanceOn: "travelArrive" as const },
    { objectiveId: O.pup },
    { objectiveId: O.pup, advanceOn: "questReward" as const },
    {},
  ];
  const activeQuest = { questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null };

  it("stays on a step whose objective is still ahead", () => {
    const user = {
      userQuests: [activeQuest],
      questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals: [{ id: O.accept }] }],
    };
    expect(getTutorialCatchUpStepIndex(steps, 0, user)).toBeUndefined();
    expect(getTutorialCatchUpStepIndex(steps, 1, user)).toBeUndefined();
  });

  it("skips every consecutive step the quest is already past", () => {
    const user = {
      userQuests: [activeQuest],
      questData: [
        {
          id: TUTORIAL_STARTER_QUEST_ID,
          goals: [
            { id: O.accept, done: true, selectedNextObjectiveId: O.pup },
            { id: O.pup, done: true, selectedNextObjectiveId: O.sanctuary },
          ],
        },
      ],
    };
    // The pup is beaten but its reward is unclaimed: land on the claim step.
    expect(getTutorialCatchUpStepIndex(steps, 3, user)).toBe(5);
  });

  it("skips a claimed reward step", () => {
    const user = {
      userQuests: [activeQuest],
      questData: [
        {
          id: TUTORIAL_STARTER_QUEST_ID,
          goals: [
            { id: O.accept, done: true, selectedNextObjectiveId: O.arena },
            {
              id: O.arena,
              done: true,
              collected: true,
              selectedNextObjectiveId: O.jutsu,
            },
          ],
        },
      ],
    };
    expect(getTutorialCatchUpStepIndex(steps, 2, user)).toBe(3);
  });

  it("runs past every quest step once the quest is finished", () => {
    const user = { userQuests: [], questData: [] };
    expect(getTutorialCatchUpStepIndex(steps, 3, user)).toBe(6);
  });

  describe("from the opening lessons", () => {
    // Same shape as TUTORIAL_STEPS: lessons without an objective lead up to each one.
    const lessons = [
      {}, // 0: welcome
      {}, // 1: open the village
      { objectiveId: O.accept, advanceOn: "questDialog" as const }, // 2
      {}, // 3: enter the arena
      {}, // 4: fight
      { objectiveId: O.arena, advanceOn: "questReward" as const }, // 5
      {}, // 6: assign experience
      { objectiveId: O.jutsu, advanceOn: "trainJutsu" as const }, // 7
      { objectiveId: O.jutsu, advanceOn: "questReward" as const }, // 8
      {}, // 9: buy a tool
    ];
    const withGoals = (
      goals: { id: string; done?: boolean; collected?: boolean }[],
    ) => ({
      userQuests: [activeQuest],
      questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals }],
    });
    const accepted = { id: O.accept, done: true, collected: true };

    it("keeps a new player at the welcome until the trials are accepted", () => {
      const user = withGoals([{ id: O.accept }, { id: O.arena }]);
      expect(getTutorialCatchUpStepIndex(lessons, 0, user)).toBeUndefined();
    });

    it("moves a player who accepted the trials on to the arena lesson", () => {
      const user = withGoals([accepted, { id: O.arena }]);
      expect(getTutorialCatchUpStepIndex(lessons, 0, user)).toBe(3);
    });

    it("lands on the claim step when the fight was won but not claimed", () => {
      const user = withGoals([accepted, { id: O.arena, done: true }, { id: O.jutsu }]);
      expect(getTutorialCatchUpStepIndex(lessons, 0, user)).toBe(5);
    });

    it("lands on the lesson after the last objective they finished", () => {
      const user = withGoals([
        accepted,
        { id: O.arena, done: true, collected: true },
        { id: O.jutsu },
      ]);
      expect(getTutorialCatchUpStepIndex(lessons, 0, user)).toBe(6);
      expect(getTutorialCatchUpStepIndex(lessons, 1, user)).toBe(6);
    });

    it("does not skip lessons for a player who is already past the opening", () => {
      const user = withGoals([
        accepted,
        { id: O.arena, done: true, collected: true },
        { id: O.jutsu, done: true, collected: true },
      ]);
      expect(getTutorialCatchUpStepIndex(lessons, 3, user)).toBeUndefined();
      expect(getTutorialCatchUpStepIndex(lessons, 6, user)).toBeUndefined();
      expect(getTutorialCatchUpStepIndex(lessons, 9, user)).toBeUndefined();
    });

    it("runs to the last lesson once the quest is finished", () => {
      const user = { userQuests: [], questData: [] };
      expect(getTutorialCatchUpStepIndex(lessons, 0, user)).toBe(9);
    });
  });
});

describe("getTutorialCombatGuidance", () => {
  const options = (overrides: Partial<Record<string, boolean>> = {}) => [
    {
      id: "basicAttack",
      name: "Basic Attack",
      type: "basic" as const,
      range: 1,
      isUsable: overrides.basicAttack ?? true,
    },
    {
      id: "move",
      name: "Move",
      type: "basic" as const,
      range: 1,
      isUsable: overrides.move ?? true,
    },
    {
      id: "meditate",
      name: "Meditate",
      type: "basic" as const,
      range: 0,
      isUsable: true,
    },
    { id: "wait", name: "End Turn", type: "basic" as const, range: 0, isUsable: true },
    {
      id: "slash",
      name: "Sonic Slash",
      type: "jutsu" as const,
      range: 3,
      isUsable: overrides.slash ?? true,
    },
    {
      id: "shuriken",
      name: "Shuriken",
      type: "item" as const,
      range: 4,
      isUsable: overrides.shuriken ?? true,
    },
  ];

  it("waits while it is the opponent's turn", () => {
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: false,
        distanceToEnemy: 3,
        options: options(),
      }),
    ).toEqual({ kind: "wait" });
  });

  it("walks closer when nothing reaches the opponent", () => {
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 6,
        options: options(),
      }),
    ).toMatchObject({ kind: "select", actionId: "move", reason: "move" });
  });

  it("prefers the jutsu, then thrown tools, then the basic attack", () => {
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 2,
        options: options(),
      }),
    ).toMatchObject({ actionId: "slash", reason: "attack" });
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 4,
        options: options(),
      }),
    ).toMatchObject({ actionId: "shuriken" });
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 1,
        options: options({ slash: false, shuriken: false }),
      }),
    ).toMatchObject({ actionId: "basicAttack" });
  });

  it("asks for a target once the right action is selected", () => {
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 1,
        selectedActionId: "basicAttack",
        options: options(),
      }),
    ).toMatchObject({ kind: "target", actionId: "basicAttack", reason: "attack" });
  });

  it("ends the turn when nothing useful is affordable", () => {
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 1,
        options: options({
          basicAttack: false,
          slash: false,
          shuriken: false,
          move: false,
        }),
      }),
    ).toMatchObject({ kind: "select", actionId: "wait", reason: "end" });
    expect(
      getTutorialCombatGuidance({
        isPlayersTurn: true,
        distanceToEnemy: 1,
        selectedActionId: "wait",
        options: options({
          basicAttack: false,
          slash: false,
          shuriken: false,
          move: false,
        }),
      }),
    ).toMatchObject({ kind: "select", actionId: "wait", reason: "end" });
  });
});

describe("hasStruckThisRound", () => {
  it("counts any action but Move used in the round", () => {
    const actions = (used: Record<string, number>) =>
      ["move", "basicAttack", "jutsu-1", "item-1"].map((id) => ({
        id,
        lastUsedRound: used[id],
      }));
    expect(hasStruckThisRound(actions({}), 1)).toBe(false);
    expect(hasStruckThisRound(actions({ move: 1 }), 1)).toBe(false);
    expect(hasStruckThisRound(actions({ move: 1, "jutsu-1": 1 }), 1)).toBe(true);
    expect(hasStruckThisRound(actions({ "item-1": 1 }), 1)).toBe(true);
    // Recharge rounds before the fight, and an earlier round, are no strike this round.
    expect(hasStruckThisRound(actions({ "jutsu-1": -3, basicAttack: 1 }), 2)).toBe(
      false,
    );
  });
});

describe("getTutorialCombatCoaching", () => {
  const options = (overrides: Partial<Record<string, boolean>> = {}) => [
    {
      id: "basicAttack",
      name: "Basic Attack",
      type: "basic" as const,
      range: 1,
      isUsable: overrides.basicAttack ?? true,
    },
    {
      id: "move",
      name: "Move",
      type: "basic" as const,
      range: 1,
      isUsable: overrides.move ?? true,
    },
    {
      id: "meditate",
      name: "Meditate",
      type: "basic" as const,
      range: 0,
      isUsable: true,
    },
    { id: "wait", name: "End Turn", type: "basic" as const, range: 0, isUsable: true },
    {
      id: "slash",
      name: "Sonic Slash",
      type: "jutsu" as const,
      range: 3,
      isUsable: overrides.slash ?? true,
    },
  ];
  const coach = (
    distanceToEnemy: number,
    selectedActionId?: string,
    overrides?: Partial<Record<string, boolean>>,
  ) =>
    getTutorialCombatCoaching({
      isPlayersTurn: true,
      distanceToEnemy,
      actionPoints: 60,
      selectedActionId,
      options: options(overrides),
    });

  it("waits while it is the opponent's turn", () => {
    expect(
      getTutorialCombatCoaching({
        isPlayersTurn: false,
        distanceToEnemy: 2,
        actionPoints: 100,
        options: options(),
      }),
    ).toEqual({ kind: "wait" });
  });

  it("names what reaches the opponent and leaves the choice to the player", () => {
    expect(coach(2)).toEqual({
      kind: "coach",
      situation: "choose",
      distanceToEnemy: 2,
      actionPoints: 60,
      inReach: ["Sonic Slash"],
    });
    expect(coach(1)).toMatchObject({ inReach: ["Sonic Slash", "Basic Attack"] });
    expect(coach(5)).toMatchObject({ situation: "choose", inReach: [] });
  });

  it("explains a choice that cannot work instead of picking another", () => {
    expect(coach(2, "basicAttack")).toMatchObject({
      situation: "outOfReach",
      actionName: "Basic Attack",
      actionRange: 1,
    });
    expect(coach(1, "slash", { slash: false })).toMatchObject({
      situation: "unavailable",
      actionName: "Sonic Slash",
    });
  });

  it("follows the player's own choice of action", () => {
    expect(coach(2, "slash")).toMatchObject({ situation: "target" });
    expect(coach(3, "move")).toMatchObject({ situation: "move" });
    // End Turn left selected from the last turn is no sign the player is done.
    expect(coach(3, "wait")).toMatchObject({ situation: "endEarly" });
    expect(
      coach(1, "wait", { basicAttack: false, move: false, slash: false }),
    ).toMatchObject({ situation: "end" });
  });

  it("says the turn is spent once nothing but ending it is affordable", () => {
    expect(
      coach(1, undefined, { basicAttack: false, move: false, slash: false }),
    ).toMatchObject({ situation: "spent" });
  });
});

describe("practice steps on any page", () => {
  it("match every page", () => {
    expect(isTutorialPageMatch(TUTORIAL_ANY_PAGE, "/travel")).toBe(true);
    expect(isTutorialPageMatch(TUTORIAL_ANY_PAGE, "/profile/experience")).toBe(true);
  });
});

describe("getTutorialCatchUpStepIndex on Road to Genin", () => {
  const G = GENIN_QUEST_OBJECTIVES;
  const steps = [
    { objectiveId: G.exam },
    { objectiveId: G.tour, advanceOn: "questDialog" as const },
    { objectiveId: G.choose, advanceOn: "questDialog" as const },
    { objectiveId: G.join, advanceOn: "questDialog" as const },
    { objectiveId: G.report },
    { objectiveId: G.win, advanceOn: "questReward" as const },
    {},
  ];
  const activeQuest = {
    questId: TUTORIAL_GENIN_EXAM_QUEST_ID,
    completed: 0,
    endAt: null,
  };
  const withGoals = (goals: { id: string; done?: boolean; collected?: boolean }[]) => ({
    rank: "STUDENT",
    userQuests: [activeQuest],
    questData: [{ id: TUTORIAL_GENIN_EXAM_QUEST_ID, goals }],
  });

  it("waits at the exam marker until the player walks there", () => {
    expect(
      getTutorialCatchUpStepIndex(steps, 0, withGoals([{ id: G.exam }])),
    ).toBeUndefined();
  });

  it("counts whichever village the player chose", () => {
    const user = withGoals([
      { id: G.exam, done: true },
      { id: G.tour, done: true },
      { id: G.choose, done: true },
      { id: "xAiqy", done: true },
    ]);
    expect(getTutorialCatchUpStepIndex(steps, 0, user)).toBe(4);
  });

  it("holds the claim step until the quest is claimed, though winning collects itself", () => {
    const user = withGoals([
      { id: "lhFP_", done: true },
      { id: G.win, done: true, collected: true },
    ]);
    expect(getTutorialCatchUpStepIndex(steps, 4, user)).toBe(5);
    expect(getTutorialCatchUpStepIndex(steps, 5, user)).toBeUndefined();
  });

  it("treats a Genin who no longer has the quest as finished with it", () => {
    const user = { rank: "GENIN", userQuests: [], questData: [] };
    expect(getTutorialCatchUpStepIndex(steps, 0, user)).toBe(6);
  });

  it("does not skip ahead for a student who has not started the quest", () => {
    const user = { rank: "STUDENT", userQuests: [], questData: [] };
    expect(getTutorialCatchUpStepIndex(steps, 0, user)).toBeUndefined();
  });
});

describe("getTutorialObjectiveSector", () => {
  const [akasumi, shirohana] = GENIN_QUEST_OBJECTIVES.report;
  const geninQuest = {
    id: TUTORIAL_GENIN_EXAM_QUEST_ID,
    consecutiveObjectives: true,
    content: {
      objectives: [
        {
          id: "join",
          task: "dialog",
          nextObjectiveId: [
            { text: "Akasumi", nextObjectiveId: akasumi },
            { text: "Shirohana", nextObjectiveId: shirohana },
          ],
        },
        { id: akasumi, task: "move_to_location", sector: 1335 },
        { id: shirohana, task: "move_to_location", sector: 724 },
      ],
    },
  };
  const step = {
    relatedValue: TUTORIAL_GENIN_EXAM_QUEST_ID,
    objectiveId: GENIN_QUEST_OBJECTIVES.report,
  };
  const geninUser = (goals: Record<string, unknown>[]) =>
    ({
      userQuests: [
        { questId: TUTORIAL_GENIN_EXAM_QUEST_ID, endAt: null, quest: geninQuest },
      ],
      questData: [{ id: TUTORIAL_GENIN_EXAM_QUEST_ID, goals }],
    }) as unknown as Parameters<typeof getTutorialObjectiveSector>[1];

  it("returns the sector of the branch the player chose", () => {
    const user = geninUser([
      { id: "join", done: true, selectedNextObjectiveId: akasumi },
      { id: akasumi, done: false },
      { id: shirohana, done: false },
    ]);
    expect(getTutorialObjectiveSector(step, user)).toBe(1335);
  });
  it("prefers the sector the tracker instantiated", () => {
    const user = geninUser([
      { id: "join", done: true, selectedNextObjectiveId: akasumi },
      { id: akasumi, done: false, sector: 1400 },
    ]);
    expect(getTutorialObjectiveSector(step, user)).toBe(1400);
  });
  it("returns null when the active objective is not one the step names", () => {
    const user = geninUser([{ id: "join", done: false }]);
    expect(getTutorialObjectiveSector(step, user)).toBeNull();
    expect(getTutorialObjectiveSector({ relatedValue: 1335 }, user)).toBeNull();
  });

  describe("getTutorialTripPhase", () => {
    const reporting = geninUser([
      { id: "join", done: true, selectedNextObjectiveId: akasumi },
      { id: akasumi, done: false },
    ]);
    it("follows a trip to the objective's sector until the player stands in it", () => {
      expect(getTutorialTripPhase(step, { ...reporting, sector: 222 })).toBeUndefined();
      expect(
        getTutorialTripPhase(step, { ...reporting, sector: 222, status: "TRAVEL" }),
      ).toBe("travelling");
      expect(
        getTutorialTripPhase(step, { ...reporting, sector: 1335, status: "AWAKE" }),
      ).toBe("arrived");
    });
    it("goes to a travel step's own sector", () => {
      const trip = { advanceOn: "travelArrive" as const, relatedValue: 227 };
      expect(getTutorialTripPhase(trip, { sector: 227 })).toBe("arrived");
      expect(getTutorialTripPhase(trip, { sector: 12, status: "TRAVEL" })).toBe(
        "travelling",
      );
    });
    it("has nothing to say for a step without a destination", () => {
      expect(
        getTutorialTripPhase({ relatedValue: "quest" }, { status: "TRAVEL" }),
      ).toBeUndefined();
      expect(getTutorialTripPhase(undefined, { status: "TRAVEL" })).toBeUndefined();
    });
  });
});

describe("getTutorialStrandedBattleStepId", () => {
  const O = STARTER_QUEST_OBJECTIVES;
  const activeQuest = { questId: TUTORIAL_STARTER_QUEST_ID, completed: 0, endAt: null };
  // Same shape as the combat chapter and the pup fight in TUTORIAL_STEPS.
  const outcomes = {
    onCombatWin: "combat-claim-reward",
    onCombatLoss: "arena-enter",
  };
  const steps = [
    { id: "arena-building", page: "/village" },
    { id: "arena-enter", page: "/battlearena" },
    { id: "combat-battlefield", page: "/combat", ...outcomes },
    { id: "combat-turns", page: "/combat", ...outcomes },
    { id: "combat-fight", page: "/combat", ...outcomes },
    { id: "combat-claim-reward", page: "/profile", objectiveId: O.arena },
    {
      id: TUTORIAL_CAPTURE_STEP_ID,
      page: "/travel",
      objectiveId: O.pup,
      onCombatWin: "mission-claim-pup",
      onCombatLoss: TUTORIAL_CAPTURE_TRAVEL_STEP_ID,
    },
    { id: "mission-claim-pup", page: "/travel", objectiveId: O.pup },
  ];
  const battleIndex = 4;
  const awake = (goals: { id: string; done?: boolean; collected?: boolean }[]) => ({
    status: "AWAKE",
    battleId: null,
    userQuests: [activeQuest],
    questData: [{ id: TUTORIAL_STARTER_QUEST_ID, goals }],
  });
  const accepted = { id: O.accept, done: true, collected: true };

  it("sends a player whose fight ended elsewhere back to the arena", () => {
    for (const index of [2, 3, 4]) {
      expect(
        getTutorialStrandedBattleStepId(
          steps,
          index,
          awake([accepted, { id: O.arena }]),
          "/profile",
        ),
      ).toBe("arena-enter");
    }
  });

  it("moves on to the reward when the arena fight was won while away", () => {
    expect(
      getTutorialStrandedBattleStepId(
        steps,
        battleIndex,
        awake([accepted, { id: O.arena, done: true }]),
        "/village",
      ),
    ).toBe("combat-claim-reward");
  });

  it("leaves a running fight, the battle page and the hospital alone", () => {
    const user = awake([accepted, { id: O.arena }]);
    const inBattle = { ...user, status: "BATTLE", battleId: "battle-1" };
    expect(
      getTutorialStrandedBattleStepId(steps, battleIndex, inBattle, "/profile"),
    ).toBeUndefined();
    expect(
      getTutorialStrandedBattleStepId(steps, battleIndex, user, "/combat"),
    ).toBeUndefined();
    const hospitalized = { ...user, status: "HOSPITALIZED" };
    expect(
      getTutorialStrandedBattleStepId(steps, battleIndex, hospitalized, "/hospital"),
    ).toBeUndefined();
  });

  it("treats a stale battle status without a battle as over", () => {
    const user = { ...awake([accepted, { id: O.arena }]), status: "BATTLE" };
    expect(getTutorialStrandedBattleStepId(steps, battleIndex, user, "/profile")).toBe(
      "arena-enter",
    );
  });

  it("waits for user and quest data", () => {
    expect(
      getTutorialStrandedBattleStepId(steps, battleIndex, undefined, "/profile"),
    ).toBeUndefined();
    const loading = { status: "AWAKE", battleId: null, userQuests: null };
    expect(
      getTutorialStrandedBattleStepId(steps, battleIndex, loading, "/profile"),
    ).toBeUndefined();
  });

  it("judges the proctor fight by the Genin exam, not the finished starter quest", () => {
    const G = GENIN_QUEST_OBJECTIVES;
    const examSteps = [
      {
        id: "exam-proctor",
        page: "/combat",
        objectiveId: G.proctor,
        onCombatWin: "exam-tour",
        onCombatLoss: "exam-proctor-retry",
      },
      { id: "exam-proctor-retry", page: "/travel", objectiveId: G.proctor },
      { id: "exam-tour", page: "/travel", objectiveId: G.tour },
    ];
    const onExam = (proctorDone: boolean) => ({
      status: "AWAKE",
      battleId: null,
      rank: "STUDENT",
      userQuests: [
        { questId: TUTORIAL_STARTER_QUEST_ID, completed: 1, endAt: new Date() },
        { questId: TUTORIAL_GENIN_EXAM_QUEST_ID, completed: 0, endAt: null },
      ],
      questData: [
        {
          id: TUTORIAL_GENIN_EXAM_QUEST_ID,
          goals: [{ id: G.proctor, done: proctorDone }],
        },
      ],
    });
    expect(
      getTutorialStrandedBattleStepId(examSteps, 0, onExam(false), "/travel"),
    ).toBe("exam-proctor-retry");
    expect(getTutorialStrandedBattleStepId(examSteps, 0, onExam(true), "/travel")).toBe(
      "exam-tour",
    );
  });

  it("only applies to lessons that live on the battle page", () => {
    const user = awake([accepted, { id: O.arena }]);
    // The walk to the pup fights on the travel map; being away from /combat is normal there.
    const pupIndex = 6;
    expect(
      getTutorialStrandedBattleStepId(steps, pupIndex, user, "/travel"),
    ).toBeUndefined();
    expect(getTutorialStrandedBattleStepId(steps, 0, user, "/village")).toBeUndefined();
  });
});

// Assistant suites replace the steps module, and Bun keeps module mocks across files.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const {
  TUTORIAL_STEPS,
  TUTORIAL_LAST_TRAVEL_LESSON,
  isTutorialTeachingTravel,
  lessonReadingSeconds,
} = (await import(realStepsPath)) as typeof TutorialSteps;

describe("isTutorialTeachingTravel", () => {
  it("ends with the trip home to report for duty", () => {
    expect(TUTORIAL_STEPS[TUTORIAL_LAST_TRAVEL_LESSON]?.id).toBe("exam-report");
    // No later lesson walks the player anywhere.
    expect(
      TUTORIAL_STEPS.slice(TUTORIAL_LAST_TRAVEL_LESSON + 1).some(
        (step) => step.autoTravelLabel || step.onArrival,
      ),
    ).toBe(false);
  });

  it("holds while a trip is still to be taught", () => {
    expect(isTutorialTeachingTravel({ tutorialOn: true, tutorialStep: 0 })).toBe(true);
    expect(
      isTutorialTeachingTravel({
        tutorialOn: true,
        tutorialStep: TUTORIAL_LAST_TRAVEL_LESSON,
      }),
    ).toBe(true);
  });

  it("lets go on the closing lessons, after the tutorial and without it", () => {
    expect(
      isTutorialTeachingTravel({
        tutorialOn: true,
        tutorialStep: TUTORIAL_LAST_TRAVEL_LESSON + 1,
      }),
    ).toBe(false);
    // Players who claimed the streak but never pressed Finish stay on the last lesson.
    expect(
      isTutorialTeachingTravel({
        tutorialOn: true,
        tutorialStep: TUTORIAL_STEPS.length - 1,
      }),
    ).toBe(false);
    expect(
      isTutorialTeachingTravel({
        tutorialOn: true,
        tutorialStep: TUTORIAL_STEPS_COUNT,
      }),
    ).toBe(false);
    expect(isTutorialTeachingTravel({ tutorialOn: false, tutorialStep: 0 })).toBe(
      false,
    );
    expect(isTutorialTeachingTravel(null)).toBe(false);
  });
});

describe("lessonReadingSeconds", () => {
  it("counts the words of text and element descriptions, ignoring markup", () => {
    expect(
      lessonReadingSeconds({
        description: "Open the <b>Global</b> tab.",
        action: "Go.",
      }),
    ).toBeCloseTo(5 * 0.3);
    const step = TUTORIAL_STEPS.find((entry) => entry.id === "mission-find-pup")!;
    expect(typeof step.description).not.toBe("string");
    // Count the courier’s name inside the emphasis along with the action.
    expect(lessonReadingSeconds(step)).toBeCloseTo(18 * 0.3);
  });

  it("offers a lesson's own button before the stuck step's skip", () => {
    for (const step of TUTORIAL_STEPS.filter(
      (entry) => entry.teachOnPage || entry.questsTab,
    )) {
      expect(lessonReadingSeconds(step) + 10).toBeLessThan(60);
    }
  });
});

describe("map conversation objectives", () => {
  const step = (id: string) => TUTORIAL_STEPS.find((entry) => entry.id === id);

  it("lets a lesson's conversation on the map stand for its objective's marker", () => {
    expect(getMapConversationObjectiveIds(step("exam-joined"))).toEqual(
      GENIN_QUEST_OBJECTIVES.join,
    );
    expect(getMapConversationObjectiveIds(step("exam-tour"))).toEqual([
      GENIN_QUEST_OBJECTIVES.tour,
    ]);
  });

  it("keeps the marker of a fight, a page lesson and no lesson", () => {
    expect(getMapConversationObjectiveIds(step("exam-proctor-retry"))).toEqual([]);
    expect(getMapConversationObjectiveIds(step("genin-debrief"))).toEqual([]);
    expect(getMapConversationObjectiveIds(undefined)).toEqual([]);
  });
});

describe("lessons that hold the player back", () => {
  const step = (id: string) => TUTORIAL_STEPS.find((entry) => entry.id === id)!;

  it("holds back every jutsu but the lesson's own while the first jutsu is taught", () => {
    const pick = step("tools-train-jutsu");
    expect(isJutsuAheadOfLesson(pick, "another-jutsu")).toBe(true);
    expect(isJutsuAheadOfLesson(pick, TUTORIAL_JUTSU_ID)).toBe(false);
    expect(isJutsuAheadOfLesson(step("tools-jutsu-check"), "another-jutsu")).toBe(
      false,
    );
  });

  it("keeps a trials conversation for the lesson that tells it", () => {
    const ahead = (lesson: string, objectiveId: string, tutorialActive = true) =>
      isDialogAheadOfLesson({
        tutorialActive,
        questId: TUTORIAL_STARTER_QUEST_ID,
        objectiveId,
        lessonStep: step(lesson),
      });
    // Handing over the pup belongs to the sanctuary, not the trip there.
    expect(ahead("bond-travel-wake", STARTER_QUEST_OBJECTIVES.sanctuary)).toBe(true);
    expect(ahead("bond-return-pup", STARTER_QUEST_OBJECTIVES.sanctuary)).toBe(false);
    // The academy's answers are given in the logbook at their own lessons.
    expect(ahead("academy-accept-trials", STARTER_QUEST_OBJECTIVES.accept)).toBe(false);
    expect(ahead("bond-travel-wake", STARTER_QUEST_OBJECTIVES.sanctuary, false)).toBe(
      false,
    );
    expect(
      isDialogAheadOfLesson({
        tutorialActive: true,
        questId: "another-quest",
        objectiveId: STARTER_QUEST_OBJECTIVES.sanctuary,
        lessonStep: step("bond-travel-wake"),
      }),
    ).toBe(false);
  });
});

describe("getTutorialFightNudge", () => {
  const options = [
    {
      id: "basicAttack",
      name: "Basic Attack",
      type: "basic" as const,
      range: 1,
      isUsable: true,
    },
    {
      id: "meditate",
      name: "Meditate",
      type: "basic" as const,
      range: 0,
      isUsable: true,
    },
    {
      id: "move",
      name: "Move",
      type: "basic" as const,
      range: 1,
      isUsable: false,
    },
    {
      id: "slash",
      name: "Sonic Slash",
      type: "jutsu" as const,
      range: 3,
      isUsable: false,
      isRecharging: true,
    },
    { id: "wait", name: "End Turn", type: "basic" as const, range: 0, isUsable: true },
  ];
  const nudge = (
    press: Parameters<typeof getTutorialFightNudge>[0]["press"],
    pointsAt?: Parameters<typeof getTutorialFightNudge>[0]["pointsAt"],
    isPlayersTurn = true,
  ) =>
    getTutorialFightNudge({
      press,
      pointsAt,
      isPlayersTurn,
      distanceToEnemy: 1,
      options,
    });
  const basicAttack = { kind: "action", actionId: "basicAttack" } as const;

  it("names the pressed action when the lesson asks for another one", () => {
    expect(nudge({ kind: "action", actionId: "meditate" }, basicAttack)).toBe(
      "Not Meditate yet.",
    );
    expect(nudge({ kind: "action", actionId: "meditate" }, { kind: "tile" })).toBe(
      "Not Meditate yet.",
    );
  });

  it("stays quiet for the action the lesson asks for", () => {
    expect(nudge(basicAttack, basicAttack)).toBeUndefined();
  });

  it("accepts an alternative attack whenever the lesson lets it target the opponent", () => {
    const available = options.map((option) => ({ ...option, isUsable: true }));
    for (const distanceToEnemy of [1, 2]) {
      const info = { isPlayersTurn: true, distanceToEnemy, options: available };
      const guidance = getTutorialCombatGuidance(info);
      expect(guidance).toMatchObject({ kind: "select", actionId: "slash" });
      const accepted = distanceToEnemy === 1;
      const selected = getTutorialCombatGuidance({
        ...info,
        selectedActionId: "basicAttack",
      });
      expect(selected.kind === "target").toBe(accepted);
      for (const pointsAt of [
        { kind: "action", actionId: "slash" } as const,
        { kind: "tile" } as const,
      ]) {
        expect(getTutorialFightNudge({ ...info, press: basicAttack, pointsAt })).toBe(
          accepted
            ? undefined
            : "Basic Attack reaches 1 tile, but your opponent is 2 tiles away.",
        );
      }
    }
  });

  it("explains why an action cannot be used, on any turn the player has", () => {
    expect(nudge({ kind: "action", actionId: "move" }, basicAttack)).toBe(
      "Move needs more Action Points than you have left.",
    );
    expect(nudge({ kind: "action", actionId: "slash" })).toBe(
      "Sonic Slash is still recharging.",
    );
  });

  it("leaves a free choice on a coached turn and End Turn alone", () => {
    expect(nudge({ kind: "action", actionId: "meditate" })).toBeUndefined();
    expect(nudge({ kind: "action", actionId: "wait" }, basicAttack)).toBeUndefined();
  });

  it("answers the action-point bar and the field", () => {
    expect(nudge({ kind: "actionPoints" }, basicAttack)).toBe(
      "That bar only counts your Action Points.",
    );
    expect(nudge({ kind: "field" }, basicAttack)).toBe("Not the field yet.");
    expect(nudge({ kind: "field" }, { kind: "tile" })).toBeUndefined();
    expect(nudge({ kind: "field" })).toBeUndefined();
  });

  it("asks the player to wait during the opponent's turn", () => {
    const wait = "Your opponent is acting: wait for your turn.";
    expect(nudge(basicAttack, undefined, false)).toBe(wait);
    expect(nudge({ kind: "actionPoints" }, undefined, false)).toBe(wait);
    expect(nudge({ kind: "field" }, undefined, false)).toBeUndefined();
  });

  it("answers a strike out of reach with its reach and the opponent's distance", () => {
    const far = (press: Parameters<typeof nudge>[0], selectedActionId?: string) =>
      getTutorialFightNudge({
        press,
        pointsAt: { kind: "action", actionId: "move" },
        isPlayersTurn: true,
        distanceToEnemy: 2,
        options,
        selectedActionId,
      });
    const reach = "Basic Attack reaches 1 tile, but your opponent is 2 tiles away.";
    expect(far(basicAttack)).toBe(reach);
    expect(far({ kind: "field" }, "basicAttack")).toBe(reach);
    expect(far({ kind: "field" })).toBe("Not the field yet.");
    // Meditate reaches no opponent, so the field is simply not the lesson's control.
    expect(far({ kind: "field" }, "meditate")).toBe("Not the field yet.");
    expect(far({ kind: "action", actionId: "meditate" })).toBe("Not Meditate yet.");
  });

  it("names the reach on a field tap while the lesson points at a tile", () => {
    const tapped = (distanceToEnemy: number) =>
      getTutorialFightNudge({
        press: { kind: "field" },
        pointsAt: { kind: "tile" },
        isPlayersTurn: true,
        distanceToEnemy,
        options,
        selectedActionId: "basicAttack",
      });
    expect(tapped(3)).toBe(
      "Basic Attack reaches 1 tile, but your opponent is 3 tiles away.",
    );
    expect(tapped(1)).toBeUndefined();
  });

  it("leaves a coached turn's field tap to the coaching", () => {
    expect(
      getTutorialFightNudge({
        press: { kind: "field" },
        isPlayersTurn: true,
        distanceToEnemy: 2,
        options,
        selectedActionId: "basicAttack",
      }),
    ).toBeUndefined();
  });

  it("answers only a strike out of reach before the guided turn", () => {
    const intro = (
      press: Parameters<typeof nudge>[0],
      selectedActionId?: string,
      distanceToEnemy = 2,
      isPlayersTurn = true,
    ) =>
      getTutorialFightNudge({
        press,
        isPlayersTurn,
        distanceToEnemy,
        options,
        selectedActionId,
        isIntro: true,
      });
    expect(intro({ kind: "field" }, "basicAttack")).toBe(
      "Basic Attack reaches 1 tile, but your opponent is 2 tiles away. Move closer first.",
    );
    expect(intro({ kind: "field" }, "basicAttack", 1)).toBeUndefined();
    expect(intro({ kind: "field" }, "basicAttack", 2, false)).toBeUndefined();
    expect(intro({ kind: "field" }, "meditate")).toBeUndefined();
    expect(intro({ kind: "field" })).toBeUndefined();
    expect(intro(basicAttack)).toBeUndefined();
    expect(intro({ kind: "action", actionId: "move" })).toBeUndefined();
    expect(intro({ kind: "actionPoints" }, "basicAttack")).toBeUndefined();
  });

  it("ignores an action the fight does not offer", () => {
    expect(nudge({ kind: "action", actionId: "unknown" }, basicAttack)).toBeUndefined();
  });
});

describe("Road to Genin map scenes", () => {
  const { choose, report, win, proctor } = GENIN_QUEST_OBJECTIVES;
  const questId = TUTORIAL_GENIN_EXAM_QUEST_ID;
  const student = (sector: number, objectives: object[], goals: object[]) =>
    ({
      userId: "student",
      tutorialOn: false,
      status: "AWAKE",
      sector,
      userQuests: [
        {
          id: "exam",
          questId,
          completed: 0,
          quest: {
            consecutiveObjectives: true,
            content: { objectives, reward: { reward_rank: "GENIN" } },
          },
        },
      ],
      questData: [{ id: questId, goals }],
    }) as unknown as Parameters<typeof getTrialsMapScene>[0];

  it("recognizes the proctor victory in a masked quest result without exposing its source", () => {
    const battle = makeCompleteBattle({
      battleType: "QUEST",
      usersState: [
        makeBattleUser("student"),
        makeBattleUser("clone", { isAi: true, controllerId: BLACKSTEEL_PROCTOR_AI_ID }),
      ],
      extraState: { questBattleSource: { questId, objectiveId: proctor } },
    });
    const result = maskBattle(battle, "student");
    expect(result.extraState).not.toHaveProperty("questBattleSource");
    expect(isGeninExamVictory(result, "Won", [questId])).toBe(true);
    expect(isGeninExamVictory(result, "Won", [TUTORIAL_STARTER_QUEST_ID])).toBe(false);
    expect(isGeninExamVictory(result, "Lost", [questId])).toBe(false);
    expect(
      isGeninExamVictory({ ...result, battleType: "ARENA" }, "Won", [questId]),
    ).toBe(false);
    for (const foe of [
      { isAi: true, controllerId: BLACKSTEEL_DOUBLE_AI_ID },
      { isAi: false, controllerId: BLACKSTEEL_PROCTOR_AI_ID },
    ])
      expect(
        isGeninExamVictory({ ...result, usersState: [foe] }, "Won", [questId]),
      ).toBe(false);
  });

  it("offers a rematch only after a loss and recovery", () => {
    const awake = (recentlyDied: boolean) =>
      student(
        222,
        [{ id: proctor, task: "start_battle" }],
        [{ id: proctor, done: false, recentlyDied }],
      );
    expect(getTrialsMapScene(awake(false), 222)).toBeUndefined();
    const retry = awake(true);
    expect(getTrialsMapScene(retry, 222)?.id).toBe("exam-proctor-retry");
    expect(
      getTrialsMapScene({ ...retry, status: "HOSPITALIZED" }, 222),
    ).toBeUndefined();
    expect(
      getTrialsMapScene({ ...retry, tutorialOn: true }, 222, "exam-proctor"),
    ).toBeUndefined();
    expect(getTrialsMapScene({ ...retry, userQuests: [] }, 222)).toBeUndefined();
    expect(getTrialsMapScene({ ...retry, questData: [] }, 222)).toBeUndefined();
  });

  it("keeps the first test on Wake but lets a recovered student finish the interview at home", () => {
    const { exam, tour, join } = GENIN_QUEST_OBJECTIVES;
    for (const tutorialOn of [true, false]) {
      const sector = TUTORIAL_HOME_SECTOR;
      const home = student(
        sector,
        [
          {
            id: exam,
            task: "move_to_location",
            sector: 222,
            longitude: 13,
            latitude: 8,
          },
        ],
        [{ id: exam, done: false }],
      );
      expect(
        getTrialsMapScene({ ...home, tutorialOn }, sector, "exam-walk"),
      ).toBeUndefined();
      for (const [id, lesson] of [
        [proctor, "exam-proctor-retry"],
        [tour, "exam-tour"],
        [choose, "exam-choose"],
        [join[0], "exam-joined"],
      ] as const) {
        const recovered = student(
          sector,
          [{ id, task: id === proctor ? "start_battle" : "dialog" }],
          [{ id, done: false, recentlyDied: id === proctor }],
        );
        expect(
          getTrialsMapScene({ ...recovered, tutorialOn }, sector, lesson)?.id,
        ).toBe(lesson);
      }
    }
  });

  it("uses only the selected home even when every report has a saved location", () => {
    const hall = { longitude: 16, latitude: 12 };
    const villages = [724, 177, 1335, 1538, 1490];
    const objectives = [
      {
        id: choose,
        task: "dialog",
        nextObjectiveId: report.map((id) => ({ text: id, nextObjectiveId: id })),
      },
      ...report.map((id) => ({ id, task: "move_to_location", nextObjectiveId: win })),
      { id: win, task: "win_quest" },
    ];
    for (const [i, sector] of villages.entries()) {
      const selected = report[i];
      const arrived = student(sector, objectives, [
        { id: choose, done: true, selectedNextObjectiveId: selected },
        ...report.map((id, index) => ({
          id,
          sector: villages[index],
          ...hall,
          done: id === selected,
          selectedNextObjectiveId: id === selected ? win : undefined,
        })),
        { id: win, done: true },
      ]);
      expect(getTrialsMapScene(arrived, sector)).toMatchObject({
        id: "exam-claim",
        report: { id: selected, marker: { x: 16, y: 12 } },
      });
      const other = sector === 724 ? 177 : 724;
      expect(getTrialsMapScene({ ...arrived, sector: other }, other)).toBeUndefined();
      expect(
        getTrialsMapScene({ ...arrived, tutorialOn: true }, sector, "exam-report"),
      ).toBeUndefined();
      const completed = arrived.userQuests.map((row) => ({ ...row, completed: 1 }));
      expect(
        getTrialsMapScene({ ...arrived, userQuests: completed }, sector),
      ).toBeUndefined();
    }
  });
});
