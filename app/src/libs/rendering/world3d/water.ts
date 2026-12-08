import type { BufferGeometry, Camera, Scene } from "three";
import {
  Frustum,
  Matrix4,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  Vector4,
} from "three";
import type { GameFrame } from "@/libs/rendering/runtime";

const waters = new WeakMap<Scene, WaterState>();
const still = new Vector4(0, 0, 0, 0);

/** Water shares the scene weather clock; no texture, extra draw or independent timer is needed. */
export const createWorldWater3d = (options: {
  scene: Scene;
  signal: AbortSignal;
  invalidate: () => void;
}) => {
  options.signal.throwIfAborted();
  const state: WaterState = {
    motion: new Vector4(0, 0, 0, 0),
    users: new Set(),
    invalidate: options.invalidate,
  };
  waters.set(options.scene, state);
  const clip = new Frustum(),
    projection = new Matrix4();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (waters.get(options.scene) === state) waters.delete(options.scene);
    state.motion.set(0, 0, 0, 0);
    state.users.clear();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    dispose,
    isMoving: () => {
      if (disposed || !state.motion.w) return false;
      if (state.camera && state.users.size)
        clip.setFromProjectionMatrix(
          projection.multiplyMatrices(
            state.camera.projectionMatrix,
            state.camera.matrixWorldInverse,
          ),
        );
      for (const mesh of state.users) {
        let object: Object3D | null = mesh;
        while (object?.visible && object !== options.scene) object = object.parent;
        if (
          object === options.scene &&
          object.visible &&
          (!state.camera || clip.intersectsObject(mesh))
        )
          return true;
      }
      return false;
    },
    /** A bounded, periodic clock keeps distant water stable without Float32 time drift. */
    update: (
      frame: GameFrame,
      enabled: boolean,
      rain: number,
      storm: number,
      camera?: Camera,
    ) => {
      if (disposed) return;
      state.camera = camera;
      state.motion.set(
        (((frame.now % 64000) + 64000) % 64000) / 1000,
        0.6 + Math.max(0, Math.min(1, storm)) * 0.4,
        Math.max(0, Math.min(1, rain)),
        enabled && !frame.reducedMotion ? 1 : 0,
      );
    },
  };
};

/**
 * Perturb the lit surface normal rather than the geometry: shoreline contacts, elevated
 * picking and water depth remain exact. Frozen triangles have a zero motion mask.
 */
export const configureWorldWaterMaterial = (
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>,
) => {
  const material = mesh.material,
    before = material.onBeforeCompile,
    render = material.onBeforeRender,
    key = material.customProgramCacheKey();
  const uniforms = { worldWaterMotion: { value: new Vector4(0, 0, 0, 0) } };
  let bound: WaterState | undefined,
    disposed = false;
  material.onBeforeRender = (renderer, scene, camera, geometry, object, group) => {
    render.call(material, renderer, scene, camera, geometry, object, group);
    const state = disposed ? undefined : waters.get(scene);
    if (bound !== state) {
      bound?.users.delete(mesh);
      bound = state;
      if (state) {
        state.users.add(mesh);
        // The first draw can bind after its controller has already chosen the idle cadence.
        queueMicrotask(() => {
          if (!disposed && bound === state && waters.get(scene) === state)
            state.invalidate();
        });
      }
    }
    uniforms.worldWaterMotion.value.copy(state?.motion ?? still);
  };
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      `attribute float waterLive;\nattribute float waterShore;\nvarying vec3 vWaterPosition;\nvarying float vWaterLive;\nvarying float vWaterShore;\n${shader.vertexShader}`.replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
         vWaterPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vWaterLive = waterLive;
         vWaterShore = waterShore;`,
      );
    shader.fragmentShader = `${fragment}\n${shader.fragmentShader}`
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
       if (vWaterLive > 0.0 && vWaterShore < 0.9) {
         float shallow = 1.0 - smoothstep(0.0, 0.9, vWaterShore);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.38, 0.31), shallow * 0.55);
         float phase = worldWaterMotion.x * 0.0981747704 * worldWaterMotion.w;
         float breakup = sin(dot(vWaterPosition.xz, vec2(5.1, 3.7)) + sin(dot(vWaterPosition.xz, vec2(-2.3, 4.9))) - phase * 4.0);
         float foam = (1.0 - smoothstep(0.01, 0.08 + breakup * 0.025, vWaterShore))
           * (0.35 + 0.65 * smoothstep(-0.7, 0.6, breakup)) * vWaterLive;
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.76, 0.70), foam * 0.45);
         diffuseColor.a = mix(diffuseColor.a, 0.88, foam);
       }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
       if (worldWaterMotion.w > 0.0 && vWaterLive > 0.0) {
         vec2 slope = worldWaterSlope(vWaterPosition.xz);
         normal = normalize(normal + mat3(viewMatrix) * vec3(-slope.x, 0.0, -slope.y) * vWaterLive);
       }`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
       if (worldWaterMotion.w > 0.0 && vWaterLive > 0.0) {
         // A smooth sky reflection keeps waves readable without a second scene render or environment map.
         vec3 waterReflection = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
         vec3 waterSky = mix(vec3(0.12, 0.24, 0.3), vec3(0.7, 0.85, 0.92),
           smoothstep(0.05, 0.9, waterReflection.y));
         float waterFresnel = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 5.0);
         reflectedLight.indirectSpecular += waterSky * min(vec3(1.0), irradiance)
           * (0.08 + 0.45 * waterFresnel) * vWaterLive;
       }`,
      );
  };
  material.customProgramCacheKey = () => `${key}/world-water-v2`;
  return () => {
    disposed = true;
    bound?.users.delete(mesh);
    bound = undefined;
  };
};

const fragment = `
  uniform vec4 worldWaterMotion;
  varying vec3 vWaterPosition;
  varying float vWaterLive;
  varying float vWaterShore;
  vec2 worldWaterSlope(vec2 p) {
    float t = worldWaterMotion.x * 0.0981747704;
    vec2 slope = vec2(0.82, 0.57) * cos(dot(p, vec2(1.13, 0.78)) - t * 5.0) * 0.18
      + vec2(-0.49, 0.87) * cos(dot(p, vec2(-1.51, 2.67)) + t * 9.0) * 0.09
      + vec2(0.91, -0.41) * cos(dot(p, vec2(4.49, -2.02)) - t * 13.0) * 0.045;
    slope *= worldWaterMotion.y;
    if (worldWaterMotion.z > 0.0) {
      // Each ring stays inside its world-anchored cell; no neighbouring-cell texture samples.
      vec2 cell = floor(p / 1.4);
      vec3 seed = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
      seed += dot(seed, seed.yzx + 33.33);
      seed = fract((seed.xxy + seed.yzz) * seed.zyx);
      vec2 offset = p - (cell + 0.3 + seed.xy * 0.4) * 1.4;
      float distanceToDrop = length(offset);
      float age = fract(worldWaterMotion.x * 0.25 + seed.z);
      float radius = age * 0.35;
      float ring = distanceToDrop - radius;
      float width = max(0.025, fwidth(distanceToDrop) * 1.25);
      float fade = smoothstep(0.0, 0.12, age) * (1.0 - age) * (1.0 - age);
      float crest = exp(-ring * ring / (width * width)) * ring / width;
      slope += offset / max(distanceToDrop, 0.001) * crest * fade * worldWaterMotion.z * 0.7;
    }
    return slope;
  }
`;

type WaterState = {
  motion: Vector4;
  users: Set<Mesh>;
  camera?: Camera;
  invalidate: () => void;
};
