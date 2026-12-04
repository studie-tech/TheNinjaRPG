import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Raycaster,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import type { WorldTerrainData } from "@/libs/rendering/world3d/terrain";

/** Own the solid/water GPU passes and resolve hits through their elevated triangle ownership. */
export const createWorldTerrainMesh = (data: WorldTerrainData) => {
  const container = new Group();
  const solid = terrainMesh(data.solid, false),
    water = terrainMesh(data.water, true);
  container.add(solid, water);
  const originals = [solid.material, water.material];
  const releaseLighting = configureWorldCloudMaterials(container);
  let disposed = false;
  return {
    container,
    pick: (ray: Raycaster) => {
      container.updateWorldMatrix(true, true);
      const hit = ray.intersectObjects([solid, water], false)[0];
      if (hit?.faceIndex === undefined || hit.faceIndex === null) return null;
      const owner = (hit.object === water ? data.water : data.solid).tileIndices[
        hit.faceIndex
      ];
      return owner === undefined ? null : (data.tiles[owner] ?? null);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      releaseLighting();
      for (const material of originals) material.dispose();
      container.removeFromParent();
      for (const mesh of [solid, water]) {
        mesh.geometry.dispose();
      }
    },
  };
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
