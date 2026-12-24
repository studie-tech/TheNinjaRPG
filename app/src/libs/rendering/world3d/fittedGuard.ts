import type { FittedAttachment } from "@/libs/rendering/world3d/fittedAttachment";
import type { FittedPart } from "@/libs/rendering/world3d/fittedClothing";
import { wearsFittedCloak } from "@/libs/rendering/world3d/fittedClothing";
import {
  clearsGuardStraps,
  clearsRaisedArm,
  crossesGuardStraps,
  duelistCoats,
  fitsBladePair,
  fitsSheathPair,
  guardSling,
  isBladeUniform,
  isEncounterWeapon,
  isFieldGuardCoat,
  isFlatCarry,
  isGuardRobe,
  isLongCarry,
  isOutsideSwing,
  isPlateGuard,
  isSwordWrap,
  isVolleyPole,
  kunaiProfile,
  shirtBeards,
  swapGuardStraps,
  volleyStraps,
  wearsGuardArmour,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import type { FittedLook } from "@/libs/rendering/world3d/fittedLook";
import {
  foxEars,
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  foxTails,
  longFoxEars,
  shortFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";

// Different carriers can seat on the same spine bone. Match the complete
// multiset, including duplicates, before enforcing the ordinary one-per-socket rule.
type GuardPart = `${FittedAttachment["socket"]}:${FittedAttachment["profile"]}`;
const kit = (...parts: GuardPart[]) => parts.sort().join("|");
const watchSpear = kit("RightStow:streamered-leaf-spear", "Spine2:long-field-scarf");
const drawnWatchSpear = kit(
  "RightHand:streamered-leaf-spear",
  "Spine2:long-field-scarf",
);
const scarfOnly = kit("Spine2:long-field-scarf");
const pairedCleavers = kit(
  "LeftStow:ice-cleaver",
  "RightStow:ice-cleaver",
  "Spine2:frayed-shoulder-mantle",
);
const shoalKits = new Set([
  kit("Spine2:seal-tags"),
  kit("RightStow:wayfinder-compass-spike-kit"),
  kit("RightStow:oathkeeper-lantern-kit"),
]);
const inspectionKit = kit(
  "Spine2:long-field-scarf",
  "Spine2:industrial-tank-pack",
  "RightStow:inspection-canister",
  "LeftStow:ampoule-toolcase",
  "Spine2:prism-gauge",
);
const tankKits = new Set([
  inspectionKit,
  kit(
    "Spine2:long-field-scarf",
    "Spine2:industrial-tank-pack",
    "RightStow:caged-crystal-staff",
    "LeftStow:foundry-crucible",
    "Spine2:furnace-gauge",
  ),
]);
const mantleKatana = kit(
  "Spine2:frayed-shoulder-mantle",
  "Spine2:long-field-scarf",
  "RightStow:katana",
);
const mantleSword = kit(
  "Spine2:frayed-shoulder-mantle",
  "Spine2:long-field-scarf",
  "RightStow:sword",
);
const pairedScarf = kit("RightStow:paired-katana", "Spine2:long-field-scarf");
const scribe = kit("Spine2:scribe-tablet");
const mantleScarf = kit("Spine2:frayed-shoulder-mantle", "Spine2:long-field-scarf");
const bowAndQuiver = ["RightStow:field-archer-bow", "Spine2:archer-quiver"] as const;
const fieldArcher = kit(...bowAndQuiver);
const scarfArcher = kit(...bowAndQuiver, "Spine2:long-field-scarf");
const mantleArcher = kit(...bowAndQuiver, "Spine2:frayed-shoulder-mantle");
const cowlKatana = kit("Spine2:frayed-shoulder-mantle", "RightStow:katana");
const knifeKatana = kit(
  "Spine2:long-field-scarf",
  "Hips:hip-sheathed-knife",
  "RightStow:katana",
);
const scarfSword = kit("RightStow:sword", "Spine2:long-field-scarf");
const fireKatana = kit("Ground:flame-aura", "RightStow:katana");
const iceScarf = kit("RightStow:ice-katana", "Spine2:long-field-scarf");
// The back carrier can share a guard pose with several outfits. Recoil
// also needs clearance from the exact hood, sleeve and hair combination.
type CarrierFit = {
  body: FittedWardrobe["body"];
  hair: NonNullable<FittedWardrobe["hair"]>["profile"] | null;
  parts: FittedWardrobe["parts"];
  // A back mount needs only its supporting layers. Drawing also requires
  // the exact remaining garments tested through the swing and fall.
  drawLayers?: FittedWardrobe["parts"];
  head: FittedAttachment["profile"][];
  guardedVolley?: boolean;
  // A draw can move a throwing knife to its holster or leave the belt empty.
  drawKit?: true | string;
  mount?: FittedOutfitVariant["mount"];
  drape?: FittedOutfitVariant["hair"];
};
// Loose hems and tails need room for the sheaths to fall in the mounted order.
const throwingBelt = `Hips:${kunaiProfile}`;
const foxKnife = kit(
  throwingBelt,
  `Hips:${foxTailPants}`,
  "RightStow:dagger",
  "LeftStow:bow",
);
const foxBow = kit(
  throwingBelt,
  `Hips:${foxTailPants}`,
  "RightStow:bow",
  "LeftStow:dagger",
);
const volleyFits = new Map<string, CarrierFit>([
  [
    kit(throwingBelt, `Hips:${foxTailPants}`, "RightStow:katana", "LeftStow:katana"),
    {
      guardedVolley: true,
      drawKit: true,
      body: "male",
      hair: "hair-ponytail",
      parts: ["pants", "belt", "footarmour", "plate", "necklace"],
      head: [longFoxEars, "mask"],
    },
  ],
  [
    foxBow,
    {
      guardedVolley: true,
      drawKit: foxKnife,
      body: "female",
      hair: "hair-ponytail",
      parts: ["shirt", "pants", "sandals", "belt", "scarf"],
      head: [longFoxEars, "mask", "piercing"],
    },
  ],
  [
    kit("Hips:shuriken", "RightStow:whip", "LeftStow:sickle", "RightForeArm:shield"),
    {
      drawKit: kit("RightStow:whip", "LeftStow:sickle", "RightForeArm:shield"),
      body: "female",
      hair: null,
      parts: ["shirt", "pants", "belt", "legarmour", "boots", "hooded-cloak"],
      head: ["glasses", "hood", "crown"],
    },
  ],
  [
    kit("LeftStow:katana", "RightStow:bow", "Hips:shuriken"),
    {
      body: "female",
      hair: "hair-long",
      parts: ["shirt", "pants", "belt", "boots"],
      head: ["glasses", "crown"],
    },
  ],
  [
    kit("RightStow:katana", "LeftStow:trident", "Hips:dagger"),
    {
      drawKit: kit("RightStow:katana", "LeftStow:trident", "WaistStow:dagger"),
      body: "female",
      hair: "hairstyle-1cfcf00a94",
      parts: ["shirt", "pants", "sandals"],
      head: ["mask"],
    },
  ],
  [
    kit("RightStow:sword", "LeftStow:trident", "RightForeArm:shield", throwingBelt),
    {
      guardedVolley: true,
      body: "female",
      hair: "hair-short",
      parts: ["pants", "belt", "legarmour", "footarmour", "leather", "gem"],
      head: ["glasses", "headband", "mask"],
    },
  ],
  [
    kit("LeftStow:katana", "RightForeArm:shield", throwingBelt),
    {
      guardedVolley: true,
      body: "female",
      hair: null,
      parts: ["pants", "robe", "tabi", "belt", "armarmour", "necklace"],
      head: ["piercing", "hood", "mask"],
    },
  ],
  [
    kit("LeftStow:dagger", "LeftForeArm:weapon-f08fab6aa1", "ReplicaStow:bow"),
    {
      body: "male",
      hair: null,
      parts: ["shirt", "pants", "sandals", "legarmour", "hooded-cloak", "gem"],
      head: ["hood"],
    },
  ],
  [
    kit("LeftStow:sword", "RightForeArm:shield", "LeftForeArm:weapon-f08fab6aa1"),
    {
      body: "male",
      hair: null,
      parts: ["shirt", "pants", "sandals", "hooded-cloak", "gem"],
      head: ["wide-hat"],
    },
  ],
  [
    kit("LeftStow:sword", "RightForeArm:shield", "Hips:shuriken"),
    {
      body: "male",
      hair: null,
      parts: ["shirt", "pants", "footarmour", "hooded-cloak", "necklace", "beads"],
      head: ["hood", "headband"],
    },
  ],
  [
    kit("RightStow:katana", throwingBelt),
    {
      drawKit: true,
      body: "male",
      hair: null,
      parts: ["shirt", "pants", "boots", "hooded-cloak", "bracelet", "gem"],
      head: ["beard-full", "hood", "crown"],
    },
  ],
  [
    kit("RightStow:katana", "LeftStow:sword", throwingBelt),
    {
      drawKit: true,
      body: "male",
      hair: null,
      parts: ["shirt", "pants", "belt", "footarmour", "hooded-cloak", "necklace"],
      head: ["hood", "mask"],
    },
  ],
  [
    kit(throwingBelt),
    {
      guardedVolley: true,
      body: "female",
      hair: "hair-ponytail",
      parts: [
        "pants",
        "belt",
        "legarmour",
        "footarmour",
        "kitsune-armor",
        "armarmour",
        "beads",
      ],
      head: ["bandana", longFoxEars],
    },
  ],
  [
    kit(throwingBelt, `Hips:${foxTailShorts}`, "RightStow:dagger", "LeftStow:dagger"),
    {
      guardedVolley: true,
      body: "female",
      hair: "hair-long",
      parts: ["shirt", "shorts", "belt", "boots"],
      head: ["headband", "mask"],
    },
  ],
  [
    kit(throwingBelt, `Hips:${foxTailSkirt}`, "RightStow:fan", "LeftStow:katana"),
    {
      guardedVolley: true,
      body: "female",
      hair: "hair-ponytail",
      parts: ["belt", "skirt", "boots", "leather", "ring"],
      head: [longFoxEars, "mask"],
    },
  ],
  [
    kit(throwingBelt, `Hips:${foxTailSkirt}`, "RightStow:katana", "LeftStow:katana"),
    {
      guardedVolley: true,
      body: "female",
      hair: "hair-short",
      parts: ["belt", "skirt", "boots", "leather", "necklace"],
      head: ["piercing", shortFoxEars],
    },
  ],
]);
const scarfKatana = kit("RightStow:katana", "Spine2:long-field-scarf");
const carrierFits: [string, CarrierFit][] = [
  [
    scarfArcher,
    {
      body: "male",
      hair: "hair-messy",
      parts: ["long-sleeved-field-coat", "field-shoulder-guards", "ragged-guard-sash"],
      head: [],
      mount: "fieldCarry",
    },
  ],
  [
    fieldArcher,
    {
      body: "male",
      hair: "hair-messy",
      parts: ["ragged-wrap-tunic", "neck-wrap", "ranger-fringe"],
      head: ["mask"],
      mount: "fieldCarry",
    },
  ],
  [
    kit("Spine2:back-polearm"),
    {
      body: "male",
      hair: "hairstyle-524853730a",
      parts: ["tunic-499b33e637", "lacquer-pauldrons"],
      head: ["headband"],
      mount: "fieldCarry",
    },
  ],
  [
    kit("RightStow:leaf-spear"),
    {
      body: "female",
      hair: null,
      parts: ["long-sleeved-field-coat", "ranger-fringe"],
      drawLayers: ["loose-field-trousers", "boots"],
      head: ["field-cowl"],
      mount: "fieldCarry",
    },
  ],
  [
    kit("Spine2:swept-katana"),
    {
      body: "male",
      hair: "hair-low-knot",
      parts: [
        "long-sleeved-field-coat",
        "belt-double",
        "lacquer-pauldrons",
        "neck-wrap",
      ],
      head: [],
      mount: "fieldCarry",
    },
  ],
  [
    kit("RightStow:caged-crystal-staff", "Spine2:blossom-wheel"),
    {
      body: "male",
      hair: "hair-flowing-skull",
      parts: ["celestial-wrap"],
      head: ["skeletal-visage"],
      mount: "fieldCarry",
    },
  ],
  [
    kit("Spine2:reed-basket"),
    {
      body: "male",
      hair: null,
      parts: ["field-wrap-top", "field-sash-pouch"],
      head: ["conical-travel-hat"],
    },
  ],
  [
    scarfKatana,
    {
      body: "male",
      hair: null,
      parts: [
        "tunic-43ca6c36b9",
        "neck-wrap",
        "ragged-guard-sash",
        "wrapped-forearm-plates",
      ],
      head: ["conical-travel-hat", "mask"],
    },
  ],
  [
    kit("LeftStow:axe", "RightStow:axe", "Spine2:back-polearm"),
    {
      body: "male",
      hair: null,
      parts: ["plate", "lacquer-pauldrons", "ragged-guard-sash"],
      head: ["headwear-85d99e4047"],
      mount: "pairedAxes",
    },
  ],
  [
    kit("LeftStow:seal-card-fan", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: ["sleeved-segmented-cuirass", "left-lapped-pauldron", "scarf"],
      head: ["conical-travel-hat", "mask"],
      mount: "sealFan",
    },
  ],
  [
    kit("RightStow:patrol-leaf-spear", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: [
        "tunic-43ca6c36b9",
        "field-shoulder-guards",
        "neck-wrap",
        "ragged-guard-sash",
      ],
      drawLayers: [
        "loose-training-trousers",
        "boots",
        "bound-shin-guards",
        "wrapped-forearm-plates",
        "fingerless-gloves",
      ],
      head: ["conical-travel-hat", "mask"],
      mount: "patrol",
    },
  ],
  [
    iceScarf,
    {
      body: "male",
      hair: "hair-high-tail",
      parts: [
        "plate",
        "glacier-bracers",
        "watch-pauldrons",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
      ],
      head: ["ice-crown"],
      mount: "iceCrown",
    },
  ],
  [
    kit("RightStow:leaf-spear", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: [
        "tunic-43ca6c36b9",
        "neck-wrap",
        "ragged-guard-sash",
        "wrapped-forearm-plates",
      ],
      drawLayers: [
        "loose-training-trousers",
        "boots",
        "bound-shin-guards",
        "fingerless-gloves",
      ],
      head: ["field-cowl", "mask"],
      mount: "patrol",
    },
  ],
  [
    kit("RightStow:cinder-sabre", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: [
        "tunic-43ca6c36b9",
        "lacquer-pauldrons",
        "neck-wrap",
        "ragged-guard-sash",
      ],
      head: ["headwear-71a0d74ebd"],
      drawLayers: [
        "loose-training-trousers",
        "footarmour",
        "bound-shin-guards",
        "wrapped-forearm-plates",
        "fingerless-gloves",
      ],
      mount: "sabre",
    },
  ],
  [
    kit("RightStow:great-katana"),
    {
      body: "male",
      hair: null,
      parts: ["plate", "ragged-guard-sash"],
      head: ["blade-helm"],
    },
  ],
  [
    scarfOnly,
    {
      body: "male",
      hair: null,
      parts: ["plate"],
      head: ["relay-helm"],
      mount: "watchScarf",
    },
  ],
  [
    kit("RightStow:frost-crescent-cleaver", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: ["wind-robe", "reef-pauldrons", "low-neck-wrap"],
      head: ["field-cowl", "mask"],
      mount: "watchScarf",
    },
  ],
  [
    kit("Spine2:long-field-scarf", "Spine2:night-hooks"),
    {
      body: "male",
      hair: null,
      parts: ["sleeved-segmented-cuirass", "left-lapped-pauldron", "scarf"],
      head: ["field-cowl", "mask"],
      mount: "watchScarf",
    },
  ],
  [
    scarfKatana,
    {
      body: "male",
      hair: "hair-windswept",
      parts: ["left-lapped-pauldron", "duelist-tails", "hanging-side-sash"],
      head: [],
      mount: "watchScarf",
    },
  ],
  [
    kit("RightStow:dagger", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: ["edged-field-coat", "neck-wrap", "wrapped-forearm-plates"],
      head: ["hood", "smooth-face-mask"],
      mount: "hoodScarf",
    },
  ],
  [
    kit("RightStow:patrol-leaf-spear", "LeftForeArm:riveted-roundshield"),
    {
      body: "male",
      hair: null,
      parts: ["ragged-serpent-cloak", "scaled-serpent-cuirass"],
      drawLayers: [
        "pants",
        "shoes-f30e45cd9d",
        "padded-forearm-plates",
        "scaled-serpent-tassets",
        "field-shoulder-guards",
        "low-neck-wrap",
        "rounded-knee-greaves",
        "fingerless-gloves",
      ],
      head: ["scaled-guard-hood"],
    },
  ],
  [
    kit("RightStow:dagger", "Spine2:crown-tags"),
    {
      body: "male",
      hair: null,
      parts: ["ragged-serpent-cloak", "ragged-wrap-tunic"],
      head: ["field-cowl", "mask"],
    },
  ],
  [
    kit("RightStow:bell-hammer"),
    {
      body: "male",
      hair: null,
      parts: ["plate", "lacquer-pauldrons"],
      head: ["headwear-6c7ff7217b", "smooth-face-mask"],
      drawLayers: [
        "loose-training-trousers",
        "legarmour",
        "footarmour",
        "armarmour",
        "ragged-guard-sash",
        "gloves",
      ],
    },
  ],
  [
    kit("Spine2:radiant-wheel", "LeftStow:ceremonial-lantern"),
    { body: "female", hair: "hair-wavy", parts: ["celestial-wrap"], head: [] },
  ],
  [
    kit("Spine2:solstice-wheel"),
    {
      body: "female",
      hair: "hairstyle-17b4801af2",
      parts: ["clockwork-robe", "neck-wrap"],
      head: ["mask"],
    },
  ],
  [
    kit("Spine2:back-mounted-staff"),
    {
      body: "male",
      hair: null,
      parts: ["single-shoulder-wrap", "cloth-wrist-wraps"],
      head: [],
    },
  ],
  [
    kit("Spine2:gallery-frame"),
    {
      body: "male",
      hair: "hair-windswept-skull",
      parts: ["court-tailcoat", "neck-wrap"],
      head: ["skeletal-visage"],
    },
  ],
  [
    kit("Spine2:cask-hammer"),
    {
      body: "male",
      hair: null,
      parts: ["cellar-apron", "lacquer-pauldrons", "wrapped-forearm-plates"],
      head: ["skeletal-visage"],
    },
  ],
  [
    kit("Spine2:salvage-reel"),
    {
      body: "female",
      hair: "hair-low-knot",
      parts: ["long-sleeved-field-wrap", "field-sash-pouch"],
      head: ["kerchief"],
    },
  ],
  [
    kit("RightStow:elemental-staff"),
    {
      body: "female",
      hair: null,
      parts: ["celestial-wrap", "plain-travel-cloak"],
      drawLayers: ["loose-training-trousers", "boots"],
      head: ["field-cowl"],
    },
  ],
  [
    kit("RightStow:jewel-staff"),
    {
      body: "female",
      hair: "hair-windswept",
      parts: ["celestial-wrap", "open-toe-training-sandals"],
      drawLayers: ["pants"],
      head: [],
    },
  ],
  [
    kit("RightStow:sword-arming"),
    {
      body: "male",
      hair: "hair-low-spikes",
      parts: [
        "tunic-97a397650b",
        "shoulders-4844969b1d",
        "low-neck-wrap",
        "plain-travel-cloak",
      ],
      head: [],
      drawLayers: ["panelled-field-trousers", "shoes-9c8907d1e0"],
    },
  ],
  [
    kit("RightStow:leaf-spear"),
    {
      body: "male",
      hair: null,
      parts: ["segmented-field-vest", "fingerless-gloves", "field-armguards"],
      drawLayers: ["training-wrap-trousers", "legarmour", "footarmour"],
      head: ["dusk-visor"],
      mount: "patrol",
    },
  ],
  [
    kit("Spine2:long-field-scarf"),
    {
      body: "male",
      hair: "hair-high-spikes",
      parts: [
        "plate",
        "armarmour",
        "field-shoulder-guards",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "gloves",
      ],
      head: ["smooth-face-mask"],
    },
  ],
  [
    kit("RightStow:sword", "Spine2:frayed-shoulder-mantle"),
    {
      body: "male",
      hair: null,
      parts: [
        "close-segmented-armour",
        "armarmour",
        "quill-mantle",
        "plain-travel-cloak",
        "gloves",
      ],
      head: ["headwear-85d99e4047"],
    },
  ],
  [
    kit("RightStow:notched-field-blade", "Spine2:frayed-shoulder-mantle"),
    {
      body: "male",
      hair: null,
      parts: [
        "edged-field-coat",
        "quill-mantle",
        "neck-wrap",
        "ragged-guard-sash",
        "wrapped-forearm-plates",
        "fingerless-gloves",
      ],
      head: ["field-cowl"],
      drawLayers: ["loose-training-trousers", "boots", "bound-shin-guards"],
    },
  ],
  [
    kit("RightStow:great-katana"),
    {
      body: "male",
      hair: null,
      parts: ["belt", "tunic-499b33e637", "lacquer-pauldrons", "gloves-9c4435c2dd"],
      head: ["headwear-1477253d20", "hood-sack"],
    },
  ],
  [
    kit("RightStow:dagger", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: ["ragged-wrap-tunic", "armarmour", "ragged-serpent-cloak", "gloves"],
      head: ["void-cowl"],
    },
  ],
  [
    kit("Spine2:warden-key"),
    {
      body: "male",
      hair: null,
      parts: [
        "votive-cuirass",
        "lacquer-pauldrons",
        "ragged-guard-sash",
        "plain-travel-cloak",
        "wrapped-forearm-plates",
        "gloves",
      ],
      head: ["chapel-helm"],
      drawLayers: ["panelled-field-trousers", "legarmour", "boots"],
      mount: "warden",
    },
  ],
  [
    kit("LeftHand:flame-fists", "RightHand:flame-fists", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: null,
      parts: [
        "long-sleeved-field-wrap",
        "armarmour",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "gloves",
      ],
      head: ["void-cowl"],
    },
  ],
  [
    mantleArcher,
    {
      body: "male",
      hair: "hair-messy",
      parts: ["sleeved-segmented-cuirass-neutral", "quill-mantle", "gloves"],
      head: ["mask", "icebranch-crown"],
      mount: "mantleQuiver",
    },
  ],
  [
    kit(
      "RightStow:cinder-sabre",
      "Spine2:back-polearm",
      "Spine2:frayed-shoulder-mantle",
    ),
    {
      body: "male",
      hair: null,
      parts: [
        "cinder-mail",
        "armarmour",
        "talon-pauldrons",
        "ragged-guard-sash",
        "fingerless-gloves",
      ],
      head: ["talon-cowl"],
      drawLayers: ["loose-training-trousers", "legarmour", "footarmour"],
      mount: "mantlePolearm",
    },
  ],
  [
    kit("RightStow:caged-crystal-staff", "Spine2:blossom-wheel"),
    {
      body: "male",
      hair: "hair-flowing-skull",
      parts: ["celestial-wrap", "field-shoulder-guards", "ragged-serpent-cloak"],
      head: ["skeletal-visage"],
      drape: "staffCloak",
    },
  ],
  [
    kit("Spine2:daybreak-train"),
    {
      body: "female",
      hair: null,
      parts: ["open-travel-kimono-short"],
      head: ["daybreak-crown"],
    },
  ],
  [
    kit("LeftHand:flame-fists", "RightHand:flame-fists", "Spine2:pyre-scythe"),
    {
      body: "male",
      hair: null,
      parts: [
        "cinder-mail",
        "talon-pauldrons",
        "neck-wrap",
        "ragged-guard-sash",
        "ragged-serpent-cloak",
        "wrapped-forearm-plates",
        "gloves",
      ],
      head: ["pyre-cowl"],
      mount: "pyreCloak",
    },
  ],
  [
    kit("Spine2:dune-trident"),
    {
      body: "male",
      hair: "hair-flowing",
      parts: [
        "lapped-guard-cuirass",
        "lacquer-pauldrons",
        "ragged-guard-sash",
        "wrapped-forearm-plates",
        "gloves",
      ],
      head: ["crown", "ridged-guard-visor"],
      drawLayers: ["pants", "footarmour", "bound-shin-guards"],
      mount: "trident",
      drape: "trident",
    },
  ],
  [
    kit("Spine2:conductor-fork"),
    {
      body: "male",
      hair: null,
      parts: ["court-tailcoat", "neck-wrap", "gloves"],
      head: ["watch-coif", "smooth-face-mask"],
      drawLayers: ["pants", "boots"],
      mount: "conductor",
    },
  ],
  [
    kit("RightStow:weapon-c3921731e5", "Spine2:long-field-scarf"),
    {
      body: "male",
      hair: "hair-topknot",
      parts: ["sleeved-segmented-cuirass", "armarmour", "left-lapped-pauldron"],
      head: [],
      drawLayers: ["field-wrap-trousers", "boots"],
      mount: "thornScarf",
    },
  ],
  [
    scarfKatana,
    {
      body: "male",
      hair: "hair-long",
      parts: ["segmented-field-vest", "armarmour", "lacquer-pauldrons", "gloves"],
      head: ["mask"],
      mount: "armouredScarf",
    },
  ],
  [
    kit("Spine2:tide-aureole", "RightStow:tide-trident"),
    {
      body: "male",
      hair: "hair-short",
      parts: ["tide-regalia"],
      head: [],
      drawLayers: ["boots"],
      mount: "tideRegalia",
    },
  ],
  [
    kit("Hips:thread-streamers"),
    {
      body: "female",
      hair: "thread-doll-mask",
      parts: ["open-travel-kimono"],
      head: [],
    },
  ],
  [
    kit("Spine2:moon-crescent"),
    {
      body: "female",
      hair: "hairstyle-0f0698794a",
      parts: ["tide-regalia"],
      head: ["crown"],
      mount: "moonCrescent",
      drape: "moonCrescent",
    },
  ],
];
const guardKits = new Set([
  ...carrierFits.map(([key]) => key),
  ...shoalKits,
  fireKatana,
  pairedCleavers,
  pairedScarf,
  watchSpear,
  scarfSword,
  scribe,
  cowlKatana,
  mantleScarf,
  mantleKatana,
  mantleSword,
  knifeKatana,
  ...tankKits,
]);

const recoilKits = new Set([
  kit("RightHand:single-hand-flames"),
  kit("RightStow:notched-field-blade"),
  kit("RightStow:paired-katana"),
  kit("RightStow:studded-war-club"),
]);

export type FittedWardrobe = Pick<FittedLook, "body" | "parts" | "hair">;

/** Check whether the archer's hair needs gathering to clear the volley pose. */
export const gatherVolleyHair = (
  body: FittedWardrobe["body"],
  hair: FittedWardrobe["hair"],
) =>
  body === "male" &&
  (hair?.profile === "hairstyle-0f0698794a" ||
    hair?.profile === "hairstyle-fc1d81d2e1");

/**
 * Only these cuts can sweep behind the collar without trapping their ends under the
 * shoulder blades on landing.
 */
export const canTuckVolleyHair = ({
  body,
  hair,
}: Pick<FittedWardrobe, "body" | "hair">) =>
  body === "male"
    ? gatherVolleyHair(body, hair) ||
      hair?.profile === "hairstyle-9ccd189326" ||
      hair?.profile === "hairstyle-484f0b39fa"
    : hair?.profile === "hairstyle-0f0698794a";

const kitKey = (items: readonly FittedAttachment[]) => {
  const parts: GuardPart[] = [];
  for (const { socket, profile } of items) {
    if (socket !== "Head") parts.push(`${socket}:${profile}`);
  }
  return kit(...parts);
};

/** The scarf and weapon move on separate bones when the grip is drawn. */
export const fitsScarfSlash = (
  { hair, parts }: FittedWardrobe,
  items: readonly FittedAttachment[],
) => {
  const key = kitKey(items);
  if (key === scarfKatana && hair?.profile === "hair-windswept")
    return parts.includes("left-lapped-pauldron") && parts.includes("duelist-tails");
  if (hair || !items.some((item) => item.profile === "mask")) return false;
  return (
    (key === scarfKatana && parts.includes("tunic-43ca6c36b9")) ||
    (key === scarfSword && parts.includes("long-sleeved-field-wrap")) ||
    (key === knifeKatana && parts.includes("tunic-08a834ade5"))
  );
};

const wheelDaggers = kit("Spine2:radiant-wheel", "LeftStow:dagger", "RightStow:dagger");
const scarfReaper = kit("Spine2:long-field-scarf", "Spine2:silk-reaper");

export type FittedOutfitVariant = {
  hair?:
    | "wavyCloak"
    | "longCloak"
    | "longScarf"
    | "staffCloak"
    | "trident"
    | "moonCrescent"
    | "longSword"
    | "longBow"
    | "sweptBack";
  mount?:
    | "fieldCarry"
    | "iceCrown"
    | "pairedAxes"
    | "patrol"
    | "tideRegalia"
    | "moonCrescent"
    | "trident"
    | "armouredScarf"
    | "thornScarf"
    | "conductor"
    | "warden"
    | "mantleQuiver"
    | "mantlePolearm"
    | "pyreCloak"
    | "sabre"
    | "sealFan"
    | "hoodScarf"
    | "watchScarf"
    | "longScarf"
    | "iceScarf"
    | "tankScarf"
    | "mantleBlade"
    | "platedScarf"
    | "cowlBlade";
  recoil?: boolean;
};

const matchesLayers = (
  fit: CarrierFit,
  parts: FittedWardrobe["parts"],
  items: readonly FittedAttachment[],
) => {
  const head = items.filter((item) => item.socket === "Head");
  return (
    head.length === fit.head.length &&
    fit.head.every((profile) => head.some((item) => item.profile === profile)) &&
    fit.parts.every((part) => parts.includes(part))
  );
};

/** Collars, long locks and the scarf tails share space with back-mounted tools. */
export const fittedOutfitVariant = (
  wardrobe: FittedWardrobe,
  items: readonly FittedAttachment[],
  key = kitKey(items),
): FittedOutfitVariant | undefined => {
  const { body, parts, hair } = wardrobe;
  for (const [gear, fit] of carrierFits) {
    if (key !== gear || body !== fit.body || (hair?.profile ?? null) !== fit.hair)
      continue;
    if (fit.mount === "fieldCarry" && wearsFittedCloak(parts)) continue;
    if (fit.mount === "thornScarf" && parts.includes("duelist-tails")) continue;
    if (matchesLayers(fit, parts, items)) {
      return { mount: fit.mount, hair: fit.drape, recoil: true };
    }
  }
  if (body === "male") {
    if (tankKits.has(key) && hair?.profile === "hair-short")
      return { mount: "tankScarf", recoil: true };
    if (
      ((key === mantleKatana && hair?.profile === "hair-messy") ||
        (key === mantleSword && hair?.profile === "hair-topknot")) &&
      parts.includes("duelist-tails") &&
      parts.includes("left-lapped-pauldron") &&
      !wearsFittedCloak(parts)
    )
      return { mount: "mantleBlade", recoil: true };
    if (
      key === iceScarf &&
      hair?.profile === "hair-high-tail" &&
      parts.includes("left-lapped-pauldron") &&
      parts.includes("ragged-serpent-cloak") &&
      items.some((item) => item.socket === "Head" && item.profile === "ice-mask")
    )
      return { mount: "iceScarf", recoil: true };
    if (hair) return;
    if (
      key === fireKatana &&
      parts.includes("flare-pauldrons") &&
      items.some((item) => item.socket === "Head" && item.profile === "ember-cowl")
    )
      return { mount: "mantleBlade", recoil: true };
    if (
      key === pairedScarf &&
      parts.includes("lacquer-pauldrons") &&
      parts.includes("scarf")
    )
      return { mount: "platedScarf", recoil: true };
    if (items.some((item) => item.socket === "Head" && item.profile === "field-cowl")) {
      if (key === scribe || key === mantleScarf) return { recoil: true };
      if (key === cowlKatana) return { mount: "mantleBlade", recoil: true };
      if (key === knifeKatana || key === scarfSword)
        return { mount: "cowlBlade", recoil: true };
    }
    if (
      (key === watchSpear || key === drawnWatchSpear) &&
      parts.includes("watch-pauldrons") &&
      parts.includes("draped-field-tabard") &&
      items.some((part) => part.socket === "Head" && part.profile === "watch-hood")
    )
      return { mount: "watchScarf", recoil: true };
    if (
      key === scarfOnly &&
      (parts.includes("watch-pauldrons") || parts.includes("field-shoulder-guards")) &&
      parts.includes("lapped-guard-cuirass") &&
      parts.includes("low-neck-wrap") &&
      items.some((part) => part.socket === "Head" && part.profile === "rounded-hood") &&
      items.some(
        (part) => part.socket === "Head" && part.profile === "ridged-guard-visor",
      )
    )
      return { mount: "watchScarf", recoil: true };
    return;
  }
  if (
    items.some(
      ({ profile, socket }) =>
        profile === "katana" && (socket === "RightStow" || socket === "RightHand"),
    )
  ) {
    const offhand = items.find(
      ({ socket, profile }) =>
        socket === "LeftStow" || (socket === "RightHand" && profile !== "katana"),
    )?.profile;
    if (hair?.profile === "hair-long") {
      if (offhand === "sword") return { hair: "longSword" };
      if (offhand === "bow") return { hair: "longBow" };
    }
    if (hair?.profile === "hairstyle-1cfcf00a94" && offhand === "trident")
      return { hair: "sweptBack" };
  }
  if (
    key === wheelDaggers &&
    hair?.profile === "hair-wavy" &&
    parts.includes("plain-travel-cloak")
  )
    return { hair: "wavyCloak", recoil: parts.includes("celestial-wrap") };
  if (hair?.profile !== "hairstyle-0f0698794a") return;
  if (
    parts.includes("duelist-tails") &&
    parts.includes("low-neck-wrap") &&
    items.some(({ profile }) => profile === "katana") &&
    !items.some(({ profile }) => profile === "long-field-scarf")
  )
    return { hair: "longScarf" };
  if (key === scarfReaper && parts.includes("cloak"))
    return {
      hair: "longCloak",
      recoil:
        parts.includes("sleeved-segmented-cuirass") &&
        parts.includes("armarmour") &&
        items.some((item) => item.profile === "mask"),
    };
  if (
    key === scarfKatana &&
    parts.includes("sash") &&
    parts.includes("duelist-tails") &&
    !wearsFittedCloak(parts)
  )
    return {
      hair: "longScarf",
      mount: "longScarf",
      recoil:
        parts.includes("sleeved-segmented-cuirass") &&
        parts.includes("armarmour") &&
        !items.some((item) => item.socket === "Head"),
    };
};

const punchCarry = new Set<FittedOutfitVariant["mount"]>([
  "platedScarf",
  "conductor",
  "patrol",
  "cowlBlade",
  "pairedAxes",
  "sealFan",
  "hoodScarf",
  "thornScarf",
]);
const punchKits = new Set([
  scarfOnly,
  scarfKatana,
  kit("RightStow:sword-arming"),
  kit("RightStow:great-katana"),
  kit("RightStow:dagger", "Spine2:long-field-scarf"),
  kit("LeftStow:ceremonial-lantern", "Spine2:radiant-wheel"),
  kit("Spine2:reed-basket"),
  kit("Spine2:back-mounted-staff"),
  kit("Spine2:gallery-frame"),
  kit("Spine2:salvage-reel"),
  kit("Spine2:daybreak-train"),
  kit("Hips:thread-streamers"),
]);

/** Mounted tools, straps and scabbards share space with the arms. An extra
 * item or a longer reach during recoil changes which complete sets fit. */
export const fitsEncounterStance = (
  animation: "combat" | "hurt" | "punch",
  items: readonly FittedAttachment[],
  wardrobe?: FittedWardrobe,
) => {
  const key = kitKey(items);
  if (recoilKits.has(key))
    return animation !== "punch" || !items.some((item) => item.socket === "RightHand");
  const variant = wardrobe && fittedOutfitVariant(wardrobe, items, key);
  if (animation === "punch") {
    if (!variant?.recoil) return false;
    if (!variant.mount) return punchKits.has(key);
    if (variant.mount === "watchScarf")
      return !items.some((item) => item.profile === "frost-crescent-cleaver");
    if (variant.mount === "fieldCarry")
      return items.some(
        (item) => item.profile === "archer-quiver" || item.profile === "back-polearm",
      );
    return punchCarry.has(variant.mount);
  }
  if (animation === "hurt") {
    if (variant?.recoil) return true;
    if (wardrobe?.body !== "male") return false;
    if (key === pairedCleavers)
      return (
        wardrobe.hair?.profile === "hair-high-tail" &&
        wardrobe.parts.includes("watch-pauldrons") &&
        wardrobe.parts.includes("draped-field-tabard")
      );
    return (
      shoalKits.has(key) &&
      !wardrobe.hair &&
      items.some((part) => part.socket === "Head" && part.profile === "shoal-cowl")
    );
  }
  if (variant) return true;
  if (key === scarfKatana) {
    const hair = wardrobe?.hair;
    return (
      hair === null ||
      hair?.profile === "hair-long" ||
      hair?.profile === "hair-windswept"
    );
  }
  return guardKits.has(key);
};

const jewellery = new Set<FittedPart>(["ring", "bracelet", "necklace", "gem"]);
const combatParts = new Set<FittedPart>([
  ...jewellery,
  "scarf",
  "shirt",
  "pants",
  "sandals",
  "boots",
  "footarmour",
  "kitsune-armor",
  "plate",
  "beads",
  "belt",
  "gloves",
  "legarmour",
  "armarmour",
]);

// A tied or swept cut can sit over the short hook on one shoulder while
// reaching into its grip on the other.
const hookCuts = {
  male: {
    RightStow: new Set(["hair-ponytail", "hair-messy", "hairstyle-303aba658f"]),
    LeftStow: new Set([
      "hair-wavy",
      "hairstyle-d76aa40f87",
      "hairstyle-8ce97878bc",
      "hairstyle-f445bebee2",
    ]),
  },
  female: {
    RightStow: new Set(["hair-ponytail", "hair-wavy", "hair-braid"]),
    LeftStow: new Set(["hair-tied"]),
  },
};

/**
 * A guarded throw uses the same mounts and release as a volley. Check the
 * additional space needed for the block, jab and shoulder recoil.
 */
export const canGuardKunai = ({
  body,
  parts,
  hair,
  attachments,
}: Omit<FittedLook, "dyes">) => {
  // The tail carrier moves the bow to the upper strap before a block or jab.
  if (
    body === "female" &&
    hair?.profile === "hair-ponytail" &&
    attachments &&
    kitKey(attachments) === foxKnife
  )
    return true;
  if (
    !attachments?.some(
      ({ socket, profile }) => socket === "Hips" && profile === kunaiProfile,
    ) ||
    parts.some(
      (p) =>
        (body === "female" && p === "scarf") || p === "hooded-cloak" || p === "robe",
    ) ||
    attachments.some(
      ({ socket, profile }) =>
        socket === "ReplicaStow" ||
        (body === "female" && profile === "shield") ||
        foxEars.includes(profile) ||
        foxTails.includes(profile),
    )
  )
    return false;
  const right = attachments.find(({ socket }) => socket === "RightStow")?.profile;
  const left = attachments.find(({ socket }) => socket === "LeftStow")?.profile;
  if (!clearsGuardStraps(body, right, left)) return false;
  // The outer katana braces the right grip away from the leather sleeve
  // and the belt. A lone club still sweeps the knife during recoil.
  if (
    right === "club" ||
    (body === "male" && right === "sword" && parts.includes("leather"))
  )
    return body === "male" && parts.includes("leather") && left === "katana";
  if (body === "female") {
    // Loose strands sweep the high left grip on a block. The paired
    // bow holds that grip outside the hair, as does a second blade.
    if (left === "katana" && hair && right !== "bow" && right !== "katana")
      return false;
    if (right === "bow" && left === "sword" && parts.includes("kitsune-armor"))
      return false;
  }
  return true;
};

const spearGuard: CarrierFit = {
  body: "male",
  hair: null,
  parts: [
    "watch-greaves",
    "shoes-9c8907d1e0",
    "sleeved-segmented-cuirass",
    "draped-field-tabard",
    "watch-bracers",
    "watch-pauldrons",
    "low-neck-wrap",
    "gloves",
  ],
  head: ["watch-hood"],
};

// The back and hip sockets differ even where the coat is shared.
const shoalGuard: CarrierFit = {
  body: "male",
  hair: null,
  head: ["shoal-cowl"],
  parts: [
    "pants",
    "boots",
    "tidebound-travel-coat",
    "watch-bracers",
    "watch-pauldrons",
    "low-neck-wrap",
    "bound-shin-guards",
    "gloves",
  ],
};
const fieldGuard = (
  parts: CarrierFit["parts"],
  hair: CarrierFit["hair"],
  head: CarrierFit["head"],
  gear = kit(),
  body: CarrierFit["body"] = "male",
): [string, CarrierFit] => [gear, { body, parts, hair, head }];

// Loose capes, belt knives and miniature bows need room during the
// backswing and release as well as the standing guard.
const drawnCarriers: [string, CarrierFit][] = [
  ...Array.from(volleyFits).flatMap(([gear, fit]): [string, CarrierFit][] =>
    fit.drawKit ? [[fit.drawKit === true ? gear : fit.drawKit, fit]] : [],
  ),
  fieldGuard(
    ["pants", "skirt", "boots", "leather", "necklace"],
    null,
    ["helmet-horned", "mask"],
    kit("RightStow:dagger", "LeftStow:katana", throwingBelt),
  ),
  fieldGuard(
    ["pants", "belt", "legarmour", "footarmour", "kitsune-armor", "gem"],
    "hair-short",
    ["mask"],
    kit("RightStow:fan", "LeftStow:whip", "ReplicaStow:bow"),
  ),
  fieldGuard(
    ["pants", "belt", "legarmour", "footarmour", "kitsune-armor", "beads", "ring"],
    "hair-short",
    ["glasses", "piercing", "mask"],
    kit("RightStow:sickle", "LeftStow:katana", throwingBelt),
    "female",
  ),
  fieldGuard(
    ["pants", "skirt", "boots", "leather", "necklace"],
    null,
    ["piercing", "hood-horned", "mask"],
    kit("RightStow:sickle", "LeftStow:katana", throwingBelt),
    "female",
  ),
  fieldGuard(
    ["pants", "belt", "legarmour", "footarmour", "plate", "armarmour"],
    "hair-short",
    ["headband"],
    kit("RightStow:sickle", "LeftForeArm:weapon-f08fab6aa1", "ReplicaStow:bow"),
  ),
  fieldGuard(
    ["pants", "skirt", "footarmour", "leather", "beads"],
    null,
    ["helmet-horned", "mask"],
    kit("RightStow:axe", "LeftStow:katana", "WaistStow:dagger"),
  ),
  fieldGuard(
    ["shirt", "pants", "sandals", "necklace"],
    "hair-short",
    ["glasses"],
    kit("RightStow:sickle", "LeftStow:sword", "WaistStow:dagger"),
  ),
  fieldGuard(
    ["pants", "belt", "skirt", "boots", "leather", "armarmour", "ring", "gem"],
    null,
    ["hood-horned", "mask"],
    kit("RightStow:whip", "RightForeArm:shield", "LeftStow:dagger"),
    "female",
  ),
  fieldGuard(
    ["shirt", "pants", "boots", "hooded-cloak", "necklace", "gem"],
    null,
    ["glasses", "hood", "crown", "piercing"],
    kit(
      "RightStow:whip",
      "RightForeArm:shield",
      "ReplicaStow:bow",
      "LeftForeArm:weapon-f08fab6aa1",
    ),
  ),
  fieldGuard(
    ["pants", "belt", "skirt", "boots", "leather", "necklace"],
    null,
    ["glasses", "hood-horned", "mask"],
    kit("RightStow:katana", "LeftStow:katana", "WaistStow:dagger"),
    "female",
  ),
  fieldGuard(
    ["pants", "belt", "skirt", "boots", "leather", "bracelet"],
    null,
    ["piercing", "hood-horned", "mask"],
    kit(
      "RightStow:whip",
      "LeftStow:sword",
      "ReplicaStow:bow",
      "RightForeArm:shield",
      throwingBelt,
    ),
    "female",
  ),
  fieldGuard(
    ["shirt", "pants", "boots", "hooded-cloak", "necklace"],
    null,
    ["beard-long", "glasses", "hood"],
    kit("RightStow:whip", "LeftStow:sickle"),
  ),
];

const fieldGuards: [string, CarrierFit][] = [
  fieldGuard(
    [
      "loose-training-trousers",
      "open-toe-training-sandals",
      "sash",
      "open-travel-kimono",
      "beads",
      "cloth-wrist-wraps",
    ],
    "hair-topknot",
    [],
  ),
  fieldGuard(
    ["loose-training-trousers", "robe", "boots", "plain-travel-cloak", "gloves"],
    "hairstyle-0f0698794a",
    ["crown"],
    kit(),
    "female",
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "bound-shin-guards",
      "ragged-guard-sash",
      "left-lapped-pauldron",
      "scarf",
      "wrapped-forearm-plates",
      "gloves",
    ],
    null,
    ["conical-travel-hat", "mask"],
    kit("Spine2:long-field-scarf", "LeftStow:seal-card-fan"),
  ),
  fieldGuard(
    [
      "panelled-field-trousers",
      "shoes-9c8907d1e0",
      "leather-work-apron",
      "armarmour",
      "field-shoulder-guards",
      "gloves",
    ],
    "hair-short",
    ["beard-full"],
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "bound-shin-guards",
      "ragged-guard-sash",
      "left-lapped-pauldron",
      "scarf",
      "wrapped-forearm-plates",
      "gloves",
    ],
    null,
    ["field-cowl", "mask"],
    kit("Spine2:long-field-scarf", "Spine2:night-hooks"),
  ),
  [
    kit("Hips:thread-streamers"),
    {
      body: "female",
      parts: ["pants", "open-travel-kimono"],
      hair: "thread-doll-mask",
      head: [],
    },
  ],
  fieldGuard(["cooper-regalia"], null, ["cask-visage"]),
  fieldGuard(["linen-wrappings"], null, ["linen-visage"]),
  [
    kit("Spine2:daybreak-train"),
    {
      body: "female",
      parts: ["pants", "tabi", "skirt", "open-travel-kimono-short"],
      hair: null,
      head: ["daybreak-crown"],
    },
  ],

  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "spiral-scout-wrap",
      "bound-shin-guards",
      "wrapped-forearm-plates",
      "fingerless-gloves",
    ],
    null,
    ["field-cowl", "mask"],
    mantleScarf,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "long-sleeved-field-coat",
      "armarmour",
      "field-shoulder-guards",
      "ragged-guard-sash",
      "fingerless-gloves",
    ],
    "hair-messy",
    [],
    scarfArcher,
  ),
  fieldGuard(
    [
      "loose-field-trousers",
      "boots",
      "ragged-wrap-tunic",
      "neck-wrap",
      "ragged-guard-sash",
      "ranger-fringe",
      "fingerless-gloves",
    ],
    "hair-messy",
    ["mask"],
    fieldArcher,
  ),
  fieldGuard(
    ["pants", "boots", "sleeved-segmented-cuirass-neutral", "quill-mantle", "gloves"],
    "hair-messy",
    ["mask", "icebranch-crown"],
    mantleArcher,
  ),

  fieldGuard(
    [
      "loose-training-trousers",
      "legarmour",
      "footarmour",
      "plate",
      "armarmour",
      "field-shoulder-guards",
      "ragged-guard-sash",
      "ragged-serpent-cloak",
      "gloves",
    ],
    "hair-high-spikes",
    ["smooth-face-mask"],
    kit("Spine2:long-field-scarf"),
  ),
  fieldGuard(
    [
      "loose-field-trousers",
      "boots",
      "court-tailcoat",
      "neck-wrap",
      "fingerless-gloves",
    ],
    "hair-messy",
    ["jester-cap"],
    kit("RightHand:single-hand-flames"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "footarmour",
      "long-sleeved-field-wrap",
      "armarmour",
      "ragged-guard-sash",
      "ragged-serpent-cloak",
      "gloves",
    ],
    null,
    ["void-cowl"],
    kit("Spine2:long-field-scarf", "RightHand:flame-fists", "LeftHand:flame-fists"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "bound-shin-guards",
      "ragged-guard-sash",
      "ragged-serpent-cloak",
      "scarf",
      "wrapped-forearm-plates",
      "gloves",
    ],
    null,
    ["field-cowl", "mask"],
  ),
  fieldGuard(
    [
      "pants",
      "boots",
      "cinder-mail",
      "talon-pauldrons",
      "neck-wrap",
      "bound-shin-guards",
      "ragged-guard-sash",
      "ragged-serpent-cloak",
      "wrapped-forearm-plates",
      "gloves",
    ],
    null,
    ["pyre-cowl"],
    kit("RightHand:flame-fists", "LeftHand:flame-fists", "Spine2:pyre-scythe"),
  ),

  fieldGuard(
    ["loose-field-trousers", "boots", "single-shoulder-wrap", "cloth-wrist-wraps"],
    null,
    [],
    kit("Spine2:back-mounted-staff"),
  ),
  fieldGuard(
    [
      "trousers-8e1879c02a",
      "belt",
      "boots",
      "tunic-499b33e637",
      "lacquer-pauldrons",
      "gloves-9c4435c2dd",
    ],
    "hairstyle-524853730a",
    ["headband"],
    kit("Spine2:back-polearm"),
  ),
  fieldGuard(
    [
      "pants",
      "boots",
      "cellar-apron",
      "lacquer-pauldrons",
      "low-neck-wrap",
      "wrapped-forearm-plates",
      "gloves",
    ],
    null,
    ["skeletal-visage"],
    kit("Spine2:cask-hammer"),
  ),
  fieldGuard(
    [
      "loose-field-trousers",
      "boots",
      "long-sleeved-field-coat",
      "belt-double",
      "lacquer-pauldrons",
      "neck-wrap",
    ],
    "hair-low-knot",
    [],
    kit("Spine2:swept-katana"),
  ),

  fieldGuard(
    [
      "field-wrap-trousers",
      "open-toe-training-sandals",
      "open-travel-kimono",
      "low-neck-wrap",
      "field-sash-pouch",
      "plain-travel-cloak",
    ],
    null,
    ["thatch-hat"],
  ),
  fieldGuard(["pants", "boots", "open-travel-kimono", "neck-wrap"], "hair-parted", [
    "smooth-face-mask",
  ]),
  [
    kit(),
    {
      body: "female",
      parts: [
        "pants",
        "belt",
        "boots",
        "long-sleeved-field-coat",
        "neck-wrap",
        "ranger-fringe",
        "fingerless-gloves",
      ],
      hair: null,
      head: ["field-cowl"],
    },
  ],
  [
    kit(),
    {
      body: "female",
      parts: [
        "loose-training-trousers",
        "boots",
        "ceremonial-wrap",
        "cloak",
        "gloves-5a49182cce",
      ],
      hair: "hair-low-knot",
      head: ["smooth-face-mask", "headwear-1a68ad54cb"],
    },
  ],
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "celestial-wrap",
      "crystal-guardian-armor",
      "ragged-guard-sash",
      "fingerless-gloves",
    ],
    null,
    ["crystal-visage", "hood"],
  ),

  fieldGuard(
    ["pants", "sash", "boots", "tunic-26461ceca3", "lacquer-pauldrons"],
    "hair-ponytail",
    ["mask", "headband"],
  ),
  fieldGuard(["sash", "boots", "wind-robe", "wind-mantle", "gloves"], null, [
    "headwear-1937fffde3",
    "mask",
  ]),
  [
    kit(),
    {
      body: "female",
      parts: [
        "loose-field-trousers",
        "boots",
        "long-sleeved-field-coat",
        "belt-double",
        "neck-wrap",
        "crosswind-stole",
        "fingerless-gloves",
      ],
      hair: "hair-bob",
      head: [],
    },
  ],
  fieldGuard(
    [
      "loose-field-trousers",
      "boots",
      "long-sleeved-field-coat",
      "armarmour",
      "ragged-guard-sash",
      "fingerless-gloves",
    ],
    "hair-short",
    ["headband-tied", "mask"],
    inspectionKit,
  ),
  [
    kit(),
    {
      body: "female",
      parts: [
        "loose-training-trousers",
        "pleiades-robe",
        "sash",
        "boots",
        "plain-travel-cloak",
      ],
      hair: "hair-wavy",
      head: [],
    },
  ],
  fieldGuard(
    ["panelled-field-trousers", "footarmour", "plate", "gloves"],
    null,
    ["relay-helm"],
    kit("Spine2:long-field-scarf"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "open-toe-training-sandals",
      "field-wrap-top",
      "field-sash-pouch",
    ],
    null,
    ["conical-travel-hat"],
    kit("Spine2:reed-basket"),
  ),
  fieldGuard(
    ["pants", "boots", "court-tailcoat", "neck-wrap", "gloves"],
    "hair-windswept-skull",
    ["skeletal-visage"],
    kit("Spine2:gallery-frame"),
  ),
  [
    kit("Spine2:salvage-reel"),
    {
      body: "female",
      parts: [
        "loose-field-trousers",
        "boots",
        "long-sleeved-field-wrap",
        "field-sash-pouch",
      ],
      hair: "hair-low-knot",
      head: ["kerchief"],
    },
  ],
  [
    kit(),
    {
      body: "female",
      parts: [
        "panelled-field-trousers",
        "boots",
        "sleeved-segmented-cuirass",
        "armarmour",
        "field-shoulder-guards",
        "gloves",
      ],
      hair: "hair-long",
      head: ["mask"],
    },
  ],
  [
    kit(),
    {
      body: "female",
      parts: ["pants", "tabi", "sash", "open-travel-kimono"],
      hair: "peach-spirit",
      head: [],
    },
  ],
  [
    kit(),
    {
      body: "female",
      parts: ["pants", "boots", "celestial-wrap"],
      hair: "hair-flowing",
      head: ["echo-fan"],
    },
  ],
  [
    kit(),
    {
      body: "female",
      parts: ["pants", "sash", "boots", "celestial-wrap"],
      hair: "hair-flowing",
      head: ["echo-fan"],
    },
  ],
  [
    kit(),
    {
      body: "female",
      parts: ["loose-field-trousers", "boots", "celestial-wrap", "gloves"],
      hair: "hairstyle-0f0698794a",
      head: [],
    },
  ],
  [
    kit("Spine2:radiant-wheel", "LeftStow:ceremonial-lantern"),
    {
      body: "female",
      parts: ["loose-training-trousers", "boots", "celestial-wrap"],
      hair: "hair-wavy",
      head: [],
    },
  ],
  [kit("RightStow:wayfinder-compass-spike-kit"), shoalGuard],
  [kit("RightStow:oathkeeper-lantern-kit"), shoalGuard],
  [
    kit("Spine2:seal-tags"),
    {
      ...shoalGuard,
      parts: [
        "loose-training-trousers",
        "boots",
        "tidebound-travel-coat",
        "watch-bracers",
        "watch-pauldrons",
        "neck-wrap",
        "bound-shin-guards",
        "hanging-side-sash",
        "gloves",
      ],
    },
  ],
  [
    scarfOnly,
    {
      body: "male",
      hair: null,
      head: ["rounded-hood", "ridged-guard-visor"],
      parts: [
        "pants",
        "shoes-253094259c",
        "lapped-guard-cuirass",
        "watch-bracers",
        "watch-pauldrons",
        "low-neck-wrap",
        "skyglass-greaves",
        "ragged-guard-sash",
        "gloves-564c192a68",
      ],
    },
  ],
  [
    kit(),
    {
      body: "male",
      hair: null,
      head: ["field-cowl", "mask"],
      parts: [
        "loose-training-trousers",
        "open-toe-training-sandals",
        "spiral-scout-wrap",
        "bound-shin-guards",
        "scarf",
        "wrapped-forearm-plates",
        "fingerless-gloves",
      ],
    },
  ],
  fieldGuard(
    [
      "panelled-field-trousers",
      "open-toe-training-sandals",
      "field-wrap-top",
      "gloves",
    ],
    null,
    ["relay-helm"],
  ),
  fieldGuard(
    ["sandals", "trousers-21e129b314", "sash", "tunic-08a834ade5"],
    "hairstyle-8ce97878bc",
    ["bandana"],
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "boots",
      "long-sleeved-field-wrap",
      "armarmour",
      "field-shoulder-guards",
      "bound-shin-guards",
      "field-sash-pouch",
    ],
    null,
    ["field-cowl"],
    scribe,
  ),
  fieldGuard(
    ["loose-field-trousers", "boots", "long-sleeved-field-wrap", "neck-wrap", "gloves"],
    null,
    ["field-cowl", "mask"],
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "tunic-43ca6c36b9",
      "low-neck-wrap",
      "cloth-wrist-wraps",
    ],
    "hair-windswept",
    ["headband-tied"],
  ),
  fieldGuard(
    ["pants", "boots", "court-tailcoat", "neck-wrap", "gloves"],
    "hair-wavy",
    [],
  ),
  fieldGuard(
    ["pants", "boots", "court-tailcoat", "neck-wrap", "gloves"],
    "hair-parted",
    ["smooth-face-mask"],
  ),
  fieldGuard(
    [
      "pants",
      "boots",
      "court-tailcoat",
      "field-shoulder-guards",
      "neck-wrap",
      "gloves",
    ],
    null,
    ["skeletal-visage"],
  ),
  fieldGuard(["pants", "boots", "court-tailcoat", "gloves"], null, [
    "headwear-6f101bada9",
    "smooth-face-mask",
  ]),
];

