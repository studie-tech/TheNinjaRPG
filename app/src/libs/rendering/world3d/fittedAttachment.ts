import {
  BufferAttribute,
  type BufferGeometry,
  Color,
  Euler,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SRGBColorSpace,
  Vector3,
} from "three";
import { createFittedGearMaterial } from "@/libs/rendering/world3d/characterShading";
import items from "@/libs/rendering/world3d/fittedAttachments.json";
import type { FittedPart } from "@/libs/rendering/world3d/fittedClothing";
import {
  type EncounterWeapon,
  isEncounterWeapon,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import { fittedSwatch, steelSwatch } from "@/libs/rendering/world3d/fittedDyes";
import { applyFittedFace, type FittedFace } from "@/libs/rendering/world3d/fittedFace";
import type { FittedOutfitVariant } from "@/libs/rendering/world3d/fittedGuard";
import {
  type FittedHair,
  fittedHairGeometry,
} from "@/libs/rendering/world3d/fittedHair";
import { bindFittedStow, type StowMotion } from "@/libs/rendering/world3d/fittedStow";
import {
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  longFoxEars,
  shortFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type {
  CharacterAnimationName,
  CharacterBody,
  SpriteAppearance,
} from "@/validators/characterSprites";

type Beard = Extract<keyof typeof items, `beard-${string}` | `facial-hair-${string}`>;
const isBeard = (key: string): key is Beard =>
  (key.startsWith("beard-") || key.startsWith("facial-hair-")) &&
  Object.hasOwn(items, key);

type Blade = (
  | {
      profile: "sword" | "dagger" | "katana";
      socket: "RightHand" | "LeftHand" | "RightStow" | "LeftStow";
    }
  | { profile: "dagger"; socket: "WaistStow" }
) & {
  thrown?: boolean;
  color: string;
  secondary?: string;
  grip?: string;
};

// Dye channels follow the packed UV weights on each travel mesh.
const cleaverDyes = [
  ["metal", "ice"],
  ["trim", "frost"],
  ["leather", "black"],
  ["wood", "black"],
] as const;
const weaponDyes = {
  scimitar: [
    ["metal", "silver"],
    ["trim", "gold"],
    ["leather", "brown"],
  ],
  rapier: [
    ["metal", "gold"],
    ["trim", "gold"],
    ["leather", "black"],
  ],
  crossbow: [
    ["wood", "brown"],
    ["metal", "gray"],
  ],
  hammer: [
    ["wood", "brown"],
    ["metal", "gray"],
    ["trim", "gold"],
  ],
  "seal-card-fan": [
    ["cloth", "white"],
    ["trim", "red"],
    ["leather", "brown"],
  ],
  "tide-trident": [
    ["metal", "silver"],
    ["trim", "tide-gold"],
    ["wood", "tide-dark"],
    ["gem", "tide-light"],
  ],
  hachiwara: [
    ["metal", "silver"],
    ["trim", "gold"],
    ["leather", "black"],
  ],
  "sword-arming": [
    ["metal", "silver"],
    ["trim", "gold"],
    ["leather", "brown"],
  ],
  "resonance-fork": [
    ["metal", "silver"],
    ["trim", "gold"],
    ["wood", "black"],
    ["gem", "resonance"],
  ],
  "bell-hammer": [
    ["metal", "silver"],
    ["trim", "gold"],
    ["wood", "black"],
    ["gem", "resonance"],
  ],
  "riveted-roundshield": [
    ["metal", "black"],
    ["trim", "gray"],
    ["leather", "black"],
    ["secondary", "silver"],
  ],
  "serpent-broadsword": [
    ["metal", "silver"],
    ["trim", "gray"],
    ["leather", "black"],
    ["gem", "jade"],
  ],
  "gem-rim-roundshield": [
    ["metal", "black"],
    ["trim", "gray"],
    ["leather", "black"],
    ["gem", "green"],
  ],
  "great-katana": [
    ["metal", "gray"],
    ["trim", "red"],
    ["leather", "black"],
  ],
  "studded-war-club": [
    ["metal", "gray"],
    ["trim", "gray"],
    ["wood", "brown"],
    ["leather", "black"],
  ],
  "weapon-c3921731e5": [
    ["metal", "gray"],
    ["trim", "gray"],
    ["wood", "brown"],
    ["leather", "black"],
  ],

  bow: [
    ["wood", "brown"],
    ["metal", "gray"],
    ["leather", "brown"],
  ],
  axe: [
    ["metal", "gray"],
    ["wood", "brown"],
  ],
  whip: [["metal", "silver"]],
  sickle: [["metal", "gray"]],
  fan: [
    ["cloth", "gray"],
    ["secondary", "silver"],
  ],
  "paired-daggers": [
    ["metal", "gray"],
    ["trim", "gold"],
  ],
  spear: [
    ["metal", "gray"],
    ["trim", "gold"],
  ],
  trident: [
    ["metal", "gray"],
    ["trim", "gold"],
    ["wood", "brown"],
  ],
  club: [
    ["metal", "gray"],
    ["wood", "brown"],
  ],
  saber: [
    ["metal", "gray"],
    ["trim", "gold"],
    ["leather", "brown"],
  ],
  flail: [
    ["metal", "gray"],
    ["secondary", "brown"],
  ],
  "weapon-a40f5c2bc7": [
    ["metal", "gray"],
    ["wood", "brown"],
  ],
  staff: [["wood", "brown"]],
  "streamered-leaf-spear": [
    ["metal", "blue"],
    ["wood", "brown"],
    ["cloth", "blue"],
    ["trim", "gold"],
  ],
  "frost-crescent-cleaver": cleaverDyes,
  "ice-cleaver": cleaverDyes,
  "ice-katana": [
    ["metal", "ice"],
    ["trim", "frost"],
    ["leather", "black"],
    ["cloth", "blue"],
  ],
  "caged-crystal-staff": [
    ["metal", "gold"],
    ["wood", "brown"],
    ["gem", "blue"],
    ["trim", "gold"],
  ],
  "paired-katana": [
    ["metal", "gray"],
    ["trim", "gold"],
    ["leather", "black"],
  ],
  "wayfinder-compass-spike-kit": [
    ["metal", "wayfinder-iron"],
    ["trim", "wayfinder-brass"],
    ["gem", "wayfinder-blue"],
    ["leather", "wayfinder-leather"],
  ],
  "oathkeeper-lantern-kit": [
    ["metal", "tide-steel"],
    ["trim", "tide-brass"],
    ["gem", "tide-glow"],
    ["leather", "tide-leather"],
  ],
  "inspection-canister": [
    ["metal", "silver"],
    ["trim", "brown"],
    ["gem", "blue"],
    ["wood", "brown"],
  ],
  "ampoule-toolcase": [
    ["metal", "gray"],
    ["trim", "black"],
    ["gem", "blue"],
    ["wood", "brown"],
  ],
  "foundry-crucible": [
    ["metal", "silver"],
    ["trim", "brown"],
    ["gem", "blue"],
    ["wood", "brown"],
  ],
  "leaf-spear": [
    ["metal", "silver"],
    ["wood", "brown"],
    ["trim", "gray"],
    ["leather", "black"],
  ],
  "patrol-leaf-spear": [
    ["metal", "green"],
    ["wood", "black"],
    ["trim", "gray"],
    ["leather", "black"],
  ],
  "jewel-staff": [
    ["wood", "brown"],
    ["metal", "gold"],
    ["gem", "gold"],
    ["cloth", "brown"],
  ],
  "elemental-staff": [
    ["wood", "white"],
    ["metal", "silver"],
    ["cloth", "blue"],
    ["secondary", "white"],
  ],
  "field-archer-bow": [
    ["wood", "brown"],
    ["metal", "gray"],
    ["cloth", "white"],
  ],
  "notched-field-blade": [
    ["metal", "gold"],
    ["trim", "brown"],
  ],
  "cinder-sabre": [
    ["metal", "ember"],
    ["trim", "cinder-iron"],
    ["leather", "charcoal"],
    ["gem", "orange"],
  ],
  "ceremonial-lantern": [
    ["metal", "gold"],
    ["trim", "gold"],
    ["gem", "purple"],
  ],
} as const;

const isTravelWeapon = (key: string): key is keyof typeof weaponDyes =>
  Object.hasOwn(weaponDyes, key);

export const slashWeapons = [
  "sword",
  "katana",
  "axe",
  "saber",
  "sickle",
  "hachiwara",
  "club",
  "great-katana",
] as const;
type SlashWeapon = (typeof slashWeapons)[number];

// Only the combat rig has the pole grip and scarf clearance for the guard.
type DrawnWeapon =
  | "trident"
  | "flail"
  | Exclude<SlashWeapon, "sword" | "katana">
  | "streamered-leaf-spear"
  | EncounterWeapon
  | "ice-cleaver"
  | "ice-katana"
  | "paired-katana";

/** Identify weapon and socket pairs that support the slash animation. */
export const isFittedSlashWeapon = (
  weapon: FittedAttachment,
): weapon is
  | (Blade & { profile: "sword" | "katana" })
  | (StowedWeapon & { profile: DrawnWeapon }) =>
  weapon.socket !== "ReplicaStow" &&
  (((weapon.socket === "RightHand" || weapon.socket === "RightStow") &&
    (weapon.profile === "trident" || weapon.profile === "flail")) ||
    weapon.profile === "streamered-leaf-spear" ||
    (isEncounterWeapon(weapon.profile) &&
      (weapon.socket === "Spine2" ||
        weapon.socket === "RightStow" ||
        weapon.socket === "LeftStow" ||
        weapon.socket === "RightHand")) ||
    weapon.profile === "ice-cleaver" ||
    weapon.profile === "ice-katana" ||
    weapon.profile === "paired-katana" ||
    slashWeapons.some((profile) => weapon.profile === profile));

// Patrols carry these in the closed hand but never use a player's slash cue.
const patrolGrips = [
  "staff",
  "hammer",
  "spear",
  "crossbow",
  "whip",
  "fan",
  "rapier",
  "scimitar",
] as const;
type PatrolGrip = (typeof patrolGrips)[number];
/** Identify right-hand weapons a patrol carries without a player slash cue. */
export const isPatrolGrip = (
  item: FittedAttachment,
): item is StowedWeapon & { profile: PatrolGrip } =>
  (item.socket === "RightStow" || item.socket === "RightHand") &&
  patrolGrips.some((profile) => item.profile === profile);

type StowedWeapon = (
  | { profile: "paired-daggers"; socket: "RightHand" | "LeftHand" }
  | { profile: DrawnWeapon | PatrolGrip; socket: "RightHand" }
  | { profile: Extract<EncounterWeapon, keyof typeof carriers>; socket: "Spine2" }
  | {
      profile: "riveted-roundshield" | "gem-rim-roundshield";
      socket: "LeftForeArm" | "RightForeArm";
    }
  | { profile: "bow" | "sickle"; socket: "ReplicaStow" }
  | {
      profile: keyof typeof weaponDyes;
      socket: "RightStow" | "LeftStow";
      mainHand?: true;
    }
) & { color: string; secondary: string; grip: string; trim?: string };

const carriers = {
  "echo-fan": [
    "Head",
    ["cloth", "ice"],
    ["metal", "frame"],
    ["trim", "frost"],
    ["secondary", "midnight"],
  ],
  "industrial-tank-pack": [
    "Spine2",
    ["leather", "brown"],
    ["metal", "silver"],
    ["gem", "blue"],
    ["trim", "brown"],
  ],
  "archer-quiver": [
    "Spine2",
    ["leather", "brown"],
    ["wood", "brown"],
    ["trim", "gray"],
    ["cloth", "white"],
  ],
  "back-polearm": [
    "Spine2",
    ["metal", "gray"],
    ["trim", "gold"],
    ["leather", "black"],
    ["wood", "brown"],
  ],
  "back-mounted-staff": [
    "Spine2",
    ["wood", "brown"],
    ["metal", "gray"],
    ["leather", "gray"],
  ],
  "scribe-kit": [
    "Hips",
    ["wood", "walnut"],
    ["cloth", "vellum"],
    ["trim", "bronze"],
    ["gem", "sea-glass"],
  ],
  "hip-sheathed-knife": [
    "Hips",
    ["cloth", "black"],
    ["leather", "black"],
    ["metal", "silver"],
    ["trim", "brown"],
  ],
} as const;
const isCarrier = (profile: string): profile is keyof typeof carriers =>
  Object.hasOwn(carriers, profile);
const headwearDyes = {
  "talon-cowl": ["cloth", "trim", "red"],
  "ember-cowl": ["cloth", "trim", "red"],
  "watch-hood": ["cloth", "trim", "blue"],
  "shoal-cowl": ["cloth", "trim", "blue"],
  "field-cowl": ["cloth", "secondary", "blue"],
  "fox-visor": ["cloth", "trim", "black"],
  "dusk-visor": ["cloth", "trim", "gray"],
  "cross-visor": ["cloth", "trim", "black"],
  "void-cowl": ["cloth", "trim", "gold"],
  "lynx-cowl": ["cloth", "trim", "red"],
  "tide-cowl": ["cloth", "trim", "white"],
  "ice-mask": ["cloth", "metal", "blue"],
  "ice-crown": ["cloth", "metal", "blue"],
  "relay-helm": ["metal", "cloth", "blue"],
  "blade-helm": ["metal", "cloth", "purple"],
  helmet: ["metal", "trim", "gold"],
  "pact-horns": ["metal", "secondary", "black"],
  "scaled-serpent-hood": ["metal", "trim", "scale-edge"],
  "headwear-bb1602bcf7": ["metal", "trim", "gold"],

  "daybreak-crown": ["cloth", "secondary", "brown"],
  "headwear-1a68ad54cb": ["metal", "trim", "gold"],
  kerchief: ["cloth", "trim", "gray"],
  "facewear-17ed62eb8d": ["cloth", "secondary", "black"],
  "headwear-67c0b038be": ["cloth", "trim", "brown"],
  "scaled-guard-hood": ["metal", "trim", "green"],
  "headwear-71a0d74ebd": ["cloth", "trim", "gray"],

  "jester-cap": ["cloth", "secondary", "purple"],
  "icebranch-crown": ["cloth", "metal", "silverice"],
  "thatch-hat": ["cloth", "metal", "reed"],
  "headwear-6f101bada9": ["cloth", "trim", "gold"],
  "headwear-54ce832f68": ["cloth", "trim", "gold"],

  "hood-sack": ["cloth", "secondary", "black"],
  "headwear-43568c5d3f": ["leather", "cloth", "black"],
  "headwear-1937fffde3": ["cloth", "secondary", "black"],
  "headwear-6c7ff7217b": ["metal", "trim", "blue"],
  "watch-coif": ["cloth", "trim", "gold"],
  "headwear-1477253d20": ["leather", "trim", "black"],
  "headband-tied": ["cloth", "secondary", "black"],
  "conical-travel-hat": ["cloth", "leather", "black"],
  "headwear-85d99e4047": ["metal", "trim", "gold"],
  "rounded-hood": ["cloth", "trim", "blue"],
  "smooth-face-mask": ["cloth", "trim", "silver"],
  "ridged-guard-visor": ["metal", "trim", "silver"],
} as const;
const faceShells = {
  "pyre-cowl": ["cloth", "trim", "ember"],
  "hollow-sun-hood": ["cloth", "secondary", "gray"],
  "chapel-helm": ["metal", "trim", "gilt"],
  "skeletal-visage": ["cloth", "metal", "gold"],
  "cask-visage": ["wood", "metal", "gray"],
  "linen-visage": ["cloth", "trim", "brown"],
  "crystal-visage": ["gem", "secondary", "silver"],
} as const;
/** Check that the selected face has an authored shell before indexing the mesh table. */
export const isFittedVisage = (key: string): key is keyof typeof faceShells =>
  Object.hasOwn(faceShells, key);

const ornaments = {
  "moon-crescent": ["Spine2", "metal", "trim", "gray"],
  "solstice-wheel": ["Spine2", "metal", "trim", "gray"],
  "dune-trident": ["Spine2", "metal", "trim", "gray"],
  "warden-key": ["Spine2", "metal", "trim", "gray"],
  "conductor-fork": ["Spine2", "metal", "trim", "gray"],
  "gallery-frame": ["Spine2", "metal", "trim", "gray"],
  "cask-hammer": ["Spine2", "metal", "trim", "gray"],
  "swept-katana": ["Spine2", "metal", "trim", "gray"],
  "night-hooks": ["Spine2", "metal", "trim", "gray"],
  "silk-reaper": ["Spine2", "metal", "trim", "gray"],
  "salvage-reel": ["Spine2", "metal", "trim", "gray"],
  "crown-tags": ["Spine2", "metal", "trim", "gray"],
  "scribe-tablet": ["Spine2", "metal", "trim", "gray"],
  "reed-basket": ["Spine2", "metal", "trim", "gray"],
  "prism-gauge": ["Spine2", "metal", "trim", "gray"],
  "furnace-gauge": ["Spine2", "metal", "trim", "gray"],
  "pyre-scythe": ["Spine2", "metal", "trim", "ember"],
  "seal-tags": ["Spine2", "cloth", "trim", "gold"],
  "radiant-wheel": ["Spine2", "metal", "secondary", "green"],
  "blossom-wheel": ["Spine2", "metal", "trim", "blush"],
  "tide-aureole": ["Spine2", "trim", "cloth", "tide-blue"],
  "thread-streamers": ["Hips", "cloth", "secondary", "wine"],
  "daybreak-train": ["Spine2", "cloth", "metal", "gilt"],
  "flame-aura": ["Ground", "cloth", "secondary", "yellow"],
  "flame-fists": ["RightHand", "gem", "secondary", "flame-core"],
  "single-hand-flames": ["RightHand", "gem", "secondary", "gold"],
} as const;
const isOrnament = (profile: string): profile is keyof typeof ornaments =>
  Object.hasOwn(ornaments, profile);
const headDyes = { ...headwearDyes, ...faceShells };
const isHeadPiece = (profile: string): profile is keyof typeof headDyes =>
  Object.hasOwn(headDyes, profile);
export type FittedAttachment =
  | {
      profile: "dagger";
      socket: "Hips";
      color: string;
      secondary?: string;
      grip?: string;
    }
  | {
      profile: keyof typeof ornaments;
      socket: "Ground" | "Spine2" | "Hips" | "LeftHand" | "RightHand";
      color: string;
      secondary: string;
    }
  | {
      profile: keyof typeof carriers;
      socket: "Spine2" | "Hips" | "Head";
      color: string;
      secondary: string;
      grip: string;
      trim?: string;
    }
  | { profile: keyof typeof headDyes; socket: "Head"; color: string; secondary: string }
  | {
      profile: "long-field-scarf" | "frayed-shoulder-mantle";
      socket: "Spine2";
      color: string;
      secondary: string;
    }
  | Blade
  | {
      profile: typeof longFoxEars | typeof shortFoxEars;
      socket: "Head";
      color: string;
      secondary: string;
    }
  | {
      profile: typeof foxTailPants | typeof foxTailSkirt | typeof foxTailShorts;
      socket: "Hips";
      color: string;
      secondary: string;
    }
  | StowedWeapon
  | {
      profile: "crown";
      socket: "Head";
      fit: keyof typeof items.crown.sockets;
      color: string;
    }
  | ((
      | { profile: "weapon-f08fab6aa1"; socket: "LeftForeArm" }
      | { profile: "shield"; socket: "RightForeArm" }
    ) & {
      color: string;
      secondary: string;
      grip: string;
      trim: string;
    })
  | {
      profile: "shuriken" | "weapon-c8b41947d7";
      fit?: "side";
      color: string;
      socket: "Hips" | "LeftHand" | "RightHand";
    }
  | {
      profile:
        | "glasses"
        | "piercing"
        | "bandana"
        | "mask"
        | "headband"
        | "helmet-horned"
        | "hood-horned"
        | "wide-hat"
        | "hood"
        | Beard;
      color: string;
      secondary?: string;
      socket: "Head";
    };

const dye = (key: string | null | undefined, fallback: string) =>
  key && key !== "original" ? key : fallback;

const crownStyles = new Map<string, keyof typeof items.crown.sockets>([
  ["hair-messy", "thick"],
  ["hairstyle-f445bebee2", "thick"],
  ["hairstyle-9ccd189326", "thick"],
  ["hairstyle-ebae4419ab", "thick"],
  ["hairstyle-8364558bdd", "high"],
  ["hairstyle-d9e536d1a4", "high"],
  ["hairstyle-94444cd664", "tufted"],
]);

const crownFit = ({ layers }: SpriteAppearance) => {
  if (layers.some((layer) => layer.profile === "wide-hat")) return "wide-hat";
  if (
    layers.some((layer) => layer.profile === "hood" || layer.profile === "hooded-cloak")
  )
    return "hood";
  const headgear = layers.find(
    (part) => part.profile === "helmet-horned" || part.profile === "hood-horned",
  )?.profile;
  if (headgear === "helmet-horned" || headgear === "hood-horned") return headgear;
  const hair = layers.find((part) => part.slot === "hair")?.profile;
  if (!hair) return "base";
  return crownStyles.get(hair) ?? "ordinary";
};

/** Resolve each visible socket once, including a keystone replacing a cosmetic piercing. */
export const wornFittedAttachments = (
  appearance: SpriteAppearance,
  beltDagger = false,
) => {
  const chosen = new Map<string, FittedAttachment>();
  let spare: Blade | undefined;
  for (const layer of appearance.layers) {
    const { profile } = layer,
      color = layer.materialColors?.metal ?? layer.color;
    const paint = layer.materialColors;
    const stow = layer.slot === "HAND_2" || layer.mirror ? "LeftStow" : "RightStow";
    if (isOrnament(profile)) {
      const [socket, base, accent, fallback] = ornaments[profile];
      const tint = {
        color: dye(paint?.[base], layer.color),
        secondary: dye(paint?.[accent], fallback),
      };
      chosen.set(profile, { profile, socket, ...tint });
      if (profile === "flame-fists")
        chosen.set("offhand-flame", { profile, socket: "LeftHand", ...tint });
    } else if (isCarrier(profile)) {
      const [socket, primary, accent, handle, edge] = carriers[profile];
      chosen.set(profile, {
        profile,
        socket,
        color: dye(paint?.[primary[0]], dye(layer.color, primary[1])),
        secondary: dye(paint?.[accent[0]], accent[1]),
        grip: dye(paint?.[handle[0]], handle[1]),
        ...(edge ? { trim: dye(paint?.[edge[0]], edge[1]) } : {}),
      });
    } else if (isHeadPiece(profile)) {
      const [primary, accent, fallback] = headDyes[profile];
      chosen.set(profile, {
        profile,
        socket: "Head",
        color: dye(paint?.[primary], layer.color),
        secondary: dye(paint?.[accent], fallback),
      });
    } else if (profile === "long-field-scarf" || profile === "frayed-shoulder-mantle") {
      chosen.set(profile, {
        profile,
        socket: "Spine2",
        color: dye(paint?.cloth, layer.color),
        secondary: dye(paint?.trim, "gold"),
      });
    } else if (profile === longFoxEars || profile === shortFoxEars) {
      chosen.set("ears", {
        profile,
        socket: "Head",
        color: layer.color,
        secondary: dye(paint?.trim, "gray"),
      });
    } else if (
      profile === foxTailPants ||
      profile === foxTailSkirt ||
      profile === foxTailShorts
    ) {
      chosen.set("tail", {
        profile,
        socket: "Hips",
        color: layer.color,
        secondary: dye(paint?.trim, "gray"),
      });
    } else if (profile === "crown") {
      chosen.set(profile, {
        profile,
        socket: "Head",
        color: dye(paint?.metal, dye(layer.color, "gold")),
        fit: crownFit(appearance),
      });
    } else if (profile === "hooded-cloak") {
      if (
        !appearance.layers.some(
          (part) => part.profile === "wide-hat" || part.profile === "hood",
        )
      )
        chosen.set("hood", {
          profile: "hood",
          socket: "Head",
          color: dye(paint?.cloth, dye(layer.color, "black")),
          secondary: dye(paint?.secondary, "blue"),
        });
    } else if (profile === "wide-hat" || profile === "hood") {
      const hood = profile === "hood";
      chosen.set(profile, {
        profile,
        socket: "Head",
        color: dye(paint?.cloth, dye(layer.color, hood ? "black" : "white")),
        secondary: hood ? dye(paint?.secondary, "blue") : dye(paint?.leather, "brown"),
      });
    } else if (profile === "helmet-horned" || profile === "hood-horned") {
      const helmet = profile === "helmet-horned";
      chosen.set(profile, {
        profile,
        socket: "Head",
        color: helmet
          ? dye(paint?.trim, dye(layer.color, "gold"))
          : dye(paint?.cloth, dye(layer.color, "brown")),
        secondary: helmet ? dye(paint?.leather, "brown") : dye(paint?.metal, "gold"),
      });
    } else if (isTravelWeapon(profile)) {
      const [primary, accent, handle, edge] = weaponDyes[profile];
      const mount =
        profile === "riveted-roundshield" || profile === "gem-rim-roundshield"
          ? ({
              profile,
              socket: stow === "LeftStow" ? "LeftForeArm" : "RightForeArm",
            } as const)
          : (profile === "bow" || profile === "sickle") &&
              layer.slot?.startsWith("ITEM_")
            ? ({ profile, socket: "ReplicaStow" } as const)
            : ({ profile, socket: stow } as const);
      chosen.set(mount.socket, {
        ...mount,
        // A belt knife can move the main saber to the opposite shoulder.
        ...(profile === "saber" && layer.slot === "HAND_1"
          ? { mainHand: true as const }
          : {}),
        color: dye(paint?.[primary[0]], dye(layer.color, primary[1])),
        secondary: accent ? dye(paint?.[accent[0]], accent[1]) : "gray",
        grip: handle ? dye(paint?.[handle[0]], handle[1]) : "gray",
        ...(edge ? { trim: dye(paint?.[edge[0]], edge[1]) } : {}),
      });
    } else if (profile === "weapon-f08fab6aa1" || profile === "shield") {
      const mirror = profile === "weapon-f08fab6aa1";
      const mount = mirror
        ? ({ profile, socket: "LeftForeArm" } as const)
        : ({ profile, socket: "RightForeArm" } as const);
      chosen.set(profile, {
        ...mount,
        color: dye(paint?.cloth, dye(layer.color, mirror ? "silver" : "blue")),
        secondary: dye(paint?.metal, "gray"),
        grip: dye(paint?.leather, "brown"),
        trim: mirror ? dye(paint?.trim, "gold") : dye(paint?.secondary, "purple"),
      });
    } else if (profile === "sword" || profile === "dagger" || profile === "katana") {
      const blade: Blade = {
        profile,
        socket: stow,
        color: dye(paint?.metal, dye(layer.color, "gray")),
        secondary: dye(paint?.trim, "gold"),
        grip: dye(paint?.leather, "brown"),
      };
      // Reserve the projectile before assigning duplicate blades to free scabbards.
      if (beltDagger && layer.slot === "THROWN" && profile === "dagger")
        chosen.set("THROWN", { ...blade, profile, socket: "Hips" });
      else if (layer.slot === "THROWN") spare = { ...blade, thrown: true };
      else chosen.set(blade.socket, blade);
    } else if (isBeard(profile))
      chosen.set("beard", { profile, color: layer.color, socket: "Head" });
    else if (profile === "headband")
      chosen.set(profile, {
        profile,
        color: layer.materialColors?.cloth ?? layer.color,
        secondary: layer.materialColors?.secondary ?? "silver",
        socket: "Head",
      });
    else if (profile === "bandana" || profile === "mask") {
      if (profile === "mask" && chosen.has(profile) && layer.slot !== "HEAD") continue;
      chosen.set(profile, {
        profile,
        color: layer.materialColors?.cloth ?? layer.color,
        socket: "Head",
      });
    } else if (profile === "glasses" || profile === "piercing")
      chosen.set(profile, { profile, color, socket: "Head" });
    else if (
      layer.slot === "THROWN" &&
      (profile === "shuriken" || profile === "weapon-c8b41947d7")
    )
      chosen.set("THROWN", { profile, color, socket: "Hips" });
  }
  if (spare) {
    const socket = chosen.has("RightStow") ? "LeftStow" : "RightStow";
    if (!chosen.has(socket)) chosen.set(socket, { ...spare, socket });
    else if (spare.profile === "dagger")
      chosen.set("WaistStow", { ...spare, profile: "dagger", socket: "WaistStow" });
  }
  // Keep the dye and grip with each weapon when the pair changes shoulders.
  const right = chosen.get("RightStow");
  const left = chosen.get("LeftStow");
  const swapShoulders = () => {
    if (left?.socket === "LeftStow")
      chosen.set("RightStow", { ...left, socket: "RightStow" });
    else chosen.delete("RightStow");
    if (right?.socket === "RightStow")
      chosen.set("LeftStow", { ...right, socket: "LeftStow" });
    else chosen.delete("LeftStow");
  };
  if (appearance.body === "male") {
    const tail = chosen.has("tail");
    const thrown = chosen.get("THROWN");
    const kunai = thrown?.profile === "weapon-c8b41947d7";
    if (
      (tail || kunai) &&
      (right?.profile === "bow" || right?.profile === "saber") &&
      (!left || kunai)
    ) {
      if (kunai && (left?.profile === "bow" || left?.profile === "saber")) {
        // With two low tips, swapping shoulders cannot clear the centre of the belt.
        chosen.set("THROWN", { ...thrown, fit: "side" });
      } else swapShoulders();
    } else if (tail && left?.profile === "trident" && !right) swapShoulders();
  } else if (
    left?.profile === "bow" &&
    !chosen.has("crown") &&
    !chosen.has("helmet-horned") &&
    (!right || ["sword", "katana", "paired-daggers", "whip"].includes(right.profile))
  ) {
    // The string clears the casting arm on the right, below unadorned headwear.
    swapShoulders();
  }
  return [...chosen.values()];
};

/** Acquire the shared attachment resource for this body, mount and detail level. */
export const acquireFittedAttachment = (
  choice: FittedAttachment,
  body: CharacterBody,
  detail: CharacterModelDetail,
  variant?: FittedOutfitVariant,
  acquire = acquireModelMedia,
) => {
  const item = items[choice.profile];
  const media =
    variant?.courier && "courier" in item
      ? item.courier
      : variant?.mount === "armouredScarf" && "armoured" in item
        ? item.armoured
        : item.media;
  const name =
    "stowedName" in item &&
    (choice.socket === "LeftStow" ||
      choice.socket === "RightStow" ||
      choice.socket === "WaistStow")
      ? item.stowedName
      : item.name;
  const lease = acquire("male" in media ? media[body][detail] : media[detail]);
  return {
    release: lease.release,
    resource: lease.resource.then((asset) => ({
      choice,
      source: asset.scene.getObjectByName(name),
    })),
  };
};

const linear = ([r, g, b]: readonly [number, number, number]) => {
  const color = new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  return [color.r, color.g, color.b] as const;
};
const steel = linear(steelSwatch);

/** UV weights separate dyed surfaces from fixed highlights, fasteners and grips. */
const dyeSurface = (source: BufferGeometry, choice: FittedAttachment) => {
  const swatch = fittedSwatch(choice.color);
  const edgeDye = "trim" in choice ? choice.trim : undefined;
  const weapon = "stowedName" in items[choice.profile] || "grip" in choice;
  const plate =
    choice.profile === "headband"
      ? fittedSwatch(choice.secondary ?? "silver")
      : "secondary" in choice && (weapon || choice.secondary)
        ? fittedSwatch(choice.secondary ?? "gold")
        : undefined;
  if (!weapon && !plate && (!swatch || choice.color === "gray")) return source;
  const weights = source.getAttribute("uv");
  const paint = source.getAttribute("color");
  // The star is a single metal with engraved shadows and polished edges.
  // Remap the steel midpoint while keeping black and white fixed.
  if (choice.profile === "shuriken" && paint && swatch) {
    const metal = linear(swatch);
    const colors = new BufferAttribute(new Uint16Array(3 * paint.count), 3, true);
    for (let i = 0; i < paint.count; i++) {
      for (const c of [0, 1, 2] as const) {
        const value = paint.getComponent(i, c);
        const base = steel[c];
        const target = metal[c];
        colors.setComponent(
          i,
          c,
          value <= base
            ? (value * target) / base
            : target + ((value - base) * (1 - target)) / (1 - base),
        );
      }
    }
    return source.clone().setAttribute("color", colors);
  }
  if (!weights || !paint) throw new Error("Missing attachment dye channels");
  const hue = choice.color === "prismatic" ? source.getAttribute("uv1") : undefined;
  const prism = hue ? new Color() : undefined;
  const fabric = swatch ? linear(swatch) : steel;
  const accent = plate ? linear(plate) : steel;
  const wraps = weapon ? source.getAttribute("uv1") : undefined;
  if (weapon && !wraps) throw new Error("Missing grip dye channel");
  let grip: Uint8Array | undefined;
  const leather = linear(
    fittedSwatch(("grip" in choice && choice.grip) || "brown") ?? steelSwatch,
  );
  const trim = linear(fittedSwatch(edgeDye) ?? steelSwatch);
  const colors = new BufferAttribute(new Uint16Array(3 * paint.count), 3, true);
  for (let i = 0; i < paint.count; i++) {
    if (prism && hue) prism.setHSL(hue.getX(i), 0.78, 0.62, SRGBColorSpace);
    const weight = weights.getX(i),
      highlight = plate ? weights.getY(i) : 0,
      wrap = wraps?.getX(i) ?? 0,
      edge = edgeDye ? (wraps?.getY(i) ?? 0) : 0;
    if (wrap > 0) {
      grip ??= new Uint8Array(paint.count);
      grip[i] = Math.round(255 * wrap);
    }
    for (const c of [0, 1, 2] as const) {
      const value = paint.getComponent(i, c);
      colors.setComponent(
        i,
        c,
        value * (1 - weight - highlight - wrap - edge) +
          weight *
            Math.min(
              1,
              (value * (prism ? prism[(["r", "g", "b"] as const)[c]] : fabric[c])) /
                steel[c],
            ) +
          highlight * Math.min(1, (value * accent[c]) / steel[c]) +
          wrap * Math.min(1, (value * leather[c]) / steel[c]) +
          edge * Math.min(1, (value * trim[c]) / steel[c]),
      );
    }
  }
  const geometry = source.clone();
  geometry.deleteAttribute("uv");
  geometry.deleteAttribute("uv1");
  if (grip) geometry.setAttribute("gripDye", new BufferAttribute(grip, 1, true));
  geometry.setAttribute("color", colors);
  return geometry;
};

// Shells with clearance around the skull. Fitted caps, integrated hair and
// close visors already follow the scalp, especially on the distant models.
const roomyHeadgear = new Set<FittedAttachment["profile"]>([
  "headwear-85d99e4047",
  "helmet",
  "headwear-6c7ff7217b",
  "hood",
  "hood-horned",
  "rounded-hood",
  "headwear-1477253d20",
  "headwear-67c0b038be",
  "headwear-bb1602bcf7",
  "headwear-71a0d74ebd",
  "headwear-1937fffde3",
  "watch-coif",
  "headwear-43568c5d3f",
  "watch-hood",
  "shoal-cowl",
  "field-cowl",
  "talon-cowl",
  "ember-cowl",
  "void-cowl",
  "lynx-cowl",
  "tide-cowl",
  "scaled-guard-hood",
  "scaled-serpent-hood",
  "dusk-visor",
  "cross-visor",
  "chapel-helm",
  "hollow-sun-hood",
  "pyre-cowl",
]);

/** Fit once in head-socket space, keeping the eye plane and the rear collar fixed. */
const fitHeadgear = (
  geometry: BufferGeometry,
  body: CharacterBody,
  profile: FittedAttachment["profile"],
) => {
  const pos = geometry.getAttribute("position");
  const female = body === "female";
  const pointedVisor = !female && profile === "headwear-85d99e4047";
  const depth = female ? 0.05 : 0.1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    // Ease out behind the jaw where the neck joins the moving head.
    const nape =
      (1 - MathUtils.smoothstep(y, -0.052, -0.014)) *
      (1 - MathUtils.smoothstep(z, 0, 0.033));
    const width = pointedVisor
      ? 0.772 + 0.08 * MathUtils.smoothstep(y, -0.045, 0)
      : female
        ? 0.92
        : 0.87;
    pos.setXYZ(
      i,
      x * MathUtils.lerp(width, 1, nape),
      pointedVisor ? y - 0.14 * Math.max(0, y - 0.025) : y,
      MathUtils.lerp(z, 0.065, depth * (1 - nape)),
    );
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

// The hat includes the locks beneath it. Tuck the ends above the collar and
// fold only the outer rim around the grips, keeping the lining against the hair.
const foldVolleyBrim = (
  geometry: BufferGeometry,
  source: BufferGeometry,
  female: boolean,
) => {
  const points = geometry.getAttribute("position");
  const dye = source.getAttribute("uv");
  for (let i = 0; i < points.count; i++) {
    const y = points.getY(i);
    if (y < 0.016) {
      if (y < 0) points.setY(i, y * 0.68);
      continue;
    }
    const x = points.getX(i);
    const z = points.getZ(i);
    // The undyed inner band sits at the root of the hair on every detail.
    if (z < 0.02 && y < 0.033 && dye.getY(i) === 0 && dye.getX(i) === 0)
      points.setY(i, y - 0.009);
    const edge = Math.abs(x);
    const rear = Math.max(0, -z - 0.045) * 0.92;
    const temple = Math.max(0, edge - 0.03) * 0.48;
    const peak = Math.max(0, y - 0.029) * 0.32;
    points.setX(i, x - Math.sign(x) * Math.max(0, edge - 0.055) * 0.38);
    const rim = z + rear + temple + peak;
    if (female) {
      // Curve the corners around the grips but leave space for the crown
      // of the head. The front lip rolls back above the recoil hand.
      const center = z + rear * 0.58 + temple + peak;
      const side = rim + Math.max(0, -rim - 0.014) * 0.24;
      points.setZ(
        i,
        MathUtils.lerp(center, side, MathUtils.smoothstep(edge, 0.012, 0.055)) -
          Math.max(0, rim - 0.078) * 0.46,
      );
    } else points.setZ(i, rim);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
};

type BladeMotion = "Slash" | "Thrust";
type MountKey =
  | "Combat"
  | BladeMotion
  | FittedHair["profile"]
  | NonNullable<FittedOutfitVariant["mount"]>;

type Mount = {
  position: number[];
  fittedMounts?: Partial<
    Record<MountKey, { position: number[]; quaternion?: number[] }>
  >;
  quaternion: number[];
  scale: number | number[];
  bone?: string;
};

const attachmentPose = (
  body: CharacterBody,
  choice: FittedAttachment,
  overCloak: boolean,
  carrier: boolean,
  attachments?: readonly FittedAttachment[],
): Mount => {
  if (choice.profile === "dagger" && choice.socket === "Hips")
    return items.dagger.sockets[body].WaistStow;
  if (choice.profile === "crown") return items.crown.sockets[choice.fit][body].Head;
  if (
    choice.profile === "weapon-c8b41947d7" &&
    choice.socket === "Hips" &&
    choice.fit === "side" &&
    body === "male"
  ) {
    const kunai = items[choice.profile];
    return { ...kunai.sockets.male.Hips, position: kunai.sidePosition };
  }
  const item = items[choice.profile];
  type Mounts = Partial<Record<FittedAttachment["socket"], Mount>>;
  const available: Mounts = item.sockets[body];
  const raised: Mounts | undefined =
    carrier && "carrier" in item
      ? item.carrier[body]
      : overCloak && "cloak" in item
        ? item.cloak[body]
        : undefined;
  const pose = raised?.[choice.socket] ?? available[choice.socket];
  if (!pose) throw new Error("Missing attachment mount");
  if (
    "archer" in item &&
    attachments?.some((part) => part.profile === "bow") &&
    !(
      choice.profile === "wide-hat" &&
      attachments.some((part) => part.profile === "crown")
    )
  ) {
    const archer: Partial<
      Record<CharacterBody, Pick<Mount, "position" | "quaternion">>
    > = item.archer;
    return { ...pose, ...archer[body] };
  }
  return pose;
};

/** Build an actor's mounted mesh from the shared attachment source and pose options. */
export const fittedAttachmentMesh = (
  source: unknown,
  body: CharacterBody,
  choice: FittedAttachment,
  {
    face,
    blade,
    combatHeight,
    stowMotion,
    overBeads,
    freeHands = false,
    bowDraw = false,
    foldBrim = false,
    parts,
    headInverse,
    mountKey,
    overCloak = false,
    carrier = false,
    attachments,
  }: {
    face?: FittedFace;
    blade?: BladeMotion;
    combatHeight?: number;
    stowMotion?: StowMotion;
    overBeads?: boolean;
    freeHands?: boolean;
    bowDraw?: boolean;
    foldBrim?: boolean;
    parts?: readonly FittedPart[];
    headInverse?: Matrix4;
    mountKey?: MountKey;
    overCloak?: boolean;
    carrier?: boolean;
    attachments?: readonly FittedAttachment[];
  } = {},
) => {
  if (!(source instanceof Mesh) || !(source.material instanceof MeshBasicMaterial))
    throw new Error("Missing fitted attachment");
  // Folding the rear rim preserves the angle of the front during throws and falls.
  const folded =
    foldBrim &&
    choice.profile === "wide-hat" &&
    (body === "male" ||
      attachments?.some(
        (part) =>
          ((part.socket === "RightStow" || part.socket === "RightHand") &&
            part.profile === "katana") ||
          (part.socket === "RightHand" && part.profile === "crossbow"),
      ));
  const pose = attachmentPose(
    body,
    choice,
    overCloak,
    carrier,
    folded ? undefined : attachments,
  );
  let geometry = isBeard(choice.profile)
    ? fittedHairGeometry(source.geometry, source.material, choice.color).geometry
    : dyeSurface(source.geometry, choice);
  // Pin hanging visor edges above the crossing arm. The two high crests
  // also need to clear the hilt as the raised wrist passes the forehead.
  if (
    blade &&
    combatHeight &&
    body === "male" &&
    (choice.profile === "headwear-67c0b038be" ||
      choice.profile === "headwear-1477253d20" ||
      choice.profile === "cross-visor" ||
      (choice.profile === "hood-sack" && parts?.includes("tunic-499b33e637")))
  ) {
    if (geometry === source.geometry) geometry = geometry.clone();
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i),
        x = pos.getX(i);
      if (y < -0.01 && choice.profile !== "headwear-1477253d20") {
        const edge = MathUtils.smoothstep(-y, 0.01, 0.063);
        pos.setY(i, y + 0.022 * edge);
        pos.setX(i, x * (1 - 0.18 * edge));
      }
      if (
        y > 0.07 &&
        (choice.profile === "headwear-67c0b038be" ||
          choice.profile === "headwear-1477253d20")
      ) {
        const u = MathUtils.smoothstep(y, 0.07, 0.127);
        pos.setX(
          i,
          x * (1 - (choice.profile === "headwear-67c0b038be" ? 0.62 : 0.28) * u),
        );
        pos.setZ(i, pos.getZ(i) - 0.066 * u);
      }
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  if (bowDraw && choice.profile === "helmet-horned") {
    // Lower the rear spikes and narrow the horns along the arrow path, leaving the dome and brow in place.
    if (geometry === source.geometry) geometry = geometry.clone();
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const back =
        (1 - MathUtils.smoothstep(pos.getZ(i), -0.026, 0.036)) *
        MathUtils.smoothstep(Math.hypot(pos.getX(i), pos.getZ(i)), 0.004, 0.032);
      pos.setY(i, y - Math.max(0, y - 0.035) * back * 0.53);
      if (pos.getZ(i) > 0.04)
        pos.setX(i, pos.getX(i) * (1 - 0.48 * MathUtils.smoothstep(y, 0.058, 0.11)));
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  if (folded) {
    if (geometry === source.geometry) geometry = geometry.clone();
    foldVolleyBrim(geometry, source.geometry, body === "female");
  }
  // Fold the high crest on the casting side above the brow.
  if (
    combatHeight &&
    !blade &&
    body === "male" &&
    (choice.profile === "jester-cap" ||
      choice.profile === "pyre-cowl" ||
      (freeHands && choice.profile === "icebranch-crown"))
  ) {
    if (geometry === source.geometry) geometry = geometry.clone();
    const pos = geometry.getAttribute("position");
    // The antler tips cross both wrists during the cast.
    const antlers = choice.profile === "icebranch-crown";
    const left = antlers ? -0.027 : -0.032;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i);
      if (antlers && x > 0.065 && y > 0.078)
        pos.setX(i, x - (x - 0.065) * 0.63 * MathUtils.smoothstep(y, 0.078, 0.115));
      if (x < left && y > 0.07)
        pos.setX(i, x + (left - x) * 0.74 * MathUtils.smoothstep(y, 0.07, 0.111));
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  if (combatHeight && blade && choice.profile === "hollow-sun-hood") {
    // Curl the outer horns clear of the casting arm without changing the mask.
    if (geometry === source.geometry) geometry = geometry.clone();
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        tip = Math.max(0, Math.abs(x) - 0.073);
      pos.setX(i, x - Math.sign(x) * tip * 0.25);
      pos.setY(i, pos.getY(i) + 0.08 * tip);
      pos.setZ(i, pos.getZ(i) + 0.265 * tip);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  // Gather the hanging straw over the shoulders, leaving the brim intact.
  if (
    combatHeight &&
    !blade &&
    body === "male" &&
    choice.profile === "thatch-hat" &&
    parts?.includes("open-travel-kimono")
  ) {
    if (geometry === source.geometry) geometry = geometry.clone();
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < 0.015) pos.setY(i, y + (0.015 - y) * 0.56);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  // Tuck the ties over the collar and lift the hem clear of the blocking arm.
  if (
    (blade &&
      (choice.profile === "watch-hood" ||
        (combatHeight &&
          (choice.profile === "field-cowl" ||
            choice.profile === "talon-cowl" ||
            choice.profile === "tide-cowl" ||
            choice.profile === "ember-cowl")))) ||
    (combatHeight &&
      !blade &&
      body === "female" &&
      parts?.includes("ranger-fringe") &&
      choice.profile === "field-cowl") ||
    (combatHeight &&
      !blade &&
      parts?.includes("crystal-guardian-armor") &&
      choice.profile === "hood") ||
    (combatHeight &&
      parts?.includes("lapped-guard-cuirass") &&
      choice.profile === "rounded-hood")
  ) {
    if (geometry === source.geometry) geometry = geometry.clone();
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i),
        z = pos.getZ(i);
      if (
        choice.profile === "talon-cowl" ||
        ((!blade ||
          parts?.includes("ranger-fringe") ||
          parts?.includes("quill-mantle")) &&
          choice.profile === "field-cowl")
      )
        pos.setY(i, y + Math.max(0, -y - 0.008) * 0.69);
      else pos.setY(i, y + Math.max(0, -y - 0.022) * 0.59);
      pos.setZ(i, z + Math.max(0, -z - 0.074) * 0.82);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  const ref = items[choice.profile];
  // The two short blades share one mesh. Drawing the first leaves the
  // second on the strap with its mounting tabs until it falls free.
  const spareKatana =
    choice.profile === "paired-katana" &&
    choice.socket === "LeftStow" &&
    attachments?.some((p) => p.profile === choice.profile && p.socket === "RightHand");
  // The final faces of a carried weapon fasten it to the back. Keep the
  // shared source intact for actors carrying a second copy of this weapon.
  // Each knife is a consecutive face range, followed by the clasp and strap.
  if (
    choice.profile === "paired-daggers" &&
    (choice.socket === "RightHand" || choice.socket === "LeftHand")
  ) {
    const index = geometry.getIndex();
    const counts: Partial<Record<number, number>> =
      items["paired-daggers"].bladeTriangles;
    const count = index && counts[index.count / 3];
    if (!index || !count || count * 6 > index.count)
      throw new Error("Missing paired grip range");
    const first = choice.socket === "RightHand" ? 0 : count * 3;
    if (geometry === source.geometry) geometry = geometry.clone();
    geometry.setIndex(
      new BufferAttribute(index.array.subarray(first, first + count * 3), 1),
    );
  } else if ((choice.socket === "RightHand" || spareKatana) && "heldTriangles" in ref) {
    const index = geometry.getIndex();
    const counts: Partial<Record<number, number>> = ref.heldTriangles;
    const count = index && counts[index.count / 3];
    if (
      !index ||
      !count ||
      count * 3 > index.count ||
      (spareKatana && count * 6 >= index.count)
    )
      throw new Error("Missing fitted grip range");
    if (geometry === source.geometry) geometry = geometry.clone();
    // Back-mounted poles have a body-space origin. Use the grip axis for
    // both the held pose and the rigid release onto the floor.
    if ("heldFrame" in ref)
      geometry.applyMatrix4(new Matrix4().fromArray(ref.heldFrame));
    geometry.setIndex(
      new BufferAttribute(
        spareKatana
          ? index.array.subarray(count * 3)
          : index.array.subarray(0, count * 3),
        1,
      ),
    );
  }
  const rounded = choice.socket === "Head" && roomyHeadgear.has(choice.profile);
  // A stacked crown has a separate mount sized to the outer shell.
  const fitShell = rounded && !attachments?.some((part) => part.profile === "crown");
  const fire =
    choice.profile === "flame-aura" ||
    choice.profile === "flame-fists" ||
    choice.profile === "single-hand-flames";
  const mesh = new Mesh(
    geometry,
    fire ||
      !source.material.vertexColors ||
      source.material.transparent ||
      source.material.userData.characterFlame
      ? source.material.clone()
      : createFittedGearMaterial(
          source.material,
          rounded,
          geometry.hasAttribute("gripDye"),
        ),
  );
  mesh.name =
    choice.profile === "dagger" && choice.socket === "Hips"
      ? "ThrownDagger"
      : source.name || items[choice.profile].name;
  const mount =
    (mountKey && pose.fittedMounts?.[mountKey]) ??
    (blade && pose.fittedMounts?.[blade]) ??
    (combatHeight !== undefined || blade ? pose.fittedMounts?.Combat : undefined);
  mesh.position.fromArray(mount?.position ?? pose.position);
  mesh.quaternion.fromArray(mount?.quaternion ?? pose.quaternion).normalize();
  if (typeof pose.scale === "number") mesh.scale.setScalar(pose.scale);
  else mesh.scale.fromArray(pose.scale);
  const longTrim =
    body === "male" &&
    (choice.profile === "facial-hair-e5f850fd49" ||
      choice.profile === "facial-hair-f471dfa0a1");
  const swingingBeard =
    blade &&
    ((choice.profile === "beard-long" && (body === "male" || blade === "Slash")) ||
      longTrim);
  const shortTrim =
    !blade &&
    body === "male" &&
    (choice.profile === "facial-hair-9529f249a0" ||
      choice.profile === "facial-hair-3e688d45cf");
  const combatBeard =
    combatHeight &&
    (choice.profile === "beard-long" ||
      choice.profile === "beard-full" ||
      shortTrim ||
      (!blade &&
        (longTrim ||
          (body === "male" && choice.profile === "facial-hair-de1a02c754"))));
  const followsFace =
    face && headInverse && (choice.profile === "mask" || isBeard(choice.profile));
  if (
    (swingingBeard ||
      combatBeard ||
      followsFace ||
      fitShell ||
      (freeHands &&
        (choice.profile === "daybreak-train" ||
          choice.profile === "thread-streamers" ||
          choice.profile === "daybreak-crown" ||
          choice.profile === "night-hooks")) ||
      ((blade || freeHands) && choice.profile === "frayed-shoulder-mantle") ||
      (blade &&
        choice.profile === "back-polearm" &&
        attachments?.some(
          (part) => part.socket === "RightHand" && part.profile === "axe",
        )) ||
      ((blade || combatHeight) && choice.profile === "long-field-scarf")) &&
    geometry === source.geometry
  ) {
    geometry = source.geometry.clone();
    mesh.geometry = geometry;
  }
  // Fold only the raised lip below the unarmed guard's crossing wrist.
  if (freeHands && body === "male" && choice.profile === "frayed-shoulder-mantle") {
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0.092) pos.setY(i, y - (y - 0.092) * 0.76);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  // Sweep the outer rays behind the guarding wrist while preserving the crown.
  if (freeHands && choice.profile === "daybreak-crown") {
    const p = geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        wing = Math.max(0, Math.abs(x) - 0.046);
      p.setX(i, x - Math.sign(x) * wing * 0.72);
      p.setY(i, p.getY(i) + wing * 0.12);
      p.setZ(i, p.getZ(i) - wing * 0.13);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  // Seat the crossed hooks behind the collar. The scarf tails pass between them.
  if (freeHands && choice.profile === "night-hooks") {
    const p = geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        peg =
          MathUtils.smoothstep(z, -0.08, -0.016) *
          MathUtils.smoothstep(0.112 - Math.abs(x), 0.008, 0.02);
      p.setX(i, x * (0.91 - 0.53 * peg));
      p.setZ(i, z + 0.063 * peg - Math.max(0, y - 0.06) * 0.52);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  if (
    freeHands &&
    choice.profile === "long-field-scarf" &&
    attachments?.some((x) => x.profile === "night-hooks")
  ) {
    const p = geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const lerp = 1 - MathUtils.smoothstep(y, 0.028, 0.09);
      p.setX(i, x - lerp * (0.73 * x + 0.005));
      p.setZ(i, z + lerp * 0.6 * Math.max(0, -z - 0.06));
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  if (
    blade &&
    choice.profile === "long-field-scarf" &&
    attachments?.some(({ profile }) => profile === "frost-crescent-cleaver")
  ) {
    // Pin the knot at the collar and gather the tails between the raised pauldrons.
    const p = geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const tuck = 1 - MathUtils.smoothstep(p.getY(i), 0.077, 0.099);
      p.setX(i, p.getX(i) * (0.79 - tuck * 0.23) + 0.009 * tuck);
      p.setZ(i, p.getZ(i) + 0.012 - tuck * 0.04);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  if (fitShell) fitHeadgear(geometry, body, choice.profile);
  if (followsFace) {
    mesh.updateMatrix();
    applyFittedFace(
      geometry,
      face,
      geometry.getAttribute("position").count,
      headInverse.clone().invert().multiply(mesh.matrix),
    );
  }
  mesh.frustumCulled = false;
  // Keep the fire along the wrist, clear of the leading knuckles and the casting elbow.
  const handFire =
    combatHeight &&
    !blade &&
    body === "male" &&
    fire &&
    choice.profile !== "flame-aura";
  if (handFire) {
    mesh.position.y += 0.051;
    mesh.position.x -= choice.socket === "LeftHand" ? 0.015 : 0.021;
  }
  mesh.castShadow = !fire;
  if (fire) mesh.material.color.setScalar(1.48);
  // The pointed mantle covers the scabbard tip as the caster turns.
  const fixedByCloak =
    stowMotion === "Spellcast"
      ? parts?.includes("reef-mantle") &&
        !(
          body === "female" &&
          choice.profile === "sword" &&
          parts.includes("reef-pauldrons")
        )
      : overCloak;
  const animate = combatBeard
    ? bindCombatBeard(
        mesh,
        body,
        combatHeight,
        shortTrim ? 0.017 : choice.profile === "beard-full" ? 0.01 : 0,
        overBeads,
      )
    : swingingBeard
      ? bindBeardSwing(mesh, blade)
      : fire
        ? (phase: number, motion?: CharacterAnimationName) => {
            const angle = phase * 2 * Math.PI;
            mesh.rotation.y = angle;
            mesh.scale.y =
              (typeof pose.scale === "number" ? pose.scale : (pose.scale[1] ?? 1)) *
              (1 + 0.12 * Math.sin(angle * 3));
            if (handFire) {
              // Fade the tips as the hands roll under the falling shoulder.
              const heat =
                motion === "die" ? 1 - MathUtils.smoothstep(phase, 0.1, 0.32) : 1;
              mesh.visible = heat > 0;
              mesh.scale
                .set(0.56, mesh.scale.y * 0.64, 0.56)
                .multiplyScalar(Math.max(0.001, heat));
            }
          }
        : stowMotion &&
            (choice.socket === "RightStow" ||
              (stowMotion === "Spellcast" &&
                (choice.socket === "LeftStow" || choice.socket === "WaistStow"))) &&
            (!mount || body === "female") &&
            !fixedByCloak
          ? bindFittedStow(mesh, body, choice, stowMotion, parts ?? [], attachments)
          : undefined;

  return {
    profile: choice.profile,
    socket: pose.bone ?? choice.socket,
    animate,
    mesh,
    dispose: () => {
      mesh.removeFromParent();
      mesh.material.dispose();
      if (geometry !== source.geometry) geometry.dispose();
    },
  };
};

/**
 * Pivot about the palm as the grip passes the brow or the walking thigh. Sample
 * from the fixed mount so rewind and detail changes cannot accumulate turn.
 */
export const bindCastGrip = (
  mesh: Mesh,
  body: CharacterBody,
  weapon: FittedAttachment["profile"],
  hair: FittedHair["profile"] | undefined,
  horned: boolean,
) => {
  const skirtKnife = horned && weapon === "dagger" && body === "male";
  let yaw = 0;
  let roll: number;
  if (
    weapon === "dagger" &&
    body === "male" &&
    (horned ||
      hair === "hairstyle-8ce97878bc" ||
      hair === "hairstyle-0f8b267b6b" ||
      hair === "hair-cowlick")
  ) {
    yaw = horned ? 20 : 18;
    roll = horned ? -14 : -12;
  } else if (horned && weapon === "paired-daggers") {
    yaw = -21;
    roll = 12;
  } else if (
    horned &&
    (weapon === "katana" ||
      weapon === "sword" ||
      weapon === "trident" ||
      weapon === "flail")
  ) {
    roll = -13;
  } else return;
  const rest = mesh.quaternion.clone();
  const turn = new Quaternion().setFromEuler(
    new Euler(0, MathUtils.degToRad(yaw), MathUtils.degToRad(roll)),
  );
  turn.premultiply(rest);
  // The trident origin is on the shaft, 218 mm from the palm.
  const centre =
    weapon === "trident" ? new Vector3(0.218 * mesh.scale.x, 0, 0) : undefined;
  const pivot = centre?.clone().applyQuaternion(rest).add(mesh.position);
  let turned = false;
  return (phase: number, motion?: CharacterAnimationName) => {
    const weight =
      motion === "spellcast"
        ? MathUtils.smoothstep(phase, 0.16, 0.26) *
          (1 - MathUtils.smoothstep(phase, 0.33, 0.45))
        : motion === "walk" && skirtKnife
          ? 0.65 *
            MathUtils.smoothstep(phase, 0.27, 0.39) *
            (1 - MathUtils.smoothstep(phase, 0.87, 0.96))
          : 0;
    if (weight || turned) mesh.quaternion.slerpQuaternions(rest, turn, weight);
    if (centre && pivot && (weight || turned))
      mesh.position.copy(centre).applyQuaternion(mesh.quaternion).negate().add(pivot);
    turned = weight > 0;
  };
};

const beardLift = (phase: number) =>
  MathUtils.smoothstep(phase, 0.119, 0.188) *
  (1 - MathUtils.smoothstep(phase, 0.225, 0.27));

/** The long beard follows the chin through each sweep of the throwing arm. */
export const throwBeardLift = (phase: number) => {
  const wave = (a: number, b: number, c: number, d: number) =>
    MathUtils.smoothstep(phase, a, b) * (1 - MathUtils.smoothstep(phase, c, d));
  return Math.max(
    0.4 * wave(0.03, 0.12, 0.24, 0.35),
    0.65 * wave(0.32, 0.43, 0.55, 0.72),
  );
};

/** In a blend the throwing shoulder can still be crossing the chin after
 * the next action takes over. Keep the existing lift until the arm clears
 * the lower beard, in the same local coordinates as its morph targets. */
export const clearThrowBeard = (mesh: Mesh, shoulder: Vector3) => {
  const weights = mesh.morphTargetInfluences;
  if (weights?.length !== 2) return;
  const point = mesh.worldToLocal(shoulder);
  const gap = point.x ** 2 + (point.y + 0.11) ** 2 + (point.z - 0.045) ** 2;
  const lift = 0.65 * (1 - MathUtils.smoothstep(gap, 0.0029, 0.0085));
  weights[0] = Math.max(weights[0] ?? 0, lift);
};

/** The collar lifts the long locks as the chin drops, while the jab brushes them to the side. */
const bindCombatBeard = (
  mesh: Mesh,
  body: CharacterBody,
  height: number,
  tipLift: number,
  overBeads = false,
) => {
  const position = mesh.geometry.getAttribute("position");
  if (tipLift) {
    // At full recoil the lower edge compresses against the collar.
    const tip = position.clone();
    let bottom = 0;
    for (let i = 0; i < tip.count; i++) bottom = Math.min(bottom, tip.getY(i));
    for (let i = 0; i < tip.count; i++) {
      const y = tip.getY(i);
      tip.setY(
        i,
        y + (MathUtils.smoothstep(-y, -bottom * 0.65, -bottom) * tipLift) / height,
      );
    }
    mesh.geometry.morphAttributes.position = [tip];
    mesh.updateMorphTargets();
    return (phase: number, motion?: CharacterAnimationName) => {
      if (mesh.morphTargetInfluences)
        mesh.morphTargetInfluences[0] = motion === "hurt" ? beardLift(phase) : 0;
    };
  }
  const pivot = new Vector3(0, -0.066 / height, 0.053 / height);
  const point = new Vector3(),
    turn = new Euler();
  const target = (pitch: number, roll: number) => {
    const shape = new BufferAttribute(new Float32Array(position.count * 3), 3);
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).sub(pivot);
      const bend =
        MathUtils.smoothstep(-point.y, 0, 0.068 / height) * MathUtils.DEG2RAD;
      point.applyEuler(turn.set(pitch * bend, 0, roll * bend)).add(pivot);
      shape.setXYZ(i, point.x, point.y, point.z);
    }
    return shape;
  };
  mesh.geometry.morphAttributes.position = [target(-55, 0), target(0, 12)];
  mesh.updateMorphTargets();
  return (phase: number, motion?: CharacterAnimationName) => {
    const weights = mesh.morphTargetInfluences;
    if (!weights) return;
    const wave = (a: number, b: number, c: number, d: number) =>
      MathUtils.smoothstep(phase, a, b) * (1 - MathUtils.smoothstep(phase, c, d));
    weights[0] = 0;
    weights[1] = 0;
    switch (motion) {
      case "throw":
        weights[0] = throwBeardLift(phase);
        break;
      case "die":
        weights[0] =
          body === "male"
            ? 0.73 * wave(0, 0.019, 0.082, 0.135)
            : 0.55 * wave(0.01, 0.054, 0.14, 0.245) +
              0.12 * wave(0.31, 0.389, 0.43, 0.53);
        break;
      case "hurt":
        weights[0] = beardLift(phase);
        break;
      case "block":
        weights[0] = 0.47 * wave(0.2, 0.33, 0.57, 0.67);
        break;
      case "punch":
        if (overBeads) weights[0] = 0.06;
        weights[1] = wave(0.12, 0.25, 0.34, 0.56);
        break;
    }
  };
};

/** Keep the roots on the chin while the ends follow the turn past the raised sleeve. */
const bindBeardSwing = (mesh: Mesh, blade: BladeMotion) => {
  const position = mesh.geometry.getAttribute("position");
  const sweep = new BufferAttribute(new Float32Array(position.count * 3), 3);
  const pivot = 0.065 / 1.81;
  const point = new Vector3();
  const turn = new Euler();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    point.y += pivot;
    const bend = MathUtils.smoothstep(-point.y, 0, pivot);
    point.applyEuler(turn.set((bend * Math.PI) / 18, 0, (bend * Math.PI) / 6));
    sweep.setXYZ(i, point.x, point.y - pivot, point.z);
  }
  mesh.geometry.morphAttributes.position = [sweep];
  mesh.updateMorphTargets();
  const slash = blade === "Slash";
  const peak = slash ? 0.46 : 0.325;
  return (phase: number) => {
    if (mesh.morphTargetInfluences)
      mesh.morphTargetInfluences[0] =
        1 -
        MathUtils.smoothstep(
          Math.abs(phase - peak),
          slash ? 0.04 : 0.115,
          slash ? 0.18 : 0.245,
        );
  };
};
