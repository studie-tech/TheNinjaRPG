import type { BufferGeometry, Camera, Scene } from "three";
import {
  Frustum,
  Matrix4,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  ShaderChunk,
  Vector4,
} from "three";
import type { GameFrame } from "@/libs/rendering/runtime";
import {
  bindWorldGrain,
  configureWorldIceMaterial,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

const waters = new WeakMap<Scene, WaterState>();
const still = new Vector4(0, 0, 0, 0);

/** Water shares the scene weather clock and terrain grain in a single draw. */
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
 * picking and water depth remain exact. The sheet stays still outside the thaw band.
 */
export const configureWorldWaterMaterial = (
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>,
  ice = false,
) => {
  const material = mesh.material,
    before = material.onBeforeCompile,
    key = material.customProgramCacheKey();
  const uniforms = {
    ...bindWorldGrain(material),
    worldWaterMotion: { value: new Vector4(0, 0, 0, 0) },
  };
  const render = material.onBeforeRender;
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
       vec2 current = vec2(0.0);
       float liquid = vWaterLive;
       ${ice ? thawCurrent : ""}
       float waterShadowFlow = liquid * (vWaterLive > 0.5 ? vWaterShore : 1.0);
       if (liquid > 0.0 && worldTerrainDetail > 0.0) {
         vec2 p = vWaterPosition.xz;
         // Break up long wave fronts with the basin and the finer wind pattern.
         vec2 bed = mat2(0.051,0.023,-0.023,0.051) * p;
         float shoal = texture2D(worldTerrainSurface, bed).r;
         current = vec2(shoal - 0.5, 0.0);
         vec3 depthTint = mix(vec3(0.45,0.61,0.77),vec3(1.09,1.31,1.19),smoothstep(0.24,0.72,shoal));
         diffuseColor.rgb *= depthTint;
         if(worldSurfaceClose) {
           // Long, intermittent glints follow one world-space current across the basin.
           float phase = worldWaterMotion.x * 0.0981747704 * worldWaterMotion.w;
           vec2 drift = vec2(cos(phase*3.0),sin(phase*3.0));
           vec2 wind = mat2(0.91,0.41,-0.41,0.91)*p;
           vec2 flow = wind / vec2(5.43,1.17) + shoal * vec2(0.26,0.69);
           float wave = texture2D(worldTerrainSurface, flow+drift*0.095).r;
           float chop = texture2D(worldTerrainSurface, wind/vec2(2.07,0.58)-drift.yx*0.073).r;
           current.y = wave - 0.5;
           float glint = smoothstep(0.54,0.69,wave*0.68+chop*0.32);
           diffuseColor.rgb *= 0.79+0.43*chop;
           diffuseColor.rgb += vec3(0.08,0.19,0.24)*glint*(0.24+shoal);
         }
       }
       if (vWaterLive > 0.5 && vWaterShore < 0.9) {
         float phase = worldWaterMotion.x * 0.0981747704 * worldWaterMotion.w;
         vec2 p = vWaterPosition.xz;
         float wave = sin(dot(p, vec2(3.1, 2.4)) + sin(dot(p, vec2(-2.3, 4.9))) - phase * 4.0);
         float grain = 0.5, ripple = 0.5;
         if (worldTerrainDetail > 0.0) {
           grain = texture2D(worldTerrainSurface, p / 3.4).r;
           ripple = texture2D(worldTerrainSurface, p / 1.26 + sin(phase * 3.0) * 0.03).r;
         }
         float d = vWaterShore + (grain - 0.5) * 0.13 + (ripple - 0.5) * 0.058;
         float shallow = 1.0 - smoothstep(0.0, 0.83, d);
         float contact = 1.0 - smoothstep(0.0, 0.14, vWaterShore);
         vec3 colour = mix(vec3(0.054, 0.325, 0.32), vec3(0.26, 0.56, 0.422), grain);
         diffuseColor.rgb = mix(diffuseColor.rgb, colour, shallow * 0.91);
         diffuseColor.rgb *= 1.0 - contact * 0.37;
         float crest = d - 0.069 - wave * 0.028;
         float foam = (1.0 - smoothstep(0.004, 0.027, abs(crest))) * smoothstep(0.35, 0.66, ripple);
         foam += (1.0 - smoothstep(0.003, 0.016, abs(crest - 0.076))) * smoothstep(0.47, 0.7, grain) * 0.62;
         foam += (1.0 - smoothstep(0.01, 0.033, vWaterShore)) * (0.06 + 0.44 * ripple);
         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.69, 0.8, 0.71), min(1.0, foam) * 0.86);
         diffuseColor.a = mix(diffuseColor.a, 0.985, max(shallow * 0.89, contact));
       }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
       if (worldWaterMotion.w > 0.0 && liquid > 0.0) {
         vec2 slope = worldWaterSlope(vWaterPosition.xz, current);
         float facing = abs(dot(normal, normalize(vViewPosition)));
         slope *= mix(0.14, 1.0, smoothstep(0.03,0.43,facing));
         normal = normalize(normal + mat3(viewMatrix) * vec3(-slope.x, 0.0, -slope.y) * liquid);
       }`,
      )
      .replace("#include <lights_fragment_begin>", waterLighting)
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
       if (worldWaterMotion.w > 0.0 && liquid > 0.0) {
         // A smooth sky reflection keeps waves readable without a second scene render or environment map.
         vec3 waterReflection = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
         vec3 waterSky = mix(vec3(0.12, 0.24, 0.3), vec3(0.7, 0.85, 0.92),
           smoothstep(0.05, 0.9, waterReflection.y));
         float waterFresnel = pow(1.0 - clamp(dot(normal, geometryViewDir), 0.0, 1.0), 5.0);
         reflectedLight.indirectSpecular += waterSky * min(vec3(1.0), irradiance)
           * (0.08 + 0.45 * waterFresnel) * liquid;
       }`,
      );
  };
  material.customProgramCacheKey = () => `${key}/world-water-v5`;
  if (ice) configureWorldIceMaterial(material, "mixed");
  return () => {
    disposed = true;
    bound?.users.delete(mesh);
    bound = undefined;
  };
};

