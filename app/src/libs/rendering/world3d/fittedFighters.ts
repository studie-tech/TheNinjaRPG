import {
  combatFootprintDistance,
  combatFootprintRadius,
} from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import { windupOf } from "@/libs/combat/playback";
import type { BattleReplayRecord } from "@/libs/combat/replay";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import {
  resolveNpcOutfit,
  resolveWorldActorAppearance,
} from "@/libs/rendering/world3d/actorAppearance";
import { hasCombatBase, hasFittedBody } from "@/libs/rendering/world3d/characterRig";
import bladeGuards from "@/libs/rendering/world3d/fittedBladeTargets.json";
import {
  bladeGuardMode,
  canBeltDagger,
  canBraceJab,
  canShootBow,
  duelistCoats,
  isHookCarrier,
  isOutsideSwing,
  katanaUnderHelmet,
  kunaiProfile,
  primaryBlade,
  supportsBladeDuel,
  unarmedGuard,
  wornUniform,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import creatureBlades from "@/libs/rendering/world3d/fittedCreatureBlades.json";
import targetOutfits from "@/libs/rendering/world3d/fittedJabTargets.json";
import { type KickTarget, kickTarget } from "@/libs/rendering/world3d/fittedLowKick";
import {
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
} from "@/libs/rendering/world3d/foxEquipment";
import type { GuardSpacing } from "@/libs/rendering/world3d/guardSpacing";
import { canonicalJson } from "@/utils/canonicalJson";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

// The blade reaches different surfaces at different instants along the
// recorded cut. Each sample follows one cycle of the creature's combat pose.
type CreatureCut = GuardSpacing & {
  // A low draw can leave the other hand armed across the return path.
  blockedBy?: readonly string[];
  counter?: GuardSpacing;
  carriedCounter?: Partial<
    Record<
      | "bow"
      | "hook"
      | "horns"
      | "helmet-horned"
      | "hood-horned"
      | "crown"
      | "tail"
      | "trident"
      | "axe"
      | "mirror"
      | (typeof clearanceProfiles)[number],
      GuardSpacing
    >
  >;
  blockedByMirror?: boolean;
  downward?: boolean;
  // Pitch change in radians at the peak of the lash.
  lashDip?: number;
  // Measured blade tip in metres for backsteps beyond the middle of the arc.
  tip?: { reach: number; height: number };
  lowGrip?:
    | boolean
    | { reverseOffhand: boolean }
    | { inward: boolean }
    | { steep: boolean };
  frame: number;
};
type BladeTarget = "fitted" | number | CreatureCut;

type ReplayGrip = {
  plan: FighterPlan;
  actions: ReadonlySet<string>;
  idle: ReadonlySet<number>;
};

export type FighterPlan = {
  /** Armed combatants can depend on the same captured line of guards. */
  squad?: boolean;
  /** A solo weapon can be drawn from the opposite strap for its item action. */
  drawnAppearance?: SpriteAppearance;
  kick?: KickTarget;
  armedGuard?: boolean;
  downward?: boolean;
  /** Preserve a selected grip through actions and idles on replay seeks. */
  stowed?: ReplayGrip;
  offhandBow?: ReplayGrip;
  /** Humanoid encounters have fixed spacing in metres or use the fitted guard. */
  bladeTargets?: ReadonlyMap<string, BladeTarget>;
  /** These opponents need a fitted guard throughout the exchange. */
  sheathedGuards?: ReadonlySet<string>;
  cues: ReadonlySet<CharacterAnimationName>;
  star?: ReturnType<typeof starLoadout>;
};

export type ReplayFighters = ReadonlyMap<string, FighterPlan>;

const fighterActions: ReadonlySet<CharacterAnimationName> = new Set([
  "spellcast",
  "punch",
  "block",
  "die",
]);

const bowActions = new Set<CharacterAnimationName>(["shoot", "hurt", "die"]);
const starActions = new Set<CharacterAnimationName>([...fighterActions, "throw"]);

// A consumed projectile changes the visible equipment without replacing the body.
// Preserve the loaded attachment for seeking back to a frame before the release.
const starLoadout = (appearance: SpriteAppearance, drawn = false) => {
  const thrown = appearance.layers.filter(({ slot }) => slot === "THROWN");
  const profile = thrown[0]?.profile;
  if (
    thrown.length !== 1 ||
    (profile !== "shuriken" && profile !== kunaiProfile && profile !== "dagger")
  )
    return;
  const stowed = profile === "dagger" && !canBeltDagger(appearance);
  if (stowed && !(drawn && needsKnifeMount(appearance))) return;
  return {
    appearance,
    profile,
    stowed,
    spent: canonicalJson({
      ...appearance,
      layers: appearance.layers.filter(({ slot }) => slot !== "THROWN"),
    }),
  };
};

/** A kunai or throwing dagger can be consumed on the casting cue. Only
 * the exact empty mount may persist through subsequent actions. */
export const keepsStarLoadout = (
  user: ReturnedUserState,
  spent: boolean,
  wasSpent?: boolean,
  lastCue?: string,
  star?: FighterPlan["star"],
) => {
  const action = user.spriteAction;
  if (!wasSpent)
    return (
      !spent ||
      (action?.animation === "throw" && !star?.stowed) ||
      (action?.animation === "spellcast" &&
        (star?.profile === kunaiProfile || star?.profile === "dagger"))
    );
  return spent && (action?.animation !== "throw" || action.id === lastCue);
};

const eligiblePlayer = (user: ReturnedUserState) =>
  user.isOriginal &&
  !user.isAi &&
  !user.isSummon &&
  !user.isMasked &&
  !user.hidden &&
  !user.risesAgain &&
  !user.transformation &&
  !user.fledBattle;

const supportsCue = (
  cue: CharacterAnimationName | undefined,
  star: FighterPlan["star"],
) =>
  !cue ||
  cue === "walk" ||
  cue === "idle" ||
  cue === "combat" ||
  (cue === "throw" && !!star && !star.stowed) ||
  (cue !== "die" && fighterActions.has(cue));

// These single-hex rigs meet the fitted jab across the guard cycle at each
// model detail. They keep their own animation set when facing a fitted fighter.
const jabTargets = new Map<string, readonly string[]>([
  ["blackgate-reaver", []],
  ["blacksteel-medic", []],
  ["bristleback-boar", []],
  ["don-giblet", ["gilded-ledger"]],
  ["drowned-gatekeeper", ["tide-anchor"]],
  ["feathered-accountant", ["counting-kit"]],
  ["feathered-enforcer", []],
  ["garden-sentinel", ["sentinel-leaves"]],
  ["gobblefather", ["sunlit-corn"]],
  ["hoard-mimic", []],
  ["iron-resonator", []],
  ["luzzel", []],
  ["meadow-rabbit", []],
  ["owlcat", []],
  ["red-fox", []],
  ["sad-puppy", []],
  ["shaman-knight", ["sunbird-flames"]],
  ["shaper", ["shaper-staff", "sotek-staff"]],
  ["shigekai", []],
  ["shimo-no-seirei", ["starfall-scepter"]],
  ["shrine-guardian", []],
  ["titanic-destruction", ["inferno-edge"]],
  ["tony-drumstick", ["crisp-drumstick"]],
  ["unkei-no-kami", []],
  ["vinny-drumstick", []],
  ["wild-boar", []],
]);

// Forward spacing and lateral offsets are millimetres. A single sample
// covers stationary guards. Project onto the mesh for irregular guards.
const registeredTargets = new Map<
  string,
  "project" | (typeof targetOutfits.measured)[number]
>();
for (const outfit of targetOutfits.projected) registeredTargets.set(outfit, "project");
for (const group of targetOutfits.measured)
  for (const outfit of group.outfits) registeredTargets.set(outfit, group);

const guardOpponent = (user: ReturnedUserState) =>
  user.isAi && user.isOriginal && !user.hidden && !user.isMasked && !user.fledBattle;

// A shared portrait carries no wardrobe information. Only a complete NPC outfit
// captured at battle start can establish this unarmed guard.
const capturedApron =
  "male|body:body|head:head-hard|hair:hair-short|beard:beard-full|legs:panelled-field-trousers|feet:shoes-9c8907d1e0|CHEST:leather-work-apron|SHOULDERS:field-shoulder-guards|ARMS:armarmour|HAND:gloves";
// The guard can move when a single grip or shoulder changes. Dyes have no
// geometry, so compare only the ordered meshes against the registered outfit.
const registeredGuard = (user: ReturnedUserState, appearance: SpriteAppearance) => {
  const outfit = resolveNpcOutfit(user)?.appearance;
  if (
    !outfit ||
    outfit.body !== appearance.body ||
    outfit.layers.length !== appearance.layers.length
  )
    return;
  const parts: string[] = [outfit.body];
  for (const [i, layer] of outfit.layers.entries()) {
    const worn = appearance.layers[i];
    if (
      !worn ||
      worn.slot !== layer.slot ||
      worn.profile !== layer.profile ||
      !!worn.mirror !== !!layer.mirror
    )
      return;
    parts.push(`${layer.slot}:${layer.profile}${layer.mirror ? "*" : ""}`);
  }
  return parts.join("|");
};

/** Resolve a guard pose for an equipped target at jab range. */
export const equippedJabGuard = (
  user: ReturnedUserState,
  appearance: SpriteAppearance,
) => {
  if (!guardOpponent(user) || combatFootprintRadius(user)) return;
  const outfit = registeredGuard(user, appearance);
  if (outfit) return registeredTargets.get(outfit);
};

// Exact uniform geometry is required for every pose, including the fall.
// Registered guards with a different grip keep their own combat motions.
const fieldUniforms = new Set([
  "male|body:body|head:head-hard|hair:hairstyle-8ce97878bc|legs:pants|feet:sandals|CHEST:tunic-aad010a02b|NECKLACE:scarf|HAND:gloves|HEAD:headband|BELT:belt",
  "male|body:body|head:head-hard|legs:panelled-field-trousers|feet:open-toe-training-sandals|HAND:gloves|FACE:smooth-face-mask|HEAD:headband-tied|CHEST:field-wrap-top",
  "male|body:body|head:head-hard|hair:hairstyle-8ce97878bc|legs:trousers-21e129b314|feet:sandals|CHEST:tunic-08a834ade5|bandana:bandana|BELT:sash",
  "male|body:body|head:head-soft|hair:hair-short|legs:field-wrap-trousers|feet:boots|CHEST:long-sleeved-field-wrap|HEAD:hood|SHOULDERS:field-shoulder-guards|FOREARMS:armarmour|BELT:field-sash-pouch|SHINS:bound-shin-guards|ITEM_1:scribe-kit",
  "male|body:body|head:head-hard|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-wrap|HEAD:rounded-hood|FACE:mask|NECK:neck-wrap|HANDS:gloves",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|hair:hair-windswept|CHEST:tunic-43ca6c36b9|HEAD:headband-tied|NECKLACE:low-neck-wrap|ARMS:cloth-wrist-wraps",
  "male|body:body|head:head-soft|hair:hair-wavy|legs:pants|feet:boots|CHEST:court-coat|HAND:gloves|NECK:neck-wrap",
  "male|body:body|head:head-soft|hair:hair-parted|legs:pants|feet:boots|CHEST:court-coat|HAND:gloves|NECK:neck-wrap|FACE:smooth-face-mask",
  "male|body:body|head:skeletal-visage|legs:pants|feet:boots|HAND:gloves|CHEST:court-coat|NECKLACE:neck-wrap|SHOULDERS:field-shoulder-guards",
  "male|body:body|head:head-soft|hair:hair-short|legs:pants|feet:boots|CHEST:court-coat|HEAD:headwear-6f101bada9|FACE:smooth-face-mask|HAND:gloves",
  "male|body:shadow-body|head:shadow-head|legs:pants|feet:shoes-253094259c|BACK:long-field-scarf|NECK:low-neck-wrap|HEAD:rounded-hood|CHEST:lapped-guard-cuirass|SHOULDERS:field-shoulder-guards|ARMS:wrapped-forearm-plates|HANDS:gloves-564c192a68|FACE:ridged-guard-visor|SHINS:rounded-knee-greaves|WAIST:ragged-guard-sash",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:gloves|hair:hair-low-knot|CHEST:tidebound-travel-coat|HEAD:hood|FACE:mask|NECK:neck-wrap|SHOULDERS:field-shoulder-guards|FOREARMS:wrapped-forearm-plates|SASH:hanging-side-sash|SHINS:bound-shin-guards",
  "male|body:body|head:head-hard|legs:pants|feet:boots|CHEST:tidebound-travel-coat|HEAD:rounded-hood|NECK:low-neck-wrap|FACE:mask|EYES:glowing-eyes|HAND:gloves|FOREARMS:padded-forearm-plates|SHINS:bound-shin-guards|HAND_1:wayfinder-compass-spike-kit",
  "male|body:body|head:head-hard|legs:pants|feet:boots|CHEST:tidebound-travel-coat|HEAD:rounded-hood|NECK:low-neck-wrap|FACE:mask|EYES:glowing-eyes|HAND:gloves|FOREARMS:padded-forearm-plates|SHINS:bound-shin-guards|HAND_1:oathkeeper-lantern-kit",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:open-toe-training-sandals|HAND:fingerless-gloves|HEAD:rounded-hood|FACE:mask|CHEST:spiral-scout-wrap|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|NECKLACE:scarf",
]);
// A raised shoulder can meet the knife hand. The wind mantle leaves more
// room on that side than the close-fitting tunic.
const raisedShoulder =
  "male|body:body|head:head-hard|hair:hair-ponytail|legs:pants|feet:boots|CHEST:tunic-26461ceca3|FACE:mask|BELT:sash|HEAD:headband";
const longReachUniforms = new Set([
  raisedShoulder,
  "male|body:body|head:head-hard|feet:boots|CHEST:wind-robe|HEAD:headwear-1937fffde3|MASK:mask|BELT:sash|HAND:gloves|BACK:wind-mantle",
]);

// A short blade must clear the cuff and still reach the moving guard on
// both bodies. The paired grip keeps the leading wrist higher.
const singleGripCuts = ["dagger", "axe", "sickle", "fan"] as const;
const restrictedJabCuts = new Map<
  string,
  {
    direct: readonly PrimaryBlade[];
    outside?: readonly PrimaryBlade[];
  }
>([
  [
    "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-training-trousers|feet:boots|CHEST:robe|HEAD:crown|BACK:plain-travel-cloak|HAND:gloves",
    { direct: singleGripCuts },
  ],
  [
    "male|body:body|head:head-soft|hair:hair-topknot|legs:loose-training-trousers|feet:open-toe-training-sandals|CHEST:open-travel-kimono|NECKLACE:beads|BELT:sash|HAND:cloth-wrist-wraps",
    { direct: singleGripCuts },
  ],
  [
    "female|body:body|head:head-soft|legs:pants|CHEST:open-travel-kimono|HEAD:thread-doll-mask|WAIST:thread-streamers",
    { direct: [...singleGripCuts, "paired-daggers"], outside: ["whip"] },
  ],
  [capturedApron, { direct: singleGripCuts, outside: ["paired-daggers"] }],
  [
    "female|body:body|head:head-soft|legs:pants|feet:tabi|LEGS:skirt|CHEST:open-travel-kimono|HEAD:daybreak-crown|WAIST:daybreak-train",
    { direct: singleGripCuts, outside: ["paired-daggers"] },
  ],
  [
    "female|body:body|head:head-soft|HAIR:hair-low-knot|legs:loose-training-trousers|feet:boots|CHEST:ceremonial-wrap|FACE:smooth-face-mask|HEAD:headwear-1a68ad54cb|BACK:cloak|HAND:gloves-5a49182cce",
    { direct: singleGripCuts, outside: ["paired-daggers"] },
  ],
  [
    "female|body:body|head:head-soft|hair:hair-flowing|legs:pants|feet:boots|CHEST:ceremonial-wrap|HEAD:echo-fan",
    { direct: singleGripCuts, outside: ["paired-daggers"] },
  ],
  [
    "female|body:body|head:head-soft|hair:hair-flowing|legs:pants|feet:boots|CHEST:ceremonial-wrap|HEAD:echo-fan|WAIST:sash",
    { direct: singleGripCuts, outside: ["paired-daggers"] },
  ],
  [
    "male|body:body|head:head-soft|legs:field-wrap-trousers|feet:open-toe-training-sandals|CHEST:open-travel-kimono|BELT:field-sash-pouch|HEAD:thatch-hat|NECK:low-neck-wrap|BACK:plain-travel-cloak",
    { direct: ["dagger", "axe", "fan"], outside: ["sickle", "paired-daggers"] },
  ],
  [
    "male|body:body|head:head-soft|hair:hair-parted|legs:pants|feet:boots|CHEST:open-travel-kimono|FACE:smooth-face-mask|NECK:neck-wrap",
    { direct: ["dagger", "axe", "fan", "paired-daggers", "sickle"] },
  ],
  [
    "female|body:body|head:head-soft|legs:pants|feet:boots|HEAD:hood|NECK:neck-wrap|CHEST:long-sleeved-field-coat|BELT:belt|HANDS:fingerless-gloves",
    { direct: ["dagger", "fan", "paired-daggers"], outside: ["axe", "sickle"] },
  ],
  [
    "male|body:shadow-body|head:skeletal-visage|legs:pants|feet:boots|HAND:gloves|CHEST:cinder-mail|HEAD:hood|BACK:ragged-serpent-cloak|SASH:ragged-guard-sash|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_EFFECT:flame-fists|NECKLACE:neck-wrap",
    { direct: ["dagger", "fan", "paired-daggers"], outside: ["axe", "sickle"] },
  ],
  [
    "male|body:body|head:head-hard|hair:hairstyle-484f0b39fa|legs:pants|feet:boots|CHEST:tunic-499b33e637|LEGS:trousers-8e1879c02a|HAND:gloves-9c4435c2dd|SHOULDERS:shoulders-4844969b1d|bandana:headband|BELT:belt|beard:beard-stubble|BACK:back-polearm",
    { direct: ["fan", "sickle", "paired-daggers"], outside: ["axe", "dagger"] },
  ],
  [
    "male|body:shadow-body|head:skeletal-visage|legs:pants|feet:boots|HAND:gloves|CHEST:leather-work-apron|NECKLACE:low-neck-wrap|FOREARMS:wrapped-forearm-plates",
    { direct: ["fan", "sickle", "paired-daggers"], outside: ["axe", "dagger"] },
  ],
  [
    "male|body:body|head:head-hard|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-coat|NECK:neck-wrap|hair:hair-low-knot|beard:beard-stubble|BELT:belt-double",
    { direct: ["fan", "sickle", "paired-daggers"], outside: ["axe", "dagger"] },
  ],
  [
    "male|body:body|head:cask-visage|CHEST:cooper-regalia",
    { direct: ["fan", "paired-daggers"], outside: ["axe", "dagger", "sickle", "whip"] },
  ],
  [
    "male|body:body|head:head-soft|hair:hair-messy|legs:loose-field-trousers|feet:boots|CHEST:ragged-wrap-tunic|NECK:neck-wrap|FACE:mask|HAND:fingerless-gloves|SASH:ragged-guard-sash|BACK:archer-quiver|HAND_1:field-archer-bow",
    { direct: ["fan", "paired-daggers", "sickle"], outside: ["axe", "dagger"] },
  ],
  [
    "male|body:body|head:crystal-visage|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|CHEST:ceremonial-wrap|SASH:ragged-guard-sash|HEAD:hood|ARMOR:crystal-guardian-armor",
    { direct: ["paired-daggers"], outside: ["axe", "dagger", "sickle", "fan"] },
  ],
  [
    "male|body:body|head:head-hard|hair:hair-messy|legs:pants|feet:boots|CHEST:sleeved-segmented-cuirass|FACE:mask|MANTLE:frayed-shoulder-mantle|HAND:gloves|HEAD:icebranch-crown|BACK:archer-quiver|HAND_1:field-archer-bow",
    { direct: ["dagger", "paired-daggers"], outside: ["axe", "sickle", "fan"] },
  ],
  [
    "male|body:body|head:linen-visage|CHEST:linen-wrappings",
    { direct: ["axe", "dagger"], outside: ["sickle", "whip", "fan", "paired-daggers"] },
  ],
]);

// These broad frames and cuffs need a clear return path past a drawn weapon.
const freeHandUniforms = new Set([
  ...restrictedJabCuts.keys(),
  "male|body:shadow-body|head:shadow-head|legs:loose-training-trousers|feet:boots|HAND:gloves|HEAD:conical-travel-hat|FACE:mask|CHEST:sleeved-segmented-cuirass|SASH:ragged-guard-sash|NECKLACE:scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|EYES:glowing-eyes|SCARF:long-field-scarf|SHOULDERS:left-lapped-pauldron|HAND_2:seal-card-fan*",
  "male|body:shadow-body|head:shadow-head|legs:loose-training-trousers|feet:boots|HAND:gloves|HEAD:hood|FACE:mask|CHEST:sleeved-segmented-cuirass|SASH:ragged-guard-sash|NECKLACE:scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|EYES:glowing-eyes|SCARF:long-field-scarf|SHOULDERS:left-lapped-pauldron",

  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:hood|FACE:mask|CHEST:spiral-scout-wrap|MANTLE:frayed-shoulder-mantle|SCARF:long-field-scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards",
  "male|body:body|head:head-soft|hair:hair-messy|legs:loose-training-trousers|feet:boots|CHEST:long-sleeved-field-coat|SCARF:long-field-scarf|SHOULDERS:field-shoulder-guards|ARMS:armarmour|HAND:fingerless-gloves|SASH:ragged-guard-sash|BACK:archer-quiver|HAND_1:field-archer-bow",

  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:gloves|CHEST:plate|SHOULDERS:field-shoulder-guards|FOREARMS:armarmour|SHINS:legarmour|hair:hair-high-spikes|FACE:smooth-face-mask|NECK:long-field-scarf|BACK:ragged-serpent-cloak|SASH:ragged-guard-sash",
  "male|body:body|head:head-soft|hair:hair-messy|legs:loose-field-trousers|feet:boots|HAND:fingerless-gloves|CHEST:court-coat|NECK:neck-wrap|HEAD:jester-cap|HAND_EFFECT:single-hand-flames",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:gloves|hair:hair-low-knot|HEAD:hood|FACE:mask|CHEST:long-sleeved-field-wrap|NECK:long-field-scarf|BACK:ragged-serpent-cloak|SASH:ragged-guard-sash|FOREARMS:armarmour|HAND_EFFECT:flame-fists",
  "male|body:shadow-body|head:shadow-head|legs:loose-training-trousers|feet:boots|HAND:gloves|HEAD:hood|FACE:mask|CHEST:sleeved-segmented-cuirass|SASH:ragged-guard-sash|NECKLACE:scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|EYES:glowing-eyes|BACK:ragged-serpent-cloak",

  "male|body:body|head:head-hard|legs:loose-field-trousers|feet:boots|CHEST:single-shoulder-wrap|WRISTS:cloth-wrist-wraps|BACK:back-mounted-staff",

  "female|body:body|head:head-soft|legs:pants|feet:tabi|CHEST:open-travel-kimono|WAIST:sash|HEAD:peach-spirit",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-field-trousers|feet:boots|CHEST:ceremonial-wrap|HAND:gloves",
  "female|body:body|head:head-soft|hair:hair-wavy|legs:loose-training-trousers|feet:boots|CHEST:ceremonial-wrap|HEAD:radiant-wheel|HAND_2:ceremonial-lantern*",

  "male|body:body|head:head-soft|hair:hair-messy|legs:loose-training-trousers|feet:open-toe-training-sandals|CHEST:field-wrap-top|HEAD:conical-travel-hat|WAIST:field-sash-pouch|BACK:industrial-tank-pack",
  "male|body:body|head:skeletal-visage|hair:hair-windswept|legs:pants|feet:boots|HAND:gloves|CHEST:court-coat|NECKLACE:neck-wrap",
  "female|body:body|head:head-soft|hair:hair-low-knot|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-wrap|HEAD:kerchief|BELT:field-sash-pouch",
]);

const academyGuard =
  "female|body:body|head:head-soft|hair:hair-long|legs:panelled-field-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|FACE:mask|HAND:gloves|FOREARMS:armarmour|ITEM_1:field-shoulder-guards";
// These opponents keep their jab stance during a player's cut and their reply.
const jabUniforms = new Set([
  ...freeHandUniforms,
  "male|body:body|head:head-hard|legs:panelled-field-trousers|feet:footarmour|HAND:gloves|FACE:smooth-face-mask|HEAD:headband-tied|CHEST:plate|ITEM_1:long-field-scarf",
  academyGuard,

  "female|body:body|head:head-soft|legs:loose-field-trousers|feet:boots|hair:hair-bob|CHEST:long-sleeved-field-coat|NECK:neck-wrap|BELT:belt-double|HANDS:fingerless-gloves",
  "male|body:body|head:head-hard|hair:hair-short|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-coat|HEAD:headband-tied|FACE:mask|SCARF:long-field-scarf|ARMS:armarmour|HAND:fingerless-gloves|SASH:ragged-guard-sash|BACK:industrial-tank-pack|HAND_1:inspection-canister|HAND_2:ampoule-toolcase*",
  "female|body:body|head:head-soft|legs:loose-training-trousers|feet:boots|hair:hair-wavy|CHEST:robe|BACK:plain-travel-cloak|BELT:sash",
]);

// A wide backswing needs a clear path around the returning arm. Keep
// these steps tied to the exact uniform used for the guard.
const outsideJabCuts = new Map<string, readonly PrimaryBlade[]>();
for (const signature of [...jabUniforms, ...longReachUniforms]) {
  const grips: PrimaryBlade[] = ["club", "flail", "trident", "hachiwara"];
  if (signature === raisedShoulder) grips.push("dagger");
  grips.push(...(restrictedJabCuts.get(signature)?.outside ?? []));
  outsideJabCuts.set(signature, grips);
}

/** Look up alternate jab grips for an exact encounter outfit. */
export const outsideJabGrips = (guard: SpriteAppearance) =>
  guard.npcOutfit ? outsideJabCuts.get(wornUniform(guard)) : undefined;

const fitsFieldUniform = (
  signature: string,
  blade?: PrimaryBlade,
  captured = false,
) => {
  if (fieldUniforms.has(signature)) return true;
  if (
    (captured || signature === academyGuard) &&
    blade &&
    outsideJabCuts.get(signature)?.includes(blade)
  )
    return true;
  if (longReachUniforms.has(signature))
    return (
      !blade ||
      blade === "sword" ||
      blade === "katana" ||
      blade === "axe" ||
      (captured &&
        (blade === "paired-daggers" ||
          blade === "fan" ||
          blade === "spear" ||
          blade === "saber" ||
          blade === "whip" ||
          blade === "sickle" ||
          (blade === "dagger" && signature.endsWith("|BACK:wind-mantle"))))
    );
  if (!jabUniforms.has(signature)) return false;
  if (!blade) return true;
  // The broader guards also have a measured portrait stance. Only change
  // their stance for a cut when the battle captured the complete outfit.
  if (!captured && freeHandUniforms.has(signature)) return false;
  if (blade === "paired-daggers" || singleGripCuts.some((grip) => grip === blade))
    return restrictedJabCuts.get(signature)?.direct.includes(blade) ?? true;
  // A whip passes above the lower barefoot guard.
  return (
    blade === "sword" ||
    blade === "katana" ||
    blade === "spear" ||
    blade === "saber" ||
    (blade === "whip" && signature.includes("|feet:"))
  );
};

const encounterUniforms = new Set([
  "female|body:body|head:head-soft|hair:hairstyle-17b4801af2|legs:loose-field-trousers|feet:boots|CHEST:robe|NECK:neck-wrap|HAND:gloves|HAND_1:jewel-staff|FACE:mask",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|CHEST:wind-robe|HEAD:hood|FACE:mask|NECKLACE:low-neck-wrap|BACK:long-field-scarf|SHOULDERS:field-shoulder-guards|HAND_1:frost-crescent-cleaver",
  "female|body:body|head:head-soft|hair:hair-short|legs:pants|feet:boots|CHEST:tunic-aad010a02b|HEAD:headwear-54ce832f68|NECKLACE:scarf|BELT:sash|HAND_1:paired-katana|HEADBAND:headband",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:fingerless-gloves|HEAD:headwear-85d99e4047|CHEST:plate|SHOULDERS:field-shoulder-guards|SHINS:legarmour|SASH:ragged-guard-sash|HAND_1:axe|HAND_2:axe*|BACK:back-polearm",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-training-trousers|feet:boots|CHEST:tide-robe|HEAD:crown|HAND_1:elemental-staff",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:panelled-field-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|FACE:mask|NECK:long-field-scarf|HAND:gloves|FOREARMS:armarmour|HAND_1:sickle|BACK:cloak",
  "male|body:shadow-body|head:shadow-head|legs:pants|feet:boots|CHEST:robe|WAIST:ragged-guard-sash|SHOULDERS:paired-serpent-pauldrons|HAND_1:katana|HEAD:hollow-sun-hood",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:watch-coif|FACE:mask|CHEST:segmented-field-vest|SASH:ragged-guard-sash|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_1:sickle",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|CHEST:close-segmented-armour|HEAD:headwear-85d99e4047|ARMS:armarmour|LEGS:legarmour|HAND:gloves|SHOULDERS:frayed-shoulder-mantle|BACK:plain-travel-cloak|HAND_1:sword",
  "female|body:body|head:head-soft|hair:hair-wavy|legs:loose-training-trousers|feet:boots|CHEST:ceremonial-wrap|ARMS:armarmour|BACK:plain-travel-cloak|HEAD:radiant-wheel|PLATE:close-segmented-armour|HAND_1:dagger|HAND_2:dagger*",
  "male|body:shadow-body|head:shadow-head|hair:hair-flowing|legs:pants|feet:footarmour|HAND:gloves|SHINS:bound-shin-guards|FOREARMS:wrapped-forearm-plates|CHEST:lapped-guard-cuirass|SHOULDERS:paired-serpent-pauldrons|HEAD:crown|FACE:ridged-guard-visor|WAIST:ragged-guard-sash|HAND_1:caged-crystal-staff|EYES:glowing-eyes",
  "male|body:body|head:head-hard|hair:hair-short|feet:boots|beard:tide-beard|HEAD:tide-aureole|HAND_1:tide-trident|CHEST:tide-robe",
  "male|body:body|head:head-soft|HEAD:watch-coif|legs:pants|feet:boots|CHEST:court-coat|HAND:gloves|NECK:neck-wrap|FACE:smooth-face-mask|HAND_1:resonance-fork",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:gloves|CHEST:plate|SHOULDERS:field-shoulder-guards|FOREARMS:armarmour|SHINS:legarmour|HEAD:headwear-6c7ff7217b|SASH:ragged-guard-sash|FACE:smooth-face-mask|HAND_1:bell-hammer",
  "male|body:shadow-body|head:shadow-head|legs:panelled-field-trousers|feet:boots|HAND:gloves|SHINS:legarmour|FOREARMS:wrapped-forearm-plates|CHEST:votive-cuirass|HEAD:chapel-helm|WAIST:ragged-guard-sash|BACK:plain-travel-cloak|HAND_1:caged-crystal-staff",
  "male|body:body|head:head-hard|hair:hair-short|CHEST:tunic-08a834ade5|legs:loose-training-trousers|feet:boots|SASH:hanging-side-sash|NECK:neck-wrap|HAND:fingerless-gloves|HAND_1:studded-war-club|SHOULDERS:left-lapped-pauldron|FACIAL_HAIR:beard-stubble",
  "male|body:body|head:head-hard|legs:trousers-bb15e97355|feet:open-toe-training-sandals|hair:hair-messy|CHEST:ragged-wrap-tunic|NECK:neck-wrap|BELT:field-sash-pouch|ARMS:cloth-wrist-wraps|HAND_1:notched-field-blade|FACE:mask",
  "male|body:body|head:head-hard|hair:hair-low-spikes|legs:panelled-field-trousers|feet:shoes-9c8907d1e0|CHEST:tunic-97a397650b|SHOULDERS:shoulders-4844969b1d|NECK:low-neck-wrap|BACK:plain-travel-cloak|HAND_1:sword-arming|beard:beard-stubble",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:hood|facialHair:beard-stubble|CHEST:edged-field-coat|MANTLE:frayed-shoulder-mantle|NECK:neck-wrap|SASH:ragged-guard-sash|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_1:notched-field-blade",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:fingerless-gloves|HEAD:headwear-71a0d74ebd|CHEST:tunic-43ca6c36b9|SHOULDERS:field-shoulder-guards|SASH:ragged-guard-sash|NECK:neck-wrap|SCARF:long-field-scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_1:cinder-sabre",
  "male|body:body|head:head-soft|hair:hair-topknot|legs:field-wrap-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|SHOULDERS:left-lapped-pauldron|FOREARMS:armarmour|NECK:long-field-scarf|HAND_1:weapon-c3921731e5",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:fingerless-gloves|HEAD:hood|FACE:mask|CHEST:cinder-mail|SHOULDERS:field-shoulder-guards|SASH:ragged-guard-sash|MANTLE:frayed-shoulder-mantle|HAND_1:cinder-sabre|BACK:back-polearm|FOREARMS:armarmour|SHINS:legarmour",
  "male|body:body|head:head-hard|hair:hair-low-spikes|legs:training-wrap-trousers|CHEST:segmented-field-vest|HEAD:rounded-hood|FACE:smooth-face-mask|feet:footarmour|LEGS:legarmour|HAND_1:leaf-spear|HANDS:fingerless-gloves|ARMS:field-armguards",
  "male|body:body|head:head-hard|hair:hairstyle-8ce97878bc|legs:pants|feet:shoes-f30e45cd9d|HEAD:scaled-guard-hood|shirt:scaled-serpent-cuirass|SHOULDERS:field-shoulder-guards|WAIST:scaled-serpent-tassets|BACK:ragged-serpent-cloak|FOREARMS:padded-forearm-plates|SHINS:rounded-knee-greaves|HAND_1:patrol-leaf-spear|HAND_2:riveted-roundshield*|NECK:low-neck-wrap|HANDS:fingerless-gloves",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:conical-travel-hat|FACE:mask|CHEST:tunic-43ca6c36b9|SHOULDERS:field-shoulder-guards|SASH:ragged-guard-sash|NECK:neck-wrap|SCARF:long-field-scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_1:patrol-leaf-spear",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:hood|FACE:mask|CHEST:tunic-43ca6c36b9|SASH:ragged-guard-sash|NECK:neck-wrap|SCARF:long-field-scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|EYES:glowing-eyes|HAND_1:leaf-spear",
  "female|body:body|head:head-soft|hair:hair-windswept|legs:pants|feet:open-toe-training-sandals|CHEST:ceremonial-wrap|HAND_1:jewel-staff",
  "female|body:body|head:head-soft|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-coat|HEAD:rounded-hood|HAND_1:leaf-spear",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-training-trousers|feet:boots|CHEST:ceremonial-wrap|HEAD:rounded-hood|BACK:plain-travel-cloak|HAND_1:elemental-staff",
  "male|body:body|head:head-hard|hair:hair-short|legs:pants|feet:boots|CHEST:leather-work-apron|HEAD:headband-tied|FACE:mask|SCARF:long-field-scarf|SHOULDERS:field-shoulder-guards|ARMS:armarmour|HAND:gloves|BELT:sash|BACK:industrial-tank-pack|HAND_1:caged-crystal-staff|HAND_2:foundry-crucible*",
  "male|body:shadow-body|head:skeletal-visage|hair:hair-flowing|legs:pants|feet:boots|CHEST:ceremonial-wrap|HEAD:blossom-wheel|HAND_1:caged-crystal-staff|SHOULDERS:field-shoulder-guards|BACK:ragged-serpent-cloak",
  "male|body:shadow-body|head:skeletal-visage|hair:hair-flowing|legs:pants|feet:boots|CHEST:ceremonial-wrap|HEAD:blossom-wheel|HAND_1:caged-crystal-staff",
  "male|body:body|head:head-hard|hair:hair-low-spikes|legs:training-wrap-trousers|CHEST:segmented-field-vest|HEAD:rounded-hood|FACE:smooth-face-mask|feet:footarmour|LEGS:legarmour|HANDS:fingerless-gloves|ARMS:field-armguards|BELT:field-sash-pouch|HAND_1:dagger|HAND_2:dagger*|SHOULDER:field-shoulder-guards",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-training-trousers|feet:boots|CHEST:single-shoulder-wrap|BELT:hanging-side-sash|SHOULDERS:field-shoulder-guards|ARMS:wrapped-forearm-plates|BACK:plain-travel-cloak|HAND_1:sword",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|CHEST:ragged-wrap-tunic|BACK:ragged-serpent-cloak|NECKLACE:low-neck-wrap|HAND_1:dagger|HAND_2:seal-card-fan*|HEAD:hood|FACE:mask",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:gloves|hair:hair-long|HEAD:hood|FACE:mask|CHEST:ragged-wrap-tunic|BACK:ragged-serpent-cloak|NECK:long-field-scarf|FOREARMS:armarmour|HAND_1:dagger",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-training-trousers|feet:boots|CHEST:open-travel-kimono|NECK:low-neck-wrap|HAND:gloves|BELT:sash|HAND_1:katana",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:panelled-field-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|NECK:long-field-scarf|HAND:gloves|FOREARMS:armarmour|BELT:sash|HAND_1:katana",
  "female|body:body|head:head-soft|hair:hairstyle-0f0698794a|legs:loose-training-trousers|feet:open-toe-training-sandals|CHEST:student-wrap-top|HEAD:hood|BACK:cloak|HAND_1:dagger|BELT:sash",
  "male|body:body|head:head-hard|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-wrap|HEAD:rounded-hood|FACE:mask|NECK:neck-wrap|HANDS:gloves|HAND_1:katana",
  "male|body:body|head:head-hard|legs:pants|feet:boots|CHEST:tunic-499b33e637|LEGS:trousers-dc67cb83f6|FEET:shoes-731f9d5ace|HAND:gloves-9c4435c2dd|SHOULDERS:shoulders-90ddb9d770|HEAD:headwear-1477253d20|FACE:hood-sack|HAND_1:great-katana|BELT:belt",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:gloves|CHEST:plate|SHOULDERS:field-shoulder-guards|FOREARMS:armarmour|SHINS:legarmour|HEAD:headwear-6c7ff7217b|BACK:ragged-serpent-cloak|SASH:ragged-guard-sash|HAND_1:sword|HAND_2:shield*|FACE:smooth-face-mask",
  "male|body:body|head:head-hard|legs:panelled-field-trousers|feet:footarmour|HAND:gloves|FACE:smooth-face-mask|HEAD:headband-tied|CHEST:plate|WAIST:ragged-guard-sash|HAND_1:great-katana",
  "male|body:body|head:head-soft|hair:hair-low-knot|legs:field-wrap-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|HEAD:headwear-67c0b038be|SHOULDERS:field-shoulder-guards|FOREARMS:armarmour|BACK:ragged-serpent-cloak|SASH:hanging-side-sash|HAND_1:katana",
  "male|body:body|head:head-hard|hair:hair-short|legs:pants|feet:boots|CHEST:tunic-aad010a02b|HEAD:hood|FACE:mask|BELT:sash|BACK:backwear-a82035900a|HAND_1:katana",
  "male|body:body|head:head-hard|hair:hairstyle-8ce97878bc|legs:pants|feet:boots|CHEST:tunic-499b33e637|LEGS:trousers-dc67cb83f6|HAND:gloves-25562ed69d|SHOULDERS:shoulders-41990342d7|FACE:facewear-17ed62eb8d|NECKLACE:neck-wrap|BELT:sash|HAND_1:dagger",
  "male|body:body|head:head-soft|hair:hair-low-knot|legs:field-wrap-trousers|feet:boots|CHEST:long-sleeved-field-wrap|HEAD:hood|FACE:mask|MANTLE:frayed-shoulder-mantle|SASH:ragged-guard-sash|HAND_1:katana",
  "male|body:body|head:head-hard|HEAD:hood|FACE:mask|CHEST:tunic-08a834ade5|legs:loose-training-trousers|SASH:hanging-side-sash|feet:boots|HAND:fingerless-gloves|NECK:long-field-scarf|SHEATH:hip-sheathed-knife|HAND_1:katana",
  ...duelistCoats.map(
    (coat) =>
      `male|body:body|head:head-soft|hair:hair-windswept|legs:field-wrap-trousers|feet:boots|CHEST:${coat}|SHOULDERS:left-lapped-pauldron|FOREARMS:armarmour|NECK:long-field-scarf|SASH:hanging-side-sash|HAND_1:katana`,
  ),
  "male|body:body|head:head-soft|hair:hair-messy|legs:field-wrap-trousers|feet:boots|CHEST:long-sleeved-field-wrap|SHOULDERS:left-lapped-pauldron|MANTLE:frayed-shoulder-mantle|NECK:long-field-scarf|HAND_1:katana",
  "male|body:body|head:head-soft|hair:hair-topknot|legs:loose-training-trousers|feet:boots|CHEST:close-segmented-armour|SHOULDERS:left-lapped-pauldron|FOREARMS:armarmour|MANTLE:frayed-shoulder-mantle|NECK:long-field-scarf|SASH:hanging-side-sash|HAND_1:sword",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:conical-travel-hat|FACE:mask|CHEST:tunic-43ca6c36b9|SASH:ragged-guard-sash|NECK:neck-wrap|SCARF:long-field-scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_1:katana",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:boots|HAND:fingerless-gloves|HEAD:hood|FACE:smooth-face-mask|CHEST:edged-field-coat|NECK:neck-wrap|SCARF:long-field-scarf|FOREARMS:wrapped-forearm-plates|SHINS:bound-shin-guards|HAND_1:dagger",
  "male|body:body|head:head-hard|legs:loose-field-trousers|feet:boots|CHEST:long-sleeved-field-wrap|HEAD:rounded-hood|FACE:mask|NECK:neck-wrap|HANDS:gloves|BACK:long-field-scarf|HAND_1:sword",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:fingerless-gloves|HEAD:headwear-85d99e4047|CHEST:close-segmented-armour|SHOULDERS:field-shoulder-guards|SHINS:legarmour|SASH:ragged-guard-sash|HAND_1:sword",
  "male|body:body|head:head-hard|legs:pants|feet:sandals|CHEST:tunic-26461ceca3|LEGS:trousers-dc67cb83f6|FEET:shoes-eee79e3fc1|HEAD:headwear-85d99e4047|NECKLACE:scarf|HAND:gloves|HAND_1:paired-katana|BELT:belt|MASK:mask",
  "male|body:body|head:head-soft|hair:hair-ponytail|legs:field-wrap-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|SHOULDERS:left-lapped-pauldron|FOREARMS:armarmour|NECK:long-field-scarf|BACK:ragged-serpent-cloak|HAND_1:katana|FACE:mask",
  "male|body:body|head:head-hard|legs:loose-training-trousers|feet:footarmour|HAND:gloves|CHEST:plate|SHOULDERS:field-shoulder-guards|FOREARMS:armarmour|SHINS:legarmour|hair:hair-windswept|FACE:smooth-face-mask|NECK:long-field-scarf|BACK:ragged-serpent-cloak|SASH:ragged-guard-sash|HAND_1:katana|HEAD:crown",
  "male|body:body|head:head-soft|hair:hair-long|legs:field-wrap-trousers|feet:boots|CHEST:segmented-field-vest|FACE:mask|HAND:gloves|FOREARMS:armarmour|NECK:long-field-scarf|HAND_1:katana",
  "male|body:shadow-body|head:shadow-head|legs:panelled-field-trousers|feet:shoes-9c8907d1e0|CHEST:sleeved-segmented-cuirass|ARMS:padded-forearm-plates|SHOULDERS:field-shoulder-guards|NECK:low-neck-wrap|HAND_1:frost-crescent-cleaver|FACE:mask|HANDS:gloves|EYES:glowing-eyes|hair:hairstyle-fc1d81d2e1|HAND_2:frost-crescent-cleaver*|WAIST:draped-field-tabard|BACK:frayed-shoulder-mantle",
  "male|body:body|head:head-hard|hair:hair-tied|legs:field-wrap-trousers|feet:open-toe-training-sandals|CHEST:ragged-wrap-tunic|HAND_1:katana|HAND:fingerless-gloves",
  "male|body:body|head:head-hard|hair:hair-low-spikes|legs:field-wrap-trousers|feet:open-toe-training-sandals|CHEST:ragged-wrap-tunic|HEAD:hood|FACE:mask|HAND_1:dagger|HAND:fingerless-gloves|NECKLACE:neck-wrap",
  "male|body:body|head:head-hard|HEAD:conical-travel-hat|CHEST:tunic-43ca6c36b9|legs:loose-training-trousers|feet:boots|NECK:neck-wrap|HAND_1:katana|BELT:ragged-guard-sash",
  "male|body:body|head:head-hard|hair:hair-low-spikes|legs:training-wrap-trousers|CHEST:segmented-field-vest|HEAD:rounded-hood|FACE:smooth-face-mask|feet:footarmour|LEGS:legarmour|HANDS:fingerless-gloves|ARMS:field-armguards|BELT:field-sash-pouch|HAND_1:katana|SHOULDER:field-shoulder-guards",
  "male|body:body|head:head-hard|feet:boots|LEGS:pants|CHEST:tunic-26461ceca3|HEAD:headwear-43568c5d3f|BELT:sash|HAND:gloves|HAND_1:katana|FACE:hood-sack|AURA:flame-aura|EYES:glowing-eyes",
  "male|body:body|head:head-hard|legs:pants|feet:boots|CHEST:water-wrap-tunic|HEAD:hood|FACE:mask|HAND:gloves|HAND_1:dagger",
  "male|body:body|head:head-soft|hair:hair-high-spikes|legs:loose-training-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|FACE:smooth-face-mask|FOREARMS:armarmour|SASH:hanging-side-sash|HAND_1:katana",
  "male|body:body|head:head-soft|hair:hair-high-spikes|legs:field-wrap-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|FACE:smooth-face-mask|SHOULDERS:left-lapped-pauldron|FOREARMS:armarmour|HAND:gloves|HAND_1:katana",
  "male|body:body|head:head-soft|hair:hair-topknot|legs:loose-training-trousers|feet:boots|CHEST:sleeved-segmented-cuirass|FACE:smooth-face-mask|FOREARMS:armarmour|HAND:gloves|SASH:hanging-side-sash|HAND_1:katana",
  ...jabUniforms,
  ...fieldUniforms,
  ...longReachUniforms,
  "male|body:shadow-body|head:shadow-head|legs:panelled-field-trousers|feet:shoes-9c8907d1e0|CHEST:sleeved-segmented-cuirass|ARMS:padded-forearm-plates|SHOULDERS:field-shoulder-guards|HEAD:rounded-hood|WAIST:draped-field-tabard|BACK:long-field-scarf|NECK:low-neck-wrap|HAND_1:streamered-leaf-spear|FACE:mask|HANDS:gloves|EYES:glowing-eyes",
]);
const fieldOpponent = (user: ReturnedUserState, blade?: PrimaryBlade) =>
  user.isAi &&
  fitsFieldUniform(encounterGuard(user) ?? "", blade, user.spriteAppearance?.npcOutfit);

const eligibleFighter = (
  user: ReturnedUserState,
  users?: readonly ReturnedUserState[],
) => {
  if (!user.isAi) return eligiblePlayer(user);
  const signature = encounterGuard(user);
  if (!signature || !encounterUniforms.has(signature)) return false;
  if (!users || !freeHandUniforms.has(signature)) return true;
  return !users.some((other) => {
    if (other.direction === user.direction || other.leftBattle || other.isAi)
      return false;
    const look = other.spriteAppearance;
    const blade = look && primaryBlade(look, "battle");
    return (
      blade &&
      (!fitsFieldUniform(signature, blade, user.spriteAppearance?.npcOutfit) ||
        (users.length !== 2 &&
          !isArmedSquadPlayer(other, users) &&
          !bladeOpponents(other, users)))
    );
  });
};

const supportsGuard = (user: ReturnedUserState) => {
  const appearance = resolveWorldActorAppearance(user);
  if (!appearance || combatFootprintRadius(user)) return false;
  if (eligiblePlayer(user)) return unarmedGuard(appearance);
  if (!guardOpponent(user)) return false;
  // Summons and changing forms can carry their owner's or predecessor's
  // equipment. Require an exact match to the arriving actor's portrait.
  const outfit = registeredGuard(user, appearance);
  if ((user.isSummon || user.risesAgain || user.transformation) && !outfit)
    return false;
  if (unarmedGuard(appearance)) return true;
  if (outfit && registeredTargets.has(outfit)) return true;
  if (appearance.layers.length > 2) return false;
  const [body, gear] = appearance.layers;
  const allowed = body?.slot === "body" ? jabTargets.get(body.profile) : undefined;
  return (
    !!allowed &&
    (gear
      ? gear.slot === "HAND_1" && allowed.includes(gear.profile)
      : allowed.length === 0)
  );
};

const playerGuard = (user: ReturnedUserState, stowed = false) => {
  const appearance = user.spriteAppearance;
  if (
    appearance &&
    eligiblePlayer(user) &&
    !combatFootprintRadius(user) &&
    hasCombatBase(appearance, stowed)
  )
    return appearance;
};

const canJoinBladeGroup = (user: ReturnedUserState) => {
  if (eligiblePlayer(user)) return true;
  if (!fieldOpponent(user)) return false;
  const look = resolveWorldActorAppearance(user);
  return !!look && !primaryBlade(look, "battle", true);
};

// A returning hook needs a clear path past both hands. An unarmed
// guard leaves room to stow the blade and draw it again after a jab.
const clearsHookGuard = (opponent?: SpriteAppearance) =>
  !!opponent && !opponent.npcOutfit && unarmedGuard(opponent);

// A second scabbard or high scarf leaves room for the returning hook
// against separated unarmed guards. Creature encounters also require a
// measured strike with the hook drawn or worn behind the primary blade.
const playerBlade = (
  user: ReturnedUserState,
  appearance: SpriteAppearance,
  users: readonly ReturnedUserState[],
): PrimaryBlade | undefined => {
  const blade = primaryBlade(appearance, "battle");
  if (!blade || !isHookCarrier(appearance)) return blade;
  if (users.length > 2) {
    // The next guard can enter while the defeated fighter remains on the field.
    const opponents = bladeOpponents(user, users);
    return opponents?.every((other) => clearsHookGuard(playerGuard(other))) &&
      opponents.length === users.length - 1
      ? blade
      : undefined;
  }
  if (users.length !== 2) return;
  const supported = users.some((other) =>
    other.isAi
      ? eligibleFighter(other) ||
        ((blade === "whip" || blade === "sickle" || blade === "hachiwara") &&
          creatureCuts.has(encounterGuard(other) ?? ""))
      : clearsHookGuard(playerGuard(other)),
  );
  return supported ? blade : undefined;
};

const supportingAlly = (user: ReturnedUserState, ally: ReturnedUserState) => {
  const cue = ally.spriteAction?.animation;
  return (
    (!cue ||
      cue === "walk" ||
      cue === "idle" ||
      cue === "combat" ||
      cue === "spellcast") &&
    combatFootprintDistance(user, ally) > 1
  );
};

// Only independent guards can share an approach. Keep the space behind
// each defender clear of other bodies through the swing and recoil.
const bladeOpponents = (
  user: ReturnedUserState,
  users: readonly ReturnedUserState[],
) => {
  if (!users.some((other) => other.userId === user.userId)) return;
  const opponents = users.filter((other) => other.direction !== user.direction);
  if (!opponents.length) return;
  if (users.length === 2) return opponents;
  if (!eligiblePlayer(user)) return;
  for (const other of users) {
    if (other.userId === user.userId) continue;
    if (other.leftBattle || !supportsGuard(other)) return;
    if (other.direction === user.direction) {
      if (!supportingAlly(user, other)) return;
    } else if (!canJoinBladeGroup(other)) return;
    if (
      opponents.some(
        (guard) => guard !== other && combatFootprintDistance(other, guard) <= 1,
      )
    )
      return;
  }
  return opponents;
};

const throwingGuard = (
  user: ReturnedUserState,
  look: SpriteAppearance,
  users: readonly ReturnedUserState[],
) =>
  bladeOpponents(user, users)?.every((guard) =>
    canUseThrowingGuard(look, guard.spriteAppearance),
  );

/** Summons outside the exchange can move without changing either player's
 * grip. Keep every actor in the guard check when a summon intervenes. */
export const liveGuardGroup = (users: readonly ReturnedUserState[]) => {
  if (users.length <= 2 || !users.some((user) => user.isSummon)) return users;
  const pair = users.filter((user) => !user.isSummon);
  const [a, b] = pair;
  if (pair.length !== 2 || !a || !b || a.direction === b.direction) return users;
  for (const player of pair) {
    if (!eligiblePlayer(player) || player.leftBattle || !stillInBattle(player))
      return users;
    const action = player.spriteAction?.animation;
    if (
      !action ||
      action === "idle" ||
      action === "combat" ||
      action === "spellcast" ||
      action === "walk"
    )
      continue;
    if (action !== "slash" && action !== "thrust" && action !== "punch") return users;
    const target = meleeTarget(player, users);
    if (!target || target.isSummon) return users;
  }
  const occupied = new Set<string>();
  for (const pet of users) {
    if (!pet.isSummon) continue;
    const action = pet.spriteAction?.animation;
    if (
      !pet.isAi ||
      (action && action !== "walk" && action !== "idle" && action !== "combat") ||
      pet.leftBattle ||
      pet.transformation ||
      pet.risesAgain ||
      combatFootprintRadius(pet) ||
      !stillInBattle(pet) ||
      !pair.some(
        (player) =>
          player.userId === pet.controllerId && player.direction === pet.direction,
      )
    )
      return users;
    const tile = `${pet.longitude},${pet.latitude}`;
    if (occupied.has(tile)) return users;
    occupied.add(tile);
    const first = combatFootprintDistance(a, pet);
    const second = combatFootprintDistance(b, pet);
    if (!first || !second || (first === 1 && second === 1)) return users;
  }
  return pair;
};

/** A summon cast can stay on the player through several other turns.
 * Recover the grip from the last distinct cue in this same duel. */
export const bladeBeforeCast = (
  caster: ReturnedUserState,
  pair: readonly ReturnedUserState[],
  previous: (steps: number) => readonly ReturnedUserState[] | undefined,
) => {
  for (let steps = 1; ; steps++) {
    const users = previous(steps);
    if (!users) return;
    const guards = liveGuardGroup(users);
    if (
      guards.length !== 2 ||
      !pair.every((player) =>
        guards.some(
          (actor) =>
            actor.userId === player.userId &&
            actor.direction === player.direction &&
            eligiblePlayer(actor) &&
            !actor.leftBattle &&
            stillInBattle(actor) &&
            (actor.spriteAppearance === player.spriteAppearance ||
              canonicalJson(actor.spriteAppearance) ===
                canonicalJson(player.spriteAppearance)),
        ),
      )
    )
      return;
    const prior = guards.find((actor) => actor.userId === caster.userId);
    if (!prior) return;
    if (prior.spriteAction?.id === caster.spriteAction?.id) continue;
    const loaded = liveFighterActions(prior, guards);
    if (loaded?.bladeTargets && loaded.cues.has("spellcast")) return loaded;
    return;
  }
};

/** Any opponent can become the target of the next jab. A friendly summon
 * cannot be targeted, so its arrival should not replace the player's rig. */
export const supportsLiveGuards = (
  users: readonly ReturnedUserState[],
  side: ReturnedUserState["direction"],
  sheathedGuards?: Set<string>,
  isDrawn?: (id: string) => boolean,
) => {
  let hasOpponent = false;
  for (const user of users) {
    if (user.direction === side || user.leftBattle) continue;
    if (!supportsGuard(user)) {
      const look = playerGuard(user, true);
      if (!sheathedGuards || !look) return false;
      if (
        !unarmedGuard(look, "stowed") &&
        !isArmedSquadPlayer(user, users) &&
        !throwingGuard(user, look, users) &&
        (!bladeOpponents(user, users) ||
          (!isDrawn?.(user.userId) && !liveBladePlan(user, look, users)))
      )
        return false;
      sheathedGuards.add(user.userId);
    }
    hasOpponent = true;
  }
  return hasOpponent;
};

// A captured opponent keeps its weapon drawn throughout a duel. Only
// a main-hand weapon also changes the player's opening guard and jab.
const encounterGrip = (
  users: readonly ReturnedUserState[],
): { drawn: boolean; carry?: SpriteAppearance } | undefined => {
  if (users.length !== 2) return;
  const [first, second] = users;
  if (
    !first ||
    !second ||
    first.direction === second.direction ||
    Boolean(first.isAi) === Boolean(second.isAi)
  )
    return;
  const player = first.isAi ? second : first;
  const enemy = first.isAi ? first : second;
  const look = playerGuard(player);
  if (!look) return;
  const main = playerBlade(player, look, users);
  const draw = main ? undefined : crossDraw(look);
  if (main === "streamered-leaf-spear" || (!main && !draw)) return;
  if (!eligibleFighter(enemy, users)) return;
  const guard = enemy.spriteAppearance;
  const reply = guard && primaryBlade(guard, "battle", true);
  if (!reply) return;
  if (main) return { drawn: true };
  // The left knife returns to its strap for a punch. Check clearance
  // against the opponent's counter with the original equipment.
  if (
    guard?.npcOutfit &&
    draw &&
    primaryBlade(draw, "battle") === "dagger" &&
    bladeGuardMode(look, reply, true, guard) === "counter"
  )
    return { drawn: false, carry: look };
};

// A kick and a downward swing each commit to one creature's stance.
// Support allies can stay on the field outside both fighters' adjacent hexes.
const isolatedTarget = (
  user: ReturnedUserState,
  users: readonly ReturnedUserState[],
  before?: readonly ReturnedUserState[],
) => {
  const target = users.find((other) => other.direction !== user.direction);
  if (!target) return;
  for (const other of users) {
    if (other.userId === user.userId || other === target) continue;
    if (
      other.direction !== user.direction ||
      other.leftBattle ||
      !stillInBattle(other) ||
      combatFootprintRadius(other) ||
      !supportingAlly(user, other) ||
      combatFootprintDistance(target, other) <= 1
    )
      return;
    // A longer walk can pass through the strike even if both endpoints
    // are clear. A snapshot only records the destination, not the route.
    const from = before?.find((actor) => actor.userId === other.userId);
    if (from && combatFootprintDistance(from, other) > 1) return;
    if (other.isSummon) {
      if (
        !other.isAi ||
        other.transformation ||
        other.risesAgain ||
        !users.some(
          (owner) =>
            owner.userId === other.controllerId &&
            owner.direction === user.direction &&
            eligiblePlayer(owner),
        )
      )
        return;
    } else if (!eligiblePlayer(other)) return;
  }
  return target;
};

const lowOpponent = (
  user: ReturnedUserState,
  users: readonly ReturnedUserState[],
  before?: readonly ReturnedUserState[],
) => {
  if (!eligiblePlayer(user) || !user.spriteAppearance || combatFootprintRadius(user))
    return;
  const target = isolatedTarget(user, users, before);
  const signature = encounterGuard(target);
  const prefix = "male|body:";
  if (!target || !signature?.startsWith(prefix)) return;
  if (user.spriteAction?.animation === "punch" && meleeTarget(user, users) !== target)
    return;
  return kickTarget(
    user.spriteAppearance,
    target.userId,
    signature.slice(prefix.length),
  );
};

/** Pair a low kick with its target's response in the current battle. */
export const liveKickPlan = (
  user: ReturnedUserState,
  users: readonly ReturnedUserState[],
): FighterPlan | undefined => {
  const kick = lowOpponent(user, users);
  if (!kick || !user.spriteAppearance) return;
  const star = starLoadout(user.spriteAppearance);
  if (supportsCue(user.spriteAction?.animation, star))
    return { cues: star ? starActions : fighterActions, kick, star };
};

/**
 * Revalidate the grip without rebuilding the rig when the opposing formation
 * changes. A replay plan can be shared across seeks.
 */
export const nextLiveFighter = (
  user: ReturnedUserState,
  plan: FighterPlan,
  users?: readonly ReturnedUserState[],
  lastCue?: string,
  before?: readonly ReturnedUserState[],
  isDrawn?: (id: string) => boolean,
): FighterPlan | undefined => {
  if (!eligibleFighter(user, users)) return;
  if (plan.bladeTargets) {
    // Once a fall starts, incoming opponents cannot change its release path.
    if (!stillInBattle(user)) return plan;
    const appearance = resolveWorldActorAppearance(withKit(user, plan));
    if (users && appearance)
      return liveBladePlan(
        user,
        plan.drawnAppearance ?? appearance,
        users,
        before,
        isDrawn,
        plan,
        lastCue,
      );
    return;
  }
  const cue = user.spriteAction?.animation;
  if (plan.cues.has("shoot") && cue === "shoot") return plan;
  if (!supportsCue(cue, plan.star)) return;
  if (plan.cues.has("shoot") && cue && needsFreeHand(cue, plan)) return;
  if (plan.kick) {
    const kick = users && lowOpponent(user, users, before);
    if (
      kick?.id !== plan.kick.id ||
      kick.profile !== plan.kick.profile ||
      kick.sandals !== plan.kick.sandals
    )
      return;
  }
  return plan;
};

/** Resolve the current fighter's action plan from the participants and prior poses. */
export const liveFighterActions = (
  user: ReturnedUserState,
  users?: readonly ReturnedUserState[],
  before?: readonly ReturnedUserState[],
  isDrawn?: (id: string) => boolean,
): FighterPlan | undefined => {
  if (!eligibleFighter(user, users)) return;
  const appearance = resolveWorldActorAppearance(user);
  if (!appearance) return;
  const cue = user.spriteAction?.animation;
  const strike = cue === "slash" || cue === "thrust";
  // A short axe can stay strapped for a punch, but a slash needs its own grip.
  if (
    strike ||
    (users && (encounterGrip(users)?.drawn || isArmedSquadPlayer(user, users))) ||
    // A scout can carry the hook flat but starts a blade exchange with it drawn.
    (user.isAi &&
      appearance.layers.some(
        ({ slot, profile }) => slot === "HAND_1" && profile === "sickle",
      ) &&
      !!primaryBlade(appearance, "battle", true)) ||
    // A lantern or compass occupies an equipment slot but stays fastened
    // through the punch. Only a registered encounter can use this carry.
    (!unarmedGuard(appearance, "attacker") && !fieldOpponent(user)) ||
    (!user.isAi && (needsKnifeMount(appearance) || drawsOverScarf(appearance)))
  ) {
    if (!users) return;
    const drawnAppearance = strike && !user.isAi ? crossDraw(appearance) : undefined;
    const drawn = liveBladePlan(
      user,
      drawnAppearance ?? appearance,
      users,
      before,
      isDrawn,
    );
    if (drawn && !user.isAi) {
      const star = starLoadout(appearance, true);
      if (star && star.profile !== "shuriken") drawn.star = star;
    }
    if (drawn && drawnAppearance) drawn.drawnAppearance = drawnAppearance;
    if (drawn || user.isAi) return drawn;
    // Keep both hands free while the weapons are on their straps. A
    // later slash requires a hand-held grip and its own timing.
    if (
      (!unarmedGuard(appearance, "stowed") &&
        !throwingGuard(user, appearance, users)) ||
      !users.some(
        (other) =>
          other.direction !== user.direction &&
          !other.leftBattle &&
          stillInBattle(other),
      )
    )
      return;
  }
  const star = starLoadout(appearance);
  if (!star && appearance.layers.some(({ slot }) => slot === "THROWN")) return;
  if (user.spriteAction?.animation === "shoot")
    return eligiblePlayer(user) && canShootBow(appearance)
      ? { cues: bowActions, star }
      : undefined;
  if (supportsCue(user.spriteAction?.animation, star))
    return { cues: star ? starActions : fighterActions, star };
};

const needsFreeHand = (cue: CharacterAnimationName, drawn: FighterPlan) =>
  (cue === "punch" || cue === "throw" || cue === "block" || cue === "spellcast") &&
  !drawn.cues.has(cue);

// An empty belt after the last throw still uses the fitted suit and holster
// selected at the opening. The actor controls visibility of the spent item.
const withKit = (user: ReturnedUserState, plan: FighterPlan) =>
  plan.star && user.spriteAppearance !== plan.star.appearance
    ? { ...user, spriteAppearance: plan.star.appearance }
    : user;

/**
 * Only change between two independently supported grips. Recheck the opponent on
 * every draw and keep a sword block in the sword hand.
 */
export const liveGripChange = (
  user: ReturnedUserState,
  current: FighterPlan,
  users: readonly ReturnedUserState[],
  before?: readonly ReturnedUserState[],
  isDrawn?: (id: string) => boolean,
): FighterPlan | undefined => {
  const cue = user.spriteAction?.animation;
  if (!cue) return;
  // An off-hand bow and a melee weapon occupy separate grips. Switch
  // directly only when the opposing fighter has a measured human guard.
  const shooting = current.cues.has("shoot");
  if (
    cue === "shoot" &&
    !current.kick &&
    !shooting &&
    (!current.bladeTargets ||
      (users.length === 2 && current.sheathedGuards?.size === 1))
  )
    return liveFighterActions(withKit(user, current), users, before, isDrawn);
  if (!current.bladeTargets && (cue === "slash" || cue === "thrust")) {
    if (shooting && users.length !== 2) return;
    const drawn = liveFighterActions(withKit(user, current), users, before, isDrawn);
    if (drawn && (drawn.sheathedGuards || (!shooting && usesCreatureCuts(drawn)))) {
      if (current.star) drawn.star = current.star;
      return drawn;
    }
  } else if (
    (current.bladeTargets || shooting) &&
    needsFreeHand(cue, current) &&
    eligiblePlayer(user)
  ) {
    const opening = liveFighterActions(
      { ...withKit(user, current), spriteAction: undefined },
      users,
      before,
      isDrawn,
    );
    if (!opening || opening.bladeTargets || !opening.cues.has(cue)) return;
    // The opposing blade may still be drawn. Its measured line must
    // also clear the spare gear when both of our hands are free.
    for (const opponent of users) {
      if (opponent.direction === user.direction || !isDrawn?.(opponent.userId))
        continue;
      const guard = resolveWorldActorAppearance(withKit(user, current));
      const attacker = resolveWorldActorAppearance(opponent);
      const blade = attacker && primaryBlade(attacker, "battle", opponent.isAi);
      if (
        !guard ||
        !blade ||
        cue === "throw" ||
        bladeGuardMode(guard, blade, opponent.isAi, attacker) !== "counter"
      )
        return;
    }
    return opening;
  }
};

/**
 * During windup the action already belongs to the new turn while the health and
 * version still belong to the previous snapshot.
 */
export const replayGrip = (
  plan: FighterPlan,
  user: ReturnedUserState,
  version: number,
) => {
  const selected = (grip?: ReplayGrip) =>
    grip &&
    (user.spriteAction
      ? grip.actions.has(user.spriteAction.id)
      : grip.idle.has(version))
      ? grip.plan
      : undefined;
  return selected(plan.offhandBow) ?? selected(plan.stowed) ?? plan;
};

const planGripChanges = (
  id: string,
  frames: readonly ReturnedBattle[],
  drawn: FighterPlan,
  free: FighterPlan,
  bow?: FighterPlan,
) => {
  const grip = (plan: FighterPlan) => ({
    plan,
    actions: new Set<string>(),
    idle: new Set<number>(),
  });
  const stowed = grip(free);
  const archery = bow && grip(bow);
  let current: typeof stowed | undefined = stowed;
  for (const frame of frames) {
    const actor = frame.usersState.find((user) => user.userId === id);
    const cue = actor?.spriteAction;
    if (cue?.animation === "slash" || cue?.animation === "thrust") current = undefined;
    else if (cue?.animation === "shoot") current = archery;
    else if (cue && needsFreeHand(cue.animation, current?.plan ?? drawn))
      current = stowed;
    if (cue) current?.actions.add(cue.id);
    else current?.idle.add(frame.version);
  }
  drawn.stowed = stowed;
  if (archery) drawn.offhandBow = archery;
};

const meleeTarget = (user: ReturnedUserState, users: readonly ReturnedUserState[]) => {
  const cue = user.spriteAction;
  if (!cue) return;
  // A finishing hit can leave its victim on the tile in the last snapshot.
  // Once a successor occupies it, only that opponent can receive the blow.
  let departed: ReturnedUserState | undefined;
  for (const target of users) {
    if (
      target.longitude !== cue.longitude ||
      target.latitude !== cue.latitude ||
      target.direction === user.direction ||
      target.hidden ||
      combatFootprintDistance(user, target) !== 1
    )
      continue;
    if (!target.leftBattle && stillInBattle(target)) return target;
    departed = target;
  }
  return departed;
};

// Playback starts from the previous occupants. A finishing hit may defeat a
// guard, but a swap or a departure to another tile has no stationary contact pose.
const stationaryTarget = (
  user: ReturnedUserState,
  frame: ReturnedBattle,
  previous?: ReturnedBattle,
) => {
  const start = previous ? windupOf(previous, user) : frame;
  const actor = start.usersState.find(({ userId }) => userId === user.userId);
  if (!actor || !stillInBattle(actor)) return;
  const guard = meleeTarget(actor, start.usersState);
  if (!guard || guard.leftBattle || !stillInBattle(guard)) return;
  const landed = frame.usersState.find(({ userId }) => userId === guard.userId);
  if (
    landed &&
    landed.longitude === guard.longitude &&
    landed.latitude === guard.latitude &&
    landed.direction === guard.direction
  )
    return guard;
};

const encounterGuard = (guard: ReturnedUserState | undefined) => {
  if (
    !guard ||
    !guardOpponent(guard) ||
    guard.isSummon ||
    guard.risesAgain ||
    guard.transformation ||
    combatFootprintRadius(guard)
  )
    return;
  const appearance = resolveWorldActorAppearance(guard);
  if (!appearance) return;
  if (
    guard.spriteAppearance?.npcOutfit &&
    !resolveNpcOutfit(guard) &&
    wornUniform(appearance) === capturedApron
  )
    return capturedApron;
  return registeredGuard(guard, appearance);
};

type PrimaryBlade = NonNullable<ReturnType<typeof primaryBlade>>;

type PerBody<T> = Partial<Record<SpriteAppearance["body"], T>>;
const creatureCuts = new Map<
  string,
  Partial<Record<PrimaryBlade, PerBody<CreatureCut>>> & {
    counter?: PerBody<
      GuardSpacing & {
        headgear?: Partial<Record<string, GuardSpacing>>;
      }
    >;
    mirrorCounter?: PerBody<GuardSpacing>;
  }
>(creatureBlades.map((row) => [row.outfit, row]));

/**
 * A creature's attacking surface and its resting guard can lie on different sides
 * of its body. The return is sampled against the armed guard's cycle.
 */
export const fittedCreatureCounter = (
  user: ReturnedUserState,
  body: SpriteAppearance["body"],
  cut: CreatureCut,
  guard: SpriteAppearance | undefined,
) => {
  const signature = encounterGuard(user);
  const target = signature && creatureCuts.get(signature);
  if (!target) return;
  const carried = carriedCounter(cut, guard);
  if (carried) return carried;
  if (needsMirrorClearance(cut, guard)) return target.mirrorCounter?.[body];
  if (cut.counter) return cut.counter;
  const step = target.counter?.[body];
  // A wide brim or horns can meet a high strike before the shoulder.
  // Turn past the obstruction while keeping the guard on its own clock.
  if (step?.headgear) {
    const head = guard?.layers.find(({ slot }) => slot === "HEAD");
    if (head && Object.hasOwn(step.headgear, head.profile))
      return step.headgear[head.profile];
  }
  return step;
};

// Spare gear can narrow the opening between a weapon and the guard's face.
// Match the most exposed profile first regardless of layer order.
const clearanceProfiles = ["glasses", "mask", "beard-long", "hair-long"] as const;

const carriedCounter = (cut: CreatureCut, guard?: SpriteAppearance) => {
  const options = cut.carriedCounter;
  if (!options || !guard) return;
  if (
    options.bow &&
    guard.layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "bow")
  )
    return options.bow;
  if (options.mirror && needsMirrorClearance(cut, guard)) return options.mirror;
  if (options.hook && isHookCarrier(guard)) return options.hook;
  const head = guard.layers.find(({ slot }) => slot === "HEAD")?.profile;
  for (const weapon of ["trident", "axe"] as const) {
    if (
      options[weapon] &&
      guard.layers.some(({ slot, profile }) => slot === "HAND_2" && profile === weapon)
    )
      return options[weapon];
  }
  if (
    options.tail &&
    guard.layers.some(
      ({ profile }) => profile === foxTailShorts || profile === foxTailSkirt,
    )
  )
    return options.tail;
  if (head === "crown" && options.crown) return options.crown;
  if (head === "helmet-horned" || head === "hood-horned") {
    const horns = options[head] ?? options.horns;
    if (horns) return horns;
  }
  for (const name of clearanceProfiles) {
    if (options[name] && guard.layers.some(({ profile }) => profile === name))
      return options[name];
  }
};

