import { describe, expect, it } from "bun:test";
import { stageFieldVisit } from "@/libs/quest/fieldVisit";
import { villageCast } from "@/libs/quest/villageCast";
import { dutyOfficer } from "@/libs/quest/villageOfficer";
import { encounterProblem } from "@/validators/encounter";
import { QuestTracker } from "@/validators/objectives";
import { trackerQuest, trackerUser } from "../../setup/quest";
import { sectorMap } from "../../setup/sectorMap";

const resident = { ...dutyOfficer, name: "Masked proctor" };
const field = { after: "arrive", resident };
const question = (id: string, nextObjectiveId: string) => ({
  id,
  task: "dialog",
  nextObjectiveId: [{ text: "Yes", nextObjectiveId }],
});
const quest = trackerQuest(
  "paper",
  [
    question("invitation", "arrive"),
    { id: "arrive", task: "move_to_location", nextObjectiveId: "first" },
    question("first", "added"),
    question("added", "last"),
    question("last", "find"),
    { id: "find", task: "move_to_location", nextObjectiveId: "finish" },
    question("finish", "win"),
    { id: "win", task: "win_quest" },
  ],
  "starter",
  {
    consecutiveObjectives: true,
    content: {
      postDialogue: {
        field,
        topics: [
          {
            objectiveId: "invitation",
            greetings: [{ villageId: "v1", anchor: "home", line: "A letter." }],
          },
        ],
      },
    },
  },
);
const goals = [
  { id: "invitation", done: true, selectedNextObjectiveId: "arrive" },
  {
    id: "arrive",
    done: true,
    selectedNextObjectiveId: "first",
    sector: 1,
    longitude: 2,
    latitude: 2,
  },
  { id: "first", done: true, selectedNextObjectiveId: "last" },
];
const attempt = trackerUser([quest]).userQuests;
const progress = (extra: object[] = []) => [
  QuestTracker.parse({ id: quest.id, goals: [...goals, ...extra] }),
];
const map = sectorMap(5, 5, () => ({ zone: "water", terrain: "ocean" }));
const clear = () => false;

describe("private field readers", () => {
  it("binds to a completed move and follows the selected route even if a question was added", () => {
    const def = attempt[0]?.quest;
    if (!def) throw new Error("Missing quest");
    expect(encounterProblem(def)).toBeUndefined();
    expect(
      encounterProblem({
        ...def,
        content: {
          ...def.content,
          postDialogue: {
            ...def.content.postDialogue!,
            field: { after: "first", resident },
          },
        },
      }),
    ).toContain("arrival");
    const visit = stageFieldVisit(map, attempt, progress(), clear);
    expect(visit?.story.letter.id).toBe("last");
    expect(visit?.map.anchors.at(-1)).toMatchObject({ key: "field:paper", x: 2, y: 2 });
    expect(map.anchors).toHaveLength(1);
    const actors = visit && villageCast(visit.map).actors;
    expect(actors).toHaveLength(1);
    expect(actors?.[0]).toMatchObject({
      username: resident.name,
      isStoryActor: true,
      npcInteractionType: "FRIENDLY",
    });
  });
  it("keeps a reader on clear ground even if trees block the travelling camera", () => {
    const visit = stageFieldVisit(
      map,
      attempt,
      progress(),
      (tile, check) => check !== "footing" || tile.x !== 2 || tile.y !== 1,
    );
    expect(visit?.map.anchors.at(-1)?.post?.side).toBe(1);
  });
  it("does not place the reader before arrival, across sectors, inside scenery or beyond the next stop", () => {
    const before = progress();
    before[0]!.goals[1]!.done = false;
    expect(stageFieldVisit(map, attempt, before, clear)).toBeUndefined();
    expect(
      stageFieldVisit({ ...map, sector: 2 }, attempt, progress(), clear),
    ).toBeUndefined();
    expect(stageFieldVisit(map, attempt, progress(), () => true)).toBeUndefined();
    const after = progress([
      { id: "last", done: true, selectedNextObjectiveId: "find" },
      { id: "find", done: true, selectedNextObjectiveId: "finish" },
    ]);
    expect(stageFieldVisit(map, attempt, after, clear)).toBeUndefined();
    expect(
      stageFieldVisit(
        map,
        attempt.map((a) => ({ ...a, completed: 1 })),
        progress(),
        clear,
      ),
    ).toBeUndefined();
  });
});
