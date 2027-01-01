import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { type GlobeQuestGoal, questLocationId } from "@/libs/mapLocations";
import {
  type FieldRouteFor,
  fieldPickupResolver,
  fieldWalkProximity,
  resolveFieldWalk,
  stageFieldRoute,
} from "@/libs/quest/fieldJourney";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { safeSessionStorageGetItem, safeSessionStorageSetItem } from "@/utils/storage";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/** Track just entry into a meeting or handoff tile. Ordinary steps do not rebuild the party or pins. */
export function useFieldWalk(
  routeFor: FieldRouteFor,
  map: NormalizedSectorMap | null | undefined,
  hasRoster: boolean,
  goals: GlobeQuestGoal[],
  openQuest: (id: string) => void,
) {
  const utils = api.useUtils();
  // An optional pickup is local to this attempt. Resume it after opening another screen
  // or reloading, without adding a database write or changing the saved objective graph.
  const [met, setMet] = useState<ReadonlySet<string>>(() => new Set());
  const hasJoined = useCallback(
    (id: string) => met.has(id) || safeSessionStorageGetItem(`journey:${id}`) === "1",
    [met],
  );
  const active = useMemo(
    () => resolveFieldWalk(map, routeFor, hasRoster, hasJoined),
    [map, routeFor, hasRoster, hasJoined],
  );
  const { route, joined, pending } = active;
  const key = route?.pickup ? route.key : undefined;
  const { data: position } = useRequiredUserDataSelector((u) => ({
    location:
      route && u.sector === route.sector
        ? fieldWalkProximity(route, u.longitude, u.latitude, joined)
        : null,
    passed: pending.length
      ? pending.filter(
          ({ cell }) =>
            cell.sector === u.sector &&
            cell.col === u.longitude &&
            cell.row === u.latitude,
        )
      : undefined,
  }));
  const location = position?.location;
  const meet = useCallback(() => {
    if (!key || joined) return;
    safeSessionStorageSetItem(`journey:${key}`, "1");
    setMet((previous) => new Set(previous).add(key));
  }, [key, joined]);
  const action = location === "pickup" ? route?.journey.via?.action : undefined;
  // A committed pickup can precede the roster. Confirm only the selected NPC's route.
  const passed = useRef(new Set<string>());
  useEffect(() => {
    for (const pickup of position?.passed ?? []) passed.current.add(pickup.key);
    if (
      !route?.journey.via?.action &&
      (location === "pickup" || (key && passed.current.has(key)))
    )
      meet();
    if (hasRoster || !map) passed.current.clear();
  }, [
    position?.passed,
    key,
    location,
    hasRoster,
    map,
    route?.journey.via?.action,
    meet,
  ]);
  const walk = useMemo(() => {
    const user = utils.profile.getUser.getData()?.userData;
    return route && user && map
      ? stageFieldRoute(route, joined, { x: user.longitude, y: user.latitude }, map)
      : undefined;
  }, [route, joined, utils, map]);
  const pickupFor = useMemo(
    () => fieldPickupResolver(active, routeFor, hasJoined),
    [active, routeFor, hasJoined],
  );
  const pins = useMemo(() => {
    if (!walk || !route) return goals;
    const id = questLocationId(route.questId, route.objectiveId);
    const point = walk.anchor.kind === "tile" ? walk.anchor : route.destination;
    return [
      ...goals.filter((goal) => goal.id !== id),
      {
        id,
        questId: route.questId,
        objectiveId: route.objectiveId,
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
