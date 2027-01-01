import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { getFarmingLevel } from "@/libs/farming";
import { getGatheringRank } from "@/libs/gathering";
import { calcMedninRank } from "@/libs/hospital";
import { getHuntingRank } from "@/libs/hunting";
import { MASTERY_REQUIREMENT_FIELDS } from "@/libs/mastery";
import { getMasteryRank } from "@/libs/masteryProgression";
import {
  getUnscaledLevel,
  satisfiesQuestPrerequisite,
} from "@/libs/quest/availability";
import { getSageMasteryDisplayRank } from "@/libs/sageMode";
import type { UserWithRelations } from "@/routers/profile";

/** Track quest requirements at their level and rank thresholds so XP within a tier leaves fields alone. */
export const selectFieldSiteEligibility = (user: NonNullable<UserWithRelations>) =>
  user.occupation === "GATHERING"
    ? {
        level: getUnscaledLevel(user),
        rank: user.rank,
        villageId: user.villageId,
        isOutlaw: user.isOutlaw,
        bloodlineId: user.bloodlineId,
        sageModeId: user.sageModeId,
        sageRank: getSageMasteryDisplayRank(
          user.sageMasteryExperience,
          !!user.sageModeId,
        ),
        medicalRank: calcMedninRank(user),
        huntingRank: getHuntingRank(user.huntingExperience),
        gatheringRank: getGatheringRank(user.gatheringExperience),
        farmingLevel: getFarmingLevel(user.farmingExperience),
        masteries: MASTERY_REQUIREMENT_FIELDS.map(([, stat]) => ({
          value: user[stat],
          rank: getMasteryRank(user, stat),
        })),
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
        user.isOutlaw !== before.isOutlaw ||
        user.bloodlineId !== before.bloodlineId ||
        user.sageModeId !== before.sageModeId ||
        user.sageRank !== before.sageRank ||
        user.medicalRank !== before.medicalRank ||
        user.huntingRank !== before.huntingRank ||
        user.gatheringRank !== before.gatheringRank ||
        user.farmingLevel !== before.farmingLevel ||
        user.masteries.some(
          ({ value, rank }, index) =>
            value !== before.masteries[index]?.value ||
            rank !== before.masteries[index]?.rank,
        ) ||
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