const needsMirrorClearance = (cut: CreatureCut, guard?: SpriteAppearance) =>
  cut.blockedByMirror &&
  guard?.layers.some(({ profile }) => profile === "weapon-f08fab6aa1");

const bladeSpacing = (
  signature: string,
  blade: PrimaryBlade,
  guard: SpriteAppearance,
) => {
  const { body, layers } = guard;
  const target = creatureCuts.get(signature);
  const cut = target?.[blade]?.[body];
  const blocked = cut?.blockedBy;
  // Keep the drawn grip through both turns only when the return clears
  // the guard's equipment on approach and recovery.
  if (
    (blocked && layers.some(({ profile }) => blocked.includes(profile))) ||
    (cut &&
      needsMirrorClearance(cut, guard) &&
      !target?.mirrorCounter?.[body] &&
      !carriedCounter(cut, guard))
  )
    return;
  if (cut) return cut;
  if (blade !== "sword" && blade !== "dagger") return;
  for (const group of bladeGuards[blade]) {
    if (group.outfits.includes(signature)) return group[body];
  }
};

// A downward cut seats the weapon on the thumb side throughout the
// exchange. The guard and the inward block require different clearances.
const clearsDownwardCut = ({ body, layers }: SpriteAppearance, blade: PrimaryBlade) => {
  if (body === "female" && (blade === "flail" || blade === "saber")) {
    const spare = layers.find(({ slot }) => slot === "HAND_2")?.profile;
    return (
      spare === (blade === "flail" ? "flail" : "armarmour") &&
      layers.some(
        ({ slot, profile }) => slot === "HEAD" && profile === "hood-horned",
      ) &&
      layers.some(({ slot, profile }) => slot === "LEGS" && profile === "skirt") &&
      !layers.some(
        ({ slot, profile }) =>
          (slot === "THROWN" && profile === "dagger") || profile === "bow",
      )
    );
  }
  // The cord dips without changing the grip or raising the hand.
  if (blade === "whip") return true;
  if (
    blade !== "katana" &&
    blade !== "sword" &&
    blade !== "axe" &&
    blade !== "sickle" &&
    blade !== "dagger" &&
    blade !== "paired-daggers" &&
    blade !== "fan" &&
    blade !== "hachiwara" &&
    blade !== "spear" &&
    !(
      body === "male" &&
      (blade === "club" ||
        blade === "flail" ||
        blade === "saber" ||
        blade === "trident")
    )
  )
    return false;
  // A folded hem can rest on the raised thigh. A belt knife needs the
  // opposite hip free, and a high sheath needs the hair held by a hood.
  const head = layers.find(({ slot }) => slot === "HEAD")?.profile;
  const horned = head === "helmet-horned" || head === "hood-horned";
  const foldedTail =
    body === "female" &&
    (blade === "katana" || blade === "fan") &&
    layers.some(({ profile }) => profile === foxTailSkirt) &&
    layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "katana");
  const fork =
    body === "female" &&
    blade === "katana" &&
    layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "trident");
  const tailBow =
    body === "female" &&
    blade === "dagger" &&
    layers.some(({ profile }) => profile === foxTailPants) &&
    layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "bow");
  const highGuard =
    body === "female" &&
    horned &&
    (blade === "katana" ||
      (head === "helmet-horned" &&
        blade === "fan" &&
        layers.some(
          ({ slot, profile }) => slot === "HAND_2" && profile === "katana",
        )) ||
      (head === "hood-horned" &&
        (blade === "sword" ||
          blade === "fan" ||
          blade === "sickle" ||
          blade === "spear")));
  const longBlade = body === "male" && (blade === "katana" || blade === "sword");
  const lowSwing = body === "male" && (blade === "flail" || blade === "club");
  const turnsAtKnee = body === "male" && (blade === "fan" || blade === "trident");
  const paired = body === "male" && blade === "paired-daggers";
  const shortGuard =
    body === "male" &&
    (blade === "dagger" ||
      blade === "axe" ||
      (blade === "sickle" && head === "helmet-horned"));
  const clearsHelmet =
    shortGuard ||
    highGuard ||
    longBlade ||
    lowSwing ||
    turnsAtKnee ||
    paired ||
    (body === "male" && blade === "saber");
  const legs = layers.find(({ slot }) => slot === "LEGS");
  const loosePanel =
    ((paired || longBlade) &&
      (legs?.profile === "pants" || legs?.profile === "legarmour")) ||
    (shortGuard && legs?.profile === "pants");
  // The belt knife catches the folded panel as the hip turns.
  const tuck =
    (longBlade ||
      turnsAtKnee ||
      (lowSwing &&
        !layers.some(
          ({ slot, profile }) => slot === "THROWN" && profile === "dagger",
        ))) &&
    (legs?.profile === "pants" || (blade === "flail" && !legs));
  if (
    layers.some(
      ({ profile, slot }) =>
        (profile === "skirt" &&
          !highGuard &&
          !(body === "male" && blade === "katana" && legs?.profile === "skirt") &&
          (slot !== "WAIST" || (!tuck && !loosePanel))) ||
        (profile === foxTailSkirt && !foldedTail) ||
        (profile === "helmet-horned" && !clearsHelmet) ||
        (profile === "hood-horned" &&
          !highGuard &&
          blade !== "fan" &&
          (!longBlade || blade !== "katana")),
    )
  )
    return false;
  // The short blade passes behind the head during the cast. The tail
  // on the shorter wrap folds below the guard on the fall.
  if (
    (blade === "dagger" || blade === "paired-daggers") &&
    layers.some(
      ({ profile }) =>
        (profile === foxTailShorts && (body !== "female" || blade !== "dagger")) ||
        (!shortGuard && profile === "hairstyle-8ce97878bc"),
    )
  )
    return false;
  if (body === "male" || highGuard || foldedTail || fork) return true;
  // Only the back strap keeps a spare bow above the leading thigh.
  const backBow =
    tailBow ||
    blade === "hachiwara" ||
    blade === "katana" ||
    blade === "sword" ||
    blade === "paired-daggers";
  if (
    layers.some(
      ({ slot, profile }) =>
        (profile === "bow" && !(backBow && slot === "HAND_2")) ||
        (slot === "THROWN" && profile === "dagger"),
    )
  )
    return false;
  // The left sheath swings past loose hair on a fall. A wide hat tucks it away.
  return (
    !layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "katana") ||
    !layers.some(({ profile }) => profile === "hair-long") ||
    layers.some(({ profile }) => profile === "wide-hat") ||
    (blade === "sword" && head === "crown") ||
    (blade === "fan" && layers.some(({ profile }) => profile === "hood-horned"))
  );
};

