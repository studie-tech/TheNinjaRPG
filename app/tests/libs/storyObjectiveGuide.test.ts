import { describe, expect, it } from "bun:test";
import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import { CS_DAILY_SECONDS } from "@/libs/chakraStorm/content";
import { getObjectiveActionGuide } from "@/libs/objectives";
import {
  getStoryGuideDepth,
  getStoryGuides,
  getStoryLevelGuide,
  getStoryObjectiveFocus,
  getStoryObjectiveGuide,
} from "@/libs/storyObjectiveGuide";
import { getTutorialWay } from "@/libs/tutorialWay";
import type { QuestTrackerType } from "@/validators/objectives";

const CHAPTER = "chapter-8";
const ERRAND = "errand-gate";

const quest = (
  id: string,
  questType: string,
  objectives: { id: string; task: string; value?: number; description?: string }[],
) =>
  ({
    id,
    name: id === ERRAND ? "The Broken Gate" : "Chapter 8: The Ledger",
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
  { id: "c1", task: "errands_total", value: 1 },
  { id: "c3", task: "bank_deposit", value: 1 },
]);
const errand = quest(ERRAND, "errand", [
  { id: "e1", task: "move_to_location" },
  { id: "e2", task: "move_to_location" },
]);

const tracker = (
  id: string,
  goals: {
    id: string;
    done?: boolean;
    value?: number;
    selectedNextObjectiveId?: string;
  }[],
) =>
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
  it("offers a claim after skipping an optional Tavern message on the selected route", () => {
    const story = quest(CHAPTER, "starter", [
      { id: "d4", task: "dialog" },
      { id: "c4", task: "send_message" },
      { id: "d5", task: "dialog" },
      { id: "win", task: "win_quest" },
    ]);
    Object.assign(story.content.objectives[0]!, {
      nextObjectiveId: [
        { text: "Send", nextObjectiveId: "c4" },
        { text: "Skip", nextObjectiveId: "d5" },
      ],
    });
    const saved = tracker(CHAPTER, [
      { id: "d4", done: true, selectedNextObjectiveId: "d5" },
      { id: "c4" },
      { id: "d5", done: true, selectedNextObjectiveId: "win" },
      { id: "win", done: true },
    ]);
    const profile = user([story], [saved]);
    expect(getStoryObjectiveFocus(structuredClone(profile), CHAPTER)).toMatchObject({
      isClaimable: true,
      guide: undefined,
    });
    saved.goals[0]!.selectedNextObjectiveId = "c4";
    expect(getStoryObjectiveFocus(profile, CHAPTER)?.guide).toMatchObject({
      page: "/tavern",
      targets: ["tutorial-conversation-composer"],
    });
    profile.userQuests![0]!.completed = 1;
    expect(getStoryObjectiveFocus(profile, CHAPTER)).toBeUndefined();
  });

  it("teaches outlaws how to find errands without suggesting a crime as a village mission", () => {
    const profile = {
      ...user(
        [chapter],
        [tracker(CHAPTER, [{ id: "d1", done: true, selectedNextObjectiveId: "c1" }])],
      ),
      isOutlaw: true,
    };
    const guide = getStoryObjectiveFocus(profile, CHAPTER)?.guide;
    expect(guide?.action).toContain("Crimes Board");
    expect(
      getTutorialWay({
        page: guide!.page,
        pathname: "/village",
        isOutlaw: true,
        village: { name: "Mei", sector: 1062 },
        sector: 1062,
        hasUnassignedExperience: false,
      })?.action,
    ).toContain("Crimes Board");
    const orders = quest(CHAPTER, "starter", [
      { id: "c2", task: "d_missions_total", value: 2 },
    ]);
    const focus = getStoryObjectiveFocus(
      { ...user([orders], [tracker(CHAPTER, [])]), isOutlaw: true },
      CHAPTER,
    );
    expect(focus?.guide).toBeUndefined();
    expect(focus?.blockedReason).toContain("village D-rank missions");
  });

  it("keeps village C-rank credit separate from the Crimes Board", () => {
    const task = "c_missions_total";
    const duty = quest(CHAPTER, "starter", [{ id: "c1", task, value: 3 }]);
    const profile = user([duty], [tracker(CHAPTER, [{ id: "c1", value: 2 }])]);
    const village = getStoryObjectiveFocus(profile, CHAPTER);
    expect(village?.guide?.how).toContain("Earlier village C-rank missions");
    expect(village?.guide?.targets).toContain("tutorial-missionhall-mission-c");
    expect(getObjectiveActionGuide({ task })?.href).toBe(village?.guide?.page);
    const outlaw = getStoryObjectiveFocus({ ...profile, isOutlaw: true }, CHAPTER);
    expect(outlaw?.progress).toEqual({ value: 2, target: 3 });
    expect(outlaw?.guide).toBeUndefined();
    expect(outlaw?.blockedReason).toContain("village C-rank missions");
    expect(getObjectiveActionGuide({ task }, true)).toBeNull();
  });

  it.each([false, true])(
    "follows a Medical case through claim (outlaw %s)",
    (isOutlaw) => {
      const task = "medical_experience_gained";
      const duty = quest(CHAPTER, "starter", [{ id: "c1b", task, value: 4000 }]);
      const round = quest("case", "medical", [{ id: "inspect", task: "dialog" }]);
      const profile = {
        ...user(
          [duty, round],
          [
            tracker(CHAPTER, [{ id: "c1b", value: 2000 }]),
            tracker(round.id, [{ id: "inspect" }]),
          ],
        ),
        isOutlaw,
      };
      expect(getStoryObjectiveFocus(profile, CHAPTER)).toMatchObject({
        questId: round.id,
        objective: { id: "inspect" },
        countsFor: { progress: { value: 2000, target: 4000 } },
      });
      const goal = profile.questData?.[1]?.goals[0];
      const entry = profile.userQuests?.[1];
      if (!goal || !entry) throw new Error("Missing medical case");
      goal.done = true;
      expect(getStoryObjectiveFocus(profile, CHAPTER)?.isClaimable).toBe(true);
      entry.completed = 1;
      const guide = getStoryObjectiveFocus(profile, CHAPTER)?.guide;
      expect(guide?.page).toBe("/missionhall");
      expect(guide?.action).toContain(isOutlaw ? "Crimes Board" : "Mission Hall");
      expect(guide?.action).toContain("Missions → Medical");
      expect(getObjectiveActionGuide({ task }, isOutlaw)?.href).toBe(guide?.page);
    },
  );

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

  it("explains when learning a new jutsu counts", () => {
    const guide = getStoryObjectiveGuide("jutsus_mastered");
    expect(guide?.page).toBe("/traininggrounds");
    expect(guide?.how).toContain("when its training starts, even from the queue");
    expect(guide?.how).toContain("Extra levels don’t");
    expect(guide?.action).toContain("Learn");
  });

  it("guides element discovery through the profile menu to the Character tab", () => {
    const guide = getStoryObjectiveGuide("roll_element");
    expect(guide?.page).toBe(getObjectiveActionGuide({ task: "roll_element" })?.href);
    expect(guide?.targets).toEqual(["tutorial-Character"]);
    expect(guide?.how).toContain("finish your Genin exam first");
    expect(guide?.how).toContain("No paid re-roll");
    expect(guide?.action).toContain("Elemental Proficiency");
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

  it("points only opted-in outlaw orders at the D-rank crime tile", () => {
    const orders = {
      id: "c2",
      task: "d_missions_total" as const,
      value: 2,
      allowOutlawCrimes: true,
    };
    const profile = user(
      [quest(CHAPTER, "starter", [orders])],
      [tracker(CHAPTER, [{ id: "c2", value: 1 }])],
    );
    expect(getStoryObjectiveFocus(profile, CHAPTER)?.guide?.targets).toContain(
      "tutorial-missionhall-mission-d",
    );
    expect(getObjectiveActionGuide(orders)).toBeNull();
    const focus = getStoryObjectiveFocus({ ...profile, isOutlaw: true }, CHAPTER);
    expect(focus?.blockedReason).toBeUndefined();
    expect(focus?.progress).toEqual({ value: 1, target: 2 });
    expect(focus?.guide?.targets).toEqual([
      "tutorial-missionhall-accept",
      "tutorial-missionhall-crime-d",
    ]);
    expect(getObjectiveActionGuide(orders, true)).toMatchObject({
      label: "Open the Crimes Board",
      href: focus?.guide?.page,
    });
  });

  it("keeps normal spars and solo Arena wins on their own tabs", () => {
    const spar = getStoryObjectiveGuide("spars_won");
    expect(spar?.action).toContain("Ranked rules off");
    expect(spar?.how).toContain("Normal rules");
    expect(getObjectiveActionGuide({ task: "spars_won" })?.href).toBe(
      "/battlearena#Sparring",
    );
    expect(getObjectiveActionGuide({ task: "arena_kills" })?.href).toBe(
      "/battlearena#Arena",
    );
  });

  it("directs arena wins to the correct Battle Arena mode", () => {
    const guide = getStoryObjectiveGuide("arena_kills");
    expect(guide?.page).toBe("/battlearena");
    expect(guide?.action).toContain("Open Arena");
    expect(guide?.action).toContain("Go Again");
    expect(guide?.how).toContain("Training and Sparring are separate");
  });

  it("guides gear checks through Items and credits existing equipment", () => {
    const guide = getStoryObjectiveGuide("equip_item");
    const card = getObjectiveActionGuide({ task: "equip_item" });
    expect(guide?.page).toBe("/items");
    expect(guide?.page).toBe(card?.href);
    expect(guide?.how).toContain("already equipped");
    expect(guide?.how).toContain("Thrown tools and keystones");
    expect(card?.hint).toContain("either Hand");
    expect(card?.hint).toContain("already wear");
    expect(guide?.action).toContain("Items");
  });

  it("distinguishes cooking credit from a meal ready to feed", () => {
    const cook = getStoryObjectiveGuide("cook_meal");
    const card = getObjectiveActionGuide({ task: "cook_meal" });
    expect(cook?.page).toBe("/home?panel=kitchen");
    expect(
      getTutorialWay({
        page: cook!.page,
        pathname: "/village",
        sector: 177,
        village: { name: "Hyorin", sector: 177 },
        hasUnassignedExperience: false,
      })?.elementIds,
    ).toEqual(["tutorial-home"]);
    expect(card?.href).toBe(cook?.page);
    expect(cook?.action).toContain("Kitchen");
    expect(cook?.how).toContain("when cooking starts");
    expect(card?.hint).toContain("Introduction to Farming");
    expect(card?.hint).toContain("when cooking starts");
  });

  it("guides feeding from the Pet tab and names the first adoption route", () => {
    const feed = getStoryObjectiveGuide("feed_pet");
    const card = getObjectiveActionGuide({ task: "feed_pet" });
    expect(feed?.page).toBe("/profile?tab=pet");
    expect(card?.href).toBe(feed?.page);
    expect(feed?.action).toContain("Pet → Care");
    expect(feed?.how).toContain("finished meal");
    expect(feed?.how).toContain("Tasks");
    expect(feed?.how).toContain("current rank");
    expect(card?.hint).toContain("Feed one meal");
    expect(card?.hint).toContain("Wake Island");
    expect(card?.hint).toContain("Only your first adoption is free");
  });

  it("requires the daily report payout from one regular scouting run", () => {
    const scout = getStoryObjectiveGuide("chakra_storm_scout");
    const card = getObjectiveActionGuide({ task: "chakra_storm_scout" });
    expect(scout?.page).toBe("/chakraStorm");
    expect(card?.href).toBe(scout?.page);
    expect(scout?.action).toContain("Begin scouting");
    expect(scout?.how).toContain("daily payout");
    expect(scout?.action).toContain("unlocked region");
    expect(scout?.how).toContain("Reload your logbook");
    expect(card?.hint).toContain(`${CS_DAILY_SECONDS / 60} minutes`);
    expect(scout?.how).toContain("Pause → Give up");
    expect(scout?.how).toContain("midnight UTC");
    expect(card?.hint).toContain("If Retry verification appears");
    expect(card?.hint).not.toContain("Begin scouting");
  });

  it("teaches the chapter's current objective with its count", () => {
    const missions = quest(CHAPTER, "starter", [
      { id: "c2", task: "d_missions_total", value: 2, description: "Do 2 missions." },
    ]);
    const focus = getStoryObjectiveFocus(
      user([missions], [tracker(CHAPTER, [{ id: "c2", value: 1 }])]),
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

  it("keeps a timed collection on the map until the logbook confirms it", () => {
    const guide = getStoryObjectiveGuide("collect_item");
    expect(guide?.page).toBe("/travel");
    expect(guide?.how).toContain("stay on the tile");
    expect(guide?.how).toContain("resets the timer");
  });

  it("credits an existing trade and work across occupations", () => {
    const choose = getStoryObjectiveGuide("choose_occupation");
    const work = getStoryObjectiveGuide("job_contract_completed");
    for (const task of ["choose_occupation", "job_contract_completed"] as const) {
      expect(getStoryObjectiveGuide(task)?.page).toBe("/occupation");
      expect(getObjectiveActionGuide({ task })?.href).toBe("/occupation");
    }
    expect(choose?.how).toContain("current trade counts");
    expect(choose?.action).toContain("Confirm Selection");
    expect(getObjectiveActionGuide({ task: "choose_occupation" })?.hint).not.toContain(
      "reload",
    );
    expect(work?.how).toContain("even in another trade");
    expect(work?.how).toContain("when it starts");
    expect(work?.action).toContain("final hunt");
    expect(work?.action).toContain("Gathering quest");
    expect(work?.action).toContain("field site");
    expect(getObjectiveActionGuide({ task: "job_contract_completed" })?.hint).toContain(
      "field site",
    );
  });

  it("distinguishes a new application from going solo with a pending request", () => {
    const guide = getStoryObjectiveGuide("join_clan");
    const card = getObjectiveActionGuide({ task: "join_clan" });
    expect(guide?.page).toBe("/clanhall");
    expect(card?.href).toBe(guide?.page);
    expect(guide?.how).toContain("Membership or a new request counts");
    expect(guide?.how).toContain("earlier pending request");
    expect(guide?.action).toContain("clan or faction");
    expect(guide?.action).toContain("Requests → Send Request");
    expect(card?.hint).toContain("real application");
    expect(guide?.how).toContain("Go solo leaves pending requests open");
    expect(card?.hint).toContain("Go solo pays the same");
  });

  it("guides an outlaw to the Crimes Board and stays with an offer on the map", () => {
    const profile = {
      ...user(
        [chapter],
        [tracker(CHAPTER, [{ id: "d1", selectedNextObjectiveId: "c1", done: true }])],
      ),
      sector: 42,
      village: { name: "Syndicate", sector: 42 },
      isOutlaw: true,
    } as Parameters<typeof getStoryGuides>[0];
    const item = {
      kind: "chapterActive",
      chapter: BLACKSTEEL_CHAPTERS[0],
      questId: CHAPTER,
      navigation: "G3",
    } as const;
    expect(getStoryGuides(profile, item, "/village").guidance?.way?.action).toBe(
      "Tap Crimes Board.",
    );
    const offer = getStoryGuides(profile, item, "/travel", {
      isWorldCentric: true,
      hasErrandOffer: true,
    }).guidance;
    expect(offer?.way).toBeUndefined();
    expect(offer?.targets).toEqual(["tutorial-missionhall-accept"]);
    expect(offer?.focus.guide?.action).toBe("Draw a random errand.");
  });

  it("follows a running errand that counts towards the chapter", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter, errand],
        [
          tracker(CHAPTER, [{ id: "d1", selectedNextObjectiveId: "c1", done: true }]),
          tracker(ERRAND, [{ id: "e1", selectedNextObjectiveId: "e2", done: true }]),
        ],
      ),
      CHAPTER,
    );
    expect(focus).toMatchObject({
      questId: ERRAND,
      questName: "The Broken Gate",
      objective: { id: "e2", task: "move_to_location" },
      guide: { page: "/travel", targets: ["tutorial-objective-marker"] },
      countsFor: { objective: { id: "c1", task: "errands_total" } },
    });
    expect(focus?.countsFor?.progress).toBeUndefined();
  });

  it("prefers the active errand's map button through hand-in and keeps ordinary targets", () => {
    const saved = tracker(ERRAND, [
      { id: "e1", selectedNextObjectiveId: "e2", done: true },
      { id: "e2" },
    ]);
    const profile = {
      ...user(
        [chapter, errand],
        [
          tracker(CHAPTER, [{ id: "d1", selectedNextObjectiveId: "c1", done: true }]),
          saved,
        ],
      ),
      sector: 42,
      village: { sector: 42 },
      isOutlaw: false,
    } as Parameters<typeof getStoryGuides>[0];
    const item = {
      kind: "chapterActive",
      chapter: BLACKSTEEL_CHAPTERS[0],
      questId: CHAPTER,
      navigation: "G3",
    } as const;
    const targets = (page: string) =>
      getStoryGuides(profile, item, page).guidance?.targets;
    const route = `tutorial-mission-route-${ERRAND}`;
    expect(targets("/travel")).toEqual([route, "tutorial-objective-marker"]);
    expect(targets("/village")).not.toContain(route);
    saved.goals[1]!.done = true;
    expect(targets("/travel")).toEqual([route, `logbook-entry-${ERRAND}`]);
    expect(targets("/village")).toEqual([`logbook-entry-${ERRAND}`]);
  });

  it("leaves a finished errand to its claim", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter, errand],
        [
          tracker(CHAPTER, [{ id: "d1", selectedNextObjectiveId: "c1", done: true }]),
          tracker(ERRAND, [
            { id: "e1", selectedNextObjectiveId: "e2", done: true },
            { id: "e2", done: true },
          ]),
        ],
      ),
      CHAPTER,
    );
    expect(focus).toMatchObject({
      questId: ERRAND,
      isClaimable: true,
      guide: undefined,
    });
  });

  it.each(["medical", "pvp"] as const)(
    "follows a %s assignment occupying the solo slot through its claim",
    (type) => {
      const task = quest("job", type, [{ id: "work", task: "move_to_location" }]);
      const profile = user(
        [chapter, task],
        [
          tracker(CHAPTER, [{ id: "d1", selectedNextObjectiveId: "c1", done: true }]),
          tracker(task.id, [{ id: "work" }]),
        ],
      );
      expect(getStoryObjectiveFocus(profile, CHAPTER)).toMatchObject({
        questId: task.id,
        objective: { id: "work" },
        countsFor: { questId: CHAPTER },
      });
      profile.questData![1]!.goals[0]!.done = true;
      expect(getStoryObjectiveFocus(profile, CHAPTER)).toMatchObject({
        questId: task.id,
        isClaimable: true,
        countsFor: { questId: CHAPTER },
      });
      profile.userQuests![1]!.completed = 1;
      expect(getStoryObjectiveFocus(profile, CHAPTER)?.questId).toBe(CHAPTER);
    },
  );

  it("ignores a running errand once the chapter has moved past errands", () => {
    const focus = getStoryObjectiveFocus(
      user(
        [chapter, errand],
        [
          tracker(CHAPTER, [
            { id: "d1", selectedNextObjectiveId: "c1", done: true },
            { id: "c1", selectedNextObjectiveId: "c3", done: true, value: 1 },
          ]),
          tracker(ERRAND, []),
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
