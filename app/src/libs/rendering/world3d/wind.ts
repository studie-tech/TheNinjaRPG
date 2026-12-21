import type { Material, Object3D, Scene } from "three";
import {
  type Box3,
  type InstancedMesh,
  Matrix4,
  type Mesh,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  RGBADepthPacking,
  ShaderChunk,
  Vector3,
  Vector4,
} from "three";
import type { GameFrame } from "@/libs/rendering/runtime";

const winds = new WeakMap<Scene, WindState>();
const still = new Vector4(0, 0, 0, 0);

/** Scene-owned weather motion uses the existing frame clock and only wakes scenes with foliage. */
export const createWorldWind3d = (options: {
  scene: Scene;
  signal: AbortSignal;
  invalidate: () => void;
}) => {
  options.signal.throwIfAborted();
  const state: WindState = {
    motion: new Vector4(),
    users: new Set(),
    invalidate: options.invalidate,
  };
  winds.set(options.scene, state);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (winds.get(options.scene) === state) winds.delete(options.scene);
    state.motion.set(0, 0, 0, 0);
    state.users.clear();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  return {
    dispose,
    isMoving: () => {
      if (disposed || state.motion.y <= 0) return false;
      for (const mesh of state.users) {
        let object: Object3D | null = mesh;
        while (object?.visible && object !== options.scene) object = object.parent;
        if (object === options.scene && object.visible) return true;
      }
      return false;
    },
    /** Clear skies retain a gentle breeze; preferences and reduced motion stop it completely. */
    update: (frame: GameFrame, enabled: boolean, storm: number) => {
      if (disposed) return;
      const amount =
        enabled && !frame.reducedMotion
          ? 0.3 + Math.max(0, Math.min(1, storm)) * 0.7
          : 0;
      state.motion.set(
        (((frame.now % 128000) + 128000) % 128000) / 1000,
        amount,
        -0.97,
        0.24,
      );
    },
  };
};

/**
 * Own bend materials per source part, shared across its cells. Ground pivots account for
 * source decode transforms; immutable vertex/index buffers and image maps remain leased.
 */
