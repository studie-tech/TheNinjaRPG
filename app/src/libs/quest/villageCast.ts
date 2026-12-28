import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { isWanderTile } from "@/libs/overworldWander";
import type { StoryLandmark } from "@/libs/rendering/travelPlacements";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getNeighborCoordinates,
  getSectorTile,
  postCells,
} from "@/libs/sector-map/validation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { storyActorKey, storyActorUser } from "@/libs/storyActors";
import {
  type VillageEncounter,
  type VillagePost,
  villageScenery,
} from "@/validators/encounter";
import { defaultSpriteAccessories } from "@/validators/spriteWardrobe";

// Indexed like getNeighborCoordinates. The resident looks back toward the approach.
const facingApproach = [2, 0, 3, 1, 5, 4] as const;

type Resident = NonNullable<VillagePost["resident"]>;
export const dutyOfficer: Resident = {
  name: "Mission officer",
  role: "Village staff",
  gender: "Male",
  attributes: [
    "Topknot",
    "Gray hair",
    "Olive skin",
    "Brown eyes",
    "Hard features",
    "Short Goatee",
  ],
  clothing: { top: "green", trousers: "gray", footwear: "black" },
  greeting: "I have a stack of requests from the village. Can you take the next one?",
};

/** Use the same authored post in the map, the conversation and the staff preview. */
export function officerPost(anchors: NormalizedSectorMap["anchors"]) {
  return anchors.find((a) => a.post?.resident?.isDutyOfficer);
}

/** Stage unfinished work on a private copy. Other players see the published
 * scenery. The staff preview passes just the stop being rehearsed. */
export function stagePendingProps(
  map: NormalizedSectorMap,
  steps: readonly Pick<VillageEncounter["steps"][number], "anchor" | "pendingProp">[],
) {
  const pending = new Map<string, NonNullable<VillagePost["prop"]>>();
  for (const step of steps) {
    if (step.pendingProp) pending.set(step.anchor, step.pendingProp);
  }
  if (!pending.size) return map;
  return {
    ...map,
    anchors: map.anchors.map((a) => {
      const prop = pending.get(a.key);
      return prop && a.post?.prop ? { ...a, post: { ...a.post, prop } } : a;
    }),
  };
}

/** Residents stay at the same map post across quests, visits and changes of speaker. */
export function villageCast(
  map: NormalizedSectorMap,
  hall?: { longitude: number; latitude: number; villageId?: string },
  covered?: (point: SectorCoordinate) => boolean,
) {
  const actors: SectorUser[] = [];
  const visitors = new Map<string, SectorUser>();
  const landmarks: StoryLandmark[] = [];
  function place(id: string, at: SectorCoordinate, person: Resident, side?: number) {
    return storyActorUser({
      id,
      at,
      name: person.name,
      sector: map.sector,
      interaction: id === "officer" ? "AMBIENT" : "FRIENDLY",
      walk: {
        tiles: [at],
        startAt: 0,
        stepMs: 1,
        facing: side === undefined ? undefined : facingApproach[side],
      },
      appearance: resolveSpriteAppearance({
        gender: person.gender,
        attributes: person.attributes,
        spriteWardrobe: {
          clothing: person.clothing,
          accessories: defaultSpriteAccessories,
        },
      }),
    });
  }
  for (const anchor of map.anchors) {
    const post = anchor.post;
    if (!post) continue;
    const at = getNeighborCoordinates(anchor)[post.side];
    if (!at) continue;
    const role = `post:${anchor.key}`;
    if (post.resident) {
      const actor = place(role, at, post.resident, post.side);
      if (post.resident.onVisit) visitors.set(anchor.key, actor);
      else actors.push(actor);
    }
    if (post.prop) {
      const { closeUp } = villageScenery[post.prop];
      landmarks.push({
        key: storyActorKey(role),
        kind: post.prop,
        x: at.x,
        y: at.y,
        facing: closeUp ? facingApproach[post.side] : undefined,
        besideResident: post.resident ? true : undefined,
        onVisit: post.propOnVisit ? anchor.key : undefined,
      });
    }
  }
  // The Crimes Board has a local contact instead of a village duty officer.
  if (hall && hall.villageId !== VILLAGE_SYNDICATE_ID && !officerPost(map.anchors)) {
    const spot = { x: hall.longitude, y: hall.latitude };
    const neighbors = getNeighborCoordinates(spot);
    const reserved = map.anchors.filter((a) => a.post).flatMap(postCells);
    const at = [neighbors[1], ...neighbors].find(
      (p) =>
        p &&
        isWanderTile(getSectorTile(map, p), false) &&
        !reserved.some((a) => a.x === p.x && a.y === p.y) &&
        !covered?.(p),
    );
    actors.push(place("officer", at ?? spot, dutyOfficer));
  }
  return { actors, visitors, landmarks };
}
