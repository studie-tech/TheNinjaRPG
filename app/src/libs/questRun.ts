import type { UserRole } from "@/drizzle/constants";
import type { UserData, UserQuest } from "@/drizzle/schema";
import { orderObjectivesByPrerequisites } from "@/libs/objectives";
import { canPlayHiddenQuests } from "@/utils/permissions";
import type { QuestContentType, QuestTrackerType } from "@/validators/objectives";

/** Shared feedback for server rejections and the isolated-run boundary. */
export const ISOLATED_PYRAMID_MESSAGE =
  "Complete or abandon your isolated Battle Pyramid before starting outside activities.";

/** History owns isolation so hidden content and discarded checkpoint trackers cannot unlock it. */
export const getIsolatedPyramid = (
  user: { userQuests?: readonly UserQuest[] } | null | undefined,
) =>
  user?.userQuests?.find((entry) => entry.isolated && !entry.endAt && !entry.completed);

/** A Pyramid attempt in progress; `endAt` is absent on rows without an attempt. */
export const isOpenPyramidRun = (entry: {
  questType: string;
  completed?: number | null;
  endAt?: Date | string | null;
}) => entry.questType === "battlepyramid" && entry.endAt === null && !entry.completed;

/**
 * A fixed series of fights may advertise its length and shared terms without sending
 * opponents or dialogue in the listing. Branches and checkpoints keep their own rules.
 */
export const getPyramidClimb = (
  quest: Pick<UserQuest["quest"], "content" | "consecutiveObjectives">,
  tracker?: QuestTrackerType,
) => {
  if (!quest.consecutiveObjectives) return;
  const { objectives } = quest.content;
  // Editor storage order need not match the route through the floors.
  if (new Set(objectives.map((o) => o.id)).size !== objectives.length) return;
  const steps = orderObjectivesByPrerequisites(
    objectives.filter((o) => o.task !== "reset_quest"),
  );
  if (steps.at(-1)?.task !== "win_quest") return;
  const fights = steps.filter((o) => o.task === "start_battle");
  if (!fights.length) return;
  for (const [index, step] of steps.slice(0, -1).entries()) {
    const next = steps[index + 1]?.id;
    if (step.task === "dialog") {
      if (
        step.nextObjectiveId.length !== 1 ||
        step.nextObjectiveId[0]?.nextObjectiveId !== next
      )
        return;
    } else if (
      step.task !== "start_battle" ||
      step.completionOutcome !== "Win" ||
      step.nextObjectiveId !== next ||
      (step.failObjectiveId &&
        !objectives.some(
          (o) => o.task === "reset_quest" && o.id === step.failObjectiveId,
        ))
    )
      return;
  }
  const restart = fights.every((fight) =>
    objectives.some(
      (o) =>
        o.task === "reset_quest" &&
        o.id === fight.failObjectiveId &&
        (!o.resetObjectiveId || o.resetObjectiveId === steps[0]?.id),
    ),
  );
  const petXP = fights[0]?.reward_pet_experience;
  // A done goal can lead to either the next floor or a reset. Older trackers
  // without a saved choice only establish the total number of fights.
  let cleared: number | undefined = tracker ? 0 : undefined;
  if (tracker) {
    for (const fight of fights) {
      const goal = tracker.goals.find((g) => g.id === fight.id);
      if (!goal?.done) continue;
      if (!goal.selectedNextObjectiveId) {
        cleared = undefined;
        break;
      }
      if (goal.selectedNextObjectiveId === fight.nextObjectiveId)
        cleared = (cleared ?? 0) + 1;
    }
  }
  return {
    total: fights.length,
    cleared,
    restart,
    petXP:
      petXP &&
      fights.every(
        (fight) =>
          fight.reward_pet_experience === petXP && !fight.reward_packages?.length,
      )
        ? petXP
        : undefined,
  };
};

/** A run's saved tracker; without one it renders from the first objective. */
export const getPyramidRunTracker = (
  run: Pick<UserQuest, "questId" | "startedAt" | "quest">,
  questData: readonly QuestTrackerType[] | null | undefined,
): QuestTrackerType =>
  questData?.find((entry) => entry.id === run.questId) ?? {
    id: run.questId,
    startAt: run.startedAt?.toISOString() ?? run.quest.createdAt.toISOString(),
    goals: [],
  };

/** BATTLE without a fight keeps the run locked while its own quest can advance or end. */
export const isBetweenPyramidBattles = (
  user:
    | (Pick<UserData, "status" | "battleId"> & { userQuests?: readonly UserQuest[] })
    | null
    | undefined,
) => user?.status === "BATTLE" && user.battleId === null && !!getIsolatedPyramid(user);

/** Versioned runs must restart after authored edits; visibility-only edits keep the run valid. */
export const hasQuestContentChanged = (
  entry: Pick<UserQuest, "questType" | "isolated" | "questVersion"> & {
    quest: Pick<UserQuest["quest"], "updatedAt">;
  },
) =>
  (entry.questType === "battlepyramid" || entry.isolated) &&
  !!entry.questVersion &&
  new Date(entry.questVersion).getTime() !== new Date(entry.quest.updatedAt).getTime();

