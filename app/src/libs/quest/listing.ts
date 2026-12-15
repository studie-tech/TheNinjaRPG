import type { Quest } from "@/drizzle/schema";
import { getQuestRewardSummary } from "@/libs/objectives";

/**
 * A quest as discovery listings send it: every column, but of its content only the reward and
 * isolation the listings render, with the reward summary taken from the objectives they omit.
 * The complete definition, objectives included, stays on the server for start eligibility.
 */
export const toQuestListing = <T extends Pick<Quest, "content">>({
  content,
  ...quest
}: T) => ({
  ...quest,
  ...(content.objectives[0]?.task === "start_battle" &&
  content.objectives[0].combatLesson
    ? { combatLesson: content.objectives[0].combatLesson }
    : {}),
  content: { reward: content.reward, isolated: content.isolated },
  rewardSummary: getQuestRewardSummary(content) ?? null,
});

/** A quest row of a discovery listing, as `toQuestListing` builds it. */
export type QuestListing = ReturnType<typeof toQuestListing<Quest>>;
