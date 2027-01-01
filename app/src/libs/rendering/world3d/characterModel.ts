import type { Bone, JSONMeta, Object3D } from "three";
import {
  Group,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Texture,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { batchCharacterMeshes } from "@/libs/rendering/world3d/characterBatch";
import { extendCharacterClothRig } from "@/libs/rendering/world3d/characterCloth";
import {
  type CharacterModelColors,
  colorCharacterGeometry,
  createCharacterColorMaterial,
} from "@/libs/rendering/world3d/characterColors";
import type { CloakDrop, HairDrop } from "@/libs/rendering/world3d/characterDrape";
import {
  addDrapeJoint,
  characterDrapes,
  cloakJoint,
  weightDrape,
} from "@/libs/rendering/world3d/characterDrape";
import {
  configureCharacterEquipment,
  fittedHandBones,
  isCharacterHandJoint,
} from "@/libs/rendering/world3d/characterEquipment";
import { configureCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import {
  type CharacterHairFit,
  fitBeardContour,
  fitCharacterBandana,
  fitCharacterJawContour,
  fitHoodFrames,
  fitMaskUnderHood,
  fitPlateJewelry,
  foldCharacterHood,
  liftBeadsOverPendant,
  liftHoodEdge,
  lowerCharacterCollar,
  rollCloakRim,
  settleLongLocks,
  tuckCharacterHair,
} from "@/libs/rendering/world3d/characterJawContour";
import { bindPortraitLight } from "@/libs/rendering/world3d/characterShading";
import { shieldTilt } from "@/libs/rendering/world3d/characterShield";
import {
  hideTemplateMesh,
  registerSilhouetteCopy,
} from "@/libs/rendering/world3d/characterSilhouette";
import { configureCharacterSkinning } from "@/libs/rendering/world3d/characterSkinning";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { fitHumanRig } from "@/libs/rendering/world3d/humanRig";
import {
  blendCharacterHem,
  characterPartGeometry,
  compactCharacterSkin,
} from "@/libs/rendering/world3d/modelGeometry";
import {
  compactMaskedVertices,
  discardCharacterLabels,
  fitCharacterSeparates,
  maskCharacterRegions,
  pinTrouserPouch,
} from "@/libs/rendering/world3d/modelRegions";
import type { CharacterBody } from "@/validators/characterSprites";

// Canonical hands extend along signed X with the index finger toward -Z.
// Fitted hands extend down Y with the index finger toward +Z. Both changes
// form a rotation, so the authored geometry keeps its handedness.
const rightPalm = new Quaternion(Math.SQRT1_2, Math.SQRT1_2, 0, 0);
const leftPalm = new Quaternion(Math.SQRT1_2, -Math.SQRT1_2, 0, 0);

// Rotate both limbs and the string around the grip along the bow's long
// axis in the left palm. The string must face the drawing hand.
const bowDrawPivot = new Vector3(-0.012, -0.08, 0);
const bowDrawTurn = new Quaternion().setFromAxisAngle(
  new Vector3(0.37742, -0.12908, 0.917).normalize(),
  Math.PI,
);
// Turn the carried bow around its handle so the lower limb clears the thigh.
const bowCarryPivot = new Vector3(0.011, 0, 0);
const bowCarryTilt = new Quaternion().setFromAxisAngle(
  new Vector3(0, 1, 0),
  (21 * Math.PI) / 180,
);

// Keep the crossbow stock in the palm and its inner limb outside the knee.
const crossbowPivot = new Vector3(0.011, -0.095, 0);
const crossbowTilt = new Quaternion().setFromAxisAngle(
  new Vector3(0, 0, 1),
  (-40 * Math.PI) / 180,
);

// The case and lantern share a horizontal handle. Tilt the load away
// from the body while keeping the handle inside the closed fingers.
const loadTilt = new Quaternion().setFromAxisAngle(
  new Vector3(0, 0, 1),
  (21 * Math.PI) / 180,
);
const loadHandle = new Vector3(0.02, -0.08, 0);
const loadGrip = new Vector3(-0.008, -0.092, 0.006);
const cardGrip = new Vector3(-0.017, -0.086, -0.016);

// Slide the shaft down the back and angle the blade past the helmet and raised axes.
const polearmTilt = new Quaternion().setFromAxisAngle(
  new Vector3(0, 0, 1),
  (-10 * Math.PI) / 180,
);
const polearmOffset = new Vector3(-0.107, -0.187, -0.013);

// Pivot the open cards around the knuckles to clear the inside of the cuff.
const cardFanTilt = new Quaternion().setFromAxisAngle(
  new Vector3(1, 0, 5).normalize(),
  (56 * Math.PI) / 180,
);

/**
 * Assemble selected outfit pieces on an independent rig. Templates, materials and
 * rigid geometry remain owned by their media leases; decoded skin geometry and
 * the actor's skeleton belong to this instance. Inputs must be in their rest pose.
 */
export const createCharacterModel = (
  template: Object3D,
  pieces: readonly CharacterModelPiece[],
  resolveMaterial: (material: Material) => Material = characterMaterialResolver(),
  fitted = false,
  human?: CharacterBody,
) => {
  const root = clone(template);
  root.updateMatrixWorld(true);
  let base: SkinnedMesh | undefined;
  const templateSkins = new Set<Skeleton>();
  const templateMeshes: SkinnedMesh[] = [];
  root.traverse((object) => {
    if (object instanceof Mesh) hideTemplateMesh(object);
    if (object instanceof SkinnedMesh) {
      base ??= object;
      templateSkins.add(object.skeleton);
      templateMeshes.push(object);
    }
  });
  if (!base) throw new Error("Character model needs a canonical skeleton");
  const bones = [...base.skeleton.bones];
  const cloth = extendCharacterClothRig(root, bones, pieces);
  const drapes = new Map(
    characterDrapes(pieces).map((part) => [part, addDrapeJoint(bones, part)]),
  );
  const hair = drapes.get("hair");
  const byName = new Map(bones.map((bone) => [bone.name, bone]));
  if (byName.size !== bones.length)
    throw new Error("Character joint names must be unique");
  const inverse = root.matrixWorld.clone().invert();
  const skeleton = new Skeleton(
    bones,
    bones.map((bone) => bone.matrixWorld.clone().premultiply(inverse).invert()),
  );
  // Hidden template meshes never render; only the canonical skeleton needs GPU storage.
  for (const skin of templateSkins) skin.dispose();
  const outfit = new Group();
  root.add(outfit);
  const owned = new Set<ReturnType<typeof characterPartGeometry>>();
  const colored = new Map<CharacterModelColors, Map<Material, Material>>();
  const releaseColors: (() => void)[] = [];
  const fabricMaterials = new Map<MeshStandardMaterial, MeshStandardMaterial>();
  let batch: ReturnType<typeof batchCharacterMeshes> | undefined;
  let releaseSkinning: (() => void) | undefined;
  let releaseLighting: (() => void) | undefined;
  let releaseFlames: (() => void) | undefined;
  let releaseEquipment: (() => void) | undefined;
  let bowGrip: { hand: Bone; pivot: Vector3 } | undefined;
  const dropSockets: Object3D[] = [];
  const skinJoints = new Set<number>();
  const attachmentBones = new Set<Bone>();
  const socketCloth = new Map<Object3D, Bone[]>();
  const followedCloth = new Set<Bone>();
  const needsContacts = cloth.some(
    (bone) =>
      bone.userData.characterCloth.collideWithBody &&
      !bone.userData.characterCloth.animationOnly,
  );
  const body: { geometry: SkinnedMesh["geometry"]; skeleton: Skeleton }[] = [];
  const contactGeometry: ReturnType<typeof characterPartGeometry>[] = [];
  const fabricMeshes: SkinnedMesh[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    releaseEquipment?.();
    releaseLighting?.();
    releaseFlames?.();
    batch?.dispose();
    releaseSkinning?.();
    for (const geometry of owned) geometry.dispose();
    for (const geometry of contactGeometry) geometry.dispose();
    for (const release of releaseColors) release();
    for (const material of fabricMaterials.values()) material.dispose();
    skeleton.dispose();
  };
  const material = (source: Material, colors?: CharacterModelColors) => {
    if (!colors || !(source instanceof MeshStandardMaterial))
      return resolveMaterial(source);
    let cache = colored.get(colors);
    if (!cache) {
      cache = new Map();
      colored.set(colors, cache);
    }
    let result = cache.get(source);
    if (!result) {
      const derived = createCharacterColorMaterial(source, colors);
      releaseColors.push(derived.dispose);
      // Only lease-owned materials may be canonicalized; derived palettes belong to this actor.
      result = derived.material === source ? resolveMaterial(source) : derived.material;
      cache.set(source, result);
    }
    return result;
  };
  const fabricMaterial = (source: Material, fabric: boolean) => {
    if (!fabric || !(source instanceof MeshStandardMaterial)) return source;
    let derived = fabricMaterials.get(source);
    if (!derived) {
      derived = source.clone();
      // Deformed fabric uses its rendered surface normal, rather than a bind-pose normal.
      derived.flatShading = true;
      derived.onBeforeCompile = source.onBeforeCompile;
      derived.onBeforeRender = source.onBeforeRender;
      derived.customProgramCacheKey = source.customProgramCacheKey;
      fabricMaterials.set(source, derived);
    }
    return derived;
  };
  const materials = (
    source: Material | Material[],
    colors?: CharacterModelColors,
    fabric = false,
  ) =>
    Array.isArray(source)
      ? source.map((entry) => fabricMaterial(material(entry, colors), fabric))
      : fabricMaterial(material(source, colors), fabric);
  try {
    // Hidden base anatomy remains solid even when covered by selected clothing.
    if (needsContacts)
      for (const mesh of templateMeshes) {
        const geometry = characterPartGeometry(mesh, root, skeleton, skinJoints);
        contactGeometry.push(geometry);
        body.push({ geometry, skeleton });
      }
    for (const piece of pieces) {
      for (const source of piece.meshes) {
        const geometry = characterPartGeometry(
          source,
          piece.root,
          skeleton,
          skinJoints,
        );
        owned.add(geometry);
        if (!human) registerSilhouetteCopy(geometry, source.geometry);
        if (
          piece.templeFit ||
          piece.crownFit ||
          piece.sweepHair ||
          piece.shoulderFit ||
          piece.scarfHair ||
          piece.raisedNape
        )
          tuckCharacterHair(
            geometry,
            piece.templeFit,
            piece.crownFit,
            piece.collarTuck,
            piece.sweepHair,
            piece.shoulderFit,
            piece.scarfHair,
            piece.raisedNape,
          );
        if (piece.shoulderFit === "longLocks")
          settleLongLocks(geometry, skeleton.bones);
        if (hair && piece.hairDrop) {
          weightDrape(geometry, hair, piece.hairDrop);
          skinJoints.add(hair.ends);
        }
        // Weight the ribbon ends after fitting their knot against the hair.
        if (piece.wrapFit) fitCharacterBandana(geometry, piece.wrapFit);
        const hem = piece.cloakDrop
          ? drapes.get(cloakJoint(piece.cloakDrop))
          : undefined;
        if (hem && piece.cloakDrop) {
          weightDrape(geometry, hem, piece.cloakDrop);
          skinJoints.add(hem.ends);
        }
        if (
          piece.sleeveFit ||
          piece.ceremonialSleeves ||
          piece.braceletSleeve ||
          piece.jacketCuff ||
          piece.underPlate ||
          piece.pinToLeather ||
          piece.coverForearms ||
          piece.tuckJacket ||
          piece.tuckWaist ||
          piece.tuckCuffs ||
          piece.accessoryFit ||
          piece.gatherWaist ||
          piece.beltFit
        )
          fitCharacterSeparates(geometry, piece, skeleton.bones);
        // Match the narrower bare scalp and its slightly farther-back centre.
        if (piece.headbandFit === "bare")
          geometry.scale(0.75, 1, 0.76).translate(0, -0.024, -0.008);
        else if (piece.headbandFit === "hair") geometry.scale(0.95, 1, 0.98);
        if (piece.crownOnScalp) geometry.scale(0.76, 1, 0.8).translate(0, 0, -0.007);
        // Seat the lower rim just above the band, which sits lower on a bare scalp.
        if (piece.crownOverBand)
          geometry.translate(0, piece.crownOnScalp ? 0.022 : 0.046, 0);
        if (piece.hoodFold) foldCharacterHood(geometry, piece.hoodFold);
        if (piece.rolledRim) rollCloakRim(geometry);
        if (piece.hoodOverJewelry)
          liftHoodEdge(geometry, piece.hoodOverJewelry === "folded");
        if (piece.plateJewelry === "clasp") {
          // The tucked fold moves entirely with the chest. Letting the head
          // pull on the clasp buries the pendant as the character turns.
          const chest = skeleton.bones.findIndex((bone) => bone.name === "chest");
          if (chest < 0) throw Error("Missing chest joint for scarf clasp");
          geometry.translate(0, -0.045, 0.025);
          const joints = geometry.getAttribute("skinIndex");
          const weights = geometry.getAttribute("skinWeight");
          for (let i = 0; i < joints.count; i++) {
            joints.setXYZW(i, chest, 0, 0, 0);
            weights.setXYZW(i, 1, 0, 0, 0);
          }
        } else if (piece.plateJewelry) fitPlateJewelry(geometry, piece.plateJewelry);
        if (piece.beadsOverPendant) liftBeadsOverPendant(geometry);
        if (piece.splitHem) blendCharacterHem(geometry, skeleton, skinJoints);
        if (piece.collarDrop) lowerCharacterCollar(geometry, piece.collarDrop);
        if (piece.frameFit) fitHoodFrames(geometry, piece.frameFit);
        if (piece.tuckMask) fitMaskUnderHood(geometry);
        if (piece.beardContour) fitBeardContour(geometry, piece.beardContour);
        if (piece.jawContour) fitCharacterJawContour(geometry, piece.jawContour);
        if (
          piece.hiddenRegions?.size ||
          piece.hideFringe ||
          piece.openCrown ||
          piece.hideHands ||
          piece.hidePouch ||
          piece.hideBuckle ||
          piece.gatherWaist === "shortRobe" ||
          piece.pinToLeather === "scarf" ||
          piece.hiddenBeads
        )
          maskCharacterRegions(geometry, piece, skeleton.bones);
        if (piece.thighPouch && !piece.hidePouch)
          pinTrouserPouch(geometry, skeleton.bones, piece.thighPouch === "low");
        if (piece.colors) colorCharacterGeometry(geometry, piece.colors);
        if (fitted) discardCharacterLabels(geometry);
        let hasSimulation = false;
        let useFabricMaterial = false;
        let hasLiveCollision = false;
        for (const bone of source.skeleton.bones) {
          const settings = bone.userData.characterCloth;
          if (!settings) continue;
          if (!settings.animationOnly) hasSimulation = true;
          if (settings.collideWithBody) useFabricMaterial = true;
          if (settings.collideWithBody && !settings.animationOnly) {
            hasLiveCollision = true;
            break;
          }
        }
        if (needsContacts && !hasSimulation) body.push({ geometry, skeleton });
        const mesh = new SkinnedMesh(
          geometry,
          materials(source.material, piece.colors, useFabricMaterial),
        );
        outfit.add(mesh);
        mesh.bind(skeleton, new Matrix4());
        if (hasLiveCollision) fabricMeshes.push(mesh);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      }
      for (const attachment of piece.attachments) {
        // Fitted rigs use signed lateral coordinates for joint names. Keep the
        // physical hand in the manifest independent of the skeleton convention.
        const alias = fitted && fittedHandBones.get(attachment.bone);
        const bone =
          byName.get(attachment.bone) ?? (alias ? byName.get(alias) : undefined);
        if (!bone) throw new Error("Equipment attachment joint is unavailable");
        attachmentBones.add(bone);
        const socket = attachment.node.clone(true);
        if (piece.backPolearm && bone.name === "chest") {
          socket.position.applyQuaternion(polearmTilt).add(polearmOffset);
          socket.quaternion.premultiply(polearmTilt);
          socket.updateMatrix();
        }
        if (piece.canonicalHands && alias && bone.name === alias) {
          const palm = attachment.bone === "hand_r" ? rightPalm : leftPalm;
          socket.position.applyQuaternion(palm);
          socket.quaternion.premultiply(palm);
          // The fitted knuckle line is closer to the wrist.
          socket.position.y += piece.broadswordGrip ? 0.014 : 0.016;
          // Keep the hooked guard just beyond the armored cuff as the wrist turns.
          if (piece.broadswordGrip) socket.position.z += 0.004;
          if (piece.crossbowGrip && bone.name === "hand-1") {
            socket.position
              .sub(crossbowPivot)
              .applyQuaternion(crossbowTilt)
              .add(crossbowPivot);
            socket.quaternion.premultiply(crossbowTilt);
          } else if (piece.bowGrip) {
            const drawing = bone.name === "hand1";
            const pivot = drawing ? bowDrawPivot : bowCarryPivot;
            if (drawing) bowGrip = { hand: bone, pivot };
            const turn = drawing ? bowDrawTurn : bowCarryTilt;
            socket.position.sub(pivot).applyQuaternion(turn).add(pivot);
            socket.quaternion.premultiply(turn);
          }
          socket.updateMatrix();
        }
        if (piece.handleGrip && bone.name === "hand1") {
          socket.position.sub(loadHandle).applyQuaternion(loadTilt).add(loadGrip);
          socket.quaternion.premultiply(loadTilt);
          socket.updateMatrix();
        } else if (
          (piece.axeGrip ||
            piece.shieldArm ||
            piece.canisterGrip ||
            piece.cardFanGrip) &&
          isCharacterHandJoint(bone.name)
        ) {
          const left = bone.name === "hand1" || bone.name === "hand_l";
          const pivot = new Vector3(left ? -0.01 : 0.011, left ? -0.066 : -0.083, 0);
          // The canister runs along the forearm in its local frame. Seat its
          // centre across the knuckles so the cap clears the sleeve.
          const handle = piece.canisterGrip
            ? new Vector3(left ? -0.01 : 0.01, -0.0015, 0.07)
            : pivot;
          const turn = piece.shieldArm
            ? shieldTilt(piece.shieldArm)
            : piece.cardFanGrip
              ? cardFanTilt
              : new Quaternion().setFromAxisAngle(
                  new Vector3(1, 0, 0),
                  piece.canisterGrip ? Math.PI / 2 : -Math.PI / 18,
                );
          socket.position
            .sub(handle)
            .applyQuaternion(turn)
            .add(piece.cardFanGrip ? cardGrip : pivot);
          // The axe haft needs to sit deeper in the palm to clear the cuff.
          if (piece.axeGrip) socket.position.y -= left ? 0.022 : 0.008;
          socket.quaternion.premultiply(turn);
          socket.updateMatrix();
        }
        socket.traverse((object) => {
          if (object instanceof SkinnedMesh)
            throw new Error("Rigid equipment cannot contain a separate skin");
          if (!(object instanceof Mesh)) return;
          if (piece.colors && object.geometry.getAttribute("color")) {
            object.geometry = object.geometry.clone();
            owned.add(object.geometry);
            colorCharacterGeometry(object.geometry, piece.colors);
          }
          object.material = materials(object.material, piece.colors);
          object.castShadow = true;
          object.receiveShadow = true;
        });
        bone.add(socket);
        if (attachment.clothRoots) {
          const roots = attachment.clothRoots.map((name) => {
            const joint = byName.get(name);
            if (
              !joint?.userData.characterCloth?.animationOnly ||
              joint.parent !== bone ||
              followedCloth.has(joint)
            )
              throw new Error(
                "Equipment cloth needs its own baked roots on the attachment joint",
              );
            followedCloth.add(joint);
            return joint;
          });
          socketCloth.set(socket, roots);
        }
        if (
          attachment.dropOnDefeat ??
          (attachment.bone === "hand_r" || attachment.bone === "hand_l")
        )
          dropSockets.push(socket);
      }
    }
    const skins = [
      ...outfit.children.flatMap((mesh) =>
        mesh instanceof SkinnedMesh ? [mesh.geometry] : [],
      ),
      ...contactGeometry,
    ];
    if (human) fitHumanRig(skeleton, skins, human, skinJoints);
    compactCharacterSkin(skeleton, skins, skinJoints, attachmentBones);
    batch = batchCharacterMeshes(outfit);
    // Cloth contacts read the individual parts once, before the sampling rig retains the merged outfit.
    for (const { geometry } of batch.detachSources(fabricMeshes)) {
      if (owned.delete(geometry)) contactGeometry.push(geometry);
    }
    if (
      fitted &&
      pieces.some(
        (piece) => piece.hiddenRegions?.size || piece.hideFringe || piece.openCrown,
      )
    )
      outfit.traverseVisible((mesh) => {
        if (mesh instanceof SkinnedMesh) compactMaskedVertices(mesh);
      });
    releaseSkinning = configureCharacterSkinning(
      outfit,
      fitted,
      root,
      pieces.some((piece) => piece.colors?.tattoo),
    );
    releaseFlames = configureCharacterFlames(root);
    releaseEquipment = configureCharacterEquipment(
      root,
      dropSockets,
      cloth,
      body,
      fabricMeshes,
      socketCloth,
    );
    // Contact volumes retain bounds, not a second copy of the hidden body's vertices.
    for (const geometry of contactGeometry) geometry.dispose();
    contactGeometry.length = 0;
    body.length = 0;
    releaseLighting = configureWorldCloudMaterials(root, (material) => {
      if (!material.transparent && material.emissive.getHex() === 0)
        bindPortraitLight(material);
    });
    return { root, skeleton, dispose, ...(bowGrip ? { bowGrip } : {}) };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Compare leased material state without reading, encoding or copying texture pixels. */
const characterMaterialResolver = () => {
  const cache = new Map<string, Material>();
  return (material: Material) => {
    if (
      material.onBeforeCompile !== Material.prototype.onBeforeCompile ||
      material.customProgramCacheKey !== Material.prototype.customProgramCacheKey
    )
      return material;
    const meta: JSONMeta = {
      textures: {},
      images: {},
      geometries: {},
      materials: {},
      shapes: {},
      skeletons: {},
      animations: {},
      nodes: {},
    };
    for (const value of Object.values(material))
      if (value instanceof Texture)
        meta.images[value.source.uuid] = { uuid: value.source.uuid, url: "" };
    const { uuid: _materialId, name: _materialName, ...json } = material.toJSON(meta);
    const state: Record<string, unknown> = json;
    for (const [key, value] of Object.entries(state)) {
      if (typeof value !== "string") continue;
      const texture = meta.textures[value];
      if (!texture) continue;
      const { uuid: _uuid, name: _name, ...sampling } = texture;
      state[key] = sampling;
    }
    const key = JSON.stringify(state);
    const existing = cache.get(key);
    if (existing) return existing;
    cache.set(key, material);
    return material;
  };
};

export type CharacterModelPiece = {
  root: Object3D;
  /** Body coverage and equipment selection are resolved before assembly. */
  meshes: readonly SkinnedMesh[];
  canonicalHands?: boolean;
  bowGrip?: boolean;
  crossbowGrip?: boolean;
  broadswordGrip?: boolean;
  canisterGrip?: boolean;
  handleGrip?: boolean;
  cardFanGrip?: boolean;
  backPolearm?: boolean;
  axeGrip?: boolean;
  shieldArm?: 1 | -1;
  /** Each node's transform is expressed relative to its named attachment bone. */
  attachments: readonly {
    node: Object3D;
    bone: string;
    /** Hands release equipment by default; false keeps worn pieces attached on defeat. */
    dropOnDefeat?: boolean;
    /** Baked roots remain in the fitted hand frame while their socket is carried or released. */
    clothRoots?: readonly string[];
  }[];
  /** Resolved linear palette values; omitted selections retain the model's original albedo. */
  colors?: CharacterModelColors;
  /** Covered natural body sections are removed from actor-owned triangle indices. */
  hiddenRegions?: ReadonlySet<number>;
  frameFit?: "glasses" | "hood-horned";
  tuckMask?: boolean;
  beardContour?: "swept" | "raised" | "strap" | "hood";
  jawContour?: string;
  rolledRim?: boolean;
  hoodOverJewelry?: boolean | "folded";
  hiddenBeads?: number | "scarf";
  hideHands?: boolean;
  thighPouch?: boolean | "low";
  hidePouch?: "pants" | "belt";
  hideBuckle?: boolean;
  beadsOverPendant?: boolean;
  plateJewelry?: "chain" | "strand" | "clasp";
  coverForearms?: boolean;
  sleeveFit?: "male" | "female" | "rolled";
  ceremonialSleeves?: "male" | "female";
  braceletSleeve?: "male" | "female";
  jacketCuff?: {
    body: "male" | "female";
    profile: "armarmour" | "bracelet";
    stacked?: "glove" | "guard" | "layered";
  };
  underPlate?: boolean;
  pinToLeather?:
    | "overPlate"
    | "overBeads"
    | "cape"
    | "mantle"
    | "cloak"
    | "plate"
    | "sash"
    | "necklace"
    | "beads"
    | "scarf";
  tuckJacket?: boolean | "sash";
  tuckWaist?: boolean;
  tuckCuffs?: boolean | "shaft" | "fittedShaft";
  accessoryFit?: "handGem" | "gem" | "sash" | "beads";
  gatherWaist?:
    | "shortRobe"
    | "narrowLow"
    | "robe"
    | "short"
    | "skirt"
    | "low"
    | "bootSkirt"
    | "tailBoots"
    | "tailCuff"
    | "tailPants"
    | "tailJacket"
    | "tailWaist"
    | "tailSkirt"
    | "shortBelted"
    | "underSkirt";
  beltFit?: "robe" | "skirt" | "plate" | "jacket" | "male" | "female" | "female-cuffs";
  splitHem?: boolean;
  collarDrop?: number;
  hideFringe?: boolean;
  openCrown?: boolean;
  crownOverBand?: boolean;
  crownOnScalp?: boolean;
  headbandFit?: "bare" | "hair";
  wrapFit?: "bare" | "hair" | "close";
  hoodFold?: "shoulders" | "tail" | "scarf" | "helmet";
  crownFit?: CharacterHairFit;
  scarfHair?: "field" | "low" | "short" | "long" | "brim";
  raisedNape?: "standard" | "braided" | "high" | "gathered";
  shoulderFit?: "longLocks" | "shaggy" | "braids" | "singleBraid" | "jacket";
  sweepHair?: boolean;
  collarTuck?: boolean;
  hairDrop?: HairDrop;
  cloakDrop?: CloakDrop;
  templeFit?: "glasses" | "ear" | "wrap";
};
