import alea from "alea";
import { createNoise2D } from "simplex-noise";
import * as globalMapData from "@/data/hexasphere.json";
import {
  type CombatBiome,
  SECTOR_HEIGHT,
  SECTOR_MAP_VERSION,
  SECTOR_WIDTH,
} from "@/drizzle/constants";
import { generateDecorationPlacements } from "@/libs/sector-map/decorations";
import {
  BUILTIN_TERRAINS_BY_KEY,
  resolveTerrainSpec,
} from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap, SectorMapZone } from "@/libs/sector-map/types";
import { getNeighborCoordinates } from "@/libs/sector-map/validation";
import type { GlobalMapData } from "@/libs/sector-map/world-types";
import {
  createSectorGridLandScore,
  globalBiomeType,
  globalElevation,
  globalFeature,
  tilePosition,
  type Vec3,
} from "@/libs/sector-map/worldgen";
import { getBiomeFromTileType } from "@/libs/travel";

const globalMap = globalMapData as unknown as GlobalMapData;

interface CellSpec {
  terrain: string;
  zone: SectorMapZone;
  blocked: boolean;
  walkCost: number;
  battleBiome?: CombatBiome;
  decoration?: boolean;
}

export interface GeneratorOptions {
  sector: number;
  width: number;
  height: number;
  village: boolean;
  seed: string;
}

interface AnchorSpec {
  key: string;
  x: number;
  y: number;
}

/**
 * The sector's four 3D corner points in [NW, NE, SE, SW] order - the order
 * tilePosition's bilinear interpolation relies on. hexasphere.json stores
 * corner coordinates as strings, so the unary + coerces them to numbers.
 */
const cornerVecs = (sector: number): [Vec3, Vec3, Vec3, Vec3] => {
  const b = globalMap.tiles[sector]!.b;
  return b.map((p) => ({ x: +p.x, y: +p.y, z: +p.z })) as [Vec3, Vec3, Vec3, Vec3];
};

const worldLandScore = createSectorGridLandScore(globalMap.protectedLandSectors!);

/** Anchor keys (spawn.*, shrine.*, exit.*, structure.*) that downstream lookups resolve */
const buildAnchors = (options: GeneratorOptions): AnchorSpec[] => {
  const { width, height, village } = options;
  const spawnX = Math.floor(width / 2);
  const spawnY = Math.max(1, Math.round(height * 0.27));
  const midY = Math.floor(height / 2);
  const anchors: AnchorSpec[] = [
    { key: "spawn.default", x: spawnX, y: spawnY },
    { key: "shrine.default", x: spawnX, y: Math.max(1, spawnY - 2) },
    { key: "exit.north", x: spawnX, y: 0 },
    { key: "exit.south", x: spawnX, y: height - 1 },
    { key: "exit.west", x: 0, y: midY },
    { key: "exit.east", x: width - 1, y: midY },
  ];
  if (village) {
    anchors.push(
      { key: "spawn.village", x: spawnX, y: spawnY },
      { key: "structure.alliancehall", x: spawnX, y: spawnY },
      {
        key: "structure.hospital",
        x: Math.min(width - 2, spawnX + 3),
        y: Math.min(height - 2, spawnY + 1),
      },
    );
  }
  return anchors;
};

/**
 * Generate the sector's cell grid and anchors, deterministic per sector+seed
 * (alea RNG). Worldgen fields are sampled at each tile's true 3D globe
 * position so terrain and biomes line up with neighbouring sectors across
 * every shared edge. Walkability is guaranteed for the full perimeter, the
 * road spine and all anchors. A final pass turns
 * walkable grass shorelines into sand.
 */
