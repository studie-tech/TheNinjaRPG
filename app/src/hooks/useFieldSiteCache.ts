import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { getGatheringRank } from "@/libs/gathering";
import { satisfiesQuestPrerequisite } from "@/libs/quest/availability";
import type { UserWithRelations } from "@/routers/profile";

/** Select the rank threshold, so XP within a rank leaves cached fields alone. */
export const selectFieldSiteEligibility = (user: NonNullable<UserWithRelations>) =>
  user.occupation === "GATHERING"
    ? {
        level: user.level,
        rank: user.rank,
        villageId: user.villageId,
        gatheringRank: getGatheringRank(user.gatheringExperience),
        completedQuests: user.completedQuests,
      }
    : undefined;

/** Recheck gathering eligibility on confirmed profile changes, including recovery reads. */
export const useFieldSiteEligibility = (
  user: ReturnType<typeof selectFieldSiteEligibility>,
) => {
  const utils = api.useUtils();
  const previous = useRef(user);
  useEffect(() => {
    const before = previous.current;
    previous.current = user;
    if (
      user &&
      before &&
      (user.level !== before.level ||
        user.rank !== before.rank ||
        user.villageId !== before.villageId ||
        user.gatheringRank !== before.gatheringRank ||
        prerequisitesChanged(before.completedQuests, user.completedQuests))
    )
      void resetFieldSites(utils);
  }, [user, utils]);
};

// Gathering receipts already reset the field on settlement. Other quests can
// open or close a site without changing the player's level or profession rank.
type History = NonNullable<UserWithRelations>["completedQuests"];
const prerequisiteIds = (history: History) =>
  new Set(
    history
      .filter((q) => q.questType !== "gathering" && satisfiesQuestPrerequisite(q))
      .map((q) => q.questId),
  );

const prerequisitesChanged = (before: History, after: History) => {
  if (before === after) return false;
  const previous = prerequisiteIds(before);
  const current = prerequisiteIds(after);
  return previous.size !== current.size || [...current].some((id) => !previous.has(id));
};

/**
 * Contracts and harvests can remove deposits or open previously empty sectors.
 * Discard unfinished reads too. Only an observed map will fetch immediately.
 */
export const resetFieldSites = (utils: ReturnType<typeof api.useUtils>) =>
  utils.gathering.sources.reset();
