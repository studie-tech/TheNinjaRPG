import type { Grid } from "honeycomb-grid";
import {
  AdditiveBlending,
  BufferGeometry,
  type Camera,
  Float32BufferAttribute,
  type Group,
  InstancedMesh,
  MathUtils,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  type Scene,
  Vector3,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { lanternPaper, paintLampRibs } from "@/libs/rendering/world3d/lampDetail";
import { windowMaterial } from "@/libs/rendering/world3d/structureWindows";
import {
  WORLD_HEX_RADIUS,
  worldGroundCorners,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

const lighting = new WeakMap<Group, (amount: number) => void>();

/** One shared night level for the paper and the light on the pavement, per loaded sector. */
export const setVillageLampLight = (container: Group, intensity: number) => {
  lighting.get(container)?.(Math.max(0, Math.min(1, intensity)));
};

/** Collect lamp positions and fixtures under the village scene root. */
export const createVillageLamps = (container: Group) => {
  const lamps: Vector3[] = [];
  const fittings: NonNullable<ReturnType<typeof paintLampRibs>>[] = [];
  const light = { value: 0 };
  let pools: ReturnType<typeof groundLights>;
  lighting.set(container, (amount) => {
    light.value = amount;
    if (!pools) return;
    pools.visible = amount > 0;
    pools.material.opacity = amount * 0.46;
  });
  return {
    lamps,
    add: (id: string, batch: Group, matrices: readonly Matrix4[]) => {
      const hanging = id === "camp.lantern-post";
      if (!hanging && !id.startsWith("woodland.lantern-")) return;
      // The paper shade hangs from the end of the horizontal arm.
      for (const matrix of matrices) {
        const centre = hanging ? new Vector3(-0.71, 1.56, 0) : new Vector3(0, 1.52, 0);
        lamps.push(centre.applyMatrix4(matrix));
      }
      const seen = new Set<MeshStandardMaterial>();
      batch.traverseVisible((part) => {
        if (!(part instanceof InstancedMesh)) return;
        const material = part.material;
        if (!(material instanceof MeshStandardMaterial) || seen.has(material)) return;
        seen.add(material);
        const before = material.onBeforeCompile,
          key = material.customProgramCacheKey();
        const standing = !hanging && material.name === windowMaterial;
        const grain = standing && bindWorldGrain(material);
        material.customProgramCacheKey = () => `${key}/village-lamp/${standing}`;
        material.onBeforeCompile = (shader, renderer) => {
          before.call(material, shader, renderer);
          shader.uniforms.villageLamplight = light;
          if (grain) Object.assign(shader.uniforms, grain);
          shader.fragmentShader = `${standing ? worldGrainUniforms : ""}
uniform float villageLamplight;\n${shader.fragmentShader}`.replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
             float paper = 1.0 - smoothstep(0.012,0.07,distance(diffuseColor.rgb,vec3(0.75,0.4,0.1)));
             ${standing ? lanternPaper : ""}
             totalEmissiveRadiance += vec3(2.7,1.02,0.19) * paper * villageLamplight;`,
          );
        };
      });
      const fitting = hanging && paintLampRibs(batch);
      if (fitting) fittings.push(fitting);
    },
    update: (camera: Camera, pixelHeight: number) => {
      for (const fitting of fittings) fitting.update(camera, pixelHeight);
    },
    prepare: (grid: Grid<TerrainHex>) => {
      if (!lamps.length) return;
      pools = groundLights(grid, lamps);
      if (pools) container.add(pools);
    },
    dispose: () => {
      lighting.delete(container);
      for (const fitting of fittings) fitting.dispose();
      fittings.length = 0;
      if (!pools) return;
      pools.removeFromParent();
      pools.geometry.dispose();
      pools.material.dispose();
      pools = undefined;
    },
  };
};

/** Limit local light evaluation to nearby lamps, independent of village size. */
export const createVillagePointLights = (scene: Scene, signal: AbortSignal) => {
  const lights = [new PointLight(0xffb35d, 0, 6, 2), new PointLight(0xffb35d, 0, 6, 2)];
  const point = new Vector3();
  for (const light of lights) light.visible = false;
  scene.add(...lights);
  signal.addEventListener(
    "abort",
    () => {
      for (const light of lights) {
        light.removeFromParent();
        light.dispose();
      }
    },
    { once: true },
  );
  return (
    sectors: Iterable<{
      model: {
        container: Group;
        scenery: { lanterns: readonly Vector3[] };
        structures?: { litWindows: readonly Vector3[] };
      };
    }>,
    target: Vector3,
    night: number,
    windows = false,
  ) => {
    for (const light of lights) light.visible = night > 0;
    if (!night) return;
    const [first, second] = lights;
    if (!first || !second) return;
    let near = 100,
      far = 100,
      next = 100;
    // Windows share the two existing lamp slots. Weight their shorter throw
    // in the distance metric so street lamps take over out in the square.
    const consider = (
      positions: readonly Vector3[],
      origin: Vector3,
      pane: boolean,
    ) => {
      for (const local of positions) {
        point.copy(local).add(origin);
        const d = point.distanceToSquared(target) * (pane ? 4 : 1);
        if (d >= far) {
          next = Math.min(next, d);
          continue;
        }
        next = far;
        if (d < near) {
          second.position.copy(first.position);
          far = near;
          second.distance = first.distance;
          first.position.copy(point);
          first.distance = pane ? 3.8 : 6;
          near = d;
        } else {
          second.position.copy(point);
          second.distance = pane ? 3.8 : 6;
          far = d;
        }
      }
    };
    for (const { model } of sectors) {
      consider(model.scenery.lanterns, model.container.position, false);
      if (windows && model.structures)
        consider(model.structures.litWindows, model.container.position, true);
    }
    // Fade the last dynamic contribution over a metre as a competing
    // lamp draws level. Paper emission and static pools remain continuous.
    const limit = Math.sqrt(next);
    const intensity = (d: number) =>
      night *
      6.4 *
      Math.min(1, (100 - d) / 50) *
      MathUtils.smoothstep(limit - Math.sqrt(d), 0, 1);
    first.intensity = intensity(near);
    second.intensity = intensity(far);
  };
};

// Clip the light to dry ground at its actual terrace height. Each projection
// shares one sector draw, irrespective of how many street lights are visible.
const groundLights = (grid: Grid<TerrainHex>, lamps: readonly Vector3[]) => {
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const radius = 2.45;
  for (const tile of grid) {
    if (tile.spec?.isWater || tile.spec?.key === "ice") continue;
    const { x, z } = worldGroundPoint(tile, tile.width);
    const y = worldGroundHeight(tile);
    for (const lamp of lamps) {
      if (
        (x - lamp.x) ** 2 + (z - lamp.z) ** 2 > (radius + WORLD_HEX_RADIUS) ** 2 ||
        lamp.y <= y ||
        lamp.y - y > 2.8
      )
        continue;
      const base = positions.length / 3;
      for (const point of worldGroundCorners(tile)) {
        // The paving surface is eight millimetres above the cell.
        positions.push(point.x, y + 0.009, point.z);
        uv.push((point.x - lamp.x) / radius, (point.z - lamp.z) / radius);
      }
      for (let i = 1; i < 5; i++) indices.push(base, base + i, base + i + 1);
    }
  }
  if (!indices.length) return;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  const material = new MeshBasicMaterial({
    color: 0xff993d,
    transparent: true,
    blending: AdditiveBlending,
    toneMapped: false,
    fog: false,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vLamp;\n${shader.vertexShader}`.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vLamp = vec3(uv, 1.0 - smoothstep(38.0,66.0,-mvPosition.z));`,
    );
    shader.fragmentShader = `varying vec3 vLamp;\n${shader.fragmentShader}`.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float energy = max(0.0, 1.0-dot(vLamp.xy,vLamp.xy));
      diffuseColor.a *= vLamp.z * energy * energy * energy;`,
    );
  };
  const mesh = new Mesh(geometry, material);
  mesh.name = "village-lamp-pools";
  mesh.raycast = () => {};
  mesh.visible = false;
  return mesh;
};