const generateCells = (options: GeneratorOptions) => {
  const { sector, width, height, village, seed } = options;
  const prng = alea(`sector-${sector}-${seed}`);
  const roadNoise = createNoise2D(prng);

  const anchors = buildAnchors(options);
  const spawn = anchors.find((anchor) => anchor.key === "spawn.default");
  if (!spawn) throw new Error("Missing spawn anchor");
  const midY = Math.floor(height / 2);

  const corners = cornerVecs(sector);
  // Authored/rendered map y increases northward, whereas tilePosition follows
  // the globe corner order with y=0 at geographic north. Reflect exactly once
  // here, matching resolveSectorMapEdgeCrossing's coordinate adapter.
  const worldPositionAt = (x: number, y: number) =>
    tilePosition(corners, x, height - 1 - y, width, height);

  const cells: CellSpec[][] = [];
  // Per-tile helpers used when forcing perimeter/road/anchor tiles walkable:
  // the land biome a tile should show if drained, and whether it is genuine
  // open sea (which remains water when a road or anchor crosses it).
  const intendedLand: string[][] = [];
  const isSea: boolean[][] = [];
  for (let y = 0; y < height; y++) {
    const row: CellSpec[] = [];
    const landRow: string[] = [];
    const seaRow: boolean[] = [];
    for (let x = 0; x < width; x++) {
      const position = worldPositionAt(x, y);
      const elevation = globalElevation(position);
      const feature = globalFeature(position);
      const voteTerrain = getBiomeFromTileType(
        globalBiomeType(position, worldLandScore(position) > 0, elevation),
      );
      const landTerrain = getBiomeFromTileType(
        globalBiomeType(position, true, elevation),
      );
      let cell: CellSpec = {
        terrain: landTerrain,
        zone: "wilderness",
        blocked: false,
        walkCost: 1,
      };
      let sea = false;
      // Shared edge terrain comes from the same world fields on both sides,
      // including where a settlement meets wilderness. Village landscaping
      // applies inside the perimeter; its gameplay zone still covers the edge.
      const isPerimeter = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      if (village && !isPerimeter) {
        // A village changes gameplay zones and guarantees its paths/anchors,
        // but does not repaint the underlying global biome. Coastal villages
        // and Wake Island therefore retain the water visible on the globe.
        if (voteTerrain === "ocean") {
          cell = { terrain: "ocean", zone: "water", blocked: false, walkCost: 1 };
          sea = true;
        } else {
          const high = elevation > 0.68;
          cell = {
            terrain: voteTerrain,
            zone: "village",
            blocked: high,
            walkCost: high ? 0 : 1,
          };
        }
        landRow.push(landTerrain);
      } else if (voteTerrain === "ocean") {
        // Open sea with scattered islands where the elevation field rises
        cell = { terrain: "ocean", zone: "wilderness", blocked: false, walkCost: 1 };
        sea = true;
        if (elevation > 0.42) {
          cell = {
            terrain: landTerrain,
            zone: "wilderness",
            blocked: false,
            walkCost: 1,
          };
          sea = false;
        }
        landRow.push(landTerrain);
      } else {
        // Lakes in low ground (rare in deserts), dense terrain in high ground.
        // Ninja traverse every sector terrain shade, including water.
        const lakeLevel = voteTerrain === "dessert" ? -0.72 : -0.52;
        if (elevation < lakeLevel) {
          cell = { terrain: "ocean", zone: "water", blocked: false, walkCost: 1 };
        } else if (elevation > (voteTerrain === "dessert" ? 0.55 : 0.58)) {
          cell = {
            terrain: voteTerrain,
            zone: "wilderness",
            blocked: true,
            walkCost: 0,
          };
        } else if (voteTerrain === "ice" && feature > 0.35) {
          cell = { terrain: "snow", zone: "wilderness", blocked: false, walkCost: 2 };
        }
        landRow.push(voteTerrain);
      }
      if (village && isPerimeter) {
        cell.zone = cell.terrain === "ocean" ? "water" : "village";
      }
      row.push(cell);
      seaRow.push(sea);
    }
    cells.push(row);
    intendedLand.push(landRow);
    isSea.push(seaRow);
  }

  // Carve a cell walkable (unblock + restore a sane walk/swim cost),
  // optionally reassigning its zone
  const setWalkable = (x: number, y: number, zone?: SectorMapZone) => {
    const cell = cells[y]?.[x];
    if (!cell) return;
    cell.blocked = false;
    if (cell.walkCost <= 0) cell.walkCost = 1;
    // Genuine open sea stays water so the coastline is not broken by a ring
    // of forced land along the perimeter.
    if (!isSea[y]?.[x]) {
      if (cell.terrain === "ocean") cell.terrain = intendedLand[y]![x]!;
      if (cell.zone === "water") cell.zone = village ? "village" : "wilderness";
    }
    if (zone) cell.zone = zone;
  };

  // Carve connecting paths between spawn and the four edge exits. The
  // walkable spine stays straight (so anchors/occupied tiles connect
  // deterministically) while the painted road wanders a little so it does
  // not look ruler-drawn. Roads only get the road zone inside villages.
  const roadZone = (x: number, y: number): SectorMapZone | undefined => {
    return village && cells[y]?.[x]?.zone !== "water" ? "road" : undefined;
  };
  // Single-tile winding roads: adjacent hex columns/rows share edges even on
  // diagonal steps, so a one-tile-wide wander stays visually connected
  const jitterAt = (t: number, tMax: number, phase: number) => {
    const edgeDistance = Math.min(t, tMax - t);
    const amplitude = Math.min(1, Math.floor(edgeDistance / 2));
    return Math.round(roadNoise(t * 0.18, phase) * amplitude);
  };
  for (let y = 0; y < height; y++) {
    setWalkable(spawn.x, y);
    // Straighten near the crossroads so the junction stays a clean plus shape
    const roadX =
      Math.abs(y - midY) <= 1 ? spawn.x : spawn.x + jitterAt(y, height - 1, 7.3);
    setWalkable(roadX, y, roadZone(roadX, y));
  }
  for (let x = 0; x < width; x++) {
    setWalkable(x, midY);
    const roadY =
      Math.abs(x - spawn.x) <= 1 ? midY : midY + jitterAt(x, width - 1, 13.7);
    setWalkable(x, roadY, roadZone(x, roadY));
  }

  // Make a tile walkable and connect it to the vertical carve
  const carveToSpine = (tileX: number, tileY: number) => {
    setWalkable(tileX, tileY);
    const step = tileX > spawn.x ? -1 : 1;
    for (let x = tileX; x !== spawn.x; x += step) {
      setWalkable(x, tileY);
    }
  };

  // Force anchor tiles walkable and connect them to the vertical carve
  for (const anchor of anchors) carveToSpine(anchor.x, anchor.y);

  // The full perimeter stays walkable: global travel drops players on the
  // edge coordinates they left the previous sector from, so any border tile
  // can become an arrival point
  for (let x = 0; x < width; x++) {
    setWalkable(x, 0);
    setWalkable(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    setWalkable(0, y);
    setWalkable(width - 1, y);
  }

  // Sandy shorelines: walkable grass tiles bordering water become sand,
  // keeping their original battle biome and without sprite decorations so
  // beaches stay clear of cacti. Single-tile ponds skip the ring (a full
  // beach donut would outweigh the pond) and larger shores get noise-eroded
  // edges so beaches sit organically in the grass. Runs for every sector so
  // beaches form wherever grass meets water, coastlines and biome borders too.
  const waterBodySize = new Map<string, number>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const key = `${x},${y}`;
      if (cells[y]![x]!.terrain !== "ocean" || waterBodySize.has(key)) continue;
      const body: { x: number; y: number }[] = [{ x, y }];
      const seen = new Set([key]);
      for (let i = 0; i < body.length; i++) {
        for (const n of getNeighborCoordinates(body[i]!)) {
          const nKey = `${n.x},${n.y}`;
          if (seen.has(nKey) || cells[n.y]?.[n.x]?.terrain !== "ocean") continue;
          seen.add(nKey);
          body.push(n);
        }
      }
      for (const tile of body) waterBodySize.set(`${tile.x},${tile.y}`, body.length);
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = cells[y]![x]!;
      // A boundary cell is shared with another independently generated map.
      // Its base terrain already matches exactly; shoreline conversion depends
      // on interior-only neighbors and could otherwise repaint just one side.
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) continue;
      if (cell.blocked || cell.terrain !== "ground" || cell.zone === "road") {
        continue;
      }
      const bordersLargeWater = getNeighborCoordinates({ x, y }).some(
        (n) => (waterBodySize.get(`${n.x},${n.y}`) ?? 0) >= 2,
      );
      const erode = globalFeature(worldPositionAt(x, y)) < -0.55;
      if (bordersLargeWater && !erode) {
        cell.terrain = "dessert";
        cell.battleBiome = "ground";
        cell.decoration = false;
      }
    }
  }

  return { cells, anchors };
};

