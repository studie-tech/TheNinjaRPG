import {
  BufferAttribute,
  BufferGeometry,
  MathUtils,
  Matrix4,
  MeshStandardMaterial,
  type Object3D,
  type Skeleton,
  SkinnedMesh,
  Texture,
  Vector3,
  Vector4,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { prepareCharacterIndices } from "@/libs/rendering/world3d/characterIndices";
import {
  cloneSilhouetteGarments,
  type FittedProjection,
  prepareFittedSilhouettes,
  registerGearParts,
  registerSilhouetteGarments,
} from "@/libs/rendering/world3d/characterSilhouette";
import type { FittedDyes } from "@/libs/rendering/world3d/fittedDyes";
import { applyFittedFace, type FittedFace } from "@/libs/rendering/world3d/fittedFace";
import type { FittedPatch } from "@/libs/rendering/world3d/fittedMarks";
import {
  createFittedAtlas,
  type PaintPriority,
} from "@/libs/rendering/world3d/fittedPaintClient";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { SpriteAppearance } from "@/validators/characterSprites";

export const starterParts = ["shirt", "pants", "sandals"] as const;
const fittedCloaks = [
  "hooded-cloak",
  "ragged-serpent-cloak",
  "plain-travel-cloak",
  "reef-mantle",
  "cloak",
  "wind-mantle",
  "backwear-a82035900a",
] as const;
const outerLayers = new Set([
  "chainmail",
  "shirt-sleeveless",
  "rugged-flak-jacket",
  "tactical-cuirass",
  "kitsune-armor",
  "plate",
  "leather",
  "ceremonial-wrap",
  "celestial-wrap",
  "long-sleeved-field-coat",
  "long-sleeved-field-wrap",
  "open-travel-kimono",
  "court-coat",
  "court-tailcoat",
  "leather-work-apron",
  "cellar-apron",
  "close-segmented-armour",
  "open-travel-kimono-short",
  "ragged-wrap-tunic",
  "segmented-field-vest",
  "tunic-43ca6c36b9",
  "wind-robe",
  "tunic-08a834ade5",
  "spiral-scout-wrap",
  "tunic-499b33e637",
  "single-shoulder-wrap",
  "tide-robe",
  "tide-regalia",
  "edged-field-coat",
  "cinder-mail",
  "tunic-97a397650b",
  "student-wrap-top",
  "cooper-regalia",
  "votive-cuirass",
  "linen-wrappings",
  "brawler-wrap-tunic",
  "tidebound-travel-coat",
  "water-wrap-tunic",
  "lapped-guard-cuirass",
  "tunic-aad010a02b",
  "field-wrap-top",
  "tunic-26461ceca3",
  "sleeved-segmented-cuirass",
  "sleeved-segmented-cuirass-neutral",
  "draped-field-tabard",
  "armarmour",
  "glacier-bracers",
  "padded-forearm-plates",
  "watch-bracers",
  "shoulders-4844969b1d",
  "shoulders-41990342d7",
  "shoulders-90ddb9d770",
  "crystal-guardian-armor",
  "belt-double",
  "scaled-serpent-cuirass",
  "scaled-serpent-tassets",
  "field-shoulder-guards",
  "quill-mantle",
  "road-shoulders",
  "reef-pauldrons",
  "lacquer-pauldrons",
  "flare-pauldrons",
  "talon-pauldrons",
  "watch-pauldrons",
  "low-neck-wrap",
  "neck-wrap",
  "bound-shin-guards",
  "rounded-knee-greaves",
  "skyglass-greaves",
  "ragged-guard-sash",
  "hanging-side-sash",
  "left-lapped-pauldron",
  "paired-serpent-pauldrons",
  "field-sash-pouch",
  "duelist-tails",
  "ranger-fringe",
  "crosswind-stole",
  ...fittedCloaks,
  "necklace",
  "beads",
  "scarf",
  "wrapped-forearm-plates",
  "fingerless-gloves",
  "gloves-564c192a68",
  "cloth-wrist-wraps",
  "field-armguards",
  "gloves-9c4435c2dd",
  "gloves-25562ed69d",
  "gloves-5a49182cce",
  "gloves",
  "ring",
  "bracelet",
  "gem",
] as const);
export const fittedParts = [
  ...starterParts,
  "leggings",
  "training-wrap-trousers",
  "trousers-bb15e97355",
  "trousers-21e129b314",
  "trousers-8e1879c02a",
  "shoes-eee79e3fc1",
  "shoes-f30e45cd9d",
  "shoes-731f9d5ace",
  "panelled-field-trousers",
  "watch-greaves",
  "loose-training-trousers",
  "loose-field-trousers",
  "field-wrap-trousers",
  "shoes-9c8907d1e0",
  "shoes-253094259c",
  "open-toe-training-sandals",
  "shorts",
  "robe",
  "pleiades-robe",
  "clockwork-robe",
  "tabi",
  "belt",
  "sash",
  "legarmour",
  "skirt",
  "boots",
  "glacier-boots",
  "footarmour",
  ...outerLayers,
] as const;
export type FittedPart = (typeof fittedParts)[number];

/** Resolve once in paint order. Equipment and cosmetic precedence live in the public appearance. */
export const wornFittedParts = (appearance: SpriteAppearance) =>
  fittedParts.filter((id) => appearance.layers.some((layer) => layer.profile === id));

/** Validate all skin indices against the same rest skeleton before merging indexed geometry. */
export const sharesFittedSkeleton = (body: SkinnedMesh, part: SkinnedMesh) =>
  part.bindMatrix.equals(body.bindMatrix) &&
  part.skeleton.bones.length === body.skeleton.bones.length &&
  part.skeleton.bones.every((bone, index) => {
    const rest = body.skeleton.boneInverses[index];
    return (
      rest &&
      bone.name === body.skeleton.bones[index]?.name &&
      part.skeleton.boneInverses[index]?.equals(rest)
    );
  });

// Before foot placement only the skin and the joints contributing to its
// sole samples need posed matrices. The draw traversal updates the whole rig.
const jointPath = (scene: Object3D, skeleton: Skeleton, indices: Iterable<number>) => {
  const path = new Set([scene]);
  const include = (bone: Object3D): boolean => {
    if (path.has(bone)) return true;
    if (!bone.parent || !include(bone.parent)) return false;
    path.add(bone);
    return true;
  };
  for (const index of indices) {
    const bone = skeleton.bones[index];
    if (!bone || !include(bone)) return;
  }
  return [...path];
};

const contactPlans = new WeakMap<
  readonly number[],
  ReturnType<typeof prepareContacts>
>();

// Feet share a handful of joints. Bind the fixed samples once and update each
// joint matrix once per pose, preserving Three's sum order and inverse bind.
const prepareContacts = (skin: SkinnedMesh, soles: readonly number[]) => {
  const { position, skinWeight, skinIndex } = skin.geometry.attributes;
  if (
    !(position instanceof BufferAttribute) ||
    !(skinWeight instanceof BufferAttribute) ||
    !(skinIndex instanceof BufferAttribute)
  )
    return;
  const bind = skin.bindMatrix.clone();
  const joints = new Map<number, Matrix4>();
  const samples = soles.map((index) => {
    const base = new Vector4(
      position.getX(index),
      position.getY(index),
      position.getZ(index),
      1,
    ).applyMatrix4(bind);
    const influences: { matrix: Matrix4; weight: number }[] = [];
    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(index, k);
      if (weight === 0) continue;
      const joint = skinIndex.getComponent(index, k);
      let matrix = joints.get(joint);
      if (!matrix) {
        matrix = new Matrix4();
        joints.set(joint, matrix);
      }
      influences.push({ matrix, weight });
    }
    return { base, influences };
  });
  const point = new Vector4();
  const paths = new WeakMap<Skeleton, Object3D[]>();
  const positionVersion = position.version,
    weightVersion = skinWeight.version,
    indexVersion = skinIndex.version;
  return {
    matches: (mesh: SkinnedMesh) =>
      position === mesh.geometry.attributes.position &&
      position.version === positionVersion &&
      skinWeight === mesh.geometry.attributes.skinWeight &&
      skinWeight.version === weightVersion &&
      skinIndex === mesh.geometry.attributes.skinIndex &&
      skinIndex.version === indexVersion &&
      bind.equals(mesh.bindMatrix),
    height: (mesh: SkinnedMesh, target: Vector3, scene?: Object3D) => {
      if (scene) {
        const { skeleton } = mesh;
        let path = paths.get(skeleton);
        if (path?.[0] !== scene) {
          path = jointPath(scene, skeleton, joints.keys());
          if (path) paths.set(skeleton, path);
        }
        if (path && mesh.parent === scene) {
          for (const joint of path) joint.updateWorldMatrix(false, false, true);
          // SkinnedMesh updates its inverse bind in updateMatrixWorld.
          mesh.updateMatrixWorld(true);
        } else scene.updateMatrixWorld(true);
      }
      const { bones, boneInverses } = mesh.skeleton;
      for (const [index, matrix] of joints) {
        const bone = bones[index],
          inverse = boneInverses[index];
        if (!bone || !inverse) throw new Error("Missing fitted contact joint");
        matrix.multiplyMatrices(bone.matrixWorld, inverse);
      }
      let low = Infinity;
      for (const { base, influences } of samples) {
        target.set(0, 0, 0);
        for (const { matrix, weight } of influences) {
          point.copy(base).applyMatrix4(matrix);
          target.x += point.x * weight;
          target.y += point.y * weight;
          target.z += point.z * weight;
        }
        low = Math.min(low, target.applyMatrix4(mesh.bindMatrixInverse).y);
      }
      return low;
    },
  };
};

