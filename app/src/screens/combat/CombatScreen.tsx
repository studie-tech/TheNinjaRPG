"use client";

import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Focus, Loader2, Maximize2, ScrollText, Shield } from "lucide-react";
import dynamic from "next/dynamic";
import type { CSSProperties, ReactNode } from "react";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AutoBattleTypes,
  BATTLE_ARENA_HEAL_COST,
  ManualStartBattleTypes,
} from "@/drizzle/constants";
import {
  type CombatLayoutComponentId,
  useAutoCombatSetting,
  useCombatPreferences,
} from "@/hooks/combat";
import { loadCombat } from "@/hooks/combatEntry";
import { useLocalStorage } from "@/hooks/localstorage";
import { useNavigationRouter as useRouter } from "@/hooks/navigation";
import { useTutorialStep } from "@/hooks/tutorial";
import { refreshSettledRaid, useBattleCacheUpdate } from "@/hooks/useBattleCacheUpdate";
import { useBattleCameraKeys } from "@/hooks/useBattleCameraKeys";
import { useBattlefieldInset } from "@/hooks/useBattlefieldInset";
import { useBattleHotkeys } from "@/hooks/useBattleHotkeys";
import { useWorldStage, WorldStageEscapeContext } from "@/hooks/useWorldStage";
import ActionTimer from "@/layout/ActionTimer";
import {
  AutoCombatBadge,
  AutoCombatControl,
  AwayTakeoverNotice,
} from "@/layout/AutoCombatControl";
import { BattleFocusView, BattleSides } from "@/layout/BattleFocusView";
import type { CombatHandle } from "@/layout/Combat";
import { ActionSelector } from "@/layout/CombatActions";
import { CombatElementalSealNotice } from "@/layout/CombatElementalSealNotice";
import CombatHistory from "@/layout/CombatHistory";
import { CombatLoading } from "@/layout/CombatLoading";
import { CombatNoJutsuNotice } from "@/layout/CombatNoJutsuNotice";
import CombatTimeline from "@/layout/CombatTimeline";
import ContentBox from "@/layout/ContentBox";
import { HotkeyCaptureDialog, type HotkeyTarget } from "@/layout/HotkeyControls";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { PyramidRun } from "@/layout/PyramidRunBoundary";
import { ScenePanel } from "@/layout/ScenePanel";
import {
  COMBAT_TIMELINE_SELECTOR,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import { UserCombatSettings } from "@/layout/UserCombatSettings";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { battleActionGrid, revealBattleAction } from "@/libs/combat/actionGrid";
import {
  actionPointsAfterAction,
  availableUserActions,
  getActionPointCost,
  getActionSelectionId,
} from "@/libs/combat/actions";
import { isBattleHotkeyBlocked, toHotkey } from "@/libs/combat/hotkeys";
import { isActorPuppeted, resolvePuppetController } from "@/libs/combat/puppet";
import { resolveControlledActorId } from "@/libs/combat/turn";
import type { BattleState, ReturnedBattle } from "@/libs/combat/types";
import { arenaTileName, hexGridHeightRatio } from "@/libs/hexgrid";
import { isBetweenPyramidBattles } from "@/libs/questRun";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { UserWithRelations } from "@/routers/profile";
import { useActiveLayout } from "@/utils/LayoutContext";
import {
  combatActionIdAtom,
  combatHeldResultAtom,
  combatPresentedBattleAtom,
  combatThemeHeldAtom,
  useRequiredUserDataSelector,
  userBattleAtom,
  useUserDataSelector,
} from "@/utils/UserContext";
import type { StatSchemaType } from "@/validators/combat";

/** Keeps battle state, handover and hotkeys shared between focus and game layouts. */
export function CombatScreen() {
  // State
  const router = useRouter();
  const isWorldCentric = useActiveLayout() === "sector";
  const [actionId, setActionId] = useAtom(combatActionIdAtom);
  const config = useCombatPreferences();
  const [battleState, setBattleState] = useState<BattleState | undefined>(undefined);
  const [lastViewedVersion, setLastViewedVersion] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<string>("actions");
  const [autoCombatError, setAutoCombatError] = useState<string>();
  const [hotkeyTarget, setHotkeyTarget] = useState<HotkeyTarget | null>(null);
  const combatRef = useRef<CombatHandle>(null);
  const arenaHealInFlightRef = useRef(false);
  const arenaStartInFlightRef = useRef(false);
  const battleFocusButtonRef = useRef<HTMLButtonElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const wasBattleFocusRef = useRef(config.battleFocus);
  const [statDistribution] = useLocalStorage<StatSchemaType | undefined>(
    "statDistribution",
    undefined,
  );
  const [autoCombat] = useAutoCombatSetting();
  const { data: pvpAutoCombat = false } = useUserDataSelector(
    (u) => u.defaultPvpAutoCombat,
  );

  useEffect(() => {
    const shouldRestoreFocus = wasBattleFocusRef.current && !config.battleFocus;
    wasBattleFocusRef.current = config.battleFocus;
    if (!shouldRestoreFocus) return;
    // The focus button remounts with the layout; finished battle controls are inert.
    const button = battleFocusButtonRef.current;
    const target = button && !button.closest("[inert]") ? button : layoutRef.current;
    target?.focus({ preventScroll: true });
  }, [config.battleFocus]);

  // Download and evaluate the scene while the battle query is in flight.
  useEffect(() => {
    void loadCombat().catch(() => undefined);
  }, []);

  // Data from the DB
  const setBattleAtom = useSetAtom(userBattleAtom);
  // The page owns shared battle state across battlefield layout remounts.
  useEffect(
    () => () => {
      setBattleAtom(undefined);
    },
    [setBattleAtom],
  );
  const utils = api.useUtils();
  const {
    data: userData,
    pusher,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector(selectCombatPageUser);
  // Another tab can release the profile before this tab receives its completed battle.
  const [lastBattleId, setLastBattleId] = useState(userData?.battleId);
  useEffect(() => {
    if (userData?.battleId) setLastBattleId(userData.battleId);
  }, [userData?.battleId]);
  const requestedBattleId = userData?.battleId ?? lastBattleId;
  const { data, isLoading, isSuccess, isError, isFetching, refetch } =
    api.combat.getBattle.useQuery(
      { battleId: requestedBattleId },
      { enabled: !!requestedBattleId },
    );
  const { acceptBattle } = useBattleCacheUpdate(
    requestedBattleId ?? undefined,
    userData?.userId,
  );

  // Mutation for handing turns to / taking them back from the user's AI profile
  const { mutate: toggleAutoCombat, isPending: isTogglingAutoCombat } =
    api.combat.toggleAutoCombat.useMutation({
      onMutate: () => {
        setAutoCombatError(undefined);
        return prepareUserUpdate();
      },
      onSuccess: async (result, input, revision) => {
        if (result.success && !input.enabled) setActiveTab("actions");
        setAutoCombatError(result.success ? undefined : result.message);
        // Confirmations stay silent; a default that could not be saved is worth a toast.
        if (result.message)
          showMutationToast(result, {
            hideSuccess: !(
              "preferenceSaveFailed" in result && result.preferenceSaveFailed
            ),
          });
        await Promise.all([
          "battle" in result
            ? acceptBattle(input.battleId, { battle: result.battle, result: null })
            : utils.combat.getBattle.invalidate(),
          ...(result.success ? [updateUser(result, { revision })] : []),
        ]);
      },
      onError: (error) => {
        setAutoCombatError(error.message);
        // Badge actions remain recoverable even while the settings popover is closed.
        showMutationToast({ success: false, message: error.message });
      },
    });

  // Derived variables
  const userId = userData?.userId;
  const results = battleState?.result;
  const heldResultVersion = useAtomValue(combatHeldResultAtom);
  // Keeps the battle layout while the field replays the action that ended it.
  const resultShown = !!results && heldResultVersion === undefined;
  const setCombatThemeHeld = useSetAtom(combatThemeHeldAtom);
  useEffect(() => {
    setCombatThemeHeld(!!results);
    return () => setCombatThemeHeld(false);
  }, [results, setCombatThemeHeld]);
  const battle = battleState?.battle;
  // A selection belongs to its battle: the next fight starts with a choice.
  useEffect(() => () => setActionId(undefined), [battle?.id, setActionId]);
  const isBattleMissing = isSuccess && data.battle === null;
  const versionId = battle?.version;
  // The actor the human controls right now: themselves, or their piloted summon
  // on the summon's turn (control is sequential -> exactly one).
  const controlledActorId = resolveControlledActorId(battle, userId);
  const user = battle?.usersState.find((u) => u.userId === controlledActorId);
  const availableActionPoints = user
    ? actionPointsAfterAction(user, battle).availableActionPoints
    : undefined;
  // The session user's own battle entry (auto combat is a property of the
  // player, not of whichever actor is currently controlled)
  const sessionBattleUser = battle?.usersState.find((u) => u.userId === userId);
  const isControllingPuppet =
    !!battle &&
    !!userId &&
    !!controlledActorId &&
    controlledActorId !== userId &&
    isActorPuppeted(battle, controlledActorId);
  const activeVictimPuppet =
    battle && userId && battle.activeUserId === userId
      ? resolvePuppetController(battle, userId)
      : null;
  // Keys follow this battle's loadouts, which the lobby can change.
  const hotkeys = useBattleHotkeys({
    jutsuLoadoutId: sessionBattleUser?.jutsuLoadout,
    itemLoadoutId: sessionBattleUser?.itemLoadout,
  });
  const { controlRef, inset: topInset } = useBattlefieldInset("top");
  const isAutoCombatActive = !!sessionBattleUser?.isAutoCombat;
  const isAwayTakeover = !!sessionBattleUser?.isAwayTakeover;
  // Waves sort by initiative. Only the opening form is listed for arena rematches.
  const arenaOpponentId = battle?.usersState.find(
    (u) => u.userId !== userId && !u.isSummon && u.isAi && !u.transformation,
  )?.controllerId;
  const needsArenaHealing =
    !!userData &&
    !!results &&
    (results.curHealth < userData.maxHealth ||
      results.curStamina < userData.maxStamina ||
      results.curChakra < userData.maxChakra);
  const canAffordArenaHealing = !!userData?.canAffordArenaHealing;
  const canHealFromCurrentStatus = !!userData?.canHealFromCurrentStatus;
  const showNextMatch =
    results?.outcome === "Won" &&
    (battle?.battleType === "ARENA" || battle?.battleType === "TRAINING");
  const visibleTab =
    isAutoCombatActive && activeTab === "actions"
      ? config.showTimeline
        ? "timeline"
        : "history"
      : activeTab;
  // Scheduled title fights retain their agreed mode; automatic battle types have no manual handover.
  const canToggleAutoCombat =
    !!battle &&
    !AutoBattleTypes.includes(battle.battleType) &&
    !battle.extraState.combatLesson &&
    !battle.extraState.tournamentAiOnly &&
    !battle.extraState.kageMatch &&
    !!sessionBattleUser &&
    !sessionBattleUser.isAi &&
    sessionBattleUser.curHealth > 0 &&
    !sessionBattleUser.fledBattle &&
    !sessionBattleUser.leftBattle;
  const showAwayNotice = isAwayTakeover && canToggleAutoCombat && !resultShown;
  const isTutorialRunning = !!userData?.isTutorialRunning;
  // Keep a finished battle's actions and settings dimmed and inert until the player leaves.
  const isInBattle = userData?.status === "BATTLE" || !!results;
  // After "Go Again" the finished battle is held in state until the next one's data is
  // applied; keep the scene back until then rather than remount the finished battle.
  const isBattleLoading =
    isLoading ||
    (!!requestedBattleId && !userData?.battleId && !results && isFetching) ||
    (!!data?.battle && data.battle.id !== battle?.id);

  const ownsViewport = useWorldStage(
    isInBattle &&
      !resultShown &&
      (isBattleLoading || !!battle) &&
      !!requestedBattleId &&
      !isBattleMissing,
  );
  const setStageEscape = useContext(WorldStageEscapeContext);
  const worldBattle = ownsViewport && !(config.battleFocus && battle);
  const { controlRef: timerRef, inset: timerInset } = useBattlefieldInset("top");
  const { controlRef: actionsRef, inset: actionInset } = useBattlefieldInset("bottom");

  // Calculate number of unread actions
  const unreadActions = battle?.version
    ? Math.max(0, battle.version - lastViewedVersion)
    : 0;

  // Track the history currently visible, including the auto combat tab fallback.
  useEffect(() => {
    if (config.showBattleLog && visibleTab === "history" && battle?.version) {
      setLastViewedVersion(battle.version);
    }
  }, [visibleTab, config.showBattleLog, battle?.version]);

  // Force actions tab when timeline or battle log is hidden
  useEffect(() => {
    if (!config.showBattleLog && activeTab === "history") {
      setActiveTab("actions");
    }
    if (!config.showTimeline && activeTab === "timeline") {
      setActiveTab("actions");
    }
  }, [config.showBattleLog, config.showTimeline, activeTab]);

  // Tutorial step
  const { currentStep, handleNextStep, completeTutorialAction } = useTutorialStep();

  // Redirect hospitalized users without a battle to hospital
  useEffect(() => {
    if (
      userData?.status === "HOSPITALIZED" &&
      !userData?.battleId &&
      (!requestedBattleId || isBattleMissing) &&
      !isLoading &&
      !results
    ) {
      router.push("/hospital");
    }
  }, [
    userData?.status,
    userData?.battleId,
    requestedBattleId,
    isBattleMissing,
    isLoading,
    results,
    router,
  ]);

  // Mirror the fetched battle into local state (keeping held results for the same
  // battle) and advance tutorial steps on a settled outcome.
  useEffect(() => {
    if (data?.battle) {
      // Share Combat's exact query key so the request starts before its mount.
      void utils.misc.getAllGameAssetNames.prefetch({
        ids: [
          ...(data.battle.extraState.textureAssets ?? []),
          ...(data.battle.extraState.sfxAssets ?? []),
        ],
      });
      const res = results && battle?.id === data.battle.id ? results : data?.result;
      setBattleAtom(data.battle);
      setBattleState({ battle: data?.battle, result: res, isPending: false });
      if (res && !data.battle.extraState.combatLesson) {
        if (currentStep?.onCombatWin && res.outcome === "Won") {
          handleNextStep(currentStep.onCombatWin);
        } else if (currentStep?.onCombatLoss && res.outcome !== "Won") {
          handleNextStep(currentStep.onCombatLoss);
        }
      }
    }
  }, [data]);

  // Released teammates receive no personal result, so Combat's result handler cannot refresh their raid.
  const releasedRaid =
    !results &&
    isBattleMissing &&
    battle?.battleType === "RAID" &&
    battle.id === requestedBattleId
      ? battle.id
      : null;
  const refreshedRaidBattle = useRef<string | null>(null);
  useEffect(() => {
    if (!releasedRaid || refreshedRaidBattle.current === releasedRaid) return;
    refreshedRaidBattle.current = releasedRaid;
    void refreshSettledRaid(utils);
  }, [releasedRaid, utils]);

  // A different client can settle combat while this profile still holds its ID.
  // Reconcile from the server without clearing held results or a newer battle.
  useEffect(() => {
    if (userId && !results && (!requestedBattleId || isBattleMissing)) {
      const heldBattleId = battle?.id;
      setBattleAtom((current) =>
        current && current.id === heldBattleId ? undefined : current,
      );
    }
    if (isBattleMissing && !results) {
      if (userData?.battleId) void utils.profile.getUser.invalidate();
      const ownBattleId = userData?.battleId;
      if (battle && battle.id === ownBattleId && battle.extraState.dungeon) {
        router.push("/dungeon");
      }
    }
  }, [
    isBattleMissing,
    userId,
    userData?.battleId,
    requestedBattleId,
    battle?.id,
    battle?.extraState.dungeon,
    results,
    setBattleAtom,
    router,
    utils,
  ]);

  // Collect all possible actions for the controlled actor (self, or piloted
  // summon on its turn) so the action panel shows the summon's jutsu/pools.
  const actions = useMemo(() => {
    return availableUserActions(battleState?.battle, controlledActorId);
  }, [versionId, controlledActorId]);

  // A successful arena heal is a paid, one-shot action for the current finished
  // battle. The page owns settlement and pending requests so battlefield layout
  // remounts cannot expose another charge or a duplicate battle start.
  const arenaHealBattleKey = battle?.id ?? "finished-arena";
  const [arenaHealSettledBattleId, setArenaHealSettledBattleId] = useState<
    string | null
  >(null);
  const hasSettledArenaHeal = arenaHealSettledBattleId === arenaHealBattleKey;

  // Mutation for healing before starting another arena fight
  const { mutate: battleArenaHealAndGo, isPending: isArenaHealPending } =
    api.combat.battleArenaHeal.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        if (data.success || data.userRecovery)
          await updateUser(data, { revision, refetch: false });
        if (data.success) {
          setArenaHealSettledBattleId(arenaHealBattleKey);
        }
        if (data.success && arenaOpponentId) {
          showActionReadinessToast(data);
          handleStartArenaBattle("post-heal");
        } else {
          showMutationToast(data);
        }
      },
      onSettled: () => {
        arenaHealInFlightRef.current = false;
      },
    });

  // Mutation for starting a fight
  const { mutate: startArenaBattle, isPending: isStartingArenaBattle } =
    api.combat.startArenaBattle.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (result, _variables, revision) => {
        if (result.success && result.battleId) {
          showActionReadinessToast(result);
          setBattleAtom(undefined);
          // The finished battle and its result stay in place until the next battle
          // loads, so the battlefield keeps its reserved size and nothing turns live.
          await updateUser(result, { revision, refetch: false });
          void utils.combat.getBattle.invalidate();
        } else {
          if (result.userRecovery)
            await updateUser(result, { revision, refetch: false });
          showMutationToast(result);
        }
      },
      onSettled: () => {
        arenaStartInFlightRef.current = false;
      },
    });

  /** Reserves one retry, allowing a successful heal to hand off before its mutation settles. */
  const handleStartArenaBattle = (source: "repeat" | "post-heal") => {
    if (
      arenaStartInFlightRef.current ||
      isStartingArenaBattle ||
      (source === "repeat" && isArenaHealPending) ||
      !arenaOpponentId
    ) {
      return;
    }
    arenaStartInFlightRef.current = true;
    startArenaBattle({
      aiId: arenaOpponentId,
      originSocketId: pusher?.connection.socket_id,
      stats: battle?.battleType === "TRAINING" ? statDistribution : undefined,
      autoCombat,
    });
  };

  /** Reserves one paid heal for this result before handing off to the next match. */
  const handleArenaHealAndGo = () => {
    if (
      arenaHealInFlightRef.current ||
      isArenaHealPending ||
      isStartingArenaBattle ||
      hasSettledArenaHeal ||
      !needsArenaHealing ||
      !canAffordArenaHealing ||
      !canHealFromCurrentStatus
    ) {
      return;
    }
    arenaHealInFlightRef.current = true;
    battleArenaHealAndGo();
  };

  const arenaActions = showNextMatch &&
    arenaOpponentId &&
    (!currentStep || !userData?.tutorialOn) && (
      <div className="space-y-2">
        <Button
          id="return"
          className="w-full"
          disabled={isArenaHealPending || isStartingArenaBattle}
          aria-busy={isStartingArenaBattle}
          aria-live="polite"
          onClick={() => handleStartArenaBattle("repeat")}
        >
          {isStartingArenaBattle && (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
          )}
          {isStartingArenaBattle ? "Starting" : "Go Again"}
        </Button>

        <Button
          id="heal-return"
          className="w-full"
          disabled={
            isArenaHealPending ||
            isStartingArenaBattle ||
            hasSettledArenaHeal ||
            !needsArenaHealing ||
            !canAffordArenaHealing ||
            !canHealFromCurrentStatus
          }
          aria-busy={isArenaHealPending || isStartingArenaBattle}
          aria-live="polite"
          onClick={handleArenaHealAndGo}
        >
          {(isArenaHealPending || (hasSettledArenaHeal && isStartingArenaBattle)) && (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
          )}
          {isArenaHealPending
            ? "Healing"
            : hasSettledArenaHeal && isStartingArenaBattle
              ? "Starting"
              : hasSettledArenaHeal
                ? "Healed — use Go Again"
                : !canHealFromCurrentStatus
                  ? "Healing unavailable"
                  : !needsArenaHealing
                    ? "Already fully healed"
                    : !canAffordArenaHealing
                      ? `Need ${BATTLE_ARENA_HEAL_COST} Ryo to heal`
                      : `Heal and Go Again (-${BATTLE_ARENA_HEAL_COST} Ryo)`}
        </Button>
      </div>
    );

  // Battle scene. Pass the CONTROLLED actor (self, or the piloted summon on its
  // turn) so Combat does not have to re-derive it from the same battle object.
  // The WebGL scene stays mounted while newly revealed action assets load.
  const combat = battleState && controlledActorId && (
    <Combat
      ref={combatRef}
      presentationTopInset={worldBattle ? timerInset : topInset}
      actionInset={worldBattle ? actionInset : undefined}
      fillViewport={worldBattle}
      battleState={battleState}
      action={actions.find((a) => getActionSelectionId(a) === actionId)}
      userId={controlledActorId}
      setBattleState={setBattleState}
      config={config}
      endTurnKey={hotkeys.byAction.wait}
      arenaActions={arenaActions}
    />
  );

  useBattleCameraKeys(
    combatRef,
    worldBattle && !hotkeyTarget && !results,
    hotkeys.byKey,
  );

  // Battle hotkeys select actions by id. A bound action that is unavailable
  // right now (stealth, disarm, cooldown, too little AP) ignores its key rather
  // than letting another action take its place. End Turn is handled by Combat.
  useEffect(() => {
    const onDocumentKeyDown = (event: KeyboardEvent) => {
      // A held key repeats keydown, which would toggle the selection on and off.
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.repeat ||
        hotkeyTarget
      )
        return;
      if (isBattleHotkeyBlocked(event)) return;
      if (event.key === "Escape" && actionId) {
        setActionId(undefined);
        return;
      }
      const key = toHotkey(event.key);
      const boundId = key ? hotkeys.byKey[key] : undefined;
      if (!boundId || boundId === "wait" || results) return;
      const action = actions.find((a) => a.id === boundId);
      if (!action || !battle) return;
      const onCooldown =
        !!action.cooldown &&
        action.lastUsedRound !== undefined &&
        battle.round - action.lastUsedRound < action.cooldown;
      const cost = controlledActorId
        ? getActionPointCost(controlledActorId, battle, action)
        : action.actionCostPerc;
      const tooExpensive =
        availableActionPoints !== undefined &&
        cost !== undefined &&
        availableActionPoints < cost;
      const selectionId = getActionSelectionId(action);
      if (actionId !== selectionId && (onCooldown || tooExpensive)) return;
      event.preventDefault();
      if (actionId === selectionId) {
        setActionId(undefined);
        return;
      }
      revealBattleAction(document.getElementById(`tutorial-combat-action-${boundId}`));
      setActionId(selectionId);
      if (!battle?.extraState.combatLesson) void completeTutorialAction("combatAction");
    };
    // The world frame consumes Escape before it reaches the document listener.
    if (worldBattle) setStageEscape?.(onDocumentKeyDown);
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => {
      if (worldBattle) setStageEscape?.(null);
      document.removeEventListener("keydown", onDocumentKeyDown);
    };
  }, [
    actionId,
    actions,
    battle,
    controlledActorId,
    hotkeyTarget,
    hotkeys.byKey,
    results,
    setActionId,
    setStageEscape,
    worldBattle,
    availableActionPoints,
    completeTutorialAction,
  ]);

  // Action click handler
  const handleActionClick = useCallback(
    (id: string) => {
      if (id === "wait") {
        combatRef.current?.endTurn();
        return;
      }
      if (id === actionId) {
        setActionId(undefined);
      } else {
        setActionId(id);
        // Picking an action is acting in the fight, for a lesson still introducing it.
        if (!battle?.extraState.combatLesson)
          void completeTutorialAction("combatAction");
      }
    },
    [actionId, setActionId, completeTutorialAction, battle],
  );

  /** Shares the same handover guards and feedback in settings and the focus view. */
  const renderAutoControl = useCallback(() => {
    if (!battle || !canToggleAutoCombat || results) return null;
    // The tutorial teaches manual fighting; it only offers the switch to hand back a
    // battle that is already running on auto.
    if (isTutorialRunning && !isAutoCombatActive) return null;
    return (
      <AutoCombatControl
        key={`${battle.id}-${isAwayTakeover}`}
        isActive={isAutoCombatActive}
        isPending={isTogglingAutoCombat}
        requiresConfirmation={ManualStartBattleTypes.includes(battle.battleType)}
        isPvpDefault={pvpAutoCombat}
        error={autoCombatError}
        onChange={(enabled, rememberPvpDefault) =>
          toggleAutoCombat({ battleId: battle.id, enabled, rememberPvpDefault })
        }
      />
    );
  }, [
    battle,
    canToggleAutoCombat,
    results,
    isAutoCombatActive,
    isAwayTakeover,
    isTutorialRunning,
    isTogglingAutoCombat,
    pvpAutoCombat,
    autoCombatError,
    toggleAutoCombat,
  ]);

  /** Shares timer controls across layouts while keeping the exit available for held results. */
  const renderTimer = useCallback(
    (focusExit?: ReactNode) => {
      if (!battle || !user || !isInBattle || !battleState) {
        // Hold the timer's height while the battle loads, so nothing below it moves.
        return isInBattle ? <div className="h-16" /> : null;
      }
      const timer = (
        <div
          className={cn(
            "flex flex-row items-center gap-2",
            resultShown && "opacity-50",
          )}
          id="tutorial-combat-action-timer"
        >
          <ActionTimer
            world={worldBattle}
            isFinished={!!battleState.result}
            action={actions.find((a) => getActionSelectionId(a) === actionId)}
            user={{
              userId: controlledActorId,
              actionPoints: user.actionPoints,
            }}
            sessionUserId={userId}
            battle={battle}
            isPending={battleState.isPending}
            options={
              <>
                {focusExit}
                {worldBattle && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    ref={battleFocusButtonRef}
                    aria-label="Center on fighters"
                    title="Center on fighters and resume camera tracking"
                    inert={resultShown}
                    onClick={() => combatRef.current?.resetCamera()}
                  >
                    <Focus aria-hidden />
                  </Button>
                )}
                {!worldBattle && !config.battleFocus && (
                  <Button
                    ref={battleFocusButtonRef}
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 gap-1 @min-[360px]/timer:max-md:w-auto @min-[360px]/timer:max-md:px-2"
                    aria-label="Battle focus"
                    inert={resultShown}
                    title="Open detailed battle view"
                    onClick={() => config.setBattleFocus(true)}
                  >
                    <Maximize2 className="h-5 w-5" />
                    <span className="hidden text-xs @min-[360px]/timer:max-md:inline">
                      Focus
                    </span>
                  </Button>
                )}
                <div className="flex" inert={resultShown}>
                  <UserCombatSettings
                    world={worldBattle}
                    config={config}
                    userData={userData}
                    autoCombatControl={renderAutoControl()}
                  />
                </div>
              </>
            }
          />
        </div>
      );
      return (
        <>
          {battle.extraState.protection && !resultShown && (
            <ProtectionStatus live={battle} />
          )}
          {timer}
          {showAwayNotice && (
            <AwayTakeoverNotice
              isPending={isTogglingAutoCombat}
              onDisable={() =>
                toggleAutoCombat({ battleId: battle.id, enabled: false })
              }
            />
          )}
        </>
      );
    },
    [
      battle,
      user,
      isInBattle,
      battleState,
      resultShown,
      actions,
      actionId,
      controlledActorId,
      userId,
      config,
      userData,
      worldBattle,
      renderAutoControl,
      showAwayNotice,
      isTogglingAutoCombat,
      toggleAutoCombat,
    ],
  );

  // Measure the world handover with the clock so compact team cards clear both.
  const autoBadge = !isBattleLoading &&
    !resultShown &&
    battle &&
    isAutoCombatActive &&
    !showAwayNotice && (
      <div
        ref={worldBattle ? undefined : controlRef}
        id="battle-ai-control"
        data-map-hud
        className={worldBattle ? "mx-auto mt-1 w-fit" : "absolute top-2 left-2 z-20"}
      >
        <AutoCombatBadge
          isPending={isTogglingAutoCombat}
          onDisable={
            canToggleAutoCombat
              ? () => toggleAutoCombat({ battleId: battle.id, enabled: false })
              : undefined
          }
        />
      </div>
    );

  const renderBattlefield = useCallback(() => {
    const ratio =
      !worldBattle && battle && !resultShown
        ? hexGridHeightRatio(battle.width, battle.height)
        : undefined;
    // Keep an inline lesson's timer, actions and timeline together on short laptops.
    // Constrain the width so the map and its tile targets retain their aspect ratio.
    const fitLesson =
      battle?.extraState.combatLesson && config.showTimeline && !config.battleFocus;
    // Reserve the canvas while loading. Settled results use their content height so
    // rewards and follow-up actions never need a second scrollbar on small screens.
    return (
      <div
        className={
          worldBattle
            ? "absolute inset-0 overflow-hidden"
            : "bg-card text-card-foreground relative box-content overflow-hidden rounded-lg border shadow-lg"
        }
        style={
          ratio
            ? {
                aspectRatio: `1 / ${ratio}`,
                maxWidth: fitLesson
                  ? `calc(max(320px, 100dvh - 29rem) / ${ratio})`
                  : undefined,
                marginInline: fitLesson ? "auto" : undefined,
              }
            : undefined
        }
      >
        {!isBattleLoading && combat}
        {!worldBattle && autoBadge}
        {isBattleLoading && <CombatLoading explanation="Loading Battle Data" />}
      </div>
    );
  }, [
    isBattleLoading,
    combat,
    worldBattle,
    resultShown,
    battle,
    autoBadge,
    config.showTimeline,
    config.battleFocus,
  ]);

  /** Both layouts share action selection, editable hotkeys and the small-icon setting. */
  const renderActions = useCallback(
    (focus = false) => {
      if (!isInBattle || !battle || isAutoCombatActive) return null;
      const layout = battleActionGrid({
        focus,
        small: config.useSmallActions,
        lessonActions: battle.extraState.combatLesson ? actions.length : 0,
      });
      return (
        <div
          className={cn("flex flex-col gap-1", resultShown && "opacity-50")}
          inert={resultShown}
        >
          {!worldBattle && !isTutorialRunning && !battle.extraState.combatLesson && (
            <CombatNoJutsuNotice battle={battle} userId={userId} />
          )}
          {isControllingPuppet && user && (
            <div
              role="status"
              className="rounded-md border border-purple-500/40 bg-purple-100 px-2.5 py-1.5 text-xs text-purple-900 dark:bg-purple-950/30 dark:text-purple-200"
            >
              Puppet Control: Controlling <b>{user.username}</b> (
              {Math.max(0, availableActionPoints ?? 0)} AP remaining)
            </div>
          )}
          {activeVictimPuppet && (
            <div
              role="status"
              className="rounded-md border border-amber-500/40 bg-amber-100 px-2.5 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
            >
              Puppeted: <b>{activeVictimPuppet.controller.username}</b> is controlling
              your turn ({Math.max(0, availableActionPoints ?? 0)} AP remaining)
            </div>
          )}
          <CombatElementalSealNotice battle={battle} userId={controlledActorId} />
          <div
            className={cn(!!activeVictimPuppet && "opacity-50")}
            inert={!!activeVictimPuppet}
          >
            <ActionSelector
              showInfoIcon={true}
              items={actions}
              currentRound={battle.round}
              className="p-1"
              showBgColor={!worldBattle}
              eagerImages={true}
              showLabels={!worldBattle && layout.labels}
              selectedId={actionId}
              combatMode={true}
              userActionPoints={availableActionPoints}
              battle={battle}
              userId={controlledActorId}
              gridClassNameOverwrite={worldBattle ? "battle-action-strip" : layout.grid}
              aspectRatioClass={layout.aspect}
              onClick={handleActionClick}
              hotkeys={hotkeys.byAction}
              onAssignHotkey={(item) =>
                setHotkeyTarget({
                  id: item.id,
                  name: item.name,
                  kind: item.type === "item" ? "item" : "jutsu",
                })
              }
            />
          </div>
        </div>
      );
    },
    [
      isInBattle,
      battle,
      isAutoCombatActive,
      resultShown,
      actions,
      config.useSmallActions,
      worldBattle,
      actionId,
      availableActionPoints,
      controlledActorId,
      handleActionClick,
      hotkeys.byAction,
      isTutorialRunning,
      userId,
      isControllingPuppet,
      activeVictimPuppet,
      user,
    ],
  );

  // Focus keeps history available independently of the embedded layout preferences.
  const renderTimeline = useCallback(
    (focus = false) => {
      if ((!focus && !config.showTimeline) || !battle) return null;
      return (
        <div data-combat-timeline>
          <CombatTimeline battle={battle} showBasicActions={config.showBasicActions} />
        </div>
      );
    },
    [config.showTimeline, config.showBasicActions, battle],
  );

  const renderBattleLog = useCallback(
    (focus = false) => {
      if ((!focus && !config.showBattleLog) || !battle) return null;
      return (
        <CombatHistory
          defaultDark={worldBattle}
          battleId={battle.id}
          battleVersion={battle.version}
          battleRound={battle.round}
          results={results}
        />
      );
    },
    [config.showBattleLog, battle, results, worldBattle],
  );

  // Component renderer based on ID
  const renderComponent = useCallback(
    (id: CombatLayoutComponentId) => {
      switch (id) {
        case "timer":
          return renderTimer();
        case "battlefield":
          return renderBattlefield();
        case "actions":
          return renderActions();
        case "timeline":
          return renderTimeline();
        case "battlelog":
          return renderBattleLog();
        default:
          return null;
      }
    },
    [renderTimer, renderBattlefield, renderActions, renderTimeline, renderBattleLog],
  );

  // Tabs content - groups actions, timeline, and battlelog
  const renderTabbedContent = useCallback(() => {
    if (
      !battle ||
      (isAutoCombatActive && !config.showTimeline && !config.showBattleLog)
    )
      return null;

    return (
      <Tabs
        defaultValue="actions"
        className="w-full"
        value={visibleTab}
        onValueChange={setActiveTab}
      >
        <TabsList className="w-full rounded-lg border">
          {!isAutoCombatActive && (
            <TabsTrigger value="actions" data-combat-actions-tab className="flex-1">
              Actions
            </TabsTrigger>
          )}
          {config.showTimeline && (
            <TabsTrigger
              value="timeline"
              data-combat-timeline={visibleTab !== "timeline" || undefined}
              className="flex-1"
            >
              Timeline
            </TabsTrigger>
          )}
          {config.showBattleLog && (
            <TabsTrigger value="history" className="relative flex-1">
              History
              {unreadActions > 0 && visibleTab !== "history" && (
                <span className="absolute -top-1 -right-1 flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-red-500 text-white text-xs">
                  {unreadActions}
                </span>
              )}
            </TabsTrigger>
          )}
        </TabsList>
        {!isAutoCombatActive && (
          <TabsContent value="actions" className="mt-0 p-1">
            {renderActions()}
          </TabsContent>
        )}
        {config.showTimeline && (
          <TabsContent value="timeline" className="mt-0 p-2">
            {renderTimeline()}
          </TabsContent>
        )}
        {config.showBattleLog && (
          <TabsContent value="history" className="mt-0 pt-0">
            {renderBattleLog()}
          </TabsContent>
        )}
      </Tabs>
    );
  }, [
    battle,
    config.showTimeline,
    config.showBattleLog,
    visibleTab,
    isAutoCombatActive,
    unreadActions,
    renderActions,
    renderTimeline,
    renderBattleLog,
  ]);

  if (!userData) return <Loader explanation="Loading userdata" />;
  if (userData.isBetweenPyramidBattles && !results) return <PyramidRun />;
  if (!results && (!requestedBattleId || isBattleMissing)) {
    return (
      <ContentBox title="Combat">
        <p>
          {releasedRaid
            ? "Your team’s fight has ended. Check your damage and rewards at Global ANBU HQ."
            : "You are not in an active battle."}
        </p>
        <Button asChild id="return" className="mt-3">
          {releasedRaid ? (
            <Link href="/globalanbuhq">View raids</Link>
          ) : isWorldCentric ? (
            <Link href="/travel" replace scroll={false}>
              Close
            </Link>
          ) : (
            <Link href="/profile">Continue to Profile</Link>
          )}
        </Button>
      </ContentBox>
    );
  }
  if (!battle && isError) {
    return (
      <ContentBox title="Combat">
        <p role="alert">Unable to load this battle. Please try again.</p>
        <Button className="mt-3" disabled={isFetching} onClick={() => void refetch()}>
          Retry
        </Button>
      </ContentBox>
    );
  }

  // Both layouts expose the same hotkey editor for the controlled actor's actions.
  const hotkeyDialog = (
    <HotkeyCaptureDialog
      target={hotkeyTarget}
      assignmentError={
        hotkeys.assignmentError &&
        hotkeyTarget &&
        hotkeys.assignmentError.actionId === hotkeyTarget.id
          ? hotkeys.assignmentError.message
          : undefined
      }
      currentKey={hotkeyTarget ? hotkeys.byAction[hotkeyTarget.id] : undefined}
      onAssign={(key) =>
        hotkeyTarget &&
        hotkeys.setHotkey(
          hotkeyTarget.kind,
          hotkeyTarget.id,
          key,
          Object.fromEntries(actions.map((action) => [action.id, action.name])),
        )
      }
      onClose={() => {
        hotkeys.clearAssignmentError();
        setHotkeyTarget(null);
      }}
    />
  );

  // Keep the battlefield in the same keyed list when the world releases the viewport.
  // Combat holds the quest notice and cache revisions until final playback ends.
  const renderPanels = (order: CombatLayoutComponentId[]) =>
    order.map((id) => <div key={id}>{renderComponent(id)}</div>);

  if (worldBattle) {
    return (
      <div
        className="world-battle relative h-full"
        style={{ "--battle-header-inset": `${timerInset}px` } as CSSProperties}
        ref={layoutRef}
        data-spotlight-panel
        tabIndex={-1}
      >
        {renderPanels(["battlefield"])}
        {!isBattleLoading && battle && (
          <>
            <div className="battle-header" ref={timerRef} data-map-hud>
              <div className="battle-clock relative">{renderTimer()}</div>
              {autoBadge}
            </div>
            {!resultShown && (
              <BattleSides
                live={battle}
                viewerId={userId}
                controlledActorId={controlledActorId}
              />
            )}
            <div className="battle-dock" ref={actionsRef}>
              <div className="battle-history flex gap-1" data-map-hud>
                {!isTutorialRunning &&
                  !battle.extraState.combatLesson &&
                  isInBattle &&
                  !isAutoCombatActive && (
                    <CombatNoJutsuNotice compact battle={battle} userId={userId} />
                  )}
                <WorldBattleHistory
                  log={renderBattleLog(true)}
                  timeline={renderTimeline(true)}
                />
              </div>
              {!isAutoCombatActive && isInBattle && (
                <WorldBattleActions compact={config.useSmallActions}>
                  {renderActions(true)}
                </WorldBattleActions>
              )}
            </div>
          </>
        )}
        {hotkeyDialog}
      </div>
    );
  }

  // The field owns the claim and the exit. Keep the keyed combat instance alive
  // through settlement, with history available but no inactive turn controls.
  if (isWorldCentric && resultShown && battle?.extraState.tutorialGuided) {
    return (
      <div ref={layoutRef} tabIndex={-1} data-spotlight-panel="">
        {renderPanels(["battlefield"])}
        <details className="mt-2">
          <summary className="cursor-pointer py-2 font-semibold">
            Battle history
          </summary>
          {renderTimeline(true)}
          {renderBattleLog(true)}
        </details>
      </div>
    );
  }
  if (config.battleFocus && battle) {
    return (
      <>
        <BattleFocusView
          battle={battle}
          controlledActorId={controlledActorId}
          sessionUserId={userId}
          swapFocusPanels={config.swapFocusPanels}
          renderTimer={renderTimer}
          field={renderBattlefield()}
          fieldRatio={
            results ? undefined : hexGridHeightRatio(battle.width, battle.height)
          }
          dock={
            <>
              {renderActions(true)}
              {actionId && !results && !isAutoCombatActive && (
                <p className="text-muted-foreground mt-1 text-[11px]">
                  <span className="text-green-700">Green</span>: affected ·{" "}
                  <span className="text-red-500">Red</span>: not affected ·{" "}
                  <span className="text-blue-500">Blue</span>: move
                  {hotkeys.byAction.wait &&
                    ` · ${hotkeys.byAction.wait.toUpperCase()}: end turn`}
                </p>
              )}
            </>
          }
          autoControl={renderAutoControl()}
          log={renderBattleLog(true)}
          timeline={renderTimeline(true)}
          onShowLayout={() => config.setBattleFocus(false)}
        />
        {hotkeyDialog}
      </>
    );
  }

  const tabbedIds: CombatLayoutComponentId[] = ["actions", "timeline", "battlelog"];
  const panels = config.useTabs
    ? config.layoutOrder.filter((id) => !tabbedIds.includes(id))
    : config.layoutOrder;
  return (
    <div
      ref={layoutRef}
      tabIndex={-1}
      data-spotlight-panel=""
      className="flex flex-col gap-1 sm:container"
    >
      {renderPanels(panels)}
      {config.useTabs && renderTabbedContent()}

      {!isAutoCombatActive && (
        <div className="flex flex-row">
          {battle && !results && actionId && (
            <div className="text-xs">
              <p className="text-red-500">Red: tile not affected</p>
              <p className="text-green-700">Green: tile affected by attack</p>
              <p className="text-blue-500">Blue: move character</p>
            </div>
          )}
          <div className="grow"></div>
          <div className="hidden text-right text-xs md:any-pointer-fine:block">
            {hotkeys.byAction.wait && (
              <p className="text-orange-700">
                Hotkey &quot;{hotkeys.byAction.wait.toUpperCase()}&quot;: End turn
              </p>
            )}
            <p className="text-orange-700">Right-click an action to set its hotkey</p>
          </div>
        </div>
      )}
      {hotkeyDialog}
    </div>
  );
}

