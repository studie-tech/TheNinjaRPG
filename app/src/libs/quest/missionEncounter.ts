import { atom } from "jotai";

/** Only presentation is transient. Actual progress belongs to the active quest tracker. */
export const missionEncounterAtom = atom<
  | "offer"
  | "briefing"
  | "interact"
  | "followUp"
  | "greeting"
  | "walking"
  | "reward"
  | null
>(null);