/** Sample the current skin in body space after the complete pose has been applied. */
export const fittedSoleHeight = (
  skin: SkinnedMesh,
  soles: readonly number[],
  point: Vector3,
  scene?: Object3D,
) => {
  if (
    !skin.geometry.morphAttributes.position?.length &&
    skin.getVertexPosition === SkinnedMesh.prototype.getVertexPosition &&
    skin.applyBoneTransform === SkinnedMesh.prototype.applyBoneTransform
  ) {
    let plan = contactPlans.get(soles);
    if (!plan?.matches(skin)) {
      plan = prepareContacts(skin, soles);
      if (plan) contactPlans.set(soles, plan);
    }
    if (plan) return plan.height(skin, point, scene);
  }
  scene?.updateMatrixWorld(true);
  let low = Infinity;
  for (const index of soles)
    low = Math.min(low, skin.getVertexPosition(index, point).y);
  return low;
};

/** Read sole sample indices used to keep footwear in contact with the floor. */
export const fittedSoles = (part: SkinnedMesh): number[] => {
  const values: unknown = part.userData.soleSamples ?? [];
  if (
    !Array.isArray(values) ||
    !values.every(
      (v) =>
        Number.isInteger(v) &&
        v >= 0 &&
        v < part.geometry.getAttribute("position").count,
    )
  )
    throw new Error("Invalid foot contact samples");
  return values;
};

const atlas = (mesh: SkinnedMesh) => {
  const map = mesh.material instanceof MeshStandardMaterial ? mesh.material.map : null;
  if (!map?.image || map.flipY) throw new Error("Missing fitted clothing atlas");
  return map as Texture<HTMLImageElement | ImageBitmap>;
};

const paintMask = (mesh: SkinnedMesh) => {
  const mask =
    mesh.material instanceof MeshStandardMaterial ? mesh.material.emissiveMap : null;
  if (mask?.flipY) throw new Error("Invalid fitted mask orientation");
  return mask?.image as HTMLImageElement | ImageBitmap | undefined;
};

/** Detect a draped back layer among the visible garment slots. */
export const wearsFittedCloak = (slots: readonly FittedPart[]) =>
  fittedCloaks.some((cloak) => slots.includes(cloak));
const longPanel = { full: 889, medium: 435, distant: 291 };
const splitPanel = { full: 481, medium: 243, distant: 183 };
const hemTriangles: Partial<Record<FittedPart, Record<CharacterModelDetail, number>>> =
  {
    "ragged-guard-sash": { full: 240, medium: 132, distant: 88 },
    "hanging-side-sash": { full: 56, medium: 30, distant: 20 },
    skirt: { full: 884, medium: 432, distant: 288 },
    robe: longPanel,
    "pleiades-robe": longPanel,
    "clockwork-robe": longPanel,
    "tide-regalia": longPanel,
    "celestial-wrap": longPanel,
    "court-tailcoat": longPanel,
    "draped-field-tabard": splitPanel,
    "scaled-serpent-tassets": { full: 145, medium: 63, distant: 43 },
    "tidebound-travel-coat": longPanel,
    "water-wrap-tunic": splitPanel,
    "wind-robe": longPanel,
    "spiral-scout-wrap": splitPanel,
    "single-shoulder-wrap": splitPanel,
    "tide-robe": longPanel,
    "edged-field-coat": splitPanel,
    "brawler-wrap-tunic": splitPanel,

    "ceremonial-wrap": longPanel,
    "long-sleeved-field-coat": longPanel,
    "leather-work-apron": longPanel,
    "cellar-apron": longPanel,
    "open-travel-kimono": splitPanel,
    "court-coat": splitPanel,
    "long-sleeved-field-wrap": splitPanel,
  };
const trouserDetails = new Set<string>([
  "panelled-field-trousers",
  "watch-greaves",
  "loose-training-trousers",
  "field-wrap-trousers",
  "loose-field-trousers",
  "training-wrap-trousers",
  "trousers-bb15e97355",
  "trousers-21e129b314",
  "trousers-8e1879c02a",
]);
const raisedCollars = new Set<string>([
  "chainmail",
  "shirt-sleeveless",
  "rugged-flak-jacket",
  "tactical-cuirass",
  "scaled-serpent-cuirass",
  "ragged-wrap-tunic",
  "segmented-field-vest",
  "tunic-43ca6c36b9",
  "tunic-08a834ade5",
  "tunic-499b33e637",
  "cinder-mail",
  "tunic-97a397650b",
  "student-wrap-top",
  "votive-cuirass",
  "linen-wrappings",

  "close-segmented-armour",
  "sleeved-segmented-cuirass",
  "sleeved-segmented-cuirass-neutral",
  "lapped-guard-cuirass",
  "tunic-aad010a02b",
  "field-wrap-top",
  "tunic-26461ceca3",
]);

// The open panel sits at the end of the garment index. Reuse its vertices
// for the lining so the rest of the combined mesh can still cull back faces.
const garmentIndex = (
  source: BufferGeometry,
  triangles: number,
  start: number,
  count: number,
) => {
  const skipStart = count ? start : 0;
  const panel = triangles * 3,
    from = skipStart * 3,
    skip = count * 3;
  const index = source.index;
  if (
    !index ||
    index.count < from + skip + panel ||
    source.getAttribute("position").count > 65535
  )
    throw new Error("Missing garment panel");
  const visible = index.count - skip;
  const lined = new Uint16Array(visible + panel);
  lined.set(index.array.subarray(0, from));
  lined.set(index.array.subarray(from + skip), from);
  for (let i = 0; i < panel; i++) lined[visible + i] = index.getX(index.count - 1 - i);
  return new BufferAttribute(lined, 1);
};

const isRobe = (id: string) =>
  id === "robe" || id === "pleiades-robe" || id === "clockwork-robe";

/** Identify garments that supply the outer thigh surface. */
export const coversThighs = (id: FittedPart) =>
  id === "legarmour" || id === "skirt" || isRobe(id);