/** Touch uses native scrolling. Capture a mouse drag only after it moves past a click. */
function WorldBattleActions({
  compact,
  children,
}: {
  compact: boolean;
  children: ReactNode;
}) {
  const drag = useRef<{ strip: HTMLElement; start: number; left: number } | null>(null);
  const release = () => {
    drag.current = null;
  };
  return (
    <fieldset
      aria-label="Battle actions"
      className="battle-abilities"
      data-compact={compact || undefined}
      data-map-hud
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        const strip = (event.target as Element).closest<HTMLElement>(
          ".battle-action-strip",
        );
        if (strip && strip.scrollWidth > strip.clientWidth) {
          drag.current = { strip, start: event.clientX, left: strip.scrollLeft };
        }
      }}
      onPointerMove={(event) => {
        const from = drag.current;
        if (!from || event.buttons !== 1 || event.pointerType !== "mouse") return;
        const dx = event.clientX - from.start;
        if (!from.strip.hasPointerCapture(event.pointerId)) {
          if (Math.abs(dx) < 5) return;
          // Releasing over the original action must not cast it.
          from.strip.setPointerCapture(event.pointerId);
        }
        from.strip.scrollLeft = from.left - dx;
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onDragStart={(event) => event.preventDefault()}
    >
      {children}
    </fieldset>
  );
}

