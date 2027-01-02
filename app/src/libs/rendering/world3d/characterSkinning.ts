import type { BufferGeometry, Material, Object3D } from "three";
import {
  BufferAttribute,
  Matrix4,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  RGBADepthPacking,
  ShaderChunk,
  SkinnedMesh,
  type Vector3,
  Vector4,
} from "three";
import {
  registerCharacterEyes,
  shadeFittedCharacter,
} from "@/libs/rendering/world3d/characterShading";

/** Preserve garment influences and opt-in ground contacts in colour, shadow, bounds and picking passes. */
export const configureCharacterSkinning = (
  root: Object3D,
  fitted = false,
  actor = root,
  tattoo = false,
) => {
  let eyelids: { value: number } | undefined;
  const materials = new Map<string, Material>();
  const shadows = new Map<string, [MeshDepthMaterial, MeshDistanceMaterial]>();
  root.traverseVisible((object) => {
    if (!(object instanceof SkinnedMesh)) return;
    // Keep a common layout until batching. A fitted batch with no floor
    // offsets needs neither the extra vertex stream nor the shader branch.
    const clearance = object.geometry.getAttribute("_cloth_floor");
    if (fitted && clearance) {
      let active = false;
      for (let i = 0; i < clearance.count && !active; i++)
        active = clearance.getX(i) > 0;
      if (!active) object.geometry.deleteAttribute("_cloth_floor");
    }
    const extra = object.geometry.hasAttribute("skinWeight1"),
      floor = object.geometry.hasAttribute("_cloth_floor");
    const illustrated = fitted && object.geometry.hasAttribute("_surface");
    if (!extra && !floor && !illustrated) return;
    const compact = illustrated && compactSkinInfluences(object.geometry);
    // Only the batch containing exposed arm skin needs the ink shader.
    let ink = false;
    if (tattoo && illustrated) {
      const surface = object.geometry.getAttribute("_surface");
      const position = object.geometry.getAttribute("position");
      for (let i = 0; i < surface.count && !ink; i++) {
        ink =
          surface.getX(i) === 1 &&
          position.getX(i) < -0.15 &&
          position.getY(i) > 1.05 &&
          position.getY(i) < 1.23;
      }
    }
    const features = `${extra}/${floor}/${illustrated}/${ink}/${compact}`;
    const material = (source: Material) => {
      const variant = `${source.uuid}/${features}`;
      let derived = materials.get(variant);
      if (!derived) {
        derived = source.clone();
        const before = source.onBeforeCompile;
        const face = illustrated && source.name === "face";
        if (face) eyelids ??= registerCharacterEyes(actor);
        const blink = face ? eyelids : undefined;
        if (illustrated) derived.toneMapped = false;
        const key = source.customProgramCacheKey();
        derived.onBeforeCompile = (shader, renderer) => {
          before.call(derived, shader, renderer);
          extendCharacterSkinShader(shader, { extra, floor, compact });
          if (blink) shader.uniforms.characterBlink = blink;
          if (illustrated) shadeFittedCharacter(shader, blink, ink && !face);
        };
        derived.customProgramCacheKey = () =>
          `${key}/character-skin-v5/${features}/${face}`;
        materials.set(variant, derived);
      }
      return derived;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(material)
      : material(object.material);
    let passes = shadows.get(features);
    if (!passes) {
      passes = [
        new MeshDepthMaterial({ depthPacking: RGBADepthPacking }),
        new MeshDistanceMaterial(),
      ];
      for (const pass of passes) {
        pass.onBeforeCompile = (shader) =>
          extendCharacterSkinShader(shader, { extra, floor, compact });
        pass.customProgramCacheKey = () => `character-skin-v3/${features}`;
      }
      shadows.set(features, passes);
    }
    [object.customDepthMaterial, object.customDistanceMaterial] = passes;
    object.applyBoneTransform = applyCharacterBoneTransform;
  });
  return () => {
    for (const material of materials.values()) material.dispose();
    for (const passes of shadows.values()) for (const pass of passes) pass.dispose();
  };
};

/** Remove unused joint pairs after fitting and batching, retaining every active weight at source precision. */
export const compactSkinInfluences = (geometry: BufferGeometry) => {
  const weights = geometry.getAttribute("skinWeight");
  const joints = geometry.getAttribute("skinIndex");
  if (
    !(weights instanceof BufferAttribute) ||
    !(joints instanceof BufferAttribute) ||
    weights.itemSize !== joints.itemSize ||
    weights.count !== joints.count ||
    "isFloat16BufferAttribute" in weights ||
    "isFloat16BufferAttribute" in joints
  )
    return false;
  // Crowds can inherit an already packed actor geometry.
  if (weights.itemSize >= 1 && weights.itemSize <= 3) return true;
  if (weights.itemSize !== 4) return false;
  // A drape joint may occupy the last slot with a gap before it. Retain
  // columns used by any vertex, keeping the order of the weighted sum.
  const columns = [0];
  for (let lane = 1; lane < 4; lane++) {
    for (let i = 0; i < weights.count; i++) {
      if (weights.getComponent(i, lane) === 0) continue;
      columns.push(lane);
      break;
    }
  }
  const width = columns.length;
  if (width === 4) return false;
  for (const name of ["skinIndex", "skinWeight"]) {
    const source = name === "skinIndex" ? joints : weights;
    const values = source.array.slice(0, source.count * width);
    for (const [lane, column] of columns.entries())
      for (let i = 0; i < source.count; i++)
        values[i * width + lane] = source.array[i * 4 + column] ?? 0;
    const packed = new BufferAttribute(values, width, source.normalized);
    packed.gpuType = source.gpuType;
    geometry.setAttribute(name, packed);
  }
  return true;
};

// WebGL supplies zero for absent Y/Z components but one for W. A missing
// fourth influence must always contribute a zero matrix.
export const compactSkinShader = `
  #ifdef USE_SKINNING
    mat4 boneMatX = getBoneMatrix(skinIndex.x);
    mat4 boneMatY = skinWeight.y > 0.0 ? getBoneMatrix(skinIndex.y) : mat4(0.0);
    mat4 boneMatZ = skinWeight.z > 0.0 ? getBoneMatrix(skinIndex.z) : mat4(0.0);
    mat4 boneMatW = mat4(0.0);
  #endif
`;

// Rigid equipment and sparse skinning avoid fetching four pose matrices for one active influence.
export const activeBonesShader = `
  #ifdef CROWD_COMPACT_SKIN
    ${compactSkinShader}
  #elif defined(USE_SKINNING)
    mat4 boneMatX = skinWeight.x > 0.0 ? getBoneMatrix(skinIndex.x) : mat4(0.0);
    mat4 boneMatY = skinWeight.y > 0.0 ? getBoneMatrix(skinIndex.y) : mat4(0.0);
    mat4 boneMatZ = skinWeight.z > 0.0 ? getBoneMatrix(skinIndex.z) : mat4(0.0);
    mat4 boneMatW = skinWeight.w > 0.0 ? getBoneMatrix(skinIndex.w) : mat4(0.0);
  #endif
`;

/** Keep the same skin program as the rig changes outfits and vertex layouts. */
export const configureFittedSkinning = (material: Material) => {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      "#include <skinbase_vertex>",
      activeBonesShader,
    );
  };
  material.customProgramCacheKey = () => `${key}/active-weights`;
};

