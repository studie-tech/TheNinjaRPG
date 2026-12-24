import {
  characterRig,
  hasCombatBase,
  hasFittedBody,
} from "@/libs/rendering/world3d/characterRig";
import type { FittedAttachment } from "@/libs/rendering/world3d/fittedAttachment";
import type { createFittedCombatMotion } from "@/libs/rendering/world3d/fittedCombatMotion";
import { fitEquipment } from "@/libs/rendering/world3d/fittedEquipment";
import spacing from "@/libs/rendering/world3d/fittedGuardSpacing.json";
import {
  foxTailPants,
  foxTailShorts,
  foxTails,
  longFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type {
  CharacterAnimationName,
  SpriteAppearance,
} from "@/validators/characterSprites";

/** These locks fall across the upper arm as it comes back towards the chest. */
export const clearsRaisedArm = (hair: { profile: string } | undefined | null) =>
  !hair ||
  ![
    "hairstyle-0f0698794a",
    "hairstyle-9ccd189326",
    "hairstyle-484f0b39fa",
    "peach-spirit",
  ].includes(hair.profile);

/** Carried items that rest flat after the back strap releases. */
export const isFlatCarry = (profile: string) =>
  profile === "bow" ||
  profile === "axe" ||
  profile === "sickle" ||
  profile === "whip" ||
  profile === "paired-daggers" ||
  profile === "fan" ||
  profile === "hachiwara";

/** Long grips need a dedicated drop path on a stowed rig. */
export const isLongCarry = (profile: string) =>
  profile === "club" || profile === "saber" || profile === "spear";

const encounterWeapons = [
  "solstice-wheel",
  "moon-crescent",
  "silk-reaper",
  "frost-crescent-cleaver",

  "dune-trident",
  "tide-trident",
  "conductor-fork",
  "bell-hammer",
  "warden-key",
  "studded-war-club",
  "notched-field-blade",
  "sword-arming",
  "cinder-sabre",
  "weapon-c3921731e5",
  "leaf-spear",
  "patrol-leaf-spear",
  "jewel-staff",
  "elemental-staff",
  "caged-crystal-staff",
] as const;
export type EncounterWeapon = (typeof encounterWeapons)[number];
/** Limit encounter poses to weapons with authored grips. */
export const isEncounterWeapon = (profile?: string): profile is EncounterWeapon =>
  encounterWeapons.some((p) => p === profile);

// These swings need an open target. The backswing crosses a raised
// opposing weapon before it can return to guard.
const outsideSwings = ["club", "saber", "trident", "flail", "hachiwara"] as const;
export type OutsideSwing = (typeof outsideSwings)[number];
/** Identify weapons requiring clearance on the outside of a swing. */
export const isOutsideSwing = (profile?: string): profile is OutsideSwing =>
  outsideSwings.some((p) => p === profile);

/**
 * Only these drawn grips clear the incoming arm throughout the high guard. A stowed
 * weapon leaves both hands free.
 */
export const canBraceJab = (profile?: string) =>
  !profile ||
  profile === "sword" ||
  profile === "katana" ||
  profile === "paired-katana" ||
  profile === "patrol-leaf-spear" ||
  profile === "tide-trident";

/** Recognize long shafts requiring separate clearance during a volley. */
export const isVolleyPole = (profile: string) =>
  profile === "trident" || profile === "weapon-a40f5c2bc7";

// Keep the fork and long paired shafts above the casting elbow on the
// outer strap. The spear and dagger already clear on their original sides.
const outerPole = (main?: string, spare?: string) =>
  main === "trident" ||
  (main === "spear" && (spare === "fan" || spare === "sickle" || spare === "sword"));

// A single grip can trade shoulders to clear a braid or a loose lock.
const shiftLoneGrip = (
  body: SpriteAppearance["body"],
  main?: string,
  spare?: string,
  hair?: string,
) =>
  (!main &&
    spare === "dagger" &&
    (body === "male" ? hair === "hairstyle-fc1d81d2e1" : hair === "hair-braid")) ||
  (body === "male" &&
    main === "bow" &&
    !spare &&
    (hair === "hairstyle-ebae4419ab" || hair === "hairstyle-d9e536d1a4"));

/** A long shaft or curved sheath needs the outside strap even without a throw. */
export const crossesGuardStraps = (
  body: SpriteAppearance["body"],
  items?: readonly FittedAttachment[],
  hair?: string,
) => {
  const right = items?.find((item) => item.socket === "RightStow")?.profile;
  const left = items?.find((item) => item.socket === "LeftStow")?.profile;
  return (
    shiftLoneGrip(body, right, left, hair) ||
    (body === "male"
      ? right === "spear" && outerPole(right, left)
      : right === "katana" &&
        (left === "sword" ||
          (left === "bow" &&
            hair === "hair-long" &&
            items?.some(({ profile }) => profile === "crown"))))
  );
};

// The female bow needs the right shoulder. The short hook clears its string
// from the left strap with either inventory hand order.
const hookAndBow = (main?: string, spare?: string) =>
  main === "hachiwara" && spare === "bow";

/** Select the carry arrangement that clears the archer's head during the volley. */
export const volleyStraps = (
  items: readonly FittedAttachment[],
  hair?: string,
  body: SpriteAppearance["body"] = "male",
): readonly FittedAttachment[] => {
  const main = items.find((item) => item.socket === "RightStow")?.profile;
  const spare = items.find((item) => item.socket === "LeftStow")?.profile;
  const clearString = main === "spear" && spare === "bow" && hair === "hair-messy";
  // Keep the low bow limb opposite the tail as the dagger slips free.
  const tailBow =
    body === "female" &&
    main === "dagger" &&
    spare === "bow" &&
    items.some(({ profile }) => profile === foxTailPants);
  // The curved sheath rides outside the straight blade on the left,
  // leaving the shorter grip clear of the casting elbow.
  const swap =
    body === "female"
      ? hookAndBow(main, spare) ||
        (main === "katana" &&
          (spare === "dagger" ||
            (hair === "hair-long" &&
              (spare === "sword" ||
                (spare === "bow" &&
                  items.some(({ profile }) => profile === "crown"))))))
      : clearString || outerPole(main, spare);
  if (!swap && !tailBow && !shiftLoneGrip(body, main, spare, hair)) return items;
  return swapGuardStraps(items);
};

/** Exchange the two shoulder mounts without changing the grips or dyes. */
export const swapGuardStraps = (
  items: readonly FittedAttachment[],
): readonly FittedAttachment[] =>
  items.map((item) => {
    if (item.socket === "RightStow") return { ...item, socket: "LeftStow" };
    if (item.socket === "LeftStow") return { ...item, socket: "RightStow" };
    return item;
  });

/**
 * The split skirt leaves room at the waist for a throwing knife even when a replay
 * ends before its release. Other knives stay on the back.
 */
export const canBeltDagger = ({ body, layers }: SpriteAppearance) =>
  body === "male" ||
  (layers.some(({ slot, profile }) => slot === "THROWN" && profile === "dagger") &&
    layers.some(({ slot, profile }) => slot === "LEGS" && profile === "skirt") &&
    layers.some(({ slot, profile }) => slot === "CHEST" && profile === "leather") &&
    layers.some(({ slot, profile }) => slot === "HEAD" && profile === "hood-horned") &&
    layers.some(({ slot, profile }) => slot === "HAND_1" && profile === "armarmour") &&
    layers.some(
      ({ slot, profile, mirror }) =>
        slot === "HAND_2" && profile === "armarmour" && mirror,
    ));

export const kunaiProfile = "weapon-c8b41947d7";

/** Keep the coil off the blocking hip and the hook on the shoulder. */
export const clearsGuardStraps = (
  body: SpriteAppearance["body"],
  right?: string,
  left?: string,
) =>
  body === "male"
    ? !(right === "katana" && left === "sickle")
    : !left || right !== "whip";

// These trims clear the raised arms on a low collar. A blade swings
// across the face above the point where a jab lands.
export const shirtBeards = new Map<string, readonly string[]>([
  [
    "facial-hair-9529f249a0",
    ["hair-short", "hairstyle-8364558bdd", "hairstyle-d76aa40f87"],
  ],
  ["facial-hair-de1a02c754", ["hair-short"]],
  ["facial-hair-3e688d45cf", ["hair-messy"]],
  ["facial-hair-e5f850fd49", ["hairstyle-1dc4737040", "hairstyle-ebae4419ab"]],
  ["facial-hair-f471dfa0a1", ["hairstyle-d76aa40f87"]],
]);

// Inventory scarves follow the fitted collar. A separate neck wrap
// projects above it and needs its own clearance.
const fittedScarf = (
  slot: SpriteAppearance["layers"][number]["slot"],
  profile: string,
) => profile === "scarf" && slot?.startsWith("ITEM_");

// A blade sweeps across the collar and face above the jab contact.
const blocksBlade = (
  body: SpriteAppearance["body"],
  slot: SpriteAppearance["layers"][number]["slot"],
  profile: string,
) =>
  profile === "scarf" ||
  shirtBeards.has(profile) ||
  (slot?.startsWith("ITEM_") && (profile === "bow" || profile === "sickle")) ||
  profile === "crown" ||
  (body === "female" && profile === "hood-horned") ||
  profile === "helmet-horned";

const matchesKit = (layers: SpriteAppearance["layers"], kit: Record<string, string>) =>
  layers.length === Object.keys(kit).length &&
  Object.entries(kit).every(([slot, profile]) =>
    layers.some(
      (layer) =>
        layer.slot === slot &&
        layer.profile === profile &&
        !!layer.mirror === (slot === "OFFHAND"),
    ),
  );

// The single right sheath stays below the short locks on a shirt.
const shirtKatana = {
  body: "body",
  head: "head-soft",
  hair: "hair-short",
  shirt: "shirt",
  legs: "pants",
  feet: "sandals",
  HAND_1: "katana",
};

/**
 * Sleeves and hand-held gear can reach past the torso before its own surface does.
 */
export const unarmedGuard = (
  { body, layers }: SpriteAppearance,
  role: "defender" | "attacker" | "bladeTarget" | "stowed" | "volley" = "defender",
) => {
  const stowing = role === "stowed" || role === "volley";
  const kunai =
    stowing &&
    layers.some(({ slot, profile }) => slot === "THROWN" && profile === kunaiProfile);
  const throwing =
    role === "volley" ||
    (kunai &&
      !layers.some(
        ({ profile }) =>
          (body === "female" && profile === "shield") ||
          profile === "hooded-cloak" ||
          (body === "female" && profile === "scarf"),
      ));
  let main: string | undefined;
  let spare: string | undefined;
  for (const { slot, profile, mirror } of layers) {
    if (profile === "long-sleeved-field-wrap") return false;
    if (role === "bladeTarget" && blocksBlade(body, slot, profile)) return false;
    if (slot !== "HAND_1" && slot !== "HAND_2") continue;
    if (profile === "gloves" || profile === "armarmour") continue;
    // A standard defender holds the weapon across the line of the jab.
    const carried =
      (role === "attacker" || stowing) &&
      (isFlatCarry(profile) ||
        (throwing && profile === "flail") ||
        (stowing && isLongCarry(profile)) ||
        (throwing &&
          (body === "male"
            ? (slot === "HAND_2" || profile === "trident") && isVolleyPole(profile)
            : slot === "HAND_2" &&
              profile === "trident" &&
              layers.some(
                (item) =>
                  item.slot === "HAND_1" &&
                  (item.profile === "whip" ||
                    item.profile === "sword" ||
                    item.profile === "katana"),
              )))) &&
      (body === "male" || profile !== "axe" || stowing);
    const sheathed =
      slot === "HAND_1"
        ? (role === "bladeTarget" || stowing || carried) && !mirror
        : role !== "defender" && mirror;
    if (
      !sheathed ||
      (slot === "HAND_1" ? main : spare) ||
      !(
        profile === "sword" ||
        profile === "dagger" ||
        (stowing && profile === "katana") ||
        (role === "bladeTarget" && slot === "HAND_2" && shoulderSpare(profile)) ||
        (role === "bladeTarget" &&
          slot === "HAND_1" &&
          (profile === "axe" ||
            (profile === "katana" &&
              (body === "male" || matchesKit(layers, shirtKatana))))) ||
        carried
      )
    )
      return false;
    if (slot === "HAND_1") main = profile;
    else spare = profile;
  }
  // These grips use the bow guard even when the opening turn is a jab.
  if (role === "stowed" && spare === "bow" && main && usesBowGuard(body, layers, main))
    return true;
  // A low tip swaps shoulders to make room for a kunai on the throwing belt.
  if (
    stowing &&
    (main === "bow" || main === "saber") &&
    body === "male" &&
    spare &&
    spare !== "bow" &&
    spare !== "saber" &&
    kunai
  ) {
    [main, spare] = [spare, main];
  }
  if (
    role === "stowed" &&
    body === "male" &&
    main === "spear" &&
    spare === "bow" &&
    !(
      kunai &&
      layers.some(({ profile }) => profile === "hair-short") &&
      layers.some(({ slot, profile }) => slot === "CHEST" && profile === "plate")
    ) &&
    !layers.some(({ profile }) => profile === "hair-long")
  )
    return false;
  if (role === "stowed" && throwing && !clearsGuardStraps(body, main, spare))
    return false;
  // Check the shoulder order after the bow string and curved sheath
  // have moved clear of the second grip.
  const coil =
    body === "female" &&
    layers.some(({ profile }) => profile === "kitsune-armor") &&
    layers.some(({ profile }) => profile === "hair-long") &&
    layers.some(({ profile }) => profile === "weapon-f08fab6aa1");
  const crossed =
    stowing &&
    body === "female" &&
    ((main === "whip" && spare === "bow" && coil) ||
      (main === "katana" &&
        spare === "sword" &&
        layers.some(({ profile }) => profile === "hair-long") &&
        (throwing || layers.some(({ profile }) => profile === "kitsune-armor"))));
  if (crossed) [main, spare] = [spare, main];
  else if (
    throwing &&
    body === "female" &&
    (hookAndBow(main, spare) ||
      (main === "dagger" &&
        spare === "bow" &&
        layers.some(({ profile }) => profile === foxTailPants)) ||
      (main === "katana" &&
        (spare === "dagger" ||
          (spare === "bow" &&
            !layers.some(({ profile }) => profile === "helmet-horned") &&
            (!layers.some(({ profile }) => profile === "crown") ||
              layers.some(({ profile }) => profile === "hair-long"))))))
  ) {
    [main, spare] = [spare, main];
  }
  if (
    body === "male" &&
    (throwing || (stowing && main === "spear")) &&
    outerPole(main, spare)
  )
    [main, spare] = [spare, main];
  if (
    main &&
    spare &&
    (!stowing ||
      (!fitsSheathPair(body, main, spare, throwing) &&
        !(coil && spare === "whip" && (main === "axe" || main === "sword")))) &&
    !(
      role === "volley" &&
      ((main === "whip" &&
        spare === "sickle" &&
        layers.some(({ profile }) => profile === "hooded-cloak")) ||
        (body === "female" &&
          main === "dagger" &&
          spare === "dagger" &&
          layers.some(({ profile }) => profile === foxTailShorts)))
    )
  )
    return false;
  return layers.some(({ slot, profile }) => slot === "body" && profile === "body");
};

// Order is significant. The rig rolls toward the right shoulder and the
// outer carrier must clear both the second grip and the supporting elbow.
const pairedSheaths = {
  male: new Map<string, readonly string[]>([
    ["axe", ["bow", "dagger", "katana", "spear", "sword", "whip"]],
    [
      "bow",
      [
        "axe",
        "bow",
        "dagger",
        "hachiwara",
        "katana",
        "sickle",
        "spear",
        "sword",
        "whip",
      ],
    ],
    ["club", ["katana"]],
    [
      "dagger",
      ["axe", "bow", "fan", "hachiwara", "katana", "paired-daggers", "sword", "whip"],
    ],
    ["fan", ["bow", "fan", "katana", "spear", "sword", "whip"]],
    ["hachiwara", ["bow", "dagger", "fan", "sword"]],
    ["katana", ["bow", "club", "dagger", "fan", "katana", "saber", "sword"]],
    ["paired-daggers", ["axe", "fan", "katana", "sickle", "spear", "sword"]],
    [
      "sickle",
      [
        "axe",
        "bow",
        "dagger",
        "fan",
        "hachiwara",
        "katana",
        "paired-daggers",
        "spear",
        "sword",
        "whip",
      ],
    ],
    ["spear", ["bow", "dagger"]],
    [
      "sword",
      [
        "axe",
        "bow",
        "dagger",
        "fan",
        "hachiwara",
        "katana",
        "paired-daggers",
        "saber",
        "sickle",
        "spear",
        "sword",
        "whip",
      ],
    ],
    ["whip", ["axe", "bow", "dagger", "hachiwara", "katana", "sword", "whip"]],
  ]),
  female: new Map<string, readonly string[]>([
    ["axe", ["sword"]],
    ["bow", ["dagger", "hachiwara", "katana", "paired-daggers", "sword", "whip"]],
    ["fan", ["katana", "sword", "whip"]],
    ["hachiwara", ["dagger", "sword"]],
    ["katana", ["katana"]],
    ["paired-daggers", ["bow", "fan"]],
    ["sickle", ["axe", "dagger", "katana", "sword"]],
    ["sword", ["axe", "dagger", "katana", "paired-daggers"]],
  ]),
};
// These grips require the throwing mounts and their release paths.
const volleySheaths = {
  male: new Map<string, readonly string[]>([
    ["axe", ["sickle"]],
    ["club", ["sword"]],
    ["fan", ["dagger"]],
    ["flail", ["sickle", "whip"]],
    ["katana", ["sickle", "whip", "spear", "trident"]],
    ["sword", ["weapon-a40f5c2bc7"]],
  ]),
  female: new Map<string, readonly string[]>([
    ["axe", ["paired-daggers", "whip"]],
    ["dagger", ["hachiwara", "katana"]],
    ["katana", ["trident"]],
    ["flail", ["flail"]],
    ["spear", ["paired-daggers", "katana"]],
    ["sword", ["bow", "whip", "trident"]],
    ["whip", ["bow", "fan", "sword", "trident"]],
  ]),
};
/** Check the ordered pair of stowed weapons against the body's clearance table. */
export const fitsSheathPair = (
  body: SpriteAppearance["body"],
  right: string,
  left: string,
  volley = false,
) => {
  if (pairedSheaths[body].get(right)?.includes(left)) return true;
  return volley && !!volleySheaths[body].get(right)?.includes(left);
};

type BladeScene = "battle" | "ambush";

// The main grip and the spare release separately during a fall. The
// shoulder strap clears different sleeves and hair on each fitted body.
const battleSpares = {
  male: new Map<string, readonly string[]>([
    ["club", ["katana", "sword"]],
    ["trident", ["katana"]],
    ["flail", ["sickle", "whip"]],
    ["saber", ["katana", "sword"]],
    ["hachiwara", ["sword", "dagger", "bow", "fan"]],
    ["whip", ["hachiwara", "sword", "katana", "dagger", "axe", "bow", "whip"]],
    ["ice-cleaver", ["ice-cleaver"]],
    ["axe", ["sword", "dagger", "bow", "sickle", "whip", "katana", "spear"]],
    ["dagger", ["sword", "hachiwara", "bow", "axe", "paired-daggers", "fan", "whip"]],
    ["fan", ["sword", "whip", "katana", "dagger", "fan", "bow", "spear"]],
    ["paired-daggers", ["axe", "sword", "sickle", "fan", "katana", "spear"]],
    ["spear", ["dagger", "sickle", "sword", "bow", "fan"]],
    [
      "katana",
      [
        "dagger",
        "sword",
        "katana",
        "bow",
        "whip",
        "club",
        "fan",
        "sickle",
        "spear",
        "trident",
      ],
    ],
    [
      "sickle",
      [
        "sword",
        "axe",
        "dagger",
        "katana",
        "paired-daggers",
        "bow",
        "whip",
        "fan",
        "hachiwara",
      ],
    ],
    [
      "sword",
      [
        "dagger",
        "sword",
        "axe",
        "katana",
        "paired-daggers",
        "whip",
        "bow",
        "sickle",
        "hachiwara",
        "fan",
        "saber",
        "weapon-a40f5c2bc7",
      ],
    ],
  ]),
  female: new Map<string, readonly string[]>([
    ["flail", ["flail"]],
    ["hachiwara", ["sword", "dagger", "bow"]],
    ["whip", ["fan", "bow", "trident"]],
    ["axe", ["sword", "whip", "paired-daggers"]],
    ["dagger", ["hachiwara"]],
    ["spear", ["katana", "paired-daggers"]],
    ["paired-daggers", ["fan", "bow"]],
    ["fan", ["sword", "whip", "katana"]],
    ["katana", ["dagger", "sword", "katana", "bow"]],
    ["sickle", ["sword", "axe", "dagger"]],
    ["sword", ["dagger", "axe", "katana", "paired-daggers", "whip", "bow", "trident"]],
  ]),
};

/** Check a drawn weapon and its spare together for the selected outfit and scene. */
export const fitsBladePair = (
  body: SpriteAppearance["body"],
  primary: string,
  spare: string,
  scene: BladeScene = "battle",
  outfit?: readonly { profile: string }[],
) => {
  // The secondary scabbard crosses the lower crown at full recoil.
  if (
    scene === "ambush" &&
    body === "female" &&
    primary === "sword" &&
    spare === "katana" &&
    outfit?.some(({ profile }) => profile === "crown")
  )
    return false;
  // These spares need a fitted cloak, belt or forearm mount. Check
  // the complete carrier again once the sockets have been assigned.
  if (scene === "battle" && primary === "whip") {
    if (spare === "sickle")
      return !!outfit?.some(
        ({ profile }) => profile === "hood" || profile === "hooded-cloak",
      );
    if (body === "female" && (spare === "sword" || spare === "dagger"))
      return !!outfit?.some(({ profile }) => profile === "shield");
  }
  if (
    scene === "battle" &&
    body === "female" &&
    primary === "katana" &&
    spare === "trident"
  )
    return !!outfit?.some(({ profile }) => profile === "dagger");
  if (
    scene === "battle" &&
    body === "female" &&
    primary === "sickle" &&
    spare === "katana"
  )
    return !!outfit?.some(({ profile }) => profile === kunaiProfile);
  // These two shoulder mounts require the matching headgear and belt.
  // Check the full garment set again after assigning the sockets.
  if (
    scene === "battle" &&
    primary === "dagger" &&
    (spare === "katana" || (body === "female" && spare === "bow"))
  ) {
    if (
      !outfit?.some(({ profile }) => profile === kunaiProfile) ||
      !outfit.some(({ profile }) => profile === "mask")
    )
      return false;
    return body === "male"
      ? outfit.some(({ profile }) => profile === "helmet-horned")
      : spare === "bow" &&
          outfit.some(({ profile }) => profile === foxTailPants) &&
          outfit.some(({ profile }) => profile === longFoxEars);
  }
  // Only the belted shorts fit a second knife on the lower shoulder strap.
  if (
    scene === "battle" &&
    body === "female" &&
    primary === "dagger" &&
    spare === "dagger"
  )
    return !!outfit?.some(({ profile }) => profile === foxTailShorts);
  return battleSpares[body].get(primary)?.includes(spare) ?? false;
};

// These uniforms use fitted boots or sandals specific to their coat.
// Check the complete assembly after the layers and sockets resolve.
export const duelistCoats = ["long-sleeved-field-coat", "brawler-wrap-tunic"] as const;
/** Recognize the complete plate guard set for pose selection. */
export const isPlateGuard = (parts: readonly string[]) =>
  parts.includes("plate") &&
  parts.includes("ragged-guard-sash") &&
  parts.includes("footarmour");
/** Identify wrapped tops with a fitted sword grip. */
export const isSwordWrap = (profile: string) =>
  profile === "single-shoulder-wrap" ||
  profile === "open-travel-kimono" ||
  profile === "sleeved-segmented-cuirass";
/** Recognize outfits with blade clearance through the combat cycle. */
export const isBladeUniform = (profile: string) =>
  duelistCoats.some((coat) => coat === profile) ||
  profile === "tunic-aad010a02b" ||
  profile === "tunic-08a834ade5" ||
  profile === "tunic-499b33e637" ||
  profile === "long-sleeved-field-wrap" ||
  profile === "edged-field-coat" ||
  profile === "close-segmented-armour" ||
  profile === "tunic-26461ceca3" ||
  profile === "water-wrap-tunic" ||
  profile === "tunic-43ca6c36b9" ||
  profile === "ragged-wrap-tunic" ||
  profile === "sleeved-segmented-cuirass" ||
  profile === "segmented-field-vest";
/** Identify coats that share the field guard's clearance rules. */
export const isFieldGuardCoat = (profile: string) =>
  profile === "lapped-guard-cuirass" ||
  profile === "tidebound-travel-coat" ||
  profile === "spiral-scout-wrap" ||
  profile === "field-wrap-top" ||
  profile === "tunic-08a834ade5" ||
  profile === "long-sleeved-field-wrap" ||
  profile === "tunic-43ca6c36b9" ||
  profile === "court-coat" ||
  profile === "tunic-26461ceca3" ||
  profile === "wind-robe" ||
  profile === "long-sleeved-field-coat" ||
  profile === "pleiades-robe" ||
  profile === "court-tailcoat";

/** Long weapons strapped across the back leave both hands free to guard. */
export const guardSling = (items?: readonly FittedAttachment[]) => {
  if (!items) return;
  for (const { profile, socket } of items)
    if (
      socket === "Spine2" &&
      (profile === "back-mounted-staff" ||
        profile === "back-polearm" ||
        profile === "swept-katana" ||
        profile === "pyre-scythe" ||
        profile === "cask-hammer")
    )
      return profile;
};

/** These robe cuffs extend in front of the guarding wrist. */
export const isGuardRobe = (profile: string) =>
  profile === "ceremonial-wrap" ||
  profile === "celestial-wrap" ||
  profile === "open-travel-kimono";

/** Without rigid soles the jab meets the guard lower on its raised forearm. */
export const barefootGuard = (
  parts: readonly string[],
  attachments?: readonly FittedAttachment[],
) =>
  parts.includes("linen-wrappings") ||
  (parts.includes("open-travel-kimono") &&
    !!attachments?.some((x) => x.profile === "thread-streamers"));

/** Armoured unarmed guards use the field mounts and fall contacts even without a coat. */
export const wearsGuardArmour = (
  body: SpriteAppearance["body"],
  parts: readonly string[],
  attachments?: readonly FittedAttachment[],
) =>
  body === "male"
    ? parts.includes("ragged-serpent-cloak") ||
      parts.includes("cooper-regalia") ||
      parts.includes("linen-wrappings") ||
      (parts.includes("left-lapped-pauldron") && parts.includes("scarf")) ||
      (parts.includes("leather-work-apron") && parts.includes("shoes-9c8907d1e0")) ||
      !!attachments?.some(({ profile }) => profile === "archer-quiver") ||
      (parts.includes("plate") &&
        !!attachments?.some(({ profile }) => profile === "relay-helm"))
    : (parts.includes("robe") &&
        parts.includes("plain-travel-cloak") &&
        !!attachments?.some(({ profile }) => profile === "crown")) ||
      parts.includes("open-travel-kimono-short") ||
      (parts.includes("sleeved-segmented-cuirass") &&
        parts.includes("field-shoulder-guards"));

/**
 * Patrols carry one drawn weapon without attacking. Their grip and fall depend on
 * the head and torso layers around it.
 */
export const patrolWeapon = (appearance: SpriteAppearance) => {
  const { body, layers } = appearance;
  if (!hasFittedBody(appearance)) return;
  const weapon = layers.find(({ slot }) => slot === "HAND");
  const backs = layers.filter((layer) => layer.slot === "BACK");
  if (
    !weapon ||
    weapon.mirror ||
    backs.length > 1 ||
    layers.some(
      (l) =>
        l.slot === "HAND_1" ||
        l.slot === "HAND_2" ||
        (l.slot === "HAND" && l !== weapon),
    )
  )
    return;
  const has = (profile: string) => layers.some((l) => l.profile === profile);
  const { profile } = weapon;
  const back = backs[0];
  if (back) {
    if (
      body === "female" &&
      back.profile === "hooded-cloak" &&
      ((profile === "fan" && has("robe")) || (profile === "katana" && has("plate")))
    )
      return profile;
    if (
      body === "male" &&
      back.profile === "cloak" &&
      ((profile === "saber" && has("leather")) ||
        (profile === "spear" && has("hood") && has("shirt")))
    )
      return profile;
    return;
  }
  if (body === "female") {
    if (
      (profile === "crossbow" &&
        ((has("kerchief") && has("leather")) || (has("wide-hat") && has("shirt")))) ||
      (profile === "rapier" && has("wind-robe") && has("sash")) ||
      (has("shirt") &&
        has("sandals") &&
        ((profile === "dagger" && (has("mask") || has("bandana"))) ||
          (profile === "sickle" && has("hood"))))
    )
      return profile;
    return;
  }
  if (
    ((profile === "club" || profile === "staff") && has("shirt") && has("kerchief")) ||
    (profile === "hammer" && has("shirt") && has("headband-tied")) ||
    (profile === "whip" && has("leather") && has("wide-hat")) ||
    (profile === "spear" && has("leather") && has("helmet")) ||
    (profile === "dagger" && has("robe") && has("hood-sack")) ||
    (profile === "scimitar" && has("wind-robe") && has("kerchief")) ||
    (profile === "axe" &&
      ((has("wide-hat") && has("shirt-sleeveless")) ||
        (has("helmet-horned") && has("chainmail")))) ||
    (profile === "sword" && has("leather") && has("scarf"))
  )
    return profile;
};

/** Key a pose by body, slot order, profile and handedness independently of dyes. */
export const wornUniform = (appearance: SpriteAppearance) =>
  [
    appearance.body,
    ...appearance.layers.map(
      ({ slot, profile, mirror }) => `${slot}:${profile}${mirror ? "*" : ""}`,
    ),
  ].join("|");

// A scarf or a second scabbard shares the hook's path through the return.
// Only these combinations have space for both the draw and the fall.
const hookCarriers = new Set([
  "female|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-soft|hair:hair-long|piercing:piercing|HAND_1:hachiwara|HAND_2:dagger*|THROWN:shuriken",
  "female|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-soft|hair:hair-short|tattoo:tattoo|scar:scar|piercing:piercing|CHEST:shirt|FEET:boots|HAND_1:hachiwara|HAND_2:sword*|HEAD:headband|ITEM_4:weapon-f08fab6aa1|LEGS:pants|THROWN:weapon-c8b41947d7|WAIST:belt",
  "female|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-sharp|hair:hair-short|tattoo:tattoo|CHEST:shirt|FEET:boots|HAND_1:hachiwara|HAND_2:bow*|HEAD:headband|LEGS:pants|THROWN:weapon-c8b41947d7|WAIST:belt",
  "male|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-soft|hair:hair-short|HAND_1:hachiwara|HAND_2:armarmour*|ITEM_1:scarf|ITEM_4:beads|THROWN:weapon-c8b41947d7",
  "male|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-elderly|hair:hair-short|CHEST:shirt|FEET:boots|HAND_1:hachiwara|HAND_2:bow*|HEAD:headband|ITEM_1:scarf|LEGS:pants|THROWN:weapon-c8b41947d7|WAIST:belt",
  "male|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-sharp|hair:hair-long|scar:scar|CHEST:kitsune-armor|FEET:footarmour|HAND_1:whip|HAND_2:hachiwara*|HEAD:mask|ITEM_6:beads|LEGS:legarmour|THROWN:weapon-c8b41947d7|WAIST:belt",
  "male|body:body|shirt:shirt|legs:pants|feet:sandals|head:head-hard|hair:hair-short|tattoo:tattoo|scar:scar|CHEST:necklace|FEET:sandals|HAND_1:sickle|HAND_2:hachiwara*|HEAD:necklace|ITEM_1:shield|ITEM_5:gem",
]);

/** Require a matching outfit as well as a hook blade before using the carrier pose. */
export const isHookCarrier = (appearance: SpriteAppearance) =>
  appearance.layers.some(({ profile }) => profile === "hachiwara") &&
  hookCarriers.has(wornUniform(appearance));

/** Select the leading grip for a supported outfit and scene. */
export const primaryBlade = (
  appearance: SpriteAppearance,
  scene: BladeScene,
  encounter = false,
) => {
  const { layers } = appearance;
  let primary: SpriteAppearance["layers"][number] | undefined;
  let spare: SpriteAppearance["layers"][number] | undefined;
  for (const layer of layers) {
    if (layer.slot === "HAND_1") {
      if (primary || layer.mirror) return;
      primary = layer;
    } else if (layer.slot === "HAND_2") {
      if (spare) return;
      spare = layer;
    }
  }
  if (!primary) return;
  const grip = primary;
  if (
    scene === "battle" &&
    ((grip.profile === "hachiwara" &&
      (layers.some(({ profile }) => profile === "scarf") ||
        (appearance.body === "female" &&
          (spare?.profile === "dagger" ||
            spare?.profile === "bow" ||
            spare?.profile === "sword")))) ||
      (spare?.profile === "hachiwara" &&
        (grip.profile === "whip" || grip.profile === "sickle"))) &&
    !isHookCarrier(appearance)
  )
    return;
  if (
    encounter &&
    scene === "battle" &&
    appearance.body === "female" &&
    grip.profile === "dagger" &&
    spare?.mirror &&
    spare.profile === "dagger" &&
    hasFittedBody(appearance) &&
    layers.some((p) => p.slot === "CHEST" && p.profile === "ceremonial-wrap") &&
    layers.some((p) => p.slot === "HEAD" && p.profile === "radiant-wheel")
  )
    return grip.profile;
  // Field uniforms have their own fitted shoes and chest. Only a registered
  // encounter may plan the grip, and the loader checks the complete kit.
  if (
    encounter &&
    scene === "battle" &&
    hasFittedBody(appearance) &&
    layers.some(
      ({ slot, profile }) =>
        slot === "CHEST" &&
        (appearance.body === "male"
          ? isBladeUniform(profile) ||
            (profile === "robe" && grip.profile === "katana") ||
            (profile === "plate" &&
              (grip.profile === "sword" || grip.profile === "great-katana") &&
              layers.some((p) => p.profile === "ragged-guard-sash"))
          : (profile === "student-wrap-top" && grip.profile === "dagger") ||
            (isSwordWrap(profile) &&
              (grip.profile === "sword" || grip.profile === "katana"))),
    )
  ) {
    if (
      grip.profile === "sickle" &&
      appearance.body === "male" &&
      !spare &&
      layers.some((p) => p.slot === "CHEST" && p.profile === "segmented-field-vest")
    )
      return grip.profile;
    if (
      !spare &&
      (grip.profile === "great-katana" ||
        grip.profile === "paired-katana" ||
        grip.profile === "sword" ||
        grip.profile === "katana" ||
        grip.profile === "dagger")
    )
      return grip.profile;
    if (
      spare?.mirror &&
      ((grip.profile === "sword" && spare.profile === "shield") ||
        (appearance.body === "male" &&
          grip.profile === "dagger" &&
          ((spare.profile === "dagger" &&
            layers.some(
              (p) => p.slot === "CHEST" && p.profile === "segmented-field-vest",
            )) ||
            (spare.profile === "seal-card-fan" &&
              layers.some(
                (p) => p.slot === "CHEST" && p.profile === "ragged-wrap-tunic",
              )))))
    )
      return grip.profile;
    if (
      grip.profile === "frost-crescent-cleaver" &&
      spare?.mirror &&
      spare.profile === grip.profile
    )
      return "ice-cleaver" as const;
  }
  if (
    encounter &&
    scene === "battle" &&
    (isEncounterWeapon(grip.profile) ||
      grip.profile === "resonance-fork" ||
      (grip.profile === "sickle" && appearance.body === "female" && !spare) ||
      grip.profile === "paired-katana" ||
      (grip.profile === "axe" && spare?.profile === "axe")) &&
    hasFittedBody(appearance)
  ) {
    const male = appearance.body === "male";
    const chest = layers.find((layer) => layer.slot === "CHEST")?.profile;
    if (!male && !spare) {
      if (grip.profile === "jewel-staff" && chest === "robe")
        return "solstice-wheel" as const;
      if (grip.profile === "elemental-staff" && chest === "tide-robe")
        return "moon-crescent" as const;
      if (grip.profile === "sickle" && chest === "sleeved-segmented-cuirass")
        return "silk-reaper" as const;
      if (grip.profile === "paired-katana" && chest === "tunic-aad010a02b")
        return grip.profile;
    }
    if (
      male &&
      !spare &&
      chest === "wind-robe" &&
      grip.profile === "frost-crescent-cleaver"
    )
      return grip.profile;
    if (
      male &&
      spare?.mirror &&
      spare.profile === "axe" &&
      chest === "plate" &&
      grip.profile === "axe" &&
      layers.some((p) => p.slot === "BACK" && p.profile === "back-polearm")
    )
      return grip.profile;
    if (grip.profile === "caged-crystal-staff") {
      if (male && !spare) {
        if (chest === "lapped-guard-cuirass") return "dune-trident" as const;
        if (chest === "votive-cuirass") return "warden-key" as const;
      }
      if (
        male &&
        (chest === "leather-work-apron"
          ? spare?.mirror && spare.profile === "foundry-crucible"
          : chest === "ceremonial-wrap" && !spare)
      )
        return grip.profile;
      return;
    }
    if (spare) {
      if (
        male &&
        grip.profile === "patrol-leaf-spear" &&
        spare.mirror &&
        spare.profile === "riveted-roundshield" &&
        layers.some((p) => p.slot === "shirt" && p.profile === "scaled-serpent-cuirass")
      )
        return grip.profile;
      return;
    }
    if (grip.profile === "resonance-fork")
      return male && chest === "court-coat" ? ("conductor-fork" as const) : undefined;
    if (grip.profile === "tide-trident")
      return male && chest === "tide-robe" ? grip.profile : undefined;
    if (grip.profile === "studded-war-club")
      return male && chest === "tunic-08a834ade5" ? grip.profile : undefined;
    if (grip.profile === "bell-hammer")
      return male && chest === "plate" ? grip.profile : undefined;
    if (grip.profile === "notched-field-blade")
      return male && (chest === "ragged-wrap-tunic" || chest === "edged-field-coat")
        ? grip.profile
        : undefined;
    if (grip.profile === "cinder-sabre")
      return male && (chest === "tunic-43ca6c36b9" || chest === "cinder-mail")
        ? grip.profile
        : undefined;
    if (grip.profile === "sword-arming")
      return male && chest === "tunic-97a397650b" ? grip.profile : undefined;
    if (grip.profile === "weapon-c3921731e5")
      return male && chest === "sleeved-segmented-cuirass" ? grip.profile : undefined;
    if (grip.profile === "leaf-spear")
      return (
        male
          ? chest === "segmented-field-vest" || chest === "tunic-43ca6c36b9"
          : chest === "long-sleeved-field-coat"
      )
        ? grip.profile
        : undefined;
    if (grip.profile === "patrol-leaf-spear")
      return male && chest === "tunic-43ca6c36b9" ? grip.profile : undefined;
    return !male &&
      chest === "ceremonial-wrap" &&
      (grip.profile === "elemental-staff" || grip.profile === "jewel-staff")
      ? grip.profile
      : undefined;
  }
  // The watch uses painted chest armour and custom soles. Its long grip
  // is a battle pose only. Validate the entire wardrobe again after fitting.
  if (grip.profile === "streamered-leaf-spear")
    return scene === "battle" &&
      appearance.body === "male" &&
      !spare &&
      hasFittedBody(appearance) &&
      layers.some(
        ({ slot, profile }) =>
          slot === "CHEST" && profile === "sleeved-segmented-cuirass",
      ) &&
      layers.some(
        ({ slot, profile }) => slot === "feet" && profile === "shoes-9c8907d1e0",
      )
      ? grip.profile
      : undefined;
  if (
    !hasCombatBase(appearance) ||
    (grip.profile !== "sword" &&
      grip.profile !== "dagger" &&
      grip.profile !== "katana" &&
      grip.profile !== "axe" &&
      ((grip.profile !== "spear" &&
        grip.profile !== "paired-daggers" &&
        grip.profile !== "fan" &&
        grip.profile !== "sickle" &&
        grip.profile !== "whip" &&
        !(
          isOutsideSwing(grip.profile) &&
          (appearance.body === "male" ||
            (grip.profile !== "club" && grip.profile !== "trident"))
        )) ||
        scene !== "battle")) ||
    layers.some(
      (part) =>
        // The rear strap follows the brush through the landing.
        (scene === "ambush" &&
          appearance.body === "female" &&
          grip.profile === "katana" &&
          foxTails.includes(part.profile)) ||
        // The shield clears the axe head on the outer scabbard mount.
        (grip.profile === "axe" &&
          part.profile === "shield" &&
          !(appearance.body === "male" && spare?.profile === "katana")) ||
        // The upright recoil clears the split hem on the taller rig.
        (grip.profile === "axe" &&
          part.profile === "skirt" &&
          (appearance.body === "female" ||
            !(
              layers.some((layer) => layer.profile === "plate") ||
              (spare?.profile === "katana" &&
                layers.some(
                  (layer) => layer.slot === "THROWN" && layer.profile === "dagger",
                ) &&
                layers.some((layer) => layer.profile === "leather"))
            ))) ||
        (part.slot === "HAND_2" &&
          part.profile !== "armarmour" &&
          part.profile !== "gloves" &&
          !(
            part.mirror &&
            fitsBladePair(appearance.body, grip.profile, part.profile, scene, layers)
          )),
    )
  )
    return;
  return grip.profile;
};

const shoulderSpare = (profile: string) =>
  profile === "sword" || profile === "katana" || profile === "bow" || profile === "axe";

// Meet the open shoulder before the edge sweeps through the back strap.
// Measured contact seconds and root offsets in metres, by attacker then guard.
const outsideCuts = {
  male: {
    male: { seconds: 66 / 120, distance: 1.32, lateral: 0.26 },
    female: { seconds: 66 / 120, distance: 1.26, lateral: 0.3 },
  },
  female: {
    male: { seconds: 61 / 120, distance: 1.158, lateral: 0.418 },
    female: { seconds: 64 / 120, distance: 1.235, lateral: 0.22 },
  },
} as const;

// These grips open across the same shoulder as a long sheath.
const broadSpare = (profile: string) => profile === "fan" || profile === "club";

// The fan turns inside the mirror's rim. Catch the sickle at the upper
// arm before the defender's wrist crosses the hook.
const mirrorCuts = {
  fan: { seconds: 63 / 120, distance: 0.99, lateral: 0.02 },
  sickle: { seconds: 53 / 120, distance: 0.815, lateral: 0.49 },
} as const;

const compactSpare = (profile: string) =>
  profile === "whip" || profile === "paired-daggers" || profile === "fan";

// The high return from a horned helm or a mirror guard can catch the
// opposite curved strap. Keep that cut on the same line as a strapped axe.
const wideReturn = (attacker: SpriteAppearance | undefined, guard: SpriteAppearance) =>
  attacker?.body === "male" &&
  guard.body === "male" &&
  attacker.layers.some(
    ({ profile }) => profile === "weapon-f08fab6aa1" || profile === "helmet-horned",
  ) &&
  guard.layers.some(
    ({ slot, profile }) =>
      slot === "HAND_2" && (profile === "bow" || profile === "katana"),
  ) &&
  !guard.layers.some(({ profile }) => profile === "helmet-horned");

const lowAxeSpare = (profile: string) => profile === "dagger" || profile === "axe";

// Meet the shoulder before the spare sweeps across the edge.
const wideSpareCuts = {
  sword: { seconds: 62 / 120, distance: 1.305, lateral: 0.515 },
  katana: { seconds: 62 / 120, distance: 1.31, lateral: 0.545 },
} as const;

// The unarmed stance draws the shoulder back beneath the raised horns.
// Keep the guard-cycle variation while following that retreat in millimetres.
const unarmedSwordUnderHorns = spacing.male.male.swordUnderHorns.map(
  (distance) => distance - 3,
);

type OutsideCut = {
  /** Forward pitch in radians about the lead toe. */
  lean?: number;
  /** Lead toe distance from the root for a pitched thrust. */
  toeReach?: number;
  seconds: number;
  distance: number | readonly number[];
  lateral: number;
  approachPower?: number;
  recoveryPower?: number;
};

// Step inside the arc once the katana tip has dropped below the near horn.
// The same line clears a curved scabbard before the defender draws.
const lowKatanaCut = {
  seconds: 71 / 120,
  distance: 1.268,
  lateral: -0.014,
  approachPower: 9.5,
  recoveryPower: 7,
} as const;

/** Check the paired outfits that let a katana pass beneath the defender's helmet. */
export const katanaUnderHelmet = (
  attacker: SpriteAppearance | undefined,
  guard: SpriteAppearance,
) =>
  attacker?.body === "male" &&
  guard.body === "male" &&
  !attacker.npcOutfit &&
  !guard.npcOutfit &&
  guard.layers.some(({ profile }) => profile === "helmet-horned") &&
  guard.layers.some(({ profile }) => profile === "leather" || profile === "plate") &&
  guard.layers.some(
    ({ slot, profile }) =>
      slot === "HAND_1" &&
      (profile === "katana" ||
        profile === "fan" ||
        profile === "whip" ||
        profile === "dagger"),
  ) &&
  !hasRaisedHood(attacker) &&
  !hasExposedBeard(attacker) &&
  !hasExposedBeard(guard);

/** Resolve the attacker's outside swing against this particular guard. */
export const outsideCut = (
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
): OutsideCut | undefined => {
  const grip = primaryBlade(attacker, "battle");
  // At the low point of a bare guard the high sweep passes above the
  // head. Follow the leading shoulder through the same arc as a back strap.
  if (
    (grip === "sword" || grip === "katana") &&
    attacker.body === "male" &&
    guard.body === "female" &&
    !guard.layers.some(
      ({ slot }) =>
        slot === "hair" || slot === "HEAD" || slot === "HAND_1" || slot === "HAND_2",
    )
  )
    return outsideCuts.male.female;
  const reply = primaryBlade(guard, "battle");
  const highHelmet =
    guard.body === "male" &&
    guard.layers.some(({ profile }) => profile === "helmet-horned");
  // Meet the near shoulder before the spear sweeps the raised helm
  // or the spare behind it. Follow the height of the guard.
  if (
    grip === "spear" &&
    attacker.body === "male" &&
    guard.body === "male" &&
    guard.layers.some(
      ({ slot, profile }) =>
        profile === "helmet-horned" ||
        (slot === "HAND_2" && (shoulderSpare(profile) || profile === "spear")),
    )
  )
    return {
      seconds: 61 / 120,
      distance: spacing.male.male.spearUnderHorns,
      lateral: 0.55,
      approachPower: 3.5,
      recoveryPower: 4,
    };
  if (
    grip === "axe" &&
    attacker.body === "male" &&
    guard.body === "female" &&
    guard.layers.some(({ slot, profile }) => slot === "HAND_2" && lowAxeSpare(profile))
  )
    return { seconds: 64 / 120, distance: 1.04, lateral: 0.3 };
  // Meet the guard below the horns. The thrust reaches the cheek before
  // the head lifts. The longer edge tracks that lift through the guard cycle.
  if (attacker.body === "male" && highHelmet) {
    if (grip === "katana" && katanaUnderHelmet(attacker, guard)) return lowKatanaCut;
    if (grip === "paired-daggers" && reply)
      return { seconds: 76 / 120, distance: 1.1, lateral: 0.08 };
    if (grip === "dagger") return { seconds: 70 / 120, distance: 1.2, lateral: 0.02 };
    if (grip === "sword")
      return {
        seconds: 63 / 120,
        distance: reply ? spacing.male.male.swordUnderHorns : unarmedSwordUnderHorns,
        // The free hand can start its jab during the blade's recovery.
        lateral: reply ? 0.455 : 0.468,
        // Let the blade pass the front horn before the step reaches full extension.
        approachPower: 3.5,
        recoveryPower: reply ? 4 : 5,
      };
  }
  if (
    (grip === "sickle" || grip === "fan") &&
    attacker.body === "male" &&
    guard.body === "male" &&
    guard.layers.some(({ profile }) => profile === "weapon-f08fab6aa1")
  )
    // A counter can start before the sickle clears the leading fist.
    return grip === "sickle" && !reply
      ? { ...mirrorCuts.sickle, recoveryPower: 4 }
      : mirrorCuts[grip];
  // Meet the shoulder before the rising tip passes the curved sheath.
  if (
    guard.body === "male" &&
    (grip === "sword" || grip === "katana") &&
    guard.layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "katana")
  ) {
    if (grip === "sword" && attacker.body === "female" && (reply || highHelmet))
      return { seconds: 0.5, distance: 1.162, lateral: 0.5 };
    if (
      grip === "katana" &&
      attacker.body === "male" &&
      !reply &&
      guard.layers.some(({ profile }) => profile === "crown")
    )
      return wideSpareCuts.katana;
  }
  // A spear fastened beside a long spare protrudes into the first
  // cut before the defender brings it into the hand.
  if (
    (grip === "sword" || grip === "katana") &&
    attacker.body === "male" &&
    guard.body === "male" &&
    (guard.layers.some(
      ({ slot, profile }) =>
        slot === "HAND_2" &&
        (profile === "axe" || (shoulderSpare(profile) && reply === "spear")),
    ) ||
      wideReturn(attacker, guard)) &&
    reply
  )
    return wideSpareCuts[grip];
  if (
    (grip === "sword" || grip === "katana") &&
    guard.layers.some(
      ({ slot, profile }) =>
        (slot === "HAND_2" &&
          (shoulderSpare(profile) ||
            (((guard.body === "male" && broadSpare(profile)) ||
              (guard.body === "female" &&
                attacker.body === "male" &&
                compactSpare(profile))) &&
              !!reply))) ||
        (slot === "HAND_1" && profile === "bow"),
    )
  )
    return outsideCuts[attacker.body][guard.body];
  // Aim beside the fringe through the low point of the guard.
  // The curved tip needs a wider line than the straight edge.
  if (attacker.body === "male" && guard.body === "female") {
    if (grip === "sword") return { seconds: 70 / 120, distance: 1.23, lateral: 0.05 };
    if (grip === "katana") return { seconds: 70 / 120, distance: 1.22, lateral: 0.1 };
  }
  const secondKnife =
    grip === "dagger" &&
    attacker.layers.some(
      ({ slot, profile }) => slot === "HAND_2" && profile === "dagger",
    );
  if (grip === "dagger" && (reply || highHelmet || secondKnife)) {
    // Follow the cheek inside the hair or the raised hood.
    if (guard.body === "female")
      return attacker.body === "male"
        ? { seconds: 82 / 120, distance: 1.12, lateral: 0.1 }
        : {
            seconds: 82 / 120,
            distance: 1.064,
            lateral: 0.12,
            recoveryPower: secondKnife ? 2.4 : undefined,
          };
    if (hasRaisedHood(guard) || (attacker.body === "female" && highHelmet))
      return attacker.body === "male"
        ? { seconds: 82 / 120, distance: 1.17, lateral: 0.05 }
        : { seconds: 82 / 120, distance: 1.114, lateral: 0.035 };
  }
  // The taller fighter's thrust skims the fringe as the unarmed guard
  // dips. Follow the guard's head through the cycle at the impact frame.
  if (grip === "dagger" && guard.body === "female")
    return attacker.body === "male"
      ? { seconds: 82 / 120, distance: spacing.male.female.dagger, lateral: 0.015 }
      : { seconds: 82 / 120, distance: 1.034, lateral: 0.025 };
};