const bladeActions = (blade: PrimaryBlade, downward = false, armedGuard = false) => {
  const cues = new Set<CharacterAnimationName>(["slash", "hurt", "die"]);
  if (armedGuard) {
    cues.add("punch");
    cues.add("block");
  }
  if (blade === "dagger") cues.add("thrust");
  else if (
    !downward &&
    !isOutsideSwing(blade) &&
    blade !== "axe" &&
    blade !== "spear" &&
    blade !== "paired-daggers" &&
    blade !== "fan" &&
    blade !== "whip" &&
    blade !== "sickle"
  )
    cues.add("block");
  if (blade !== "streamered-leaf-spear") cues.add("spellcast");
  return cues;
};

// The hook draws across the collar before the first move.
const drawsOverScarf = (appearance: SpriteAppearance, blade?: PrimaryBlade) =>
  appearance.layers.some(({ profile }) => profile === "scarf") &&
  (blade ?? primaryBlade(appearance, "battle")) === "hachiwara";

// A knife on a shoulder or a drawn kit's holster has no free-hand throw.
const needsKnifeMount = (appearance: SpriteAppearance) =>
  appearance.body === "female" &&
  appearance.layers.some(
    (layer) =>
      layer.slot === "HAND_1" &&
      (layer.profile === "katana" || layer.profile === "whip"),
  ) &&
  appearance.layers.some(
    (layer) => layer.slot === "THROWN" && layer.profile === "dagger",
  ) &&
  !canBeltDagger(appearance);