const bladeGuards: [string, CarrierFit][] = [
  [
    kit("Spine2:solstice-wheel"),
    {
      body: "female",
      hair: "hairstyle-17b4801af2",
      parts: ["loose-field-trousers", "clockwork-robe", "boots", "neck-wrap", "gloves"],
      head: ["mask"],
    },
  ],
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "wind-robe",
      "reef-pauldrons",
      "low-neck-wrap",
    ],
    null,
    ["field-cowl", "mask"],
    kit("Spine2:long-field-scarf", "RightStow:frost-crescent-cleaver"),
  ),
  [
    kit("RightStow:paired-katana"),
    {
      body: "female",
      hair: null,
      parts: ["pants", "sash", "boots", "tunic-aad010a02b", "crosswind-stole", "scarf"],
      head: ["headwear-54ce832f68", "headband", "mask"],
    },
  ],
  fieldGuard(
    [
      "loose-training-trousers",
      "legarmour",
      "footarmour",
      "plate",
      "lacquer-pauldrons",
      "ragged-guard-sash",
      "fingerless-gloves",
    ],
    null,
    ["headwear-85d99e4047"],
    kit("RightStow:axe", "LeftStow:axe", "Spine2:back-polearm"),
  ),
  [
    kit("Spine2:moon-crescent"),
    {
      body: "female",
      hair: "hairstyle-0f0698794a",
      parts: ["boots", "tide-regalia"],
      head: ["crown"],
    },
  ],
  [
    kit("Spine2:long-field-scarf", "Spine2:silk-reaper"),
    {
      body: "female",
      hair: "hairstyle-0f0698794a",
      parts: [
        "panelled-field-trousers",
        "boots",
        "sleeved-segmented-cuirass",
        "armarmour",
        "cloak",
        "gloves",
      ],
      head: ["mask"],
    },
  ],
  fieldGuard(
    ["pants", "robe", "boots", "ragged-guard-sash", "paired-serpent-pauldrons"],
    null,
    ["hollow-sun-hood"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "segmented-field-vest",
      "bound-shin-guards",
      "ragged-guard-sash",
      "wrapped-forearm-plates",
      "fingerless-gloves",
    ],
    null,
    ["watch-coif", "mask"],
    kit("RightStow:sickle"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "legarmour",
      "boots",
      "close-segmented-armour",
      "armarmour",
      "quill-mantle",
      "plain-travel-cloak",
      "gloves",
    ],
    null,
    ["headwear-85d99e4047"],
    kit("Spine2:frayed-shoulder-mantle", "RightStow:sword"),
  ),
  [
    wheelDaggers,
    {
      body: "female",
      hair: "hair-wavy",
      parts: [
        "loose-training-trousers",
        "boots",
        "celestial-wrap",
        "close-segmented-armour",
        "armarmour",
        "plain-travel-cloak",
      ],
      head: [],
    },
  ],
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "tunic-08a834ade5",
      "neck-wrap",
      "bound-shin-guards",
      "hanging-side-sash",
      "left-lapped-pauldron",
      "fingerless-gloves",
    ],
    "hair-short",
    [],
    kit("RightStow:studded-war-club"),
  ),
  fieldGuard(
    [
      "trousers-bb15e97355",
      "open-toe-training-sandals",
      "ragged-wrap-tunic",
      "neck-wrap",
      "field-sash-pouch",
      "ranger-fringe",
      "cloth-wrist-wraps",
    ],
    "hair-messy",
    ["mask"],
    kit("RightStow:notched-field-blade"),
  ),
  ...carrierFits.flatMap(([gear, fit]): [string, CarrierFit][] =>
    fit.drawLayers
      ? [[gear, { ...fit, parts: [...fit.parts, ...fit.drawLayers] }]]
      : [],
  ),
  fieldGuard(
    [
      "pants",
      "sash",
      "boots",
      "leather-work-apron",
      "armarmour",
      "field-shoulder-guards",
      "gloves",
    ],
    "hair-short",
    ["headband-tied", "mask"],
    kit(
      "Spine2:long-field-scarf",
      "Spine2:industrial-tank-pack",
      "RightStow:caged-crystal-staff",
      "LeftStow:foundry-crucible",
      "Spine2:furnace-gauge",
    ),
  ),
  fieldGuard(
    [
      "pants",
      "boots",
      "celestial-wrap",
      "field-shoulder-guards",
      "ragged-serpent-cloak",
    ],
    "hair-flowing-skull",
    ["skeletal-visage"],
    kit("Spine2:blossom-wheel", "RightStow:caged-crystal-staff"),
  ),
  fieldGuard(
    ["pants", "boots", "celestial-wrap"],
    "hair-flowing-skull",
    ["skeletal-visage"],
    kit("Spine2:blossom-wheel", "RightStow:caged-crystal-staff"),
  ),
  fieldGuard(
    [
      "training-wrap-trousers",
      "legarmour",
      "footarmour",
      "segmented-field-vest",
      "field-shoulder-guards",
      "field-sash-pouch",
      "fingerless-gloves",
      "field-armguards",
    ],
    null,
    ["dusk-visor"],
    kit("RightStow:dagger", "LeftStow:dagger"),
  ),
  [
    kit("RightStow:sword"),
    {
      body: "female",
      hair: "hairstyle-0f0698794a",
      parts: [
        "loose-training-trousers",
        "boots",
        "single-shoulder-wrap",
        "reef-pauldrons",
        "hanging-side-sash",
        "reef-mantle",
        "wrapped-forearm-plates",
      ],
      head: [],
    },
  ],
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "ragged-wrap-tunic",
      "low-neck-wrap",
      "ragged-serpent-cloak",
    ],
    null,
    ["field-cowl", "mask"],
    kit("RightStow:dagger", "Spine2:crown-tags"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "footarmour",
      "ragged-wrap-tunic",
      "armarmour",
      "ragged-serpent-cloak",
      "gloves",
    ],
    null,
    ["void-cowl"],
    kit("Spine2:long-field-scarf", "RightStow:dagger"),
  ),
  [
    kit("RightStow:katana"),
    {
      body: "female",
      hair: "hairstyle-0f0698794a",
      parts: [
        "loose-training-trousers",
        "sash",
        "boots",
        "open-travel-kimono",
        "low-neck-wrap",
        "duelist-tails",
        "gloves",
      ],
      head: [],
    },
  ],
  [
    kit("Spine2:long-field-scarf", "RightStow:katana"),
    {
      body: "female",
      hair: "hairstyle-0f0698794a",
      parts: [
        "panelled-field-trousers",
        "sash",
        "boots",
        "sleeved-segmented-cuirass",
        "armarmour",
        "duelist-tails",
        "gloves",
      ],
      head: [],
    },
  ],
  [
    kit("RightStow:dagger"),
    {
      body: "female",
      hair: null,
      parts: [
        "loose-training-trousers",
        "open-toe-training-sandals",
        "sash",
        "student-wrap-top",
        "cloak",
      ],
      head: ["lynx-cowl"],
    },
  ],
  fieldGuard(
    ["loose-field-trousers", "boots", "long-sleeved-field-wrap", "neck-wrap", "gloves"],
    null,
    ["cross-visor"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "shoes-731f9d5ace",
      "panelled-field-trousers",
      "belt",
      "tunic-499b33e637",
      "lacquer-pauldrons",
      "gloves-9c4435c2dd",
    ],
    null,
    ["headwear-1477253d20", "hood-sack"],
    kit("RightStow:great-katana"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "legarmour",
      "footarmour",
      "plate",
      "armarmour",
      "field-shoulder-guards",
      "ragged-guard-sash",
      "ragged-serpent-cloak",
      "gloves",
    ],
    null,
    ["headwear-6c7ff7217b", "smooth-face-mask"],
    kit("RightStow:sword", "RightForeArm:shield"),
  ),
  fieldGuard(
    ["panelled-field-trousers", "footarmour", "plate", "ragged-guard-sash", "gloves"],
    null,
    ["blade-helm"],
    kit("RightStow:great-katana"),
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "armarmour",
      "lacquer-pauldrons",
      "hanging-side-sash",
      "ragged-serpent-cloak",
    ],
    null,
    ["headwear-67c0b038be"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    ["pants", "sash", "boots", "tunic-aad010a02b", "backwear-a82035900a"],
    null,
    ["field-cowl", "mask"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "panelled-field-trousers",
      "sash",
      "boots",
      "tunic-499b33e637",
      "shoulders-41990342d7",
      "neck-wrap",
      "gloves-25562ed69d",
    ],
    "hairstyle-8ce97878bc",
    ["facewear-17ed62eb8d"],
    kit("RightStow:dagger"),
  ),
  fieldGuard(
    ["field-wrap-trousers", "boots", "long-sleeved-field-wrap", "ragged-guard-sash"],
    null,
    ["field-cowl", "mask"],
    cowlKatana,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "tunic-08a834ade5",
      "hanging-side-sash",
      "fingerless-gloves",
    ],
    null,
    ["field-cowl", "mask"],
    knifeKatana,
  ),
  ...duelistCoats.map((coat) =>
    fieldGuard(
      [
        "field-wrap-trousers",
        "boots",
        coat,
        "armarmour",
        "hanging-side-sash",
        "left-lapped-pauldron",
        "duelist-tails",
      ],
      "hair-windswept",
      [],
      scarfKatana,
    ),
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "boots",
      "long-sleeved-field-wrap",
      "left-lapped-pauldron",
      "duelist-tails",
    ],
    "hair-messy",
    [],
    mantleKatana,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "close-segmented-armour",
      "armarmour",
      "hanging-side-sash",
      "left-lapped-pauldron",
      "duelist-tails",
    ],
    "hair-topknot",
    [],
    mantleSword,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "tunic-43ca6c36b9",
      "neck-wrap",
      "bound-shin-guards",
      "ragged-guard-sash",
      "wrapped-forearm-plates",
      "fingerless-gloves",
    ],
    null,
    ["conical-travel-hat", "mask"],
    scarfKatana,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "edged-field-coat",
      "neck-wrap",
      "bound-shin-guards",
      "wrapped-forearm-plates",
      "fingerless-gloves",
    ],
    null,
    ["hood", "smooth-face-mask"],
    kit("RightStow:dagger", "Spine2:long-field-scarf"),
  ),
  fieldGuard(
    ["loose-field-trousers", "boots", "long-sleeved-field-wrap", "neck-wrap", "gloves"],
    null,
    ["field-cowl", "mask"],
    scarfSword,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "legarmour",
      "footarmour",
      "close-segmented-armour",
      "lacquer-pauldrons",
      "ragged-guard-sash",
      "fingerless-gloves",
    ],
    null,
    ["headwear-85d99e4047"],
    kit("RightStow:sword"),
  ),
  fieldGuard(
    [
      "shoes-eee79e3fc1",
      "panelled-field-trousers",
      "belt",
      "tunic-26461ceca3",
      "lacquer-pauldrons",
      "scarf",
      "gloves",
    ],
    null,
    ["headwear-85d99e4047", "mask"],
    pairedScarf,
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "glacier-boots",
      "sleeved-segmented-cuirass",
      "glacier-bracers",
      "left-lapped-pauldron",
      "ragged-serpent-cloak",
    ],
    "hair-high-tail",
    ["ice-mask"],
    iceScarf,
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "legarmour",
      "glacier-boots",
      "plate",
      "glacier-bracers",
      "watch-pauldrons",
      "ragged-guard-sash",
      "ragged-serpent-cloak",
      "gloves",
    ],
    "hair-high-tail",
    ["ice-crown"],
    iceScarf,
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "boots",
      "segmented-field-vest",
      "armarmour",
      "lacquer-pauldrons",
      "gloves",
    ],
    "hair-long",
    ["mask"],
    scarfKatana,
  ),
  fieldGuard(spearGuard.parts, "hair-high-tail", ["mask"], pairedCleavers),
  fieldGuard(
    [
      "field-wrap-trousers",
      "open-toe-training-sandals",
      "ragged-wrap-tunic",
      "fingerless-gloves",
    ],
    "hair-tied",
    [],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "open-toe-training-sandals",
      "ragged-wrap-tunic",
      "neck-wrap",
      "fingerless-gloves",
    ],
    null,
    ["field-cowl", "mask"],
    kit("RightStow:dagger"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "tunic-43ca6c36b9",
      "road-shoulders",
      "neck-wrap",
      "ragged-guard-sash",
    ],
    null,
    ["conical-travel-hat"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "training-wrap-trousers",
      "legarmour",
      "footarmour",
      "segmented-field-vest",
      "field-shoulder-guards",
      "field-sash-pouch",
      "fingerless-gloves",
      "field-armguards",
    ],
    null,
    ["dusk-visor"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    ["pants", "sash", "boots", "tunic-26461ceca3", "flare-pauldrons", "gloves"],
    null,
    ["ember-cowl"],
    fireKatana,
  ),
  fieldGuard(
    ["pants", "boots", "water-wrap-tunic", "gloves"],
    null,
    ["tide-cowl"],
    kit("RightStow:dagger"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "armarmour",
      "hanging-side-sash",
    ],
    "hair-high-spikes",
    ["fox-visor"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "field-wrap-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "armarmour",
      "left-lapped-pauldron",
      "gloves",
    ],
    "hair-high-spikes",
    ["fox-visor"],
    kit("RightStow:katana"),
  ),
  fieldGuard(
    [
      "loose-training-trousers",
      "boots",
      "sleeved-segmented-cuirass",
      "armarmour",
      "hanging-side-sash",
      "gloves",
    ],
    "hair-topknot",
    ["fox-visor"],
    kit("RightStow:katana"),
  ),
];
const examGuard: CarrierFit = {
  body: "male",
  hair: "hairstyle-8ce97878bc",
  parts: ["tunic-aad010a02b", "pants", "sandals", "belt", "scarf", "gloves"],
  head: ["headband", "mask"],
};

