import { describe, expect, it } from "bun:test";
import { QUEST_LIMIT_UNLIMITED, QuestTypesWithMaxAttempts } from "@/drizzle/constants";
import { isAvailableUserQuests, periodCapReached } from "@/libs/quest/availability";

const NOW = new Date("2026-06-19T12:00:00Z"); // Fri; week start Mon 2026-06-15

describe("periodCapReached", () => {
  it("none → never capped", () => {
    expect(
      periodCapReached(
        {
          retryDelay: "none",
          maxCompletes: 1,
          periodCompletes: 99,
          periodStartAt: NOW,
        },
        NOW,
      ),
    ).toBe(false);
  });
  it("maxCompletes 0 with a real retry period fails closed", () => {
    expect(
      periodCapReached(
        {
          retryDelay: "weekly",
          maxCompletes: 0,
          periodCompletes: 5,
          periodStartAt: NOW,
        },
        NOW,
      ),
    ).toBe(true);
  });
  it("weekly, completes in current period >= max → capped", () => {
    expect(
      periodCapReached(
        {
          retryDelay: "weekly",
          maxCompletes: 1,
          periodCompletes: 1,
          periodStartAt: new Date("2026-06-15T00:00:00Z"),
        },
        NOW,
      ),
    ).toBe(true);
  });
  it("weekly, completes from a PRIOR period → not capped (stale count ignored)", () => {
    expect(
      periodCapReached(
        {
          retryDelay: "weekly",
          maxCompletes: 1,
          periodCompletes: 5,
          periodStartAt: new Date("2026-06-08T00:00:00Z"),
        },
        NOW,
      ),
    ).toBe(false);
  });
  it("null periodStartAt → not capped", () => {
    expect(
      periodCapReached(
        {
          retryDelay: "daily",
          maxCompletes: 1,
          periodCompletes: 0,
          periodStartAt: null,
        },
        NOW,
      ),
    ).toBe(false);
  });
});

