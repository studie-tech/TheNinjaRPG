import { expect, it } from "bun:test";
import { getActiveObjective } from "@/libs/objectives";
import { pendingFieldDelivery } from "@/libs/quest";
import { getQuestRouteChange, hasPendingRouteChoice } from "@/libs/quest/routeChoice";
import { QuestTracker } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";

const setup = () => {
  const id = "parcel";
  const quest = trackerQuest(
    id,
    [
      {
        id: "collect",
        task: "collect_item",
        collectItemIds: ["parcel"],
        nextObjectiveId: "offer",
      },
      {
        id: "offer",
        task: "dialog",
        nextObjectiveId: [
          { text: "Here it is.", nextObjectiveId: "give" },
          { text: "I lost it.", nextObjectiveId: "lost" },
        ],
      },
      {
        id: "give",
        task: "deliver_item",
        deliverItemIds: ["parcel"],
        delete_on_complete: true,
        nextObjectiveId: "join",
      },
      {
        id: "lost",
        task: "dialog",
        nextObjectiveId: [{ text: "I’ll sign.", nextObjectiveId: "join" }],
      },
      {
        id: "join",
        task: "dialog",
        nextObjectiveId: [{ text: "Thanks.", nextObjectiveId: "end" }],
      },
      { id: "end", task: "win_quest" },
    ],
    "event",
    {
      consecutiveObjectives: true,
      content: { postDialogue: { meeting: { reader: {} } } },
    },
  );
  const tracker = QuestTracker.parse({
    id,
    goals: [
      { id: "collect", done: true, collected: true, selectedNextObjectiveId: "offer" },
      { id: "offer", done: true, collected: true, selectedNextObjectiveId: "give" },
      { id: "give", selectedNextObjectiveId: "join" },
      { id: "lost" },
      { id: "join" },
      { id: "end" },
    ],
  });
  const user = trackerUser([quest], [tracker]);
  const entry = user.userQuests[0]!;
  const change = () => getQuestRouteChange(entry, tracker);
  return { entry, tracker, user, change, objectives: entry.quest.content.objectives };
};
it("allows only the original alternate reply before delivery", () => {
  const { entry, tracker, user, change } = setup();
  expect(hasPendingRouteChoice(user)).toBe(true);
  const choice = change()!;
  expect(choice.description).toContain("I lost it.");
  expect(choice.answer.id).toBe("offer");
  expect(choice.nextObjectiveId).toBe("lost");
  choice.answer.selectedNextObjectiveId = choice.nextObjectiveId;
  expect(getActiveObjective(entry.quest, tracker)?.id).toBe("lost");
  expect(change()).toBeUndefined();
  expect(hasPendingRouteChoice(user)).toBe(false);
});
it("requires a saved promise, but no prefilled destination for the untouched delivery", () => {
  const { tracker, change } = setup();
  tracker.goals[2]!.selectedNextObjectiveId = undefined;
  expect(change()?.nextObjectiveId).toBe("lost");
  tracker.goals[1]!.selectedNextObjectiveId = undefined;
  expect(change()).toBeUndefined();
});
it("cannot change routes after delivery, payment or any downstream progress", () => {
  for (const id of ["give", "lost", "join", "end"]) {
    for (const progress of [
      { done: true },
      { collected: true },
      { partyEffectsApplied: true },
      { value: 1 },
    ]) {
      const { tracker, change } = setup();
      Object.assign(tracker.goals.find((g) => g.id === id)!, progress);
      expect(change()).toBeUndefined();
    }
  }
});
it("leaves other collection routes, rewards and retired choices alone", () => {
  for (const [index, patch] of [
    [0, { collectItemIds: ["other"] }],
    [1, { reward_money: 5 }],
    [2, { delete_on_complete: false }],
    [2, { deliverItemIds: ["parcel", "other"] }],
    [2, { reward_items: [{ ids: ["prize"], quantity: 1, number: 100 }] }],
    [3, { nextObjectiveId: [{ text: "Shortcut", nextObjectiveId: "end" }] }],
    [3, { reward_exp: 1000 }],
    [3, { liveSpeaker: true }],
    [4, { task: "win_quest" }],
  ] as const) {
    const { objectives, change } = setup();
    Object.assign(objectives[index]!, patch);
    expect(change()).toBeUndefined();
  }
});
it("leaves closed, team, isolated and failed attempts alone", () => {
  for (const patch of [
    { completed: 1 },
    { endAt: new Date() },
    { isolated: true },
    { pendingRewardChoice: {} },
  ]) {
    const { entry, change } = setup();
    Object.assign(entry, patch);
    expect(change()).toBeUndefined();
  }
  for (const patch of [
    { teamEnabled: true },
    { questType: "story" },
    { consecutiveObjectives: false },
  ]) {
    const { entry, change } = setup();
    Object.assign(entry.quest, patch);
    expect(change()).toBeUndefined();
  }
  for (const patch of [{ party: {} }, { failed: true }]) {
    const { tracker, change } = setup();
    Object.assign(tracker, patch);
    expect(change()).toBeUndefined();
  }
});

it("offers the promised parcel on the map only at the saved delivery location", () => {
  const { entry, user, objectives, tracker } = setup();
  Object.assign(objectives[2]!, {
    sectorType: "specific",
    sector: 1,
    longitude: 0,
    latitude: 7,
    item_name: "Parcel",
  });
  const here = { ...user, status: "AWAKE" as const, longitude: 0, latitude: 7 };
  const expected = { attempt: entry.id, objectiveId: "give", name: "Parcel" };
  expect(pendingFieldDelivery(here)).toEqual(expected);
  expect(pendingFieldDelivery(structuredClone(here))).toEqual(expected);
  for (const patch of [
    { sector: 2 },
    { longitude: 1 },
    { latitude: 0 },
    { status: "BATTLE" },
  ] as const)
    expect(pendingFieldDelivery({ ...here, ...patch })).toBeUndefined();
  Object.assign(tracker.goals[2]!, { sector: 1, longitude: 2, latitude: 7 });
  expect(pendingFieldDelivery(here)).toBeUndefined();
  tracker.goals[2]!.longitude = 0;
  expect(pendingFieldDelivery(here)).toEqual(expected);
  entry.quest.hidden = true;
  expect(pendingFieldDelivery(here)).toBeUndefined();
  entry.quest.hidden = false;
  entry.quest.endsAt = "1999-01-01";
  expect(pendingFieldDelivery(here)).toBeUndefined();
  entry.quest.endsAt = null;
  tracker.goals[1]!.selectedNextObjectiveId = "lost";
  expect(pendingFieldDelivery(here)).toBeUndefined();
  tracker.goals[1]!.selectedNextObjectiveId = "give";
  tracker.goals[2]!.done = true;
  expect(pendingFieldDelivery(here)).toBeUndefined();
});
