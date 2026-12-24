"use client";

import { getMutationKey } from "@trpc/react-query";
import type { Grid } from "honeycomb-grid";
import { useAtomValue, useSetAtom } from "jotai";
import { Minimize2, Swords, UserRound } from "lucide-react";
import type React from "react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { getInventoryQuantities } from "@/deltas/item";
import type { UserUpdateOptions } from "@/deltas/profile";
import { getSectorPresenceUpdate, getTravelPositionPatch } from "@/deltas/travel";
import {
  IMG_AVATAR_DEFAULT,
  SECTOR_WALK_STEP_MS,
  STRUCTURE_ADJACENTS,
  WAR_SHRINE_IMAGE_BY_BIOME,
} from "@/drizzle/constants";
import type { UserData, VillageStructure } from "@/drizzle/schema";
import { AUTO_ATTACK_SETTINGS, readAutoAttackSetting } from "@/hooks/autoAttack";
import { useCharacterModelSources } from "@/hooks/characterModels";
import { useCombatEntry } from "@/hooks/combatEntry";
import { useGameScene } from "@/hooks/game-scene";
import { useLocalStorage } from "@/hooks/localstorage";
import { useNavigationRouter } from "@/hooks/navigation";
import { useTutorialStep } from "@/hooks/tutorial";
import { useDebouncedCallback } from "@/hooks/useDebouncedCallback";
import { useDungeonAvailability } from "@/hooks/useDungeonAvailability";
import { useFirstBattlePreload } from "@/hooks/useFirstBattlePreload";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { usePublicQuestLocations } from "@/hooks/usePublicQuestLocations";
import { useSceneMutation } from "@/hooks/useSceneMutation";
import { useSectorCacheUpdate } from "@/hooks/useSectorCacheUpdate";
import { useSectorStructures } from "@/hooks/useSectorStructures";
import { type StorySceneTap, useStoryScene } from "@/hooks/useStoryScene";
import { useTutorialSky } from "@/hooks/useTutorialSky";
import { useVillageDutyPursuit } from "@/hooks/useVillageDuty";
import AvatarImage from "@/layout/Avatar";
import { DayNightIndicator } from "@/layout/DayNightIndicator";
import HealingPopover from "@/layout/HealingPopover";
import Image from "@/layout/Image";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { QuestUpdateModal } from "@/layout/Logbook";
import {
  MapLocationActions,
  useMapLocationSelection,
} from "@/layout/MapLocationActions";
import Modal from "@/layout/Modal";
import { MapAnchored } from "@/layout/map/MapAnchored";
import { MapSpeech, type SpeechAvoid } from "@/layout/map/MapSpeech";
import { TravelStick } from "@/layout/map/TravelControls";
import { NpcDialogModal } from "@/layout/NpcDialogModal";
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
import WebGlError from "@/layout/WebGLError";
import { showActionReadinessToast } from "@/libs/actionFeedback";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { getWorldCycleBrightness } from "@/libs/dayNight";
import { expandedWorldAtom } from "@/libs/expandedWorld";
import type { TerrainHex } from "@/libs/hexgrid";
import { findHex, oddQHexDistance, PathCalculator } from "@/libs/hexgrid";
import { LIGHT_LAYOUT_STORAGE_KEY } from "@/libs/layoutPreference";
import { createMapAnchors, type MapAnchor, TILE_HEX_BOX } from "@/libs/mapAnchors";
import {
  getMapContentRefresh,
  getQuestMapLocations,
  groupMapLocations,
} from "@/libs/mapLocations";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import { dialogChoiceContentId } from "@/libs/objectives";
import {
  arrivalPromptDecision,
  findActionableBoundObjective,
  isArrivalPromptStale,
  liveNpcTiles,
  npcCopyKey,
  npcReach,
  resolveArrivalPromptCta,
} from "@/libs/overworldAi";
import type { WanderTile } from "@/libs/overworldWander";
import {
  GATHERING_CANCEL_PREFIX,
  getArrivalQuestTriggers,
  getBoundObjectiveCandidates,
} from "@/libs/quest";
import { findConsecutiveQuestId } from "@/libs/questRun";
import {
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
import type { WithUnpackedMap } from "@/libs/sector-map/packing";
import { createGenericStructure, withSectorShrine } from "@/libs/sector-map/structures";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { getSectorTile } from "@/libs/sector-map/validation";
import { sectorGridNeighbors } from "@/libs/sector-map/world-grid";
import type {
  GlobalTile,
  SectorPoint,
  SectorUser,
} from "@/libs/sector-map/world-types";
import { subscribeSharedChannel } from "@/libs/sharedChannel";
import { isUserCurrentlyStealthed } from "@/libs/stealth";
import { isStoryPlacementId } from "@/libs/storyActors";
import { showMutationToast } from "@/libs/toast";
import {
  isSectorPresenceStatus,
  isTravelKeyBlocked,
  keepEarlyFooting,
  reportableQuestNotifications,
  SECTOR_ARRIVAL_BATCH_LIMIT,
  SECTOR_ARRIVAL_BATCH_MS,
  SECTOR_POLL_MS,
  SECTOR_POLL_RETRY_MS,
  SECTOR_SNAPSHOT_FRESH_MS,
} from "@/libs/travel";
import {
  announceTutorialLayout,
  getMapConversationObjectiveIds,
  isTutorialArrivalStep,
  isTutorialCaptureStep,
  TUTORIAL_MAP_POINTER_CLEARANCE_PX,
  TUTORIAL_OBJECTIVE_MARKER_ID,
} from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { getAllyStatus, isAutoAttackTarget, mapAttackRelation } from "@/utils/alliance";
import { getContentRole, isStaffRole } from "@/utils/permissions";
import { sleep } from "@/utils/time";
import {
  blockingPopupOpenAtom,
  selectUserWithoutPosition,
  useRequiredUserDataSelector,
  useUserDataRef,
} from "@/utils/UserContext";
import type { MapContentEvent, MapLocation } from "@/validators/mapLocation";

/**
 * Renders the player's current sector plus its 8 neighbors (the sectorWindow
 * prop) as one continuous, seamlessly scrollable world. Moves and border
 * crossings animate client-side and reconcile with the server afterwards;
 * window changes patch the live scene in place instead of rebuilding it.
 */
const Sector = (props: SectorProps) => {
  const centerEntry = props.sectorWindow.sectors.find(
    (entry) => entry.sector === props.sector,
  );
  if (!centerEntry) throw new Error(`Sector ${props.sector} missing from window`);
  return <SectorScene {...props} centerEntry={centerEntry} />;
};

/** Own the travel renderer while reconciling live movement with the visible sector window. */
const SectorScene = (props: SectorProps & { centerEntry: SectorWindowEntry }) => {
  const { sector, sectorWindow, target, showActive, autoAttackMode, centerEntry } =
    props;
  const isActiveRef = useRef(props.isActive);
  isActiveRef.current = props.isActive;
  const sectorMap = centerEntry.map;
  const { setPosition } = props;
  const { isWorldExpanded, setWorldExpanded } = props;
  // The renderer's host outlives the in-page and expanded layouts, so the scene moves between them.
  const mountRef = useRef<HTMLDivElement | null>(null);
  const setExpandedWorld = useSetAtom(expandedWorldAtom);
  useEffect(() => {
    setExpandedWorld(isWorldExpanded);
    return () => setExpandedWorld(false);
  }, [isWorldExpanded, setExpandedWorld]);
  useEffect(() => {
    if (!isWorldExpanded) return;
    const returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Space belongs to the map's jump control until the player tabs to a button.
    const map = mountRef.current?.querySelector("canvas") ?? mountRef.current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const page = document.querySelector<HTMLElement>("body > [data-world-page]");
    const height = page?.style.height ?? "";
    if (page) {
      // The world is portalled to body. Preserve the covered page's scroll extent while suspending its paint.
      page.style.height = `${Math.max(page.offsetHeight, page.scrollHeight)}px`;
      page.setAttribute("data-world-covered", "true");
    }
    map?.focus({ preventScroll: true });
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"][data-state="open"]')
      )
        setWorldExpanded(false);
    };
    document.addEventListener("keydown", onEscape);
    return () => {
      document.body.style.overflow = overflow;
      if (page) {
        page.removeAttribute("data-world-covered");
        page.style.height = height;
      }
      document.removeEventListener("keydown", onEscape);
      // Do not steal focus from a dialog or navigation target that took it during dismissal.
      if (
        returnFocus?.isConnected &&
        (document.activeElement === document.body || document.activeElement === map)
      )
        returnFocus.focus({ preventScroll: true });
    };
  }, [isWorldExpanded, setWorldExpanded]);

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
  const [sorrounding, setSorrounding] = useState<SectorUser[]>([]);
  const publishSurroundingsRef = useRef(false);
  publishSurroundingsRef.current =
    props.showSorrounding ||
    autoAttackMode ||
    !!healTargetUser ||
    !!characterSelection.key;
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
  const cameraFocusRef = useRef<MapAnchor | null>(null);
  // Global travel lands a tutorial player within a few tiles of the capture
  // target, so that step opens zoomed right in: the puppy and its marker fill
  // the view rather than being a speck somewhere on a 26x26 map. The opening scene
  // at Horizon does the same for its figures. Only the opening view -- zooming back out afterwards sticks, as it does anywhere
  // else, and every other step keeps the player's stored zoom.
  const { currentStep, completeTutorialAction } = useTutorialStep();
  const openSectorZoomedIn =
    isTutorialCaptureStep(currentStep) || isTutorialArrivalStep(currentStep);
  const [buildingSelection] = useState(createBuildingSelection);
  const [openingServiceId, setOpeningServiceId] = useState<string | null>(null);
  const [isWalkingToBuilding, setWalkingToBuilding] = useState(false);
  const buildingEntryRef = useRef<{
    service: VillageStructure;
    sector: number;
  } | null>(null);
  const [logbookModalQuestId, setLogbookModalQuestId] = useState<string | null>(null);
  const [showRaidModal, setShowRaidModal] = useState<boolean>(false);
  const [npcDialog, setNpcDialog] = useState<NpcDialog | null>(null);
  const [arrivalNpc, setArrivalNpc] = useState<SectorUser | null>(null);
  // A blocking global popup (e.g. daily rewards) is up or still loading — hold the arrival prompt.
  const isBlockingPopupOpen = useAtomValue(blockingPopupOpenAtom);

  // References which shouldn't update
  const originRef = useRef<TerrainHex | undefined>(undefined);
  // What overlays over the map hold on to: markers, glows and speech.
  const [mapAnchors] = useState(createMapAnchors);
  const onStoryTapRef = useRef<StorySceneTap>(() => null);
  const pathFinderRef = useRef<PathCalculator | null>(null);
  const gridRef = useRef<Grid<TerrainHex> | null>(null);
  const usersRef = useRef<SectorUser[]>([]);
  const actorRevisionRef = useRef(0);
  // Server-clock offset for the render loop, which must not re-subscribe when it changes.
  const timeDiffRef = useRef(0);
  const showSorroundingRef = useRef<boolean>(props.showSorrounding);
  const ignoreMapClicksUntilRef = useRef<number>(0);
  useEffect(() => {
    buildingSelection.reset();
    buildingEntryRef.current = null;
    setOpeningServiceId(null);
  }, [sector, buildingSelection]);
  const userRef = useUserDataRef(() => positionChangedRef.current());
  const positionChangedRef = useRef(() => {});
  const lastAutoAttackTimeRef = useRef<number | null>(null);
  const pendingCrossRef = useRef<SectorMapEdge | null>(null);
  // One logical grid over the whole 3x3 window, so paths and hover highlights
  // cross sector borders as if the world were a single map
  // Account/quest refreshes leave map topology unchanged. Scene readiness must not rebuild this grid.
  const windowNav = useMemo(
    () => buildWindowNav(sectorWindow.sectors, 10),
    [sectorWindow.sectors],
  );
  const windowNavRef = useRef(windowNav);
  windowNavRef.current = windowNav;
  // Incremented whenever a completed crossing changes the window center, so
  // stale async window patches cannot win a race against the latest crossing.
  // The character's live tile during walk animations; authoritative for
  // scene rebuilds that land mid-walk (userData only updates on completion)
  const animatedPositionRef = useRef<{ x: number; y: number } | null>(null);
  const pendingWorldTargetRef = useRef<{ sector: number; x: number; y: number } | null>(
    null,
  );
  const walkAnimatingRef = useRef(false);
  const motionStepsRef = useRef(new Map<string, TravelMotionStep>());
  /** Unique walk ownership survives cancellation while an earlier callback is still awaiting sleep. */
  const remoteWalksRef = useRef(new Map<string, symbol>());
  const [arrivalRevision, setArrivalRevision] = useState(0);
  /** Announced players missing from the snapshot; a burst resolves through one narrow read. */
  const arrivalsRef = useRef({
    wanted: new Map<string, PendingArrival>(),
    staged: new WeakMap<object, PendingArrival>(),
    lastMove: new Map<string, TravelCell & { at: number }>(),
    earlyFootings: new Map<string, FootingEvent>(),
    footings: new Map<string, FootingEvent>(),
    queued: new Set<string>(),
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });
  const movePendingRef = useRef(false);
  const moveTargetRef = useRef<TravelSnapshot["routeTarget"]>(null);
  const mountedRef = useRef(true);
  // Client-authoritative sector id: updated imperatively the moment a
  // crossing commits (the prop lags a render behind), synced on prop change
  const sectorRef = useRef(sector);
  useEffect(() => {
    sectorRef.current = sector;
    // Remote walks belong to one visit. The viewer's own step can cross the border.
    for (const id of remoteWalksRef.current.keys()) motionStepsRef.current.delete(id);
    remoteWalksRef.current.clear();
    const arrivals = arrivalsRef.current;
    clearTimeout(arrivals.timer);
    arrivals.timer = undefined;
    arrivals.queued.clear();
    arrivals.wanted.clear();
    arrivals.staged = new WeakMap();
    arrivals.lastMove.clear();
    arrivals.earlyFootings.clear();
    arrivals.footings.clear();
  }, [sector]);
  const routeTargetRef = useRef<TravelSnapshot["routeTarget"]>(
    target ? { sector, ...target } : null,
  );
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
  // Latest window data for imperative journey/scene code: click handlers and
  // crossings outlive the render that created them
  const sectorWindowRef = useRef(sectorWindow);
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
  // Guided lessons frame the speaker and the next required tile together.
  const thirdPerson = !isTutorialActive(profile);
  const shareFooting = useSceneMutation({
    mutationKey: getMutationKey(api.travel.shareFooting),
    mutationFn: (point: SharedFooting) =>
      utils.client.travel.shareFooting.mutate(point),
    meta: { handlesTransportError: true },
    retry: false,
  });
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
  const { prepareInventoryUpdate, updateInventory, invalidateInventory } =
    useInventoryCacheUpdate();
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
  const { data } = api.travel.getSectorData.useQuery(
    { sector: sector },
    {
      // Prepare an uncached destination offscreen, then sleep until its scene is visible.
      enabled: (query) => props.isActive || query.state.data === undefined,
      placeholderData: (previous) => previous,
      notifyOnChangeProps: ["data"],
      // Keep own vitals/appearance and all other presence reactive; own coordinates come from the scene.
      select: (data) => {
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
        props.isActive
          ? query.state.status === "error"
            ? SECTOR_POLL_RETRY_MS
            : SECTOR_POLL_MS
          : false,
      // A confirmed movement patch stays fresh across a refocus or remount this soon after it.
      staleTime: 10_000,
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
  const villageStructures = useSectorStructures(
    sector,
    data?.villageRevision,
    props.isActive,
  );
  /** Combines player records and overworld AIs for the shared sector-user rendering path. */
  const fetchedUsers = useMemo(() => {
    if (data?.users === undefined) return undefined;
    const own = userRef.current;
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
    data?.users,
    data?.viewer,
    data?.overworldAis,
    data?.protectors,
    profile,
    sector,
  ]);
  const warData = data?.warData;
  const {
    data: sectorDungeons,
    onContentUpdated: refreshDungeonEntrances,
    onContentSubscribed: recoverDungeonEntrances,
  } = useDungeonAvailability(
    sector,
    props.isActive && userData?.sector === sector,
    timeDiff,
  );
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
    { enabled: userData?.sector === sector },
  );
  const activeRaid = sectorRaidsData?.raids?.[0] ?? null;

  const {
    data: publicLocations = [],
    updatePublicLocations,
    onContentSubscribed: recoverPublicLocations,
  } = usePublicQuestLocations(timeDiff, props.isActive);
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
      if (refresh.mapAssets) void utils.mapAsset.getAll.invalidate();
      if (refresh.dungeons) contentHandlers.current.refreshDungeonEntrances();
      if (refresh.profile) void utils.profile.getUser.invalidate();
    };
    /** Recover current public scenery and dungeon availability after subscription reconnects. */
    const recover = () => {
      contentHandlers.current.recoverPublicLocations();
      contentHandlers.current.recoverDungeonEntrances();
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
  const userSector = userData?.sector;
  const userRole = userData?.role;
  const playsAsPlayer = userData?.playsAsPlayer ?? false;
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
            data?.questPlacements ?? [],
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
      data?.questPlacements,
    ],
  );
  // Objectives the map shows without a marker: those a structure stands for, and a
  // lesson's conversation on the map.
  // The travel scene reconciles its actors when this set's identity changes.
  // Joined, so the set below keeps its identity while the ids stay the same.
  const lessonDialogIds = getMapConversationObjectiveIds(
    props.isActive ? currentStep : undefined,
  ).join();
  const unmarkedObjectiveIds = useMemo(
    () =>
      new Set([
        ...questLocations.filter((l) => l.active).map((l) => l.objectiveId),
        ...(lessonDialogIds ? lessonDialogIds.split(",") : []),
      ]),
    [questLocations, lessonDialogIds],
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

  /** Keyboard and pointer destinations share the same pending crossing and walk queue. */
  const selectTravelTile = (destination: number, x: number, y: number) => {
    if (destination === sectorRef.current) {
      setTarget({ x, y });
      return;
    }
    const { sectors } = sectorWindowRef.current;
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

  const { mutate: checkQuest } = api.quests.checkLocationQuest.useMutation({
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
        const questId = findConsecutiveQuestId(
          userData?.userQuests,
          result.questIdsUpdated,
        );
        if (questId) setLogbookModalQuestId(questId);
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
    if (publishSurroundingsRef.current) setSorrounding([...usersRef.current]);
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
      { sector: sectorRef.current },
      { refetchType: isActiveRef.current ? "active" : "none" },
    );

  /** Resolve the queued newcomers that the snapshot still lacks and add them to it. */
  const flushArrivals = async () => {
    const arrivals = arrivalsRef.current;
    arrivals.timer = undefined;
    const sector = sectorRef.current;
    if (!isActiveRef.current || sector !== props.sector) {
      // A hidden or crossing scene reads its snapshot when it is shown.
      for (const id of arrivals.wanted.keys()) cancelArrival(id);
      return reloadSectorPresence();
    }
    // An unfinished snapshot read may predate the arrivals; resolve them after it settles.
    if (isSectorFetching()) {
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
    for (const questId of dialogQuestIds) setLogbookModalQuestId(questId);
    if (shouldCheckQuest || forceCheck) checkQuest();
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
      if (!mountedRef.current || !canAttemptAwakeAction(userRef.current)) break;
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

  /** Reuse a loaded sector for navigation and refresh the scene at the new origin. */
  const reAnchorToSector = (sector: number, col: number, row: number): boolean => {
    const registry = travel.scene.current;
    const grid = registry?.sectors.get(sector)?.grid;
    if (!registry || !grid) return false;
    sectorRef.current = sector;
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
      if (!mountedRef.current || !canAttemptAwakeAction(userRef.current)) break;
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
    mutation: UserUpdateOptions,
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
    let crossDest: { sector: number; x: number; y: number } | null = null;
    const cross = pendingCrossRef.current;
    if (isActiveRef.current && cross && routeTargetRef.current === requestTarget) {
      if (
        isOnSectorMapEdge(sectorMap, cross, { x: data.longitude, y: data.latitude })
      ) {
        pendingCrossRef.current = null;
        const dest = peekPendingCrossDestination(cross);
        const pending = pendingWorldTargetRef.current;
        if (dest && pending)
          crossDest = { sector: pending.sector, x: dest.x, y: dest.y };
        crossingPromise = moveStepAsync(
          buildCrossingPayload(cross, { x: data.longitude, y: data.latitude }, dest),
        );
        // Attach a rejection handler immediately; handleCrossing awaits the
        // original promise after the walk and lets the movement error handler recover.
        void crossingPromise.catch(() => undefined);
      }
    }
    // onMutate already started this walk; crossing requests may overlap it
    // only after the preceding move has committed.
    await walk;
    if (!mountedRef.current) {
      // Finish any pre-fired crossing before onSettled refreshes the profile.
      await crossingPromise?.catch(() => undefined);
      return;
    }
    if (crossingPromise) {
      await handleCrossing(
        crossingPromise,
        crossDest,
        { x: data.longitude, y: data.latitude },
        data.location,
        mutation,
        requestTarget,
      );
      return;
    }
    // Reconcile even when a stale client map could not animate a path.
    snapMovementPosition(data);
    // Update all state only once at the end to avoid excessive re-renders
    setPosition({ x: data.longitude, y: data.latitude });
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
   * When the clicked world target lies in the sector directly across the
   * given border, it can ride along as the crossing's landing tile so no
   * separate resume move is needed. The pending ref stays set until the
   * crossing lands (applyCrossing routing clears it), keeping the journey
   * marked active until its sector data is ready.
   */
  const peekPendingCrossDestination = (
    direction: SectorMapEdge,
  ): SectorPoint | null => {
    const pending = pendingWorldTargetRef.current;
    if (!pending) return null;
    const window = sectorWindowRef.current;
    const current = window.sectors.find(
      (candidate) => candidate.sector === sectorRef.current,
    );
    if (!current) return null;
    const { dx, dy } = sectorMapEdgeOffset(direction);
    const adjacent = window.sectors.find(
      (candidate) =>
        candidate.dx === current.dx + dx && candidate.dy === current.dy + dy,
    );
    if (!adjacent || adjacent.sector !== pending.sector) return null;
    return { x: pending.x, y: pending.y };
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
    mutation: UserUpdateOptions,
    requestTarget: TravelSnapshot["routeTarget"],
  ) => {
    if (!userData) return;
    const hasQueuedTarget = routeTargetRef.current !== requestTarget;
    if (!hasQueuedTarget) pendingCrossRef.current = null;
    sectorRef.current = data.sector;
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
      // Destination not in the rendered window (rapid multi-cross):
      // resume when the new window arrives
      originRef.current = undefined;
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
      const landedEntry = sectorWindowRef.current.sectors.find(
        (candidate) => candidate.sector === data.sector,
      );
      const targetEntry = sectorWindowRef.current.sectors.find(
        (candidate) => candidate.sector === pendingTarget.sector,
      );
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
    crossDest: { sector: number; x: number; y: number } | null,
    edge: SectorPoint,
    location: string,
    mutation: UserUpdateOptions,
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
    mutation: UserUpdateOptions,
  ) => {
    const patch = getTravelPositionPatch({ ...position, updatedAt: new Date() });
    if (await updateUser(patch, mutation)) return;
    const current = userRef.current;
    if (
      current &&
      (current.sector !== position.sector ||
        current.longitude !== position.longitude ||
        current.latitude !== position.latitude ||
        current.location !== position.location)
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
        sectorRef.current = data.sector;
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
    mutation: UserUpdateOptions,
    requestTarget: TravelSnapshot["routeTarget"],
  ) => {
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
        { ...mutation, userRecovery: res.userRecovery ?? mutation.userRecovery },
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
  const movementUiPending = useRef(false);
  const autoAttackRef = useRef(() => {});
  const publishMovementStatus = (pending: boolean) => {
    const next = pending && !!(arrivalNpc || npcDialog);
    if (next !== movementUiPending.current) {
      movementUiPending.current = next;
      setMoving(next);
    }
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
        userRevision: prepareUserUpdate(),
      };
    },
    onSuccess: async (res, input, context) => {
      if (res.success && res.data) showActionReadinessToast(res);
      const walk = context?.walk ?? Promise.resolve();
      const mutation = {
        revision: context?.userRevision,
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
        const walking = !!input.arrival && !autoAttackMode && !context.entryCommitted;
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
    onSettled: async (_data, _error, input, context) => {
      walkAnimatingRef.current = false;
      movePendingRef.current = false;
      if (mountedRef.current) {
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
        if (!movePendingRef.current) void completeTutorialAction("sectorWalk");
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
      const path = pathFinderRef.current.getShortestPath(
        originRef.current,
        target,
        scene.routeFilter(sectorRef.current),
      );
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
    void executeMove(input).catch(() => undefined);
  };

  /** One entry action queues the walk and opens its page once the server confirms arrival. */
  const enterBuilding = (service: VillageStructure) => {
    if (buildingEntryRef.current || !isActiveRef.current) return;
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
    const dest = peekPendingCrossDestination(direction);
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
      onMutate: prepareUserUpdate,
      onSuccess: async (data, variables, revision) => {
        await updateUser(data, { revision });
        showMutationToast(data, {
          hideSuccess: data.message === "Interaction complete",
        });
        // A dialog choice either continues with the NPC's next dialog or ends the conversation.
        if (data.success && data.dialog) {
          setNpcDialog(data.dialog);
        } else if (variables.dialogContentId) {
          setNpcDialog(null);
        }
        if (
          data.success &&
          !data.battleId &&
          (variables.dialogContentId || !data.dialog)
        ) {
          // A claimed objective can pay items and profile rewards; refresh their views now
          // rather than leaving them stale until a page reload.
          void Promise.allSettled([
            invalidateInventory(),
            utils.profile.getDashboard.invalidate(),
            utils.quests.getQuestHistory.invalidate(),
          ]);
        }
        if (!data.success || (!data.battleId && !data.dialog)) {
          // Placements and public quest locations can change with the interaction. The
          // server rechecks the next interaction, so the controls need not wait for this read.
          void utils.travel.getSectorData.invalidate({ sector });
        }
        if (data.rewardChoicePending) {
          void openRewardChoice();
        }
      },
      onError: (_error, variables) => {
        // A failed choice must not leave a dialog whose branch may already be spent.
        if (variables.dialogContentId) setNpcDialog(null);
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
    pendingNpcInteractRef.current = {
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
      interactWithNpc(npc);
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
      // Confirmed moves can arrive out of order, even while the scene is loading.
      // Keep their server times through departures. Cosmetic footing only orders offsets.
      const { lastMove, wanted, earlyFootings, footings } = arrivalsRef.current;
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
          const pending = wanted.get(userId);
          if (pending) {
            pending.presence = { ...pending.presence, curHealth, maxHealth };
            return;
          }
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
  }, [pusher, props.sector, utils]);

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
    if (npcDialog) {
      const pending = pendingNpcInteractRef.current;
      if (
        !pending ||
        isArrivalPromptStale({
          promptedPlacementId: npcCopyKey({
            npcPlacementId: pending.placementId,
            npcCopy: pending.copy,
          }),
          npcs: live,
          playerLongitude: userData?.longitude,
          playerLatitude: userData?.latitude,
        })
      ) {
        setNpcDialog(null);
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
    if (decision.prompt) setArrivalNpc(decision.prompt);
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
    isInteracting,
    isBlockingPopupOpen,
    userData?.status,
    props.isActive,
  ]);

  // Auto-attack logic for ANBU users
  const maybeAutoAttack = () => {
    const userData = userRef.current;
    if (
      isActiveRef.current &&
      autoAttackMode &&
      userData?.anbuId &&
      userData?.status === "AWAKE" &&
      !hasLiveMinigameProtection(userData) &&
      originRef.current &&
      !movePendingRef.current &&
      !walkAnimatingRef.current &&
      !isAttacking &&
      sector === userData?.village?.sector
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
      const window = sectorWindowRef.current;
      const current = window.sectors.find(
        (entry) => entry.sector === sectorRef.current,
      );
      const target = window.sectors.find(
        (entry) => entry.sector === worldTarget.sector,
      );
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
    if (userData) {
      const { wanted, queued, staged } = arrivalsRef.current;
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
      setSorrounding(enrichedData);
      actorRevisionRef.current++;
      usersRef.current = enrichedData.map((user) =>
        user.userId === userData.userId && animatedPositionRef.current
          ? {
              ...user,
              longitude: animatedPositionRef.current.x,
              latitude: animatedPositionRef.current.y,
            }
          : user,
      );
      for (const user of usersRef.current) {
        wanted.delete(user.userId);
        queued.delete(user.userId);
      }
    }
  }, [fetchedUsers, arrivalRevision]);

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
    showSorroundingRef.current || performance.now() < ignoreMapClicksUntilRef.current;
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
      const tap = onStoryTapRef.current(actor.npcPlacementId);
      if (tap?.attacked) setTargetUser(tap.attacked);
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
  const takeStep = (next: SectorFooting) =>
    selectTravelTile(next.sector, next.col, next.row);
  const onDoor = (id: string) =>
    !isMapHeldByScene &&
    !buildingEntryRef.current &&
    buildingSelection.walkInto(id, structures, enterBuilding);
  const travelCallbacks = useRef({
    characterActionSnapshot,
    onStep: takeStep,
    onDoor,
    onTap: onTravelTap,
    onReady: () => {},
  });
  travelCallbacks.current = {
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
  // The scene caches village navigation per structure list and redraws a still map when the
  // window's identity changes, so the projection keeps its identity until its inputs change.
  const dungeonSector = sectorRef.current;
  const travelWindow = useMemo(
    () =>
      sectorWindow.sectors.map((entry) => ({
        ...entry,
        structures: withSectorShrine(
          [
            ...entry.structures,
            ...(entry.sector === dungeonSector ? dungeonStructures : []),
          ],
          entry.map,
          entry.globalTileType,
        ),
      })),
    [sectorWindow.sectors, dungeonStructures, dungeonSector],
  );
  const inputs = {
    thirdPerson,
    window: travelWindow,
    autoAttackMode,
    showUsers: showActive,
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
  const sources = useCharacterModelSources();
  const travel = useGameScene(
    "travel",
    mountRef,
    async (mount, signal, onError) => {
      const { createWorldTravelScene } = await import(
        "@/libs/rendering/world3d/travel"
      );
      return createWorldTravelScene({
        sources,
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
          return {
            ...travelSnapshot.current,
            travelling: movePendingRef.current || walkAnimatingRef.current,
            actorRevision: actorRevisionRef.current,
            motionSteps: motionStepsRef.current,
            routeTarget: pendingWorldTargetRef.current ?? routeTargetRef.current,
            sector: sectorRef.current,
            viewer: userRef.current,
            users: storyScene.withCast(usersRef.current),
            cameraFocus: cameraFocusRef.current,
            col: animatedPositionRef.current?.x ?? userRef.current?.longitude ?? 0,
            row: animatedPositionRef.current?.y ?? userRef.current?.latitude ?? 0,
            nav: windowNavRef.current,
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
        canBatchStep: ({ sector, col, row }, origin) => {
          const user = userRef.current;
          const map = sectorWindowRef.current.sectors.find(
            (s) => s.sector === sector,
          )?.map;
          if (
            !user ||
            !map ||
            (origin.col !== col && (col === 0 || col === map.width - 1)) ||
            (origin.row !== row && (row === 0 || row === map.height - 1)) ||
            travelSnapshot.current.autoAttackMode ||
            buildingEntryRef.current ||
            !["wilderness", "water", "road"].includes(
              getSectorTile(map, { x: col, y: row })?.zone ?? "",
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
  // The tutorial's scenes, staged around the player.
  const storyScene = useStoryScene({
    step: props.isActive && profile?.status === "AWAKE" ? currentStep : undefined,
    sector,
    map: travelWindow.find((entry) => entry.sector === sector)?.map,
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
  // Keep the next map action in view with the player; a speaker leads the camera
  // while a scene has no action to take. This keeps touch targets clear of narrow edges.
  const cameraFocus =
    storyScene.target ??
    storyScene.lines.at(-1)?.anchor ??
    (marksObjective(props.isActive ? currentStep : undefined)
      ? OBJECTIVE_ANCHOR
      : null);
  useLayoutEffect(() => {
    onStoryTapRef.current = storyScene.onStoryTap;
    cameraFocusRef.current = cameraFocus;
  });
  // A tutorial player's first battle downloads while its lesson waits for their tap.
  useFirstBattlePreload(!!storyScene.target);
  // Speech leaves the player's character and the ground to tap in view.
  const storyTargetBox =
    storyScene.target?.kind === "actor" ? STORY_FIGURE_BOX : TILE_HEX_BOX;
  const speechAvoids: SpeechAvoid[] = [
    ...(userData
      ? [{ anchor: { kind: "actor" as const, key: `user:${userData.userId}` } }]
      : []),
    ...(storyScene.target
      ? [
          {
            anchor: storyScene.target,
            box: storyTargetBox,
            clearanceBelow: TUTORIAL_MAP_POINTER_CLEARANCE_PX,
          },
        ]
      : []),
  ];
  const attachSceneHost = useCallback((slot: HTMLDivElement | null) => {
    if (!slot) return;
    mountRef.current ??= document.createElement("div");
    mountRef.current.tabIndex = -1;
    slot.appendChild(mountRef.current);
  }, []);
  useEffect(() => {
    // An accepted entry walk finishes visibly behind its dialog; map input stays disabled.
    travel.scene.current?.setPaused(!props.isActive && !isWalkingToBuilding);
  }, [props.isActive, isWalkingToBuilding, travel.isReady]);

  // The expanded layout fills the viewport's height, which a same-width move does not report.
  useEffect(() => {
    if (travel.isReady) travel.scene.current?.fit();
  }, [isWorldExpanded, travel.isReady]);
  const [showWorldLoader, setShowWorldLoader] = useState(false);
  useEffect(() => {
    if (travel.isReady || travel.error) {
      setShowWorldLoader(false);
      return;
    }
    // Cached terrain normally renders before loading feedback needs to appear.
    const timer = setTimeout(() => setShowWorldLoader(true), 200);
    return () => clearTimeout(timer);
  }, [travel.isReady, travel.error]);
  // Invalidate the paused destination on arrival so character tracking can resume.
  useEffect(() => {
    if (travel.isReady) travel.scene.current?.recenter();
  }, [travel.isReady, props.cameraFocusRevision, profile?.status, thirdPerson]);
  useEffect(() => {
    if (!props.isActive || !travel.isReady || !canAttemptAwakeAction(profile)) return;
    travelCallbacks.current.onReady();
    continueMovement();
    document.addEventListener("keydown", onDocumentKeyDown);
    return () => document.removeEventListener("keydown", onDocumentKeyDown);
  }, [travel.isReady, profile?.status, props.isActive]);
  useEffect(() => {
    sectorWindowRef.current = sectorWindow;
    if (!travel.isReady) return;
    void travel.scene.current
      ?.updateWindow()
      .catch((error: unknown) => console.error("Travel window unavailable", error));
  }, [sectorWindow, dungeonStructures, questLocations, travel.isReady]);

  // Arrival-modal CTA. `interactWithOverworldAi` dispatches on an actionable bound objective
  // (dialog / defeat / deliver) before falling back to a mission grant, so the prompt names the
  // real action rather than always promising a mission. Reuses the same server-side projection +
  // matcher; the one thing the client can't see is item possession (userData.items holds only
  // equipped items), so deliveries are predicted by reachability alone via `ignoreItemOwnership`.
  const arrivalBound =
    arrivalNpc &&
    arrivalNpc.npcInteractionType !== "HOSTILE" &&
    arrivalNpc.npcPlacementId &&
    userData
      ? findActionableBoundObjective({
          activeQuests: getBoundObjectiveCandidates(userData),
          ownedItemIds: [],
          placementId: arrivalNpc.npcPlacementId,
          ignoreItemOwnership: true,
        })
      : null;
  const arrivalCta = arrivalNpc
    ? resolveArrivalPromptCta(arrivalNpc, arrivalBound?.objective.task ?? null)
    : null;
  const weatherControls = (
    <div
      data-sector-weather
      data-map-hud=""
      className="absolute top-3 right-3 z-10 flex items-start gap-2"
    >
      {/* The tutorial's map has a sky of its own, which the world's clock would contradict. */}
      {!isTutorialActive(profile) && (
        <DayNightIndicator
          className="bg-background/90 rounded-lg border px-3 py-2 shadow-md backdrop-blur-sm"
          previewDate={lightingPreviewDate}
          onPreviewDateChange={setLightingPreviewDate}
          previewWeather={weatherPreview}
          onPreviewWeatherChange={setWeatherPreview}
        />
      )}
      {isWorldExpanded && (
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="bg-background/90"
          aria-label="Exit expanded world"
          onClick={() => setWorldExpanded(false)}
        >
          <Minimize2 className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
  const actionActorKey = characterSelection.key;
  const actionActor = usersRef.current.find(
    (user) => travelActorKey(user) === actionActorKey,
  );
  // A building's card would cover what a story scene or a lesson's target shows on the map.
  const isMapHeldByScene = !!cameraFocus || openSectorZoomedIn;
  const content = (
    <div
      data-world-expanded={isWorldExpanded ? "true" : undefined}
      data-map-root=""
      data-spotlight-scene=""
      className={isWorldExpanded ? "fixed inset-0 z-50 bg-[#263c36]" : "relative"}
    >
      <div className="relative">
        <div
          id="tutorial-travel-sector"
          ref={attachSceneHost}
          aria-busy={!travel.isReady && !travel.error}
          className={!travel.isReady && !travel.error ? "min-h-60" : undefined}
        ></div>
        {/* Lesson anchors keep a hex on the tile of the viewer's objective marker, and of what
            a story scene points at, so guidance rings the tile to tap. */}
        <MapAnchored
          anchors={mapAnchors}
          anchor={OBJECTIVE_ANCHOR}
          box={TILE_HEX_BOX}
          shape="hex"
          pin={OBJECTIVE_PIN}
          id={TUTORIAL_OBJECTIVE_MARKER_ID}
          onPlaced={announceTutorialLayout}
        />
        <MapAnchored
          anchors={mapAnchors}
          anchor={storyScene.target}
          box={TILE_HEX_BOX}
          shape="hex"
          id="tutorial-map-target"
          onPlaced={announceTutorialLayout}
        />
        <MapAnchored
          anchors={mapAnchors}
          anchor={storyScene.marker}
          box={{ width: 1.6, height: 1.4 }}
        >
          {storyScene.smoke > 0 && (
            <span key={storyScene.smoke} className="story-smoke absolute inset-0" />
          )}
        </MapAnchored>
        {storyScene.flash > 0 && (
          <div
            key={storyScene.flash}
            aria-hidden="true"
            className="story-flash pointer-events-none absolute inset-0 z-10"
          />
        )}
        <MapSpeech
          anchors={mapAnchors}
          lines={storyScene.lines}
          avoid={speechAvoids}
          onPlaced={announceTutorialLayout}
        />
        {showWorldLoader && !travel.isReady && !travel.error && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div
              role="status"
              className="bg-background/95 flex items-center gap-2 rounded-lg border px-3 py-2 text-sm shadow-md motion-reduce:[&_img]:animate-none"
            >
              <Loader noPadding size={20} />
              <span>Loading world…</span>
            </div>
          </div>
        )}
        {props.showCompass !== false && (
          <aside
            aria-label="Map compass and neighboring sectors"
            data-map-hud=""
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
        {weatherControls}
        {thirdPerson && travel.isReady && !props.showSorrounding && (
          <TravelStick
            northRef={travel.scene.current?.setNorthMarker}
            steer={(input) => travel.scene.current?.walker.steer(input)}
            jump={() => travel.scene.current?.jump()}
          />
        )}
      </div>
      {travel.error && <WebGlError />}
      {inspectedLocations && (
        <Modal
          title={inspectedLocations[0]?.name ?? "Location"}
          isOpen={!!inspectLocationId}
          returnFocusRef={inspectTriggerRef}
          setIsOpen={(open) => {
            if (!(typeof open === "function" ? open(!!inspectLocationId) : open))
              setInspectLocationId(null);
          }}
        >
          {inspectedLocations.map((location) => (
            <div key={location.id} className="space-y-2">
              {inspectedLocations.length > 1 && (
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
      {props.isActive && !isMapHeldByScene && (
        <TravelBuildingControl
          selection={buildingSelection}
          structures={structures}
          onEnter={enterBuilding}
          openingServiceId={openingServiceId}
          anchors={mapAnchors}
          sector={sector}
          boundary={mountRef.current}
          onGoTo={(structure) =>
            setTarget({ x: structure.longitude, y: structure.latitude })
          }
          onClose={() => {
            buildingEntryRef.current = null;
            setOpeningServiceId(null);
          }}
        />
      )}
      {/* Stack location, dungeon and raid cards without overlap. */}
      <div
        data-sector-corner-actions
        data-map-hud=""
        className="pointer-events-none absolute right-3 bottom-3 z-20 flex max-w-[calc(50%-40px)] flex-col items-end gap-2 sm:right-4 sm:bottom-4 sm:max-w-xs"
      >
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
      {props.isActive && logbookModalQuestId && (
        <QuestUpdateModal
          questId={logbookModalQuestId}
          onClose={() => setLogbookModalQuestId(null)}
        />
      )}
      {targetUser &&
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
      {props.isActive && arrivalNpc && (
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
            <p className="text-center text-sm">{arrivalCta?.question}</p>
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
                {arrivalCta?.action}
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
        <NpcDialogModal
          dialog={npcDialog}
          isPending={isInteracting}
          onClose={() => setNpcDialog(null)}
          answers={npcDialog.branches.map((branch) => ({
            text: branch.text,
            choose: () => {
              const ctx = pendingNpcInteractRef.current;
              if (!ctx) {
                setNpcDialog(null);
                return;
              }
              // Keep the dialog open while the choice is sent: the response either carries
              // the NPC's next dialog or closes it (see interactNpc onSuccess / onError).
              if (isInteracting) return;
              interactNpc({
                placementId: ctx.placementId,
                positionVersion: ctx.positionVersion,
                copy: ctx.copy,
                dialogContentId: dialogChoiceContentId(
                  branch.nextObjectiveId,
                  npcDialog.objectiveId,
                ),
              });
            },
          }))}
        />
      )}
      {props.isActive && storyScene.conversation && (
        <NpcDialogModal {...storyScene.conversation} />
      )}
    </div>
  );
  // Escape the shell's stacking context while keeping Radix dialogs above the world.
  return isWorldExpanded ? createPortal(content, document.body) : content;
};

export default Sector;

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

type PendingArrival = { presence?: ReturnType<typeof getSectorPresenceUpdate> };

type SectorWindowEntry = WithUnpackedMap<
  RouterOutputs["worldMap"]["getPackedSectorWindow"]["sectors"][number]
>;

type NpcDialog = NonNullable<
  RouterOutputs["overworldAi"]["interactWithOverworldAi"]["dialog"]
>;

/**
 * The assembled window the travel page passes in: the 3x3 sector entries
 * (assembled client-side from per-sector data so crossings need no refetch)
 * plus the session-cached asset/terrain libraries from mapAsset.getAll and
 * mapTerrain.getAll.
 */
export interface SectorWindowData {
  mapAssets: Omit<
    RouterOutputs["mapAsset"]["getAll"][number],
    "createdAt" | "updatedAt"
  >[];
  mapTerrains: RouterOutputs["mapTerrain"]["getAll"];
  sectors: SectorWindowEntry[];
}

interface SectorProps {
  /** Hosts can omit the map HUD when their navigation already identifies the sector. */
  showCompass?: boolean;
  sector: number;
  tile: GlobalTile;
  sectorWindow: SectorWindowData;
  target: SectorPoint | null;
  showSorrounding: boolean;
  showActive: boolean;
  /** Retain the scene between tabs without initiating hidden player actions. */
  isActive: boolean;
  autoAttackMode: boolean;
  isWorldExpanded: boolean;
  /** Re-selecting the player tab resumes camera follow without remounting the scene. */
  cameraFocusRevision: number;
  setWorldExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  setShowSorrounding: React.Dispatch<React.SetStateAction<boolean>>;
  setPosition: (position: SectorPoint | null) => void;
  /** A building entry replaces queued combat and automatic-travel destinations. */
  onBuildingEntry: () => void;
}
