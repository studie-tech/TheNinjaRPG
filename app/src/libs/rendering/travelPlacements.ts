import type { Grid } from "honeycomb-grid";
import {
  CREATOR_USERNAME,
  IMG_AVATAR_DEFAULT,
  MEDNIN_MIN_RANK,
} from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { TerrainHex } from "@/libs/hexgrid";
import { passesBracketFilter } from "@/libs/profile";
import { getActiveObjectives } from "@/libs/quest";
import { hasRequiredRank } from "@/libs/rank";
import type { WorldMotionDirection } from "@/libs/rendering/sectorSprites";
import { standingOffset } from "@/libs/rendering/terrainElevation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import type { UserWithRelations } from "@/routers/profile";
import { canShowMapAttack } from "@/utils/alliance";
import { aleaUint32 } from "@/utils/math";
import type { CharacterDirection } from "@/validators/characterSprites";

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
): TravelActorPlacement[] => {
  const recipes: TravelActorPlacement[] = [];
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
    const selected = snapshot.characterKeys;
    const shown = selected
      ? awake.filter((user) => selected.has(travelActorKey(user)))
      : awake;
    // Fights on the creator's tile are trials: a pin there would cover their attack control,
    // and the Colosseum already lists them.
    const hostsTrial = awake.some((user) => user.username === CREATOR_USERNAME);
    const battles = new Map<string, SectorUser[]>();
    for (const user of tileUsers)
      if (!hostsTrial && user.status === "BATTLE" && user.battleId) {
        const fighters = battles.get(user.battleId) ?? [];
        fighters.push(user);
        battles.set(user.battleId, fighters);
      }
    const offsets = new Map<string, TravelActorPlacement["offset"]>();
    for (const user of shown) {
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
    for (const user of [...shown].sort(
      (a, b) =>
        Number(b.userId === snapshot.viewer?.userId) -
          Number(a.userId === snapshot.viewer?.userId) ||
        travelActorKey(a).localeCompare(travelActorKey(b)),
    )) {
      const key = travelActorKey(user);
      if (!offsets.has(key))
        offsets.set(key, scatterPosition(key, tile, snapshot.grid, offsets));
    }
    shown.forEach((user) => {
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
    for (const [battleId, fighters] of [...battles].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const key = `battle:${battleId}`;
      const saved = previous.get(key);
      const offset =
        saved?.tile === tile
          ? saved.offset
          : scatterPosition(key, tile, snapshot.grid, offsets);
      offsets.set(key, offset);
      recipes.push({
        key,
        battleId,
        tile,
        fighters,
        offset,
      });
    }
  }
  if (snapshot.viewer)
    for (const objective of getActiveObjectives(snapshot.viewer)) {
      if (
        !("sector" in objective) ||
        Number(objective.sector) !== snapshot.sector ||
        snapshot.unmarkedObjectiveIds.has(objective.id) ||
        !("image" in objective) ||
        !objective.image ||
        !("longitude" in objective) ||
        !("latitude" in objective)
      )
        continue;
      const tile = snapshot.grid.getHex({
        col: Number(objective.longitude),
        row: Number(objective.latitude),
      });
      if (!tile) continue;
      recipes.push({
        key: `quest:${objective.questId}:${objective.id}`,
        tile,
        questId: objective.questId,
        offset: { x: 0, y: 0 },
        objective: { image: objective.image, task: objective.task },
      });
    }
  return recipes;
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

/** Viewer-specific hover controls use the same allegiance and masking contract as scouting. */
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

export const travelActionAvailability = (
  viewer: NonNullable<UserWithRelations>,
  target: SectorUser,
  friendlyAttack: boolean,
  wars: TravelActorsSnapshot["wars"],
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
export type TravelActorsSnapshot = {
  grid: Grid<TerrainHex>;
  sector: number;
  viewer: UserWithRelations;
  users: SectorUser[];
  /** Shared scouting selection; null shows all. Viewer, NPCs and duty copies bypass it. */
  bracketFilter: readonly number[] | null;
  showUsers: boolean;
  friendlyAttack: boolean;
  wars?: Parameters<typeof canShowMapAttack>[3];
  unmarkedObjectiveIds: ReadonlySet<string | undefined>;
  /** Limits individual artwork only; encounters use the complete user list. */
  characterKeys?: ReadonlySet<string>;
  /** Published movement edges already supply interpolation; they need no second path search. */
  motionSteps?: ReadonlyMap<string, TravelMotionStep>;
  /** Ambient overworld AIs (wildlife) follow the Wildlife visual effect. */
  showAmbient?: boolean;
};
export type TravelActorHit = {
  key: string;
  type: string;
  userId?: string;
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
  battleId?: string;
  fighters?: SectorUser[];
  questId?: string;
  objective?: { image: string; task: string };
};

/** Interpolated sector-local feet use the same path clock as the camera. */
export type TravelActorMovement = {
  x: number;
  y: number;
  /** Where a published step ends; the actor stays there once the step expires. */
  to?: { x: number; y: number };
  direction: WorldMotionDirection | null;
  facing: number;
  /** Requested idle direction after a story actor stops walking. */
  standing?: CharacterDirection;
};

export type TravelMotionStep = {
  from: { sector: number; x: number; y: number };
  to: { sector: number; x: number; y: number };
  startedAt: number;
  direction: WorldMotionDirection;
  facing: 1 | -1;
};