// The bow stays on the outer strap throughout the hand change.
const bowGuards = [
  fieldGuard(
    ["pants", "belt", "legarmour", "footarmour", "kitsune-armor", "beads"],
    "hair-long",
    ["piercing", "mask"],
    kit("RightStow:bow", "LeftStow:sword"),
    "female",
  ),
  fieldGuard(
    ["pants", "belt", "legarmour", "boots", "kitsune-armor"],
    "hair-short",
    ["glasses", "headband"],
    kit(
      "RightStow:bow",
      "LeftStow:sword",
      "LeftForeArm:weapon-f08fab6aa1",
      throwingBelt,
    ),
    "female",
  ),
  fieldGuard(
    ["shirt", "pants", "belt", "boots"],
    "hair-long",
    ["glasses", "crown"],
    kit("RightStow:bow", "LeftStow:katana", "Hips:shuriken"),
    "female",
  ),
  fieldGuard(
    ["pants", "belt", "legarmour", "footarmour", "plate", "beads"],
    "hair-messy",
    ["headband", "mask"],
    kit("RightStow:spear", "LeftStow:bow"),
  ),
];

// Only these carriers also clear a raised block and the step into a jab.
// The hooded sword guard has an empty belt. The others keep their throw mounts.
const closeGuardFits: [string, CarrierFit][] = [
  ...Array.from(volleyFits).filter(([, fit]) => fit.guardedVolley),
  ...[kit(throwingBelt), kit("RightStow:hachiwara", throwingBelt)].map((gear) =>
    fieldGuard(
      ["shirt", "pants", "sandals", "armarmour", "beads", "scarf"],
      "hair-short",
      [],
      gear,
    ),
  ),
  fieldGuard(
    ["pants", "belt", "legarmour", "footarmour", "plate", "necklace", "beads"],
    "hair-short",
    ["headband"],
    kit("RightStow:spear", "LeftStow:bow", throwingBelt),
  ),
  fieldGuard(
    ["pants", "belt", "boots", "leather", "armarmour", "bracelet", "gem"],
    null,
    ["piercing", "helmet-horned"],
    kit("LeftStow:spear", "RightForeArm:shield", throwingBelt),
  ),
  fieldGuard(
    ["pants", "belt", "boots", "leather", "armarmour", "necklace"],
    null,
    ["hood-horned", "mask"],
    kit("LeftStow:katana", "Hips:dagger"),
  ),
  [
    kit("RightForeArm:shield", "Hips:dagger"),
    {
      body: "female",
      hair: null,
      parts: ["pants", "skirt", "boots", "leather", "armarmour", "necklace"],
      head: ["piercing", "hood-horned"],
    },
  ],
  fieldGuard(
    ["shirt", "pants", "footarmour", "hooded-cloak", "necklace", "beads"],
    null,
    ["hood", "headband"],
    kit("LeftStow:sword", "RightForeArm:shield"),
  ),
];

