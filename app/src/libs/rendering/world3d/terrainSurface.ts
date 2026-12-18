import {
  type MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  type Scene,
  type Texture,
} from "three";
import type { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import reference from "@/libs/rendering/world3d/terrainSurface.json";
import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";

const surfaces = new WeakMap<Scene, SurfaceState>();

/** Load one shared numerical grain on demand; plain colours remain a usable fallback. */
export const createWorldTerrainSurface = (options: {
  scene: Scene;
  detailed?: () => boolean;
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
    detailed: options.detailed,
    load: () => {
      if (disposed || lease || pending || performance.now() < retryAt) return;
      const held = acquireModelTexture(reference);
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
    lease?.release();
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
    shade,
  }: { roads?: boolean; shade?: ReturnType<typeof createFoundationShade> } = {},
) => {
  const before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  const uniforms = {
    ...bindWorldGrain(material),
    ...(shade && {
      foundationShade: { value: shade.texture },
      foundationBounds: { value: shade.bounds },
    }),
  };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vTerrainSurface;
        ${roads ? "attribute float paving; varying float vPaving;" : "attribute float bank; attribute vec4 transition; varying vec2 vBank; varying vec4 vTransition;"}
        ${shade ? "uniform vec4 foundationBounds; varying vec2 vFoundationUv;" : ""}
        ${shader.vertexShader}`.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
       ${roads ? "vPaving = paving;" : "vTransition = transition; vBank = vec2(bank, transformed.y);"}
       ${shade ? "vFoundationUv = (transformed.xz - foundationBounds.xy) * foundationBounds.zw;" : ""}
       vTerrainSurface = vec3((modelMatrix * vec4(transformed, 1.0)).xz, abs(normal.y));`,
    );
    shader.fragmentShader = `
      varying vec3 vTerrainSurface;
      uniform sampler2D worldTerrainSurface;
      uniform float worldTerrainDetail;
      uniform bool worldSurfaceClose;
      ${roads ? "varying float vPaving;" : "varying vec2 vBank; varying vec4 vTransition;"}
      ${shade ? "uniform sampler2D foundationShade; varying vec2 vFoundationUv;" : ""}
      ${roads ? "" : bankFunctions}
      ${shader.fragmentShader}`
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
       if (worldTerrainDetail > 0.0 && vTerrainSurface.z > 0.8) {
         float grain = texture2D(worldTerrainSurface, vTerrainSurface.xy / 8.0).r;
         diffuseColor.rgb *= 0.76 + grain * 0.48;
         if (worldSurfaceClose) {
           vec2 ground = vTerrainSurface.xy;
           ${roads ? pavingDetail : meadowDetail}
         }
       }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
       ${roads ? "" : bankDetail}
       ${shade ? "diffuseColor.rgb *= 1.0 - texture2D(foundationShade, vFoundationUv).r;" : ""}`,
      );
  };
  material.customProgramCacheKey = () =>
    `${key}/world-terrain-surface-v2/${roads}/${!!shade}`;
};

type SurfaceState = {
  detailed?: () => boolean;
  texture: Texture | null;
  load: () => void;
};

// Stagger the courses in world space so the seams continue across cell boundaries.
// Filter the bevel and fade the joints out as individual stones approach pixel size.
const pavingDetail = `
 if (vPaving > 0.5) {
   vec2 along = mat2(0.866, -0.5, 0.5, 0.866) * ground;
   vec2 grid = along / vec2(0.66, 0.39) + (grain - 0.5) * vec2(0.13,0.08);
   vec2 footprint = fwidth(grid);
   grid.x += mod(floor(grid.y), 2.0) * 0.5;
   vec3 seed = fract(floor(grid).xyx * vec3(0.1031, 0.1030, 0.0973));
   seed += dot(seed, seed.yzx + 33.33);
   float stone = fract((seed.x + seed.y) * seed.z);
   vec2 edge = abs(fract(grid) - 0.5);
   vec2 rim = (0.50 - edge) * vec2(0.66, 0.39);
   float joint = min(rim.x, rim.y) - max(edge.x + edge.y - 0.91, 0.0) * 0.16;
   float aa = max(0.002, 0.35 * max(footprint.x, footprint.y));
   float grout = smoothstep(0.007 - aa, 0.007 + aa, joint);
   float lip = 1.0 - smoothstep(0.012, 0.026 + aa, joint);
   float closeUp = 1.0 - smoothstep(0.10,0.36,max(footprint.x, footprint.y));
   vec3 colour = mix(vec3(0.54,0.49,0.38),vec3(0.85 + 0.23 * stone + lip * 0.09),grout);
   diffuseColor.rgb *= mix(vec3(0.96), colour, closeUp);
 }`;

// Scatter two sizes of faceted pebbles in world space and fade them below pixel size.
const bankFunctions = `
vec3 bankSeed(vec2 cell) {
  vec3 p = fract(cell.xyx * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

vec3 beachPebbles(vec3 base, vec2 st, float abundance) {
  vec2 grid = mat2(0.8, -0.6, 0.6, 0.8) * st;
  vec3 pick = bankSeed(floor(grid));
  vec2 p = fract(grid) - 0.5 + (pick.xy - 0.5) * 0.46;
  p.y = p.y * 1.35 + (pick.z - 0.5) * p.x;
  vec2 f = abs(p);
  float aa = max(0.012, 0.5 * max(fwidth(grid.x), fwidth(grid.y)));
  float mask = smoothstep(pick.x, pick.x + 0.12, abundance) * (1.0 - smoothstep(0.12, 0.52, aa));
  float radius = 0.09 + 0.14 * pick.y;
  float d = max(max(f.x, f.y), 0.72 * f.x + 0.76 * f.y) - radius;
  float contact = 1.0 - smoothstep(0.02, 0.09 + aa, length(p - vec2(0.025, 0.045)) - radius);
  float stone = 1.0 - smoothstep(-aa, aa, d);
  float light = 1.0 - smoothstep(-0.02 - aa, 0.03 + aa, p.y + 0.34 * p.x);
  vec3 tint = mix(vec3(0.21, 0.165, 0.103), vec3(0.57, 0.47, 0.31), pick.z);
  tint *= 0.68 + light * 0.59;
  return mix(base * (1.0 - contact * 0.45 * mask), tint, stone * mask);
}`;

// The transition tint is premultiplied. Keep the blend narrow and break it up with the scene grain.
const bankDetail = `
 if (vTransition.a > 0.5 && vTerrainSurface.z > 0.8) {
   float mottling = worldTerrainDetail > 0.0 ? texture2D(worldTerrainSurface, vTerrainSurface.xy / 2.5).r : 0.5;
   float fade = 1.0 - smoothstep(0.8, 1.0, vTransition.a);
   float t = smoothstep(0.54, 1.0, vTransition.a + (mottling - 0.5) * 0.42 * fade);
   diffuseColor.rgb = mix(diffuseColor.rgb, vTransition.rgb / vTransition.a * (0.84 + 0.32 * mottling), t);
 }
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
     vec2 rock = vec2(dot(point, vec2(1.0, 0.07)), height * 1.65);
     float vein = worldTerrainDetail > 0.0 ? texture2D(worldTerrainSurface, rock / 2.1).r : 0.5;
     float stratum = height * 5.4 + (noise - 0.5) * 0.72 + vein * 0.53;
     vec2 seam = vec2(rock.x * 2.7 + floor(stratum) * 1.71 + vein * 0.46, stratum);
     vec3 stone = bankSeed(floor(seam));
     vec2 border = 0.5 - abs(fract(seam) - 0.5);
     float joint = smoothstep(0.0, 0.078, min(border.x, border.y));
     vec3 shale = mix(vec3(0.107, 0.078, 0.047), vec3(0.31, 0.235, 0.14), stone.x * 0.37 + vein * 0.63);
     float wet = 1.0 - smoothstep(-0.19, -0.095, height + 0.075 * (noise - 0.5));
     diffuseColor.rgb = mix(shale, vec3(0.066, 0.094, 0.072), wet * 0.58) * (0.76 + 0.24 * joint) * (0.84 + 0.32 * fleck);
   } else {
     float d = vBank.x * ${(WORLD_HEX_RADIUS * Math.sqrt(3)) / 2};
     float curve = d + 0.34 * (noise - 0.5) + 0.13 * (fleck - 0.5);
     float wet = 1.0 - smoothstep(0.08, 0.52, curve);
     float wash = 1.0 - smoothstep(0.02, 0.23, curve);
     vec3 base = diffuseColor.rgb;
     float snow = smoothstep(0.36, 0.54, base.b);
     vec3 sand = mix(vec3(0.486, 0.344, 0.185), vec3(0.41, 0.55, 0.56), snow);
     base = mix(base, sand, wet * 0.86);
     base *= 1.0 - wash * 0.32 + 0.32 * wet * (fleck - 0.5);
     float edge = 1.0 - smoothstep(0.014, 0.065, abs(d - 0.126 + (noise - 0.5) * 0.075));
     base += vec3(0.13, 0.102, 0.06) * edge;
     if (worldSurfaceClose) {
       float patchiness = (1.0 - smoothstep(0.05, 0.69, d)) * smoothstep(0.19, 0.66, noise) * (1.0 - snow);
       base = beachPebbles(base, point * 3.25, patchiness * 0.82);
       base = beachPebbles(base, point * 10.9, patchiness * 0.68);
     }
     diffuseColor.rgb = base;
   }
 }`;

const meadowDetail = `
 float grass = smoothstep(0.025,0.13,diffuseColor.g - diffuseColor.r * 0.9);
 float speckle = texture2D(worldTerrainSurface, ground / 1.58).r - 0.5;
 float meadow = texture2D(worldTerrainSurface, ground / 23.0).r;
 vec3 tint = mix(vec3(0.70,0.83,0.93),vec3(1.13,1.04,0.84),smoothstep(0.22,0.76,meadow));
 diffuseColor.rgb *= mix(vec3(1.0), tint, grass) * (1.0 + speckle * 0.68);`;

/** Resolve the scene grain lazily so structures and ground share one texture. */
export const bindWorldGrain = (material: MeshStandardMaterial) => {
  const render = material.onBeforeRender;
  const uniforms = {
    worldTerrainSurface: { value: null as Texture | null },
    worldTerrainDetail: { value: 0 },
    worldSurfaceClose: { value: false },
  };
  material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
    render.call(material, renderer, scene, camera, geometry, object, group);
    const state = surfaces.get(scene);
    state?.load();
    uniforms.worldSurfaceClose.value = state?.detailed?.() ?? true;
    uniforms.worldTerrainSurface.value = state?.texture ?? null;
    uniforms.worldTerrainDetail.value = state?.texture ? 1 : 0;
  };
  return uniforms;
};
