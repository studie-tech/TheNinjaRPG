import { useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useEffect, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getWarMissionPanelUpdate } from "@/deltas/war";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter } from "@/hooks/navigation";
import { createWarProfileRefresh } from "@/hooks/useActiveWars";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import type { MutationFeedback } from "@/layout/FeedbackAlert";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { pushToCombat } from "@/utils/routing";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";

type WarPanel = RouterOutputs["war"]["getObjectiveWarInfo"];

const panelInput = (warId: string, isFieldView: boolean) =>
  isFieldView ? { warId, isFieldView } : { warId };

const panelKey = (warId: string, isFieldView: boolean) =>
  getQueryKey(api.war.getObjectiveWarInfo, panelInput(warId, isFieldView), "query");

/** Poll a single panel variant while its war is active. */
export const useWarPanelInfo = (
  warId: string,
  isFieldView: boolean,
  enabled = true,
  staleTime = Infinity,
) =>
  api.war.getObjectiveWarInfo.useQuery(panelInput(warId, isFieldView), {
    enabled,
    staleTime,
    refetchInterval: (query) =>
      query.state.data?.war.status === "ACTIVE" && !query.state.data.war.endedAt
        ? 10000
        : false,
  });

/** The card observes both keys. Only the visible panel tab polls, including after a switch. */
export const useWorldWarInfo = (
  warId: string,
  view: "overview" | "contributions" | "observe",
) => {
  const full = useWarPanelInfo(warId, false, view === "contributions", 0);
  const overview = useWarPanelInfo(warId, true, view === "overview", 0);
  const selected = view === "contributions" ? full : overview;
  // Switching keys must not restore stale actions or hide a settlement or cancellation.
  const latest = full.dataUpdatedAt > overview.dataUpdatedAt ? full : overview;
  return { data: latest.data, dataUpdatedAt: latest.dataUpdatedAt, full, selected };
};

