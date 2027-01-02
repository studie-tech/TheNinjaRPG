import { atom, type ExtractAtomValue } from "jotai";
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

/** A lesson and a board assignment can be active together. Keep the chosen route across a battle. */
export type MissionFocus = { questId: string; objectiveId?: string };
export const missionFocusAtom = atom<MissionFocus | undefined>(undefined);

/** A visit never selects, advances or abandons a route. A daily can reuse a history row. */
export type ResidentVisit = {
  post: string;
  /** A requested walk to a resident keeps map controls open until arrival. */
  walking?: true;
  selection?: { questId: string; attempt: string; letter?: boolean };
  /** A temporary map owns its visit across topic changes, even at a shared post. */
  panel?: symbol;
  /** A temporary map closes onto the quest card that already shows the next route. */
  returnToCard?: true;
  /** History already loaded the quest. Only its owner can reopen this ending. */
  replay?: { receiptId: string; quest: Quest };
  topic?: string;
};

/** Only presentation is transient. Actual progress belongs to the active quest tracker. */
export const missionEncounterAtom = atom<
  | "offer"
  | "briefing"
  | "resume"
  | "interact"
  | "followUp"
  | ResidentVisit
  | "walking"
  | "reward"
  | null
>(null);

/** A temporary map owns a whole assignment, including the walk between conversations. */
const assignmentPanelAtom = atom<symbol | undefined>(undefined);
export const missionPanelAtom = atom((get) => {
  const stage = get(missionEncounterAtom);
  return typeof stage === "string" ? get(assignmentPanelAtom) : stage?.panel;
});

export const isMissionDialogue = (
  stage: ExtractAtomValue<typeof missionEncounterAtom>,
) =>
  !!stage &&
  stage !== "walking" &&
  stage !== "resume" &&
  !(typeof stage === "object" && stage.walking);

/** Placed NPCs can have a conversation without selecting a mission. */
export const openPlacedConversationsAtom = atom(0);

/** Dialogue owns map input even when a narrated post has no camera subject. */
export const mapDialogueActiveAtom = atom(
  (get) =>
    isMissionDialogue(get(missionEncounterAtom)) ||
    get(openPlacedConversationsAtom) > 0,
);

/** Change routes and stage together so a different speaker never inherits a reply or walking state. */
export const selectMissionAtom = atom(
  null,
  (
    get,
    set,
    questId: string | undefined,
    stage: "offer" | "briefing" | "resume" | "walking" | null = null,
    objectiveId?: string,
    panel?: symbol,
  ) => {
    const continuesWalk =
      stage === "walking" &&
      typeof get(missionEncounterAtom) === "string" &&
      get(missionFocusAtom)?.questId === questId;
    set(assignmentPanelAtom, continuesWalk ? get(assignmentPanelAtom) : panel);
    set(missionFocusAtom, questId ? { questId, objectiveId } : undefined);
    set(missionEncounterAtom, stage);
  },
);
