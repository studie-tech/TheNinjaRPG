import {
  BLACKSTEEL_DOUBLE_AI_ID,
  IMG_BUILDING_ACADEMY,
  LEMU_SCENE_CHARACTER_IDS,
  QUEST_LIMIT_UNLIMITED,
} from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import {
  type CombatLesson,
  InstantStartBattleObjective,
} from "@/validators/objectives";
import { ObjectiveReward } from "@/validators/rewards";

/** Editors review and publish both halves of a linked pair through the normal quest editor. */
export function combatLessonDrafts(firstId: string, puzzleId: string) {
  const draft = (
    id: string,
    lesson: CombatLesson,
    name: string,
    description: string,
    successDescription: string,
  ) => ({
    id,
    name,
    description,
    successDescription,
    questType: "starter" as const,
    image: IMG_BUILDING_ACADEMY,
    hidden: true,
    maxAttempts: QUEST_LIMIT_UNLIMITED,
    maxCompletes: 1,
    prerequisiteQuestId: lesson === "Tinman" ? firstId : "",
    content: {
      sceneBackground: "",
      sceneCharacters: LEMU_SCENE_CHARACTER_IDS.slice(0, 1),
      objectives: [
        InstantStartBattleObjective.parse({
          id: "practice",
          task: "start_battle",
          combatLesson: lesson,
          description,
          opponentAIs: [{ ids: [BLACKSTEEL_DOUBLE_AI_ID], number: 1 }],
          keepOriginalPools: true,
          scaleGains: 0,
          failDescription: "Try the lesson again with a fresh practice setup.",
          fleeDescription: "You left the lesson. Return when you are ready.",
        }),
      ],
      reward: ObjectiveReward.parse({}),
    } satisfies Quest["content"],
  });
  return [
    draft(
      firstId,
      "First Spar",
      "Your First Spar",
      "Move into range, strike and defend with Lemu. You will practice with borrowed stats and equipment. Your health and inventory are safe.",
      "You have practiced movement, targeting and turn order. Return to the Academy to take on Tinman.",
    ),
    draft(
      puzzleId,
      "Tinman",
      "Breaking Tinman's Defense",
      "Tinman has a powerful defensive effect. Inspect it and choose the right counter before attacking. Your practice setup resets on each attempt.",
      "Clear removes a positive effect from your opponent. Cleanse removes a negative effect from you.",
    ),
  ];
}
