"use client";

import { getMutationKey } from "@trpc/react-query";
import type { Grid } from "honeycomb-grid";
import { useAtomValue, useSetAtom } from "jotai";
import { DoorOpen, Hand, LocateFixed, Swords, UserRound } from "lucide-react";
import type React from "react";
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { getInventoryQuantities } from "@/deltas/item";
import type { UserUpdateOptions } from "@/deltas/profile";
import {
  getDepartureFieldTimerId,
  getSectorPresenceUpdate,
  getTravelPositionPatch,
} from "@/deltas/travel";
import {
  IMG_AVATAR_DEFAULT,
  SECTOR_WALK_STEP_MS,
  STRUCTURE_ADJACENTS,
  type StructureRoute,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  WAR_SHRINE_IMAGE_BY_BIOME,
} from "@/drizzle/constants";
import type { UserData, VillageStructure } from "@/drizzle/schema";
import { AUTO_ATTACK_SETTINGS, readAutoAttackSetting } from "@/hooks/autoAttack";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useGameScene } from "@/hooks/game-scene";
import { useLocalStorage } from "@/hooks/localstorage";
import { useMap } from "@/hooks/map";
import { useNavigationRouter } from "@/hooks/navigation";
import { useTutorialStep } from "@/hooks/tutorial";
import { useDebouncedCallback } from "@/hooks/useDebouncedCallback";
import { useDungeonAvailability } from "@/hooks/useDungeonAvailability";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { useFieldWalk } from "@/hooks/useFieldWalk";
import { useFirstBattlePreload } from "@/hooks/useFirstBattlePreload";
import { useFieldSites } from "@/hooks/useGathering";
import { useHuntTrails } from "@/hooks/useHuntTrails";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useMovementSound } from "@/hooks/useMovementSound";
import { usePublicQuestLocations } from "@/hooks/usePublicQuestLocations";
import {
  refreshQuestProgress,
  refreshQuestView,
} from "@/hooks/useQuestRewardCacheUpdate";
import { useSceneMutation } from "@/hooks/useSceneMutation";
import { useSectorCacheUpdate } from "@/hooks/useSectorCacheUpdate";
import { useSectorOccupationCrossing } from "@/hooks/useSectorOccupationCrossing";
import { useSectorRoute } from "@/hooks/useSectorRoute";
import { useSectorStructures } from "@/hooks/useSectorStructures";
import { useSectorVillage } from "@/hooks/useSectorVillage";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { type StorySceneTap, useStoryScene } from "@/hooks/useStoryScene";
import { type SectorWindowData, useTravelWindow } from "@/hooks/useTravelWindow";
import { useTutorialSky } from "@/hooks/useTutorialSky";
import { useVillageDutyPursuit } from "@/hooks/useVillageDuty";
import AvatarImage from "@/layout/Avatar";
import Countdown from "@/layout/Countdown";
import { DayNightIndicator } from "@/layout/DayNightIndicator";
import HealingPopover from "@/layout/HealingPopover";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import { WorldLoader } from "@/layout/Loader";
import { QuestUpdateModal, useCheckRewards } from "@/layout/Logbook";
import {
  MapLocationActions,
  useMapLocationSelection,
} from "@/layout/MapLocationActions";
import {
  MissionEncounter,
  type MissionFrame,
  NearbyMissionPost,
  PlacedConversation,
} from "@/layout/MissionEncounter";
import Modal from "@/layout/Modal";
import { FieldAction } from "@/layout/map/FieldAction";
import { HuntAction, HuntTracks } from "@/layout/map/HuntAction";
import { MapAnchored, MapWaypoint } from "@/layout/map/MapAnchored";
import {
  ConversationPanel,
  MapSpeech,
  type SpeechAvoid,
  WalkingCaption,
} from "@/layout/map/MapSpeech";
import { TravelStick } from "@/layout/map/TravelControls";
import { TravelMinimap } from "@/layout/map/TravelMinimap";
import { QuestChallengeAction } from "@/layout/QuestChallengeAction";
import RaidBrowser from "@/layout/RaidBrowser";
import { useOpenRewardChoice } from "@/layout/RewardChoice";
import { SurroundingUsers } from "@/layout/SurroundingUsers";
import {
  createBuildingSelection,
  TravelBuildingControl,
} from "@/layout/TravelBuildingActions";
import {
  canPickMaskedPlayer,
  getTravelCharacterActions,
  TravelCharacterActions,
  useTravelCharacterSelection,
} from "@/layout/TravelCharacterActions";
import { TravelUserCard } from "@/layout/TravelUserCard";
import { reserveToastSpace } from "@/layout/tutorial/Spotlight";
import { ExamVillageChooser } from "@/layout/VillageChooser";
import { TravelSurfaceContext } from "@/layout/VillageMeeting";
import WebGlError from "@/layout/WebGLError";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { getWorldCycleBrightness } from "@/libs/dayNight";
import type { TerrainHex } from "@/libs/hexgrid";
import { findHex, oddQHexDistance, PathCalculator } from "@/libs/hexgrid";
import { LIGHT_LAYOUT_STORAGE_KEY } from "@/libs/layoutPreference";
import { createMapAnchors, type MapAnchor, TILE_HEX_BOX } from "@/libs/mapAnchors";
import {
  getGlobeQuestGoals,
  getMapContentRefresh,
  getQuestMapLocations,
  getQuestNavigationPlacements,
  getUnmarkedObjectiveIds,
  groupMapLocations,
  questLocationId,
} from "@/libs/mapLocations";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import { dialogChoiceContentId } from "@/libs/objectives";
import {
  arrivalPromptDecision,
  findActionableBoundObjective,
  isArrivalPromptStale,
  liveNpcTiles,
  NPC_VISIT_MS,
  npcCopyKey,
  npcReach,
  resolveArrivalPromptCta,
} from "@/libs/overworldAi";
import type { WanderTile } from "@/libs/overworldWander";
import {
  GATHERING_CANCEL_PREFIX,
  getActiveObjectives,
  getArrivalQuestTriggers,
  getBoundObjectiveCandidates,
  pendingFieldDelivery,
  timedPickup,
} from "@/libs/quest";
import { isMapChallenge } from "@/libs/quest/challenge";
import { encounterJourney } from "@/libs/quest/encounter";
import { type FieldRouteFor, fieldRoute } from "@/libs/quest/fieldJourney";
import { giverPage, stageFieldVisit } from "@/libs/quest/fieldVisit";
import {
  isMissionDialogue,
  isVillageAssignment,
  mapDialogueActiveAtom,
  missionEncounterAtom,
  missionFocusAtom,
  selectMapMissionAtom,
} from "@/libs/quest/missionEncounter";
import { findConsecutiveQuestId, isOpenPyramidRun } from "@/libs/questRun";
import {
  type AreaEdge,
  TRAVEL_GUIDED_ZOOM,
  type TravelPick,
  type TravelSnapshot,
  travelDefaultZoom,
} from "@/libs/rendering/scenes/travel";
import {
  type TravelMotionStep,
  travelActorKey,
  travelAvatar,
} from "@/libs/rendering/travelPlacements";
import type { WorldWeather } from "@/libs/rendering/worldWeatherState";
import {
  beyondSectorMapEdge,
  findNearestWalkableEdgeTile,
  isOnSectorMapEdge,
  type SectorMapEdge,
  sectorMapEdgeCell,
  sectorMapEdgeOffset,
} from "@/libs/sector-map/crossing";
import { mergeDecorationAssets } from "@/libs/sector-map/decorations";
import {
  type FootingEvent,
  insideTravelCell,
  type MapMovement,
  type SectorFooting,
  type SharedFooting,
  sameTravelCell,
  type TravelCell,
} from "@/libs/sector-map/footing";
import { buildWindowNav } from "@/libs/sector-map/navigation";
import { createGenericStructure, withSectorShrine } from "@/libs/sector-map/structures";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { sectorGridNeighbors } from "@/libs/sector-map/world-grid";
import type {
  GlobalTile,
  SectorPoint,
  SectorUser,
} from "@/libs/sector-map/world-types";
import { cn } from "@/libs/shadui";
import { subscribeSharedChannel } from "@/libs/sharedChannel";
import { isUserCurrentlyStealthed } from "@/libs/stealth";
import { isStoryPlacementId } from "@/libs/storyActors";
import { showMutationToast, showOverworldInteractionToast } from "@/libs/toast";
import {
  canBatchTravelTile,
  canScanForEnemies,
  isAutoAttackActive,
  isSectorPresenceStatus,
  isTravelKeyBlocked,
  keepEarlyFooting,
  reportableQuestNotifications,
  SECTOR_ARRIVAL_BATCH_LIMIT,
  SECTOR_ARRIVAL_BATCH_MS,
  SECTOR_DATA_STALE_MS,
  SECTOR_POLL_MS,
  SECTOR_POLL_RETRY_MS,
  SECTOR_SNAPSHOT_FRESH_MS,
} from "@/libs/travel";
import { type CompassVillage, nextTrailSector } from "@/libs/travelCompass";
import {
  announceTutorialLayout,
  getMapConversationObjectiveIds,
  getTrialsMapScene,
  isTutorialArrivalStep,
  isTutorialCaptureStep,
  STARTER_QUEST_OBJECTIVES,
  TUTORIAL_MAP_POINTER_CLEARANCE_PX,
  TUTORIAL_OBJECTIVE_MARKER_ID,
  tutorialTravelDestination,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import type { TutorialStepConfig } from "@/libs/tutorialSteps";
import { TravelNavigationContext } from "@/screens/travel/TravelNavigationContext";
import { getAllyStatus, isAutoAttackTarget, mapAttackRelation } from "@/utils/alliance";
import { useActiveLayout } from "@/utils/LayoutContext";
import { canChangeContent, getContentRole, isStaffRole } from "@/utils/permissions";
import { sleep } from "@/utils/time";
import {
  blockingPopupOpenAtom,
  selectUserWithoutPosition,
  useRequiredUserDataSelector,
  useUserDataRef,
} from "@/utils/UserContext";
import { canAccessStructure, villageDirectory } from "@/utils/village";
import { briefingAnchor } from "@/validators/encounter";
import type { MapContentEvent, MapLocation } from "@/validators/mapLocation";

/**
 * Renders the player's current sector plus its 8 neighbors (the sectorWindow
 * prop) as one continuous, seamlessly scrollable world. Moves and border
 * crossings animate client-side and reconcile with the server afterwards;
 * window changes patch the live scene in place instead of rebuilding it.
 */
const Sector = (props: SectorProps) => {
  const { sector, sectorWindow, target, showActive, autoAttackMode } = props;
  const { stream, currentSectorMap: sectorMap } = sectorWindow;
  const isActiveRef = useRef(props.isActive);
  isActiveRef.current = props.isActive;
  const onMovementSound = useMovementSound(props.isActive);
  const { setPosition } = props;
  const mountRef = useRef<HTMLDivElement | null>(null);
  // Light layout preference state
  const [lightLayout] = useLocalStorage<boolean>(LIGHT_LAYOUT_STORAGE_KEY, false);

  // State pertaining to the sector
  const [targetUser, setTargetUser] = useState<SectorUser | null>(null);
  const [healTargetUser, setHealTargetUser] = useState<SectorUser | null>(null);
  // Each tap opens a new card; the previous card's outside-tap dismissal can land after it.
  const [profileCard, setProfileCard] = useState<{
    user: SectorUser;
    anchor: { x: number; y: number };
    openedAt: number;
    fromKeyboard: boolean;
  } | null>(null);
  const characterSelection = useTravelCharacterSelection(sector);
  const [allyAttack, setAllyAttack] = useLocalStorage<boolean>("friendlyAttack", false);
  const [storedBrackets, setStoredBrackets] = useLocalStorage<number[] | null>(
    "scoutingBrackets",
    null,
  );
  const [excludeAllies, setExcludeAllies] = useLocalStorage<boolean>(
    "scoutingExcludeAllies",
    true,
  );
  const [storedZoom, setStoredZoom] = useLocalStorage<number | null>(
    "sectorZoom",
    null,
  );
  const liveZoomRef = useRef<number | null>(null);
  const encounter = useAtomValue(missionEncounterAtom);
  const dialogueActive = useAtomValue(mapDialogueActiveAtom);
  const openVisit = useSetAtom(missionEncounterAtom);
  const selectMission = useSetAtom(selectMapMissionAtom);
  const focus = useAtomValue(missionFocusAtom);
  const focusId = focus?.questId;
  const missionFrame = useRef<MissionFrame>({});
  const cameraFocusRef = useRef<TravelSnapshot["cameraFocus"]>(null);
  const storySpeakerRef =
    useRef<ReturnType<typeof useStoryScene>["closeUp"]>(undefined);
  // Global travel lands a tutorial player within a few tiles of the capture
  // target, so that step opens zoomed right in: the puppy and its marker fill
  // the view rather than being a speck somewhere on a 26x26 map. The opening scene
  // at Horizon does the same for its figures. Only the opening view -- zooming back out afterwards sticks, as it does anywhere
  // else, and every other step keeps the player's stored zoom.
  const { currentStep, lessonStep, completeTutorialAction } = useTutorialStep();
  const openSectorZoomedIn =
    isTutorialCaptureStep(currentStep) || isTutorialArrivalStep(currentStep);
  const [buildingSelection] = useState(createBuildingSelection);
  const [openingServiceId, setOpeningServiceId] = useState<string | null>(null);
  const [isWalkingToBuilding, setWalkingToBuilding] = useState(false);
  const buildingEntryRef = useRef<{
    service: VillageStructure;
    sector: number;
  } | null>(null);
  const [requestedQuestId, setLogbookModalQuestId] = useState<string | null>(null);
  const [showRaidModal, setShowRaidModal] = useState<boolean>(false);
  const [npcDialog, setNpcDialog] = useState<NpcDialog | null>(null);
  const [arrivalNpc, setArrivalNpc] = useState<SectorUser | null>(null);
  // A blocking global popup (e.g. daily rewards) is up or still loading — hold the arrival prompt.
  const isBlockingPopupOpen = useAtomValue(blockingPopupOpenAtom);

  // References which shouldn't update
  const {
    sectorRef,
    originRef,
    animatedPositionRef,
    routeTargetRef,
    crossingSectorRef,
    pendingCrossRef,
    pendingWorldTargetRef,
  } = useSectorRoute(sector, props.isTraveling);
  // What overlays over the map hold on to: markers, glows and speech.
  const [mapAnchors] = useState(createMapAnchors);
  const onStoryTapRef = useRef<StorySceneTap>(() => null);
  const pathFinderRef = useRef<PathCalculator | null>(null);
  const gridRef = useRef<Grid<TerrainHex> | null>(null);
  const usersRef = useRef<SectorUser[]>([]);
  const actorRevisionRef = useRef(0);
  const [missionTrail, setMissionTrail] =
    useState<NonNullable<MissionFrame["dialogue"]>["trail"]>();
  const updateMissionFrame = useCallback((changes: MissionFrame) => {
    if ("dialogue" in changes) setMissionTrail(changes.dialogue?.trail);
    Object.assign(missionFrame.current, changes);
    actorRevisionRef.current++;
  }, []);
  // Server-clock offset for the render loop, which must not re-subscribe when it changes.
  const timeDiffRef = useRef(0);
  const showSorroundingRef = useRef<boolean>(props.showSorrounding);
  const ignoreMapClicksUntilRef = useRef<number>(0);
  useEffect(() => {
    buildingSelection.reset();
    buildingEntryRef.current = null;
    setOpeningServiceId(null);
  }, [sector, buildingSelection]);
  const moveSupersededRef = useRef(false);
  const userRef = useUserDataRef((user, previous) => {
    // Globe travel changes status optimistically. Only admission changes sector.
    // Keep ownership through instant arrivals, which can finish before a vault wakes.
    if (
      movePendingRef.current &&
      user?.status === "TRAVEL" &&
      user.sector !== previous?.sector
    )
      moveSupersededRef.current = true;
    positionChangedRef.current();
  });
  const positionChangedRef = useRef(() => {});
  const lastAutoAttackTimeRef = useRef<number | null>(null);
  const windowNavRef = useRef<ReturnType<typeof buildWindowNav>>(null);
  const walkAnimatingRef = useRef(false);
  const motionStepsRef = useRef(new Map<string, TravelMotionStep>());
  /** Unique walk ownership survives cancellation while an earlier callback is still awaiting sleep. */
  const remoteWalksRef = useRef(new Map<string, symbol>());
  const [arrivalRevision, setArrivalRevision] = useState(0);
  /** Announced players missing from the snapshot; a burst resolves through one narrow read. */
  const arrivalsRef = useRef({
    sector,
    wanted: new Map<string, PendingArrival>(),
    staged: new WeakMap<object, PendingArrival>(),
    // A null entry cancels the first snapshot row even if a new visit is already queued.
    loading: undefined as Map<string, PendingArrival | null> | undefined,
    lastMove: new Map<string, TravelCell & { at: number }>(),
    earlyFootings: new Map<string, FootingEvent>(),
    footings: new Map<string, FootingEvent>(),
    queued: new Set<string>(),
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  const movePendingRef = useRef(false);
  const moveTargetRef = useRef<TravelSnapshot["routeTarget"]>(null);
  const huntSign = useRef<TravelSnapshot["huntSign"]>(undefined);
  const movePathRef = useRef<TerrainHex[] | undefined>(undefined);
  const mountedRef = useRef(true);
  useEffect(() => {
    // Remote walks belong to one visit. The viewer's own step can cross the border.
    for (const id of remoteWalksRef.current.keys()) motionStepsRef.current.delete(id);
    remoteWalksRef.current.clear();
    const arrivals = arrivalsRef.current;
    clearTimeout(arrivals.timer);
    arrivals.timer = undefined;
    arrivals.queued.clear();
    arrivals.wanted.clear();
    arrivals.staged = new WeakMap();
    // The marker can already be in the destination when its roster starts loading.
    arrivals.loading = arrivals.sector !== sector ? new Map() : undefined;
    arrivals.sector = sector;
    arrivals.lastMove.clear();
    arrivals.earlyFootings.clear();
    arrivals.footings.clear();
  }, [sector]);
  /** Qualify a selected tile before crossings advance the sector ahead of React's props. */
  const setTarget = (
    point: SectorPoint | null,
    crossing?: {
      direction: SectorMapEdge;
      destination: NonNullable<TravelSnapshot["routeTarget"]>;
    },
  ) => {
    // A crossing belongs only to its border leg. Any local destination replaces the whole route.
    pendingCrossRef.current = crossing?.direction ?? null;
    pendingWorldTargetRef.current = crossing?.destination ?? null;
    const entry = buildingEntryRef.current;
    if (
      entry &&
      (!point ||
        point.x !== entry.service.longitude ||
        point.y !== entry.service.latitude)
    ) {
      buildingEntryRef.current = null;
      setOpeningServiceId(null);
    }
    if (point) travel.scene.current?.recenter();
    routeTargetRef.current = point ? { sector: sectorRef.current, ...point } : null;
    continueMovement();
  };
  const pendingNpcInteractRef = useRef<{
    placementId: string;
    positionVersion: number;
    copy: number;
    key: string;
    name: string;
    sector: number;
    longitude: number;
    latitude: number;
  } | null>(null);
  /** Reachable tiles per roaming NPC anchor, for live tiles in prompts and taps. */
  const wanderSpotsRef = useRef(new Map<string, WanderTile[]>());
  /** Interactive NPCs where they stand now; ambient ones are scenery and never prompt. */
  const liveNpcs = () =>
    liveNpcTiles(
      (data?.overworldAis ?? []).filter((npc) => npc.npcInteractionType !== "AMBIENT"),
      sectorMap,
      Date.now() - timeDiffRef.current,
      wanderSpotsRef.current,
    );
  const lastPromptedPlacementIdRef = useRef<string | null>(null);
  // The terrain + decoration registries are window-level (identical for all 9
  // sectors), so merge the built-ins with the window's DB libraries ONCE per
  // window change rather than rebuilding a fresh Map inside every per-sector
  // draw. Mirrored to refs for the imperative build/nav functions below.
  const mergedTerrains = useMemo(
    () => mergeTerrainSpecs(sectorWindow.mapTerrains),
    [sectorWindow.mapTerrains],
  );
  const mergedDecorations = useMemo(
    () => mergeDecorationAssets(sectorWindow.mapAssets),
    [sectorWindow.mapAssets],
  );
  // Library data is stable across unchanged polls; include its contents so
  // asset/terrain edits cannot reuse geometry built with an older library.
  const libraryVersion = useMemo(
    () => JSON.stringify([sectorWindow.mapAssets, sectorWindow.mapTerrains]),
    [sectorWindow.mapAssets, sectorWindow.mapTerrains],
  );
  // tRPC utility
  const utils = api.useUtils();
  const openRewardChoice = useOpenRewardChoice();

  // Data from db
  const {
    data: profile,
    pusher,
    timeDiff,
    updateUser,
    prepareUserUpdate,
  } = useRequiredUserDataSelector(selectUserWithoutPosition);
  const userData = profile ? userRef.current : undefined;
  const [sorrounding, setSorrounding] = useState<SectorUser[]>([]);
  // Protection can expire between renders. Check it when a roster event arrives.
  const shouldPublishSurroundings = useRef<() => boolean>(() => false);
  shouldPublishSurroundings.current = () =>
    props.showSorrounding ||
    !!healTargetUser ||
    !!characterSelection.key ||
    canScanForEnemies(
      props.isActive && autoAttackMode,
      userRef.current,
      sector,
      Date.now() - timeDiffRef.current,
    );
  // Guided play still owns quest interactions. Only the camera and movement
  // follow the layout, so a nearby errand cannot replace a lesson.
  const { storyVisit } = props;
  const world = useActiveLayout() === "sector";
  // Keep the renderer and its event bindings on one DOM surface as the dialog opens.
  const [surface] = useState(() =>
    props.onOpenWorldMap || storyVisit ? null : document.createElement("div"),
  );
  const dockSurface = useCallback(
    (dock: HTMLDivElement | null) => {
      if (dock && surface) dock.append(surface);
    },
    [surface],
  );
  const exploring = !storyVisit && !isTutorialActive(profile);
  const hasMinimap = !!props.onOpenWorldMap;
  const thirdPerson = exploring || hasMinimap || !!storyVisit;
  // A final answer can claim a quest and remove its tracker without a close click.
  // An edited Pyramid still needs the abandonment controls on its history row.
  const logbookModalQuestId =
    requestedQuestId &&
    userData?.userQuests.some(
      (q) =>
        q.questId === requestedQuestId &&
        (isOpenPyramidRun(q) ||
          userData.questData?.some((t) => t.id === requestedQuestId)),
    )
      ? requestedQuestId
      : null;
  const hasForegroundDialog = !!(
    npcDialog ||
    arrivalNpc ||
    (exploring &&
      (logbookModalQuestId || encounter === "resume" || isMissionDialogue(encounter)))
  );
  const trials = useMemo(
    () =>
      !storyVisit &&
      props.isActive &&
      profile &&
      !hasForegroundDialog &&
      sectorMap?.sector === sector
        ? getTrialsMapScene(profile, sector, currentStep?.id)
        : undefined,
    [
      storyVisit,
      props.isActive,
      profile,
      hasForegroundDialog,
      sectorMap,
      sector,
      currentStep?.id,
    ],
  );
  const inExam = trials?.id.startsWith("exam-");
  const shareFooting = useSceneMutation({
    mutationKey: getMutationKey(api.travel.shareFooting),
    mutationFn: (point: SharedFooting) =>
      utils.client.travel.shareFooting.mutate(point),
    meta: { handlesTransportError: true },
    retry: false,
  });
  const occupationReads = useSectorOccupationCrossing();
  const { prepareSectorUpdate, updateSector, isSectorFetching, addArrivals } =
    useSectorCacheUpdate(props.sector);
  // Slow frames can outlast the debounce between sprint steps. Reconcile
  // uncertain presence at rest, leaving sector entry and polling independent.
  const refreshWalkingSector = useDebouncedCallback(
    (sector: number | undefined): void => {
      if (
        sector === undefined ||
        !mountedRef.current ||
        userRef.current?.sector !== sector
      )
        return;
      if (movePendingRef.current || travel.scene.current?.walker.isMoving()) {
        refreshWalkingSector(sector);
        return;
      }
      void utils.travel.getSectorData.invalidate({ sector });
    },
    500,
  );
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const appearanceSignature = useMemo(
    () => JSON.stringify(resolveSpriteAppearance(userData ?? {})),
    [userData],
  );
  const lastAppearanceSignature = useRef<string | null>(null);
  // Only a changed visual recipe refetches sector art; unrelated user stat patches do not.
  useEffect(() => {
    const previous = lastAppearanceSignature.current;
    lastAppearanceSignature.current = appearanceSignature;
    if (previous !== null && previous !== appearanceSignature)
      void utils.travel.getSectorData.invalidate({ sector });
  }, [appearanceSignature, sector, utils]);
  timeDiffRef.current = timeDiff;
  const [lightingPreviewDate, setLightingPreviewDate] = useState<Date | null>(null);
  const lightingPreviewRef = useRef<Date | null>(null);
  const [weatherPreview, setWeatherPreview] = useState<WorldWeather | null>(null);
  const weatherPreviewRef = useRef<typeof weatherPreview>(null);
  const sky = useTutorialSky(profile, timeDiff);
  const skyRef = useRef(sky);
  // The render loop reads only an authorized local preview, or the tutorial's own sky;
  // gameplay keeps the server clock.
  const canPreviewSky = !!userData && isStaffRole(getContentRole(userData));
  lightingPreviewRef.current = canPreviewSky ? lightingPreviewDate : null;
  weatherPreviewRef.current = canPreviewSky ? weatherPreview : null;
  skyRef.current = sky;
  const { data, isPlaceholderData, isError } = api.travel.getSectorData.useQuery(
    { sector: sector },
    {
      // Prepare an uncached destination offscreen, then sleep until its scene is visible.
      enabled: (query) =>
        !storyVisit && (props.isActive || query.state.data === undefined),
      placeholderData: (previous) => previous,
      notifyOnChangeProps: ["data", "isPlaceholderData", "isError"],
      // Keep own vitals/appearance and all other presence reactive; own coordinates come from the scene.
      select: (data) => {
        // A disabled observer can still see Travel's cached roster and patrol threat.
        if (storyVisit) return undefined;
        const own = data.users?.find((user) => user.userId === profile?.userId);
        const viewer = own
          ? (({ longitude, latitude, location, updatedAt, ...info }) => info)(own)
          : undefined;
        return {
          ...data,
          viewer,
          // Structural sharing compares array slots. Preserve cache indices so a
          // reordered snapshot keeps the exact rows used to stage arrivals.
          users: data.users?.map((user) =>
            user.userId === profile?.userId ? null : user,
          ),
        };
      },
      // Only the visible sector polls, and sooner after a failed read.
      refetchInterval: (query) =>
        props.isActive && !storyVisit
          ? query.state.status === "error"
            ? SECTOR_POLL_RETRY_MS
            : SECTOR_POLL_MS
          : false,
      staleTime: SECTOR_DATA_STALE_MS,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: props.isActive,
      refetchOnReconnect: props.isActive,
    },
  );
  useVillageDutyPursuit({
    sector,
    enabled:
      props.isActive &&
      !!data?.patrolThreat &&
      profile?.status === "AWAKE" &&
      !hasLiveMinigameProtection(profile),
    protectors: data?.protectors ?? [],
    startedAt: data?.patrolShiftAt,
    revision: data?.patrolRevision,
  });
  // A stationary visit draws buildings from the packed window and offers no services.
  const villageStructures = useSectorStructures(
    sector,
    storyVisit ? null : data?.villageRevision,
    props.isActive,
  );

  /** Combines player records and overworld AIs for the shared sector-user rendering path. */
  const fetchedUsers = useMemo(() => {
    const own = userRef.current;
    if (storyVisit)
      return own?.sector === sector && own.status === "AWAKE" && !own.isAi ? [own] : [];
    if (data?.users === undefined) return undefined;
    const viewer =
      data.viewer && own && own.sector === sector
        ? [
            {
              ...data.viewer,
              longitude: own.longitude,
              latitude: own.latitude,
              location: own.location,
              updatedAt: own.updatedAt,
            },
          ]
        : [];
    return [
      ...data.users.filter((user) => user !== null),
      ...(data.overworldAis ?? []),
      ...(data.protectors ?? []),
      ...viewer,
    ];
  }, [
    storyVisit,
    storyVisit && profile?.status,
    data?.users,
    data?.viewer,
    data?.overworldAis,
    data?.protectors,
    // Reinstalling a snapshot replaces live presence. Only the viewer's identity,
    // sector and alliances affect which rows to install and how to label them.
    profile?.userId,
    profile?.sector,
    profile?.village,
    sector,
  ]);
  const warData = data?.warData;
  const {
    mapEntrances,
    onContentUpdated: refreshDungeonEntrances,
    onContentSubscribed: recoverDungeonEntrances,
  } = useDungeonAvailability(
    sector,
    props.isActive && !storyVisit && userData?.sector === sector,
    timeDiff,
  );
  const sectorDungeons = userData?.sector === sector ? mapEntrances : undefined;
  const dungeonStructures = useMemo(
    () =>
      (sectorDungeons ?? []).map((d) => ({
        ...createGenericStructure({
          name: d.content.name,
          route: "/dungeon",
          image:
            sectorWindow.mapAssets.find(
              (asset) => asset.id === d.content.structureAssetId,
            )?.imageUrl ??
            WAR_SHRINE_IMAGE_BY_BIOME[
              d.content.background === "default"
                ? "ground"
                : d.content.background === "arena"
                  ? "ground"
                  : d.content.background
            ],
          longitude: d.content.longitude,
          latitude: d.content.latitude,
        }),
        id: `dungeon-${d.id}`,
        hasPage: d.content.structureAssetId ? 0 : 1,
      })),
    [sectorDungeons, sectorWindow.mapAssets],
  );
  const firstDungeon = dungeonStructures[0];
  // Add dynamic entrances and the shrine without mutating cached village structures.
  const structures = useMemo(
    () =>
      withSectorShrine(
        [...(villageStructures ?? []), ...dungeonStructures],
        sectorMap,
        props.tile.t,
      ),
    [villageStructures, sectorMap, props.tile.t, dungeonStructures],
  );

  // Query for raids in this sector (only when user is in this sector)
  const { data: sectorRaidsData } = api.raids.getAvailableRaids.useQuery(
    { sector: sector },
    { enabled: !storyVisit && userData?.sector === sector },
  );
  const activeRaid = sectorRaidsData?.raids?.[0] ?? null;

  const {
    data: publicLocations = [],
    updatePublicLocations,
    onContentSubscribed: recoverPublicLocations,
  } = usePublicQuestLocations(timeDiff, props.isActive && !storyVisit);
  // Read current handlers without restarting the subscription when scene activity changes.
  const contentHandlers = useRef({
    updatePublicLocations,
    recoverPublicLocations,
    refreshDungeonEntrances,
    recoverDungeonEntrances,
  });
  contentHandlers.current = {
    updatePublicLocations,
    recoverPublicLocations,
    refreshDungeonEntrances,
    recoverDungeonEntrances,
  };
  useEffect(() => {
    if (!pusher) return;
    const channel = pusher.subscribe("map-content");
    const update = (event: MapContentEvent) => {
      if (!Number.isSafeInteger(event.revision) || event.revision < 0) return;
      const refresh = getMapContentRefresh(event, userRef.current?.userQuests);
      if (refresh.publicLocations)
        contentHandlers.current.updatePublicLocations(event.revision);
      if (refresh.fieldSites) void resetFieldSites(utils);
      if (refresh.mapAssets) void utils.mapAsset.getAll.invalidate();
      if (refresh.dungeons) contentHandlers.current.refreshDungeonEntrances();
      if (refresh.profile) void utils.profile.getUser.invalidate();
    };
    let initialSubscriptionAt: number | undefined = Date.now();
    const recover = () => {
      contentHandlers.current.recoverPublicLocations();
      contentHandlers.current.recoverDungeonEntrances();
      void resetFieldSites(utils, initialSubscriptionAt);
      initialSubscriptionAt = undefined;
    };
    channel.bind("updated", update);
    channel.bind("pusher:subscription_succeeded", recover);
    return () => {
      channel.unbind("updated", update);
      channel.unbind("pusher:subscription_succeeded", recover);
      pusher.unsubscribe("map-content");
    };
  }, [pusher, utils]);
  // Quest locations read only quest progress, the sector and the role; the profile object
  // itself changes on every step, and a new list rebuilds the travel window.
  const userQuests = userData?.userQuests;
  const questData = userData?.questData;
  // Only the local sign watches the player's position. Walking must not rebuild the quest list.
  const mapObjectives = useMemo(
    () =>
      userQuests && questData
        ? getActiveObjectives({ userQuests, questData }, "map")
        : [],
    [userQuests, questData],
  );
  const challenges = useMemo(
    () => mapObjectives.filter(isMapChallenge).filter((o) => o.sector === sector),
    [mapObjectives, sector],
  );
  const fieldFocus =
    focusId &&
    mapObjectives.some(
      (o) => o.questId === focusId && (o.journey || o.id === focus?.objectiveId),
    );
  // The officer can also draw an ordinary errand and send the player back to the hall.
  const assignments = exploring
    ? userQuests?.filter(
        (q) =>
          !q.endAt &&
          !q.completed &&
          (encounter === "offer"
            ? q.quest.questType === "errand"
            : isVillageAssignment(q.quest, profile)),
      )
    : undefined;
  // Do not carry a claimed assignment's open dialogue onto a concurrent lesson.
  const selected = assignments?.find((q) => q.questId === focusId);
  useEffect(() => {
    // A resident visit can open after the assignment was abandoned off the map.
    // Wait until the visit ends before clearing the old route and its dialogue.
    if (encounter && typeof encounter === "object") return;
    if (focusId && userQuests && !selected && !fieldFocus && encounter !== "offer")
      selectMission(undefined);
  }, [focusId, userQuests, selected, fieldFocus, encounter, selectMission]);
  // An instructor can send the player home while a different assignment still needs the map.
  const hasStop = (q: NonNullable<typeof assignments>[number]) =>
    !!encounterJourney(
      q.quest,
      questData?.find((t) => t.id === q.questId),
    );
  const encounterQuest = (
    (encounter || fieldFocus) && focusId
      ? selected
      : encounter === "offer"
        ? assignments?.[0]
        : selected && hasStop(selected)
          ? selected
          : assignments?.find(hasStop)
  )?.quest;
  // Check other assignments only on a resident tap. The visible dialogue gets first refusal.
  const visitResident = useCallback(
    (key: string) => {
      const user = userRef.current;
      if (!user) return false;
      for (const { quest, endAt, completed } of user.userQuests) {
        if (endAt || completed || !isVillageAssignment(quest, user)) continue;
        const journey = encounterJourney(
          quest,
          user.questData?.find((q) => q.id === quest.id),
        );
        if (!journey) continue;
        const brief =
          !journey.underway &&
          journey.villageSector === sector &&
          briefingAnchor(quest.content.encounter, user.villageId) === key;
        if (
          !brief &&
          (journey.step.anchor !== key || journey.destination?.sector !== sector)
        )
          continue;
        selectMission(quest.id, brief ? "briefing" : "resume");
        return true;
      }
      return false;
    },
    [sector, selectMission, userRef],
  );
  const liveQuestId =
    encounterQuest && isVillageAssignment(encounterQuest, profile)
      ? encounterQuest.id
      : undefined;
  const deferNpcArrival = !!(
    storyVisit ||
    (logbookModalQuestId && logbookModalQuestId !== liveQuestId) ||
    encounter === "resume" ||
    isMissionDialogue(encounter)
  );
  const userSector = userData?.sector;
  const userRole = userData?.role;
  const playsAsPlayer = userData?.playsAsPlayer ?? false;
  const hasTouchInput = useMediaQuery("(any-pointer: coarse)");
  // The stick doubles as a compass in layouts without a minimap.
  const showTravelStick = thirdPerson && (hasTouchInput || !hasMinimap);
  const questPlacements =
    !isPlaceholderData && data?.viewer?.sector === userSector && sector === userSector
      ? data?.questPlacements
      : undefined;
  const minimapGoals = useMemo(
    () =>
      hasMinimap && userQuests
        ? getGlobeQuestGoals(
            {
              userQuests,
              questData: questData ?? null,
              sector: userSector,
              tutorialOn: !exploring,
              isOutlaw: profile?.isOutlaw,
              villageId: profile?.villageId,
            },
            tutorialTravelDestination(currentStep),
            questPlacements &&
              getQuestNavigationPlacements(sector, questPlacements, data?.overworldAis),
          )
        : [],
    [
      hasMinimap,
      userQuests,
      userSector,
      questData,
      currentStep,
      questPlacements,
      sector,
      data?.overworldAis,
      exploring,
      profile?.isOutlaw,
      profile?.villageId,
    ],
  );
  const questLocations = useMemo<MapLocation[]>(
    () => [
      ...(userQuests && userSector !== undefined && userRole
        ? getQuestMapLocations(
            {
              userQuests,
              questData: questData ?? null,
              sector: userSector,
              role: userRole,
              playsAsPlayer,
            },
            publicLocations,
            questPlacements ?? [],
          )
        : []),
      ...(sectorDungeons ?? [])
        .filter((d) => d.content.structureAssetId)
        .map((d) => ({
          id: `dungeon:${d.id}`,
          sector: d.content.sector,
          longitude: d.content.longitude,
          latitude: d.content.latitude,
          name: d.content.name,
          description: d.content.description,
          assetId: d.content.structureAssetId,
          scale: d.content.structureScale ?? 1,
        })),
    ],
    [
      userQuests,
      questData,
      userSector,
      userRole,
      playsAsPlayer,
      publicLocations,
      sectorDungeons,
      questPlacements,
    ],
  );
  const [inspectLocationId, setInspectLocationId] = useState<string | null>(null);
  const inspectTriggerRef = useRef<HTMLButtonElement>(null);
  const locationGroups = useMemo(
    () => groupMapLocations(questLocations.filter((l) => l.sector === sector)),
    [questLocations, sector],
  );
  const [arrivedLocations, setArrivedLocations] = useState<MapLocation[]>([]);
  const locationSelection = useMapLocationSelection(
    sector,
    questLocations,
    arrivedLocations,
  );
  const arrivedLocationsRef = useRef(arrivedLocations);

  useEffect(() => {
    if (
      inspectLocationId &&
      !arrivedLocations.some((location) => location.id === inspectLocationId)
    )
      setInspectLocationId(null);
  }, [inspectLocationId, arrivedLocations]);
  const inspectedLocations = locationGroups.find((entries) =>
    entries.some((l) => l.id === inspectLocationId),
  );

  const hasDistinctLocations = inspectedLocations?.some(
    (location) => location.name !== inspectedLocations[0]?.name,
  );

  // Router for forwarding
  const router = useNavigationRouter();

  // Only the guided map steps by hex, even when the third-person camera ignores a key.
  const onDocumentKeyDown = (event: KeyboardEvent) => {
    if (
      !isActiveRef.current ||
      travelSnapshot.current.thirdPerson ||
      isTravelKeyBlocked(event)
    )
      return;
    if (originRef.current && pathFinderRef.current) {
      const x = originRef.current.col;
      const y = originRef.current.row;
      const step = (point: SectorPoint) => {
        // A step past an edge belongs to a neighbouring sector. Use the live
        // window offset because the camera can still be following a crossing.
        const nav = windowNavRef.current;
        const offset = nav?.offsetOf(sectorRef.current);
        if (!nav || !offset) return;
        const tile = nav.toUnified(offset.dx, offset.dy, point.x, point.y);
        if (!tile || tile.blocked) return;
        const local = nav.fromUnified(tile);
        const destination = nav.sectorAt(local.dx, local.dy);
        if (destination !== undefined)
          selectTravelTile(destination, local.col, local.row);
      };
      switch (event.key) {
        // Up & Down
        case "w":
          step({ x: x, y: y + 1 });
          break;
        case "s":
          step({ x: x, y: y - 1 });
          break;
        // High left & right
        case "q":
          step({ x: x - 1, y: x % 2 === 0 ? y : y + 1 });
          break;
        case "e":
          step({ x: x + 1, y: x % 2 === 0 ? y : y + 1 });
          break;
        // Low left & right
        case "a":
          step({ x: x - 1, y: x % 2 === 0 ? y - 1 : y });
          break;
        case "d":
          step({ x: x + 1, y: x % 2 === 0 ? y - 1 : y });
          break;
      }
    }
  };

  const [areaEdge, setAreaEdge] = useState<AreaEdge>("clear");
  const [rejectedTap, setRejectedTap] = useState(false);
  useEffect(() => {
    if (!rejectedTap) return;
    const timeout = window.setTimeout(() => setRejectedTap(false), 2400);
    return () => window.clearTimeout(timeout);
  }, [rejectedTap]);
  /** Keyboard and pointer destinations share the same pending crossing and walk queue. */
  const selectTravelTile = (destination: number, x: number, y: number) => {
    if (
      travelSnapshot.current.walkArea?.({ sector: destination, col: x, row: y }) ===
      false
    ) {
      setRejectedTap(true);
      return;
    }
    if (destination === sectorRef.current) {
      setTarget({ x, y });
      return;
    }
    const sectors = stream.read();
    const current = sectors.find((entry) => entry.sector === sectorRef.current);
    const target = sectors.find((entry) => entry.sector === destination);
    const origin = originRef.current;
    if (!current || !target || !origin) return;
    routeTowardWorldTarget(
      { sector: destination, x, y },
      { col: origin.col, row: origin.row },
      current.map,
      target.dx - current.dx,
      target.dy - current.dy,
    );
  };

  const checkQuest = useSceneMutation({
    mutationKey: getMutationKey(api.quests.checkLocationQuest),
    mutationFn: () => utils.client.quests.checkLocationQuest.mutate(),
    onMutate: () => ({
      userRevision: prepareUserUpdate(),
      inventory: prepareInventoryUpdate(),
    }),
    onSuccess: async (result, _input, context) => {
      if (result.success) {
        // Push any notifications
        reportableQuestNotifications(result.notifications).forEach((notification) => {
          const isCancellation = notification.startsWith(GATHERING_CANCEL_PREFIX);
          showMutationToast({
            success: !isCancellation,
            message: notification,
          });
        });
        // Profile recovery can settle additional item rewards, so it also requires inventory recovery.
        const profileApplied =
          !result.requiresUserRefresh && result.questData && result.updateAt
            ? await updateUser(
                { questData: result.questData, updatedAt: result.updateAt },
                { revision: context.userRevision },
              )
            : result.requiresUserRefresh
              ? await updateUser(undefined, { revision: context.userRevision })
              : false;
        if (result.itemsChanged) {
          await updateInventory(
            profileApplied
              ? (rows) => getInventoryQuantities(rows, result.inventoryChanges)
              : undefined,
            context.inventory,
          );
        }
      }
      // If there are any quest ids that have been updated,
      // let's see if we should show a modal with new objective for consecutive quests.
      // The tutorial presents its own quest's dialogs in the assistant panel.
      if (result.questIdsUpdated && !isTutorialActive(userData)) {
        // The map and CollectionWatcher own the live countdown. Keep movement available
        // to interrupt it without covering the animation with another quest card.
        const current = userRef.current;
        const mapPickup =
          current && result.success && result.questData
            ? timedPickup({ ...current, questData: result.questData })
            : undefined;
        const questId = findConsecutiveQuestId(
          userData?.userQuests,
          inExam
            ? result.questIdsUpdated.filter((id) => id !== TUTORIAL_GENIN_EXAM_QUEST_ID)
            : result.questIdsUpdated,
          mapPickup?.questId,
        );
        if (questId && questId !== liveQuestId) setLogbookModalQuestId(questId);
      }
    },
  });

  /** Publish only a real path edge; a newer edge owns cleanup if movement callbacks overlap. */
  const publishMotionStep = (
    userId: string,
    from: TravelMotionStep["from"],
    to: TravelMotionStep["to"],
  ) => {
    if (from.sector === to.sector && from.x === to.x && from.y === to.y) return null;
    const vault = travel.scene.current?.vault(
      from,
      to,
      userId === userRef.current?.userId,
    );
    const step = { from, to, startedAt: performance.now(), vault };
    motionStepsRef.current.set(userId, step);
    return step;
  };

  /** Copy the live user list into React while something displays or acts on it. */
  const publishSurroundings = () => {
    if (shouldPublishSurroundings.current()) setSorrounding([...usersRef.current]);
  };

  // Convenience method for updating user list
  const updateUsersList = async (
    data: UserData,
    instantMove = false,
    skipStateUpdate = false,
  ) => {
    // The own marker is animated exclusively by the walk loop (per-step
    // instant updates); pathfinding it here would walk it across the map
    // whenever a stale snapshot or sync effect supplies old coordinates
    if (data.userId && data.userId === userRef.current?.userId) {
      instantMove = true;
    }
    if (data.userId) {
      // Filter out stealthed users (defense in depth - server should already filter these)
      // Only filter if it's not the current user (user should always see themselves)
      // Uses isUserCurrentlyStealthed to check expiry, mirroring server-side logic
      if (isUserCurrentlyStealthed(data) && data.userId !== userData?.userId) {
        removeRemoteUser(data.userId, skipStateUpdate);
        return;
      }

      // A matching ID in the source roster cannot authenticate a destination arrival.
      if (data.userId !== userRef.current?.userId && data.sector !== sectorRef.current)
        return requestArrival(data);

      const allianceStatus =
        usersRef.current.find((u) => u.userId === data.userId)?.allianceStatus ??
        mapAttackRelation(userData, data, warData);
      const idx = usersRef.current.findIndex((u) => u.userId === data.userId);
      const current = usersRef.current[idx];
      if (current) {
        let path: TerrainHex[] | undefined;
        if (
          !instantMove &&
          (current.longitude !== data.longitude || current.latitude !== data.latitude)
        ) {
          const currentHex = findHex(gridRef.current, {
            x: current.longitude,
            y: current.latitude,
          });
          const targetHex = findHex(gridRef.current, {
            x: data.longitude,
            y: data.latitude,
          });
          if (pathFinderRef.current && currentHex && targetHex) {
            path = pathFinderRef.current.getShortestPath(
              currentHex,
              targetHex,
              travel.scene.current?.routeFilter(data.sector, false),
            );
          }
        }
        // A public event may move a masked player but cannot replace their identity or art.
        const presence =
          data.userId === userRef.current?.userId
            ? data
            : {
                ...getSectorPresenceUpdate(data),
                ...(data.stealthActive !== undefined && {
                  stealthActive: data.stealthActive,
                }),
              };
        // Merge presence once. Later steps only move the live row so a heal
        // during the walk survives even when the move included older health.
        usersRef.current[idx] = {
          ...current,
          ...presence,
          allianceStatus,
          experience: data.experience ?? current.experience,
          rank: data.rank ?? current.rank,
          ...(path?.length && {
            longitude: current.longitude,
            latitude: current.latitude,
          }),
        };
        // An authoritative arrival can be unreachable on foot, for example after a jump.
        if (!path?.length) {
          // User exists - instant movement, which also ends any walk in progress
          if (remoteWalksRef.current.delete(data.userId))
            motionStepsRef.current.delete(data.userId);
        } else {
          const walks = remoteWalksRef.current;
          const walk = Symbol();
          walks.set(data.userId, walk);
          for (const tile of path) {
            // The list changes while a walk sleeps: others leave and arrive, and a newer
            // move or this user's departure ends the walk.
            const index = usersRef.current.findIndex((u) => u.userId === data.userId);
            const before = usersRef.current[index];
            if (!before || walks.get(data.userId) !== walk) break;
            if (!isActiveRef.current) {
              // A retained scene keeps the destination without animating hidden tiles.
              usersRef.current[index] = {
                ...before,
                longitude: data.longitude,
                latitude: data.latitude,
              };
              break;
            }
            if (
              path.length > 1 &&
              tile.col === before.longitude &&
              tile.row === before.latitude
            )
              continue;
            const motion = publishMotionStep(
              data.userId,
              { sector: data.sector, x: before.longitude, y: before.latitude },
              { sector: data.sector, x: tile.col, y: tile.row },
            );
            usersRef.current[index] = {
              ...before,
              longitude: tile.col,
              latitude: tile.row,
            };
            actorRevisionRef.current++;
            await sleep(motion?.vault?.duration ?? SECTOR_WALK_STEP_MS);
            if (motion && motionStepsRef.current.get(data.userId) === motion)
              motionStepsRef.current.delete(data.userId);
          }
          if (walks.get(data.userId) === walk) walks.delete(data.userId);
        }
      } else if (data.userId !== userRef.current?.userId) {
        // New identities come from the authenticated, masked sector reads. The viewer's
        // own marker comes from the snapshot's merge, which an arrival read cannot change.
        requestArrival(data);
      }
      // Remove users who are no longer in the sector; compare against the
      // live sector ref, which crossings advance before the prop catches up.
      // The viewer stands wherever the map is, whatever sector its profile last recorded.
      usersRef.current = usersRef.current.filter(
        (user) =>
          user.userId === userRef.current?.userId || user.sector === sectorRef.current,
      );
    }
    actorRevisionRef.current++;
    // Only update state if not explicitly skipped (to avoid excessive updates during animation)
    if (!skipStateUpdate) publishSurroundings();
  };

  /** Mark this sector's presence stale; a visible scene rereads its whole snapshot. */
  const reloadSectorPresence = () =>
    void utils.travel.getSectorData.invalidate(
      { sector: props.sector },
      { refetchType: isActiveRef.current ? "active" : "none" },
    );

  /** Resolve the queued newcomers that the snapshot still lacks and add them to it. */
  const flushArrivals = async () => {
    const arrivals = arrivalsRef.current;
    arrivals.timer = undefined;
    const sector = sectorRef.current;
    if (!isActiveRef.current) {
      // A hidden scene reads its snapshot when it is shown.
      for (const id of arrivals.wanted.keys()) cancelArrival(id);
      return reloadSectorPresence();
    }
    // Merge against the destination roster only after both the walk and its read settle.
    if (sector !== props.sector || isSectorFetching()) {
      arrivals.timer = setTimeout(() => void flushArrivals(), SECTOR_ARRIVAL_BATCH_MS);
      return;
    }
    // The live list, not the snapshot: a player who left and returned has a stale snapshot row.
    const shown = new Set(usersRef.current.map((u) => u.userId));
    const queued = [...arrivals.queued];
    arrivals.queued.clear();
    const userIds: string[] = [];
    for (const userId of queued) {
      if (shown.has(userId)) arrivals.wanted.delete(userId);
      else if (userIds.length < SECTOR_ARRIVAL_BATCH_LIMIT) userIds.push(userId);
      else arrivals.queued.add(userId);
    }
    if (arrivals.queued.size > 0) {
      arrivals.timer = setTimeout(() => void flushArrivals(), SECTOR_ARRIVAL_BATCH_MS);
    }
    if (userIds.length === 0) return;
    const snapshot = prepareSectorUpdate();
    if (snapshot.query.revision === undefined) {
      for (const userId of userIds) cancelArrival(userId);
      return reloadSectorPresence();
    }
    // Entry identity distinguishes a return from an earlier arrival whose read is pending.
    const requested = new Map(userIds.map((id) => [id, arrivals.wanted.get(id)]));
    for (const pending of requested.values()) {
      if (pending) pending.presence = undefined;
    }
    const clearRequested = () => {
      for (const [id, pending] of requested) {
        if (arrivals.wanted.get(id) === pending) cancelArrival(id);
      }
    };
    try {
      const users = await utils.client.travel.getSectorUsers.query({ sector, userIds });
      // A departure cancels this identity. Defined public presence updates accumulate
      // during the read; identity and disguise fields remain server-formatted.
      const arrived = users.flatMap((user) => {
        const pending = requested.get(user.userId);
        if (!pending || arrivals.wanted.get(user.userId) !== pending) return [];
        const row = { ...user, ...pending.presence };
        pending.presence = undefined;
        return [row];
      });
      if (!mountedRef.current || sectorRef.current !== sector) {
        clearRequested();
        return;
      }
      const liveUsers = new Map(usersRef.current.map((user) => [user.userId, user]));
      const previous = utils.travel.getSectorData.getData({ sector })?.users;
      const applied = await addArrivals(snapshot, arrived, liveUsers);
      // A poll can force a full reread instead of a patch. A failed reread still
      // exposes the old cached row, so only accept a settled snapshot for this visit.
      if (
        !mountedRef.current ||
        sectorRef.current !== sector ||
        (!applied && prepareSectorUpdate().query.revision === undefined)
      )
        return clearRequested();
      // The cache can settle before React installs the roster. Keep only accepted
      // arrivals pending until that effect can deliver their latest footing.
      const cached = utils.travel.getSectorData.getData({ sector });
      let reusedRow = false;
      for (const { userId } of arrived) {
        const row = cached?.users.find((user) => user.userId === userId);
        const pending = requested.get(userId);
        if (!row || !pending || arrivals.wanted.get(userId) !== pending) continue;
        arrivals.staged.set(row, pending);
        reusedRow ||= previous?.some((user) => user === row) ?? false;
        requested.delete(userId);
      }
      clearRequested();
      // A same-tile return can reuse the cached row without notifying the roster or stop effects.
      if (reusedRow) setArrivalRevision((revision) => revision + 1);
    } catch {
      clearRequested();
      reloadSectorPresence();
    }
  };

  /**
   * Queue an announced player the snapshot lacks. Only the statuses the snapshot shows can
   * add a player, so other broadcasts, such as a global traveller's departure, read nothing.
   */
  const requestArrival = (data: UserData) => {
    if (!isSectorPresenceStatus(data.status)) return;
    const arrivals = arrivalsRef.current;
    const pending = arrivals.wanted.get(data.userId);
    if (pending) {
      pending.presence = { ...pending.presence, ...getSectorPresenceUpdate(data) };
      return;
    }
    arrivals.wanted.set(data.userId, {});
    arrivals.queued.add(data.userId);
    arrivals.timer ??= setTimeout(() => void flushArrivals(), SECTOR_ARRIVAL_BATCH_MS);
  };

  /** A returning player can reappear before a pending vault finishes. */
  const removeRemoteUser = (userId: string, skipStateUpdate = false) => {
    cancelArrival(userId);
    remoteWalksRef.current.delete(userId);
    motionStepsRef.current.delete(userId);
    const idx = usersRef.current.findIndex((u) => u.userId === userId);
    if (idx !== -1) {
      usersRef.current.splice(idx, 1);
      actorRevisionRef.current++;
      if (!skipStateUpdate) publishSurroundings();
    }
  };

  /** Forget a pending arrival for a player who left or hid. */
  const cancelArrival = (userId: string) => {
    arrivalsRef.current.wanted.delete(userId);
    arrivalsRef.current.queued.delete(userId);
    arrivalsRef.current.earlyFootings.delete(userId);
    arrivalsRef.current.footings.delete(userId);
  };

  /** Stand the own marker on a tile instantly; state publishes when the walk settles. */
  const placeOwnMarker = (hex: TerrainHex, sector: number, location: string) => {
    originRef.current = hex;
    animatedPositionRef.current = { x: hex.col, y: hex.row };
    void updateUsersList(
      {
        ...userData,
        sector,
        longitude: hex.col,
        latitude: hex.row,
        location,
      } as UserData,
      true,
      true,
    );
  };

  /** Client-side quest triggers after arriving at a position */
  const runQuestTriggers = (
    data: {
      sector: number;
      longitude: number;
      latitude: number;
    },
    forceCheck = false,
  ) => {
    const userData = userRef.current;
    if (!userData) return;
    const { shouldCheckQuest, dialogQuestIds } = getArrivalQuestTriggers(
      userData,
      data,
    );
    for (const questId of dialogQuestIds) {
      // The Wake marker also carries later conversations. Its first arrival starts combat.
      if (inExam && questId === TUTORIAL_GENIN_EXAM_QUEST_ID) continue;
      setLogbookModalQuestId(questId);
    }
    // The global mutation handler reports transport failures. Arrival does not wait on quest UI.
    if (shouldCheckQuest || forceCheck) void checkQuest().catch(() => undefined);
  };

  /** Animate the marker tile-by-tile along a path, keeping the camera on it */
  const animateWalk = async (
    path: NonNullable<ReturnType<PathCalculator["getShortestPath"]>>,
    location: string,
    enteredOnFoot = false,
  ) => {
    const last = path.at(-1);
    if (!userData || !last) return;
    // Local steering already walked every edge of a predicted arrival.
    if (enteredOnFoot) {
      if (mountedRef.current && canAttemptAwakeAction(userRef.current))
        placeOwnMarker(last, sectorRef.current, location);
      return;
    }
    walkAnimatingRef.current = true;
    for (const tile of path) {
      if (
        !mountedRef.current ||
        moveSupersededRef.current ||
        !canAttemptAwakeAction(userRef.current)
      )
        break;
      const before = animatedPositionRef.current ?? {
        x: userData.longitude,
        y: userData.latitude,
      };
      if (before.x === tile.col && before.y === tile.row) continue;
      const motion = publishMotionStep(
        userData.userId,
        { sector: sectorRef.current, ...before },
        { sector: sectorRef.current, x: tile.col, y: tile.row },
      );
      placeOwnMarker(tile, sectorRef.current, location);
      await sleep(motion?.vault?.duration ?? SECTOR_WALK_STEP_MS);
      if (motion && motionStepsRef.current.get(userData.userId) === motion)
        motionStepsRef.current.delete(userData.userId);
    }
    walkAnimatingRef.current = false;
  };

  /** A profile poll can load the destination roster before the animated border step. */
  const enterSector = (destination: number) => {
    if (sectorRef.current === destination) return;
    sectorRef.current = destination;
    // Either the profile or the animation can arrive first. Recheck the directory on both.
    setArrivalRevision((revision) => revision + 1);
  };

  /** Reuse a loaded sector for navigation and refresh the scene at the new origin. */
  const reAnchorToSector = (sector: number, col: number, row: number): boolean => {
    const registry = travel.scene.current;
    const grid = registry?.sectors.get(sector)?.grid;
    if (!registry || !grid) return false;
    enterSector(sector);
    gridRef.current = grid;
    pathFinderRef.current = new PathCalculator(grid);
    originRef.current = grid.getHex({ col, row });
    animatedPositionRef.current = { x: col, y: row };
    registry.reAnchor();
    return true;
  };

  /**
   * Animate the marker along a path expressed in unified window coordinates,
   * re-anchoring into each sector as the path crosses a border - so a
   * cross-border walk plays as one continuous motion with no pause.
   */
  const animateWindowPath = async (
    unifiedPath: NonNullable<ReturnType<PathCalculator["getShortestPath"]>>,
    location: string,
  ) => {
    const nav = windowNavRef.current;
    if (!userData || !nav || !unifiedPath.length) return;
    walkAnimatingRef.current = true;
    for (const unifiedTile of unifiedPath.slice(1)) {
      if (
        !mountedRef.current ||
        moveSupersededRef.current ||
        !canAttemptAwakeAction(userRef.current)
      )
        break;
      const before = {
        sector: sectorRef.current,
        ...(animatedPositionRef.current ?? {
          x: userData.longitude,
          y: userData.latitude,
        }),
      };
      const local = nav.fromUnified(unifiedTile);
      const sector = nav.sectorAt(local.dx, local.dy);
      if (sector === undefined) break;
      if (sector !== sectorRef.current) {
        if (!reAnchorToSector(sector, local.col, local.row)) break;
      }
      const hex = gridRef.current?.getHex({ col: local.col, row: local.row });
      if (!hex) continue;
      const motion = publishMotionStep(userData.userId, before, {
        sector,
        x: local.col,
        y: local.row,
      });
      placeOwnMarker(hex, sector, location);
      await sleep(motion?.vault?.duration ?? SECTOR_WALK_STEP_MS);
      if (motion && motionStepsRef.current.get(userData.userId) === motion)
        motionStepsRef.current.delete(userData.userId);
    }
    walkAnimatingRef.current = false;
  };

  /**
   * Animate one leg of a journey and pipeline what follows it: a border
   * crossing (carrying the landing tile when the click was in the adjacent
   * sector) is requested while the steps animate, so its round trip is
   * hidden behind the walk and the border costs no extra pause.
   * Building entry commits the profile first so its page can use the confirmed position
   * while the remaining walking animation finishes.
   */
  const runJourneySegment = async (
    data: {
      sector: number;
      longitude: number;
      latitude: number;
      location: string;
    },
    walk: Promise<void>,
    mutation: MoveUpdateOptions,
    requestTarget: TravelSnapshot["routeTarget"],
    isPositionCommitted = false,
  ): Promise<void> => {
    if (!userData || !mountedRef.current) return;
    // The crossing round trip is fired while the steps animate. When the
    // clicked tile lies in the sector across this border, the character keeps
    // walking straight across it CLIENT-SIDE the instant it reaches the edge,
    // and the server response is reconciled in the background - so the border
    // never stalls the animation.
    let crossingPromise: ReturnType<typeof moveStepAsync> | null = null;
    let crossDest: TravelSnapshot["routeTarget"] = null;
    const legEnd = { x: data.longitude, y: data.latitude };
    const cross = pendingCrossRef.current;
    if (
      isActiveRef.current &&
      cross &&
      routeTargetRef.current === requestTarget &&
      isOnSectorMapEdge(sectorMap, cross, legEnd)
    ) {
      pendingCrossRef.current = null;
      crossDest = beginCrossing(cross);
      crossingPromise = moveStepAsync(buildCrossingPayload(cross, legEnd, crossDest));
      // Attach a rejection handler immediately; handleCrossing awaits the
      // original promise after the walk and lets the movement error handler recover.
      void crossingPromise.catch(() => undefined);
    }
    // onMutate already started this walk; crossing requests may overlap it
    // only after the preceding move has committed.
    await walk;
    if (!mountedRef.current || moveSupersededRef.current) {
      // Finish any pre-fired crossing before onSettled refreshes the profile.
      await crossingPromise?.catch(() => undefined);
      return;
    }
    if (crossingPromise) {
      await handleCrossing(
        crossingPromise,
        crossDest,
        legEnd,
        data.location,
        mutation,
        requestTarget,
      );
      return;
    }
    // Reconcile even when a stale client map could not animate a path.
    snapMovementPosition(data);
    // Update all state only once at the end to avoid excessive re-renders
    setPosition(legEnd);
    if (!isPositionCommitted)
      await commitMovePosition(
        {
          sector: data.sector,
          location: data.location,
          longitude: data.longitude,
          latitude: data.latitude,
        },
        mutation,
      );
    // Update surrounding users state at the end
    publishSurroundings();
    if (!isPositionCommitted) runQuestTriggers(data);
  };

  // Crossing steps that are pre-fired during walk animations resolve
  // through this handler-less mutation; their responses are applied via
  // applyCrossing exactly when the local animation reaches the border
  const moveStepAsync = useSceneMutation({
    mutationKey: getMutationKey(api.travel.moveInSector),
    mutationFn: (input: RouterInputs["travel"]["moveInSector"]) =>
      utils.client.travel.moveInSector.mutate(input),
    meta: { handlesTransportError: true },
    onSuccess: async (result) => {
      if (result.success && result.data) showActionReadinessToast(result);
    },
  });

  /**
   * Assemble the travel.moveInSector input for a single step from `from` to
   * `dest` within `sectorId`, including the avatar/identity fields the server
   * broadcasts to other clients. The avatar falls back to IMG_AVATAR_DEFAULT
   * so users without a custom avatar can still move.
   */
  const buildStepPayload = (
    from: SectorPoint,
    dest: SectorPoint,
    sectorId: number,
  ) => ({
    curLongitude: from.x,
    curLatitude: from.y,
    arrival: travel.scene.current?.walker.arrival(sectorId, dest.x, dest.y),
    longitude: dest.x,
    latitude: dest.y,
    sector: sectorId,
    avatar: userData?.avatar || IMG_AVATAR_DEFAULT,
    avatarLight: userData?.avatarLight || userData?.avatar || IMG_AVATAR_DEFAULT,
    villageId: userData?.villageId ?? null,
    battleId: userData?.battleId ?? null,
    username: userData?.username ?? "",
    level: userData?.level ?? 0,
  });

  /**
   * Build a moveInSector payload that targets a tile ONE step beyond the
   * border (an out-of-range coordinate like y=-1 or x=map.width), which the
   * server resolves as a sector crossing rather than an in-sector move. An
   * optional `dest` rides along as destLongitude/destLatitude so the crossing
   * lands directly on the clicked tile in the adjacent sector.
   */
  const buildCrossingPayload = (
    direction: SectorMapEdge,
    from: SectorPoint,
    dest?: SectorPoint | null,
  ) => {
    return {
      ...buildStepPayload(
        from,
        beyondSectorMapEdge(sectorMap, direction, from),
        sectorRef.current,
      ),
      ...(dest ? { destLongitude: dest.x, destLatitude: dest.y } : {}),
    };
  };

  /**
   * Track the sector across this border independently of later clicks.
   * If it holds the final destination, include that tile in the crossing
   * request so the server can commit the rest of the walk in one move.
   */
  const beginCrossing = (direction: SectorMapEdge) => {
    occupationReads.pause(sectorRef.current, userRef.current?.occupation);
    const pending = pendingWorldTargetRef.current;
    if (!pending) return null;
    const sectors = stream.read();
    const current = sectors.find((candidate) => candidate.sector === sectorRef.current);
    if (!current) return null;
    const { dx, dy } = sectorMapEdgeOffset(direction);
    const adjacent = sectors.find(
      (candidate) =>
        candidate.dx === current.dx + dx && candidate.dy === current.dy + dy,
    );
    crossingSectorRef.current = adjacent?.sector ?? null;
    return adjacent?.sector === pending.sector ? pending : null;
  };

  /**
   * Re-anchor the character into the (already rendered) destination sector
   * at the border entry tile, then animate the server-committed remainder of
   * the walk to the landing tile - all client-side, no further round trips.
   */
  const applyCrossing = async (
    data: {
      sector: number;
      longitude: number;
      latitude: number;
      location: string;
      entryLongitude?: number | null;
      entryLatitude?: number | null;
    },
    mutation: MoveUpdateOptions,
    requestTarget: TravelSnapshot["routeTarget"],
  ) => {
    if (!userData || moveSupersededRef.current) return;
    const hasQueuedTarget = routeTargetRef.current !== requestTarget;
    if (!hasQueuedTarget) pendingCrossRef.current = null;
    enterSector(data.sector);
    // A diagonal stride may land one row away from the mapped entry. Replaying
    // that leg as a click route would pull the moving camera back to the border.
    const onFoot = travel.scene.current?.walker.isLanding({
      sector: data.sector,
      col: data.longitude,
      row: data.latitude,
    });
    const entry = {
      x: onFoot ? data.longitude : (data.entryLongitude ?? data.longitude),
      y: onFoot ? data.latitude : (data.entryLatitude ?? data.latitude),
    };
    // A rendered destination keeps walking in its frame, with no scene rebuild.
    const anchored = reAnchorToSector(data.sector, entry.x, entry.y);
    if (anchored) {
      // Place the marker at the entry tile instantly: the userData sync
      // effect would otherwise ANIMATE it from the old edge coordinates,
      // which sit at the far side of the new sector's frame
      void updateUsersList(
        {
          ...userData,
          sector: data.sector,
          longitude: entry.x,
          latitude: entry.y,
          location: data.location,
        } as UserData,
        true,
        true,
      );
    } else {
      // The grid may arrive before the profile refresh. Resume at the committed
      // landing since the walk from the entry tile cannot play without a grid.
      originRef.current = undefined;
      animatedPositionRef.current = { x: data.longitude, y: data.latitude };
    }
    setPosition({ x: data.longitude, y: data.latitude });
    // Route onward or re-point the target NOW: any await below yields to
    // the movement effect, which must never see the pre-crossing target
    // coordinates against the new sector's grid
    const pendingTarget = pendingWorldTargetRef.current;
    // Queued tiles retain their sector; continueMovement routes them from the committed landing.
    if (!hasQueuedTarget && pendingTarget) {
      // Continue toward the clicked tile; offsets are recomputed relative
      // to the sector just landed in, so diagonal targets take their
      // second hop instead of stopping here
      const landedEntry = stream
        .read()
        .find((candidate) => candidate.sector === data.sector);
      const targetEntry = stream
        .read()
        .find((candidate) => candidate.sector === pendingTarget.sector);
      const landedMap = landedEntry?.map;
      if (landedEntry && targetEntry && landedMap) {
        routeTowardWorldTarget(
          pendingTarget,
          { col: data.longitude, row: data.latitude },
          landedMap,
          targetEntry.dx - landedEntry.dx,
          targetEntry.dy - landedEntry.dy,
        );
      } else {
        setTarget(null);
      }
    } else if (!hasQueuedTarget) {
      setTarget({ x: data.longitude, y: data.latitude });
    }
    await commitMovePosition(
      {
        sector: data.sector,
        longitude: data.longitude,
        latitude: data.latitude,
        location: data.location,
      },
      mutation,
    );
    // Walk the committed remainder from the entry tile to the landing tile
    const hasRemainder = data.longitude !== entry.x || data.latitude !== entry.y;
    if (anchored && hasRemainder && originRef.current) {
      const finalHex = findHex(gridRef.current, {
        x: data.longitude,
        y: data.latitude,
      });
      const path = finalHex
        ? pathFinderRef.current?.getShortestPath(
            originRef.current,
            finalHex,
            travel.scene.current?.routeFilter(sectorRef.current),
          )
        : undefined;
      if (path) {
        await animateWalk(path, data.location);
      } else if (finalHex) {
        // The server committed the landing tile; without a client path,
        // reconcile instantly rather than desync
        placeOwnMarker(finalHex, data.sector, data.location);
      }
      continueMovement();
      publishSurroundings();
    }
    runQuestTriggers(data, true);
  };

  /**
   * Resolve a border crossing. When the clicked tile is in the adjacent
   * sector, the character walks straight across CLIENT-SIDE (via the unified
   * window path) without waiting for the server, and the crossing mutation is
   * reconciled once it returns. Otherwise (multi-hop, or no client path) it
   * falls back to the server-driven re-anchor.
   */
  const handleCrossing = async (
    crossingPromise: ReturnType<typeof moveStepAsync>,
    crossDest: TravelSnapshot["routeTarget"],
    edge: SectorPoint,
    location: string,
    mutation: MoveUpdateOptions,
    requestTarget: TravelSnapshot["routeTarget"],
  ) => {
    const nav = windowNavRef.current;
    // Every cylindrical-grid neighbor is aligned, so a click into an adjacent
    // sector can animate across the border without a scene rebuild. Rapid
    // crossings can leave the window centered elsewhere, so the edge sits at
    // its own sector's offset rather than the center's.
    if (crossDest && nav) {
      const here = nav.offsetOf(sectorRef.current);
      const destOffset = nav.offsetOf(crossDest.sector);
      const startU = here && nav.toUnified(here.dx, here.dy, edge.x, edge.y);
      const goalU = destOffset
        ? nav.toUnified(destOffset.dx, destOffset.dy, crossDest.x, crossDest.y)
        : undefined;
      const navPath =
        startU && goalU
          ? nav.pathFinder.getShortestPath(
              startU,
              goalU,
              travel.scene.current?.routeFilter(nav),
            )
          : undefined;
      if (navPath && navPath.length > 1) {
        if (requestTarget && routeTargetRef.current === requestTarget) {
          // Advancing the route keeps its selection identity so transport recovery owns it too.
          Object.assign(requestTarget, crossDest);
          pendingWorldTargetRef.current = null;
        }
        await animateWindowPath(navPath, location);
        await reconcileCrossing(await crossingPromise, mutation, requestTarget);
        return;
      }
    }
    // Server-driven fallback: wait for the crossing, then re-anchor
    const crossingRes = await crossingPromise;
    if (crossingRes.success && crossingRes.data) {
      await applyCrossing(
        crossingRes.data,
        {
          ...mutation,
          fieldTimerId: crossingRes.interruptedFieldTimerId ?? mutation.fieldTimerId,
          userRecovery: crossingRes.userRecovery ?? mutation.userRecovery,
        },
        requestTarget,
      );
      return;
    }
    await reconcileCrossing(crossingRes, mutation, requestTarget);
  };

  /**
   * Record a committed move in the profile. Moves are serialized, so its tile is the latest
   * position even when another mutation, such as a quest check sent in the same batch,
   * reconciled the profile first and the move's revision no longer matches. Leaving that
   * profile on the old sector would hide the viewer's own marker in the new one.
   */
  const commitMovePosition = async (
    position: { sector: number; longitude: number; latitude: number; location: string },
    mutation: MoveUpdateOptions,
  ) => {
    const patch = getTravelPositionPatch(
      { ...position, updatedAt: new Date() },
      mutation.fieldTimerId,
    );
    if (await updateUser(patch, mutation)) return;
    const current = userRef.current;
    if (
      !moveSupersededRef.current &&
      current &&
      (current.sector !== position.sector ||
        current.longitude !== position.longitude ||
        current.latitude !== position.latitude ||
        current.location !== position.location ||
        (mutation.fieldTimerId &&
          getDepartureFieldTimerId(current.questData) === mutation.fieldTimerId))
    )
      await updateUser(patch);
  };

  /** Restore every movement ref together so the next request uses the server tile. */
  const snapMovementPosition = (data: {
    sector: number;
    longitude: number;
    latitude: number;
    location: UserData["location"];
  }) => {
    if (!userData || !mountedRef.current) return;
    if (data.sector !== sectorRef.current) {
      if (!reAnchorToSector(data.sector, data.longitude, data.latitude)) {
        enterSector(data.sector);
        originRef.current = undefined;
      }
    } else {
      originRef.current = gridRef.current?.getHex({
        col: data.longitude,
        row: data.latitude,
      });
    }
    animatedPositionRef.current = { x: data.longitude, y: data.latitude };
    void updateUsersList({ ...userData, ...data } as UserData, true, true);
  };

  const refreshMovementPosition = async (
    requestTarget: TravelSnapshot["routeTarget"],
  ) => {
    // Drop the failed request, but retain any destination selected while it was pending.
    if (routeTargetRef.current === requestTarget) {
      setTarget(null);
    }
    await utils.profile.getUser.invalidate();
    if (!mountedRef.current) return;
    const freshUser = utils.profile.getUser.getData()?.userData;
    if (freshUser) {
      snapMovementPosition(freshUser);
      setPosition({ x: freshUser.longitude, y: freshUser.latitude });
      publishSurroundings();
    }
  };

  /** Commit the server result after an optimistic client walk. */
  const reconcileCrossing = async (
    res: Awaited<ReturnType<typeof moveStepAsync>>,
    mutation: MoveUpdateOptions,
    requestTarget: TravelSnapshot["routeTarget"],
  ) => {
    if (moveSupersededRef.current) return;
    if (res.success && res.data) {
      const d = res.data;
      snapMovementPosition(d);
      // A completed request owns only its destination; later clicks must survive reconciliation.
      if (routeTargetRef.current === requestTarget) setTarget(null);
      setPosition({ x: d.longitude, y: d.latitude });
      await commitMovePosition(
        {
          sector: d.sector,
          longitude: d.longitude,
          latitude: d.latitude,
          location: d.location,
        },
        {
          ...mutation,
          fieldTimerId: res.interruptedFieldTimerId ?? mutation.fieldTimerId,
          userRecovery: res.userRecovery ?? mutation.userRecovery,
        },
      );
      publishSurroundings();
      // runQuestTriggers(…, true) issues checkQuest itself
      runQuestTriggers(d, true);
    } else {
      // Attacked (success without data) or rejected: re-sync from the server
      showMutationToast(res);
      if (res.userRecovery) await updateUser(res, { ...mutation, refetch: false });
      await refreshMovementPosition(requestTarget);
    }
  };

  const [isMoving, setMoving] = useState(false);
  const [metGuide, setMetGuide] = useState<{ x: number; y: number }>();
  const movementUiPending = useRef(false);
  const autoAttackRef = useRef(() => {});
  const publishMovementStatus = (pending: boolean, arrival = arrivalNpc) => {
    if (pending && !arrival && !npcDialog && !trials?.report) return;
    if (pending !== movementUiPending.current) {
      movementUiPending.current = pending;
      setMoving(pending);
    }
  };
  const offerNpcArrival = (npc: SectorUser) => {
    // A roaming NPC can meet the walker before the server confirms the move.
    publishMovementStatus(movePendingRef.current, npc);
    setArrivalNpc(npc);
  };
  const executeMove = useSceneMutation({
    mutationKey: getMutationKey(api.travel.moveInSector),
    mutationFn: ({
      path: _path,
      ...input
    }: RouterInputs["travel"]["moveInSector"] & { path?: TerrainHex[] }) =>
      utils.client.travel.moveInSector.mutate(input),
    onMutate: (input) => {
      movePendingRef.current = true;
      if (travelSnapshot.current.follow) setMetGuide(undefined);
      publishMovementStatus(true);
      if (!input.arrival) document.body.style.cursor = "wait";
      const targetHex = gridRef.current?.getHex({
        col: input.longitude,
        row: input.latitude,
      });
      const path =
        input.sector === sectorRef.current && originRef.current && targetHex
          ? input.arrival
            ? [targetHex]
            : (input.path ??
              pathFinderRef.current?.getShortestPath(originRef.current, targetHex))
          : undefined;
      // Returning the promise inside the context lets the request start now.
      // Awaiting it here would put the animation in front of the network call.
      const walk = path
        ? animateWalk(path, userRef.current?.location ?? "", !!input.arrival)
        : Promise.resolve();
      void walk.catch(() => undefined);
      return {
        walk,
        entryCommitted: false,
        target: moveTargetRef.current,
        sector: prepareSectorUpdate(),
        field: prepareFieldUpdate?.(),
        userRevision: prepareUserUpdate(),
      };
    },
    onSuccess: async (res, input, context) => {
      if (res.success && res.data) showActionReadinessToast(res);
      const walk = context?.walk ?? Promise.resolve();
      const mutation = {
        revision: context?.userRevision,
        fieldTimerId: res.interruptedFieldTimerId,
        refetch: false,
        userRecovery: res.userRecovery,
      };
      const data = res.data;
      if (!res.success || !data) {
        await walk;
        if (mountedRef.current) await reconcileCrossing(res, mutation, context?.target);
        return;
      }
      if (data.sector !== input.sector) {
        await walk;
        if (mountedRef.current) await applyCrossing(data, mutation, context?.target);
        return;
      }
      if (context?.field && res.interruptedFieldTimerId)
        void interruptFieldTimer(res.interruptedFieldTimerId, context.field);
      if (data.longitude !== input.longitude || data.latitude !== input.latitude) {
        await walk;
        if (mountedRef.current) await reconcileCrossing(res, mutation, context?.target);
        return;
      }
      const entry = buildingEntryRef.current;
      if (
        entry &&
        mountedRef.current &&
        isActiveRef.current &&
        entry.sector === data.sector &&
        entry.service.longitude === data.longitude &&
        entry.service.latitude === data.latitude
      ) {
        // Confirm the position before building actions can mutate the same character.
        await commitMovePosition(data, mutation);
        if (context) context.entryCommitted = true;
        runQuestTriggers(data);
        if (
          buildingEntryRef.current === entry &&
          mountedRef.current &&
          isActiveRef.current
        ) {
          buildingEntryRef.current = null;
          setWalkingToBuilding(true);
          void router.push(entry.service.route);
        }
      }
      await runJourneySegment(
        data,
        walk,
        mutation,
        context?.target,
        context?.entryCommitted,
      );
      // Crossings retain their destination read; ordinary movement keeps this exact key current.
      if (userRef.current?.sector === input.sector && context?.sector) {
        const walking =
          !!input.arrival &&
          !isAutoAttackActive(autoAttackMode, userRef.current, input.sector) &&
          !context.entryCommitted;
        const applied = await updateSector(true, context.sector, !walking);
        // A later successful patch supersedes any queued recovery for a stale snapshot.
        if (walking) refreshWalkingSector(applied ? undefined : input.sector);
      }
    },
    onError: async (_error, _input, context) => {
      await context?.walk.catch(() => undefined);
      if (!mountedRef.current) return;
      showMutationToast({
        success: false,
        message: "Could not confirm your move. Please try again.",
      });
      await refreshMovementPosition(context?.target ?? moveTargetRef.current);
    },
    // React Query stays pending until animation, reconciliation and any
    // crossing finish, preserving the ANBU auto-attack and movement gates.
    onSettled: async (result, _error, input, context) => {
      walkAnimatingRef.current = false;
      movePendingRef.current = false;
      movePathRef.current = undefined;
      moveSupersededRef.current = false;
      crossingSectorRef.current = null;
      if (mountedRef.current) {
        occupationReads.resume();
        const entry = buildingEntryRef.current;
        const isEntryAtDestination =
          !!entry &&
          entry.sector === sectorRef.current &&
          entry.service.longitude === originRef.current?.col &&
          entry.service.latitude === originRef.current.row;
        if (isEntryAtDestination) {
          // The player may have clicked Enter after this move was already accepted.
          buildingEntryRef.current = null;
          enterBuilding(entry.service);
        }
        setWalkingToBuilding(false);
        if (!buildingEntryRef.current) setOpeningServiceId(null);
        publishMovementStatus(false);
        if (!input?.arrival) document.body.style.cursor = "default";
        continueMovement();
        if (!isEntryAtDestination) autoAttackRef.current();
        const arrived = result?.success && result.data;
        const guide = travelSnapshot.current.follow;
        if (!movePendingRef.current && arrived) {
          if (!guide) void completeTutorialAction("sectorWalk");
          else
            setMetGuide(
              arrived.sector === sectorRef.current &&
                oddQHexDistance(
                  arrived.longitude,
                  arrived.latitude,
                  guide.x,
                  guide.y,
                ) <= 1
                ? guide
                : undefined,
            );
        }
      } else if (!context?.entryCommitted) {
        // Navigation can outlive a committed move. Refresh rather than apply an
        // older location over a later action in this account's profile cache.
        await utils.profile.getUser.invalidate();
      }
    },
  });

  const move = (input: Parameters<typeof executeMove>[0]) => {
    const scene = travel.scene.current;
    const target = gridRef.current?.getHex({
      col: input.longitude,
      row: input.latitude,
    });
    if (
      scene &&
      !input.arrival &&
      target &&
      originRef.current &&
      pathFinderRef.current
    ) {
      const path = scene.walkPath(pathFinderRef.current, originRef.current, target);
      if (!path) {
        setTarget(null);
        buildingEntryRef.current = null;
        setOpeningServiceId(null);
        showMutationToast({
          success: false,
          message: "No clear route there. Try another approach.",
        });
        return;
      }
      input = { ...input, path };
    }
    // Global mutation guards may yield before onMutate; reserve the move and its selected route now.
    movePendingRef.current = true;
    moveTargetRef.current = routeTargetRef.current;
    movePathRef.current = input.path;
    void executeMove(input).catch(() => undefined);
  };

  /** One entry action queues the walk and opens its page once the server confirms arrival. */
  const enterBuilding = (service: VillageStructure) => {
    if (
      sectorRef.current !== sector ||
      buildingEntryRef.current ||
      !isActiveRef.current
    )
      return;
    if (!canAttemptAwakeAction(userRef.current)) {
      showMutationToast({
        success: false,
        message: "You cannot enter a building right now.",
      });
      return;
    }
    if (!gridRef.current?.getHex({ col: service.longitude, row: service.latitude })) {
      showMutationToast({
        success: false,
        message: "This building is outside the current map.",
      });
      return;
    }
    props.onBuildingEntry();
    if (
      !movePendingRef.current &&
      originRef.current?.col === service.longitude &&
      originRef.current.row === service.latitude
    ) {
      setTarget(null);
      void router.push(service.route);
      return;
    }
    buildingEntryRef.current = { service, sector: sectorRef.current };
    setOpeningServiceId(service.id);
    setTarget({ x: service.longitude, y: service.latitude });
  };

  /** Step one tile beyond the border: the server resolves this as a crossing */
  const moveAcrossBorder = (direction: SectorMapEdge, from: SectorPoint) => {
    if (!userData) return;
    const dest = beginCrossing(direction);
    move(buildCrossingPayload(direction, from, dest));
  };

  /**
   * Route toward a tile in another sector: walk to the matching border and
   * step across; called again after each crossing until the target sector is
   * reached (relDx/relDy are the target's window offsets relative to where
   * the character currently is).
   */
  const routeTowardWorldTarget = (
    worldTarget: { sector: number; x: number; y: number },
    origin: { col: number; row: number },
    currentMap: NormalizedSectorMap,
    relDx: number,
    relDy: number,
  ) => {
    if (relDx === 0 && relDy === 0) {
      setTarget({ x: worldTarget.x, y: worldTarget.y });
      return;
    }
    const primary =
      relDx > 0 ? "east" : relDx < 0 ? "west" : relDy > 0 ? "north" : "south";
    const along = primary === "north" || primary === "south" ? origin.col : origin.row;
    const edge = findNearestWalkableEdgeTile(
      currentMap,
      primary,
      sectorMapEdgeCell(currentMap, primary, along),
    );
    if (!edge) return;
    // Even an already-reached edge goes through the movement effect, so a
    // click during an optimistic walk cannot issue an overlapping crossing.
    setTarget(edge, { direction: primary, destination: worldTarget });
  };

  const { mutate: rob, isPending: isRobbing } = api.travel.robPlayer.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      if (result.success || result.battleId || result.userRecovery)
        await updateUser(result, { revision, refetch: false });
      showMutationToast(result);
    },
    onError: (error) => {
      showMutationToast({ success: false, message: error.message });
    },
  });

  const { prepareCombatEntry, loadBattle } = useCombatEntry();
  const { mutate: attack, isPending: isAttacking } = api.combat.attackUser.useMutation({
    onMutate: () => {
      prepareCombatEntry();
      return prepareUserUpdate();
    },
    onSuccess: async (data, _variables, revision) => {
      document.body.style.cursor = "default";
      if (data.success) {
        if (data.battleId) loadBattle(data.battleId, data.battle);
        showActionReadinessToast(data);
        await updateUser(data, { revision, refetch: false });
      } else {
        if (data.userRecovery) await updateUser(data, { revision, refetch: false });
        showMutationToast({
          success: false,
          message: data.message,
        });
      }
    },
    onError: () => {
      document.body.style.cursor = "default";
    },
  });

  /** Start a battle with a user standing on the player's tile, in this tile's biome. */
  const attackSectorUser = (target: SectorUser) =>
    attack({
      originSocketId: pusher?.connection.socket_id,
      userId: target.userId,
      longitude: target.longitude,
      latitude: target.latitude,
      sector: sectorRef.current,
      asset: originRef.current?.battleBiome,
    });

  const { mutate: interactNpc, isPending: isInteracting } =
    api.overworldAi.interactWithOverworldAi.useMutation({
      /** Applies battle/dialog results and refreshes state after an overworld NPC interaction. */
      onMutate: () => ({
        revision: prepareUserUpdate(),
        inventory: prepareInventoryUpdate(),
        sector,
      }),
      onSuccess: async (data, variables, snapshot) => {
        const profileApplied = await updateUser(data, { revision: snapshot.revision });
        showOverworldInteractionToast(data);
        // A dialog choice either continues with the NPC's next dialog or ends the conversation.
        if (data.success && data.dialog) {
          setNpcDialog(data.dialog);
        } else if (variables.dialogContentId) {
          setNpcDialog(null);
        }
        // A giver can charge entry items and open the first dialog in the same visit.
        const granted = !!data.grantedQuestId;
        const grantedOrReplied = granted || !!variables.dialogContentId;
        if (data.success && !data.battleId && (grantedOrReplied || !data.dialog)) {
          // Recovery can confirm activity alone while the Logbook still needs the grant or reply.
          if (grantedOrReplied && !profileApplied && data.userRecovery)
            await updateUser(undefined, { revision: snapshot.revision });
          void Promise.allSettled([
            updateInventory(
              profileApplied && !data.itemsChanged && data.inventoryChanges
                ? (rows) => getInventoryQuantities(rows, data.inventoryChanges)
                : undefined,
              snapshot.inventory,
            ),
            refreshQuestProgress(utils),
          ]);
        } else if (data.itemsChanged) {
          void updateInventory(undefined, snapshot.inventory);
        }
        if (!data.success || granted || (!data.battleId && !data.dialog)) {
          // Placements and public quest locations can change with the interaction. The
          // server rechecks the next interaction, so the controls need not wait for this read.
          void utils.travel.getSectorData.invalidate({ sector: snapshot.sector });
        }
        if (data.rewardChoicePending) {
          void openRewardChoice();
        }
      },
      onSettled: (_data, error, variables, snapshot) => {
        if (!error) return;
        // Keep the default error toast while reconciling a possible grant or spent dialog branch.
        if (variables.dialogContentId) setNpcDialog(null);
        if (!snapshot) return;
        void Promise.allSettled([
          updateUser(undefined, { revision: snapshot.revision }),
          updateInventory(undefined, snapshot.inventory),
          refreshQuestProgress(utils),
          refreshQuestView(utils.quests.getPendingRewardChoices),
          utils.travel.getSectorData.invalidate({ sector: snapshot.sector }),
        ]);
      },
    });

  /**
   * Starts interaction with an overworld NPC on the player's tile.
   * Records the placement version so subsequent dialog requests target the same NPC instance.
   */
  const interactWithNpc = (npc: SectorUser): boolean => {
    // A new interaction must not replace the placement an open dialog's choices target.
    if (movePendingRef.current || isInteracting || !npc.npcPlacementId || npcDialog)
      return false;
    const user = userRef.current;
    if (!user) return false;
    pendingNpcInteractRef.current = {
      key: travelActorKey(npc),
      name: npc.username,
      sector: user.sector,
      longitude: user.longitude,
      latitude: user.latitude,
      placementId: npc.npcPlacementId,
      positionVersion: npc.npcPositionVersion ?? 0,
      copy: npc.npcCopy ?? 0,
    };
    interactNpc({
      placementId: npc.npcPlacementId,
      positionVersion: npc.npcPositionVersion ?? 0,
      copy: npc.npcCopy ?? 0,
    });
    return true;
  };

  /** Interact with an NPC in reach or walk toward its nearest group member. */
  const handleNpcTileInteraction = (placementId: string, copy = 0): boolean => {
    const origin = originRef.current;
    // A roaming group is addressed through whichever member is closest to the player.
    const members = liveNpcs().filter(
      (u) => u.npcPlacementId === placementId && (u.npcCopy ?? 0) === copy,
    );
    const distance = (u: SectorUser) =>
      origin
        ? oddQHexDistance(u.longitude, u.latitude, origin.col, origin.row)
        : Number.POSITIVE_INFINITY;
    const npc = members.sort((a, b) => distance(a) - distance(b))[0];
    if (!npc) {
      // Refresh a despawned placement and let the tap reach the tile beneath it.
      void utils.travel.getSectorData.invalidate();
      return false;
    }
    if (distance(npc) <= npcReach(npc)) {
      // Tapping a speaker must offer the story before rolling an ordinary job.
      if (field?.story.meeting?.npc.npcPlacementId === placementId && !copy)
        offerNpcArrival(npc);
      else interactWithNpc(npc);
    } else {
      setTarget({ x: npc.longitude, y: npc.latitude });
    }
    return true;
  };

  // Track mount state and reset the cursor on unmount
  useEffect(() => {
    mountedRef.current = true;
    const arrivals = arrivalsRef.current;
    return () => {
      mountedRef.current = false;
      clearTimeout(arrivals.timer);
      arrivals.timer = undefined;
      arrivals.queued.clear();
      arrivals.wanted.clear();
      document.body.style.cursor = "default";
    };
  }, []);

  // Listen to websocket events for this sector
  useEffect(() => {
    if (pusher) {
      // A building visit shows the viewer and story actors, never live player arrivals.
      if (props.storyVisit) return;
      // Confirmed moves can arrive out of order, even while the scene is loading.
      // Keep their server times through departures. Cosmetic footing only orders offsets.
      const { lastMove, wanted, earlyFootings, footings, staged } = arrivalsRef.current;
      // The channel can switch ahead of the animated marker. Stage changes against
      // the authenticated destination row until that roster becomes the live list.
      const destinationRow = (userId: string) =>
        sectorRef.current !== props.sector
          ? utils.travel.getSectorData
              .getData({ sector: props.sector })
              ?.users.find((user) => user.userId === userId)
          : undefined;
      const stageDestination = (userId: string): PendingArrival | undefined => {
        const { loading } = arrivalsRef.current;
        if (loading) {
          const pending = loading.get(userId);
          if (pending !== undefined) return pending ?? undefined;
          const entry = {};
          loading.set(userId, entry);
          return entry;
        }
        const row = destinationRow(userId);
        if (!row) return;
        const requested = wanted.get(userId);
        if (staged.has(row) && staged.get(row) !== requested) return;
        const pending = requested ?? {};
        wanted.set(userId, pending);
        staged.set(row, pending);
        return pending;
      };
      // Only a matching tile or move can authorize an offset. Wait for the
      // authenticated row and scene independently of socket delivery order.
      const receiveFooting = (
        point: FootingEvent,
        player = usersRef.current.find((u) => u.userId === point.userId),
      ) => {
        const id = point.userId;
        if ((footings.get(id)?.at ?? -Infinity) >= point.at) return;
        if (!wanted.has(id)) {
          if (player?.status !== "AWAKE" || player.isNpc) return;
          if (travel.scene.current) {
            footings.delete(id);
            return travel.scene.current.receiveFooting(point);
          }
        }
        footings.set(id, point);
      };
      return subscribeSharedChannel(pusher, props.sector.toString(), {
        footing: (data: FootingEvent) => {
          const id = data.userId;
          const move = lastMove.get(id);
          if (
            data.sector !== props.sector ||
            id === userRef.current?.userId ||
            data.at < (move?.at ?? -Infinity) ||
            !insideTravelCell(data)
          )
            return;
          const player = usersRef.current.find((u) => u.userId === id);
          if (player && (player.isNpc || player.status !== "AWAKE")) return;
          if (
            wanted.has(id) || remoteWalksRef.current.has(id)
              ? move && sameTravelCell(move, data)
              : player?.longitude === data.col && player.latitude === data.row
          )
            return receiveFooting(data, player);

          keepEarlyFooting(earlyFootings, data);
        },
        health: ({
          userId,
          curHealth,
          maxHealth,
        }: Pick<UserData, "userId" | "curHealth" | "maxHealth">) => {
          if (userId === userRef.current?.userId) return;
          const pending = stageDestination(userId) ?? wanted.get(userId);
          if (pending) {
            pending.presence = { ...pending.presence, curHealth, maxHealth };
            return;
          }
          if (sectorRef.current !== props.sector) return;
          const index = usersRef.current.findIndex((u) => u.userId === userId);
          const user = usersRef.current[index];
          if (!user || user.isNpc) return;
          usersRef.current[index] = { ...user, curHealth, maxHealth };
          actorRevisionRef.current++;
          publishSurroundings();
        },
        event: ({ movedAt, arrival, ...data }: UserData & MapMovement) => {
          if (data.userId && data.userId !== userRef.current?.userId) {
            const cell = {
              sector: data.sector,
              col: data.longitude,
              row: data.latitude,
            };
            if (movedAt !== undefined) {
              if ((lastMove.get(data.userId)?.at ?? -Infinity) >= movedAt) return;
              lastMove.set(data.userId, { ...cell, at: movedAt });
            }
            // Socket events carry the stealth flag without the roster's expiry data.
            const canKeepFooting = data.status === "AWAKE" && !data.stealthActive;
            const removed = travel.scene.current?.forgetFooting(
              data.userId,
              canKeepFooting ? cell : undefined,
              movedAt,
            );
            if (data.sector !== props.sector || data.stealthActive) {
              // A cancelled arrival cannot be installed by a delayed roster effect.
              arrivalsRef.current.loading?.set(data.userId, null);
              const row = destinationRow(data.userId);
              if (row) staged.set(row, {});
              // A stop after a return can beat both crossings, even on the same tile.
              // Retire the old visit and require a matching row or move to replay it.
              const stops = [
                earlyFootings.get(data.userId),
                footings.get(data.userId),
                removed,
              ];
              removeRemoteUser(data.userId);
              if (movedAt !== undefined && !data.stealthActive) {
                for (const stop of stops) {
                  if (stop && stop.sector === props.sector && stop.at > movedAt)
                    keepEarlyFooting(earlyFootings, stop);
                }
              }
              return;
            }
            // Register a missing player before handling the same move's offset.
            const pending = stageDestination(data.userId);
            if (pending) {
              pending.presence = {
                ...pending.presence,
                ...getSectorPresenceUpdate(data),
              };
            }
            // While loading, queue a narrow arrival in case the snapshot lacks this player.
            if (!pending || arrivalsRef.current.loading)
              void updateUsersList(data, !isActiveRef.current);
            if (!canKeepFooting) {
              earlyFootings.delete(data.userId);
              footings.delete(data.userId);
              return;
            }
            if (movedAt === undefined) {
              const stop = footings.get(data.userId);
              if (stop && !sameTravelCell(stop, cell)) footings.delete(data.userId);
              return;
            }
            if ((footings.get(data.userId)?.at ?? Infinity) <= movedAt)
              footings.delete(data.userId);
            const stop = earlyFootings.get(data.userId);
            if (stop && (stop.at <= movedAt || sameTravelCell(stop, cell))) {
              earlyFootings.delete(data.userId);
              if (stop.at > movedAt) return receiveFooting(stop);
            }
            if (arrival && insideTravelCell(arrival))
              receiveFooting({ ...arrival, ...cell, at: movedAt, userId: data.userId });
          }
        },
        // Events published while the socket was away are lost; reread the snapshot unless it
        // is already loading or was just loaded, as it is when this subscription first opens.
        "pusher:subscription_succeeded": () =>
          void utils.travel.getSectorData.invalidate(
            { sector: props.sector },
            {
              refetchType: isActiveRef.current ? "active" : "none",
              predicate: (query) =>
                query.state.fetchStatus === "idle" &&
                Date.now() - query.state.dataUpdatedAt >= SECTOR_SNAPSHOT_FRESH_MS,
            },
          ),
      });
    }
  }, [pusher, props.sector, props.storyVisit, utils]);

  // The canvas click listener lives in the long-lived scene effect, so it
  // reads this from a ref. After the menu closes, keep ignoring clicks long
  // enough to swallow the mobile ghost-click on the map.
  useEffect(() => {
    const wasOpen = showSorroundingRef.current;
    showSorroundingRef.current = props.showSorrounding;
    const mount = mountRef.current;
    if (props.showSorrounding) {
      publishSurroundings();
      if (mount) mount.style.pointerEvents = "none";
      return;
    }
    if (wasOpen) {
      ignoreMapClicksUntilRef.current =
        performance.now() + MAP_CLICK_BLOCK_AFTER_MODAL_MS;
    }
    const timeout = window.setTimeout(
      () => {
        if (mount) mount.style.pointerEvents = "";
      },
      wasOpen ? MAP_CLICK_BLOCK_AFTER_MODAL_MS : 0,
    );
    return () => window.clearTimeout(timeout);
  }, [props.showSorrounding]);

  const visitStart = npcDialog?.speaker?.at;
  useEffect(() => {
    if (visitStart === undefined || isInteracting) return;
    const remaining = visitStart + NPC_VISIT_MS - (Date.now() - timeDiffRef.current);
    const timeout = window.setTimeout(
      () => {
        if (npcDialog?.logbookQuestId) {
          setNpcDialog({ ...npcDialog, speaker: undefined });
          return;
        }
        setNpcDialog(null);
        showMutationToast({
          success: false,
          message: "Your conversation paused. Approach the speaker to continue.",
        });
      },
      Math.max(remaining, 0),
    );
    return () => window.clearTimeout(timeout);
  }, [visitStart, isInteracting, npcDialog]);

  /** Refresh arrival UI only when the player's actionable surroundings actually change. */
  const updatePositionActions = () => {
    const userData = userRef.current;
    if (!userData) return;
    const live = liveNpcs();
    const arrived = locationGroups
      .filter(
        (entries) =>
          entries[0]?.longitude === userData.longitude &&
          entries[0]?.latitude === userData.latitude,
      )
      .flat();
    if (
      arrived.length !== arrivedLocationsRef.current.length ||
      arrived.some((location, index) => location !== arrivedLocationsRef.current[index])
    ) {
      arrivedLocationsRef.current = arrived;
      setArrivedLocations(arrived);
    }
    if (arrivalNpc) {
      if (
        isArrivalPromptStale({
          promptedPlacementId: npcCopyKey(arrivalNpc),
          npcs: live,
          playerLongitude: userData?.longitude,
          playerLatitude: userData?.latitude,
        })
      ) {
        setArrivalNpc(null);
      }
    }
    if (npcDialog && (npcDialog.speaker || !npcDialog.logbookQuestId)) {
      const pending = pendingNpcInteractRef.current;
      if (
        !pending ||
        (npcDialog.speaker
          ? pending.sector !== userData?.sector ||
            pending.longitude !== userData.longitude ||
            pending.latitude !== userData.latitude ||
            userData.status !== "AWAKE" ||
            !live.some(
              (npc) =>
                travelActorKey(npc) === pending.key &&
                (npc.npcPositionVersion ?? 0) === pending.positionVersion,
            )
          : isArrivalPromptStale({
              promptedPlacementId: npcCopyKey({
                npcPlacementId: pending.placementId,
                npcCopy: pending.copy,
              }),
              npcs: live,
              playerLongitude: userData?.longitude,
              playerLatitude: userData?.latitude,
            }))
      ) {
        // Keep the choices available when the giver moves out of view.
        setNpcDialog(
          npcDialog.logbookQuestId ? { ...npcDialog, speaker: undefined } : null,
        );
      }
    }
    const longitude = userData?.longitude;
    const latitude = userData?.latitude;
    if (longitude === undefined || latitude === undefined) return;

    // Keep arrival prompts behind other dialogs and permit explicit recovery-capable
    // interactions. Only the player's chosen action wakes or checks out the character.
    if (
      !isActiveRef.current ||
      isInteracting ||
      !canAttemptAwakeAction(userRef.current) ||
      npcDialog ||
      deferNpcArrival ||
      isBlockingPopupOpen
    )
      return;

    const decision = arrivalPromptDecision({
      playerLongitude: longitude,
      playerLatitude: latitude,
      npcs: live,
      lastPromptedPlacementId: lastPromptedPlacementIdRef.current,
    });
    lastPromptedPlacementIdRef.current = decision.lastPromptedPlacementId;
    if (decision.prompt) offerNpcArrival(decision.prompt);
  };
  positionChangedRef.current = () => {
    updatePositionActions();
    updateCurrentStructure();
  };
  // Roaming NPCs move without new data, so their prompts are rechecked while any are here.
  const hasRoamingNpc = (data?.overworldAis ?? []).some(
    (npc) => npc.npcWander && npc.npcInteractionType !== "AMBIENT",
  );
  useEffect(() => {
    if (!props.isActive || !hasRoamingNpc) return;
    const timer = window.setInterval(() => positionChangedRef.current(), 1000);
    return () => window.clearInterval(timer);
  }, [hasRoamingNpc, props.isActive]);
  useEffect(() => {
    updatePositionActions();
  }, [
    data?.overworldAis,
    locationGroups,
    arrivalNpc,
    npcDialog,
    deferNpcArrival,
    isInteracting,
    isBlockingPopupOpen,
    userData?.status,
    props.isActive,
  ]);

  // Auto-attack logic for ANBU users
  const maybeAutoAttack = () => {
    const userData = userRef.current;
    if (
      userData &&
      canScanForEnemies(
        isActiveRef.current && autoAttackMode,
        userData,
        sector,
        Date.now() - timeDiffRef.current,
      ) &&
      originRef.current &&
      !movePendingRef.current &&
      !walkAnimatingRef.current &&
      !isAttacking
    ) {
      // Check if enough time has passed since last attack
      const now = Date.now();
      const lastAttackTime = lastAutoAttackTimeRef.current;
      const attackDelayMs = readAutoAttackSetting(AUTO_ATTACK_SETTINGS.delay) * 1000;

      if (lastAttackTime && now - lastAttackTime < attackDelayMs) {
        return; // Not enough time has passed, wait
      }

      // Find nearby enemies to attack
      const minLevel = readAutoAttackSetting(AUTO_ATTACK_SETTINGS.minLevel);
      const nearbyEnemies = usersRef.current.filter((user) =>
        isAutoAttackTarget(userData, user, warData, minLevel),
      );
      if (nearbyEnemies.length > 0) {
        // Find the closest enemy
        const closestEnemy = nearbyEnemies.reduce((closest, enemy) => {
          const originCol = originRef.current?.col ?? 0;
          const originRow = originRef.current?.row ?? 0;
          const currentDistance =
            Math.abs(enemy.longitude - originCol) +
            Math.abs(enemy.latitude - originRow);
          const closestDistance =
            Math.abs(closest.longitude - originCol) +
            Math.abs(closest.latitude - originRow);

          return currentDistance < closestDistance ? enemy : closest;
        });
        // If on the same tile, attack, otherwise setTarget
        if (
          closestEnemy.longitude === originRef.current.col &&
          closestEnemy.latitude === originRef.current.row
        ) {
          // Update last attack time and attack
          lastAutoAttackTimeRef.current = now;
          attackSectorUser(closestEnemy);
        } else {
          setTarget({ x: closestEnemy.longitude, y: closestEnemy.latitude });
        }
      }
    }
  };
  autoAttackRef.current = maybeAutoAttack;
  useEffect(() => {
    maybeAutoAttack();
  }, [sorrounding, autoAttackMode, isAttacking, userData?.status, props.isActive]);

  // Clear heal target if user moves away or target moves away
  useEffect(() => {
    if (healTargetUser && userData && originRef.current) {
      const isOnSameTile =
        healTargetUser.longitude === originRef.current.col &&
        healTargetUser.latitude === originRef.current.row;

      if (!isOnSameTile) {
        setHealTargetUser(null);
      }
    }
  }, [healTargetUser, userData, sorrounding]);

  /** Advance the latest scene destination without a React render for each retarget. */
  function continueMovement() {
    if (
      !isActiveRef.current ||
      !mountedRef.current ||
      walkAnimatingRef.current ||
      movePendingRef.current
    )
      return;
    const destination = routeTargetRef.current;
    const user = userRef.current;
    if (!destination || !originRef.current || !pathFinderRef.current || !user) return;
    if (!canAttemptAwakeAction(user)) {
      routeTargetRef.current = null;
      return;
    }
    if (destination.sector !== sectorRef.current) {
      const worldTarget = pendingWorldTargetRef.current ?? destination;
      const sectors = stream.read();
      const current = sectors.find((entry) => entry.sector === sectorRef.current);
      const target = sectors.find((entry) => entry.sector === worldTarget.sector);
      if (current && target)
        routeTowardWorldTarget(
          worldTarget,
          originRef.current,
          current.map,
          target.dx - current.dx,
          target.dy - current.dy,
        );
      return;
    }
    const targetHex = gridRef.current?.getHex({
      col: destination.x,
      row: destination.y,
    });
    if (!targetHex) return;
    if (
      destination.x === originRef.current.col &&
      destination.y === originRef.current.row
    ) {
      const cross = pendingCrossRef.current;
      if (cross) {
        pendingCrossRef.current = null;
        moveAcrossBorder(cross, destination);
      }
      return;
    }
    if (healTargetUser) setHealTargetUser(null);
    move(
      buildStepPayload(
        { x: originRef.current.col, y: originRef.current.row },
        { x: targetHex.col, y: targetHex.row },
        sectorRef.current,
      ),
    );
  }
  // Parent commands (quest destinations and revealed players) share the scene's request path.
  const requestTargetRef = useRef(setTarget);
  requestTargetRef.current = setTarget;
  useEffect(() => {
    requestTargetRef.current(target);
  }, [target]);

  // Update the state containing sorrounding users on first load
  useEffect(() => {
    const arrivals = arrivalsRef.current;
    const { loading, wanted, queued, staged } = arrivals;
    // A crossing can subscribe before the first read returns. Bind only that visit's
    // events to the destination rows, never to the source roster shown as a placeholder.
    if (loading && !isPlaceholderData && data?.users) {
      for (const row of data.users) {
        if (!row) continue;
        const pending = loading.get(row.userId);
        if (pending === undefined) continue;
        if (pending) wanted.set(row.userId, pending);
        staged.set(row, pending ?? {});
      }
      arrivals.loading = undefined;
    }
    if (userData && sectorRef.current === sector) {
      const enrichedData =
        fetchedUsers
          ?.flatMap((row) => {
            // Only replay broadcasts for this exact authenticated row and visit.
            const pending = staged.get(row);
            if (pending && pending !== wanted.get(row.userId)) return [];
            staged.delete(row);
            const user = pending?.presence ? { ...row, ...pending.presence } : row;
            const allianceStatus =
              ("warRelationship" in user ? user.warRelationship : undefined) ??
              getAllyStatus(userData?.village, user.villageId);
            return {
              ...user,
              allianceStatus,
            };
          })
          .filter(
            (u) =>
              u?.userId &&
              (u.userId === userData.userId || u.sector === sectorRef.current),
          ) || [];
      // Keep the live client-side position for the own marker: a stale
      // in-flight snapshot must not move it
      actorRevisionRef.current++;
      usersRef.current = enrichedData.map((user) =>
        user.userId === userData.userId && animatedPositionRef.current
          ? {
              ...user,
              sector: sectorRef.current,
              longitude: animatedPositionRef.current.x,
              latitude: animatedPositionRef.current.y,
            }
          : user,
      );
      publishSurroundings();
      for (const user of usersRef.current) {
        wanted.delete(user.userId);
        queued.delete(user.userId);
      }
    }
  }, [fetchedUsers, arrivalRevision, isPlaceholderData]);

  // Update information whenever we fetch new user data
  useEffect(() => {
    if (userData) {
      // Profile refreshes may contain the last committed tile while the
      // marker is walking; leave its speculative position to reconciliation.
      const animated = animatedPositionRef.current;
      void updateUsersList(
        movePendingRef.current && animated
          ? {
              ...userData,
              sector: sectorRef.current,
              longitude: animated.x,
              latitude: animated.y,
            }
          : userData,
      );
      userRef.current = userData;

      updateCurrentStructure();
    }
  }, [userData, villageStructures, structures]);

  const updateCurrentStructure = () => {
    const userData = userRef.current;
    if (!userData || userData.sector !== sector) {
      buildingSelection.approach(null);
      return;
    }
    const structure =
      structures.find(
        (s) => s.longitude === userData.longitude && s.latitude === userData.latitude,
      ) ??
      structures.find((s) =>
        STRUCTURE_ADJACENTS.some(
          ({ dCol, dRow }) =>
            s.longitude === userData.longitude + dCol &&
            s.latitude === userData.latitude + dRow,
        ),
      );
    buildingSelection.approach(structure?.id ?? null);
  };

  const isMapClickSuppressed = () =>
    travelSnapshot.current.dialogueActive ||
    showSorroundingRef.current ||
    performance.now() < ignoreMapClicksUntilRef.current;
  const characterActionSnapshot = () => ({
    viewer: userData,
    users: usersRef.current,
    friendlyAttack: allyAttack,
    wars: warData,
  });
  const onTravelTap = (hit: TravelPick) => {
    if (isMapClickSuppressed()) return;
    locationSelection.pinLocation(null);
    const { actor, tile, locationId, structureId } = hit;
    if (actor?.type === "avatar" && !actor.npcPlacementId) {
      const target = usersRef.current.find(
        (user) => travelActorKey(user) === actor.key,
      );
      if (
        target &&
        showActive &&
        userData?.status === "AWAKE" &&
        getTravelCharacterActions(target, characterActionSnapshot()).scout
      ) {
        characterSelection.selectActor(null);
        props.setShowSorrounding(true);
        return;
      }
      characterSelection.selectActor(actor.key);
      return;
    }
    characterSelection.selectActor(null);
    if (structureId) {
      const structure = structures.find((entry) => entry.id === structureId);
      buildingSelection.pointAt(structure?.id ?? null, true);
      // A building tap selects its entrance; clicking a roof must not walk onto the ground behind it.
      if (structure && !actor && !locationId) return;
    } else {
      buildingSelection.dismiss();
    }

    // Unhandled story taps and despawned NPCs leave the ground beneath them tappable.
    if (actor?.npcPlacementId && isStoryPlacementId(actor.npcPlacementId)) {
      if (missionFrame.current.dialogue?.tap(actor.npcPlacementId)) return;
      const quarry = hunts.cast.current;
      if (
        quarry?.placement === actor.npcPlacementId &&
        quarry.sector === sectorRef.current
      ) {
        setTarget(quarry.approach);
        return;
      }
      const tap = onStoryTapRef.current(actor.npcPlacementId);
      if (!tap && missionFrame.current.greet?.(actor.npcPlacementId)) return;
      if (tap?.attacked) setTargetUser(tap.attacked);
      if (tap?.walkTo) selectTravelTile(sectorRef.current, tap.walkTo.x, tap.walkTo.y);
      if (tap) return;
    } else if (actor?.type === "questMarker") {
      const { longitude: x, latitude: y, questId } = actor;
      if (!findHex(gridRef.current, { x, y })) {
        showMutationToast({
          id: "sector-missing-tile",
          success: false,
          message: "That location is outside the map",
        });
        return;
      }
      // Tapping the current tile's marker reopens the quest update shown on arrival.
      const position = animatedPositionRef.current ?? {
        x: userRef.current?.longitude,
        y: userRef.current?.latitude,
      };
      if (questId && position.x === x && position.y === y) {
        setLogbookModalQuestId(questId);
        return;
      }
      selectTravelTile(sectorRef.current, x, y);
      return;
    } else if (actor?.type === "battleMarker" && actor.battleId) {
      void router.push(`/battlelog/${actor.battleId}`);
      return;
    } else if (showActive && actor?.type === "avatar" && actor.npcPlacementId) {
      if (handleNpcTileInteraction(actor.npcPlacementId, actor.npcCopy)) return;
    }

    if (locationId) {
      locationSelection.pinLocation(locationId);
    } else if (tile) {
      const { sector: clickedSector, hex, offset } = tile;
      if (thirdPerson && offset && !hex.blocked)
        travel.scene.current?.walker.aim({
          sector: clickedSector,
          col: hex.col,
          row: hex.row,
          ...offset,
        });
      selectTravelTile(clickedSector, hex.col, hex.row);
    }
  };
  const [hasStepped, setHasStepped] = useState(false);
  const takeStep = (next: SectorFooting) => {
    if (!hasStepped && travelSnapshot.current.follow) setHasStepped(true);
    selectTravelTile(next.sector, next.col, next.row);
  };
  const { sectorVillage } = useSectorVillage(
    villageStructures?.length && !profile?.isOutlaw && profile?.sector === sector
      ? profile
      : undefined,
  );
  // Keep closed buildings as walking targets without offering their services at a shared door.
  const entrances = useMemo(
    () =>
      structures.map((structure) =>
        !villageStructures?.includes(structure) ||
        profile?.isOutlaw ||
        (profile &&
          sectorVillage?.sector === sector &&
          canAccessStructure(profile, structure.route as StructureRoute, sectorVillage))
          ? structure
          : { ...structure, hasPage: 0, route: "" },
      ),
    [structures, villageStructures, profile, sectorVillage, sector],
  );
  // The guide names one service, even when the mesh represents a shared entrance.
  const isGuidedDoor = (id: string | null) =>
    !!door &&
    entrances.some(
      (entry) =>
        entry.id === id &&
        entry.longitude === door.longitude &&
        entry.latitude === door.latitude,
    );
  const onDoor = (id: string) => {
    if (sectorRef.current !== sector || isMapHeldByScene || buildingEntryRef.current)
      return false;
    if (!door) return buildingSelection.walkInto(id, entrances, enterBuilding);
    if (!isGuidedDoor(id)) return false;
    enterBuilding(door);
    return true;
  };
  const travelCallbacks = useRef({
    onMovementSound,
    characterActionSnapshot,
    onStep: takeStep,
    onDoor,
    onTap: onTravelTap,
    onReady: () => {},
  });
  travelCallbacks.current = {
    onMovementSound,
    characterActionSnapshot,
    onStep: takeStep,
    onDoor,
    onTap: onTravelTap,
    onReady: () => {
      const entry = travel.scene.current?.sectors.get(sectorRef.current);
      if (!entry) return;
      gridRef.current = entry.grid;
      if (pathFinderRef.current?.grid !== entry.grid)
        pathFinderRef.current = new PathCalculator(entry.grid);
      const position = animatedPositionRef.current ?? {
        x: userRef.current?.longitude ?? 0,
        y: userRef.current?.latitude ?? 0,
      };
      originRef.current = entry.grid.getHex({ col: position.x, row: position.y });
      continueMovement();
    },
  };
  const travelWindow = useRef<TravelSnapshot["window"]>([]);
  const sources = useCharacterModelSources();
  const travel = useGameScene(
    "travel",
    mountRef,
    async (mount, signal, onError) => {
      // Share the actors’ directory read with scene and terrain initialization.
      // An unsuccessful warmup leaves the actor loader free to retry.
      if (
        isActiveRef.current &&
        userRef.current?.status === "AWAKE" &&
        document.visibilityState !== "hidden"
      )
        void sources().catch(() => undefined);
      const { createWorldTravelScene } = await import(
        "@/libs/rendering/world3d/travel"
      );
      return createWorldTravelScene({
        sources,
        onMovementSound: (sound) => travelCallbacks.current.onMovementSound(sound),
        onActorHover: characterSelection.onHover,
        canPickMaskedPlayer: (userId) =>
          canPickMaskedPlayer(
            userId,
            travelCallbacks.current.characterActionSnapshot(),
          ),
        mount,
        signal,
        onError,
        lightLayout,
        initialZoom:
          liveZoomRef.current ??
          (openSectorZoomedIn
            ? TRAVEL_GUIDED_ZOOM
            : (storedZoom ?? travelDefaultZoom(mount.clientWidth))),
        onZoom: (zoom) => {
          liveZoomRef.current = zoom;
          setStoredZoom(zoom);
        },
        anchors: mapAnchors,
        getSnapshot: () => {
          const lightDate =
            lightingPreviewRef.current ??
            new Date(Date.now() - timeDiffRef.current - (skyRef.current?.shiftMs ?? 0));
          const users = storyScene.withCast(usersRef.current);
          const cast = missionFrame.current.cast?.withCast(
            users,
            actorRevisionRef.current,
            missionFrame.current.dialogue?.stops,
            missionFrame.current.dialogue?.guests,
          );
          const actors = cast?.users ?? users;
          const quarry = hunts.cast.current;
          return {
            ...travelSnapshot.current,
            travelling: movePendingRef.current || walkAnimatingRef.current,
            actorRevision: actorRevisionRef.current,
            motionSteps: motionStepsRef.current,
            routeTarget: pendingWorldTargetRef.current ?? routeTargetRef.current,
            routePath:
              moveTargetRef.current === routeTargetRef.current
                ? movePathRef.current
                : undefined,
            sector: sectorRef.current,
            viewer: userRef.current,
            users:
              quarry?.sector === sectorRef.current ? quarry.withQuarry(actors) : actors,
            residents: cast?.residents,
            speaker:
              missionFrame.current.npcSpeaker ??
              missionFrame.current.dialogue?.speaker ??
              storySpeakerRef.current,
            landmarks: missionFrame.current.cast?.landmarksFor(
              missionFrame.current.dialogue?.visit,
            ),
            cameraFocus: cameraFocusRef.current,
            quarry: quarry?.sector === sectorRef.current ? quarry.focus : undefined,
            huntSign: huntSign.current,
            col: animatedPositionRef.current?.x ?? userRef.current?.longitude ?? 0,
            row: animatedPositionRef.current?.y ?? userRef.current?.latitude ?? 0,
            window: travelWindow.current,
            nav: windowNavRef.current,
            localPathFinder: pathFinderRef.current,
            enabled:
              isActiveRef.current &&
              canAttemptAwakeAction(userRef.current) &&
              !isMapClickSuppressed(),
            lightDate,
            weather: weatherPreviewRef.current ?? skyRef.current?.weather,
            weatherTime: Date.now() - timeDiffRef.current,
            brightness: getWorldCycleBrightness(lightDate),
          };
        },
        onAreaEdgeChange: setAreaEdge,
        canBatchStep: (cell, origin, next) => {
          const { sector, col, row } = cell;
          const user = userRef.current;
          const map = stream.read().find((s) => s.sector === sector)?.map;
          if (
            !user ||
            !map ||
            isAutoAttackActive(travelSnapshot.current.autoAttackMode, user, sector) ||
            buildingEntryRef.current ||
            !canBatchTravelTile(
              map,
              cell,
              origin,
              user.village?.sector,
              next,
              travelSnapshot.current.pickupFor(map, cell),
            )
          )
            return false;
          const { shouldCheckQuest, dialogQuestIds } = getArrivalQuestTriggers(user, {
            sector,
            longitude: col,
            latitude: row,
          });
          return !shouldCheckQuest && !dialogQuestIds.length;
        },
        onWindowPreview: stream.onWindowPreview,
        onStep: (next) => travelCallbacks.current.onStep(next),
        onDoor: (id) => travelCallbacks.current.onDoor(id),
        onFooting: (point) => {
          const user = userRef.current;
          if (!user || isUserCurrentlyStealthed(user, timeDiffRef.current)) return;
          // A dropped cosmetic sample is superseded by the next step or presence refresh.
          void shareFooting(point).catch(() => undefined);
        },
        onTap: (hit) => travelCallbacks.current.onTap(hit),
        onReady: () => travelCallbacks.current.onReady(),
        onHover: (structureId, locationId, pointerType) => {
          // Touch selects by tap. Leaving the canvas can mean entering the building control.
          if (
            pointerType !== "touch" &&
            !buildingEntryRef.current &&
            (structureId || pointerType !== null)
          )
            buildingSelection.pointAt(structureId);
          locationSelection.onHover(locationId, pointerType);
        },
      });
    },
    lightLayout,
  );
  // A stop is sent only once. Recheck the live row before replaying it on scene startup.
  useEffect(() => {
    const { wanted, lastMove, earlyFootings, footings } = arrivalsRef.current;
    if (!footings.size && !earlyFootings.size) return;
    const users = new Map(usersRef.current.map((user) => [user.userId, user]));
    const matchesPlayer = (point: FootingEvent) => {
      const user = users.get(point.userId);
      return user?.status === "AWAKE" && !user.isNpc && user.sector === point.sector;
    };
    const matchesTile = (point: FootingEvent) => {
      const user = users.get(point.userId);
      return user?.longitude === point.col && user.latitude === point.row;
    };
    // A stop within the same tile can precede the snapshot with no move to follow.
    for (const [id, stop] of earlyFootings) {
      if (wanted.has(id) || !matchesPlayer(stop) || !matchesTile(stop)) continue;
      earlyFootings.delete(id);
      if ((footings.get(id)?.at ?? -Infinity) < stop.at) footings.set(id, stop);
    }
    for (const [id, point] of footings) {
      if (wanted.has(id)) continue;
      if (matchesPlayer(point)) {
        if (matchesTile(point)) {
          if (!travel.scene.current) continue;
          travel.scene.current.receiveFooting(point);
        } else {
          // A snapshot in flight can still show the tile before the confirmed move.
          const move = lastMove.get(id);
          if (move && point.at >= move.at && sameTravelCell(move, point))
            keepEarlyFooting(earlyFootings, point);
        }
      }
      footings.delete(id);
    }
  }, [fetchedUsers, arrivalRevision, travel.isReady]);
  // A building visit can show the same replies as its written version. Only a reply
  // can wake the player or check them out of the hospital.
  const canStageStory = storyVisit
    ? canAttemptAwakeAction(profile)
    : profile?.status === "AWAKE";
  const storyScene = useStoryScene({
    isWorldCentric: hasMinimap || !!storyVisit,
    academy:
      hasMinimap && isTutorialArrivalStep(currentStep)
        ? villageStructures?.find((s) => s.route === "/academy")
        : undefined,
    userId: profile?.userId,
    step:
      props.isActive && canStageStory && !hasForegroundDialog
        ? (storyVisit ?? currentStep)
        : undefined,
    trials,
    atReport:
      !!trials?.report &&
      !isMoving &&
      !walkAnimatingRef.current &&
      userData?.longitude === trials.report.marker.x &&
      userData.latitude === trials.report.marker.y,
    sector,
    map: sectorMap,
    getPosition: () =>
      animatedPositionRef.current ??
      (userRef.current && {
        x: userRef.current.longitude,
        y: userRef.current.latitude,
      }),
    scenery: travel.isReady ? travel.scene.current : null,
    getNow: () => Date.now() - timeDiffRef.current,
    onCastChange: () => {
      actorRevisionRef.current++;
    },
  });
  // Objectives the map shows without a marker: those a structure stands for, and a
  // conversation or an actor already occupying the objective tile.
  // The travel scene reconciles its actors when this set's identity changes.
  // Joined, so the set below keeps its identity while the ids stay the same.
  const lessonDialogIds =
    currentStep?.chapter === "exam" || exploring
      ? storyScene.dialogId
      : getMapConversationObjectiveIds(props.isActive ? currentStep : undefined).join();
  const ridge = storyScene.ridge;
  const showsPup = !!ridge;
  const residentPosts = useMemo(
    () => sectorMap?.anchors.filter((a) => a.post?.companion || a.post?.pyramid),
    [sectorMap?.anchors],
  );
  const hunts = useHuntTrails(
    sector,
    props.isActive &&
      exploring &&
      occupationReads.departing !== sector &&
      profile?.occupation === "HUNTER" &&
      profile.sector === sector,
    sectorMap?.anchors,
    () => {
      actorRevisionRef.current++;
    },
  );
  const pickup = userData && timedPickup(userData);
  const handoff = useSingleFlight();
  const delivery =
    props.isActive && exploring && profile?.sector === sector && userData
      ? pendingFieldDelivery(userData)
      : undefined;
  const deliver = () => {
    const current = userRef.current;
    if (
      !delivery ||
      !current ||
      movePendingRef.current ||
      walkAnimatingRef.current ||
      current.sector !== sector
    )
      return;
    const active = pendingFieldDelivery(current);
    if (
      active?.attempt !== delivery.attempt ||
      active.objectiveId !== delivery.objectiveId
    )
      return;
    // Use the ordinary arrival check only on request. Rendering this tile must never roll attackers.
    void handoff
      .run(true, async () => {
        const result = await checkQuest();
        if (!result.success)
          showMutationToast({
            success: false,
            message:
              result.message ||
              "Could not confirm the delivery. Check your Logbook and try again.",
          });
      })
      .catch(() => undefined);
  };
  const gathers =
    props.isActive &&
    occupationReads.departing !== sector &&
    exploring &&
    profile?.sector === sector &&
    profile.occupation === "GATHERING";
  const { fieldSites, retryResources, prepareFieldUpdate, interruptFieldTimer } =
    useFieldSites(sector, gathers);
  const { exchange, follow, guideArrivesAt } = storyScene;
  // A sprint can beat the guide. Only stage the ambush once both have arrived,
  // and cancel the rendezvous if the player leaves or the scene changes.
  const finishWalk = useEffectEvent(() => {
    if (!movePendingRef.current) void completeTutorialAction("sectorWalk");
  });
  useEffect(() => {
    if (!follow || metGuide !== follow || guideArrivesAt === undefined) return;
    const timer = setTimeout(
      finishWalk,
      Math.max(0, guideArrivesAt - Date.now() + timeDiffRef.current),
    );
    return () => clearTimeout(timer);
  }, [follow, metGuide, guideArrivesAt]);
  // The same predicate clips steering, filters routes and builds the visible veil.
  // Keep the perimeter stable across lesson changes and tighten it for Lemu's walk.
  const guidedSector = !!props.tutorialBoundary;
  // Only lessons impose a boundary. Authored walks use the same bearings and
  // camera, leaving the player free to take a detour.
  const destinationSector =
    guidedSector && currentStep?.trail && typeof currentStep.relatedValue === "number"
      ? currentStep.relatedValue
      : missionTrail?.sector;
  const trail =
    destinationSector === undefined
      ? undefined
      : nextTrailSector(sector, destinationSector);
  const nextSector = trail?.sector;
  // Use the same access checks and coordinates as a normal door. A missing
  // service leaves the lesson's Village shortcut and its recovery controls intact.
  const door: VillageStructure | undefined =
    guidedSector &&
    props.isActive &&
    !hasForegroundDialog &&
    travel.isReady &&
    currentStep?.buildingRoute &&
    userData?.status === "AWAKE" &&
    userData.sector === sector
      ? entrances.find((s) => s.hasPage && s.route === currentStep.buildingRoute)
      : undefined;
  // Position changes bypass React. Subscribe only to entering and leaving the
  // marked doorway, including services sharing the same entrance.
  const atDoor = useSyncExternalStore(
    buildingSelection.subscribe,
    () => isGuidedDoor(buildingSelection.get().nearby),
    () => false,
  );
  const nearbyDoor = atDoor ? door : undefined;
  // Keep the walk in the live sector. The pickup is a local staging cue, never a new
  // prerequisite for characters who already have this objective in their saves.
  const showFieldRoute =
    hasMinimap &&
    exploring &&
    props.isActive &&
    travel.isReady &&
    profile?.status === "AWAKE" &&
    !missionTrail &&
    !encounter &&
    !hasForegroundDialog &&
    !dialogueActive &&
    !exchange &&
    !storyScene.walking &&
    !guidedSector;
  const routeFor = useCallback<FieldRouteFor>(
    (map, onPendingPickup) =>
      showFieldRoute && userQuests && questData
        ? fieldRoute(
            map,
            mapObjectives,
            userQuests,
            questData,
            data?.overworldAis,
            focus,
            onPendingPickup,
          )
        : undefined,
    [showFieldRoute, mapObjectives, userQuests, questData, data?.overworldAis, focus],
  );
  const hasSectorRoster = !isPlaceholderData && data?.viewer?.sector === sector;
  const {
    route,
    walk: fieldWalk,
    pickupFor,
    pins: shownGoals,
    interaction: fieldAction,
    replacesMarker,
  } = useFieldWalk(
    routeFor,
    sector === userSector && sectorMap?.sector === sector ? sectorMap : undefined,
    hasSectorRoster,
    minimapGoals,
    setLogbookModalQuestId,
  );
  const unmarkedObjectiveIds = useMemo(
    () =>
      getUnmarkedObjectiveIds(questLocations, [
        ...(replacesMarker ? [replacesMarker] : []),
        ...(showsPup ? [STARTER_QUEST_OBJECTIVES.pup] : []),
        ...(lessonDialogIds ? lessonDialogIds.split(",") : []),
      ]),
    [questLocations, lessonDialogIds, showsPup, replacesMarker],
  );
  const walking = door
    ? `${nearbyDoor ? "Enter" : "Find"} ${door.name}`
    : trail
      ? currentStep?.trail
      : (storyScene.walking ?? fieldAction?.label ?? fieldWalk?.label);
  // Aim across the border so the marker stays ahead until the actual crossing.
  const trailMarker = useMemo((): MapAnchor | undefined => {
    if (door) return { kind: "tile", sector, x: door.longitude, y: door.latitude };
    if (
      missionTrail?.sector === sector &&
      missionTrail.longitude !== undefined &&
      missionTrail.latitude !== undefined
    )
      return {
        kind: "tile",
        sector,
        x: missionTrail.longitude,
        y: missionTrail.latitude,
      };
    if (fieldWalk) return fieldWalk.anchor;
    if (!trail || !sectorMap) return;
    const map = stream.read().find((s) => s.sector === trail.sector)?.map ?? sectorMap;
    const along = Math.floor(
      (trail.entry === "south" || trail.entry === "north" ? map.width : map.height) / 2,
    );
    const point = sectorMapEdgeCell(map, trail.entry, along);
    return { kind: "tile", sector: trail.sector, ...point };
  }, [
    sectorMap,
    stream,
    trail?.sector,
    trail?.entry,
    sector,
    door,
    missionTrail,
    fieldWalk,
  ]);
  const waypoint = trailMarker ?? storyScene.waypoint;
  const walkArea = useMemo<TravelSnapshot["walkArea"]>(() => {
    if (!guidedSector) return;
    return (cell) =>
      cell.sector === nextSector ||
      (cell.sector === sector &&
        (!follow || oddQHexDistance(cell.col, cell.row, follow.x, follow.y) <= 5));
  }, [guidedSector, sector, nextSector, follow]);
  const warn = !!walkArea && (areaEdge !== "clear" || rejectedTap);
  const storyCinematic = storyScene.showingChase || storyScene.framingWelcome;
  const inConversation = dialogueActive || !!exchange || storyCinematic || !!storyVisit;
  const inputs = {
    follow,
    walkingWithGuide: !!follow,
    walkArea,
    dialogueActive: inConversation,
    resources: fieldSites,
    pickupFor,
    pickup: pickup && {
      key: questLocationId(pickup.questId, pickup.objectiveId),
      start: Date.parse(pickup.started),
      deadline: Date.parse(pickup.deadline),
    },
    thirdPerson: thirdPerson || !!exchange,
    liveQuestId,
    autoAttackMode,
    showUsers: showActive,
    hideBattleMarkers:
      openSectorZoomedIn ||
      inConversation ||
      isAttacking ||
      storyScene.isAttacking ||
      userData?.status === "BATTLE",
    bracketFilter: storedBrackets,
    unmarkedObjectiveIds,
    decorations: mergedDecorations,
    terrains: mergedTerrains,
    libraryVersion,
    locations: questLocations,
    mapAssets: sectorWindow.mapAssets,
  };
  const travelSnapshot = useRef(inputs);
  travelSnapshot.current = inputs;
  // Keep the next map action in view with the player; a speaker leads the camera
  // while a scene has no action to take. This keeps touch targets clear of narrow edges.
  const cameraFocus =
    trailMarker ??
    storyScene.cameraFocus ??
    (marksObjective(props.isActive ? currentStep : undefined)
      ? (ridge ?? OBJECTIVE_ANCHOR)
      : null);
  useLayoutEffect(() => {
    onStoryTapRef.current = storyScene.onStoryTap;
    cameraFocusRef.current =
      cameraFocus &&
      !trailMarker &&
      (storyScene.showingChase || (storyScene.crossing && storyScene.target))
        ? {
            ...cameraFocus,
            isCrossing: storyScene.showingChase,
            crossing: storyScene.crossing,
          }
        : cameraFocus;
    storySpeakerRef.current = storyScene.closeUp;
  });
  // A tutorial player's first battle downloads while its lesson waits for their tap.
  useFirstBattlePreload(!!storyScene.target);
  // Speech leaves the player's character and the ground to tap in view.
  const speechTarget =
    storyScene.target ?? (trials?.examMarker ? OBJECTIVE_ANCHOR : null);
  const storyTargetBox =
    speechTarget?.kind === "actor" ? STORY_FIGURE_BOX : TILE_HEX_BOX;
  const speechAvoids: SpeechAvoid[] = [
    ...(userData
      ? [{ anchor: { kind: "actor" as const, key: `user:${userData.userId}` } }]
      : []),
    ...(speechTarget
      ? [
          {
            anchor: speechTarget,
            box: storyTargetBox,
            clearanceBelow: TUTORIAL_MAP_POINTER_CLEARANCE_PX,
          },
        ]
      : []),
  ];
  useEffect(() => {
    // An accepted entry walk finishes visibly behind its dialog; map input stays disabled.
    travel.scene.current?.setPaused(!props.isActive && !isWalkingToBuilding);
  }, [props.isActive, isWalkingToBuilding, travel.isReady]);

  const worldLoading = !travel.error && (!travel.isReady || storyScene.framingWelcome);
  const [showWorldLoader, setShowWorldLoader] = useState(false);
  useEffect(() => {
    if (!worldLoading) {
      setShowWorldLoader(false);
      return;
    }
    // Cached terrain normally renders before loading feedback needs to appear.
    const timer = setTimeout(() => setShowWorldLoader(true), 200);
    return () => clearTimeout(timer);
  }, [worldLoading]);
  // Invalidate the paused destination on arrival so character tracking can resume.
  useEffect(() => {
    if (travel.isReady) travel.scene.current?.recenter();
  }, [travel.isReady, props.cameraFocusRevision, profile?.status, thirdPerson]);
  useEffect(() => {
    if (!props.isActive || !travel.isReady || !canAttemptAwakeAction(profile)) return;
    // A profile refresh can land on a loaded neighbour without a scene-ready event.
    travelCallbacks.current.onReady();
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => document.removeEventListener("keydown", onDocumentKeyDown);
  }, [travel.isReady, profile?.status, props.isActive, sector]);

  const navigation = useContext(TravelNavigationContext);
  const setBuildings = navigation?.setBuildings;
  const ownSector = userData?.village?.sector === sector;
  useLayoutEffect(() => {
    if (
      !setBuildings ||
      !villageStructures ||
      props.isTraveling ||
      travel.error ||
      sectorRef.current !== sector
    )
      return;
    setBuildings(villageDirectory(villageStructures, ownSector));
    return () => setBuildings(undefined);
  }, [
    setBuildings,
    villageStructures,
    ownSector,
    props.isTraveling,
    travel.error,
    sector,
    arrivalRevision,
  ]);

  // Bind the grid in onReady above before consuming a visit queued while the map was paused.
  const visit = useEffectEvent((id: string) => {
    navigation?.setDestination(null);
    const service = villageStructures?.find((s) => s.id === id);
    if (!service || !navigation?.buildings?.some((s) => s.id === id)) {
      showMutationToast({
        success: false,
        message: "This building is no longer available here.",
      });
      return;
    }
    if (buildingEntryRef.current) setTarget(null);
    enterBuilding(service);
  });
  const destination = navigation?.destination;
  const setDestination = navigation?.setDestination;
  useEffect(() => {
    if (travel.error) {
      if (destination) setDestination?.(null);
      if (buildingEntryRef.current) requestTargetRef.current(null);
      return;
    }
    if (
      destination &&
      props.isActive &&
      travel.isReady &&
      navigation?.buildings &&
      sectorRef.current === sector
    )
      visit(destination);
  }, [
    destination,
    setDestination,
    props.isActive,
    travel.isReady,
    travel.error,
    navigation?.buildings,
    sector,
    arrivalRevision,
  ]);

  // Keep the pathfinder and scene on one generation of the streamed window.
  // Predictions never change the map used for server actions or tutorial steps.
  useLayoutEffect(() => {
    const sync = () => {
      const entries = stream.read();
      windowNavRef.current = buildWindowNav(entries, 10);
      travelWindow.current = entries.map((entry) => ({
        ...entry,
        structures: withSectorShrine(
          // A published move reaches the confirmed village through the roster poll.
          // Neighbours and stationary visits still use their packed entrances.
          entry.sector === sector
            ? [...(villageStructures ?? entry.structures), ...dungeonStructures]
            : entry.structures,
          entry.map,
          entry.globalTileType,
        ),
      }));
    };
    sync();
    return stream.subscribe(sync);
  }, [stream, sector, villageStructures, dungeonStructures]);

  // Subscribe after synchronising navigation so the scene always reads a coherent snapshot.
  useEffect(() => {
    if (!travel.isReady) return;
    const refresh = () => {
      void travel.scene.current
        ?.updateWindow()
        .catch((error: unknown) => console.error("Travel window unavailable", error));
    };
    refresh();
    return stream.subscribe(refresh);
  }, [
    stream,
    sectorWindow,
    villageStructures,
    dungeonStructures,
    questLocations,
    travel.isReady,
  ]);

  // Arrival-modal CTA. `interactWithOverworldAi` dispatches on an actionable bound objective
  // (dialog / defeat / deliver) before falling back to a mission grant, so the prompt names the
  // real action rather than always promising a mission. Reuses the same server-side projection +
  // matcher; the one thing the client can't see is item possession (userData.items holds only
  // equipped items), so deliveries are predicted by reachability alone via `ignoreItemOwnership`.
  const arrivalBound =
    arrivalNpc?.npcPlacementId && userData
      ? findActionableBoundObjective({
          activeQuests: getBoundObjectiveCandidates(userData),
          ownedItemIds: [],
          placementId: arrivalNpc.npcPlacementId,
          ignoreItemOwnership: true,
        })
      : null;
  const arrivalCta = arrivalNpc
    ? resolveArrivalPromptCta(
        arrivalNpc,
        arrivalBound?.objective.task,
        arrivalBound
          ? userQuests?.find(
              (q) => q.questId === arrivalBound.questId && !q.endAt && !q.completed,
            )?.quest.name
          : undefined,
      )
    : null;
  // The tutorial's map has a sky of its own.
  const clock = !isTutorialActive(profile) && (
    <DayNightIndicator
      isWorldHud={hasMinimap}
      previewDate={lightingPreviewDate}
      onPreviewDateChange={setLightingPreviewDate}
      previewWeather={weatherPreview}
      onPreviewWeatherChange={setWeatherPreview}
    />
  );
  const missionHall = villageStructures?.find((s) => s.route === "/missionhall");
  const actionActorKey = characterSelection.key;
  const isMissionTileCovered = useMemo(
    () => (point: SectorPoint, check?: "footing") =>
      travel.scene.current?.isTileCovered(sector, point, check) ?? false,
    [travel.scene, sector],
  );
  // Multiple assignments can have a speaker here. Keep an explicit visit on its own quest.
  const fieldQuestId =
    encounter && typeof encounter === "object" && encounter.post.startsWith("field:")
      ? encounter.selection?.questId
      : route?.reader
        ? route.questId
        : undefined;
  const field = useMemo(
    () =>
      exploring &&
      hasSectorRoster &&
      sectorMap?.sector === sector &&
      userSector === sector &&
      userQuests &&
      questData
        ? stageFieldVisit(
            sectorMap,
            userQuests,
            questData,
            isMissionTileCovered,
            data?.overworldAis,
            fieldQuestId,
          )
        : undefined,
    [
      exploring,
      sectorMap,
      sector,
      userSector,
      userQuests,
      questData,
      isMissionTileCovered,
      hasSectorRoster,
      data?.overworldAis,
      fieldQuestId,
    ],
  );
  const reader = field?.story.reader;
  const roamingReader = reader && field?.story.meeting?.npc.npcPlacementId;
  const eventStory =
    arrivalNpc?.npcPlacementId &&
    field?.story.meeting?.npc.npcPlacementId === arrivalNpc.npcPlacementId &&
    !arrivalNpc.npcCopy
      ? field.story
      : undefined;
  // Hand the ordinary arrival prompt to the reader once. Closing it leaves the actor tappable.
  const reading =
    props.isActive &&
    travel.isReady &&
    profile?.status === "AWAKE" &&
    !encounter &&
    logbookModalQuestId &&
    !field?.story.meeting &&
    !reader &&
    logbookModalQuestId === field?.story.selection.questId
      ? field.story
      : undefined;
  useEffect(() => {
    if (!reading) return;
    setLogbookModalQuestId(null);
    openVisit({ post: reading.post, selection: reading.selection });
  }, [reading, openVisit]);
  const actionActor = usersRef.current.find(
    (user) => travelActorKey(user) === actionActorKey,
  );
  // A building's card would cover what a story scene or a lesson's target shows on the map.
  const isMapHeldByScene: boolean =
    !!npcDialog ||
    (!!cameraFocus && !door && !missionTrail && !fieldWalk) ||
    openSectorZoomedIn ||
    encounter === "resume" ||
    isMissionDialogue(encounter);
  const canvas = (
    <div
      hidden={travel.error}
      id="tutorial-travel-sector"
      data-mission-scene={!travel.error && storyCinematic ? "" : undefined}
      data-guided-door={door?.route}
      data-guided-walk={
        (door || fieldWalk ? undefined : walking) ??
        (hasMinimap &&
        currentStep?.advanceOn === "sectorWalk" &&
        !travel.isReady &&
        !travel.error
          ? "loading"
          : undefined)
      }
      ref={mountRef}
      tabIndex={-1}
      aria-busy={worldLoading}
      className={cn(
        worldLoading && "min-h-60",
        storyScene.framingWelcome && "invisible",
      )}
    ></div>
  );
  if (storyVisit)
    return (
      <div data-map-root="" className="relative h-full">
        {canvas}
        {exchange && <ConversationPanel label={exchange.title} {...exchange} />}
        {travel.error && !exchange && (
          <p role="alert" className="p-6">
            The scene could not load. Close this dialog to read the conversation.
          </p>
        )}
      </div>
    );
  const viewport = (
    <div
      data-map-root=""
      data-spotlight-scene=""
      className="relative [--sector-actions-width:calc(50%-40px)] sm:[--sector-actions-width:var(--container-xs)]"
    >
      <div className="relative">
        {travel.error && (
          <div className="flex h-full flex-col overflow-y-auto pt-[var(--sector-header-height,0px)] pb-[var(--sector-bottom-nav-space,0px)] text-center">
            <div className="my-auto">
              <WebGlError />
            </div>
          </div>
        )}
        {surface ? (
          <>
            <div ref={dockSurface} />
            {createPortal(canvas, surface)}
          </>
        ) : (
          canvas
        )}
        {props.isActive &&
          travel.isReady &&
          profile?.status === "AWAKE" &&
          exploring &&
          (encounter ||
            liveQuestId ||
            fieldWalk?.guests ||
            field ||
            (ownSector && missionHall) ||
            sectorMap?.anchors.some((a) => a.post)) && (
            <MissionEncounter
              sector={sector}
              field={field?.story}
              fieldPending={!hasSectorRoster && !isError}
              companions={fieldWalk?.guests}
              openQuest={setLogbookModalQuestId}
              map={field?.map ?? sectorMap}
              hall={ownSector ? missionHall : undefined}
              active={!!encounter || !!liveQuestId}
              quest={encounterQuest}
              visitResident={visitResident}
              progress={
                liveQuestId ? questData?.find((t) => t.id === liveQuestId) : undefined
              }
              updateFrame={updateMissionFrame}
              covered={isMissionTileCovered}
              moving={() => movePendingRef.current || walkAnimatingRef.current}
              lookAt={() => travel.scene.current?.recenter(true)}
              walk={setTarget}
            />
          )}
        {/* Lesson anchors keep a hex on the tile of the viewer's objective marker, and of what
            a story scene points at, so guidance rings the tile to tap. */}
        <MapAnchored
          anchors={mapAnchors}
          anchor={exchange ? null : (ridge ?? OBJECTIVE_ANCHOR)}
          box={TILE_HEX_BOX}
          shape="hex"
          pin={ridge ? undefined : OBJECTIVE_PIN}
          id={TUTORIAL_OBJECTIVE_MARKER_ID}
          onPlaced={announceTutorialLayout}
        />
        <MapAnchored
          anchors={mapAnchors}
          anchor={exchange ? null : storyScene.target}
          box={TILE_HEX_BOX}
          shape="hex"
          id="tutorial-map-target"
          onPlaced={announceTutorialLayout}
        />
        {hunts.trails?.length && !hasForegroundDialog && !props.showSorrounding ? (
          <HuntTracks anchors={mapAnchors} trails={hunts.trails} />
        ) : null}
        {exchange ? (
          <ConversationPanel label={exchange.title} {...exchange} />
        ) : (
          <MapSpeech
            anchors={mapAnchors}
            lines={storyScene.lines}
            subtitles={storyScene.showingChase}
            avoid={speechAvoids}
            onPlaced={announceTutorialLayout}
          />
        )}
        {showWorldLoader && worldLoading && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <WorldLoader />
          </div>
        )}
        {!props.onOpenWorldMap && (
          <aside
            aria-label="Map compass and neighboring sectors"
            data-map-hud="navigation"
            className="bg-background/90 pointer-events-none absolute top-3 left-3 z-10 rounded-lg border p-2 text-center text-xs shadow-md backdrop-blur-sm"
          >
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 gap-y-1 tabular-nums">
              <span className="col-span-3">
                N ·{" "}
                {sectorGridNeighbors(sector)[0] < 0
                  ? "Polar boundary"
                  : sectorGridNeighbors(sector)[0]}
              </span>
              <span className="text-right whitespace-nowrap">
                {sectorGridNeighbors(sector)[3]} · W
              </span>
              <span className="border-foreground/20 bg-muted min-w-8 rounded border px-1.5 py-0.5 font-bold">
                <span className="sr-only">Current sector </span>
                {sector}
              </span>
              <span className="text-left whitespace-nowrap">
                E · {sectorGridNeighbors(sector)[1]}
              </span>
              <span className="col-span-3">
                S ·{" "}
                {sectorGridNeighbors(sector)[2] < 0
                  ? "Polar boundary"
                  : sectorGridNeighbors(sector)[2]}
              </span>
            </div>
          </aside>
        )}
        {walking &&
          lessonStep &&
          !exchange &&
          !hasForegroundDialog &&
          props.isActive && (
            <WalkingCaption
              lessonId={lessonStep.id}
              line={
                door || trail
                  ? currentStep?.walkLead
                  : lessonStep.onArrival?.description
              }
            />
          )}
        {(walking || missionTrail) && waypoint && (
          <MapWaypoint anchors={mapAnchors} anchor={waypoint} />
        )}
        {walking && (
          <button
            type="button"
            ref={reserveToastSpace}
            data-map-hud="guide"
            className={cn(
              "world-glass absolute left-1/2 z-10 flex min-h-12 w-max max-w-[94%] -translate-x-1/2 items-center gap-2 rounded-full px-4 py-1 font-bold text-white",
              fieldAction && "border-amber-300 ring-1 ring-amber-300",
              fieldWalk
                ? "top-(--sector-header-height) max-w-[min(94%,32rem)] text-balance"
                : "top-5",
            )}
            title={nearbyDoor || fieldAction ? walking : "Look toward the objective"}
            disabled={!!nearbyDoor && !!openingServiceId}
            onClick={() =>
              nearbyDoor
                ? enterBuilding(nearbyDoor)
                : fieldAction
                  ? fieldAction.perform()
                  : travel.scene.current?.recenter(true)
            }
          >
            {nearbyDoor ? (
              <DoorOpen size={18} className="text-amber-300" />
            ) : fieldAction ? (
              <Hand size={18} className="shrink-0 text-amber-300" />
            ) : (
              <LocateFixed size={18} className="text-amber-300" />
            )}
            <span aria-live="polite" aria-atomic="true">
              {walking}
              {(warn || (trail && currentStep?.trail)) && (
                <span className="block text-amber-200 sm:ml-3 sm:inline sm:border-l sm:border-amber-200/40 sm:pl-3">
                  {" "}
                  {trail
                    ? `Head ${trail.direction}`
                    : !follow
                      ? "Stay in this sector"
                      : rejectedTap
                        ? "Outside the area"
                        : areaEdge === "limit"
                          ? "Too far away"
                          : "Stay close"}
                </span>
              )}
            </span>
          </button>
        )}
        {warn &&
          !walking &&
          props.isActive &&
          !hasForegroundDialog &&
          !inputs.dialogueActive && (
            <div
              role="status"
              ref={reserveToastSpace}
              data-map-hud="guide"
              className="world-glass pointer-events-none absolute top-[var(--sector-header-height)] left-1/2 z-10 flex w-max max-w-[min(28rem,92%)] -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-2 text-white"
            >
              <LocateFixed size={18} className="shrink-0 text-amber-300" />
              <div>
                <div className="font-bold text-amber-200">
                  {props.tutorialBoundary?.title}
                </div>
                {props.tutorialBoundary?.action}
              </div>
            </div>
          )}
        {clock && !hasMinimap && (
          <div data-map-hud="navigation" className="absolute top-3 right-3 z-10">
            {clock}
          </div>
        )}
        {storyScene.follow && !hasStepped && (
          <span
            className={cn(
              "world-glass pointer-events-none absolute z-10 rounded-full px-3 py-1.5 font-semibold text-white",
              showTravelStick
                ? "bottom-[calc(var(--sector-bottom-nav-space)+9rem)] left-4"
                : "bottom-9 left-1/2 -translate-x-1/2",
            )}
          >
            {showTravelStick ? "Drag to move" : "W A S D · Move"}
          </span>
        )}
        {showTravelStick && travel.isReady && !props.showSorrounding && (
          <TravelStick
            northRef={travel.scene.current?.setNorthMarker}
            steer={(input) => travel.scene.current?.walker.steer(input)}
            jump={() => travel.scene.current?.jump()}
          />
        )}
      </div>
      {inspectedLocations && (
        <Modal
          title={
            hasDistinctLocations
              ? "Locations"
              : (inspectedLocations[0]?.name ?? "Location")
          }
          isOpen={!!inspectLocationId}
          returnFocusRef={inspectTriggerRef}
          setIsOpen={(open) => {
            if (!(typeof open === "function" ? open(!!inspectLocationId) : open))
              setInspectLocationId(null);
          }}
        >
          {inspectedLocations.map((location) => (
            <div key={location.id} className="space-y-2">
              {hasDistinctLocations && (
                <h3 className="font-semibold">{location.name}</h3>
              )}
              <p className="whitespace-pre-wrap">{location.description}</p>
            </div>
          ))}
        </Modal>
      )}
      {props.isActive && actionActor && userData && actionActorKey && (
        <TravelCharacterActions
          user={actionActor}
          snapshot={characterActionSnapshot()}
          boundary={mountRef.current}
          getBounds={() => travel.scene.current?.actorBounds(actionActorKey) ?? null}
          onClose={() => characterSelection.selectActor(null)}
          onAction={(type, fromKeyboard) => {
            if (isMapClickSuppressed()) return;
            characterSelection.selectActor(null);
            buildingSelection.dismiss();
            if (!showActive) return;
            const target = usersRef.current.find(
              (user) => user.userId === actionActor.userId,
            );
            if (!target) return;
            if (type === "info") {
              const bounds = travel.scene.current?.actorBounds(actionActorKey);
              setProfileCard({
                user: target,
                fromKeyboard,
                anchor: {
                  x: bounds ? bounds.x + bounds.width / 2 : 0,
                  y: bounds?.top ?? 0,
                },
                openedAt: performance.now(),
              });
            } else if (
              target.longitude !== originRef.current?.col ||
              target.latitude !== originRef.current?.row ||
              movePendingRef.current ||
              (type === "attack" && isAttacking)
            ) {
              setTarget({ x: target.longitude, y: target.latitude });
            } else if (type === "heal") {
              setHealTargetUser(target);
            } else {
              document.body.style.cursor = "wait";
              setTargetUser(target);
              attackSectorUser(target);
            }
          }}
        />
      )}
      {props.isActive && !door && !isMapHeldByScene && (
        <TravelBuildingControl
          selection={buildingSelection}
          structures={entrances}
          onEnter={enterBuilding}
          openingServiceId={openingServiceId}
          anchors={mapAnchors}
          sector={sector}
          boundary={mountRef.current}
          onGoTo={(structure) => {
            if (sectorRef.current === sector)
              setTarget({ x: structure.longitude, y: structure.latitude });
          }}
          onClose={() => {
            buildingEntryRef.current = null;
            setOpeningServiceId(null);
          }}
        />
      )}
      {/* Keep location, raid and dungeon actions above the minimap. */}
      <div
        data-sector-corner-actions
        data-map-hud=""
        inert={dialogueActive}
        className="pointer-events-none absolute right-3 bottom-3 z-20 flex max-w-(--sector-actions-width) flex-col items-end gap-2 sm:right-4 sm:bottom-4"
      >
        {delivery &&
          travel.isReady &&
          !isMoving &&
          !isMapHeldByScene &&
          !hasForegroundDialog &&
          !props.showSorrounding &&
          !pickup &&
          !encounter && (
            <Button
              type="button"
              className="pointer-events-auto h-auto max-w-full whitespace-normal"
              disabled={handoff.isPending}
              onClick={deliver}
            >
              {handoff.isPending ? "Delivering…" : `Deliver ${delivery.name}`}
            </Button>
          )}
        {pickup && props.isActive && !hasForegroundDialog && !props.showSorrounding && (
          <div className="rounded-lg border border-amber-200/50 bg-slate-950/90 px-3 py-2 text-sm text-amber-50 shadow-lg">
            {pickup.name} ·{" "}
            <Countdown timeDiff={timeDiff} targetDate={new Date(pickup.deadline)} />
          </div>
        )}
        {(reader || residentPosts?.length) &&
        props.isActive &&
        travel.isReady &&
        exploring &&
        profile?.status === "AWAKE" &&
        sectorMap?.sector === sector &&
        !hasForegroundDialog &&
        !props.showSorrounding &&
        !pickup &&
        !encounter &&
        !arrivedLocations.length &&
        !hunts.trails?.some((h) => h.session) ? (
          <NearbyMissionPost
            greet={(id) => missionFrame.current.greet?.(id)}
            sector={sector}
            reader={reader}
            findReader={
              roamingReader ? () => handleNpcTileInteraction(roamingReader) : undefined
            }
            posts={residentPosts ?? []}
            walk={setTarget}
            moving={() => movePendingRef.current || walkAnimatingRef.current}
          />
        ) : null}
        {hunts.trails?.length && !hasForegroundDialog && !props.showSorrounding ? (
          <HuntAction
            key={sector}
            signRef={huntSign}
            sector={sector}
            trails={hunts.trails}
            walk={setTarget}
            moving={() => movePendingRef.current || walkAnimatingRef.current}
          />
        ) : null}
        {(hunts.retry || retryResources) &&
          !hasForegroundDialog &&
          !props.showSorrounding && (
            <Button
              className="pointer-events-auto h-auto min-h-10 max-w-full whitespace-normal any-pointer-coarse:min-h-[44px]"
              size="sm"
              onClick={hunts.retry ?? retryResources}
            >
              {hunts.retry ? "Retry finding tracks" : "Retry finding resources"}
            </Button>
          )}
        {fieldSites?.length && !hasForegroundDialog && !props.showSorrounding ? (
          <FieldAction
            key={sector}
            sector={sector}
            sites={fieldSites}
            walk={setTarget}
            moving={() => movePendingRef.current || walkAnimatingRef.current}
          />
        ) : null}
        {props.isActive &&
          travel.isReady &&
          exploring &&
          !hasForegroundDialog &&
          !props.showSorrounding &&
          !encounter &&
          challenges.map((objective) => (
            <QuestChallengeAction
              key={questLocationId(objective.questId, objective.id)}
              questId={objective.questId}
              objective={objective}
            />
          ))}
        <MapLocationActions
          arrived={arrivedLocations}
          hovered={locationSelection.location}
          onInspect={(location, trigger) => {
            inspectTriggerRef.current = trigger;
            setInspectLocationId(location.id);
          }}
          onQuest={setLogbookModalQuestId}
          onGoTo={(location) =>
            setTarget({ x: location.longitude, y: location.latitude })
          }
        />
        {activeRaid && (
          <div className="pointer-events-auto w-full rounded-lg bg-black/80 p-3 text-white shadow-lg">
            <div className="flex items-center gap-3">
              <Swords className="hidden h-6 w-6 shrink-0 text-red-500 sm:block" />
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold" title={activeRaid.name}>
                  {activeRaid.name}
                </h3>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setShowRaidModal(true)}
                  className="mt-2 min-h-10"
                >
                  View Raid
                </Button>
              </div>
            </div>
          </div>
        )}
        {firstDungeon && (
          <div className="pointer-events-auto w-full rounded-lg bg-black/70 p-2 text-white shadow-lg sm:p-4">
            <div className="flex items-center gap-4">
              <Image
                src={firstDungeon.image}
                alt=""
                width={48}
                height={48}
                className="hidden shrink-0 rounded-md sm:block"
              />
              <div className="min-w-0">
                <h3
                  className="truncate text-sm font-semibold sm:text-lg"
                  title={dungeonStructures.length === 1 ? firstDungeon.name : undefined}
                >
                  {dungeonStructures.length === 1
                    ? firstDungeon.name
                    : `Dungeons (${dungeonStructures.length})`}
                </h3>
                <Link
                  href="/dungeon"
                  className="mt-2 inline-block rounded-md bg-blue-500 px-2 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-600 sm:px-4 sm:text-sm"
                >
                  {dungeonStructures.length === 1 ? "Enter Dungeon" : "View Dungeons"}
                </Link>
              </div>
            </div>
          </div>
        )}
        {hasMinimap && props.showSorrounding && clock && (
          <div className="minimap-caption world-glass">{clock}</div>
        )}
        {world &&
          props.onOpenWorldMap &&
          props.isActive &&
          profile &&
          travel.isReady &&
          travel.scene.current &&
          !props.showSorrounding && (
            <TravelMinimap
              key={profile.userId}
              userId={profile.userId}
              sector={sector}
              goals={shownGoals}
              buildings={structures}
              locations={questLocations}
              resources={fieldSites}
              trails={hunts.trails}
              home={profile.village}
              villages={props.compassVillages}
              tutorial={isTutorialActive(profile)}
              clock={clock}
              onOpenWorldMap={props.onOpenWorldMap}
              guide={storyScene.target ? currentStep?.title : undefined}
              attach={travel.scene.current.setMinimap}
            />
          )}
      </div>
      {showRaidModal && userData && (
        <Modal isOpen={showRaidModal} setIsOpen={setShowRaidModal} title="Sector Raid">
          <RaidBrowser
            title="Sector Raid"
            subtitle={`Sector ${userData.sector}`}
            initialBreak={false}
            viewOnly={false}
            sectorFilter={userData.sector}
          />
        </Modal>
      )}
      {props.showSorrounding && sorrounding && userData && originRef.current && (
        <SurroundingUsers
          setIsOpen={props.setShowSorrounding}
          users={sorrounding}
          userData={userData}
          hex={originRef.current}
          allyAttack={allyAttack}
          wars={warData}
          setAllyAttack={setAllyAttack}
          storedBrackets={storedBrackets}
          setStoredBrackets={setStoredBrackets}
          excludeAllies={excludeAllies}
          setExcludeAllies={setExcludeAllies}
          attackUser={(userId) => {
            const target = sorrounding.find((u) => u.userId === userId);
            if (target && !isAttacking && !movePendingRef.current) {
              attackSectorUser(target);
            }
          }}
          robUser={(userId) => {
            const target = sorrounding.find((u) => u.userId === userId);
            if (target && !isRobbing && !movePendingRef.current) {
              rob({
                originSocketId: pusher?.connection.socket_id,
                userId: target.userId,
                longitude: target.longitude,
                latitude: target.latitude,
                sector: sectorRef.current,
              });
            }
          }}
          move={(longitude, latitude) => {
            setTarget({ x: longitude, y: latitude });
          }}
        />
      )}
      {props.isActive &&
        !reading &&
        logbookModalQuestId &&
        logbookModalQuestId !== liveQuestId && (
          <QuestUpdateModal
            questId={logbookModalQuestId}
            onClose={() => setLogbookModalQuestId(null)}
          />
        )}
      {props.isActive &&
        targetUser &&
        (isAttacking || storyScene.isAttacking || userData?.status === "BATTLE") && (
          <div className="absolute top-0 right-0 bottom-0 left-0 z-30 m-auto flex flex-col justify-center bg-black">
            <div className="m-auto text-center text-white">
              <p className="p-5 text-3xl">
                <AvatarImage
                  href={targetUser.avatar}
                  alt={targetUser.username}
                  size={256}
                  priority
                />
              </p>
              <p className="text-5xl">Attacking {targetUser.username}</p>
            </div>
          </div>
        )}
      {healTargetUser && userData && originRef.current && (
        <div className="pointer-events-auto absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 transform">
          <HealingPopover
            targetUser={healTargetUser}
            side="top"
            open={!!healTargetUser}
            onOpenChange={(open) => {
              if (!open) {
                setHealTargetUser(null);
              }
            }}
            onHealComplete={() => setHealTargetUser(null)}
            trigger={<div className="h-1 w-1 opacity-0" />}
          />
        </div>
      )}
      {profileCard && (
        <TravelUserCard
          key={profileCard.openedAt}
          user={profileCard.user}
          anchor={profileCard.anchor}
          fromKeyboard={profileCard.fromKeyboard}
          onClose={() =>
            setProfileCard((current) => (current === profileCard ? null : current))
          }
        />
      )}
      {/* Hunting can receive focus later without dismissing this NPC arrival. */}
      {props.isActive && !deferNpcArrival && arrivalNpc && (
        <Modal
          isOpen={!!arrivalNpc}
          dismissOnInteractOutside={false}
          setIsOpen={(open) => {
            if (!open) setArrivalNpc(null);
          }}
          title={arrivalNpc.username}
        >
          <div className="flex flex-col items-center gap-4 p-2">
            <NpcArrivalPortrait npc={arrivalNpc} />
            {eventStory && (
              <Button
                type="button"
                disabled={isInteracting || isMoving}
                className="w-full"
                onClick={() => {
                  setArrivalNpc(null);
                  openVisit({ post: eventStory.post, selection: eventStory.selection });
                }}
              >
                {eventStory.label}
              </Button>
            )}
            <div className="w-full text-center text-sm [overflow-wrap:anywhere]">
              {arrivalCta?.targetQuest && (
                <p className="font-semibold">Quest target · {arrivalCta.targetQuest}</p>
              )}
              <p>{arrivalCta?.question}</p>
            </div>
            <div className="flex w-full gap-2">
              <Button
                type="button"
                variant={
                  arrivalNpc.npcInteractionType === "HOSTILE" ? "destructive" : "info"
                }
                disabled={isInteracting || isMoving}
                className="flex-1"
                onClick={() => {
                  if (interactWithNpc(arrivalNpc)) setArrivalNpc(null);
                }}
              >
                {isMoving ? "Confirming arrival…" : arrivalCta?.action}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                onClick={() => setArrivalNpc(null)}
              >
                {arrivalCta?.dismiss}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {props.isActive && npcDialog && pendingNpcInteractRef.current && (
        <NpcConversation
          key={npcDialog.logbookQuestId ?? npcDialog.speaker?.at}
          updateFrame={updateMissionFrame}
          name={pendingNpcInteractRef.current.name}
          speaker={
            npcDialog.speaker &&
            thirdPerson &&
            travel.isReady &&
            !encounter &&
            !cameraFocus
              ? {
                  key: pendingNpcInteractRef.current.key,
                  at: npcDialog.speaker.at,
                  questName: npcDialog.speaker.questName,
                }
              : undefined
          }
          dialog={npcDialog}
          isPending={isInteracting}
          onClose={() => {
            // A delayed close must not dismiss a newer conversation.
            setNpcDialog((current) =>
              current?.branches === npcDialog.branches ? null : current,
            );
          }}
          onContinue={(questId, next) => {
            const user = userRef.current;
            if (user && giverPage(questId, next, user.userQuests, user.questData))
              setLogbookModalQuestId((open) =>
                open === requestedQuestId ? questId : open,
              );
          }}
          onReply={(dialogContentId) => {
            const ctx = pendingNpcInteractRef.current;
            if (!ctx || isInteracting) return;
            interactNpc({
              placementId: ctx.placementId,
              positionVersion: ctx.positionVersion,
              copy: ctx.copy,
              visit: npcDialog.speaker?.visit,
              dialogContentId,
            });
          }}
        />
      )}
      {props.isActive && storyScene.villageChooser && (
        <ExamVillageChooser key={trials?.key} {...storyScene.villageChooser} />
      )}
    </div>
  );
  return <TravelSurfaceContext value={surface}>{viewport}</TravelSurfaceContext>;
};

