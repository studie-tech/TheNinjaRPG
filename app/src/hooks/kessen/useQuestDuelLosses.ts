"use client";

import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useCallback } from "react";
import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import {
  getQuestDuelLossesAfterEnd,
  kessenMatchCountsAsQuestDuelLoss,
} from "@/deltas/kessen";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { prepareQueryUpdate, updateQueryCache } from "@/utils/queryCache";
import { isSameDay, nextUtcDayAt } from "@/utils/time";
import type { KessenMatchPayload } from "@/validators/kessen";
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
  const utils = api.useUtils();
  const enabled = !!challenge && !!npcKey && mercyLosses > 0;
  const input: QuestDuelLossesInput = {
    questId: challenge?.questId ?? "",
    objectiveId: challenge?.objectiveId ?? "",
    npcKey: npcKey ?? "",
  };
  const query = api.kessen.getQuestDuelLosses.useQuery(input, {
    enabled,
    staleTime: 60_000,
  });
  const snapshotAt =
    query.dataUpdatedAt > 0 ? new Date(query.dataUpdatedAt - timeDiff) : undefined;
  useRefreshAt(
    [
      snapshotAt ? nextUtcDayAt(snapshotAt) : null,
      nextUtcDayAt(new Date(Date.now() - timeDiff)),
    ],
    () => {
      // Cancel any in-flight request that may have read losses before UTC midnight.
      void utils.kessen.getQuestDuelLosses
        .cancel(input)
        .then(() => query.refetch({ cancelRefetch: true }));
    },
    timeDiff,
    enabled,
    snapshotAt,
  );
  return query.data?.losses;
};

/**
 * Cache binding for `kessen.getQuestDuelLosses` across match actions: captures the
 * challenge's input, revision and freshness before a mutation so confirmed losses
 * patch only a settled entry from the same server UTC day and leave wins, concessions,
 * expiries and stale or invalidated entries untouched.
 */
export const useQuestDuelLossesCache = () => {
  const queryClient = useQueryClient();

  const prepareLossesUpdate = useCallback(
    (
      match: Pick<KessenMatchPayload, "challenge" | "npcKey">,
    ): QuestDuelLossesSnapshot | null => {
      if (!match.challenge) return null;
      const input: QuestDuelLossesInput = { ...match.challenge, npcKey: match.npcKey };
      const key = getQueryKey(api.kessen.getQuestDuelLosses, input, "query");
      const state = queryClient.getQueryState<QuestDuelLossesCache>(key);
      return {
        input,
        revision: prepareQueryUpdate<QuestDuelLossesCache>(queryClient, key),
        dataUpdatedAt: state?.dataUpdatedAt ?? 0,
      };
    },
    [queryClient],
  );

  const reconcileLossesAfterEnd = useCallback(
    async (
      snapshot: QuestDuelLossesSnapshot | null,
      confirmed: KessenMatchPayload,
      success: boolean,
      timeDiff = 0,
    ) => {
      if (confirmed.status === "ACTIVE" || !confirmed.challenge) return;
      const input: QuestDuelLossesInput = {
        ...confirmed.challenge,
        npcKey: confirmed.npcKey,
      };
      const key = getQueryKey(api.kessen.getQuestDuelLosses, input, "query");
      if (success && !kessenMatchCountsAsQuestDuelLoss(confirmed)) return;
      const serverNow = new Date(Date.now() - timeDiff);
      const canPatch =
        success &&
        snapshot !== null &&
        sameLossesInput(snapshot.input, input) &&
        snapshot.revision !== undefined &&
        snapshot.dataUpdatedAt > 0 &&
        isSameDay(new Date(confirmed.startedAt), serverNow) &&
        isSameDay(new Date(snapshot.dataUpdatedAt - timeDiff), serverNow);
      await updateQueryCache<QuestDuelLossesCache>(
        queryClient,
        key,
        canPatch
          ? (current) => getQuestDuelLossesAfterEnd(current, confirmed)
          : undefined,
        { revision: canPatch ? snapshot.revision : undefined },
      );
    },
    [queryClient],
  );

  return { prepareLossesUpdate, reconcileLossesAfterEnd };
};

const sameLossesInput = (a: QuestDuelLossesInput, b: QuestDuelLossesInput) =>
  a.questId === b.questId && a.objectiveId === b.objectiveId && a.npcKey === b.npcKey;

type QuestDuelLossesInput = RouterInputs["kessen"]["getQuestDuelLosses"];
type QuestDuelLossesCache = RouterOutputs["kessen"]["getQuestDuelLosses"];

/** Captured `getQuestDuelLosses` key, query revision and timestamp taken before a match action. */
export type QuestDuelLossesSnapshot = {
  input: QuestDuelLossesInput;
  revision: number | undefined;
  dataUpdatedAt: number;
};
