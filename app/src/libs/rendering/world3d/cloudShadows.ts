import type { Material, Object3D, Scene, Texture } from "three";
import { Mesh, MeshStandardMaterial, RepeatWrapping, Vector2, Vector4 } from "three";
import type { GameFrame } from "@/libs/rendering/runtime";
import mask from "@/libs/rendering/world3d/cloudMask.json";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import type { worldSunlight } from "@/libs/rendering/worldSunlight";

const skies = new WeakMap<Scene, CloudState>();
const clear = { texture: null, motion: new Vector4(), slope: new Vector2() };

/** Scene-owned cloud motion shares one immutable mask without another geometry or shadow-map pass. */
export const createWorldCloudShadows3d = (options: {
  scene: Scene;
  signal: AbortSignal;
  invalidate: () => void;
  onError?: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  const state: CloudState = {
    texture: null,
    motion: new Vector4(0, 0, 0, 1 / 128),
    slope: new Vector2(),
  };
  skies.set(options.scene, state);
  let lease: ReturnType<typeof acquireModelTexture> | undefined;
  let pending: Promise<void> | undefined;
  let disposed = false,
    missing = false,
    retryAt = 0,
    strength = 0;
  const load = () => {
    if (lease || pending || disposed || performance.now() < retryAt) return;
    const held = acquireModelTexture(mask);
    lease = held;
    pending = held.resource
      .then((source) => {
        if (disposed) return;
        const texture = source.clone();
        texture.wrapS = texture.wrapT = RepeatWrapping;
        texture.needsUpdate = true;
        state.texture = texture;
        state.motion.z = strength;
        missing = false;
        options.invalidate();
      })
      .catch((error: unknown) => {
        if (disposed) return;
        held.release();
        lease = undefined;
        missing = true;
        retryAt = performance.now() + 30000;
        options.onError?.(error);
        options.invalidate();
      })
      .finally(() => {
        pending = undefined;
      });
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (skies.get(options.scene) === state) skies.delete(options.scene);
    state.texture?.dispose();
    lease?.release(options.signal.aborted ? "cancelQueued" : undefined);
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    dispose,
    ready: () => pending ?? Promise.resolve(),
    get missingAssets() {
      return missing ? 1 : 0;
    },
    /** Project one drifting cloud bank through physical height, including roofs and posed characters. */
    update: (
      frame: GameFrame,
      amount: number,
      sun: ReturnType<typeof worldSunlight>,
    ) => {
      if (disposed) return;
      strength = Math.max(0, Math.min(1, amount * sun.day));
      state.slope.set(sun.x / Math.max(0.2, sun.z), -sun.y / Math.max(0.2, sun.z));
      // Both texture octaves meet after four/even tile periods, without an unbounded Float32 clock.
      const seconds = (((frame.now % 1280000) + 1280000) % 1280000) / 1000;
      state.motion.set(
        (64 * state.slope.x - seconds * 0.4) / 128,
        (64 * state.slope.y - seconds * 0.2) / 128,
        state.texture ? strength : 0,
        1 / 128,
      );
      if (strength > 0) load();
    },
  };
};

/**
 * Extend final instance materials after batching/skinning. Templates stay untouched, and
 * each draw reads its scene's sky so shared geometry cannot leak weather into a portrait.
 */
export const configureWorldCloudMaterials = (
  root: Object3D,
  configure?: (material: MeshStandardMaterial) => void,
) => {
  const materials = new Map<Material, Material>();
  const prepare = (source: Material) => {
    if (!(source instanceof MeshStandardMaterial)) return source;
    const existing = materials.get(source);
    if (existing) return existing;
    const material = source.clone();
    const before = source.onBeforeCompile,
      render = source.onBeforeRender;
    const key = source.customProgramCacheKey();
    const uniforms = {
      worldCloudMask: { value: null as Texture | null },
      worldCloudMotion: { value: new Vector4() },
      worldCloudSlope: { value: new Vector2() },
    };
    material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
      render.call(material, renderer, scene, camera, geometry, object, group);
      const state = skies.get(scene) ?? clear;
      uniforms.worldCloudMask.value = state.texture;
      uniforms.worldCloudMotion.value.copy(state.motion);
      uniforms.worldCloudSlope.value.copy(state.slope);
    };
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader =
        `varying vec3 vWorldCloudPosition;\n${shader.vertexShader}`.replace(
          "#include <worldpos_vertex>",
          `#include <worldpos_vertex>
          vec4 cloudPosition = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            cloudPosition = batchingMatrix * cloudPosition;
          #endif
          #ifdef USE_INSTANCING
            cloudPosition = instanceMatrix * cloudPosition;
          #endif
          vWorldCloudPosition = (modelMatrix * cloudPosition).xyz;`,
        );
      shader.fragmentShader = `${fragment}\n${shader.fragmentShader}`.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
         #define WORLD_CLOUD_LIGHT
         float cloudLight = worldCloudLight();
         reflectedLight.directDiffuse *= cloudLight;
         reflectedLight.directSpecular *= cloudLight;`,
      );
    };
    material.customProgramCacheKey = () => `${key}/world-cloud-lighting-v1`;
    configure?.(material);
    materials.set(source, material);
    return material;
  };
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    object.material = Array.isArray(object.material)
      ? object.material.map(prepare)
      : prepare(object.material);
  });
  return () => {
    for (const material of materials.values()) material.dispose();
  };
};

const fragment = `
  varying vec3 vWorldCloudPosition;
  uniform sampler2D worldCloudMask;
  uniform vec4 worldCloudMotion;
  uniform vec2 worldCloudSlope;
  float worldCloudLight() {
    if (worldCloudMotion.z <= 0.0) return 1.0;
    vec2 uv = (vWorldCloudPosition.xz - vWorldCloudPosition.y * worldCloudSlope)
      * worldCloudMotion.w + worldCloudMotion.xy;
    float bank = texture2D(worldCloudMask, uv).r;
    float broad = texture2D(worldCloudMask, uv * 0.5 + vec2(0.31, 0.67)).r;
    return 1.0 - smoothstep(0.35, 0.68, bank * 0.7 + broad * 0.3)
      * worldCloudMotion.z * 0.55;
  }
`;

type CloudState = { texture: Texture | null; motion: Vector4; slope: Vector2 };