export default Sector;

/** A stationary building visit needs scenery and actors, without global travel, pins or player controls. */
export function StorySector({
  step,
  sector,
}: {
  step: TutorialStepConfig;
  sector: number;
}) {
  const { data: editor } = useRequiredUserDataSelector((u) => canChangeContent(u.role));
  const { globe, mapError } = useMap();
  const window = useTravelWindow(sector, !!editor, "stationary");
  const tile = globe?.tiles[sector];
  if (mapError)
    return (
      <p role="alert" className="p-6">
        Could not load the village. Close this dialog to read the conversation.
      </p>
    );
  if (!tile || !window?.currentSectorMap) return null;
  return (
    <Sector
      storyVisit={step}
      tile={tile}
      sector={sector}
      sectorWindow={window}
      isActive
      target={null}
      showSorrounding={false}
      showActive={false}
      isTraveling={false}
      autoAttackMode={false}
      cameraFocusRevision={0}
      setShowSorrounding={ignoreNavigation}
      setPosition={ignoreNavigation}
      onBuildingEntry={ignoreNavigation}
    />
  );
}

const ignoreNavigation = () => {};

/** The giver's unbound opener is a Logbook reply even when the actor has walked away. */
function NpcConversation({
  dialog,
  onContinue,
  onReply,
  ...props
}: Omit<
  React.ComponentProps<typeof PlacedConversation>,
  "dialog" | "turn" | "answers"
> & {
  dialog: NpcDialog;
  onContinue: (questId: string, next: string) => void;
  onReply: (contentId: string) => void;
}) {
  const { checkRewards } = useCheckRewards();
  const choice = useSingleFlight();
  const current = useRef(dialog.branches);
  useLayoutEffect(() => {
    current.current = dialog.branches;
    return () => {
      current.current = [];
    };
  }, [dialog.branches]);
  const choose = (next?: string) => {
    const nextObjectiveId = dialogChoiceContentId(next, dialog.objectiveId);
    const questId = dialog.logbookQuestId;
    if (!questId) return onReply(nextObjectiveId);
    if (!choice.claim()) return;
    checkRewards(
      { questId, nextObjectiveId },
      {
        onSuccess: (result) => {
          if (!result.success || current.current !== dialog.branches) return;
          props.onClose();
          if (
            !result.resolved &&
            !result.failed &&
            !result.rewardChoicePending &&
            result.userQuest?.questId === questId
          )
            onContinue(questId, nextObjectiveId);
        },
        onSettled: () => choice.release(),
      },
    );
  };
  return (
    <PlacedConversation
      {...props}
      turn={dialog.objectiveId}
      dialog={dialog}
      isPending={props.isPending || choice.isPending}
      answers={dialog.branches.map(({ text, nextObjectiveId }) => ({
        text,
        choose: () => choose(nextObjectiveId),
      }))}
    />
  );
}