/** Identify sleeves and guards that supply the outer forearm surface. */
export const coversForearms = (id: FittedPart) =>
  id === "armarmour" ||
  id === "glacier-bracers" ||
  id === "watch-bracers" ||
  id === "padded-forearm-plates" ||
  id === "wrapped-forearm-plates" ||
  id === "field-armguards";

const collarTriangles = { full: 220, medium: 176, distant: 72 };
const shoulderTriangles = { full: 528, medium: 224, distant: 120 };
const cuffTriangles = { full: 384, medium: 240, distant: 96 };

type Cinch =
  | "bow-scarf"
  | "sash"
  | "kick-sash"
  | "hooded-cloak"
  | "plate"
  | "belt"
  | "watch"
  | "archer"
  | "cloaked-guard"
  | "staff";
const fitClothing = (
  body: SkinnedMesh,
  layers: readonly SkinnedMesh[],
  face: FittedFace | undefined,
  detail: CharacterModelDetail,
  cinch?: Cinch,
) => {
  const soleSamples = [...fittedSoles(body)];
  const layerRanges: Partial<Record<FittedPart, { start: number; count: number }>> = {};
  if (!soleSamples.length) throw new Error("Missing fitted foot contacts");
  // A shallow view adds neutral vertex colour to the painted skin without copying its attributes.
  const neutral = new BufferGeometry();
  neutral.index = body.geometry.index;
  let offset = body.geometry.getAttribute("position").count;
  neutral.attributes = {
    ...body.geometry.attributes,
    color: new BufferAttribute(new Uint8Array(offset * 4).fill(255), 4, true),
  };
  const geometryList = [neutral];
  const strides: { offset: number; delta: BufferAttribute }[] = [];
  const belt = layers.some(
    (x) => x.userData.profile === "belt" || x.userData.profile === "sash",
  );
  const shirtPaintOnly =
    detail === "distant" && layers.some((x) => x.userData.profile === "scarf");
  const overTrousers = layers.some(
    ({ userData: { profile } }) =>
      profile === "field-sash-pouch" ||
      (profile !== "skirt" && !isRobe(profile) && Object.hasOwn(hemTriangles, profile)),
  );
  const shoulderPlates = layers.some(
    (x) =>
      x.userData.profile === "field-shoulder-guards" ||
      x.userData.profile === "quill-mantle" ||
      x.userData.profile === "road-shoulders" ||
      x.userData.profile === "reef-pauldrons" ||
      x.userData.profile === "lacquer-pauldrons" ||
      x.userData.profile === "flare-pauldrons" ||
      x.userData.profile === "talon-pauldrons" ||
      x.userData.profile === "watch-pauldrons",
  );
  const armour = layers.some((x) => x.userData.profile === "close-segmented-armour");
  const bracers = layers.some((x) => coversForearms(x.userData.profile));
  const wrapped = layers.some(
    (x) => x.userData.profile === "low-neck-wrap" || x.userData.profile === "neck-wrap",
  );
  const coveredThighs = layers.some((x) => coversThighs(x.userData.profile));
  for (const layer of layers) {
    if (!sharesFittedSkeleton(body, layer))
      throw new Error("Incompatible garment skeleton");
    const id: FittedPart = layer.userData.profile;
    // The neck wrap encloses the cuirass collar. Its sleeves and chest remain painted.
    if (wrapped && raisedCollars.has(id)) continue;
    if (id === "leggings" && (belt || overTrousers || coveredThighs)) continue;
    if (overTrousers && (id === "pants" || id === "belt")) continue;
    if ((overTrousers || coveredThighs) && trouserDetails.has(id)) continue;
    // Shorts carry only the waistband. Pants also carry thigh straps.
    if (
      belt &&
      (layer.userData.profile === "shorts" ||
        (coveredThighs && layer.userData.profile === "pants"))
    )
      continue;
    // At distance the collar is the shirt's only raised surface.
    if (layer.userData.profile === "shirt" && shirtPaintOnly) continue;
    // A coat stores collar, optional flared cuffs and moving hem in that order.
    // Cut covered ranges from a private index, preserving every shared skin weight.
    const hem = hemTriangles[id]?.[detail] ?? 0;
    const ceremonial = id === "ceremonial-wrap" || id === "celestial-wrap";
    const cuffs =
      id === "open-travel-kimono" || id === "open-travel-kimono-short" || ceremonial;
    const collar =
      cuffs ||
      (hem > 0 &&
        id !== "skirt" &&
        !isRobe(id) &&
        id !== "draped-field-tabard" &&
        id !== "scaled-serpent-tassets" &&
        id !== "ragged-guard-sash" &&
        id !== "hanging-side-sash");
    const hideCollar =
      ((id === "plate" || collar) && wrapped) || (ceremonial && armour);
    const skip =
      (hideCollar ? collarTriangles[detail] : 0) +
      (cuffs && bracers ? cuffTriangles[detail] : 0) +
      (id === "plate" && shoulderPlates ? shoulderTriangles[detail] : 0);
    if (skip && skip * 3 === layer.geometry.index?.count) continue;
    const count = layer.geometry.getAttribute("position").count;
    layerRanges[id] = { start: offset, count };
    for (const i of fittedSoles(layer)) soleSamples.push(offset + i);
    offset += count;
    const source = layer.geometry;
    const target = source.morphAttributes.position?.[0];
    if (target) {
      if (
        !source.morphTargetsRelative ||
        !(target instanceof BufferAttribute) ||
        target.itemSize !== 3 ||
        target.count !== source.getAttribute("position").count ||
        source.morphAttributes.position?.length !== 1 ||
        layer.morphTargetDictionary?.Stride !== 0
      )
        throw new Error("Invalid garment stride target");
      strides.push({ offset: offset - target.count, delta: target });
    }
    if (target || skip || hem) {
      const rest = new BufferGeometry();
      rest.index =
        hem || skip
          ? garmentIndex(source, hem, hideCollar ? 0 : collarTriangles[detail], skip)
          : source.index;
      rest.attributes = source.attributes;
      geometryList.push(rest);
    } else geometryList.push(source);
  }
  const geometry = layers.length
    ? mergeGeometries(geometryList)
    : face
      ? body.geometry.clone()
      : body.geometry;
  if (!geometry) throw new Error("Incompatible garment geometry");
  if (detail === "full" && geometryList.length > 1)
    registerGearParts(geometry, geometryList);
  if (detail === "medium" && geometryList.length > 1)
    registerSilhouetteGarments(geometry, neutral.getAttribute("position").count);
  // The barrel guard has rigid wooden shells over an articulated undersuit.
  // Shape only the merged armour once, leaving the shared travel garment intact.
  const barrel = layerRanges["cooper-regalia"];
  if (barrel && cinch === "watch") {
    const pos = geometry.getAttribute("position");
    const weights = geometry.getAttribute("skinWeight");
    const joints = geometry.getAttribute("skinIndex");
    for (let i = barrel.start; i < barrel.start + barrel.count; i++) {
      const bone = body.skeleton.bones[joints.getX(i)];
      if (!bone) throw new Error("Missing barrel guard joint");
      const joint = bone.name;
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const side = Math.sign(x);
      if (joint === "Hips" || joint.startsWith("Spine")) {
        // Taper the staves between the hips and collar. Lift the flexible
        // diagonal strap above the hoops as the shoulders roll forward.
        const collar = MathUtils.clamp((y - 0.715) / 0.084, 0, 1);
        const belt = MathUtils.clamp((0.652 - y) / 0.085, 0, 1);
        const width = 0.64 + 0.29 * collar + 0.21 * belt;
        const depth = z < -0.01 ? 0.93 : 0.71 + 0.28 * belt;
        const strap = weights.getY(i) > 0.001 && y < 0.766 && z > -0.01;
        pos.setXYZ(i, x * width, y, (z + 0.01) * depth - 0.01 + (strap ? 0.008 : 0));
      } else if (joint.endsWith("ForeArm")) {
        // Follow the slant of the forearm in the bind pose.
        const cx = side * (0.131 + (0.676 - y) * 0.243);
        const cz = -0.029 + (0.676 - y) * 0.256;
        pos.setXYZ(i, cx + (x - cx) * 0.68, y, cz + (z - cz) * 0.675);
      } else if (joint.endsWith("Hand")) {
        // A closed fist needs a shorter gauntlet. Centre the striking
        // knuckles over the lead hand, keeping the rear cuff clear of the chin.
        const cx = side * (0.165 + (0.538 - y) * 0.12);
        const cz = 0.007 + (0.538 - y) * 0.245;
        pos.setXYZ(
          i,
          cx + (x - cx) * 0.92 - (side > 0 ? 0.011 : 0.006),
          0.534 + (y - 0.538) * 0.675,
          cz + (z - cz) * 0.92,
        );
      } else if (joint.endsWith("Arm")) {
        pos.setZ(i, z - Math.max(0, z + 0.025) * 0.34);
      } else if (joint.endsWith("UpLeg")) {
        // The wrist passes the knee and outer thigh on the way down.

        const edge = Math.max(0, Math.abs(x) - 0.08);
        pos.setX(i, x - side * edge * 0.43);
      }
    }
  }
  if (strides.length) {
    // Relative offsets outside the moving panel stay zero, including any pieces added after it.
    const delta = new BufferAttribute(new Float32Array(offset * 3), 3);
    delta.name = "Stride";
    for (const stride of strides)
      delta.array.set(stride.delta.array, 3 * stride.offset);
    geometry.morphAttributes.position = [delta];
    geometry.morphTargetsRelative = true;
  }
  // Fold the raised draw-side edge underneath the chin at full draw.
  if (cinch === "bow-scarf" && layerRanges.scarf) {
    const { start, count } = layerRanges.scarf;
    const pos = geometry.getAttribute("position");
    for (let i = start; i < start + count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      const fold =
        MathUtils.smoothstep(-x, 0.008, 0.034) * MathUtils.smoothstep(y, 0.802, 0.84);
      pos.setXY(i, x + 0.011 * fold, y - 0.018 * fold);
    }
  }
  // The simplified breastplate bows past the full-detail chest. Bring its
  // front face in under the guarding wrist, preserving the rim and padding.
  if (cinch === "plate" && layerRanges.plate && detail !== "full") {
    const { start, count } = layerRanges.plate;
    const pos = geometry.getAttribute("position");
    const taper = detail === "distant" ? 0.45 : 0.2;
    for (let i = start; i < start + count; i++) {
      const z = pos.getZ(i);
      if (z > 0.068) pos.setZ(i, z - (z - 0.068) * taper);
    }
  }
  // The right wrist braces against the upper tabard before sliding past the open hem.
  if (
    cinch === "archer" ||
    cinch === "watch" ||
    cinch === "staff" ||
    cinch === "cloaked-guard"
  ) {
    const pos = geometry.getAttribute("position");
    // Gather the cloak between the pauldrons so the rising arm passes beside it.
    const reef = layerRanges["reef-mantle"];
    const wrapCloak =
      (layerRanges["celestial-wrap"] ||
        layerRanges["shoulders-4844969b1d"] ||
        layerRanges["votive-cuirass"]) &&
      layerRanges["plain-travel-cloak"];
    const cape = layerRanges["ragged-serpent-cloak"] ?? wrapCloak ?? reef;
    if (
      cape &&
      (reef ||
        wrapCloak ||
        layerRanges["field-shoulder-guards"] ||
        cinch === "cloaked-guard" ||
        layerRanges["lacquer-pauldrons"] ||
        layers.some((x) => x.userData.profile === "ragged-wrap-tunic"))
    )
      for (let i = cape.start; i < cape.start + cape.count; i++) {
        const y = pos.getY(i),
          x = pos.getX(i);
        const gather = Math.max(0, 1 - Math.abs(y - 0.745) / 0.105);
        // The key shaft swings past the right edge below the belt.
        const waist =
          layerRanges["votive-cuirass"] && x < 0
            ? 0.12 * Math.max(0, 1 - Math.abs(y - 0.42) / 0.2)
            : 0;
        pos.setX(i, x * (1 - 0.5 * gather - waist));
      }
    // Fit the raised pauldron below the hood and the cape behind the high spikes.
    const talons = layerRanges["talon-pauldrons"];
    if (cinch === "cloaked-guard" && talons)
      for (let i = talons.start; i < talons.start + talons.count; i++) {
        const x = pos.getX(i);
        if (x < -0.16) {
          const y = pos.getY(i);
          pos.setY(i, y - Math.max(0, y - 0.779) * 0.47);
        }
      }
    if (cape && layerRanges.plate && cinch === "cloaked-guard")
      for (let i = cape.start; i < cape.start + cape.count; i++) {
        const y = pos.getY(i);
        if (y > 0.855 && pos.getZ(i) < -0.06) pos.setY(i, y - (y - 0.855) * 0.34);
      }
    // Tuck the right hip plate beneath the arm guard as the wearer rolls.
    const plates = layerRanges["scaled-serpent-tassets"];
    if (plates)
      for (let i = plates.start; i < plates.start + plates.count; i++) {
        const x = pos.getX(i);
        if (x < -0.06) pos.setX(i, x + (-0.06 - x) * 0.47);
      }
    const pads = layerRanges["padded-forearm-plates"];
    if (pads && plates && detail === "distant")
      for (let i = pads.start; i < pads.start + pads.count; i++) {
        const z = pos.getZ(i);
        if (z < -0.035 && pos.getX(i) < 0) pos.setZ(i, z + (-0.035 - z) * 0.26);
      }
    // Keep the fringe below the hood as the leading arm crosses the face.
    const fringe = layerRanges["ranger-fringe"];
    const maskedFringe =
      fringe && layers.some((x) => x.userData.profile === "ragged-wrap-tunic");
    if (fringe && cinch !== "archer")
      for (let i = fringe.start; i < fringe.start + fringe.count; i++) {
        const x = pos.getX(i);
        if (maskedFringe)
          pos.setZ(
            i,
            pos.getZ(i) - 0.02 * MathUtils.smoothstep(Math.abs(x), 0.135, 0.16),
          );
        pos.setY(
          i,
          pos.getY(i) -
            0.025 * MathUtils.smoothstep(Math.abs(x), 0.09, 0.13) -
            (maskedFringe ? 0.015 * MathUtils.smoothstep(Math.abs(x), 0.135, 0.16) : 0),
        );
      }
    // Tuck the high waistband under the archer's returning wrist.
    const pants = layerRanges.pants;
    if (cinch === "archer" && pants)
      for (let i = pants.start; i < pants.start + pants.count; i++) {
        const x = pos.getX(i);
        if (x < -0.07)
          pos.setX(
            i,
            x + (-0.07 - x) * 0.47 * MathUtils.smoothstep(pos.getY(i), 0.51, 0.555),
          );
      }
    // Seat the buckle inside the armoured glove as the forearm drops.
    const guardBelt = layerRanges.belt;
    if (guardBelt && layerRanges["gloves-9c4435c2dd"])
      for (let i = guardBelt.start; i < guardBelt.start + guardBelt.count; i++) {
        const x = pos.getX(i);
        if (x < -0.06) pos.setX(i, x + (-0.06 - x) * 0.33);
      }
    const train = layerRanges["duelist-tails"];
    if (train) {
      const joints = geometry.getAttribute("skinIndex"),
        weights = geometry.getAttribute("skinWeight"),
        hips = body.skeleton.bones.findIndex((b) => b.name === "Hips");
      if (hips < 0) throw new Error("Missing hip for duelist tails");
      const split = layers.some(
        (x) =>
          x.userData.profile === "open-travel-kimono" ||
          x.userData.profile === "sleeved-segmented-cuirass",
      );
      // Both tails hang from the same waist clasp. The knees swing independently.
      for (let i = train.start; i < train.start + train.count; i++) {
        joints.setXYZW(i, hips, 0, 0, 0);
        weights.setXYZW(i, 1, 0, 0, 0);
        const y = pos.getY(i);
        let x = pos.getX(i) * (1 - 0.32 * Math.max(0, 1 - Math.abs(y - 0.483) / 0.094)),
          z = pos.getZ(i);
        // The distant fold shares a long edge with the clasp. Keep its inner corner behind the gauntlet.
        if (detail === "distant") {
          x -=
            0.02 *
            MathUtils.smoothstep(x, -0.045, 0) *
            MathUtils.smoothstep(y, 0.495, 0.545);
          z = Math.min(z, -0.071);
        }
        if (split) {
          // Seat the tie behind the belt and outside the sweeping wrist.
          const tuck = 0.02 * MathUtils.smoothstep(y, 0.41, 0.54);
          x -= tuck;
          z -= tuck;
          const tie = MathUtils.smoothstep(y, 0.548, 0.574);
          x += 0.02 * tie;
          z += 0.032 * tie;
        }
        pos.setXYZ(i, x, y, z - 0.023 * MathUtils.smoothstep(0.55 - y, 0, 0.19));
      }
    }
    // Seat the rear pouch underneath the arm guard during the sweeping cut.
    const pouch = layerRanges["field-sash-pouch"];
    if (pouch && layerRanges["field-armguards"])
      for (let i = pouch.start; i < pouch.start + pouch.count; i++) {
        const z = pos.getZ(i);
        if (z < -0.072) pos.setZ(i, z + (-0.072 - z) * 0.6);
      }
    // Sweep the quills down the arm, leaving their bases on the shoulder.
    const quills = layerRanges["quill-mantle"] ?? layerRanges["talon-pauldrons"];
    if (quills)
      for (let i = quills.start; i < quills.start + quills.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const sweep = MathUtils.smoothstep(y, 0.727, 0.845);
        pos.setXYZ(
          i,
          x + Math.sign(x) * sweep * 0.018,
          y - 0.063 * sweep,
          z - 0.035 * sweep,
        );
      }
    // Tilt the long shoulder crystals away from the rising hood.
    const crystal = layerRanges["crystal-guardian-armor"];
    if (crystal)
      for (let i = crystal.start; i < crystal.start + crystal.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const spike =
          Math.max(0, y - 0.795) * MathUtils.smoothstep(Math.abs(x), 0.12, 0.15);
        pos.setXYZ(
          i,
          x + Math.sign(x) * spike * 0.33,
          y - spike * 0.41,
          z - spike * 0.12,
        );
      }
    // Sweep the shoulder tips back from the face. The bases stay on the plates.
    const masked =
      layerRanges["tunic-26461ceca3"] ?? layerRanges["close-segmented-armour"];
    const raised = layerRanges["lacquer-pauldrons"] ?? layerRanges["reef-pauldrons"];
    const flare = raised ?? layerRanges["flare-pauldrons"];
    if (flare)
      for (let i = flare.start; i < flare.start + flare.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const tip = Math.max(
          0,
          Math.abs(x) - (reef ? 0.114 : raised ? (masked ? 0.128 : 0.138) : 0.152),
        );
        pos.setY(i, y - tip * 1.04);
        pos.setZ(i, reef ? z + tip * 0.1 : z - tip * 0.9);
      }
    const guard =
      layerRanges["glacier-bracers"] ??
      layerRanges["watch-bracers"] ??
      (detail === "distant"
        ? (layerRanges["wrapped-forearm-plates"] ??
          layerRanges.armarmour ??
          layerRanges["field-armguards"])
        : undefined);
    // The short bracer shares a broad wrist plane with the glove in
    // the reduced cuirass. Seat it outward before the guard folds inward.
    const shortCuff =
      detail === "distant" &&
      layerRanges["sleeved-segmented-cuirass"] &&
      layerRanges["field-shoulder-guards"] &&
      layerRanges["panelled-field-trousers"];
    if (guard)
      for (let i = guard.start; i < guard.start + guard.count; i++) {
        const x = pos.getX(i),
          z = pos.getZ(i);
        if (x < 0) {
          pos.setZ(i, z + Math.max(0, -z - 0.023) * 0.325);
          if (shortCuff) pos.setX(i, x - 0.007);
        }
      }
    // Gather the mantle below the shoulder as the forearm swings back.
    // Draw the loose stole inside the wrist as the guard rolls.
    const stole = layerRanges["crosswind-stole"];
    if (stole)
      for (let i = stole.start; i < stole.start + stole.count; i++) {
        const x = pos.getX(i);
        if (x > 0.1) pos.setX(i, x - (x - 0.1) * 0.37);
      }
    const mantle = layerRanges["wind-mantle"];
    if (mantle)
      for (let i = mantle.start; i < mantle.start + mantle.count; i++) {
        const seam = Math.max(0, 1 - Math.abs(pos.getY(i) - 0.675) / 0.125);
        pos.setX(i, pos.getX(i) * (1 - 0.25 * seam));
      }
    for (const id of [
      "draped-field-tabard",
      "ragged-guard-sash",
      "tidebound-travel-coat",
      "hanging-side-sash",
      "spiral-scout-wrap",
      "court-tailcoat",
      "sash",
      "field-sash-pouch",
      "long-sleeved-field-wrap",
      "brawler-wrap-tunic",
      "leather-work-apron",
      "cellar-apron",
      "single-shoulder-wrap",
      "edged-field-coat",
      "long-sleeved-field-coat",
      "ceremonial-wrap",
      "celestial-wrap",
      "open-travel-kimono",
      "open-travel-kimono-short",
      "pleiades-robe",
      "water-wrap-tunic",
      "wind-robe",
    ] as const) {
      // Only the wrapped wrist brushes this hem as the palm braces the fall.
      if (id === "single-shoulder-wrap" && !layerRanges["cloth-wrist-wraps"]) continue;
      const panel = layerRanges[id];
      const sleeves =
        id === "ceremonial-wrap" ||
        id === "celestial-wrap" ||
        id === "open-travel-kimono" ||
        id === "open-travel-kimono-short";
      if (panel)
        for (let i = panel.start; i < panel.start + panel.count; i++) {
          const x = pos.getX(i),
            y = pos.getY(i);
          const wide = id !== "draped-field-tabard" && id !== "spiral-scout-wrap";
          // Keep the belt seam straight. Both tails of the torn sash swing near
          // the walking hands, while the other hems only meet the bracing wrist.
          if (reef && id === "hanging-side-sash" && x >= 0) {
            const z = pos.getZ(i);
            pos.setZ(i, z - Math.max(0, z - 0.038) * 0.86);
            continue;
          }
          if (x >= 0 && id !== "ragged-guard-sash") continue;
          // The flared sleeve hangs as low as the belt. Tuck it toward
          // the wrist before narrowing the hem below the bent knee.
          if (sleeves && y > 0.48 && x < -0.11) {
            const z = pos.getZ(i);
            pos.setZ(i, z + Math.max(0, -z - 0.032) * 0.43);
            continue;
          }
          if (id === "ceremonial-wrap" && y > 0.54)
            pos.setX(i, x - 0.012 * MathUtils.smoothstep(-x, 0.07, 0.11));
          const waist = y > 0.48;
          if (
            y > 0.54 &&
            (id === "brawler-wrap-tunic" ||
              id === "edged-field-coat" ||
              id === "long-sleeved-field-wrap" ||
              id === "court-tailcoat" ||
              id === "long-sleeved-field-coat" ||
              id === "cellar-apron" ||
              id === "single-shoulder-wrap" ||
              sleeves ||
              id === "pleiades-robe" ||
              id === "water-wrap-tunic" ||
              id === "wind-robe")
          )
            continue;

          if (cinch === "staff" && y < 0.48) continue;
          if (crystal && id === "ragged-guard-sash" && x < -0.05) {
            const z = pos.getZ(i);
            pos.setZ(i, z - Math.max(0, z - 0.063) * 0.42);
          }
          const width = wide ? (waist ? 0.88 : 0.82) : waist ? 0.93 : 0.91;
          // The crystal sash presses the lower fold inside the bracing hand.
          const fold = id === "celestial-wrap" && crystal && y < 0.4;
          pos.setX(i, x * (fold ? 0.72 : width));
        }
    }
  }
  // Seat the right edge under the wrist that braces the fall.
  if (
    (cinch === "belt" || (cinch === "watch" && layerRanges["tunic-26461ceca3"])) &&
    layerRanges.belt
  ) {
    const { start, count } = layerRanges.belt;
    const pos = geometry.getAttribute("position");
    for (let i = start; i < start + count; i++) {
      const x = pos.getX(i);
      pos.setX(
        i,
        x +
          (cinch === "watch" ? 0.004 : 0.002) *
            Math.min(1, Math.max(0, (-x - 0.015) / 0.04)),
      );
    }
  }
  // Gather the cloak between the throwing shoulders and pull the outer
  // corners clear of the star on the belt. Keep the hood seam anchored.
  if (cinch === "hooded-cloak" && layerRanges[cinch]) {
    const { start, count } = layerRanges[cinch];
    const pos = geometry.getAttribute("position");
    for (let i = start; i < start + count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      const shoulder = Math.max(0, Math.min(1, (y - 0.54) / 0.15, (0.875 - y) / 0.034));
      const hem = Math.max(0, Math.min(1, (0.51 - y) / 0.13));
      const lift =
        Math.max(0, Math.min(1, (y - 0.75) / 0.055, (0.88 - y) / 0.04)) *
        Math.max(0, Math.min(1, (Math.abs(x) - 0.042) / 0.021));
      pos.setY(i, y + 0.02 * lift);
      pos.setX(i, x * (1 - 0.3 * shoulder - 0.1 * hem));
    }
  }
  // The thrower's wrap rises over the right hip where the wrist braces the fall.
  // Leave room for both thighs to flex inside the pleats during a stride.
  if ((cinch === "sash" || cinch === "kick-sash") && layerRanges.sash) {
    const { start, count } = layerRanges.sash;
    const pos = geometry.getAttribute("position");
    for (let i = start; i < start + count; i++) {
      const x = pos.getX(i);
      const front = pos.getZ(i);
      // Fold the front pleat under the passing glove on the kick.
      const z = cinch === "kick-sash" && x < 0 && front > 0.04 ? front - 0.01 : front;
      const side =
        Math.min(1, Math.max(0, (0.028 - x) / 0.086)) *
        Math.min(1, Math.max(0, (z + 0.047) / 0.066));
      const y = pos.getY(i);
      pos.setY(i, y + side * 0.039);
      pos.setX(i, x * (1 - 0.055 * side) + Math.max(0, x - 0.06) * 0.14);
      pos.setZ(
        i,
        z +
          (0.013 * side + 0.006 * Math.min(1, Math.max(0, x / 0.06))) *
            Math.min(1, Math.max(0, (z - 0.032) / 0.019)),
      );
    }
  }
  if (face) applyFittedFace(geometry, face, neutral.getAttribute("position").count);
  return {
    geometry,
    soleSamples,
    layerRanges,
    dispose: () => {
      if (geometry !== body.geometry) geometry.dispose();
    },
  };
};

