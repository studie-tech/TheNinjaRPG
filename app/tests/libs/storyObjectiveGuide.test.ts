import { describe, expect, it } from "bun:test";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import { getObjectiveActionGuide } from "@/libs/objectives";
import {
  getStoryGuideDepth,
  getStoryLevelGuide,
  getStoryObjectiveFocus,
  getStoryObjectiveGuide,
} from "@/libs/storyObjectiveGuide";
import { getTutorialWay } from "@/libs/tutorialWay";
import type { QuestTrackerType } from "@/validators/objectives";

const CHAPTER = "chapter-8";
const MISSION = "mission-gate";

const quest = (
  id: string,
  questType: string,
  objectives: { id: string; task: string; value?: number; description?: string }[],
) =>
  ({
    id,
    name: id === MISSION ? "The Broken Gate" : "Chapter 8: The Ledger",
    questType,
    consecutiveObjectives: true,
    content: {
      objectives: objectives.map((objective, index) => ({
        ...objective,
        nextObjectiveId: objectives[index + 1]?.id,
      })),
    },
  }) as unknown as Quest;

const chapter = quest(CHAPTER, "starter", [
  { id: "d1", task: "dialog" },
  { id: "c2", task: "d_missions_total", value: 2, description: "Do 2 missions." },
  { id: "c3", task: "bank_deposit", value: 1 },
]);
const mission = quest(MISSION, "mission", [
  { id: "e1", task: "move_to_location" },
  { id: "e2", task: "move_to_location" },
]);

const tracker = (id: string, goals: { id: string; done?: boolean; value?: number }[]) =>
  ({
    id,
    goals: goals.map((goal) => ({ done: false, value: 0, collected: false, ...goal })),
  }) as unknown as QuestTrackerType;

const user = (
  quests: Quest[],
  trackers: QuestTrackerType[],
): Parameters<typeof getStoryObjectiveFocus>[0] => ({
  userQuests: quests.map((q) => ({ questId: q.id, endAt: null, quest: q })),
  questData: trackers,
});

describe("getStoryObjectiveFocus", () => {
  it("names the required offense classification in jutsu guidance", () => {
    const objective = {
      id: "learn",
      task: "jutsus_mastered",
      offenseClassification: "Bukijutsu",
    };
    const focus = getStoryObjectiveFocus(
      user([quest(CHAPTER, "starter", [objective])], [tracker(CHAPTER, [])]),
      CHAPTER,
    );
    expect(focus?.guide?.how).toContain("Bukijutsu");
    expect(focus?.guide?.action).toContain("Bukijutsu");
    expect(focus?.guide?.page).toBe("/traininggrounds");
  });

  it("guides element discovery through the profile menu to the Character tab", () => {
    const guide = getStoryObjectiveGuide("roll_element");
    expect(guide?.page).toBe(getObjectiveActionGuide({ task: "roll_element" })?.href);
    expect(guide?.targets).toEqual(["tutorial-Character"]);
    expect(guide?.how).toContain("finish your Genin exam first");
    expect(
      getTutorialWay({
        page: guide!.page,
        pathname: "/blackmarket",
        sector: 177,
        village: { name: "Horizon", sector: 177 },
        hasUnassignedExperience: false,
      }),
    ).toMatchObject({ elementIds: ["tutorial-profile"], href: "/profile" });
  });

  it("teaches the chapter's current objective with its count", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter],
        [
          tracker(CHAPTER, [
            { id: "d1", done: true },
            { id: "c2", value: 1 },
          ]),
        ],
      ),
      CHAPTER,
    );
    expect(focus).toMatchObject({
      questId: CHAPTER,
      objective: { id: "c2", task: "d_missions_total", description: "Do 2 missions." },
      progress: { value: 1, target: 2 },
      guide: { page: "/missionhall" },
    });
    expect(focus?.countsFor).toBeUndefined();
  });

  it("follows a running mission that counts towards the chapter", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter, mission],
        [
          tracker(CHAPTER, [
            { id: "d1", done: true },
            { id: "c2", value: 1 },
          ]),
          tracker(MISSION, [{ id: "e1", done: true }]),
        ],
      ),
      CHAPTER,
    );
    expect(focus).toMatchObject({
      questId: MISSION,
      questName: "The Broken Gate",
      objective: { id: "e2", task: "move_to_location" },
      guide: { page: "/travel", targets: ["tutorial-objective-marker"] },
      countsFor: { objective: { id: "c2" }, progress: { value: 1, target: 2 } },
    });
  });

  it("leaves a finished mission to its claim", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter, mission],
        [
          tracker(CHAPTER, [{ id: "d1", done: true }]),
          tracker(MISSION, [
            { id: "e1", done: true },
            { id: "e2", done: true },
          ]),
        ],
      ),
      CHAPTER,
    );
    expect(focus).toMatchObject({
      questId: MISSION,
      isClaimable: true,
      guide: undefined,
    });
  });

  it("ignores a running mission once the chapter has moved past missions", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter, mission],
        [
          tracker(CHAPTER, [
            { id: "d1", done: true },
            { id: "c2", done: true, value: 2 },
          ]),
          tracker(MISSION, []),
        ],
      ),
      CHAPTER,
    );
    expect(focus).toMatchObject({ questId: CHAPTER, objective: { id: "c3" } });
  });

  it("has no guide for a dialog, which is answered where it is told", () => {
    const focus = getStoryObjectiveFocus(
      user([chapter], [tracker(CHAPTER, [])]),
      CHAPTER,
    );
    expect(focus).toMatchObject({ objective: { id: "d1" }, guide: undefined });
    expect(getStoryObjectiveGuide("dialog")).toBeUndefined();
  });
});

