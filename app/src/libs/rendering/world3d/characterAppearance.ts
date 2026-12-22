import { SkinnedMesh } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import locomotion from "@/drizzle/data/characterModels/locomotion.json";
import offhandReferences from "@/drizzle/data/characterModels/offhandAnimations.json";
import {
  spriteBodyPartMasks,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import { resolveCharacterFeatures } from "@/libs/characterSprites/features";
import {
  acquireCharacterModelAnimation,
  type CharacterModelMotionSources,
  composeCharacterOutfitMotion,
} from "@/libs/rendering/world3d/characterAnimation";
import { prepareCharacterCloth } from "@/libs/rendering/world3d/characterCloth";
import {
  readCharacterClothMotions,
  validateCharacterClothMotionSources,
} from "@/libs/rendering/world3d/characterClothMotions";
import type { CharacterModelColors } from "@/libs/rendering/world3d/characterColors";
import {
  characterDrapes,
  fittedCloakDrop,
  type HairDrop,
} from "@/libs/rendering/world3d/characterDrape";
import {
  fittedHandBones,
  isCharacterHandJoint,
} from "@/libs/rendering/world3d/characterEquipment";
import {
  configureCharacterGroundContact,
  readCharacterGroundContact,
} from "@/libs/rendering/world3d/characterGroundContact";
import {
  type CharacterModelPiece,
  createCharacterModel,
} from "@/libs/rendering/world3d/characterModel";
import {
  prepareCreatureSilhouette,
  prepareHumanoidSilhouette,
  registerGarmentSeam,
} from "@/libs/rendering/world3d/characterSilhouette";
import {
  beardFitFor,
  beltCutFor,
  coveredBeadEnds,
  fitsMantle,
  fitsWardrobeBandana,
  foxEarNape,
  foxTailSkirt,
  hasFittedFringe,
  hasFittedHairline,
  hasJewelryCollar,
  hoodFoldFor,
  isFittedFoxTail,
  isHighScarf,
  leatherCuffFor,
  needsCollarTuck,
  raisedHoodFit,
  resolveFittedDesignPreview,
  resolveWornOutfit,
  rollsCloakRim,
  scarfHairFor,
  starterPairFit,
  tuckedClaspFor,
  usesCanonicalHands,
  usesWorkshopProportions,
  waistAccessoryFor,
  wearsRaisedHood,
  wrapHairFit,
} from "@/libs/rendering/world3d/fittedModelReferences";
import { foxTailPants, longFoxEars } from "@/libs/rendering/world3d/foxEquipment";
import { jacketHemHeight } from "@/libs/rendering/world3d/humanRig";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { characterModelNodes } from "@/libs/rendering/world3d/modelNodes";
import {
  acquireCharacterModelProfile,
  type CharacterModelSources,
  readCharacterModelIndex,
} from "@/libs/rendering/world3d/modelProfile";
import { characterBodyParts } from "@/validators/characterAsset";
import type {
  CharacterModelDetail,
  CharacterModelProfile,
} from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  SpriteAppearance,
  SpriteLayer,
} from "@/validators/characterSprites";
import {
  characterDyeRegions,
  characterDyeZones,
  characterMaterials,
} from "@/validators/characterSprites";

const offhandMotions = {
  male: { ...motionReferences.male, ...offhandReferences.male.animations },
  female: { ...motionReferences.female, ...offhandReferences.female.animations },
};

