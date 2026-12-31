import {
  Matrix4,
  type MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  type Scene,
  ShaderChunk,
  type Texture,
} from "three";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import {
  iceFunctions,
  iceLight,
  iceProjection,
  iceSurface,
  iceVertex,
} from "@/libs/rendering/world3d/ice";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import reference from "@/libs/rendering/world3d/terrainSurface.json";
import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

/** Linear colour target and world-to-biased-projective-UV transform for the active lake. */
export type WorldIceReflection = {
  texture: Texture;
  matrix: Matrix4;
  height: number;
  opacity: number;
};

const surfaces = new WeakMap<Scene, SurfaceState>();

/** Load one shared numerical grain on demand; plain colours remain a usable fallback. */
export const createWorldTerrainSurface = (options: {
  scene: Scene;
  high?: () => boolean;
  detailed?: () => boolean;
  contacts?: () => boolean;
  reflection?: () => WorldIceReflection | undefined;
  signal: AbortSignal;
  invalidate: () => void;
  onError: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  let lease: ReturnType<typeof acquireModelTexture> | undefined,
    pending: Promise<void> | undefined,
    disposed = false,
    retryAt = 0;
  const state: SurfaceState = {
    texture: null,
    high: options.high,
    detailed: options.detailed,
    contacts: options.contacts,
    reflection: options.reflection,
    load: () => {
      if (disposed || lease || pending || performance.now() < retryAt) return;
      const held = acquireModelTexture(reference, true);
      lease = held;
      pending = held.resource
        .then((source) => {
          if (disposed) return;
          const texture = source.clone();
          texture.wrapS = texture.wrapT = RepeatWrapping;
          texture.colorSpace = NoColorSpace;
          texture.flipY = false;
          texture.anisotropy = 4;
          texture.needsUpdate = true;
          state.texture = texture;
          options.invalidate();
        })
        .catch((error: unknown) => {
          if (disposed) return;
          held.release();
          lease = undefined;
          retryAt = performance.now() + 30000;
          // Terrain, picking and navigation remain available without this optional surface detail.
          options.onError(error);
        })
        .finally(() => {
          pending = undefined;
        });
    },
  };
  surfaces.set(options.scene, state);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (surfaces.get(options.scene) === state) surfaces.delete(options.scene);
    state.texture?.dispose();
    lease?.release(options.signal);
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  return { dispose, ready: () => pending ?? Promise.resolve() };
};

/** Shade ground, banks and paths from fixed world coordinates. */
export const configureWorldTerrainSurface = (
  material: MeshStandardMaterial,
  {
    roads = false,
    ice = false,
    shade,
  }: {
    roads?: boolean | "winter";
    ice?: boolean;
    shade?: FoundationShade;
  } = {},
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  const foundationShade = { value: shade && !shade.sceneryOnly ? shade.texture : null };
  const uniforms = {
    ...bindWorldGrain(material),
    ...(shade && {
      foundationShade,
      foundationBounds: { value: shade.bounds },
      foundationLight: shade.light,
      foundationWinter: shade.winterLight,
    }),
  };
  if (shade?.sceneryOnly) {
    const render = material.onBeforeRender;
    material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
      render.call(material, renderer, scene, camera, geometry, object, group);
      foundationShade.value = uniforms.worldGroundContacts.value
        ? shade.contactTexture()
        : null;
      uniforms.worldGroundContacts.value = !!foundationShade.value;
    };
  }
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vTerrainSurface;
        ${roads ? "attribute float paving; varying float vPaving;" : "attribute float bank; attribute vec4 transition; varying vec3 vBank; varying vec4 vTransition;"}
        ${shade ? "uniform vec4 foundationBounds; varying vec2 vFoundationUv;" : ""}
        ${shader.vertexShader}`.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
       ${roads ? "vPaving = paving;" : "vTransition = transition; vBank = vec3(bank, transformed.y, dot(transformed.xz, vec2(-normal.z, normal.x)) / max(0.001, length(normal.xz)));"}
       ${shade ? "vFoundationUv = (transformed.xz - foundationBounds.xy) * foundationBounds.zw;" : ""}
       vTerrainSurface = vec3((modelMatrix * vec4(transformed, 1.0)).xz, abs(normal.y));`,
    );
    shader.fragmentShader = `
      varying vec3 vTerrainSurface;
      ${worldGrainUniforms}
      uniform bool worldHigh;
      ${roads ? "varying float vPaving;" : "varying vec3 vBank; varying vec4 vTransition;"}
      ${shade ? "uniform sampler2D foundationShade; uniform vec4 foundationBounds; uniform float foundationLight; uniform float foundationWinter; varying vec2 vFoundationUv;" : ""}
      ${roads ? "" : bankFunctions}
      ${shader.fragmentShader}`.replace(
      "#include <color_fragment>",
      `#include <color_fragment>
       ${roads ? "vec2 pavingSlope = vec2(0.0);" : "vec3 terrainSlope = vec3(0.0); vec2 groundResponse = vec2(0.0); float groundAccent = 0.0;"}
       ${ice ? "if (abs(vIceCell.z) < 0.5) {" : ""}
       ${roads === true ? "diffuseColor.a *= 1.0 - smoothstep(1.48, 2.0, vPaving);" : ""}
       if (worldTerrainDetail > 0.0 && vTerrainSurface.z > 0.8) {
         float grain = texture2D(worldTerrainSurface, vTerrainSurface.xy / 8.0).r;
         diffuseColor.rgb *= 0.76 + grain * 0.48;
         if (worldSurfaceClose) {
           vec2 ground = vTerrainSurface.xy;
           ${roads ? pavingDetail(roads === "winter") : meadowDetail}
         } else {
           // Reuse the broad grain when fine surface detail is disabled.
           // Pale snow picks up blue shade, sand and grass catch warm light.
           float patchLight = smoothstep(0.27,0.61,grain) - 0.5;
           vec3 tint = mix(vec3(0.56,0.36,0.12),vec3(0.34,0.18,-0.04),
                           smoothstep(0.28,0.52,diffuseColor.b));
           diffuseColor.rgb *= 1.0 + patchLight * tint;
         }
       }
       ${roads ? "" : bankDetail}
       ${ice ? "}" : ""}
       ${
         shade
           ? `
        ${roads === true ? "" : "float rootShadow = 0.0;"}
        if (${foundationCondition(roads)}) {
          vec2 foundation = texture2D(foundationShade, vFoundationUv).rg;
          ${groundContact(roads, ice)}
          if (worldSurfaceClose ${ice ? "&& vIceCell.z < 0.5" : ""} && foundationLight > 0.0) {
            // A snow cap still catches warm light at the waterline. Leave the
            // vertical stone face cool, and let dark joints absorb the spill.
            float snow = foundationWinter * step(0.8,vTerrainSurface.z) * smoothstep(0.18,0.54,diffuseColor.b);
            ${roads ? "" : "foundation.g *= mix(0.14 + 0.46 * snow, 1.0, smoothstep(0.0, 0.36, vBank.x));"}
            vec3 bounce = min(vec3(1.0), 0.285 + 1.24 * diffuseColor.rgb);
            vec3 paper = mix(vec3(0.51,0.167,0.028), vec3(0.88,0.34,0.04), snow);
            // Objects at the base of a wall interrupt the reflected light.
            float contact = worldGroundContacts ? 1.0 - 0.86 * foundation.r : 1.0;
            totalEmissiveRadiance += paper * bounce * foundation.g * foundationLight * contact * 1.48;
          }
        }`
           : ""
       }`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <shadowmap_pars_fragment>",
        `#include <shadowmap_pars_fragment>\n${groundShadow}`,
      )
      .replace(
        "#include <clipping_planes_fragment>",
        `${terrainShadowFootprint}\n#include <clipping_planes_fragment>`,
      )
      .replace(
        "#include <lights_fragment_begin>",
        shade && roads !== true ? contactLighting : terrainLighting,
      );
    if (roads) {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         if (worldSurfaceClose && worldTerrainDetail > 0.0 && vPaving > 0.5) {
           normal = normalize(normal + mat3(viewMatrix) * vec3(pavingSlope.x, 0.0, pavingSlope.y));
         }`,
      );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
         if (worldSurfaceClose) {
           normal = normalize(normal + mat3(viewMatrix) * terrainSlope);
         }`,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         #if NUM_DIR_LIGHTS > 0
           if (worldSurfaceClose && groundResponse.x + groundResponse.y > 0.0) {
             // Grass catches gold along the sunlit swath. Sand reflects the
             // cooler sky in shadow. Preserve the actual sun and cloud masks.
             float day = smoothstep(1.1,4.0,directionalLights[0].color.r);
             vec2 cover = groundResponse * day * smoothstep(0.02,0.38,vBank.x);
             reflectedLight.directDiffuse *= 1.0 + vec3(0.64,0.28,-0.04) * cover.x
                                                + vec3(0.16,-0.015,-0.13) * cover.y;
             vec3 sky = reflectedLight.indirectDiffuse;
             reflectedLight.indirectDiffuse += sky.g * vec3(0.25,0.18,0.035) * cover.x
                                               + sky * vec3(-0.11,-0.23,0.29) * cover.y;
             if (worldHigh) {
               // Only sunlit ground catches gold on leaf tips and windblown ridges.
               // Cool light from the sky still reaches the hollows under the canopy.
               reflectedLight.directDiffuse *= 1.0 + groundAccent *
                 (vec3(0.98,0.90,0.30) * cover.x + vec3(0.59,1.1,0.55) * cover.y);
               reflectedLight.indirectDiffuse += sky.g * vec3(-0.08,0.06,0.16) * cover.x
                                                + sky * vec3(-0.17,0.02,0.14) * cover.y;
             }
           }
         #endif`,
      );
    }
  };
  material.customProgramCacheKey = () =>
    `${key}/world-terrain-surface-v6/${roads}/${!!shade}`;
  if (ice) configureWorldIceMaterial(material, "sheet");
};

