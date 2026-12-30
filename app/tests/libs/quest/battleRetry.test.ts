import { describe, expect, it } from "bun:test";
import { canRetryQuestBattle } from "@/libs/objectives";
import { applyQuestResets, getNewTrackers } from "@/libs/quest";
import { getReward } from "@/libs/quest/rewards";
import { trackerQuest, trackerUser } from "../../setup/quest";

// ---------------------------------------------------------------------------
// The "Retry Battle" button on a start_battle objective must only be offered while
// the lost battle is still the open objective. A loss that routes to a
// failObjectiveId branch completes the objective, so retrying it would only
// advance the quest into its fail branch.
// ---------------------------------------------------------------------------

const AI_ID = "ai-1";

/** A start_battle objective against one AI, optionally routing losses to `failId`. */
const battleObjective = (failId?: string) => ({
  id: "battle",
  task: "start_battle" as const,
  description: "",
  successDescription: "",
  completionOutcome: "Win",
  opponentAIs: [{ ids: [AI_ID], number: 1, quantity: 1 }],
  nextObjectiveId: "won",
  ...(failId ? { failObjectiveId: failId } : {}),
});

/** A terminal objective of the given task. */
const terminalObjective = (id: string, task: "win_quest" | "fail_quest") =>
  ({ id, task, description: "", successDescription: "" }) as unknown;

/** Minimal consecutive quest containing the supplied objectives. */
const makeQuest = (objectives: unknown[]) =>
  trackerQuest("q1", objectives as object[], "story", {
    consecutiveObjectives: true,
    maxAttempts: 1,
    maxCompletes: 1,
  });

/** User parked on the battle objective of `quest`. */
const makeUser = (quest: ReturnType<typeof makeQuest>) =>
  trackerUser(
    [{ quest, previousAttempts: 1 }],
    [{ id: quest.id, startAt: new Date(), goals: [{ id: "battle", done: false }] }],
  );

/** Battle goal after the player lost against the quest AI. */
const goalAfterLoss = (quest: ReturnType<typeof makeQuest>) =>
  getNewTrackers(makeUser(quest), [
    { task: "start_battle", text: "Lost", contentId: AI_ID },
  ])
    .trackers.find((t) => t.id === quest.id)
    ?.goals.find((g) => g.id === "battle");

describe("quest claims without a saved tracker", () => {
  const reward = { reward_money: 100 };

  it("does not mistake an unavailable battle for a completed objective", () => {
    const quest = trackerQuest("climb", [battleObjective()], "battlepyramid", {
      requiredLevel: 70,
      content: { reward },
    });
    const result = getReward(trackerUser([quest]), quest.id);
    expect(result.trackers).toHaveLength(0);
    expect(result.resolved).toBe(false);
    expect(result.rewards.reward_money).toBe(0);
  });

  it("still awards an available quest with no objectives", () => {
    const quest = trackerQuest("gift", [], "event", { content: { reward } });
    const result = getReward(trackerUser([quest]), quest.id);
    expect(result.resolved).toBe(true);
    expect(result.rewards.reward_money).toBe(100);
  });
});

describe("battle descriptions during reward collection", () => {
  it.each([
    ["Lost", "Win"],
    ["Draw", "Win"],
    ["Fled", "Win"],
    ["Lost", "Any"],
  ])(
    "keeps the %s result when collecting a %s objective",
    (text, completionOutcome) => {
      const battle = {
        ...battleObjective("lost"),
        completionOutcome,
        successDescription: "You won.",
        failDescription: "Lost",
        drawDescription: "Draw",
        fleeDescription: "Fled",
        reward_exp: 25,
      };
      const quest = makeQuest([
        battle,
        {
          id: "won",
          task: "dialog",
          nextObjectiveId: [{ text: "Done", nextObjectiveId: "finish" }],
        },
        {
          id: "lost",
          task: "dialog",
          nextObjectiveId: [{ text: "Retry", nextObjectiveId: "finish" }],
        },
        terminalObjective("finish", "win_quest"),
      ]);
      const user = makeUser(quest);
      const result = getNewTrackers(user, [
        { task: "start_battle", text, contentId: AI_ID },
      ]);
      expect(result.notifications).toEqual([text]);
      user.questData = structuredClone(result.trackers);
      const claim = getReward(user, quest.id);
      expect(claim.notifications).not.toContain("You won.");
      expect(claim.rewards.reward_exp).toBe(25);
      user.questData = claim.trackers;
      expect(getReward(user, quest.id).rewards.reward_exp).toBe(0);
    },
  );

  it("retains a saved victory and the next objective’s own message", () => {
    const quest = makeQuest([
      { ...battleObjective("lost"), successDescription: "You won." },
      { id: "won", task: "win_quest", successDescription: "Take your prize." },
      terminalObjective("lost", "fail_quest"),
    ]);
    const user = makeUser(quest);
    user.questData = getNewTrackers(user, [
      { task: "start_battle", text: "Won", contentId: AI_ID },
    ]).trackers;
    expect(getReward(user, quest.id).notifications).toEqual([
      "You won.",
      "Take your prize.",
    ]);
  });
});