const drawsOverTail = (look: SpriteAppearance, blade: PrimaryBlade) =>
  look.layers.some(
    ({ profile }) =>
      profile === foxTailSkirt || (blade === "katana" && profile === foxTailPants),
  );

// The tail leaves no room for a second sheath. If the whip and its spare
// also block that opening cut, both fighters need their drawn guard.
const opensWithWhip = (guard: SpriteAppearance, attacker: SpriteAppearance) => {
  if (guard.body !== "male" || primaryBlade(guard, "battle") !== "whip") return false;
  const cut = primaryBlade(attacker, "battle");
  // The lower katana sweep can catch a spare before reaching the guard.
  return (
    (cut === "fan" || (cut === "katana" && attacker.body === "male")) &&
    drawsOverTail(attacker, cut) &&
    !bladeGuardMode(guard, cut, false, attacker)
  );
};

// The throwing mounts can keep a pair of grips clear of a returning fist.
// An opposing blade still needs the separate drawn or sheathed guard check.
const canUseThrowingGuard = (look: SpriteAppearance, opponent?: SpriteAppearance) => {
  const { layers, body } = look;
  if (
    !opponent ||
    !unarmedGuard(opponent) ||
    !layers.some((p) => p.slot === "THROWN" && p.profile === kunaiProfile) ||
    !unarmedGuard(look, "volley")
  )
    return false;
  const main = layers.find((p) => p.slot === "HAND_1")?.profile;
  const spare = layers.find((p) => p.slot === "HAND_2")?.profile;
  const chest = layers.find((p) => p.slot === "CHEST")?.profile;
  if (body === "female") {
    if (main === "dagger" && spare === "bow")
      return layers.some((p) => p.profile === foxTailPants);
    if (chest === foxTailShorts) return main === "dagger" && spare === "dagger";
    if (chest !== "leather") return false;
    if (main === "sword") return spare === "trident";
    return (
      (main === "fan" || main === "katana") &&
      spare === "katana" &&
      layers.some((p) => p.profile === foxTailSkirt)
    );
  }
  if (spare !== "katana") return false;
  if (main === "club" || main === "sword") return chest === "leather";
  return (
    main === "katana" &&
    chest === "plate" &&
    layers.some((p) => p.profile === foxTailPants)
  );
};