/** Seed an unmapped sector from the same world field as its neighbours. */
export const generateSectorMap = (
  sector: number,
  village: boolean,
): NormalizedSectorMap => {
  const width = SECTOR_WIDTH,
    height = SECTOR_HEIGHT;
  const { cells, anchors } = generateCells({
    sector,
    width,
    height,
    village,
    seed: "v1",
  });
  const tiles = cells.flatMap((row, y) =>
    row.map((cell, x) => ({
      ...cell,
      x,
      y,
      battleBiome:
        cell.battleBiome ??
        resolveTerrainSpec(cell.terrain, BUILTIN_TERRAINS_BY_KEY).battleBiome,
    })),
  );
  const scenery = generateDecorationPlacements(
    alea(`sector-${sector}-v1-decorations`),
    tiles,
  );
  return {
    sector,
    width,
    height,
    name: `Sector ${sector}`,
    formatVersion: SECTOR_MAP_VERSION,
    tiles,
    anchors,
    exits: [],
    objects: [
      ...anchors.map(({ key, x, y }, i) => ({
        id: String(i + 1),
        type: "anchor" as const,
        anchorKey: key,
        x,
        y,
      })),
      ...scenery.map((item, i) => ({
        ...item,
        id: String(anchors.length + i + 1),
        type: "decoration" as const,
      })),
    ],
  };
};
