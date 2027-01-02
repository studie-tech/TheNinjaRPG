import { describe, expect, it } from "bun:test";
import { encounterProblem } from "@/validators/encounter";
import { QuestFormSchema, QuestValidator } from "@/validators/objectives";
import { trackerQuest } from "../../setup/quest";

const stop = (id: string, nextObjectiveId?: string) => ({
  id,
  task: "move_to_location",
  sectorType: "user_village",
  locationType: "specific",
  nextObjectiveId,
});
const gate = stop("gate", "ask");
const ask = {
  id: "ask",
  task: "dialog",
  nextObjectiveId: [
    { text: "Take the lane.", nextObjectiveId: "lane" },
    { text: "Take the bridge.", nextObjectiveId: "bridge" },
    { text: "Follow the river to the bridge.", nextObjectiveId: "bridge" },
  ],
};
const lane = stop("lane", "guard");
const bridge = stop("bridge", "guard");
const guard = {
  ...stop("guard"),
  task: "defeat_opponents",
  opponentAIs: [{ ids: ["watchman"], number: 1, quantity: 1 }],
  failObjectiveId: "retry",
};
const reset = { id: "retry", task: "reset_quest", resetObjectiveId: "ask" };
const objectives = [gate, ask, guard, reset, bridge, lane];
const conversation = { line: "Which road?", questions: [] };
const scene = {
  briefing: conversation,
  steps: [gate, ask, lane, bridge, guard].map(({ id }) => ({
    ...conversation,
    objectiveId: id,
    anchor: id,
    action: "Continue",
    label: "Visit",
    seconds: 0,
    followUp: "",
  })),
  handIn: { ...conversation, objectiveId: "gate", label: "Report back" },
};
const problem = (
  nodes: Parameters<typeof encounterProblem>[0]["content"]["objectives"],
  encounter = scene,
) =>
  encounterProblem({
    questType: "mission",
    consecutiveObjectives: true,
    teamEnabled: false,
    content: { encounter, objectives: nodes },
  });

describe("Village dialogue branches", () => {
  it("accepts converging answers and a shared retry in either village sector mode", () => {
    for (const requiredVillage of [null, "home"]) {
      const nodes = objectives.map((o) =>
        requiredVillage && "sectorType" in o
          ? { ...o, sectorType: "specific", sector: 5 }
          : o,
      );
      const quest = trackerQuest("roads", nodes, "mission", {
        consecutiveObjectives: true,
        content: { encounter: scene },
        requiredVillage,
        description: "Choose the road.",
        successDescription: "Arrived.",
        startsAt: null,
        tierLevel: null,
      });
      const draft = QuestFormSchema.parse(quest);
      expect(QuestValidator.parse(draft).content.objectives).toContainEqual(
        expect.objectContaining(ask),
      );
    }
  });

  it("rejects a reset past an inventory grant or onto only one branch", () => {
    for (const resetObjectiveId of ["lane", "bridge"]) {
      expect(
        problem([gate, ask, lane, bridge, guard, { ...reset, resetObjectiveId }]),
      ).toContain("On defeat");
    }
    const pickup = { ...lane, task: "collect_item", collectItemIds: ["parcel"] };
    expect(problem([gate, ask, pickup, bridge, guard, reset])).toContain("last item");
    expect(
      problem([
        gate,
        ask,
        pickup,
        bridge,
        guard,
        { ...reset, resetObjectiveId: "guard" },
      ]),
    ).toBeUndefined();
  });

  it("requires a located first stop and instant choices without NPC bindings or ambushes", () => {
    expect(problem([ask, gate, lane, bridge, guard, reset])).toContain("Start");
    for (const patch of [{ seconds: 1 }, { followUp: "Go." }]) {
      const steps = scene.steps.map((s) =>
        s.objectiveId === "ask" ? { ...s, ...patch } : s,
      );
      expect(problem(objectives, { ...scene, steps })).toContain("immediately");
    }
    for (const patch of [{ overworldPlacementId: "npc" }, { attackers: [{}] }]) {
      expect(
        problem([gate, { ...ask, ...patch }, lane, bridge, guard, reset]),
      ).toContain("NPC bindings");
    }
  });

  it("requires text and a real stop for every choice, including the last", () => {
    for (const choice of [
      { text: "  ", nextObjectiveId: "bridge" },
      { text: "Leave" },
      { text: "Leave", nextObjectiveId: "missing" },
      { text: "Leave", nextObjectiveId: "retry" },
    ]) {
      const invalid = { ...ask, nextObjectiveId: [...ask.nextObjectiveId, choice] };
      expect(problem([gate, invalid, lane, bridge, guard, reset])).toContain("next");
    }
  });

  it("rejects cycles, unreachable stops and divergent endings", () => {
    const withLane = (next?: string) =>
      problem([gate, ask, stop("lane", next), bridge, guard, reset]);
    expect(withLane("ask")).toContain("cycles");
    expect(withLane()).toContain("single final stop");
    const bypass = { ...ask, nextObjectiveId: ask.nextObjectiveId.slice(1) };
    expect(problem([gate, bypass, lane, bridge, guard, reset])).toContain("first");
  });
});
