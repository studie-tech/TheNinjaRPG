import {
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
} from "three";
import { FARM_MAX_PLOTS } from "@/drizzle/constants";
import {
  FARM_PLOT_SIZE,
  FARM_SOIL_HEIGHT,
  farmPlotPosition,
} from "@/libs/rendering/scenes/farmLayout";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";
import type { FarmPlotState } from "@/validators/farming";

/** The roots sit on a flat planting surface. Only the rim rises before it rolls back into the lawn. */
export const createFarmBeds = () => {
  const geometry = new BufferGeometry();
  const radius = FARM_PLOT_SIZE / 2;
  const vertices = [0, FARM_SOIL_HEIGHT, 0],
    triangles: number[] = [];
  const steps = [-0.8, -0.56, -0.33, 0, 0.28, 0.53, 0.81, 0.94];
  const count = steps.length * 4;
  for (let ring = 0; ring < 3; ring++) {
    const start = 1 + count * ring;
    for (let i = 0; i < count; i++) {
      const side = Math.floor(i / steps.length);
      const t = steps[i % steps.length] ?? 0;
      const r =
        radius *
        (ring === 0
          ? 0.767
          : ring === 1
            ? 0.88 + 0.015 * Math.sin(i * 3.4)
            : 0.989 + 0.011 * Math.cos(i * 2.7));
      let x = t * r,
        z = (t > 0.9 ? 0.935 : 1) * r;
      for (let turn = 0; turn < side; turn++) [x, z] = [z, -x];
      const y =
        ring === 0
          ? FARM_SOIL_HEIGHT
          : ring === 1
            ? FARM_SOIL_HEIGHT + 0.014 + 0.008 * Math.cos(i * 3.1)
            : -FARM_SOIL_HEIGHT;
      vertices.push(x, y, z);
      const a = start + i,
        b = start + ((i + 1) % count);
      if (!ring) triangles.push(0, a, b);
      else triangles.push(a - count, a, b, a - count, b, b - count);
    }
  }
  geometry.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  const status = new InstancedBufferAttribute(new Float32Array(FARM_MAX_PLOTS * 3), 3);
  geometry.setAttribute("bedState", status);
  const material = new MeshStandardMaterial({ color: 0x98603d, roughness: 0.96 });
  const grain = bindWorldGrain(material);
  material.customProgramCacheKey = () => "farm-earth";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain);
    shader.vertexShader =
      "varying vec3 vBed; varying vec2 vBedWorld; varying vec3 vState; attribute vec3 bedState;\n" +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
      vBed=transformed/${radius};
      vBedWorld=(instanceMatrix*vec4(transformed,1.)).xz;
      vState=bedState;`,
      );
    shader.fragmentShader =
      worldGrainUniforms +
      "varying vec3 vBed; varying vec2 vBedWorld; varying vec3 vState;\n" +
      shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
      vec2 p=vBed.xz;
      float soil=0.,dust=0.;
      if(worldTerrainDetail>0.){
        soil=texture2D(worldTerrainSurface,vBedWorld*.83).r-.5;
        if(worldSurfaceClose) dust=texture2D(worldTerrainSurface,vBedWorld*3.1).r-.5;
      }
      float rim=smoothstep(.71,.93,max(abs(p.x),abs(p.y))+soil*.09);
      float ridge=p.y*19.+p.x*.54+soil*2.3+dust*.56;
      float furrow=sin(ridge);
      float earth=.93+.82*soil+.55*dust;
      earth*=mix(1.+.097*furrow-.10*smoothstep(.46,1.,-furrow),1.1,rim);
      earth*=.66+.34*smoothstep(-.07,.062,vBed.y);
      if(worldGroundContacts)earth*=1.-vState.x*.49*(1.-smoothstep(.0,.63,length(p)+.12*soil));
      float moist=vState.y*(1.-smoothstep(.39,1.14,length(p)+soil*.36));
      roughnessFactor-=.25*moist;
      diffuseColor.rgb*=max(.15,earth)*(1.-.44*moist);
      diffuseColor.rgb+=vec3(.11,.077,.047)*smoothstep(.19,.34,dust+soil*.41);
      diffuseColor.rgb*=mix(vec3(1.),vec3(1.05,1.35,1.14),vState.z);`,
      );
  };
  const mesh = new InstancedMesh(geometry, material, FARM_MAX_PLOTS);
  mesh.name = "farm-beds";
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  const matrix = new Matrix4();
  return {
    mesh,
    render(
      total: number,
      expansion: ReadonlyMap<number, number>,
      hovered: number | null,
      plots: readonly FarmPlotState[],
    ) {
      mesh.count = total;
      for (let slot = 0; slot < total; slot++) {
        const at = farmPlotPosition(slot, total),
          size = expansion.get(slot) ?? 1;
        matrix
          .makeScale(size, size, size)
          .setPosition(at.x, (size - 1) * FARM_SOIL_HEIGHT, at.y);
        mesh.setMatrixAt(slot, matrix);
        status.setXYZ(slot, 0, 0, slot === hovered ? 1 : 0);
      }
      for (const plot of plots) {
        if (!plot.seedItemId || plot.slotIndex >= total) continue;
        status.setX(plot.slotIndex, 1);
        if (plot.lastWateredAt && !plot.canWater && !plot.isReady)
          status.setY(plot.slotIndex, 1);
      }
      status.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
};