// A spear on the back rises into the same arc as the helmet rim.
const needsLowKatanaCut = (
  slot: SpriteAppearance["layers"][number]["slot"],
  profile: string,
) =>
  profile === "helmet-horned" ||
  profile === "crown" ||
  (slot === "HAND_2" && profile === "spear");

// A captain's ice set replaces the katana with a longer blade. Check
// the fitted grip before committing to the close cut below the rim.
const fitsLowKatanaCut = (
  grip: BattleBlade | undefined,
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
) =>
  grip === "katana" &&
  attacker.body === "male" &&
  guard.body === "male" &&
  !guard.npcOutfit &&
  fitEquipment(attacker.layers, attacker.body).some(
    ({ slot, profile }) => slot === "HAND_1" && profile === "katana",
  );

// A straight blade needs the taller attacker's hand path to reach below the
// helmet. The watch spear has a dedicated line past the near horn.
const highCounter = (
  grip: BattleBlade | undefined,
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
) => {
  if (guard.body !== "male" || guard.npcOutfit) return false;
  if (grip === "streamered-leaf-spear") return true;
  if (attacker.body !== "male") return false;
  if (grip === "dagger") return true;
  if (
    grip !== "sword" &&
    grip !== "leaf-spear" &&
    grip !== "patrol-leaf-spear" &&
    grip !== "caged-crystal-staff"
  )
    return false;
  return !hasExposedBeard(guard);
};

