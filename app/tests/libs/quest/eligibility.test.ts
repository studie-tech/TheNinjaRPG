import { describe, expect, it } from "bun:test";
import {
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_DEBRIEF_QUEST_ID,
  QUESTS_CONCURRENT_LIMIT,
} from "@/drizzle/constants";
import {
  blockingQuestsMessage,
  questTypeConcurrentBlockMessage,
  starterQuestSlot,
} from "@/libs/quest/missionHall";
import type { DrizzleClient } from "@/server/db";
import { fetchUncompletedQuests } from "@/server/utils/questAssignment";
import { planetScaleFixture } from "../../setup/planetscale";

/** Creates a minimal user fixture with unfinished quests of the supplied types. */
const userWith = (active: { questType: string; endAt?: Date | null }[]) =>
  ({
    userQuests: active.map((q, i) => ({
      questId: `a${i}`,
      questType: q.questType,
      endAt: q.endAt ?? null,
      quest: { questType: q.questType, name: `${q.questType}-${i}` },
    })),
  }) as never;

describe("questTypeConcurrentBlockMessage", () => {
  it("blocks a story quest at the concurrent limit", () => {
    const active = Array.from({ length: QUESTS_CONCURRENT_LIMIT }, () => ({
      questType: "story",
    }));
    const msg = questTypeConcurrentBlockMessage(
      { questType: "story", name: "X" } as never,
      userWith(active),
    );
    expect(msg).toContain("active story");
  });

  it("allows a story quest below the limit", () => {
    expect(
      questTypeConcurrentBlockMessage(
        { questType: "story", name: "X" } as never,
        userWith([]),
      ),
    ).toBeNull();
  });

  it.each(["story", "hunting", "gathering", "anbu", "event"])(
    "enforces the shared %s concurrent limit",
    (questType) => {
      const active = Array.from({ length: QUESTS_CONCURRENT_LIMIT }, () => ({
        questType,
      }));
      expect(
        questTypeConcurrentBlockMessage(
          { questType, name: "Next" } as never,
          userWith(active),
        ),
      ).toContain(`active ${questType}`);
    },
  );

  it.each(["battlepyramid", "starter"])(
    "enforces the single-active limit for %s quests",
    (questType) => {
      expect(
        questTypeConcurrentBlockMessage(
          { questType, name: "Next" } as never,
          userWith([{ questType }]),
        ),
      ).not.toBeNull();
    },
  );

  it("tells a player to finish an active starter chapter, which cannot be abandoned", () => {
    const user = { ...(userWith([{ questType: "starter" }]) as object), role: "USER" };
    const msg = questTypeConcurrentBlockMessage(
      { questType: "starter", name: "Next" } as never,
      user as never,
    );
    expect(msg).toBe("Finish starter-0 first. Starter chapters can't be abandoned.");
  });

  describe("starter slots: story chapters and Academy lessons", () => {
    const SICK_PUP = "blacksteel-ch13-sick-pup";
    const INTRO_TO_FARMING = "LXwiSxro5WNHHzFGjmoHf";
    const activeStarter = (questId: string, name: string) =>
      ({
        role: "USER",
        userQuests: [
          { questId, endAt: null, quest: { id: questId, questType: "starter", name } },
        ],
      }) as never;

    it("classifies Blacksteel chapters as story and other starters as lessons", () => {
      expect(starterQuestSlot(SICK_PUP)).toBe("story");
      expect(starterQuestSlot(BLACKSTEEL_CHAPTERS[0]!.questId)).toBe("story");
      expect(starterQuestSlot(BLACKSTEEL_DEBRIEF_QUEST_ID)).toBe("story");
      expect(starterQuestSlot(INTRO_TO_FARMING)).toBe("lesson");
      expect(starterQuestSlot(undefined)).toBe("lesson");
    });

    it("lets a lesson start while a story chapter is active (Sick Pup needs farming)", () => {
      expect(
        questTypeConcurrentBlockMessage(
          {
            id: INTRO_TO_FARMING,
            questType: "starter",
            name: "Introduction to Farming",
          },
          activeStarter(SICK_PUP, "Chapter 13: The Sick Pup"),
        ),
      ).toBeNull();
    });

    it("lets the next chapter start while a lesson is active", () => {
      expect(
        questTypeConcurrentBlockMessage(
          { id: SICK_PUP, questType: "starter", name: "Chapter 13: The Sick Pup" },
          activeStarter(INTRO_TO_FARMING, "Introduction to Farming"),
        ),
      ).toBeNull();
    });

    it("still allows only one story chapter at a time", () => {
      const next = BLACKSTEEL_CHAPTERS.find((c) => c.questId !== SICK_PUP)!;
      expect(
        questTypeConcurrentBlockMessage(
          { id: next.questId, questType: "starter", name: next.title },
          activeStarter(SICK_PUP, "Chapter 13: The Sick Pup"),
        ),
      ).toBe(
        "Finish Chapter 13: The Sick Pup first. Starter chapters can't be abandoned.",
      );
    });

    it("still allows only one lesson at a time", () => {
      expect(
        questTypeConcurrentBlockMessage(
          { id: "another-lesson", questType: "starter", name: "Another lesson" },
          activeStarter(INTRO_TO_FARMING, "Introduction to Farming"),
        ),
      ).toBe(
        "Finish Introduction to Farming first. Starter chapters can't be abandoned.",
      );
    });
  });

  it("still offers abandoning a starter chapter to staff", () => {
    const user = {
      ...(userWith([{ questType: "starter" }]) as object),
      role: "CODING-ADMIN",
    };
    const msg = questTypeConcurrentBlockMessage(
      { questType: "starter", name: "Next" } as never,
      user as never,
    );
    expect(msg).toContain("Abandon");
  });

  it("tells the player where to abandon an unfinished Battle Pyramid run", () => {
    const msg = questTypeConcurrentBlockMessage(
      { questType: "battlepyramid", name: "Next" } as never,
      userWith([{ questType: "battlepyramid" }]),
    );
    expect(msg).toBe(
      "You have an unfinished Battle Pyramid run (battlepyramid-0). Go to Battle Arena → Battle Pyramid and abandon it to start this quest.",
    );
  });

  it("ignores completed history rows when enforcing concurrency", () => {
    expect(
      questTypeConcurrentBlockMessage(
        { questType: "story", name: "Next" } as never,
        userWith(
          Array.from({ length: QUESTS_CONCURRENT_LIMIT }, () => ({
            questType: "story",
            endAt: new Date(),
          })),
        ),
      ),
    ).toBeNull();
  });

  it("does NOT block starting a mission when only a war quest is active", () => {
    expect(
      questTypeConcurrentBlockMessage(
        { questType: "mission", name: "X" } as never,
        userWith([{ questType: "war" }]),
      ),
    ).toBeNull();
  });

  it("blocks starting a war when a mission quest is active", () => {
    expect(
      questTypeConcurrentBlockMessage(
        { questType: "war", name: "X" } as never,
        userWith([{ questType: "mission" }]),
      ),
    ).not.toBeNull();
  });

  it.each(["mission", "crime", "errand", "medical", "pvp"])(
    "blocks the mission-family slot when %s is active",
    (activeType) => {
      expect(
        questTypeConcurrentBlockMessage(
          { questType: "medical", name: "Next" } as never,
          userWith([{ questType: activeType }]),
        ),
      ).not.toBeNull();
    },
  );

  it("lets unrelated quest types coexist", () => {
    expect(
      questTypeConcurrentBlockMessage(
        { questType: "story", name: "Next" } as never,
        userWith([{ questType: "hunting" }, { questType: "mission" }]),
      ),
    ).toBeNull();
  });
});