export const createWorldWindMaterials = (bounds: Box3, ratio: number) => {
  if (!Number.isFinite(ratio) || ratio <= 0 || ratio > 0.25)
    throw new Error(
      "Foliage bend must be positive and at most one quarter of its height",
    );
  const parts = new Map<Mesh, ReturnType<typeof prepare>>();
  const bindings: { mesh: InstancedMesh; state?: WindState }[] = [];
  const prepare = (source: Mesh, transform: Matrix4) => {
    const toLocal = transform.clone().invert();
    const uniforms = {
      worldWind: { value: new Vector4() },
      worldViewTarget: { value: new Vector4(0, 0, 0, 0) },
      worldWindBase: { value: new Vector3(0, bounds.min.y, 0).applyMatrix4(toLocal) },
      worldWindTop: { value: new Vector3(0, bounds.max.y, 0).applyMatrix4(toLocal) },
    };
    const owned: Material[] = [];
    const patch = <T extends Material>(
      material: T,
      before = material.onBeforeCompile,
      key = material.customProgramCacheKey(),
      colourPass = false,
    ) => {
      material.onBeforeCompile = (shader, renderer) => {
        before.call(material, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader =
          `uniform vec4 worldWind, worldViewTarget;\nuniform vec3 worldWindBase, worldWindTop;\n${shader.vertexShader}`
            .replace(/void main\(\)\s*\{/, `$&\n${windSample(ratio)}`)
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>\ntransformed += worldWindLocalOffset;`,
            )
            .replace(
              "#include <defaultnormal_vertex>",
              ShaderChunk.defaultnormal_vertex.replace(
                "transformedNormal = normalMatrix * transformedNormal;",
                `transformedNormal.y -= dot(transformedNormal.xz, worldWindSlope);
             #ifdef USE_TANGENT
               transformedTangent.xz += worldWindSlope * transformedTangent.y;
             #endif
             transformedNormal = normalMatrix * transformedNormal;`,
              ),
            );
        if (colourPass)
          shader.vertexShader = shader.vertexShader.replace(
            "#include <project_vertex>",
            `#include <project_vertex>\n${clearSightLine}`,
          );
      };
      material.customProgramCacheKey = () => `${key}/world-wind-${ratio}-${colourPass}`;
      owned.push(material);
      return material;
    };
    const colour = (material: Material) => {
      const derived = material.clone();
      derived.onBeforeRender = material.onBeforeRender;
      return patch(
        derived,
        material.onBeforeCompile,
        material.customProgramCacheKey(),
        true,
      );
    };
    return {
      uniforms,
      owned,
      material: Array.isArray(source.material)
        ? source.material.map(colour)
        : colour(source.material),
      depth: patch(new MeshDepthMaterial({ depthPacking: RGBADepthPacking })),
      distance: patch(new MeshDistanceMaterial()),
    };
  };
  return {
    apply: (source: Mesh, transform: Matrix4, mesh: InstancedMesh) => {
      if (bounds.isEmpty() || bounds.max.y <= bounds.min.y) return;
      let part = parts.get(source);
      if (!part) {
        part = prepare(source, transform);
        parts.set(source, part);
      }
      mesh.material = part.material;
      mesh.customDepthMaterial = part.depth;
      mesh.customDistanceMaterial = part.distance;
      const binding: (typeof bindings)[number] = { mesh };
      bindings.push(binding);
      const motion = part.uniforms.worldWind.value;
      const bind = () => {
        let root: Object3D = mesh;
        while (root.parent) root = root.parent;
        const state = winds.get(root as Scene);
        if (state !== binding.state) {
          binding.state?.users.delete(mesh);
          binding.state = state;
          state?.users.add(mesh);
          // Finish the current draw before waking a controller that may be settling to idle.
          if (state)
            queueMicrotask(() => {
              if (binding.state === state && winds.get(root as Scene) === state)
                state.invalidate();
            });
        }
        motion.copy(state?.motion ?? still);
      };
      const render = mesh.onBeforeRender,
        shadow = mesh.onBeforeShadow;
      mesh.onBeforeRender = function (...args) {
        render.apply(this, args);
        const target = args[2]?.userData?.travelTarget;
        const eye = part.uniforms.worldViewTarget.value;
        if (target instanceof Vector3) eye.set(target.x, target.y, target.z, 1);
        else eye.w = 0;
        bind();
      };
      mesh.onBeforeShadow = function (...args) {
        shadow.apply(this, args);
        bind();
      };
      let reach = 0;
      const placement = new Matrix4(),
        base = new Vector3(),
        top = new Vector3();
      for (let index = 0; index < mesh.count; index++) {
        mesh.getMatrixAt(index, placement);
        base.copy(part.uniforms.worldWindBase.value).applyMatrix4(placement);
        top.copy(part.uniforms.worldWindTop.value).applyMatrix4(placement);
        reach = Math.max(reach, Math.abs(top.y - base.y) * ratio);
      }
      // Only the original cells participate in pointer picking. Compact draw and
      // shadow copies use separate layers, and small plants never cut away.
      if (mesh.layers.isEnabled(0) && reach > ratio * 1.25) {
        const raycast = mesh.raycast,
          arm = new Vector3();
        mesh.raycast = (ray, hits) => {
          const start = hits.length;
          raycast.call(mesh, ray, hits);
          const target = ray.camera?.userData.travelTarget;
          if (start === hits.length || !(target instanceof Vector3)) return;
          arm.setFromMatrixPosition(ray.camera.matrixWorld).sub(target);
          let previous = -1,
            hidden = false;
          for (let j = hits.length - 1; j >= start; j--) {
            const index = hits[j]?.instanceId;
            if (index === undefined) continue;
            if (index !== previous) {
              previous = index;
              mesh.getMatrixAt(index, placement);
              placement.premultiply(mesh.matrixWorld);
              base.copy(part.uniforms.worldWindBase.value).applyMatrix4(placement);
              top.copy(part.uniforms.worldWindTop.value).applyMatrix4(placement);
              hidden = cutsAway(base, top.y, target, arm);
            }
            if (hidden) hits.splice(j, 1);
          }
        };
      }
      // Shader displacement is horizontal and bounded by model height, including peak storms.
      mesh.boundingBox?.expandByVector(new Vector3(reach, 0, reach));
      if (mesh.boundingSphere) mesh.boundingSphere.radius += reach;
    },
    dispose: () => {
      for (const binding of bindings) {
        binding.state?.users.delete(binding.mesh);
        binding.state = undefined;
      }
      for (const part of parts.values())
        for (const material of part.owned) material.dispose();
      bindings.length = 0;
      parts.clear();
    },
  };
};

// Match clearSightLine for pointer hits, keeping physical rays independent of the camera.
const cutsAway = (stem: Vector3, top: number, target: Vector3, arm: Vector3) => {
  const height = top - stem.y;
  if (height <= 1.25) return false;
  const dx = stem.x - target.x,
    dz = stem.z - target.z;
  const end = Math.min(1, (top - target.y) / Math.max(arm.y, 0.001));
  const t = Math.max(
    0,
    Math.min(end, (dx * arm.x + dz * arm.z) / Math.max(arm.x ** 2 + arm.z ** 2, 0.001)),
  );
  const y = target.y + t * arm.y;
  const radius = Math.hypot(dx - t * arm.x, dz - t * arm.z);
  return (
    radius < height * 0.32 + 0.32 &&
    y < top + 0.2 &&
    y > stem.y - 0.15 &&
    (t > 0 || radius < 0.48)
  );
};

// Hide only the intervening plant in the colour pass. Its shadow and the
// rest of the batch keep their original transforms, even in a dense grove.
const clearSightLine = `
  if (worldViewTarget.w > 0.) {
    vec3 stem = (modelMatrix * instanceMatrix * vec4(worldWindBase,1.)).xyz;
    float height = (modelMatrix * instanceMatrix * vec4(worldWindTop,1.)).y - stem.y;
    vec3 arm = cameraPosition - worldViewTarget.xyz;
    if (height > 1.25) {
      float top = clamp((stem.y + height - worldViewTarget.y) / max(arm.y,.001),0.,1.);
      float t = clamp(dot(stem.xz-worldViewTarget.xz, arm.xz)/max(dot(arm.xz,arm.xz),.001),0.,top);
      vec3 eyeLine = worldViewTarget.xyz + t*arm;
      float radius = height*.32+.32;
      if (distance(stem.xz,eyeLine.xz) < radius && eyeLine.y < stem.y+height+.2
        && eyeLine.y > stem.y-.15 && (t > 0. || distance(stem.xz,eyeLine.xz)<.48))
        gl_Position = vec4(0.,0.,2.,1.);
    }
  }`;

const windSample = (ratio: number) => `
  vec3 worldWindLocalOffset = vec3(0.);
  vec2 worldWindSlope = vec2(0.);
  if (worldWind.y > 0.) {
  mat3 windLinear = mat3(instanceMatrix);
  vec3 windBase = (instanceMatrix * vec4(worldWindBase, 1.)).xyz;
  float windHeight = max(.0001, (instanceMatrix * vec4(worldWindTop, 1.)).y - windBase.y);
  float windH = clamp(((instanceMatrix * vec4(position, 1.)).y - windBase.y) / windHeight, 0., 1.);
  float windPhase = dot(windBase.xz, vec2(.18, .11));
  float windWave = .35 + .65 * (.75 * sin(worldWind.x * .3926990817 + windPhase) + .25 * sin(worldWind.x * .9817477042 - windPhase));
  vec2 windBend = worldWind.zw * (${ratio} * worldWind.y * windWave);
  vec3 windOffset = vec3(windBend.x, 0., windBend.y) * windHeight * windH * windH;
  worldWindSlope = windBend * (2. * windH);
  worldWindLocalOffset = vec3(dot(windLinear[0], windOffset), dot(windLinear[1], windOffset), dot(windLinear[2], windOffset))
    / vec3(dot(windLinear[0], windLinear[0]), dot(windLinear[1], windLinear[1]), dot(windLinear[2], windLinear[2]));
  }
`;

type WindState = {
  motion: Vector4;
  users: Set<InstancedMesh>;
  invalidate: () => void;
};
