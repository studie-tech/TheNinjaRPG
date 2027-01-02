import { atom, type ExtractAtomValue, type SetStateAction } from "jotai";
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
export type MissionFocus = {
  questId: string;
  objectiveId?: string;
  /** Only a local walk explicitly requested by the player should leave the globe. */
  revealWalk?: true;
};
export const missionFocusAtom = atom<MissionFocus | undefined>(undefined);

/** A visit never selects, advances or abandons a route. A daily can reuse a history row. */
export type ResidentVisit = {
  post: string;
  /** A requested walk to a resident keeps map controls open until arrival. */
  walking?: true;
  selection?: { questId: string; attempt: string; letter?: boolean };
  /** A temporary map closes onto the quest card that already shows the next route. */
  returnToCard?: true;
  /** History already loaded the quest. Only its owner can reopen this ending. */
  replay?: { receiptId: string; quest: Quest };
  topic?: string;
};

/** Escape on Travel follows the open resident's dismissal rules, including pending replies. */
export const pendingResidentVisitAtom = atom<ResidentVisit | null>(null);

/** Only presentation is transient. Actual progress belongs to the active quest tracker. */
const stageAtom = atom<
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

/** A temporary map owns all its conversations and walks until it closes or another map takes over. */
export const missionPanelAtom = atom<symbol | null>(null);
export const missionEncounterAtom = atom(
  (get) => get(stageAtom),
  (
    get,
    set,
    update: SetStateAction<ExtractAtomValue<typeof stageAtom>>,
    panel: symbol | null = get(missionPanelAtom),
  ) => {
    set(stageAtom, update);
    set(missionPanelAtom, get(stageAtom) ? panel : null);
  },
);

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
    _get,
    set,
    questId: string | undefined,
    stage: "offer" | "briefing" | "resume" | "walking" | "fieldWalk" | null = null,
    objectiveId?: string,
    panel: symbol | null = null,
  ) => {
    const revealWalk = stage === "fieldWalk";
    set(
      missionFocusAtom,
      questId ? { questId, objectiveId, ...(revealWalk && { revealWalk }) } : undefined,
    );
    set(missionEncounterAtom, revealWalk ? null : stage, panel);
  },
);

/** Tapping a post can switch assignments without leaving the map that received the tap. */
export const selectMapMissionAtom = atom(
  null,
  (get, set, questId: string | undefined, stage?: "briefing" | "resume" | "walking") =>
    set(selectMissionAtom, questId, stage, undefined, get(missionPanelAtom)),
);