describe("canRetryQuestBattle", () => {
  it("allows a retry only for a lost objective that is still open", () => {
    expect(canRetryQuestBattle({ recentlyDied: true, done: false })).toBe(true);
    expect(canRetryQuestBattle({ recentlyDied: true, done: true })).toBe(false);
    expect(canRetryQuestBattle({ recentlyDied: false, done: false })).toBe(false);
    expect(canRetryQuestBattle(undefined)).toBe(false);
  });
});

describe("start_battle loss and retry eligibility", () => {
  it.each(["Lost", "Fled", "Draw"] as const)(
    "waits for an explicit retry after %s, including on reload",
    (text) => {
      const quest = makeQuest([
        battleObjective(),
        terminalObjective("won", "win_quest"),
      ]);
      const user = makeUser(quest);
      user.status = "AWAKE";
      const source = { questId: quest.id, objectiveId: "battle" };
      expect(
        getNewTrackers(user, []).consequences.some((c) => c.type === "combat"),
      ).toBe(true);
      const result = getNewTrackers(
        user,
        [{ task: "start_battle", text, contentId: AI_ID }],
        { inWarTornSector: false, isWarParticipant: false, questBattleSource: source },
      );
      user.questData = structuredClone(result.trackers);
      const idle = getNewTrackers(user, [{ task: "any" }]);
      expect(idle.consequences.some((c) => c.type === "combat")).toBe(false);
      user.questData = idle.trackers;
      const retry = getNewTrackers(user, [{ task: "retry_battle", ...source }]);
      expect(retry.consequences.filter((c) => c.type === "combat")).toMatchObject([
        { ...source, ids: [AI_ID] },
      ]);
      expect(retry.trackers[0]?.goals[0]?.recentlyDied).toBe(false);
    },
  );

  it.each([
    ["Fled", "Flee"],
    ["Draw", "Draw"],
  ] as const)(
    "does not retry a %s completion, failure branch or combat lesson",
    (text, completionOutcome) => {
      for (const battle of [
        { ...battleObjective(), completionOutcome },
        battleObjective("lost"),
        { ...battleObjective(), combatLesson: "First Spar" },
      ]) {
        const quest = makeQuest([
          battle,
          terminalObjective("won", "win_quest"),
          terminalObjective("lost", "fail_quest"),
        ]);
        const result = getNewTrackers(makeUser(quest), [
          { task: "start_battle", text, contentId: AI_ID },
        ]);
        const goal = result.trackers[0]?.goals.find((g) => g.id === "battle");
        expect(goal?.done).toBe(!("combatLesson" in battle));
        expect(goal?.recentlyDied).toBeFalsy();
        if ("failObjectiveId" in battle)
          expect(goal?.selectedNextObjectiveId).toBe("lost");
      }
    },
  );

  it("keeps the battle retryable when a loss has no fail branch", () => {
    const quest = makeQuest([battleObjective(), terminalObjective("won", "win_quest")]);
    const goal = goalAfterLoss(quest);

    expect(goal?.recentlyDied).toBe(true);
    expect(goal?.done).toBeFalsy();
    expect(canRetryQuestBattle(goal)).toBe(true);
  });

  it("does not offer a retry once a loss routed the quest into its fail branch", () => {
    const quest = makeQuest([
      battleObjective("lost"),
      terminalObjective("won", "win_quest"),
      terminalObjective("lost", "fail_quest"),
    ]);
    const goal = goalAfterLoss(quest);

    expect(goal?.done).toBe(true);
    expect(goal?.selectedNextObjectiveId).toBe("lost");
    expect(canRetryQuestBattle(goal)).toBe(false);
  });
});

