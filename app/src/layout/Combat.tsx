import type { Grid } from "honeycomb-grid";
import { useAtom, useSetAtom } from "jotai";
import type React from "react";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { combatProfilePatch, getCombatInventoryUpdate } from "@/deltas/combat";
import {
  AutoBattleTypes,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_STARTER_QUEST_ID,
} from "@/drizzle/constants";
import { useCharacterModelSources } from "@/hooks/characterModels";
import {
  type CombatPreferences,
  useBattleMaps,
  useCombatUpdates,
} from "@/hooks/combat";
import { useGameScene } from "@/hooks/game-scene";
import { useLocalStorage } from "@/hooks/localstorage";
import { useTutorialStep } from "@/hooks/tutorial";
import { useBattlefieldInset } from "@/hooks/useBattlefieldInset";
import { useCombatInspection } from "@/hooks/useCombatInspection";
import { useCombatLesson } from "@/hooks/useCombatLesson";
import { useCombatResultHold } from "@/hooks/useCombatResultHold";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { usePageActive } from "@/hooks/usePageActive";
import { useSectorCacheUpdate } from "@/hooks/useSectorCacheUpdate";
import { useTutorialSky } from "@/hooks/useTutorialSky";
import { CombatAggro } from "@/layout/CombatAggro";
import { CombatLoading } from "@/layout/CombatLoading";
import { CombatLobby } from "@/layout/CombatLobby";
import { type CombatReachMiss, CombatReachNotice } from "@/layout/CombatReachNotice";
import { CombatResourceBars } from "@/layout/CombatResourceBars";
import { CombatResultScreen } from "@/layout/CombatResultScreen";
import { QuestUpdateModal } from "@/layout/Logbook";
import { MapAnchored } from "@/layout/map/MapAnchored";
import { VisualizeEffects, VisualizeGroundEffects } from "@/layout/VisualizeEffects";
import WebGlError from "@/layout/WebGLError";
import { getAudioPreference } from "@/libs/audioPreferences";
import {
  availableUserActions,
  calcActiveUser,
  getActionSelectionId,
} from "@/libs/combat/actions";
import { getAggroDisplay } from "@/libs/combat/aggroDisplay";
import { findAwayDefender } from "@/libs/combat/awayTakeover";
import { shouldInvalidateEndedBattleCaches } from "@/libs/combat/battleMaps";
import { COMBAT_LOBBY_SECONDS, COMBAT_SECONDS } from "@/libs/combat/constants";
import { isLiveDisplayEffect } from "@/libs/combat/fighterEffects";
import { isBattleHotkeyBlocked } from "@/libs/combat/hotkeys";
import { stillInBattle } from "@/libs/combat/inBattle";
import { inspectsBattlefieldTap } from "@/libs/combat/inspection";
import { replayFieldBattle } from "@/libs/combat/replayView";
import {
  actionAimsAtFighter,
  getReachMiss,
  validateActionTarget,
} from "@/libs/combat/targetValidation";
import { getTurnControl, resolveControlledActorId } from "@/libs/combat/turn";
import { getTutorialCombatTile } from "@/libs/combat/tutorialTile";
import type { BattleState, CombatAction, ReturnedBattle } from "@/libs/combat/types";
import { isBattleInLobby } from "@/libs/combat/util";
import type { TerrainHex } from "@/libs/hexgrid";
import { LIGHT_LAYOUT_STORAGE_KEY } from "@/libs/layoutPreference";
import { createMapAnchors, TILE_HEX_BOX } from "@/libs/mapAnchors";
import { haptics } from "@/libs/native";
import { isVillageAssignment } from "@/libs/quest/missionEncounter";
import { findConsecutiveQuestId } from "@/libs/questRun";
import type {
  CombatHover,
  CombatPresented,
  CombatSceneSnapshot,
} from "@/libs/rendering/scenes/combat";
import { createWorldCombatScene } from "@/libs/rendering/world3d/combat";
import { showMutationToast } from "@/libs/toast";
import {
  announceTutorialLayout,
  isGeninExamVictory,
  isTrialsRescue,
  TUTORIAL_COMBAT_TILE_ID,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { UserWithRelations } from "@/routers/profile";
import { playPreloadedAudio, preloadAudioBuffers, savedSfxVolume } from "@/utils/audio";
import { secondsFromNow } from "@/utils/time";
import {
  combatActionIdAtom,
  combatPendingActionAtom,
  combatPresentedBattleAtom,
  combatPresentedLogVersionAtom,
  useRequiredUserDataSelector,
  userBattleAtom,
} from "@/utils/UserContext";

/** Autonomous requests stay inside the 60-per-minute limit that fines players. */
const AUTONOMOUS_ACTION_MS = 1100;
/** Replays finish between ticks, so the next autonomous action follows them promptly. */
const DRIVER_TICK_MS = 200;
const BATTLE_CHECK_MS = 1000;

export type CombatHandle = {
  endTurn: () => void;
  resetCamera: () => void;
  setCameraTurn: (direction: number) => void;
};

interface CombatProps {
  ref?: React.Ref<CombatHandle>;
  presentationTopInset?: number;
  actionInset?: number;
  fillViewport?: boolean;
  action?: CombatAction | undefined;
  battleState: BattleState;
  userId: string;
  setBattleState: React.Dispatch<React.SetStateAction<BattleState | undefined>>;
  config: CombatPreferences;
  /** Key that ends the turn; follows the player's hotkey for End Turn. */
  endTurnKey?: string;
  /** Arena retries are owned by the page so layout remounts retain paid actions. */
  arenaActions?: React.ReactNode;
}

/** Coordinate battle controls and snapshots with the owned battlefield renderer. */
const Combat: React.FC<CombatProps> = (props) => {
  // Destructure props
  const { ref, battleState, setBattleState, config } = props;
  const { heldResultVersion, setHeldResultVersion, onResultPresented, skipResultHold } =
    useCombatResultHold(battleState.battle?.id);
  /** Settled outcome; everything that acts on the battle reads this, not the display. */
  const settledResult = battleState.result;
  /** The result screen, once the field has replayed the action that decided the battle. */
  const result = heldResultVersion === undefined ? settledResult : null;
  const hasScene = !!battleState.battle && !result;
  const utils = api.useUtils();

  // State
  const [questUpdate, setQuestUpdate] = useState<{
    battleId: string;
    questId: string;
  } | null>(null);

  // Hover tooltip state for effects (can include both user and ground effects)
  const [hoveredEffect, setHoveredEffect] = useState<CombatHover | null>(null);
  const [aggroTarget, setAggroTarget] = useState<CombatHover | null>(null);
  const { controlRef: resourceRef, inset: bottomInset } = useBattlefieldInset("bottom");
  const hoverTooltipRef = useRef<HTMLDivElement | null>(null);

  // Light layout preference state
  const [lightLayout] = useLocalStorage<boolean>(LIGHT_LAYOUT_STORAGE_KEY, false);

  // References which shouldn't update
  const isPageActive = usePageActive();
  const wasPageActiveRef = useRef(true);
  const lastActionsRef = useRef<Date[]>([]);
  const lastAutonomousActionRef = useRef(0);
  const fieldFailedRef = useRef(false);
  const lastBattleCheckRef = useRef(0);
  const actionInFlightRef = useRef(false);
  const battleRef = useRef<ReturnedBattle | null | undefined>(battleState.battle);
  const actionRef = useRef<CombatAction | undefined>(props.action);
  const userIdRef = useRef<string>(props.userId);
  const precomputedActionsRef = useRef<CombatAction[]>([]);
  const resultRef = useRef(settledResult);
  const mountRef = useRef<HTMLDivElement | null>(null);
  // Read by the document key listener, which only re-registers on [suid, timeDiff].
  const endTurnKeyRef = useRef(props.endTurnKey ?? "");
  useEffect(() => {
    endTurnKeyRef.current = props.endTurnKey ?? "";
  }, [props.endTurnKey]);
  const gridRef = useRef<Grid<TerrainHex> | null>(null);
  const battleId = battleState.battle?.id;

  // getUser / travel / raid invalidation after a result must run once per
  // ended battle, not on every later props identity change while result is set.
  const endedBattleInvalidationRef = useRef<string | null>(null);
  const completionRevisionRef = useRef<{
    battleId: string;
    revision: number | undefined;
    inventory?: ReturnType<typeof prepareInventoryUpdate>;
    sector?: ReturnType<typeof prepareSectorUpdate>;
  } | null>(null);

  // Tutorial step
  const { currentStep, handleNextStepAsync, completeTutorialAction, combatTarget } =
    useTutorialStep();
  // Overlays held over the field's tiles, such as the hex a guided turn marks.
  const [fieldAnchors] = useState(createMapAnchors);
  const [guidedTile, setGuidedTile] = useState<{ col: number; row: number } | null>(
    null,
  );
  // The field's answer to the last tap beyond the selected action's reach.
  const [reachMiss, setReachMiss] = useState<CombatReachMiss>();

  // Mutation protection

  // Data from the DB
  const setBattleAtom = useSetAtom(userBattleAtom);
  const setCombatActionId = useSetAtom(combatActionIdAtom);
  const setPendingAction = useSetAtom(combatPendingActionAtom);
  const setPresentedLogVersion = useSetAtom(combatPresentedLogVersionAtom);
  // Fighter meters follow the field while it replays actions the server already resolved.
  const [presentedBattle, setPresentedBattle] = useAtom(combatPresentedBattleAtom);
  const isPresentingBattle = presentedBattle?.id === battleId;
  const { inspectTapped } = useCombatInspection(
    isPresentingBattle ? presentedBattle : battleState.battle,
    props.userId,
  );
  // A replay ends with its scene; a new one reports nothing until the battle changes.
  useEffect(
    () => () => {
      setPresentedBattle(null);
      setPresentedLogVersion(undefined);
      setPendingAction(undefined);
    },
    [battleId, hasScene, setPresentedBattle, setPresentedLogVersion, setPendingAction],
  );
  const {
    data: userData,
    timeDiff,
    updateUser,
    prepareUserUpdate,
  } = useRequiredUserDataSelector(selectCombatViewer);
  const sky = useTutorialSky(userData, timeDiff);
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const { prepareSectorUpdate, updateSector } = useSectorCacheUpdate(userData?.sector);
  const [isInLobby, setIsInLobby] = useState(
    () => !!battleState.battle && isBattleInLobby(battleState.battle, timeDiff),
  );
  // Departed players and their summons can retain auto flags; only humans still
  // fighting keep optional auto combat active, matching the server's batch gate.
  const hasAutoCombat =
    !!battleState.battle &&
    (AutoBattleTypes.includes(battleState.battle.battleType) ||
      battleState.battle.usersState.some(
        (user) =>
          !user.isAi &&
          !user.isSummon &&
          user.isAutoCombat &&
          !user.leftBattle &&
          stillInBattle(user),
      ));

  const { updateLogs, startAction, settleAction, canDrive, publishBattle } =
    useCombatUpdates(battleState, !settledResult && (isPageActive || hasAutoCombat));
  const suid = userData?.userId;
  // The actor the human drives right now: themselves on their turn, or their
  // piloted summon on the summon's turn. Resolved by page.tsx from the same
  // battle object and handed down, so there is one derivation, not two.
  const controlledActorId = props.userId;
  // Precompute available actions for the actor the human currently controls;
  // recompute when the battle changes or control hands off to/from the summon.
  const precomputedActions = useMemo(() => {
    if (battleState.battle && controlledActorId) {
      return availableUserActions(battleState.battle, controlledActorId);
    }
    return [] as CombatAction[];
  }, [battleState.battle, controlledActorId]);

  // Mirror precomputedActions into a ref so the long-lived interval, click, and
  // highlight handlers (which run outside React render and don't re-register on
  // every version change) read current actions instead of a stale snapshot.
  useEffect(() => {
    precomputedActionsRef.current = precomputedActions;
  }, [precomputedActions]);
  useEffect(() => {
    resultRef.current = settledResult;
  }, [settledResult]);

  // Precompute maps for ground effects, user effects, and user positions
  const battleMaps = useBattleMaps(battleState.battle ?? null);
  const aggro = useMemo(
    () => getAggroDisplay(battleState.battle?.usersState ?? []),
    [battleState.battle],
  );

  // Clicking a character pins its aggro; hover and long-press still inspect effects.
  const showAggro = !!(
    config.showAggro &&
    aggroTarget?.userId &&
    aggro.has(aggroTarget.userId)
  );
  const detailsTarget = showAggro ? aggroTarget : hoveredEffect;
  const detailsEffects = useMemo(() => {
    if (!detailsTarget) return null;

    // Visual tags only decorate the tile, so they have no row, as in the fighter list.
    const groundEffects = (
      battleMaps.groundEffectsByTile.get(detailsTarget.tileKey) ?? []
    ).filter((effect) => effect.type !== "visual" && isLiveDisplayEffect(effect));
    const userEffects = detailsTarget.userId
      ? (battleMaps.userEffectsByUserId
          .get(detailsTarget.userId)
          ?.filter(isLiveDisplayEffect) ?? [])
      : [];

    const diffuseDamage = battleState.battle?.usersState.find(
      (user) => user.userId === detailsTarget.userId,
    )?.diffuseDamage;
    if (
      groundEffects.length === 0 &&
      userEffects.length === 0 &&
      !diffuseDamage?.length &&
      !showAggro
    )
      return null;

    return {
      groundEffects,
      userEffects,
      diffuseDamage,
      userId: detailsTarget.userId,
    };
  }, [detailsTarget, battleMaps, battleState.battle, showAggro]);

  useLayoutEffect(() => {
    const tooltip = hoverTooltipRef.current;
    if (!tooltip || !detailsTarget) return;
    const { width, height } = tooltip.getBoundingClientRect();
    const { x, y } = detailsTarget.position;
    const field = mountRef.current?.getBoundingClientRect();
    const rightEdge = window.innerWidth - width - 8;
    const bottomEdge = window.innerHeight - height - 8;
    let left = x + 15 <= rightEdge ? x + 15 : x - width - 15;
    let top = y - height - 10 >= 8 ? y - height - 10 : y + 15;
    // Keep neighboring fighters visible. Use the nearest free margin before
    // falling back to the pointer in a fullscreen or tightly cropped field.
    if (field && field.width > 0) {
      const roomLeft = field.left >= width + 16;
      const roomRight = field.right + 8 <= rightEdge;
      if (roomLeft || roomRight) {
        left =
          roomLeft && (!roomRight || x < field.left + field.width / 2)
            ? field.left - width - 8
            : field.right + 8;
      } else if (field.top >= height + 16) top = field.top - height - 8;
      else if (field.bottom + 8 <= bottomEdge) top = field.bottom + 8;
    }
    tooltip.style.left = `${Math.max(8, Math.min(left, rightEdge))}px`;
    tooltip.style.top = `${Math.max(8, Math.min(top, bottomEdge))}px`;
  }, [detailsTarget, detailsEffects]);

  const lastHoverKeyRef = useRef<string | null>(null);
  // Touch effects use a held gesture so their tooltip cannot intercept a quick
  // action tap. Aggro inspection is selected independently on pointer release.
  const isTouchInputRef = useRef(false);
  const touchDetailsOpenRef = useRef(false);
  const touchDetailsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickUntilRef = useRef(0);

  // Asset IDs to fetch
  const textureAssets = battleState.battle?.extraState.textureAssets || [];
  const sfxAssets = battleState.battle?.extraState.sfxAssets || [];
  const allAssets = [...textureAssets, ...sfxAssets];

  // Query data
  const {
    data: gameAssets,
    isPlaceholderData: hasPreviousGameAssets,
    isError: hasGameAssetsError,
    isFetching: isFetchingGameAssets,
    refetch: refetchGameAssets,
  } = api.misc.getAllGameAssetNames.useQuery(
    { ids: allAssets },
    { enabled: !!battleState.battle, placeholderData: (previous) => previous },
  );
  const hasGameAssets = gameAssets !== undefined;
  // Effects wait for their asset names; the field itself draws without them.
  const gameAssetsRef = useRef({
    assets: gameAssets ?? [],
    requestedIds: new Set(gameAssets && !hasPreviousGameAssets ? allAssets : []),
  });
  useEffect(() => {
    if (gameAssets && !hasPreviousGameAssets) {
      gameAssetsRef.current = { assets: gameAssets, requestedIds: new Set(allAssets) };
    }
  }, [gameAssets, hasPreviousGameAssets, allAssets]);

  // Preload combat-related SFX (AudioBuffers via Web Audio API) once assets list is ready
  useEffect(() => {
    if (!gameAssets || gameAssets.length === 0) return;
    const sfxIds = battleRef.current?.extraState.sfxAssets || [];
    if (!sfxIds || sfxIds.length === 0) return;
    const urls = gameAssets
      .filter((a) => sfxIds.includes(a.id))
      .map((a) => a.url)
      .filter(Boolean);
    void preloadAudioBuffers(urls);
  }, [battleState.battle?.id, battleState.battle?.version, gameAssets]);

  // Settlement marks the player as having left before the final strike lands.
  // Only the field replays that strike with the participants still in place.
  const fieldBattle = useMemo(
    () =>
      battleState.battle && settledResult && settledResult.outcome !== "Fled"
        ? replayFieldBattle(battleState.battle)
        : battleState.battle,
    [battleState.battle, settledResult],
  );
  // Scene callbacks and its snapshot follow each committed render through these refs.
  const sceneSnapshot = useRef<CombatSceneSnapshot | null>(null);
  const combatCallbacks = useRef({
    onTap: (_tile: TerrainHex | undefined, _character?: CombatHover) => {},
    onPresent: (_presented: CombatPresented) => {},
  });
  const sources = useCharacterModelSources();
  const combat = useGameScene(
    "combat",
    mountRef,
    async (mount, signal, onError) =>
      createWorldCombatScene({
        fittedFighters: "live",
        fillViewport: props.fillViewport,
        sources,
        mount,
        signal,
        onError,
        lightLayout,
        initialZoom: null,
        anchors: fieldAnchors,
        getSnapshot: () => {
          const snapshot = sceneSnapshot.current;
          if (!snapshot) throw new Error("Battlefield snapshot unavailable");
          return {
            ...snapshot,
            weatherTime: Date.now() - snapshot.timeDiff,
            assets: gameAssetsRef.current.assets,
            requestedIds: gameAssetsRef.current.requestedIds,
            inspect: !isTouchInputRef.current || touchDetailsOpenRef.current,
          };
        },
        onTap: (tile, character) => combatCallbacks.current.onTap(tile, character),
        onPresent: (presented) => combatCallbacks.current.onPresent(presented),
        play: (url, volume) => {
          void playPreloadedAudio(url, volume);
        },
        onHover: (hover) => {
          const key = hover ? `${hover.tileKey}-${hover.userId ?? ""}` : null;
          if (key !== lastHoverKeyRef.current) {
            lastHoverKeyRef.current = key;
            setHoveredEffect(hover);
          }
        },
      }),
    `${battleId}:${lightLayout}:${!!props.fillViewport}`,
    hasScene,
  );
  const webglError = combat.error;

  // Convenience method for helping people to not move too fast
  const canPerformAction = () => {
    const minuteAgo = secondsFromNow(-60);
    const newActions = lastActionsRef.current.filter((a) => a > minuteAgo);
    newActions.push(new Date());
    if (newActions.length < 55) {
      lastActionsRef.current = newActions;
      return true;
    } else {
      document.body.style.cursor = "default";
      showMutationToast({
        success: false,
        message: "You are acting very fast. Much faster and you will be penalized.",
      });
      return false;
    }
  };

  // User Action
  const { mutate: mutateAction, isPending } = api.combat.performAction.useMutation({
    onMutate: () => {
      document.body.style.cursor = "wait";
      setBattleState({ battle: battleRef.current, result: null, isPending: true });
      return {
        revision: prepareUserUpdate(),
        inventory: prepareInventoryUpdate(),
        sector: prepareSectorUpdate(),
      };
    },
    onSettled: (data, error, variables) => {
      document.body.style.cursor = "default";
      settleAction(
        variables.battleId,
        {
          battle: data?.updateClient ? data.battleUpdate : undefined,
          result: data?.result,
        },
        !!error || (!!data?.updateClient && !data.battleUpdate),
      );
    },
    onError: (error, input) => {
      actionInFlightRef.current = false;
      setPendingAction(undefined);
      setBattleState((current) =>
        current?.result
          ? { ...current, isPending: false }
          : { battle: battleRef.current, result: null, isPending: false },
      );
      // Manual actions need retry guidance; the actionless AI driver retries itself.
      if (input.actionId && error.data?.code === "TOO_MANY_REQUESTS") {
        showMutationToast({ success: false, message: error.message });
      }
    },
    onSuccess: async (data, variables, context) => {
      actionInFlightRef.current = false;
      // A resolved action keeps its slot until the field reaches its log entry.
      if (!data.updateClient || !data.battleUpdate || !combat.scene.current)
        setPendingAction(undefined);
      // A peer can finish while this tab still awaits an earlier action response.
      if (resultRef.current) {
        setBattleState((current) =>
          current ? { ...current, isPending: false } : current,
        );
        return;
      }
      if (data.result && data.battleUpdate) {
        completionRevisionRef.current = { battleId: data.battleUpdate.id, ...context };
        if (data.updateClient && combat.scene.current)
          setHeldResultVersion(data.battleUpdate.version);
      }
      // Clear the selected action only when control actually hands off to (or
      // away from) another actor — e.g. to/from a piloted summon. On the
      // player's own consecutive actions the controlled actor is unchanged, so
      // the highlight persists and the same jutsu/item can be chained across AP
      // spends. No-op responses (e.g. "Not your
      // turn") omit battleUpdate and so never clear it. Reset here in onSuccess
      // rather than a useEffect (React Compiler lints the effect form).
      if (data.updateClient && data.battleUpdate) {
        const prevControlled = resolveControlledActorId(battleRef.current, suid);
        const nextControlled = resolveControlledActorId(data.battleUpdate, suid);
        if (prevControlled !== nextControlled) {
          setCombatActionId(undefined);
        } else if (
          variables.actionId === "move" &&
          data.battleUpdate.round !== battleRef.current?.round
        ) {
          // A move that spends the round's last AP ends the turn, so the new round
          // opens with a choice rather than a move.
          setCombatActionId((current) => (current === "move" ? undefined : current));
        }
      }
      // Physical feedback for the two moments worth feeling: an action landing, and the
      // battle ending. Both no-op on the web and when the player has haptics off, so
      // there is nothing to branch on here.
      if (data.result) {
        void haptics.notify(data.result.outcome === "Won" ? "SUCCESS" : "ERROR");
      } else if (data.updateClient && data.battleUpdate && data.logEntries?.length) {
        void haptics.impact("LIGHT");
      }
      // Notifications (if any)
      if (data.notification) {
        showMutationToast({ success: false, message: data.notification });
      }
      if (!data.battleUpdate) {
        setBattleState((current) =>
          current?.result
            ? { ...current, isPending: false }
            : { battle: battleRef.current, result: null, isPending: false },
        );
        return;
      }
      if (data.updateClient) {
        // Display committed outcomes before history recovery or tutorial navigation can suspend this handler.
        battleRef.current = data.battleUpdate;
        setBattleState({
          battle: data.battleUpdate,
          result: data.result,
          isPending: false,
        });
        setBattleAtom(data.battleUpdate);
        publishBattle({
          battle: data.battleUpdate,
          result: data.result,
          logEntries: data.logEntries,
        });
      }
      // Battle-end notices (quest progress, equipment, shrines) are read on the result
      // screen, after the fight has played out.
      // Check for quest updates
      // The tutorial claims its own quest rewards from the assistant panel
      if (data.updatedQuestIds?.length && !isTutorialActive(userData)) {
        // Lemu hands out the ridge reward on the map. Opening the next
        // dialog here would cover the result and skip the rescue scene.
        const rescuedPup = isTrialsRescue(data.battleUpdate, data.result?.outcome);
        const passedExam = isGeninExamVictory(
          data.battleUpdate,
          data.result?.outcome,
          data.updatedQuestIds,
        );
        const questId = findConsecutiveQuestId(
          userData?.userQuests.filter(
            ({ quest }) =>
              !isVillageAssignment(quest, userData) &&
              !(rescuedPup && quest.id === TUTORIAL_STARTER_QUEST_ID) &&
              !(passedExam && quest.id === TUTORIAL_GENIN_EXAM_QUEST_ID),
          ),
          data.updatedQuestIds,
        );
        if (questId) setQuestUpdate({ battleId: data.battleUpdate.id, questId });
      }
      // Reuse the same committed-delta path as PvP websocket observers.
      if (data.logEntries && data.battleUpdate) {
        await updateLogs(
          data.battleUpdate.id,
          data.battleUpdate.version,
          data.logEntries,
          !!data.result,
        );
      }
      // Check if tutorial should progress: the player's own action (the AI driver sends
      // none) is acting in the fight, and its outcome ends the fight's lesson.
      if (battleRef.current?.extraState.combatLesson) return;
      if (!data.result && variables.actionId) {
        await completeTutorialAction("combatAction");
      } else if (data.result) {
        if (currentStep?.onCombatWin && data.result?.outcome === "Won") {
          await handleNextStepAsync(currentStep.onCombatWin);
        } else if (currentStep?.onCombatLoss && data.result?.outcome !== "Won") {
          await handleNextStepAsync(currentStep.onCombatLoss);
        }
      }
    },
  });

  const performAction = (input: RouterInputs["combat"]["performAction"]) => {
    // Reserve synchronously for keyboard, pointer and automatic submissions.
    if (!startAction(input.battleId)) return;
    actionInFlightRef.current = true;
    const action = precomputedActionsRef.current.find(
      ({ id, userItemId }) => id === input.actionId && userItemId === input.userItemId,
    );
    setPendingAction(
      action && input.version !== undefined
        ? {
            battleId: input.battleId,
            version: input.version,
            userId: userIdRef.current,
            name: action.name,
            image: action.image,
            cost: action.actionCostPerc,
          }
        : undefined,
    );
    mutateAction(input);
  };

  /** Buttons and hotkeys submit the same current, manually controlled actor. */
  const endTurn = () => {
    const battle = battleRef.current;
    if (
      !battle ||
      !suid ||
      resultRef.current ||
      actionInFlightRef.current ||
      document.body.style.cursor === "wait" ||
      isBattleInLobby(battle, timeDiff) ||
      combat.scene.current?.isPresenting()
    )
      return;
    const { actor } = calcActiveUser(battle, suid, timeDiff, {
      precomputedUserId: userIdRef.current,
      precomputedActions: precomputedActionsRef.current,
    });
    if (!getTurnControl(actor, suid, battle).isUserTurn || !canPerformAction()) return;
    performAction({
      battleId: battle.id,
      version: battle.version,
      actionId: "wait",
      longitude: actor.longitude,
      latitude: actor.latitude,
    });
  };
  useImperativeHandle(ref, () => ({
    endTurn,
    resetCamera: () => combat.scene.current?.resetCamera(),
    setCameraTurn: (direction) => combat.scene.current?.setCameraTurn(direction),
  }));

  // Handle key-presses
  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (isBattleHotkeyBlocked(event)) return;
    if (event.key === "Escape") {
      setAggroTarget(null);
      return;
    }
    // Modifier chords belong to the browser or OS; a held key ends one turn.
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (event.key.toLowerCase() === endTurnKeyRef.current) endTurn();
  };
  // Re-register on [suid, timeDiff] (mirrors the auto-drive interval) so the
  // handler never reads a stale session id or clock offset — including the case
  // where suid is still undefined at mount and resolves later. Battle data stays
  // live via battleRef.current, and the actor is recomputed from
  // battle.activeUserId, so no render-scope state is captured.
  useEffect(() => {
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => {
      document.removeEventListener("keydown", onDocumentKeyDown);
    };
  }, [suid, timeDiff]);

  const dismissHoverDetails = () => {
    lastHoverKeyRef.current = null;
    setHoveredEffect(null);
  };
  const clearTouchDetailsTimer = () => {
    if (touchDetailsTimerRef.current) clearTimeout(touchDetailsTimerRef.current);
    touchDetailsTimerRef.current = null;
  };
  // Real mouse/pen pointers restore hover-driven details.
  const onDocumentPointerMove = (event: PointerEvent) => {
    if (event.pointerType !== "touch") isTouchInputRef.current = false;
  };
  // Releasing a long-press closes the details and swallows its trailing click.
  const onDocumentTouchEnd = () => {
    clearTouchDetailsTimer();
    if (touchDetailsOpenRef.current && lastHoverKeyRef.current) {
      suppressClickUntilRef.current = Date.now() + 600;
    }
    touchDetailsOpenRef.current = false;
    lastHoverKeyRef.current = null;
    setHoveredEffect(null);
  };
  // Long presses inspect effects without submitting a combat action.
  const onDocumentTouchStart = (event: TouchEvent) => {
    isTouchInputRef.current = true;
    touchDetailsOpenRef.current = false;
    clearTouchDetailsTimer();
    if (event.touches.length === 1) {
      touchDetailsTimerRef.current = setTimeout(() => {
        touchDetailsOpenRef.current = true;
      }, 400);
    }
  };

  // Keep held rewards paused; refresh battle data only when the page resumes.
  useEffect(() => {
    const wasActive = wasPageActiveRef.current;
    wasPageActiveRef.current = isPageActive;
    combat.scene.current?.refresh();
    if (!isPageActive || wasActive || result) return;
    void utils.combat.getBattle.invalidate();
  }, [isPageActive, result, utils]);

  // Hidden manual battles catch up on resume; keep driving auto combat in the
  // background so AI actions and idle opponent timeouts can still advance it.
  useEffect(() => {
    if (!isPageActive && !hasAutoCombat) return;
    const interval = setInterval(() => {
      if (
        suid &&
        battleRef.current &&
        userIdRef.current &&
        !isPending &&
        !settledResult &&
        canDrive() &&
        // Each action plays out before the next is requested, which keeps a response's
        // replay ahead of the next one rather than racing it.
        !combat.scene.current?.isPresenting()
      ) {
        const now = Date.now();
        const { actor, changedActor, puppetPhaseExpired, isUntimedTurn } =
          calcActiveUser(battleRef.current, suid, timeDiff, {
            precomputedUserId: controlledActorId,
            precomputedActions: precomputedActionsRef.current,
          });
        // Scenario 1: a pure AI's turn -> auto-act. Gate on the SAME predicate the
        // server authorizes with (getTurnControl.isAITurn = isAi && !isPiloted), so
        // we never auto-fire for a piloted summon or human-controlled puppet — mine
        // or another player's. Otherwise every non-controller observer would spam
        // performAction once a second and the server would reject each with "Not your turn".
        // Never auto-fire while the battle lobby is still counting down: the
        // server rejects early actions ("Battle has not started yet"), so
        // firing would only spam error toasts. A player on auto combat can win
        // initiative in a PvP lobby battle.
        const inLobby = isBattleInLobby(battleRef.current, timeDiff);
        const { isAITurn } = getTurnControl(actor, suid, battleRef.current);
        // Spectators follow the battle's channel; only its fighters drive its AI turns.
        const isFighter = battleRef.current.usersState.some(
          (user) => user.controllerId === suid,
        );
        if (isAITurn && isFighter && !isPending && !inLobby) {
          // Nothing resolves until a visible field can show it. Hidden pages and
          // fields that cannot load still advance, or the battle would wait forever.
          if (isPageActive && !combat.scene.current && !fieldFailedRef.current) return;
          if (now - lastAutonomousActionRef.current < AUTONOMOUS_ACTION_MS) return;
          lastAutonomousActionRef.current = now;
          // getBattle must tick an idle defender's effects before the next AI can act.
          // Keep the turn clock intact and join any pending poll until it settles.
          if (
            changedActor &&
            battleRef.current.extraState.protection &&
            battleRef.current.updatedAt <= battleRef.current.roundStartAt
          ) {
            void utils.combat.getBattle.invalidate(
              { battleId: battleRef.current.id },
              undefined,
              { cancelRefetch: false },
            );
          } else if (canPerformAction()) {
            performAction({
              battleId: battleRef.current.id,
              version: battleRef.current.version,
            });
          }
        } else if (now - lastBattleCheckRef.current >= BATTLE_CHECK_MS) {
          lastBattleCheckRef.current = now;
          // Untimed tutorial turns need no timeout read; handoffs still reconcile.
          const updatePassed =
            Date.now() - timeDiff - battleRef.current.roundStartAt.getTime();
          const createPassed =
            Date.now() - timeDiff - battleRef.current.createdAt.getTime();
          const check1 = updatePassed > COMBAT_SECONDS * 1000;
          const check2 = createPassed > (COMBAT_LOBBY_SECONDS + COMBAT_SECONDS) * 1000;
          if (
            (!isUntimedTurn && check1 && check2) ||
            changedActor ||
            puppetPhaseExpired
          ) {
            battleRef.current.roundStartAt = new Date();
            void utils.combat.getBattle.invalidate();
          } else if (
            isFighter &&
            findAwayDefender(battleRef.current, Date.now() - timeDiff)
          ) {
            // The server starts the away player's AI on this read; join one already running.
            void utils.combat.getBattle.invalidate(
              { battleId: battleRef.current.id },
              undefined,
              { cancelRefetch: false },
            );
          }
        }
      }
    }, DRIVER_TICK_MS);
    return () => clearInterval(interval);
  }, [
    isPageActive,
    hasAutoCombat,
    isPending,
    timeDiff,
    settledResult,
    suid,
    controlledActorId,
    canDrive,
  ]);

  useEffect(() => {
    actionRef.current = props.action;
    // props.userId IS the controlled actor (page.tsx resolves it), so this keeps
    // the ref following a piloted summon on its turn.
    userIdRef.current = props.userId;
    battleRef.current = props.battleState.battle;
  }, [props.action, props.userId, props.battleState.battle]);

  useEffect(() => {
    const endedBattleId = props.battleState.battle?.id;
    // Held until the screen appears: settling the profile can leave the battle route.
    const hasResult = !!result;
    if (!hasResult) {
      endedBattleInvalidationRef.current = null;
      return;
    }
    if (
      !shouldInvalidateEndedBattleCaches(
        endedBattleInvalidationRef.current,
        endedBattleId,
        hasResult,
      )
    ) {
      return;
    }
    endedBattleInvalidationRef.current = endedBattleId ?? null;
    const profileUpdate = props.battleState.result?.profileUpdate;
    const capturedCompletion =
      completionRevisionRef.current?.battleId === endedBattleId
        ? completionRevisionRef.current
        : null;
    const revision = capturedCompletion
      ? capturedCompletion.revision
      : prepareUserUpdate();
    const reconcileProfile = async () => {
      const inventory = capturedCompletion?.inventory ?? prepareInventoryUpdate();
      const sector = capturedCompletion?.sector ?? prepareSectorUpdate();
      const profileApplied = await updateUser(
        profileUpdate
          ? (current) => combatProfilePatch(current, profileUpdate)
          : undefined,
        { revision, delta: profileUpdate?.userDelta },
      );
      // A recovery read can grant achievement items beyond the combat settlement.
      await Promise.all([
        updateInventory(
          profileApplied
            ? (rows) => getCombatInventoryUpdate(rows, profileUpdate)
            : undefined,
          inventory,
        ),
        // PvP, raids and world encounters can also change opponents and public objectives.
        updateSector(
          profileApplied && props.battleState.battle?.battleType === "ARENA",
          sector,
        ),
      ]);
    };
    void Promise.all([
      reconcileProfile(),
      // Both scoring battle types are public; their frozen competitors stay private.
      ...(["TERRITORY_WAR", "COMBAT"].includes(
        props.battleState.battle?.battleType ?? "",
      )
        ? [
            utils.territoryWar.invalidate(),
            utils.village.invalidate(),
            utils.clan.invalidate(),
          ]
        : []),
      // RAID also covers Cypher bosses. The hunt ID stays private, so refresh
      // cached notices and lobbies on their next visit.
      ...(props.battleState.battle?.battleType === "RAID"
        ? [
            utils.profile.getDashboard.invalidate(),
            utils.raids.getRaidDetails.invalidate(),
            utils.raids.getAvailableRaids.invalidate(),
            utils.raids.getRaidLeaderboard.invalidate(),
            utils.war.getWarCypherNotices.invalidate(undefined, {
              refetchType: "none",
            }),
            utils.war.getObjectiveWarInfo.invalidate(undefined, {
              refetchType: "none",
            }),
          ]
        : []),
    ]);
  }, [result, props.battleState.battle?.id]);

  // Lobby for non-arena battles, letting both oppoenents join
  useEffect(() => {
    if (isInLobby) {
      const interval = setInterval(() => {
        if (battleRef.current && isBattleInLobby(battleRef.current, timeDiff)) {
          setIsInLobby(true);
        } else {
          setIsInLobby(false);
        }
      }, 500);
      return () => clearInterval(interval);
    }
  }, [battleState.battle?.version, timeDiff, isInLobby]);

  const onPresent = ({ battle, logVersion }: CombatPresented) => {
    const caughtUp = logVersion === undefined;
    setPresentedBattle(caughtUp ? null : battle);
    setPresentedLogVersion(logVersion);
    if (caughtUp && !actionInFlightRef.current) setPendingAction(undefined);
    if (caughtUp) onResultPresented(battle.version);
  };
  const onTap = (target: TerrainHex | undefined, character?: CombatHover) => {
    if (touchDetailsOpenRef.current || Date.now() < suppressClickUntilRef.current)
      return;
    // Once the battle is decided, a tap on the field goes on to its result.
    if (resultRef.current) return skipResultHold();
    if (!target || document.body.style.cursor === "wait") return;
    const battle = battleRef.current,
      action = actionRef.current,
      grid = gridRef.current;
    const user = battle?.usersState.find((user) => user.userId === userIdRef.current);
    const check =
      battle && action && grid && user
        ? {
            user,
            battle,
            action,
            grid,
            target,
            timeDiff,
            precomputedUserId: userIdRef.current,
            precomputedActions: precomputedActionsRef.current,
            sessionUserId: suid,
          }
        : undefined;
    const isValid = !!check && validateActionTarget(check).isValid;
    // A tap the action cannot reach says so, at the tile or the fighter it landed on.
    const miss = check && !isValid ? getReachMiss(check, character?.userId) : undefined;
    setReachMiss((shown) =>
      miss && action
        ? {
            ...miss,
            key: (shown?.key ?? 0) + 1,
            tile: character
              ? parseTileKey(character.tileKey)
              : { col: target.col, row: target.row },
            actionName: action.name,
            isMove: action.effects.some((effect) => effect.type === "move"),
          }
        : undefined,
    );
    if (
      character?.userId &&
      inspectsBattlefieldTap(
        battle,
        suid ?? userIdRef.current,
        character.userId,
        // Sprite bounds can cross tiles, so either the pointer or fighter tile can aim.
        isValid || (!!check && actionAimsAtFighter(check, character.userId)),
      )
    )
      inspectTapped(character.userId);
    // A tap that acts leaves the field clear for the result and the next target;
    // any other tap on a fighter pins its aggro.
    const acts = !!battle && !!action && isValid;
    setAggroTarget(
      !acts && config.showAggro && character?.userId && aggro.has(character.userId)
        ? character
        : null,
    );
    if (acts) dismissHoverDetails();
    if (!battle || !action || !isValid || !canPerformAction()) return;
    document.body.style.cursor = "wait";
    performAction({
      battleId: battle.id,
      version: battle.version,
      actionId: action.id,
      userItemId: action.userItemId,
      longitude: target.col,
      latitude: target.row,
    });
  };
  // Layout effects run before the scene's factory and frame callbacks read this render's values.
  useLayoutEffect(() => {
    combatCallbacks.current = { onTap, onPresent };
    fieldFailedRef.current = webglError || hasGameAssetsError;
    sceneSnapshot.current = fieldBattle
      ? {
          battle: fieldBattle,
          presentationTopInset: props.presentationTopInset,
          presentationBottomInset: (props.actionInset ?? 0) + bottomInset || undefined,
          action: settledResult ? undefined : props.action,
          guidedTile,
          settled: !!settledResult,
          actions: precomputedActions,
          userId: props.userId,
          viewer: userData,
          aggro: config.showAggro ? aggro : undefined,
          timeDiff,
          cycleEnabled: true,
          sky,
          assets: gameAssetsRef.current.assets,
          requestedIds: gameAssetsRef.current.requestedIds,
          active: isPageActive && !result,
          sound: getAudioPreference("sfxOn", userData?.sfxOn),
          volume: savedSfxVolume(),
          showGridNumbers: config.showGridNumbers,
          showHexOutlines: config.showHexOutlines,
          inspect: !isTouchInputRef.current || touchDetailsOpenRef.current,
        }
      : null;
  });
  // The tile a guided turn marks, worked out on the field's own grid once it is drawn.
  const lessonTile = useCombatLesson(
    settledResult ? null : battleState.battle,
    props.userId,
    precomputedActions,
    props.action?.id,
  );
  const tileTarget = battleState.battle?.extraState.combatLesson
    ? lessonTile
    : combatTarget;
  const targetReason = tileTarget?.reason;
  const targetActionId = tileTarget?.actionId;
  const guidedBattle = targetReason ? battleState.battle : undefined;
  const guidedAction = targetActionId
    ? (precomputedActions.find((entry) => entry.id === targetActionId) ?? props.action)
    : undefined;
  useEffect(() => {
    const grid = combat.isReady ? combat.scene.current?.grid : undefined;
    const next =
      targetReason && guidedBattle && grid
        ? getTutorialCombatTile({
            battle: guidedBattle,
            userId: props.userId,
            reason: targetReason,
            action: guidedAction,
            actions: precomputedActions,
            grid,
            timeDiff,
          })
        : null;
    setGuidedTile((previous) => (isSameTile(previous, next) ? previous : next));
  }, [
    combat.isReady,
    combat.scene,
    targetReason,
    guidedBattle,
    guidedAction,
    precomputedActions,
    props.userId,
    timeDiff,
  ]);
  useEffect(() => {
    gridRef.current = combat.scene.current?.grid ?? null;
    const mount = mountRef.current;
    if (!combat.isReady || !mount) return;
    // Any press closes a pinned aggro card; a press outside the field (the action bar,
    // the page) also closes effect details a touch or a resting pointer left open.
    const dismissDetails = (event: PointerEvent) => {
      setAggroTarget(null);
      if (!(event.target instanceof Node && mount.contains(event.target)))
        dismissHoverDetails();
    };
    document.addEventListener("pointerdown", dismissDetails, {
      capture: true,
      passive: true,
    });
    mount.addEventListener("touchstart", onDocumentTouchStart, { passive: true });
    mount.addEventListener("touchend", onDocumentTouchEnd, { passive: true });
    mount.addEventListener("touchcancel", onDocumentTouchEnd, { passive: true });
    mount.addEventListener("pointermove", onDocumentPointerMove, { passive: true });
    return () => {
      clearTouchDetailsTimer();
      document.removeEventListener("pointerdown", dismissDetails, { capture: true });
      mount.removeEventListener("touchstart", onDocumentTouchStart);
      mount.removeEventListener("touchend", onDocumentTouchEnd);
      mount.removeEventListener("touchcancel", onDocumentTouchEnd);
      mount.removeEventListener("pointermove", onDocumentPointerMove);
    };
  }, [combat.isReady]);
  useEffect(() => {
    combat.scene.current?.refresh();
  }, [
    battleState.battle,
    settledResult,
    props.action,
    props.userId,
    props.presentationTopInset,
    bottomInset,
    gameAssets,
    userData,
    isPageActive,
    config,
    combat.isReady,
  ]);
  // Choosing another action starts aiming afresh, so earlier details make way for it.
  const selectedActionId = props.action
    ? getActionSelectionId(props.action)
    : undefined;
  useEffect(() => {
    dismissHoverDetails();
    setAggroTarget(null);
    setReachMiss(undefined);
  }, [battleId, settledResult, config.showAggro, selectedActionId]);
  // The answer to a tap out of reach fades once read, and when the field moves on.
  useEffect(() => {
    if (!reachMiss) return;
    const timer = setTimeout(() => setReachMiss(undefined), REACH_MISS_MS);
    return () => clearTimeout(timer);
  }, [reachMiss]);
  const battleVersion = battleState.battle?.version;
  useEffect(() => {
    setReachMiss(undefined);
  }, [battleVersion]);

  // Clear hover state on mouse leave from combat area
  useEffect(() => {
    const sceneRef = mountRef.current;
    if (!sceneRef) return;

    const handleMouseLeave = () => {
      setHoveredEffect(null);
      setAggroTarget(null);
    };

    sceneRef.addEventListener("mouseleave", handleMouseLeave);
    return () => {
      sceneRef.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, []);

  return (
    <>
      {/* The field stays lit around a tile a lesson marks on it. */}
      <div
        className={props.fillViewport ? "absolute inset-0" : "relative"}
        data-spotlight-scene
        hidden={!!result}
      >
        <div
          className={props.fillViewport ? "h-full" : undefined}
          id="tutorial-combat-field"
          ref={mountRef}
          hidden={!!result}
        ></div>
        <MapAnchored
          anchors={fieldAnchors}
          anchor={
            guidedTile && {
              kind: "tile",
              sector: 0,
              x: guidedTile.col,
              y: guidedTile.row,
            }
          }
          box={TILE_HEX_BOX}
          shape="hex"
          pin={
            targetReason === "move" || targetReason === "retreat"
              ? undefined
              : GUIDED_TILE_FIGURE
          }
          id={TUTORIAL_COMBAT_TILE_ID}
          onPlaced={announceTutorialLayout}
        />
        {!settledResult && (
          <CombatReachNotice anchors={fieldAnchors} notice={reachMiss} />
        )}
      </div>

      {!result &&
        (!hasGameAssets || !combat.isReady) &&
        !webglError &&
        (hasGameAssetsError ? (
          <div
            className={
              props.fillViewport
                ? "world-glass absolute top-1/2 left-1/2 z-20 -translate-1/2 space-y-2 rounded-lg p-3 text-center"
                : "p-3 text-center"
            }
            role="alert"
          >
            <p>Unable to load battlefield assets.</p>
            <Button
              onClick={() => void refetchGameAssets()}
              disabled={isFetchingGameAssets}
            >
              {isFetchingGameAssets ? "Retrying..." : "Retry"}
            </Button>
          </div>
        ) : (
          <div className="absolute inset-0">
            <CombatLoading explanation="Loading Battlefield" />
          </div>
        ))}

      {!result && !isInLobby && !webglError && battleState.battle && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{ bottom: props.actionInset }}
        >
          <CombatResourceBars
            ref={resourceRef}
            battle={presentedBattle ?? battleState.battle}
            userId={controlledActorId}
            sessionUserId={suid}
            visibility={
              props.fillViewport &&
              controlledActorId === suid &&
              config.resourceBarsVisibility === "mobile-only"
                ? "off"
                : config.resourceBarsVisibility
            }
          />
        </div>
      )}

      {/* Viewport coordinates must clear translated battle dialogs and the z-50 drawers. */}
      {!settledResult &&
        detailsTarget &&
        detailsEffects &&
        createPortal(
          <div
            role="tooltip"
            data-battle-focus-layer
            ref={hoverTooltipRef}
            className="pointer-events-none fixed z-[51] flex max-h-[calc(100dvh-1rem)] w-64 max-w-[calc(100vw-1rem)] flex-col gap-3 overflow-y-auto rounded-lg bg-black/90 p-3 text-white shadow-xl"
          >
            {showAggro && detailsEffects.userId && (
              <CombatAggro aggro={aggro} userId={detailsEffects.userId} />
            )}
            {detailsEffects.userId && (
              <VisualizeEffects
                effects={detailsEffects.userEffects}
                userId={detailsEffects.userId}
                diffuseDamage={detailsEffects.diffuseDamage}
              />
            )}
            {detailsEffects.groundEffects.length > 0 && (
              <VisualizeGroundEffects effects={detailsEffects.groundEffects} />
            )}
          </div>,
          document.fullscreenElement ?? document.body,
        )}

      {webglError && <WebGlError />}
      {/* BATTLE LOBBY SCREEN */}
      <CombatLobby
        battle={battleState.battle}
        battleRef={battleRef}
        isInLobby={isInLobby}
        setBattleState={setBattleState}
      />
      {/* FINAL DONE SCREEN */}
      {result && (
        <CombatResultScreen
          result={result}
          battleRef={battleRef}
          userId={suid ?? props.userId}
          currentStep={currentStep}
          setBattleState={setBattleState}
          arenaActions={props.arenaActions}
          questUpdate={
            questUpdate &&
            questUpdate.battleId === battleId && (
              <QuestUpdateModal
                questId={questUpdate.questId}
                onClose={() => setQuestUpdate(null)}
                battleWon={result.outcome === "Won"}
              />
            )
          }
        />
      )}
    </>
  );
};

