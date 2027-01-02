import { atom } from "jotai";
import type { StorySceneKind } from "@/libs/storyScene";
import { TUTORIAL_AMBUSH_STEP_ID, TUTORIAL_ARRIVAL_STEP_ID } from "@/libs/tutorial";

/** True while the ambush plays on the map, when its lesson has nothing to answer yet. */
export const storyScenePlayingAtom = atom(false);

/**
 * Tutorial step a character on the map is speaking for, and whose words it says, so the
 * lesson leaves those out: the lesson's, the quest objective's or the speaker's own.
 */
export const spokenStepAtom = atom<{
  stepId: string;
  words: "lesson" | "objective" | "own";
} | null>(null);

/** The player closed the village choice to look around; talking to the proctor reopens it. */
export const villageChoiceHiddenAtom = atom(false);

/** The moments of the opening the sector map stages. */
export const OPENING_KINDS: Record<string, Exclude<StorySceneKind, "meeting">> = {
  [TUTORIAL_ARRIVAL_STEP_ID]: "greeting",
  [TUTORIAL_AMBUSH_STEP_ID]: "ambush",
  "combat-rematch": "standoff",
};
