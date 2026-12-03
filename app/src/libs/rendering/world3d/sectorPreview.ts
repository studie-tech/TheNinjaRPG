import alea from "alea";
import { Box3 } from "three";
import type { SectorPreviewData } from "@/libs/rendering/scenes/sectorPreview";
import { sectorFieldCell } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
  objectFootprints,
  sectorRelief,
} from "@/libs/rendering/terrainElevation";
import { planVillageLandscape } from "@/libs/rendering/villageLandscape";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { buildWorldTerrain } from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";

/** Use the authored sector, foundation and height field in the shared physical world renderer. */
export const createWorldSectorPreview = (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  data: SectorPreviewData;
}) => {
  const game = createWorldScene(options);
  try {
    const data = options.data;
    const { grid, villageWallPlan } = prepareSectorGrid(
      1024,
      alea(data.sector + 1),
      1,
      data.structures,
      data.map,
      data.terrainRegistry,
      data.villageType ?? null,
    );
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
    const roads = planVillageLandscape(grid, data.structures ?? [], villageWallPlan);
    const terrain = buildWorldTerrain(grid, roads);
    const world = createWorldTerrainMesh(terrain);
    game.scene.add(world.container);
    game.fit(new Box3().setFromObject(world.container));
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      world.dispose();
      game.dispose();
      options.signal.removeEventListener("abort", dispose);
    };
    options.signal.addEventListener("abort", dispose, { once: true });
    return { dispose, missingAssets: 0 };
  } catch (error) {
    game.dispose();
    throw error;
  }
};