// A loose collar, hood band or crossed pole can fail the free-handed
// guard even when the grip clears the same outfit. Keep the throwing
// hand available when the player starts with a projectile.
const canWaitForDraw = (
  appearance: SpriteAppearance,
  blade: PrimaryBlade,
  opponent?: SpriteAppearance,
) => {
  // Drawing from the recoil pose sweeps the knife through the cheek.
  if (
    blade === "dagger" &&
    opponent &&
    primaryBlade(opponent, "battle") === "katana" &&
    katanaUnderHelmet(opponent, appearance)
  )
    return false;
  if (
    drawsOverScarf(appearance, blade) &&
    !(isHookCarrier(appearance) && clearsHookGuard(opponent))
  )
    return false;
  if (canUseThrowingGuard(appearance, opponent)) return true;
  if (blade === "club" || !unarmedGuard(appearance, "stowed")) return false;
  const { body, layers } = appearance;
  if (
    drawsOverTail(appearance, blade) ||
    (blade === "fan" &&
      layers.some((p) => p.profile === "bow") &&
      layers.some((p) => p.slot === "HAND_2" && p.profile === "whip"))
  )
    return false;
  if (needsKnifeMount(appearance)) return false;
  // The sheathed dagger catches the loose locks. The tall sword grip
  // needs room beside a brim or a crossed bow even with a throwing belt.
  if (
    (blade === "dagger" &&
      body === "female" &&
      layers.some((p) => p.profile === "hairstyle-1cfcf00a94")) ||
    (blade === "sword" &&
      body === "male" &&
      layers.some((p) => p.profile === "wide-hat") &&
      layers.some((p) => p.profile === "leather")) ||
    (blade === "sword" &&
      body === "female" &&
      layers.some((p) => p.profile === "bow") &&
      layers.some((p) => p.profile === "kitsune-armor") &&
      !canShootBow(appearance))
  )
    return false;
  if (layers.some(({ slot }) => slot === "THROWN")) return true;
  const incoming = opponent && primaryBlade(opponent, "battle");
  if (incoming && !bladeGuardMode(appearance, incoming, false, opponent)) return false;
  return !layers.some(
    ({ slot, profile }) =>
      (body === "female" && profile === "scarf") ||
      (blade === "sword" && profile === "sash") ||
      (blade === "spear" && slot === "HAND_2" && profile === "fan") ||
      (profile === "hood-horned" && layers.some((item) => item.profile === "crown")),
  );
};

