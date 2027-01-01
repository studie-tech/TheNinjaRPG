import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { oddQHexDistance } from "@/libs/hexgrid";
import { isWanderTile } from "@/libs/overworldWander";
import { dutyOfficer, officerPost } from "@/libs/quest/villageOfficer";
import type { StoryLandmark } from "@/libs/rendering/travelPlacements";
import { resolveNpcOutfit } from "@/libs/rendering/world3d/actorAppearance";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getNeighborCoordinates,
  getSectorTile,
  isWalkableCoordinate,
  postCells,
} from "@/libs/sector-map/validation";
import type { SectorUser } from "@/libs/sector-map/world-types";
import {
  companionWalk,
  facingApproach,
  storyActorKey,
  storyActorUser,
} from "@/libs/storyActors";
import { isFirstPartyMediaUrl } from "@/utils/image";
import {
  postResident,
  type ReaderVisit,
  type VillageEncounter,
  type VillagePost,
  villageScenery,
} from "@/validators/encounter";
import { defaultSpriteAccessories } from "@/validators/spriteWardrobe";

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

/** Shared appearance and footing for permanent residents and scene-only guests. */
function stageResident(
  sector: number,
  id: string,
  at: SectorCoordinate,
  person: Pick<
    ReaderVisit["reader"]["resident"],
    "name" | "gender" | "clothing" | "npcPortrait" | "showNpcPortrait"
  > & { attributes?: string[] },
  side?: number,
  follow?: number,
) {
  const outfit = resolveNpcOutfit({ avatar: person.npcPortrait })?.appearance;
  // Private readers can use their battle art when no fitted character exists.
  const avatar =
    !outfit &&
    person.showNpcPortrait &&
    person.npcPortrait &&
    isFirstPartyMediaUrl(person.npcPortrait)
      ? person.npcPortrait
      : undefined;
  return storyActorUser({
    id,
    at,
    name: person.name,
    sector,
    interaction: id === "officer" || side === undefined ? "AMBIENT" : "FRIENDLY",
    walk:
      follow !== undefined
        ? companionWalk(at, follow)
        : {
            tiles: [at],
            startAt: 0,
            stepMs: 1,
            facing: side === undefined ? undefined : facingApproach[side],
          },
    avatar,
    appearance: avatar
      ? undefined
      : (outfit ??
        resolveSpriteAppearance({
          gender: person.gender,
          attributes: person.attributes ?? [],
          spriteWardrobe: {
            clothing: person.clothing,
            accessories: defaultSpriteAccessories,
          },
        })),
  });
}

/** Keep the same guest identities on the walk and in the conversation. Only
 * followers occupy trail slots. A guest waiting at the post takes none. */
export function dialogueGuests(
  sector: number,
  speaker: string,
  at: SectorCoordinate,
  cast: VillageEncounter["handIn"]["supportingCast"],
  walking = false,
) {
  if (!cast?.length) return;
  const guests: SectorUser[] = [];
  cast.forEach((person, index) => {
    if (walking && !person.follow) return;
    guests.push(
      stageResident(
        sector,
        `guest:${speaker}:${index}`,
        at,
        person,
        undefined,
        walking ? guests.length : undefined,
      ),
    );
  });
  return guests;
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
  for (const anchor of map.anchors) {
    const post = anchor.post;
    if (!post) continue;
    const at = getNeighborCoordinates(anchor)[post.side];
    if (!at) continue;
    const role = `post:${anchor.key}`;
    const resident = postResident(post, map.anchors);
    if (resident) {
      const actor = stageResident(map.sector, role, at, resident, post.side);
      if (resident.onVisit) visitors.set(anchor.key, actor);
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
        besideResident: resident ? true : undefined,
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
    actors.push(stageResident(map.sector, "officer", at ?? spot, dutyOfficer));
  }
  return { actors, visitors, landmarks };
}

/** The captain already stationed beside the selected hall. Only lessons lack the village cast. */
export function examOfficer(
  map: NormalizedSectorMap,
  report: { id: string; marker: SectorCoordinate },
  guided: boolean,
) {
  const post = officerPost(map.anchors);
  const resident = post?.post?.resident;
  const word = EXAM_GREETING[report.id];
  if (
    !word ||
    post?.key !== "hall.dispatch" ||
    !resident ||
    resident.name !== word.speaker ||
    resident.onVisit
  )
    return;
  const at = postCells(post)[1];
  if (
    !at ||
    !isWalkableCoordinate(map, at) ||
    oddQHexDistance(at.x, at.y, report.marker.x, report.marker.y) !== 1
  )
    return;
  const role = `post:${post.key}`;
  return {
    key: storyActorKey(role),
    role,
    name: resident.name,
    line: word.line,
    actor: guided ? villageCast({ ...map, anchors: [post] }).actors[0] : undefined,
  };
}

const EXAM_GREETING: Record<string, { speaker: string; line: string }> = {
  pBq1F: {
    speaker: "Captain Kaede",
    line: "You held on to your slip all the way here? I lost mine twice between the gate and this desk.",
  },
  k3Joa: {
    speaker: "Captain Fuyu",
    line: "Just a moment. I’m warming the plate between my hands. I still remember the jolt I got from mine.",
  },
  lhFP_: {
    speaker: "Captain Daigo",
    line: "I can read every stroke. Must be my oilcloth. Here’s what I wrapped in the other half.",
  },
  dHuAY: {
    speaker: "Captain Saburo",
    line: "You left the sand outside, did you? Good. Now tell me how it got in here.",
  },
  IhGF0: {
    speaker: "Captain Shino",
    line: "I promised the night patrol I’d keep it down. Come closer. I only get to say this once.",
  },
};
