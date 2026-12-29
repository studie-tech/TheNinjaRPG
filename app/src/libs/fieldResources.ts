import alea from "alea";
import type { OverworldHabitat } from "@/drizzle/constants";
import type { Quest } from "@/drizzle/schema";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import {
  getConnectedWalkableKeys,
  getNeighborCoordinates,
  getSectorTileKey,
  postCells,
  resolveSectorAnchor,
} from "@/libs/sector-map/validation";
import { rewardPayloads } from "@/validators/rewardPackages";

export type ResourceKind = "ore" | "flower" | "moss" | "grass" | "crystal";
export type ResourceAppearance = {
  kind: ResourceKind;
  name: string;
  color: string;
  accent: string;
  habitat: "rock" | "shade" | "shore" | "sun";
};

type ResourceProfile = ResourceAppearance & { biome?: OverworldHabitat };
type FieldQuest = Pick<
  Quest,
  "id" | "questType" | "teamEnabled" | "retryDelay" | "content"
>;

const plant = (
  name: string,
  habitat: ResourceAppearance["habitat"],
  color: string,
  accent: string,
  kind: ResourceKind = "flower",
): ResourceProfile => ({ name, habitat, color, accent, kind });
const mineral = (
  name: string,
  color: string,
  accent: string,
  biome?: OverworldHabitat,
  kind: ResourceKind = "ore",
): ResourceProfile => ({ name, kind, color, accent, habitat: "rock", biome });

/** Appearance defaults for published resource collections. All terms and rewards come from the quest. */
const profiles: Readonly<Record<string, ResourceProfile>> = {
  etRS8lEAPgfAf7wl8iyl_: mineral("Copper vein", "#da6931", "#65d4b8"),
  HPUZcNvaep3HcymPIFbOC: mineral("Iron vein", "#96b3d2", "#ebede6"),
  TXtI1f_Z7XoZMqG4WxGdd: plant("Murkshade", "shade", "#8c55d7", "#f8bb70"),
  "4yAxTBSxv0eyTUlMSZ_UA": plant(
    "Moonveil Moss",
    "shore",
    "#319672",
    "#bdf4ff",
    "moss",
  ),
  vWuBke1e6_NxdQDsqhmL3: plant(
    "Frostbite Leaf",
    "shore",
    "#52abc8",
    "#e2fbff",
    "grass",
  ),
  "T4EeHlXK66TUBXm1-Uqwm": plant("Whistlegrass", "sun", "#aec757", "#ffe96b", "grass"),
  wCuR2gUC5QLwrNVQzrwNc: plant("Sunroot", "sun", "#f18432", "#ffe985"),
  bmsdeLyWWNcdahBUuJnZq: plant("Muskshade", "shade", "#cd618f", "#fff0ca"),
  "X9Vzt-dnmG0J0A8hgYsOM": plant(
    "Nightshade Thorn",
    "shade",
    "#6a5099",
    "#df5b98",
    "grass",
  ),
  IZ5JGy9E4GhnrGJj82mzE: plant("Galecrest Sage", "sun", "#88c592", "#e4afff", "grass"),
  jLZKhH5HqX_JsOw2msRNX: plant("Tempest Thorn", "rock", "#336bb8", "#8fe2fa", "grass"),
  "6wN2TN_SFNOY8G2mvHOTJ": plant("Bloodflower", "sun", "#c72838", "#ffc758"),
  ruIAPMpxt9ggTsNUlchh7: plant("Fujin’s Breath", "sun", "#8bf2b6", "#ffffd1"),
  feoZJzr3ILb3J0dFb4UnX: plant("Heart of Kuraokami", "shore", "#8ae2ff", "#2a5bcc"),
  GZeNEMk0Qr6DB7Cv_ixA3: plant("Lunaris Bloom", "shade", "#e0dcff", "#a167f3"),
  "3uok0DABWJzOK0EPrAWGT": plant("Phoenix Ash Bloom", "rock", "#fa563c", "#ffdc51"),
  VR0tcs597PNuZMsZrOAfX: plant("Tempest Heart", "shore", "#4e50d0", "#fddcff"),
  n377KcWflKRgMWzVKIl_b: plant("Voidshade Petal", "shade", "#7235a8", "#dd71f5"),
  "5hhk8dx28ZzXMgU3iE5BK": mineral(
    "Liquid Obsidian",
    "#39253f",
    "#ff7843",
    "desert",
    "crystal",
  ),
  "1xQsnqEmwB5urFgCW1bt5": mineral(
    "Rainbow Cabochon",
    "#65eeea",
    "#f48ac5",
    "grassland",
    "crystal",
  ),
  "scPu4VqV0dsstQEJO-sQt": mineral("Gold and silver", "#fcc254", "#e0ecff", "desert"),
  v2669jbFTwZunIpNvHQLe: mineral(
    "Adamantine and diamond",
    "#63acd9",
    "#e2feff",
    "snow",
    "crystal",
  ),
  "onyWW32gEVA1YqNFA4E-7": mineral(
    "Mithril and orichalcum",
    "#9d74e4",
    "#ffd4ac",
    "snow",
    "crystal",
  ),
};