describe("getStoryGuideDepth", () => {
  it("fades from a full lesson to the objective alone", () => {
    expect(getStoryGuideDepth("G3")).toEqual({
      explains: true,
      linksPage: false,
      points: "full",
    });
    expect(getStoryGuideDepth("G2")).toEqual({
      explains: true,
      linksPage: true,
      points: "light",
    });
    expect(getStoryGuideDepth("G1")).toEqual({
      explains: true,
      linksPage: false,
      points: undefined,
    });
    expect(getStoryGuideDepth("G0")).toEqual({
      explains: false,
      linksPage: false,
      points: undefined,
    });
  });
});

describe("getStoryLevelGuide", () => {
  const [ledger] = BLACKSTEEL_CHAPTERS;
  const assign = { kind: "assignXp" as const, experience: 17_500, chapter: ledger };
  const level = { kind: "levelUp" as const, level: 6, chapter: ledger };

  it("points at Assign XP, then at the choices on the experience page", () => {
    const away = getStoryLevelGuide(assign, "/academy");
    expect(away?.targets).toEqual([
      "tutorial-open-notifications",
      "tutorial-unassigned-stats",
    ]);
    expect(away?.getAction("tutorial-open-notifications")).toBe("Open Notifications.");
    expect(away?.way?.isInGameMenu).toBe(true);
    expect(away?.getAction("tutorial-unassigned-stats")).toBe("Tap Assign XP.");
    const there = getStoryLevelGuide(assign, "/profile/experience");
    expect(there?.way).toBeUndefined();
    expect(there?.targets).toContain("tutorial-specialization-options");
    expect(there?.getAction(undefined)).toBe(
      "Tap Mind, Body, Resolve or Tactics, then Assign.",
    );
    expect(there?.getAction("tutorial-specialization-assign-tactics")).toBe(
      "Tap Assign, or tap another path to compare.",
    );
  });

  it("points at the page's own Level up and its confirmation, or the way to the profile", () => {
    const there = getStoryLevelGuide(level, "/profile/experience");
    expect(there?.targets.slice(0, 2)).toEqual([
      "tutorial-level-up-modal-proceed",
      "tutorial-level-up-experience",
    ]);
    expect(there?.getAction("tutorial-level-up-experience")).toBe("Tap Level up!");
    expect(there?.getAction("tutorial-level-up-modal-proceed")).toBe(
      "Tap Awesome! to level up.",
    );
    const onProfile = getStoryLevelGuide(level, "/profile");
    expect(onProfile?.targets).toEqual([
      "tutorial-level-up-modal-proceed",
      "tutorial-level-up-experience",
      "tutorial-level-up-btn",
      "tutorial-level-up-dashboard",
      "tutorial-Character",
    ]);
    expect(onProfile?.getAction("tutorial-Character")).toBe("Open the Character tab.");
    const away = getStoryLevelGuide(level, "/village");
    expect(away?.targets).toContain("tutorial-profile");
    expect(away?.getAction("tutorial-profile")).toBe("Tap Profile in the main menu.");
  });

  it("leaves every other dock item, and a level with no chapter behind it, alone", () => {
    expect(getStoryLevelGuide(null, "/village")).toBeUndefined();
    expect(getStoryLevelGuide({ kind: "exam" }, "/village")).toBeUndefined();
    expect(
      getStoryLevelGuide({ kind: "levelUp", level: 9 }, "/village"),
    ).toBeUndefined();
  });
});
