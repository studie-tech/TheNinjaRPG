import { describe, expect, it } from "bun:test";
import {
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_DEBRIEF_QUEST_ID,
  CHUNIN_EXAM_QUEST_ID,
} from "@/drizzle/constants";
import { calcLevelRequirements } from "@/libs/profile";
import {
  getChapterReward,
  getChapterTeaser,
  getChapterUnlocks,
  getDockAttentionKey,
  getLevelLockedChapter,
  getNavigationLevel,
  getNewSystemBadges,
  getStoryDockItem,
  getStoryProgress,
  hasLeadsToShow,
  isLapsedPlayer,
  isSystemUnlocked,
  MAX_NEW_BADGES,
  type StoryUser,
} from "@/libs/storyGuidance";
import { QuestTracker } from "@/validators/objectives";

const chapter = (number: number) => {
  const found = BLACKSTEEL_CHAPTERS.find((entry) => entry.chapter === number);
  if (!found) throw new Error(`missing chapter ${number}`);
  return found;
};

const done = (...questIds: string[]) =>
  questIds.map((questId) => ({ questId, completed: 1 }));

/** A Genin who holds just under the experience for their next level. */
const genin = (overrides: Partial<StoryUser> = {}): StoryUser => {
  const level = overrides.level ?? 5;
  return {
    rank: "GENIN",
    level,
    experience: calcLevelRequirements(level) - 1,
    guidanceLevel: "FULL",
    seenIntros: [],
    curHealth: 100,
    maxHealth: 100,
    curChakra: 100,
    maxChakra: 100,
    curStamina: 100,
    maxStamina: 100,
    village: { name: "Hyorin" },
    userQuests: [],
    completedQuests: [],
    ...overrides,
  };
};

describe("getNavigationLevel", () => {
  it("keeps the chapter's level on full guidance", () => {
    expect(getNavigationLevel(chapter(8), "FULL")).toBe("G3");
    expect(getNavigationLevel(chapter(11), "FULL")).toBe("G1");
  });
  it("caps hints at a dock card and off at badges only", () => {
    expect(getNavigationLevel(chapter(8), "HINTS")).toBe("G1");
    expect(getNavigationLevel(chapter(14), "HINTS")).toBe("G0");
    expect(getNavigationLevel(chapter(9), "OFF")).toBe("G0");
  });
});

