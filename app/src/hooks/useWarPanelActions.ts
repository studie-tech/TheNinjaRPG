import { useEffect, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useNavigationRouter } from "@/hooks/navigation";
import type { MutationFeedback } from "@/layout/FeedbackAlert";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { pushToCombat } from "@/utils/routing";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Poll a single panel variant while its war is active. */
export const useWarPanelInfo = (
  warId: string,
  isFieldView: boolean,
  enabled = true,
  staleTime = Infinity,
) =>
  api.war.getObjectiveWarInfo.useQuery(
    isFieldView ? { warId, isFieldView } : { warId },
    {
      enabled,
      staleTime,
      refetchInterval: (query) =>
        query.state.data?.war.status === "ACTIVE" && !query.state.data.war.endedAt
          ? 10000
          : false,
    },
  );

/** The card observes both keys. Only the visible panel tab polls, including after a switch. */
export const useWorldWarInfo = (
  warId: string,
  view: "overview" | "contributions" | "observe",
) => {
  const full = useWarPanelInfo(warId, false, view === "contributions", 0);
  const overview = useWarPanelInfo(warId, true, view === "overview", 0);
  const selected = view === "contributions" ? full : overview;
  // Switching keys must not restore stale actions or hide a settlement or cancellation.
  const data = full.dataUpdatedAt > overview.dataUpdatedAt ? full.data : overview.data;
  return { data, full, selected };
};

/** Bind objective and World War actions to the war and profile revision that started them. */
export const useWarPanelActions = (
  warId: string,
  data: RouterOutputs["war"]["getObjectiveWarInfo"] | undefined,
) => {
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
  const wasEliminated =
    user?.isWorldWarParticipant &&
    data?.war.status === "ACTIVE" &&
    !data.war.endedAt &&
    !!data.viewerParticipant?.eliminatedAt;
  const refreshedWarId = useRef<string | null>(null);
  useEffect(() => {
    if (!wasEliminated || refreshedWarId.current === warId) return;
    refreshedWarId.current = warId;
    void refreshUser();
    void utils.war.getWarCampNotices.invalidate();
    void utils.war.getWarCypherNotices.invalidate();
  }, [wasEliminated, warId, refreshUser, utils]);

  const onError = (error: { message: string }) =>
    setFeedback({ success: false, message: error.message });
  const onMutate = () => {
    setFeedback(null);
    return { warId, revision: prepareUserUpdate() };
  };
  const panelOptions = (action: "attempt" | "completion" | "lobby") => ({
    onMutate,
    onError,
    onSuccess: async (
      result: UserDeltaResponse,
      _input: unknown,
      snapshot: ReturnType<typeof onMutate>,
    ) => {
      if (result.success || result.userPatch || result.userRecovery) {
        await updateUser(result, { revision: snapshot.revision });
      }
      setFeedback(result);
      void utils.war.getObjectiveWarInfo.invalidate({ warId: snapshot.warId });
      // Only completion changes the war itself. Reconcile stale or rejected attempts too.
      const isConfirmedAttempt =
        result.success && result.userPatch?.warMission !== undefined;
      if (action === "completion" || (action === "attempt" && !isConfirmedAttempt))
        void utils.war.getActiveWars.invalidate();
    },
  });
  const battleOptions = {
    onError,
    onMutate: () => {
      prepareCombatEntry();
      return onMutate();
    },
    onSuccess: async (
      result: UserDeltaResponse & { battleId?: string },
      _input: unknown,
      snapshot: ReturnType<typeof onMutate>,
    ) => {
      // Publish BATTLE locally before navigation so the route guard sees the claim.
      if (result.success && result.battleId) loadBattle(result.battleId);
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
    anyPending: Object.values(actions).some((action) => action.isPending),
    ...actions,
  };
};