// The hood projects farther over the cheek than the rigid helmet.
// Only close once the edge has dropped below the fabric.
const underHornedHood = (
  grip: BattleBlade | undefined,
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
) =>
  !hasExposedBeard(guard) &&
  (fitsLowKatanaCut(grip, attacker, guard) ||
    (grip === "dagger" && highCounter(grip, attacker, guard)));

// A full beard fills the gap below the rim as the guard leans forward.
// A fitted mask replaces the beard on the visible rig.
const hasExposedBeard = (guard: SpriteAppearance) =>
  guard.layers.some(
    ({ profile }) => profile === "beard-full" || profile === "beard-long",
  ) && !guard.layers.some(({ profile }) => profile === "mask");

// These grips ride behind the arm on the high guard. The spear and flail
// are only stowable with a compatible throwing belt.
const strappedCounterWeapon = (
  slot: SpriteAppearance["layers"][number]["slot"],
  profile: string,
) =>
  (slot?.startsWith("ITEM_") && (profile === "bow" || profile === "sickle")) ||
  (slot === "HAND_2" && (profile === "weapon-a40f5c2bc7" || profile === "flail"));

const hoodedStrap = (guard: SpriteAppearance) =>
  guard.layers.some(({ profile }) => profile === "hooded-cloak") &&
  guard.layers.some(({ slot, profile }) => strappedCounterWeapon(slot, profile));

