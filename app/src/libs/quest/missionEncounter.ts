import { atom } from "jotai";
import { VILLAGE_ENCOUNTER_QUEST_TYPES } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";

/** Only assignments authored with village posts use the live map dialogue. */
export const isVillageAssignment = (quest: Quest) =>
  VILLAGE_ENCOUNTER_QUEST_TYPES.includes(quest.questType) && !!quest.content.encounter;

/** Only presentation is transient. Actual progress belongs to the active quest tracker. */
export const missionEncounterAtom = atom<
  | "offer"
  | "briefing"
  | "resume"
  | "interact"
  | "followUp"
  | "greeting"
  | "walking"
  | "reward"
  | null
>(null);
