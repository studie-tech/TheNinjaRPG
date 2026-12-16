import { atom } from "jotai";

/**
 * The lessons the Academy lists for the player, held pending by the layout shell and
 * synced by `AcademyLessonsSync`: an array once verified, `null` while synced and
 * pending (holding off on marking the Academy ready), or `undefined` when unsynced or
 * after a query error (fail open).
 */
export const academyQuestIdsAtom = atom<readonly string[] | null | undefined>(
  undefined,
);
