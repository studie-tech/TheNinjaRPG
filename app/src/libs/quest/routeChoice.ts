import { BLACKSTEEL_CHAPTERS } from "@/drizzle/constants";
import type { Quest, UserData, UserQuest } from "@/drizzle/schema";
import {
  getActiveObjective,
  isObjectiveComplete,
  selectedObjectivePath,
} from "@/libs/objectives";
import { isReaderChoice } from "@/validators/encounter";
import type { QuestTrackerType } from "@/validators/objectives";
import { hasReward } from "@/validators/rewards";

const chapterId = (number: number) =>
  BLACKSTEEL_CHAPTERS.find((chapter) => chapter.chapter === number)?.questId;
const COLD_TRAIL = chapterId(12);
const ACTIVE_DUTY = chapterId(14);
const SPARRING_CLEARANCE = chapterId(15);

/** Only an unfinished dependency can be exchanged for its original independent reply. */
export function getQuestRouteChange(
  entry?: UserQuest,
  tracker?: QuestTrackerType,
  user?: Pick<UserData, "isOutlaw" | "missionsC">,
) {
  if (
    !entry ||
    entry.completed ||
    entry.endAt ||
    !tracker ||
    tracker.id !== entry.questId ||
    tracker.failed ||
    tracker.party
  )
    return;
  const { quest } = entry;
  if (!quest || quest.id !== entry.questId || quest.teamEnabled) return;
  if (quest.questType === "event") {
    if (entry.pendingRewardChoice || entry.isolated) return;
    return getDeliveryRouteChange(quest, tracker);
  }
  if (
    quest.questType !== "starter" ||
    (entry.questId !== COLD_TRAIL &&
      entry.questId !== ACTIVE_DUTY &&
      entry.questId !== SPARRING_CLEARANCE)
  )
    return;

  const clan = quest.id === COLD_TRAIL;
  const medical = quest.id === ACTIVE_DUTY;
  const active = getActiveObjective(quest, tracker);
  const { objectives } = quest.content;
  const question = objectives.find((o) => o.id === (clan ? "d3" : "d1"));
  const answer = tracker.goals.find((g) => g.id === question?.id);
  const nextObjectiveId = clan ? "d4" : "c1b";
  const followup = clan ? "d4" : "d2";
  if (
    active?.id !== (clan ? "c4" : "c1") ||
    question?.task !== "dialog" ||
    !answer?.done ||
    answer.selectedNextObjectiveId !== active.id ||
    active.nextObjectiveId !== followup ||
    isObjectiveComplete(tracker, active).done ||
    !question.nextObjectiveId.some((reply) => reply.nextObjectiveId === active.id) ||
    !question.nextObjectiveId.some(
      (reply) => reply.nextObjectiveId === nextObjectiveId,
    ) ||
    !objectives.some((o) => o.id === followup && o.task === "dialog") ||
    tracker.goals.some((g) => g.id === followup && g.done)
  )
    return;
  if (clan) {
    if (active.task !== "join_clan") return;
    return {
      answer,
      nextObjectiveId,
      medical,
      label: "Go solo",
      description: "Same rewards. Any pending request stays open.",
    };
  }

  const alternate = objectives.find((o) => o.id === nextObjectiveId);
  const goal = tracker.goals.find((g) => g.id === nextObjectiveId);
  if (
    !alternate ||
    alternate.nextObjectiveId !== followup ||
    isObjectiveComplete(tracker, alternate).done ||
    (goal?.selectedNextObjectiveId && goal.selectedNextObjectiveId !== followup) ||
    tracker.goals.some((g) => g.id === "w1" && g.done)
  )
    return;
  if (medical) {
    if (
      !user?.isOutlaw ||
      active.task !== "c_missions_total" ||
      user.missionsC >= active.value ||
      alternate.task !== "medical_experience_gained"
    )
      return;
    return {
      answer,
      nextObjectiveId,
      medical,
      label: "Switch to medical duty",
      description: "You keep your mission record. Only new medical XP counts.",
    };
  }

  const spar = tracker.goals.find((g) => g.id === active.id);
  if (
    active.task !== "spars_won" ||
    alternate.task !== "arena_kills" ||
    !spar ||
    spar.collected ||
    (spar.selectedNextObjectiveId && spar.selectedNextObjectiveId !== followup) ||
    tracker.goals.some(
      (g) =>
        (g.id === nextObjectiveId || g.id === followup || g.id === "w1") &&
        (g.collected ||
          g.value ||
          (g.id !== nextObjectiveId && g.selectedNextObjectiveId)),
    )
  )
    return;
  return {
    answer,
    nextObjectiveId,
    medical,
    label: "Switch to solo Arena",
    description: `You’ll need ${alternate.value} new Arena wins. Spar wins don’t carry over. Pending invitations stay open. You can’t switch back.`,
  };
}

