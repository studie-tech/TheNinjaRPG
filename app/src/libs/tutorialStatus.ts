import { TUTORIAL_STEPS_COUNT } from "@/drizzle/constants";

/**
 * True while the tutorial still has a step left to show. A switched-off
 * tutorial has no current step, and a step index past the last step means the
 * player finished it. Kept apart from the tutorial's steps and objectives so
 * that code outside the tutorial (e.g. auto-opening popups that must not cover
 * it, and the shell layout) can ask the question without loading them.
 */
export const isTutorialActive = (
  user?: { tutorialOn?: boolean | null; tutorialStep?: number | null } | null,
) =>
  !!user &&
  user.tutorialOn !== false &&
  (user.tutorialStep ?? 0) < TUTORIAL_STEPS_COUNT;
