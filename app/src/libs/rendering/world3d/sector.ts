import alea from "alea";
import { Group } from "three";
import type { SectorPreviewData } from "@/libs/rendering/scenes/sectorPreview";
import {
  applySectorTiles,
  type GeneratedSurface,
} from "@/libs/rendering/sectorGeneration";
import { sectorSpriteDescriptions } from "@/libs/rendering/sectorSprites";
import { createSectorTerrainField } from "@/libs/rendering/terrainData";
import { applyTerrainField } from "@/libs/rendering/terrainElevation";
import {
  getVillageRoadLayout,
  planVillageLandscape,
} from "@/libs/rendering/villageLandscape";
import { createWorldRoads } from "@/libs/rendering/world3d/roads";
import {
  createWorldScenery,
  instanceWorldScenery,
} from "@/libs/rendering/world3d/scenery";
import {
  fitStructureFoundations,
  worldStructureLayout,
} from "@/libs/rendering/world3d/structureLayout";
import { createWorldStructures } from "@/libs/rendering/world3d/structures";
import { buildWorldTerrain } from "@/libs/rendering/world3d/terrain";
import {
  attachSectorSurface,
  createWorldTerrainMesh,
} from "@/libs/rendering/world3d/terrainMesh";
import { createWorldVillageWalls } from "@/libs/rendering/world3d/walls";
import { isWinterLandscape } from "@/libs/rendering/world3d/winterLandscape";
import { hasWorldWaterDepth } from "@/libs/rendering/worldArt";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import {
  getVillageWallDecorationClearanceKeys,
  type VillageWallPlan,
} from "@/libs/sector-map/village-walls";

type SectorGroundOptions = {
  data: SectorPreviewData;
  globalTileType?: number;
  tiles?: string;
  wallPlan?: VillageWallPlan | null;
};

/** Resolve the final ground, including reclaimed shore, before any sector samples its neighbours. */
export const prepareWorldSectorGround = (options: SectorGroundOptions) => {
  const data = options.data;
  const { grid, villageWallPlan, baseBiome } = prepareSectorGrid(
    1024,
    alea(data.sector + 1),
    options.globalTileType ?? 1,
    data.structures,
    data.map,
    data.terrainRegistry,
    data.villageType ?? null,
    options.wallPlan,
  );
  if (options.tiles !== undefined) applySectorTiles(grid, options.tiles);
  else
    applyTerrainField(grid, createSectorTerrainField(grid, data), (tile) =>
      hasWorldWaterDepth(tile.spec),
    );
  const roads = planVillageLandscape(grid, data.structures ?? [], villageWallPlan);
  const wallsToClear = villageWallPlan
    ? getVillageWallDecorationClearanceKeys(villageWallPlan)
    : new Set<string>();
  const sites = worldStructureLayout(data.structures ?? [], grid, {
    roads,
    walls: wallsToClear,
    spawns: new Set(
      data.map.anchors
        .filter((anchor) => anchor.key.startsWith("spawn."))
        .map((anchor) => getSectorTileKey(anchor.x, anchor.y)),
    ),
    gates: new Set(
      villageWallPlan?.edges
        .filter((edge) => edge.kind === "gate")
        .map(({ tile }) => getSectorTileKey(tile.x, tile.y)),
    ),
  });
  fitStructureFoundations(grid, sites, baseBiome, data.terrainRegistry);
  return {
    grid,
    villageWallPlan,
    roads,
    wallsToClear,
    sites,
    winter: isWinterLandscape(grid),
  };
};

