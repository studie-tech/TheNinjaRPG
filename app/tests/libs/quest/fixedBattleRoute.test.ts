import { describe, expect, it } from "bun:test";
import { isQuestComplete } from "@/libs/objectives";
import { getNewTrackers } from "@/libs/quest";
import { AllObjectives, DefeatOpponents } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";

const mark = (id: string, longitude: number, nextObjectiveId?: string) =>
  DefeatOpponents.parse({
    id,
    task: "defeat_opponents",
    sector: 51,
    longitude,
    latitude: 4,
    completionOutcome: "Win",
    opponentAIs: [{ ids: ["wolf"], number: 1, quantity: 1 }],
    nextObjectiveId,
  });

const patrol = (kind: "solo" | "team" | "random" | "same mark" = "solo") => {
  const first = mark("first", 6, "last");
  const second = mark("last", kind === "same mark" ? 6 : 8);
  if (kind === "random") second.locationType = "random";
  const quest = trackerQuest("patrol", [first, second], "event", {
    consecutiveObjectives: true,
    teamEnabled: kind === "team",
  });
  const user = trackerUser([quest], [], {
    sector: 51,
    longitude: 1,
    latitude: 2,
    status: "BATTLE",
    tutorialOn: false,
  });
  // Combat loads the authored objectives alongside the player's saved rolls.
  user.questData = getNewTrackers(structuredClone(user), [{ task: "any" }]).trackers;
  return user;
};

type Player = ReturnType<typeof patrol>;
const finish = (user: Player, objectiveId?: string) => {
  const result = getNewTrackers(
    user,
    [{ task: "defeat_opponents", contentId: "wolf", text: "Won" }],
    {
      inWarTornSector: false,
      isWarParticipant: false,
      questBattleSource: objectiveId ? { questId: "patrol", objectiveId } : undefined,
    },
  );
  user.questData = result.trackers;
  return result.trackers[0]!;
};

describe("Fixed solo battle routes", () => {
  it("uses the preloaded source even when the combatant has moved in the arena", () => {
    const user = patrol();
    const quest = user.userQuests[0]!.quest;
    const first = finish(user, "first");
    expect(first.goals.map((g) => g.done)).toEqual([true, false]);
    expect(isQuestComplete(quest, first)).toBe(false);
    expect(finish(user, "first").goals.map((g) => g.done)).toEqual([true, false]);
    expect(isQuestComplete(quest, finish(user, "last"))).toBe(true);
  });
  it("keeps a legacy result at the mark active before settlement", () => {
    const user = patrol();
    expect(finish(user).goals.map((g) => g.done)).toEqual([true, false]);
    expect(finish(user).goals.map((g) => g.done)).toEqual([true, true]);
  });
  it("settles only the originating wave when each fight has a failure branch", () => {
    const user = patrol("same mark");
    const { objectives } = user.userQuests[0]!.quest.content;
    for (const fight of objectives) {
      if (fight.task === "defeat_opponents") fight.failObjectiveId = "lost";
    }
    objectives.push(AllObjectives.parse({ id: "lost", task: "fail_quest" }));
    const legacy = finish(structuredClone(user));
    expect(legacy.goals.slice(0, 2).every((g) => g.done)).toBe(true);
    const done = (id: string) =>
      finish(user, id)
        .goals.slice(0, 2)
        .map((g) => g.done);
    expect(done("first")).toEqual([true, false]);
    expect(done("first")).toEqual([true, false]);
    expect(done("last")).toEqual([true, true]);
  });
  it("retains out-of-order credit", () => {
    const user = patrol();
    user.questData![0]!.goals[1]!.done = true;
    expect(finish(user, "first").goals.map((g) => g.done)).toEqual([true, true]);
  });
  it.each(["same mark", "random", "team"] as const)(
    "preserves %s kill matching",
    (kind) => {
      expect(finish(patrol(kind), "first").goals.map((g) => g.done)).toEqual([
        true,
        true,
      ]);
    },
  );
});