/** Limit the fallback to the failed URL so a different arrival portrait can load. */
export const NpcArrivalPortrait = ({ npc }: { npc: SectorUser }) => {
  const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
  const avatar = travelAvatar(npc);
  if (avatar === failedAvatar)
    return (
      <UserRound
        role="img"
        aria-label={`${npc.username} avatar unavailable`}
        className="bg-muted text-muted-foreground size-28 rounded-md p-6"
      />
    );
  return (
    // biome-ignore lint/performance/noImgElement: dynamic CDN avatar, variable intrinsic size
    <img
      key={avatar}
      src={avatar}
      alt={npc.username}
      className="size-28 rounded-md object-contain"
      onError={() => setFailedAvatar(avatar)}
    />
  );
};

/**
 * Mobile browsers synthesize a click on whatever sits under a dialog after the
 * overlay unmounts from the same tap. Keep the sector canvas deaf for that
 * window so closing scouting cannot also walk to a tile.
 */
const MAP_CLICK_BLOCK_AFTER_MODAL_MS = 400;

/** What speech keeps clear of around a story's figure and its control, in tiles. */
const STORY_FIGURE_BOX = { width: 2.2, height: 1.7 };
const OBJECTIVE_ANCHOR: MapAnchor = { kind: "objective" };
/** The objective's pin in tiles, which stands in front of the hex ringed around its tile. */
const OBJECTIVE_PIN = { width: 1.5, height: 1.75 };
/** Whether a lesson asks the player to tap their objective's marker on the map. */
const marksObjective = (step: { elementIds?: readonly string[] } | undefined) =>
  !!step?.elementIds?.includes(TUTORIAL_OBJECTIVE_MARKER_ID);