/** Open the reference the active lesson names, keeping the other tab available. */
function WorldBattleHistory({
  log,
  timeline,
}: {
  log: ReactNode;
  timeline: ReactNode;
}) {
  const step = useAtomValue(guidedLessonAtom)?.step;
  const showTimeline =
    step?.target === COMBAT_TIMELINE_SELECTOR ||
    step?.marks?.some((mark) => mark.selector === COMBAT_TIMELINE_SELECTOR);
  return (
    <ScenePanel icon={ScrollText} label="History" triggerId="combat-history">
      <Tabs defaultValue={showTimeline ? "timeline" : "log"}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="log">Battle log</TabsTrigger>
          <TabsTrigger value="timeline" data-combat-timeline-tab>
            Timeline
          </TabsTrigger>
        </TabsList>
        <TabsContent value="log">{log}</TabsContent>
        <TabsContent value="timeline">{timeline}</TabsContent>
      </Tabs>
    </ScenePanel>
  );
}

const Combat = dynamic(loadCombat, {
  ssr: false,
  loading: () => <CombatLoading explanation="Loading Battlefield" />,
});

/** Profile fields the page reads, so unrelated profile writes leave the battle layout alone. */
const selectCombatPageUser = (user: NonNullable<UserWithRelations>) => ({
  userId: user.userId,
  battleId: user.battleId,
  status: user.status,
  canAffordArenaHealing: user.money >= BATTLE_ARENA_HEAL_COST,
  maxHealth: user.maxHealth,
  maxStamina: user.maxStamina,
  maxChakra: user.maxChakra,
  tutorialOn: user.tutorialOn,
  musicOn: user.musicOn,
  buttonSfxOn: user.buttonSfxOn,
  sfxOn: user.sfxOn,
  village: user.village,
  isOutlaw: user.isOutlaw,
  bloodlineId: user.bloodlineId,
  canHealFromCurrentStatus: canAttemptAwakeAction(user),
  isBetweenPyramidBattles: isBetweenPyramidBattles(user),
  isTutorialRunning: isTutorialActive(user),
});