// These carriers have to clear a lowered knife, a low kick and the turn
// into a fall. Match the complete belt and straps before exchanging shoulders.
const mirror = "LeftForeArm:weapon-f08fab6aa1";
const shieldArm = "RightForeArm:shield";
const campBow = "ReplicaStow:bow";
const campStraps = (coat: FittedPart, head: string, ...keys: string[]) =>
  keys.map((key) => [key, { coat, head }] as const);
const campKnifeKits = {
  male: new Map([
    ...campStraps(
      "hooded-cloak",
      "hood",
      kit("LeftStow:dagger", mirror, campBow),
      kit("LeftStow:sickle"),
      kit("LeftStow:sword", shieldArm),
      kit("RightStow:whip", "LeftStow:sickle"),
      kit("RightStow:whip", mirror, shieldArm, campBow),
    ),
    ...campStraps("hooded-cloak", "wide-hat", kit("LeftStow:sword", mirror, shieldArm)),
    ...campStraps("kitsune-armor", "hair-long", kit(campBow)),
    ...campStraps(
      "kitsune-armor",
      "hair-short",
      kit("RightStow:fan", "LeftStow:whip", campBow),
      kit("RightStow:trident", throwingBelt),
    ),
    ...campStraps(
      "leather",
      "helmet-horned",
      kit("LeftStow:katana", shieldArm, throwingBelt),
      kit("LeftStow:saber", throwingBelt),
      kit("LeftStow:sword", throwingBelt),
      kit("RightStow:club", mirror, shieldArm, throwingBelt),
      kit("RightStow:dagger", "LeftStow:sword"),
      kit("RightStow:flail", "LeftStow:sickle", mirror),
      kit("RightStow:katana", "LeftStow:saber", throwingBelt),
    ),
    ...campStraps(
      "plate",
      "hair-long",
      kit("RightStow:club", "LeftStow:sword", throwingBelt),
    ),
    ...campStraps(
      "plate",
      "hair-short",
      kit("LeftStow:bow", campBow, throwingBelt),
      kit("LeftStow:flail", mirror, throwingBelt),
      kit("LeftStow:sickle", "ReplicaStow:sickle"),
      kit("LeftStow:weapon-a40f5c2bc7", mirror, throwingBelt),
      kit("RightStow:flail", "LeftStow:whip", shieldArm),
      kit("RightStow:sickle", mirror, campBow),
      kit("RightStow:spear", "LeftStow:sword", mirror),
    ),
    ...campStraps(
      "plate",
      "helmet-horned",
      kit("LeftStow:saber", mirror, throwingBelt),
      kit("RightStow:trident", "LeftStow:katana", "WaistStow:dagger"),
    ),
    ...campStraps("shirt", "hair-long", kit(mirror, campBow)),
    ...campStraps(
      "shirt",
      "hair-short",
      kit("LeftStow:club", throwingBelt),
      kit("LeftStow:dagger", "ReplicaStow:sickle"),
      kit("RightStow:sickle", "LeftStow:sword", "WaistStow:dagger"),
    ),
  ]),
  female: new Map([
    ...campStraps(
      "hooded-cloak",
      "hood",
      kit("RightStow:whip", "LeftStow:sickle", shieldArm),
    ),
    ...campStraps("kitsune-armor", "hair-long", kit("RightStow:spear", throwingBelt)),
    ...campStraps(
      "leather",
      "hood-horned",
      kit("RightStow:fan", "LeftStow:sword", throwingBelt),
      kit("RightStow:flail", "LeftStow:flail", throwingBelt),
      kit("RightStow:spear", "LeftStow:katana", shieldArm, throwingBelt),
      kit("RightStow:whip", "LeftStow:sword", shieldArm, campBow, throwingBelt),
      kit("RightStow:whip", "LeftStow:trident", throwingBelt),
    ),
    ...campStraps(
      "plate",
      "hair-long",
      kit("RightStow:fan", "LeftStow:sword", mirror, throwingBelt),
      kit("RightStow:spear", "LeftStow:paired-daggers"),
    ),
    ...campStraps("plate", "hood-horned", kit("RightStow:saber", throwingBelt)),
    ...campStraps(
      "shirt",
      "hair-long",
      kit("RightStow:sickle", "LeftStow:sword", throwingBelt),
    ),
    ...campStraps(
      "shirt",
      "hair-short",
      kit("RightStow:hachiwara", "LeftStow:bow", throwingBelt),
      kit("RightStow:hachiwara", "LeftStow:sword", mirror, throwingBelt),
    ),
    ...campStraps(
      "shirt",
      "hairstyle-1cfcf00a94",
      kit("RightStow:katana", "LeftStow:trident", "WaistStow:dagger"),
    ),
  ]),
};