const forkedBlade = (blade: BattleBlade) =>
  blade === "conductor-fork" || blade === "dune-trident";

const sweepsBow = (blade: BattleBlade) =>
  forkedBlade(blade) || blade === "solstice-wheel" || blade === "warden-key";

// A long shaft or hook crosses the high shoulder before reaching the face.
// Hold the step until the tip has passed the outer end of the spare.
const crossesHighStrap = (
  blade: BattleBlade,
  slot: SpriteAppearance["layers"][number]["slot"],
  profile: string,
) => {
  if (slot !== "HAND_1" && slot !== "HAND_2") return false;
  if (profile === "bow") return sweepsBow(blade);
  if (slot !== "HAND_2") return false;
  if (profile === "sword" || profile === "katana") return blade === "silk-reaper";
  if (profile !== "axe" && profile !== "spear") return false;
  return (
    sweepsBow(blade) ||
    blade === "moon-crescent" ||
    blade === "silk-reaper" ||
    blade === "great-katana" ||
    (profile === "axe" && blade === "tide-trident")
  );
};

const raisedRim = (profile: string, high: boolean) =>
  profile === "helmet-horned" ||
  profile === "hood-horned" ||
  (high && profile === "wide-hat") ||
  profile === "crown";

// A spare hachiwara leaves less room to pass the jaw.
const beardOverSpare = (guard: SpriteAppearance) =>
  guard.layers.some(
    ({ slot, profile }) => slot === "HAND_2" && profile === "hachiwara",
  ) && hasExposedBeard(guard);

// These beards extend into the strike as the tall guard leans forward.
const needsJawClearance = (guard: SpriteAppearance) =>
  guard.body === "male" &&
  (guard.layers.some(({ profile }) => shirtBeards.has(profile)) ||
    beardOverSpare(guard));

// Keep the edge on the near arm while the blade passes the strapped gear.
// A shorter head needs the lead foot closer to the guard.
const shoulderStep = (grip: BattleBlade, high: boolean) => {
  switch (grip) {
    case "dune-trident":
    case "conductor-fork":
    case "warden-key":
      if (high) return { distance: 2.05, lateral: 0.035 };
      return grip === "dune-trident"
        ? { distance: 1.96, lateral: 0.035 }
        : { distance: grip === "conductor-fork" ? 2.01 : 1.995, lateral: 0.005 };
    case "great-katana":
    case "tide-trident":
      return high
        ? { distance: 1.635, lateral: 0.035 }
        : { distance: 1.57, lateral: 0 };
    case "weapon-c3921731e5":
      return high
        ? { distance: 1.535, lateral: 0.035 }
        : { distance: 1.47, lateral: 0.02 };
    case "sword-arming":
    case "axe":
      return high ? { distance: 1.36, lateral: 0.02 } : { distance: 1.32, lateral: 0 };
    case "cinder-sabre":
    case "studded-war-club":
      return high ? { distance: 1.26, lateral: 0.02 } : { distance: 1.23, lateral: 0 };
  }
};

// A thrust plants the forward foot behind the toe of a slash.
// Roll about that contact point to reach below a brim or full beard.
const daggerStep = (
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
): OutsideCut | undefined => {
  const high = guard.body === "male";
  const tall = attacker.body === "male";
  const jaw = beardOverSpare(guard);
  // A lone sword strap leaves the upright thrust clear of the brim.
  const bowOrAxe = guard.layers.some(
    ({ slot, profile }) =>
      (slot === "HAND_1" && profile === "bow") ||
      (slot === "HAND_2" && profile === "axe"),
  );
  const crowded = high
    ? guard.layers.some(
        ({ slot, profile }) =>
          shirtBeards.has(profile) ||
          (profile === "wide-hat" && bowOrAxe) ||
          (profile === "hood-horned" && (!tall || hasExposedBeard(guard))) ||
          (!tall &&
            (profile === "helmet-horned" || strappedCounterWeapon(slot, profile))),
      )
    : guard.layers.some(({ profile }) => raisedRim(profile, false));
  if ((!crowded && !jaw) || primaryBlade(attacker, "battle", true) !== "dagger") return;

  // Shorten the sweep past the lower jaw on both sides of contact.
  const narrow = jaw && !high;
  const power = narrow ? 14 : 9;
  return {
    seconds: 70 / 120,
    lean: 0.31,
    toeReach: tall ? 0.404 : 0.38,
    distance: tall ? (high ? 1.58 : 1.51) : high ? 1.49 : 1.415,
    lateral: narrow ? 0.005 : tall ? 0.065 : 0.035,
    approachPower: power,
    recoveryPower: power,
  };
};