/** Keep ally positions, health and progress in sync with the battle frame on screen. */
const ProtectionStatus = ({ live }: { live: ReturnedBattle }) => {
  const presented = useAtomValue(combatPresentedBattleAtom);
  const battle = presented?.id === live.id ? presented : live;
  const protection = battle.extraState.protection;
  if (!protection) return null;
  const allies = battle.usersState.filter((u) => protection.allyIds.includes(u.userId));
  return (
    <div
      role="status"
      className="bg-card text-card-foreground mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm"
    >
      <strong className="flex items-center gap-1">
        <Shield className="h-4 w-4" />
        Protect
      </strong>
      {allies.map((ally) => {
        const sharedName = battle.usersState.some(
          (other) => other.userId !== ally.userId && other.username === ally.username,
        );
        const hp =
          ally.curHealth > 0 && ally.curHealth < 1 ? "<1" : Math.round(ally.curHealth);
        return (
          <span key={ally.userId}>
            {ally.username}
            {sharedName && ` (${arenaTileName(ally.longitude, ally.latitude)})`} · {hp}{" "}
            HP
          </span>
        );
      })}
      <span className="ml-auto">
        Wave {battle.extraState.encounter?.wave ?? 1}/{protection.waves} ·{" "}
        {protection.survivalRounds
          ? `Survive round ${Math.min(battle.round, protection.survivalRounds)}/${protection.survivalRounds}`
          : "Defeat all attackers"}
      </span>
    </div>
  );
};