/**
 * A lost parcel may no longer be obtainable. Only the original, rewardless
 * alternative to an untouched delivery can replace the promise to hand it in.
 */
function getDeliveryRouteChange(quest: Quest, tracker: QuestTrackerType) {
  const { objectives, postDialogue } = quest.content;
  if (
    !quest.consecutiveObjectives ||
    !postDialogue?.meeting?.reader ||
    quest.content.encounter ||
    quest.content.isolated ||
    !objectives.some((o) => o.task === "deliver_item")
  )
    return;
  const { ids } = selectedObjectivePath(objectives, tracker);
  const active = objectives.find((o) => o.id === ids.at(-1));
  const question = objectives.find((o) => o.id === ids.at(-2));
  const answer = tracker.goals.find((g) => g.id === question?.id);
  if (
    active?.task !== "deliver_item" ||
    !active.delete_on_complete ||
    active.deliverItemIds.length !== 1 ||
    question?.task !== "dialog" ||
    question.nextObjectiveId.length !== 2 ||
    !answer?.done ||
    !answer.collected ||
    answer.selectedNextObjectiveId !== active.id ||
    !question.nextObjectiveId.some((r) => r.nextObjectiveId === active.id)
  )
    return;
  const reply = question.nextObjectiveId.find((r) => r.nextObjectiveId !== active.id);
  if (!reply?.text.trim()) return;
  const other = objectives.find((o) => o.id === reply.nextObjectiveId);
  const join = objectives.find((o) => o.id === active.nextObjectiveId);
  if (
    other?.task !== "dialog" ||
    other.nextObjectiveId.length !== 1 ||
    join?.task !== "dialog" ||
    other.nextObjectiveId[0]?.nextObjectiveId !== join.id ||
    ids.includes(other.id) ||
    ids.includes(join.id) ||
    other.id === join.id ||
    !isReaderChoice(question) ||
    !isReaderChoice(other) ||
    !isReaderChoice(join)
  )
    return;
  const delivery = tracker.goals.find((g) => g.id === active.id);
  if (
    !delivery ||
    (delivery.selectedNextObjectiveId && delivery.selectedNextObjectiveId !== join.id)
  )
    return;
  const prior = new Set(ids.slice(0, -1));
  if (
    tracker.goals.some(
      (g) =>
        !prior.has(g.id) &&
        (g.done ||
          g.collected ||
          g.value ||
          g.partyEffectsApplied !== undefined ||
          ((g.id === other.id || g.id === join.id) && g.selectedNextObjectiveId)),
    )
  )
    return;
  if (
    !objectives.some(
      (o) =>
        o.task === "collect_item" &&
        prior.has(o.id) &&
        o.collectItemIds.some((id) => id === active.deliverItemIds[0]),
    )
  )
    return;
  if (
    [question, active, other].some(
      (o) =>
        o.overworldPlacementId ||
        o.attackers?.length ||
        o.reward_packages?.length ||
        o.reward_level ||
        o.reward_stats ||
        hasReward(o),
    )
  )
    return;
  return {
    answer,
    nextObjectiveId: other.id,
    medical: false,
    delivery: active,
    label: "Change delivery reply",
    description: `Switch to “${reply.text}” without handing anything over. You can’t switch back.`,
  };
}

/** Settlement writes the preloaded tracker back, so a route change must invalidate that battle preload. */
export function hasPendingRouteChoice(
  user: Pick<UserData, "isOutlaw" | "missionsC" | "questData"> & {
    userQuests: UserQuest[];
  },
) {
  return user.userQuests.some(
    (entry) =>
      (entry.quest?.questType === "starter" || entry.quest?.questType === "event") &&
      !!getQuestRouteChange(
        entry,
        user.questData?.find((tracker) => tracker.id === entry.questId),
        user,
      ),
  );
}