// Reach below the brim with the point or the head of the weapon.
// The shorter stride closes on the upper arm one frame earlier.
const insideStep = (grip: BattleBlade, tall: boolean, high: boolean) => {
  if (grip === "paired-katana") return tall ? (high ? 1.34 : 1.29) : high ? 1.24 : 1.19;
  if (tall) {
    if (high && grip === "sickle") return 0.968;
    if (high && (grip === "notched-field-blade" || grip === "frost-crescent-cleaver"))
      return 0.995;
    if (grip === "ice-cleaver") return high ? 1.21 : 1.14;
    if (grip === "bell-hammer") return 1.17;
    return;
  }
  if (grip === "sword" || grip === "katana" || grip === "leaf-spear")
    return high ? 1.44 : 1.39;
  if (grip === "elemental-staff" || grip === "jewel-staff") return high ? 1.39 : 1.36;
};

// With the short guard's spare beside the jaw, the edge has to meet
// the upper arm from below. Keep the lead toe planted during the lean.
const jawStep = (
  grip: BattleBlade,
  tall: boolean,
  ice: boolean,
): OutsideCut | undefined => {
  // Keep the broad striking faces clear until the final turn of the wrist.
  const wheel = grip === "solstice-wheel";
  const deep =
    tall &&
    (ice ||
      grip === "sword" ||
      grip === "tide-trident" ||
      grip === "weapon-c3921731e5");
  const power = deep || wheel ? 18 : 14;
  const timing = {
    seconds: (tall ? 70 : 69) / 120,
    approachPower: power,
    recoveryPower: power,
    lean: deep || wheel ? 0.425 : 0.365,
    toeReach: tall ? (deep ? 0.494 : 0.491) : wheel ? 0.464 : 0.46,
  };
  if (!tall) {
    if (grip === "paired-katana") return { ...timing, distance: 1.24, lateral: -0.025 };
    if (grip === "sword" || grip === "katana" || grip === "leaf-spear")
      return { ...timing, distance: 1.42, lateral: -0.055 };
    if (grip === "elemental-staff" || grip === "jewel-staff")
      return { ...timing, distance: 1.46, lateral: -0.065 };
    if (wheel) return { ...timing, distance: 1.985, lateral: -0.145 };
    if (grip === "moon-crescent") return { ...timing, distance: 1.92, lateral: -0.045 };
    if (grip === "silk-reaper") return { ...timing, distance: 1.74, lateral: -0.045 };
    return;
  }
  if (ice) return { ...timing, distance: 1.735, lateral: 0.02 };
  if (grip === "sword") return { ...timing, distance: 1.65, lateral: -0.005 };
  if (grip === "katana") return { ...timing, distance: 1.6, lateral: 0.01 };
  if (grip === "great-katana") return { ...timing, distance: 1.53, lateral: 0 };
  if (grip === "paired-katana") return { ...timing, distance: 1.3, lateral: 0 };
  if (grip === "ice-cleaver" || grip === "bell-hammer")
    return { ...timing, distance: 1.2, lateral: 0 };
  if (
    grip === "leaf-spear" ||
    grip === "streamered-leaf-spear" ||
    grip === "patrol-leaf-spear" ||
    grip === "caged-crystal-staff"
  )
    return { ...timing, distance: 1.46, lateral: -0.015 };
  if (grip === "dune-trident" || grip === "conductor-fork" || grip === "warden-key")
    return { ...timing, distance: 2.05, lateral: grip === "warden-key" ? -0.1 : 0 };
  if (grip === "tide-trident") return { ...timing, distance: 1.77, lateral: -0.045 };
  if (grip === "weapon-c3921731e5")
    return { ...timing, distance: 1.715, lateral: -0.015 };
  if (grip === "notched-field-blade" || grip === "frost-crescent-cleaver")
    return { ...timing, seconds: 58 / 120, lean: 0.1, distance: 0.905, lateral: 0.315 };
  if (grip === "sickle")
    return { ...timing, seconds: 54 / 120, lean: 0.09, distance: 0.88, lateral: 0.385 };
};

// A level slash catches a raised rim on the way in or on the return.
// Lean into the upper arm from the planted foot. The ice blade extends
// past the ordinary katana and needs extra room outside the guard.
const shoulderCut = (
  grip: BattleBlade | undefined,
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
): OutsideCut | undefined => {
  if (!grip || !attacker.npcOutfit || guard.npcOutfit) return;
  if (grip === "dagger") return daggerStep(attacker, guard);
  const curved =
    grip === "silk-reaper" || grip === "moon-crescent" || grip === "solstice-wheel";
  const high = guard.body === "male";
  const tall = attacker.body === "male";
  const inside = insideStep(grip, tall, high);
  if (!tall && !curved && !inside) return;
  const underRim = clearsHeaddress(grip, attacker.body);
  const rim = guard.layers.some(
    ({ profile }) =>
      raisedRim(profile, high) &&
      (profile !== "crown" || (!underRim && (!high || grip !== "silk-reaper"))),
  );
  const strap =
    high &&
    (hoodedStrap(guard) ||
      guard.layers.some(
        ({ slot, profile }) => slot === "HAND_2" && profile === "spear",
      ));
  const beard = needsJawClearance(guard) && !clearsBeard(grip, attacker);
  const step = shoulderStep(grip, high);
  // A strapped bow or sickle crosses the line to the shoulder. A long
  // beard also closes the inside path around a stowed axe or spear.
  const hookedHood =
    grip === "silk-reaper" &&
    guard.layers.some(({ profile }) => profile === "hooded-cloak");
  const spare =
    high &&
    (step || curved || inside) &&
    guard.layers.some(
      ({ slot, profile }) =>
        strappedCounterWeapon(slot, profile) ||
        (hookedHood && slot === "HAND_2" && profile === "sword") ||
        (crossesHighStrap(grip, slot, profile) && hasExposedBeard(guard)),
    );
  // The tines span the head of the stowed axe at the lower shoulder.
  const lowAxe =
    !high &&
    forkedBlade(grip) &&
    guard.layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "axe");
  const lowSheath =
    !high &&
    grip === "ice-cleaver" &&
    !rim &&
    guard.layers.some(({ slot, profile }) => slot === "HAND_2" && profile === "katana");
  const lowBeard = !high && beardOverSpare(guard);
  if (
    (!rim && !strap && !beard && !spare && !lowBeard && !lowAxe && !lowSheath) ||
    primaryBlade(attacker, "battle", true) !== grip
  )
    return;
  const ice =
    grip === "katana" &&
    fitEquipment(attacker.layers, attacker.body).some(
      ({ slot, profile }) => slot === "HAND_1" && profile === "ice-katana",
    );
  if (lowBeard && !rim) {
    const jaw = jawStep(grip, tall, ice);
    if (jaw) return jaw;
  }
  if (inside) {
    // The cleaver already clears a lower horn on the ordinary sweep.
    if (
      high
        ? !beard &&
          !spare &&
          !guard.layers.some(({ profile }) => profile === "wide-hat")
        : !lowSheath && (!rim || clearsLowHorns(grip, attacker))
    )
      return;
    // A compact hook reaches the arm earlier, before the free hand closes.
    if (
      grip === "sickle" ||
      grip === "notched-field-blade" ||
      grip === "frost-crescent-cleaver"
    )
      return {
        seconds: (grip === "sickle" ? 54 : 58) / 120,
        distance: inside,
        lateral: grip === "sickle" ? 0.34 : 0.3,
        lean: grip === "sickle" ? 0.09 : 0.1,
        approachPower: 12,
        recoveryPower: 12,
      };
    return {
      seconds: (tall ? 70 : 69) / 120,
      toeReach: tall ? undefined : 0.46,
      lean: tall ? (high ? 0.31 : 0.29) : 0.295,
      lateral: tall
        ? grip === "bell-hammer"
          ? 0
          : -0.025
        : high && grip === "paired-katana"
          ? -0.025
          : -0.07,
      distance: inside,
      approachPower: 12,
      recoveryPower: 12,
    };
  }
  const timing = { seconds: 70 / 120, approachPower: 9, recoveryPower: 9 };
  // The curved head reaches the arm on the shorter stride. Move
  // through the last part of the step after the haft passes the guard.
  if (curved) {
    if (!beard && !rim && !spare) return;
    const fullJaw = high && grip !== "silk-reaper" && hasExposedBeard(guard);
    return {
      seconds: 69 / 120,
      toeReach: 0.46,
      lean: fullJaw ? 0.365 : 0.295,
      lateral: fullJaw ? -0.085 : -0.06,
      distance: fullJaw ? 1.875 : grip === "silk-reaper" ? 1.665 : 1.82,
      approachPower: 14,
      recoveryPower: 14,
    };
  }
  // Close below the jaw. The axe haft needs room on the inside,
  // while the head of the club passes outside the elbow.
  if (lowBeard) {
    if (rim) return;
    if (grip === "sword-arming" || grip === "cinder-sabre")
      return { ...timing, lean: 0.31, distance: 1.15, lateral: 0 };
    if (grip === "axe") return { ...timing, lean: 0.31, distance: 1.285, lateral: 0.1 };
    if (grip === "studded-war-club")
      return { ...timing, lean: 0.31, distance: 1.27, lateral: -0.19 };
    return;
  }
  if (ice) {
    if (!rim && !strap) return;
    if (high) return { ...timing, lean: 0.31, distance: 1.745, lateral: 0.035 };
    // Sweep past the near horn before straightening the lead leg.
    if (guard.layers.some(({ profile }) => profile === "helmet-horned"))
      return {
        ...timing,
        lean: 0.28,
        distance: 1.67,
        lateral: 0.075,
        recoveryPower: 6,
      };
    return { ...timing, lean: 0.28, distance: 1.685, lateral: 0.045 };
  }
  // Keep the close cut where the edge already clears a rigid helmet
  // or fits under the hood without passing through a beard.
  if (
    high &&
    !beard &&
    !spare &&
    !guard.layers.some(
      ({ profile }) =>
        profile === "wide-hat" ||
        (profile === "crown" && sweepsBow(grip)) ||
        (profile === "hood-horned" &&
          !underRim &&
          !underHornedHood(grip, attacker, guard)) ||
        (profile === "helmet-horned" &&
          !underRim &&
          grip !== "katana" &&
          !highCounter(grip, attacker, guard)),
    )
  )
    return;
  if (step) return { ...timing, lean: high ? 0.31 : 0.29, ...step };
  if (grip === "katana" || grip === "sword")
    return high
      ? { ...timing, lean: 0.31, distance: 1.6, lateral: 0 }
      : { ...timing, lean: 0.28, distance: 1.55, lateral: -0.01 };
  if (
    grip === "leaf-spear" ||
    grip === "patrol-leaf-spear" ||
    grip === "streamered-leaf-spear" ||
    grip === "caged-crystal-staff"
  )
    return high
      ? { ...timing, lean: 0.31, distance: 1.57, lateral: -0.02 }
      : { ...timing, lean: 0.28, distance: 1.52, lateral: -0.03 };
};

// Step around the extended guard while keeping the blade on the source
// clip's contact frame. The wide sleeves need a later final step.
const jabGuardCut = (
  grip: "whip" | "sickle" | "fan" | "paired-daggers",
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
): Partial<OutsideCut> => {
  const wears = (name: string) => guard.layers.some(({ profile }) => profile === name);
  const male = attacker.body === "male";
  const low = guard.body === "female";
  const turn = { approachPower: 4, recoveryPower: 4 };
  if (grip === "whip") {
    const swing = { approachPower: 4, recoveryPower: 2.4 };
    return low ? { ...swing, distance: 1.24, lateral: 0.04 } : swing;
  }
  if (grip === "sickle") {
    if (low)
      return male
        ? { ...turn, seconds: 53 / 120, distance: 0.8, lateral: 0.46 }
        : { ...turn, seconds: 58 / 120, distance: 0.75, lateral: 0.38 };
    const barrel = wears("cooper-regalia");
    if (male)
      return {
        ...turn,
        seconds: 51 / 120,
        distance: barrel || wears("icebranch-crown") ? 0.82 : 0.77,
        lateral: 0.5,
      };
    if (wears("linen-wrappings"))
      return {
        seconds: 52 / 120,
        distance: 0.79,
        lateral: 0.4,
        approachPower: 7,
        recoveryPower: 4,
      };
    const flame = wears("flame-fists");
    return {
      seconds: 52 / 120,
      distance: flame ? 0.78 : 0.77,
      lateral: flame ? 0.44 : barrel ? 0.46 : 0.448,
      approachPower: barrel || flame ? 10 : 7,
      recoveryPower: 4,
    };
  }
  if (grip === "fan") {
    if (!male && wears("crystal-guardian-armor"))
      return {
        seconds: 56 / 120,
        distance: 1.07,
        lateral: 0.2,
        approachPower: 7,
        recoveryPower: 6,
      };
    if (wears("icebranch-crown"))
      return { ...turn, distance: male ? 1.06 : 1.02, lateral: -0.02 };
    return { ...turn, distance: male ? 0.98 : 0.96, lateral: 0.06 };
  }
  if (wears("beard-full"))
    return {
      lean: 0.33,
      distance: male ? 1.59 : 1.5,
      lateral: male ? -0.06 : 0.02,
      approachPower: 7,
      recoveryPower: 6,
    };
  if (wears("daybreak-crown"))
    return {
      lean: male ? 0.27 : 0.17,
      distance: male ? 1.38 : 1.23,
      lateral: male ? 0.06 : 0.12,
      approachPower: 7,
      recoveryPower: 6,
    };
  if (wears("headwear-1a68ad54cb"))
    return {
      lean: 0.17,
      distance: male ? 1.33 : 1.24,
      lateral: male ? 0.08 : 0.1,
      approachPower: 7,
      recoveryPower: 6,
    };
  if (wears("thatch-hat"))
    return { ...turn, distance: male ? 1.11 : 0.98, lateral: male ? 0.08 : 0.1 };
  return { ...turn, distance: male ? 1.08 : 1.01, lateral: male ? 0.08 : 0.1 };
};

/**
 * A drawn field guard presents the shoulder and face earlier than a free hand.
 * Approach along the outside edge and withdraw before the returning weapon meets
 * the other fighter's leading arm.
 */