type PaintJob = PaintPriority & { wearers?: Set<FittedProjection> };

const paintClothing = (
  body: SkinnedMesh,
  layers: readonly SkinnedMesh[],
  dyes: FittedDyes,
  marks: readonly FittedPatch[],
  job: PaintJob,
  detail: CharacterModelDetail,
) => {
  const base = atlas(body);
  const tint = Boolean(dyes.skin || dyes.eyes || marks.length);
  if (!layers.length && !tint) {
    job.wearers = undefined;
    return { map: base, ready: Promise.resolve(), dispose: () => {} };
  }
  const paint = {
    base: { image: base.image, mask: tint ? paintMask(body) : undefined },
    layers: layers.map((layer) => {
      const profile: FittedPart = layer.userData.profile;
      return {
        image: atlas(layer).image,
        profile,
        mask: dyes[profile] ? paintMask(layer) : undefined,
        outer: outerLayers.has(layer.userData.profile),
      };
    }),
    marks,
    dyes,
  };
  const map = new Texture<HTMLCanvasElement | ImageBitmap>();
  const controller = new AbortController();
  // The wearer joins the atlas after paint starts. Read the set only when
  // a worker takes the job or the local canvas has finished painting.
  let submitted: ReturnType<typeof prepareFittedSilhouettes>;
  const prepare = () => {
    const wearers = job.wearers;
    job.wearers = undefined;
    if (!wearers?.size) return;
    submitted = prepareFittedSilhouettes(wearers);
    return submitted;
  };
  const ready = createFittedAtlas(paint, controller.signal, job, prepare)
    .then(async (image) => {
      if (!image) return;
      // A local canvas may follow a failed transfer. Reuse the submitted
      // inputs in that case, without repeating a successful worker cut.
      if (!("close" in image) && !controller.signal.aborted && detail === "distant") {
        const figures = submitted ?? prepare();
        if (figures) {
          const cuts = await prepareCharacterIndices(figures.inputs, controller.signal);
          if (cuts && !controller.signal.aborted) figures.accept(cuts);
        }
      }
      if (controller.signal.aborted) {
        disposeAtlas(image);
        return;
      }
      map.image = image;
      map.needsUpdate = true;
    })
    .finally(() => {
      submitted = undefined;
      job.wearers = undefined;
    });
  map.flipY = false;
  map.colorSpace = base.colorSpace;
  map.anisotropy = base.anisotropy;
  return {
    map,
    ready,
    dispose: () => {
      controller.abort();
      map.dispose();
      if (map.image) disposeAtlas(map.image);
    },
  };
};

