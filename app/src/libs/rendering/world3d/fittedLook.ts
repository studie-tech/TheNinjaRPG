import {
  AnimationClip,
  Euler,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  SkinnedMesh,
  SRGBColorSpace,
  Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import {
  bindPortraitLight,
  configurePaintedClothing,
  shadeGlowingEyes,
  shadeShadowFace,
} from "@/libs/rendering/world3d/characterShading";
import {
  bindGearDetail,
  CLOSE_UP_PIXELS,
  createCharacterSilhouette,
  fittedSilhouetteHeight,
} from "@/libs/rendering/world3d/characterSilhouette";
import {
  bindFittedShadows,
  configureFittedSkinning,
} from "@/libs/rendering/world3d/characterSkinning";
import {
  acquireFittedAttachment,
  bindCastGrip,
  clearThrowBeard,
  type FittedAttachment,
  fittedAttachmentMesh,
  isFittedSlashWeapon,
  isPatrolGrip,
} from "@/libs/rendering/world3d/fittedAttachment";
import {
  acquireFittedClothing,
  bindFittedDrape,
  bindFittedStride,
  coversForearms,
  coversThighs,
  type FittedPart,
  fittedSoleHeight,
  sharesFittedSkeleton,
  wearsFittedCloak,
} from "@/libs/rendering/world3d/fittedClothing";
import references from "@/libs/rendering/world3d/fittedClothing.json";
import {
  barefootGuard,
  guardSling,
  isBladeUniform,
  isEncounterWeapon,
  isFieldGuardCoat,
  isFlatCarry,
  isGuardRobe,
  isLongCarry,
  isPlateGuard,
  isSwordWrap,
  isVolleyPole,
  kunaiProfile,
  wearsGuardArmour,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type { FittedDyes } from "@/libs/rendering/world3d/fittedDyes";
import type { FittedFace } from "@/libs/rendering/world3d/fittedFace";
import contacts from "@/libs/rendering/world3d/fittedFallContacts.json";
import {
  type FittedOutfitVariant,
  fittedOutfitVariant,
  gatherVolleyHair,
} from "@/libs/rendering/world3d/fittedGuard";
import {
  acquireFittedHair,
  bindHairContact,
  bindMantleHair,
  createFittedHairMaterial,
  type FittedBeard,
  type FittedHair,
} from "@/libs/rendering/world3d/fittedHair";
import {
  acquireFittedMark,
  type FittedMark,
} from "@/libs/rendering/world3d/fittedMarks";
import movement from "@/libs/rendering/world3d/fittedMovement.json";
import { bindRightStow } from "@/libs/rendering/world3d/fittedRightStow";
import {
  bindArcherFall,
  bindBackFall,
  bindCombatSheath,
  bindFieldScarf,
  bindFoxTail,
  bindPackFall,
  bindSocketFall,
  bindTrain,
  type StowMotion,
} from "@/libs/rendering/world3d/fittedStow";
import { turnThrowSheath } from "@/libs/rendering/world3d/fittedThrow";
import { bindFlail, bindWhip } from "@/libs/rendering/world3d/fittedWhip";
import {
  foxTailSkirt,
  foxTails,
  longFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import {
  acquireModelMedia,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  CharacterBody,
} from "@/validators/characterSprites";

export type WalkMount = {
  rest: number[];
  sword?: CharacterBody;
  daggerHair?: string;
};

export type LowGrip = boolean | "reverse-offhand" | "inward-hook" | "steep-hook";

export type FittedLook = {
  body: CharacterBody;
  face?: FittedFace;
  parts: readonly FittedPart[];
  hair: FittedHair | null;
  hairFit?: FittedOutfitVariant["hair"] | "beardClearance" | "tucked";
  beard?: FittedBeard;
  dyes: FittedDyes;
  attachments?: readonly FittedAttachment[];
  marks?: readonly FittedMark[];
  combatHeight?: number;
  downward?: boolean;
  lashDip?: number;
  lowGrip?: LowGrip;
  /** A guard can carry the throwing kit through a replay with no throw cue. */
  throwingGuard?: boolean;
  ambushKnife?: boolean;
  armedGuard?: boolean;
  /** A jab portrait needs the same chin clearance without changing weapon mounts. */
  beardHeight?: number;
  portraitGuard?: boolean;
  plateJab?: boolean;
  baseMotion?: "travel" | "guard";
  travelSilhouette?: boolean;
  actionClips?: ModelMediaReference | ModelMediaReference[];
  stowMotion?: StowMotion;
  patrol?: boolean;
  crowdWeapon?: "Sword" | "Axe" | "Staff";
};

// Position along the weapon in metres, angles in degrees.
type DownwardGrip = {
  pivot: number;
  roll?: number;
  turn: number;
  pitch: number;
  slide: number;
};

const downwardGrip: Record<
  CharacterBody,
  Partial<Record<FittedAttachment["profile"], DownwardGrip>>
> = {
  male: {
    hachiwara: { pivot: 0, turn: 200, pitch: 12, slide: 0 },
    club: { pivot: 0.18, roll: 90, turn: 162, pitch: -12, slide: 0 },
    saber: { pivot: -0.109, roll: 0, turn: 204, pitch: 15, slide: 0 },
    trident: { pivot: 0.344, roll: 90, turn: 160, pitch: -14, slide: 0 },
    flail: { pivot: -0.153, roll: 0, turn: 200, pitch: 12, slide: 0 },
    fan: { pivot: -0.076, roll: 60, turn: 168, pitch: -6, slide: 0.012 },
    spear: { pivot: 0.355, roll: 90, turn: 162, pitch: -12, slide: 0 },
    sickle: { pivot: -0.048, roll: -126, turn: 178, pitch: 0, slide: 0.005 },
    dagger: { pivot: 0, turn: -16, pitch: 3, slide: 0 },
    "paired-daggers": { pivot: -0.044, turn: -13, pitch: 4, slide: 0.01 },
    sword: { pivot: 0, turn: 200, pitch: 12, slide: 0 },
    katana: { pivot: -0.014, turn: 200, pitch: 12, slide: 0 },
    axe: { pivot: 0.31, turn: 170, pitch: -10, slide: 0 },
  },
  female: {
    hachiwara: { pivot: 0, turn: 204, pitch: 12, slide: 0 },
    flail: { pivot: -0.127, roll: 0, turn: 213, pitch: 8, slide: -0.008 },
    saber: { pivot: -0.09, roll: -35, turn: 193, pitch: 28, slide: -0.008 },
    spear: { pivot: 0.318, roll: 90, turn: 168, pitch: -30, slide: 0 },
    fan: { pivot: -0.064, roll: 30, turn: 198, pitch: -24, slide: 0.03 },
    sickle: { pivot: -0.036, roll: -126, turn: 178, pitch: 0, slide: 0.004 },
    dagger: { pivot: 0, turn: 0, pitch: 0, slide: 0 },
    "paired-daggers": { pivot: 0, turn: 0, pitch: 0, slide: 0 },
    sword: { pivot: 0, turn: 204, pitch: 15, slide: 0.016 },
    katana: { pivot: -0.004, turn: 204, pitch: 14, slide: 0.01 },
    axe: { pivot: 0.285, turn: 182, pitch: -20, slide: 0 },
  },
};

const lowGripOffset = {
  axe: { turn: -3, pitch: -15, slide: 0 },
  club: { turn: -9, pitch: -35, slide: -0.024 },
  dagger: { turn: -44, pitch: 15, slide: 0.012 },
  "paired-daggers": { turn: -32, pitch: 30, slide: 0.024 },
  fan: { turn: -36, pitch: -48, slide: 0.006 },
  flail: { turn: 21, pitch: 15, slide: 0 },
  hachiwara: { turn: 24, pitch: 8, slide: 0 },
  sickle: { turn: -32, pitch: 0, slide: 0 },
} as const;

/** Load the requested geometry and collect the independently owned leases as one outfit. */
const loadFittedLook = async (
  {
    body,
    face = { body, contour: [0, 0, 0, 0] },
    parts: slots,
    hair: choice,
    hairFit,
    beard,
    dyes,
    attachments,
    marks,
    combatHeight,
    downward,
    lashDip,
    lowGrip,
    armedGuard,
    throwingGuard,
    beardHeight,
    portraitGuard,
    plateJab,
    baseMotion,
    travelSilhouette,
    actionClips,
    stowMotion,
    crowdWeapon,
    patrol,
    ambushKnife,
  }: FittedLook,
  detail: CharacterModelDetail,
  signal: AbortSignal,
  height: number,
  initial = true,
  closeUp = false,
) => {
  signal.throwIfAborted();
  const refs = references[detail][body];
  const base = acquireModelMedia(refs.base);
  const clips = !actionClips
    ? []
    : Array.isArray(actionClips)
      ? actionClips
      : [actionClips];
  // All detail levels use the same skeleton. Keep the movement bank shared
  // across swaps and separate from actions that need weapon or foot contact.
  const motions = (baseMotion ? [movement[body][baseMotion], ...clips] : clips).map(
    (ref) => acquireModelMedia(ref),
  );
  const armoured = slots.some(coversForearms);
  const variant = attachments?.length
    ? fittedOutfitVariant({ body, hair: choice, parts: slots }, attachments)
    : undefined;
  const uniform: Partial<Record<FittedPart, ModelMediaReference>> | undefined =
    variant?.courier ? references[detail].male.variants.courier : undefined;
  // Resolve the exact equipment fit before checking for its optional finer cut.
  // Normal outfits and animation banks keep their existing shared leases.
  let canRefine = false;
  const acquirePart = (
    ref: ModelMediaReference & { closeUp?: ModelMediaReference },
  ) => {
    if (ref.closeUp && detail === "full") {
      if (closeUp) return acquireModelMedia(ref.closeUp);
      canRefine = true;
    }
    return acquireModelMedia(ref);
  };
  const parts = slots.map((slot) => {
    const fitted = uniform?.[slot];
    if (fitted) return acquirePart(fitted);
    // The fitted cut omits hardware or sleeves covered by the equipped item.
    if (variant?.hair === "academy" && slot === "tactical-cuirass")
      return acquirePart(references[detail].female.variants.academyCollar);
    if (slot === "pants" && (slots.includes("belt") || slots.includes("sash")))
      return acquirePart(refs.variants.belt);
    if (slot === "pants" && slots.some(coversThighs))
      return acquirePart(refs.variants.legarmour);
    if (slots.includes("scarf")) {
      const collar = refs.variants.collar;
      if (slot === "shirt" && "shirt" in collar)
        return acquirePart(armoured ? collar.shortSleeves : collar.shirt);
      if (slot === "kitsune-armor" || slot === "plate" || slot === "leather")
        return acquirePart(collar[slot]);
    }
    if (slot === "shirt" && armoured && "armarmour" in refs.variants)
      return acquirePart(refs.variants.armarmour);
    return acquirePart(refs[slot]);
  });
  const swordLocks =
    body === "female" &&
    choice?.profile === "hairstyle-0f0698794a" &&
    !!combatHeight &&
    (slots.some(isSwordWrap) ||
      slots.includes("tide-regalia") ||
      slots.includes("sleeved-segmented-cuirass")) &&
    attachments?.some(
      (p) =>
        p.socket === "RightHand" &&
        (p.profile === "katana" ||
          p.profile === "sword" ||
          p.profile === "silk-reaper" ||
          p.profile === "moon-crescent"),
    );
  const drape = swordLocks
    ? "tucked"
    : (hairFit ??
      ((combatHeight || beardHeight) &&
      choice?.profile === "hair-long" &&
      attachments?.some(
        ({ profile }) => profile === "beard-long" || profile === "beard-full",
      )
        ? "beardClearance"
        : variant?.hair));
  const collar =
    !drape &&
    body === "male" &&
    choice?.profile === "hair-short" &&
    slots.length === 3 &&
    slots.includes("shirt") &&
    slots.includes("pants") &&
    slots.includes("boots") &&
    attachments?.length === 1 &&
    attachments[0]?.socket === "RightHand" &&
    attachments[0].profile === "dagger";
  const sheathed =
    combatHeight &&
    body === "female" &&
    attachments?.some(({ profile }) => profile === "katana");
  const fork =
    sheathed &&
    drape === "sweptBack" &&
    attachments?.some(({ profile }) => profile === "trident");
  const crownedBow =
    sheathed &&
    choice?.profile === "hair-long" &&
    attachments?.some(({ profile }) => profile === "crown") &&
    attachments.some(
      ({ socket, profile }) => socket === "RightStow" && profile === "bow",
    );
  const tuck = fork
    ? "forkStrap"
    : crownedBow
      ? "bowStrap"
      : drape === "tucked"
        ? gatherVolleyHair(body, choice)
          ? "gathered"
          : "tucked"
        : drape === "beardClearance" &&
            body === "male" &&
            attachments?.some(
              ({ socket, profile }) => socket === "RightHand" && profile === "sword",
            )
          ? "swordGuard"
          : collar
            ? "collar"
            : undefined;
  const styles = [choice, beard].flatMap((style) => {
    if (!style) return [];
    let file = refs.hair[style.profile];
    if (style === choice && drape && drape !== "tucked") {
      if (drape === "sweptBack" || drape === "beardClearance")
        file = refs.variants.hair[drape];
      else if (drape === "trident")
        file = references[detail].male.variants.hair.trident;
      else if (drape === "staffCloak") {
        if (detail !== "distant")
          file = references[detail].male.variants.hair.staffCloak;
      } else file = references[detail].female.variants.hair[drape];
    }
    return [{ style, lease: acquirePart(file) }];
  });
  // The courier helm includes its own jaw guard. Keep the mask in the loadout
  // for stance selection without drawing a second surface under the visor.
  const equipmentSlots = variant?.courier
    ? attachments?.filter(({ profile }) => profile !== "mask")
    : attachments;
  // The Academy wrap shares the ponytail's skin so it can flex from jaw to collar.
  const props =
    drape === "academy"
      ? []
      : (equipmentSlots?.map((choice) =>
          acquireFittedAttachment(choice, body, detail, variant, acquirePart),
        ) ?? []);
  // The thrown blade and its waist holster share one model file and dye channels.
  const dagger = attachments?.find(
    (part) => part.profile === "dagger" && part.socket === "Hips",
  );
  if (dagger?.profile === "dagger" && dagger.socket === "Hips")
    props.push(
      acquireFittedAttachment(
        { ...dagger, socket: "WaistStow" },
        body,
        detail,
        variant,
        acquirePart,
      ),
    );
  const strips = marks?.map((mark) => acquireFittedMark(body, mark)) ?? [];
  const carried: ReturnType<typeof fittedAttachmentMesh>[] = [];
  const hair: ReturnType<typeof acquireFittedHair>[] = [];
  let outfit: ReturnType<typeof acquireFittedClothing> | undefined;
  let disposed = false;
  const release = () => {
    if (disposed) return;
    disposed = true;
    for (const item of carried) item.dispose();
    for (const strip of strips) strip.release(signal);
    for (const prop of props) prop.release(signal);
    outfit?.dispose();
    for (const part of hair) part.dispose();
    for (const { lease } of styles) lease.release(signal);
    base.release(signal);
    for (const motion of motions) motion.release(signal);
    for (const piece of parts) piece.release(signal);
  };
  // A superseded level must give up its leases while shared decodes
  // are still pending. The resident look owns them once loading completes.
  signal.addEventListener("abort", release, { once: true });
  try {
    const [asset, moves, locks, equipment, patches, layers] = await Promise.all([
      base.resource,
      Promise.all(motions.map((motion) => motion.resource)),
      Promise.all(
        styles.map(async ({ style, lease }) => ({
          style,
          asset: await lease.resource,
        })),
      ),
      Promise.all(props.map((prop) => prop.resource)),
      Promise.all(strips.map((strip) => strip.resource)),
      Promise.all(
        parts.map(async (piece, index) => {
          const item = (await piece.resource).scene.getObjectByName("Garment");
          if (!(item instanceof SkinnedMesh) || item.userData.profile !== slots[index])
            throw new Error("Missing garment");
          return item;
        }),
      ),
    ]);
    signal.throwIfAborted();
    const skin = asset.scene.getObjectByName("Body");
    if (
      !(skin instanceof SkinnedMesh) ||
      !(skin.material instanceof MeshStandardMaterial)
    )
      throw new Error("Missing character surfaces");
    const animations = moves.flatMap((move) => move.animations);
    // These outfits need extra room between the hands and thighs. The
    // alternate idles share the same body tracks, with a different arm fit.
    if (baseMotion === "travel" && body === "male") {
      const stance = slots.includes("cooper-regalia")
        ? "IdleArmour"
        : attachments?.some(
              ({ profile }) =>
                profile === "flame-fists" || profile === "single-hand-flames",
            )
          ? "IdleFlames"
          : undefined;
      if (stance) {
        const idle = animations.findIndex((clip) => clip.name === "Idle");
        const fit = animations.find((clip) => clip.name === stance);
        // Keep the shared clips immutable when two actors wear different gear.
        if (idle >= 0 && fit)
          animations[idle] = new AnimationClip("Idle", fit.duration, fit.tracks);
      }
    }
    const draw = animations.some((clip) => clip.name === "Draw");
    const maleDraw = body === "male" && draw;
    const femaleDraw =
      body === "female" &&
      draw &&
      !!attachments?.some(
        ({ profile }) =>
          profile === "shield" ||
          profile === "sword" ||
          profile === "katana" ||
          (profile === "weapon-f08fab6aa1" && slots.includes("armarmour")),
      );
    const hasThrowClip = animations.some((clip) => clip.name === "StarThrow");
    const throwMounts = throwingGuard || hasThrowClip;
    // The hand effects follow the fingers, leaving both hands free to guard.
    const drawn =
      actionClips &&
      attachments?.find(
        (part) =>
          part.socket === "RightHand" &&
          part.profile !== "flame-fists" &&
          part.profile !== "single-hand-flames",
      );
    const braceHelmet =
      downward &&
      body === "male" &&
      (drawn?.profile === "dagger" ||
        drawn?.profile === "paired-daggers" ||
        drawn?.profile === "sickle" ||
        drawn?.profile === "fan" ||
        drawn?.profile === "trident" ||
        drawn?.profile === "club" ||
        drawn?.profile === "flail" ||
        drawn?.profile === "saber");
    // A straight punch catches loose cheek locks before it meets the
    // guard. Keep them folded back for the entire unarmed exchange.
    const guarding =
      !hasThrowClip ||
      animations.some(({ name }) => name === "Punch" || name === "Block");
    const staff = drawn?.profile === "caged-crystal-staff";
    const guardLocks =
      combatHeight &&
      body === "female" &&
      choice?.profile === "hair-long" &&
      !drape &&
      guarding;
    const mirrorGuard =
      guardLocks &&
      attachments?.some(({ profile }) => profile === "weapon-f08fab6aa1") &&
      attachments.some(
        ({ profile }) =>
          profile === "shield" ||
          profile === "bow" ||
          (profile === "whip" && slots.includes("kitsune-armor")),
      );
    // A wavy fringe hangs over the mask on the high collar.
    const maskedWaves =
      combatHeight &&
      guarding &&
      baseMotion === "travel" &&
      !patrol &&
      !drawn &&
      body === "female" &&
      choice?.profile === "hair-wavy" &&
      slots.includes("kitsune-armor") &&
      attachments?.some(({ profile }) => profile === "mask");
    const quiverLocks =
      draw && choice?.profile === "hair-ponytail"
        ? "sideTie"
        : maleDraw && choice?.profile === "hairstyle-1dc4737040"
          ? "lowCrest"
          : maleDraw &&
              (drape === "beardClearance" ||
                choice?.profile === "hairstyle-d9e536d1a4" ||
                choice?.profile === "hairstyle-ebae4419ab")
            ? "quiver"
            : undefined;
    const sweepCheeks =
      !crownedBow &&
      (maskedWaves ||
        (combatHeight &&
          !drawn &&
          slots.includes("court-tailcoat") &&
          choice?.profile === "hair-wavy") ||
        mirrorGuard ||
        (guardLocks && !patrol && !drawn && (baseMotion === "travel" || sheathed)));
    const freeHands =
      !!combatHeight && !drawn && !throwMounts && !patrol && !crowdWeapon;
    const sleeves =
      (freeHands ||
        (drawn?.profile === "dagger" &&
          attachments?.some((p) => p.profile === "radiant-wheel"))) &&
      slots.some(isGuardRobe);
    const twinAxes =
      drawn?.profile === "axe" &&
      attachments?.some((p) => p.profile === "axe" && p.socket === "LeftStow") &&
      attachments.some((p) => p.profile === "back-polearm");
    const sling =
      (freeHands || drawn?.profile === "cinder-sabre" || twinAxes) && body === "male"
        ? guardSling(attachments)
        : undefined;
    // The fan pins the upper locks clear of the cheek. Leave the length
    // below it to trail the head turn as the opposite wrist comes up.
    const pinnedLocks = sleeves && choice?.profile === "hair-flowing";
    const gatherLocks =
      (sling === "swept-katana" && choice?.profile === "hair-low-knot") ||
      staff ||
      drawn?.profile === "sword-arming" ||
      drawn?.profile === "dune-trident" ||
      (sleeves && body === "female" && !slots.includes("ceremonial-wrap")) ||
      (drawn?.profile === "katana" &&
        slots.includes("lacquer-pauldrons") &&
        choice?.profile === "hair-long");
    const releases: ReturnType<typeof bindCombatSheath>[] = [];
    for (const { style, asset } of locks) {
      const part = asset.scene.getObjectByName("Hair");
      if (
        !(part instanceof SkinnedMesh) ||
        !(part.material instanceof MeshBasicMaterial) ||
        !sharesFittedSkeleton(skin, part)
      )
        throw new Error("Incompatible hair skeleton");
      if (
        style === choice &&
        ((staff &&
          style.profile === "hair-flowing-skull" &&
          slots.includes("ragged-serpent-cloak")) ||
          ((drawn?.profile === "ice-cleaver" || drawn?.profile === "ice-katana") &&
            style.profile === "hair-high-tail") ||
          (drawn?.profile === "katana" &&
            style.profile === "hair-windswept" &&
            slots.includes("duelist-tails")))
      ) {
        const { sample, ...tail } = bindMantleHair(
          part.geometry,
          part.material,
          style.color,
          style.profile === "hair-flowing-skull",
        );
        hair.push(tail);
        releases.push(sample);
        continue;
      }
      hair.push(
        acquireFittedHair(
          part.geometry,
          part.material,
          style.color,
          style === choice
            ? swordLocks
              ? "highTie"
              : pinnedLocks
                ? "tucked"
                : gatherLocks
                  ? "gathered"
                  : (quiverLocks ?? (sweepCheeks ? "cheekGuard" : tuck))
            : drawn?.profile === "tide-trident" && style.profile === "tide-beard"
              ? "tideGuard"
              : undefined,
        ),
      );
    }
    const head =
      skin.skeleton.boneInverses[
        skin.skeleton.bones.findIndex((b) => b.name === "Head")
      ];
    const carrier = !!attachments?.some(
      (x) => x.profile === "industrial-tank-pack" || x.profile === "archer-quiver",
    );
    const archer =
      freeHands &&
      body === "male" &&
      attachments?.some(({ profile }) => profile === "archer-quiver");
    const mantle = !!attachments?.some((x) => x.profile === "frayed-shoulder-mantle");
    const blade =
      drawn && (isFittedSlashWeapon(drawn) || isPatrolGrip(drawn))
        ? "Slash"
        : drawn?.profile === "paired-daggers" || drawn?.profile === "dagger"
          ? "Thrust"
          : undefined;
    let flexibleWeapon: ReturnType<typeof bindWhip | typeof bindFlail> | undefined;
    const kicking = animations.some((clip) => clip.name === "kick");
    const stowedGear = !!combatHeight && !drawn;
    const beltDagger = !!dagger && stowedGear && throwMounts;
    const cinchSash =
      stowedGear && throwMounts && body === "male" && slots.includes("sash");
    const watch =
      !!sling ||
      sleeves ||
      isEncounterWeapon(drawn?.profile) ||
      drawn?.profile === "streamered-leaf-spear" ||
      drawn?.profile === "ice-katana" ||
      (stowedGear &&
        (slots.some(isFieldGuardCoat) ||
          (!throwMounts && wearsGuardArmour(body, slots, attachments)))) ||
      (!!combatHeight &&
        !!drawn &&
        !patrol &&
        !crowdWeapon &&
        (body === "male"
          ? slots.some(isBladeUniform) ||
            attachments?.some(({ profile }) => profile === "hollow-sun-hood") ||
            isPlateGuard(slots)
          : slots.includes("student-wrap-top") ||
            slots.includes("tunic-aad010a02b") ||
            slots.some(isSwordWrap)));
    const looseCape = freeHands && watch && slots.includes("ragged-serpent-cloak");
    const fieldScarf =
      drawn?.profile === "ice-cleaver" ||
      (watch && attachments?.some(({ profile }) => profile === "long-field-scarf"));
    // Keep the same cape drape and hood support as the free-hand stance.
    const cloakCut =
      !!combatHeight &&
      !patrol &&
      !crowdWeapon &&
      (drawn?.profile === "whip" || drawn?.profile === "katana" || !!ambushKnife) &&
      slots.includes("hooded-cloak");
    const guardHood =
      cloakCut ||
      (stowedGear && body === "male" && guarding && slots.includes("hooded-cloak"));
    const guardBrim = stowedGear && body === "male" && !throwMounts;
    const cloakBlades =
      (stowedGear || cloakCut) &&
      body === "male" &&
      slots.includes("hooded-cloak") &&
      attachments?.some(
        ({ profile, socket }) =>
          (socket === "LeftStow" || socket === "RightStow") &&
          (profile === "sword" || profile === "dagger" || profile === "katana"),
      );
    const femaleVolley = stowedGear && throwMounts && body === "female";
    const narrowCloak =
      (femaleVolley && slots.includes("hooded-cloak")) ||
      (cloakCut && body === "female");
    const robeVolley = (femaleVolley || ambushKnife) && slots.includes("robe");
    const skirtKnife =
      body === "male" &&
      drawn?.profile === "dagger" &&
      slots.includes("skirt") &&
      attachments?.some(
        ({ socket, profile }) => socket === "LeftStow" && profile === "katana",
      );
    const foldedTail =
      downward &&
      body === "female" &&
      (drawn?.profile === "katana" || drawn?.profile === "fan") &&
      attachments?.some(({ profile }) => profile === foxTailSkirt);
    // The bow keeps its folded carrier when the dagger leaves the opposite strap.
    const tailProfile =
      (foldedTail ||
        (downward && drawn?.profile === "dagger" && body === "female") ||
        ambushKnife ||
        (stowedGear && throwMounts) ||
        (drawn?.profile === "katana" && body === "male") ||
        (drawn?.profile === "dagger" &&
          body === "female" &&
          attachments?.some(
            (part) => part.socket === "RightStow" && part.profile === "bow",
          ))) &&
      attachments?.find(({ profile }) => foxTails.includes(profile))?.profile;

    let stowedKnife: Object3D | undefined;
    for (const { choice: socketItem, source } of equipment) {
      const item = fittedAttachmentMesh(source, body, socketItem, {
        face,
        headInverse: head,
        attachments,
        // Keep the patrol grip when the same weapon has a separate battle mount.
        blade: patrol && socketItem === drawn ? undefined : blade,
        combatHeight:
          combatHeight ??
          (socketItem.profile === "beard-long" ? beardHeight : undefined),
        stowMotion,
        overBeads:
          portraitGuard &&
          socketItem.profile === "beard-long" &&
          slots.includes("beads"),
        freeHands,
        bowDraw: femaleDraw,
        foldBrim:
          (stowedGear && (throwMounts || body === "male")) ||
          drawn?.profile === "axe" ||
          drawn?.profile === "katana" ||
          drawn?.profile === "sword" ||
          drawn?.profile === "crossbow" ||
          drawn?.profile === "whip",
        parts: slots,
        mountKey:
          drawn?.profile === "ice-katana" && socketItem.profile === "long-field-scarf"
            ? "iceScarf"
            : (variant?.mount ?? choice?.profile),
        overCloak:
          wearsFittedCloak(slots) ||
          (socketItem.profile === "long-field-scarf" && (carrier || mantle)),
        carrier,
      });
      if (
        combatHeight &&
        archer &&
        (socketItem.profile === "field-archer-bow" ||
          socketItem.profile === "archer-quiver")
      ) {
        releases.push(
          bindArcherFall(
            item.mesh,
            socketItem.profile,
            mantle ? "mantle" : slots.includes("ranger-fringe") ? "fringe" : "scarf",
            combatHeight,
            detail === "distant",
          ),
        );
      }
      if (freeHands && socketItem.profile === "night-hooks") {
        item.mesh.position.z -= 0.048;
        item.mesh.position.y -= 0.039;
        item.mesh.rotation.x -= 0.32;
        if (combatHeight)
          releases.push(
            bindSocketFall(item.mesh, "maleHooks", combatHeight, [
              -1.2575,
              (4 * Math.PI) / 3,
              2.3805,
            ]),
          );
      }
      if (
        freeHands &&
        (socketItem.profile === "daybreak-train" ||
          socketItem.profile === "thread-streamers")
      )
        releases.push(bindTrain(item.mesh, socketItem.profile === "daybreak-train"));
      if (freeHands && combatHeight && socketItem.profile === "seal-card-fan")
        releases.push(
          bindSocketFall(item.mesh, "maleFan", combatHeight, [
            -0.8205,
            (7 * Math.PI) / 6,
            -1.3123,
          ]),
        );
      if (combatHeight && sling && socketItem.profile === sling) {
        // Keep the shaft outside the mantle, with only the post through the cloth.
        if (twinAxes && sling === "back-polearm")
          item.mesh.position.add(new Vector3(0, 0, -0.016));
        if (drawn?.profile === "cinder-sabre" && sling === "back-polearm" && mantle)
          item.mesh.position.add(new Vector3(0.026, 0, -0.072));
        releases.push(bindBackFall(item.mesh, sling, combatHeight, twinAxes));
      }
      // Centre the gauge between the raised wrists and seat the scarf inside the cuff.
      if (watch && drawn?.profile === "dagger" && socketItem.profile === "crown-tags")
        item.mesh.position.x -= 0.034;
      if (
        drawn?.profile === "tide-trident" &&
        socketItem.profile === "tide-aureole" &&
        combatHeight
      )
        releases.push(bindSocketFall(item.mesh, "maleFrame", combatHeight));
      if (staff && combatHeight) {
        // Pin the gauge below the crossing wrist. The wheel tips off as the wearer falls.
        if (socketItem.profile === "furnace-gauge")
          item.mesh.position.add(new Vector3(-0.003, -0.014, -0.009));
        if (socketItem.profile === "blossom-wheel")
          releases.push(bindSocketFall(item.mesh, "maleFrame", combatHeight));
      }
      if (watch && socketItem.profile === "prism-gauge") item.mesh.position.x -= 0.004;
      if (fieldScarf && socketItem.profile === "long-field-scarf") {
        if (drawn?.profile === "frost-crescent-cleaver")
          item.mesh.position.add(new Vector3(0.003, -0.01, -0.013));
        const coveredCloak =
          drawn?.profile === "silk-reaper" ||
          (watch &&
            slots.includes("ragged-serpent-cloak") &&
            (!drawn || drawn.profile === "dagger"));
        if (drawn?.profile === "silk-reaper")
          item.mesh.position.add(new Vector3(0, -0.02, 0.008));
        if (coveredCloak)
          item.mesh.position.z -= looseCape && detail === "distant" ? 0.024 : 0.022;
        if (
          detail === "distant" &&
          (drawn?.profile === "leaf-spear" ||
            drawn?.profile === "cinder-sabre" ||
            drawn?.profile === "weapon-c3921731e5")
        )
          item.mesh.position.z -= 0.003;
        if (watch && slots.includes("plate")) item.mesh.rotation.x -= 0.075;
        if (freeHands && slots.includes("left-lapped-pauldron")) {
          item.mesh.position.z -= 0.014;
          item.mesh.position.y -= 0.008;
        }
        if (freeHands && mantle) {
          item.mesh.rotation.x += 0.23;
          item.mesh.position.z -= 0.038;
          item.mesh.position.y -= 0.006;
        }
        if (watch && carrier && detail === "distant" && !archer)
          item.mesh.position.y -= 0.007;

        // Swing away from the back panels and leave the collar pinned to the neck.
        if (
          drawn?.profile === "katana" ||
          drawn?.profile === "dagger" ||
          drawn?.profile === "sword"
        )
          item.mesh.position.z -= drawn.profile === "dagger" ? 0.002 : 0.005;
        if (watch && slots.includes("duelist-tails")) {
          if (mantle) {
            item.mesh.position.y -= 0.003;
            item.mesh.position.z -= 0.016;
            item.mesh.rotation.x += 0.28;
          } else item.mesh.rotateZ(0.066);
        }

        releases.push(
          bindFieldScarf(
            item.mesh,
            body === "female" && slots.includes("duelist-tails")
              ? "split"
              : coveredCloak ||
                  drawn?.profile === "frost-crescent-cleaver" ||
                  (freeHands && mantle)
                ? "layered"
                : drawn?.profile === "ice-katana" || slots.includes("duelist-tails")
                  ? "cloak"
                  : "scarf",
            drawn?.profile === "silk-reaper",
          ),
        );
      }
      if (
        (drawn?.profile === "ice-cleaver" || (watch && (!!drawn || freeHands))) &&
        socketItem.profile === "frayed-shoulder-mantle"
      ) {
        // Keep the raised pauldron clear of the collar on the return swing.
        item.mesh.scale.x *= freeHands ? 0.69 : 0.82;
        item.mesh.position.z -= freeHands ? 0.016 : 0.012;
        releases.push(bindFieldScarf(item.mesh, "mantle"));
      }
      // Grip the haft below the head and turn its cutting edge into the sweep.
      if (combatHeight && !crowdWeapon && !patrol && socketItem === drawn) {
        if (drawn.profile === "whip") {
          item.mesh.translateY(0.0092);
          item.mesh.translateX(-0.006);
          flexibleWeapon = bindWhip(item.mesh, downward, lashDip);
        } else if (drawn.profile === "axe") {
          item.mesh.rotateX(body === "male" ? Math.PI / 3 : Math.PI / 4);
          item.mesh.translateX(-0.028);
        } else if (drawn.profile === "sickle" || drawn.profile === "fan") {
          if (drawn.profile === "sickle") {
            // Turn the hook forward and leave the heel clear of the wrist on release.
            item.mesh.rotateX(-1.28);
            item.mesh.rotateZ(-0.25);
            item.mesh.rotateY(0.27);
            item.mesh.translateX(0.022);
          }
          if (body === "female" && !downward && slots.includes("skirt")) {
            // Roll about the handle as the leading knee raises the hem.
            // The hook faces the opposite way to the broad edge of the fan.
            const roll = drawn.profile === "fan" ? -0.7 : 0.45;
            const rest = item.mesh.quaternion.clone();
            item.animate = (phase, motion) => {
              item.mesh.quaternion.copy(rest);
              if (motion === "walk")
                item.mesh.rotateX(
                  roll *
                    MathUtils.smoothstep(phase, 0.34, 0.54) *
                    (1 - MathUtils.smoothstep(phase, 0.66, 0.86)),
                );
            };
          }
        } else if (!downward) {
          if (drawn.profile === "flail") flexibleWeapon = bindFlail(item.mesh);
          item.animate = bindCastGrip(
            item.mesh,
            body,
            drawn.profile,
            choice?.profile,
            (drawn.profile !== "dagger" || !!skirtKnife) &&
              !!attachments?.some((part) => part.profile === "helmet-horned"),
          );
        }
      }
      // Keep the pommel clear of headgear and cheek locks in the high guard.
      if (watch && socketItem === drawn && drawn.profile === "sword")
        item.mesh.translateX(0.012);
      if (
        combatHeight &&
        !patrol &&
        body === "male" &&
        socketItem === drawn &&
        drawn.profile === "katana"
      )
        item.mesh.translateX(0.004);
      if (
        lowGrip === "reverse-offhand" &&
        combatHeight &&
        socketItem.profile === "paired-daggers" &&
        socketItem.socket === "LeftHand"
      ) {
        // Keep the second point behind the guard's fingers during the return.
        const palm = 0.062 / combatHeight;
        item.mesh.translateX(-palm);
        item.mesh.rotateY(Math.PI);
        item.mesh.translateX(palm);
      }
      if (
        downward &&
        combatHeight &&
        socketItem === drawn &&
        drawn.profile !== "whip"
      ) {
        const grip = downwardGrip[body][drawn.profile];
        if (!grip) throw new Error("Missing downward grip");
        const { pivot, roll, turn, pitch, slide } = grip;
        // Face the striking surface into the arc, keeping the handle seated in the palm.
        if (roll) item.mesh.rotateX(MathUtils.degToRad(roll));
        item.mesh.translateX(pivot / combatHeight);
        item.mesh.rotateZ(MathUtils.degToRad(turn));
        item.mesh.rotateY(MathUtils.degToRad(pitch));
        item.mesh.translateX((slide - pivot) / combatHeight);
        // Turn the straight tip away from the horns at the top of a cast
        // and past the folding panel as the cut comes down.
        if (
          body === "male" &&
          (drawn.profile === "sword" ||
            drawn.profile === "paired-daggers" ||
            drawn.profile === "club")
        ) {
          const horns = attachments?.some((part) => part.profile === "helmet-horned");
          const club = drawn.profile === "club";
          const pair = drawn.profile === "paired-daggers";
          const pleats = drawn.profile === "sword" && slots.includes("skirt");
          if (horns || pleats) {
            const hold = pair ? item.mesh.position.clone() : undefined;
            const rest = item.mesh.quaternion.clone();
            item.animate = (phase, motion) => {
              item.mesh.quaternion.copy(rest);
              if (hold) item.mesh.position.copy(hold);
              const casting = horns && motion === "spellcast";
              const weight = casting
                ? MathUtils.smoothstep(phase, 0.19, 0.26) *
                  (1 - MathUtils.smoothstep(phase, 0.32, 0.4))
                : pleats && motion === "slash"
                  ? MathUtils.smoothstep(phase, 0.56, 0.63) *
                    (1 - MathUtils.smoothstep(phase, 0.7, 0.8))
                  : 0;
              if (!weight) return;
              if (club) {
                const turn = MathUtils.degToRad(6) * weight;
                item.mesh.rotateY(turn);
                item.mesh.rotateZ(-turn);
              } else if (pair) {
                // Rock the knife about the handle to keep the edge clear of
                // the fingers as it turns past the horn.
                const palm = -0.046;
                item.mesh.translateX(palm);
                item.mesh.rotateZ(MathUtils.degToRad(-7 * weight));
                item.mesh.rotateY(MathUtils.degToRad(14 * weight));
                item.mesh.translateX(-palm);
              } else item.mesh.rotateZ(MathUtils.degToRad((casting ? 14 : 8) * weight));
            };
          }
        }
        // Roll the short weapon around the palm as the stroke meets a low target.
        if (
          lowGrip &&
          (drawn.profile === "fan" ||
            drawn.profile === "dagger" ||
            drawn.profile === "paired-daggers" ||
            drawn.profile === "hachiwara" ||
            drawn.profile === "sickle" ||
            (body === "male" &&
              (drawn.profile === "club" ||
                drawn.profile === "flail" ||
                drawn.profile === "axe")))
        ) {
          const knife =
            drawn.profile === "dagger" || drawn.profile === "paired-daggers";
          const sickle = drawn.profile === "sickle";
          const offset = lowGripOffset[drawn.profile];
          const steepHook = sickle && lowGrip === "steep-hook";
          const turn = steepHook ? -42 : offset.turn;
          // The paired blade turns about the middle of the handle on both rigs.
          const palm =
            (drawn.profile === "paired-daggers" ? -0.054 : pivot - slide) /
            combatHeight;
          const rest = item.mesh.quaternion.clone();
          const hold = item.mesh.position.clone();
          const animate = item.animate;
          item.animate = (phase, motion) => {
            item.mesh.quaternion.copy(rest);
            item.mesh.position.copy(hold);
            if (motion !== "slash" && !(knife && motion === "thrust")) {
              animate?.(phase, motion);
              return;
            }
            // Bring the hook forward before the shaft. Release the knife
            // early enough to clear the loose panel as the wrist drops.
            const rise = sickle
              ? MathUtils.smoothstep(phase, 0.305, 0.393)
              : MathUtils.smoothstep(phase, 0.34, 0.424);
            const release = knife
              ? MathUtils.smoothstep(phase, 0.48, 0.53)
              : sickle
                ? MathUtils.smoothstep(phase, 0.486, 0.57)
                : MathUtils.smoothstep(phase, 0.523, 0.6);
            const weight = rise * (1 - release);
            if (!weight) return;
            item.mesh.translateX(palm);
            item.mesh.rotateZ(MathUtils.degToRad(turn * weight));
            item.mesh.rotateY(MathUtils.degToRad(offset.pitch * weight));
            item.mesh.translateX(-palm + (offset.slide * weight) / combatHeight);
            if (sickle) {
              // Keep the heel between the thumb and fingers as the shaft turns.
              const drop = steepHook ? 0.024 : 0.016;
              item.mesh.translateY((-drop * weight) / combatHeight);
              item.mesh.translateZ((0.006 * weight) / combatHeight);
              if (lowGrip === "inward-hook")
                item.mesh.rotateX(MathUtils.degToRad(-20 * weight));
            }
          };
        }
        if (drawn.profile === "fan") {
          // Turn the fan edge-on around its handle as it passes the shin
          // after contact, and clear the forelock at the top of a cast.
          const shin = body === "male" && slots.includes("legarmour");
          const horn = attachments?.some(
            (part) =>
              part.profile === "helmet-horned" || part.profile === "hood-horned",
          );
          const brim = horn && body === "female";
          const pleats = body === "male" && slots.includes("skirt");
          const forelock = body === "male" && choice?.profile === "hair-cowlick";
          if (shin || forelock || horn || pleats) {
            const tilt = item.animate;
            const rest = item.mesh.quaternion.clone();
            const seat = item.mesh.position.clone();
            // Pivot at the fingers so the handle stays seated through the turn.
            const palm = -0.09 / (combatHeight * item.mesh.scale.x);
            item.animate = (phase, motion) => {
              item.mesh.quaternion.copy(rest);
              item.mesh.position.copy(seat);
              tilt?.(phase, motion);
              const roll =
                shin && motion === "slash"
                  ? MathUtils.smoothstep(phase, 0.53, 0.635) *
                    (1 - MathUtils.smoothstep(phase, 0.71, 0.82))
                  : forelock && motion === "spellcast"
                    ? MathUtils.smoothstep(phase, 0.19, 0.26) *
                      (1 - MathUtils.smoothstep(phase, 0.32, 0.4))
                    : 0;
              if (roll) item.mesh.rotateX((Math.PI / 12) * roll);
              const cast =
                horn && motion === "spellcast"
                  ? MathUtils.smoothstep(phase, 0.19, 0.24) *
                    (1 - MathUtils.smoothstep(phase, 0.33, 0.42))
                  : 0;
              const raise =
                horn && body === "male" && motion === "slash"
                  ? MathUtils.smoothstep(phase, 0.12, 0.2) *
                    (1 - MathUtils.smoothstep(phase, 0.29, 0.39))
                  : 0;
              const lower =
                pleats && motion === "slash"
                  ? MathUtils.smoothstep(phase, 0.49, 0.56) *
                    (1 - MathUtils.smoothstep(phase, 0.76, 0.86))
                  : 0;
              if (brim && (motion === "combat" || motion === "hurt")) {
                const seatX = (pivot - slide) / combatHeight;
                item.mesh.translateX(seatX);
                item.mesh.rotateY(MathUtils.degToRad(-16));
                item.mesh.translateX(-seatX);
              } else if (cast || raise || lower) {
                item.mesh.translateX(palm);
                item.mesh.rotateY(
                  MathUtils.degToRad(-24 * cast - 12 * (raise + lower)),
                );
                item.mesh.translateX(-palm);
              }
            };
          }
        }
        const horned = attachments?.some(
          ({ profile }) => profile === "helmet-horned" || profile === "hood-horned",
        );
        const blade = drawn.profile;
        const bowBehindEars =
          body === "female" &&
          blade === "dagger" &&
          attachments?.some(({ profile }) => profile === longFoxEars) &&
          attachments?.some(({ profile }) => profile === "bow");
        if (
          body === "male"
            ? ((blade === "axe" || blade === "sickle") && horned) ||
              (blade === "dagger" &&
                (horned || choice?.profile === "hairstyle-8ce97878bc"))
            : bowBehindEars ||
              (horned && (blade === "sword" || blade === "katana")) ||
              (foldedTail && blade === "katana")
        ) {
          // Pivot around the handle while the arm passes the head. Finish
          // the turn before the measured striking arc begins.
          const animate = item.animate;
          const rest = item.mesh.quaternion.clone();
          const hold = item.mesh.position.clone();
          const palm = (pivot - slide) / combatHeight;
          item.animate = (phase, motion) => {
            item.mesh.quaternion.copy(rest);
            item.mesh.position.copy(hold);
            const cast =
              motion === "spellcast"
                ? MathUtils.smoothstep(phase, 0.16, 0.245) *
                  (1 - MathUtils.smoothstep(phase, 0.33, 0.415))
                : 0;
            const lift =
              motion === "slash"
                ? MathUtils.smoothstep(phase, 0.12, 0.19) *
                  (1 - MathUtils.smoothstep(phase, 0.32, 0.4))
                : 0;
            const step =
              motion === "walk"
                ? MathUtils.smoothstep(phase, 0.065, 0.185) *
                  (1 - MathUtils.smoothstep(phase, 0.47, 0.585))
                : 0;
            // Roll the point between the ear and bow limb before the downward cut.
            const drawTurn =
              bowBehindEars && motion === "slash"
                ? MathUtils.smoothstep(phase, 0.11, 0.17) *
                  (1 - MathUtils.smoothstep(phase, 0.32, 0.412))
                : 0;
            const yaw = bowBehindEars
              ? 28 * drawTurn
              : blade === "sickle"
                ? 8 * cast
                : blade === "axe"
                  ? -12 * cast - 8 * step
                  : blade === "dagger"
                    ? 22 * cast
                    : blade === "katana" && !foldedTail
                      ? 16 * cast
                      : 0;
            const tilt = bowBehindEars
              ? -24 * drawTurn
              : blade === "sword"
                ? 8 * (cast + lift)
                : blade === "dagger"
                  ? -22 * cast
                  : blade === "katana"
                    ? foldedTail
                      ? 8 * lift
                      : 6 * (lift + cast)
                    : 0;
            if (!yaw && !tilt) return animate?.(phase, motion);
            item.mesh.translateX(palm);
            item.mesh.rotateY(MathUtils.degToRad(yaw));
            item.mesh.rotateZ(MathUtils.degToRad(tilt));
            item.mesh.translateX(-palm);
          };
        }
      }
      // Pitch the grip away from the long pleats as the knee rises.
      if (
        ambushKnife &&
        slots.includes("robe") &&
        socketItem.socket === "RightHand" &&
        socketItem.profile === "dagger"
      )
        item.mesh.rotateY(MathUtils.degToRad(6));
      if (
        (patrol || watch || (ambushKnife && slots.includes("skirt"))) &&
        body === "male" &&
        socketItem.socket === "RightHand" &&
        socketItem.profile === "dagger"
      ) {
        // A split skirt needs a shallower turn and more pitch to clear
        // the raised knee without drawing the point away from the target.
        item.mesh.rotateZ(MathUtils.degToRad(ambushKnife ? -5 : -8));
        // Roll the point clear of the crown as the casting hand passes overhead.
        if (watch && choice?.profile === "hairstyle-8ce97878bc")
          item.mesh.rotateY(0.19);
        item.mesh.rotateY(MathUtils.degToRad(ambushKnife ? 12 : 8));
      }
      if (
        (portraitGuard ||
          dagger ||
          drawn?.profile === "trident" ||
          (combatHeight && drawn)) &&
        socketItem.socket === "WaistStow" &&
        socketItem.profile === "dagger"
      ) {
        item.mesh.name = "ThrownDaggerStowed";
        // Cant the holster across the belt to clear both hands during a stride.
        item.mesh.position.z += 0.009;
        item.mesh.rotateZ(0.5);
        // The free wrist passes close to the belt during the knife recovery.
        item.mesh.position.x += ambushKnife && body === "female" ? 0.009 : 0.005;
        // Turn the belt knife away from the rising thigh on the deep cut.
        if (downward && body === "male" && drawn?.profile === "sickle") {
          const rest = item.mesh.rotation.z;
          item.animate = (phase, motion) => {
            item.mesh.rotation.z =
              rest +
              (motion === "slash"
                ? 0.18 *
                  MathUtils.smoothstep(phase, 0.32, 0.51) *
                  (1 - MathUtils.smoothstep(phase, 0.65, 0.77))
                : 0);
          };
        }
        if (
          (downward || armedGuard) &&
          body === "male" &&
          drawn?.profile === "trident"
        ) {
          // Tilt the holster away from the split hem. The deeper cut also
          // needs a slide along the belt as the knee rises.
          const { position, rotation } = item.mesh;
          const seat = position.clone();
          const rest = downward ? 0.5 : rotation.z;
          item.animate = (phase, motion) => {
            const tuck =
              motion === (downward ? "slash" : "punch")
                ? MathUtils.smoothstep(phase, 0.12, 0.29) *
                  (1 - MathUtils.smoothstep(phase, 0.73, 0.89))
                : 0;
            if (downward) {
              position.x = seat.x - 0.012 * tuck;
              position.z = seat.z - 0.008 * tuck;
            }
            rotation.z = MathUtils.lerp(rest, 0.325, tuck);
          };
        }
        if (kicking) {
          // Slide the holster along the belt as the supporting hip turns.
          // The fall has its own seat and roll on the split skirt.
          const { position, quaternion } = item.mesh;
          const seat = position.clone();
          const rest = quaternion.clone();
          const axis = new Vector3(0, 0, 1);
          const female = body === "female";
          item.animate = (phase, motion) => {
            if (motion === "die" && female && slots.includes("skirt")) return;
            const tuck =
              motion === "punch" || motion === "slash"
                ? MathUtils.smoothstep(phase, 0.12, 0.29) *
                  (1 - MathUtils.smoothstep(phase, 0.73, 0.89))
                : 0;
            position.x = seat.x + (female ? 0.035 : 0.007) * tuck;
            position.y = seat.y - (female ? 0.017 : 0.031) * tuck;
            quaternion.copy(rest);
            item.mesh.rotateOnWorldAxis(axis, (female ? -0.25 : -0.34) * tuck);
          };
        }
        if (
          body === "female" &&
          (ambushKnife ||
            (beltDagger && (slots.includes("skirt") || fork)) ||
            drawn?.profile === "katana")
        ) {
          // Keep the tip raised over the trouser leg until the knee passes.
          // The skirt folds early, so its holster can turn straight away.
          const { position, rotation } = item.mesh;
          const seat = position.clone();
          releases.push((phase) => {
            const roll = MathUtils.smoothstep(phase, 0.07, 0.205);
            position.set(
              seat.x + 0.013 * roll,
              seat.y + 0.01 * roll,
              seat.z + 0.017 * roll,
            );
            const turn = fork
              ? MathUtils.lerp(0.235, 0.395, MathUtils.smoothstep(phase, 0.315, 0.385))
              : 0.395;
            rotation.z = 0.5 - turn * roll;
          });
        }
      }
      // Seat the throwing belt beyond the hip as the shoulder rolls
      // over the spare dagger or turns into the bow draw.
      if (
        combatHeight &&
        body === "female" &&
        socketItem.socket === "Hips" &&
        attachments?.some(({ profile }) => profile === "hachiwara") &&
        ((draw && socketItem.profile === kunaiProfile) ||
          (socketItem.profile === "shuriken" &&
            attachments.some(({ profile }) => profile === "dagger")))
      )
        item.mesh.position.z -= 0.002;
      if (
        cinchSash &&
        socketItem.socket === "Hips" &&
        socketItem.profile === "shuriken"
      )
        item.mesh.position.z -= 0.004;
      if (socketItem.socket === "Hips" && socketItem.profile === "dagger")
        item.mesh.visible = false;
      if (
        beltDagger &&
        body === "female" &&
        socketItem.socket === "RightStow" &&
        socketItem.profile === "whip"
      )
        item.mesh.position.z += 0.004;
      if (
        watch &&
        stowedGear &&
        !throwMounts &&
        combatHeight &&
        (socketItem.profile === "reed-basket" ||
          socketItem.profile === "gallery-frame" ||
          socketItem.profile === "salvage-reel")
      ) {
        // Seat the basket between the hat brim and pouch. The wide frame
        // hangs farther back to leave room for the casting elbow.
        if (socketItem.profile === "reed-basket") {
          item.mesh.position.y -= 0.019;
          item.mesh.position.z -= 0.023;
        } else if (socketItem.profile === "gallery-frame") {
          item.mesh.position.z -= 0.014;
        }
        releases.push(
          bindSocketFall(
            item.mesh,
            body === "male" ? "maleFrame" : "femaleFrame",
            combatHeight,
          ),
        );
      }
      if (sleeves && combatHeight) {
        // Turn the pin toward the temple between the two casting hands.
        // Both ornaments tip off their mount as the wearer rolls backward.
        if (socketItem.profile === "echo-fan") {
          item.mesh.position.y += 0.05;
          item.mesh.position.z -= 0.018;
          item.mesh.position.x += 0.072;
          item.mesh.rotateY(-0.702);
          item.mesh.rotateX(0.471);
          item.mesh.rotateZ(0.168);
          item.mesh.scale.multiplyScalar(0.959);
        } else if (socketItem.profile === "radiant-wheel") {
          item.mesh.position.y += 0.07;
          item.mesh.position.z -= 0.042;
        } else if (socketItem.profile === "ceremonial-lantern")
          item.mesh.position.z += 0.012;
        if (socketItem.profile === "echo-fan" || socketItem.profile === "radiant-wheel")
          releases.push(
            bindSocketFall(
              item.mesh,
              socketItem.profile === "echo-fan"
                ? "femaleFan"
                : drawn?.profile === "dagger"
                  ? "femaleWheel"
                  : "femaleFrame",
              combatHeight,
            ),
          );
      }
      if (watch && socketItem.profile === "hollow-sun-hood") {
        item.mesh.position.z -= 0.006;
        item.mesh.position.y += 0.002;
      }
      if (watch && drawn?.profile === "sickle" && socketItem.profile === "watch-coif")
        item.mesh.position.y += 0.005;
      if (
        watch &&
        socketItem.profile === "headwear-85d99e4047" &&
        (twinAxes || (slots.includes("quill-mantle") && drawn?.profile === "sword"))
      )
        item.mesh.position.y += 0.016;
      if (
        drawn?.profile === "frost-crescent-cleaver" &&
        socketItem.profile === "field-cowl"
      )
        item.mesh.position.y += 0.008;
      if (watch && socketItem.profile === "headwear-1937fffde3") {
        // Raise the rim above the blocking wrist and keep the rear clear of the sleeve.
        item.mesh.position.y += 0.02;
        item.mesh.position.z -= 0.004;
      }
      if (cloakBlades && socketItem.profile === "wide-hat") {
        // Lift the back rim off the gathered collar.
        item.mesh.position.y += 0.008;
        item.mesh.position.z -= 0.006;
        item.mesh.rotateX(kicking ? 0.07 : 0.15);
      }
      // Seat the tips below the casting hand.
      if ((femaleVolley || tailProfile) && socketItem.profile === longFoxEars) {
        item.mesh.position.y -= 0.01;
        if (body === "male") item.mesh.position.z += 0.005;
        if (draw) {
          // Pin the ears back during extraction and release them as the hand descends.
          const rest = item.mesh.scale.clone();
          item.animate = (phase, motion) => {
            const fold =
              motion === "shoot"
                ? MathUtils.smoothstep(phase, 0.16, 0.29) *
                  (1 - MathUtils.smoothstep(phase, 0.37, 0.48))
                : 0;
            item.mesh.scale.set(
              rest.x * (1 - 0.15 * fold),
              rest.y * (1 - 0.43 * fold),
              rest.z,
            );
          };
        }
      }
      if (tailProfile && socketItem.profile === tailProfile) {
        const { walking, sample } = bindFoxTail(item.mesh, body, foldedTail);
        item.mesh.userData.walkMount = { rest: walking } satisfies WalkMount;
        releases.push(sample);
        if (draw)
          item.animate = (phase, motion) => {
            // The lower limb passes the brush as the bow lifts off the shoulder.
            if (motion === "shoot")
              item.mesh.rotateY(0.048 * (1 - MathUtils.smoothstep(phase, 0, 0.115)));
          };
      }
      // Cant the spare spear away from the exposed shoulder of the low fan guard.
      if (
        downward &&
        body === "male" &&
        drawn?.profile === "fan" &&
        socketItem.socket === "LeftStow" &&
        socketItem.profile === "spear"
      )
        item.mesh.rotateOnWorldAxis(new Vector3(0, 0, 1), MathUtils.degToRad(12));
      // During a stationary guard the raised elbow pulls the belt and
      // shoulder straps in opposite directions. Keep each tab seated
      // while the far end of the scabbard clears the leg or tail.
      if (portraitGuard) {
        const { socket, profile } = socketItem;
        if (profile === "hood" && slots.includes("hooded-cloak")) {
          item.mesh.position.y += 0.01;
          item.mesh.rotateOnWorldAxis(new Vector3(1, 0, 0), MathUtils.degToRad(6));
        }
        if (
          socket === "RightStow" &&
          profile === "dagger" &&
          body === "female" &&
          choice?.profile === "hairstyle-1cfcf00a94"
        ) {
          item.mesh.rotateOnWorldAxis(new Vector3(0, 0, 1), MathUtils.degToRad(-10));
          item.mesh.rotateOnWorldAxis(new Vector3(1, 0, 0), MathUtils.degToRad(6));
        }
        if (socket === "WaistStow" && profile === "dagger" && slots.includes("plate"))
          item.mesh.rotateOnWorldAxis(new Vector3(0, 0, 1), MathUtils.degToRad(-10));
        if (socket === "RightStow" && profile === "katana" && body === "female") {
          if (
            attachments?.some(
              (p) =>
                foxTails.includes(p.profile) ||
                (p.profile === "bow" && p.socket === "LeftStow"),
            )
          )
            item.mesh.rotateOnWorldAxis(new Vector3(0, 0, 1), MathUtils.degToRad(8));
          else if (
            attachments?.some(
              (p) =>
                p.socket === "LeftStow" &&
                (p.profile === "trident" || p.profile === "dagger"),
            )
          )
            item.mesh.position.x -= 0.008;
        }
        if (
          socket === "LeftStow" &&
          profile === "sickle" &&
          slots.includes("plate") &&
          attachments?.some((p) => p.profile === "shield" || p.profile === "beard-long")
        ) {
          item.mesh.position.y += 0.01;
          item.mesh.rotateOnWorldAxis(new Vector3(1, 0, 0), MathUtils.degToRad(-5));
        }
      }
      if (combatHeight && socketItem.socket === "ReplicaStow") {
        item.mesh.userData.replicaStow = true;
        // Keep the rim clear in recoil and the narrow tabs seated through a stride.
        const bow = socketItem.profile === "bow";
        if (bow) item.mesh.position.z += 0.003;
        if (bow && kicking) item.mesh.position.x += 0.029;
        // The folded rim follows the belt away from the rising thigh.
        if (
          bow &&
          downward &&
          (drawn?.profile === "fan" || (body === "male" && drawn?.profile === "sickle"))
        ) {
          const rest = item.mesh.position.x;
          item.animate = (phase, motion) => {
            item.mesh.position.x =
              rest -
              (motion === "slash"
                ? 0.015 *
                  MathUtils.smoothstep(phase, 0.36, 0.51) *
                  (1 - MathUtils.smoothstep(phase, 0.65, 0.77))
                : 0);
          };
        }
        // The skirt lifts with the leading leg under the belt clasp.
        if (body === "female") item.mesh.position.y += 0.005;
        item.mesh.scale.z *= bow ? 1.85 : 1.15;
      }
      if (stowedGear && socketItem.profile === "crown") {
        // Seat the circlet on the raised helmet shell or clear the bare brow.
        if (socketItem.fit === "wide-hat" && body === "male") {
          item.mesh.scale.z *= 0.72;
          item.mesh.scale.x *= 0.93;
          item.mesh.position.z += 0.027;
          item.mesh.position.y += 0.004;
        } else if (socketItem.fit === "helmet-horned" && body === "male") {
          item.mesh.position.y += 0.013;
          item.mesh.position.z += 0.015;
          item.mesh.rotateX(Math.PI / 12);
        } else if (socketItem.fit === "hood-horned" && body === "male") {
          item.mesh.position.y += 0.0104;
          item.mesh.position.z += 0.0136;
          item.mesh.rotateX((7 * Math.PI) / 180);
        } else if (socketItem.fit === "base" && body === "male") {
          item.mesh.scale.x = 0.82;
          item.mesh.position.y += 0.0125;
          item.mesh.position.z += 0.001;
          item.mesh.rotateX(Math.PI / 15);
        } else if (socketItem.fit === "ordinary" && body === "female") {
          item.mesh.position.z -= 0.002;
        }
      }
      // The caster uses both hands. The staff rests across the shoulder blades.
      if (combatHeight && crowdWeapon === "Staff" && socketItem.profile === "staff") {
        item.mesh.position.set(0.078, 0.018, -0.137);
        item.mesh.rotation.set(Math.PI, 0.085, -1.47, "YZX");
        releases.push(bindSocketFall(item.mesh, "femaleStaff", combatHeight));
      }
      // Lengthen the warlord's haft around the grip, leaving its thickness
      // and the fingers untouched. The helmet rim clears the cloak collar.
      if (crowdWeapon === "Axe" && socketItem.profile === "axe") {
        item.mesh.translateX(-0.027);
        item.mesh.scale.x *= 1.24;
        item.mesh.scale.y *= 1.2;
      }
      if (crowdWeapon === "Axe" && socketItem.profile === "helmet-horned") {
        item.mesh.position.y += 0.006;
        item.mesh.position.z += 0.006;
      }
      if (crowdWeapon === "Sword" && socketItem.profile === "helmet") {
        item.mesh.position.y += 0.006;
      }
      // Raise the shield rim past the cuffs and bracelet on the lifting wrist.
      if (
        downward &&
        body === "male" &&
        (drawn?.profile === "club" ||
          (drawn?.profile === "sword" && slots.includes("bracelet"))) &&
        slots.includes("armarmour") &&
        (socketItem.profile === "shield" || socketItem.profile === "weapon-f08fab6aa1")
      ) {
        item.mesh.position.add(
          socketItem.profile === "shield"
            ? new Vector3(-0.02, 0.025, 0.005)
            : new Vector3(0.02, 0.025, -0.015),
        );
      }
      // Mirror the right-arm mount across the rig and cant the broad guard past the knuckles.
      if (combatHeight && crowdWeapon === "Sword" && socketItem.profile === "shield") {
        item.socket = "LeftForeArm";
        const mesh = item.mesh;
        mesh.position.x *= -1;
        mesh.quaternion.y *= -1;
        mesh.quaternion.z *= -1;
        mesh.scale.set(2, 2, 1.35);
        mesh.rotateX(-0.23);
        mesh.translateZ(0.0375);
        releases.push(bindSocketFall(mesh, "maleOffhand", combatHeight));
      } else if (
        combatHeight &&
        (socketItem.profile === "shield" ||
          (socketItem.profile === "riveted-roundshield" &&
            drawn?.profile === "patrol-leaf-spear") ||
          (body === "female" && socketItem.profile === "weapon-f08fab6aa1"))
      ) {
        // The female rig rolls across the left rim as well as the right.
        const guard =
          socketItem.profile === "riveted-roundshield"
            ? "maleBuckler"
            : socketItem.profile === "shield"
              ? (`${body}Shield` as const)
              : "femaleMirror";
        if (guard === "maleBuckler" && detail === "distant")
          item.mesh.translateZ(0.006);
        if (guard === "maleShield") item.mesh.translateX(0.003);
        // Keep the rim clear as the simplified gauntlet bends at the wrist.
        if (
          guard === "femaleShield" &&
          detail === "distant" &&
          slots.includes("armarmour")
        )
          item.mesh.translateZ(0.003);
        releases.push(bindSocketFall(item.mesh, guard, combatHeight));
        item.mesh.updateMatrix();
        item.mesh.userData.walkMount = {
          rest: item.mesh.matrix.toArray(),
        } satisfies WalkMount;
      }
      // Seat the guards above the wrist so their rims clear the bow and string.
      if (maleDraw && socketItem.profile === "weapon-f08fab6aa1") {
        const bracer = detail === "distant" && slots.includes("armarmour");
        item.mesh.position.add(new Vector3(bracer ? -0.003 : -0.004, 0.024, -0.005));
      }
      if (
        (femaleDraw &&
          (socketItem.profile === "weapon-f08fab6aa1" ||
            socketItem.profile === "shield")) ||
        (maleDraw && socketItem.profile === "shield" && slots.includes("armarmour"))
      ) {
        const shift = new Vector3(0, maleDraw ? 0.052 : 0.034, 0);
        if (femaleDraw && detail === "distant" && slots.includes("armarmour")) {
          if (socketItem.profile === "shield") shift.set(-0.016, 0.022, 0.01);
          else shift.set(0.02, 0.034, 0.01);
        }
        item.animate = (_, motion) => {
          if (motion === "shoot") item.mesh.position.add(shift);
        };
      }
      // Seat the circlet and hood together below the reaching hand.
      if (
        femaleDraw &&
        (socketItem.profile === "hood-horned" || socketItem.profile === "crown")
      ) {
        item.mesh.scale.y *= 0.8;
        item.mesh.position.z += 0.006;
        if (socketItem.profile === "crown") item.mesh.position.y -= 0.007;
      }
      // Keep the trailing edge above the raised sleeve during the roll.
      if (guardHood && socketItem.profile === "hood") {
        item.mesh.position.y += 0.006;
        item.mesh.position.z += 0.002;
      }
      if (
        (stowedGear || drawn?.profile === "katana") &&
        body === "male" &&
        socketItem.profile === "hood-horned"
      ) {
        // Lift the opening over the brow and pitch the tip forward for the roll.
        item.mesh.rotateX((7 * Math.PI) / 180);
        item.mesh.position.y += 0.01;
        item.mesh.position.z += 0.01;
      }
      if (
        (stowedGear ||
          drawn?.profile === "axe" ||
          drawn?.profile === "katana" ||
          braceHelmet ||
          skirtKnife ||
          (body === "male" && ambushKnife)) &&
        socketItem.profile === "helmet-horned"
      ) {
        // Lift the cheek plates over the raised shoulder and angle the rear rim
        // away from the floor as the wearer rolls onto their back.
        item.mesh.rotateX(Math.PI / 30);
        item.mesh.position.y += 0.006;
        if (body === "male") item.mesh.position.z += maleDraw ? 0.014 : 0.003;
      }
      if (
        body === "male" &&
        socketItem.socket === "RightStow" &&
        socketItem.profile === "sword" &&
        attachments?.some(
          (part) =>
            part.socket === "RightHand" &&
            (part.profile === "shuriken" || part.profile === "weapon-c8b41947d7"),
        )
      )
        turnThrowSheath(item.mesh);
      if (
        combatHeight &&
        (socketItem.socket === "LeftStow" || socketItem.socket === "RightStow") &&
        (isFlatCarry(socketItem.profile) ||
          (ambushKnife && socketItem.profile === "spear") ||
          (drawn &&
            socketItem.socket === "LeftStow" &&
            (isLongCarry(socketItem.profile) || isVolleyPole(socketItem.profile))) ||
          ((throwMounts || ambushKnife || drawn?.profile === "flail") &&
            socketItem.profile === "flail") ||
          (stowedGear &&
            (isLongCarry(socketItem.profile) ||
              (throwMounts &&
                socketItem.socket === "LeftStow" &&
                isVolleyPole(socketItem.profile)))) ||
          socketItem.profile === "dagger" ||
          socketItem.profile === "sword" ||
          (drawn?.profile === "ice-cleaver" && socketItem.profile === "ice-cleaver") ||
          (drawn?.profile === "paired-katana" &&
            socketItem.profile === "paired-katana") ||
          socketItem.profile === "katana")
      ) {
        const opposite = socketItem.socket === "LeftStow" ? "RightStow" : "LeftStow";
        const other = attachments?.find((p) => p.socket === opposite)?.profile;
        if (
          twinAxes &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "axe"
        ) {
          item.mesh.position.add(new Vector3(-0.008, 0, -0.014));
          item.mesh.rotateY(-0.17);
        }
        if (
          body === "female" &&
          drawn?.profile === "paired-katana" &&
          socketItem.socket === "LeftStow"
        ) {
          item.mesh.position.add(new Vector3(0.013, -0.01, -0.018));
        }
        // A thin shirt leaves the coil low on the back during recoil.
        if (
          stowedGear &&
          body === "male" &&
          slots.includes("shirt") &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "whip" &&
          other === "sword"
        )
          item.mesh.position.y += 0.006;
        // A short sheath below the gathered tail clears the elbow on recoil.
        if (
          throwMounts &&
          tuck === "gathered" &&
          socketItem.socket === "RightStow" &&
          socketItem.profile === "dagger"
        )
          item.mesh.position.z -= 0.002;

        // A crossed katana holds the straight grip clear of the casting
        // sleeve and the club head clear of the kunai through recoil.
        if (
          stowedGear &&
          throwMounts &&
          guarding &&
          body === "male" &&
          slots.includes("leather") &&
          socketItem.socket === "RightStow" &&
          (socketItem.profile === "club" || socketItem.profile === "sword") &&
          other === "katana"
        )
          item.mesh.position.z -= 0.002;
        // Lift the left guard past the loose ends of long hair as the arms
        // close. The string and the second curved blade use wider straps.
        if (
          guardLocks &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "katana" &&
          (!other || other === "sword")
        ) {
          item.mesh.position.y += 0.007;
          item.mesh.position.x += 0.001;
        }

        // Lift the hilt past the casting sleeve and clear the walking shield.
        if (
          robeVolley &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "katana"
        ) {
          item.mesh.position.y += 0.005;
          item.mesh.position.z -= 0.01;
        }
        // The crossed grips need separate planes above the raised elbow
        // and through release. Leather already sets the outer grip back.
        if (
          throwMounts &&
          body === "female" &&
          socketItem.profile === "katana" &&
          other === "katana" &&
          !slots.includes("leather")
        )
          item.mesh.position.z -= socketItem.socket === "RightStow" ? 0.003 : 0.005;
        if (
          socketItem.socket === "RightStow" &&
          socketItem.profile !== "flail" &&
          !isFlatCarry(socketItem.profile) &&
          !isLongCarry(socketItem.profile)
        ) {
          // Pivot the grip against the shoulder as the raised shield or
          // a second sheath pulls the strap away at the start of a fall.
          const pivot =
            throwMounts ||
            (body === "female" &&
              (socketItem.profile === "katana" ||
                (socketItem.profile === "sword" &&
                  (mirrorGuard ||
                    other === "paired-daggers" ||
                    other === "axe" ||
                    other === "katana"))));
          item.animate = bindRightStow(item.mesh, body, socketItem, slots, pivot);
        }
        // A short-haired archer carries the spear upright. Seat the bow tab
        // against the breastplate as the shoulders roll forward during a cast.
        if (
          throwMounts &&
          body === "male" &&
          choice?.profile === "hair-short" &&
          slots.includes("plate") &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "bow" &&
          other === "spear"
        )
          item.mesh.position.z += 0.005;
        // The narrow tab lifts off the plate when the bare shoulder extends.
        if (
          (throwMounts || (!other && slots.includes("plate"))) &&
          body === "male" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "sickle"
        )
          item.mesh.position.z += 0.002;
        if (
          maleDraw &&
          other === "bow" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "sickle"
        )
          item.mesh.position.z -= 0.006;
        // The tall spear passes the loose rear locks during release and fall.
        if (
          body === "male" &&
          other === "bow" &&
          socketItem.socket === "RightStow" &&
          socketItem.profile === "spear" &&
          choice?.profile === "hair-messy"
        )
          item.mesh.position.add(new Vector3(-0.0105, 0, -0.008));
        // Clear the drawn blade as it swings back past the left grip on a walk.
        if (
          body === "female" &&
          (drawn?.profile === "katana" || drawn?.profile === "sword") &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "katana"
        )
          item.mesh.position.y += 0.016;
        // Turn the lower limb away from the belt knife as the torso twists.
        if (
          ambushKnife &&
          body === "male" &&
          socketItem.socket === "RightStow" &&
          socketItem.profile === "bow" &&
          other === "spear" &&
          attachments?.some((part) => part.profile === kunaiProfile)
        )
          item.mesh.rotateZ(MathUtils.degToRad(-8));
        // Leave the folded fan room to drop inside the coil.
        if (
          ambushKnife &&
          body === "male" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "whip" &&
          other === "fan" &&
          attachments?.some((p) => p.socket === "ReplicaStow")
        )
          item.mesh.position.z -= 0.002;
        // Turn the scabbard out of the knee arc without crossing the bowstring.
        if (
          kicking &&
          body === "female" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "sword" &&
          other === "bow"
        ) {
          item.mesh.rotateOnWorldAxis(new Vector3(1, 0, 0), -0.05);
          item.mesh.rotateOnWorldAxis(new Vector3(0, 0, 1), 0.13);
        }
        // A lower strap leaves the cheek locks clear when the crown holds the hair loose.
        if (
          downward &&
          body === "female" &&
          drawn?.profile === "sword" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "katana" &&
          choice?.profile === "hair-long" &&
          attachments?.some(({ profile }) => profile === "crown")
        )
          item.mesh.position.y -= 0.015;
        releases.push(
          bindCombatSheath(
            item.mesh,
            body,
            socketItem.profile,
            combatHeight,
            socketItem.socket,
            // With the fork on the outer strap, the second sheath controls
            // the drop path past the right knee.
            drawn &&
              isVolleyPole(socketItem.profile) &&
              !(ambushKnife && body === "male" && socketItem.profile === "trident")
              ? drawn.profile
              : other,
            {
              cloakBlades,
              narrowCloak,
              wheelDagger: sleeves && drawn?.profile === "dagger",
              outerAxe: twinAxes,
              foldTail: !!tailProfile,
              leather: slots.includes("leather"),
              plate: slots.includes("plate"),
              longHair: choice?.profile === "hair-long",
              rakeBow:
                (stowedGear || drawn?.profile === "dagger") &&
                body === "male" &&
                choice?.profile === "hairstyle-d9e536d1a4",
            },
          ),
        );
        // The sheath restores its mount before each pose. Swing long grips
        // clear of the draw hand and seat flat weapons beside the quiver.
        if (
          femaleDraw &&
          other === "bow" &&
          (socketItem.profile === "sword" || socketItem.profile === "katana")
        ) {
          const sword = socketItem.profile === "sword";
          const turn = new Quaternion().setFromEuler(
            new Euler(0, MathUtils.degToRad(-15), MathUtils.degToRad(sword ? 20 : 30)),
          );
          const seat = sword
            ? new Vector3(-0.0143, 0.0003, -0.034)
            : new Vector3(0.026, -0.0688, -0.0007);
          item.animate = (_, motion) => {
            if (motion !== "shoot") return;
            item.mesh.position.applyQuaternion(turn).add(seat);
            item.mesh.quaternion.premultiply(turn);
          };
        } else if (maleDraw && other === "bow") {
          const left = socketItem.socket === "LeftStow";
          const profile = socketItem.profile;
          const sword = left && profile === "sword";
          const axe = !left && profile === "axe";
          if (sword || axe || profile === "spear" || (left && profile === "katana")) {
            const pin = axe
              ? new Vector3(-0.033, 0.037, -0.095)
              : sword
                ? new Vector3(0.022, 0, 0)
                : item.mesh.position.clone();
            const degrees = sword ? 18 : axe ? -18 : left ? 20 : -10;
            const turn = new Quaternion().setFromAxisAngle(
              new Vector3(0, 0, 1),
              MathUtils.degToRad(degrees),
            );
            const seat = pin.clone();
            if (!left && profile === "spear") seat.add(new Vector3(0.01, 0, -0.012));
            item.animate = (_, motion) => {
              if (motion !== "shoot") return;
              item.mesh.position.sub(pin).applyQuaternion(turn).add(seat);
              item.mesh.quaternion.premultiply(turn);
            };
          } else if (left && profile === "bow") {
            // Only the primary mount swaps with the bow in the hands.
            item.mesh.name = "SpareBow";
          } else if (
            !left &&
            (profile === "fan" || profile === "whip" || profile === "hachiwara")
          ) {
            const shift = new Vector3(profile === "hachiwara" ? 0.09 : 0.06, 0, -0.01);
            item.animate = (_, motion) => {
              if (motion === "shoot") item.mesh.position.add(shift);
            };
          }
        }
        // Roll the upper limb behind the shoulder as the blade passes the strap.
        if (
          downward &&
          body === "female" &&
          (drawn?.profile === "sword" ||
            drawn?.profile === "katana" ||
            drawn?.profile === "hachiwara") &&
          socketItem.socket === "RightStow" &&
          socketItem.profile === "bow"
        ) {
          const tilt = new Quaternion().setFromEuler(
            new Euler(MathUtils.degToRad(8), 0, MathUtils.degToRad(12)),
          );
          const turn = new Quaternion();
          item.animate = (phase, motion) => {
            if (motion !== "slash") return;
            const roll =
              MathUtils.smoothstep(phase, 0.14, 0.26) *
              (1 - MathUtils.smoothstep(phase, 0.3, 0.42));
            item.mesh.quaternion.premultiply(turn.identity().slerp(tilt, roll));
          };
        }
        // Pivot the sheath at its upper strap while the knee rises.
        // bindCombatSheath restores the mount before each pose.
        if (
          body === "female" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "sword" &&
          kicking
        ) {
          const axis = new Vector3(1, 0, 0);
          item.animate = (phase, motion) => {
            if (motion !== "punch" && motion !== "slash") return;
            const lift =
              MathUtils.smoothstep(phase, 0.035, 0.155) *
              (1 - MathUtils.smoothstep(phase, 0.24, 0.41));
            item.mesh.rotateOnWorldAxis(axis, 0.085 * lift);
          };
        }
        // Pull the coil in as the punching shoulder extends so its strap
        // follows the back through the weight transfer.
        if (
          throwMounts &&
          body === "male" &&
          socketItem.socket === "LeftStow" &&
          socketItem.profile === "whip" &&
          other === "katana" &&
          animations.some((clip) => clip.name === "Punch")
        ) {
          const rest = item.mesh.position.z;
          item.animate = (phase, motion) => {
            if (motion !== "die")
              item.mesh.position.z =
                rest +
                (motion === "punch"
                  ? 0.003 *
                    MathUtils.smoothstep(phase, 0.12, 0.35) *
                    (1 - MathUtils.smoothstep(phase, 0.58, 0.82))
                  : 0);
          };
        }
        if (hasThrowClip) {
          // A decoy can be cloned mid-throw, including on a detail swap.
          // Keep the rest transform on each item so paired gear stays independent.
          item.mesh.updateMatrix();
          const rest = item.mesh.matrix.toArray();
          // The walking pelvis turns away from the straps. Seat the outer
          // grip close to the back and pitch the sword tip clear of the kunai.
          if (socketItem.socket === "LeftStow") {
            if (body === "male" && socketItem.profile === "sickle") {
              if (other === "bow" || other === "katana") rest[14] += 0.012;
              if (other === "sword") rest[14] += 0.006;
            }
            if (
              body === "male" &&
              socketItem.profile === "bow" &&
              other === "spear" &&
              choice?.profile !== "hair-long"
            )
              rest[14] += 0.005;
            if (
              body === "female" &&
              socketItem.profile === "sword" &&
              other === "bow"
            ) {
              new Matrix4()
                .makeRotationX(0.1)
                .multiply(item.mesh.matrix)
                .setPosition(item.mesh.position)
                .toArray(rest);
              rest[14] += 0.015;
            }
          }
          // Turn the walking scabbard clear of the tail during a throw.
          if (
            tailProfile &&
            socketItem.socket === "RightStow" &&
            socketItem.profile === "katana"
          ) {
            new Matrix4()
              .makeRotationZ(0.07)
              .multiply(item.mesh.matrix)
              .setPosition(item.mesh.position)
              .toArray(rest);
          }
          item.mesh.userData.walkMount = {
            rest,
            sword:
              socketItem.socket === "RightStow" &&
              (socketItem.profile === "sword" || socketItem.profile === "katana")
                ? body
                : undefined,
            daggerHair:
              socketItem.socket === "LeftStow" &&
              socketItem.profile === "dagger" &&
              body === "female"
                ? choice?.profile
                : undefined,
          } satisfies WalkMount;
        }
      }
      if (
        socketItem.profile === "dagger" &&
        "thrown" in socketItem &&
        socketItem.thrown
      )
        stowedKnife = item.mesh;
      carried.push(item);
      if (item.socket !== "Ground" && !skin.skeleton.getBoneByName(item.socket))
        throw new Error("Missing equipment socket");
    }
    if (watch && combatHeight && carrier) {
      const pack = carried.find(({ profile }) => profile === "industrial-tank-pack");
      if (pack)
        releases.push(
          bindPackFall(
            pack.mesh,
            carried
              .filter(
                ({ profile }) =>
                  profile === "inspection-canister" ||
                  profile === "ampoule-toolcase" ||
                  profile === "foundry-crucible",
              )
              .map(({ mesh }) => mesh),
            combatHeight,
          ),
        );
    }
    outfit = acquireFittedClothing(
      skin,
      layers,
      dyes,
      patches,
      variant?.courier ? { ...face, visor: true } : face,
      detail,
      initial,
      {
        height: fittedSilhouetteHeight(detail, height),
        travelSilhouette,
        hair: choice ? hair[0]?.geometry : undefined,
        equipment:
          detail === "distant" ? carried.map(({ mesh }) => mesh.geometry) : undefined,
      },
      draw && slots.includes("scarf")
        ? "bow-scarf"
        : staff
          ? "staff"
          : watch
            ? archer && (mantle || slots.includes("ranger-fringe"))
              ? "archer"
              : looseCape
                ? "cloaked-guard"
                : "watch"
            : cinchSash
              ? kicking
                ? "kick-sash"
                : "sash"
              : narrowCloak
                ? "hooded-cloak"
                : plateJab && detail !== "full"
                  ? "plate"
                  : stowedGear &&
                      body === "male" &&
                      slots.includes("tunic-aad010a02b") &&
                      slots.includes("belt")
                    ? "belt"
                    : undefined,
    );
    await outfit.ready;
    signal.throwIfAborted();
    // With no rigid shoes the outside toe plants first during the jab.
    if (freeHands && barefootGuard(slots, attachments)) {
      const support: Record<string, number[]> = contacts[body][detail];
      outfit.soleSamples.push(...(support.bareToes ?? []));
    }
    // A belt or leg guard can omit entire layers. Resolve the authored contact
    // indices against the layers actually present in this detail level.
    const fallSamples: number[] = [];
    if (animations.some(({ name }) => name === "Die")) {
      const support: Record<string, number[]> = contacts[body][detail];
      fallSamples.push(...(support.body ?? []));
      if (barefootGuard(slots, attachments))
        fallSamples.push(...(support.bareSoles ?? []));
      if (watch && body === "female") fallSamples.push(...(support.coatBack ?? []));
      for (const part of slots) {
        if (
          part === "skirt" &&
          !beltDagger &&
          !slots.includes("open-travel-kimono-short")
        )
          continue;
        // The flexible sash settles over the cape. Only rigid layers can
        // support the wearer, independently of the preceding frame.
        if (
          part === "ragged-guard-sash" &&
          (drawn?.profile === "ice-katana" ||
            (watch &&
              (slots.includes("ragged-serpent-cloak") ||
                slots.includes("votive-cuirass"))))
        )
          continue;
        const layer = outfit.layerRanges[part];
        if (!layer) continue;
        // A shorter cut can omit the cuff or belt. Its indices must never
        // spill into the next garment in the combined mesh.
        for (const i of support[part] ?? []) {
          if (i < layer.count) fallSamples.push(layer.start + i);
        }
      }
    }
    return {
      canRefine,
      asset,
      skin,
      hair,
      carried,
      stowedKnife,
      outfit,
      animations,
      stowedGear,
      narrowCloak,
      guardHood,
      watch,
      sleeves,
      looseCape,
      strapped: looseCape && !!sling,
      fieldScarf,
      guardBrim,
      robeVolley,
      cloakBlades,
      beltDagger,
      flexibleWeapon,
      braceHelmet,
      grip: drawn?.profile,
      fallSamples,
      releases,
      release,
    };
  } catch (error) {
    release();
    throw error;
  } finally {
    signal.removeEventListener("abort", release);
  }
};

/** Swap resident geometry under a single animated skeleton so camera changes preserve the stride. */
export const createFittedLook = async (
  look: FittedLook,
  detail: CharacterModelDetail,
  signal: AbortSignal,
  invalidate?: () => void,
  onError?: (error: unknown) => void,
  height = Infinity,
) => {
  let gearDetail: ReturnType<typeof bindGearDetail>;
  let visible = await loadFittedLook(look, detail, signal, height);
  let desired = detail;
  const silhouette = createCharacterSilhouette(invalidate, true, look.travelSilhouette);
  let pending: AbortController | undefined;
  let retryAfter = 0;
  let disposed = false;
  const scene = clone(visible.asset.scene);
  const skin = scene.getObjectByName("Body") as SkinnedMesh;
  const cloth = (skin.material as MeshStandardMaterial).clone();
  cloth.emissiveMap = null;
  const { glow, shadow } = look.dyes;
  if (glow) {
    cloth.emissive.setRGB(glow[0] / 255, glow[1] / 255, glow[2] / 255, SRGBColorSpace);
    cloth.emissiveIntensity = 3.2;
  }
  if (shadow) {
    cloth.defines = {
      ...cloth.defines,
      SHADOW_EYES:
        look.body === "male" ? "vec3(181.,168.48,2.88)" : "vec3(171.,156.59,3.22)",
    };
    cloth.onBeforeCompile = shadeShadowFace;
  } else if (glow) cloth.onBeforeCompile = shadeGlowingEyes;
  else configurePaintedClothing(cloth, look.body, scene, look.dyes.skin);
  if (shadow || glow) bindPortraitLight(cloth);
  skin.material = cloth;
  const hair = visible.hair.map((part, index) => {
    const mesh = new SkinnedMesh(
      part.geometry,
      createFittedHairMaterial(part.material),
    );
    mesh.name = look.hair && index === 0 ? "Hair" : "Beard";
    skin.parent?.add(mesh);
    mesh.bind(skin.skeleton, skin.bindMatrix);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  });
  const locks = hair.find((mesh) => mesh.name === "Hair");
  const hairContact =
    locks && visible.fallSamples.length ? bindHairContact(locks) : undefined;
  configureFittedSkinning(cloth);
  for (const part of hair) configureFittedSkinning(part.material);
  const samples: (() => void)[] = [];
  const foot = look.actionClips ? new Vector3() : undefined;
  const toBody = new Matrix4();
  const throwShoulder = () =>
    look.body === "male" &&
    (look.throwingGuard ||
      visible.animations.some((clip) => clip.name === "StarThrow")) &&
    visible.carried.some(
      ({ mesh }) => mesh.name === "Beard" && mesh.morphTargetInfluences?.length === 2,
    )
      ? skin.skeleton.getBoneByName("RightArm")
      : undefined;
  let shoulder = throwShoulder();
  let cape: ReturnType<typeof bindFittedDrape> | undefined;
  const crowdCloak = () =>
    look.crowdWeapon === "Staff"
      ? visible.outfit.layerRanges["hooded-cloak"]
      : look.crowdWeapon === "Axe"
        ? visible.outfit.layerRanges.cloak
        : undefined;
  const apply = () => {
    for (const { mesh, socket } of visible.carried)
      (socket === "Ground" ? scene : skin.skeleton.getBoneByName(socket))?.add(mesh);
    if (look.armedGuard && look.combatHeight) {
      const blade = visible.carried.find((item) => item.socket === "RightHand");
      const head = skin.skeleton.getBoneByName("Head");
      if (blade && blade.profile === "dagger" && head && look.body === "female") {
        const { mesh } = blade;
        // The wrist stays beside the cheek as a block blends into idle
        // or a thrust. Measure the head against the unturned shaft on every
        // sample so a seek or a detail change starts from the same grip.
        const fixed = mesh.quaternion.clone();
        const point = new Vector3();
        blade.animate = (phase, motion) => {
          mesh.quaternion.copy(fixed);
          if (
            motion !== "punch" &&
            motion !== "block" &&
            motion !== "combat" &&
            !((motion === "slash" || motion === "thrust") && phase < 0.1)
          )
            return;
          mesh.worldToLocal(head.getWorldPosition(point));
          const turn =
            1 - MathUtils.smoothstep(Math.hypot(point.y, point.z), 0.108, 0.162);
          mesh.rotateZ(-MathUtils.degToRad(38) * turn);
        };
      }
      if (blade && blade.profile === "fan" && look.body === "male") {
        const { mesh } = blade;
        // Pivot at the handle as the lead fist passes the open fan.
        const fixed = mesh.quaternion.clone();
        const seat = mesh.position.clone();
        const palm = -0.09 / (look.combatHeight * mesh.scale.x);
        blade.animate = (phase, motion) => {
          mesh.quaternion.copy(fixed);
          mesh.position.copy(seat);
          if (motion !== "punch") return;
          const turn =
            MathUtils.smoothstep(phase, 0.035, 0.13) *
            (1 - MathUtils.smoothstep(phase, 0.3, 0.41));
          mesh.translateX(palm);
          mesh.rotateZ(-MathUtils.degToRad(25) * turn);
          mesh.translateX(-palm);
        };
      }
    }
    cape?.dispose();
    skin.geometry = visible.outfit.geometry;
    const ranges = visible.outfit.layerRanges;
    const layer = look.patrol
      ? (ranges["hooded-cloak"] ?? ranges.cloak)
      : visible.stowedGear || visible.guardHood
        ? (ranges["hooded-cloak"] ??
          (visible.watch ? ranges["ragged-serpent-cloak"] : undefined) ??
          ranges["wind-mantle"] ??
          ranges["crosswind-stole"] ??
          ranges["plain-travel-cloak"] ??
          (visible.watch && ranges["ceremonial-wrap"] ? ranges.cloak : undefined))
        : visible.watch
          ? (ranges["crosswind-stole"] ??
            ranges["ragged-serpent-cloak"] ??
            ((ranges["celestial-wrap"] ??
              ranges["shoulders-4844969b1d"] ??
              ranges["votive-cuirass"] ??
              (visible.grip === "sword" ? ranges["quill-mantle"] : undefined)) &&
              ranges["plain-travel-cloak"]) ??
            ranges["backwear-a82035900a"] ??
            ranges["reef-mantle"] ??
            ranges.cloak)
          : crowdCloak();
    const sash =
      visible.grip === "ice-katana" ||
      (visible.watch && !!(ranges["ragged-serpent-cloak"] || ranges["votive-cuirass"]))
        ? ranges["ragged-guard-sash"]
        : undefined;
    const skirt = look.patrol
      ? (ranges.robe ?? ranges["wind-robe"])
      : visible.robeVolley
        ? ranges.robe
        : visible.watch
          ? ((visible.grip === "katana" ? ranges.robe : undefined) ??
            ranges["clockwork-robe"] ??
            ranges["tide-regalia"] ??
            ranges["tidebound-travel-coat"] ??
            ranges["celestial-wrap"] ??
            ranges["open-travel-kimono"] ??
            ranges["long-sleeved-field-coat"] ??
            ranges["pleiades-robe"] ??
            ranges["wind-robe"] ??
            ranges["court-tailcoat"] ??
            ranges["edged-field-coat"] ??
            ranges["long-sleeved-field-wrap"] ??
            ranges["brawler-wrap-tunic"] ??
            ranges["single-shoulder-wrap"] ??
            ranges["leather-work-apron"] ??
            ranges["cellar-apron"] ??
            ranges["ceremonial-wrap"])
          : undefined;
    const cutPanel =
      look.downward &&
      (look.body === "male"
        ? visible.grip === "fan" ||
          visible.grip === "katana" ||
          visible.grip === "sword" ||
          visible.grip === "trident" ||
          visible.grip === "club" ||
          visible.grip === "flail"
        : visible.grip === "sickle" ||
          visible.grip === "saber" ||
          visible.grip === "flail")
        ? ranges.skirt
        : undefined;
    const panels = visible.watch ? ranges["duelist-tails"] : undefined;
    cape =
      cutPanel ||
      panels ||
      skirt ||
      (layer &&
        (look.patrol ||
          look.body === "male" ||
          visible.narrowCloak ||
          visible.watch ||
          look.crowdWeapon === "Staff"))
        ? bindFittedDrape(skin, visible.skin.geometry.getAttribute("position").count, {
            cloak: layer,
            skirt,
            // The embroidered hem rests on the outer cloak, like a layered sash.
            sash:
              (isEncounterWeapon(visible.grip) || visible.grip === "dagger") &&
              ranges["celestial-wrap"] &&
              layer
                ? skirt
                : sash,
            highStole: !!ranges["crosswind-stole"],
            tails: panels,
            cutPanel,
            rightFold: look.body === "female",
            strapped: visible.strapped,
            braceHem:
              visible.grip === "caged-crystal-staff" ||
              visible.grip === "tide-trident" ||
              (visible.grip === "katana" && !!ranges.robe),
          })
        : undefined;
    samples.length = 0;
    for (const [index, part] of visible.hair.entries()) {
      const mesh = hair[index];
      if (mesh) {
        mesh.geometry = part.geometry;
        mesh.material.map = part.material.map;
      }
    }
    for (const part of [skin, ...hair]) {
      const sample = bindFittedStride(part);
      if (sample) {
        samples.push(sample);
        sample();
      }
    }
    skin.userData.soleSamples = visible.outfit.soleSamples;
    cloth.map = visible.outfit.map;
    if (glow && !shadow)
      cloth.emissiveMap = (visible.skin.material as MeshStandardMaterial).emissiveMap;
    cloth.vertexColors = skin.geometry.hasAttribute("color");
    gearDetail =
      detail === "full"
        ? bindGearDetail([skin, ...hair, ...visible.carried.map((part) => part.mesh)])
        : undefined;
    gearDetail?.(height);
  };
  apply();
  const releaseShadows = bindFittedShadows([skin, ...hair]);
  // Detail and grip changes transfer the mounted surfaces together. The
  // skeleton, body mesh and face material belong to the fighter throughout.
  const replace = (
    next: typeof visible,
    target: CharacterModelDetail,
    outfit = look,
    pixels = height,
  ) => {
    if (
      outfit.body !== look.body ||
      !sharesFittedSkeleton(skin, next.skin) ||
      next.hair.length !== hair.length
    ) {
      next.release();
      throw new Error("Incompatible character skeleton");
    }
    silhouette.restore();
    const previous = visible;
    look = outfit;
    height = pixels;
    visible = next;
    detail = target;
    shoulder = throwShoulder();
    apply();
    previous.release();
    // Only queue reductions for gear still attached after the swap.
    silhouette.update(scene, fittedSilhouetteHeight(detail, height));
  };
  // A full outfit stays visible during a close-up download. Once loaded, its
  // index cuts cover the entire full band, even if the camera pulls back.
  const updateDetail = () => {
    if (pending || (retryAfter && performance.now() < retryAfter)) return;
    const closeUp = desired === detail;
    if (
      closeUp &&
      (!visible.canRefine || !Number.isFinite(height) || height <= CLOSE_UP_PIXELS)
    )
      return;
    pending = new AbortController();
    void change(desired, pending, closeUp);
  };
  const change = async (
    target: CharacterModelDetail,
    controller: AbortController,
    closeUp: boolean,
  ) => {
    try {
      const next = await loadFittedLook(
        look,
        target,
        controller.signal,
        height,
        false,
        closeUp,
      );
      if (disposed || controller.signal.aborted) {
        next.release();
        return;
      }
      retryAfter = 0;
      replace(next, target);
      invalidate?.();
    } catch (error) {
      if (!controller.signal.aborted && !disposed) {
        retryAfter = performance.now() + 30000;
        onError?.(error);
      }
    } finally {
      if (pending === controller) {
        pending = undefined;
        if (!disposed && !closeUp && target === "full" && !retryAfter) updateDetail();
      }
    }
  };
  return {
    scene,
    skeleton: skin.skeleton,
    soleHeight: (base: Object3D) => {
      if (!foot) return;
      skin.updateWorldMatrix(true, false);
      toBody.copy(base.matrixWorld).invert().multiply(skin.matrixWorld);
      let floor = Infinity;
      for (const index of visible.outfit.soleSamples)
        floor = Math.min(
          floor,
          skin.getVertexPosition(index, foot).applyMatrix4(toBody).y,
        );
      return Number.isFinite(floor) ? floor : undefined;
    },
    get stowedKnife() {
      return visible.stowedKnife;
    },
    get groundEffect() {
      return visible.carried.find(
        (item) => item.socket === "Ground" && item.profile === "flame-aura",
      )?.mesh;
    },
    get flexibleWeapon() {
      return visible.flexibleWeapon;
    },
    get drape() {
      const range = crowdCloak();
      return (
        range && {
          mesh: skin,
          neutral: visible.outfit.geometry,
          hem:
            look.crowdWeapon === "Staff" ? visible.outfit.layerRanges.robe : undefined,
          ...range,
        }
      );
    },
    sampleGarment: (
      phase?: number,
      contact: "feet" | "stride" | "fall" = "feet",
      motion?: CharacterAnimationName,
    ) => {
      for (const sample of samples) sample();
      if (foot) {
        // Plant stationary actions and preserve the flight phase of a running stride.
        if (contact === "fall") scene.updateMatrixWorld(true);
        let low = fittedSoleHeight(
          skin,
          visible.outfit.soleSamples,
          foot,
          contact === "fall" ? undefined : scene,
        );
        if (contact === "fall") {
          // The support surface moves from the soles to hands, clothing and head.
          // Sample the currently visible mesh, even while a detail swap is pending.
          const support: Record<string, number[]> = contacts[look.body][detail];
          low = Math.min(low, fittedSoleHeight(skin, visible.fallSamples, foot));
          // Leave one fold under the shoulder blade when the guard rolls onto the scarf.
          if (visible.fieldScarf && support.scarfBack)
            low = Math.min(
              low,
              fittedSoleHeight(skin, support.scarfBack, foot) - 0.007,
            );
          const armed =
            visible.grip === "axe" ||
            visible.grip === "sword" ||
            visible.grip === "katana" ||
            (look.body === "male" && look.ambushKnife);
          for (const { mesh, socket, profile } of visible.carried) {
            const headgear =
              profile === "watch-hood" ||
              (visible.watch &&
                (socket === "Head" || profile === "ceremonial-lantern")) ||
              (profile === "hood-horned"
                ? visible.beltDagger ||
                  visible.grip === "katana" ||
                  (look.downward && visible.grip === "fan")
                : look.patrol && socket === "Head") ||
              ((visible.stowedGear || armed || visible.braceHelmet) &&
                profile === "helmet-horned") ||
              ((armed || visible.guardBrim) && profile === "wide-hat") ||
              (visible.grip === "club" && profile === "kerchief") ||
              (look.crowdWeapon === "Sword" && profile === "helmet") ||
              ((visible.cloakBlades || visible.guardHood) && profile === "hood") ||
              profile === "crown";
            if (!mesh.visible || (socket !== "Hips" && !headgear)) continue;
            toBody.copy(skin.matrixWorld).invert().multiply(mesh.matrixWorld);
            // Allow room for the folded cloak below the throwing belt.
            const fold =
              cape && profile === "shuriken"
                ? 0.004
                : visible.cloakBlades && profile === "weapon-c8b41947d7"
                  ? 0.007
                  : 0;
            // The rear rim rides higher and farther back over the gathered cloak.
            const surface =
              visible.guardBrim && visible.cloakBlades && profile === "wide-hat"
                ? "wide-hat-cloak"
                : profile;
            for (const i of support[surface] ?? [])
              low = Math.min(
                low,
                mesh.getVertexPosition(i, foot).applyMatrix4(toBody).y - fold,
              );
          }
        }
        // Keep the pleat gathered after the wrists pass while the knees remain apart.
        const gather =
          (visible.robeVolley || (look.body === "female" && visible.watch)) &&
          contact === "fall"
            ? (visible.watch ? 1.65 : 1) * MathUtils.smoothstep(phase ?? 0, 0.3, 0.385)
            : 0;
        cape?.sample(
          motion === "hurt",
          contact === "fall"
            ? low +
                (visible.grip === "ice-katana" || visible.grip === "silk-reaper"
                  ? 0.003
                  : visible.grip === "dagger" && visible.sleeves
                    ? 0.0007
                    : 0)
            : undefined,
          gather,
          contact === "fall" ? phase : 0,
          motion === "punch" && (visible.sleeves || visible.looseCape)
            ? phase
            : undefined,
          motion === "slash" ? phase : undefined,
        );
        for (const drop of visible.releases)
          drop(
            contact === "fall" ? (phase ?? 0) : 0,
            skin.matrixWorld,
            low,
            motion === "throw" && look.hair?.profile === "hair-long"
              ? phase
              : undefined,
          );
        hairContact?.setFloor(contact === "fall" ? low : undefined);
        scene.position.y =
          -(contact === "stride" ? Math.min(0, low) : low) * scene.scale.y;
      }
      if (phase !== undefined)
        for (const item of visible.carried) {
          // Start each turn in local space. The combat step can pitch the
          // rig independently of the ring after the animation is sampled.
          if (
            item.socket === "Ground" &&
            item.profile === "flame-aura" &&
            visible.grip
          ) {
            item.mesh.rotation.set(0, 0, 0);
            item.mesh.position.set(0, -scene.position.y / scene.scale.y, 0);
          }
          item.animate?.(phase, motion);
          if (shoulder && foot && item.mesh.name === "Beard")
            clearThrowBeard(item.mesh, shoulder.getWorldPosition(foot));
        }
    },
    get animations() {
      return visible.animations;
    },
    // The current stance stays usable until its replacement has all its
    // clips and sockets. A seek or zoom may supersede this request.
    remount: async (
      outfit: FittedLook,
      target: CharacterModelDetail,
      request: AbortSignal,
      pixels: number,
    ) => {
      const next = await loadFittedLook(outfit, target, request, pixels);
      if (disposed || request.aborted) {
        next.release();
        throw new DOMException("Outfit change cancelled", "AbortError");
      }
      pending?.abort();
      pending = undefined;
      desired = target;
      retryAfter = 0;
      replace(next, target, outfit, pixels);
      updateDetail();
    },
    currentDetail: () => detail,
    setDetail: (next: CharacterModelDetail, pixels = height) => {
      if (disposed) return;
      height = pixels;
      gearDetail?.(pixels);
      silhouette.update(scene, fittedSilhouetteHeight(detail, height));
      if (desired !== next) {
        desired = next;
        pending?.abort();
        pending = undefined;
        retryAfter = 0;
      }
      if (next !== detail || visible.canRefine) updateDetail();
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      pending?.abort();
      silhouette.restore();
      skin.skeleton.dispose();
      cloth.dispose();
      releaseShadows();
      hairContact?.dispose();
      cape?.dispose();
      for (const part of hair) part.material.dispose();
      visible.release();
    },
  };
};