export const encounterCut = (
  attacker: SpriteAppearance,
  guard: SpriteAppearance,
  isNpcAttacker: boolean,
  isDuel: boolean,
  outsideGrips?: readonly BattleBlade[],
): Partial<OutsideCut> | undefined => {
  const grip = primaryBlade(attacker, "battle", isNpcAttacker);
  // Keep the shaft clear of the leading cuff even on a free-handed guard.
  if (!isNpcAttacker && grip === "spear" && attacker.body === "female")
    return { approachPower: 4, recoveryPower: 2.4 };
  // Closing later clears the stowed gear during the sweep without moving
  // the contact frame. A drawn blade needs its own approach and recovery.
  const outsideJab = !isDuel && !isNpcAttacker && grip && outsideGrips?.includes(grip);
  if (
    outsideJab &&
    (grip === "whip" ||
      grip === "fan" ||
      grip === "sickle" ||
      grip === "paired-daggers")
  )
    return jabGuardCut(grip, attacker, guard);
  // The hook turns just ahead of the wrist as it passes the raised fist.
  if (outsideJab && grip === "hachiwara" && guard.body === "male")
    return { approachPower: 4, recoveryPower: 2.4 };
  if (outsideJab && (grip === "trident" || grip === "club" || grip === "flail")) {
    const wears = (name: string) =>
      guard.layers.some(({ profile }) => profile === name);
    // Keep the fork below the crest and clear of the beard on recovery.
    if (grip === "trident") {
      if (wears("daybreak-crown"))
        return {
          lean: 0.27,
          distance: 1.54,
          lateral: -0.02,
          approachPower: 7,
          recoveryPower: 6,
        };
      if (wears("headwear-1a68ad54cb"))
        return { distance: 1.19, lateral: 0.08, approachPower: 4, recoveryPower: 4 };
      if (wears("beard-full"))
        return { distance: 1.1, lateral: 0.1, approachPower: 4, recoveryPower: 4 };
    }
    if (grip === "club") {
      if (wears("cooper-regalia"))
        return { distance: 1.03, lateral: 0.12, approachPower: 4, recoveryPower: 2.4 };
      if (wears("crystal-guardian-armor"))
        return { distance: 1.05, lateral: 0.02, approachPower: 5, recoveryPower: 4 };
      if (wears("ragged-wrap-tunic"))
        return { distance: 1.06, lateral: 0.06, approachPower: 4, recoveryPower: 4 };
      if (wears("daybreak-crown"))
        return { distance: 0.83, lateral: 0.26, approachPower: 4, recoveryPower: 4 };
    }
    if (
      grip === "flail" &&
      attacker.body === "male" &&
      (wears("thatch-hat") || wears("tunic-26461ceca3"))
    )
      return { distance: 0.93, lateral: 0.24, approachPower: 5, recoveryPower: 4 };
    if (grip === "flail" && attacker.body === "female")
      return wears("cooper-regalia")
        ? { distance: 0.95, lateral: 0.15, approachPower: 6, recoveryPower: 6 }
        : { approachPower: 6, recoveryPower: 2.4 };
    return { approachPower: 4, recoveryPower: 2.4 };
  }
  if (!isDuel && !outsideJab) {
    if (!isNpcAttacker || guard.npcOutfit) return;
    const shoulder = shoulderCut(grip, attacker, guard);
    if (shoulder) return shoulder;
    // Clear the jaw before the guard leans back into the cleaver.
    if (grip === "ice-cleaver" && needsJawClearance(guard))
      return { lateral: 0.02, approachPower: 6, recoveryPower: 12 };
    // The hood over a strapped weapon projects into the helmet's arc.
    const underHood = hoodedStrap(guard);
    const hornedHood =
      guard.layers.some(({ profile }) => profile === "hood-horned") &&
      underHornedHood(grip, attacker, guard);
    if (
      (hornedHood ||
        underHood ||
        guard.layers.some(({ slot, profile }) => needsLowKatanaCut(slot, profile))) &&
      fitsLowKatanaCut(grip, attacker, guard)
    )
      return hornedHood
        ? { ...lowKatanaCut, lateral: -0.028, approachPower: 14, recoveryPower: 14 }
        : lowKatanaCut;
    // Meet the cheek under the near horn. The long shaft passes the
    // helmet on both sides of the contact frame.
    if (
      (hornedHood ||
        underHood ||
        guard.layers.some(({ profile }) => profile === "helmet-horned")) &&
      highCounter(grip, attacker, guard)
    ) {
      // Let the straight edge descend inside the horn before closing.
      // Pull back along the same line before the helmet dips into the tip.
      if (grip === "sword")
        return {
          seconds: 71 / 120,
          distance: 1.252,
          lateral: -0.031,
          approachPower: 9,
          recoveryPower: 10,
        };
      if (grip === "dagger")
        return {
          seconds: 64 / 120,
          distance: 1.146,
          lateral: 0.146,
          approachPower: hornedHood ? 14 : 6,
          recoveryPower: hornedHood ? 14 : 7,
        };
      // The crystal head stops short of the spear point. Approach closer
      // to the cheek and clear the rim before the guard lifts.
      if (grip === "caged-crystal-staff")
        return {
          seconds: 64 / 120,
          distance: 1.301,
          lateral: 0.372,
          approachPower: 12,
          recoveryPower: 10,
        };
      return {
        seconds: 64 / 120,
        distance: 1.323,
        lateral: 0.38,
        // The bare leaf point passes closer to the rim on the inbound arc.
        approachPower: grip === "streamered-leaf-spear" ? 8 : 10,
        recoveryPower: 9,
      };
    }
    if (
      grip &&
      guard.body === "male" &&
      guard.layers.some(({ slot, profile }) => crossesHighStrap(grip, slot, profile))
    )
      return { approachPower: 12 };
    let power: number | undefined;
    for (const { slot, profile } of guard.layers) {
      if (profile === "gloves" || profile === "armarmour") continue;
      if (strappedCounterWeapon(slot, profile)) {
        power = 6;
        continue;
      }
      if (slot === "HAND_1" && profile !== "bow") return;
      if (slot === "HAND_1" || slot === "HAND_2") {
        // A high hilt needs the extra clearance only on the inbound arc.
        if (shoulderSpare(profile) || profile === "spear" || profile === "hachiwara")
          power = 6;
        else power ??= 4;
      } else if (profile === "weapon-f08fab6aa1" && grip === "sickle") {
        // The hook can sweep behind the forearm mirror before contact.
        power = 6;
      } else if (
        profile === "crown" ||
        profile === "helmet-horned" ||
        (profile === "hood-horned" && guard.body === "male")
      )
        power ??= 4;
    }
    return power ? { approachPower: power } : undefined;
  }
  if (isDuel && !isNpcAttacker && isHookCarrier(attacker)) {
    // Let the hook pass the shield before the wrist closes on the tunic.
    if (
      grip === "hachiwara" &&
      guard.layers.some(({ profile }) => profile === "riveted-roundshield")
    )
      return { approachPower: 5 };
    // Keep the tip outside the hanging beard as it turns upward.
    if (guard.layers.some(({ profile }) => profile === "tide-beard")) {
      if (grip === "whip") return { lateral: -0.09, recoveryPower: 4 };
      if (grip === "hachiwara" && attacker.body === "male") return { recoveryPower: 9 };
    }
  }
  if (isNpcAttacker) {
    // Stay outside the high strap until the edge passes the bow or sword.
    const highStrap =
      isDuel &&
      isHookCarrier(guard) &&
      guard.layers.some(
        ({ slot, profile }) =>
          slot === "HAND_2" &&
          (guard.body === "male" ? profile === "bow" : profile === "sword"),
      );
    const retreat =
      grip === "frost-crescent-cleaver" ||
      grip === "notched-field-blade" ||
      grip === "sickle"
        ? 4
        : grip === "axe"
          ? 2.4
          : undefined;
    if (highStrap)
      return { approachPower: guard.body === "male" ? 8 : 5, recoveryPower: retreat };
    if (retreat) return { recoveryPower: retreat };
    return;
  }
  const low = guard.body === "female";
  if (grip === "sickle") {
    const arc =
      attacker.body === "male"
        ? low
          ? { seconds: 53 / 120, distance: 0.725, lateral: 0.56 }
          : { seconds: 51 / 120, distance: 0.755, lateral: 0.56 }
        : low
          ? { seconds: 58 / 120, distance: 0.755, lateral: 0.38 }
          : { seconds: 52 / 120, distance: 0.77, lateral: 0.45 };
    return { ...arc, approachPower: 4, recoveryPower: 4 };
  }
  if (grip === "axe") {
    const arc =
      attacker.body === "male"
        ? low
          ? { seconds: 69 / 120, distance: 0.975, lateral: 0.02 }
          : { seconds: 61 / 120, distance: 1.1, lateral: 0.45 }
        : low
          ? { seconds: 58 / 120, distance: 0.98, lateral: 0.5 }
          : { seconds: 61 / 120, distance: 1.1, lateral: 0.29 };
    return { ...arc, approachPower: 4, recoveryPower: 2.4 };
  }
  if (grip === "flail") {
    // Lead with the flail head so the handle passes outside the shoulder.
    const distance = low ? (attacker.body === "male" ? 0.927 : 0.885) : 0.95;
    const lateral = attacker.body === "male" ? (low ? 0.2 : 0.235) : 0.15;
    return { distance, lateral, approachPower: 4, recoveryPower: 2.4 };
  }
  if (grip === "club" || grip === "fan" || grip === "trident")
    return { approachPower: 4, recoveryPower: 2.4 };
  if (grip === "paired-daggers") return { recoveryPower: 4 };
  if (grip === "dagger") {
    if (guard.body === "female")
      return attacker.body === "male"
        ? { seconds: 82 / 120, distance: 1.13, lateral: 0.075 }
        : { seconds: 82 / 120, distance: 1.064, lateral: 0.12 };
    const thrust =
      attacker.body === "female"
        ? { seconds: 82 / 120, distance: 1.114, lateral: 0.035 }
        : { seconds: 82 / 120, distance: 1.2, lateral: 0 };
    // Delay the last step until the knife clears the raised forearm.
    return outsideJab ? { ...thrust, approachPower: 4, recoveryPower: 2.4 } : thrust;
  }
  if (grip === "sword" || grip === "katana") {
    // The short guard brings the forehead ahead of the long sweeping edge.
    if (attacker.body === "female" && guard.body === "female")
      return { seconds: 68 / 120, distance: 1.21, lateral: 0 };
    return outsideCut(attacker, guard);
  }
};

type BattleBlade = NonNullable<ReturnType<typeof primaryBlade>>;
// These grips require a clear forearm on a free-handed defender.
const requiresOpenGuard = (blade: BattleBlade) =>
  isOutsideSwing(blade) ||
  blade === "spear" ||
  blade === "paired-daggers" ||
  blade === "fan" ||
  blade === "sickle" ||
  blade === "whip";

// A returning hook or a second left knife catches the forward grip.
const compatibleGrips = (first: BattleBlade, second: BattleBlade) =>
  !isOutsideSwing(first) &&
  !isOutsideSwing(second) &&
  !isEncounterWeapon(first) &&
  !isEncounterWeapon(second) &&
  first !== "streamered-leaf-spear" &&
  second !== "streamered-leaf-spear" &&
  !(
    first === "paired-daggers" &&
    (second === "sickle" || second === "paired-daggers")
  ) &&
  !(second === "paired-daggers" && first === "sickle");

const clearsSpare = (
  guard: SpriteAppearance,
  incoming: BattleBlade,
  drawn: boolean,
  attacker?: SpriteAppearance,
) =>
  guard.layers.every(({ slot, profile }) => {
    if (slot !== "HAND_2" || profile === "gloves" || profile === "armarmour")
      return true;
    // The point of the spear sweeps the far shoulder before impact.
    if (requiresOpenGuard(incoming))
      return (
        drawn &&
        (incoming !== "spear" ||
          !shoulderSpare(profile) ||
          (attacker?.body === "male" && guard.body === "male"))
      );
    if (incoming === "axe") {
      if (!drawn) return guard.body === "male";
      if (attacker?.body === "male" && lowAxeSpare(profile)) return true;
      // The axe head passes through a high spare on the lower shoulder.
      return (
        profile !== "dagger" &&
        (guard.body === "male" ||
          profile === "paired-daggers" ||
          (profile === "sword" &&
            !guard.layers.some(
              (item) => item.slot === "HAND_1" && item.profile === "fan",
            )))
      );
    }
    if ((incoming === "sword" || incoming === "katana") && shoulderSpare(profile))
      return (
        profile !== "axe" ||
        !drawn ||
        guard.body === "female" ||
        attacker?.body === "male"
      );
    // Short spares sit below the long cut once the right shoulder opens.
    return (
      incoming === "dagger" ||
      profile === "dagger" ||
      (drawn &&
        profile === "hachiwara" &&
        guard.layers.some(
          ({ slot, profile }) => slot === "HAND_1" && profile === "dagger",
        )) ||
      (drawn &&
        guard.body === "female" &&
        attacker?.body === "male" &&
        compactSpare(profile) &&
        (incoming === "sword" ||
          (incoming === "katana" &&
            !attacker.layers.some(
              ({ slot, profile }) => slot === "HAND_2" && profile === "katana",
            )))) ||
      (drawn &&
        guard.body === "male" &&
        (broadSpare(profile) ||
          profile === "whip" ||
          profile === "sickle" ||
          profile === "paired-daggers"))
    );
  });

// A bow leaves both hands free for a jab. Check its strap and any
// spare against the incoming cut before allowing the counter.
const clearsCounterCarry = (
  guard: SpriteAppearance,
  incoming: BattleBlade,
  attacker?: SpriteAppearance,
) => {
  if (
    isOutsideSwing(incoming) ||
    incoming === "streamered-leaf-spear" ||
    isEncounterWeapon(incoming)
  )
    return false;
  if (!attacker && (incoming === "spear" || incoming === "axe")) return false;
  const clear = guard.layers.every(({ slot, profile }) => {
    if (attacker && guard.body === "male" && profile === "crown")
      return (
        incoming !== "paired-daggers" &&
        (incoming !== "katana" || attacker.body === "male") &&
        !guard.layers.some((item) => item.profile === "wide-hat")
      );
    if (attacker && fittedScarf(slot, profile)) return true;
    if (attacker && guard.body === "male" && profile === "helmet-horned")
      return (
        incoming !== "paired-daggers" && clearsHornedGuard(guard, incoming, attacker)
      );
    if (blocksBlade(guard.body, slot, profile)) return false;
    // The higher sweep crosses above the mirror on the leading arm.
    if (profile === "shield" || profile === "weapon-f08fab6aa1")
      return (
        (incoming !== "fan" && incoming !== "sickle") ||
        (profile === "weapon-f08fab6aa1" && attacker?.body === "male")
      );
    if (slot !== "HAND_1" && slot !== "HAND_2") return true;
    if (profile === "armarmour" || profile === "gloves") return true;
    // Only the high spear line clears a spare above the shoulder.
    // The bow on the opposite strap still projects into the sweep.
    if (incoming === "spear" && shoulderSpare(profile))
      return slot === "HAND_2" && attacker?.body === "male" && guard.body === "male";
    if (slot === "HAND_1") return profile === "bow";
    // The axe catches a sheath lower on the back of the shorter stance.
    if (
      incoming === "axe" &&
      guard.body === "female" &&
      (profile === "sword" ||
        profile === "katana" ||
        profile === "hachiwara" ||
        (lowAxeSpare(profile) && attacker?.body !== "male"))
    )
      return false;
    // A second knife leaves no room for the returning fist on the lower cut.
    if (profile === "axe")
      return (
        !!attacker &&
        incoming !== "sword" &&
        incoming !== "katana" &&
        incoming !== "paired-daggers"
      );
    return (
      profile === "dagger" ||
      profile === "katana" ||
      profile === "sword" ||
      isFlatCarry(profile)
    );
  });
  return clear && unarmedGuard(guard, "stowed");
};