describe("reader replies that return to an earlier question", () => {
  const hint = "Try a larger body of water.";
  const afterWin = (description = hint, teamEnabled = false, reader = true) => {
    const quest = trackerQuest(
      "riddle",
      [
        { ...battleObjective(), successDescription: "You won.", reward_exp: 25 },
        // A reset may precede the reply in storage order.
        { id: "again", task: "reset_quest", description, resetObjectiveId: "won" },
        {
          id: "won",
          task: "dialog",
          nextObjectiveId: [
            { text: "Lake", nextObjectiveId: "again" },
            { text: "Ocean", nextObjectiveId: "end" },
          ],
        },
        { id: "end", task: "win_quest" },
      ],
      "event",
      {
        consecutiveObjectives: true,
        teamEnabled,
        content: reader
          ? { postDialogue: { meeting: { reader: {} }, topics: [] } }
          : {},
      },
    );
    const user = makeUser(quest);
    user.questData = getNewTrackers(user, [
      { task: "start_battle", text: "Won", contentId: AI_ID },
    ]).trackers;
    return user;
  };
  it("explains a retry without repeating the victory or paying it twice", () => {
    const user = afterWin("<p>Try a larger body of water.</p>");
    const claim = getReward(user, "riddle", "again");
    expect(claim.retryHint).toBe(hint);
    expect(claim.notifications).toEqual([]);
    expect(claim.rewards.reward_exp).toBe(25);
    expect(claim.resolved).toBe(false);
    user.questData = applyQuestResets(
      claim.trackers,
      claim.consequences.filter((c) => c.type === "reset_quest"),
    );
    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    const repeat = getReward(user, "riddle", "again");
    expect(repeat.retryHint).toBe(hint);
    expect(repeat.rewards.reward_exp).toBe(0);
  });

  it("leaves other branches, passive rechecks and ordinary resets alone", () => {
    const user = afterWin();
    const answer = getReward(user, "riddle", "end");
    expect(answer.retryHint).toBeUndefined();
    expect(answer.notifications).toContain("You won.");
    for (const other of [
      afterWin("", false),
      afterWin(hint, true),
      afterWin(hint, false, false),
    ]) {
      const result = getReward(other, "riddle", "again");
      expect(result.retryHint).toBeUndefined();
      expect(result.notifications).toContain("You won.");
    }
    const pending = afterWin();
    const reset = getReward(pending, "riddle", "again");
    pending.questData = reset.trackers;
    expect(getReward(pending, "riddle", "again").retryHint).toBeUndefined();
    expect(getReward(pending, "riddle").retryHint).toBeUndefined();
  });
});

describe("same-tile field battle retries", () => {
  const tile = { sector: 122, longitude: 8, latitude: 11 };
  const source = { questId: "field", objectiveId: "battle" };
  const retry = { task: "retry_battle" as const, ...source };
  const run = (
    text: "Fled" | "Lost" | "Draw" | "Won",
    change: object = {},
    questChange: object = {},
    objectiveId = "battle",
  ) => {
    const quest = trackerQuest(
      "field",
      [
        {
          ...battleObjective(),
          task: "defeat_opponents",
          sectorType: "specific",
          locationType: "specific",
          ...tile,
          ...change,
        },
        terminalObjective("won", "win_quest") as object,
        terminalObjective("lost", "fail_quest") as object,
      ],
      "event",
      { consecutiveObjectives: true, ...questChange },
    );
    const user = trackerUser([quest], [], {
      ...tile,
      status: "AWAKE",
      tutorialOn: false,
    });
    user.questData = getNewTrackers(user, [{ task: "any" }]).trackers;
    user.questData = getNewTrackers(
      user,
      [{ task: "defeat_opponents", text, contentId: AI_ID }],
      {
        inWarTornSector: false,
        isWarParticipant: false,
        questBattleSource: { ...source, objectiveId },
      },
    ).trackers;
    return user;
  };
  it.each(["Fled", "Draw", "Lost"] as const)(
    "holds %s across passive checks but allows the marked fight",
    (text) => {
      const u = run(text);
      expect(u.questData?.[0]?.goals[0]?.recentlyDied).toBe(true);
      const combat = (tasks: Parameters<typeof getNewTrackers>[1]) =>
        getNewTrackers(u, tasks).consequences.filter((c) => c.type === "combat");
      expect(combat([{ task: "any" }, { task: "defeat_opponents" }])).toHaveLength(0);
      expect(combat([{ ...retry, objectiveId: "other" }])).toHaveLength(0);
      expect(
        combat([retry, { task: "any" }, { task: "defeat_opponents" }]),
      ).toHaveLength(1);
      u.latitude++;
      expect(combat([retry])).toHaveLength(0);
      u.questData = getNewTrackers(u, [{ task: "any" }]).trackers;
      u.latitude--;
      expect(combat([{ task: "defeat_opponents" }])).toHaveLength(1);
    },
  );
  it("never holds a completed, branched, shared, bound or unrelated fight", () => {
    for (const u of [
      run("Won"),
      run("Fled", { failObjectiveId: "lost" }),
      run("Fled", { completionOutcome: "Flee" }),
      run("Fled", { battleResultOnly: true }),
      run("Fled", { overworldPlacementId: "speaker" }),
      run("Fled", {}, { teamEnabled: true }),
      run("Fled", {}, {}, "other"),
    ])
      expect(u.questData?.[0]?.goals[0]?.recentlyDied).not.toBe(true);
  });
});
