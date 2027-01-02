import type { Grid } from "honeycomb-grid";
import {
  CREATOR_USERNAME,
  IMG_AVATAR_DEFAULT,
  MEDNIN_MIN_RANK,
} from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { ResourceSite } from "@/libs/fieldResources";
import type { TerrainHex } from "@/libs/hexgrid";
import { questLocationId } from "@/libs/mapLocations";
import { hasDialogHandoff } from "@/libs/objectives";
import { isSupportedOverworldBindingTask } from "@/libs/overworldAi";
import { passesBracketFilter } from "@/libs/profile";
import { getActiveObjectives } from "@/libs/quest";
import { isMapChallenge } from "@/libs/quest/challenge";
import { hasFieldNotes } from "@/libs/quest/residentStory";
import { hasRequiredRank } from "@/libs/rank";
import { standingOffset } from "@/libs/rendering/terrainElevation";
import type { SectorCoordinate } from "@/libs/sector-map/types";
import type { SectorUser } from "@/libs/sector-map/world-types";
import type { UserWithRelations } from "@/routers/profile";
import { canShowMapAttack } from "@/utils/alliance";
import { aleaUint32 } from "@/utils/math";
import type { CharacterDirection } from "@/validators/characterSprites";
import type { VillagePost } from "@/validators/encounter";
import type { QuestChallengeTask } from "@/validators/objectives";

/** Characters walk on water; frozen lakes, bridges and foundations remain dry. */
const isOpenWater = (tile: TerrainHex) =>
  !!tile.spec?.isWater && !tile.frozen && !tile.hasStructure && tile.zone !== "road";

/** Actor identity: one per player, and one per member of each NPC copy. */
export const travelActorKey = (user: SectorUser) =>
  user.isNpc
    ? `npc:${user.npcPlacementId ?? user.userId}:${user.npcCopy ?? 0}:${user.npcMember ?? 0}`
    : `user:${user.userId}`;
/** Apply the same visibility policy before body selection and full-roster encounter recipes. */
export const canShowTravelUser = (snapshot: TravelActorsSnapshot, user: SectorUser) =>
  user.isStoryActor ||
  ((snapshot.showUsers || user.userId === snapshot.viewer?.userId) &&
    (snapshot.showAmbient !== false || user.npcInteractionType !== "AMBIENT") &&
    (user.isNpc ||
      user.userId === snapshot.viewer?.userId ||
      user.isVillageDuty ||
      passesBracketFilter(user, snapshot.bracketFilter)));

