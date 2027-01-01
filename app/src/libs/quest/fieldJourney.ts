import type { UserQuest } from "@/drizzle/schema";
import { oddQHexDistance } from "@/libs/hexgrid";
import type { MapAnchor } from "@/libs/mapAnchors";
import { activeFieldJourney, fieldDestination } from "@/libs/objectives";
import { stageResident, waitingSpots } from "@/libs/quest/villageCast";
import { travelActorKey } from "@/libs/rendering/travelPlacements";
import type { TravelCell } from "@/libs/sector-map/footing";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import { findNearestWalkableCoordinate } from "@/libs/sector-map/validation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { leaderWalk } from "@/libs/storyActors";
import { dialogueMeeting } from "@/validators/encounter";
import type { AllObjectivesType, QuestTrackerType } from "@/validators/objectives";

/** Use tracker-resolved goals from getActiveObjectives. A field cue must never reveal an unrolled target. */
export function fieldRoute(
  map: NormalizedSectorMap,
  goals: readonly (AllObjectivesType & { questId: string })[],
  attempts: readonly UserQuest[],
  trackers: readonly QuestTrackerType[],
  npcs: readonly SectorUser[] = [],
  focus?: string,
) {
  for (const goal of goals) {
    const { questId } = goal;
    if (!goal.journey || (focus && questId !== focus)) continue;
    const history = attempts.find(
      (a) => a.questId === questId && !a.endAt && !a.completed,
    );
    const tracker = trackers.find((t) => t.id === questId);
    if (!history) continue;
    const { quest } = history;
    const journey = activeFieldJourney(quest, tracker, goal);
    if (!journey) continue;
    const meeting =
      goal.task === "dialog" ? dialogueMeeting(quest, goal.id) : undefined;
    const placement = goal.overworldPlacementId ?? meeting?.placementId;
    const npc = placement
      ? npcs.find(
          (n) =>
            n.sector === map.sector &&
            n.npcPlacementId === placement &&
            !n.npcCopy &&
            !n.npcMember,
        )
      : undefined;
    if (placement && !npc) continue;
    const approach = fieldDestination(goal, tracker, map.sector);
    const stop = npc ?? meeting ?? approach ?? goal;
    const sector = stop.sector;
    if (
      sector !== map.sector ||
      stop.longitude === undefined ||
      stop.latitude === undefined
    )
      continue;
    const tile = { x: stop.longitude, y: stop.latitude };
    const destination =
      stop === approach ? findNearestWalkableCoordinate(map, tile, null) : tile;
    if (!destination) continue;
    const via = journey.via;
    const pickup =
      via && (via.sector ?? sector) === sector
        ? findNearestWalkableCoordinate(
            map,
            { x: via.longitude, y: via.latitude },
            null,
          )
        : null;
    const anchor: MapAnchor = npc
      ? { kind: "actor", key: travelActorKey(npc) }
      : { kind: "tile", sector, ...destination };
    return {
      key: `${history.id}:${history.startedAt?.getTime()}:${goal.id}:${sector}`,
      logbook: goal.task === "dialog" && !placement && !meeting,
      // Preserve physical landmarks. A plain illustration would sit behind the live waypoint.
      hasProp: !!(
        ("arrivalProp" in goal && goal.arrivalProp) ||
        ("collectProp" in goal && goal.collectProp)
      ),
      reader: !!meeting?.reader,
      questId,
      objectiveId: goal.id,
      name: quest.name,
      sector,
      journey,
      destination,
      anchor,
      pickup:
        pickup && (pickup.x !== destination.x || pickup.y !== destination.y)
          ? pickup
          : undefined,
      readers: [
        quest.content.postDialogue?.field?.resident,
        quest.content.postDialogue?.meeting?.reader?.resident,
        ...(quest.content.postDialogue?.meeting?.speakers ?? []).map(
          (s) => s.reader?.resident,
        ),
      ],
    };
  }
}

const automaticPickup = (
  route: NonNullable<ReturnType<typeof fieldRoute>>,
  joined: boolean,
) => {
  const { pickup, journey, sector } = route;
  if (!joined && pickup && !journey.via?.action)
    return { sector, col: pickup.x, row: pickup.y };
};

/** A sprint can reach the next map before the profile crosses. Resolve that map's
 * pickup once from loaded objectives without staging companions or changing the live route. */
export function fieldPickupResolver(
  current: NormalizedSectorMap | null | undefined,
  staged: TravelCell | undefined,
  routeFor: (map: NormalizedSectorMap) => ReturnType<typeof fieldRoute>,
  hasJoined: (key: string) => boolean,
) {
  let preview: NormalizedSectorMap | undefined;
  let pickup: TravelCell | undefined;
  return (map: NormalizedSectorMap) => {
    if (map.sector === current?.sector) return staged;
    if (preview !== map) {
      preview = map;
      const route = routeFor(map);
      pickup = route?.pickup ? automaticPickup(route, hasJoined(route.key)) : undefined;
    }
    return pickup;
  };
}

/** Guests belong to this viewer's route, including in shared quests. The server still owns arrival. */
export function stageFieldRoute(
  route: NonNullable<ReturnType<typeof fieldRoute>>,
  joined: boolean,
  origin: SectorCoordinate,
  map: NormalizedSectorMap,
) {
  const { key, sector, journey, destination, readers } = route;
  const waiting = joined ? undefined : route.pickup;
  const anchor: MapAnchor = waiting
    ? { kind: "tile", sector, ...waiting }
    : route.anchor;
  const spots = waiting
    ? waitingSpots(map, waiting, journey.companions?.length ?? 0)
    : undefined;
  const guests = journey.companions?.flatMap((person, index) => {
    const reader = readers.find((r) => r?.name === person.name);
    const at = spots ? spots[index] : origin;
    if (!at) return [];
    return stageResident(
      sector,
      `journey:${key}:${index}`,
      at,
      reader ?? person,
      undefined,
      waiting
        ? undefined
        : person.lead
          ? leaderWalk(at, destination, person.cart)
          : index,
    );
  });
  return {
    anchor,
    guests,
    // Automatic meetings need a committed position on the snapped pickup tile.
    automaticPickup: automaticPickup(route, joined),
    label: waiting && journey.via ? journey.via.label : journey.label,
  };
}

/** Leave room to tap a guest or continue a conversation after a step past the marker.
 * The server still checks the exact goal for a collection, combat or arrival. */
export function fieldWalkProximity(
  route: NonNullable<ReturnType<typeof fieldRoute>>,
  x: number,
  y: number,
  joined: boolean,
) {
  const { pickup, destination, journey, logbook } = route;
  if (
    !joined &&
    pickup &&
    oddQHexDistance(pickup.x, pickup.y, x, y) <= (journey.via?.action ? 1 : 0)
  )
    return "pickup";
  if (oddQHexDistance(destination.x, destination.y, x, y) <= (logbook ? 1 : 0))
    return "handoff";
  return null;
}