describe("getStoryDockItem", () => {
  it("shows nothing for students and promoted ranks", () => {
    expect(getStoryDockItem(genin({ rank: "STUDENT" }))).toBeNull();
    expect(getStoryDockItem(genin({ rank: "CHUNIN" }))).toBeNull();
  });

  it("offers a waiting level-up when the next chapter needs a higher level", () => {
    const user = genin({
      level: 6,
      experience: calcLevelRequirements(6),
      completedQuests: done(chapter(8).questId),
    });
    expect(getStoryDockItem(user)).toEqual({ kind: "levelUp", level: 7 });
  });

  it("points at unassigned experience that would cover the next level", () => {
    expect(
      getStoryDockItem(
        genin({
          level: 6,
          earnedExperience: 5_000.4,
          completedQuests: done(chapter(8).questId),
        }),
      ),
    ).toEqual({
      kind: "assignXp",
      experience: 5_000,
    });
    // Too little to level is left for the player to assign whenever they like.
    expect(
      getStoryDockItem(genin({ experience: 0, earnedExperience: 10 })),
    ).toMatchObject({ kind: "chapterReady" });
  });

  it("sends a fresh Genin to pick up chapter 8 with full pointers", () => {
    const item = getStoryDockItem(genin());
    expect(item).toMatchObject({ kind: "chapterReady", navigation: "G3" });
    expect(item && "questId" in item && item.questId).toBe(chapter(8).questId);
  });

  it("keeps the Academy handoff ahead of XP spending and levelling", () => {
    for (const guidanceLevel of ["FULL", "HINTS", "OFF"] as const) {
      const user = genin({
        experience: calcLevelRequirements(5),
        earnedExperience: 5_000,
        guidanceLevel,
      });
      expect(getStoryDockItem(user)).toMatchObject({
        kind: "chapterReady",
        questId: chapter(8).questId,
        navigation:
          guidanceLevel === "OFF" ? "G0" : guidanceLevel === "HINTS" ? "G1" : "G3",
      });
    }
  });

  it("leads the first chapter with the levels graduation's experience covers", () => {
    const graduate = (overrides: Partial<StoryUser> = {}) =>
      genin({
        experience: calcLevelRequirements(4),
        userQuests: [{ questId: chapter(8).questId, completed: 0 }],
        ...overrides,
      });
    expect(getStoryDockItem(graduate({ earnedExperience: 17_500 }))).toEqual({
      kind: "assignXp",
      experience: 17_500,
      chapter: chapter(8),
    });
    const assigned = calcLevelRequirements(4) + 17_500;
    for (const level of [5, 6])
      expect(getStoryDockItem(graduate({ level, experience: assigned }))).toEqual({
        kind: "levelUp",
        level: level + 1,
        chapter: chapter(8),
      });
    // The next chapter's level is reached: the rest is the player's to spend when they like.
    expect(
      getStoryDockItem(graduate({ level: 7, experience: assigned + 5_000 })),
    ).toMatchObject({ kind: "chapterActive", chapter: chapter(8) });
    // Experience short of the next level never interrupts the chapter.
    expect(getStoryDockItem(graduate({ earnedExperience: 10 }))).toMatchObject({
      kind: "chapterActive",
    });
  });

  it("lets the chapter's conversation finish before the level it leads with", () => {
    const { questId } = chapter(8);
    const objectives = [
      { id: "d0", task: "dialog", nextObjectiveId: [{ nextObjectiveId: "c1" }] },
      { id: "c1", task: "errands_total", value: 1 },
    ];
    const kindWith = (goals: object[]) =>
      getStoryDockItem(
        genin({
          earnedExperience: 17_500,
          userQuests: [
            {
              questId,
              completed: 0,
              quest: { consecutiveObjectives: true, content: { objectives } } as never,
            },
          ],
          questData: [QuestTracker.parse({ id: questId, goals })],
        }),
      )?.kind;
    expect(kindWith([])).toBe("chapterActive");
    expect(kindWith([{ id: "d0", done: true, selectedNextObjectiveId: "c1" }])).toBe(
      "assignXp",
    );
  });

  it("keeps an ongoing chapter ahead of experience on lighter guidance", () => {
    for (const guidanceLevel of ["HINTS", "OFF"] as const)
      expect(
        getStoryDockItem(
          genin({
            earnedExperience: 17_500,
            guidanceLevel,
            userQuests: [{ questId: chapter(8).questId, completed: 0 }],
          }),
        ),
      ).toMatchObject({ kind: "chapterActive" });
  });

  it("keeps an ongoing chapter ahead of experience saved at higher levels", () => {
    const active = (number: number, level: number, finished: number[] = []) =>
      getStoryDockItem(
        genin({
          level,
          earnedExperience: 500_000,
          userQuests: [{ questId: chapter(number).questId, completed: 0 }],
          completedQuests: done(...finished.map((entry) => chapter(entry).questId)),
        }),
      );
    // The first chapter taken up late, then a later chapter.
    expect(active(8, 15)).toMatchObject({ kind: "chapterActive" });
    expect(active(9, 7, [8])).toMatchObject({ kind: "chapterActive" });
  });

  it("reports the active chapter while its quest runs", () => {
    const user = genin({ userQuests: [{ questId: chapter(8).questId, completed: 0 }] });
    expect(getStoryDockItem(user)).toMatchObject({ kind: "chapterActive" });
  });

  it("shows progress towards a chapter still locked by level", () => {
    const user = genin({ level: 6, completedQuests: done(chapter(8).questId) });
    const item = getStoryDockItem(user);
    expect(item).toMatchObject({ kind: "nextChapter" });
    if (item?.kind !== "nextChapter") throw new Error("expected nextChapter");
    expect(item.chapter.chapter).toBe(9);
    expect(item.xpToGo).toBe(1);
    expect(item.sources.length).toBeGreaterThan(0);
    expect(item.sources.some((source) => source.id === "leads")).toBe(true);
  });

  it("skips optional chapters on the mainline", () => {
    const user = genin({
      level: 20,
      completedQuests: done(...[8, 9, 10, 11, 12].map((n) => chapter(n).questId)),
    });
    const story = getStoryProgress(user);
    expect(story.current?.chapter).toBe(14);
    expect(story.optionalOpen.map((entry) => entry.chapter)).toEqual([13]);
  });

  it("walks chapter 16 from deployment straight to the debrief", () => {
    const before = [8, 9, 10, 11, 12, 14, 15].map((n) => chapter(n).questId);
    const atDebrief = genin({
      level: 24,
      completedQuests: done(...before, chapter(16).questId),
    });
    expect(getStoryProgress(atDebrief).currentQuestId).toBe(
      BLACKSTEEL_DEBRIEF_QUEST_ID,
    );
    const finished = genin({
      level: 26,
      completedQuests: done(
        ...before,
        chapter(16).questId,
        BLACKSTEEL_DEBRIEF_QUEST_ID,
      ),
    });
    expect(getStoryProgress(finished).currentQuestId).not.toBe(
      BLACKSTEEL_DEBRIEF_QUEST_ID,
    );
    expect(getStoryProgress(finished).current?.chapter).not.toBe(16);
  });

  it("only marks a chapter ready when the Academy lists its next quest", () => {
    const before = [8, 9, 10, 11, 12, 13, 14, 15].map((n) => chapter(n).questId);
    // Deployment done, the Debrief follow-up not taken: nothing to start at the Academy.
    const atPyramid = genin({
      level: 26,
      completedQuests: done(...before, chapter(16).questId),
    });
    expect(getStoryDockItem(atPyramid)?.kind).toBe("chapterReady");
    // While the Academy list is still loading (`null`), hold off instead of flashing ready.
    const loading = getStoryDockItem(atPyramid, null);
    expect(loading?.kind).not.toBe("chapterReady");
    expect(loading?.kind).not.toBe("nextChapter");
    const notListed = getStoryDockItem(atPyramid, [chapter(17).questId]);
    expect(notListed?.kind).not.toBe("chapterReady");
    expect(notListed?.kind).not.toBe("nextChapter");
    expect(getStoryDockItem(atPyramid, [BLACKSTEEL_DEBRIEF_QUEST_ID])).toMatchObject({
      kind: "chapterReady",
      questId: BLACKSTEEL_DEBRIEF_QUEST_ID,
      followUpTitle: "Debrief",
    });
    // A chapter under way stays on the dock whatever the Academy lists.
    const active = genin({
      level: 26,
      completedQuests: done(...before, chapter(16).questId),
      userQuests: [{ questId: BLACKSTEEL_DEBRIEF_QUEST_ID, completed: 0 }],
    });
    expect(getStoryDockItem(active, [])).toMatchObject({
      kind: "chapterActive",
      followUpTitle: "Debrief",
    });
    expect(getStoryDockItem(active, null)?.kind).toBe("chapterActive");
  });

  it("names the next chapter only while its level holds it back", () => {
    const before = [8, 9, 10, 11, 12, 14, 15].map((n) => chapter(n).questId);
    const locked = genin({ level: 22, completedQuests: done(...before) });
    expect(getLevelLockedChapter(locked)?.chapter).toBe(16);
    expect(getStoryDockItem(locked, [])).toMatchObject({
      kind: "nextChapter",
      chapter: { chapter: 16 },
    });
    expect(
      getLevelLockedChapter(genin({ level: 24, completedQuests: done(...before) })),
    ).toBeUndefined();
    expect(getLevelLockedChapter(genin({ rank: "CHUNIN", level: 22 }))).toBeUndefined();
  });

  it("announces the Chunin Exams at level 27 whatever the story state", () => {
    expect(getStoryDockItem(genin({ level: 27, guidanceLevel: "OFF" }))).toEqual({
      kind: "exam",
    });
    expect(
      getStoryDockItem(
        genin({
          level: 27,
          userQuests: [{ questId: CHUNIN_EXAM_QUEST_ID, completed: 0 }],
        }),
      ),
    ).toEqual({ kind: "examActive" });
  });
});