const needsShoulderCheck = (guard: SpriteAppearance, incoming: BattleBlade) =>
  guard.layers.some(
    ({ slot, profile }) =>
      fittedScarf(slot, profile) ||
      (profile === "helmet-horned" &&
        (incoming === "axe" || incoming === "sword" || incoming === "dagger")) ||
      ((incoming === "sword" || incoming === "katana") &&
        slot === "HAND_2" &&
        broadSpare(profile)),
  );

const hasRaisedHood = (look: SpriteAppearance) =>
  look.layers.some(({ profile }) => profile === "hood-horned");

// A crown on the lower guard reaches the same part of the arc as
// the higher guard's horns. Keep the wide and descending cuts outside.
const clearsHeaddress = (grip: BattleBlade, attacker: SpriteAppearance["body"]) => {
  if (grip === "paired-katana") return true;
  return attacker === "female"
    ? grip === "elemental-staff" ||
        grip === "jewel-staff" ||
        grip === "katana" ||
        grip === "leaf-spear" ||
        grip === "sword"
    : grip === "axe" ||
        grip === "bell-hammer" ||
        grip === "cinder-sabre" ||
        grip === "frost-crescent-cleaver" ||
        grip === "ice-cleaver" ||
        grip === "notched-field-blade" ||
        grip === "sickle" ||
        grip === "studded-war-club" ||
        grip === "sword-arming";
};

// These short cuts meet the arm below the rim of the lower guard.
// Check the fitted grip before passing a curved sheath on the same side.
const clearsLowHorns = (grip: BattleBlade, attacker: SpriteAppearance) =>
  attacker.body === "male" &&
  (grip === "sickle" ||
    grip === "bell-hammer" ||
    grip === "notched-field-blade" ||
    grip === "frost-crescent-cleaver" ||
    grip === "ice-cleaver") &&
  primaryBlade(attacker, "battle", true) === grip;

// The wider paths pass outside the jaw on the taller guard. The ice
// katana has a distinct arc despite sharing the ordinary katana cue.
const clearsBeard = (grip: BattleBlade, attacker: SpriteAppearance) =>
  attacker.body === "female"
    ? grip === "solstice-wheel" || grip === "paired-katana"
    : grip === "axe" ||
      grip === "ice-cleaver" ||
      grip === "sickle" ||
      grip === "notched-field-blade" ||
      forkedBlade(grip) ||
      grip === "warden-key" ||
      (grip === "katana" &&
        fitEquipment(attacker.layers, attacker.body).some(
          ({ slot, profile }) => slot === "HAND_1" && profile === "ice-katana",
        ));

const clearsEncounterCarry = (
  guard: SpriteAppearance,
  incoming: BattleBlade,
  attacker: SpriteAppearance,
) => {
  if (!unarmedGuard(guard, "stowed")) return false;
  if (
    !isEncounterWeapon(incoming) &&
    incoming !== "streamered-leaf-spear" &&
    incoming !== "paired-katana" &&
    incoming !== "ice-cleaver" &&
    incoming !== "great-katana" &&
    incoming !== "dagger" &&
    incoming !== "sickle" &&
    incoming !== "axe" &&
    incoming !== "katana" &&
    incoming !== "sword"
  )
    return false;
  const high = guard.body === "male";
  const highKatana = incoming === "katana" && attacker.body === "male";
  const shoulder = shoulderCut(incoming, attacker, guard);
  const lowHorns =
    !high &&
    !guard.npcOutfit &&
    guard.layers.some(
      ({ profile }) => profile === "hood-horned" || profile === "helmet-horned",
    ) &&
    clearsLowHorns(incoming, attacker);
  return guard.layers.every(({ slot, profile }) => {
    if (shoulder && raisedRim(profile, high)) return true;
    if (lowHorns && (profile === "hood-horned" || profile === "helmet-horned"))
      return true;
    if (high && !guard.npcOutfit && shirtBeards.has(profile))
      return !!shoulder || clearsBeard(incoming, attacker);
    if (profile === "hood-horned" && underHornedHood(incoming, attacker, guard))
      return true;
    if (profile === "helmet-horned" && highCounter(incoming, attacker, guard))
      return true;
    if (needsLowKatanaCut(slot, profile) && fitsLowKatanaCut(incoming, attacker, guard))
      return true;
    if (!guard.npcOutfit && fittedScarf(slot, profile)) return true;
    if (strappedCounterWeapon(slot, profile)) {
      if (!high || guard.npcOutfit || (attacker.body !== "male" && !shoulder))
        return false;
      if (highKatana)
        return (
          !!shoulder ||
          !hoodedStrap(guard) ||
          fitsLowKatanaCut(incoming, attacker, guard)
        );
      return !!shoulder || highCounter(incoming, attacker, guard);
    }
    if (profile === "crown" && high)
      return !sweepsBow(incoming) && incoming !== "moon-crescent" && !highKatana;
    if (
      profile === "crown" ||
      (high && (profile === "helmet-horned" || profile === "hood-horned"))
    )
      return clearsHeaddress(incoming, attacker.body);
    if (blocksBlade(guard.body, slot, profile) || profile === "wide-hat") return false;
    if (slot !== "HAND_1" && slot !== "HAND_2") return true;
    if (profile === "armarmour" || profile === "gloves") return true;
    if (
      (high && crossesHighStrap(incoming, slot, profile)) ||
      (slot === "HAND_2" && profile === "hachiwara")
    )
      return (
        !guard.npcOutfit &&
        (!hasExposedBeard(guard) ||
          !!shoulder ||
          (high && profile === "hachiwara" && clearsBeard(incoming, attacker))) &&
        ((incoming === "silk-reaper" && profile === "sword" && !!shoulder) ||
          !guard.layers.some(({ profile }) => profile === "hooded-cloak")) &&
        primaryBlade(attacker, "battle", true) === incoming
      );
    if (profile === "bow") return true;
    if (slot === "HAND_1") return false;
    switch (profile) {
      case "axe":
        return high || !forkedBlade(incoming) || !!shoulder;
      case "katana":
        return high || lowHorns || incoming !== "ice-cleaver" || !!shoulder;
      case "spear":
        return high && (!highKatana || !!shoulder);
      default:
        return (
          profile === "sword" ||
          profile === "dagger" ||
          profile === "fan" ||
          profile === "sickle" ||
          profile === "whip" ||
          profile === "paired-daggers" ||
          profile === "saber" ||
          profile === "club"
        );
    }
  });
};

/** Choose the guard response for the incoming blade and paired outfits. */
export const bladeGuardMode = (
  guard: SpriteAppearance,
  incoming: BattleBlade,
  encounter = false,
  attacker?: SpriteAppearance,
) => {
  if (encounter && attacker && clearsEncounterCarry(guard, incoming, attacker))
    return "counter";
  // Without a measured approach, only the dagger clears the long sword strap.
  if (
    encounter &&
    guard.layers.some(
      ({ slot, profile }) =>
        slot === "HAND_2" &&
        shoulderSpare(profile) &&
        !(profile === "sword" && incoming === "dagger"),
    )
  )
    return;
  if (!encounter && clearsCounterCarry(guard, incoming, attacker)) return "counter";
  const sheathed = guard.layers.some(
    ({ slot, profile }) =>
      slot === "HAND_1" && profile !== "gloves" && profile !== "armarmour",
  );
  // The first live cut meets both weapons on the guard's straps.
  // Recheck the drawn line before allowing the counter to switch grips.
  if (!encounter && sheathed) {
    const reply = primaryBlade(guard, "battle");
    const spare = guard.layers.find(
      ({ slot, profile }) =>
        slot === "HAND_2" && profile !== "armarmour" && profile !== "gloves",
    );
    const lowCut = incoming === "katana" && katanaUnderHelmet(attacker, guard);
    // A curved sheath can stand above the shoulder. The axe grazes
    // the opposite strap lower down. Check this before the first draw.
    if (
      (incoming === "katana" &&
        spare?.profile === "katana" &&
        !(reply && wideReturn(attacker, guard)) &&
        !lowCut) ||
      (guard.body === "female" &&
        spare?.profile === "sword" &&
        (incoming === "axe" || (incoming === "katana" && reply === "katana")))
    )
      return;
    if (
      reply &&
      (requiresOpenGuard(incoming) ||
        requiresOpenGuard(reply) ||
        needsShoulderCheck(guard, incoming) ||
        lowCut ||
        spare ||
        guard.layers.some(
          ({ profile }) =>
            profile === "shield" ||
            profile === "weapon-f08fab6aa1" ||
            profile === "crown",
        ))
    )
      return compatibleGrips(incoming, reply) &&
        unarmedGuard(guard, "stowed") &&
        clearsDrawnGuard(guard, incoming, attacker)
        ? "stowed"
        : undefined;
  }
  if (!unarmedGuard(guard, "bladeTarget") || !clearsSpare(guard, incoming, false))
    return;
  // The ordinary cuts pass above both forearms. Keep the low hook,
  // long spear and first draw clear of the rim and the shoulder strap.
  if (
    (sheathed ||
      requiresOpenGuard(incoming) ||
      incoming === "streamered-leaf-spear" ||
      isEncounterWeapon(incoming)) &&
    guard.layers.some(
      ({ profile }) => profile === "weapon-f08fab6aa1" || profile === "shield",
    )
  )
    return;
  if (!sheathed) return "counter";
  if (!requiresOpenGuard(incoming)) return "stowed";
};

const clearsHornedGuard = (
  guard: SpriteAppearance,
  incoming: BattleBlade,
  attacker?: SpriteAppearance,
) => {
  if (incoming === "fan" || incoming === "sickle") return true;
  if (guard.body !== "male") return false;
  if (incoming === "axe") return true;
  if (incoming === "katana") return katanaUnderHelmet(attacker, guard);
  if (!attacker) return false;
  // The spear and second dagger need the higher thrust to clear the horns.
  if (incoming === "sword" || incoming === "dagger" || incoming === "whip") return true;
  return (
    attacker.body === "male" && (incoming === "spear" || incoming === "paired-daggers")
  );
};

const clearsDrawnGuard = (
  guard: SpriteAppearance,
  incoming: BattleBlade,
  attacker?: SpriteAppearance,
) =>
  clearsSpare(guard, incoming, true, attacker) &&
  // The raised hood can cross either edge in an exchange over the shoulder.
  !(
    needsShoulderCheck(guard, incoming) &&
    (hasRaisedHood(guard) || (attacker && hasRaisedHood(attacker)))
  ) &&
  !guard.layers.some(
    ({ slot, profile }) =>
      profile === "long-sleeved-field-wrap" ||
      // The taller shoulder clears the mirror on the inside line. The
      // lower return can still catch a curved spare behind the attacker.
      (profile === "weapon-f08fab6aa1" &&
        (incoming === "sickle" || incoming === "fan") &&
        (attacker?.body !== "male" ||
          hasRaisedHood(attacker) ||
          (guard.body === "female" &&
            (incoming === "fan" ||
              attacker.layers.some(
                ({ slot, profile }) => slot === "HAND_2" && profile === "katana",
              ))))) ||
      (!(
        (guard.body === "male" && profile === "crown") ||
        fittedScarf(slot, profile) ||
        (profile === "helmet-horned" && clearsHornedGuard(guard, incoming, attacker))
      ) &&
        blocksBlade(guard.body, slot, profile)),
  );

/** Check compatibility from both fighters' perspectives before selecting a blade duel. */
export const supportsBladeDuel = (
  first: SpriteAppearance,
  second: SpriteAppearance,
) => {
  const opening = primaryBlade(first, "battle");
  const reply = primaryBlade(second, "battle");
  return (
    !!opening &&
    !!reply &&
    compatibleGrips(opening, reply) &&
    !isHookCarrier(first) &&
    !isHookCarrier(second) &&
    clearsDrawnGuard(second, opening, first) &&
    clearsDrawnGuard(first, reply, second)
  );
};

// Regional dyes may change, but each socket and release requires
// the complete raider outfit. Other layouts keep their own animation tables.
const raiderKit = {
  body: "body",
  head: "head-hard",
  shirt: "shirt",
  legs: "pants",
  feet: "boots",
  hair: "hair-short",
  HAND: "dagger",
};
const scoutKit = {
  ...raiderKit,
  head: "head-soft",
  shirt: "shirt-sleeveless",
  hair: "hair-ponytail",
  HEAD: "kerchief",
};
const knightKit = {
  body: "body",
  head: "head-hard",
  legs: "pants",
  feet: "boots",
  CHEST: "chainmail",
  ARMS: "armarmour",
  SHINS: "legarmour",
  HEAD: "helmet",
  HAND: "sword",
  OFFHAND: "shield",
};
const warlordKit = {
  body: "body",
  head: "head-hard",
  CHEST: "chainmail",
  legs: "pants",
  SHINS: "legarmour",
  feet: "boots",
  BACK: "cloak",
  HEAD: "helmet-horned",
  HAND: "axe",
};
const archerKit = {
  body: "body",
  head: "head-soft",
  CHEST: "leather",
  legs: "pants",
  feet: "boots",
  hair: "hair-braid",
  HAND: "bow",
};
const casterKit = {
  body: "body",
  head: "head-soft",
  CHEST: "robe",
  legs: "pants",
  feet: "sandals",
  BACK: "hooded-cloak",
  hair: "hair-long",
  HAND: "staff",
};
/** Choose a supported weapon mesh for the raider's requested action set. */
export const raiderWeapon = (
  { body, layers }: SpriteAppearance,
  names: ReadonlySet<CharacterAnimationName>,
): "Sword" | "Dagger" | "Axe" | "Staff" | "Bow" | undefined => {
  if (
    names.size !== 4 ||
    !names.has("walk") ||
    !names.has("combat") ||
    (!names.has("slash") &&
      !(body === "female" && (names.has("spellcast") || names.has("shoot")))) ||
    !names.has("die")
  )
    return;
  const kit = names.has("shoot")
    ? archerKit
    : names.has("spellcast")
      ? casterKit
      : body === "female"
        ? scoutKit
        : layers.some(({ slot }) => slot === "OFFHAND")
          ? knightKit
          : layers.some(({ slot }) => slot === "BACK")
            ? warlordKit
            : raiderKit;
  if (!matchesKit(layers, kit)) return;
  return kit === archerKit
    ? "Bow"
    : kit === casterKit
      ? "Staff"
      : kit === warlordKit
        ? "Axe"
        : kit === knightKit
          ? "Sword"
          : "Dagger";
};

