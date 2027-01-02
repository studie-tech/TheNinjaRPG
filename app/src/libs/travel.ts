import type { CombatBiome } from "@/drizzle/constants";
import {
  MAP_GLOBAL_TRAVEL_TIME_CAP_SECS,
  MAP_WAKE_ISLAND_SECTOR,
} from "@/drizzle/constants";
import { actionStatusMessage } from "@/libs/actionReadiness";
import { COMBAT_LOBBY_SECONDS, COMBAT_SECONDS } from "@/libs/combat/constants";
import { hasLiveMinigameProtection } from "@/libs/minigame";
import { isQuestComplete } from "@/libs/objectives";
import {
  type FootingEvent,
  sameTravelCell,
  type TravelCell,
} from "@/libs/sector-map/footing";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import {
  chebyshevDistance,
  findNearestWalkableCoordinate,
  getSectorTile,
} from "@/libs/sector-map/validation";
import type { GlobalMapData, SectorPoint } from "@/libs/sector-map/world-types";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { secondsFromNow } from "@/utils/time";
import { type GlobeJourney, globeJourneySchema } from "@/validators/travel";
import type { UserCachePatch } from "@/validators/userCache";

/** Restore only the presentation metadata belonging to this account's confirmed trip. */
export const resolveGlobeJourney = (
  stored: unknown,
  user:
    | Pick<
        NonNullable<UserWithRelations>,
        "userId" | "sector" | "status" | "travelFinishAt"
      >
    | undefined,
): GlobeJourney | null => {
  if (user?.status !== "TRAVEL" || !user.travelFinishAt) return null;
  const parsed = globeJourneySchema.safeParse(stored);
  if (!parsed.success) return null;
  const journey = parsed.data;
  return journey.userId === user.userId &&
    journey.toSector === user.sector &&
    journey.fromSector !== journey.toSector &&
    journey.finishAt === user.travelFinishAt.getTime()
    ? journey
    : null;
};

/**
 * Gets the biome for a globe tile terrain type (0=ocean, 1=land, 2=desert, 3=ice)
 */
export const getBiomeFromTileType = (tileType: number): CombatBiome => {
  return tileType === 0
    ? "ocean"
    : tileType === 1
      ? "ground"
      : tileType === 2
        ? "dessert"
        : "ice";
};

/**
 * Resolve the visible biome at a named authored-map anchor. The local tile is
 * authoritative for structures standing on it; the globe's sector-center
 * biome is only a fallback for incomplete legacy maps.
 */
export const getBiomeAtSectorAnchor = (
  sectorMap: Pick<NormalizedSectorMap, "tiles" | "anchors">,
  anchorKey: string,
  globalTileType: number,
): CombatBiome => {
  const anchor = sectorMap.anchors.find((candidate) => candidate.key === anchorKey);
  const tile = anchor ? getSectorTile(sectorMap, anchor) : undefined;
  const visibleBiome =
    tile?.terrain === "ocean" ||
    tile?.terrain === "ground" ||
    tile?.terrain === "dessert" ||
    tile?.terrain === "ice" ||
    tile?.terrain === "snow"
      ? tile.terrain
      : undefined;
  return visibleBiome ?? tile?.battleBiome ?? getBiomeFromTileType(globalTileType);
};

/**
 * Walkable landing point a short walk from a point of interest, or null when the
 * sector offers none in range. Deliberately not the tile itself: arriving on top
 * of a quest target would skip the approach the objective asks for. The default
 * range is bounded by what a zoomed-in sector camera actually shows -- about
 * three tiles above and below the player -- so the target lands on screen.
 */
export const findLandingNear = (
  sectorMap: Pick<NormalizedSectorMap, "tiles">,
  target: { x: number; y: number },
  randomIndex: (upperBound: number) => number,
  minDistance = 2,
  maxDistance = 3,
) => {
  const candidates = sectorMap.tiles.filter((tile) => {
    const distance = chebyshevDistance(tile, target);
    return distance >= minDistance && distance <= maxDistance;
  });
  if (candidates.length === 0) return null;
  const tile = candidates[randomIndex(candidates.length)];
  return tile ? { x: tile.x, y: tile.y } : null;
};

/** Center global arrivals on the map, using the nearest tile when its center is absent. */
export const findGlobalTravelDestination = (
  sectorMap: Pick<NormalizedSectorMap, "width" | "height" | "tiles" | "anchors">,
) =>
  findNearestWalkableCoordinate(
    sectorMap,
    { x: Math.floor(sectorMap.width / 2), y: Math.floor(sectorMap.height / 2) },
    null,
  );

/**
 * Travel seconds between two sectors on the hexasphere: half the great-circle distance
 * between their centres (5 when that rounds down to 0), capped at
 * MAP_GLOBAL_TRAVEL_TIME_CAP_SECS. Travel to Wake Island is instant; unknown tiles take
 * the cap.
 */