/** Bind objective and World War actions to the war and profile revision that started them. */
export const useWarPanelActions = (
  warId: string,
  data: WarPanel | undefined,
  isFieldView: boolean,
  dataUpdatedAt?: number,
) => {
  const client = useQueryClient();
  const panel = useQueryCacheUpdate<WarPanel>(panelKey(warId, isFieldView));
  const otherPanel = useQueryCacheUpdate<WarPanel>(panelKey(warId, !isFieldView));
  const [feedback, setFeedback] = useState<MutationFeedback | null>(null);
  const {
    data: user,
    pusher,
    refreshUser,
    updateUser,
    prepareUserUpdate,
    timeDiff,
  } = useRequiredUserDataSelector((u) => ({
    userId: u.userId,
    sector: u.sector,
    villageId: u.villageId,
    isWorldWarParticipant: u.activeWars?.some(
      (war) => war.id === warId && war.type === "WORLD_WAR",
    ),
  }));
  const router = useNavigationRouter();
  const { prepareCombatEntry, loadBattle } = useCombatEntry();
  const utils = api.useUtils();
  // Read the clock on every render so the compiler can't memoize it with the attempt.
  const activeAttempt = data?.attempt?.warId === warId ? data.attempt : null;
  useRefreshAt([activeAttempt?.endsAt], () => undefined, timeDiff);
  const now = Date.now() - timeDiff;
  const attemptReady =
    !!activeAttempt && new Date(activeAttempt.endsAt).getTime() <= now;
  // A boss kill can settle a hunt before the dashboard's countdown expires.
  const hunts = data?.cypherHunts;
  useEffect(() => {
    const resolved = hunts?.filter((hunt) => hunt.resolvedAt);
    if (!resolved?.length) return;
    const cached = utils.war.getWarCypherNotices.getData();
    if (!cached?.length) return;
    const open = cached.filter(({ id }) => !resolved.some((hunt) => hunt.id === id));
    if (open.length !== cached.length)
      utils.war.getWarCypherNotices.setData(undefined, open);
  }, [hunts, utils]);

  // Elimination clears missions and caps structures while the other settlements keep fighting.
  const eliminatedVillageId =
    user?.isWorldWarParticipant &&
    data?.war.status === "ACTIVE" &&
    !data.war.endedAt &&
    data.viewerParticipant?.eliminatedAt
      ? data.viewerParticipant.villageId
      : null;
  const userId = user?.userId;
  const elimination = useRef<{
    warId: string;
    userId: string;
    refresh: ReturnType<typeof createWarProfileRefresh>;
  } | null>(null);
  useEffect(() => {
    if (!eliminatedVillageId || !userId || dataUpdatedAt === undefined) return;
    if (elimination.current?.warId !== warId || elimination.current.userId !== userId) {
      elimination.current = { warId, userId, refresh: createWarProfileRefresh() };
      void utils.village.get.invalidate({ id: eliminatedVillageId });
      void utils.war.getWarCampNotices.invalidate();
      void utils.war.getWarCypherNotices.invalidate();
    }
    void elimination.current.refresh(dataUpdatedAt, refreshUser);
  }, [eliminatedVillageId, warId, userId, dataUpdatedAt, refreshUser, utils]);

  const onError = (error: { message: string }) =>
    setFeedback({ success: false, message: error.message });
  const onMutate = () => {
    setFeedback(null);
    return { warId, revision: prepareUserUpdate() };
  };
  const preparePanel = () => ({
    ...onMutate(),
    userId: user?.userId,
    attemptId: data?.attempt?.id,
    panel: panel.prepareUpdate(),
    otherPanel: otherPanel.prepareUpdate(),
  });
  const panelOptions = (action: "attempt" | "completion" | "lobby") => ({
    onMutate: preparePanel,
    onError,
    onSuccess: async (
      result: UserDeltaResponse,
      _input: unknown,
      snapshot: ReturnType<typeof preparePanel>,
    ) => {
      const sameUser = !!snapshot.userId && snapshot.userId === user?.userId;
      const attempt = result.userPatch?.warMission;
      const matches = sameUser && (!attempt || attempt.warId === snapshot.warId);
      const profileApplied =
        (result.success || result.userPatch || result.userRecovery) &&
        (await updateUser(matches ? result : undefined, {
          revision: snapshot.revision,
        }));
      setFeedback(result);
      if (action === "attempt" && result.success && matches && attempt !== undefined) {
        // World War displays the newest of the two views. A local write must never
        // move an older snapshot ahead of a newer settlement in the other tab.
        const other = client.getQueryState(snapshot.otherPanel.key);
        const source = client.getQueryState(snapshot.panel.key);
        const canPatch =
          profileApplied &&
          (!other ||
            (other.fetchStatus === "idle" &&
              other.dataUpdatedAt <= (source?.dataUpdatedAt ?? 0)));
        void panel.updateCache(
          canPatch
            ? (current) => getWarMissionPanelUpdate(current, snapshot, attempt)
            : undefined,
          snapshot.panel,
        );
        void otherPanel.updateCache(undefined, snapshot.otherPanel);
        return;
      }
      void utils.war.getObjectiveWarInfo.invalidate({ warId: snapshot.warId });
      if (action !== "lobby") void utils.war.getActiveWars.invalidate();
    },
  });
  const battleOptions = {
    onError,
    onMutate: () => {
      prepareCombatEntry();
      return onMutate();
    },
    onSuccess: async (
      result: RouterOutputs["combat"]["startShrineBattle"],
      _input: unknown,
      snapshot: ReturnType<typeof onMutate>,
    ) => {
      // Publish BATTLE locally before navigation so the route guard sees the claim.
      if (result.success && result.battleId) loadBattle(result.battleId, result.battle);
      setFeedback(result);
      showActionReadinessToast(result);
      if (result.userRecovery || (result.success && result.battleId)) {
        await updateUser(result, { revision: snapshot.revision, refetch: false });
      }
      if (result.success && result.battleId) pushToCombat(router, result.battleId);
    },
  };

  const attempt = panelOptions("attempt");
  const lobby = panelOptions("lobby");
  const actions = {
    startMission: api.war.startWarMission.useMutation(attempt),
    finishMission: api.war.completeWarMission.useMutation(panelOptions("completion")),
    cancelMission: api.war.cancelWarMission.useMutation(attempt),
    attackShrine: api.combat.startShrineBattle.useMutation(battleOptions),
    attackCamp: api.war.attackWarCamp.useMutation(battleOptions),
    decryptCypher: api.war.decryptCypherHunt.useMutation({
      onMutate: () => {
        setFeedback(null);
        return warId;
      },
      onSuccess: (result, _input, id) => {
        setFeedback(result);
        void utils.war.getObjectiveWarInfo.invalidate({ warId: id });
        void utils.war.getWarCypherNotices.invalidate();
      },
      onError,
    }),
    joinCypher: api.war.joinCypherQueue.useMutation(lobby),
    leaveCypher: api.war.leaveCypherQueue.useMutation(lobby),
    startCypher: api.war.startCypherBattle.useMutation(battleOptions),
  };
  return {
    user,
    timeDiff,
    pusher,
    feedback,
    activeAttempt,
    attemptReady,
    anyPending: Object.values(actions).some((action) => action.isPending),
    ...actions,
  };
};
