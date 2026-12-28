import { describe, expect, it } from "bun:test";
import { getArrivalQuestTriggers, getNewTrackers } from "@/libs/quest";
import {
  canFinishSweep,
  SHRINE_GATE,
  SHRINE_STEPS,
  SHRINE_WELL,
  SWEEP_MS,
} from "@/libs/quest/shrineSteps";
import { getObjectiveSchema } from "@/validators/objectives";
import { trackerGoal, trackerQuest, trackerUser } from "../../setup/quest";

const gate = { tutorialOn: false, sector: 1, longitude: 22, latitude: 8 };
const well = { tutorialOn: false, sector: 1, longitude: 12, latitude: 4 };
const errand = trackerQuest(
  SHRINE_STEPS,
  [
    {
      task: "move_to_location",
      id: SHRINE_GATE,
      ...gate,
      nextObjectiveId: SHRINE_WELL,
    },
    { task: "move_to_location", id: SHRINE_WELL, ...well },
  ].map((o) =>
    getObjectiveSchema("move_to_location").parse({
      ...o,
      sectorType: "user_village",
      locationType: "specific",
    }),
  ),
  "errand",
  { consecutiveObjectives: true },
);
const finish = {
  task: "move_to_location",
  text: SHRINE_STEPS,
  contentId: SHRINE_GATE,
} as const;

describe("Shrine Steps", () => {
  it("keeps the gate pending across arrival and passive checks, then uses ordinary well arrival", () => {
    const user = trackerUser([errand], [], gate);
    expect(getArrivalQuestTriggers(user, gate).shouldCheckQuest).toBe(false);
    const arrival = getNewTrackers(user, [
      { task: "any" },
      { task: "move_to_location" },
    ]);
    expect(trackerGoal(arrival, SHRINE_STEPS, SHRINE_GATE)?.done).toBe(false);
    const swept = getNewTrackers(user, [finish]);
    expect(trackerGoal(swept, SHRINE_STEPS, SHRINE_GATE)?.done).toBe(true);
    expect(trackerGoal(swept, SHRINE_STEPS, SHRINE_WELL)?.done).toBe(false);
    const atWell = trackerUser([errand], swept.trackers, well);
    expect(getArrivalQuestTriggers(atWell, well).shouldCheckQuest).toBe(true);
    expect(
      trackerGoal(
        getNewTrackers(atWell, [{ task: "move_to_location" }]),
        SHRINE_STEPS,
        SHRINE_WELL,
      )?.done,
    ).toBe(true);
  });
  it("checks the location and scoped event and leaves cloned travel objectives alone", () => {
    const clone = { ...errand, id: "clone" };
    const elsewhere = getNewTrackers(trackerUser([errand], [], well), [finish]);
    expect(trackerGoal(elsewhere, SHRINE_STEPS, SHRINE_GATE)?.done).toBe(false);
    const wrong = getNewTrackers(trackerUser([errand, clone], [], gate), [
      { ...finish, text: clone.id },
    ]);
    expect(trackerGoal(wrong, SHRINE_STEPS, SHRINE_GATE)?.done).toBe(false);
    expect(trackerGoal(wrong, clone.id, SHRINE_GATE)?.done).toBe(true);
  });
  it("preserves the guided arrival for the tutorial", () => {
    const user = trackerUser([errand], [], {
      ...gate,
      tutorialOn: true,
      tutorialStep: 0,
    });
    expect(getArrivalQuestTriggers(user, gate).shouldCheckQuest).toBe(true);
    expect(
      trackerGoal(
        getNewTrackers(user, [{ task: "move_to_location" }]),
        SHRINE_STEPS,
        SHRINE_GATE,
      )?.done,
    ).toBe(true);
  });
  it("rejects early, cancelled, replaced or abandoned starts", () => {
    const start = new Date(0).toISOString();
    expect(canFinishSweep(start, start, SWEEP_MS - 1)).toBe(false);
    expect(canFinishSweep(start, start, SWEEP_MS)).toBe(true);
    expect(canFinishSweep(undefined, start, SWEEP_MS)).toBe(false);
    expect(canFinishSweep(new Date(10).toISOString(), start, SWEEP_MS + 20)).toBe(
      false,
    );
    expect(canFinishSweep(start, start, 60000)).toBe(false);
  });
});