const disposeAtlas = (image: HTMLCanvasElement | ImageBitmap) => {
  if ("close" in image) image.close();
  else image.width = image.height = 0;
};

// Contours change the surface but leave its UVs intact. Marks and dyes
// change the atlas without changing any vertices or skin weights.
type Surface = { fit: ReturnType<typeof fitClothing>; users: number };
type Painted = {
  paint: ReturnType<typeof paintClothing>;
  job: PaintJob;
  users: number;
};
const equipped = new WeakMap<
  SkinnedMesh,
  { surfaces: Map<string, Surface>; atlases: Map<string, Painted> }
>();

/** Share geometry and paint independently for the lifetime of their wearers. */
export const acquireFittedClothing = (
  body: SkinnedMesh,
  layers: readonly SkinnedMesh[],
  dyes: FittedDyes = {},
  marks: readonly FittedPatch[] = [],
  face?: FittedFace,
  detail: CharacterModelDetail = "full",
  initial = true,
  projection?: Omit<FittedProjection, "body">,
  cinch?: Cinch,
) => {
  const pieces = layers.map((item) => item.uuid);
  const shapeKey = JSON.stringify([detail, pieces, face, cinch]);
  const paintKey = JSON.stringify([
    detail,
    pieces,
    dyes.skin,
    dyes.eyes,
    marks.map((mark) => [mark.ref.sha256, mark.color]),
    layers.map((item) => dyes[item.userData.profile as FittedPart]),
  ]);
  let entries = equipped.get(body);
  if (!entries) {
    entries = { surfaces: new Map(), atlases: new Map() };
    equipped.set(body, entries);
  }
  const { surfaces, atlases } = entries;
  const surface = surfaces.get(shapeKey) ?? {
    fit: fitClothing(body, layers, face, detail, cinch),
    users: 0,
  };
  let painted = atlases.get(paintKey);
  if (!painted) {
    const job: PaintJob = {
      initialUsers: 0,
      wearers: detail === "full" ? undefined : new Set(),
    };
    try {
      painted = {
        job,
        paint: paintClothing(body, layers, dyes, marks, job, detail),
        users: 0,
      };
    } catch (error) {
      if (!surface.users) surface.fit.dispose();
      throw error;
    }
    atlases.set(paintKey, painted);
  }
  const wearer =
    painted.job.wearers && projection && Number.isFinite(projection.height)
      ? { ...projection, body: surface.fit.geometry }
      : undefined;
  if (wearer) painted.job.wearers?.add(wearer);
  if (!surface.users) surfaces.set(shapeKey, surface);
  surface.users++;
  painted.users++;
  if (initial) painted.job.initialUsers++;
  let released = false;
  return {
    ...surface.fit,
    ...painted.paint,
    dispose: () => {
      if (released) return;
      released = true;
      if (wearer) painted.job.wearers?.delete(wearer);
      if (initial) painted.job.initialUsers--;
      if (--surface.users === 0) {
        surfaces.delete(shapeKey);
        surface.fit.dispose();
      }
      if (--painted.users === 0) {
        atlases.delete(paintKey);
        painted.paint.dispose();
      }
    },
  };
};