const fitsCampKnife = ({ body, parts, hair, attachments: items = [] }: FittedLook) => {
  const key = kitKey(items);
  // Tails, robe hems and tall ears need the same clearance as a throwing guard.
  if (
    items.some(
      ({ profile }) => foxEars.includes(profile) || foxTails.includes(profile),
    ) ||
    parts.includes("robe")
  ) {
    const fit = volleyFits.get(key === foxKnife ? foxBow : key);
    return (
      !!fit &&
      fit.body === body &&
      fit.hair === (hair?.profile ?? null) &&
      parts.length === fit.parts.length &&
      matchesLayers(fit, parts, items)
    );
  }
  const fit = campKnifeKits[body].get(key);
  if (!fit || !parts.includes(fit.coat)) return false;
  const helmet = items.find(
    ({ profile }) =>
      profile === "helmet-horned" ||
      profile === "hood" ||
      profile === "wide-hat" ||
      profile === "hood-horned",
  );
  if ((hair?.profile ?? helmet?.profile) !== fit.head || (hair && helmet)) return false;
  return (
    parts.some((p) => p === "boots" || p === "sandals" || p === "footarmour") &&
    parts.every((p) => ambushParts.has(p) || p === "skirt" || p === fit.coat) &&
    items.every(
      (item) =>
        item.socket !== "Head" || ambushHead.has(item.profile) || item === helmet,
    )
  );
};

