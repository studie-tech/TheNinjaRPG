import { SECTOR_MAP_MAX_DIMENSION } from "@/drizzle/constants";
import type { Quest, UserData, UserQuest } from "@/drizzle/schema";
import {
  activeFieldJourney,
  fieldDestination,
  fieldJourneySector,
  findCompletedPredecessor,
  getObjectiveImage,
  hasDialogHandoff,
  isQuestObjectiveAvailable,
  objectiveLocationReady,
} from "@/libs/objectives";
import {
  encounterJourney,
  getVillageEncounter,
  isPostedLesson,
} from "@/libs/quest/encounter";
import { isValidSectorId } from "@/libs/sector-map/sector-ids";
import { getPupHandover } from "@/libs/tutorial";
import { isTutorialActive } from "@/libs/tutorialStatus";
import { calculateContentDiff } from "@/utils/diff";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import { stripHtmlPreview } from "@/utils/string";
import { getUtcDayKey, hasEndDatePassed } from "@/utils/time";
import { dialogueMeeting } from "@/validators/encounter";
import type { MapContentEvent, MapLocation } from "@/validators/mapLocation";
import { mapLocationFields } from "@/validators/mapLocation";
import type { AllObjectivesType, QuestTrackerType } from "@/validators/objectives";

/**
 * The travel views a map-content broadcast makes stale. A quest edit reloads the profile only
 * for a player running that quest, whose private scenery the profile carries; an event
 * without a kind refreshes everything.
 */
export const getMapContentRefresh = (
  event: MapContentEvent,
  userQuests: readonly Pick<UserQuest, "questId" | "completed" | "endAt">[] | undefined,
) => {
  const isRunning = (entry: Pick<UserQuest, "questId" | "completed" | "endAt">) =>
    !entry.completed && !entry.endAt;
  const runsQuest = (userQuests ?? []).some(
    (entry) =>
      isRunning(entry) &&
      (!event.kind || (event.kind === "quest" && entry.questId === event.questId)),
  );
  return {
    publicLocations: !event.kind || event.kind === "quest",
    // A publish can add the first deposit to a sector with no active quest.
    fieldSites:
      !event.kind || (event.kind === "quest" && event.affectsGathering !== false),
    mapAssets: !event.kind || event.kind === "mapAsset",
    dungeons: !event.kind || event.kind === "dungeon",
    profile: (!event.kind || event.kind === "quest") && runsQuest,
  };
};

/** Cosmetic map and designer edits preserve accepted quest runs. */
export const isQuestPresentationOnlyChange = <
  T extends {
    hidden: boolean;
    publicLocations: boolean;
    content: { objectives: AllObjectivesType[] };
  },
>(
  before: T,
  after: T,
) => {
  const comparable = (value: T) => ({
    ...value,
    hidden: false,
    publicLocations: false,
    content: {
      ...value.content,
      nodePositions: undefined,
      objectives: value.content.objectives.map((objective) => {
        const fields = new Set([
          ...Object.keys(mapLocationFields),
          "collectProp",
          "deliveryProp",
          "arrivalProp",
        ]);
        return Object.fromEntries(
          Object.entries(objective).filter(([key]) => !fields.has(key)),
        );
      }),
    },
  });
  return calculateContentDiff(comparable(before), comparable(after)).length === 0;
};

/** Stable artwork identity lets an active quest enrich public scenery without duplicating it. */
export const questLocationId = (questId: string, objectiveId: string) =>
  `quest:${questId}:${objectiveId}`;

/** Structures can inherit the artwork of an earlier objective. Hide only their active
 * target’s pin. A tutorial conversation or actor names its objective directly. */
export const getUnmarkedObjectiveIds = (
  locations: readonly MapLocation[],
  storyIds: readonly string[] = [],
) => {
  const ids = new Set(storyIds);
  for (const { active, questId, objectiveId } of locations) {
    if (active && questId && objectiveId)
      ids.add(questLocationId(questId, objectiveId));
  }
  return ids;
};

