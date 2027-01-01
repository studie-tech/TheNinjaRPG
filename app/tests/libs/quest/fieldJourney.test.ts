import { describe, expect, it } from "bun:test";
import { getGlobeQuestGoals } from "@/libs/mapLocations";
import { getActiveObjectives } from "@/libs/quest";
import {
  fieldRoute,
  fieldWalkProximity,
  stageFieldRoute,
} from "@/libs/quest/fieldJourney";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { QuestTracker } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const map = sectorMap(7, 7);
const journey = {
  label: "Walk to the river",
  via: { longitude: 2, latitude: 2, label: "Meet the scouts" },
  companions: [
    { ...dutyOfficer, name: "Guide", lead: true as const },
    { ...dutyOfficer, name: "Scout" },
  ],
};
const target = {
  id: "river",
  task: "move_to_location",
  sectorType: "user_village",
  locationType: "random",
  sector: 5,
  longitude: 1,
  latitude: 1,
  journey,
};
const progress = { id: "river", sector: 1, longitude: 0, latitude: 4, done: false };
const routeFor = (
  goal: object = progress,
  objective: object = target,
  attempt: object = {},
  focus?: string,
) => {
  const quest = trackerQuest("bridge", [objective]);
  const tracker = QuestTracker.parse({ id: quest.id, goals: [goal] });
  const user = trackerUser([{ quest, ...attempt }], [tracker]);
  return fieldRoute(
    map,
    getActiveObjectives(user, "map"),
    user.userQuests,
    [tracker],
    [],
    focus,
  );
};

describe("player-led field journeys", () => {
  it("stages the rendezvous separately and walks to the rolled tile, including column zero", () => {
    const route = routeFor();
    if (!route) throw new Error("Missing river route");
    const origin = { x: 3, y: 3 };
    const waiting = stageFieldRoute(route, false, origin, map);
    expect(waiting.label).toBe(journey.via.label);
    expect(waiting.anchor).toEqual({ kind: "tile", sector: 1, x: 2, y: 2 });
    expect(
      new Set(waiting.guests?.map((g) => `${g.longitude}:${g.latitude}`)).size,
    ).toBe(2);
    expect(
      waiting.guests?.some((g) => g.npcWalk?.lead || g.npcWalk?.follow !== undefined),
    ).toBe(false);
    const walking = stageFieldRoute(route, true, origin, map);
    expect(walking.anchor).toEqual({ kind: "tile", sector: 1, x: 0, y: 4 });
    expect(walking.guests?.map((g) => g.userId)).toEqual(
      waiting.guests?.map((g) => g.userId),
    );
    expect(walking.guests?.[0]?.npcWalk?.lead?.destination).toEqual({ x: 0, y: 4 });
    expect(walking.guests?.[1]?.npcWalk?.follow).toBeDefined();
  });
  it("does not stage the wrong quest, stale targets, hidden goals or an unavailable NPC", () => {
    expect(routeFor(progress, target, {}, "other")).toBeUndefined();
    expect(routeFor({ ...progress, done: true })).toBeUndefined();
    expect(routeFor({ ...progress, sector: 2 })).toBeUndefined();
    expect(routeFor({ id: "river", done: false })).toBeUndefined();
    expect(routeFor(progress, target, { completed: 1 })).toBeUndefined();
    expect(routeFor(progress, { ...target, hideLocation: true })).toBeUndefined();
    expect(
      routeFor(progress, { ...target, overworldPlacementId: "wanderer" }),
    ).toBeUndefined();
  });
  it("hands off to the dialogue when the pickup and destination are both in reach", () => {
    const route = routeFor(progress, {
      id: "river",
      task: "dialog",
      journey: {
        ...journey,
        via: { ...journey.via, action: "Meet the scouts" },
        destination: { sector: 1, longitude: 2, latitude: 3 },
      },
    });
    if (!route) throw new Error("Missing river route");
    expect(fieldWalkProximity(route, 2, 3, false)).toBe("pickup");
    expect(fieldWalkProximity(route, 2, 3, true)).toBe("handoff");
    expect(fieldWalkProximity(route, 2, 2, true)).toBe("handoff");
    expect(fieldWalkProximity(route, 2, 1, true)).toBeNull();
  });
  it("marks an explicit sector zero destination before the dialogue has a tracker location", () => {
    const question = {
      id: "river",
      task: "dialog",
      journey: { ...journey, destination: { sector: 0, longitude: 2, latitude: 3 } },
    };
    const user = trackerUser(
      [trackerQuest("bridge", [question], "story")],
      [{ id: "bridge", goals: [{ id: "river", done: false }] }],
      { tutorialOn: false },
    );
    expect(getGlobeQuestGoals(user)).toMatchObject([
      { sector: 0, tile: { col: 2, row: 3 } },
    ]);
  });
  it("marks the actual dialogue destination instead of a prior inherited tile", () => {
    const question = {
      id: "river",
      task: "dialog",
      journey: { ...journey, destination: { sector: 1, longitude: 4, latitude: 6 } },
    };
    expect(routeFor(progress, question)?.anchor).toEqual({
      kind: "tile",
      sector: 1,
      x: 4,
      y: 6,
    });
    const user = trackerUser(
      [trackerQuest("bridge", [question])],
      [{ id: "bridge", goals: [progress] }],
      { tutorialOn: false },
    );
    expect(getGlobeQuestGoals(user)[0]?.tile).toEqual({ col: 4, row: 6 });
  });
});

it("keeps local actions within reach without widening a movement goal", () => {
  const route = routeFor();
  if (!route) throw new Error("Missing river route");
  expect(fieldWalkProximity(route, 2, 3, false)).toBeNull();
  const via = { ...journey.via, action: "Read the tracks" };
  expect(
    fieldWalkProximity({ ...route, journey: { ...journey, via } }, 2, 3, false),
  ).toBe("pickup");
  expect(fieldWalkProximity({ ...route, logbook: true }, 0, 5, false)).toBe("handoff");
  expect(fieldWalkProximity(route, 0, 5, false)).toBeNull();
});