/** Build one shared physical sector; worker-derived tile values retain seamless window elevations. */
export const createWorldSector = async (
  options: SectorGroundOptions & {
    signal: AbortSignal;
    ground?: ReturnType<typeof prepareWorldSectorGround>;
    terrain?: ReturnType<typeof buildWorldTerrain> & Pick<GeneratedSurface, "scenery">;
    lightLayout?: boolean;
    /** Present the ground while independent decoration assets stream in. */
    onTerrainReady?: (root: Group) => void;
    /** Share the main thread with the moving camera during window streaming. */
    yieldToFrame?: () => Promise<void>;
  },
) => {
  options.signal.throwIfAborted();
  const container = new Group();
  const owners: { dispose: () => void }[] = [];
  const dispose = () => {
    container.removeFromParent();
    // An abort can release the terrain before the remaining owners settle.
    for (const owner of owners.splice(0)) owner.dispose();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    const data = options.data;
    const { grid, villageWallPlan, roads, wallsToClear, sites } =
      options.ground ?? prepareWorldSectorGround(options);
    const roadLayout = getVillageRoadLayout(grid, roads);
    if (options.yieldToFrame) await options.yieldToFrame();
    const terrain = options.terrain ?? buildWorldTerrain(grid, roads);
    let world = createWorldTerrainMesh(terrain, sites, container.position);
    owners.push({ dispose: () => world.dispose() });
    attachSectorSurface(container, world.container);
    options.onTerrainReady?.(container);
    if (options.yieldToFrame) await options.yieldToFrame();
    const sceneryPlan =
      options.terrain?.scenery ??
      sectorSpriteDescriptions({
        map: data.map,
        grid,
        decorations: data.decorationAssets,
        structures: data.structures ?? [],
        wall: villageWallPlan,
        lightLayout: options.lightLayout ?? false,
        roads,
        roadLayout,
        locations: data.locations,
        mapAssets: data.mapAssets,
      });
    if (options.yieldToFrame) await options.yieldToFrame();
    const sceneryArgs = [
      grid,
      options.signal,
      8,
      options.lightLayout
        ? undefined
        : {
            sector: data.sector,
            shade: world.shade,
            sites,
            roads: roadLayout,
            walls: wallsToClear,
            anchors: data.map.anchors,
          },
      container.position,
      options.yieldToFrame,
    ] as const;
    const results = await Promise.allSettled([
      createWorldStructures(
        sites,
        options.signal,
        grid,
        world.shade,
        data.sector,
        options.yieldToFrame,
      ),
      createWorldVillageWalls(grid, villageWallPlan, options.signal),
      "groups" in sceneryPlan
        ? instanceWorldScenery(sceneryPlan, ...sceneryArgs)
        : createWorldScenery(sceneryPlan, ...sceneryArgs),
      createWorldRoads(grid, roads, data.sector, {
        entrances: sites.map((site) => site.point),
        shade: world.shade,
        signal: options.signal,
        layout: roadLayout,
      }),
    ]);
    for (const result of results)
      if (result.status === "fulfilled") owners.push(result.value);
    options.signal.throwIfAborted();
    const [structureResult, wallResult, sceneryResult, roadResult] = results;
    const structures = settledValue(structureResult);
    const walls = settledValue(wallResult);
    const scenery = settledValue(sceneryResult);
    const paths = settledValue(roadResult);
    container.add(
      structures.container,
      walls.container,
      scenery.container,
      paths.container,
    );
    return {
      container,
      grid,
      sites,
      get terrain() {
        return world;
      },
      // Border samples affect the ground only. Keep the existing trees, buildings,
      // collisions and their shared contact texture when a neighbour changes.
      replaceSurface: (data: typeof terrain) => {
        const next = createWorldTerrainMesh(
          data,
          sites,
          container.position,
          world.shade,
        );
        world.dispose(false);
        world = next;
        attachSectorSurface(container, world.container);
      },
      streets: roadLayout.segments,
      roads: paths,
      structures,
      walls,
      scenery,
      dispose,
      missingAssets:
        structures.missingAssets + walls.missingAssets + scenery.missingAssets,
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

const settledValue = <T>(result: PromiseSettledResult<T>) => {
  if (result.status === "rejected") throw result.reason;
  return result.value;
};
