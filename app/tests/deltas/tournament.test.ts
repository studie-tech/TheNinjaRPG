import { expect, it } from "bun:test";
import { getEventParticipationUpdate } from "@/deltas/tournament";

it("marks the cached profile as an event participant once", () => {
  const profile = { isEventParticipant: false, notifications: [] };
  expect(getEventParticipationUpdate(profile)).toEqual({
    isEventParticipant: true,
    notifications: [],
  });
  const participant = { isEventParticipant: true };
  expect(getEventParticipationUpdate(participant)).toBe(participant);
});