/** Load the selected appearance and clip only; cancellation releases every outstanding source lease. */
export const loadCharacterModelAppearance = async (
  saved: SpriteAppearance,
  requestedAnimation: CharacterAnimationName,
  signal: AbortSignal,
  options: {
    sources?: CharacterModelSources;
    profiles?: ReadonlyMap<string, CharacterModelProfile>;
    detail?: CharacterModelDetail;
    height?: number;
    /** Crowd poses load beside geometry once the body's immutable motion sources are known. */
    animations?: readonly CharacterAnimationName[];
  } = {},
) => {
  signal.throwIfAborted();
  const releases: ReturnType<typeof acquireModelMedia>["release"][] = [];
  let actor: ReturnType<typeof createCharacterModel> | undefined;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    actor?.dispose();
    const mode = signal.aborted ? "cancelQueued" : undefined;
    for (const release of releases) release(mode);
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const sources = await options.sources?.();
    signal.throwIfAborted();
    const listed = sources
      ? resolveCharacterFeatures(
          saved,
          (id) => options.profiles?.has(id) || Object.hasOwn(sources, id),
        )
      : saved;
    const needsBaseline = (id: string) =>
      !options.profiles?.has(id) && (!sources || sources[id] === null);
    const baseline =
      needsBaseline("body") ||
      listed.layers.some(({ profile }) => needsBaseline(profile))
        ? await readCharacterModelIndex()
        : undefined;
    signal.throwIfAborted();
    const publishedReference = (id: string) =>
      sources && !Object.hasOwn(sources, id)
        ? undefined
        : (sources?.[id] ?? baseline?.profiles[id]?.manifest);
    const available = (id: string) =>
      options.profiles?.has(id) || !!publishedReference(id);
    const appearance = baseline
      ? resolveCharacterFeatures(listed, available, (id) => sources?.[id] === null)
      : listed;
    const ids = [
      ...new Set(["body", ...appearance.layers.map((layer) => layer.profile)]),
    ];
    const missing = ids.find((id) => !available(id));
    if (missing) throw new Error(`Character model is unavailable: ${missing}`);
    const outfitFit = options.profiles?.size
      ? await resolveFittedDesignPreview(
          appearance,
          publishedReference,
          options.profiles,
        )
      : await resolveWornOutfit(appearance, publishedReference);
    const fitted = outfitFit?.references;
    const rendered = outfitFit?.appearance ?? appearance;
    const modelIds = fitted ? [...fitted.keys()] : ids;
    signal.throwIfAborted();
    const definitions = new Map<string, CharacterModelProfile>();
    await Promise.all(
      modelIds.map(async (id) => {
        const draft = fitted ? undefined : options.profiles?.get(id);
        if (draft) {
          definitions.set(id, draft);
          return;
        }
        const reference = fitted?.get(id) ?? publishedReference(id);
        if (!reference) throw new Error(`Character model is unavailable: ${id}`);
        const lease = acquireCharacterModelProfile(id, reference);
        releases.push(lease.release);
        const definition = await lease.resource;
        signal.throwIfAborted();
        definitions.set(id, definition);
      }),
    );
    signal.throwIfAborted();
    const leatherCuff = leatherCuffFor(fitted);
    const clasp = tuckedClaspFor(fitted);
    const plan = characterModelAppearancePlan(
      rendered,
      definitions,
      requestedAnimation,
      Boolean(fitted),
      hoodFoldFor(fitted?.get("hooded-cloak")),
      isHighScarf(fitted?.get("scarf")),
      leatherCuff,
      clasp,
    );
    const { rig, motions, grips, meleeReach } = characterModelMotionPlan(
      plan,
      definitions.get("body"),
      appearance.body,
    );
    const animations = new Map(
      [...new Set([requestedAnimation, ...(options.animations ?? [])])].map((name) => {
        const lease = acquireCharacterModelAnimation(appearance.body, name, motions);
        releases.push(lease.release);
        return [name, lease.resource] as const;
      }),
    );
    const load = (reference: Parameters<typeof acquireModelMedia>[0]) => {
      signal.throwIfAborted();
      const lease = acquireModelMedia(reference);
      releases.push(lease.release);
      return lease.resource;
    };
    const detail = options.detail ?? "full";
    const tuckedHem =
      fitted?.has("leather") && plan.some((piece) => piece.gatherWaist === "tailPants");
    const tuckedCuff =
      fitted?.has(foxTailPants) &&
      plan.some((piece) => piece.gatherWaist === "tailBoots");
    const variants = [rig, ...plan.map((piece) => piece.variant)];
    const media = (variant: typeof rig, level: CharacterModelDetail) =>
      (level === "full" ? undefined : variant.detail?.[level]) ?? variant.media;
    const [base, locomotor, clips, pieces] = await Promise.all([
      load(media(rig, detail)),
      fitted ? load(locomotion[appearance.body]) : undefined,
      Promise.all(animations.values()),
      Promise.all(
        plan.map(async (piece) => {
          const model = await load(media(piece.variant, detail));
          signal.throwIfAborted();
          const cloth = readCharacterClothMotions(model);
          if (cloth && piece.variant.attachments.length)
            throw new Error("Baked garments cannot use rigid hand attachments.");
          const clothClips = validateCharacterClothMotionSources(
            cloth,
            motions ?? motionReferences[appearance.body],
          );
          const contact = readCharacterGroundContact(model);
          if (
            contact &&
            piece.variant.attachments.some(({ dropOnDefeat }) => dropOnDefeat !== false)
          )
            throw new Error("Released equipment cannot ground the character.");
          const part = characterModelPiece(model, piece);
          if (tuckedHem && detail === "distant" && part.gatherWaist === "tailPants")
            part.gatherWaist = "tailJacket";
          if (tuckedCuff && detail === "distant" && part.gatherWaist === "tailBoots")
            part.gatherWaist = "tailCuff";
          return {
            piece: part,
            clothClips,
            contact,
          };
        }),
      ),
    ]);
    signal.throwIfAborted();
    for (const grip of grips)
      for (const { bone } of grip) {
        const joint = base.scene.getObjectByName(bone);
        let parent = joint ?? null;
        while (parent && parent.name !== `hand${bone.slice(-2)}`)
          parent = parent.parent;
        if (joint?.type !== "Bone" || !parent)
          throw new Error("Equipment grip needs its attachment hand's joints.");
      }
    const additions = pieces.flatMap(({ clothClips }) => clothClips);
    const drapes = characterDrapes(pieces.map(({ piece }) => piece));
    const contacts = pieces.flatMap(({ contact }) => (contact ? [contact] : []));
    const freeArms = fitted !== undefined && !grips.length && fitted.has("shirt");
    const shortSkirt = pieces.some(({ piece }) => piece.gatherWaist === "short");
    const sash = pieces.some(({ piece }) => piece.pinToLeather === "sash");
    const beltedJacket =
      freeArms &&
      fitted.has("leather") &&
      (fitted.has("belt") || fitted.has("skirt") || sash);
    const narrowWaist = pieces.some(({ piece }) => piece.hidePouch === "belt");
    const belted = freeArms && fitted.has("belt");
    const doubleCuff = belted && fitted.has("armarmour") && fitted.has("bracelet");
    const wideWaist =
      (freeArms &&
        pieces.some(({ piece }) => piece.jacketCuff?.stacked) &&
        !fitted.has("leather")) ||
      shortSkirt ||
      doubleCuff ||
      (belted &&
        (leatherCuff !== undefined ||
          (fitted.has("armarmour") &&
            (fitted.has("robe") || fitted.has("rugged-flak-jacket"))) ||
          (fitted.has("bracelet") &&
            (fitted.has("plate") ||
              fitted.has("skirt") ||
              fitted.has("rugged-flak-jacket")))));
    // Lowered skirt panels flare into the cuffs during a stride. The robe
    // needs the wider swing without changing the elbow pose on landing.
    const skirtCuffs =
      freeArms &&
      fitted.has("skirt") &&
      (fitted.has("plate") || fitted.has("robe")) &&
      pieces.some(
        ({ piece }) => piece.gatherWaist === "narrowLow" || piece.gatherWaist === "low",
      );
    const robeBracelet = freeArms && fitted.has("robe") && fitted.has("bracelet");
    // An idle staff must stay outside the sash. Only spread empty arms
    // around the guard plates and leave the authored fall untouched.
    const wideIdle =
      appearance.body === "male" &&
      (wideWaist ||
        (fitted?.has("wrapped-forearm-plates") &&
          fitted.has("ragged-guard-sash") &&
          !plan.some(({ variant }) =>
            variant.attachments.some(({ bone }) => isCharacterHandJoint(bone)),
          )));
    const walkClearance =
      appearance.body !== "female"
        ? undefined
        : wideWaist || robeBracelet || (skirtCuffs && fitted.has("robe"))
          ? ("wide" as const)
          : skirtCuffs || beltedJacket || narrowWaist || leatherCuff === "armarmour"
            ? ("regular" as const)
            : undefined;
    const jacketGloves = wideWaist || pieces.some(({ piece }) => piece.sleeveFit);
    const glovedWaist =
      freeArms &&
      (fitted.has("gloves") ||
        leatherCuff ||
        pieces.some(({ piece }) => piece.underPlate)) &&
      (jacketGloves ||
        fitted.has("belt") ||
        (fitted.has("headband") && fitted.has("sash")));
    const gloveClearance =
      wideWaist || beltedJacket || narrowWaist || glovedWaist
        ? appearance.body
        : undefined;
    const shieldArm = plan.find(({ shieldArm }) => shieldArm)?.shieldArm;
    const raisedGrip = plan.find((piece) => piece.raisedGrip)?.raisedGrip;
    const hasFittedGrip = (hand: "hand_l" | "hand_r") =>
      plan.some(
        ({ useRigFingers, variant }) =>
          useRigFingers &&
          variant.attachments.some(
            ({ bone }) => bone === hand || bone === fittedHandBones.get(hand),
          ),
      );
    const fittedLeftGrip = hasFittedGrip("hand_l");
    const fittedRightGrip = hasFittedGrip("hand_r");
    const releaseLeft = plan.some((piece) => piece.releaseLeft);
    const leftCarry = plan.find((piece) => piece.leftCarry)?.leftCarry;
    const rightCarry = plan.find((piece) => piece.rightCarry)?.rightCarry;
    const carriedLoad = plan.some((piece) => piece.carriedLoad);
    const wideHat = fitted?.has("wide-hat");
    const armClearance =
      plan.find((piece) => piece.armClearance)?.armClearance ??
      (wideHat ? ("punch" as const) : undefined);
    const raisedJewelry =
      (fitted?.has("plate") || fitted?.has("hooded-cloak")) &&
      (fitted.has("necklace") || fitted.has("beads"));
    const movement = locomotor
      ? {
          body: appearance.body,
          clips: locomotor.animations,
          clearance: fitted?.has("open-travel-kimono")
            ? ("kimono" as const)
            : fitted?.has("leather-work-apron")
              ? ("apron" as const)
              : fitted?.has("pants") &&
                  !pieces.some(({ piece }) => piece.hidePouch === "pants") &&
                  !walkClearance &&
                  !wideIdle &&
                  !gloveClearance
                ? ("pouch" as const)
                : undefined,
          left: fittedLeftGrip || !!leftCarry || !!shieldArm || grips.length > 0,
          right: fittedRightGrip || !!rightCarry || grips.length > 0,
        }
      : undefined;
    const outfit = {
      movement,
      motions: motions ?? motionReferences[appearance.body],
      cloth: additions,
      ...(drapes.length ? { drapes } : {}),
      ...(grips.length ? { grips } : {}),
      ...(contacts.length ? { contacts } : {}),
      ...(fitted?.has("plate") ? { plateArmor: true } : {}),
      ...(raisedJewelry ? { raisedJewelry } : {}),
      ...(shieldArm ? { shieldArm } : {}),
      ...(armClearance ? { armClearance } : {}),
      ...(raisedGrip ? { raisedGrip } : {}),
      ...(fittedRightGrip ? { fittedRightGrip } : {}),
      ...(fittedLeftGrip ? { fittedLeftGrip } : {}),
      ...(releaseLeft ? { releaseLeft } : {}),
      ...(leftCarry ? { leftCarry } : {}),
      ...(rightCarry ? { rightCarry } : {}),
      ...(carriedLoad ? { carriedLoad } : {}),
      ...(walkClearance ? { walkClearance } : {}),
      ...(wideIdle ? { wideIdle } : {}),
      ...(gloveClearance
        ? { gloveClearance, jacketGloves, sash: sash || wideWaist }
        : {}),
    };
    const composed = clips.map((clip) => composeCharacterOutfitMotion(clip, outfit));
    const [primary] = composed;
    if (!primary) throw new Error("Missing requested character motion");
    const animationSources: CharacterModelMotionSources | undefined =
      movement ||
      additions.length ||
      grips.length ||
      contacts.length ||
      drapes.length ||
      raisedJewelry ||
      armClearance ||
      fittedRightGrip ||
      fittedLeftGrip ||
      leftCarry ||
      rightCarry ||
      shieldArm ||
      wideIdle ||
      walkClearance ||
      gloveClearance
        ? outfit
        : motions;
    actor = createCharacterModel(
      base.scene,
      pieces.map(({ piece }) => piece),
      undefined,
      Boolean(fitted),
      movement?.body,
    );
    if (usesWorkshopProportions(fitted?.get("court-coat"))) {
      // Size the private rig after binding so every layout shares the same proportions.
      // Undo the wider torso at the head to keep the round lenses circular.
      const head = actor.skeleton.getBoneByName("head");
      if (!head) throw new Error("Workshop outfit requires a head joint");
      const height = 0.65,
        width = 1.23,
        headScale = 1.56;
      actor.root.scale.set(height * width, height, height * width);
      head.scale.set(headScale / width, headScale, headScale / width);
      actor.root.updateMatrixWorld(true);
    }
    if (tuckedHem && detail === "distant")
      registerGarmentSeam(actor.root, { jacket: jacketHemHeight(appearance.body) });
    if (detail === "distant" && plan.some((piece) => piece.gatherWaist === "tailBoots"))
      registerGarmentSeam(actor.root, tuckedCuff ? "boot" : "shin");
    if (contacts.length) configureCharacterGroundContact(actor.root);
    signal.throwIfAborted();
    await Promise.all([
      prepareCharacterCloth(actor.root, composed),
      detail === "distant" &&
        (fitted
          ? prepareHumanoidSilhouette(actor.root, options.height ?? Infinity, signal)
          : prepareCreatureSilhouette(actor.root)),
    ]);
    signal.throwIfAborted();
    const layouts = new Map<CharacterAnimationName, boolean>([
      [requestedAnimation, true],
    ]);
    return {
      ...actor,
      clip: primary,
      ...(meleeReach ? { meleeReach } : {}),
      ...(animationSources ? { animationSources } : {}),
      dispose,
      /** Missing tiers share full geometry without rebuilding it on every zoom update. */
      matchesDetail: (next: CharacterModelDetail) =>
        !disposed &&
        (!(tuckedCuff || tuckedHem) ||
          (detail === "distant") === (next === "distant")) &&
        variants.every(
          (variant) => media(variant, next).sha256 === media(variant, detail).sha256,
        ),
      /** Reuse the rig when a motion keeps the same physical hand selections and covered body regions. */
      matchesAnimationLayout: (animation: CharacterAnimationName) => {
        if (disposed) return false;
        let matches = layouts.get(animation);
        if (matches === undefined) {
          matches = characterModelLayoutsMatch(
            plan,
            characterModelAppearancePlan(
              rendered,
              definitions,
              animation,
              Boolean(fitted),
              hoodFoldFor(fitted?.get("hooded-cloak")),
              isHighScarf(fitted?.get("scarf")),
              leatherCuff,
              clasp,
            ),
          );
          layouts.set(animation, matches);
        }
        return matches;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Resolve coverage, physical hands and identity/material selections before downloading geometry. */
export const characterModelAppearancePlan = (
  appearance: SpriteAppearance,
  definitions: ReadonlyMap<string, CharacterModelProfile>,
  animation: CharacterAnimationName,
  fitted = false,
  hoodFold?: ReturnType<typeof hoodFoldFor>,
  highScarf = false,
  leatherCuff?: ReturnType<typeof leatherCuffFor>,
  clasp?: string,
) => {
  // Geometry, coverage and palettes share the same verified definition in previews and gameplay.
  const catalog = {
    designs: Object.fromEntries(
      [...definitions].map(([id, profile]) => [id, profile.metadata]),
    ),
  };
  const visible = visibleSpriteLayers(catalog, appearance);
  const selected = new Set(visible);
  const scar =
    fitted &&
    visible.find((layer) => layer.slot === "scar" && layer.profile === "scar");
  const tattoo =
    fitted &&
    visible.find((layer) => layer.slot === "tattoo" && layer.profile === "tattoo");
  if (scar) selected.delete(scar);
  if (tattoo) selected.delete(tattoo);
  const pose = (profile: CharacterModelProfile) => {
    const variants = profile.variants[appearance.body];
    return variants.stowed?.animations.includes(animation) ? variants.stowed : variants;
  };
  const hasHandAttachment = (variants: ReturnType<typeof pose>) =>
    variants.main.some(({ attachments }) =>
      attachments.some(({ bone }) => isCharacterHandJoint(bone)),
    );
  const held = visible.filter((layer) => {
    const profile = definitions.get(layer.profile);
    return profile && hasHandAttachment(pose(profile));
  });
  // Keep the gathered cuffs in place when an action temporarily stows the weapon.
  const hasBellSleeves = (layer: SpriteLayer) =>
    layer.profile === "ceremonial-wrap" || layer.profile === "tide-robe";
  const gatherSleeves =
    fitted &&
    visible.some(hasBellSleeves) &&
    visible.some(({ profile }) => {
      const variants = definitions.get(profile)?.variants[appearance.body];
      return variants && hasHandAttachment(variants);
    });
  const occupied = new Set<string>();
  const twoHanded = (layer: SpriteLayer) =>
    definitions.get(layer.profile)?.metadata.twoHandedAnimations?.includes(animation) ??
    false;
  // Two independent attachments reserve both slots but can move separately.
  // A shared grip such as a bow draw must preserve the hand spacing.
  const independentPair = (layer: SpriteLayer) =>
    layer.profile === "paired-daggers" ||
    layer.profile === "paired-katana" ||
    layer.profile === "wayfinder-compass-spike-kit" ||
    layer.profile === "oathkeeper-lantern-kit";
  const priority = (layer: SpriteLayer) =>
    layer.slot === "THROWN" && animation === "throw"
      ? -1
      : (["HAND_1", "HAND_2"].includes(layer.slot ?? "") ? 0 : 2) +
        (twoHanded(layer) ? 0 : 1);
  for (const layer of held.sort((a, b) => priority(a) - priority(b))) {
    const hands = twoHanded(layer)
      ? ["left", "right"]
      : [layer.mirror ? "left" : "right"];
    if (hands.some((hand) => occupied.has(hand))) selected.delete(layer);
    else for (const hand of hands) occupied.add(hand);
  }
  const weaponClearance =
    occupied.size === 2 ? ("paired" as const) : ("weapon" as const);
  // Stowed or displaced handwear cannot keep covering the hand used by the active pose.
  const covering = visible.filter((layer) => {
    const profile = definitions.get(layer.profile);
    return (
      selected.has(layer) &&
      (!profile || pose(profile) === profile.variants[appearance.body])
    );
  });
  const masks = spriteBodyPartMasks(catalog, covering);
  const closedGloves =
    fitted && covering.some(({ profile }) => profile === "gloves-9c4435c2dd");
  const leather = fitted && covering.some(({ profile }) => profile === "leather");
  const starterJacket =
    leather && appearance.layers.some(({ slot }) => slot === "shirt");
  const shortSkirt =
    starterJacket &&
    covering.some(({ profile }) =>
      ["armarmour", "gloves", "bracelet", "boots", "tabi", "footarmour"].includes(
        profile,
      ),
    );
  const has = (id: string) => covering.some(({ profile }) => profile === id);
  const layeredSleeve = has("plate") || has("rugged-flak-jacket");
  const stackedCuff =
    fitted && has("bracelet")
      ? leatherCuff === "armarmour"
        ? ("guard" as const)
        : has("armarmour") &&
            (layeredSleeve || has("robe") || has("gloves") || has("kitsune-armor"))
          ? ("layered" as const)
          : has("gloves") && (starterJacket || layeredSleeve)
            ? ("glove" as const)
            : undefined
      : undefined;
  const jacketCloak =
    starterJacket && covering.some(({ profile }) => profile === "hooded-cloak");
  const jacketPlate =
    starterJacket && covering.some(({ profile }) => profile === "plate");
  const pendant = jacketPlate
    ? ("overPlate" as const)
    : starterJacket && covering.some(({ profile }) => profile === "beads")
      ? ("overBeads" as const)
      : ("necklace" as const);
  const wrappedCollar =
    starterJacket && covering.some(({ profile }) => profile === "scarf");
  const pair = fitted ? starterPairFit(appearance) : undefined;
  const closeSleeves =
    pair === "raisedHood" || pair === "closeSleeves" || pair === "longJacket";
  const tightHood = pair === "raisedHood" && appearance.body === "female";
  const longLocks = pair === "longJacket" || pair === "longBelt";
  const tailWaist = pair === "tailBelt" || pair === "tailJacket";
  const jacketDrop =
    wrappedCollar || jacketCloak || closeSleeves
      ? 0.052
      : pair === "openCollar"
        ? 0.025
        : 0;
  const jacketSash =
    starterJacket && covering.some(({ profile }) => profile === "sash");
  const tailSkirt = fitted && has(foxTailSkirt) && has("belt") && has("boots");
  const tailCut: CharacterModelPiece["gatherWaist"] =
    pair === "tailBoots"
      ? "tailBoots"
      : tailSkirt
        ? "tailSkirt"
        : tailWaist
          ? has(foxTailPants)
            ? "tailPants"
            : "tailWaist"
          : undefined;
  const tuckedJacket =
    pair === "tailJacket" || jacketSash || (leather && (tailSkirt || has("skirt")));
  const boots =
    fitted &&
    covering.some(
      ({ profile, slot }) =>
        profile === "boots" && (slot === "FEET" || slot === "wardrobe-footwear"),
    );
  const pants = fitted && covering.some(({ profile }) => profile === "pants");
  // A one-piece costume supplies its own hands and limbs. Separates still use
  // the exposed anatomy between their individual region boundaries.
  const fullCostume = covering.some(({ profile }) => {
    const design = catalog.designs[profile];
    return (
      design?.category === "equipment" &&
      characterBodyParts.every((part) => design.replacesBodyParts?.includes(part))
    );
  });
  // A hood can replace the full hairstyle while its fringe still needs the saved dye.
  const identity = (category: "body" | "hair" | "head" | "beard") =>
    visible.find(
      (layer) => definitions.get(layer.profile)?.metadata.category === category,
    ) ??
    (category === "hair"
      ? appearance.layers.find(
          (layer) =>
            layer.slot === "hair" &&
            definitions.get(layer.profile)?.metadata.category === "hair",
        )
      : undefined);
  const head = identity("head");
  // A bald character stores the chosen hair dye only on the beard.
  const hairstyle = identity("hair");
  const beard = identity("beard");
  const hairLayer = hairstyle ?? beard;
  const beardFit = fitted ? beardFitFor(beard?.profile, covering) : undefined;
  const skin = identity("body")?.color ?? "light",
    hair = hairLayer?.color ?? "black",
    eyes = head?.eyes ?? "blue";
  const shapeHair = fitted && hairLayer && hasFittedHairline(hairLayer.profile);
  const visibleHoodFold =
    (shapeHair && visible.includes(hairLayer)) ||
    (fitted &&
      hoodFold === "shoulders" &&
      visible.some((layer) => foxEarNape(layer.profile)))
      ? hoodFold
      : undefined;
  const bareScalp = fitted && !hairstyle;
  const crownOnScalp =
    bareScalp && !covering.some(({ profile }) => hasFittedFringe(profile));
  const wrap =
    fitted &&
    covering.some(({ slot }) => slot === "bandana") &&
    fitsWardrobeBandana(covering);
  // Complete costumes carry their own hair contours. Only the player recipe retains a starter shirt layer.
  const headband =
    fitted &&
    appearance.layers.some(({ slot }) => slot === "shirt") &&
    covering.some(({ profile, slot }) => profile === "headband" && slot === "HEAD");
  // The shorter rear edge follows the compressed hair. Leave room for raised ties.
  const closeWrap =
    wrap &&
    hairstyle &&
    wrapHairFit(hairstyle.profile) === "tuckedWrap" &&
    hairstyle.profile !== "hair-topknot" &&
    hairstyle.profile !== "hairstyle-fc1d81d2e1";
  const crowned = shapeHair && covering.some(({ profile }) => profile === "crown");
  const raisedNape =
    visibleHoodFold && hairLayer
      ? raisedHoodFit(hairLayer.profile, visibleHoodFold, !!crowned)
      : undefined;
  const crownFit =
    crowned && hairLayer
      ? hairLayer.profile === "hairstyle-fc1d81d2e1" ||
        (raisedNape &&
          [
            "hair-long",
            "hair-braid",
            "hair-topknot",
            "hairstyle-88aa5bb834",
            "hairstyle-17b4801af2",
            "hair-flowing",
            "hairstyle-0f0698794a",
          ].includes(hairLayer.profile))
        ? ("open" as const)
        : hairLayer.profile === "hair-ponytail"
          ? ("ponytail" as const)
          : ("band" as const)
      : undefined;
  const cloak = covering.some(({ profile }) => profile === "hooded-cloak");
  // A wide swing would pull the blade through the outer fold of the cloak.
  const drapedBack = cloak || has("plain-travel-cloak") || has("ragged-serpent-cloak");
  const hatLayers =
    fitted &&
    has("wide-hat") &&
    ((layeredSleeve && cloak) ||
      (has("plate") && (has("robe") || has("rugged-flak-jacket"))));
  const cloakCut = jacketCloak
    ? wrappedCollar
      ? ("cape" as const)
      : ("cloak" as const)
    : fitted && cloak && fitsMantle(covering)
      ? ("mantle" as const)
      : undefined;
  // A cloak or outer layer supports the braids higher than the base shirt.
  const outerLayer = covering.some(({ profile }) =>
    ["plate", "kitsune-armor", "rugged-flak-jacket", "robe", "scarf"].includes(profile),
  );
  const freeHem =
    fitted &&
    (has("plate") || has("sleeved-segmented-cuirass")) &&
    !has("skirt") &&
    !has("bound-shin-guards");
  const settleCloak =
    fitted &&
    cloak &&
    appearance.layers.some(({ slot }) => slot === "shirt") &&
    !covering.some(
      ({ profile }) =>
        isFittedFoxTail(profile) || profile === "robe" || profile === "skirt",
    );
  // The fitted player cut follows the chest. Complete costumes keep the
  // ponytail on its own joint under the head.
  const playerCut = appearance.layers.some(({ slot }) => slot === "shirt");
  const tiedHair =
    hairLayer?.profile === "hairstyle-17b4801af2" ||
    hairLayer?.profile === "hairstyle-fc1d81d2e1";
  const cloakDropFor = (profile: string) => {
    if (!fitted) return;
    if (tiedHair && !playerCut && profile === hairLayer.profile) return "ponytail";
    // Tucked and pinned wraps have no free ends to animate.
    if (
      profile === "bandana" &&
      ((hairstyle && wrapHairFit(hairstyle.profile) !== "wrap") ||
        visible.some((layer) => foxEarNape(layer.profile) === "high"))
    )
      return;
    if (
      profile === "long-field-scarf" &&
      hairLayer?.profile === "hair-long" &&
      visible.includes(hairLayer)
    )
      return "scarfUnderHair";
    if (isFittedFoxTail(profile)) return "foxTail";
    if (settleCloak && profile === "hooded-cloak")
      return cloakCut === "cloak" || cloakCut === "cape" ? "jacketCloak" : "cloak";
    // A long wrap extends under the mantle and supports its lower points.
    if (profile === "frayed-shoulder-mantle" && has("long-sleeved-field-wrap"))
      return "raisedMantle";
    if (freeHem && profile === "ragged-serpent-cloak") return "freeHem";
    if (profile === "open-travel-kimono" && appearance.body === "male") return "kimono";
    return fittedCloakDrop(profile);
  };
  const hoodFrames = fitted && has("hood-horned") && has("glasses");
  const maskedHood =
    fitted &&
    covering.some(({ profile }) => profile === "mask") &&
    wearsRaisedHood(covering);
  const robe = fitted && covering.some(({ profile }) => profile === "robe");
  const robeSash = pants && robe;
  const belted = pants && covering.some(({ profile }) => profile === "belt");
  const skirt = covering.some(({ profile }) => profile === "skirt");
  const tail = fitted && covering.some(({ profile }) => isFittedFoxTail(profile));
  const sash = fitted && covering.some(({ profile }) => profile === "sash");
  const plate = fitted && covering.some(({ profile }) => profile === "plate");
  const flak =
    fitted && covering.some(({ profile }) => profile === "rugged-flak-jacket");
  const waistAccessory = fitted ? waistAccessoryFor(covering) : undefined;
  // Keep the gem on the back of the hand even while the weapon is stowed.
  const mountGem =
    fitted &&
    has("gem") &&
    visible.some(({ profile, mirror }) => {
      const equipment = definitions.get(profile);
      return (
        equipment &&
        (!mirror || equipment.metadata.twoHandedAnimations?.length) &&
        hasHandAttachment(equipment.variants[appearance.body])
      );
    });
  // A long top supports the belt or sash above the skirt. The cropped
  // chest piece leaves the waistband exposed when worn with a belt.
  const stackedSkirt =
    skirt &&
    (((tail || sash) && (plate || robe)) ||
      (sash && (flak || covering.some(({ profile }) => profile === "kitsune-armor"))));
  const lowerSkirt =
    stackedSkirt ||
    (skirt && (jacketSash || (belted && (leather || plate || robe || flak))));
  const skirtCut = stackedSkirt && plate ? ("narrowLow" as const) : ("low" as const);
  const waist =
    belted && !leather
      ? beltCutFor(
          lowerSkirt ? covering.filter(({ profile }) => profile !== "skirt") : covering,
        )
      : undefined;
  const shortBoots =
    tailSkirt || (boots && covering.some(({ profile }) => profile === "legarmour"));
  const waistLayer = waist?.layer;
  const cut =
    tailSkirt || (belted && leather && skirt) ? ("jacket" as const) : waist?.cut;
  const narrowBelt = !!cut;
  const beltFit =
    pair === "tailBelt"
      ? ("jacket" as const)
      : (cut ??
        (belted && !leather
          ? appearance.body === "female" &&
            covering.some(
              ({ profile }) => profile === "armarmour" || profile === "bracelet",
            )
            ? ("female-cuffs" as const)
            : appearance.body
          : undefined));
  const sweepHair = tail && hairLayer?.profile === "hair-flowing";
  const overCape = jacketCloak && settleCloak;
  // The long cut sits farther behind the female rig. Keep room under the
  // ends for the hood or armour when the character lands face down.
  const raisedHair = outerLayer || has("leather");
  const highCollar =
    fitted &&
    hairLayer?.profile === "hair-long" &&
    (has("ragged-serpent-cloak") || has("long-field-scarf"));
  // Armour can mask the base shirt without changing the cut of the hair.
  const longHair = hairLayer?.profile === "hair-long" && playerCut;
  const standardHairDrop = longHair
    ? {
        distance:
          appearance.body === "female"
            ? cloak
              ? 0.055
              : raisedHair
                ? 0.065
                : 0.13
            : cloak
              ? 0.025
              : raisedHair
                ? 0.045
                : 0.075,
        braided: false,
        tipDrop: appearance.body === "female" ? 0.03 : 0.018,
        shortTips: true,
        sweptEnds: appearance.body === "male" && raisedHair && !cloak,
      }
    : hairLayer?.profile === "hair-flowing"
      ? {
          distance: jacketCloak ? 0.135 : cloak || belted ? 0.21 : 0.27,
          ...(sweepHair ? { drape: 0.18 } : {}),
          ...(overCape ? { tipDrop: 0.16 } : !playerCut ? { looseTips: true } : {}),
          braided: false,
        }
      : overCape &&
          hairLayer &&
          [
            "hairstyle-1cfcf00a94",
            "hairstyle-500b97d6dc",
            "hairstyle-d76aa40f87",
          ].includes(hairLayer.profile)
        ? { distance: 0, braided: false, tipDrop: 0.26 }
        : hairLayer?.profile === "hairstyle-88aa5bb834"
          ? {
              // The split cloak stands farther out over a tail on landing.
              distance: cloak ? (tail ? 0.03 : 0.055) : outerLayer ? 0.1 : 0.145,
              braided: true,
              drape: cloak ? 0 : outerLayer ? 0.035 : 0.075,
            }
          : undefined;
  const hairDrop: HairDrop | undefined = highCollar
    ? { distance: 0.018, braided: false, tipDrop: 0.008, shortTips: true }
    : tiedHair && playerCut
      ? { distance: 0.175, braided: false }
      : standardHairDrop;
  const highJacket =
    (hairLayer?.profile === "hair-flowing" ||
      (hairLayer?.profile === "hair-long" &&
        covering.some(({ profile }) => profile === "plate"))) &&
    covering.some(({ profile }) => profile === "rugged-flak-jacket");
  const collarTuck =
    !!shapeHair &&
    needsCollarTuck(hairLayer.profile) &&
    (highJacket ||
      covering.some(
        ({ profile }) => profile === "hooded-cloak" || profile === "scarf",
      ));
  const hasScarf = fitted && covering.some(({ profile }) => profile === "scarf");
  const cloakFold =
    hoodFold === "low" && hasScarf
      ? ("scarf" as const)
      : fitted && has("helmet-horned")
        ? ("helmet" as const)
        : visibleHoodFold === "low"
          ? undefined
          : visibleHoodFold;
  const scarfHair = highCollar
    ? ("field" as const)
    : shapeHair && hasScarf
      ? scarfHairFor(hairLayer.profile, highScarf)
      : undefined;
  const shoulderFit =
    shapeHair && hairLayer.profile === "hair-braid"
      ? ("singleBraid" as const)
      : shapeHair && highJacket && hairLayer.profile === "hair-flowing"
        ? ("jacket" as const)
        : shapeHair && covering.some(({ profile }) => profile === "hooded-cloak")
          ? hairLayer.profile === "hairstyle-f445bebee2"
            ? ("shaggy" as const)
            : hairLayer.profile === "hairstyle-500b97d6dc"
              ? ("braids" as const)
              : undefined
          : undefined;
  const raisedBob =
    hairLayer?.profile === "hair-bob" &&
    covering.some(({ profile }) => profile === "plate" || profile === "kitsune-armor");
  const templeFit = shapeHair
    ? (hairLayer.profile === "hair-flowing" &&
        covering.some(({ profile }) => profile === "mask")) ||
      (hairLayer.profile === "hairstyle-0f0698794a" &&
        covering.some(({ profile }) => profile === "glasses"))
      ? ("wrap" as const)
      : covering.some(({ profile }) => profile === "glasses")
        ? ("glasses" as const)
        : raisedBob ||
            highCollar ||
            collarTuck ||
            covering.some(({ profile }) => profile === "mask" || profile === "piercing")
          ? ("ear" as const)
          : undefined
    : undefined;
  const neutralHead = appearance.body === "male" ? "head-hard" : "head-soft";
  const identityProfile = (category: "body" | "hair" | "head") => {
    const layer = category === "hair" ? hairLayer : identity(category);
    return layer && definitions.get(layer.profile);
  };
  const identityPalettes = {
    skin: identityProfile("body")?.identity.skin,
    hair: identityProfile("hair")?.identity.hair,
    eyes: identityProfile("head")?.identity.eyes,
  };
  return visible
    .filter((layer) => selected.has(layer))
    .flatMap((layer) => {
      const profile = definitions.get(layer.profile);
      if (!profile)
        throw new Error(`Character model definition is unavailable: ${layer.profile}`);
      const variants = profile.variants[appearance.body];
      const carried = pose(profile);
      const colors = characterModelLayerColors(
        profile,
        layer,
        { skin, hair, eyes },
        identityPalettes,
        fitted,
      );
      if (scar && layer === head) colors.scar = true;
      if (tattoo && layer.slot === "body") colors.tattoo = true;
      // Physical off-hand meshes preserve asymmetric grips; the rig itself is never reflected.
      const desiredBone = layer.mirror ? "hand_l" : "hand_r";
      const carriesIn = (rows: typeof variants.main) =>
        rows.some((variant) =>
          variant.attachments.some(
            ({ bone }) =>
              bone === desiredBone ||
              (fitted && bone === fittedHandBones.get(desiredBone)),
          ),
        );
      const physical = twoHanded(layer)
        ? variants.main
        : carriesIn(variants.main)
          ? variants.main
          : variants.offhand && carriesIn(variants.offhand)
            ? variants.offhand
            : layer.mirror
              ? (variants.offhand ?? variants.main)
              : variants.main;
      const chosen =
        carried === variants
          ? physical
          : physical === variants.main
            ? carried.main
            : (carried.offhand ?? carried.main);
      // Some headpieces provide their own hair mesh, others share a single
      // primitive with the fringe. A beard supplies dye but never a hairstyle.
      const hideFringe = bareScalp && hasFittedFringe(layer.profile);
      const pieces = hideFringe
        ? chosen.filter(
            (variant) => !variant.parts.every((part) => part.node === "part_hair"),
          )
        : chosen;
      return pieces.map((variant) => ({
        hideFringe,
        openCrown:
          !!crownFit &&
          layer.profile === "crown" &&
          (hairLayer?.profile === "hair-tied" || crownFit === "open"),
        wrapFit:
          wrap && layer.slot === "bandana"
            ? closeWrap
              ? ("close" as const)
              : bareScalp
                ? ("bare" as const)
                : ("hair" as const)
            : undefined,
        headbandFit:
          headband && layer.profile === "headband"
            ? bareScalp
              ? ("bare" as const)
              : ("hair" as const)
            : undefined,
        crownOverBand: headband && layer.profile === "crown",
        crownOnScalp: crownOnScalp && layer.profile === "crown",
        variant,
        colors,
        hiddenRegions: masks.get(layer),
        coverForearms: leather && layer.profile === "body",
        sleeveFit:
          leather &&
          layer.profile === "leather" &&
          (jacketPlate ||
            closeSleeves ||
            tuckedJacket ||
            leatherCuff ||
            covering.some(({ profile }) => profile === "gloves"))
            ? tightHood
              ? ("rolled" as const)
              : appearance.body
            : undefined,
        ceremonialSleeves:
          gatherSleeves && hasBellSleeves(layer) ? appearance.body : undefined,
        braceletSleeve:
          fitted &&
          has("bracelet") &&
          (layer.profile === "robe" ||
            layer.profile === "plate" ||
            (layer.profile === "armarmour" && !stackedCuff && has("belt")))
            ? appearance.body
            : undefined,
        jacketCuff:
          stackedCuff &&
          (layer.profile === "bracelet" ||
            (stackedCuff === "layered" && layer.profile === "armarmour"))
            ? {
                body: appearance.body,
                profile:
                  layer.profile === "bracelet"
                    ? ("bracelet" as const)
                    : ("armarmour" as const),
                stacked: stackedCuff,
              }
            : leatherCuff && layer.profile === leatherCuff
              ? { body: appearance.body, profile: leatherCuff, stacked: stackedCuff }
              : undefined,
        underPlate: jacketPlate && layer.profile === "leather",
        pinToLeather:
          layer.profile === "hooded-cloak"
            ? cloakCut
            : jacketPlate && layer.profile === "plate"
              ? ("plate" as const)
              : jacketSash && layer.profile === "sash"
                ? ("sash" as const)
                : wrappedCollar && !has("hood-horned") && layer.profile === "scarf"
                  ? ("scarf" as const)
                  : leather && layer.profile === "necklace"
                    ? pendant
                    : leather && layer.profile === "beads"
                      ? ("beads" as const)
                      : undefined,
        frameFit:
          hoodFrames && layer.profile === "glasses"
            ? ("glasses" as const)
            : hoodFrames && layer.profile === "hood-horned"
              ? ("hood-horned" as const)
              : undefined,
        tuckMask: maskedHood && layer.profile === "mask",
        hideHands: closedGloves && layer.profile === "body",
        thighPouch:
          (pair === "tailJacket" || pair === "tailBoots") &&
          layer.profile === foxTailPants
            ? ("low" as const)
            : fitted && layer.profile === "pants",
        hidePouch:
          (tuckedJacket ||
            cut === "skirt" ||
            cut === "robe" ||
            (fitted && (has("leather-work-apron") || has("open-travel-kimono")))) &&
          layer.profile === "pants"
            ? ("pants" as const)
            : narrowBelt && layer.profile === "belt"
              ? ("belt" as const)
              : undefined,
        hideBuckle: robeSash && layer.profile === "pants",
        tuckJacket:
          tuckedJacket && layer.profile === "leather"
            ? jacketSash || tailSkirt || (skirt && belted)
              ? ("sash" as const)
              : true
            : false,
        tuckWaist: (leather || narrowBelt) && layer.profile === "pants",
        tuckCuffs:
          pair === "tailBoots" && layer.profile === "boots"
            ? ("fittedShaft" as const)
            : shortBoots && layer.profile === "boots"
              ? ("shaft" as const)
              : boots && layer.profile === "pants",
        accessoryFit:
          mountGem && layer.profile === "gem"
            ? ("handGem" as const)
            : layer.profile === waistAccessory
              ? waistAccessory
              : undefined,
        gatherWaist:
          isFittedFoxTail(layer.profile) && tailCut
            ? tailCut
            : pair === "bootSkirt" && layer.profile === "skirt"
              ? ("bootSkirt" as const)
              : layer.profile === "robe" &&
                  tail &&
                  (skirt || sash || waistAccessory === "gem")
                ? ("shortRobe" as const)
                : layer.profile === "robe" && lowerSkirt
                  ? ("underSkirt" as const)
                  : layer.profile === "skirt" && lowerSkirt
                    ? skirtCut
                    : layer.profile === "skirt" && boots && cut === "skirt"
                      ? ("shortBelted" as const)
                      : layer.profile === "skirt" && (shortSkirt || boots)
                        ? ("short" as const)
                        : layer === waistLayer && (cut === "robe" || cut === "skirt")
                          ? cut
                          : undefined,
        beltFit: layer.profile === "belt" ? beltFit : undefined,
        crownFit:
          layer === hairstyle && (wrap || headband)
            ? wrapHairFit(hairstyle.profile)
            : layer === hairLayer
              ? crownFit
              : undefined,
        // The wide hat carries its own locks after replacing the hairstyle.
        scarfHair:
          layer === hairLayer
            ? scarfHair
            : layer.profile === "wide-hat" && (hatLayers || pair === "closeSleeves")
              ? ("brim" as const)
              : layer.profile === "wide-hat" && hasScarf && !hideFringe
                ? ("short" as const)
                : undefined,
        raisedNape:
          layer === hairLayer
            ? raisedNape
            : visibleHoodFold === "shoulders" || longLocks
              ? foxEarNape(layer.profile)
              : undefined,
        shoulderFit:
          longLocks && layer.profile === longFoxEars
            ? ("longLocks" as const)
            : layer === hairLayer
              ? shoulderFit
              : undefined,
        sweepHair: layer === hairLayer && sweepHair,
        collarTuck:
          (longLocks && layer.profile === longFoxEars) ||
          (layer === hairLayer && collarTuck),
        cloakDrop: cloakDropFor(layer.profile),
        hairDrop: fitted && layer === hairLayer ? hairDrop : undefined,
        templeFit: layer === hairLayer ? templeFit : undefined,
        hoodFold: layer.profile === "hooded-cloak" ? cloakFold : undefined,
        rolledRim:
          fitted && layer.profile === "hooded-cloak" && rollsCloakRim(covering),
        hoodOverJewelry:
          fitted &&
          (layer.profile === "hood" || layer.profile === "hood-horned") &&
          (tightHood
            ? ("folded" as const)
            : pair === "raisedHood" ||
              (covering.some(
                ({ profile }) => profile === "necklace" || profile === "beads",
              ) &&
                (covering.some(({ profile }) => hasJewelryCollar(profile)) ||
                  (robe && has("beads"))))),
        hiddenBeads:
          fitted && layer.profile === "beads" ? coveredBeadEnds(covering) : undefined,
        beadsOverPendant:
          fitted && layer.profile === "beads" && has("scarf") && has("necklace"),
        plateJewelry:
          layer.profile === clasp
            ? ("clasp" as const)
            : plate && !leather && !has("scarf")
              ? layer.profile === "beads" && has("necklace")
                ? ("strand" as const)
                : layer.profile === "necklace" && !has("beads")
                  ? ("chain" as const)
                  : undefined
              : undefined,
        splitHem:
          fitted &&
          (layer.profile === "ceremonial-wrap" ||
            layer.profile === "long-sleeved-field-coat" ||
            layer.profile === "open-travel-kimono"),
        beardContour:
          layer === beard
            ? beardFit?.sweep
            : layer.profile === beardFit?.headwear
              ? beardFit.contour
              : undefined,
        collarDrop:
          beardFit?.drop && beardFit.lowered.has(layer.profile)
            ? beardFit.drop
            : hatLayers &&
                (layer.profile === "rugged-flak-jacket" || layer.profile === "plate")
              ? 0.055
              : !fitted
                ? 0
                : jacketDrop && layer.profile === "leather"
                  ? jacketDrop
                  : maskedHood && layer.profile === "rugged-flak-jacket"
                    ? 0.012
                    : layer.profile === "leather" &&
                        covering.some(({ profile }) => profile === "mask")
                      ? 0.018
                      : appearance.body === "male" &&
                          head?.profile === "head-elderly" &&
                          (layer.profile === "plate" ||
                            layer.profile === "kitsune-armor")
                        ? 0.008
                        : 0,
        jawContour:
          fitted &&
          (profile.metadata.category === "beard" ||
            layer.profile === "mask" ||
            layer.profile === "wide-hat") &&
          head?.profile !== neutralHead
            ? head?.profile
            : undefined,
        ...(profile.metadata.category === "body" && variants.animations
          ? {
              animations: variants.animations,
              rigOnly: fullCostume,
              meleeReach: variants.meleeReach,
            }
          : {}),
        // Keep the rim clear of armored sleeves and forearm guards even
        // when the shield is lowered between blocks.
        shieldArm:
          fitted &&
          (plate ||
            has("armarmour") ||
            has("wrapped-forearm-plates") ||
            animation === "block") &&
          held.includes(layer) &&
          isHeldShield(layer)
            ? layer.mirror
              ? (1 as const)
              : (-1 as const)
            : undefined,
        canisterGrip:
          fitted && held.includes(layer) && layer.profile === "inspection-canister",
        bowGrip:
          leather &&
          layer.slot === "HAND" &&
          layer.profile === "bow" &&
          held.includes(layer),
        crossbowGrip:
          fitted &&
          layer.slot === "HAND" &&
          layer.profile === "crossbow" &&
          held.includes(layer) &&
          !twoHanded(layer),
        broadswordGrip:
          fitted && held.includes(layer) && layer.profile === "serpent-broadsword",
        backPolearm: fitted && layer.profile === "back-polearm",
        axeGrip: plate && held.includes(layer) && layer.profile === "axe",
        // Fitted clips animate the fingers for every piece of a held layer.
        // Only the first piece selects the motion for the entire layer.
        canonicalHands:
          fitted && held.includes(layer) && usesCanonicalHands(layer.profile),
        useRigFingers: fitted && held.includes(layer),
        ...(variant === chosen[0] && held.includes(layer)
          ? {
              equipmentMotion:
                chosen === variants.main
                  ? variants.motionSets?.main
                  : variants.motionSets?.offhand,
              isTwoHanded: twoHanded(layer),
              releaseLeft:
                fitted &&
                ((layer.mirror &&
                  ["sword", "katana", "dagger", "axe"].includes(layer.profile)) ||
                  layer.profile === "paired-daggers" ||
                  layer.profile === "paired-katana"),
              leftCarry:
                fitted && twoHanded(layer) && independentPair(layer)
                  ? ("paired" as const)
                  : layer.mirror && !twoHanded(layer)
                    ? leftCarryFor(layer, drapedBack, fitted)
                    : undefined,
              rightCarry:
                fitted && twoHanded(layer) && independentPair(layer)
                  ? ("paired" as const)
                  : fitted && !layer.mirror && !twoHanded(layer)
                    ? rightCarryFor(layer, drapedBack)
                    : undefined,
              raisedGrip: fitted ? raisedGripFor(layer) : undefined,
              carriedLoad:
                fitted &&
                (layer.profile === "oathkeeper-lantern-kit" ||
                  (layer.mirror &&
                    [
                      "ampoule-toolcase",
                      "ceremonial-lantern",
                      "riveted-roundshield",
                      "gem-rim-roundshield",
                    ].includes(layer.profile))),
              armClearance: !fitted
                ? undefined
                : layer.profile === "shuriken" && animation === "throw"
                  ? ("throw" as const)
                  : !twoHanded(layer) || independentPair(layer)
                    ? weaponClearance
                    : undefined,
              motionPriority:
                priority(layer) * 3 +
                (layer.slot === "HAND_1" ? 0 : layer.slot === "HAND_2" ? 1 : 2),
            }
          : {}),
      }));
    });
};

const leftCarryFor = (layer: SpriteLayer, drapedBack: boolean, fitted: boolean) => {
  if (
    layer.profile === "riveted-roundshield" ||
    layer.profile === "gem-rim-roundshield"
  )
    return fitted ? ("roundshield" as const) : ("shield" as const);
  if (isHeldShield(layer))
    return fitted && drapedBack ? ("cloakedShield" as const) : ("shield" as const);
  if (!fitted) return undefined;
  if (layer.profile === "sword-arming") return "katana" as const;
  if (layer.profile === "seal-card-fan")
    return drapedBack ? ("cloakedPaperFan" as const) : ("paperFan" as const);
  if (layer.profile === "ceremonial-lantern") return "lantern" as const;
  if (!drapedBack && layer.profile === "katana") return "katana" as const;
  if (layer.profile === "club") return "club" as const;
  if (layer.profile === "whip") return "whip" as const;
  if (layer.profile === "ampoule-toolcase") return "case" as const;
  if (layer.profile === "foundry-crucible") return "crucible" as const;
  if (layer.profile === "saber") return "saber" as const;
  if (layer.profile === "flail") return "flail" as const;
  if (layer.profile === "spear" || layer.profile === "weapon-a40f5c2bc7")
    return "spear" as const;
  if (layer.profile === "trident") return "polearm" as const;
  if (layer.profile === "frost-crescent-cleaver") return "cleaver" as const;
  if (layer.profile === "sickle") return "sickle" as const;
  if (layer.profile === "axe") return "axe" as const;
  return carryFor(layer, drapedBack);
};

const rightCarryFor = (layer: SpriteLayer, drapedBack: boolean) => {
  if (layer.slot === "HAND") {
    if (layer.profile === "saber") return "cloakedBlade" as const;
    if (layer.profile === "rapier" || layer.profile === "scimitar")
      return "blade" as const;
    if (layer.profile === "crossbow") return "heavy" as const;
  }
  switch (layer.profile) {
    case "shuriken":
      return "shuriken" as const;
    case "serpent-broadsword":
      return "broadsword" as const;
    case "cinder-sabre":
    case "studded-war-club":
      return "heavy" as const;
    case "notched-field-blade":
      return "blade" as const;
    case "streamered-leaf-spear":
    case "leaf-spear":
    case "patrol-leaf-spear":
      return "spear" as const;
    case "whip":
      return "whip" as const;
    case "spear":
    case "trident":
    case "tide-trident":
    case "weapon-c3921731e5": // Halberd
    case "sword-arming":
    case "resonance-fork":
      return "polearm" as const;
    case "sickle":
      return "sickle" as const;
    case "axe":
    case "frost-crescent-cleaver":
      return "axe" as const;
    case "flail":
    case "inspection-canister":
    case "bell-hammer":
    case "weapon-c8b41947d7":
      return "short" as const;
    case "jewel-staff":
    case "elemental-staff":
      return "longStaff" as const;
    case "caged-crystal-staff":
      return "staff" as const;
    default:
      return carryFor(layer, drapedBack);
  }
};

const isHeldShield = (layer: SpriteLayer) =>
  layer.profile === "shield" || layer.profile === "weapon-f08fab6aa1";

const carryFor = (layer: SpriteLayer, drapedBack: boolean) => {
  if (isHeldShield(layer)) return "shield" as const;
  if (layer.profile === "dagger")
    return drapedBack ? ("cloakedDagger" as const) : ("dagger" as const);
  if (layer.profile === "fan") return "fan" as const;
  if (layer.profile === "bow") return "bow" as const;
  if (layer.profile === "sword" || layer.profile === "katana")
    return drapedBack ? ("cloakedBlade" as const) : ("blade" as const);
  return undefined;
};

// The lantern and blade meet during a block. Other props pass the temple
// only when raised in the drawing hand.
const raisedGripFor = (layer: SpriteLayer) => {
  if (layer.profile === "oathkeeper-lantern-kit") return "lantern" as const;
  if (layer.mirror) return undefined;
  if (isHeldShield(layer)) return "shield" as const;
  if (layer.profile === "caged-crystal-staff") return "staff" as const;
  if (layer.profile === "fan" || layer.profile === "sickle") return "wide" as const;
  return undefined;
};

/** Select the same body, physical-hand motion and finger grips for loading and background warmup. */
export const characterModelMotionPlan = (
  plan: ReturnType<typeof characterModelAppearancePlan>,
  canonical: CharacterModelProfile | undefined,
  body: SpriteAppearance["body"],
) => {
  const custom = plan.find((piece) => piece.animations);
  const rig = custom?.variant ?? canonical?.variants[body].main[0];
  if (!rig) throw new Error("Canonical character rig is unavailable");
  // The primary held piece owns the pose even when it uses the standard body motions.
  const equipment = plan
    .filter((piece) => piece.motionPriority !== undefined)
    .sort((a, b) => (a.motionPriority ?? 0) - (b.motionPriority ?? 0))[0];
  const hands = equipment?.variant.attachments.map(({ bone }) => bone);
  // Ordinary left-hand weapons share checked left-arm actions, without changing custom rigs or two-hand poses.
  const standardOffhand =
    !custom &&
    !equipment?.equipmentMotion &&
    !equipment?.isTwoHanded &&
    hands?.includes("hand_l") &&
    !hands.includes("hand_r") &&
    rig.media.sha256 === offhandReferences[body].rigSha256;
  const motions =
    equipment?.equipmentMotion?.rig.media.sha256 === rig.media.sha256
      ? equipment.equipmentMotion.animations
      : standardOffhand
        ? offhandMotions[body]
        : custom?.animations;
  const grips = plan.flatMap((piece) =>
    piece.useRigFingers
      ? []
      : piece.variant.attachments.flatMap((attachment) =>
          attachment.grip ? [attachment.grip] : [],
        ),
  );
  return { rig, motions, grips, meleeReach: custom?.meleeReach };
};

/** Motion changes retain geometry only when physical pieces and body-region masks remain identical. */
export const characterModelLayoutsMatch = (
  current: ReturnType<typeof characterModelAppearancePlan>,
  next: ReturnType<typeof characterModelAppearancePlan>,
) =>
  current.length === next.length &&
  current.every((part, index) => {
    const other = next[index];
    return (
      part.variant === other?.variant &&
      part.rigOnly === other.rigOnly &&
      part.coverForearms === other.coverForearms &&
      part.sleeveFit === other.sleeveFit &&
      part.ceremonialSleeves === other.ceremonialSleeves &&
      part.braceletSleeve === other.braceletSleeve &&
      part.jacketCuff?.profile === other.jacketCuff?.profile &&
      part.jacketCuff?.body === other.jacketCuff?.body &&
      part.jacketCuff?.stacked === other.jacketCuff?.stacked &&
      part.underPlate === other.underPlate &&
      part.pinToLeather === other.pinToLeather &&
      part.beardContour === other.beardContour &&
      part.plateJewelry === other.plateJewelry &&
      part.collarDrop === other.collarDrop &&
      part.frameFit === other.frameFit &&
      part.tuckMask === other.tuckMask &&
      part.hideHands === other.hideHands &&
      part.thighPouch === other.thighPouch &&
      part.hidePouch === other.hidePouch &&
      part.hideBuckle === other.hideBuckle &&
      part.tuckJacket === other.tuckJacket &&
      part.tuckWaist === other.tuckWaist &&
      part.tuckCuffs === other.tuckCuffs &&
      part.accessoryFit === other.accessoryFit &&
      part.gatherWaist === other.gatherWaist &&
      part.beltFit === other.beltFit &&
      part.crownOverBand === other.crownOverBand &&
      part.headbandFit === other.headbandFit &&
      part.shieldArm === other.shieldArm &&
      part.canisterGrip === other?.canisterGrip &&
      part.backPolearm === other.backPolearm &&
      part.axeGrip === other.axeGrip &&
      part.bowGrip === other.bowGrip &&
      part.crossbowGrip === other.crossbowGrip &&
      part.broadswordGrip === other.broadswordGrip &&
      part.canonicalHands === other.canonicalHands &&
      part.useRigFingers === other?.useRigFingers &&
      part.equipmentMotion === other?.equipmentMotion &&
      part.isTwoHanded === other?.isTwoHanded &&
      part.armClearance === other?.armClearance &&
      part.raisedGrip === other?.raisedGrip &&
      part.releaseLeft === other?.releaseLeft &&
      part.leftCarry === other?.leftCarry &&
      part.rightCarry === other?.rightCarry &&
      part.carriedLoad === other?.carriedLoad &&
      part.motionPriority === other?.motionPriority &&
      (part.hiddenRegions?.size ?? 0) === (other?.hiddenRegions?.size ?? 0) &&
      [...(part.hiddenRegions ?? [])].every((region) =>
        other?.hiddenRegions?.has(region),
      )
    );
  });

/** Carry the same named identity colours and independent material/cloth-zone dyes into linear 3D albedo. */
const characterModelLayerColors = (
  profile: CharacterModelProfile,
  layer: SpriteLayer,
  identity: { skin: string; hair: string; eyes: string },
  fallback: CharacterModelProfile["identity"],
  fitted: boolean,
): CharacterModelColors => {
  const palette = profile.metadata.materialPalette;
  const normalize = (color: string) => (color === "blonde" ? "yellow" : color);
  const fur = profile.metadata.materialLabels?.fur;
  const tint = (color: string | null | undefined) => {
    if (!color) return undefined;
    const value = palette?.[normalize(color)];
    if (value || !fur) return value;
    if (color === "pink") return [0.94, 0.25, 0.46] as const;
    if (color === "prismatic") return [0.19, 0.14, 0.42] as const;
    return undefined;
  };
  const materials: CharacterModelColors["materials"] = {};
  for (const material of characterMaterials) {
    const value = tint(layer.materialColors?.[material]);
    if (value) materials[material] = value;
  }
  // The fitted trousers store the pouch leather on the secondary channel.
  // Leave its painted panels intact unless a separate dye was chosen.
  if (
    fitted &&
    layer.slot === "legs" &&
    layer.profile === "pants" &&
    !layer.materialColors?.secondary
  )
    materials.secondary = null;
  const regions: CharacterModelColors["regions"] = {};
  for (const zone of characterDyeZones) {
    const value = tint(layer.materialColors?.[zone]);
    if (value) for (const region of characterDyeRegions[zone]) regions[region] = value;
  }
  return {
    // A garment's standard palette may not contain the actor's custom identity colour.
    skin:
      profile.identity.skin?.[normalize(identity.skin)] ??
      fallback.skin?.[normalize(identity.skin)],
    hair:
      profile.identity.hair?.[normalize(identity.hair)] ??
      fallback.hair?.[normalize(identity.hair)],
    eyes:
      profile.identity.eyes?.[normalize(identity.eyes)] ??
      fallback.eyes?.[normalize(identity.eyes)],
    ...(fur &&
    !palette?.prismatic &&
    (layer.materialColors?.fur ?? layer.color) === "prismatic"
      ? { prismaticFur: true }
      : {}),
    base: tint(layer.color) ?? tint(profile.metadata.defaultColor),
    materials,
    regions,
  };
};

const characterModelPiece = (
  model: GLTF,
  plan: ReturnType<typeof characterModelAppearancePlan>[number],
): CharacterModelPiece => {
  const nodes = characterModelNodes(model);
  const node = (name: string) => {
    const found = nodes.get(name);
    if (!found) throw new Error("Character model part is unavailable");
    return found;
  };
  // Overlapping node selections own the same physical surface only once.
  const meshes = new Set<SkinnedMesh>();
  for (const part of plan.rigOnly ? [] : plan.variant.parts) {
    const root = node(part.node);
    if (!part.skinned) continue;
    root.traverse((object) => {
      if (object instanceof SkinnedMesh) meshes.add(object);
    });
  }
  return {
    root: model.scene,
    meshes: [...meshes],
    canonicalHands: plan.canonicalHands,
    canisterGrip: plan.canisterGrip,
    handleGrip: plan.leftCarry === "case" || plan.leftCarry === "lantern",
    cardFanGrip: plan.leftCarry === "paperFan" || plan.leftCarry === "cloakedPaperFan",
    backPolearm: plan.backPolearm,
    axeGrip: plan.axeGrip,
    bowGrip: plan.bowGrip,
    crossbowGrip: plan.crossbowGrip,
    broadswordGrip: plan.broadswordGrip,
    shieldArm: plan.shieldArm,
    attachments: plan.variant.attachments.map((entry) => ({
      node: node(entry.node),
      bone: entry.bone,
      ...(entry.dropOnDefeat !== undefined ? { dropOnDefeat: entry.dropOnDefeat } : {}),
      ...(entry.clothRoots ? { clothRoots: entry.clothRoots } : {}),
    })),
    colors: plan.colors,
    hiddenRegions: plan.hiddenRegions,
    coverForearms: plan.coverForearms,
    sleeveFit: plan.sleeveFit,
    ceremonialSleeves: plan.ceremonialSleeves,
    braceletSleeve: plan.braceletSleeve,
    jacketCuff: plan.jacketCuff,
    underPlate: plan.underPlate,
    pinToLeather: plan.pinToLeather,
    frameFit: plan.frameFit,
    tuckMask: plan.tuckMask,
    hideHands: plan.hideHands,
    thighPouch: plan.thighPouch,
    hidePouch: plan.hidePouch,
    hideBuckle: plan.hideBuckle,
    tuckJacket: plan.tuckJacket,
    tuckWaist: plan.tuckWaist,
    tuckCuffs: plan.tuckCuffs,
    accessoryFit: plan.accessoryFit,
    gatherWaist: plan.gatherWaist,
    beltFit: plan.beltFit,
    hideFringe: plan.hideFringe,
    openCrown: plan.openCrown,
    wrapFit: plan.wrapFit,
    crownOverBand: plan.crownOverBand,
    crownOnScalp: plan.crownOnScalp,
    headbandFit: plan.headbandFit,
    jawContour: plan.jawContour,
    crownFit: plan.crownFit,
    templeFit: plan.templeFit,
    scarfHair: plan.scarfHair,
    raisedNape: plan.raisedNape,
    shoulderFit: plan.shoulderFit,
    sweepHair: plan.sweepHair,
    hairDrop: plan.hairDrop,
    cloakDrop: plan.cloakDrop,
    collarTuck: plan.collarTuck,
    rolledRim: plan.rolledRim,
    hoodOverJewelry: plan.hoodOverJewelry,
    hiddenBeads: plan.hiddenBeads,
    beadsOverPendant: plan.beadsOverPendant,
    plateJewelry: plan.plateJewelry,
    splitHem: plan.splitHem,
    beardContour: plan.beardContour,
    collarDrop: plan.collarDrop,
    hoodFold: plan.hoodFold,
  };
};