// The renderer supplies the current caster's side and maps for each draw.
// Only the hair that reacts to the ground needs its own shadow uniforms.
const createFittedShadows = () => {
  const depth = new MeshDepthMaterial();
  const distance = new MeshDistanceMaterial();
  configureFittedSkinning(depth);
  configureFittedSkinning(distance);
  return { depth, distance, users: 0 };
};

let fittedShadows: ReturnType<typeof createFittedShadows> | undefined;

/** Keep one shadow pair across fitted wearers and their detail changes. */
export const bindFittedShadows = (parts: readonly SkinnedMesh[]) => {
  fittedShadows ??= createFittedShadows();
  const passes = fittedShadows;
  passes.users++;
  for (const mesh of parts) {
    mesh.customDepthMaterial ??= passes.depth;
    mesh.customDistanceMaterial ??= passes.distance;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--passes.users) return;
    fittedShadows = undefined;
    passes.depth.dispose();
    passes.distance.dispose();
  };
};

/** Share extra skin influences and local cloth-floor projection across individual, crowd and visibility passes. */
export const extendCharacterSkinShader = (
  shader: { vertexShader: string },
  { extra = true, floor = false, compact = false } = {},
) => {
  if (extra)
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <skinning_pars_vertex>",
        `#include <skinning_pars_vertex>
      #ifdef USE_SKINNING
        attribute vec4 skinIndex1;
        attribute vec4 skinWeight1;
      #endif`,
      )
      .replace(
        "#include <skinbase_vertex>",
        `#include <skinbase_vertex>
      #ifdef USE_SKINNING
        mat4 characterExtraSkin = mat4(0.0);
        if (any(greaterThan(skinWeight1, vec4(0.0)))) {
          if (skinWeight1.x > 0.0)
            characterExtraSkin += getBoneMatrix(skinIndex1.x) * skinWeight1.x;
          if (skinWeight1.y > 0.0)
            characterExtraSkin += getBoneMatrix(skinIndex1.y) * skinWeight1.y;
          if (skinWeight1.z > 0.0)
            characterExtraSkin += getBoneMatrix(skinIndex1.z) * skinWeight1.z;
          if (skinWeight1.w > 0.0)
            characterExtraSkin += getBoneMatrix(skinIndex1.w) * skinWeight1.w;
        }
      #endif`,
      )
      .replace(
        "#include <skinning_vertex>",
        ShaderChunk.skinning_vertex.replace(
          "transformed =",
          "skinned += characterExtraSkin * skinVertex;\ntransformed =",
        ),
      )
      .replace(
        "#include <skinnormal_vertex>",
        ShaderChunk.skinnormal_vertex.replace(
          "skinMatrix = bindMatrixInverse",
          "skinMatrix += characterExtraSkin;\nskinMatrix = bindMatrixInverse",
        ),
      );
  if (compact)
    shader.vertexShader = shader.vertexShader.replace(
      "#include <skinbase_vertex>",
      compactSkinShader,
    );
  if (floor)
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <skinning_pars_vertex>",
        "#include <skinning_pars_vertex>\nattribute float _cloth_floor;",
      )
      .replace(
        "#include <project_vertex>",
        `if (_cloth_floor > 0.0) transformed.y = max(transformed.y, _cloth_floor);
        #include <project_vertex>`,
      );
};

