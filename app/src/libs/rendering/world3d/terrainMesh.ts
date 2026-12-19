import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Raycaster,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import type { StructureSite } from "@/libs/rendering/world3d/structureLayout";
import type { WorldTerrainData } from "@/libs/rendering/world3d/terrain";
import { configureWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";
import { configureWorldWaterMaterial } from "@/libs/rendering/world3d/water";

/** Own the solid/water GPU passes and resolve hits through their elevated triangle ownership. */
export const createWorldTerrainMesh = (
  data: WorldTerrainData,
  sites: readonly StructureSite[] = [],
) => {
  const container = new Group();
  const solid = terrainMesh(data.solid, false),
    water = terrainMesh(data.water, true);
  solid.geometry.setAttribute("bank", new BufferAttribute(data.solid.shore, 1, true));
  solid.geometry.setAttribute(
    "transition",
    new BufferAttribute(data.solid.transition, 4, true),
  );
  const shade = createFoundationShade(sites);
  configureWorldTerrainSurface(solid.material, { shade });
  container.add(solid, water);
  // One normalized byte per water vertex distinguishes ice without another GPU pass.
  const live = new Uint8Array(data.water.positions.length / 3);
  for (const [triangle, owner] of data.water.tileIndices.entries())
    if (!data.tiles[owner]?.frozen) live.fill(255, triangle * 3, triangle * 3 + 3);
  const releaseWater = live.some(Boolean)
    ? configureWorldWaterMaterial(water)
    : undefined;
  if (releaseWater) {
    water.geometry.setAttribute("waterLive", new BufferAttribute(live, 1, true));
    water.geometry.setAttribute(
      "waterShore",
      new BufferAttribute(data.water.shore, 1, true),
    );
  }
  water.visible = data.water.positions.length > 0;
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
      shade?.texture.dispose();
      releaseWater?.();
      releaseLighting();
      for (const material of originals) material.dispose();
      container.removeFromParent();
      for (const mesh of [solid, water]) {
        mesh.geometry.dispose();
      }
    },
  };
};

const terrainMesh = (data: WorldTerrainData["solid" | "water"], water: boolean) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(data.positions, 3));
  geometry.setAttribute("color", new BufferAttribute(data.colours, 3));
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: water ? 0.22 : 0.95,
    metalness: water ? 0.12 : 0,
    transparent: water,
    opacity: water ? 0.958 : 1,
    depthWrite: !water,
  });
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = !water;
  mesh.name = water ? "world-water" : "world-terrain";
  return mesh;
};