/** Only neutral location presentation crosses the public boundary. */
export const publicQuestLocations = (
  quests: (Pick<Quest, "id" | "hidden" | "startsAt" | "endsAt"> & {
    content: { objectives: AllObjectivesType[] };
  })[],
  now = new Date(),
): MapLocation[] => {
  const today = getUtcDayKey(now);
  return quests.flatMap((quest) => {
    if (
      quest.hidden ||
      (quest.startsAt && quest.startsAt > today) ||
      hasEndDatePassed(quest.endsAt, now)
    )
      return [];
    return quest.content.objectives.flatMap((objective) => {
      if (
        !objective.structureAssetId ||
        !("sectorType" in objective) ||
        objective.sectorType !== "specific" ||
        !("locationType" in objective) ||
        objective.locationType !== "specific" ||
        objective.hideLocation ||
        objective.overworldPlacementId
      )
        return [];
      const location = objectiveMapLocation(quest.id, objective, objective);
      return location ? [location] : [];
    });
  });
};

/** Exclude unresolved location sentinels while keeping real tiles on either axis. */
const isMapCoordinate = (value: number | undefined): value is number =>
  value !== undefined &&
  Number.isInteger(value) &&
  value >= 0 &&
  value < SECTOR_MAP_MAX_DIMENSION;

/**
 * Pair the active target with its artwork provider, which can be a completed predecessor.
 * Missing or concealed coordinates never produce a landmark.
 */
const objectiveMapLocation = (
  questId: string,
  objective: {
    id: string;
    sector?: number;
    longitude?: number;
    latitude?: number;
    overworldPlacementId?: string;
  },
  presentation: AllObjectivesType,
): MapLocation | null => {
  if (
    !presentation.structureAssetId ||
    objective.sector === undefined ||
    !isValidSectorId(objective.sector) ||
    !isMapCoordinate(objective.longitude) ||
    !isMapCoordinate(objective.latitude)
  )
    return null;
  return {
    id: questLocationId(questId, presentation.id),
    questId,
    objectiveId: objective.id,
    ...(objective.overworldPlacementId
      ? { npcPlacementId: objective.overworldPlacementId }
      : {}),
    sector: objective.sector,
    longitude: objective.longitude,
    latitude: objective.latitude,
    name: presentation.locationName || "Quest location",
    description: presentation.locationDescription || "",
    assetId: presentation.structureAssetId,
    scale: presentation.structureScale ?? 1,
  };
};

/**
 * Fill missing dialog coordinates from completed predecessors, using live fixed NPC positions.
 * Preserve tracker values, including zero and concealment sentinels, over authored defaults.
 */
const resolveObjectiveCoordinates = (
  objective: AllObjectivesType,
  quest: Quest,
  tracker: QuestTrackerType,
  placements: MapPlacement[],
  viewer: Pick<UserData, "sector" | "role" | "playsAsPlayer">,
) => {
  const coordinates: Pick<AllObjectivesType, "sector" | "longitude" | "latitude"> = {};
  let current = objective;
  let hasConcealedLocation = false;
  const visited = new Set<string>();
  while (!visited.has(current.id)) {
    visited.add(current.id);
    const goal = tracker.goals.find((g) => g.id === current.id);
    const placement = current.overworldPlacementId
      ? placements.find((p) => p.npcPlacementId === current.overworldPlacementId)
      : undefined;
    if (current.overworldPlacementId && !placement) return null;
    hasConcealedLocation ||= "hideLocation" in current && current.hideLocation;
    const stop = hasDialogHandoff(current)
      ? (dialogueMeeting(quest, current.id) ??
        fieldDestination(current, tracker, viewer.sector))
      : placement;
    coordinates.sector ??= stop?.sector ?? goal?.sector ?? current.sector;
    coordinates.longitude ??= stop?.longitude ?? goal?.longitude ?? current.longitude;
    coordinates.latitude ??= stop?.latitude ?? goal?.latitude ?? current.latitude;
    if (
      current.task !== "dialog" ||
      (coordinates.sector !== undefined &&
        coordinates.longitude !== undefined &&
        coordinates.latitude !== undefined)
    )
      break;
    const previous = findCompletedPredecessor(
      quest.content.objectives,
      current.id,
      tracker,
    );
    if (!previous) break;
    current = previous;
  }
  // Live NPC positions and inherited dialog locations obey the authored concealment rule.
  if (
    hasConcealedLocation &&
    coordinates.sector !== viewer.sector &&
    !canChangeContent(getContentRole(viewer))
  )
    return null;
  return coordinates;
};

