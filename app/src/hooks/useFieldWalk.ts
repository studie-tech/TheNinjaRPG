import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/app/_trpc/client";
import { type GlobeQuestGoal, questLocationId } from "@/libs/mapLocations";
import {
  fieldPickupResolver,
  type fieldRoute,
  fieldWalkProximity,
  stageFieldRoute,
} from "@/libs/quest/fieldJourney";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { safeSessionStorageGetItem, safeSessionStorageSetItem } from "@/utils/storage";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Track just entry into a meeting or handoff tile. Ordinary steps do not rebuild the party or pins. */
export function useFieldWalk(
  routeFor: (map: NormalizedSectorMap) => ReturnType<typeof fieldRoute>,
  map: NormalizedSectorMap | null | undefined,
  goals: GlobeQuestGoal[],
  openQuest: (id: string) => void,
) {
  const utils = api.useUtils();
  const route = useMemo(() => (map ? routeFor(map) : undefined), [map, routeFor]);
  // An optional pickup is local to this attempt. Resume it after opening another screen
  // or reloading, without adding a database write or changing the saved objective graph.
  const key = route?.pickup ? route.key : undefined;
  const [met, setMet] = useState<ReadonlySet<string>>(() => new Set());
  const hasJoined = useCallback(
    (id: string) => met.has(id) || safeSessionStorageGetItem(`journey:${id}`) === "1",
    [met],
  );
  const joined = useMemo(() => !!key && hasJoined(key), [key, hasJoined]);
  const { data: location } = useRequiredUserDataSelector((u) =>
    route && u.sector === route.sector
      ? fieldWalkProximity(route, u.longitude, u.latitude, joined)
      : null,
  );
  const meet = useCallback(() => {
    if (!key || location !== "pickup") return;
    safeSessionStorageSetItem(`journey:${key}`, "1");
    setMet((previous) => new Set(previous).add(key));
  }, [key, location]);
  const action = location === "pickup" ? route?.journey.via?.action : undefined;
  useEffect(() => {
    if (!action) meet();
  }, [action, meet]);
  const walk = useMemo(() => {
    const user = utils.profile.getUser.getData()?.userData;
    return route && user && map
      ? stageFieldRoute(route, joined, { x: user.longitude, y: user.latitude }, map)
      : undefined;
  }, [route, joined, utils, map]);
  const pickupFor = useMemo(
    () => fieldPickupResolver(map, walk?.automaticPickup, routeFor, hasJoined),
    [map, walk?.automaticPickup, routeFor, hasJoined],
  );
  const pins = useMemo(() => {
    if (!walk || !route) return goals;
    const id = questLocationId(route.questId, route.objectiveId);
    const point = walk.anchor.kind === "tile" ? walk.anchor : route.destination;
    return [
      ...goals.filter((goal) => goal.id !== id),
      {
        id,
        sector: route.sector,
        quest: route.name,
        goal: route.journey.label,
        details: walk.label,
        tile: { col: point.x, row: point.y },
      },
    ];
  }, [goals, walk, route]);
  const interaction = action
    ? { label: action, perform: meet }
    : route?.logbook && location === "handoff" && (!key || joined)
      ? { label: `Continue · ${route.name}`, perform: () => openQuest(route.questId) }
      : undefined;
  // Restore the tappable quest marker on the destination tile to reopen its actions.
  const replacesMarker =
    route && !route.hasProp && location !== "handoff"
      ? questLocationId(route.questId, route.objectiveId)
      : undefined;
  return { route, walk, pickupFor, pins, interaction, replacesMarker };
}
