import { describe, expect, it } from "bun:test";
import { canRetryQuestBattle } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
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
