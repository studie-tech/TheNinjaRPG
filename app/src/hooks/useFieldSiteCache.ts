import { useEffect, useRef } from "react";
import { api } from "@/app/_trpc/client";
import { useRefreshAt } from "@/hooks/useRefreshAt";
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
import { SUBSCRIPTION_RECOVERY_FRESH_MS } from "@/utils/queryCache";
import { getUtcDayKey, nextUtcDayAt } from "@/utils/time";
import { shareUserCache } from "@/utils/userCacheSharing";

/** Track quest requirements at their level and rank thresholds so XP within a tier leaves fields alone. */
export const selectFieldSiteEligibility = (user: NonNullable<UserWithRelations>) =>
  user.occupation === "GATHERING"
    ? {
        thresholds: {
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
        },
        // A Jobs contract hides the deposit. A field attempt keeps it even after its timer stops.
        contracts: (user.userQuests ?? []).flatMap((run) => {
          if (run.questType !== "gathering" || run.questId === user.petTask?.questId)
            return [];
          const work = user.questData?.find((t) => t.id === run.questId)?.fieldWork;
          return work &&
            work.historyId === run.id &&
            work.startedAt === run.startedAt?.getTime()
            ? []
            : [run.questId];
        }),
        completedQuests: user.completedQuests,
      }
    : undefined;

/** Recheck gathering eligibility on confirmed profile changes, including recovery reads. */
export const useFieldSiteEligibility = (
  user: ReturnType<typeof selectFieldSiteEligibility>,
  timeDiff = 0,
) => {
  const utils = api.useUtils();
  // Quest start and end dates can change eligibility without a profile or editor event.
  const now = new Date(Date.now() - timeDiff);
  const day = getUtcDayKey(now);
  useRefreshAt([nextUtcDayAt(now)], () => undefined, timeDiff, !!user);
  const previous = useRef({ user, day });
  useEffect(() => {
    const { user: before, day: previousDay } = previous.current;
    previous.current = { user, day };
    // Eligibility can change unobserved while the player works another job.
    if (
      before &&
      (!user ||
        day !== previousDay ||
        shareUserCache(before.thresholds, user.thresholds) !== before.thresholds ||
        // Abandonment and reward settlement already refresh released sites.
        user.contracts.some((id) => !before.contracts.includes(id)) ||
        prerequisitesChanged(before.completedQuests, user.completedQuests))
    )
      void resetFieldSites(utils);
  }, [user, day, utils]);
};

// Gathering mutations reset sites on payout and when reopening a prerequisite.
// Other quests can change eligibility without changing the player's rank.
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
 * A prompt first subscription shares the map's opening read. A long handshake or
 * reconnect discards even unfinished reads since field sites have no fallback poll.
 */
export const resetFieldSites = (
  utils: ReturnType<typeof api.useUtils>,
  initialSubscriptionAt?: number,
) =>
  initialSubscriptionAt === undefined ||
  Date.now() - initialSubscriptionAt >= SUBSCRIPTION_RECOVERY_FRESH_MS
    ? utils.gathering.sources.reset()
    : utils.gathering.sources.invalidate(undefined, {
        predicate: ({ state }) => state.dataUpdatedAt < initialSubscriptionAt,
      });