describe("system unlocks", () => {
  it("opens a system by level or by starting its chapter", () => {
    expect(isSystemUnlocked(genin({ level: 6 }), "towerDefense")).toBe(false);
    expect(isSystemUnlocked(genin({ level: 7 }), "towerDefense")).toBe(true);
    const started = genin({
      level: 6,
      userQuests: [{ questId: chapter(9).questId, completed: 0 }],
    });
    expect(isSystemUnlocked(started, "towerDefense")).toBe(true);
  });

  it("lists the next chapter's systems, which stay locked below its level", () => {
    expect(getChapterUnlocks(8)).toEqual(["Guard Hall", "Sensei"]);
    expect(isSystemUnlocked(genin({ level: 6 }), "towerDefense")).toBe(false);
  });

  it("caps New badges and drops seen intros", () => {
    const user = genin({ level: 20 });
    expect(getNewSystemBadges(user)).toHaveLength(MAX_NEW_BADGES);
    const seen = genin({ level: 5, seenIntros: ["missionhall"] });
    expect(getNewSystemBadges(seen).map((badge) => badge.id)).toEqual(["bank"]);
  });
});

describe("hasLeadsToShow", () => {
  it("has no Leads before the first chapter with Leads is finished", () => {
    expect(hasLeadsToShow(getStoryProgress(genin({ rank: "STUDENT", level: 1 })))).toBe(
      false,
    );
    expect(hasLeadsToShow(getStoryProgress(genin()))).toBe(false);
  });

  it("lists the Leads a finished chapter opens until they are done", () => {
    const leads = chapter(8).leadQuestIds;
    const open = getStoryProgress(genin({ completedQuests: done(chapter(8).questId) }));
    expect(open.openLeadIds).toEqual([...leads]);
    expect(hasLeadsToShow(open)).toBe(true);
    const finished = getStoryProgress(
      genin({ completedQuests: done(chapter(8).questId, ...leads) }),
    );
    expect(hasLeadsToShow(finished)).toBe(false);
  });

  it("keeps a Lead in progress", () => {
    const [lead = ""] = chapter(8).leadQuestIds;
    const progress = getStoryProgress(
      genin({ userQuests: [{ questId: lead, endAt: null, completed: 0 }] }),
    );
    expect(hasLeadsToShow(progress)).toBe(true);
  });
});

