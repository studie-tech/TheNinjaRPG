import { z } from "zod";
import { type QuestType, VILLAGE_ENCOUNTER_QUEST_TYPES } from "@/drizzle/constants";
import { starterClothingValidator } from "@/validators/spriteWardrobe";

const label = z.string().trim().min(1).max(100);
const line = z.string().trim().min(1).max(1200);
const conversation = z.object({
  line,
  questions: z.array(z.object({ prompt: label, answer: line })).max(9),
});

/** The anchor is where the player stands. The resident and scenery occupy the adjacent post. */
export const villagePost = z.object({
  side: z.int().min(0).max(5),
  prop: z.enum(["gate", "well"]).optional(),
  resident: z
    .object({
      name: label,
      role: label,
      gender: z.enum(["Male", "Female"]),
      attributes: z.array(z.string().trim().min(1).max(60)).max(15),
      clothing: starterClothingValidator,
      greeting: line,
    })
    .optional(),
});
export type VillagePost = z.infer<typeof villagePost>;

/** A dialogue is local to the current step. Only a verified interaction advances the graph. */
export const villageEncounter = z.object({
  briefing: conversation,
  steps: z
    .array(
      conversation.extend({
        objectiveId: z.string().min(1).max(191),
        anchor: z.string().trim().min(1).max(191),
        label,
        action: label,
        seconds: z.int().min(0).max(300),
        followUp: z.string().trim().max(1200),
      }),
    )
    .min(1)
    .max(50),
  handIn: conversation.extend({ objectiveId: z.string().min(1).max(191), label }),
});
export type VillageEncounter = z.infer<typeof villageEncounter>;

/** Keep location resolution and progression unambiguous. Other quest graphs keep their own rules. */
export function encounterProblem(quest: {
  questType: QuestType;
  consecutiveObjectives: boolean;
  teamEnabled: boolean;
  content: {
    encounter?: VillageEncounter;
    objectives: readonly {
      id: string;
      task: string;
      sectorType?: string;
      locationType?: string;
      hideLocation?: boolean;
      overworldPlacementId?: string;
      attackers?: unknown[];
      nextObjectiveId?: unknown;
    }[];
  };
}) {
  const { encounter, objectives } = quest.content;
  if (!encounter) return;
  if (
    !VILLAGE_ENCOUNTER_QUEST_TYPES.includes(quest.questType) ||
    !quest.consecutiveObjectives ||
    quest.teamEnabled
  )
    return "Village encounters require a solo mission or errand with consecutive objectives.";
  if (
    objectives.some(
      (o) =>
        o.task !== "move_to_location" ||
        o.sectorType !== "user_village" ||
        o.locationType !== "specific" ||
        o.hideLocation ||
        o.overworldPlacementId ||
        o.attackers?.length,
    )
  )
    return "Use visible home-village travel objectives with specific tiles, without ambushes or NPC bindings.";
  const ids = new Set(encounter.steps.map((s) => s.objectiveId));
  if (
    ids.size !== objectives.length ||
    encounter.steps.length !== ids.size ||
    objectives.some((o) => !ids.has(o.id))
  )
    return "Assign exactly one interaction to each objective.";
  const byId = new Map(objectives.map((o) => [o.id, o]));
  let current = objectives[0];
  while (current && ids.delete(current.id)) {
    const next = current.nextObjectiveId;
    if (next && (typeof next !== "string" || !byId.has(next)))
      return "Connect each stop to a valid next objective.";
    current = typeof next === "string" ? byId.get(next) : undefined;
  }
  if (ids.size || current)
    return "Connect all interactions in one path from the first objective.";
  if (!objectives.some((o) => o.id === encounter.handIn.objectiveId))
    return "Choose a return location on the route.";
}

/** A route must remain playable in every village where it can be drawn. */
export function missingPost(
  encounter: VillageEncounter,
  anchors: readonly { key: string; post?: VillagePost }[],
) {
  for (const step of encounter.steps) {
    const post = anchors.find((a) => a.key === step.anchor)?.post;
    if (!post) return `Missing quest post “${step.anchor}”.`;
    if (step.objectiveId === encounter.handIn.objectiveId && !post.resident)
      return `The hand-in post “${step.anchor}” needs a resident.`;
  }
}