// A single player can keep a drawn weapon when the opposing line uses
// captured NPC grips. Each unarmed guard must fit the player's own cut.
const isArmedSquadPlayer = (
  user: ReturnedUserState,
  users: readonly ReturnedUserState[],
) => {
  if (users.length <= 2 || !eligiblePlayer(user)) return false;
  const look = playerGuard(user);
  const blade = look && playerBlade(user, look, users);
  if (!blade || blade === "streamered-leaf-spear") return false;
  let opposed = false;
  for (const other of users) {
    if (other.userId === user.userId || other.leftBattle) continue;
    if (!other.isAi) return false;
    if (other.direction === user.direction) continue;
    const signature = encounterGuard(other);
    if (!signature || !encounterUniforms.has(signature)) return false;
    if (
      other.spriteAppearance?.npcOutfit &&
      primaryBlade(other.spriteAppearance, "battle", true)
    )
      opposed = true;
    else if (!fitsFieldUniform(signature, blade, other.spriteAppearance?.npcOutfit))
      return false;
  }
  return opposed;
};

// Squad weapons stay drawn as the target changes. Plan the whole
// opposing line up front so two armed guards can load each other's grips.
const squadBladePlan = (
  actor: ReturnedUserState,
  users: readonly ReturnedUserState[],
  blade: PrimaryBlade,
  previous?: FighterPlan,
): FighterPlan | undefined => {
  if (
    actor.isAi
      ? !actor.spriteAppearance?.npcOutfit
      : !previous && !isArmedSquadPlayer(actor, users)
  )
    return;
  const targets = previous?.bladeTargets;
  let guards: Map<string, BladeTarget> | undefined;
  for (const other of users) {
    if (other.direction === actor.direction || other.leftBattle) continue;
    if (targets?.has(other.userId)) continue;
    if (targets || !eligibleFighter(other, users)) return;
    if (other.isAi) {
      if (!other.spriteAppearance?.npcOutfit && !fieldOpponent(other, blade)) return;
    } else {
      const look = playerGuard(other, true);
      if (!look || (!unarmedGuard(look) && !isArmedSquadPlayer(other, users))) return;
    }
    guards ??= new Map();
    guards.set(other.userId, "fitted");
  }
  if (!guards) return previous;
  return {
    squad: true,
    cues: bladeActions(blade),
    bladeTargets: guards,
    sheathedGuards: new Set(guards.keys()),
  };
};