// Only frozen triangles carry the distance to the thaw. Continue the
// current under the fractured rim without generating foam along the seam.
const thawCurrent = `
       bool detailedThaw = worldHigh && worldSurfaceClose && worldTerrainDetail > 0.0;
       if (detailedThaw && vWaterLive < 0.5)
         liquid = 1.0 - smoothstep(0.018, 0.29, vWaterShore);
`;

// Skylight fills open water in the lee of buildings. The bank mask on
// live water anchors contact shadows. In the thaw band the current itself
// subsides to zero where the sheet becomes solid.
const waterLighting = ShaderChunk.lights_fragment_begin
  .replace(
    "directionalLightShadow.shadowIntensity",
    "directionalLightShadow.shadowIntensity * (1.0 - 0.63 * waterShadowFlow)",
  )
  .replace(
    "vDirectionalShadowCoord[ i ]",
    "vDirectionalShadowCoord[ i ] + vec4(current.yx * (0.009 * waterShadowFlow), 0.0, 0.0)",
  );

const fragment = `
  ${worldGrainUniforms}
  uniform vec4 worldWaterMotion;
  varying vec3 vWaterPosition;
  varying float vWaterLive;
  varying float vWaterShore;
  vec2 worldWaterSlope(vec2 p, vec2 current) {
    float t = worldWaterMotion.x * 0.0981747704;
    vec2 drift = p + mat2(1.43, -1.17, 0.35, 0.68) * current;
    float swell = dot(drift,vec2(0.89,0.61)) - t * 5.0;
    float chop = dot(drift,vec2(-1.41,2.77)) + t * 9.0;
    vec2 slope = vec2(0.82,0.57) * cos(swell + 0.32 * sin(chop)) * 0.112
      + vec2(-0.49,0.87) * cos(chop + sin(swell)) * 0.078
      + vec2(0.91,-0.41) * cos(dot(drift,vec2(4.49,-2.02)) - t * 13.0) * 0.041;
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