type MoveUpdateOptions = UserUpdateOptions & {
  fieldTimerId?: string;
};

type PendingArrival = { presence?: ReturnType<typeof getSectorPresenceUpdate> };

type NpcDialog = NonNullable<
  RouterOutputs["overworldAi"]["interactWithOverworldAi"]["dialog"]
>;

interface SectorProps {
  storyVisit?: TutorialStepConfig;
  /** World Centric opens the globe directly from the local map. */
  onOpenWorldMap?: (sector?: number) => void;
  /** Current lesson instruction at the perimeter, shared with the globe guard. */
  tutorialBoundary?: { title: string; action?: string };
  compassVillages?: readonly CompassVillage[];
  sector: number;
  tile: GlobalTile;
  sectorWindow: SectorWindowData;
  target: SectorPoint | null;
  showSorrounding: boolean;
  showActive: boolean;
  /** Retain the scene between tabs without initiating hidden player actions. */
  isActive: boolean;
  /** Keep the destination's services off the dock until the journey ends. */
  isTraveling: boolean;
  autoAttackMode: boolean;
  /** Re-selecting the player tab resumes camera follow without remounting the scene. */
  cameraFocusRevision: number;
  setShowSorrounding: React.Dispatch<React.SetStateAction<boolean>>;
  setPosition: (position: SectorPoint | null) => void;
  /** A building entry replaces queued combat and automatic-travel destinations. */
  onBuildingEntry: () => void;
}