/** Open the rear vent with the deeper knee bend on the blended pose. Both calves bind at identity. */
export const bindFittedStride = (skin: SkinnedMesh) => {
  if (!skin.geometry.morphAttributes.position?.length) return;
  const left = skin.skeleton.getBoneByName("LeftLeg");
  const right = skin.skeleton.getBoneByName("RightLeg");
  if (!left || !right) throw new Error("Missing stride joints");
  skin.updateMorphTargets();
  const weights = skin.morphTargetInfluences;
  if (!weights) throw new Error("Missing garment weights");
  return () => {
    const halfCos = Math.min(
      1,
      Math.abs(left.quaternion.w),
      Math.abs(right.quaternion.w),
    );
    const bend = Math.acos(halfCos) * (360 / Math.PI);
    weights[0] = Math.min(1, Math.max(0, (bend - 17) / 22));
  };
};

const neutralCloaks = new WeakMap<BufferGeometry, BufferGeometry>();

/** Walking copies need the original drape even when cloned during a knockdown. */
export const neutralCloak = (geometry: BufferGeometry) =>
  neutralCloaks.get(geometry) ?? geometry;

type LayerRange = { start: number; count: number };

/** Let the flexible edge settle without using the skirt to prop up the wearer. */
export const bindFittedDrape = (
  skin: SkinnedMesh,
  baseCount: number,
  {
    cloak,
    skirt,
    sash,
    highStole,
    tails,
    rightFold,
    braceHem,
    cutPanel,
    strapped,
  }: {
    cloak?: LayerRange;
    skirt?: LayerRange;
    sash?: LayerRange;
    highStole?: boolean;
    tails?: LayerRange;
    rightFold?: boolean;
    braceHem?: boolean;
    cutPanel?: LayerRange;
    strapped?: boolean;
  },
) => {
  const { geometry: source } = skin;
  // The merged surface belongs to all wearers. Keep the same vertex order
  // and atlas while isolating the moving positions on this rig.
  const geometry = cloneSilhouetteGarments(source, baseCount, cloak);
  neutralCloaks.set(geometry, source);
  skin.geometry = geometry;
  const cape =
    cloak && !highStole ? bindCape(skin, source, cloak, strapped) : undefined;
  // The high stole follows several neck joints, so project its edge like a skirt.
  const stole = cloak && highStole ? bindSkirt(skin, source, cloak, true) : undefined;
  const lower = sash ?? skirt;
  const hem = lower && bindSkirt(skin, source, lower, !!sash);
  const sweep = cutPanel && bindSkirt(skin, source, cutPanel, false);
  const panels = tails && bindSkirt(skin, source, tails, true, rightFold);
  return {
    dispose: () => geometry.dispose(),
    sample: (
      hurt: boolean,
      floor?: number,
      gather = 0,
      phase = 0,
      jab?: number,
      cut = 0,
    ) => {
      cape?.(hurt, floor, jab);
      stole?.(floor, 0);
      // The inner sash settles on top of the cloak folds.
      // Tuck the open hem only while the rear wrist slides past the knee.
      const tuck = braceHem
        ? MathUtils.smoothstep(phase, 0.47, 0.57) *
          (1 - MathUtils.smoothstep(phase, 0.68, 0.78))
        : 0;
      hem?.(floor !== undefined && sash ? floor + 0.018 : floor, gather, 0, tuck);
      panels?.(floor, 0, MathUtils.smoothstep(phase, 0.095, 0.34));
      if (sweep) {
        const press =
          MathUtils.smoothstep(cut, 0.45, 0.55) *
          (1 - MathUtils.smoothstep(cut, 0.68, 0.78));
        // A right-folded vent crosses the leading thigh under the passing grip.
        sweep(undefined, 0, 0, 0, rightFold ? press * 1.35 : press);
      }
    },
  };
};

