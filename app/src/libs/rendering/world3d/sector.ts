import alea from "alea";
import { Group } from "three";
import type { SectorPreviewData } from "@/libs/rendering/scenes/sectorPreview";
import {
  applySectorTiles,
  type SectorTileResults,
} from "@/libs/rendering/sectorGeneration";
import { sectorSpriteDescriptions } from "@/libs/rendering/sectorSprites";
import { sectorFieldCell } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
  objectFootprints,
  sectorRelief,
} from "@/libs/rendering/terrainElevation";
import {
  getVillageRoadLayout,
  planVillageLandscape,
} from "@/libs/rendering/villageLandscape";
import { createWorldRoads } from "@/libs/rendering/world3d/roads";
import { createWorldScenery } from "@/libs/rendering/world3d/scenery";
import { worldStructureLayout } from "@/libs/rendering/world3d/structureLayout";
import { createWorldStructures } from "@/libs/rendering/world3d/structures";
import { buildWorldTerrain } from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { createWorldVillageWalls } from "@/libs/rendering/world3d/walls";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import {
  getVillageWallDecorationClearanceKeys,
  type VillageWallPlan,
} from "@/libs/sector-map/village-walls";

/** Build one shared physical sector; worker-derived tile values retain seamless window elevations. */
export const createWorldSector = async (options: {
  signal: AbortSignal;
  data: SectorPreviewData;
  globalTileType?: number;
  tiles?: SectorTileResults;
  wallPlan?: VillageWallPlan | null;
  lightLayout?: boolean;
  /** Compact the same visible scenery cells into one native instance draw per source part. */
  compactScenery?: boolean;
}) => {
  options.signal.throwIfAborted();
  const container = new Group();
  let world: ReturnType<typeof createWorldTerrainMesh> | undefined;
  let paths: Awaited<ReturnType<typeof createWorldRoads>> | undefined;
  let structures: Awaited<ReturnType<typeof createWorldStructures>> | undefined;
  let walls: Awaited<ReturnType<typeof createWorldVillageWalls>> | undefined;
  let scenery: Awaited<ReturnType<typeof createWorldScenery>> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    world?.dispose();
    paths?.dispose();
    structures?.dispose();
    walls?.dispose();
    scenery?.dispose();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    const data = options.data;
    const { grid, villageWallPlan } = prepareSectorGrid(
      1024,
      alea(data.sector + 1),
      options.globalTileType ?? 1,
      data.structures,
      data.map,
      data.terrainRegistry,
      data.villageType ?? null,
      options.wallPlan,
    );
    if (options.tiles) applySectorTiles(grid, options.tiles);
    else {
      const footprints = objectFootprints(grid, data.map.objects);
      const relief = sectorRelief(data.sector, data.map.width, data.map.height);
      const field = createTerrainField(
        grid,
        new Map(
          [...grid].map((tile) => [
            tile,
            sectorFieldCell(tile, {
              settled: !!data.villageType,
              footprints,
              relief,
            }),
          ]),
        ),
      );
      applyTerrainField(grid, field, (tile) => !!tile.spec?.isWater);
    }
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
    const roadLayout = getVillageRoadLayout(grid, roads);
    const terrain = buildWorldTerrain(grid);
    world = createWorldTerrainMesh(terrain, sites, container.position);
    container.add(world.container);
    // Settle independent owners before propagating a failure, so successful loads are released.
    const descriptions = sectorSpriteDescriptions({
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
    const [structureResult, wallResult, sceneryResult, roadResult] =
      await Promise.allSettled([
        createWorldStructures(sites, options.signal, grid, world.shade, data.sector),
        createWorldVillageWalls(grid, villageWallPlan, options.signal),
        createWorldScenery(
          descriptions,
          grid,
          options.signal,
          options.compactScenery ? 8 : 16,
          options.compactScenery,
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
        ),
        createWorldRoads(grid, roads, data.sector, {
          entrances: sites.map((site) => site.point),
          shade: world.shade,
          signal: options.signal,
          layout: roadLayout,
        }),
      ]);
    if (roadResult.status === "fulfilled") paths = roadResult.value;
    if (sceneryResult.status === "fulfilled") scenery = sceneryResult.value;
    if (structureResult.status === "rejected") {
      if (wallResult.status === "fulfilled") wallResult.value.dispose();
      throw structureResult.reason;
    }
    if (disposed) {
      structureResult.value.dispose();
      if (wallResult.status === "fulfilled") wallResult.value.dispose();
      scenery?.dispose();
      options.signal.throwIfAborted();
    }
    structures = structureResult.value;
    if (wallResult.status === "rejected") throw wallResult.reason;
    walls = wallResult.value;
    if (sceneryResult.status === "rejected") throw sceneryResult.reason;
    if (roadResult.status === "rejected") throw roadResult.reason;
    options.signal.throwIfAborted();
    container.add(
      structures.container,
      walls.container,
      sceneryResult.value.container,
      roadResult.value.container,
    );
    return {
      container,
      grid,
      sites,
      terrain: world,
      roads: roadResult.value,
      structures,
      walls,
      scenery: sceneryResult.value,
      dispose,
      missingAssets:
        structures.missingAssets +
        walls.missingAssets +
        sceneryResult.value.missingAssets,
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
