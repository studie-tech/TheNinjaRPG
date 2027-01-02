import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { oddQHexDistance } from "@/libs/hexgrid";
import { isWanderTile, wanderSpots } from "@/libs/overworldWander";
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
import type { NpcWalk, SectorUser } from "@/libs/sector-map/world-types";
import {
  companionWalk,
  facingApproach,
  leaderWalk,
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

/** Keep the first guest on the marked tile. Fill nearby clear ground before
 * the second ring, leaving excess guests offstage until the party sets out. */
export function waitingSpots(
  map: NormalizedSectorMap,
  center: SectorCoordinate,
  count: number,
): SectorCoordinate[] {
  if (count < 1 || !isWalkableCoordinate(map, center)) return [];
  if (count === 1) return [center];
  const occupied = [
    ...(map.buildings ?? []),
    ...map.anchors.filter((a) => a.post).flatMap(postCells),
    ...map.anchors.filter(
      (a) => a.key.startsWith("structure.") || a.key.startsWith("shrine."),
    ),
    ...map.objects.filter((o) => ["shrine", "structure", "landmark"].includes(o.type)),
  ];
  const clear = (point: SectorCoordinate) =>
    !occupied.some((a) => a.x === point.x && a.y === point.y);
  const distance = (point: SectorCoordinate) =>
    oddQHexDistance(center.x, center.y, point.x, point.y);
  const spots = wanderSpots(map, center, 2, false)
    .filter((point) => distance(point) === 0 || clear(point))
    .sort((a, b) => distance(a) - distance(b))
    .slice(0, count);
  // Open-water pickups can have no nearby shore. Companions may stand on
  // the same traversable water as the player without changing NPC roaming.
  if (spots.length < count) {
    for (const point of getNeighborCoordinates(center)) {
      const tile = getSectorTile(map, point);
      if (
        !tile ||
        tile.zone === "structure" ||
        tile.zone === "shrine" ||
        !isWalkableCoordinate(map, point) ||
        !clear(point) ||
        spots.some((p) => p.x === point.x && p.y === point.y)
      )
        continue;
      spots.push(point);
      if (spots.length === count) break;
    }
  }
  return spots;
}

/** Shared appearance and footing for permanent residents and scene-only guests. */
export function stageResident(
  sector: number,
  id: string,
  at: SectorCoordinate,
  person: Pick<
    ReaderVisit["reader"]["resident"],
    "name" | "gender" | "clothing" | "npcPortrait" | "showNpcPortrait"
  > & { attributes?: string[] },
  side?: number,
  follow?: number | NpcWalk,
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
        ? typeof follow === "number"
          ? companionWalk(at, follow)
          : follow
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
  escort?: VillageEncounter["steps"][number]["escort"],
  anchors: NormalizedSectorMap["anchors"] = [],
  destination?: SectorCoordinate,
) {
  if (!cast?.length && !escort) return;
  const guests: SectorUser[] = [];
  if (escort && (walking || escort.role === "guest")) {
    const source = anchors.find((a) => a.key === escort.from);
    const visitor = postResident(source?.post, anchors);
    if (visitor?.onVisit) {
      const leads = escort.role === "lead" || escort.role === "cart";
      guests.push(
        stageResident(
          sector,
          `guest:${speaker}:visitor:${escort.from}`,
          at,
          visitor,
          undefined,
          walking
            ? leads && destination
              ? leaderWalk(at, destination, escort.role === "cart")
              : 0
            : undefined,
        ),
      );
    }
  }
  cast?.forEach((person, index) => {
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
  return guests.length ? guests : undefined;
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
    line: "Your slip’s still in one piece! I lost mine twice between the gate and this desk. Here’s your headband. Tie it tight.",
  },
  k3Joa: {
    speaker: "Captain Fuyu",
    line: "Give me a moment to warm your headband. That metal gets cold here in Hyorin. There. Try it on.",
  },
  lhFP_: {
    speaker: "Captain Daigo",
    line: "I can read every stroke on your slip. That oilcloth did its job! Here’s your headband, wrapped in the other half.",
  },
  dHuAY: {
    speaker: "Captain Saburo",
    line: "I just swept this floor, and there’s sand on it again. Ah, it’s in your headband! Here, let me brush it off.",
  },
  IhGF0: {
    speaker: "Captain Shino",
    line: "Keep your voice down. The night patrol’s asleep upstairs. Here’s your headband. Welcome to Tsukimori, shinobi.",
  },
};
