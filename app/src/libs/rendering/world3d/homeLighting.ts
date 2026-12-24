import {
  Box3,
  type DataTexture,
  type Mesh,
  type MeshStandardMaterial,
  Vector3,
  Vector4,
} from "three";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";
import type { WorldDetails } from "@/libs/visualEffects";

/** Match entrances, collision and lighting to the measured plaster, including the open camp. */
export const homeRoomBounds = (surfaces: readonly HomeSurface[]) => {
  const rooms = new Map<string, Box3>();
  for (const { room, mesh, kind } of surfaces) {
    if (kind === "wall" && room) rooms.set(room, new Box3().setFromObject(mesh));
  }
  // The starter canopy has timber posts and a canvas back in place of plaster.
  if (!rooms.size)
    rooms.set(
      "main",
      new Box3(new Vector3(-3.77, 0.11, -6.01), new Vector3(3.57, 1.81, -1.315)),
    );
  return rooms;
};

/** The back wall and floor share an opening mask, so light falls below the
 * actual timber frames without an extra lamp or transparent plane per room. */
export const prepareHomeLighting = (
  surfaces: readonly HomeSurface[],
  timber: readonly MeshStandardMaterial[],
  map?: { value: DataTexture },
) => {
  const rooms = homeRoomBounds(surfaces);
  const light = { value: new Vector4() };
  for (const material of timber) {
    const key = material.customProgramCacheKey(),
      before = material.onBeforeCompile;
    material.customProgramCacheKey = () => `${key}/room-paper`;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.uniforms.roomLight = light;
      shader.vertexShader = `varying vec3 vTimber;
      ${shader.vertexShader}`.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
      vTimber=(modelMatrix*vec4(transformed,1.)).xyz;`,
      );
      shader.fragmentShader = `varying vec3 vTimber;
      uniform vec4 roomLight;
${shader.fragmentShader}`.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
         // The pale paper shares a draw with its timber bars. Only paper
         // has a red channel over 0.65 in the linear frame palette.
         if (diffuseColor.r > 0.65) {
           vec3 paper = mix(vec3(0.039,0.094,0.204),vec3(0.53,0.81,1.0),roomLight.x);
           totalEmissiveRadiance += mix(paper,vec3(1.46,0.61,0.135),roomLight.y);
           vec2 mullion = abs(fract(vTimber.xy*vec2(4.5,4.9))-.5);
           float bar = smoothstep(.40,.485,max(mullion.x,mullion.y))*roomLight.z;
           totalEmissiveRadiance *= 1.-.91*bar;
           diffuseColor.rgb *= 0.14*(1.-.74*bar);
         }else if(vTimber.y>.9 && diffuseColor.b>diffuseColor.r){
           float seam=abs(fract(vTimber.x*4.2)-.5);
           float ridge=(1.-smoothstep(.02,.14,seam))*roomLight.z;
           diffuseColor.rgb=vec3(.025,.051,.095)*(1.+ridge*1.05);
         }`,
      );
    };
  }
  for (const { room, materials, kind } of surfaces) {
    const bounds = room && rooms.get(room);
    if (!bounds || kind === "ground") continue;
    const size = bounds.getSize(new Vector3());
    // The timber uprights take 17 cm on each side of the measured room.
    size.x -= 0.34;
    size.z -= 0.3;
    if (Math.min(size.x, size.y, size.z) < 0.1) continue;
    const origin = new Vector3(
      (bounds.min.x + bounds.max.x) * 0.5,
      bounds.min.y,
      bounds.min.z + 0.15,
    );
    for (const material of materials) {
      const key = material.customProgramCacheKey(),
        before = material.onBeforeCompile;
      const grain = bindWorldGrain(material);
      material.customProgramCacheKey = () => `${key}/room-${kind}/${!!map}`;
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, grain);
        if (map) shader.uniforms.homeMap = map;
        shader.uniforms.roomOrigin = { value: origin };
        shader.uniforms.roomSize = { value: size };
        shader.uniforms.roomLight = light;
        shader.vertexShader = `uniform vec3 roomOrigin;
          uniform vec3 roomSize;
          varying vec3 vRoom;
          ${shader.vertexShader}`.replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
             vRoom = ((modelMatrix * vec4(transformed,1.0)).xyz - roomOrigin) / roomSize;`,
        );
        shader.fragmentShader = `${worldGrainUniforms}
          uniform sampler2D homeMap;
          uniform vec3 roomOrigin;
          uniform vec3 roomSize;
          varying vec3 vRoom;
          uniform vec4 roomLight;
          ${shader.fragmentShader}`.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
             float roomDay = roomLight.x;
             float roomWarmth = roomLight.y;
             vec3 property=vRoom*roomSize+roomOrigin;
             if (roomLight.w > 0.5) {
               ${kind === "floor" && map ? "diffuseColor.rgb*=1.0-.76*texture2D(homeMap,property.xz*.05+.5).a;" : ""}
               float edge = min(0.5 - abs(vRoom.x), ${kind === "floor" ? "min(vRoom.z, 1.0-vRoom.z)" : "min(vRoom.y,1.0-vRoom.y)"});
               diffuseColor.rgb *= 0.67 + 0.33 * smoothstep(0.0,0.11,edge);
             }
             if (roomLight.z > 0.5) {
               if(worldTerrainDetail>.5){
                 vec2 grainUV=${kind === "wall" ? "vec2(property.x+property.z,property.y)*.65" : "property.xz*vec2(.31,2.38)"};
                 float fibre=texture2D(worldTerrainSurface,grainUV).r-.5;
                 diffuseColor.rgb*=1.+fibre*.88;
                 float streak=texture2D(worldTerrainSurface,grainUV*vec2(.45,3.8)).r-.45;
                 diffuseColor.rgb*=1.+streak*.45;
               }
               ${kind === "wall" ? reveal : boards}
             }`,
        );
      };
    }
  }
  return (
    day: number,
    warmth: number,
    detail: Pick<WorldDetails, "materials" | "contacts">,
  ) =>
    light.value.set(
      day,
      warmth,
      Number(detail.materials === "detailed"),
      Number(detail.contacts === "on"),
    );
};