// An explicit item strike can use the sole weapon on the left strap.
// The recorded strike uses the right hand. Keep the actual slot for
// equipment, basic punches, throws and any subsequent return to guard.
const crossDraw = (appearance: SpriteAppearance): SpriteAppearance | undefined => {
  const { layers } = appearance;
  if (layers.some(({ slot }) => slot === "HAND_1")) return;
  const [weapon, extra] = layers.filter(({ slot }) => slot === "HAND_2");
  if (!weapon?.mirror || extra) return;
  return {
    ...appearance,
    layers: layers.map((layer) =>
      layer === weapon ? { ...layer, slot: "HAND_1", mirror: false } : layer,
    ),
  };
};

// These right-hand grips leave the lead fist free when a second weapon,
// bracer or sash prevents returning to the strap.
const jabGrips: Record<SpriteAppearance["body"], readonly PrimaryBlade[]> = {
  female: ["sword", "katana", "dagger", "whip", "spear"],
  male: ["sword", "katana", "axe", "club", "fan", "flail", "spear", "trident", "whip"],
};

const drawnJabTarget = (
  id: string,
  appearance: SpriteAppearance,
  blade: PrimaryBlade,
  users: readonly ReturnedUserState[],
) => {
  if (
    users.length !== 2 ||
    !jabGrips[appearance.body].includes(blade) ||
    !appearance.layers.some(
      ({ slot, profile }) =>
        slot === "HAND_2" ||
        (blade === "sword" && slot === "WAIST" && profile === "sash"),
    ) ||
    (unarmedGuard(appearance, "attacker") && !needsKnifeMount(appearance))
  )
    return;
  const other = users.find((user) => user.userId !== id);
  const target = other && playerGuard(other);
  if (target && unarmedGuard(target) && !canWaitForDraw(appearance, blade, target))
    return other;
};

// A live player can take a hit or fall before their first turn. Prepare the
// complete grip up front and require measured contact with every opposing rig.
const liveBladePlan = (
  user: ReturnedUserState,
  appearance: SpriteAppearance,
  users: readonly ReturnedUserState[],
  before?: readonly ReturnedUserState[],
  isDrawn?: (id: string) => boolean,
  previous?: FighterPlan,
  lastCue?: string,
): FighterPlan | undefined => {
  const cue = user.spriteAction?.animation;
  const blade = user.isAi
    ? primaryBlade(appearance, "battle", true)
    : playerBlade(user, appearance, users);
  if (
    !blade ||
    combatFootprintRadius(user) ||
    (!user.isAi && blade === "streamered-leaf-spear")
  )
    return;
  const armedGuard =
    !user.isAi &&
    (!previous || previous.armedGuard) &&
    !!drawnJabTarget(user.userId, appearance, blade, users);
  if (previous?.armedGuard && !armedGuard && (cue === "punch" || cue === "block"))
    return;
  const cues = previous?.cues ?? bladeActions(blade, false, armedGuard);
  if (cue && cue !== "walk" && cue !== "idle" && cue !== "combat" && !cues.has(cue))
    return;
  const targets = previous?.bladeTargets;
  const fresh =
    user.spriteAction?.id !== lastCue && (cue === "slash" || cue === "thrust");
  const struck = fresh ? meleeTarget(user, users) : undefined;
  if (
    previous?.squad ||
    (!previous && users.length > 2 && (user.isAi || isArmedSquadPlayer(user, users)))
  ) {
    // A snapshot restored mid-fight can still name an old target tile.
    if (
      fresh &&
      (before || previous) &&
      (!struck || (before && meleeTarget(user, before)?.userId !== struck.userId))
    )
      return;
    return squadBladePlan(user, users, blade, previous);
  }
  if (fresh && !struck) return;
  // A two-weapon outfit can fit with one weapon in hand but clash when
  // both hang from the back. Start those duels in the measured grip.
  const opponents = bladeOpponents(user, users);
  const grip = opponents && encounterGrip(users);
  const fitted =
    opponents &&
    (grip ||
      opponents.every(
        (other) => !other.isAi || (!user.isAi && fieldOpponent(other, blade)),
      ));
  if (previous?.sheathedGuards && !fitted) return;
  if (opponents && fitted) {
    if (targets && !previous?.sheathedGuards) return;
    // If the first draw and the knockout arrive together, the previous
    // snapshot must still identify the living occupant of that hex.
    if (struck && before && (opponents.length > 1 || !stillInBattle(struck))) {
      const prior = meleeTarget(user, before);
      if (
        !prior ||
        prior.userId !== struck.userId ||
        prior.leftBattle ||
        !stillInBattle(prior) ||
        canonicalJson(resolveWorldActorAppearance(prior)) !==
          canonicalJson(resolveWorldActorAppearance(struck))
      )
        return;
    }
    for (const opponent of opponents) {
      const uniform = !user.isAi && opponent.isAi;
      const look = uniform
        ? resolveWorldActorAppearance(opponent)
        : playerGuard(opponent);
      if (!look) return;
      const paired =
        !user.spriteAction &&
        !opponent.spriteAction &&
        !user.isAi &&
        !opponent.isAi &&
        (opensWithWhip(appearance, look) || opensWithWhip(look, appearance));
      if (
        (!targets &&
          !fresh &&
          !grip?.drawn &&
          !paired &&
          !user.isAi &&
          canWaitForDraw(appearance, blade, look)) ||
        opponent.leftBattle ||
        (!stillInBattle(opponent) &&
          !targets?.has(opponent.userId) &&
          !(before && struck === opponent))
      )
        return;
      const counter = opponent.spriteAction;
      const cut = counter?.animation === "slash" || counter?.animation === "thrust";
      // A blade stays in hand through walks and blocks. Before the first
      // counter, the opposing weapon must also clear the swing on its strap.
      const returning = user.isAi && grip?.carry && counter?.animation === "punch";
      const drawn =
        grip?.drawn || paired || cut || (!returning && isDrawn?.(opponent.userId));
      const mode = drawn
        ? "drawn"
        : uniform
          ? "counter"
          : bladeGuardMode(look, blade, user.isAi, appearance);
      if (!mode) return;
      const armed = mode !== "counter";
      if (armed && !grip && !supportsBladeDuel(appearance, look)) return;
      if (cut) {
        if (
          counter.animation === "thrust" &&
          !(grip?.carry && user.isAi) &&
          primaryBlade(look, "battle", opponent.isAi) !== "dagger"
        )
          return;
      } else if (
        (counter?.animation === "shoot"
          ? opponent.isAi || !canShootBow(look)
          : !supportsCue(counter?.animation, undefined)) ||
        (armed && counter?.animation === "punch") ||
        (armed && counter?.animation === "spellcast" && !drawn)
      )
        return;
      // A previous cut can stay on the snapshot after its target walks.
      // Two fresh cuts need separate contact frames.
      if (cut || counter?.animation === "punch") {
        const repeated = before?.some(
          (prior) =>
            prior.userId === opponent.userId && prior.spriteAction?.id === counter.id,
        );
        if (
          !repeated &&
          ((cut && fresh) || meleeTarget(opponent, users)?.userId !== user.userId)
        )
          return;
      }
    }
    if (
      targets?.size === opponents.length &&
      opponents.every((other) => targets.has(other.userId))
    )
      return previous;
    const guards = new Set(opponents.map((guard) => guard.userId));
    return {
      ...previous,
      ...(armedGuard && { armedGuard }),
      cues,
      bladeTargets: new Map([...guards].map((id) => [id, "fitted" as const])),
      sheathedGuards: guards,
    };
  }
  let downward = false;
  const incoming = targets ? undefined : new Map<string, BladeTarget>();
  for (const target of users) {
    if (target.direction === user.direction) continue;
    const fallen = target.leftBattle || !stillInBattle(target);
    if (fallen && target !== struck) continue;
    const outfit = encounterGuard(target);
    const reach = outfit && bladeSpacing(outfit, blade, appearance);
    if (!reach || (targets && targets.get(target.userId) !== reach)) return;
    // A first draw and a knockout can arrive together. A reconnect
    // without the living guard has no pose to match against the cut.
    if (fallen && !targets && (!before || typeof reach !== "object")) return;
    if (typeof reach === "object") {
      if (user.isAi) return;
      if (reach.downward) {
        if (
          isolatedTarget(user, users, before) !== target ||
          cue === "block" ||
          !clearsDownwardCut(appearance, blade)
        )
          return;
        downward = true;
      }
      if (target === struck && before) {
        const previousGuard = meleeTarget(user, before);
        if (
          !previousGuard ||
          previousGuard.userId !== target.userId ||
          previousGuard.leftBattle ||
          !stillInBattle(previousGuard) ||
          previousGuard.direction !== target.direction ||
          encounterGuard(previousGuard) !== outfit
        )
          return;
      }
    }
    incoming?.set(target.userId, reach);
  }
  if (previous) return previous;
  if (incoming?.size) {
    if (downward)
      return { bladeTargets: incoming, cues: bladeActions(blade, true), downward };
    return { bladeTargets: incoming, cues };
  }
};

/** Check whether the attack plan needs a creature-specific strike. */
export const usesCreatureCuts = (plan?: FighterPlan) => {
  if (!plan?.bladeTargets?.size) return false;
  for (const cut of plan.bladeTargets.values())
    if (typeof cut !== "object") return false;
  return true;
};

/**
 * A blade can reach a creature outside the arc of a jab. Only start this exchange
 * with a measured cut against every opponent.
 */
export const liveCreatureBladePlan = (
  user: ReturnedUserState,
  users: readonly ReturnedUserState[],
) => {
  if (!eligiblePlayer(user) || !user.spriteAppearance) return;
  const plan = liveBladePlan(user, user.spriteAppearance, users);
  if (usesCreatureCuts(plan)) return plan;
};

// An encounter can keep its own stance. Match the entire outfit throughout
// the replay, since a seek can load the fighter before the first attack.
const encounterBladeDistance = (
  frames: readonly ReturnedBattle[],
  id: string,
  blade: PrimaryBlade,
  appearance: SpriteAppearance,
) => {
  let signature: string | undefined;
  let captured = true;
  for (const frame of frames) {
    const guard = frame.usersState.find(({ userId }) => userId === id);
    if (!guard && !signature) continue;
    if (!signature && frame !== frames[0] && (!guard || !canJoinBladeGroup(guard)))
      return;
    const outfit = encounterGuard(guard);
    if (!outfit || (signature && signature !== outfit)) return;
    signature = outfit;
    if (!guard?.spriteAppearance?.npcOutfit) captured = false;
  }
  if (!signature) return;
  if (fitsFieldUniform(signature, blade, captured)) return "fitted" as const;
  return bladeSpacing(signature, blade, appearance);
};

