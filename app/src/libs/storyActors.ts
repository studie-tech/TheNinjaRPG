import type { OverworldInteractionType } from "@/drizzle/constants";
import type { NpcWalk, SectorUser } from "@/libs/sector-map/world-types";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Indexed like getNeighborCoordinates. The actor looks back toward the approach. */
export const facingApproach = [2, 0, 3, 1, 5, 4] as const;

/** What a figure of a story scene looks like, where it stands and what the player can do to it. */
export type StoryActor = {
  /** Unique within the scenes on the map at once. */
  id: string;
  name: string;
  sector: number;
  /** Where the scene happens; the renderer draws the figure while this is in view. */
  at: { x: number; y: number };
  walk: NpcWalk;
  /** The map's own control over the figure: attack, talk or none. */
  interaction?: OverworldInteractionType;
  /** A layered character, or an AI's artwork. */
  appearance?: SpriteAppearance;
  avatar?: string | null;
  scale?: number;
};

/**
 * A story figure as a map actor only this player sees, drawn whatever the map's filters
 * hide. It is no placement the server knows: what its control does comes from the scene.
 */
export const storyActorUser = (actor: StoryActor): SectorUser => ({
  userId: storyPlacementId(actor.id),
  username: actor.name,
  curHealth: 1,
  maxHealth: 1,
  avatar: actor.avatar ?? null,
  avatarLight: null,
  sector: actor.sector,
  longitude: actor.at.x,
  latitude: actor.at.y,
  location: null,
  villageId: null,
  level: 1,
  rank: "STUDENT",
  isOutlaw: false,
  isBanned: false,
  immunityUntil: NEVER,
  robImmunityUntil: NEVER,
  updatedAt: NEVER,
  allianceStatus: "NEUTRAL",
  status: "AWAKE",
  battleId: null,
  isNpc: true,
  isStoryActor: true,
  npcPlacementId: storyPlacementId(actor.id),
  npcInteractionType: actor.interaction ?? "AMBIENT",
  npcWalk: actor.walk,
  ...(actor.appearance ? { spriteAppearance: actor.appearance } : {}),
  ...(actor.scale === undefined ? {} : { npcScale: actor.scale }),
});

/** The placement a figure's control reports when it is tapped. */
export const storyPlacementId = (id: string) => `${STORY_PREFIX}${id}`;

/** Whether a tapped placement is a story figure's, which the server has no placement for. */
export const isStoryPlacementId = (placementId: string | undefined) =>
  !!placementId?.startsWith(STORY_PREFIX);

/** The map actor key of a story figure, which speech and lessons hold on to. */
export const storyActorKey = (id: string) => `npc:${storyPlacementId(id)}:0:0`;

/** The artwork of an AI a figure wears on the map. */
export type StoryActorArt = {
  avatar: string | null;
  spriteAppearance?: SpriteAppearance;
};

const STORY_PREFIX = "story-";
const NEVER = new Date(0);

/** Keep the actor in the player's sector while the renderer samples the live trail. */
export const companionWalk = (at: StoryActor["at"], follow: number): NpcWalk => ({
  tiles: [at],
  startAt: 0,
  stepMs: 1,
  follow,
});

/** A guide takes the walkable route ahead of the player, with space for an optional cart. */
export const leaderWalk = (
  at: StoryActor["at"],
  destination: StoryActor["at"],
  cart = false,
): NpcWalk => ({
  tiles: [at],
  startAt: 0,
  stepMs: 1,
  lead: { destination, cart },
});

/** Where an actor on a walk stands at `now`, between two of its tiles. */
export const npcWalkPose = (walk: NpcWalk, now: number) => {
  const last = walk.tiles.length - 1;
  const progress = Math.max(0, Math.min(last, (now - walk.startAt) / walk.stepMs));
  const index = Math.min(Math.max(0, last - 1), Math.floor(progress));
  const from = walk.tiles[index];
  const to = walk.tiles[Math.min(last, index + 1)];
  if (!from || !to) return null;
  return {
    from,
    to,
    progress: from === to ? 0 : progress - index,
    isMoving: progress > 0 && progress < last,
  };
};

/** Trace the last few metres actually walked, including turns around corners.
 * Each companion samples a different distance back. Discard discontinuities on map changes. */
export function companionFooting(
  trail: { x: number; z: number }[],
  player: { x: number; z: number },
  slot: number,
) {
  const { x, z } = player;
  const last = trail[0];
  const distance = last ? Math.hypot(x - last.x, z - last.z) : Infinity;
  if (distance > 10) trail.length = 0;
  if (distance >= 0.2) trail.unshift({ x, z });
  // Stagger each pair so the inside companion can keep up in a tight passage.
  let remaining = (slot % 2 === 0 ? 1.65 : 0.85) + Math.floor(slot / 2) * 1.5;
  let from = player;
  for (let i = 0; i < trail.length; i++) {
    const to = trail[i];
    if (!to) break;
    const dx = to.x - from.x,
      dz = to.z - from.z;
    const length = Math.hypot(dx, dz);
    if (length >= remaining) {
      trail.length = i + 1;
      return {
        x: from.x + (dx * remaining) / length,
        z: from.z + (dz * remaining) / length,
      };
    }
    remaining -= length;
    from = to;
  }
  // Start beside the player until there's enough of a path to follow.
  return {
    x: from.x + (slot % 2 === 0 ? -0.75 : 1.25) * remaining,
    z: from.z + remaining * 0.5,
  };
}