const fitsStandardKnife = (
  look: FittedLook,
  attachments: readonly FittedAttachment[],
) => {
  const { body, parts } = look;
  const male = body === "male";
  const helmet =
    !look.hair &&
    attachments.some(
      ({ socket, profile }) => socket === "Head" && profile === "helmet-horned",
    );
  if (
    !parts.some(
      (p) => p === "shirt" || p === "kitsune-armor" || p === "plate" || p === "leather",
    ) ||
    !parts.some((p) => p === "boots" || p === "sandals" || p === "footarmour") ||
    parts.some((p) => !(ambushParts.has(p) || (p === "skirt" && (!male || helmet))))
  )
    return false;
  const right = attachments.find((p) => p.socket === "RightStow");
  const left = attachments.find((p) => p.socket === "LeftStow");
  const shield = attachments.some((p) => p.profile === "shield");
  const belt = attachments.some((p) => p.profile === "weapon-c8b41947d7");
  for (const item of attachments) {
    const { profile, socket } = item;
    if (
      socket === "Head" &&
      (ambushHead.has(profile) ||
        profile.startsWith("facial-hair-") ||
        (profile === "helmet-horned" && (!male || helmet)) ||
        (male && !look.hair && profile === "wide-hat" && parts.includes("plate")) ||
        (!male && profile === "hood-horned"))
    )
      continue;
    if (
      socket === "Hips" &&
      (profile === "weapon-c8b41947d7" || profile === "shuriken")
    )
      continue;
    if (socket === "LeftForeArm" && profile === "weapon-f08fab6aa1") continue;
    if (socket === "RightForeArm" && profile === "shield") continue;
    if (!male && item === left && profile === "bow") return false;
    if ((item === right || item === left) && shortStrap.has(profile)) continue;
    if (
      item === left &&
      (profile === "axe" ||
        (profile === "katana" && !shield) ||
        (profile === "sword" && !belt && !parts.includes("skirt")) ||
        (male && profile === "spear") ||
        (!male && profile === "saber"))
    )
      continue;
    return false;
  }
  return true;
};

/** Keep the camp knife in hand and the original weapons on their straps. */
export const prepareAmbushKnife = (look: FittedLook): FittedLook | undefined => {
  const { body, attachments: carried = [] } = look;
  const longSpear =
    body === "male" &&
    carried.some(
      ({ socket, profile }) => socket === "RightStow" && profile === "spear",
    );
  let attachments = longSpear ? swapGuardStraps(carried) : carried;
  if (!fitsStandardKnife(look, attachments)) {
    if (!fitsCampKnife(look)) return;
    // Long grips clear the belt on the left strap. On the smaller frame
    // the outer sword and bow need the upper strap instead.
    const cross =
      carried.some(
        ({ socket, profile }) =>
          socket === "RightStow" &&
          (profile === "trident" || profile === "club" || profile === "saber"),
      ) ||
      (body === "female" &&
        carried.some(
          ({ socket, profile }) =>
            socket === "LeftStow" && (profile === "bow" || profile === "sword"),
        ));
    if (cross) attachments = swapGuardStraps(carried);
  }
  const right = attachments.find((p) => p.socket === "RightStow");
  const left = attachments.find((p) => p.socket === "LeftStow");
  const knife =
    right?.profile === "dagger" ? right : left?.profile === "dagger" ? left : undefined;
  return {
    ...look,
    ambushKnife: true,
    attachments: [
      ...attachments.filter((p) => p !== knife),
      {
        profile: "dagger",
        socket: "RightHand",
        color: knife?.color ?? "silver",
        secondary: knife?.secondary ?? "silver",
        grip: knife?.grip ?? "brown",
      },
    ],
  };
};
const shortStrap = new Set([
  "dagger",
  "fan",
  "sickle",
  "hachiwara",
  "paired-daggers",
  "whip",
  "bow",
]);
const ambushHead = new Set([
  "mask",
  "headband",
  "glasses",
  "piercing",
  "bandana",
  "crown",
  "beard-long",
  "beard-full",
]);
const ambushParts = new Set<FittedPart>([
  "pants",
  "belt",
  "shirt",
  "armarmour",
  "boots",
  "legarmour",
  "sandals",
  "footarmour",
  "kitsune-armor",
  "plate",
  "beads",
  "necklace",
  "gem",
  "leather",
  "gloves",
  "ring",
  "bracelet",
  "sash",
  "scarf",
]);

type CombatCarry = "combat" | "throw" | "drawn" | "volley";

/**
 * A replay may end before the first throw. Keep the same hair and straps as the
 * live guard without loading an unused throw clip.
 */
export const prepareCombatOutfit = (
  look: FittedLook,
  carry: CombatCarry,
  guard = true,
) => {
  if (
    guard &&
    carry === "combat" &&
    look.attachments?.some(({ socket }) => socket === "Hips")
  ) {
    const ready = mountCombatOutfit(look, "throw", true);
    if (ready) return { ...ready, throwingGuard: true };
  }
  return mountCombatOutfit(look, carry, guard);
};

const mountCombatOutfit = (
  look: FittedLook,
  carry: CombatCarry,
  guard: boolean,
): FittedLook | undefined => {
  const { body, hair, attachments } = look;
  const crossed =
    carry === "volley" ||
    (carry === "throw" && canGuardKunai(look)) ||
    (carry !== "drawn" && crossesGuardStraps(body, attachments, hair?.profile));
  // Travel keeps the bowstring outside the casting arm. Select the blade
  // as the main grip before the bow settles back onto its shoulder.
  const bowOutside =
    carry === "drawn" &&
    body === "female" &&
    attachments?.some((p) => p.socket === "RightStow" && p.profile === "bow") &&
    attachments.some((p) => p.socket === "LeftStow");
  // Keep the short hook on the left through every free-hand action.
  // On the right it catches the quiver and the throwing forearm.
  const hookedBow =
    carry !== "drawn" &&
    body === "male" &&
    hair?.profile === "hair-short" &&
    attachments?.some((p) => p.socket === "RightStow" && p.profile === "sickle") &&
    attachments.some((p) => p.socket === "LeftStow" && p.profile === "bow") &&
    attachments.some((p) => p.profile === kunaiProfile);
  const crossedSaber =
    carry === "drawn" &&
    attachments?.some(
      (p) => p.socket === "LeftStow" && p.profile === "saber" && p.mainHand,
    );
  const mounted =
    (bowOutside || crossedSaber || hookedBow) && attachments
      ? { ...look, attachments: swapGuardStraps(attachments) }
      : crossed && attachments
        ? { ...look, attachments: volleyStraps(attachments, hair?.profile, body) }
        : look;
  if (guard && !fitsCombatOutfit(mounted, carry)) return;
  if (carry === "throw" || carry === "volley") {
    if (hair?.profile === "hairstyle-1cfcf00a94")
      return { ...mounted, hairFit: "sweptBack" };
    if (canTuckVolleyHair(look)) return { ...mounted, hairFit: "tucked" };
  }
  return mounted;
};