// Both hands are needed at full draw. Keep the quiver clear of spare
// grips and the nock clear of projecting helmets and forearm guards.
const archeryLayers = new Set([
  "body",
  "shirt",
  "pants",
  "sandals",
  "head-sharp",
  "head-soft",
  "hair-long",
  "hair-short",
  "glasses",
  "piercing",
  "scar",
  "tattoo",
  "bandana",
  "kitsune-armor",
  "plate",
  "boots",
  "footarmour",
  "legarmour",
  "headband",
  "mask",
  "belt",
  "beads",
  "necklace",
  "shuriken",
  "weapon-c8b41947d7",
]);

const maleArcheryLayers = new Set([...archeryLayers, "head-hard", "beard-stubble"]);

const offHandBowLayers = new Set([
  ...maleArcheryLayers,
  "head-elderly",
  "hairstyle-d76aa40f87",
  "beard-long",
  "scarf",
]);

const shieldBowLayers = new Set([...offHandBowLayers, "shield", "crown", "gem"]);

const shortHairBowLayers = new Set([...archeryLayers, "weapon-f08fab6aa1", "crown"]);

const longHairBowLayers = new Set([
  ...shortHairBowLayers,
  "head-hard",
  "helmet-horned",
  "hood-horned",
  "leather",
  "shield",
  "ring",
  "skirt",
]);

const mainBowLayers = new Set([
  ...maleArcheryLayers,
  "head-elderly",
  "hairstyle-d9e536d1a4",
  "hairstyle-ebae4419ab",
  "leather",
  "beard-full",
  "beard-long",
  "facial-hair-ca2f2e3a4b",
  "weapon-f08fab6aa1",
  "helmet-horned",
  "wide-hat",
  "ring",
  "shield",
  "bracelet",
  "gem",
  "skirt",
]);

const foxBowLayers = new Set([
  ...archeryLayers,
  "hair-ponytail",
  "scarf",
  longFoxEars,
  foxTailPants,
]);

const stowedBowLayers = new Set([
  ...maleArcheryLayers,
  "scarf",
  "crown",
  "leather",
  "beard-full",
  "weapon-f08fab6aa1",
  "helmet-horned",
  "shield",
  "bracelet",
  "gem",
  "skirt",
]);

// The free-hand guard and the shot share the same two shoulder straps.
const usesBowGuard = (
  body: SpriteAppearance["body"],
  layers: SpriteAppearance["layers"],
  weapon: string,
) => {
  const has = (profile: string) => layers.some((layer) => layer.profile === profile);
  if (body === "male")
    return (
      weapon === "spear" &&
      has("hair-messy") &&
      has("plate") &&
      has("mask") &&
      has("headband") &&
      has("beads") &&
      !has(kunaiProfile)
    );
  if (weapon === "katana")
    return has("crown") && has("hair-long") && has("shuriken") && has("glasses");
  return (
    weapon === "sword" &&
    has("kitsune-armor") &&
    !has("shield") &&
    ((has("hair-long") && has("mask") && !has(kunaiProfile)) ||
      (has("hair-short") && has("weapon-f08fab6aa1") && has(kunaiProfile)))
  );
};

// With the bow in the second slot the first grip stays on its own strap.
// A belt knife swaps the upper and lower mounts beside the quiver.
const clearsBowStrap = (appearance: SpriteAppearance, weapon: string) => {
  const { layers, body } = appearance;
  const has = (profile: string) => layers.some((layer) => layer.profile === profile);
  const guard = usesBowGuard(body, layers, weapon);
  const fox =
    body === "female" &&
    weapon === "dagger" &&
    has(longFoxEars) &&
    has(foxTailPants) &&
    has("hair-ponytail") &&
    has("mask") &&
    has("scarf") &&
    has(kunaiProfile);
  const allowed = fox
    ? foxBowLayers
    : body === "female"
      ? longHairBowLayers
      : weapon === "hachiwara"
        ? offHandBowLayers
        : stowedBowLayers;
  if (
    layers.some(
      ({ slot, profile }) =>
        slot !== "HAND_1" &&
        slot !== "HAND_2" &&
        !allowed.has(profile) &&
        !(
          guard &&
          body === "male" &&
          (profile === "hair-messy" || profile === "beard-long")
        ),
    )
  )
    return false;
  if (guard || fox) return true;
  const knife = has(kunaiProfile);
  if (weapon === "hachiwara") return body === "male" || (knife && has("hair-short"));
  if (body === "female") {
    if (weapon === "paired-daggers")
      return knife && has("hair-long") && has("shirt") && !has("shield");
    if (weapon === "whip") return !knife && has("hair-long") && has("mask");
    return weapon === "katana" && knife && has("hair-short") && has("hood-horned");
  }
  if (has("shield") && (weapon !== "sword" || !has("hair-long") || knife)) return false;
  if (weapon === "sword") return true;
  if (weapon === "dagger" || weapon === "axe") return !knife && has("hair-short");
  if (weapon === "spear") return knife && has("hair-long");
  if (weapon === "katana") return knife || has("beard-full");
  if (weapon === "fan") return knife && has("helmet-horned");
  if (weapon === "sickle") return knife && has("hair-short") && has("bandana");
  return weapon === "whip" && knife && has("hair-short");
};

/** Require compatible equipment and a fitted base for the bow draw. */
export const canShootBow = (appearance: SpriteAppearance) => {
  if (!hasCombatBase(appearance)) return false;
  const { body, layers } = appearance;
  const male = body === "male";
  const first = layers.find(({ slot }) => slot === "HAND_1");
  const primary = first?.profile === "bow";
  const replica =
    male &&
    first?.profile === "gloves" &&
    !first.mirror &&
    layers.filter(({ slot, profile }) => slot?.startsWith("ITEM_") && profile === "bow")
      .length === 1;
  if (first && !primary && first.profile !== "armarmour" && !replica) {
    const second = layers.find(({ slot }) => slot === "HAND_2");
    if (first.mirror || !second?.mirror || second.profile !== "bow") return false;
    if (
      layers.filter(({ slot }) => slot === "HAND_1" || slot === "HAND_2").length !== 2
    )
      return false;
    return clearsBowStrap(appearance, first.profile);
  }
  const has = (name: string) => layers.some(({ profile }) => profile === name);
  const shortHair = has("hair-short");
  const longHair = !male && primary && has("hair-long");
  // A strapped mirror can share the off-hand bow with a fitted bracer.
  // Plated cuffs carry the shield above the string and the mirror on the other arm.
  const braced =
    !primary && has("armarmour") && (has("mask") || (male && has("headband")));
  const shield =
    !primary &&
    male &&
    has("shield") &&
    ((shortHair && has("crown") && !has("armarmour")) ||
      (braced && has("hair-long") && has("weapon-f08fab6aa1") && has("plate")));
  const allowed = male
    ? primary
      ? mainBowLayers
      : shield || replica
        ? shieldBowLayers
        : offHandBowLayers
    : primary && shortHair
      ? shortHairBowLayers
      : longHair
        ? longHairBowLayers
        : archeryLayers;
  let bow: "HAND_1" | "HAND_2" | undefined;
  let crown = false;
  let spare: string | undefined;
  let kunai = false;
  for (const { slot, profile, mirror } of layers) {
    if (slot === "HAND_1" || slot === "HAND_2") {
      if (
        profile === "armarmour" ||
        (male && primary && profile === "gloves") ||
        (replica && slot === "HAND_1" && profile === "gloves")
      )
        continue;
      if (!!mirror !== (slot === "HAND_2")) return false;
      if (profile === "bow" && (!primary || slot === "HAND_1")) {
        if (bow) return false;
        bow = slot;
      } else if (slot === "HAND_2" && spare === undefined) spare = profile;
      else return false;
    } else if (!primary && profile === "weapon-f08fab6aa1") {
      const bareWrist = male && !has("armarmour") && has("hair-long") && !has("shield");
      if (!bareWrist && !(braced && (male || shortHair))) return false;
    } else if (!primary && profile === "hairstyle-1dc4737040") {
      if (!male || !braced || !has("head-elderly") || has("shield")) return false;
    } else if (!primary && profile === "beard-full") {
      if (!male || !braced || !shortHair || !has("weapon-f08fab6aa1")) return false;
    } else if (male && primary && slot === "KEYSTONE" && profile === "crown") {
      crown = true;
    } else if (
      !allowed.has(profile) &&
      !(replica && slot?.startsWith("ITEM_") && profile === "bow")
    )
      return false;
    else if (profile === kunaiProfile) kunai = true;
  }
  if (!bow || (replica && (!shortHair || !kunai || !has("crown") || has("shield"))))
    return false;
  if (crown && (spare !== "spear" || !kunai)) return false;
  // The long locks share the shoulder with the sheath. The belt knife
  // reverses the straps, changing which blade clears the hood on release.
  if (
    longHair &&
    layers.some(
      ({ profile }) => !archeryLayers.has(profile) && longHairBowLayers.has(profile),
    )
  ) {
    const mirror = has("weapon-f08fab6aa1");
    if (has("shield"))
      return mirror && !spare && !kunai && has("armarmour") && has("headband");
    if (has("hood-horned"))
      return (
        kunai &&
        (spare === "sword"
          ? mirror && !has("crown")
          : spare === "katana" && has("crown") && !mirror)
      );
    if (!mirror || kunai || has("crown")) return false;
    return has("helmet-horned")
      ? spare === "katana"
      : spare === "sword" && has("headband");
  }
  if (spare === undefined) return true;
  if (bow !== "HAND_1") return false;
  // The belt knife moves the spare to the right strap. On the left,
  // long hair catches the upper grip of the spear and curved sword.
  if (spare === "dagger") return male || !kunai;
  if (spare === "hachiwara") return !kunai;
  if (spare === "whip") return male || (shortHair && !kunai);
  if (spare === "bow" || spare === "sickle") return male && !kunai;
  if (spare === "fan") return male && kunai;
  if (spare === "katana" || spare === "spear") return male && (kunai || shortHair);
  return male && (spare === "sword" || spare === "axe");
};

/** Keep a complete outfit on a single skeleton for the entire action set. */
export const loadFittedCombatMotion = async ({
  appearance,
  sources,
  crowd,
  ambushKnife,
  ...setup
}: FittedCombatOptions) => {
  const { signal, cues } = setup;
  if (
    ambushKnife &&
    (crowd ||
      setup.patrol ||
      !hasFittedBody(appearance) ||
      !cues.has("slash") ||
      [...cues].some(
        (cue) =>
          cue !== "slash" &&
          cue !== "walk" &&
          cue !== "idle" &&
          cue !== "combat" &&
          cue !== "hurt" &&
          cue !== "die",
      ))
  )
    return;
  if (
    cues.has("shoot") &&
    (crowd ||
      setup.patrol ||
      setup.lowStrike ||
      !canShootBow(appearance) ||
      [...cues].some(
        (cue) =>
          cue !== "shoot" &&
          cue !== "hurt" &&
          cue !== "die" &&
          cue !== "walk" &&
          cue !== "idle" &&
          cue !== "combat",
      ))
  )
    return;
  // A volley keeps both grips stowed. Melee exchanges need additional
  // clearance for the guard and an approaching opponent.
  const carry = cues.has("throw")
    ? [...cues].every(
        (cue) =>
          cue === "throw" || cue === "spellcast" || cue === "hurt" || cue === "die",
      )
      ? "volley"
      : "throw"
    : setup.patrol || cues.has("slash") || cues.has("thrust")
      ? "drawn"
      : "combat";
  // Crowd attacks do not parry. Duel loadouts must pass the guard checks.
  const raider = crowd ? raiderWeapon(appearance, cues) : undefined;
  if (raider === "Bow" || (setup.patrol && !patrolWeapon(appearance))) return;
  const guard =
    !setup.patrol && (!raider || (raider === "Dagger" && appearance.body === "male"));
  if (
    characterRig() !== "field" ||
    (guard &&
      !ambushKnife &&
      !hasCombatBase(appearance, carry !== "drawn") &&
      !(
        carry === "combat" &&
        appearance.layers.some(
          ({ slot, profile }) =>
            slot === "CHEST" &&
            (isGuardRobe(profile) ||
              (appearance.body === "male"
                ? isFieldGuardCoat(profile) ||
                  profile === "sleeved-segmented-cuirass" ||
                  profile === "ragged-wrap-tunic" ||
                  profile === "cooper-regalia" ||
                  profile === "linen-wrappings" ||
                  profile === "cinder-mail" ||
                  profile === "single-shoulder-wrap" ||
                  profile === "tunic-499b33e637" ||
                  profile === "leather-work-apron"
                : profile === "long-sleeved-field-wrap" ||
                  profile === "sleeved-segmented-cuirass" ||
                  profile === "long-sleeved-field-coat" ||
                  (profile === "robe" &&
                    appearance.layers.some(
                      ({ profile }) => profile === "plain-travel-cloak",
                    )))),
        )
      ) &&
      !(carry === "drawn" && primaryBlade(appearance, "battle", true)))
  )
    return;
  try {
    const [
      { readFittedAppearance },
      { createFittedCombatMotion },
      { prepareCombatOutfit, prepareAmbushKnife },
    ] = await Promise.all([
      import("@/libs/rendering/world3d/fittedAppearance"),
      import("@/libs/rendering/world3d/fittedCombatMotion"),
      import("@/libs/rendering/world3d/fittedGuard"),
    ]);
    // Keep an unused throwing dagger on the belt, separate from the spare blade.
    const beltDagger =
      cues.has("throw") || (carry === "combat" && canBeltDagger(appearance));
    const look = await readFittedAppearance(appearance, signal, sources, beltDagger);
    if (!look) return;
    const mounted = ambushKnife
      ? prepareAmbushKnife(look)
      : prepareCombatOutfit(look, carry, guard);
    if (!mounted) return;
    const motion = await createFittedCombatMotion({
      ...setup,
      look:
        raider && raider !== "Dagger" ? { ...mounted, crowdWeapon: raider } : mounted,
    });
    if (motion.readyFor("combat") && [...cues].every((cue) => motion.readyFor(cue)))
      return motion;
    motion.dispose();
  } catch (error) {
    if (!signal.aborted) setup.onError(error);
  }
};

export type FittedCombatOptions = Omit<
  Parameters<typeof createFittedCombatMotion>[0],
  "look"
> & {
  appearance: SpriteAppearance;
  crowd?: boolean;
  ambushKnife?: boolean;
  sources?: CharacterModelSources;
};
