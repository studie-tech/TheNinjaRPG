"use client";

import { api } from "@/app/_trpc/client";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { nextUtcDayAt } from "@/utils/time";
import type { QuestChallengeRequest } from "@/validators/questChallenge";

/**
 * Today's lost matches of the quest duel a briefing shows, for its mercy rule; idle
 * without a duel or while its objective has no mercy rule. Refreshes at UTC midnight so
 * the previous day's losses clear when the day turns.
 */
export const useQuestDuelLosses = (
  challenge: QuestChallengeRequest | null,
  npcKey: string | undefined,
  mercyLosses: number,
  timeDiff = 0,
) => {
  const enabled = !!challenge && !!npcKey && mercyLosses > 0;
  const query = api.kessen.getQuestDuelLosses.useQuery(
    {
      questId: challenge?.questId ?? "",
      objectiveId: challenge?.objectiveId ?? "",
      npcKey: npcKey ?? "",
    },
    { enabled, staleTime: 60_000 },
  );
  const snapshotAt =
    query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt - timeDiff) : undefined;
  useRefreshAt(
    [
      snapshotAt ? nextUtcDayAt(snapshotAt) : null,
      nextUtcDayAt(new Date(Date.now() - timeDiff)),
    ],
    () => {
      void query.refetch({ cancelRefetch: false });
    },
    timeDiff,
    enabled,
    snapshotAt,
  );
  return query.data?.losses;
};
