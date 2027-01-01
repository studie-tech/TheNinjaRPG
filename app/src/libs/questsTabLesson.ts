import type { TutorialStepConfig } from "@/libs/tutorialSteps";

/**
 * A lesson that has a reward claimed on the Activity dock's Quests tab: the
 * quest it concerns and what the tab says to do there. The lesson unmounts while that tab
 * is open, so the tab leads with the quest and returns to the lesson once the quest moves
 * on.
 */
export type QuestsTabLesson = { questId: string; prompt: string };

/** Resolve the claim from the dock's current step even while its lesson is unmounted. */
export const getQuestsTabLesson = (
  step: TutorialStepConfig | undefined,
): QuestsTabLesson | null => {
  if (!step?.questsTab || typeof step.relatedValue !== "string") return null;
  return {
    questId: step.relatedValue,
    prompt: step.questsTab.prompt ?? "Claim your reward here.",
  };
};