describe("isAvailableUserQuests — period cap vs lifetime cap", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const priorPeriod = new Date(Date.now() - 2 * DAY);

  // Minimal user that clears every non-completion gate (no rank/village/level requirements).
  const user = {
    role: "USER",
    rank: "STUDENT",
    villageId: "v1",
    isOutlaw: false,
    bloodlineId: null,
    level: 50,
    medicalExperience: 0,
    huntingExperience: 0,
    gatheringExperience: 0,
    completedQuests: [],
  } as never;

  // event ∈ QuestTypesWithMaxAttempts, so the lifetime cap (eventCompletedCheck) applies.
  const repeatable = {
    hidden: false,
    maxAttempts: 100,
    maxCompletes: 1,
    questType: "event",
    requiredVillage: null,
    retryDelay: "daily",
  } as const;

  it.each(QuestTypesWithMaxAttempts)(
    "allows unlimited attempts and completions for %s",
    (questType) => {
      for (const retryDelay of ["none", "daily"] as const) {
        expect(
          isAvailableUserQuests(
            {
              ...repeatable,
              questType,
              retryDelay,
              maxAttempts: QUEST_LIMIT_UNLIMITED,
              maxCompletes: QUEST_LIMIT_UNLIMITED,
              previousAttempts: 1000,
              previousCompletes: 1000,
              periodCompletes: 1000,
              periodStartAt: new Date(),
            },
            user,
          ).check,
        ).toBe(true);
      }
    },
  );

  it("keeps each finite limit independently enforced", () => {
    expect(
      isAvailableUserQuests(
        {
          ...repeatable,
          retryDelay: "none",
          maxAttempts: QUEST_LIMIT_UNLIMITED,
          maxCompletes: 1,
          previousAttempts: 1000,
          previousCompletes: 1,
        },
        user,
      ).check,
    ).toBe(false);
    expect(
      isAvailableUserQuests(
        {
          ...repeatable,
          retryDelay: "none",
          maxAttempts: 1,
          maxCompletes: QUEST_LIMIT_UNLIMITED,
          previousAttempts: 1,
          previousCompletes: 1000,
        },
        user,
      ).check,
    ).toBe(false);
  });

  it("repeatable quest is available in a new period despite lifetime completes >= maxCompletes", () => {
    // Lifetime previousCompletes(1) >= maxCompletes(1), but the only completion was
    // a prior period — the period cap should govern, not the lifetime cap.
    expect(
      isAvailableUserQuests(
        {
          ...repeatable,
          previousCompletes: 1,
          periodCompletes: 1,
          periodStartAt: priorPeriod,
        },
        user,
      ).check,
    ).toBe(true);
  });

  it("repeatable quest is still capped within the current period", () => {
    expect(
      isAvailableUserQuests(
        {
          ...repeatable,
          previousCompletes: 1,
          periodCompletes: 1,
          periodStartAt: new Date(),
        },
        user,
      ).check,
    ).toBe(false);
  });

  it.each(["daily", "weekly", "monthly"] as const)(
    "repeatable quest (%s) ignores the lifetime attempt cap after a period reset",
    (retryDelay) => {
      // Regression (ticket UrjRkVYlhP): a daily battle pyramid with 100/100 lifetime attempts
      // stayed locked with "Quest has been attempted too many times" after the daily reset.
      const result = isAvailableUserQuests(
        {
          ...repeatable,
          retryDelay,
          maxCompletes: 100,
          previousAttempts: 100,
          previousCompletes: 100,
          periodCompletes: 8,
          periodStartAt: priorPeriod,
        },
        user,
      );
      expect(result.check).toBe(true);
      expect(result.message).not.toContain("attempted too many times");
    },
  );

  it("repeatable quest at the lifetime attempt cap is still limited by its period cap", () => {
    const result = isAvailableUserQuests(
      {
        ...repeatable,
        previousAttempts: 100,
        previousCompletes: 100,
        periodCompletes: 1,
        periodStartAt: new Date(),
      },
      user,
    );
    expect(result.check).toBe(false);
    expect(result.message).toContain("Quest limit for this period reached");
    expect(result.message).not.toContain("attempted too many times");
  });

  it("one-shot quest (retryDelay none) keeps its lifetime attempt cap", () => {
    expect(
      isAvailableUserQuests(
        { ...repeatable, retryDelay: "none", previousAttempts: 100 },
        user,
      ).message,
    ).toContain("Quest has been attempted too many times");
  });

  it("one-shot quest (retryDelay none) keeps its lifetime cap", () => {
    expect(
      isAvailableUserQuests(
        { ...repeatable, retryDelay: "none", previousCompletes: 1 },
        user,
      ).check,
    ).toBe(false);
  });

  it.each(["none", "daily", "weekly", "monthly"] as const)(
    "Special quests ignore completion and attempt caps with %s retries",
    (retryDelay) => {
      expect(
        isAvailableUserQuests(
          {
            ...repeatable,
            questType: "special",
            retryDelay,
            maxAttempts: 0,
            maxCompletes: 0,
            previousCompletes: 1000,
            previousAttempts: 1000,
            periodCompletes: 1000,
            periodStartAt: new Date(),
          },
          user,
        ).check,
      ).toBe(true);
    },
  );

  it("Special quests still require prerequisites and respect dates", () => {
    expect(
      isAvailableUserQuests(
        { ...repeatable, questType: "special", prerequisiteQuestId: "missing" },
        user,
      ),
    ).toMatchObject({ check: false, message: expect.stringContaining("prerequisite") });
    expect(
      isAvailableUserQuests(
        { ...repeatable, questType: "special", startsAt: "2999-01-01T00:00:00Z" },
        user,
      ).check,
    ).toBe(false);
    expect(
      isAvailableUserQuests(
        { ...repeatable, questType: "special", endsAt: "2000-01-01T00:00:00Z" },
        user,
      ).check,
    ).toBe(false);
  });

  it("does not expose a quest before its configured start date", () => {
    expect(
      isAvailableUserQuests(
        { ...repeatable, startsAt: "2999-01-01T00:00:00.000Z" },
        user,
      ),
    ).toMatchObject({ check: false, message: expect.stringContaining("future") });
  });

  it("allows a quest after its configured start date", () => {
    expect(
      isAvailableUserQuests(
        { ...repeatable, startsAt: "2000-01-01T00:00:00.000Z" },
        user,
      ).check,
    ).toBe(true);
  });

  it("allows a quest before its end date and rejects it afterwards", () => {
    expect(
      isAvailableUserQuests({ ...repeatable, endsAt: "2999-01-01T00:00:00.000Z" }, user)
        .check,
    ).toBe(true);
    expect(
      isAvailableUserQuests({ ...repeatable, endsAt: "2000-01-01T00:00:00.000Z" }, user)
        .check,
    ).toBe(false);
  });
});