const base = new Vector4(),
  transformed = new Vector4(),
  matrix = new Matrix4();
const skinAttributes = [
  ["skinIndex", "skinWeight"],
  ["skinIndex1", "skinWeight1"],
] as const;

/** Sample the complete skin for rendering or raw physical contacts before optional floor projection. */
export function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector3,
  projectFloor?: boolean,
): Vector3;
export function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector4,
  projectFloor?: boolean,
): Vector4;
export function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector3 | Vector4,
  projectFloor?: boolean,
): Vector3 | Vector4;
export function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector3 | Vector4,
  projectFloor = true,
): Vector3 | Vector4 {
  const isDirection = target instanceof Vector4;
  base.set(target.x, target.y, target.z, isDirection ? target.w : 1);
  base.applyMatrix4(this.bindMatrix);
  if (isDirection) target.set(0, 0, 0, 0);
  else target.set(0, 0, 0);
  for (const [jointName, weightName] of skinAttributes) {
    const joints = this.geometry.getAttribute(jointName);
    const weights = this.geometry.getAttribute(weightName);
    if (!joints || !weights) continue;
    for (let component = 0; component < weights.itemSize; component++) {
      const weight = weights.getComponent(index, component);
      if (weight === 0) continue;
      const joint = joints.getComponent(index, component);
      const bone = this.skeleton.bones[joint],
        inverse = this.skeleton.boneInverses[joint];
      if (!bone || !inverse) throw new Error("Character skin joint is unavailable");
      matrix.multiplyMatrices(bone.matrixWorld, inverse);
      target.addScaledVector(transformed.copy(base).applyMatrix4(matrix), weight);
    }
  }
  if (isDirection) target.w = base.w;
  target.applyMatrix4(this.bindMatrixInverse);
  // Cloth rests on the upright actor's local ground in GPU, bounds and picking paths alike.
  const floor = this.geometry.getAttribute("_cloth_floor")?.getX(index) ?? 0;
  if (projectFloor && !isDirection && floor > 0) target.y = Math.max(target.y, floor);
  return target;
}