/** Public scenery survives completion; private scenery follows the selected same-location chain. */
export const getQuestMapLocations = (
  user: Pick<UserData, "questData" | "sector" | "role" | "playsAsPlayer"> & {
    userQuests: Pick<UserQuest, "completed" | "endAt" | "quest">[];
  },
  publicLocations: MapLocation[],
  placements: MapPlacement[] = [],
): MapLocation[] => {
  const locations = new Map(publicLocations.map((location) => [location.id, location]));
  for (const entry of user.userQuests) {
    if (entry.completed || entry.endAt || !entry.quest) continue;
    const quest = entry.quest;
    const tracker = user.questData?.find((t) => t.id === quest.id);
    if (!tracker || tracker.fieldWork) continue;
    quest.content.objectives.forEach((objective, index) => {
      const goal = tracker.goals.find((g) => g.id === objective.id);
      if (!goal || goal.done || !isQuestObjectiveAvailable(quest, tracker, index))
        return;
      const coordinates = resolveObjectiveCoordinates(
        objective,
        quest,
        tracker,
        placements,
        user,
      );
      if (!coordinates) return;
      const resolved = { ...objective, ...coordinates };
      let presentation = objective;
      const visited = new Set<string>();
      while (!presentation.structureAssetId && !visited.has(presentation.id)) {
        visited.add(presentation.id);
        const previous = findCompletedPredecessor(
          quest.content.objectives,
          presentation.id,
          tracker,
        );
        if (!previous) break;
        const previousLocation = resolveObjectiveCoordinates(
          previous,
          quest,
          tracker,
          placements,
          user,
        );
        if (
          !previousLocation ||
          previousLocation.sector !== resolved.sector ||
          previousLocation.longitude !== resolved.longitude ||
          previousLocation.latitude !== resolved.latitude
        )
          break;
        presentation = previous;
      }
      const location = objectiveMapLocation(quest.id, resolved, presentation);
      if (location) locations.set(location.id, { ...location, active: true });
    });
  }
  return [...locations.values()];
};

/** Landmarks can supply remote stops. Locally, follow the same group leader as fieldRoute,
 * even when the objective has no structure to publish. Keep actor details out of navigation. */
export const getQuestNavigationPlacements = (
  sector: number,
  landmarks: readonly MapPlacement[],
  npcs: readonly (MapPlacement & { npcCopy?: number; npcMember?: number })[] = [],
) => {
  const placements = new Map(landmarks.map((p) => [p.npcPlacementId, p]));
  for (const npc of npcs) {
    const { npcPlacementId, longitude, latitude } = npc;
    if (npc.sector !== sector || !npcPlacementId || npc.npcCopy || npc.npcMember)
      continue;
    placements.set(npcPlacementId, { npcPlacementId, sector, longitude, latitude });
  }
  return [...placements.values()];
};

/**
 * Sectors the globe marks for the player's active quests: objectives still to do on the
 * path the player chose, at the sector their tracker instantiated. A branching quest
 * marks only the selected branch, never its alternatives. A dialog objective has no
 * place of its own. A lesson or the rescued pup’s tag can name the island where
 * the player answers, in place of any sector the tracker holds.
 */
