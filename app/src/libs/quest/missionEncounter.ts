import { atom } from "jotai";
import { VILLAGE_ENCOUNTER_QUEST_TYPES } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import { getVillageEncounter } from "@/libs/quest/encounter";

/** Only assignments authored with village posts use the live map dialogue. */
export const isVillageAssignment = (
  quest: Quest,
  user: Parameters<typeof getVillageEncounter>[1],
) =>
  VILLAGE_ENCOUNTER_QUEST_TYPES.includes(quest.questType) &&
  !!getVillageEncounter(quest, user);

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
