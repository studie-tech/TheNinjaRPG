import type { MeshStandardMaterial } from "three";
import { bindWorldGrain } from "@/libs/rendering/world3d/terrainSurface";

/** Extend the cloud-lit surface in world metres. The warm paper panes and
 * neutral masonry are palette bands, shared by both geometry detail levels. */
export const configureStructureSurface = (
  material: MeshStandardMaterial,
  ground: number,
  light: { value: number },
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  const uniforms = {
    ...bindWorldGrain(material),
    structureBase: { value: ground },
    structureLight: light,
  };
  material.customProgramCacheKey = () => `${key}/world-structure-surface-v1`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = `
     uniform sampler2D worldTerrainSurface;
     uniform float worldTerrainDetail;
     uniform bool worldSurfaceClose;
     uniform float structureBase;
     uniform float structureLight;
     ${shader.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      `
       #include <emissivemap_fragment>
       vec3 surface = diffuseColor.rgb;
       float heightAboveBase = vWorldCloudPosition.y - structureBase;
       float stone = (1.0 - smoothstep(0.055,0.12,abs(surface.r-surface.g)+abs(surface.g-surface.b))) *
                     smoothstep(0.06,0.13,surface.g) * (1.0-smoothstep(0.75,1.15,heightAboveBase));
       diffuseColor.rgb = mix(surface, vec3(0.212,0.206,0.181),stone*0.68);
       diffuseColor.rgb *= mix(0.61,1.0,smoothstep(-0.15,0.73,heightAboveBase));
       float pane = 1.0-smoothstep(0.01,0.045,distance(surface,vec3(125.0,68.0,14.0)/255.0));
       totalEmissiveRadiance += vec3(0.86,0.375,0.074) * pane * structureLight;
       if (worldSurfaceClose && worldTerrainDetail > 0.0) {
          vec2 wall = vec2(dot(vWorldCloudPosition.xz,vec2(0.8,0.6)),heightAboveBase);
          float stains = texture2D(worldTerrainSurface,wall/6.0).r-0.5;
          float pores = texture2D(worldTerrainSurface,wall/1.26).r-0.5;
          diffuseColor.rgb *= 1.0 + stains*0.48 + pores*0.44;
       }`,
    );
  };
};
