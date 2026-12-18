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

const surfaces = new WeakMap<Scene, SurfaceState>();

/** Load one shared numerical grain only when a scene draws land; plain colours remain a usable fallback. */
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

/** Shade upward land from fixed world coordinates, retaining authored colours, cliffs and cell geometry. */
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
        ${roads ? "attribute float paving; varying float vPaving;" : ""}
        ${shade ? "uniform vec4 foundationBounds; varying vec2 vFoundationUv;" : ""}
        ${shader.vertexShader}`.replace(
      "#include <worldpos_vertex>",
      `#include <worldpos_vertex>
       ${roads ? "vPaving = paving;" : ""}
       ${shade ? "vFoundationUv = (transformed.xz - foundationBounds.xy) * foundationBounds.zw;" : ""}
       vTerrainSurface = vec3((modelMatrix * vec4(transformed, 1.0)).xz, abs(normal.y));`,
    );
    shader.fragmentShader = `
      varying vec3 vTerrainSurface;
      uniform sampler2D worldTerrainSurface;
      uniform float worldTerrainDetail;
      uniform bool worldSurfaceClose;
      ${roads ? "varying float vPaving;" : ""}
      ${shade ? "uniform sampler2D foundationShade; varying vec2 vFoundationUv;" : ""}
      ${shader.fragmentShader}`.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       if (worldTerrainDetail > 0.0 && vTerrainSurface.z > 0.8) {
         float grain = texture2D(worldTerrainSurface, vTerrainSurface.xy / 8.0).r;
         diffuseColor.rgb *= 0.76 + grain * 0.48;
         if (worldSurfaceClose) {
           vec2 ground = vTerrainSurface.xy;
           ${roads ? pavingDetail : meadowDetail}
         }
       }
       ${shade ? "diffuseColor.rgb *= 1.0 - texture2D(foundationShade, vFoundationUv).r;" : ""}`,
    );
  };
  material.customProgramCacheKey = () =>
    `${key}/world-terrain-surface-v1/${roads}/${!!shade}`;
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