const bindSkirt = (
  skin: SkinnedMesh,
  source: BufferGeometry,
  { start, count }: LayerRange,
  layeredSash: boolean,
  rightFold = false,
) => {
  const rest = source.getAttribute("position"),
    position = skin.geometry.getAttribute("position");
  const joints = source.getAttribute("skinIndex"),
    weights = source.getAttribute("skinWeight");
  const { bones, boneInverses } = skin.skeleton;
  const point = new Vector3(),
    up = new Vector3(),
    model = new Matrix4();
  const stride = source.morphAttributes.position?.[0];
  let changed = false;
  return (
    floor: number | undefined,
    gather: number,
    flare = 0,
    tuck = 0,
    press = 0,
  ) => {
    if (!changed && floor === undefined && !press) return;
    let touched = false;
    for (let i = start; i < start + count; i++) {
      if (!layeredSash && rest.getY(i) > 0.54) continue;
      point.fromBufferAttribute(rest, i);
      // The forward knee spreads the vent. Follow its open shape under the
      // passing wrist while keeping the boot edge and waistband pinned.
      if (press && stride && point.y > 0.267 && point.y < 0.43) {
        const weight = skin.morphTargetInfluences?.[0] ?? 0;
        const x = point.x + stride.getX(i) * weight;
        const z = point.z + stride.getZ(i) * weight;
        if (x > 0) {
          const fold =
            press *
            MathUtils.smoothstep(point.y, 0.267, 0.313) *
            (1 - MathUtils.smoothstep(point.y, 0.33, 0.39));
          const thigh =
            press *
            MathUtils.smoothstep(point.y, 0.326, 0.37) *
            (1 - MathUtils.smoothstep(point.y, 0.382, 0.43)) *
            MathUtils.smoothstep(z, 0.008, 0.05);
          const knee = 0.34 - point.y;
          point.x +=
            fold * (0.44 * (0.07 + 0.26 * knee - x) - 0.05 * z) - thigh * 0.008;
          point.z -= fold * 0.41 * (z + 0.18 * knee) + thigh * 0.012;
          point.y += fold * 0.005;
          touched = true;
        }
      }
      if (tuck && point.x < 0 && point.y < 0.48) {
        point.x *= 1 - 0.32 * tuck * MathUtils.smoothstep(0.48 - point.y, 0, 0.115);
        touched = true;
      }
      // Fan the back panels away from the rising heel during a backward fall.
      if (flare && point.y < 0.56) {
        const scale = flare * MathUtils.smoothstep(0.56 - point.y, 0, 0.105),
          angle = (rightFold ? 1.65 : -1.35) * scale;
        const x = point.x + 0.05,
          y = point.y - 0.56;
        const c = Math.cos(angle),
          s = Math.sin(angle);
        point.x = x * c - y * s - 0.05 - 0.03 * scale;
        point.y = x * s + y * c + 0.56;
        point.z -= scale * 0.069;
        touched = true;
      }
      // Draw the centre pleat up to the belt and spread the two panels
      // along the thighs. Leave the sewn edge and lower hem free.
      if (gather && point.z > 0 && point.y > 0.27 && point.y < 0.5) {
        const x = Math.abs(point.x),
          y = point.y;
        const amount =
          gather * Math.min(1, (y - 0.27) / 0.1, (0.5 - y) / 0.047, point.z / 0.04);
        const fold = Math.max(0, 1 - x / 0.023);
        const depth =
          0.034 +
          Math.min(0.0125, Math.max(0, (y - 0.39) * 0.4)) +
          Math.max(0, x - 0.038) * 0.16 -
          0.005 * fold;
        point.z -= amount * Math.max(0, point.z - depth);
        point.x += (Math.sign(point.x) * amount * Math.max(0, 0.084 - x)) / 6;
        point.y += amount * fold * Math.max(0, Math.min(0.492 - y, 2 * (y - 0.38)));
        touched = true;
      }
      position.setXYZ(i, point.x, point.y, point.z);
      if (floor === undefined) continue;
      const gap = floor + 0.0015 - skin.getVertexPosition(i, point).y;
      if (gap <= 0) continue;
      // Each panel follows several leg joints. Project the floor normal
      // back through their blended skin transform, including the bind pose.
      up.set(0, 0, 0);
      for (let j = 0; j < 4; j++) {
        const w = weights.getComponent(i, j);
        if (!w) continue;
        const id = joints.getComponent(i, j),
          bone = bones[id],
          inverse = boneInverses[id];
        if (!bone || !inverse) continue;
        const e = model
          .copy(skin.bindMatrixInverse)
          .multiply(bone.matrixWorld)
          .multiply(inverse)
          .multiply(skin.bindMatrix).elements;
        up.x += w * e[1];
        up.y += w * e[5];
        up.z += w * e[9];
      }
      point.fromBufferAttribute(position, i);
      const folds = Math.sin(point.y * 68 + point.x * 13);
      const lift = gap + Math.min(flare ? 0.0008 : 0.005, gap * 0.06) * (1 + folds);
      point.addScaledVector(up, lift / Math.max(0.01, up.lengthSq()));
      position.setXYZ(i, point.x, point.y, point.z);
      touched = true;
    }
    if (touched || changed) {
      // Off-camera wearers can advance for many frames between uploads.
      if (
        position instanceof BufferAttribute &&
        !position.updateRanges.some((range) => range.start === start * 3)
      )
        position.addUpdateRange(start * 3, count * 3);
      position.needsUpdate = true;
    }
    changed = touched;
  };
};