/** Share one static lake treatment between frozen water and walkable ice sheets. */
export const configureWorldIceMaterial = (
  material: MeshStandardMaterial,
  kind: "sheet" | "mixed" | "frozen" = "frozen",
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  const uniforms = {
    ...(kind === "frozen" && bindWorldGrain(material)),
    worldIceOpacity: { value: 0 },
    worldIceReflection: { value: null as Texture | null },
    worldIceMatrix: { value: new Matrix4() },
    worldIceHeight: { value: 0 },
  };
  const render = material.onBeforeRender;
  material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
    render.call(material, renderer, scene, camera, geometry, object, group);
    const reflection = surfaces.get(scene)?.reflection?.();
    uniforms.worldIceOpacity.value = reflection?.opacity ?? 0;
    uniforms.worldIceReflection.value = reflection?.texture ?? null;
    if (reflection) {
      uniforms.worldIceMatrix.value.copy(reflection.matrix);
      uniforms.worldIceHeight.value = reflection.height;
    }
  };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `${iceVertex}\n${shader.vertexShader}`.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>\n${iceProjection}`,
    );
    const grain = kind === "frozen" ? worldGrainUniforms : "";
    const stones = kind === "sheet" ? "" : `uniform bool worldHigh;\n${bankFunctions}`;
    shader.fragmentShader = `${grain}\n${stones}\n${shader.fragmentShader}`
      .replace("void main() {", `${iceFunctions}\nvoid main() {`)
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>\n${iceSurface(kind)}
         ${kind === "sheet" ? `if (vIceCell.z > 0.5) { ${transitionTint(true)} }` : ""}`,
      )
      .replace("#include <opaque_fragment>", `${iceLight}\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `${key}/world-ice/${kind}`;
};

export const worldGrainUniforms = `
      uniform sampler2D worldTerrainSurface;
      uniform float worldTerrainDetail;
      uniform bool worldSurfaceClose;
      uniform bool worldGroundContacts;
`;

type SurfaceState = {
  high?: () => boolean;
  detailed?: () => boolean;
  contacts?: () => boolean;
  reflection?: () => WorldIceReflection | undefined;
  texture: Texture | null;
  load: () => void;
};

// A grazing pixel spans many shadow texels. Measure the directional light's
// footprint before clipping or worn paving can discard neighbouring fragments.
const terrainShadowFootprint = `
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    float terrainShadowRadius = 0.;
    if (worldHigh && !isOrthographic) {
      vec2 texels = fwidth(vDirectionalShadowCoord[0].xy) * directionalLightShadows[0].shadowMapSize;
      // Keep the existing PCF taps inside the shadow camera's three-texel guard band.
      terrainShadowRadius = min(2.5, 0.45 * length(texels));
    }
  #endif`;

// The outdoor key uses an orthographic depth map. Project offsets along the
// ground plane, including their depth, so a wider filter cannot shadow itself.
const groundShadow = `
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0 && defined(SHADOWMAP_TYPE_PCF) && !defined(USE_REVERSED_DEPTH_BUFFER)
    uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];

    float groundCross(sampler2DShadow depthMap, vec3 p, vec3 u, vec3 v) {
      return texture(depthMap, p) + texture(depthMap, p + u) + texture(depthMap, p - u)
           + texture(depthMap, p + v) + texture(depthMap, p - v);
    }

    float groundShadow(sampler2DShadow depthMap, vec2 size, float intensity, float bias, float radius, vec4 coord) {
      if (!isOrthographic && vTerrainSurface.z > 0.99 && vViewPosition.z < 32.0
          && all(greaterThan(coord.xyz, vec3(0.0))) && all(lessThan(coord.xyz, vec3(coord.w)))) {
        mat4 light = directionalShadowMatrix[0];
        vec3 p = coord.xyz / coord.w;
        p.z += bias;
        // Keep the disk inside the shadow camera's 25 cm margin.
        // Simple materials and uniform ground stay at five depth comparisons.
        float reach = worldSurfaceClose ? mix(0.18, 0.06, smoothstep(13.0, 32.0, vViewPosition.z)) : 0.04;
        vec3 u = light[0].xyz * reach, v = light[2].xyz * reach;
        float lit = groundCross(depthMap, p, u, v);
        if (!worldSurfaceClose || lit == 0.0 || lit == 5.0) return mix(1.0, lit * 0.2, intensity);

        // Probe toward the sun at the same UVs. Roofs and tree crowns still
        // block the light above head height, while feet and steps stay crisp.
        vec3 probe = p;
        probe.z -= 2.65 * length(vec3(light[0].z, light[1].z, light[2].z));
        float sky = groundCross(depthMap, probe, u, v);
        // Scale the penumbra by the fraction of blockers above the probe.
        float spread = mix(0.16, 0.7, (5.0 - sky) / (5.0 - lit));
        float phi = interleavedGradientNoise(gl_FragCoord.xy) * 0.54;
        float shade = 0.0;
        for (int j = 0; j < 12; j++) {
          vec2 tap = vogelDiskSample(j, 12, phi) * spread;
          shade += texture(depthMap, p + u * tap.x + v * tap.y);
        }
        return mix(1.0, shade / 12.0, intensity);
      }
      return getShadow(depthMap, size, intensity, bias, radius, coord);
    }
  #else
    #define groundShadow getShadow
  #endif`;

const terrainLighting = ShaderChunk.lights_fragment_begin
  .replace("getShadow( directionalShadowMap", "groundShadow( directionalShadowMap")
  .replace(
    "directionalLightShadow.shadowRadius",
    "max(directionalLightShadow.shadowRadius, terrainShadowRadius)",
  );

// Shade only the outdoor key, leaving skylight, lamps and already shadowed
// surfaces alone. The light loop applies the geometric shadow immediately after.
const contactLighting = terrainLighting.replace(
  "directionalLightShadow = directionalLightShadows[ i ];",
  `directionalLightShadow = directionalLightShadows[ i ];
   if (worldHigh) directLight.color *= 1.0 - rootShadow;`,
);

// A winter verge shares ground contact with the snow beside it, even in daylight.
const foundationCondition = (roads: boolean | "winter") => {
  if (!roads)
    return "worldGroundContacts || (worldSurfaceClose && foundationLight > 0.0)";
  if (roads === "winter")
    return "worldSurfaceClose && ((foundationLight > 0.0 && vPaving > 0.5) || (worldGroundContacts && vPaving > 1.0))";
  return "worldSurfaceClose && foundationLight > 0.0 && vPaving > 0.5";
};

const groundContact = (roads: boolean | "winter", ice: boolean) => {
  if (roads === true) return "";
  const surface =
    roads === "winter"
      ? "vPaving > 1.0"
      : `vTerrainSurface.z > 0.8 ${ice ? "&& vIceCell.z < 0.5" : ""}`;
  return `
    if (worldGroundContacts && ${surface}) {
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        if (worldHigh && worldSurfaceClose && receiveShadow && !isOrthographic) {
          float day = smoothstep(1.1,4.0,directionalLights[0].color.r);
          float reach = mix(0.78,1.0,day) * (1.0 - smoothstep(15.0,38.0,vViewPosition.z));
          if (reach > 0.0) {
            // Trace a short distance toward the sun through the filtered root field.
            // Keep the offset inside a tuft so its penumbra stays attached.
            vec3 sun = directionalLights[0].direction * mat3(viewMatrix);
            vec2 offset = sun.xz * (0.358 - 0.14 * sun.y) * foundationBounds.zw;
            float blocker = textureLod(foundationShade,vFoundationUv + offset,0.0).r;
            float shade = smoothstep(0.01,0.60,blocker);
            rootShadow = 0.72 * reach * shade${roads === "winter" ? " * smoothstep(1.0,1.7,vPaving)" : ""};
          }
        }
      #endif
      diffuseColor.rgb *= 1.0 - vec3(1.0,0.93,0.76) * foundation.r${roads === "winter" ? " * smoothstep(1.0,1.7,vPaving)" : ""};
    }`;
};

// Snow drifts cross the boundary between the paving and the ground.
// Both materials sample the same fields at the same world coordinates.
const groundSamples = `
 // The packed grain averages 0.435. Broad colour changes and smaller broken
 // marks use different scales and directions so a stamp never follows a hex.
 float field = texture2D(worldTerrainSurface, ground / 26.0 + (grain - 0.435) * 0.029).r;
 float flecks = texture2D(worldTerrainSurface, mat2(0.8, -0.6, 0.6, 0.8) * ground / 1.65).r;
 float footprint = max(length(dFdx(ground)),length(dFdy(ground)));
 float closeGround = 1.0 - smoothstep(0.016, 0.088, footprint);
 float detail = (flecks - 0.435) * closeGround;`;
const snowTint = `
   // Soft ivory drifts collect above rough pockets of compact blue snow.
   float drift = smoothstep(0.32,0.61,field + (grain - 0.435) * 0.76 + detail * 0.29);
   float frost = smoothstep(0.50, 0.71, flecks + grain * 0.13) * closeGround;
   vec3 snowTone = mix(vec3(0.71,0.82,1.02),vec3(1.23,1.10,1.04),drift);
   snowTone *= 1.0 + 0.36 * detail + frost * 0.12;`;

// Stagger the courses in world space so the seams continue across cell boundaries.
// Filter the bevel and fade the joints out as individual stones approach pixel size.
const pavingDetail = (winter: boolean) => `
 if (vPaving > 0.5) {
   mat2 direction = mat2(0.866, -0.5, 0.5, 0.866);
   ${
     winter
       ? `${groundSamples}
   float grit = flecks;`
       : "float grit = texture2D(worldTerrainSurface, ground / 1.48).r;"
   }
   vec2 grid = (direction * ground) / vec2(0.66, 0.39)
             + (grain - 0.5) * vec2(0.16,0.10) + (grit - 0.5) * vec2(0.056,0.044);
   // Derive the footprint before each course offsets its joints.
   vec2 pavingFootprint = fwidth(grid);
   float course = floor(grid.y);
   grid.x = grid.x * (0.87 + 0.26 * fract(course * 0.584)) + fract(course * 0.445);
   vec3 seed = fract(floor(grid).xyx * vec3(0.1031, 0.1030, 0.0973));
   seed += dot(seed, seed.yzx + 33.33);
   float stone = fract((seed.x + seed.y) * seed.z);
   vec2 centre = fract(grid) - 0.5;
   vec2 rim = (0.50 - abs(centre)) * vec2(0.66, 0.39);
   float radius = 0.022 + 0.031 * stone;
   float joint = max(min(rim.x,rim.y),radius) - length(max(vec2(0.0), radius-rim));
   float aa = max(0.002, 0.35 * max(pavingFootprint.x, pavingFootprint.y));
   float grout = smoothstep(0.010 - aa, 0.010 + aa, joint);
   float lip = 1.0 - smoothstep(0.014, 0.036 + aa, joint);
   float closeUp = 1.0 - smoothstep(0.10,0.36,max(pavingFootprint.x, pavingFootprint.y));
   // Return the bevel's slope to world axes, so the sunny edge follows
   // the moving key and a lantern can light a different face at night.
   float axis = smoothstep(-0.02,0.02,rim.x-rim.y);
   pavingSlope = (sign(centre) * vec2(1.0-axis,axis)) * direction * (grout*lip*closeUp*0.52);
   float mineral = (0.52 + 0.55 * stone + lip * 0.22) * (0.49 + 1.14 * grit);
   vec3 slab = mix(vec3(0.84,0.95,1.14),vec3(1.09,1.01,0.89),stone) * mineral;
   vec3 colour = mix(vec3(0.17,0.15,0.13),slab,grout);
   colour = mix(vec3(0.96), colour, closeUp);
   ${winter ? snowyVerge : wornVerge}
   diffuseColor.rgb *= colour;
 }`;

// Compacted snow collects in the joints and drifts across the outer stones.
// Flatten the bevel where the snow covers it, keeping the lane opaque.
const snowyVerge = `
   float edge = vPaving - 1.0;
   ${snowTint}
   float deposit = (grain - 0.435) * 1.35 + detail * 1.65 + (field - 0.435) * 0.65;
   float pocket = (stone - 0.5) * 0.17 + (1.0 - grout) * 0.26 + lip * 0.12;
   float powder = smoothstep(0.12, 0.86, edge + deposit + pocket * closeUp);
   powder = mix(powder, 1.0, smoothstep(0.48, 0.98, edge));
   colour = mix(colour, snowTone, powder);
   pavingSlope *= 1.0 - powder;`;

const wornVerge = `
   // Grass and sand creep into the joints at the verge. Keep the centre
   // of the lane intact and fade the chips when stones become subpixel.
   // Reuse the grit to break up damp joints without a separate moss texture.
   float growth = smoothstep(0.425,0.56,grain * 0.41 + grit * 0.59);
   colour = mix(colour,vec3(0.31,0.48,0.13),growth * lip * closeUp);
   float edge = vPaving - 1.0;
   float wear = (grain - 0.435) + (grit - 0.435) * 1.3 + (stone - 0.5) * 0.32;
   float soil = smoothstep(0.10, 0.92, edge + wear * 0.5);
   float erosion = smoothstep(0.22, 1.0, edge + wear + 0.27 * (1.0 - grout));
   diffuseColor.a *= 1.0 - erosion * smoothstep(0.0, 0.36, edge) * closeUp;
   if (diffuseColor.a < 0.01) discard;
   colour *= mix(vec3(1.0), vec3(0.68,0.61,0.48), soil * closeUp);`;

// Scatter two sizes of faceted pebbles in world space and fade them below pixel size.
const bankFunctions = `
vec3 bankSeed(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

vec3 groundPebbles(vec3 base, vec2 grid, float abundance, float aa) {
  vec3 pick = bankSeed(floor(grid));
  vec2 p = fract(grid) - 0.5 + (pick.xy - 0.5) * 0.46;
  p.y = p.y * 1.35 + (pick.z - 0.5) * p.x;
  vec2 f = abs(p);
  float mask = smoothstep(pick.x, pick.x + 0.12, abundance) * (1.0 - smoothstep(0.12, 0.52, aa));
  float radius = 0.09 + 0.14 * pick.y;
  float d = max(max(f.x, f.y), 0.72 * f.x + 0.76 * f.y) - radius;
  float contact = 1.0 - smoothstep(0.02, 0.09 + aa, length(p - vec2(0.025, 0.045)) - radius);
  float stone = 1.0 - smoothstep(-aa, aa, d);
  float light = 1.0 - smoothstep(-0.02 - aa, 0.03 + aa, p.y + 0.34 * p.x);
  vec3 tint = mix(vec3(0.21, 0.165, 0.103), vec3(0.57, 0.47, 0.31), pick.z);
  tint *= 0.68 + light * 0.59;
  return mix(base * (1.0 - contact * 0.45 * mask), tint, stone * mask);
}

vec3 beachPebbles(vec3 base, vec2 st, float abundance) {
  vec2 grid = mat2(0.8, -0.6, 0.6, 0.8) * st;
  float aa = max(0.012, 0.5 * max(fwidth(grid.x), fwidth(grid.y)));
  return groundPebbles(base, grid, abundance, aa);
}`;

// The transition tint is premultiplied. Keep the blend narrow and break it up with the scene grain.
const transitionTint = (ice: boolean) => `
 if (vTransition.a > 0.5 && vTerrainSurface.z > 0.8) {
   float mottling = worldTerrainDetail > 0.0 ? texture2D(worldTerrainSurface, vTerrainSurface.xy / 2.5).r : 0.5;
   float fade = 1.0 - smoothstep(0.8, 1.0, vTransition.a);
   float t = smoothstep(${ice ? "0.78" : "0.54"}, 1.0, vTransition.a + (mottling - 0.5) * 0.42 * fade);
   diffuseColor.rgb = mix(diffuseColor.rgb, vTransition.rgb / vTransition.a * (0.84 + 0.32 * mottling), t);
   ${ice ? "iceFrost = mix(iceFrost, 1.0, t); roughnessFactor = mix(roughnessFactor, 0.95, t);" : "groundResponse *= 1.0 - t; terrainSlope *= 1.0 - t;"}
 }`;

const bankDetail = `
 ${transitionTint(false)}
 if (vBank.x < 0.43 || vTerrainSurface.z < 0.1) {
   vec2 point = vTerrainSurface.xy;
   float height = vBank.y;
   float noise = 0.5, fleck = 0.5;
   if (worldTerrainDetail > 0.0) {
     noise = texture2D(worldTerrainSurface, point / 3.3).r;
     fleck = texture2D(worldTerrainSurface, point / 0.75).r;
   }
   if (vTerrainSurface.z < 0.1) {
     // Stagger the strata along the exposed wall and darken the waterline.
     vec2 rock = vec2(vBank.z, height * 1.65);
     float vein = worldTerrainDetail > 0.0 ? texture2D(worldTerrainSurface, rock / 2.1).r : 0.5;
     float stratum = height * 5.4 + (noise - 0.5) * 0.72 + vein * 0.53;
     bool exposed = worldSurfaceClose && vTransition.b > 0.99 && vTransition.a < 0.01;
     bool detailedLedge = worldHigh && exposed && worldTerrainDetail > 0.0;
     bool meadow = detailedLedge && diffuseColor.g > diffuseColor.r * 1.05 &&
                   diffuseColor.g > diffuseColor.b * 1.3;
     bool sandstone = detailedLedge && diffuseColor.r > diffuseColor.g * 1.04 && diffuseColor.b < 0.44;
     bool ledgeRock = meadow || sandstone;
     // Strata descend from the exposed shelf. The joints lean with the grain,
     // leaving larger blocks of rock beneath the broken turf.
     vec2 seam;
     if (ledgeRock) {
       stratum = 0.88 - vTransition.r * 10.2 + (noise - 0.435) * 1.24 + (vein - 0.435) * 0.71;
       // Vary the widths within each course without moving a joint along
       // the height of the block as the rock grain changes.
       float run = abs(fract(rock.x * 0.61 + floor(stratum) * 0.32) - 0.5);
       float tilt = (noise - 0.435) * 0.57 + vTransition.r * 0.84;
       float stretch = 0.49 * (smoothstep(0.0,0.5,run) - 0.5);
       seam = vec2(rock.x * 2.29 + floor(stratum) * 0.67 + stretch + tilt, stratum);
     } else {
       seam = vec2(rock.x * 2.7 + floor(stratum) * 1.71 + vein * 0.46, stratum);
     }
     vec3 stone = bankSeed(floor(seam));
     vec2 border = 0.5 - abs(fract(seam) - 0.5);
     float aa = max(0.012, fwidth(rock.x) * 1.35);
     // Eroded shelves have intermittent horizontal cracks between blocks.
     float bedding = ledgeRock ? 0.12 * smoothstep(0.32,0.58,noise) : 0.0;
     float joint = smoothstep(0.025 - aa, 0.074 + aa, min(border.x, border.y + bedding));
     joint = mix(joint, 0.86, smoothstep(0.08, 0.40, aa));
     vec3 shale = mix(vec3(0.107, 0.078, 0.047), vec3(0.31, 0.235, 0.14), stone.x * 0.37 + vein * 0.63);
     float wet = 1.0 - smoothstep(-0.19, -0.095, height + 0.075 * (noise - 0.5));
     vec3 stoneFace = shale * (0.71 + 0.29 * joint) * (0.84 + 0.32 * fleck);
     if (exposed) {
       // Ground tints are stored only on horizontal faces. An exposed step
       // instead carries its owner's colour and depth to either end of the wall.
       vec2 ledge = vTransition.rg * 2.55;
       float closeWall = 1.0 - smoothstep(0.08,0.43,aa);
       float detail = worldTerrainDetail * (1.0 - smoothstep(0.026,0.091,aa));
       float ragged = 0.19 * (noise - 0.435) + 0.10 * (fleck - 0.435);
       float below = ledge.x - (ragged + detail * (0.045 * fleck - 0.01)) * closeWall;
       if (ledgeRock) {
         float notch = 1.0 - smoothstep(0.0,0.12 + aa,border.x);
         below = mix(below, ledge.x - 0.48 * ragged + 0.026 + 0.023 * notch + 0.049 * (stone.z - 0.50),detail);
       }
       // Coarse mats of grass and moss descend the exposed face of the
       // step. Keep their shape fixed to the rock as the camera moves.
       float moss = 0.0;
       float tips = 0.0;
       if (meadow && detail > 0.0) {
         moss = detail * smoothstep(0.30,0.57,noise + (vein - 0.435) * 0.74);
         float row = rock.x * 17.6 + ledge.x * (noise - 0.38) * 28.0 + 1.75 * fleck;
         float taper = 1.0 - smoothstep(0.0,0.49,abs(fract(row) - 0.5));
         float tuft = smoothstep(0.26,0.55,fleck + 0.52 * (noise - 0.435));
         tips = taper * moss * tuft * (1.0 - smoothstep(0.009,0.04,aa));
         below -= moss * (0.015 + 0.044 * tuft) + 0.022 * tips;
       }
       // Pockets of dry sand spill farther down the face between exposed stones.
       if (sandstone && detail > 0.0) {
         float spill = smoothstep(0.29,0.61,noise + (vein - 0.435) * 0.41);
         below += detail * (0.081 * (fleck - 0.435) - spill * (0.041 + 0.038 * stone.z) + 0.012);
       }
       float cap = 1.0 - smoothstep(0.024,0.064,below);
       float lip = 1.0 - smoothstep(0.0,0.042,abs(below - 0.054));
       float contact = 1.0 - smoothstep(0.0,0.15,ledge.y);
       vec3 soil = diffuseColor.rgb;
       float sand = smoothstep(0.0,0.09,soil.r-soil.g);
       float frost = smoothstep(0.34,0.59,soil.b);
       vec3 rockTint = mix(vec3(0.93,0.97,1.06),vec3(1.38,1.10,1.02),sand);
       rockTint = mix(rockTint,vec3(0.70,0.96,1.72),frost);
       stoneFace *= rockTint * (1.0 - 0.40 * contact - 0.28 * lip * closeWall);
       float crown = 0.89 + 0.40 * fleck;
       float groove = (0.5 - fract(stratum)) * (1.0 - joint) * (0.76 - 0.95 * detail);
       terrainSlope.y = (cap * 0.74 + groove) * closeWall;
       if (detail > 0.0) {
         // Chip the corners of the same stones that define the joints. Fade
         // the smaller facets before the bevels fall below a pixel.
         float corner = border.y + 1.7 * border.x + 0.26 * (stone.y - 0.5);
         float chip = 1.0 - smoothstep(0.09,0.27,corner);
         vec2 bevel = 1.0 - smoothstep(vec2(0.026),vec2(0.096,0.146) + 0.075 * stone.zy,border);
         vec2 facet = (fract(seam) - 0.5) * (vec2(0.55,0.93) * bevel + 0.44 * chip);
         facet += 0.23 * (stone.xy - 0.5);
         facet *= detail * (1.0 - cap) * (0.25 + 0.75 * joint);
         stoneFace *= 1.0 + detail * (0.35 * (stone.z - 0.5) - 0.085 * chip);
         crown += detail * (0.38 * lip + 0.75 * (fleck - 0.435));
         terrainSlope.y += facet.y * 1.57 + cap * detail * (0.18 - lip + noise);
         // Follow the same wall tangent used to project vBank.z.
         vec3 face = vNormal * mat3(viewMatrix);
         if (ledgeRock) {
           // Edge facets on either side of the joint catch opposite light.
           float split = 1.0 - smoothstep(0.005,0.05 + aa,border.x);
           float edge = 1.0 - smoothstep(0.0,0.054 + 0.036 * stone.z,ledge.x);
           float block = (0.93 + 0.07 * joint) * (1.0 - 0.13 * split);
           stoneFace *= mix(vec3(1.0), vec3(0.83,0.92,1.14) * block,detail);
           stoneFace *= 1.0 + edge * 0.65 * detail;
           facet.x = (facet.x + (fract(seam.x) - 0.5) * 0.34 * detail) * (1.0 - 0.15 * bevel.x);
           terrainSlope.y += edge * (1.14 + 0.39 * stone.y) * detail;
         }
         terrainSlope.xz = vec2(-face.z,face.x) * facet.x;
       }
       if (meadow && detail > 0.0) {
         stoneFace *= 1.0 + detail * (stone.y * 0.52 - 0.27);
         float root = 1.0 - smoothstep(0.018,0.21,below + (0.5 - vein) * 0.51);
         float cover = moss * root;
         stoneFace *= vec3(1.0) - vec3(0.55,0.43,0.56) * cover;
         stoneFace += vec3(0.022,0.036,0.005) * cover;
         soil *= mix(vec3(1.0),vec3(0.46,0.49,0.38),moss * smoothstep(0.016,0.09,ledge.x));
         crown += tips * 0.49;
       }
       stoneFace = mix(stoneFace,soil * crown,cap * closeWall);
     }
     diffuseColor.rgb = mix(stoneFace, vec3(0.066, 0.094, 0.072), wet * 0.58);
   } else {
     float d = vBank.x * ${(WORLD_HEX_RADIUS * Math.sqrt(3)) / 2};
     float curve = d + 0.34 * (noise - 0.5) + 0.13 * (fleck - 0.5);
     float wet = 1.0 - smoothstep(0.08, 0.52, curve);
     float wash = 1.0 - smoothstep(0.02, 0.23, curve);
     vec3 base = diffuseColor.rgb;
     float snow = smoothstep(0.32, 0.52, base.b);
     vec3 sand = mix(vec3(0.486, 0.344, 0.185), vec3(0.36, 0.47, 0.63), snow);
     base = mix(base, sand, wet * 0.86);
     base *= 1.0 - wash * 0.32 + 0.32 * wet * (fleck - 0.5);
     float edge = 1.0 - smoothstep(0.014, 0.065, abs(d - 0.126 + (noise - 0.5) * 0.075));
     base += vec3(0.13, 0.102, 0.06) * edge;
     if (snow > 0.0) {
       float powder = smoothstep(0.025, 0.19, curve + 0.08 * (fleck - 0.5));
       vec3 drift = vec3(0.68, 0.79, 0.90) * (0.85 + 0.3 * fleck);
       base = mix(base, drift, powder * wet * snow);
       if (worldSurfaceClose && vTerrainSurface.z < 0.99) {
         // The same exposed stones run around all six orientations of the quay.
         float block = vBank.z * 1.86 + (noise - 0.5) * 0.17;
         float aa = max(0.006, fwidth(block) * 0.52);
         float seam = abs(fract(block) - 0.5);
         float gap = smoothstep(0.026 - aa, 0.056 + aa, seam);
         float tone = bankSeed(vec2(floor(block + 0.5), 1.0)).x;
         vec3 cap = mix(vec3(0.19,0.17,0.16), vec3(0.39,0.36,0.33), tone);
         cap *= (0.58 + 0.42 * gap) * (0.86 + fleck * 0.28);
         base = mix(base, cap, (1.0 - powder) * snow * (1.0 - smoothstep(0.08,0.37,aa)));
       }
     }
     if (worldSurfaceClose && snow < 1.0) {
       float patchiness = (1.0 - smoothstep(0.05, 0.69, d)) * smoothstep(0.19, 0.66, noise) * (1.0 - snow);
       base = beachPebbles(base, point * 3.25, patchiness * 0.82);
       base = beachPebbles(base, point * 10.9, patchiness * 0.68);
     }
     diffuseColor.rgb = base;
   }
 }`;

const meadowDetail = `
 ${groundSamples}
 // Individual marks vanish once a pixel spans a few centimetres.
 float fineGround = 1.0 - smoothstep(0.012,0.053,footprint);
 float sun = smoothstep(0.28, 0.60, field + (grain - 0.435) * 0.48);
 vec3 base = diffuseColor.rgb;
 if (base.b > 0.40 && base.g > 0.42) {
   ${snowTint}
   diffuseColor.rgb *= snowTone;
 } else if (base.r > base.g * 1.04 && base.b < 0.44) {
   // Long ridges follow one world-space wind. A change in elevation
   // breaks their phase without seams across a level plain.
   vec2 wind = worldHigh ? vec2(0.036,0.99935) : vec2(0.39,0.921);
   vec3 drift = worldHigh ? vec3(10.5,10.2,4.24) : vec3(17.5,13.0,7.5);
   float phase = dot(vec3(dot(ground, wind), field, grain), drift);
   phase += worldHigh ? detail * 0.52 + 4.4 * vBank.y : detail * 1.3;
   float crest = sin(phase);
   float strength = closeGround * smoothstep(0.27,0.62,grain + detail * 0.28);
   if (worldHigh) {
     sun = mix(sun, 0.61, 0.48);
     // Keep the sheltered troughs broad and sharpen the sunlit crests.
     strength = closeGround * (0.075 + strength * (0.94 - 0.54 * sun));
     crest += 0.35 * (crest * crest - 0.5);
     detail *= 0.48;
   }
   groundResponse.y = 0.70 + 0.30 * sun;
   terrainSlope.xz = wind * (strength * cos(phase) * (0.16 + 0.08 * crest));
   diffuseColor.rgb *= mix(vec3(0.79,0.54,0.48),vec3(1.36,1.18,0.98),sun);
   diffuseColor.rgb *= 1.0 + detail * 0.64 + strength * (0.17 * crest + 0.1 * crest * crest - 0.05);
   // A narrow line of wind-scoured sand catches light on broken crests.
   float glint = smoothstep(0.59,0.73,flecks + crest * 0.067) * closeGround;
   if (worldHigh) {
     float ridge = 0.24 + 0.49 * smoothstep(0.19,0.7,grain + detail * 0.23 + crest * strength * 0.12);
     diffuseColor.rgb *= vec3(1.05,0.93,0.84);
     groundAccent = (ridge - 0.775 + 0.245 * strength * crest) * closeGround;
   }
   diffuseColor.rgb += vec3(0.183,0.132,0.084) * glint;
   if (fineGround > 0.0) {
     // Scattered stone chips show the dark edge and pale crown of each fleck.
     vec2 grid = mat2(0.91, -0.41, 0.41, 0.91) * ground * 10.1;
     vec3 seed = bankSeed(floor(grid));
     vec2 chip = fract(grid) - 0.5 + (seed.xy - 0.5) * 0.49;
     float aa = max(0.016, footprint * 4.7);
     float shape = length(chip) + abs(dot(seed.xz - 0.5, chip));
     float radius = 0.043 + 0.146 * seed.y;
     float layer = 1.0 - smoothstep(radius - aa, radius + aa, shape);
     float gravel = smoothstep(0.51, 0.77, grain + detail * 0.58 + (seed.z - 0.5) * 0.46);
     float light = smoothstep(-aa,0.04+aa,chip.y + 0.4*chip.x);
     vec3 grit = mix(vec3(0.41,0.30,0.26),vec3(1.37,1.42,1.56),light);
     diffuseColor.rgb *= mix(vec3(1.0), grit, layer * gravel * fineGround);
   }
 } else if (base.g > base.r && base.g > base.b * 1.3) {
   // Cool mossy hollows broken by warmer mats of straw and small leaf tips.
   groundResponse.x = 0.45 + 0.55 * sun;
   vec3 tint = mix(vec3(0.54,0.74,0.87),vec3(1.41,1.24,0.69),sun);
   vec2 tuftUv = vec2(ground.x + 0.45 * ground.y, ground.y) * vec2(2.4,0.89);
   float tufts = texture2D(worldTerrainSurface, tuftUv).r;
   float moss = smoothstep(0.41,0.56,grain + detail * 0.6);
   float blades = smoothstep(0.50,0.69,tufts + detail * 0.4) * closeGround;
   if (worldHigh) {
     float tips = smoothstep(0.31,0.59,grain + detail * 0.48 + (tufts - 0.435) * 0.34);
     // Only some clusters of blades catch the full sun. Break the broad
     // patches with the same grain that shapes the moss and leaf tips.
     float glade = smoothstep(0.50,0.636,field + (grain - 0.435) * 0.48 + detail * 0.26);
     groundAccent = (0.20 * tips + 1.18 * glade - 0.98) * closeGround;
     tint *= 1.0 + closeGround * mix(vec3(-0.29,-0.11,0.02),vec3(0.02,0.02,-0.07),tips);
   }
   tint *= mix(vec3(0.92,0.93,0.97),vec3(1.18,1.11,0.96),moss);
   diffuseColor.rgb *= tint * (1.0 + detail * 0.72 + blades * 0.55);
   // Two-tone leaf strokes taper to a sunlit tip in the short grass.
   if (fineGround > 0.0) {
     vec2 spacing = worldHigh ? vec2(7.04,4.51) : vec2(10.2,6.4);
     vec2 grid = mat2(0.96, -0.28, 0.28, 0.96) * ground * spacing;
     vec3 seed = bankSeed(floor(grid));
     vec2 leaf = fract(grid) - 0.5 + (seed.xy - 0.5) * 0.40;
     leaf.x += leaf.y * (seed.z - 0.5) * 1.82;
     float aa = max(0.015, footprint * 3.46);
     float shape = abs(leaf.x) + 1.05 * leaf.y * leaf.y;
     float mask;
     float tips = smoothstep(-0.18,0.08,leaf.y);
     float cover = smoothstep(0.37,0.64,grain + detail * 0.63 +
       (tufts - 0.43) * 0.32 + (seed.y - 0.5) * 0.18);
     vec3 straw;
     if (worldHigh) {
       // Pair each shoot with a shorter blade from the same root.
       float offset = leaf.y + (seed.x - 0.5) * 0.18;
       float side = abs(leaf.x + 0.147 + leaf.y * 0.29) + offset * offset * 1.14;
       float fan = min(shape * 0.76,side + 0.009);
       mask = 1.0 - smoothstep(0.026 - aa,0.064 + aa,fan);
       straw = mix(vec3(0.18,0.43,0.36),vec3(2.73,2.12,1.34),tips);
     } else {
       mask = 1.0 - smoothstep(0.036 - aa, 0.069 + aa, shape);
       straw = mix(vec3(0.39,0.47,0.34),vec3(3.83,2.57,1.73),tips);
     }
     diffuseColor.rgb *= mix(vec3(1.0), straw, cover * mask * fineGround);
   }
 } else {
   diffuseColor.rgb *= 1.0 + detail * 0.43;
 }
 // Opposite hex sides share a projected axis. Test only the outward
 // direction at this pixel so an interior triangle never acquires a rim.
 if (worldHigh && closeGround > 0.0 && vTransition.b > vTransition.a + 0.002 && vTransition.b < 0.5) {
   vec2 local = (vTransition.rg * 255.0 - 128.0) / 126.0;
   vec3 axis = vec3(local.y,local.x + 0.5*local.y,local.x - 0.5*local.y);
   int mask = int(vTransition.b * 255.0 + 0.5);
   ivec3 bits = ivec3(axis.x > 0.0 ? 1 : 2,axis.y > 0.0 ? 4 : 32,axis.z > 0.0 ? 8 : 16);
   float rubble = 0.0;
   if (worldGroundContacts && vTransition.a > 0.002) {
     // A low shelf catches less sky beside a taller neighbour. Keep the
     // darkening on the lower hex and fade it into the ends of the step.
     int feet = int(vTransition.a * 255.0 + 0.5);
     vec3 walls = mix(vec3(0.0),abs(axis),notEqual(bits & ivec3(feet),ivec3(0)));
     vec3 clear = abs(axis) - walls;
     float end = 1.0 - smoothstep(0.88,1.0,max(clear.x,max(clear.y,clear.z)));
     float reach = 0.16 + 0.11 * smoothstep(0.33,0.61,grain + detail * 0.58);
     float occlusion = smoothstep(1.0 - reach,1.0,max(walls.x,max(walls.y,walls.z)));
     rubble = end * closeGround * smoothstep(0.72,0.96,max(walls.x,max(walls.y,walls.z)));
     diffuseColor.rgb *= 1.0 - vec3(0.61,0.53,0.41) * (occlusion * closeGround * end);
   }
   vec3 sides = mix(vec3(0.0),abs(axis),notEqual(bits & ivec3(mask),ivec3(0)));
   float edge = max(sides.x,max(sides.y,sides.z));
   if (edge > 0.73) {
     float d = (1.0 - edge) * ${(WORLD_HEX_RADIUS * Math.sqrt(3)) / 2};
     float broken = smoothstep(0.28,0.61,flecks + (grain - 0.435) * 0.67);
     float width = 0.026 + 0.138 * broken;
     // Taper at a shared level edge, even if its neighbour carries shore data.
     vec3 level = abs(axis) - sides;
     float end = 1.0 - smoothstep(0.96,1.0,max(level.x,max(level.y,level.z)));
     float rim = end * closeGround * (1.0 - smoothstep(0.006,width + footprint,d));
     // Erode the brighter rim in patches. Loose chips and exposed earth
     // share the ground footprint so they fade before the bank is subpixel.
     float shelf = end * closeGround * (1.0 - smoothstep(0.08,0.46,d));
     float worn = shelf * (1.0 - broken);
     rim *= 0.28 + 0.72 * broken;
     vec3 earth = mix(vec3(0.18,0.108,0.048),vec3(0.36,0.185,0.065),groundResponse.y);
     diffuseColor.rgb = mix(diffuseColor.rgb,earth,worn * mix(0.18,0.76,groundResponse.y));
     rubble = max(rubble,shelf);
     vec3 face = sign(axis) * smoothstep(edge-0.032,edge,sides);
     vec2 outward = vec2(0.866*(face.y+face.z),face.x+0.5*(face.y-face.z));
     // Sand rounds off the lip. Only direct sun catches its broken edge.
     terrainSlope.xz += outward * (rim * mix(0.39,0.17,groundResponse.y));
     diffuseColor.rgb *= 1.0 + rim * (0.39 + 0.74 * broken);
     if (groundResponse.y > 0.0) {
       float lip = 1.0 - smoothstep(0.0,0.024 + footprint,d);
       groundAccent += rim * lip * (0.32 + broken * 1.27);
     }
   }
   if (rubble > 0.0) {
     vec2 grid = mat2(0.8,-0.6,0.6,0.8) * ground * 3.0;
     vec3 gravel = groundPebbles(diffuseColor.rgb,grid,0.56 + 0.54 * (grain - 0.435),max(0.012,1.9 * footprint));
     diffuseColor.rgb = mix(diffuseColor.rgb,gravel,rubble);
   }
 }`;

/** Resolve the scene grain lazily so structures and ground share one texture. */
export const bindWorldGrain = (material: MeshStandardMaterial) => {
  const render = material.onBeforeRender;
  const uniforms = {
    worldTerrainSurface: { value: null as Texture | null },
    worldTerrainDetail: { value: 0 },
    worldSurfaceClose: { value: false },
    worldHigh: { value: false },
    worldGroundContacts: { value: true },
  };
  material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
    render.call(material, renderer, scene, camera, geometry, object, group);
    const state = surfaces.get(scene);
    state?.load();
    uniforms.worldGroundContacts.value = state?.contacts?.() ?? true;
    uniforms.worldHigh.value = state?.high?.() ?? false;
    uniforms.worldSurfaceClose.value = state?.detailed?.() ?? true;
    uniforms.worldTerrainSurface.value = state?.texture ?? null;
    uniforms.worldTerrainDetail.value = state?.texture ? 1 : 0;
  };
  return uniforms;
};
