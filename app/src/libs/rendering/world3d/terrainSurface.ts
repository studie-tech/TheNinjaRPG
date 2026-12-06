import {
  type MeshStandardMaterial,
  NoColorSpace,
  RepeatWrapping,
  type Scene,
  type Texture,
} from "three";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import reference from "@/libs/rendering/world3d/terrainSurface.json";

const surfaces = new WeakMap<Scene, SurfaceState>();

/** Load one shared numerical grain only when a scene draws land; plain colours remain a usable fallback. */
export const createWorldTerrainSurface = (options: {
  scene: Scene;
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
export const configureWorldTerrainSurface = (material: MeshStandardMaterial) => {
  const before = material.onBeforeCompile,
    render = material.onBeforeRender,
    key = material.customProgramCacheKey();
  const uniforms = {
    worldTerrainSurface: { value: null as Texture | null },
    worldTerrainDetail: { value: 0 },
  };
  material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
    render.call(material, renderer, scene, camera, geometry, object, group);
    const state = surfaces.get(scene);
    state?.load();
    uniforms.worldTerrainSurface.value = state?.texture ?? null;
    uniforms.worldTerrainDetail.value = state?.texture ? 1 : 0;
  };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      `varying vec3 vTerrainSurface;\n${shader.vertexShader}`.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
       vTerrainSurface = vec3((modelMatrix * vec4(transformed, 1.0)).xz, abs(normal.y));`,
      );
    shader.fragmentShader = `
      varying vec3 vTerrainSurface;
      uniform sampler2D worldTerrainSurface;
      uniform float worldTerrainDetail;
      ${shader.fragmentShader}`.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
       if (worldTerrainDetail > 0.0 && vTerrainSurface.z > 0.8) {
         float grain = texture2D(worldTerrainSurface, vTerrainSurface.xy / 8.0).r;
         diffuseColor.rgb *= 0.76 + grain * 0.48;
       }`,
    );
  };
  material.customProgramCacheKey = () => `${key}/world-terrain-surface-v1`;
};

type SurfaceState = { texture: Texture | null; load: () => void };
