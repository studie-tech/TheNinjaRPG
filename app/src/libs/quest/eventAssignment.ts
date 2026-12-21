import type { QuestType } from "@/drizzle/constants";

type EventQuestState = { questType: QuestType; hidden: boolean };

/**
 * Whether saving a quest hands it to active players as an event, and how.
 *
 * Players get an event when it becomes visible to them: either a published quest turns into
 * an event, or a hidden event is published. A hidden quest is never handed out, so a quest
 * still being written, e.g. a new one that is set to "event" before it is finished, stays out
 * of players' logbooks until staff publish it.
 *
 * `onlyMissing` leaves existing runs alone. A published quest that turns into an event restarts
 * for everyone, as before; publishing (or republishing) a hidden event only adds the players
 * who never had it, so hiding and showing it again does not wipe anyone's progress.
 */
export const eventAssignmentOnSave = (
  previous: EventQuestState,
  next: EventQuestState,
): { onlyMissing: boolean } | null => {
  if (next.questType !== "event" || next.hidden) return null;
  if (previous.questType !== "event") return { onlyMissing: previous.hidden };
  if (previous.hidden) return { onlyMissing: true };
  return null;
};
