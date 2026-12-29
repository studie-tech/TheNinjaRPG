import { LOCAL_GREETING_QUEST_TYPES } from "@/drizzle/constants";
import type { Quest, QuestHistory } from "@/drizzle/schema";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import {
  findPredecessor,
  getActiveObjective,
  hasUnclaimedPredecessorReward,
  isObjectiveComplete,
  isQuestComplete,
} from "@/libs/objectives";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { UserWithRelations } from "@/routers/profile";
import {
  briefingAnchor,
  usesEncounterPosts,
  type VillagePost,
} from "@/validators/encounter";
import type { QuestTrackerType } from "@/validators/objectives";

/** A visit is an optional conversation at the player's home post, never a new destination or claim gate. */
export function residentHome(user: NonNullable<UserWithRelations>) {
  if (
    user.village?.id !== user.villageId ||
    user.status !== "AWAKE" ||
    isTutorialActive(user) ||
    hasLiveMinigameProtection(user)
  )
    return;
  return user.village;
}

/** A local briefing can supply the story when the author leaves every illustrated scene empty. */
export function hasBriefingNotes(
  quest: Pick<Quest, "questType" | "consecutiveObjectives" | "teamEnabled" | "content">,
) {
  const { content } = quest;
  return (
    quest.questType === "starter" &&
    quest.consecutiveObjectives &&
    !quest.teamEnabled &&
    !content.encounter &&
    !!content.postDialogue?.briefing &&
    !content.sceneBackground &&
    !content.sceneCharacters?.length &&
    content.objectives.every((o) => !o.sceneBackground && !o.sceneCharacters?.length)
  );
}

/** A resident introducing the opening dialogue gives the player a letter to carry on the road. */
export function hasFieldNotes(quest: Quest) {
  const visit = quest.content.postDialogue;
  if (
    !LOCAL_GREETING_QUEST_TYPES.includes(quest.questType) ||
    !quest.consecutiveObjectives ||
    quest.teamEnabled ||
    quest.content.encounter ||
    !visit ||
    visit.briefing
  )
    return false;
  const { objectives } = quest.content;
  const opening = objectives.find((o) => !findPredecessor(objectives, o.id));
  return (
    opening?.task === "dialog" &&
    !opening.overworldPlacementId &&
    visit.topics.some((t) => t.objectiveId === opening.id && "greetings" in t)
  );
}

function localGreeting(quest: Quest, objectiveId: string, villageId: string) {
  const topic = quest.content.postDialogue?.topics.find(
    (t) => t.objectiveId === objectiveId,
  );
  if (topic && "greetings" in topic)
    return topic.greetings.find((g) => g.villageId === villageId);
}

/** Only an idle resident or an officer offering work can greet the player about a live chapter. */
export function residentGreeting(
  user: NonNullable<UserWithRelations>,
  sector: number,
  anchor?: { key: string; post?: VillagePost },
) {
  const person = anchor?.post?.resident;
  if (!anchor || !person || person.onVisit || user.sector !== sector) return;
  const home = residentHome(user);
  if (!home || home.sector !== sector) return;
  for (const { quest, questId, completed, endAt } of user.userQuests) {
    const visit = quest.content.postDialogue;
    if (
      !visit ||
      visit.briefing ||
      !LOCAL_GREETING_QUEST_TYPES.includes(quest.questType) ||
      quest.id !== questId ||
      quest.hidden ||
      completed ||
      endAt ||
      !usesEncounterPosts(quest.requiredVillage, visit, home)
    )
      continue;
    const tracker = user.questData?.find((t) => t.id === questId);
    if (!tracker || tracker.failed) continue;
    const active = getActiveObjective(quest, tracker);
    if (!active || (active.task === "dialog" && hasFieldNotes(quest))) continue;
    const greeting = localGreeting(quest, active.id, home.id);
    if (greeting?.anchor === anchor.key) return greeting.line;
  }
}

/** Resolve from the live attempt. A receipt can replay a permanent ending, never a previous daily. */
export function residentStory(
  home: ReturnType<typeof residentHome>,
  quest: Quest,
  history: Pick<QuestHistory, "id" | "startedAt" | "endAt" | "completed">,
  tracker?: QuestTrackerType,
) {
  const visit = quest.content.postDialogue;
  if (
    !visit ||
    quest.hidden ||
    !home ||
    !usesEncounterPosts(quest.requiredVillage, visit, home)
  )
    return;
  const claimed = !!history.completed;
  if (
    claimed ? quest.questType === "daily" : history.endAt || !tracker || tracker.failed
  )
    return;
  const active = tracker && getActiveObjective(quest, tracker);
  const attempt = `${history.id}:${history.startedAt?.getTime()}`;
  if (!visit.briefing) {
    if (
      claimed ||
      !tracker ||
      tracker.id !== quest.id ||
      active?.task !== "dialog" ||
      active.overworldPlacementId ||
      !active.nextObjectiveId?.length ||
      !hasFieldNotes(quest) ||
      hasUnclaimedPredecessorReward(quest, tracker, active.id)
    )
      return;
    const greeting = localGreeting(quest, active.id, home.id);
    if (!greeting) return;
    return {
      post: greeting.anchor,
      selection: { questId: quest.id, attempt, letter: true },
      name: quest.name,
      label: "Read the letter",
      dialogue: { line: greeting.line, questions: [] },
      topics: [],
      letter: active,
    };
  }
  const post = briefingAnchor(visit, home.id);
  if (!post) return;
  const finished = claimed || (!!tracker && isQuestComplete(quest, tracker));
  const topics = finished
    ? []
    : visit.topics
        .filter((t) => "line" in t)
        .filter(({ objectiveId }) => {
          if (quest.consecutiveObjectives) return active?.id === objectiveId;
          const objective = quest.content.objectives.find((o) => o.id === objectiveId);
          return objective && tracker && !isObjectiveComplete(tracker, objective).done;
        });
  const label = finished ? visit.ending?.label : topics[0]?.label;
  const dialogue = finished ? visit.ending : visit.briefing;
  if (!label || !dialogue) return;
  return {
    post,
    // Auto-claim replaces the temporary achievement history row while the player may be reading.
    selection: {
      questId: quest.id,
      attempt: finished && quest.questType !== "daily" ? "ending" : attempt,
    },
    name: quest.name,
    label: topics.length > 1 ? quest.name : label,
    dialogue,
    topics,
    letter: undefined,
  };
}
