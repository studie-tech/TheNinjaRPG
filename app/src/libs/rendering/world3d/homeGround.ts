import type { DataTexture, MeshStandardMaterial } from "three";
import { Vector3 } from "three";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

/** The yard and room floors read one property-sized contact and lantern map. */
export const prepareHomeGround = (
  material: MeshStandardMaterial,
  map: { value: DataTexture },
  paving = false,
) => {
  const climate = { value: new Vector3() };
  const grain = bindWorldGrain(material);
  material.customProgramCacheKey = () => `courtyard-ground-${paving}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain, { homeMap: map, homeClimate: climate });
    shader.vertexShader =
      "varying vec2 vYard;\n" +
      shader.vertexShader.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
    vYard=(modelMatrix*vec4(transformed,1.0)).xz;`,
      );
    shader.fragmentShader =
      `${worldGrainUniforms}
   varying vec2 vYard;
   uniform sampler2D homeMap;
   uniform vec3 homeClimate;
   ` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
    vec4 cover=texture2D(homeMap,vYard*.05+.5);
    float sand=homeClimate.x,snow=homeClimate.y,glow=homeClimate.z;
    vec2 p=vYard;
    float broad=0.0,grain=0.0;
    if(worldSurfaceClose&&worldTerrainDetail>.5){
      broad=texture2D(worldTerrainSurface,p*.105).r-.5;
      grain=texture2D(worldTerrainSurface,p*.718).r-.5;
    }
    float grit=grain*.52+broad*.8;
    ${
      paving
        ? "diffuseColor.rgb*=1.0+grit*.94;"
        : `
    float walk=(1.-smoothstep(.5,1.42,abs(p.x)+broad*.6))*smoothstep(-.4,.15,p.y);
    float plant=smoothstep(.03,.93,cover.b+grit*.75);
    vec3 gravel=mix(vec3(.39,.30,.185),vec3(.39,.266,.147),sand);
    vec3 moss=mix(vec3(.094,.16,.063),vec3(.208,.19,.076),sand);
    vec3 meadow=mix(vec3(.045,.126,.041),vec3(.37,.45,.096),smoothstep(-.19,.25,grit));
    vec3 base=mix(mix(meadow,diffuseColor.rgb,sand),gravel,.8*walk);
    base=mix(base,moss,plant);
    base=mix(base,mix(vec3(.59,.72,.865),vec3(.39,.519,.66),walk*.51+plant*.41),snow);
    float edge=smoothstep(6.6,10.3,length(p*vec2(.91,1.01)));
    float rake=0.;
    if(worldSurfaceClose){
      vec2 bank=p*vec2(1.,.79)+vec2(.08*broad,.024*grain);
      float rings=length(vec2(abs(bank.x)-6.12,bank.y+1.66));
      float curved=mix(bank.y,rings,smoothstep(1.7,5.6,abs(bank.x)));
      rake=sin(curved*32.)*.047*(1.-plant)*(1.-walk)*sand;
    }
    diffuseColor.rgb=base*(1.+grit+rake)*(1.-.32*edge);
    if(worldGroundContacts)diffuseColor.rgb*=1.-cover.r*.74;
    `
    }
    totalEmissiveRadiance+=glow*vec3(.66,.21,.046)*cover.g*(1.+grit);
   `,
      );
  };
  return (terrain: string, warmth: number) =>
    climate.value.set(
      Number(terrain === "dessert"),
      Number(terrain === "snow"),
      warmth,
    );
};