/** Plan each fighter once so seeking across a hit or defeat keeps the same skeleton. */
export const replayFighterActions = (
  frames: readonly ReturnedBattle[],
  entries: readonly { replay?: BattleReplayRecord | null }[] = [],
): ReplayFighters => {
  const opening = frames[0];
  if (!opening) return new Map();
  const candidates = new Map<
    string,
    {
      appearance: SpriteAppearance;
      star?: FighterPlan["star"];
      spent?: boolean;
      kick?: KickTarget;
      blade?: PrimaryBlade;
      drawnAppearance?: SpriteAppearance;
      guards?: Map<string, BladeTarget>;
      sheathedGuards?: Set<string>;
      encounter: boolean;
      uniform: boolean;
      damaged: boolean;
      health: number;
      nextFrame: number;
      previous?: ReturnedUserState;
      moved?: boolean;
      lastCue?: string;
      cues: Set<CharacterAnimationName>;
    }
  >();
  // The target may fall before its first turn. Equip both grips at
  // the opening so a seek cannot change the guard or death animation.
  const grip = encounterGrip(opening.usersState);
  const duel = grip?.drawn;
  const squadPlayer = opening.usersState.find((user) =>
    isArmedSquadPlayer(user, opening.usersState),
  )?.userId;
  const seen = new Set<string>();
  for (const [index, frame] of frames.entries()) {
    if (frame.id !== opening.id) return new Map();
    for (const user of frame.usersState) {
      const { userId, curHealth } = user;
      if (seen.has(userId)) continue;
      seen.add(userId);
      // A late guard needs a clean arrival before its first windup.
      // Never re-enter a removed, disguised or transformed actor.
      if (
        index &&
        (duel ||
          user.spriteAction ||
          !canJoinBladeGroup(user) ||
          !frame.usersState.some(
            (other) => other.direction !== user.direction && stillInBattle(other),
          ))
      )
        continue;
      const rival =
        duel || (grip && user.isAi)
          ? opening.usersState.find((other) => other.userId !== userId)
          : undefined;
      const spriteAppearance = resolveWorldActorAppearance(user);
      if (curHealth > 0 && spriteAppearance && hasFittedBody(spriteAppearance))
        candidates.set(userId, {
          encounter: user.isAi,
          uniform: fieldOpponent(user),
          appearance: spriteAppearance,
          star: starLoadout(spriteAppearance, true),
          blade: user.isAi
            ? primaryBlade(spriteAppearance, "battle", true)
            : playerBlade(user, spriteAppearance, frame.usersState),
          health: curHealth,
          damaged: false,
          nextFrame: index,
          guards: rival ? new Map([[rival.userId, "fitted"]]) : undefined,
          cues: new Set(rival ? ["slash"] : []),
        });
    }
  }
  // A heal can hide a hit in the frame total. Playback still presents each
  // logged impact. Older recordings only have the net health change.
  for (const { replay } of entries) {
    if (replay?.kind !== "step" || !replay.hits) continue;
    for (const hit of replay.hits) {
      const candidate = candidates.get(hit.userId);
      if (candidate && Math.round(hit.amount) < 0) candidate.damaged = true;
    }
  }
  const jabDefenders = new Set<string>();
  // Two fresh attacks on the same snapshot do not have separate contact frames.
  let simultaneousStrikes = false;
  for (const [index, frame] of frames.entries()) {
    let striking = false;
    for (const user of frame.usersState) {
      if (user.transformation) candidates.delete(user.transformation.fromUserId);
      const candidate = candidates.get(user.userId);
      if (!candidate) continue;
      const cue = user.spriteAction?.animation;
      const strike = cue === "slash" || cue === "thrust";
      const appearance = resolveWorldActorAppearance(user);
      const current =
        appearance === candidate.appearance ? undefined : canonicalJson(appearance);
      const changed =
        appearance !== candidate.appearance &&
        current !== canonicalJson(candidate.appearance);
      const spent = changed && !!candidate.star && current === candidate.star.spent;
      if (
        candidate.nextFrame !== index ||
        candidate.encounter !== user.isAi ||
        !eligibleFighter(user, frame.usersState) ||
        (candidate.cues.has("die") && user.curHealth > 0) ||
        (cue === "shoot"
          ? !eligiblePlayer(user) || !canShootBow(candidate.appearance)
          : !strike && !supportsCue(cue, candidate.star)) ||
        (changed && !spent) ||
        !keepsStarLoadout(
          user,
          spent,
          candidate.spent,
          candidate.lastCue,
          candidate.star,
        )
      ) {
        candidates.delete(user.userId);
        continue;
      }
      if ((strike || cue === "punch") && candidate.lastCue !== user.spriteAction?.id) {
        const target = strike
          ? stationaryTarget(user, frame, frames[index - 1])
          : meleeTarget(user, frame.usersState);
        if (!target) {
          candidates.delete(user.userId);
          continue;
        }
        if (!strike && !target.leftBattle) jabDefenders.add(target.userId);
        if (!strike && !supportsGuard(target)) {
          const kick = lowOpponent(user, frame.usersState);
          if (
            kick &&
            stationaryTarget(user, frame, frames[index - 1])?.userId === kick.id
          ) {
            candidate.kick = kick;
          } else if (playerGuard(target, true)) {
            candidate.sheathedGuards ??= new Set();
            candidate.sheathedGuards.add(target.userId);
          } else {
            candidates.delete(user.userId);
            continue;
          }
        }
        if (strike) {
          simultaneousStrikes ||= striking;
          striking = true;
          if (!candidate.blade && !candidate.encounter) {
            const drawn = crossDraw(candidate.appearance);
            if (drawn) {
              candidate.drawnAppearance = drawn;
              candidate.blade = playerBlade(user, drawn, frame.usersState);
            }
          }
          if (!candidate.blade || (cue === "thrust" && candidate.blade !== "dagger")) {
            candidates.delete(user.userId);
            continue;
          }
          if (
            !(
              (candidate.encounter || user.userId === squadPlayer) &&
              opening.usersState.length > 2
            ) &&
            !candidate.guards?.has(target.userId)
          ) {
            candidate.guards ??= new Map();
            const distance =
              grip?.carry && candidate.drawnAppearance && target.isAi
                ? "fitted"
                : target.isAi
                  ? encounterBladeDistance(
                      frames,
                      target.userId,
                      candidate.blade,
                      candidate.appearance,
                    )
                  : playerGuard(target)
                    ? "fitted"
                    : undefined;
            if (!distance || (candidate.encounter && typeof distance === "object")) {
              candidates.delete(user.userId);
              continue;
            }
            candidate.guards.set(target.userId, distance);
          }
        }
      }
      const previous = candidate.previous;
      if (
        previous &&
        (previous.longitude !== user.longitude || previous.latitude !== user.latitude)
      )
        candidate.moved = true;
      candidate.previous = user;
      candidate.damaged ||= user.curHealth < candidate.health;
      candidate.health = user.curHealth;
      candidate.spent = spent;
      candidate.nextFrame++;
      candidate.lastCue = user.spriteAction?.id;
      if (
        strike ||
        cue === "shoot" ||
        cue === "punch" ||
        cue === "block" ||
        cue === "spellcast" ||
        cue === "throw"
      )
        candidate.cues.add(cue);
      if (user.curHealth <= 0) candidate.cues.add("die");
    }
  }
  // Finish comparing snapshots against the original equipment before
  // checking reach and clearance with the weapon in the striking hand.
  for (const candidate of candidates.values())
    if (candidate.drawnAppearance) candidate.appearance = candidate.drawnAppearance;

  // A replay can end before the defender counters. Match the live
  // opening grip if the incoming cut would hit a strapped weapon.
  if (opening.usersState.length === 2) {
    for (const [id, attacker] of candidates) {
      if (attacker.encounter || !attacker.guards) continue;
      for (const [target, distance] of attacker.guards) {
        const defender = candidates.get(target);
        if (
          distance === "fitted" &&
          defender?.blade &&
          !defender.encounter &&
          !defender.guards &&
          !canWaitForDraw(defender.appearance, defender.blade, attacker.appearance) &&
          supportsBladeDuel(attacker.appearance, defender.appearance)
        ) {
          defender.guards = new Map([[id, "fitted"]]);
          defender.cues.add("slash");
        }
      }
    }
  }
  const fighters = new Map<string, FighterPlan>();
  for (const [id, candidate] of candidates) {
    const { cues, nextFrame, star, blade, damaged } = candidate;
    // The guard can fall before its first turn. Keep the drawn weapon
    // and its release even if there is no recorded slash to plan from.
    if (!candidate.encounter && blade === "streamered-leaf-spear") continue;
    if (
      (candidate.encounter || id === squadPlayer) &&
      blade &&
      opening.usersState.length > 2
    ) {
      const actor = opening.usersState.find((user) => user.userId === id);
      if (!actor || simultaneousStrikes || nextFrame !== frames.length) continue;
      const plan = squadBladePlan(actor, opening.usersState, blade);
      if (
        plan &&
        [...cues].every((cue) => plan.cues.has(cue)) &&
        frames.every(({ usersState }) =>
          usersState.every(
            (other) =>
              other.direction === actor.direction ||
              other.leftBattle ||
              plan.bladeTargets?.has(other.userId),
          ),
        )
      )
        fighters.set(id, plan);
      continue;
    }
    if (candidate.encounter && blade && !duel) {
      const other = opening.usersState.find((user) => user.userId !== id);
      const look = other && playerGuard(other);
      if (
        !other ||
        !look ||
        bladeGuardMode(look, blade, true, candidate.appearance) !== "counter" ||
        !frames.every(
          (frame) =>
            frame.usersState.length === 2 &&
            frame.usersState[0]?.direction !== frame.usersState[1]?.direction,
        )
      )
        continue;
      candidate.guards ??= new Map([[other.userId, "fitted"]]);
      cues.add("slash");
    }
    const jabGuard =
      !candidate.encounter &&
      blade &&
      (cues.has("punch") || cues.has("block")) &&
      drawnJabTarget(id, candidate.appearance, blade, opening.usersState);
    if (jabGuard) {
      if (
        !frames.every(
          ({ usersState }) =>
            usersState.length === 2 &&
            usersState.some((user) => user.userId === jabGuard.userId),
        )
      )
        continue;
      candidate.guards ??= new Map([[jabGuard.userId, "fitted"]]);
      cues.add("slash");
    }
    const guards = candidate.guards;
    const downward =
      guards &&
      [...guards.values()].some((entry) => typeof entry === "object" && entry.downward);
    if (
      downward &&
      (!blade ||
        !clearsDownwardCut(candidate.appearance, blade) ||
        !frames.every(({ usersState }, index) => {
          const striker = usersState.find((user) => user.userId === id);
          const target =
            striker &&
            isolatedTarget(striker, usersState, frames[index - 1]?.usersState);
          return target && guards.has(target.userId);
        }))
    )
      continue;
    // A defender can spend the entire recording guarding before the next turn.
    if (nextFrame !== frames.length) continue;
    if (
      !cues.size &&
      !candidate.encounter &&
      !(candidate.moved && unarmedGuard(candidate.appearance))
    )
      continue;
    // The opposing formation can change even on a frame without a counter.
    if (
      guards &&
      [...guards.values()].includes("fitted") &&
      !frames.every(({ usersState }) => {
        if (usersState.length <= 2) return true;
        const striker = usersState.find((user) => user.userId === id);
        return !striker || !!bladeOpponents(striker, usersState);
      })
    )
      continue;
    const throws = cues.has("throw");
    let free: FighterPlan | undefined;
    const shoots = cues.has("shoot");
    if (shoots && candidate.kick) continue;
    const mixedBow = shoots && guards;
    if (mixedBow) {
      if (
        opening.usersState.length !== 2 ||
        mixedBow.size !== 1 ||
        mixedBow.values().next().value !== "fitted"
      )
        continue;
      cues.delete("shoot");
    }
    if (shoots || cues.has("slash") || cues.has("thrust")) {
      const supported =
        shoots && !mixedBow
          ? bowActions
          : guards && blade
            ? bladeActions(blade, downward, !!jabGuard)
            : undefined;
      if (!supported) continue;
      const handChanges = [...cues].filter((cue) => !supported.has(cue));
      // Even a recording that ends on the first knife cut opens with
      // the weapon on the left strap.
      if (
        mixedBow ||
        handChanges.length ||
        (grip?.carry && candidate.drawnAppearance)
      ) {
        const actor = opening.usersState.find((user) => user.userId === id);
        if (!actor || !eligiblePlayer(actor)) continue;
        if (downward && !supportsLiveGuards(opening.usersState, actor.direction))
          continue;
        free = liveFighterActions(
          { ...actor, spriteAction: undefined },
          opening.usersState,
        );
        if (
          !free ||
          free.bladeTargets ||
          handChanges.some((cue) => !free?.cues.has(cue))
        )
          continue;
        for (const cue of handChanges) cues.delete(cue);
      }
      if (damaged && (downward || blade !== "sword")) cues.add("hurt");
    }
    let required = candidate.sheathedGuards;
    if (guards) {
      for (const [target, distance] of guards) {
        if (distance !== "fitted") continue;
        required ??= new Set();
        required.add(target);
      }
    }
    if (required) {
      // A seek starts with the recorded grip. Require a clear stow only
      // for guards whose weapon stays strapped through the exchange.
      const passive: string[] = [];
      let supported = true;
      for (const target of required) {
        const defender = candidates.get(target);
        if (
          defender?.nextFrame !== frames.length ||
          (!guards &&
            target !== squadPlayer &&
            !defender.guards &&
            !unarmedGuard(defender.appearance, "stowed")) ||
          (guards &&
            !defender.guards &&
            (!blade ||
              (!defender.uniform &&
                !bladeGuardMode(
                  defender.appearance,
                  blade,
                  candidate.encounter,
                  candidate.appearance,
                )))) ||
          (defender.guards &&
            (defender.guards.get(id) !== "fitted" ||
              (free &&
                (!defender.blade ||
                  throws ||
                  bladeGuardMode(
                    grip?.carry ?? candidate.appearance,
                    defender.blade,
                    defender.encounter,
                    defender.appearance,
                  ) !== "counter")) ||
              (guards
                ? simultaneousStrikes ||
                  (!grip &&
                    !supportsBladeDuel(candidate.appearance, defender.appearance))
                : !defender.blade ||
                  (!candidate.uniform &&
                    bladeGuardMode(
                      candidate.appearance,
                      defender.blade,
                      defender.encounter,
                      defender.appearance,
                    ) !== "counter") ||
                  cues.has("throw"))))
        ) {
          supported = false;
          break;
        }
        if (!defender.cues.size) passive.push(target);
      }
      if (!supported) continue;
      for (const target of passive) fighters.set(target, { cues: new Set() });
    }
    // A replay can include a jab without an explicit block action. Preserve
    // the current grip and only prepare a high guard supported by that grip.
    if (
      jabDefenders.has(id) &&
      (guards
        ? blade && !downward && canBraceJab(blade)
        : !shoots && (!throws || cues.has("punch")))
    )
      cues.add("block");
    const plan: FighterPlan = { cues };
    if (candidate.drawnAppearance) plan.drawnAppearance = candidate.drawnAppearance;
    if (candidate.kick) {
      const { kick } = candidate;
      if (
        !frames.every((frame, index) => {
          const actor = frame.usersState.find((u) => u.userId === id);
          const guard =
            actor &&
            lowOpponent(actor, frame.usersState, frames[index - 1]?.usersState);
          return guard?.id === kick.id && guard.profile === kick.profile;
        })
      )
        continue;
      plan.kick = kick;
    }
    if (jabGuard) plan.armedGuard = true;
    if (guards) plan.bladeTargets = guards;
    if (downward) plan.downward = true;
    if (required) plan.sheathedGuards = required;
    if (free) {
      free.sheathedGuards = required;
      planGripChanges(
        id,
        frames,
        plan,
        free,
        mixedBow ? { cues: bowActions, star, sheathedGuards: required } : undefined,
      );
    }
    if ((free || cues.has("throw") || candidate.spent) && star) plan.star = star;
    fighters.set(id, plan);
  }
  // A guard may also attack. Propagate rejection up the chain while
  // retaining pairs whose fitted stances depend only on each other.
  let removed: boolean;
  do {
    removed = false;
    for (const [id, plan] of fighters) {
      if (!plan.sheathedGuards) continue;
      for (const target of plan.sheathedGuards) {
        if (fighters.has(target)) continue;
        fighters.delete(id);
        removed = true;
        break;
      }
    }
  } while (removed);
  return fighters;
};

/** A temporary summon can invalidate the paired guard for just part of a duel.
 * Keep using the per-frame planner if the full recording would lose a supported
 * exchange during or after the summon. Seeks use the recorded predecessor. */
export const completedReplayFighters = (
  frames: readonly ReturnedBattle[],
  entries: readonly { replay?: BattleReplayRecord | null }[] = [],
): ReplayFighters | undefined => {
  const fixed = replayFighterActions(frames, entries);
  const first = frames[0];
  if (
    first?.usersState.length !== 2 ||
    first.usersState[0]?.direction === first.usersState[1]?.direction ||
    first.usersState.every((user) => fixed.has(user.userId)) ||
    !frames.some((frame) => frame.usersState.length > 2)
  )
    return fixed;
  let summoned = false;
  let resume = false;
  for (const [index, frame] of frames.entries()) {
    const users = frame.usersState;
    const pair = users.filter((user) => !user.isSummon);
    if (
      frame.id !== first.id ||
      pair.length !== 2 ||
      !first.usersState.every((player) =>
        pair.some(
          (user) =>
            user.userId === player.userId &&
            player.direction === user.direction &&
            eligiblePlayer(user) &&
            (player.spriteAppearance === user.spriteAppearance ||
              canonicalJson(player.spriteAppearance) ===
                canonicalJson(user.spriteAppearance)),
        ),
      )
    )
      return fixed;
    if (users.length > 2) summoned = true;
    if (!summoned || resume) continue;
    const guards = liveGuardGroup(users);
    if (guards.length !== 2) continue;

    const previous = frames[index - 1]?.usersState;
    resume = users.some((user) => {
      const action = user.spriteAction;
      if (
        !action ||
        previous?.find((p) => p.userId === user.userId)?.spriteAction?.id === action.id
      )
        return false;
      if (action.animation === "punch") {
        const guard = meleeTarget(user, guards);
        return (
          !!guard &&
          !fixed.has(guard.userId) &&
          !!liveFighterActions(guard, guards)?.cues.has("punch") &&
          !!liveFighterActions(user, guards, previous)?.cues.has("punch")
        );
      }
      return (
        (action.animation === "slash" || action.animation === "thrust") &&
        !fixed.has(user.userId) &&
        !!liveFighterActions(user, guards, previous)?.bladeTargets
      );
    });
  }
  return resume ? undefined : fixed;
};
