import alea from "alea";
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
} from "three";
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
import {
  buildWorldTerrain,
  type WorldTerrainData,
} from "@/libs/rendering/world3d/terrain";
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
    const world = new Group();
    const solid = terrainMesh(terrain.solid, false),
      water = terrainMesh(terrain.water, true);
    world.add(solid, water);
    game.scene.add(world);
    game.fit(new Box3().setFromObject(world));
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      for (const mesh of [solid, water]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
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

const terrainMesh = (data: WorldTerrainData["solid"], water: boolean) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(data.positions, 3));
  geometry.setAttribute("color", new BufferAttribute(data.colours, 3));
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: water ? 0.22 : 0.95,
    metalness: water ? 0.12 : 0,
    transparent: water,
    opacity: water ? 0.74 : 1,
    depthWrite: !water,
  });
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = !water;
  mesh.name = water ? "world-water" : "world-terrain";
  return mesh;
};
