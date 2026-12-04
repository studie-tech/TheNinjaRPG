import type { Material, Object3D } from "three";
import {
  Matrix4,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  RGBADepthPacking,
  ShaderChunk,
  SkinnedMesh,
  type Vector3,
  Vector4,
} from "three";

/** Preserve additional garment influences in colour, shadow, bounds and picking passes. */
export const configureCharacterSkinning = (root: Object3D) => {
  const materials = new Map<Material, Material>();
  let depth: MeshDepthMaterial | undefined;
  let distance: MeshDistanceMaterial | undefined;
  root.traverseVisible((object) => {
    if (
      !(object instanceof SkinnedMesh) ||
      !object.geometry.hasAttribute("skinWeight1")
    )
      return;
    const material = (source: Material) => {
      let derived = materials.get(source);
      if (!derived) {
        derived = source.clone();
        const before = source.onBeforeCompile;
        const key = source.customProgramCacheKey();
        derived.onBeforeCompile = (shader, renderer) => {
          before.call(derived, shader, renderer);
          extendCharacterSkinShader(shader);
        };
        derived.customProgramCacheKey = () => `${key}/character-eight-weights-v2`;
        materials.set(source, derived);
      }
      return derived;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(material)
      : material(object.material);
    if (!depth || !distance) {
      depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
      distance = new MeshDistanceMaterial();
      patchSkinShader(depth);
      patchSkinShader(distance);
    }
    object.customDepthMaterial = depth;
    object.customDistanceMaterial = distance;
    object.applyBoneTransform = applyCharacterBoneTransform;
  });
  return () => {
    for (const material of materials.values()) material.dispose();
    depth?.dispose();
    distance?.dispose();
  };
};

const patchSkinShader = (material: Material) => {
  material.onBeforeCompile = extendCharacterSkinShader;
  material.customProgramCacheKey = () => "character-eight-weights-v2";
};

/** Apply additional garment influences to position and normal skinning in colour and shadow shaders. */
export const extendCharacterSkinShader = (shader: { vertexShader: string }) => {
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
};

const base = new Vector4(),
  transformed = new Vector4(),
  matrix = new Matrix4();
const skinAttributes = [
  ["skinIndex", "skinWeight"],
  ["skinIndex1", "skinWeight1"],
] as const;

function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector3,
): Vector3;
function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector4,
): Vector4;
function applyCharacterBoneTransform(
  this: SkinnedMesh,
  index: number,
  target: Vector3 | Vector4,
): Vector3 | Vector4 {
  const isDirection = target instanceof Vector4;
  base.set(target.x, target.y, target.z, isDirection ? target.w : 1);
  base.applyMatrix4(this.bindMatrix);
  if (isDirection) target.set(0, 0, 0, 0);
  else target.set(0, 0, 0);
  for (const [jointName, weightName] of skinAttributes) {
    const joints = this.geometry.getAttribute(jointName);
    const weights = this.geometry.getAttribute(weightName);
    for (let component = 0; component < 4; component++) {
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
  return target.applyMatrix4(this.bindMatrixInverse);
}