/** An attempt stalls once its content was edited, or was hidden from this role. */
export const isQuestAttemptPaused = (
  attempt: Parameters<typeof hasQuestContentChanged>[0] & {
    quest: Pick<UserQuest["quest"], "hidden">;
  },
  role: UserRole,
) =>
  hasQuestContentChanged(attempt) ||
  (!!attempt.quest.hidden && !canPlayHiddenQuests(role));

/** Rejection for an attempt that cannot continue, or null while it remains playable. */
export const questAttemptBlockMessage = (
  attempt: Parameters<typeof isQuestAttemptPaused>[0],
  role: UserRole,
) => {
  if (!isQuestAttemptPaused(attempt, role)) return null;
  return attempt.questType === "battlepyramid"
    ? "This Pyramid is paused or changed. Return to the Battle Arena to resume or abandon it."
    : "This quest is currently unavailable.";
};

/** The last consecutive update needing a prompt, excluding a pickup shown on the map. */
export const findConsecutiveQuestId = (
  userQuests: readonly UserQuest[] | undefined,
  questIds: readonly string[],
  mapPickupId?: string,
) =>
  questIds
    .filter(
      (id) =>
        id !== mapPickupId &&
        userQuests?.find((q) => q.questId === id)?.quest?.consecutiveObjectives,
    )
    .at(-1);

/** Runs with a lifecycle of their own: start guards, recovery and battle version checks. */
export const isManagedQuestRun = (quest: {
  questType: string;
  content: Pick<QuestContentType, "entryItems">;
}) => quest.questType === "battlepyramid" || !!quest.content.entryItems?.length;

/** The open attempt of a managed run; battles started for it carry its lifecycle guards. */
export const findManagedQuestAttempt = <
  T extends {
    questId: string;
    questType: string;
    endAt?: Date | null;
    quest: { content: Pick<QuestContentType, "entryItems"> };
  },
>(
  userQuests: readonly T[],
  questId: string,
) =>
  userQuests.find(
    (entry) =>
      entry.questId === questId &&
      !entry.endAt &&
      isManagedQuestRun({ questType: entry.questType, content: entry.quest.content }),
  );

/** Every selected item is required; duplicate selections add to the required quantity. */
export const getQuestEntryRequirements = (
  content: Pick<QuestContentType, "entryItems">,
) => {
  const quantities = new Map<string, number>();
  for (const group of content.entryItems ?? []) {
    for (const itemId of group.ids)
      quantities.set(itemId, (quantities.get(itemId) ?? 0) + group.number);
  }
  return [...quantities].map(([itemId, quantity]) => ({ itemId, quantity }));
};

/**
 * Entry items with the carried count of each. Items the player does not carry are named from
 * `named` (looked up server-side, since hidden items are not in `item.getAllNames` for
 * players); an item in neither shows its id.
 */
export const getQuestEntryStock = (
  content: Pick<QuestContentType, "entryItems">,
  carried: readonly { itemId: string; quantity: number; item: { name: string } }[],
  named: readonly { id: string; name: string }[] = [],
) =>
  getQuestEntryRequirements(content).map((required) => {
    const rows = carried.filter((row) => row.itemId === required.itemId);
    return {
      ...required,
      name:
        rows[0]?.item.name ??
        named.find((entry) => entry.id === required.itemId)?.name ??
        required.itemId,
      owned: rows.reduce((sum, row) => sum + row.quantity, 0),
    };
  });

/** Name entry items from the catalogue, which also knows items the player does not carry. */
export const nameQuestEntryStock = <T extends { itemId: string; name: string }>(
  stock: readonly T[],
  itemNames: readonly { id: string; name: string }[] | undefined,
) =>
  stock.map((required) => ({
    ...required,
    name: itemNames?.find((item) => item.id === required.itemId)?.name ?? required.name,
  }));

/** "2× Pyramid Ticket, 1× Key" — the entry cost as players read it. */
export const formatQuestEntryCost = (
  requirements: readonly { quantity: number; name: string }[],
) =>
  requirements.map((required) => `${required.quantity}× ${required.name}`).join(", ");

/** These handlers check isolation with their opening reads, before any side effects. */
export const SELF_GUARDED_PYRAMID_PROCEDURES = [
  "travel.moveInSector",
  "travel.shareFooting",
  "quests.checkLocationQuest",
  "home.toggleSleep",
  "train.startTraining",
] as const;

/** Self-guarded handlers enforce isolation; message delivery and run controls remain usable. */
export const isPyramidRestrictedProcedure = (path: string) =>
  ![
    ...SELF_GUARDED_PYRAMID_PROCEDURES,
    "quests.checkRewards",
    "quests.retryBattle",
    "quests.abandon",
    "combat.performAction",
    "combat.toggleAutoCombat",
    "combat.iAmHere",
    "combat.updateCombatLoadout",
    "profile.updatePreferences",
    "comments.fetchConversationComment",
    "staff.forceAwake",
  ].includes(path);
