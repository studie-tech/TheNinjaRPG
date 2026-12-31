import { playableLesson } from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";

/**
 * A lesson that has a reward claimed on the Activity dock's Quests tab: the
 * quest it concerns and what the tab says to do there. The lesson unmounts while that tab
 * is open, so the tab leads with the quest and returns to the lesson once the quest moves
 * on.
 */
export type QuestsTabLesson = { questId: string; prompt: string };

/**
 * The saved step's Quests-tab lesson. It is read from the profile rather than from the
 * mounted lesson, so the tab knows it while the lesson is unmounted.
 */
export const getQuestsTabLesson = (
  user?: { tutorialOn?: boolean | null; tutorialStep?: number | null } | null,
  world = false,
): QuestsTabLesson | null => {
  if (!isTutorialActive(user)) return null;
  const index = user?.tutorialStep ?? 0;
  const step = TUTORIAL_STEPS[world ? playableLesson(TUTORIAL_STEPS, index) : index];
  if (!step?.questsTab || typeof step.relatedValue !== "string") return null;
  return {
    questId: step.relatedValue,
    prompt: step.questsTab.prompt ?? "Claim your reward here.",
  };
};
