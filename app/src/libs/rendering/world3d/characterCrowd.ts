import type { AnimationClip, BufferGeometry, Camera, Material } from "three";
import {
  Bone,
  Box3,
  BufferAttribute,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  RGBADepthPacking,
  SkinnedMesh,
  Sphere,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import type { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import {
  createCharacterPoseAtlas,
  type createCharacterPoseTextures,
} from "@/libs/rendering/world3d/characterPoseAtlas";
import {
  characterBlink,
  hasCharacterEyes,
} from "@/libs/rendering/world3d/characterShading";
import { extendCharacterSkinShader } from "@/libs/rendering/world3d/characterSkinning";
import { discardCharacterLabels } from "@/libs/rendering/world3d/modelRegions";

/**
 * Batch one modular appearance across independently placed and timed figures, including equipment and shadows.
 * The caller retains the model and its media leases until the crowd is disposed; arena hit tests use simulation positions.
 */
export const createCharacterCrowd = (
  model: Pick<ReturnType<typeof createCharacterModel>, "root" | "skeleton">,
  clips: readonly AnimationClip[],
  capacity: number,
  options: {
    effects?: boolean;
    textures?: ReturnType<typeof createCharacterPoseTextures>;
  } = {},
) => {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 1024)
    throw new Error("Character crowd needs a bounded capacity");
  const atlas = createCharacterPoseAtlas(model, clips, options.textures),
    defeatDuration = clips.find((clip) => clip.name === "die")?.duration ?? 1,
    container = new Group(),
    pose = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(
      DynamicDrawUsage,
    ),
    opacity = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
      DynamicDrawUsage,
    ),
    color = new Color(),
    meshes: InstancedMesh[] = [],
    materials = new Set<Material>(),
    bounds = new Box3(),
    placed = new Box3(),
    sampled = new Vector3();
  const frustum = new Frustum(),
    projection = new Matrix4();
  const blink = hasCharacterEyes(model.root)
    ? new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
        DynamicDrawUsage,
      )
    : undefined;
  let flameTime: InstancedBufferAttribute | undefined;
  let cull = false;
  model.root.updateMatrixWorld(true);
  const inverseRoot = model.root.matrixWorld.clone().invert();
  let disposed = false,
    count = 0;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const material of materials) material.dispose();
    atlas.dispose();
  };
  const patch = <T extends Material>(
    source: T,
    extra: boolean,
    floor: boolean,
    compact: boolean,
    depth = false,
    discrete = false,
  ) => {
    const material = depth ? source : source.clone(),
      before = source.onBeforeCompile,
      key = source.customProgramCacheKey();
    Object.assign(material, {
      defines: {
        ...("defines" in material ? material.defines : {}),
        USE_SKINNING: "",
        ...(compact ? { CROWD_COMPACT_SKIN: "" } : {}),
        ...(discrete ? { CROWD_STEP_VISIBILITY: "" } : {}),
      },
    });
    material.onBeforeRender = source.onBeforeRender;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      if (depth && (extra || floor))
        extendCharacterSkinShader(shader, { extra, floor });
      Object.assign(shader.uniforms, {
        crowdBones: { value: atlas.texture },
        bindMatrix: { value: new Matrix4() },
        bindMatrixInverse: { value: new Matrix4() },
      });
      shader.vertexShader = shader.vertexShader
        .replace("#include <skinning_pars_vertex>", boneShader)
        .replace("#include <skinbase_vertex>", activeBonesShader);
      if (options.effects) {
        shader.vertexShader =
          `attribute float crowdOpacity; varying float crowdAlpha;\n${shader.vertexShader}`.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\ncrowdAlpha = crowdOpacity;",
          );
        shader.fragmentShader =
          `varying float crowdAlpha;\n${shader.fragmentShader}`.replace(
            "#include <alphatest_fragment>",
            "diffuseColor.a *= crowdAlpha;\n#include <alphatest_fragment>",
          );
      }
    };
    // Hashed coverage preserves scene depth and shadows without sorting translucent crowd members or adding a pass.
    if (options.effects) material.alphaHash = true;
    material.customProgramCacheKey = () =>
      `${key}/crowd-pose-v4/${compact}/${extra}/${floor}/${depth}/${!!options.effects}${discrete ? "/step" : ""}`;
    materials.add(material);
    return material;
  };
  try {
    model.root.traverseVisible((source) => {
      if (!(source instanceof Mesh)) return;
      let discrete = false;
      for (let parent = source.parent; parent; parent = parent.parent)
        if (parent.userData.characterCloth?.visibilityOnly) discrete = true;
      if (Object.keys(source.geometry.morphAttributes).length)
        throw new Error("Crowd morphs must be resolved before instancing");
      const geometry = source.geometry.clone();
      discardCharacterLabels(geometry);
      // All parts share instance order, transforms, tint and lifetime within this crowd.
      const first = meshes[0];
      const mesh = new InstancedMesh(geometry, source.material, first ? 0 : capacity);
      meshes.push(mesh);
      if (first) {
        mesh.instanceMatrix = first.instanceMatrix;
        mesh.instanceColor = first.instanceColor;
      } else {
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        if (options.effects) {
          mesh.setColorAt(0, color);
          mesh.instanceColor?.setUsage(DynamicDrawUsage);
        }
      }
      for (const name of ["position", "normal"] as const) {
        const attribute = geometry.getAttribute(name);
        if (!attribute) continue;
        const values = new Float32Array(attribute.count * 3);
        for (let i = 0; i < attribute.count; i++) {
          values[i * 3] = attribute.getX(i);
          values[i * 3 + 1] = attribute.getY(i);
          values[i * 3 + 2] = attribute.getZ(i);
        }
        geometry.setAttribute(name, new Float32BufferAttribute(values, 3));
      }
      let compact = true;
      if (source instanceof SkinnedMesh) {
        if (source.skeleton !== model.skeleton)
          throw new Error("Crowd pieces must share the canonical rig");
        geometry.applyMatrix4(source.bindMatrix);
        compact = compactCrowdSkin(geometry);
      } else {
        let parent = source.parent;
        let joint = -1;
        while (parent && joint < 0) {
          joint =
            atlas.attachments.get(parent) ??
            (parent instanceof Bone ? model.skeleton.bones.indexOf(parent) : -1);
          parent = parent.parent;
        }
        if (joint < 0) throw new Error("Crowd equipment needs a canonical attachment");
        const bind = new Matrix4().multiplyMatrices(inverseRoot, source.matrixWorld);
        geometry.applyMatrix4(bind);
        geometry.getAttribute("characterFlameOrigin")?.applyMatrix4(bind);
        // A reflected socket becomes geometry here, so preserve the source renderer's front-face orientation.
        if (bind.determinant() < 0) {
          if (!geometry.index)
            geometry.setIndex(
              Array.from(
                { length: geometry.getAttribute("position").count },
                (_, i) => i,
              ),
            );
          const index = geometry.index;
          if (index)
            for (let i = 0; i < index.count; i += 3) {
              const next = index.getX(i + 1);
              index.setX(i + 1, index.getX(i + 2));
              index.setX(i + 2, next);
            }
          const tangent = geometry.getAttribute("tangent");
          if (tangent)
            for (let i = 0; i < tangent.count; i++) tangent.setW(i, -tangent.getW(i));
        }
        const vertices = geometry.getAttribute("position").count,
          indices = new Uint16Array(vertices).fill(joint),
          weights = new Float32Array(vertices).fill(1);
        geometry.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 1));
        geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 1));
      }
      const extra = geometry.hasAttribute("skinWeight1"),
        floor = geometry.hasAttribute("_cloth_floor");
      if (geometry.hasAttribute("characterFlameOrigin")) {
        flameTime ??= new InstancedBufferAttribute(
          new Float32Array(capacity * 2),
          2,
        ).setUsage(DynamicDrawUsage);
        geometry.setAttribute("characterFlameTime", flameTime);
      }
      if (blink) geometry.setAttribute("crowdBlink", blink);
      geometry.setAttribute("crowdPose", pose);
      if (options.effects) geometry.setAttribute("crowdOpacity", opacity);
      geometry.boundingBox = atlas.bounds.clone();
      geometry.boundingSphere = atlas.bounds.getBoundingSphere(new Sphere());
      mesh.material = Array.isArray(source.material)
        ? source.material.map((material) =>
            patch(material, extra, floor, compact, false, discrete),
          )
        : patch(source.material, extra, floor, compact, false, discrete);
      mesh.customDepthMaterial = patch(
        new MeshDepthMaterial({ depthPacking: RGBADepthPacking }),
        extra,
        floor,
        compact,
        true,
        discrete,
      );
      mesh.customDistanceMaterial = patch(
        new MeshDistanceMaterial(),
        extra,
        floor,
        compact,
        true,
        discrete,
      );
      mesh.castShadow = source.castShadow;
      mesh.receiveShadow = source.receiveShadow;
      mesh.count = 0;
      container.add(mesh);
    });
    const instances = meshes[0];
    if (!instances) throw new Error("Character crowd has no visible geometry");
    // Each outfit reserves the whole crowd capacity. Only its visible prefix
    // is drawn, and every element in that prefix is rewritten on each commit.
    const uploads = [
      instances.instanceMatrix,
      instances.instanceColor,
      pose,
      blink,
      flameTime,
      options.effects ? opacity : undefined,
    ].flatMap((attribute) =>
      attribute ? [{ attribute, range: { start: 0, count: 0 } }] : [],
    );
    return {
      container,
      dispose,
      /** Begin a retained-buffer update; the caller supplies only currently visible members. */
      begin: (camera?: Camera) => {
        count = 0;
        bounds.makeEmpty();
        cull = !!camera;
        if (camera)
          frustum.setFromProjectionMatrix(
            projection.multiplyMatrices(
              camera.projectionMatrix,
              camera.matrixWorldInverse,
            ),
          );
      },
      /** Append one independently posed figure; zero allocation is needed in the caller's frame loop. */
      add: (
        matrix: Matrix4,
        clip: string,
        seconds: number,
        loop = true,
        effect?: { opacity?: number; tint?: number },
      ) => {
        if (disposed) return;
        placed.copy(atlas.bounds).applyMatrix4(matrix);
        if (cull && !frustum.intersectsBox(placed)) return;
        if (count >= capacity) throw new Error("Character crowd exceeds its capacity");
        atlas.sample(clip, seconds, loop, sampled);
        pose.setXYZ(count, sampled.x, sampled.y, sampled.z);
        const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
        blink?.setX(count, characterBlink(clip, time));
        flameTime?.setXY(
          count,
          time % 128,
          clip === "die"
            ? (loop ? time % defeatDuration : Math.min(time, defeatDuration)) /
                defeatDuration
            : 0,
        );
        if (options.effects)
          opacity.setX(count, Math.max(0, Math.min(1, effect?.opacity ?? 1)));
        instances.setMatrixAt(count, matrix);
        if (options.effects)
          instances.setColorAt(count, color.setHex(effect?.tint ?? 0xffffff));
        bounds.union(placed);
        count++;
      },
      /** Upload matrices and pose rows once; conservative animated bounds serve culling and shadow-camera fitting. */
      commit: () => {
        if (disposed) return;
        if (count) {
          for (const { attribute, range } of uploads) {
            // Three clears the ranges after upload. Reuse the same record even
            // when a skipped frame left the previous range pending.
            attribute.clearUpdateRanges();
            if (count < capacity) {
              range.count = count * attribute.itemSize;
              attribute.updateRanges.push(range);
            }
            attribute.needsUpdate = true;
          }
        }
        for (const mesh of meshes) {
          mesh.count = count;
          mesh.visible = count > 0;
          mesh.boundingBox ??= new Box3();
          mesh.boundingBox.copy(bounds);
          mesh.boundingSphere ??= new Sphere();
          bounds.getBoundingSphere(mesh.boundingSphere);
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Crowd vertices are posed only on the GPU. Keep each active influence at source precision. */
const compactCrowdSkin = (geometry: BufferGeometry) => {
  const weights = geometry.getAttribute("skinWeight");
  const joints = geometry.getAttribute("skinIndex");
  if (
    !(weights instanceof BufferAttribute) ||
    !(joints instanceof BufferAttribute) ||
    weights.itemSize !== 4 ||
    joints.itemSize !== 4 ||
    weights.count !== joints.count ||
    "isFloat16BufferAttribute" in weights ||
    "isFloat16BufferAttribute" in joints
  )
    return false;
  let width = 1;
  for (let i = 0; i < weights.count; i++) {
    if (weights.getZ(i) !== 0 || weights.getW(i) !== 0) return false;
    if (weights.getY(i) !== 0) width = 2;
  }
  for (const name of ["skinIndex", "skinWeight"]) {
    const source = name === "skinIndex" ? joints : weights;
    const values = source.array.slice(0, source.count * width);
    for (let i = 0; i < source.count; i++) {
      values[i * width] = source.array[i * 4] ?? 0;
      if (width === 2) values[i * width + 1] = source.array[i * 4 + 1] ?? 0;
    }
    const packed = new BufferAttribute(values, width, source.normalized);
    packed.gpuType = source.gpuType;
    geometry.setAttribute(name, packed);
  }
  return true;
};

// Rigid equipment and sparse skinning avoid fetching four pose matrices for one active influence.
const activeBonesShader = `
  #ifdef USE_SKINNING
    mat4 boneMatX = skinWeight.x > 0.0 ? getBoneMatrix(skinIndex.x) : mat4(0.0);
    mat4 boneMatY = skinWeight.y > 0.0 ? getBoneMatrix(skinIndex.y) : mat4(0.0);
    #ifdef CROWD_COMPACT_SKIN
      // WebGL fills missing w with one. Zero its matrix in every pass.
      mat4 boneMatZ = mat4(0.0);
      mat4 boneMatW = mat4(0.0);
    #else
      mat4 boneMatZ = skinWeight.z > 0.0 ? getBoneMatrix(skinIndex.z) : mat4(0.0);
      mat4 boneMatW = skinWeight.w > 0.0 ? getBoneMatrix(skinIndex.w) : mat4(0.0);
    #endif
  #endif
`;

const boneShader = `
  uniform mat4 bindMatrix;
  uniform mat4 bindMatrixInverse;
  uniform highp sampler2D crowdBones;
  attribute vec3 crowdPose;
  mat4 crowdBoneFrame(int bone, int frame) {
    int x = bone * 3;
    return transpose(mat4(texelFetch(crowdBones, ivec2(x, frame), 0),
      texelFetch(crowdBones, ivec2(x + 1, frame), 0),
      texelFetch(crowdBones, ivec2(x + 2, frame), 0),
      vec4(0.0, 0.0, 0.0, 1.0)));
  }
  mat4 getBoneMatrix(const in float index) {
    #ifdef CROWD_STEP_VISIBILITY
      mat4 first = crowdBoneFrame(int(index), int(crowdPose.x));
      mat4 next = crowdBoneFrame(int(index), int(crowdPose.y));
      // The exact release key is an atlas row: retain its preceding state until that row is reached.
      if (dot(first[0].xyz, first[0].xyz) == 0.0 || dot(next[0].xyz, next[0].xyz) == 0.0)
        return first;
      return first * (1.0 - crowdPose.z) + next * crowdPose.z;
    #else
    return crowdBoneFrame(int(index), int(crowdPose.x)) * (1.0 - crowdPose.z)
      + crowdBoneFrame(int(index), int(crowdPose.y)) * crowdPose.z;
    #endif
  }
`;