const reveal = `
  // Both bays sit at ±22% of the span and each fills 22% of it.
  vec2 opening = vec2(abs(abs(vRoom.x)-0.22), abs(vRoom.y-0.545));
  float falloff = 1.0 - smoothstep(0.04,0.32,length(opening));
  totalEmissiveRadiance += vec3(0.17,0.064,0.02) * roomWarmth * falloff;
`;

const boards = `
  #ifndef USE_MAP
    float board=fract(sin(floor(property.z*3.1)+floor(property.x/2.)*47.)*173.5);
    diffuseColor.rgb*=vec3(.84,.59,.42)*(.91+.15*board);
  #endif
  totalEmissiveRadiance+=diffuseColor.rgb*(.085+.08*roomDay);
  vec2 pane=(vRoom.xz+vec2(.11*vRoom.z,0.))*roomSize.xz*vec2(4.5,3.1);
  vec2 bars=smoothstep(vec2(.03),vec2(.14+.24*max(0.,vRoom.z)),abs(fract(pane)-.5));
  float reveal = 1.0 - smoothstep(0.0,0.56,vRoom.z);
  float offset = abs(abs(vRoom.x + vRoom.z * 0.11)-0.22);
  float sunlight = 1.0 - smoothstep(0.06,0.13+vRoom.z*0.16,offset);
  vec3 glow = mix(vec3(.41,.235,.098)*roomDay, vec3(0.39,0.124,0.022), roomWarmth);
  totalEmissiveRadiance += glow * sunlight * reveal * (.16+.84*bars.x*bars.y);
`;

type HomeSurface = {
  mesh: Mesh;
  kind: "wall" | "floor" | "ground";
  room?: string;
  materials: MeshStandardMaterial[];
};