/** Solo timed collections can settle together. Keep adventures and edited reward modes on their own path. */
export const fieldObjective = (quest: FieldQuest) => {
  const objective = quest.content.objectives[0];
  if (
    quest.questType !== "gathering" ||
    quest.teamEnabled ||
    quest.retryDelay !== "none" ||
    quest.content.entryItems?.length ||
    quest.content.isolated ||
    quest.content.rewardMode === "choose" ||
    quest.content.objectives.length !== 1 ||
    objective?.task !== "collect_item" ||
    objective.resourceKind === "off" ||
    ((!objective.resourceKind || objective.resourceKind === "auto") &&
      !Object.hasOwn(profiles, quest.id)) ||
    !["user_village", "specific", "random", "from_list"].includes(
      objective.sectorType,
    ) ||
    objective.delete_on_complete ||
    objective.structureAssetId ||
    !objective.collectItemIds.length ||
    !objective.collect_time_minutes ||
    objective.locationType !== "random" ||
    objective.overworldPlacementId ||
    objective.attackers?.length ||
    [...rewardPayloads(objective), ...rewardPayloads(quest.content.reward)].some(
      (reward) =>
        reward.reward_hunter_items ||
        (reward.reward_rank && reward.reward_rank !== "NONE") ||
        (reward.reward_village_membership &&
          reward.reward_village_membership !== "NONE") ||
        ("reward_level" in reward && !!reward.reward_level),
    )
  )
    return;
  return objective;
};

