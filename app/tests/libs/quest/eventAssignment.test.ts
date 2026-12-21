import { describe, expect, it } from "bun:test";
import { eventAssignmentOnSave } from "@/libs/quest/eventAssignment";

const mission = { questType: "mission", hidden: false } as const;
const hiddenMission = { questType: "mission", hidden: true } as const;
const event = { questType: "event", hidden: false } as const;
const hiddenEvent = { questType: "event", hidden: true } as const;

describe("eventAssignmentOnSave", () => {
  it("restarts a published quest for everyone when it turns into an event", () => {
    expect(eventAssignmentOnSave(mission, event)).toEqual({ onlyMissing: false });
  });

  it("hands nothing out while the event is still hidden", () => {
    expect(eventAssignmentOnSave(hiddenMission, hiddenEvent)).toBeNull();
    expect(eventAssignmentOnSave(mission, hiddenEvent)).toBeNull();
    expect(eventAssignmentOnSave(hiddenEvent, hiddenEvent)).toBeNull();
  });

  it("adds missing players when a hidden quest is published as an event", () => {
    expect(eventAssignmentOnSave(hiddenMission, event)).toEqual({ onlyMissing: true });
    expect(eventAssignmentOnSave(hiddenEvent, event)).toEqual({ onlyMissing: true });
  });

  it("does nothing for edits to an event that was already published", () => {
    expect(eventAssignmentOnSave(event, event)).toBeNull();
    expect(eventAssignmentOnSave(event, mission)).toBeNull();
  });
});
