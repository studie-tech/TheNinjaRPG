import { atom } from "jotai";

/** The active playfield needs the space normally occupied by the open dock. */
export const minigameRunningAtom = atom(false);

/** Several quest cards can have their illustrated journals open at the same time. */
export const openActivityJournalsAtom = atom(0);

/** The mounted dock reports its state so mobile navigation can control the same panel. */
export const activityDockStateAtom = atom<{
  userId: string | null;
  panelId: string | null;
  open: boolean;
  /** Story news waits in the collapsed dock. */
  hasNews: boolean;
}>({ userId: null, panelId: null, open: false, hasNews: false });

/** Navigation requests are scoped to the character that owns the mounted dock. */
export const activityDockRequestAtom = atom<{
  userId: string | null;
  sequence: number;
  open: boolean;
  tab?: "tutorial";
}>({
  userId: null,
  sequence: 0,
  open: false,
});

/**
 * What the lesson the player collapsed the dock on asks of them, for the collapsed
 * launcher's label. The collapsed lesson sets it while mounted.
 */
export const collapsedLessonWordsAtom = atom<string | undefined>(undefined);
