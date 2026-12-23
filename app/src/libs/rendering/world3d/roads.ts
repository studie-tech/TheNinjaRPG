import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { buildWorldRoadLayout } from "@/libs/rendering/world3d/roadLayout";
import { configureWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";

type RoadArgs = Parameters<typeof buildWorldRoadLayout>;

/** Own one merged lane/boardwalk pass per sector; empty road networks allocate no GPU resources. */
export const createWorldRoads = async (
  grid: RoadArgs[0],
  roads: RoadArgs[1],
  sector: RoadArgs[2],
  options?: RoadArgs[3] & { shade?: FoundationShade },
) => {
  const data = await buildWorldRoadLayout(grid, roads, sector, options),
    container = new Group();
  let disposed = false;
  if (!data.positions.length)
    return {
      container,
      heightAt: data.heightAt,
      dispose: () => container.removeFromParent(),
    };
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(data.positions, 3));
  geometry.setAttribute("color", new BufferAttribute(data.colours, 3));
  geometry.setAttribute("paving", new BufferAttribute(data.paving, 1));
  geometry.setIndex(new BufferAttribute(data.indices, 1));
  geometry.computeVertexNormals();
  // Dry verges reveal the actual terrain beneath the lane. Planks retain
  // full opacity and depth so water and contact decals can follow the deck.
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    transparent: !data.winter,
  });
  configureWorldTerrainSurface(material, {
    roads: data.winter ? "winter" : true,
    shade: options?.shade,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "world-roads";
  mesh.renderOrder = -1;
  mesh.receiveShadow = mesh.castShadow = true;
  container.add(mesh);
  const releaseLighting = configureWorldCloudMaterials(container);
  return {
    container,
    heightAt: data.heightAt,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      releaseLighting();
      geometry.dispose();
      material.dispose();
      container.removeFromParent();
    },
  };
};