export const getGlobeQuestGoals = (
  user:
    | (Pick<UserData, "questData"> &
        Partial<
          Pick<
            UserData,
            "isOutlaw" | "sector" | "villageId" | "tutorialOn" | "tutorialStep"
          >
        > & {
          userQuests: Pick<UserQuest, "questId" | "completed" | "endAt" | "quest">[];
        })
    | null
    | undefined,
  lessonDestination?: GlobeQuestDestination | null,
  placements?: readonly MapPlacement[],
): GlobeQuestGoal[] =>
  user?.userQuests.flatMap((entry) => {
    if (entry.completed || entry.endAt || !entry.quest) return [];
    const quest = entry.quest;
    const tracker = user.questData?.find((q) => q.id === entry.questId);
    const scene = getVillageEncounter(quest, user);
    if (scene) {
      const route = encounterJourney(quest, tracker);
      const target = route?.destination;
      if (
        route &&
        target?.sector !== undefined &&
        target.longitude !== undefined &&
        target.latitude !== undefined
      ) {
        return [
          {
            id: questLocationId(entry.questId, target.id),
            questId: entry.questId,
            objectiveId: target.id,
            sector: target.sector,
            tile: { col: target.longitude, row: target.latitude },
            quest: quest.name,
            goal: route.label,
            details: route.returning ? scene.handIn.line : route.step.action,
          },
        ];
      }
    }
    // A saved Academy tile is not a travel target while the tutor is unavailable.
    if (!scene && isPostedLesson(quest)) return [];
    const handover = isTutorialActive(user)
      ? undefined
      : getPupHandover(quest, tracker);
    const destination: GlobeQuestDestination | undefined =
      lessonDestination ?? (handover?.awaitingClaim ? undefined : handover);
    return quest.content.objectives.flatMap((objective, index) => {
      const goal = tracker?.goals.find((g) => g.id === objective.id);
      if (goal?.done || (tracker && !isQuestObjectiveAvailable(quest, tracker, index)))
        return [];
      const journey =
        !isTutorialActive(user) && activeFieldJourney(quest, tracker, objective);
      const meeting =
        journey && objective.task === "dialog"
          ? dialogueMeeting(quest, objective.id)
          : undefined;
      const approach =
        meeting ??
        (journey ? fieldDestination(objective, tracker, user.sector) : undefined);
      const isDestination =
        destination?.questId === entry.questId &&
        destination.objectiveIds.includes(objective.id);
      if (
        ("hideLocation" in objective && objective.hideLocation) ||
        (objective.task === "dialog" &&
          !isDestination &&
          !approach &&
          !(journey && objective.overworldPlacementId))
      )
        return [];
      // A travel lesson names the destination of a dialog, not the tile where it opened.
      // Moving NPCs have a sector bearing but no precise pin until their placement loads.
      const placement = objective.overworldPlacementId
        ? placements?.find((p) => p.npcPlacementId === objective.overworldPlacementId)
        : undefined;
      const ready = objectiveLocationReady(objective, goal);
      const boundWalk = journey && objective.overworldPlacementId;
      const walkSector =
        approach?.sector ??
        (boundWalk ? fieldJourneySector(objective, goal) : undefined);
      const sector = isDestination
        ? destination.sector
        : (placement?.sector ??
          walkSector ??
          (!boundWalk && ready.sector
            ? (goal?.sector ?? objective.sector)
            : undefined));
      // Location-free objectives can carry the default 0/0/0 coordinates.
      if (
        sector === undefined ||
        !isValidSectorId(sector) ||
        (!sector &&
          !placement &&
          !isDestination &&
          walkSector === undefined &&
          goal?.sector === undefined)
      )
        return [];
      const col =
        placement?.longitude ??
        approach?.longitude ??
        goal?.longitude ??
        objective.longitude;
      const row =
        placement?.latitude ??
        approach?.latitude ??
        goal?.latitude ??
        objective.latitude;
      const hasTile =
        !isDestination &&
        (placement || approach || ready.tile) &&
        (!objective.overworldPlacementId || placement) &&
        isMapCoordinate(col) &&
        isMapCoordinate(row);
      return [
        {
          id: questLocationId(entry.questId, objective.id),
          questId: entry.questId,
          objectiveId: objective.id,
          sector,
          tile: hasTile ? { col, row } : undefined,
          quest: quest.name,
          goal: getObjectiveImage(objective).title,
          details: stripHtmlPreview(objective.description),
        },
      ];
    });
  }) ?? [];

/** One sprite per tile, preferring active quests while retaining every location's actions. */
export const groupMapLocations = (locations: MapLocation[]) => {
  const groups = new Map<string, MapLocation[]>();
  for (const location of locations) {
    const key = `${location.sector}:${location.longitude}:${location.latitude}`;
    const group = groups.get(key) ?? [];
    group.push(location);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) =>
    group.sort(
      (a, b) => Number(!!b.active) - Number(!!a.active) || a.id.localeCompare(b.id),
    ),
  );
};

type MapPlacement = {
  npcPlacementId?: string | null;
  sector: number;
  longitude: number;
  latitude: number;
};

/** Where a quest's located-nowhere objective is answered, such as a lesson's trip. */
export type GlobeQuestDestination = {
  questId: string;
  objectiveIds: readonly string[];
  sector: number;
};

/** One quest goal pinned on the globe, with its hover-card text. */
export type GlobeQuestGoal = {
  id: string;
  questId: string;
  objectiveId: string;
  tile?: { col: number; row: number };
  sector: number;
  quest: string;
  goal: string;
  details: string;
};
