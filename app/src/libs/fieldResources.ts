import alea from "alea";
import type { Quest } from "@/drizzle/schema";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getConnectedWalkableKeys,
  getNeighborCoordinates,
  getSectorTileKey,
  postCells,
  resolveSectorAnchor,
} from "@/libs/sector-map/validation";

export type ResourceKind = "ore" | "flower" | "moss" | "grass" | "crystal";
export type ResourceAppearance = {
  kind: ResourceKind;
  name: string;
  color: string;
  accent: string;
  habitat: "rock" | "shade" | "shore" | "sun";
};

/** Stable identities only. Admission, region, work time and all rewards belong to the quest. */
export const resourceAppearances: Readonly<Record<string, ResourceAppearance>> = {
  etRS8lEAPgfAf7wl8iyl_: {
    kind: "ore",
    name: "Copper vein",
    color: "#da6931",
    accent: "#65d4b8",
    habitat: "rock",
  },
  HPUZcNvaep3HcymPIFbOC: {
    kind: "ore",
    name: "Iron vein",
    color: "#96b3d2",
    accent: "#ebede6",
    habitat: "rock",
  },
  TXtI1f_Z7XoZMqG4WxGdd: {
    kind: "flower",
    name: "Murkshade",
    color: "#8c55d7",
    accent: "#f8bb70",
    habitat: "shade",
  },
};

/** Solo timed collections can settle together. Keep adventures and edited reward modes on their own path. */
export const fieldObjective = (
  quest: Pick<Quest, "id" | "questType" | "teamEnabled" | "retryDelay" | "content">,
) => {
  const objective = quest.content.objectives[0];
  if (
    !Object.hasOwn(resourceAppearances, quest.id) ||
    quest.questType !== "gathering" ||
    quest.teamEnabled ||
    quest.retryDelay !== "none" ||
    quest.content.entryItems?.length ||
    quest.content.isolated ||
    quest.content.rewardMode === "choose" ||
    quest.content.objectives.length !== 1 ||
    objective?.task !== "collect_item" ||
    !objective.collectItemIds.length ||
    !objective.collect_time_minutes ||
    objective.locationType !== "random" ||
    objective.overworldPlacementId ||
    objective.attackers?.length
  )
    return;
  return objective;
};

export type ResourceSite = SectorCoordinate & {
  timer?: { id: string; start: number; deadline: number };
  sector: number;
  questId: string;
  generation: number;
  revision: number;
  mapId: string;
  seconds: number;
  appearance: ResourceAppearance;
};

const key = (point: SectorCoordinate) => getSectorTileKey(point.x, point.y);

/**
 * Reserve a small rotation of distinct pockets per species. A completion moves only that
 * species, so another harvest or a rank change cannot move a site under a player's feet.
 * Map authors can pin a rotation with resource.<questId>.<index> anchors.
 */
export const resourcePockets = (map: NormalizedSectorMap) => {
  const spawn = resolveSectorAnchor(map, "spawn.default");
  const reachable = spawn && getConnectedWalkableKeys(map, spawn);
  const excluded = new Set<string>();
  const reserve = (point: SectorCoordinate) => {
    excluded.add(key(point));
    for (const neighbor of getNeighborCoordinates(point)) excluded.add(key(neighbor));
  };
  for (const anchor of map.anchors) {
    if (!anchor.key.startsWith("resource."))
      for (const point of postCells(anchor)) reserve(point);
  }
  for (const building of map.buildings ?? []) reserve(building);
  const shade = new Set<string>();
  const rock = new Set<string>();
  const water = new Set<string>();
  for (const object of map.objects) {
    if (object.type === "anchor") continue;
    if (object.type !== "decoration") {
      reserve(object);
      continue;
    }
    if (object.assetKey?.startsWith("grass.")) continue;
    excluded.add(key(object));
    if (object.assetKey?.startsWith("tree.")) shade.add(key(object));
    if (object.assetKey?.startsWith("rock.")) rock.add(key(object));
  }
  for (const tile of map.tiles) {
    if (
      tile.zone === "water" ||
      tile.terrain === "ocean" ||
      tile.battleBiome === "ocean"
    )
      water.add(key(tile));
  }
  const candidates = map.tiles
    .flatMap((tile) => {
      const id = key(tile);
      if (
        excluded.has(id) ||
        water.has(id) ||
        tile.blocked ||
        (tile.zone !== "wilderness" && tile.zone !== "village") ||
        tile.x === 0 ||
        tile.y === 0 ||
        tile.x >= map.width - 1 ||
        tile.y >= map.height - 1 ||
        (reachable && !reachable.has(id))
      )
        return [];
      const neighbors = getNeighborCoordinates(tile).map(key);
      const trees = neighbors.filter((n) => shade.has(n)).length;
      const stones = neighbors.filter((n) => rock.has(n)).length;
      const shore = neighbors.some((n) => water.has(n));
      const dry = tile.terrain !== "ice";
      return [
        {
          id,
          x: tile.x,
          y: tile.y,
          score: {
            rock: Number(stones > 0) * 3 + Number(trees === 0) + Number(dry),
            shade: Number(trees > 0 && trees < 4) * 3 + Number(shore) + 2 * Number(dry),
            shore: Number(shore) * 4 + Number(dry),
            sun: Number(trees === 0) * 2 + Number(dry) * 2 + Number(!stones),
          },
        },
      ];
    })
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const pockets = new Map<string, SectorCoordinate[]>();
  const used = new Set<string>();
  for (const [questId] of Object.entries(resourceAppearances)) {
    const fixed: SectorCoordinate[] = [];
    for (const a of map.anchors) {
      if (
        a.key.startsWith(`resource.${questId}.`) &&
        !used.has(key(a)) &&
        candidates.some((c) => c.id === key(a))
      ) {
        fixed.push({ x: a.x, y: a.y });
        used.add(key(a));
      }
    }
    pockets.set(questId, fixed);
  }
  const natural = Object.entries(resourceAppearances).filter(
    ([id]) => !pockets.get(id)?.length,
  );
  // Fill the first site of every resource before secondary sites on small islands.
  for (let turn = 0; turn < 4; turn++) {
    for (const [questId, appearance] of natural) {
      const sites = pockets.get(questId);
      if (!sites) continue;
      const rng = alea(`${map.sector}:${questId}:${turn}`);
      let best: (typeof candidates)[number] | undefined;
      let high = -Infinity;
      for (const tile of candidates) {
        if (used.has(tile.id)) continue;
        const score = tile.score[appearance.habitat] + rng() * 2;
        if (score > high) {
          high = score;
          best = tile;
        }
      }
      if (best) {
        used.add(best.id);
        sites.push({ x: best.x, y: best.y });
      }
    }
  }
  return pockets;
};