export const resourceProfile = (quest: FieldQuest): ResourceProfile | undefined => {
  const objective = fieldObjective(quest);
  if (!objective) return;
  const preset = Object.hasOwn(profiles, quest.id) ? profiles[quest.id] : undefined;
  const kind =
    objective.resourceKind &&
    objective.resourceKind !== "auto" &&
    objective.resourceKind !== "off"
      ? objective.resourceKind
      : preset?.kind;
  if (!kind) return;
  const mineral = kind === "ore" || kind === "crystal";
  return {
    name: preset?.name ?? objective.item_name,
    color: preset?.color ?? (mineral ? "#8abbd6" : "#bc72d9"),
    accent: preset?.accent ?? (mineral ? "#e1fbfe" : "#ffda64"),
    kind,
    habitat:
      objective.resourceHabitat && objective.resourceHabitat !== "auto"
        ? objective.resourceHabitat
        : (preset?.habitat ?? (mineral ? "rock" : "sun")),
    biome:
      !objective.resourceBiome || objective.resourceBiome === "auto"
        ? preset?.biome
        : objective.resourceBiome === "all"
          ? undefined
          : objective.resourceBiome,
  };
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

const resourceGround = (map: NormalizedSectorMap) => {
  const spawn = resolveSectorAnchor(map, "spawn.default");
  if (!spawn) return [];
  const reachable = getConnectedWalkableKeys(map, spawn);
  const excluded = new Set<string>();
  const reserve = (point: SectorCoordinate) => {
    excluded.add(key(point));
    for (const neighbor of getNeighborCoordinates(point)) excluded.add(key(neighbor));
  };
  const approaches = new Set<string>();
  const residents = new Set<string>();
  const exits = new Set(map.exits.map((exit) => exit.fromAnchor));
  for (const anchor of map.anchors) {
    if (anchor.post && !exits.has(anchor.key) && !anchor.key.startsWith("spawn.")) {
      // A post occupies the speaker's tile and the player's approach. The open ground
      // next to them is a last resort on islands with little room between residents.
      for (const point of postCells(anchor)) {
        excluded.add(key(point));
        const border = point === anchor ? approaches : residents;
        for (const neighbor of getNeighborCoordinates(point)) border.add(key(neighbor));
      }
    } else if (exits.has(anchor.key) || !anchor.key.startsWith("resource.")) {
      for (const point of postCells(anchor)) reserve(point);
    }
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
  return map.tiles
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
        !reachable.has(id)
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
          clearance: residents.has(id) ? 2 : approaches.has(id) ? 1 : 0,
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
    .sort((a, b) => a.clearance - b.clearance || a.y - b.y || a.x - b.x);
};

/** Select the next free rotation only when a pin could be used by the published map. */
export const resourcePin = (
  map: NormalizedSectorMap,
  cell: SectorCoordinate,
  questId: string,
) => {
  if (
    map.anchors.some((anchor) => key(anchor) === key(cell)) ||
    !resourceGround(map).some((tile) => tile.id === key(cell))
  )
    return {
      error: "Select open, reachable ground away from buildings, exits and other pins.",
    };
  const id = Array.from({ length: 4 }, (_, i) => `resource.${questId}.${i}`).find(
    (id) => !map.anchors.some((anchor) => anchor.key === id),
  );
  return id
    ? { anchor: { key: id, x: cell.x, y: cell.y } }
    : { error: "All four sites are pinned." };
};

/**
 * Reserve a small rotation of distinct pockets per species. A completion moves only that
 * species, so another harvest or a rank change cannot move a site under a player's feet.
 * Map authors can pin a rotation with resource.<questId>.<index> anchors.
 */
export const resourcePockets = (
  map: NormalizedSectorMap,
  quests?: readonly FieldQuest[],
) => {
  const catalog = quests
    ? quests
        .flatMap((quest) => {
          const profile = resourceProfile(quest);
          return profile ? [[quest.id, profile] as const] : [];
        })
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    : Object.entries(profiles);
  const candidates = resourceGround(map);
  const pockets = new Map<string, SectorCoordinate[]>();
  const used = new Set<string>();
  for (const [questId] of catalog) {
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
  const natural = catalog.filter(([id]) => !pockets.get(id)?.length);
  // Rank the walkable ground once per habitat. A cursor visits each candidate at most once
  // per habitat, regardless of how many species or rotations a designer configures.
  const rankings = new Map<ResourceAppearance["habitat"], typeof candidates>();
  for (const [, profile] of natural) {
    const habitat = profile.habitat;
    if (rankings.has(habitat)) continue;
    const random = alea(`${map.sector}:${habitat}`);
    const ranked = candidates
      .map((tile) => ({ tile, score: tile.score[habitat] + random() * 2 }))
      .sort((a, b) => b.tile.clearance - a.tile.clearance || a.score - b.score)
      .map(({ tile }) => tile);
    rankings.set(habitat, ranked);
  }
  // Fill the first site of every resource before secondary sites on small islands.
  for (let turn = 0; turn < 4; turn++) {
    for (const [questId, appearance] of natural) {
      const tiles = rankings.get(appearance.habitat);
      let tile = tiles?.pop();
      while (tile && used.has(tile.id)) tile = tiles?.pop();
      if (tile) {
        used.add(tile.id);
        pockets.get(questId)?.push({ x: tile.x, y: tile.y });
      }
    }
  }
  return pockets;
};