describe("payoff helpers", () => {
  const teaser = (user: StoryUser, chapterNumber = 17) =>
    getChapterTeaser(chapterNumber, user.level, getStoryProgress(user));

  it("only sends eligible Genin to the Chunin Exams from the chapter card and dock", () => {
    expect(teaser(genin({ level: 26 }))).toContain("at level 27");
    for (const level of [27, 30]) {
      const user = genin({ level });
      expect(teaser(user)).toContain("ready now at the Academy");
      expect(getStoryDockItem(user)?.kind).toBe("exam");
    }
    for (const user of [
      genin({ level: 31 }),
      genin({ level: 29, rank: "CHUNIN" }),
      genin({ level: 50, rank: "JONIN" }),
      genin({ level: 28, completedQuests: done(CHUNIN_EXAM_QUEST_ID) }),
    ]) {
      expect(teaser(user, 16)).toBeNull();
      expect(teaser(user)).toBeNull();
      expect(getStoryDockItem(user)?.kind).not.toBe("exam");
    }
  });

  it("points back to an active exam and preserves earlier chapter handoffs", () => {
    const user = genin({
      level: 27,
      userQuests: [{ questId: CHUNIN_EXAM_QUEST_ID, completed: 0 }],
    });
    expect(teaser(user)).toContain("logbook");
    expect(teaser(user, 15)).toContain("Chapter 16, Deployment");
  });

  it("rounds chapter rewards to whole numbers", () => {
    expect(getChapterReward({ reward_exp: 39.99, reward_money: 8000 })).toEqual([
      "+40 XP",
      "+8,000 ryo",
    ]);
  });

  it("treats a week away as lapsed", () => {
    const now = new Date("2026-11-21T12:00:00Z");
    expect(isLapsedPlayer("2026-11-14T12:00:00Z", now)).toBe(true);
    expect(isLapsedPlayer("2026-11-20T12:00:00Z", now)).toBe(false);
    expect(isLapsedPlayer(null, now)).toBe(false);
  });
});

describe("getDockAttentionKey", () => {
  it("opens the dock for a chapter waiting at the Academy unless it is only marked new", () => {
    const ready = (navigation: "G1" | "G0") => ({
      kind: "chapterReady" as const,
      chapter: chapter(9),
      questId: chapter(9).questId,
      navigation,
    });
    expect(getDockAttentionKey(ready("G1"))).toBe("chapter-9");
    expect(getDockAttentionKey(ready("G0"))).toBeUndefined();
  });

  it("opens the dock once for the levels that come before the chapter under way", () => {
    const keys = [
      { kind: "assignXp" as const, experience: 17_500, chapter: chapter(8) },
      { kind: "levelUp" as const, level: 6, chapter: chapter(8) },
      { kind: "levelUp" as const, level: 7, chapter: chapter(8) },
    ].map(getDockAttentionKey);
    expect(keys).toEqual(["chapter-8-level", "chapter-8-level", "chapter-8-level"]);
    expect(
      getDockAttentionKey({
        kind: "chapterActive",
        chapter: chapter(8),
        questId: chapter(8).questId,
        navigation: "G3",
      }),
    ).toBeUndefined();
  });

  it("opens the dock for the Chunin Exams and for no other level or daily goal", () => {
    expect(getDockAttentionKey({ kind: "exam" })).toBe("exam");
    expect(getDockAttentionKey({ kind: "levelUp", level: 12 })).toBeUndefined();
    expect(getDockAttentionKey({ kind: "daily", sources: [] })).toBeUndefined();
    expect(getDockAttentionKey(null)).toBeUndefined();
  });
});