/** Viewer-filtered user/NPC/battle groups; stable recipe keys preserve actor identity between syncs. */
export const travelActorPlacements = (
  snapshot: TravelActorsSnapshot,
  previous: ReadonlyMap<
    string,
    Pick<TravelActorPlacement, "tile" | "offset">
  > = new Map(),
) => {
  const recipes: TravelActorPlacement[] = [];
  const landmarks = snapshot.landmarks?.slice() ?? [];
  const grouped = new Map<string, SectorUser[]>();
  for (const user of snapshot.users) {
    if (!canShowTravelUser(snapshot, user)) continue;
    // Roaming NPCs own their positions independently of other occupants.
    const key =
      user.npcWander || user.npcWalk
        ? travelActorKey(user)
        : `${user.longitude},${user.latitude}`;
    const group = grouped.get(key) ?? [];
    group.push(user);
    grouped.set(key, group);
  }
  for (const tileUsers of grouped.values()) {
    const first = tileUsers[0];
    if (!first) continue;
    const tile = snapshot.grid.getHex({ col: first.longitude, row: first.latitude });
    if (!tile) continue;
    const awake = tileUsers.filter((user) => user.status === "AWAKE");
    // Fights on the creator's tile are trials: a pin there would cover their attack control,
    // and the Colosseum already lists them.
    const hostsTrial = awake.some((user) => user.username === CREATOR_USERNAME);
    const battles = new Map<string, SectorUser[]>();
    if (!hostsTrial && !snapshot.hideBattleMarkers && !snapshot.speaker)
      for (const user of tileUsers) {
        const id = user.battleId;
        if (
          user.status !== "BATTLE" ||
          !id ||
          user.userId === snapshot.viewer?.userId ||
          id === snapshot.viewer?.battleId
        )
          continue;
        const fighters = battles.get(id) ?? [];
        fighters.push(user);
        battles.set(id, fighters);
      }
    const offsets = new Map<string, TravelActorPlacement["offset"]>();
    for (const user of awake) {
      const key = travelActorKey(user);
      const saved = previous.get(key);
      if (saved?.tile === tile) offsets.set(key, saved.offset);
    }
    for (const battleId of battles.keys()) {
      const key = `battle:${battleId}`;
      const saved = previous.get(key);
      if (saved?.tile === tile) offsets.set(key, saved.offset);
    }
    // Stable identity order keeps a cold layout independent of presence response ordering.
    for (const user of [...awake].sort(
      (a, b) =>
        Number(b.userId === snapshot.viewer?.userId) -
          Number(a.userId === snapshot.viewer?.userId) ||
        travelActorKey(a).localeCompare(travelActorKey(b)),
    )) {
      const key = travelActorKey(user);
      if (!offsets.has(key))
        offsets.set(key, scatterPosition(key, tile, snapshot.grid, offsets));
    }
    awake.forEach((user) => {
      const appearanceUser =
        !user.isMasked && user.userId === snapshot.viewer?.userId
          ? { ...user, spriteAppearance: resolveSpriteAppearance(snapshot.viewer) }
          : user;
      recipes.push({
        key: travelActorKey(user),
        user: appearanceUser,
        tile,
        offset: offsets.get(travelActorKey(user)) ?? { x: 0, y: 0 },
      });
    });
    for (const battleId of [...battles.keys()].sort((a, b) => a.localeCompare(b))) {
      const key = `battle:${battleId}`;
      const offset =
        offsets.get(key) ?? scatterPosition(key, tile, snapshot.grid, offsets);
      offsets.set(key, offset);
      recipes.push({ key, battleId, tile, offset });
      // Only stage a duel when both travellers are visible on this tile.
      // Presence has no team information for a larger group.
      const fighters = battles.get(battleId);
      if (fighters?.length === 2) {
        fighters.sort((a, b) => a.userId.localeCompare(b.userId));
        for (const [i, user] of fighters.entries())
          recipes.push({
            key: `${key}:${user.userId}`,
            battleId,
            tile,
            offset,
            user,
            duelSide: i ? 1 : -1,
          });
      }
    }
  }
  if (snapshot.viewer)
    for (const objective of getActiveObjectives(snapshot.viewer, "map")) {
      // A bound journey hands off at the live NPC, even if the tracker retains a tile.
      if (
        objective.journey &&
        objective.overworldPlacementId &&
        isSupportedOverworldBindingTask(objective.task)
      )
        continue;
      const prop = isMapChallenge(objective)
        ? objective.task
        : objective.task === "collect_item"
          ? objective.collectProp
          : objective.task === "deliver_item"
            ? objective.deliveryProp
            : objective.task === "move_to_location"
              ? objective.arrivalProp
              : undefined;
      if (
        !("sector" in objective) ||
        Number(objective.sector) !== snapshot.sector ||
        objective.questId === snapshot.liveQuestId ||
        snapshot.unmarkedObjectiveIds.has(objective.id) ||
        !("image" in objective) ||
        (!objective.image && !prop) ||
        !("longitude" in objective) ||
        !("latitude" in objective)
      )
        continue;
      const key = questLocationId(objective.questId, objective.id);
      if (snapshot.unmarkedObjectiveIds.has(key)) continue;
      // A walking handoff or a logbook letter has no speaker on the inherited tile.
      if (objective.task === "dialog" && !objective.overworldPlacementId) {
        if (hasDialogHandoff(objective)) continue;
        const owner = snapshot.viewer.userQuests.find(
          (q) => q.questId === objective.questId,
        );
        if (owner && hasFieldNotes(owner.quest)) continue;
      }
      const tile = snapshot.grid.getHex({
        col: Number(objective.longitude),
        row: Number(objective.latitude),
      });
      if (!tile) continue;
      if (prop) {
        landmarks.push({
          key,
          kind: prop,
          x: tile.col,
          y: tile.row,
          besideMarker: true,
        });
      }
      recipes.push({
        key,
        tile,
        questId: objective.questId,
        offset: { x: 0, y: 0 },
        objective: { image: objective.image, task: objective.task, hasProp: !!prop },
      });
    }
  return { actors: recipes, landmarks };
};

