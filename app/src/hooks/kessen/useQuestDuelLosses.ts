"use client";

import { api } from "@/app/_trpc/client";
import type { QuestChallengeRequest } from "@/validators/questChallenge";

/**
 * Today's lost matches of the quest duel a briefing shows, for its mercy rule; idle
 * without a duel or while its objective has no mercy rule.
 */
export const useQuestDuelLosses = (
  challenge: QuestChallengeRequest | null,
  npcKey: string | undefined,
  mercyLosses: number,
) => {
  const query = api.kessen.getQuestDuelLosses.useQuery(
    {
      questId: challenge?.questId ?? "",
      objectiveId: challenge?.objectiveId ?? "",
      npcKey: npcKey ?? "",
    },
    { enabled: !!challenge && !!npcKey && mercyLosses > 0, staleTime: 60_000 },
  );
  return query.data?.losses;
};