describe("fetchUncompletedQuests date window", () => {
  it("prefilters currently active quests instead of future or expired quests", async () => {
    const { database, statements } = planetScaleFixture(() => ({ rows: [] }));
    await fetchUncompletedQuests(
      database as unknown as DrizzleClient,
      {
        userId: "user-1",
        rank: "JONIN",
        role: "USER",
        level: 50,
        villageId: "village-1",
        bloodlineId: null,
      } as never,
      "tier",
    );

    // The PlanetScale client inlines bound values, so the window bounds arrive as literals.
    expect(statements[0]).toMatch(/startsAt[^)]*<= '/i);
    expect(statements[0]).toMatch(/endsAt[^)]*>= '/i);
  });
});

describe("blockingQuestsMessage", () => {
  it("points at the abandon button only for abandonable quests", () => {
    expect(
      blockingQuestsMessage([{ name: "Hunt", questType: "hunting" }], "USER"),
    ).toBe("Hunt is still active. Abandon it from its entry below first.");
    expect(
      blockingQuestsMessage(
        [{ name: "Chapter 12: The Cold Trail", questType: "starter" }],
        "USER",
      ),
    ).toBe(
      "Finish Chapter 12: The Cold Trail first. Starter chapters can't be abandoned.",
    );
    expect(
      blockingQuestsMessage(
        [{ name: "Chapter 12: The Cold Trail", questType: "starter" }],
        "CODING-ADMIN",
      ),
    ).toContain("Abandon it");
  });
});
