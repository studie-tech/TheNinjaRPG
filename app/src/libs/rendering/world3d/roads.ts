import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { buildWorldRoadLayout } from "@/libs/rendering/world3d/roadLayout";
import { configureWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";

/** Own one merged lane/boardwalk pass per sector; empty road networks allocate no GPU resources. */
export const createWorldRoads = async (
  ...input: Parameters<typeof buildWorldRoadLayout>
) => {
  const data = await buildWorldRoadLayout(...input),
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
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  configureWorldTerrainSurface(material, { roads: true });
  const mesh = new Mesh(geometry, material);
  mesh.name = "world-roads";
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
