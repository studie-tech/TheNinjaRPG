import type { AnimationClip, Camera, Material } from "three";
import {
  Bone,
  Box3,
  Color,
  DynamicDrawUsage,
  Float16BufferAttribute,
  Float32BufferAttribute,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Mesh,
  MeshDepthMaterial,
  MeshDistanceMaterial,
  type Object3D,
  RGBADepthPacking,
  SkinnedMesh,
  Sphere,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import type { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import {
  bindCrowdHand,
  createCharacterPoseAtlas,
  type createCharacterPoseTextures,
  createLiveCharacterPoses,
} from "@/libs/rendering/world3d/characterPoseAtlas";
import {
  characterBlink,
  hasCharacterEyes,
} from "@/libs/rendering/world3d/characterShading";
import {
  createCharacterSilhouette,
  isRaiderGear,
  registerDecoySkin,
  registerRaiderSilhouette,
} from "@/libs/rendering/world3d/characterSilhouette";
import {
  activeBonesShader,
  compactSkinInfluences,
  extendCharacterSkinShader,
} from "@/libs/rendering/world3d/characterSkinning";
import { discardCharacterLabels } from "@/libs/rendering/world3d/modelRegions";

export type CrowdAppearance = {
  opacity?: number;
  tint?: number;
  /** Receives the posed wrist in crowd space when the rig has a throwing hand. */
  rightHand?: Vector3;
  /** Receives the grip of a drawn bow when the archer is visible. */
  bowGrip?: Vector3;
};

/**
 * Batch one modular appearance across independently placed and timed figures, including equipment and shadows.
 * The caller retains the model and its media leases until the crowd is disposed; arena hit tests use simulation positions.
 */
export const createCharacterCrowd = (
  model: Pick<ReturnType<typeof createCharacterModel>, "root" | "skeleton" | "bowGrip">,
  clips: readonly AnimationClip[],
  capacity: number,
  options: {
    effects?: boolean;
    invalidate?: () => void;
    textures?: ReturnType<typeof createCharacterPoseTextures>;
    fitted?: Parameters<typeof createCharacterPoseAtlas>[3];
    liveBounds?: Box3;
    liveSockets?: readonly Object3D[];
  } = {},
) => {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 1024)
    throw new Error("Character crowd needs a bounded capacity");
  const atlas = options.liveBounds
      ? createLiveCharacterPoses(
          model,
          capacity,
          options.liveBounds,
          options.liveSockets,
        )
      : createCharacterPoseAtlas(model, clips, options.textures, options.fitted),
    defeatDuration = clips.find((clip) => clip.name === "die")?.duration ?? 1,
    container = new Group(),
    fitted = !!(options.liveBounds || options.fitted),
    silhouette = createCharacterSilhouette(options.invalidate, fitted),
    pose = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(
      DynamicDrawUsage,
    ),
    opacity = new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
      DynamicDrawUsage,
    ),
    color = new Color(),
    meshes: InstancedMesh[] = [],
    morphs: { mesh: InstancedMesh; source: Mesh }[] = [],
    materials = new Set<Material>(),
    bounds = new Box3(),
    placed = new Box3(),
    sampled = new Vector3();
  const frustum = new Frustum(),
    projection = new Matrix4(),
    drawProjection = new Matrix4();
  let sampleHand: ReturnType<typeof bindCrowdHand>,
    sampleBow: ReturnType<typeof bindCrowdHand>;
  const blink = hasCharacterEyes(model.root)
    ? new InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(
        DynamicDrawUsage,
      )
    : undefined;
  let flameTime: InstancedBufferAttribute | undefined;
  let cull = false,
    colourCamera: Camera | undefined,
    visibleCount = 0;
  model.root.updateMatrixWorld(true);
  const inverseRoot = model.root.matrixWorld.clone().invert();
  let disposed = false,
    count = 0;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    silhouette.restore();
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
    draped = false,
  ) => {
    const material = depth ? source : source.clone(),
      before = source.onBeforeCompile,
      key = source.customProgramCacheKey();
    Object.assign(material, {
      defines: {
        ...("defines" in material ? material.defines : {}),
        USE_SKINNING: "",
        ...(compact ? { CROWD_COMPACT_SKIN: "" } : {}),
        ...(options.liveBounds ? { CROWD_LIVE_POSE: "" } : {}),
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
      // The cloth points are already skinned in crowd space. Use the same
      // row pair as the rest of the body, including in the shadow passes.
      if (draped)
        shader.vertexShader =
          "attribute vec4 crowdDrape;\n" +
          shader.vertexShader
            .replace(
              "#include <begin_vertex>",
              `#include <begin_vertex>
       if (crowdDrape.x < 0.0) {
        int col = int(-crowdDrape.x);
        float stride = mix(texelFetch(crowdBones,ivec2(col,int(crowdPose.x)),0).w,
                           texelFetch(crowdBones,ivec2(col,int(crowdPose.y)),0).w,crowdPose.z);
        transformed += stride * crowdDrape.yzw;
       }`,
            )
            .replace(
              "#include <project_vertex>",
              `if (crowdDrape.x > 0.0) {
        transformed = mix(texelFetch(crowdBones,ivec2(int(crowdDrape.x),int(crowdPose.x)),0).xyz,
                        texelFetch(crowdBones,ivec2(int(crowdDrape.x),int(crowdPose.y)),0).xyz,crowdPose.z);
       } else if (crowdDrape.x < 0.0) {
        transformed.y = max(transformed.y, 0.0007);
       }
       #include <project_vertex>`,
            );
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
      `${key}/crowd-pose-v5/${!!options.liveBounds}/${compact}/${extra}/${floor}/${depth}/${!!options.effects}${discrete ? "/step" : ""}${draped ? "/drape" : ""}`;
    materials.add(material);
    return material;
  };
  try {
    model.root.traverseVisible((source) => {
      if (!(source instanceof Mesh)) return;
      let discrete = false;
      for (let parent = source.parent; parent; parent = parent.parent)
        if (parent.userData.characterCloth?.visibilityOnly) discrete = true;
      const drape = atlas.drape?.mesh === source ? atlas.drape : undefined;
      const targets = Object.keys(source.geometry.morphAttributes);
      if (
        targets.length &&
        ((!options.liveBounds && !drape) ||
          targets.length !== 1 ||
          targets[0] !== "position" ||
          source.geometry.morphTargetsRelative !== source instanceof SkinnedMesh ||
          (source instanceof SkinnedMesh &&
            source.morphTargetDictionary?.Stride !== 0) ||
          !source.morphTargetInfluences?.length)
      )
        throw new Error("Crowd morphs must be resolved before instancing");
      const geometry = source.geometry.clone();
      if (drape) {
        const cloth = options.fitted?.drape,
          hem = cloth?.hem;
        if (cloth && hem) {
          // A positive index reads the solved cloak. A negative index applies the
          // matching stride to the robe in bind space before its joints move.
          const column = drape.columns[cloth.start],
            delta = geometry.morphAttributes.position?.[0];
          if (
            !column ||
            !delta ||
            hem.start < 0 ||
            hem.count <= 0 ||
            hem.start + hem.count > delta.count
          )
            throw new Error("Missing robe stride");
          const stream = new Float16BufferAttribute(drape.columns.length * 4, 4);
          delta.applyMatrix3(new Matrix3().setFromMatrix4(drape.mesh.bindMatrix));
          for (let i = 0; i < drape.columns.length; i++)
            stream.setX(i, drape.columns[i] ?? 0);
          for (let i = hem.start; i < hem.start + hem.count; i++)
            stream.setXYZW(i, -column, delta.getX(i), delta.getY(i), delta.getZ(i));
          geometry.setAttribute("crowdDrape", stream);
        } else
          geometry.setAttribute(
            "crowdDrape",
            new Uint16BufferAttribute(drape.columns, 1),
          );
        geometry.morphAttributes = {};
        targets.length = 0;
      }
      // A falling hero releases the mounting tabs. Its walking doubles
      // still carry the whole weapon on their backs.
      if (options.liveBounds && source.userData.walkMount)
        geometry.setDrawRange(0, Infinity);
      discardCharacterLabels(geometry);
      // All parts share instance order, transforms, tint and lifetime within this crowd.
      const first = meshes[0];
      const mesh = new InstancedMesh(geometry, source.material, first ? 0 : capacity);
      if (fitted) mesh.name = source.name;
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
        if (targets.length) {
          // A stride offset is a direction. The bind translation belongs to the base.
          const linear = new Matrix3().setFromMatrix4(source.bindMatrix);
          for (const shape of geometry.morphAttributes.position ?? [])
            shape.applyMatrix3(linear);
        }
        compact = compactSkinInfluences(geometry);
        if (fitted && (source.name === "Body" || source.name === "Hair"))
          registerDecoySkin(
            geometry,
            (drape && options.fitted?.drape?.neutral) ?? source.geometry,
          );
      } else {
        let parent = source.parent;
        let joint = atlas.attachments.get(source) ?? -1;
        while (parent && joint < 0) {
          joint =
            atlas.attachments.get(parent) ??
            (parent instanceof Bone ? model.skeleton.bones.indexOf(parent) : -1);
          parent = parent.parent;
        }
        if (joint < 0) throw new Error("Crowd equipment needs a canonical attachment");
        const bind = new Matrix4().multiplyMatrices(inverseRoot, source.matrixWorld);
        if (fitted && source.parent instanceof Bone && !atlas.attachments.has(source)) {
          // A sampled skeleton can already be in motion. Rigid items are in
          // their bone's local frame and need the bind pose exactly once.
          const inverse = model.skeleton.boneInverses[joint];
          if (!inverse) throw new Error("Missing crowd attachment bind pose");
          bind.copy(inverse).invert().multiply(source.matrix);
        }
        geometry.applyMatrix4(bind);
        if (targets.length) {
          // Absolute morph positions need the same bind transform as the base.
          for (const shape of geometry.morphAttributes.position ?? [])
            shape.applyMatrix4(bind);
        }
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
        } else if (options.fitted && isRaiderGear(source.name)) {
          registerDecoySkin(geometry, source.geometry);
        }
        const vertices = geometry.getAttribute("position").count,
          indices = new Uint16Array(vertices).fill(joint),
          weights = new Float32Array(vertices).fill(1);
        geometry.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 1));
        geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 1));
      }
      if (targets.length) {
        // Three sizes the weight texture from the first write's instance count.
        mesh.count = capacity;
        mesh.setMorphAt(0, source);
        morphs.push({ mesh, source });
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
            patch(material, extra, floor, compact, false, discrete, !!drape),
          )
        : patch(source.material, extra, floor, compact, false, discrete, !!drape);
      const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
      const distance = new MeshDistanceMaterial();
      if (options.fitted) {
        if (source.customDepthMaterial)
          depth.onBeforeCompile = source.customDepthMaterial.onBeforeCompile;
        if (source.customDistanceMaterial)
          distance.onBeforeCompile = source.customDistanceMaterial.onBeforeCompile;
      }
      mesh.customDepthMaterial = patch(
        depth,
        extra,
        floor,
        compact,
        true,
        discrete,
        !!drape,
      );
      mesh.customDistanceMaterial = patch(
        distance,
        extra,
        floor,
        compact,
        true,
        discrete,
        !!drape,
      );
      if (options.fitted) registerRaiderSilhouette(mesh);
      mesh.castShadow = source.castShadow;
      mesh.receiveShadow = source.receiveShadow;
      // Shadow passes and other cameras retain the entire batch and its bounds.
      mesh.onBeforeRender = (_renderer, _scene, camera) => {
        // A resize can reframe a paused scene without rebuilding its crowd.
        if (
          colourCamera &&
          camera === colourCamera &&
          visibleCount < count &&
          drawProjection
            .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
            .equals(projection)
        )
          mesh.count = visibleCount;
      };
      mesh.onAfterRender = () => {
        if (colourCamera) mesh.count = count;
      };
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
      /** Keep offscreen casters in shadow draws without colouring them. */
      begin: (camera?: Camera, keepShadowCasters = false) => {
        count = visibleCount = 0;
        bounds.makeEmpty();
        cull = !!camera && !keepShadowCasters;
        // Row-indexed live poses and morph textures must keep their original slots.
        colourCamera =
          keepShadowCasters && !options.liveBounds && !morphs.length
            ? camera
            : undefined;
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
        effect?: CrowdAppearance,
      ) => {
        if (disposed) return;
        placed.copy(atlas.bounds).applyMatrix4(matrix);
        const visible = (!cull && !colourCamera) || frustum.intersectsBox(placed);
        if (!visible && cull) return;
        if (count >= capacity) throw new Error("Character crowd exceeds its capacity");
        const slot = colourCamera && visible ? visibleCount++ : count;
        // Move the displaced offscreen row to the end. Visible order stays
        // stable and every matrix, pose and effect still travels together.
        if (slot !== count)
          for (const { attribute } of uploads) attribute.copyAt(count, attribute, slot);
        atlas.sample(clip, seconds, loop, sampled, slot);
        pose.setXYZ(slot, sampled.x, sampled.y, sampled.z);
        for (const { mesh, source } of morphs) mesh.setMorphAt(slot, source);
        if (effect?.rightHand) {
          sampleHand ??= bindCrowdHand(model, atlas.texture);
          sampleHand?.(sampled, effect.rightHand).applyMatrix4(matrix);
        }
        if (effect?.bowGrip && model.bowGrip && visible) {
          sampleBow ??= bindCrowdHand(model, atlas.texture, model.bowGrip);
          sampleBow?.(sampled, effect.bowGrip).applyMatrix4(matrix);
        }
        const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
        blink?.setX(slot, characterBlink(clip, time));
        flameTime?.setXY(
          slot,
          time % 128,
          clip === "die"
            ? (loop ? time % defeatDuration : Math.min(time, defeatDuration)) /
                defeatDuration
            : 0,
        );
        if (options.effects)
          opacity.setX(slot, Math.max(0, Math.min(1, effect?.opacity ?? 1)));
        instances.setMatrixAt(slot, matrix);
        if (options.effects)
          instances.setColorAt(slot, color.setHex(effect?.tint ?? 0xffffff));
        bounds.union(placed);
        count++;
      },
      /** Upload matrices and pose rows once; conservative animated bounds serve culling and shadow-camera fitting. */
      commit: (height = Infinity, prepare?: "silhouette") => {
        if (disposed) return;
        // A dormant batch can prime its resident indices without a pose or GPU upload.
        // A live family can still be outside the camera or waiting at the
        // spawn boundary. The idle queue may prepare its real projected size.
        if (count || prepare || (Number.isFinite(height) && height > 0))
          silhouette.update(container, height);
        if (prepare) return;
        if (count) {
          for (const { mesh } of morphs)
            if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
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
    #ifdef CROWD_LIVE_POSE
      // Live poses already include the final blend in a single atlas row.
      return crowdBoneFrame(int(index), int(crowdPose.x));
    #elif defined(CROWD_STEP_VISIBILITY)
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