export default Combat;

/** Whether two optional tiles name the same place. */
const isSameTile = (
  a: { col: number; row: number } | null,
  b: { col: number; row: number } | null,
) => (a && b ? a.col === b.col && a.row === b.row : a === b);

/** The tile a fighter stands on, from the scene's `col,row` key. */
const parseTileKey = (key: string) => {
  const [col = 0, row = 0] = key.split(",").map(Number);
  return { col, row };
};

/** How long the field's answer to a tap out of reach stays up. */
const REACH_MISS_MS = 3500;

/** A combatant standing on a guided hex, in tiles from the hex's front edge: its ring passes behind them. */
const GUIDED_TILE_FIGURE = { width: 0.6, height: 1.45, isFigure: true };

/** Profile fields the battle reads, so unrelated profile writes leave the field and its controls alone. */
const selectCombatViewer = (user: NonNullable<UserWithRelations>) => ({
  userId: user.userId,
  username: user.username,
  avatar: user.avatar,
  avatarLight: user.avatarLight,
  sector: user.sector,
  villageId: user.villageId,
  isOutlaw: user.isOutlaw,
  sfxOn: user.sfxOn,
  tutorialOn: user.tutorialOn,
  tutorialStep: user.tutorialStep,
  userQuests: user.userQuests,
});