/** Only use layers with measured clearance and floor contacts at each detail. */
export const fitsCombatOutfit = (
  { body, parts, hair, beard, attachments }: Omit<FittedLook, "dyes">,
  motion: CombatCarry = "combat",
) => {
  if (attachments?.some(({ profile }) => profile === "streamered-leaf-spear"))
    return (
      motion === "drawn" &&
      body === spearGuard.body &&
      !hair &&
      !beard &&
      parts.length === spearGuard.parts.length &&
      kitKey(attachments) === watchSpear &&
      matchesLayers(spearGuard, parts, attachments)
    );
  if (motion === "drawn" && attachments && !beard) {
    const items = attachments;
    const equipped = kitKey(items);
    if (
      drawnCarriers.some(
        ([key, fit]) =>
          equipped === key &&
          body === fit.body &&
          (hair?.profile ?? null) === fit.hair &&
          parts.length === fit.parts.length &&
          matchesLayers(fit, parts, items),
      ) &&
      items.every((item) =>
        item.profile === "crown" ? item.fit === "hood" : !("fit" in item && item.fit),
      )
    )
      return true;
  }
  const drawnField =
    motion === "drawn" &&
    (parts.some(isBladeUniform) ||
      attachments?.some(({ profile }) => profile === "hollow-sun-hood") ||
      isPlateGuard(parts) ||
      (body === "female" &&
        (parts.includes("student-wrap-top") || parts.some(isSwordWrap))) ||
      attachments?.some(
        (p) => p.profile === "ice-katana" || isEncounterWeapon(p.profile),
      ));
  if (
    drawnField ||
    parts.some(isFieldGuardCoat) ||
    (motion === "combat" &&
      (parts.some(isGuardRobe) ||
        wearsGuardArmour(body, parts, attachments) ||
        guardSling(attachments)))
  ) {
    if ((!drawnField && motion !== "combat") || !attachments) return false;
    const items = attachments;
    const equipped = kitKey(items);
    return (drawnField ? bladeGuards : fieldGuards).some(
      ([gear, fit]) =>
        equipped === gear &&
        beard?.profile ===
          (drawnField && body === "male" && parts.includes("tide-regalia")
            ? "tide-beard"
            : undefined) &&
        body === fit.body &&
        (hair?.profile ?? null) === fit.hair &&
        parts.length === fit.parts.length &&
        matchesLayers(fit, parts, items),
    );
  }
  // The headband and wrapped face fit this collar with both hands free.
  if (parts.includes("tunic-aad010a02b"))
    return (
      motion === "combat" &&
      body === examGuard.body &&
      hair?.profile === examGuard.hair &&
      !beard &&
      parts.length === examGuard.parts.length &&
      attachments?.length === examGuard.head.length &&
      matchesLayers(examGuard, parts, attachments)
    );
  if ((motion === "throw" || motion === "combat") && attachments && !beard) {
    const items = attachments;
    const equipped = kitKey(items);
    const matches = ([gear, fit]: [string, CarrierFit]) =>
      equipped === gear &&
      body === fit.body &&
      (hair?.profile ?? null) === fit.hair &&
      parts.length === fit.parts.length &&
      matchesLayers(fit, parts, items);
    if (
      bowGuards.some(matches) &&
      items.every(
        (item) =>
          !("fit" in item && item.fit) ||
          (item.profile === "crown" && item.fit === "ordinary"),
      )
    )
      return (
        motion === (items.some((item) => item.socket === "Hips") ? "throw" : "combat")
      );
    if (
      !items.some((item) => "fit" in item && item.fit) &&
      closeGuardFits.some(matches)
    )
      return motion === (parts.includes("hooded-cloak") ? "combat" : "throw");
  }
  const volley =
    motion === "volley" ||
    (motion === "throw" && canGuardKunai({ body, parts, hair, attachments }));
  if (
    (volley || (motion !== "drawn" && crossesGuardStraps(body, attachments))) &&
    attachments
  )
    attachments = volleyStraps(attachments, hair?.profile, body);
  const cloak = parts.includes("hooded-cloak");
  // Loose beads sit in front of the jab. The guard keeps the fitted collar clear.
  const cloakGuard =
    cloak &&
    body === "male" &&
    motion !== "drawn" &&
    !volley &&
    !parts.includes("beads");
  // These tail pieces replace the trousers. Use the same belt, hem and
  // paired scabbard clearance as the matching throwing loadout.
  const drawnTail =
    motion === "drawn" &&
    attachments?.some(
      ({ profile }) => profile === foxTailSkirt || profile === foxTailShorts,
    );
  if ((volley || cloakGuard || drawnTail) && attachments) {
    const fox = attachments.some(
      ({ profile }) => foxEars.includes(profile) || foxTails.includes(profile),
    );
    if (
      cloak ||
      fox ||
      parts.includes("robe") ||
      (body === "female" &&
        (attachments.some(({ profile }) => profile === "trident") ||
          (hair?.profile === "hair-long" &&
            attachments.some(({ profile }) => profile === "crown"))))
    ) {
      // The short sheath and sword clear a light cape with both hands free.
      // Only a volley seats the star on that belt.
      let gear = attachments;
      if (cloak && body === "male" && parts.includes("sandals")) {
        const star = attachments.find(
          (item) => item.socket === "Hips" && item.profile === "shuriken",
        );
        if (motion === "throw" || !!star !== (motion === "volley")) return false;
        if (star) gear = attachments.filter((item) => item !== star);
      }
      const fit = volleyFits.get(kitKey(gear));
      if (fit || fox)
        return (
          !!fit &&
          !beard &&
          body === fit.body &&
          (hair?.profile ?? null) === fit.hair &&
          parts.length === fit.parts.length &&
          matchesLayers(fit, parts, attachments) &&
          attachments.every((part) =>
            part.profile === "crown"
              ? part.fit === (cloak ? "hood" : "ordinary")
              : !("fit" in part && part.fit),
          )
        );
    }
  }
  // Only the armoured waistlines leave room between the split hem and
  // the moving hand. Drawing a blade also crosses the outer panel.
  const skirt = parts.includes("skirt");
  const leather = parts.includes("leather");
  const plate = parts.includes("plate");
  // These grips use an upright recoil that clears the right panel.
  const grip =
    motion === "drawn"
      ? attachments?.find((part) => part.socket === "RightStow")?.profile
      : undefined;
  const raisedCut =
    isOutsideSwing(grip) ||
    (body === "female" && grip === "spear") ||
    grip === "fan" ||
    grip === "whip" ||
    grip === "katana" ||
    grip === "sword" ||
    (body === "male" &&
      (grip === "paired-daggers" || grip === "axe" || grip === "sickle"));
  if (skirt && ((motion === "drawn" && !raisedCut) || !(leather || plate)))
    return false;
  // The straight punch meets the male collar before the torso. Loose beads
  // sit above that contact, and the female fold follows a different arc.
  const scarf = parts.includes("scarf");
  if (
    scarf &&
    motion !== "drawn" &&
    motion !== "volley" &&
    (body !== "male" || parts.includes("beads"))
  )
    return false;
  const katana = attachments?.some(({ profile }) => profile === "katana");
  const katanaVolley = volley && katana;
  // A short cut or covered head leaves the upper strap clear of the
  // plate as the arm rises. The star release needs its own clearance.
  const closeGuard =
    body === "female" &&
    !volley &&
    motion !== "drawn" &&
    (!hair || hair.profile === "hair-short") &&
    !scarf &&
    !attachments?.some(({ profile }) => profile === "mask" || profile === "shuriken");
  const plateGuard = closeGuard && plate;
  const archer =
    (volley || plateGuard) &&
    katana &&
    body === "female" &&
    skirt &&
    !hair &&
    !scarf &&
    !parts.includes("armarmour") &&
    attachments?.some(
      ({ profile, socket }) => socket === "RightStow" && profile === "bow",
    );
  const tiedBack =
    katanaVolley &&
    body === "male" &&
    hair?.profile === "hair-tied" &&
    leather &&
    skirt &&
    !scarf &&
    attachments?.some(
      ({ profile, socket }) => socket === "RightStow" && profile === "club",
    );
  if (
    beard ||
    (!clearsRaisedArm(hair) &&
      !(
        (volley ||
          (motion === "throw" &&
            attachments?.some(({ profile }) => profile === "shuriken"))) &&
        canTuckVolleyHair({ body, hair }) &&
        parts.includes("shirt") &&
        !scarf &&
        attachments?.every(
          ({ profile }) =>
            profile === "shuriken" ||
            (body === "male" &&
              !gatherVolleyHair(body, hair) &&
              (profile === "beard-full" || profile === "beard-long")),
        )
      )) ||
    parts.some(
      (part) =>
        !combatParts.has(part) &&
        part !== "skirt" &&
        part !== "sash" &&
        part !== "hooded-cloak" &&
        !(part === "leather" && (motion !== "drawn" || raisedCut)),
    ) ||
    !parts.includes("pants") ||
    parts.filter(
      (part) =>
        part === "shirt" ||
        part === "kitsune-armor" ||
        part === "plate" ||
        part === "leather",
    ).length !== 1 ||
    parts.filter(
      (part) => part === "sandals" || part === "boots" || part === "footarmour",
    ).length !== 1
  )
    return false;
  const shortOrLong =
    !hair || hair.profile === "hair-short" || hair.profile === "hair-long";
  const shirtVolley = volley && parts.includes("shirt");
  // A low shirt collar leaves the same space around the neck and left
  // strap while both hands are free, even without a throwing weapon.
  const shirtGuard = motion !== "drawn" && parts.includes("shirt") && body === "male";
  if (
    cloak &&
    (!(shirtVolley || (cloakGuard && motion === "combat" && shirtGuard)) ||
      body !== "male" ||
      hair ||
      scarf ||
      skirt ||
      parts.includes("sash") ||
      !parts.includes("boots") ||
      parts.includes("legarmour") ||
      parts.includes("armarmour"))
  )
    return false;
  // The shirt keeps the single right sheath low enough to clear the
  // short locks through the guard, cast and fall before a draw.
  const shirtSheath =
    motion === "combat" &&
    body === "female" &&
    hair?.profile === "hair-short" &&
    parts.length === 3 &&
    parts.includes("shirt") &&
    parts.includes("pants") &&
    parts.includes("sandals") &&
    attachments?.length === 1;
  const shortKatana =
    hair?.profile === "hair-short" &&
    (parts.includes("shirt") ||
      (parts.includes("kitsune-armor") &&
        attachments?.some(
          (part) => part.socket === "RightStow" && part.profile === "sickle",
        )));

  // The high left strap clears loose hair and the plate sleeve, but leaves
  // room for a second grip only with the straight sword on the right.
  const longGuard =
    body === "female" &&
    hair?.profile === "hair-long" &&
    !scarf &&
    motion !== "drawn" &&
    motion !== "volley" &&
    ((parts.includes("legarmour") && parts.includes("belt")) || (leather && skirt));
  const raisedKatana =
    (volley ||
      plateGuard ||
      (longGuard && !attachments?.some(({ profile }) => profile === "shuriken"))) &&
    body === "female" &&
    ((plate && skirt && !hair) ||
      (plate &&
        !skirt &&
        (hair?.profile === "hair-long" || hair?.profile === "hair-short")) ||
      (hair?.profile === "hair-long" &&
        (parts.includes("kitsune-armor") || (leather && skirt))));
  // On the unarmoured waist the outer blade clears either a second
  // curved sheath or the shorter dagger under a tied ponytail.
  const lightPair =
    katanaVolley &&
    body === "female" &&
    !scarf &&
    !skirt &&
    !cloak &&
    parts.includes("sandals") &&
    !parts.includes("belt") &&
    !parts.includes("sash") &&
    !parts.includes("armarmour") &&
    !parts.includes("legarmour") &&
    ((shirtVolley &&
      (hair?.profile === "hair-ponytail" ||
        hair?.profile === "hairstyle-f445bebee2")) ||
      (!hair &&
        parts.includes("kitsune-armor") &&
        attachments?.some(({ profile }) => profile === "wide-hat")));
  // These two cuts clear the raised grip only on its outer strap.
  let highStrap = false;
  if (motion !== "drawn" && body === "male" && !scarf && hair && !shortOrLong) {
    const inner = attachments?.find((item) => item.socket === "RightStow")?.profile;
    const outer = attachments?.find((item) => item.socket === "LeftStow")?.profile;
    highStrap =
      (hair.profile === "hairstyle-ebae4419ab" &&
        parts.includes("kitsune-armor") &&
        ((!inner && outer === "bow") ||
          (volley && inner === "fan" && outer === "spear"))) ||
      (volley &&
        hair.profile === "hair-messy" &&
        plate &&
        inner === "bow" &&
        outer === "spear");
  }
  const leftPole = motion !== "drawn" && body === "male" && !scarf && shortOrLong;
  let belted = false;
  let armouredDagger = false;
  let faceCover = false;
  let right: string | undefined;
  let left: string | undefined;
  let hood = false;
  let replica: "bow" | "sickle" | undefined;
  let spare: string | undefined;
  let shield = false;
  let helmet: "helmet-horned" | "hood-horned" | "wide-hat" | undefined;
  const foldedBrim =
    grip === "sword" ||
    grip === "katana" ||
    lightPair ||
    (body === "male" &&
      !scarf &&
      ((volley && (plate || leather || shirtVolley)) ||
        (motion === "combat" && (plate || shirtGuard))));
  let crown = false;
  let mirror = false;
  for (const item of attachments ?? []) {
    const { socket, profile } = item;
    if (cloak && socket === "Head" && profile === "hood" && !hood) {
      hood = true;
      continue;
    }
    if (socket === "ReplicaStow") {
      if (
        motion === "drawn" ||
        replica ||
        scarf ||
        (body === "female" && (!volley || !leather || !skirt))
      )
        return false;
      replica = profile;
      continue;
    }
    if (motion === "drawn" && socket === "LeftStow") {
      const primary = attachments?.find((item) => item.socket === "RightStow");
      if (spare || !primary || !fitsBladePair(body, primary.profile, profile))
        return false;
      spare = profile;
      continue;
    }
    if (socket === "RightForeArm" && profile === "shield" && !shield) {
      shield = true;
      continue;
    }
    if (
      (motion !== "drawn" || raisedCut) &&
      socket === "Head" &&
      (profile === "helmet-horned" ||
        profile === "hood-horned" ||
        (foldedBrim && profile === "wide-hat")) &&
      !helmet &&
      !hair
    ) {
      helmet = profile;
      continue;
    }
    if (socket === "Head" && profile === "crown" && !crown) {
      if (motion !== "drawn") {
        const seated =
          item.fit === "ordinary"
            ? (lightPair && hair?.profile === "hair-ponytail") ||
              hair?.profile === "hair-long" ||
              ((body === "male" || (volley && plate) || plateGuard) &&
                hair?.profile === "hair-short")
            : body === "male" &&
              !hair &&
              (item.fit === "helmet-horned" ||
                item.fit === "base" ||
                (foldedBrim &&
                  item.fit === "wide-hat" &&
                  attachments?.some((part) => part.profile === "wide-hat")));
        const hoodBand =
          katanaVolley &&
          item.fit === "hood-horned" &&
          !hair &&
          (archer || (body === "male" && (leather || (plate && skirt && scarf)))) &&
          attachments?.some((part) => part.profile === "hood-horned");
        if (!seated && !hoodBand && !(cloak && item.fit === "hood")) return false;
      }
      crown = true;
      continue;
    }
    const clearsShirtMount =
      shirtGuard &&
      ((profile === "fan" &&
        socket === "RightStow" &&
        (hair?.profile === "hair-cowlick" || hair?.profile === "hair-messy")) ||
        (profile === "bow" &&
          socket === "LeftStow" &&
          (hair?.profile === "hairstyle-1dc4737040" ||
            hair?.profile === "hairstyle-d76aa40f87" ||
            hair?.profile === "hairstyle-d9e536d1a4")));
    if (
      (socket === "LeftStow" || socket === "RightStow") &&
      !(socket === "RightStow" ? right : left) &&
      (profile === "sword" ||
        (motion === "drawn" &&
          (isOutsideSwing(profile) ||
            profile === "katana" ||
            profile === "axe" ||
            profile === "spear" ||
            profile === "paired-daggers" ||
            profile === "fan" ||
            profile === "sickle" ||
            profile === "whip") &&
          socket === "RightStow") ||
        profile === "dagger" ||
        (motion !== "drawn" &&
          profile === "katana" &&
          (!scarf || body === "male") &&
          (body === "male"
            ? shortOrLong ||
              tiedBack ||
              (volley && scarf && hair?.profile === "hairstyle-8ce97878bc")
            : lightPair ||
              archer ||
              (shirtSheath && socket === "RightStow") ||
              (socket === "LeftStow" && (shortKatana || raisedKatana)) ||
              (leather && !hair))) ||
        ((isFlatCarry(profile) ||
          (volley && profile === "flail") ||
          isLongCarry(profile) ||
          (socket === "LeftStow" &&
            ((volley && leftPole && isVolleyPole(profile)) ||
              (volley && body === "female" && profile === "trident")))) &&
          motion !== "drawn" &&
          !(profile === "bow" && body === "female" && socket === "LeftStow") &&
          (shortOrLong ||
            highStrap ||
            clearsShirtMount ||
            (profile === "hachiwara" && parts.includes("shirt")) ||
            (tiedBack && profile === "club"))))
    ) {
      // A drawn primary stays in the hand through guard, recoil and release.
      if (
        socket === "LeftStow"
          ? hair?.profile === "hair-braid" || hair?.profile === "hairstyle-fc1d81d2e1"
          : motion !== "drawn" &&
            !shirtVolley &&
            body === "female" &&
            profile === "dagger" &&
            hair?.profile === "hairstyle-1cfcf00a94"
      )
        return false;
      if (socket === "RightStow") right = profile;
      else left = profile;
      continue;
    }
    if (socket === "LeftForeArm" && profile === "weapon-f08fab6aa1" && !mirror) {
      mirror = true;
      continue;
    }
    if (
      ((volley && socket === "Hips") ||
        (grip === "trident" && socket === "WaistStow" && plate)) &&
      profile === "dagger" &&
      !belted &&
      !hair &&
      !scarf &&
      (plate || attachments?.some((part) => part.profile === "hood-horned"))
    ) {
      armouredDagger = volley;
      belted = true;
      continue;
    }
    if (
      socket === "Hips" &&
      (profile === "shuriken" ||
        profile === "weapon-c8b41947d7" ||
        ((volley ||
          (motion !== "drawn" &&
            (parts.includes("shirt") ||
              attachments?.some((part) => part.profile === "helmet-horned")))) &&
          profile === "dagger" &&
          body === "male" &&
          (leather || parts.includes("shirt")) &&
          !scarf &&
          (!hair || hair.profile === "hair-short") &&
          !attachments?.some((part) => part.profile === "hood-horned"))) &&
      !belted
    ) {
      belted = true;
      continue;
    }
    if (
      socket === "Head" &&
      (profile === "beard-long" ||
        profile === "beard-full" ||
        profile === "mask" ||
        ((shirtGuard ||
          (grip === "hachiwara" &&
            parts.includes("shirt") &&
            hair?.profile === "hairstyle-8364558bdd")) &&
          !scarf &&
          hair &&
          shirtBeards.get(profile)?.includes(hair.profile)))
    ) {
      if (faceCover) return false;
      faceCover = true;
      continue;
    }
    if (
      socket !== "Head" ||
      !["glasses", "piercing", "bandana", "headband"].includes(profile)
    )
      return false;
  }
  if (left === "hachiwara" || right === "hachiwara") {
    const socket = right === "hachiwara" ? "RightStow" : "LeftStow";
    const other = right === "hachiwara" ? (left ?? spare) : right;
    if (
      other &&
      (plate ||
        leather ||
        helmet ||
        crown ||
        replica ||
        cloak ||
        parts.includes("gloves") ||
        parts.includes("armarmour") ||
        (body === "female" && !parts.includes("shirt")) ||
        (scarf && other !== "bow") ||
        (shield && other !== "sickle") ||
        (mirror && other !== "sword" && other !== "bow"))
    )
      return false;
    if (hair && !shortOrLong) {
      if (!other) {
        if (!hookCuts[body][socket].has(hair.profile)) return false;
      } else if (
        body !== "male" ||
        socket !== "RightStow" ||
        !(
          (other === "bow" && hair.profile === "hairstyle-d76aa40f87") ||
          (other === "dagger" &&
            (hair.profile === "hairstyle-94444cd664" ||
              hair.profile === "hairstyle-8364558bdd"))
        )
      )
        return false;
    }
  }
  // The outer grip can pass a mirror only on the short-haired spear set.
  if (
    volley &&
    body === "male" &&
    ((right === "axe" && (left === "sickle" || left === "spear")) ||
      (right === "club" && left === "sword"))
  ) {
    if (
      !plate ||
      skirt ||
      helmet ||
      shield ||
      replica ||
      crown ||
      cloak ||
      parts.includes("sash") ||
      !parts.includes("belt") ||
      !parts.includes("legarmour") ||
      !parts.includes("footarmour") ||
      parts.includes("armarmour") ||
      parts.includes("gloves")
    )
      return false;
    const projectile = attachments?.find((part) => part.socket === "Hips")?.profile;
    if (left === "spear")
      return (
        !scarf &&
        mirror &&
        !faceCover &&
        hair?.profile === "hair-short" &&
        projectile === "shuriken"
      );
    if (mirror || hair?.profile !== "hair-long") return false;
    return left === "sickle"
      ? scarf && !faceCover && projectile === "shuriken"
      : !scarf &&
          projectile === "weapon-c8b41947d7" &&
          attachments?.some((item) => item.profile === "mask") === true;
  }
  // The high fork needs an unguarded elbow. The saber clears the plated cuff.
  if (
    volley &&
    body === "female" &&
    (left === "trident" || (right === "saber" && !left))
  ) {
    if (
      !skirt ||
      helmet !== "hood-horned" ||
      crown ||
      replica ||
      shield ||
      mirror ||
      scarf ||
      parts.includes("sash") ||
      parts.includes("gloves") ||
      parts.includes("legarmour") ||
      !attachments?.some((part) => part.profile === "weapon-c8b41947d7")
    )
      return false;
    return left === "trident"
      ? right === "whip" &&
          leather &&
          parts.includes("belt") &&
          parts.includes("boots") &&
          !faceCover &&
          !parts.includes("armarmour")
      : plate &&
          !parts.includes("belt") &&
          parts.includes("footarmour") &&
          parts.includes("armarmour") &&
          attachments.some((item) => item.profile === "mask");
  }
  if (armouredDagger) {
    if (replica || mirror || crown || cloak || parts.includes("sash")) return false;
    if (body === "male")
      return (
        !shield &&
        ((plate &&
          skirt &&
          helmet === "helmet-horned" &&
          right === "katana" &&
          left === "trident") ||
          (helmet === "hood-horned" &&
            leather &&
            !skirt &&
            left === "katana" &&
            !right))
      );
    return (
      leather &&
      skirt &&
      helmet === "hood-horned" &&
      (shield
        ? !left && (!right || right === "whip") && parts.includes("armarmour")
        : right === "katana" && left === "katana" && !parts.includes("armarmour"))
    );
  }
  if (cloak) {
    if (!volley)
      return (
        hood &&
        !helmet &&
        !belted &&
        !faceCover &&
        ((left === "sickle" && !right && !replica && !shield && !mirror && !crown) ||
          (right === "whip" && !left && replica === "bow" && shield && mirror && crown))
      );
    // Curved hand tools clear the fold on the ordinary shoulder straps.
    return (
      hood &&
      !helmet &&
      attachments?.some(({ profile }) => profile === "shuriken") === true &&
      ((left === "sickle" && (!right || right === "whip") && !replica) ||
        (right === "whip" && !left && replica === "bow"))
    );
  }
  if (lightPair) {
    if (shield || mirror || replica || left !== "katana") return false;
    return hair?.profile === "hair-ponytail"
      ? right === "dagger" &&
          attachments?.some(({ profile }) => profile === "shuriken") === true
      : right === "katana" &&
          !crown &&
          attachments?.some(({ profile }) => profile === "weapon-c8b41947d7") === true;
  }
  if (motion !== "drawn" && (right === "flail" || left === "flail")) {
    // The pinned chain clears a plate collar or the horns of the skirted sets.
    if (!volley || !belted || replica || scarf || parts.includes("sash")) return false;
    const projectile = attachments?.find(({ socket }) => socket === "Hips")?.profile;
    if (leather && skirt && !crown && !shield && !parts.includes("armarmour"))
      return (
        right === "flail" &&
        (body === "female"
          ? left === "flail" &&
            helmet === "hood-horned" &&
            !mirror &&
            projectile === "weapon-c8b41947d7"
          : left === "sickle" &&
            helmet === "helmet-horned" &&
            !parts.includes("belt") &&
            projectile === "shuriken")
      );
    if (body !== "male" || !plate || skirt || helmet || hair?.profile !== "hair-short")
      return false;
    return right === "flail"
      ? left === "whip" &&
          !mirror &&
          !crown &&
          projectile === "shuriken" &&
          !parts.includes("armarmour")
      : !right && !shield && projectile === "weapon-c8b41947d7";
  }
  if (volley && body === "female" && left === "sword" && (skirt || right === "whip")) {
    // The hem clears the higher scabbard. Only the coil leaves a free
    // path for a miniature bow across the front of the belt.
    if (
      !leather ||
      !skirt ||
      helmet !== "hood-horned" ||
      scarf ||
      parts.includes("sash") ||
      parts.includes("armarmour") ||
      !parts.includes("belt") ||
      !attachments?.some(({ profile }) => profile === "weapon-c8b41947d7")
    )
      return false;
    if (right === "whip") return !mirror && replica === "bow";
    return !replica && !shield && (right === "bow" || (right === "fan" && !mirror));
  }
  if (helmet === "wide-hat" && motion !== "drawn") {
    if (!volley) {
      // The plated mount steps the bow below the brim and outside the curved blade.
      if (
        motion === "combat" &&
        body === "male" &&
        plate &&
        !hair &&
        right === "bow" &&
        left === "katana"
      )
        return (
          parts.length === 4 &&
          parts.includes("legarmour") &&
          parts.includes("footarmour") &&
          !belted &&
          !shield &&
          !mirror &&
          !crown &&
          !replica
        );
      // Keep the high bow limb away from the back rim as the wearer rolls.
      if (
        belted ||
        replica ||
        !shield ||
        parts.includes("sash") ||
        parts.includes("armarmour") ||
        parts.includes("beads") ||
        attachments?.some(({ profile }) => profile === "beard-long")
      )
        return false;
      if (plate) return !skirt && !right && left === "axe" && crown && !mirror;
      return (
        shirtGuard &&
        !parts.includes("belt") &&
        right === "sword" &&
        left === "whip" &&
        !crown &&
        mirror
      );
    }
    if (shirtVolley)
      return (
        body === "male" &&
        right === "sword" &&
        left === "whip" &&
        !replica &&
        !crown &&
        !parts.includes("belt") &&
        !parts.includes("sash") &&
        !parts.includes("armarmour") &&
        attachments?.some(({ profile }) => profile === "shuriken") === true
      );
    // Tall grips sweep the rim as the wearer rolls. A crown seats above a
    // single low grip, leaving the raised shoulder free on the shield side.
    const low = !right && left === "axe";
    const crossed =
      right === "sword"
        ? left === "katana" || left === "bow"
        : (right === "bow" || right === "katana") && left === "katana";
    if (mirror || (!low && (!crossed || crown || shield))) return false;
  }
  if (
    parts.includes("sash") &&
    !(
      (volley || motion === "drawn") &&
      body === "male" &&
      !scarf &&
      !skirt &&
      !parts.includes("belt") &&
      ((!left && right === "sword") || (!right && left === "katana"))
    )
  )
    return false;
  if (motion === "drawn") return !!right;
  // With both forearms covered the mirror meets an incoming jab before
  // the torso. Keep the raised wrist clear of loose hair and back grips.
  const openShoulders =
    closeGuard &&
    !left &&
    !right &&
    (plate || (leather && skirt && helmet === "hood-horned"));
  // Keep the coil on the outer left strap behind the forearm guard.
  const outerCoil =
    longGuard &&
    parts.includes("kitsune-armor") &&
    left === "whip" &&
    mirror &&
    !shield &&
    !crown &&
    !replica &&
    !parts.includes("armarmour") &&
    (right === "sword" || right === "axe" || right === "bow");
  if (!volley && body === "female") {
    // The front locks tuck behind the mirror. With both cuffs raised,
    // the left shoulder needs to stay free of straps.
    const tucked =
      mirror &&
      hair?.profile === "hair-long" &&
      !faceCover &&
      !scarf &&
      !skirt &&
      !crown;
    const armoured = parts.includes("armarmour");
    const shirt = parts.includes("shirt");
    if (shield && mirror && !openShoulders) {
      if (!tucked || left || !armoured) return false;
      if (
        belted &&
        (!plate ||
          right ||
          !attachments?.some(({ profile }) => profile === kunaiProfile))
      )
        return false;
      if (plate ? right && right !== "bow" : !shirt || (right && right !== "sword"))
        return false;
    }
    if (right === "bow") {
      if (left === "sword" && (!tucked || belted || shield || !shirt || armoured))
        return false;
      if (left === "whip" && !plateGuard && !outerCoil) return false;
    }
  }
  // The miniature stays on the belt when its full-size counterpart is dropped.
  if (replica) {
    if (body !== "male") return false;
    const fits =
      replica === "sickle"
        ? hair?.profile === "hair-short" &&
          !right &&
          (left === "dagger" || left === "sickle")
        : (hair?.profile === "hair-long" && !right && !left) ||
          (hair?.profile === "hair-short" &&
            ((!right && left === "bow") ||
              (right === "sickle" && !left) ||
              (motion === "volley" && right === "fan" && left === "whip")));
    if (!fits) return false;
  }
  // The shield and plated cuff share the casting wrist on the left-spear
  // set. The opposite bow needs the extra rake of the long-hair mount
  // to keep its tab against the shoulder through recoil.
  if (
    body === "male" &&
    motion !== "volley" &&
    ((left === "spear" && shield) ||
      (right === "spear" && left === "bow" && hair?.profile !== "hair-long"))
  )
    return false;
  if (
    body === "male" &&
    (left === "spear" || right === "spear") &&
    hair?.profile !== "hair-short" &&
    !(right === "spear" && hair?.profile === "hair-long") &&
    !highStrap &&
    !(
      leftPole &&
      left === "spear" &&
      (helmet === "helmet-horned" ||
        ((right === "fan" || right === "sickle") && hair?.profile === "hair-long"))
    )
  )
    return false;
  if (
    body === "male" &&
    right === "axe" &&
    left === "katana" &&
    (hair || !parts.includes("leather"))
  )
    return false;
  if (
    !right &&
    left &&
    (isLongCarry(left) || isVolleyPole(left)) &&
    !(
      leftPole &&
      (left === "spear" ||
        left === "weapon-a40f5c2bc7" ||
        (left === "trident" && parts.includes("kitsune-armor")))
    ) &&
    left !== "saber" &&
    !(body === "male" && left === "club")
  )
    return false;
  if (
    !left &&
    right &&
    isLongCarry(right) &&
    right !== "spear" &&
    !(body === "male" && right === "club")
  )
    return false;
  const scarfMount =
    katanaVolley &&
    body === "male" &&
    scarf &&
    ((right === "katana" &&
      hair?.profile === "hair-short" &&
      ((left === "sword" && parts.includes("shirt")) || (left === "whip" && plate))) ||
      (left === "katana" &&
        !right &&
        hair?.profile === "hairstyle-8ce97878bc" &&
        parts.includes("kitsune-armor")) ||
      (left === "katana" &&
        right === "fan" &&
        helmet === "hood-horned" &&
        skirt &&
        plate));
  if (scarf && !scarfMount) {
    if (parts.some((part) => jewellery.has(part))) return false;
    if (
      (right === "katana" || left === "katana") &&
      !(
        (right === "katana" && left === "dagger") ||
        (left === "katana" && right === "sword")
      )
    )
      return false;
  }
  // Check both grips against the helmet and sleeves once every slot is known.
  const coveredKatana =
    leather && helmet && !scarf && (left === "katana" || right === "katana");
  if (!volley && helmet === "hood-horned" && !coveredKatana && !openShoulders)
    return false;
  if (
    left === "katana" &&
    (right === "club" || right === "dagger") &&
    !(coveredKatana && skirt) &&
    !(right === "club" && tiedBack)
  )
    return false;
  if (body === "male") {
    if (
      helmet === "hood-horned" &&
      !scarfMount &&
      (!leather || (skirt && !coveredKatana))
    )
      return false;
  } else if (right === "dagger" && left === "katana") return false;
  else if (right === "bow" && left === "katana") {
    if (
      !archer ||
      !helmet ||
      shield ||
      (mirror && (helmet !== "helmet-horned" || !plate))
    )
      return false;
  } else if (
    left === "katana" &&
    ((raisedKatana && plate && skirt) || right === "spear")
  ) {
    if (
      !volley ||
      !skirt ||
      helmet !== "hood-horned" ||
      !parts.includes("belt") ||
      mirror ||
      crown ||
      !attachments?.some(({ profile }) => profile === "weapon-c8b41947d7")
    )
      return false;
    if (plate ? right || shield : !leather || !shield || parts.includes("armarmour"))
      return false;
  } else if (raisedKatana && left === "katana") {
    const crossover =
      parts.includes("kitsune-armor") &&
      right === "sword" &&
      !crown &&
      !parts.includes("armarmour") &&
      ((longGuard && !belted) ||
        attachments?.some(({ profile }) => profile === "shuriken"));
    if (shield || mirror || (plate ? right !== "sword" : right && !crossover))
      return false;
  } else {
    if (
      !coveredKatana &&
      ((right === "katana" && !shirtSheath) ||
        (left === "katana" && (leather || right === "fan" || right === "sword")))
    )
      return false;
    if (coveredKatana) {
      if (shield || mirror) return false;
    } else if (skirt) {
      if (!helmet) return false;
      if (helmet === "helmet-horned") {
        if (plate || left || right || shield || mirror) return false;
      } else if (plate) {
        if (shield || mirror || right || (left && left !== "dagger")) return false;
      } else if (left || (right && (right !== "sword" || shield || mirror)))
        return false;
    } else if (leather) {
      if (
        !volley ||
        hair?.profile !== "hair-short" ||
        left !== "sword" ||
        right ||
        shield ||
        !mirror ||
        !parts.includes("armarmour")
      )
        return false;
    } else if (helmet === "hood-horned" && (!plate || left || right)) return false;
  }
  if (right && left && !outerCoil && !fitsSheathPair(body, right, left, volley))
    return false;
  return motion === "combat" || belted;
};