/** Seeded, well-separated ground spots expand crowds without moving their existing members. */
const scatterPosition = (
  key: string,
  tile: TerrainHex,
  grid: Grid<TerrainHex>,
  occupied: ReadonlyMap<string, { x: number; y: number }>,
) => {
  if (!occupied.size) return { x: 0, y: 0 };
  const radius = Math.min(1.1, 0.24 * Math.sqrt(occupied.size));
  let best = { x: 0, y: 0 };
  let bestDistance = -1;
  for (let attempt = 0; attempt < 24; attempt++) {
    const angle = (aleaUint32(key, attempt, "angle") / 0x1_0000_0000) * Math.PI * 2;
    const reach =
      radius * Math.sqrt(aleaUint32(key, attempt, "radius") / 0x1_0000_0000);
    const point = {
      x: Math.cos(angle) * reach * tile.width,
      y: Math.sin(angle) * reach * tile.height * 0.75,
    };
    const ground = grid.pointToHex(
      { x: tile.x + point.x, y: tile.y + standingOffset(tile) + point.y },
      { allowOutside: false },
    );
    // Occupancy is visual: keep the same ground level and surface, clear of neighboring buildings.
    if (
      ground &&
      ground !== tile &&
      (ground.blocked ||
        ground.hasStructure ||
        standingOffset(ground) !== standingOffset(tile) ||
        isOpenWater(ground) !== isOpenWater(tile))
    )
      continue;
    if (!ground) continue;
    let distance = Infinity;
    for (const other of occupied.values())
      distance = Math.min(
        distance,
        (point.x - other.x) ** 2 + ((point.y - other.y) * 2) ** 2,
      );
    if (distance > bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
};

/** Whether a player is the only awake one the viewer could mean on their tile. */
export const isAloneOnTile = (
  users: SectorUser[],
  target: SectorUser,
  viewerId?: string,
) =>
  users.filter(
    (candidate) =>
      !candidate.isNpc &&
      !candidate.isVillageDuty &&
      candidate.status === "AWAKE" &&
      candidate.userId !== viewerId &&
      candidate.longitude === target.longitude &&
      candidate.latitude === target.latitude,
  ).length === 1;

/** Share target eligibility between map interactions and the travel action menu. */
export const travelActionAvailability = (
  viewer: NonNullable<UserWithRelations>,
  target: SectorUser,
  friendlyAttack: boolean,
  wars: Parameters<typeof canShowMapAttack>[3],
) => {
  const other =
    target.userId !== viewer.userId && !target.isNpc && !target.isVillageDuty;
  return {
    attack: !!other && canShowMapAttack(viewer, target, friendlyAttack, wars),
    heal:
      !!other &&
      target.curHealth < target.maxHealth &&
      hasRequiredRank(viewer.rank, MEDNIN_MIN_RANK),
    info: (!!other || !!target.isVillageDuty) && !target.isMasked,
  };
};

/** NPCs prefer full art; players prefer lightweight avatars, with a shared default fallback. */
export const travelAvatar = (
  user: Pick<SectorUser, "avatar" | "avatarLight" | "isNpc">,
) =>
  (user.isNpc ? user.avatar || user.avatarLight : user.avatarLight || user.avatar) ||
  IMG_AVATAR_DEFAULT;
/** Physical scenery stands on its own tile independently of character models and dialogue. */
export type StoryLandmark = {
  key: string;
  kind: NonNullable<VillagePost["prop"]> | QuestChallengeTask;
  /** Small props face the approach for a close-up and only shift aside for a resident. */
  facing?: CharacterDirection;
  besideResident?: boolean;
  besideMarker?: boolean;
  onVisit?: string;
  x: number;
  y: number;
};
export type TravelActorsSnapshot = {
  /** A hunter who stops at a fresh sign or the approach can see the creature ahead. */
  quarry?: {
    placementId?: string;
    track: SectorCoordinate;
    approach: SectorCoordinate;
    target: SectorCoordinate;
  };
  resources?: readonly ResourceSite[];
  landmarks?: readonly StoryLandmark[];
  grid: Grid<TerrainHex>;
  sector: number;
  viewer: UserWithRelations;
  users: SectorUser[];
  /** Shared scouting selection; null shows all. Viewer, NPCs and duty copies bypass it. */
  bracketFilter: readonly number[] | null;
  showUsers: boolean;
  /** Keep spectating out of scripted scenes and combat transitions. */
  hideBattleMarkers?: boolean;
  /** Quest-qualified structure targets and the tutorial’s local objective ids. */
  unmarkedObjectiveIds: ReadonlySet<string>;
  /** Published movement edges already supply interpolation; they need no second path search. */
  motionSteps?: ReadonlyMap<string, TravelMotionStep>;
  /** Ambient overworld AIs (wildlife) follow the Wildlife visual effect. */
  showAmbient?: boolean;
  /** The resident can speak over a close-up of the work at their post. */
  speaker?: {
    key: string;
    since: number;
    silent: boolean;
    /** Silent actors sharing the speaker's close-up, in stage order. */
    company?: readonly string[];
    /** A local conversation pauses only its own speaker at the validated patrol position. */
    holdAt?: number;
    showDetail?: boolean;
    /** Enter the shot directly when there is no previous view to transition from. */
    startInCloseUp?: boolean;
    onFramed?: () => void;
  };
  /** Local story actors stand in for the illustrated objective marker. */
  liveQuestId?: string;
};
export type TravelActorHit = {
  key: string;
  type: "avatar" | "battleMarker" | "questMarker";
  npcPlacementId?: string;
  npcCopy?: number;
  battleId?: string;
  questId?: string;
  longitude: number;
  latitude: number;
};
/** Renderer-independent identity and ground placement shared by map engines. */
export type TravelActorPlacement = {
  key: string;
  tile: TerrainHex;
  offset: { x: number; y: number };
  user?: SectorUser;
  /** Sign along the line through a duel’s shared marker. */
  duelSide?: -1 | 1;
  battleId?: string;
  questId?: string;
  objective?: { image: string; task: string; hasProp: boolean };
};

export type TravelMotionStep = {
  from: { sector: number; x: number; y: number };
  to: { sector: number; x: number; y: number };
  startedAt: number;
  vault?: { top: number; duration: number; launch?: number };
};