export const calcGlobalTravelTime = (
  sectorA: number,
  sectorB: number,
  map: GlobalMapData,
) => {
  if (sectorB === MAP_WAKE_ISLAND_SECTOR) return 0;
  const a = map?.tiles[sectorA]?.c;
  const b = map?.tiles[sectorB]?.c;
  const r = map?.radius;
  if (a && b && r) {
    const distance = r * Math.acos((a.x * b.x + a.y * b.y + a.z * b.z) / r ** 2);
    const secs = Math.floor(distance / 2) || 5;
    return Math.min(secs, MAP_GLOBAL_TRAVEL_TIME_CAP_SECS);
  }
  return MAP_GLOBAL_TRAVEL_TIME_CAP_SECS;
};

/** The trip-length sentence of the world-travel confirmation. */
export const describeGlobalTravelTime = (seconds: number) =>
  seconds <= 0
    ? "You arrive there instantly."
    : `The trip takes about ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;

/**
 * Location-quest notices worth a toast. A fight the arrival itself started already
 * moved the player into battle, so a later pass refused with the in-battle status
 * reports nothing new: the combat screen is the feedback.
 */
export const reportableQuestNotifications = (notifications: string[]) =>
  notifications.filter((message) => message !== actionStatusMessage("BATTLE"));

/**
 * Client cache patch when globe travel starts. Instant journeys (Wake Island
 * is 0 seconds) omit travelFinishAt so the arrival countdown cannot call
 * finishGlobalMove before startGlobalMove commits — that would no-op on the
 * still-AWAKE row, after which start would leave the player stuck traveling.
 */
export const optimisticGlobalTravelStart = (travelTimeSeconds: number) => ({
  status: "TRAVEL" as const,
  ...(travelTimeSeconds > 0
    ? { travelFinishAt: secondsFromNow(travelTimeSeconds) }
    : {}),
});

/** Merge arrival's public quest projection while retaining unloaded achievement progress. */
export const globalTravelFinishPatch = (
  current: Pick<NonNullable<UserWithRelations>, "userQuests" | "questData">,
  patch: UserCachePatch,
  projectedQuestIds: readonly string[] = [],
) => {
  const projected = new Set(projectedQuestIds);
  const teamQuestStates = ({ userQuests, questData }: typeof current) =>
    new Map(
      userQuests.flatMap((entry) => {
        const tracker = questData?.find((tracker) => tracker.id === entry.questId);
        return entry.quest.teamEnabled &&
          !entry.endAt &&
          !entry.completed &&
          tracker &&
          !tracker.failed
          ? [[entry.questId, isQuestComplete(entry.quest, tracker)] as const]
          : [];
      }),
    );
  const previousTeams = teamQuestStates(current);
  const arrivedTeams = teamQuestStates({
    userQuests: patch.userQuests ?? [],
    questData: patch.questData ?? [],
  });
  // Synthetic overworld achievements have no history row in the sparse arrival read.
  // Reconcile their locations and passive progress through the full profile flow.
  // Team eligibility and completion changes require authoritative navigation reconciliation.
  if (
    current.userQuests.some(
      (entry) => entry.questType === "achievement" && !projected.has(entry.questId),
    ) ||
    previousTeams.size !== arrivedTeams.size ||
    [...previousTeams].some(([id, complete]) => arrivedTeams.get(id) !== complete)
  )
    return undefined;
  const replaced = new Set([
    ...current.userQuests.map((entry) => entry.questId),
    ...projectedQuestIds,
  ]);
  return {
    ...patch,
    questData: [
      ...(current.questData ?? []).filter((tracker) => !replaced.has(tracker.id)),
      ...(patch.questData ?? []),
    ],
  };
};

/**
 * A fight nobody has touched for this long is abandoned. While any participant
 * has the battle open, idle turns time out and advance the round (stamping
 * Battle.updatedAt) at least every COMBAT_SECONDS, so a few missed rounds is a
 * safe margin.
 */
export const SECTOR_BATTLE_STALE_SECONDS = COMBAT_LOBBY_SECONDS + COMBAT_SECONDS * 5;

/** Statuses that place another player on the sector map. */
export const SECTOR_PRESENCE_STATUSES = ["AWAKE", "BATTLE"] as const;

/** Most players one sector arrival read resolves. */
export const SECTOR_ARRIVAL_BATCH_LIMIT = 50;

/** Keep one batch of the latest stops awaiting a matching tile broadcast or snapshot. */
export const keepEarlyFooting = (
  stops: Map<string, FootingEvent>,
  point: FootingEvent,
) => {
  const id = point.userId;
  if ((stops.get(id)?.at ?? -Infinity) >= point.at) return;
  stops.delete(id);
  stops.set(id, point);
  if (stops.size > SECTOR_ARRIVAL_BATCH_LIMIT) {
    const oldest = stops.keys().next().value;
    if (oldest !== undefined) stops.delete(oldest);
  }
};

/** How long a viewer gathers a burst of sector arrivals into one read. */
export const SECTOR_ARRIVAL_BATCH_MS = 250;

/**
 * The visible sector's safety poll. Presence arrives by socket and a reconnected subscription
 * rereads the sector, so the poll catches battle markers, wars and patrols that send no event.
 */
export const SECTOR_POLL_MS = 30_000;

/** The sector safety poll after a failed read, so a transient error does not hold stale markers. */
export const SECTOR_POLL_RETRY_MS = 10_000;

/** Reuse recent sector reads and confirmed movement patches across scene mounts and refocus. */
export const SECTOR_DATA_STALE_MS = 10_000;

/** A sector snapshot read this recently already holds what a reconnected subscription missed. */
export const SECTOR_SNAPSHOT_FRESH_MS = 5_000;

/** Whether a sector broadcast's status can add its player to the sector map. */
export const isSectorPresenceStatus = (status: string | undefined) =>
  (SECTOR_PRESENCE_STATUSES as readonly (string | undefined)[]).includes(status);

/**
 * Drops BATTLE-status users whose fight is not live from the sector map.
 *
 * A user keeps status BATTLE until they personally settle the fight on the
 * combat page; the winner is released immediately, but a knocked-out player
 * who closed the tab stays in BATTLE against a battle row nobody advances
 * anymore (deleted by the cleaner only after a day). Without this filter those
 * players render as a crossed-swords marker for hours.
 */
export const filterLiveSectorBattleUsers = <
  T extends { status: string; battleId: string | null },
>(
  users: T[],
  liveBattleIds: ReadonlySet<string>,
) =>
  users.filter(
    (user) =>
      user.status !== "BATTLE" ||
      (user.battleId !== null && liveBattleIds.has(user.battleId)),
  );

/** Whether a position sits on a village-zone tile of the sector map. */
export const calcIsInVillage = (
  position: SectorPoint,
  sectorMap: Pick<NormalizedSectorMap, "tiles">,
) => getSectorTile(sectorMap, position)?.zone === "village";

/** A predicted stride can enter the ANBU home sector before the profile catches up. */
export const isAutoAttackActive = (
  enabled: boolean,
  user: UserWithRelations | undefined,
  sector: number,
) => enabled && !!user?.anbuId && user.village?.sector === sector;

/** Only an interactive patrol can scan, even if movement still needs per-tile checks. */
export const canScanForEnemies = (
  enabled: boolean,
  user: UserWithRelations | undefined,
  sector: number,
  serverNow: number,
) =>
  isAutoAttackActive(enabled, user, sector) &&
  user?.status === "AWAKE" &&
  !hasLiveMinigameProtection(user, serverNow);

/** Keep border, location and patrol checks unless a home street is already behind the runner. */
export const canBatchTravelTile = (
  map: NormalizedSectorMap,
  cell: TravelCell,
  origin: TravelCell,
  homeSector: number | undefined,
  next?: TravelCell,
  automaticPickup?: TravelCell,
) => {
  const { col, row } = cell;
  if (
    (automaticPickup && sameTravelCell(cell, automaticPickup)) ||
    cell.sector !== origin.sector ||
    (origin.col !== col && (col === 0 || col === map.width - 1)) ||
    (origin.row !== row && (row === 0 || row === map.height - 1))
  )
    return false;
  const zone = getSectorTile(map, { x: col, y: row })?.zone;
  const from = getSectorTile(map, { x: origin.col, y: origin.row })?.zone;
  // Roads weave in and out of the home village. Only coalesce a transition
  // once the next stride exists. Stopping still commits the exact location.
  if (
    cell.sector === homeSector &&
    next?.sector === homeSector &&
    ((from === "road" && zone === "village") || (from === "village" && zone === "road"))
  ) {
    const to = getSectorTile(map, { x: next.col, y: next.row })?.zone;
    return to === "road" || to === "village";
  }
  if (zone === "village") return from === "village" && cell.sector === homeSector;
  return (
    from !== "village" && (zone === "wilderness" || zone === "water" || zone === "road")
  );
};

/** Leave typing, control typeahead, dialogs and browser shortcuts to their own handlers. */
export const isTravelKeyBlocked = (event: KeyboardEvent): boolean => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey)
    return true;
  const target = event.target;
  if (!(target instanceof Element)) return false;
  // The steering pad keeps focus after dragging but has no Space action of its own.
  if (
    event.key === " " &&
    target.closest("button:not([data-travel-stick]),a,[role=button]")
  )
    return true;
  return !!target.closest(
    "input, textarea, select, [contenteditable]:not([contenteditable='false']), dialog, [role='dialog'], [role='alertdialog'], [role='combobox'], [role='listbox'], [role='menu']",
  );
};