/** Yield to the bent knee, then gather the hem on the current support plane. */
const bindCape = (
  skin: SkinnedMesh,
  source: BufferGeometry,
  { start, count }: LayerRange,
  strapped = false,
) => {
  const { skeleton, geometry } = skin;
  // Free fabric starts below the lower strap of a back-mounted weapon.
  const hangingEdge = strapped ? 0.6 : 0.766;
  const spine = skeleton.getBoneByName("Spine2");
  const left = skeleton.getBoneByName("LeftLeg"),
    right = skeleton.getBoneByName("RightLeg"),
    forearm = skeleton.getBoneByName("LeftForeArm");
  const inverse = spine && skeleton.boneInverses[skeleton.bones.indexOf(spine)];
  if (!spine || !left || !right || !forearm || !inverse)
    throw new Error("Missing cloak joints");

  const rest = source.getAttribute("position"),
    position = geometry.getAttribute("position");
  const stride = source.morphAttributes.position?.[0];
  const p = new Vector3(),
    delta = new Vector3(),
    forward = new Vector3();
  const local = new Matrix4(),
    world = new Matrix4(),
    toSpine = new Matrix4(),
    model = new Matrix4();
  const depth = (bone: Object3D) => bone.getWorldPosition(p).applyMatrix4(toSpine).z;
  const down = new Vector3();
  let changed = false;
  return (hurt: boolean, floor?: number, jab?: number) => {
    // As the chest pitches forward, let the loose panel trail toward gravity.
    // The pinned shoulders and the end poses stay in their original positions.
    const weightDown =
      jab === undefined
        ? 0
        : 0.66 *
          MathUtils.smoothstep(jab, 0.09, 0.43) *
          (1 - MathUtils.smoothstep(jab, 0.48, 0.85));
    const active = hurt || floor !== undefined || weightDown > 0;
    if (!changed && !active) return;
    spine.updateWorldMatrix(true, false);
    skin.updateWorldMatrix(true, false);
    world.copy(spine.matrixWorld).multiply(inverse).multiply(skin.bindMatrix);
    toSpine.copy(world).invert();
    model.copy(skin.bindMatrixInverse).multiply(world);
    local.copy(model).invert();
    if (weightDown) {
      down.set(0, -1, 0).transformDirection(local).multiplyScalar(weightDown);
      down.y -= 1 - weightDown;
      down.normalize();
      down.y += 1;
    }
    const leftBend = weightDown
      ? 0
      : Math.min(0.6, Math.max(0, (-0.062 - depth(left)) * 5));
    const rightBend = weightDown
      ? 0
      : Math.min(0.6, Math.max(0, (-0.062 - depth(right)) * 5));
    const tuck = hurt ? Math.min(1, Math.max(0, (-0.042 - depth(forearm)) * 22)) : 0;
    forward.set(0, -1, -0.17).transformDirection(model);
    const slope = Math.max(0, -forward.y);
    forward.y = 0;
    forward.divideScalar(Math.max(0.12, forward.length()));
    const weight = skin.morphTargetInfluences?.[0] ?? 0;
    for (let i = start; i < start + count; i++) {
      p.fromBufferAttribute(rest, i);
      if (p.y > 0.854) continue;
      if (!active) {
        position.setXYZ(i, p.x, p.y, p.z);
        continue;
      }
      if (stride) delta.fromBufferAttribute(stride, i).multiplyScalar(weight);
      p.add(delta);
      if (weightDown) p.addScaledVector(down, Math.max(0, hangingEdge - p.y));
      // The loose panel is carried by the upper spine. Fold it below
      // the belt, keeping the opposite side and the strap fixed.
      if (jab === undefined && p.y < 0.55) {
        const angle =
          leftBend * Math.min(1, Math.max(0, (p.x + 0.03) / 0.11)) +
          rightBend * Math.min(1, Math.max(0, (0.03 - p.x) / 0.11));
        const sn = Math.sin(angle),
          cs = Math.cos(angle);
        const y = p.y - 0.55,
          z = p.z + 0.137;
        p.y = 0.55 + y * cs - z * sn;
        p.z = -0.137 + z * cs + y * sn;
      }
      if (tuck && p.x > 0 && p.y < 0.818)
        p.x *= 1 - 0.58 * tuck * Math.max(0, 1 - Math.abs(p.y - 0.735) / 0.13);
      if (floor !== undefined) {
        p.applyMatrix4(model);
        const gap = floor + 0.0015 - p.y;
        if (gap > 0) {
          // Spread the surplus length along the cloth's tangent.
          // Only the free edge can ripple underneath a falling rig.
          const folds = Math.sin(rest.getY(i) * 68 + rest.getX(i) * 13);
          p.addScaledVector(forward, gap * 0.4 * slope);
          p.y =
            floor +
            0.0004 +
            (0.0011 * 0.0011) / (0.0011 + gap) +
            Math.min(0.007, gap * 0.06) *
              (1 + folds) *
              Math.min(1, Math.max(0, (0.445 - rest.getY(i)) * 7));
        }
        p.applyMatrix4(local);
      }
      // The renderer applies the original stride morph after this pass.
      p.sub(delta);
      position.setXYZ(i, p.x, p.y, p.z);
    }
    if (position instanceof BufferAttribute) {
      position.clearUpdateRanges();
      position.addUpdateRange(start * 3, count * 3);
    }
    position.needsUpdate = true;
    changed = active;
  };
};
