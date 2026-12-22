import { ItemSlots } from "@/drizzle/constants";
import fitted from "@/drizzle/data/characterModels/fitted.json";
import { anonymousSpriteAppearance } from "@/libs/characterSprites/anonymous";
import {
  foxEars,
  foxTailPants,
  foxTailShorts,
  foxTailSkirt,
  foxTails,
  longFoxEars,
  shortFoxEars,
} from "@/libs/rendering/world3d/foxEquipment";
import { acquireCharacterModelProfile } from "@/libs/rendering/world3d/modelProfile";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import { characterManifestReferenceValidator } from "@/validators/characterManifest";
import type { CharacterModelProfile } from "@/validators/characterModel";
import type { SpriteAppearance } from "@/validators/characterSprites";
import {
  facialHairStyleProfiles as facialHair,
  hairStyleProfiles,
} from "@/validators/register";

export { foxTailSkirt };
export const foxEarNape = (profile: string) => {
  if (profile === longFoxEars) return "high" as const;
  if (profile === shortFoxEars) return "standard" as const;
};
export const isFittedFoxTail = (profile: string) => foxTails.includes(profile);

// Keep the fitted hairline above collars. Complete outfits and replacement
// fringes still use their own manifests and palettes.
const collarStyles = new Map<string, CharacterManifestReference>();
for (const [id, entry] of Object.entries(fitted)) {
  if (entry.manifest.category !== "hair") continue;
  const shape =
    "aboveCollar" in entry
      ? entry.aboveCollar
      : "clearsCollars" in entry && entry.clearsCollars
        ? entry.manifest
        : undefined;
  if (shape) collarStyles.set(id, characterManifestReferenceValidator.parse(shape));
}
// A fitted surface can coexist with one more piece outside its contact area.
// Keep untested stacks and competing inner garments on the whole-outfit fallback.
const collars = ["plate", "kitsune-armor", "rugged-flak-jacket"];
const uniformShoes = ["shoes-eee79e3fc1", "shoes-731f9d5ace", "shoes-f30e45cd9d"];
const footwear = ["boots", "tabi", "footarmour", "legarmour"];
const hands = ["gloves", "ring"];
const arms = [...hands, "bracelet", "armarmour"];
const face = ["mask", "glasses", "piercing", "crown", ...foxEars];
const headwear = ["hood", "hood-horned", "helmet-horned", "wide-hat"];
export const hasFittedFringe = (profile: string) =>
  headwear.includes(profile) || foxEars.includes(profile);
const waist = ["sash", "skirt", ...foxTails];
const clearOfCollar = new Set([...footwear, ...arms, ...waist]);
// A crown or glasses sit above the drape. An earring can reach its folds,
// and the longer chain needs room below both the rim and the collar.
const clearOfDrape = new Set([...clearOfCollar, "crown", "glasses"]);
const clearOfJewelry = new Set([...clearOfDrape, "piercing"]);
const clearOfChain = new Set([...clearOfJewelry, "gem"]);
const clearOfScarf = new Set([...clearOfDrape, "gem"]);
const clearOfLowerPendant = new Set([...clearOfChain, "mask"]);
const drapeClearance = (profile: string, garment: string) => {
  if (garment === "hooded-cloak") return clearOfDrape;
  if (garment === "scarf" || profile === "scarf")
    return garment === "plate" ? clearOfDrape : clearOfScarf;
  if (garment === "plate") return clearOfJewelry;
  if (profile === "necklace" && (garment === "beads" || garment === "helmet-horned"))
    return clearOfLowerPendant;
  return clearOfChain;
};
const clearOfHeadOrnament = new Set([...clearOfCollar, "necklace", "beads"]);
const clearOfBrim = new Set([...clearOfCollar, "necklace"]);
const clearOfEars = new Set([...clearOfBrim, "hooded-cloak"]);
const clearOfCrown = new Set([...clearOfHeadOrnament, "scarf"]);
const clearOfCloak = new Set([...footwear, ...arms, "crown", "glasses"]);
const clearOfWaist = new Set([...footwear, ...arms, ...face, ...headwear]);
const clearOfSleeves = new Set([...footwear, ...face, ...headwear, ...waist]);
const clearOfChest = new Set([...footwear, ...hands, ...face]);
// Short neckwear clears the waist and forearms. Full robes cover the
// neckline, and a plate pushes pendants out over the sash.
const neckwear = ["beads", "necklace", "scarf"];
const clearOfBelt = new Set([...clearOfWaist, ...neckwear]);
const clearOfCuffs = new Set([...clearOfSleeves, ...neckwear]);
const clearOfHands = new Set([
  ...clearOfCuffs,
  ...arms,
  "plate",
  "robe",
  "kitsune-armor",
  "rugged-flak-jacket",
  "hooded-cloak",
]);
const fitClearance = new Map([
  ["crown", clearOfCrown],
  ["piercing", clearOfHeadOrnament],
  ["helmet-horned", clearOfCollar],
  ["hood", clearOfCollar],
  ["hood-horned", clearOfCollar],
  ["hooded-cloak", clearOfCloak],
  ["plate", clearOfChest],
  ["robe", clearOfWaist],
  ["skirt", clearOfBelt],
  ["sash", clearOfBelt],
  ["armarmour", clearOfCuffs],
  ["bracelet", clearOfCuffs],
  ["ring", clearOfHands],
]);

const layerClearance = (profile: string, inner: string) => {
  if (profile === "crown" && foxEars.includes(inner)) return clearOfEars;
  if ((profile === "crown" || profile === "piercing") && inner === "wide-hat")
    return clearOfBrim;
  if (inner === "robe") {
    if (profile === "sash") return clearOfWaist;
    if (profile === "armarmour" || profile === "bracelet") return clearOfSleeves;
  }
  if (profile === "sash" && inner === "plate") return clearOfWaist;
  if (profile === "armarmour" && inner === "rugged-flak-jacket") return clearOfSleeves;
  return fitClearance.get(profile);
};

// A close fit can depend on all three visible pieces. Keep exceptions
// independent of equip order and specific to the tested garment shapes.
const layerKey = (a: string, b: string, c: string) => [a, b, c].sort().join("/");
const layeredFits = new Set<string>();
const allowThirdLayer = (a: string, b: string, others: readonly string[]) => {
  for (const c of others) layeredFits.add(layerKey(a, b, c));
};
// Keep fitted cuffs, footwear and jewelry when the waist or jacket is clear.
for (const garment of ["belt", "leather"]) {
  allowThirdLayer(garment, "gloves", ["ring"]);
  allowThirdLayer(garment, "legarmour", ["tabi", "footarmour", "boots"]);
}
// These accessories share the same clearance across all fitted waistbands.
const beltAccessories = [
  ...footwear,
  ...hands,
  "headband",
  "crown",
  "mask",
  "piercing",
  "glasses",
  ...neckwear,
];
const beltCuts = new Map<string, "robe" | "skirt" | "jacket" | "plate">([
  ["skirt", "skirt"],
  ["robe", "robe"],
  ["kitsune-armor", "plate"],
  ["rugged-flak-jacket", "jacket"],
  ["plate", "plate"],
]);

// Fit the belt to the outer waistband first, then the top under a chest panel.
// Map priority keeps the choice independent of dressing order.
export const beltCutFor = (layers: SpriteAppearance["layers"]) => {
  for (const [profile, cut] of beltCuts) {
    const layer = layers.find((piece) => piece.profile === profile);
    if (layer) return { layer, cut };
  }
};
for (const top of beltCuts.keys()) allowThirdLayer("belt", top, beltAccessories);
allowThirdLayer("leather", "skirt", [
  "belt",
  "sash",
  "armarmour",
  "boots",
  "bracelet",
  "footarmour",
  "gloves",
  "tabi",
]);
allowThirdLayer("belt", "skirt", [
  "plate",
  "robe",
  "rugged-flak-jacket",
  "armarmour",
  "bracelet",
  "kitsune-armor",
  "hooded-cloak",
]);
allowThirdLayer("belt", "robe", ["armarmour", "bracelet", "hooded-cloak"]);
allowThirdLayer("belt", "plate", [
  "armarmour",
  "bracelet",
  "hooded-cloak",
  "kitsune-armor",
  "robe",
  "rugged-flak-jacket",
]);
allowThirdLayer("belt", "armarmour", [
  "bracelet",
  "kitsune-armor",
  "rugged-flak-jacket",
]);
allowThirdLayer("belt", "bracelet", ["kitsune-armor", "rugged-flak-jacket"]);
allowThirdLayer("belt", "hooded-cloak", ["kitsune-armor", "rugged-flak-jacket"]);
allowThirdLayer("belt", "leather", ["armarmour", "bracelet"]);
allowThirdLayer("belt", "necklace", ["beads", "scarf"]);
allowThirdLayer("leather", "headband", ["crown"]);
allowThirdLayer("belt", "headband", ["crown"]);
allowThirdLayer("leather", "armarmour", ["headband", "ring", "gloves", "bracelet"]);
allowThirdLayer("leather", "hooded-cloak", [
  ...arms,
  ...footwear,
  "crown",
  "mask",
  "piercing",
  "glasses",
  "headband",
  "skirt",
  "belt",
  "sash",
  "necklace",
  "scarf",
]);
allowThirdLayer("leather", "plate", [
  "necklace",
  ...arms,
  ...footwear,
  "crown",
  "mask",
  "piercing",
  "glasses",
  "headband",
  "skirt",
  "belt",
  "sash",
  "scarf",
]);
allowThirdLayer("leather", "sash", [
  ...arms,
  ...footwear,
  "crown",
  "mask",
  "piercing",
  "glasses",
  "headband",
  ...neckwear,
]);
allowThirdLayer("leather", "scarf", [
  ...arms,
  ...footwear,
  "crown",
  "mask",
  "piercing",
  "glasses",
  "headband",
  "belt",
  "skirt",
  "necklace",
]);
allowThirdLayer("leather", "beads", [
  "necklace",
  "scarf",
  ...arms,
  ...footwear,
  "crown",
  "glasses",
  "mask",
  "piercing",
  "skirt",
  "headband",
  "belt",
]);
allowThirdLayer("leather", "skirt", [
  "ring",
  "legarmour",
  "crown",
  "glasses",
  "mask",
  "piercing",
  "necklace",
  "headband",
]);
allowThirdLayer("leather", "bracelet", ["headband", "ring", "gloves"]);
allowThirdLayer("belt", "hooded-cloak", [
  ...arms,
  ...neckwear,
  "boots",
  "tabi",
  "footarmour",
  "mask",
  "piercing",
]);
allowThirdLayer("helmet-horned", "scarf", [
  "beads",
  "crown",
  "gem",
  "hooded-cloak",
  "mask",
  "necklace",
  ...collars,
]);
allowThirdLayer("helmet-horned", "crown", ["gem", "hooded-cloak", "robe", ...collars]);
allowThirdLayer("helmet-horned", "mask", ["beads", "robe", "hooded-cloak", ...collars]);
allowThirdLayer("helmet-horned", "gem", ["hooded-cloak", "plate", "robe"]);
allowThirdLayer("helmet-horned", "plate", ["robe", "rugged-flak-jacket"]);
for (const hood of ["hood", "hood-horned"]) {
  allowThirdLayer(hood, "crown", ["gem", "hooded-cloak", "robe", ...collars]);
  allowThirdLayer(hood, "mask", [...neckwear, ...collars]);
  allowThirdLayer(hood, "gem", ["plate"]);
  allowThirdLayer(hood, "hooded-cloak", ["rugged-flak-jacket", "kitsune-armor"]);
  allowThirdLayer(hood, "plate", ["robe", "rugged-flak-jacket"]);
  allowThirdLayer(hood, "robe", ["scarf"]);
}
for (const top of ["rugged-flak-jacket", "kitsune-armor"]) {
  allowThirdLayer(top, "gem", ["helmet-horned", "hood", "hood-horned", "sash"]);
}
allowThirdLayer("rugged-flak-jacket", "bracelet", ["gem", "ring"]);
allowThirdLayer("rugged-flak-jacket", "gem", ["armarmour", "plate"]);
allowThirdLayer("rugged-flak-jacket", "armarmour", ["necklace", "scarf"]);
allowThirdLayer("kitsune-armor", "plate", [
  "gem",
  "helmet-horned",
  "hood",
  "hood-horned",
  "scarf",
  "skirt",
]);
allowThirdLayer("armarmour", "ring", [
  "bracelet",
  "plate",
  "robe",
  "rugged-flak-jacket",
]);
allowThirdLayer("armarmour", "bracelet", ["gem"]);
allowThirdLayer("plate", "gem", [
  "armarmour",
  "scarf",
  "sash",
  "beads",
  "bracelet",
  "robe",
  "necklace",
]);
allowThirdLayer("plate", "wide-hat", ["kitsune-armor"]);
allowThirdLayer("mask", "necklace", collars);
allowThirdLayer("gloves", "ring", ["gem"]);
allowThirdLayer("sash", "skirt", ["gem"]);
allowThirdLayer("armarmour", "gloves", ["plate", "robe", "rugged-flak-jacket"]);
allowThirdLayer("plate", "skirt", ["hooded-cloak", "robe", "rugged-flak-jacket"]);
allowThirdLayer("rugged-flak-jacket", "skirt", ["hooded-cloak"]);
for (const jewel of ["beads", "necklace"]) {
  allowThirdLayer(jewel, "robe", ["armarmour", "sash"]);
}
for (const accessory of ["piercing", "crown"]) {
  allowThirdLayer(accessory, "wide-hat", ["beads", "gem", "robe", ...collars]);
}
allowThirdLayer("crown", "wide-hat", ["hooded-cloak"]);
allowThirdLayer("robe", "gem", ["sash", "armarmour"]);
allowThirdLayer("bracelet", "ring", ["plate"]);
allowThirdLayer("gem", "piercing", ["helmet-horned", "hood", "hood-horned"]);
allowThirdLayer("plate", "sash", [
  "kitsune-armor",
  "beads",
  "hooded-cloak",
  "robe",
  "scarf",
  ...foxTails,
]);
allowThirdLayer("hooded-cloak", "necklace", [
  ...foxEars,
  ...foxTails,
  "mask",
  "piercing",
  "gem",
  "wide-hat",
]);
allowThirdLayer("hooded-cloak", "gem", [...foxTails, ...foxEars, "scarf"]);
allowThirdLayer("hooded-cloak", "sash", [
  "rugged-flak-jacket",
  "kitsune-armor",
  "robe",
  "skirt",
  ...foxTails,
  ...foxEars,
]);
allowThirdLayer("hooded-cloak", "beads", ["gem", "piercing"]);
allowThirdLayer("helmet-horned", "hooded-cloak", ["kitsune-armor", "robe"]);
allowThirdLayer("helmet-horned", "robe", ["scarf"]);
allowThirdLayer("robe", "necklace", ["helmet-horned", "hood", "hood-horned"]);
allowThirdLayer("wide-hat", "scarf", ["piercing"]);
allowThirdLayer("hooded-cloak", "kitsune-armor", ["scarf"]);
allowThirdLayer("crown", "gem", foxEars);
allowThirdLayer("beads", "necklace", [...foxEars, "wide-hat", "robe", "scarf"]);
for (const ears of foxEars)
  allowThirdLayer(ears, "crown", ["robe", "beads", ...collars]);
// Longer locks reach the pendant on the jacket and the kitsune chest piece.
allowThirdLayer("necklace", "plate", foxEars);
allowThirdLayer(shortFoxEars, "beads", collars);
allowThirdLayer(shortFoxEars, "necklace", ["kitsune-armor", "rugged-flak-jacket"]);
allowThirdLayer("kitsune-armor", "skirt", foxTails);

for (const tail of foxTails) {
  allowThirdLayer(tail, "plate", ["skirt", "kitsune-armor", "rugged-flak-jacket"]);
  allowThirdLayer(tail, "robe", [
    "skirt",
    "sash",
    "gem",
    "necklace",
    "beads",
    "scarf",
    "plate",
  ]);
  allowThirdLayer(tail, "skirt", ["gem", "rugged-flak-jacket"]);
  allowThirdLayer(tail, "hooded-cloak", [
    "scarf",
    "mask",
    "piercing",
    "hood",
    "hood-horned",
    "wide-hat",
    "helmet-horned",
    "beads",
  ]);
  allowThirdLayer(tail, "sash", ["kitsune-armor"]);
}
allowThirdLayer("rugged-flak-jacket", "sash", foxTails);

export const waistAccessoryFor = (layers: SpriteAppearance["layers"]) => {
  const has = (id: string) => layers.some(({ profile }) => profile === id);
  if (
    has("gem") &&
    (has("robe") || has("skirt")) &&
    layers.some(({ profile }) => isFittedFoxTail(profile))
  )
    return "gem" as const;
  if (!has("sash")) return;
  if (has("beads") && has("plate")) return "beads" as const;
  if (has(foxTailPants) && has("rugged-flak-jacket")) return "sash" as const;
};

// When two garments require different cuts, the outer silhouette determines
// the drape. The jacket pockets also need a lower sash under a plate.
const jewelryCollars = [...collars, "hooded-cloak"];
export const hasJewelryCollar = (profile: string) => jewelryCollars.includes(profile);

// The ends of a chest strand tuck into the collar below moving headwear.
const beadEnds = new Map<string, number>();
for (const collar of jewelryCollars) {
  const jacket = collar === "rugged-flak-jacket";
  const cloak = collar === "hooded-cloak";
  beadEnds.set(layerKey("beads", collar, "mask"), jacket ? 1 : 2);
  beadEnds.set(layerKey("beads", collar, "wide-hat"), jacket ? 1 : cloak ? 2 : 3);
  beadEnds.set(layerKey("beads", collar, longFoxEars), jacket || cloak ? 3 : 4);
}
for (const key of beadEnds.keys()) layeredFits.add(key);

export const coveredBeadEnds = (layers: SpriteAppearance["layers"]) => {
  if (
    layers.some(({ profile }) => profile === "robe") &&
    layers.some(({ profile }) => profile === "hood" || profile === "hood-horned")
  )
    return 5;
  const collar = layers.find(({ profile }) => hasJewelryCollar(profile));
  if (!collar) {
    if (layers.some(({ profile }) => profile === "scarf")) return "scarf" as const;
    return;
  }
  for (const { profile } of layers) {
    const count = beadEnds.get(layerKey("beads", collar.profile, profile));
    if (count) return count;
  }
};

const drapeOver = new Map<string, string>();
for (const top of ["robe", "kitsune-armor", "rugged-flak-jacket"]) {
  allowThirdLayer(top, "plate", ["armarmour", "bracelet"]);
}
allowThirdLayer("armarmour", "bracelet", [...collars, "robe", "gloves"]);
allowThirdLayer("gloves", "bracelet", ["plate", "rugged-flak-jacket"]);
allowThirdLayer("rugged-flak-jacket", "armarmour", ["beads"]);
allowThirdLayer("robe", "beads", [
  "helmet-horned",
  "hood",
  "hood-horned",
  "plate",
  "scarf",
]);
allowThirdLayer("wide-hat", "plate", ["robe", "rugged-flak-jacket"]);
drapeOver.set(layerKey("armarmour", "plate", "robe"), "robe");
drapeOver.set(layerKey("bracelet", "plate", "armarmour"), "plate");
drapeOver.set(
  layerKey("bracelet", "plate", "rugged-flak-jacket"),
  "rugged-flak-jacket",
);
// A skirt sits below the sash. Keep the sash cut for the outer top.
for (const top of [...collars, "robe"])
  drapeOver.set(layerKey("skirt", "sash", top), top);
for (const top of [...collars, "robe"])
  drapeOver.set(layerKey("beads", "hooded-cloak", top), "hooded-cloak");
drapeOver.set(layerKey("beads", "scarf", "leather"), "leather");
for (const jewelry of ["beads", "necklace"]) {
  for (const garment of jewelryCollars)
    for (const headwear of ["helmet-horned", "hood", "hood-horned"])
      drapeOver.set(layerKey(jewelry, headwear, garment), garment);
  drapeOver.set(layerKey(jewelry, "kitsune-armor", "plate"), "kitsune-armor");
}
drapeOver.set(layerKey("plate", "rugged-flak-jacket", "sash"), "rugged-flak-jacket");
drapeOver.set(layerKey("bracelet", "plate", "leather"), "leather");
drapeOver.set(layerKey("beads", "plate", "rugged-flak-jacket"), "rugged-flak-jacket");

// A tucked scarf and a lowered scarf expose the same jewelry anchors.
const scarfHeadwear = [...foxEars, "hood", "hood-horned", "wide-hat"];
const tuckedScarf = characterManifestReferenceValidator.parse(
  fitted.scarf.withHeadwear,
);
const scarfJewelry = new Map([
  ["necklace", characterManifestReferenceValidator.parse(fitted.necklace.withLowScarf)],
  ["beads", characterManifestReferenceValidator.parse(fitted.beads.withLowScarf)],
]);

for (const jewel of scarfJewelry.keys()) allowThirdLayer("scarf", jewel, scarfHeadwear);

// A high collar lifts the scarf above the chest. Attach the jewelry to
// its front fold so it stays clear of the outer garment.
const highScarfJewelry = new Map([
  [
    "necklace",
    characterManifestReferenceValidator.parse(fitted.necklace.withHighScarf),
  ],
  ["beads", characterManifestReferenceValidator.parse(fitted.beads.withHighScarf)],
]);
for (const jewel of highScarfJewelry.keys())
  allowThirdLayer("scarf", jewel, [...collars, "hooded-cloak"]);

// A high collar holds the scarf ends under the neckline. The shorter front
// fold clears the mask, hanging earrings and the sides of the headwear.
const scarfAccessories = [...foxEars, "mask", "piercing", "wide-hat"];
const scarfTops = ["plate", "kitsune-armor", "rugged-flak-jacket"];
// Keep the full wrap outside the hood. The cloak folds below both layers.
for (const hood of ["hood", "hood-horned"])
  drapeOver.set(layerKey("scarf", "hooded-cloak", hood), hood);
for (const top of scarfTops) {
  allowThirdLayer("scarf", top, scarfAccessories);
  for (const hood of ["hood", "hood-horned"])
    drapeOver.set(layerKey("scarf", top, hood), top);
}
allowThirdLayer("scarf", "hooded-cloak", scarfAccessories);
allowThirdLayer("scarf", "robe", ["armarmour", "sash", "necklace", "hooded-cloak"]);
allowThirdLayer("scarf", "plate", ["robe", "rugged-flak-jacket"]);
// Fold the hood below headwear and pull the side panels behind the wrists.
const mantleFits = new Map<string, readonly string[]>();
const allowMantle = (outer: string, accessories: readonly string[]) => {
  allowThirdLayer("hooded-cloak", outer, accessories);
  mantleFits.set(outer, accessories);
};
allowMantle(shortFoxEars, ["beads"]);
allowMantle("helmet-horned", ["piercing"]);
allowMantle("plate", [
  "wide-hat",
  "armarmour",
  "beads",
  "bracelet",
  "gem",
  "helmet-horned",
  "kitsune-armor",
]);
allowMantle("armarmour", ["bracelet"]);
allowMantle("beads", ["kitsune-armor"]);
allowMantle("robe", ["armarmour", "beads", "plate"]);
allowMantle("rugged-flak-jacket", [
  "wide-hat",
  "armarmour",
  "beads",
  "bracelet",
  "gem",
  "helmet-horned",
  "scarf",
]);

export const fitsMantle = (layers: SpriteAppearance["layers"]) =>
  layers.some(({ profile }) => {
    const accessories = mantleFits.get(profile);
    return accessories && layers.some((other) => accessories.includes(other.profile));
  });

allowThirdLayer("hooded-cloak", "plate", [
  "hood",
  "hood-horned",
  "scarf",
  "rugged-flak-jacket",
]);

allowThirdLayer("scarf", "crown", [...foxEars, "wide-hat"]);

// The wider shoulder shell leaves room for the front clasp when the rim folds down.
const rolledCollars = [...foxEars, "rugged-flak-jacket", "plate"];
const rolledHeadwear = ["hood", "hood-horned", "wide-hat"];
allowThirdLayer("hooded-cloak", "mask", rolledCollars);
allowThirdLayer("hooded-cloak", "piercing", [...rolledCollars, ...rolledHeadwear]);

export const rollsCloakRim = (layers: SpriteAppearance["layers"]) =>
  (layers.some(({ profile }) => profile === "mask" || profile === "piercing") &&
    layers.some(({ profile }) => rolledCollars.includes(profile))) ||
  (layers.some(({ profile }) => profile === "piercing") &&
    layers.some(({ profile }) => rolledHeadwear.includes(profile)));

type Layer = SpriteAppearance["layers"][number];
// A pendant on a beaded strand uses the bottom bead as its attachment point.
// Each neckline changes that point, even when the torso rig is unchanged.
const outerPendant = characterManifestReferenceValidator.parse(
  fitted.necklace.onPlateBeads,
);
const beadedPendants = new Map([
  ["plate", outerPendant],
  [
    "hooded-cloak",
    characterManifestReferenceValidator.parse(fitted.necklace.onCloakBeads),
  ],
  [
    "kitsune-armor",
    characterManifestReferenceValidator.parse(fitted.necklace.onKitsuneBeads),
  ],
  [
    "rugged-flak-jacket",
    characterManifestReferenceValidator.parse(fitted.necklace.onJacketBeads),
  ],
]);
const strandPendant = characterManifestReferenceValidator.parse(
  fitted.necklace.onLowerBeads,
);
for (const hood of ["hood", "hood-horned", "helmet-horned"])
  beadedPendants.set(hood, strandPendant);
allowThirdLayer("beads", "necklace", [...beadedPendants.keys()]);

// A three-piece fit can replace one specific outer mesh. Keep its cut
// independent of which of the two supporting layers is equipped first.
const outerCuts = new Map<
  string,
  { profile: string; shape: CharacterManifestReference }
>();
const fitOuter = (
  profile: string,
  garment: string,
  companions: readonly string[],
  reference: unknown,
) => {
  const shape = characterManifestReferenceValidator.parse(reference);
  for (const companion of companions) {
    const key = layerKey(profile, garment, companion);
    outerCuts.set(key, { profile, shape });
    layeredFits.add(key);
  }
};

// Short chains attach to two studs on the outer garment. The stud spacing
// and depth depend on the surface beneath them, including the plate cut.
fitOuter(
  "necklace",
  "plate",
  ["hooded-cloak", "wide-hat", "sash"],
  fitted.necklace.pinnedToPlate,
);
const pendantAccessories = [longFoxEars, "hooded-cloak", "wide-hat"];
fitOuter(
  "necklace",
  "kitsune-armor",
  pendantAccessories,
  fitted.necklace.pinnedToKitsune,
);
fitOuter(
  "necklace",
  "rugged-flak-jacket",
  pendantAccessories,
  fitted.necklace.pinnedToJacket,
);
fitOuter("necklace", "robe", ["hooded-cloak"], fitted.necklace.pinnedToCloak);
fitOuter("necklace", "plate", ["robe"], fitted.necklace.pinnedToPlatedRobe);
fitOuter(
  "necklace",
  "plate",
  ["rugged-flak-jacket"],
  fitted.necklace.pinnedToPlatedJacket,
);

const tiedFoxEars = characterManifestReferenceValidator.parse(
  fitted[longFoxEars].withRaisedCloak,
);
const splitCloak = characterManifestReferenceValidator.parse(
  fitted["hooded-cloak"].splitMantle,
);

// Mount the drops on the headwear rim above the raised neckline.
const earringCollars = [...collars, "robe", "scarf"];
for (const hood of ["hood", "hood-horned"]) {
  fitOuter("piercing", hood, earringCollars, fitted.piercing.onHood);
}
fitOuter("piercing", "helmet-horned", earringCollars, fitted.piercing.onHelmet);

const layerShape = (
  layers: SpriteAppearance["layers"],
  outer: Layer,
  inner: Layer,
  shapes: ReadonlyMap<string, CharacterManifestReference>,
  base: ReadonlySet<string>,
  clear: ReadonlySet<string> | undefined,
  independent?: ReadonlySet<string>,
) => {
  let shape = shapes.get(inner.profile);
  let extra = false;
  for (const layer of layers) {
    if (
      layer.slot === "head" ||
      layer.slot === "beard" ||
      layer === outer ||
      layer === inner ||
      independent?.has(layer.profile) ||
      base.has(layer.profile)
    )
      continue;
    if (extra || layer.profile === outer.profile) return;
    extra = true;
    // A fitted forehead band leaves the pair's existing cut unchanged.
    if (
      layer.profile === "headband" &&
      (neckwear.includes(outer.profile) || clearsBand(outer.profile, inner.profile))
    )
      continue;
    if (
      inner.profile === "scarf" &&
      scarfJewelry.has(outer.profile) &&
      (layer.profile === "mask" || layer.profile === "piercing")
    ) {
      shape = scarfJewelry.get(outer.profile);
      continue;
    }
    if (
      outer.profile === "necklace" &&
      (inner.profile === "beads" || layer.profile === "beads")
    ) {
      const pendant = beadedPendants.get(
        inner.profile === "beads" ? layer.profile : inner.profile,
      );
      if (pendant) {
        shape = pendant;
        continue;
      }
    }
    const clasp = highScarfJewelry.get(outer.profile);
    if (
      clasp &&
      ((inner.profile === "scarf" &&
        garmentScarves.get(layer.profile) === collarScarf) ||
        (layer.profile === "scarf" &&
          garmentScarves.get(inner.profile) === collarScarf))
    ) {
      shape = clasp;
      continue;
    }
    const key = layerKey(outer.profile, inner.profile, layer.profile);
    const cut = outerCuts.get(key);
    if (cut?.profile === outer.profile) {
      shape = cut.shape;
      continue;
    }
    const alternative = shapes.get(layer.profile);
    if (!alternative && clear?.has(layer.profile)) continue;
    const preferred = drapeOver.get(key);
    if (!preferred && !layeredFits.has(key)) return;
    if (alternative && alternative.sha256 !== shape?.sha256) {
      if (!preferred) return;
      shape = shapes.get(preferred);
      if (!shape) return;
    }
  }
  return shape;
};

// The fan outfit has glass panels on the robe and a shorter sash that clears them.
const echoFits = new Map([
  [
    "ceremonial-wrap",
    characterManifestReferenceValidator.parse(fitted["ceremonial-wrap"].withEchoFan),
  ],
  ["sash", characterManifestReferenceValidator.parse(fitted.sash.withEchoFan)],
]);

// These fitted handles and stowed variants retain the canonical hand axes.
// Other custom hand meshes are already in the fitted frame.
const retainedHandSockets = new Set([
  "serpent-broadsword",
  "patrol-leaf-spear",
  "sword",
  "katana",
  "whip",
  "sickle",
]);
export const usesCanonicalHands = (profile: string) => {
  const fit = fittings.get(profile);
  return (
    !!fit && (fit.source === fit.manifest.sha256 || retainedHandSockets.has(profile))
  );
};

const fittings = new Map(
  Object.entries(fitted).map(([id, entry]) => [
    id,
    {
      source: entry.source,
      artwork: "artwork" in entry ? entry.artwork : undefined,
      defaultColor: "defaultColor" in entry ? entry.defaultColor : undefined,
      manifest: characterManifestReferenceValidator.parse(entry.manifest),
    },
  ]),
);

// Layered locks extend past the temples and nape into the headgear and collar area.
const layeredHair = new Map<string, CharacterManifestReference>();
const starterHair = new Map<string, CharacterManifestReference>();
for (const [id, entry] of Object.entries(fitted)) {
  if (entry.manifest.category !== "hair") continue;
  // Loose ends follow the torso when the shirt leaves the nape exposed.
  if ("withStarterShirt" in entry) {
    starterHair.set(
      id,
      characterManifestReferenceValidator.parse(entry.withStarterShirt),
    );
  }
  if ("withRaisedCollar" in entry) {
    layeredHair.set(
      id,
      characterManifestReferenceValidator.parse(entry.withRaisedCollar),
    );
  }
}
const bareHeads = new Map<string, CharacterManifestReference>();
for (const [id, entry] of Object.entries(fitted)) {
  if ("withoutHair" in entry)
    bareHeads.set(id, characterManifestReferenceValidator.parse(entry.withoutHair));
}
const openCollarBeards = new Map<string, CharacterManifestReference>();
for (const [id, entry] of Object.entries(fitted)) {
  if (entry.manifest.category !== "beard") continue;
  const shape = "withOpenCollar" in entry ? entry.withOpenCollar : entry.manifest;
  openCollarBeards.set(id, characterManifestReferenceValidator.parse(shape));
}
const tiedPonytail = characterManifestReferenceValidator.parse(
  fitted["hair-ponytail"].withFoldedCloak,
);
const lowRimCloak = characterManifestReferenceValidator.parse(
  fitted["hooded-cloak"].withLowRim,
);
const raisedCloak = characterManifestReferenceValidator.parse(
  fitted["hooded-cloak"].aboveShoulders,
);
const foldedCloak = characterManifestReferenceValidator.parse(
  fitted["hooded-cloak"].withLayeredHair,
);

// Tails and skirts need a split back. The raised collar also leaves room
// for the tied hair supplied by the ears when it replaces the base hairstyle.
const cloakTops = [...collars, "robe"];
for (const ears of foxEars) {
  fitOuter("hooded-cloak", ears, cloakTops, raisedCloak);
  fitOuter("hooded-cloak", ears, ["skirt"], splitCloak);
}
for (const tail of foxTails) {
  fitOuter("hooded-cloak", tail, [...cloakTops, "skirt", ...foxEars], splitCloak);
}

// Each outer piece has a shape for the layer it touches. These fits are valid
// on the starter body with exactly one matching layer underneath.
const pairedFits = new Map<string, Map<string, CharacterManifestReference>>();
const fitOver = (outer: string, reference: unknown, ...inner: string[]) => {
  const shapes = pairedFits.get(outer) ?? new Map<string, CharacterManifestReference>();
  const shape = characterManifestReferenceValidator.parse(reference);
  for (const id of inner) shapes.set(id, shape);
  pairedFits.set(outer, shapes);
};
// These shells leave different amounts of room above the shoulders.
export const hoodFoldFor = (
  reference?: CharacterManifestReference,
): "shoulders" | "tail" | "low" | undefined => {
  if (reference?.sha256 === lowRimCloak.sha256) return "low";
  if (
    reference?.sha256 === splitCloak.sha256 ||
    reference?.sha256 === fitted["hooded-cloak"].aboveShoulders.sha256
  )
    return "shoulders";
  if (reference?.sha256 === fitted["hooded-cloak"].withFoxTail.sha256) return "tail";
};

const raisedHoodCuts = new Set([
  "hairstyle-f445bebee2",
  "hairstyle-500b97d6dc",
  "hair-long",
  ...starterHair.keys(),
  "hair-messy",
  "hair-parted",
  "hair-tied",
  "hair-wavy",
  "hairstyle-8ce97878bc",
  "hairstyle-f2ef8f82b3",
  "hair-braid",
  "hair-ponytail",
  "hair-topknot",
  "hairstyle-17b4801af2",
  "hairstyle-1cfcf00a94",
  "hairstyle-88aa5bb834",
  "hairstyle-9ccd189326",
  "hairstyle-d76aa40f87",
  "hairstyle-fc1d81d2e1",
]);

export const raisedHoodFit = (
  profile: string,
  fold: ReturnType<typeof hoodFoldFor>,
  crowned: boolean,
) => {
  if (fold === "low") {
    // This cloak already has a lowered front rim. Only the longer locks need a lift at the back.
    return profile === lowPonytail ||
      profile === "hair-flowing" ||
      profile === "hairstyle-0f0698794a"
      ? ("standard" as const)
      : undefined;
  }
  if (fold !== "shoulders" || !raisedHoodCuts.has(profile)) return;
  if (crowned && profile === lowPonytail) return "gathered" as const;
  if (profile === "hair-ponytail" || profile === "hair-topknot") return "high" as const;
  if (profile === "hair-braid" || profile === "hairstyle-88aa5bb834")
    return "braided" as const;
  return "standard" as const;
};

/** These hoods sit higher over rigid collars, narrowing the opening under the jaw. */
export const wearsRaisedHood = (layers: readonly Layer[]) =>
  layers.some(({ profile }) => raisedHoods.has(profile)) &&
  layers.some(({ profile }) => collars.includes(profile));

const raisedHoods = new Map<string, CharacterManifestReference>();
for (const hood of ["hood", "hood-horned"] as const) {
  const shape = characterManifestReferenceValidator.parse(fitted[hood].aboveCollar);
  raisedHoods.set(hood, shape);
  fitOver(hood, shape, ...collars);
}
fitOver(
  "helmet-horned",
  fitted["helmet-horned"].aboveCollar,
  ...collars,
  "hooded-cloak",
  "robe",
  "scarf",
);
fitOver("hooded-cloak", fitted["hooded-cloak"].withFoxTail, ...foxTails);
fitOver("robe", fitted.robe.withFoxTail, ...foxTails);
fitOver("skirt", fitted.skirt.withFoxTail, ...foxTails);
fitOver("hooded-cloak", foldedCloak, ...foxEars);
fitOver("crown", fitted.crown.withFoxEars, ...foxEars);
for (const id of ["crown", "piercing"] as const) {
  fitOver(id, fitted[id].withHood, "hood", "hood-horned");
  fitOver(id, fitted[id].withWideHat, "wide-hat");
  fitOver(id, fitted[id].withHelmet, "helmet-horned");
}
// The sleeveless plate leaves the underlying garment in charge of body coverage.
fitOver("plate", fitted.plate.overKitsune, "kitsune-armor");
fitOver("plate", fitted.plate.overRobe, "robe");
fitOver("plate", fitted.plate.overJacket, "rugged-flak-jacket", "leather");
fitOver(
  "hooded-cloak",
  fitted["hooded-cloak"].aboveShoulders,
  "leather",
  "plate",
  "rugged-flak-jacket",
);
const jacketSash = characterManifestReferenceValidator.parse(fitted.sash.overArmor);
fitOver("sash", jacketSash, "plate", "kitsune-armor", "robe");
fitOver("sash", fitted.sash.overSkirt, "skirt");
fitOver("sash", fitted.sash.underPockets, "rugged-flak-jacket");
fitOver(
  "armarmour",
  fitted.armarmour.overSleeves,
  "leather",
  "plate",
  "rugged-flak-jacket",
);
fitOver("armarmour", fitted.armarmour.overRobe, "robe");
fitOver("bracelet", fitted.bracelet.overPlate, "plate");
fitOver(
  "bracelet",
  fitted.bracelet.overCuff,
  "leather",
  "armarmour",
  "rugged-flak-jacket",
);
fitOver("ring", fitted.ring.overGlove, "gloves");

const highScarf = characterManifestReferenceValidator.parse(
  fitted.scarf.withLayeredHair,
);
const lowScarf = characterManifestReferenceValidator.parse(
  fitted.scarf.withFaceAccessory,
);
const tuckedHairLayers = new Set([
  "leather",
  "glasses",
  "mask",
  "piercing",
  "gem",
  "hooded-cloak",
  "scarf",
  "robe",
  "kitsune-armor",
  "plate",
  "rugged-flak-jacket",
  "beads",
]);
const longHoodHair = characterManifestReferenceValidator.parse(
  fitted["hair-long"].withFoldedHood,
);
export const needsCollarTuck = (profile: string) =>
  starterHair.has(profile) || profile === "hair-long";
const openCollarHair = ["hair-long", "hair-low-spikes", ...starterHair.keys()];
const starterLayers = new Set([
  ...collarStyles.keys(),
  ...openCollarHair,
  ...layeredHair.keys(),
  "hair-ponytail",
  "body",
  "hair-short",
  "shirt",
  "pants",
  "sandals",
]);

/** Only these cuts have a fitted temple and nape contour. */
export const hasFittedHairline = (id: string) =>
  collarStyles.has(id) ||
  openCollarHair.includes(id) ||
  layeredHair.has(id) ||
  id === "hair-ponytail";

// Tuck the ends under long locks and high ties so the ribbons cannot cross the hair.
const tuckedWrap = characterManifestReferenceValidator.parse(fitted.bandana.tucked);
const tuckedWrapHair = new Set<string>([
  hairStyleProfiles["Long Hair"],
  hairStyleProfiles["Flowing Hair"],
  hairStyleProfiles["Messy Hair"],
  hairStyleProfiles.Ponytail,
  hairStyleProfiles.Topknot,
  hairStyleProfiles["Braided Hair"],
  hairStyleProfiles["Tied Hair"],
  hairStyleProfiles["Straight Long Hair"],
  hairStyleProfiles["Twin Braids"],
  hairStyleProfiles["Low Ponytail"],
  hairStyleProfiles["Afro Hair"],
  hairStyleProfiles["Loose Locs"],
  hairStyleProfiles["Long Braids"],
  hairStyleProfiles["High Long Ponytail"],
  hairStyleProfiles["Waist Length Hair"],
  hairStyleProfiles["Slicked Long Hair"],
]);
const wrapHair = new Set<string>([
  hairStyleProfiles["Windswept Hair"],
  hairStyleProfiles["Short Hair"],
  hairStyleProfiles["Bob Hair"],
  hairStyleProfiles["Pixie Hair"],
  hairStyleProfiles["Parted Hair"],
  hairStyleProfiles["Wavy Hair"],
  hairStyleProfiles["Cowlick Hair"],
  hairStyleProfiles["High Curls"],
  hairStyleProfiles["Swept Undercut"],
  hairStyleProfiles["Loc Bun"],
  hairStyleProfiles["Shaggy Hair"],
  hairStyleProfiles["Long Fringe"],
  hairStyleProfiles["Soft Curls"],
  hairStyleProfiles["Flame Spikes"],
  hairStyleProfiles["High Twist"],
  hairStyleProfiles["Tall Spikes"],
  hairStyleProfiles["Fan Spikes"],
  hairStyleProfiles["Receding Hair"],
  hairStyleProfiles["Swept Back Waves"],
  hairStyleProfiles["High Volume Curls"],
  hairStyleProfiles["Bowl Cut"],
  hairStyleProfiles["Shaved Topknot"],
  hairStyleProfiles["Receding Side Part"],
  hairStyleProfiles["Center Part"],
  hairStyleProfiles["Twin Buns"],
  hairStyleProfiles["Spiked Topknot"],
  hairStyleProfiles["Shaved Crown Knot"],
  hairStyleProfiles.Mohawk,
  hairStyleProfiles["Tousled Fringe"],
  hairStyleProfiles["Folded Bun"],
  ...tuckedWrapHair,
]);
export const wrapHairFit = (profile: string) => {
  if (profile === hairStyleProfiles.Ponytail) return "ponytailWrap" as const;
  return tuckedWrapHair.has(profile) ? ("tuckedWrap" as const) : ("wrap" as const);
};

const wrapGarments = new Set([
  "leather",
  "belt",
  ...footwear,
  ...arms,
  ...waist,
  ...collars,
  ...neckwear,
  "shirt",
  "pants",
  "sandals",
  "hooded-cloak",
  "robe",
  "glasses",
  "mask",
  "piercing",
  "gem",
]);

/** Only the wardrobe band uses the scalp contour. Authored costumes keep their own knots. */
export const fitsWardrobeBandana = (layers: readonly Layer[]) =>
  layers.every(({ slot, profile }) =>
    slot === "hair"
      ? wrapHair.has(profile)
      : slot === "head" ||
        slot === "body" ||
        slot === "beard" ||
        slot === "bandana" ||
        rigidSlots.has(profile) ||
        (profile === longFoxEars &&
          layers.some(
            (l) => l.profile === foxTailSkirt || l.profile === "kitsune-armor",
          )) ||
        wrapGarments.has(profile),
  );

const clearOfBeard = new Set([
  "headband",
  "body",
  "shirt",
  "pants",
  "sandals",
  "footarmour",
  "boots",
  "belt",
  "tabi",
  "gloves",
  "armarmour",
  "ring",
  "bracelet",
  "gem",
  "crown",
  "glasses",
  "piercing",
  "legarmour",
  "skirt",
  "sash",
  ...foxTails,
]);

const lowPonytail = "hairstyle-17b4801af2";
const clearOfCollarHair = new Set([
  ...clearOfBeard,
  "headband",
  "leather",
  ...collars,
  "robe",
  "beads",
  "necklace",
  "mask",
  "scarf",
  "hooded-cloak",
]);

// Clearance depends on how far each cut travels below the jaw during a head turn.
const narrowMoustaches = new Set<string>([
  facialHair["Straight Moustache"],
  facialHair["Thin Moustache"],
]);
const moustaches = new Set<string>([
  ...narrowMoustaches,
  facialHair["Chevron Moustache"],
  facialHair["Handlebar Moustache"],
  facialHair["Horseshoe Moustache"],
]);
const bareChin = new Set<string>([...moustaches, facialHair["Mutton Chops"]]);
const closeCuts = new Set<string>([
  ...bareChin,
  facialHair.Stubble,
  facialHair["Chin Stubble"],
  facialHair["Jawline Beard"],
]);
const shortCuts = new Set<string>([...closeCuts, facialHair["Short Chin Beard"]]);
// The longer ear fringe reaches the sides of the jaw on wider faces.
const helmetCuts = new Set<string>(Object.values(facialHair));
const shortEarCuts = new Set(helmetCuts);
shortEarCuts.delete(facialHair["Full Beard"]);
const longEarCuts = new Set(shortEarCuts);
longEarCuts.delete(facialHair["Flared Beard"]);
longEarCuts.delete(facialHair["Wide Beard"]);
const beardClearance = new Map<string, ReadonlySet<string>>([
  [shortFoxEars, shortEarCuts],
  [longFoxEars, longEarCuts],
  ["helmet-horned", helmetCuts],
  ["hood", moustaches],
  ["hood-horned", moustaches],
  [
    "wide-hat",
    new Set([
      ...moustaches,
      facialHair["Chin Stubble"],
      facialHair["Short Chin Beard"],
      facialHair["Short Goatee"],
    ]),
  ],
  ["rugged-flak-jacket", narrowMoustaches],
  ["beads", moustaches],
  ["plate", new Set([...bareChin, facialHair["Boxed Goatee"]])],
  ["necklace", closeCuts],
  ["kitsune-armor", shortCuts],
  [
    "robe",
    new Set([...shortCuts, facialHair["Short Goatee"], facialHair["Trimmed Beard"]]),
  ],
]);

const collarBeards = new Set<string>([
  facialHair.Stubble,
  facialHair["Full Beard"],
  facialHair["Long Beard"],
  facialHair["Trimmed Beard"],
]);

const fixedNecklines = new Set([
  "hood",
  "hood-horned",
  "scarf",
  "robe",
  "rugged-flak-jacket",
  "wide-hat",
]);

/** A single chest piece and its jewelry can move together under the chin.
 * Stacked plates, high hoods and scarves need their own clearance. */
export const beardFitFor = (beard: string | undefined, layers: readonly Layer[]) => {
  if (!beard || !collarBeards.has(beard)) return;
  let chest: string | undefined;
  const jewelry = new Set<string>();
  let scarf = false;
  let helmet = false;
  let hood = false;
  let hat = false;
  for (const { slot, profile } of layers) {
    if (
      profile === "plate" ||
      profile === "leather" ||
      profile === "kitsune-armor" ||
      profile === "hooded-cloak"
    ) {
      if (slot !== "CHEST" || chest) return;
      chest = profile;
    } else if (profile === "beads" || profile === "necklace") {
      if (jewelry.has(profile)) return;
      jewelry.add(profile);
    } else if (profile === "hood-horned" && slot === "HEAD") hood = true;
    else if (profile === "scarf") scarf = true;
    else if (profile === "wide-hat" && slot === "HEAD") hat = true;
    else if (fixedNecklines.has(profile)) return;
    else if (profile === "helmet-horned") helmet = true;
  }
  if (!chest && !jewelry.size) return;
  const stubble = beard === facialHair.Stubble;
  const trimmed = beard === facialHair["Trimmed Beard"];
  // The scarf fits over plate or a single chain on the shirt. The high
  // wrap leaves too little room for a beard extending beyond the chin.
  const wrappedPlate = scarf && chest === "plate" && !jewelry.size;
  if (scarf) {
    const wrappedChain = !chest && jewelry.size === 1 && jewelry.has("necklace");
    if (!stubble || hood || helmet || !(wrappedPlate || wrappedChain)) return;
  }
  if (
    jewelry.size === 2 &&
    !(stubble && chest === "hooded-cloak") &&
    !(beard === facialHair["Full Beard"] && !chest && !helmet)
  )
    return;
  const full = beard === facialHair["Full Beard"];
  if (hat && (!full || chest !== "plate" || jewelry.size)) return;
  if (
    hood &&
    ((!stubble && !full) || chest !== "leather" || (full && jewelry.has("beads")))
  )
    return;
  if (trimmed && (chest !== "plate" || jewelry.size)) return;
  if (!stubble && helmet && jewelry.has("beads")) return;
  // A strand over a shirt sits closer to the body than one draped over plate.
  const drop = stubble
    ? wrappedPlate || jewelry.size === 2
      ? 0.036
      : 0
    : chest
      ? 0.037
      : jewelry.has("beads")
        ? 0.012
        : 0;
  const sweep =
    stubble || trimmed
      ? undefined
      : beard === facialHair["Long Beard"] && jewelry.has("beads")
        ? ("raised" as const)
        : ("swept" as const);
  // Lower only the wrap on plate. On a cloak the fastenings and collar
  // move together so the jewelry stays anchored during head turns.
  const lowered = wrappedPlate ? new Set(["scarf"]) : new Set(jewelry);
  if (chest && !wrappedPlate) lowered.add(chest);
  const headwear = hat ? "wide-hat" : hood ? "hood-horned" : undefined;
  const contour = hat
    ? ("strap" as const)
    : hood && full
      ? ("hood" as const)
      : undefined;
  return { chest, jewelry, drop, lowered, sweep, headwear, scarf, contour };
};

// A saved equipment slot and the physical location on a character are independent.
// Two items can occupy distinct inventory slots but still compete for one necklace fit.
const fittedSlots: ReadonlyMap<string, readonly string[]> = new Map([
  ["body", ["body"]],
  [
    "hair",
    [
      ...collarStyles.keys(),
      "hair-short",
      "hair-ponytail",
      ...openCollarHair,
      ...layeredHair.keys(),
    ],
  ],
  ["shirt", ["shirt"]],
  ["legs", ["pants"]],
  ["feet", ["sandals", "boots", "tabi", "footarmour"]],
  ["beard", [...openCollarBeards.keys()]],
  ["glasses", ["glasses"]],
  ["piercing", ["piercing"]],
  [
    "HEAD",
    [
      ...foxEars,
      "helmet-horned",
      "wide-hat",
      "hood-horned",
      "hood",
      "glasses",
      "mask",
      "necklace",
      "crown",
    ],
  ],
  [
    "CHEST",
    [
      "plate",
      "rugged-flak-jacket",
      "kitsune-armor",
      "robe",
      "hooded-cloak",
      "shirt",
      "necklace",
    ],
  ],
  [
    "LEGS",
    [...foxTails, "skirt", "loose-training-trousers", "pants", "necklace", "legarmour"],
  ],
  ["FEET", ["sandals", "boots", "tabi", "footarmour", ...uniformShoes]],
  ["HAND_1", ["gloves"]],
  ["WAIST", ["belt", "skirt", "sash", "scarf"]],
  ["KEYSTONE", ["necklace", "bracelet", "crown", "mask", "piercing", "ring"]],
  [
    "ITEM",
    [
      "plate",
      "hooded-cloak",
      "beads",
      "necklace",
      "ring",
      "gloves",
      "armarmour",
      "gem",
      "scarf",
    ],
  ],
]);

// Playground drafts keep their own slot names for undo, stacking and sharing.
// Check their physical fit against the same garment groups as player equipment.
const wardrobeGroups = new Map([
  ["wardrobe-headwear", "HEAD"],
  ["wardrobe-tops", "CHEST"],
  ["wardrobe-outfits", "CHEST"],
  ["wardrobe-bottoms-hips", "LEGS"],
  ["wardrobe-bottoms-legs", "LEGS"],
  ["wardrobe-footwear", "FEET"],
  ["wardrobe-arms-hands", "HAND_1"],
  ["wardrobe-arms-lower", "ITEM"],
]);
const playgroundAccessory = /^accessory-([1-9]|[12]\d|3[0-2])$/;
// These garments are skinned to both arms. The inventory mirror flag describes
// the second slot and does not change the fitted geometry.
const armGarment = (profile: string) => profile === "armarmour" || profile === "gloves";
const fitsSlot = (slot: string, profile: string) => {
  if (slot === "HAND_1" || slot === "HAND_2") return armGarment(profile);
  // The playground assigns held gems to its right-hand control.
  if (slot === "weapon-right") return profile === "gem";
  if (playgroundAccessory.test(slot))
    return ["ITEM", "WAIST", "KEYSTONE", "HEAD"].some((group) =>
      fittedSlots.get(group)?.includes(profile),
    );
  // Inventory masks share the face fit, but the lower-arm wardrobe group
  // also maps to ITEM and must only accept its own designs.
  if (/^ITEM_[1-6]$/.test(slot))
    return profile === "mask" || fittedSlots.get("ITEM")?.includes(profile);
  const group = wardrobeGroups.get(slot) ?? slot;
  return fittedSlots.get(group)?.includes(profile);
};

// Shared contact regions cannot carry two independent surfaces without clipping.
const contactRegions: ReadonlyMap<string, string> = new Map([
  ["plate", "chest"],
  ["rugged-flak-jacket", "chest"],
  ["kitsune-armor", "chest"],
  ["robe", "chest"],
  ["helmet-horned", "neck"],
  ["hood", "neck"],
  ["hood-horned", "neck"],
  ["skirt", "waist"],
  ["sash", "waist"],
  ["belt", "waist"],
  ["scarf", "neck"],
  ["beads", "neck"],
  ["necklace", "neck"],
  ["gloves", "fingers"],
  ["ring", "fingers"],
  ["bracelet", "forearm"],
  ["armarmour", "forearm"],
]);

// The longer chain follows the shirt below a single raised neckline.
// Additional upper-body accessories can cross its path or change that neckline.
const lowerPendant = characterManifestReferenceValidator.parse(
  fitted.necklace.belowCollar,
);
const garmentPendants = new Map<string, CharacterManifestReference>([
  ["hood", lowerPendant],
  ["hood-horned", lowerPendant],
  ["helmet-horned", lowerPendant],
  ["beads", lowerPendant],
  ["scarf", lowerPendant],
  ["plate", characterManifestReferenceValidator.parse(fitted.necklace.overPlate)],
  [
    "hooded-cloak",
    characterManifestReferenceValidator.parse(fitted.necklace.overCloak),
  ],
  [
    "kitsune-armor",
    characterManifestReferenceValidator.parse(fitted.necklace.overKitsuneArmor),
  ],
  [
    "rugged-flak-jacket",
    characterManifestReferenceValidator.parse(fitted.necklace.overFlakJacket),
  ],
]);
const collarScarf = characterManifestReferenceValidator.parse(
  fitted.scarf.overHighCollar,
);
export const leatherCuffFor = (
  references?: ReadonlyMap<string, CharacterManifestReference>,
) => {
  if (!references?.has("leather")) return;
  if (references.get("armarmour")?.sha256 === fitted.armarmour.overSleeves.sha256)
    return "armarmour" as const;
  if (references.get("bracelet")?.sha256 === fitted.bracelet.overCuff.sha256)
    return "bracelet" as const;
};

export const tuckedClaspFor = (
  references?: ReadonlyMap<string, CharacterManifestReference>,
) => {
  if (references?.get("scarf") !== tuckedScarf) return;
  for (const [id, shape] of highScarfJewelry)
    if (references.get(id) === shape) return id;
};
export const isHighScarf = (reference?: CharacterManifestReference) =>
  reference === collarScarf;

export const scarfHairFor = (id: string, high: boolean) => {
  if (id === lowPonytail) return "low" as const;
  if (!high) return;
  if (id === "hairstyle-0f0698794a") return "long" as const;
  if (id === "hair-flowing" || id === "hair-windswept") return "short" as const;
};

const hoodScarf = characterManifestReferenceValidator.parse(fitted.scarf.aroundHood);
const garmentScarves = new Map<string, CharacterManifestReference>([
  ["hood", hoodScarf],
  ["hood-horned", hoodScarf],
  ["plate", collarScarf],
  ["hooded-cloak", collarScarf],
  ["kitsune-armor", collarScarf],
  ["rugged-flak-jacket", collarScarf],
]);
const lowerBeads = characterManifestReferenceValidator.parse(fitted.beads.belowCollar);
const garmentBeads = new Map<string, CharacterManifestReference>([
  ["leather", characterManifestReferenceValidator.parse(fitted.beads.withLowScarf)],
  ["hood", lowerBeads],
  ["hood-horned", lowerBeads],
  ["helmet-horned", lowerBeads],
  ["scarf", lowerBeads],
  ["plate", characterManifestReferenceValidator.parse(fitted.beads.overPlate)],
  ["hooded-cloak", characterManifestReferenceValidator.parse(fitted.beads.overCloak)],
  [
    "kitsune-armor",
    characterManifestReferenceValidator.parse(fitted.beads.overKitsuneArmor),
  ],
  [
    "rugged-flak-jacket",
    characterManifestReferenceValidator.parse(fitted.beads.overFlakJacket),
  ],
]);
const neckDrapes = new Map([
  ["necklace", garmentPendants],
  ["scarf", garmentScarves],
  ["beads", garmentBeads],
]);
const drapeBase = new Set([...starterLayers, ...footwear]);

// The plate sleeves and greaves share the tunic rig and require matching boots.
const plateOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-ponytail"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-26461ceca3"],
  ["FACE", "mask"],
  ["BELT", "sash"],
  ["HEAD", "headband"],
]);

// The robe supplies the trousers. The hood supplies the shadowed face and hair cover.
const windOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["feet", "boots"],
  ["CHEST", "wind-robe"],
  ["HEAD", "headwear-1937fffde3"],
  ["MASK", "mask"],
  ["BELT", "sash"],
  ["HAND", "gloves"],
  ["BACK", "wind-mantle"],
]);

// The exam tunic carries the wraps that meet the gloves and footwear.
const examOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hairstyle-8ce97878bc"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["CHEST", "tunic-aad010a02b"],
  ["NECKLACE", "scarf"],
  ["HAND", "gloves"],
  ["HEAD", "headband"],
  ["BELT", "belt"],
]);

// The coat, split sash and collar share clearances with the fitted guards.
const sealwrightOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["hair", "hair-low-knot"],
  ["CHEST", "tidebound-travel-coat"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["NECK", "neck-wrap"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SASH", "hanging-side-sash"],
  ["SHINS", "bound-shin-guards"],
]);

const rockveilOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hairstyle-8ce97878bc"],
  ["legs", "trousers-21e129b314"],
  ["feet", "sandals"],
  ["CHEST", "tunic-08a834ade5"],
  ["bandana", "bandana"],
  ["BELT", "sash"],
]);

const spiralLayers = [
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["HAND", "fingerless-gloves"],
  ["FACE", "mask"],
  ["CHEST", "spiral-scout-wrap"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
] as const;

const spiralScoutOutfit = new Map<string, string>([
  ...spiralLayers,
  ["feet", "open-toe-training-sandals"],
  ["HEAD", "rounded-hood"],
  ["NECKLACE", "scarf"],
]);

const spiralAdeptOutfit = new Map<string, string>([
  ...spiralLayers,
  ["feet", "boots"],
  ["HEAD", "hood"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["SCARF", "long-field-scarf"],
]);

const fieldCoatOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["hair", "hair-bob"],
  ["CHEST", "long-sleeved-field-coat"],
  ["NECK", "neck-wrap"],
  ["BELT", "belt-double"],
  ["HANDS", "fingerless-gloves"],
]);

const fieldWrapOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["HEAD", "rounded-hood"],
  ["FACE", "mask"],
  ["NECK", "neck-wrap"],
  ["HANDS", "gloves"],
]);

const hoodedFieldCoatOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "hood"],
  ["NECK", "neck-wrap"],
  ["CHEST", "long-sleeved-field-coat"],
  ["BELT", "belt"],
  ["HANDS", "fingerless-gloves"],
]);

const ghostOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-parted"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "open-travel-kimono"],
  ["FACE", "smooth-face-mask"],
  ["NECK", "neck-wrap"],
]);

const unmaskedCourtOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-wavy"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "court-coat"],
  ["HAND", "gloves"],
  ["NECK", "neck-wrap"],
]);

const maskedCourtOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-parted"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "court-coat"],
  ["HAND", "gloves"],
  ["NECK", "neck-wrap"],
  ["FACE", "smooth-face-mask"],
]);

const houndmasterOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["beard", "beard-stubble"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "leather-work-apron"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["ARMS", "armarmour"],
  ["NECK", "low-neck-wrap"],
  ["WAIST", "sash"],
]);

const salvagerOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-low-knot"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["HEAD", "kerchief"],
  ["BELT", "field-sash-pouch"],
]);

const doormanOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-short"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "court-coat"],
  ["HEAD", "headwear-6f101bada9"],
  ["FACE", "smooth-face-mask"],
  ["HAND", "gloves"],
]);

const foundryOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["CHEST", "plate"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "armarmour"],
  ["SHINS", "legarmour"],
  ["hair", "hair-high-spikes"],
  ["FACE", "smooth-face-mask"],
  ["NECK", "long-field-scarf"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "ragged-guard-sash"],
]);

const bellWatcherOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["HEAD", "conical-travel-hat"],
  ["FACE", "mask"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["WAIST", "ragged-guard-sash"],
  ["NECKLACE", "scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["EYES", "glowing-eyes"],
  ["SCARF", "long-field-scarf"],
  ["SHOULDERS", "left-lapped-pauldron"],
]);

const stormEnforcerOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-coat"],
  ["NECK", "neck-wrap"],
  ["hair", "hair-short"],
  ["beard", "beard-stubble"],
  ["BELT", "belt-double"],
  ["SHOULDERS", "field-shoulder-guards"],
]);

const subakuGruntOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["FACE", "smooth-face-mask"],
  ["HEAD", "pact-horns"],
  ["NECKLACE", "beads"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["WAIST", "ragged-guard-sash"],
]);

const goroOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-coat"],
  ["NECK", "neck-wrap"],
  ["hair", "hair-low-knot"],
  ["beard", "beard-stubble"],
  ["BELT", "belt-double"],
]);

const pleiadesOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["hair", "hair-wavy"],
  ["CHEST", "robe"],
  ["BACK", "plain-travel-cloak"],
  ["BELT", "sash"],
]);

const snowOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HAND", "gloves"],
]);

const countessOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["HAIR", "hair-low-knot"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["FACE", "smooth-face-mask"],
  ["HEAD", "headwear-1a68ad54cb"],
  ["BACK", "cloak"],
  ["HAND", "gloves-5a49182cce"],
]);

const peachSpiritOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "pants"],
  ["feet", "tabi"],
  ["CHEST", "open-travel-kimono"],
  ["WAIST", "sash"],
  ["HEAD", "peach-spirit"],
]);

const sunPraiserOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "field-wrap-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "open-travel-kimono"],
  ["BELT", "field-sash-pouch"],
  ["HEAD", "thatch-hat"],
  ["NECK", "low-neck-wrap"],
  ["BACK", "plain-travel-cloak"],
]);

const daybreakOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "pants"],
  ["feet", "tabi"],
  ["LEGS", "skirt"],
  ["CHEST", "open-travel-kimono"],
  ["HEAD", "daybreak-crown"],
  ["WAIST", "daybreak-train"],
]);

const houseHeraldOutfit = new Map([
  ["body", "body"],
  ["head", "skeletal-visage"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["CHEST", "court-coat"],
  ["NECKLACE", "neck-wrap"],
  ["SHOULDERS", "field-shoulder-guards"],
]);

const curatorOutfit = new Map([
  ["body", "body"],
  ["head", "skeletal-visage"],
  ["hair", "hair-windswept"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["CHEST", "court-coat"],
  ["NECKLACE", "neck-wrap"],
]);

const cellarerOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "skeletal-visage"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["CHEST", "leather-work-apron"],
  ["NECKLACE", "low-neck-wrap"],
  ["FOREARMS", "wrapped-forearm-plates"],
]);

const crownHeraldOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["SASH", "ragged-guard-sash"],
  ["NECKLACE", "scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["EYES", "glowing-eyes"],
  ["BACK", "ragged-serpent-cloak"],
]);

const lastWatchOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["SASH", "ragged-guard-sash"],
  ["NECKLACE", "scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["EYES", "glowing-eyes"],
  ["SCARF", "long-field-scarf"],
  ["SHOULDERS", "left-lapped-pauldron"],
]);

const crystalGuardianOutfit = new Map([
  ["body", "body"],
  ["head", "crystal-visage"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["CHEST", "ceremonial-wrap"],
  ["SASH", "ragged-guard-sash"],
  ["HEAD", "hood"],
  ["ARMOR", "crystal-guardian-armor"],
]);

const zakkuOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["hair", "hair-low-knot"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["NECK", "long-field-scarf"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "ragged-guard-sash"],
  ["FOREARMS", "armarmour"],
  ["HAND_EFFECT", "flame-fists"],
]);

const vulcanOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "skeletal-visage"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["CHEST", "cinder-mail"],
  ["HEAD", "hood"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "ragged-guard-sash"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["HAND_EFFECT", "flame-fists"],
  ["NECKLACE", "neck-wrap"],
]);

const maskedGuardLayers = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "panelled-field-trousers"],
  ["feet", "shoes-253094259c"],
  ["CHEST", "lapped-guard-cuirass"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "wrapped-forearm-plates"],
  ["HANDS", "gloves-564c192a68"],
  ["NECK", "low-neck-wrap"],
  ["FACE", "ridged-guard-visor"],
  ["WAIST", "ragged-guard-sash"],
  ["HEAD", "pact-horns"],
]);

const wingedGuardOutfit = new Map([
  ...maskedGuardLayers,
  ["WINGS", "ragged-serpent-cloak"],
]);
const subakuLordOutfit = new Map([
  ...maskedGuardLayers,
  ["BACK", "ragged-serpent-cloak"],
  ["hair", "hair-ponytail"],
]);
const skyAbbotOutfit = new Map([...subakuLordOutfit, ["HEAD", "crown"]]);

const gatemasterOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["hair", "hair-ponytail"],
  ["legs", "panelled-field-trousers"],
  ["feet", "shoes-253094259c"],
  ["CHEST", "lapped-guard-cuirass"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "wrapped-forearm-plates"],
  ["HANDS", "gloves-564c192a68"],
  ["NECK", "low-neck-wrap"],
  ["BACK", "ragged-serpent-cloak"],
  ["HEAD", "ridged-guard-visor"],
  ["WAIST", "ragged-guard-sash"],
]);

const skyglassOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "pants"],
  ["feet", "shoes-253094259c"],
  ["BACK", "long-field-scarf"],
  ["NECK", "low-neck-wrap"],
  ["HEAD", "rounded-hood"],
  ["CHEST", "lapped-guard-cuirass"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "wrapped-forearm-plates"],
  ["HANDS", "gloves-564c192a68"],
  ["FACE", "ridged-guard-visor"],
  ["SHINS", "rounded-knee-greaves"],
  ["WAIST", "ragged-guard-sash"],
]);

const zombieVillagerOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "skeletal-visage"],
  ["legs", "trousers-bb15e97355"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "ragged-wrap-tunic"],
  ["NECK", "neck-wrap"],
  ["ARMS", "cloth-wrist-wraps"],
  ["WAIST", "ragged-guard-sash"],
]);

const shipwrightOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["beard", "beard-full"],
  ["legs", "panelled-field-trousers"],
  ["feet", "shoes-9c8907d1e0"],
  ["CHEST", "leather-work-apron"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "armarmour"],
  ["HAND", "gloves"],
]);

const cooperOutfit = new Map([
  ["body", "body"],
  ["head", "cask-visage"],
  ["CHEST", "cooper-regalia"],
]);

const linenOutfit = new Map([
  ["body", "body"],
  ["head", "linen-visage"],
  ["CHEST", "linen-wrappings"],
]);

const threadDollOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "pants"],
  ["CHEST", "open-travel-kimono"],
  ["HEAD", "thread-doll-mask"],
  ["WAIST", "thread-streamers"],
]);

const jesterOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-messy"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["CHEST", "court-coat"],
  ["NECK", "neck-wrap"],
  ["HEAD", "jester-cap"],
  ["HAND_EFFECT", "single-hand-flames"],
]);

const lostShinobiOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-messy"],
  ["legs", "loose-training-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "field-wrap-top"],
  ["HEAD", "conical-travel-hat"],
  ["WAIST", "field-sash-pouch"],
  ["BACK", "industrial-tank-pack"],
]);

const tiedHeadbandOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["hair", "hair-windswept"],
  ["CHEST", "tunic-43ca6c36b9"],
  ["HEAD", "headband-tied"],
  ["NECKLACE", "low-neck-wrap"],
  ["ARMS", "cloth-wrist-wraps"],
]);

const echoesOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HEAD", "echo-fan"],
]);

const glasswrightOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HEAD", "echo-fan"],
  ["WAIST", "sash"],
]);

const sealbearerOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["HEAD", "conical-travel-hat"],
  ["FACE", "mask"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["SASH", "ragged-guard-sash"],
  ["NECKLACE", "scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["EYES", "glowing-eyes"],
  ["SCARF", "long-field-scarf"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["HAND_2", "seal-card-fan"],
]);

const keeperOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-coat"],
  ["HEAD", "headband-tied"],
  ["FACE", "mask"],
  ["SCARF", "long-field-scarf"],
  ["ARMS", "armarmour"],
  ["HAND", "fingerless-gloves"],
  ["SASH", "ragged-guard-sash"],
  ["BACK", "industrial-tank-pack"],
  ["HAND_1", "inspection-canister"],
  ["HAND_2", "ampoule-toolcase"],
]);

const yokuboshiOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-wavy"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["ARMS", "armarmour"],
  ["BACK", "plain-travel-cloak"],
  ["HEAD", "radiant-wheel"],
  ["PLATE", "close-segmented-armour"],
  ["HAND_1", "dagger"],
  ["HAND_2", "dagger"],
]);

const radiantOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-wavy"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HEAD", "radiant-wheel"],
  ["HAND_2", "ceremonial-lantern"],
]);

const clockworkOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "panelled-field-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["HAND", "gloves"],
  ["FACE", "smooth-face-mask"],
  ["HEAD", "headband-tied"],
  ["CHEST", "field-wrap-top"],
]);

const pulseOutfit = new Map(clockworkOutfit)
  .set("feet", "footarmour")
  .set("CHEST", "plate")
  .set("ITEM_1", "long-field-scarf");

const amethystOutfit = new Map(clockworkOutfit)
  .set("feet", "footarmour")
  .set("CHEST", "plate")
  .set("WAIST", "ragged-guard-sash");

const academyOutfit = new Map([
  ["body", "body"],
  ["CHEST", "tactical-cuirass"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["head", "head-soft"],
  ["hair", "hair-long"],
  ["gloves", "gloves"],
  ["belt", "belt"],
  ["mask", "mask"],
]);

const chuninOutlawOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["HEAD", "rounded-hood"],
  ["FACE", "mask"],
  ["NECK", "neck-wrap"],
  ["HANDS", "gloves"],
  ["BACK", "long-field-scarf"],
  ["HAND_1", "sword"],
]);

const mizuOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-windswept"],
  ["legs", "pants"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "ceremonial-wrap"],
  ["HAND_1", "jewel-staff"],
]);

const academyInstructorOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-long"],
  ["legs", "panelled-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["FACE", "mask"],
  ["HAND", "gloves"],
  ["FOREARMS", "armarmour"],
  ["ITEM_1", "field-shoulder-guards"],
]);

const ravenaOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "panelled-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["FACE", "mask"],
  ["NECK", "long-field-scarf"],
  ["HAND", "gloves"],
  ["FOREARMS", "armarmour"],
  ["HAND_1", "sickle"],
  ["BACK", "cloak"],
]);

const kazeOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HEAD", "rounded-hood"],
  ["BACK", "plain-travel-cloak"],
  ["HAND_1", "elemental-staff"],
]);

const marauderOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-low-spikes"],
  ["legs", "panelled-field-trousers"],
  ["feet", "shoes-9c8907d1e0"],
  ["CHEST", "tunic-97a397650b"],
  ["SHOULDERS", "shoulders-4844969b1d"],
  ["NECK", "low-neck-wrap"],
  ["BACK", "plain-travel-cloak"],
  ["beard", "beard-stubble"],
]);

const tenshiroOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hairstyle-484f0b39fa"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-499b33e637"],
  ["LEGS", "trousers-8e1879c02a"],
  ["HAND", "gloves-9c4435c2dd"],
  ["SHOULDERS", "shoulders-4844969b1d"],
  ["bandana", "headband"],
  ["BELT", "belt"],
  ["beard", "beard-stubble"],
]);

const dojigiriOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-499b33e637"],
  ["LEGS", "trousers-dc67cb83f6"],
  ["FEET", "shoes-731f9d5ace"],
  ["HAND", "gloves-9c4435c2dd"],
  ["SHOULDERS", "shoulders-90ddb9d770"],
  ["HEAD", "headwear-1477253d20"],
  ["FACE", "hood-sack"],
  ["BELT", "belt"],
]);

const flintOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-messy"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-coat"],
  ["SCARF", "long-field-scarf"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "armarmour"],
  ["HAND", "fingerless-gloves"],
  ["SASH", "ragged-guard-sash"],
]);

const crownEchoOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "panelled-field-trousers"],
  ["feet", "shoes-9c8907d1e0"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["ARMS", "padded-forearm-plates"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["HEAD", "rounded-hood"],
  ["WAIST", "draped-field-tabard"],
  ["BACK", "long-field-scarf"],
  ["NECK", "low-neck-wrap"],
  ["FACE", "mask"],
  ["HANDS", "gloves"],
  ["EYES", "glowing-eyes"],
]);

const tempestMonkOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["NECKLACE", "beads"],
  ["HAND", "cloth-wrist-wraps"],
]);

const violentOutlawOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "tunic-08a834ade5"],
  ["legs", "loose-training-trousers"],
  ["SASH", "hanging-side-sash"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["NECK", "long-field-scarf"],
]);

const specialistOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-short"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-aad010a02b"],
  ["HEAD", "headwear-54ce832f68"],
  ["NECKLACE", "scarf"],
  ["BELT", "sash"],
  ["HEADBAND", "headband"],
]);

const syndicateThiefOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-aad010a02b"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["BELT", "sash"],
]);

const warriorMonkOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "single-shoulder-wrap"],
  ["WRISTS", "cloth-wrist-wraps"],
]);

const armsmasterOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "headwear-85d99e4047"],
  ["CHEST", "plate"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["SHINS", "legarmour"],
  ["SASH", "ragged-guard-sash"],
]);

const honorGuardOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "conical-travel-hat"],
  ["FACE", "mask"],
  ["CHEST", "tunic-43ca6c36b9"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["SASH", "ragged-guard-sash"],
  ["NECK", "neck-wrap"],
  ["SCARF", "long-field-scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
]);

const xerathOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "cinder-mail"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["SASH", "ragged-guard-sash"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["FOREARMS", "armarmour"],
  ["SHINS", "legarmour"],
]);

const thornOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-messy"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "ragged-wrap-tunic"],
  ["NECK", "neck-wrap"],
  ["FACE", "mask"],
  ["HAND", "fingerless-gloves"],
  ["SASH", "ragged-guard-sash"],
]);

const yamaOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["feet", "boots"],
  ["beard", "tide-beard"],
  ["HEAD", "tide-aureole"],
  ["CHEST", "tide-robe"],
]);

const serpentGuardOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hairstyle-8ce97878bc"],
  ["legs", "pants"],
  ["feet", "shoes-f30e45cd9d"],
  ["HEAD", "scaled-guard-hood"],
  ["shirt", "scaled-serpent-cuirass"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["WAIST", "scaled-serpent-tassets"],
  ["BACK", "ragged-serpent-cloak"],
  ["FOREARMS", "padded-forearm-plates"],
  ["SHINS", "rounded-knee-greaves"],
  ["NECK", "low-neck-wrap"],
  ["HANDS", "fingerless-gloves"],
]);

const serpentCaptainOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hairstyle-8ce97878bc"],
  ["legs", "pants"],
  ["feet", "shoes-f30e45cd9d"],
  ["HEAD", "scaled-serpent-hood"],
  ["shirt", "scaled-serpent-cuirass"],
  ["SHOULDERS", "paired-serpent-pauldrons"],
  ["WAIST", "scaled-serpent-tassets"],
  ["BACK", "ragged-serpent-cloak"],
  ["FOREARMS", "padded-forearm-plates"],
  ["SHINS", "rounded-knee-greaves"],
]);

const vanguardOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "headwear-71a0d74ebd"],
  ["CHEST", "tunic-43ca6c36b9"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["SASH", "ragged-guard-sash"],
  ["NECK", "neck-wrap"],
  ["SCARF", "long-field-scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
]);

const borealOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-messy"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["FACE", "mask"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["HAND", "gloves"],
  ["HEAD", "icebranch-crown"],
]);

const maskedCourierOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["CHEST", "tunic-26461ceca3"],
  ["LEGS", "trousers-dc67cb83f6"],
  ["FEET", "shoes-eee79e3fc1"],
  ["HEAD", "headwear-85d99e4047"],
  ["NECKLACE", "scarf"],
  ["HAND", "gloves"],
  ["BELT", "belt"],
  ["MASK", "mask"],
]);

const bilgeCrewOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "panelled-field-trousers"],
  ["feet", "shoes-9c8907d1e0"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["ARMS", "padded-forearm-plates"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["NECK", "low-neck-wrap"],
  ["HAND_1", "frost-crescent-cleaver"],
  ["FACE", "mask"],
  ["HANDS", "gloves"],
  ["EYES", "glowing-eyes"],
  ["hair", "hairstyle-fc1d81d2e1"],
  ["HAND_2", "frost-crescent-cleaver"],
  ["WAIST", "draped-field-tabard"],
  ["BACK", "frayed-shoulder-mantle"],
]);

const forbiddenSorcererOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-low-knot"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["SASH", "ragged-guard-sash"],
  ["HAND_1", "katana"],
]);

const wanderingSamuraiOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["HEAD", "conical-travel-hat"],
  ["CHEST", "tunic-43ca6c36b9"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["NECK", "neck-wrap"],
  ["HAND_1", "katana"],
  ["BELT", "ragged-guard-sash"],
]);

const sternCaptainOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-ponytail"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FOREARMS", "armarmour"],
  ["NECK", "long-field-scarf"],
  ["BACK", "ragged-serpent-cloak"],
  ["HAND_1", "katana"],
  ["FACE", "mask"],
]);

const frostyPraiserOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "wind-robe"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["NECKLACE", "low-neck-wrap"],
  ["BACK", "long-field-scarf"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["HAND_1", "frost-crescent-cleaver"],
]);

const paleFangOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["HEAD", "rounded-hood"],
  ["FACE", "mask"],
  ["NECK", "neck-wrap"],
  ["HANDS", "gloves"],
  ["HAND_1", "katana"],
]);

const crownRunnerOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "conical-travel-hat"],
  ["FACE", "mask"],
  ["CHEST", "tunic-43ca6c36b9"],
  ["SASH", "ragged-guard-sash"],
  ["NECK", "neck-wrap"],
  ["SCARF", "long-field-scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["HAND_1", "katana"],
]);

const crownedCaptainOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["CHEST", "plate"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "armarmour"],
  ["SHINS", "legarmour"],
  ["hair", "hair-windswept"],
  ["FACE", "smooth-face-mask"],
  ["NECK", "long-field-scarf"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "ragged-guard-sash"],
  ["HAND_1", "katana"],
  ["HEAD", "crown"],
]);

const daigoOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-windswept"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-coat"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FOREARMS", "armarmour"],
  ["NECK", "long-field-scarf"],
  ["SASH", "hanging-side-sash"],
  ["HAND_1", "katana"],
]);

const peteOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-high-spikes"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["FACE", "smooth-face-mask"],
  ["FOREARMS", "armarmour"],
  ["SASH", "hanging-side-sash"],
  ["HAND_1", "katana"],
]);

const nyraOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "open-travel-kimono"],
  ["NECK", "low-neck-wrap"],
  ["HAND", "gloves"],
  ["BELT", "sash"],
  ["HAND_1", "katana"],
]);

const sorinOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-messy"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-wrap"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["NECK", "long-field-scarf"],
  ["HAND_1", "katana"],
]);

const miraOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "panelled-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["NECK", "long-field-scarf"],
  ["HAND", "gloves"],
  ["FOREARMS", "armarmour"],
  ["BELT", "sash"],
  ["HAND_1", "katana"],
]);

const anbuOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-high-spikes"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["FACE", "smooth-face-mask"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FOREARMS", "armarmour"],
  ["HAND", "gloves"],
  ["HAND_1", "katana"],
]);

const unmarkedBladeOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-tied"],
  ["legs", "field-wrap-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "ragged-wrap-tunic"],
  ["HAND_1", "katana"],
  ["HAND", "fingerless-gloves"],
]);

const veyraOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-17b4801af2"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "robe"],
  ["NECK", "neck-wrap"],
  ["HAND", "gloves"],
  ["HAND_1", "jewel-staff"],
  ["FACE", "mask"],
]);

const unmarkedShadowOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-low-spikes"],
  ["legs", "field-wrap-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "ragged-wrap-tunic"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["HAND_1", "dagger"],
  ["HAND", "fingerless-gloves"],
  ["NECKLACE", "neck-wrap"],
]);

const ninjutsuSpecialistOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-training-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "student-wrap-top"],
  ["HEAD", "hood"],
  ["BACK", "cloak"],
  ["HAND_1", "dagger"],
  ["BELT", "sash"],
]);

const mermaidJadeOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "single-shoulder-wrap"],
  ["BELT", "hanging-side-sash"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "wrapped-forearm-plates"],
  ["BACK", "plain-travel-cloak"],
  ["HAND_1", "sword"],
]);

const waterGruntOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "water-wrap-tunic"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["HAND", "gloves"],
  ["HAND_1", "dagger"],
]);

const winterCrowOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "close-segmented-armour"],
  ["HEAD", "headwear-85d99e4047"],
  ["ARMS", "armarmour"],
  ["LEGS", "legarmour"],
  ["HAND", "gloves"],
  ["SHOULDERS", "frayed-shoulder-mantle"],
  ["BACK", "plain-travel-cloak"],
  ["HAND_1", "sword"],
]);

const anbuCoordinatorOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-long"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "segmented-field-vest"],
  ["FACE", "mask"],
  ["HAND", "gloves"],
  ["FOREARMS", "armarmour"],
  ["NECK", "long-field-scarf"],
  ["HAND_1", "katana"],
]);

const crownTagwrightOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "ragged-wrap-tunic"],
  ["BACK", "ragged-serpent-cloak"],
  ["NECKLACE", "low-neck-wrap"],
  ["HAND_1", "dagger"],
  ["HAND_2", "seal-card-fan"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
]);

const moonShrineGuardianOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "tide-robe"],
  ["HEAD", "crown"],
  ["HAND_1", "elemental-staff"],
]);

const sparrowAgentOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "hood"],
  ["FACE", "smooth-face-mask"],
  ["CHEST", "edged-field-coat"],
  ["NECK", "neck-wrap"],
  ["SCARF", "long-field-scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["HAND_1", "dagger"],
]);

const vaultshadeGuardOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["CHEST", "plate"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "armarmour"],
  ["SHINS", "legarmour"],
  ["HEAD", "headwear-6c7ff7217b"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "ragged-guard-sash"],
  ["HAND_1", "sword"],
  ["HAND_2", "shield"],
  ["FACE", "smooth-face-mask"],
]);

const shroudedTravellerOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["hair", "hair-long"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "ragged-wrap-tunic"],
  ["BACK", "ragged-serpent-cloak"],
  ["NECK", "long-field-scarf"],
  ["FOREARMS", "armarmour"],
  ["HAND_1", "dagger"],
]);

const samuraiGuardOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "headwear-85d99e4047"],
  ["CHEST", "close-segmented-armour"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["SHINS", "legarmour"],
  ["SASH", "ragged-guard-sash"],
  ["HAND_1", "sword"],
]);

const warCommanderOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-low-knot"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["HEAD", "headwear-67c0b038be"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "armarmour"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "hanging-side-sash"],
  ["HAND_1", "katana"],
]);

const kaizenArakuroOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-windswept"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "brawler-wrap-tunic"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FOREARMS", "armarmour"],
  ["NECK", "long-field-scarf"],
  ["SASH", "hanging-side-sash"],
  ["HAND_1", "katana"],
]);

const motZoellaOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-topknot"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["FACE", "smooth-face-mask"],
  ["FOREARMS", "armarmour"],
  ["HAND", "gloves"],
  ["SASH", "hanging-side-sash"],
  ["HAND_1", "katana"],
]);

const waywardBladeOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-topknot"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "close-segmented-armour"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FOREARMS", "armarmour"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["NECK", "long-field-scarf"],
  ["SASH", "hanging-side-sash"],
  ["HAND_1", "sword"],
]);

const maskedChuninOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hairstyle-8ce97878bc"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tunic-499b33e637"],
  ["LEGS", "trousers-dc67cb83f6"],
  ["HAND", "gloves-25562ed69d"],
  ["SHOULDERS", "shoulders-41990342d7"],
  ["FACE", "facewear-17ed62eb8d"],
  ["NECKLACE", "neck-wrap"],
  ["BELT", "sash"],
  ["HAND_1", "dagger"],
]);

const facelessBladeOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-low-spikes"],
  ["legs", "training-wrap-trousers"],
  ["CHEST", "segmented-field-vest"],
  ["HEAD", "rounded-hood"],
  ["FACE", "smooth-face-mask"],
  ["feet", "footarmour"],
  ["LEGS", "legarmour"],
  ["HANDS", "fingerless-gloves"],
  ["ARMS", "field-armguards"],
  ["BELT", "field-sash-pouch"],
  ["HAND_1", "katana"],
  ["SHOULDER", "field-shoulder-guards"],
]);

const facelessShadowOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-low-spikes"],
  ["legs", "training-wrap-trousers"],
  ["CHEST", "segmented-field-vest"],
  ["HEAD", "rounded-hood"],
  ["FACE", "smooth-face-mask"],
  ["feet", "footarmour"],
  ["LEGS", "legarmour"],
  ["HANDS", "fingerless-gloves"],
  ["ARMS", "field-armguards"],
  ["BELT", "field-sash-pouch"],
  ["HAND_1", "dagger"],
  ["HAND_2", "dagger"],
  ["SHOULDER", "field-shoulder-guards"],
]);

const fireGruntOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["feet", "boots"],
  ["LEGS", "pants"],
  ["CHEST", "tunic-26461ceca3"],
  ["HEAD", "headwear-43568c5d3f"],
  ["BELT", "sash"],
  ["HAND", "gloves"],
  ["HAND_1", "katana"],
  ["FACE", "hood-sack"],
  ["AURA", "flame-aura"],
  ["EYES", "glowing-eyes"],
]);

const furukiSpiritOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "robe"],
  ["WAIST", "ragged-guard-sash"],
  ["SHOULDERS", "paired-serpent-pauldrons"],
  ["HAND_1", "katana"],
  ["HEAD", "hollow-sun-hood"],
]);

const facelessStrayOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-low-spikes"],
  ["legs", "training-wrap-trousers"],
  ["CHEST", "segmented-field-vest"],
  ["HEAD", "rounded-hood"],
  ["FACE", "smooth-face-mask"],
  ["feet", "footarmour"],
  ["LEGS", "legarmour"],
  ["HAND_1", "leaf-spear"],
  ["HANDS", "fingerless-gloves"],
  ["ARMS", "field-armguards"],
]);

const thornBountyHunterOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "hood"],
  ["facialHair", "beard-stubble"],
  ["CHEST", "edged-field-coat"],
  ["MANTLE", "frayed-shoulder-mantle"],
  ["NECK", "neck-wrap"],
  ["SASH", "ragged-guard-sash"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["HAND_1", "notched-field-blade"],
]);

const briggTuskOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["CHEST", "tunic-08a834ade5"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["SASH", "hanging-side-sash"],
  ["NECK", "neck-wrap"],
  ["HAND", "fingerless-gloves"],
  ["HAND_1", "studded-war-club"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FACIAL_HAIR", "beard-stubble"],
]);

const yaraReedOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["CHEST", "long-sleeved-field-coat"],
  ["HEAD", "rounded-hood"],
  ["HAND_1", "leaf-spear"],
]);

const sunaSeireiOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["SHINS", "bound-shin-guards"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["CHEST", "lapped-guard-cuirass"],
  ["SHOULDERS", "paired-serpent-pauldrons"],
  ["HEAD", "crown"],
  ["FACE", "ridged-guard-visor"],
  ["WAIST", "ragged-guard-sash"],
  ["HAND_1", "caged-crystal-staff"],
  ["EYES", "glowing-eyes"],
]);

const wayfinderOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tidebound-travel-coat"],
  ["HEAD", "rounded-hood"],
  ["NECK", "low-neck-wrap"],
  ["FACE", "mask"],
  ["EYES", "glowing-eyes"],
  ["HAND", "gloves"],
  ["FOREARMS", "padded-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["HAND_1", "wayfinder-compass-spike-kit"],
]);

const oathkeeperOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "tidebound-travel-coat"],
  ["HEAD", "rounded-hood"],
  ["NECK", "low-neck-wrap"],
  ["FACE", "mask"],
  ["EYES", "glowing-eyes"],
  ["HAND", "gloves"],
  ["FOREARMS", "padded-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["HAND_1", "oathkeeper-lantern-kit"],
]);

const foundryWardenOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-short"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "leather-work-apron"],
  ["HEAD", "headband-tied"],
  ["FACE", "mask"],
  ["SCARF", "long-field-scarf"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["ARMS", "armarmour"],
  ["HAND", "gloves"],
  ["BELT", "sash"],
  ["BACK", "industrial-tank-pack"],
  ["HAND_1", "caged-crystal-staff"],
  ["HAND_2", "foundry-crucible"],
]);

const crownLancerOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["HEAD", "hood"],
  ["FACE", "mask"],
  ["CHEST", "tunic-43ca6c36b9"],
  ["SASH", "ragged-guard-sash"],
  ["NECK", "neck-wrap"],
  ["SCARF", "long-field-scarf"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "bound-shin-guards"],
  ["EYES", "glowing-eyes"],
  ["HAND_1", "leaf-spear"],
]);

const thornAmbushCaptainOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-topknot"],
  ["legs", "field-wrap-trousers"],
  ["feet", "boots"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["SHOULDERS", "left-lapped-pauldron"],
  ["FOREARMS", "armarmour"],
  ["NECK", "long-field-scarf"],
  ["HAND_1", "weapon-c3921731e5"],
]);

const unmarkedStrayOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "trousers-bb15e97355"],
  ["feet", "open-toe-training-sandals"],
  ["hair", "hair-messy"],
  ["CHEST", "ragged-wrap-tunic"],
  ["NECK", "neck-wrap"],
  ["BELT", "field-sash-pouch"],
  ["ARMS", "cloth-wrist-wraps"],
  ["HAND_1", "notched-field-blade"],
  ["FACE", "mask"],
]);

const subakuDemonPriestOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["FACE", "smooth-face-mask"],
  ["HORNS", "pact-horns"],
  ["NECKLACE", "beads"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["HAND_1", "caged-crystal-staff"],
  ["WAIST", "ragged-guard-sash"],
]);

const cellarWardenOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "shadow-head"],
  ["legs", "panelled-field-trousers"],
  ["feet", "boots"],
  ["HAND", "gloves"],
  ["SHINS", "legarmour"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["CHEST", "votive-cuirass"],
  ["HEAD", "chapel-helm"],
  ["WAIST", "ragged-guard-sash"],
  ["BACK", "plain-travel-cloak"],
  ["HAND_1", "caged-crystal-staff"],
]);

const divineShishiOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "skeletal-visage"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HEAD", "blossom-wheel"],
  ["HAND_1", "caged-crystal-staff"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["BACK", "ragged-serpent-cloak"],
]);

const shishiOutfit = new Map([
  ["body", "shadow-body"],
  ["head", "skeletal-visage"],
  ["hair", "hair-flowing"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["CHEST", "ceremonial-wrap"],
  ["HEAD", "blossom-wheel"],
  ["HAND_1", "caged-crystal-staff"],
]);

const starterClothes = (head: "head-hard" | "head-soft") =>
  new Map([
    ["body", "body"],
    ["shirt", "shirt"],
    ["legs", "pants"],
    ["feet", "sandals"],
    ["head", head],
    ["hair", "hair-short"],
  ]);

// These published accessories use hand sockets on both bodies and have no
// skinned panels or replacement masks. Slot aliases keep the same attachment.
const rigidSlots = new Map<string, readonly string[]>([["katana", ["HAND_1"]]]);
for (const [id, entry] of Object.entries(fitted)) {
  if ("starterSlots" in entry && usesCanonicalHands(id))
    rigidSlots.set(id, entry.starterSlots);
}

// These pieces share the starter rig with or without the rest of the leather set.
// Keep their clearance independent of equipment order and exclude unrelated layers.
const leatherSeparates = new Map([
  ["CHEST", "leather"],
  ["FEET", "boots"],
  ["HEAD", "headband"],
  ["KEYSTONE", "necklace"],
  ["WAIST", "belt"],
]);

// Keep the same fitted pair when adding a band. The two pieces can
// exchange inventory slots without changing their seam or sleeve cut.
const bandPairs = new Map([
  [
    "crown",
    [
      ...arms,
      ...footwear,
      ...neckwear,
      ...collars,
      "mask",
      "skirt",
      "sash",
      "robe",
      "hooded-cloak",
    ],
  ],
  [
    "hooded-cloak",
    [
      ...arms,
      "boots",
      "tabi",
      "footarmour",
      ...collars,
      "mask",
      "piercing",
      "robe",
      "skirt",
    ],
  ],
  [
    "skirt",
    [
      ...arms,
      "boots",
      "tabi",
      "footarmour",
      "plate",
      "robe",
      "rugged-flak-jacket",
      "sash",
    ],
  ],
  ["plate", ["robe", "kitsune-armor", "rugged-flak-jacket"]],
  ["sash", [...collars, "robe", "armarmour", "bracelet"]],
  ["armarmour", [...collars, "robe", "bracelet"]],
  ["bracelet", [...collars, "robe"]],
  ["gloves", [...collars, "robe", "ring"]],
  ["mask", collars],
  ["legarmour", ["tabi", "footarmour", "boots"]],
]);
const clearsBand = (left: string, right: string) =>
  bandPairs.get(left)?.includes(right) || bandPairs.get(right)?.includes(left);

// A forehead band leaves the collar free. Each outer layer still needs
// clearance for the other garments during turns and falls.
const clearOfJacket = [...footwear, "piercing", "ring", ...neckwear];
const bandOutfits = new Map([
  ["plate", clearOfJacket],
  ["rugged-flak-jacket", clearOfJacket],
  ["kitsune-armor", [...clearOfJacket, "skirt"]],
  ["robe", [...clearOfJacket, "mask"]],
  ["hooded-cloak", ["legarmour", "sash", ...neckwear]],
  [
    "scarf",
    [
      ...footwear,
      ...arms,
      "mask",
      "piercing",
      "sash",
      "skirt",
      ...collars,
      "hooded-cloak",
      "robe",
      "necklace",
      "beads",
    ],
  ],
  [
    "skirt",
    ["beads", "kitsune-armor", "legarmour", "mask", "necklace", "piercing", "scarf"],
  ],
]);

// The waist pouch needs clearance at the sides when the cloak swings.
const beltOutfits = new Map([
  [
    "scarf",
    [
      ...footwear,
      "crown",
      "glasses",
      "headband",
      "mask",
      "piercing",
      "ring",
      "gloves",
      "bracelet",
      "armarmour",
    ],
  ],
  ["hooded-cloak", ["crown", "glasses", "headband", "legarmour"]],
]);

const pinnedPendant = characterManifestReferenceValidator.parse(
  fitted.necklace.pinnedToCloak,
);

// A belt follows the chest cut. Greaves and padded shoes share the same
// lower leg, so they can be checked independently of the face and wrist layers.
const guardedLayers = new Set([
  "hood",
  "robe",
  "tabi",
  ...foxTails,
  ...foxEars,
  ...starterLayers,
  "wide-hat",
  "hooded-cloak",
  ...arms,
  ...collars,
  "sash",
  "scarf",
  "hood-horned",
  "helmet-horned",
  "skirt",
  "leather",
  "belt",
  "headband",
  "mask",
  "piercing",
  "glasses",
  "boots",
  "footarmour",
  "legarmour",
  "necklace",
  "beads",
  "crown",
  "gem",
]);
// Ignore independent regions when choosing a sleeve or necklace cut. The
// wardrobe still checks each part's slot, overlap and source revision.
const guardClearance = new Set([
  "hood",
  "robe",
  "tabi",
  ...foxTails,
  ...foxEars,
  "wide-hat",
  "ring",
  "sash",
  "skirt",
  "belt",
  "boots",
  "footarmour",
  "legarmour",
  "headband",
]);
const guardSleeveClearance = new Set([
  ...guardClearance,
  "scarf",
  "hood-horned",
  "helmet-horned",
  "glasses",
  "piercing",
  "mask",
  "crown",
  "necklace",
  "beads",
  "gem",
]);
const guardDrapeClearance = new Set([
  "leather",
  ...guardClearance,
  "hood-horned",
  "helmet-horned",
  ...arms,
  "glasses",
  "piercing",
  "mask",
  "crown",
  "gem",
]);
const guardHeadwearClearance = new Set([
  ...guardSleeveClearance,
  ...arms,
  "kitsune-armor",
  "leather",
  "plate",
]);
const hoodEarringClearance = new Set([...guardSleeveClearance, ...arms, "leather"]);
const guardCuts = new Map([
  ["sash", guardDrapeClearance],
  ["armarmour", guardSleeveClearance],
  ["bracelet", guardSleeveClearance],
  ["helmet-horned", guardHeadwearClearance],
  ["hood-horned", guardHeadwearClearance],
  ["hood", guardHeadwearClearance],
  ["piercing", guardHeadwearClearance],
  ["crown", guardHeadwearClearance],
]);
// The hood and helmet clear the jacket. Use the chest piece to select the
// chain length and sleeve shape, regardless of inventory order.
const fitsGuardedOutfit = (layers: readonly Layer[]) => {
  const has = (slot: string, id: string) =>
    layers.some((l) => l.slot === slot && l.profile === id);
  const helmet = has("HEAD", "helmet-horned");
  const hood = has("HEAD", "hood-horned");
  const jacket = has("CHEST", "leather");
  const skirt = has("LEGS", "skirt");
  const pants = has("LEGS", "pants");
  const guardedLegs = has("LEGS", "legarmour");
  const plate = has("CHEST", "plate");
  const waistSkirt = has("WAIST", "skirt");
  const belted = has("WAIST", "belt");
  const kitsune = has("CHEST", "kitsune-armor");
  const sash = has("WAIST", "sash");
  const armored = plate || kitsune;
  if (helmet && !armored && !jacket) return false;
  if (hood && !plate && !jacket) return false;
  if (skirt && !(jacket || plate)) return false;
  if (waistSkirt && (!(jacket || plate) || skirt)) return false;
  if (sash && !(armored || jacket)) return false;
  const cloak = has("CHEST", "hooded-cloak");
  const hat = has("HEAD", "wide-hat");
  // A cloak in another slot may conceal armor and needs a separate mantle cut.
  if (
    layers.some((l) => l.profile === "hooded-cloak") &&
    (!cloak || (!pants && !guardedLegs && !has("LEGS", "necklace")))
  )
    return false;
  const strand = layers.some((l) => l.profile === "beads");
  const shirtChain =
    strand &&
    !layers.some(
      (l) =>
        l.slot === "CHEST" || l.profile === "scarf" || headwear.includes(l.profile),
    ) &&
    layers.some((l) => l.profile === "necklace");
  // Some chest items supply a tail and lower garment over ordinary trousers.
  if (
    layers.some((l) => l.profile === foxTailShorts) &&
    !(pants && has("CHEST", foxTailShorts) && belted && has("FEET", "boots"))
  )
    return false;
  const armoredEars = kitsune && guardedLegs && has("HEAD", longFoxEars);
  const tailSkirt = has("LEGS", foxTailSkirt) || (pants && has("CHEST", foxTailSkirt));
  if (tailSkirt) {
    if (!belted || !has("FEET", "boots")) return false;
    if (
      layers.some(
        (l) =>
          l.slot === "CHEST" &&
          l.profile !== "shirt" &&
          l.profile !== foxTailSkirt &&
          l.profile !== "leather",
      )
    )
      return false;
  } else if (
    layers.some(
      (l) =>
        l.profile === foxTailSkirt ||
        (foxEars.includes(l.profile) &&
          !has("LEGS", foxTailPants) &&
          !(armoredEars && l.profile === longFoxEars)),
    )
  )
    return false;
  const tailPants = has("LEGS", foxTailPants);
  if (tailPants && !(plate && belted && has("FEET", "footarmour"))) return false;
  const robe = has("CHEST", "robe");
  const plainHood = has("HEAD", "hood");
  if (
    (robe || plainHood || has("FEET", "tabi")) &&
    !(robe && plainHood && pants && belted && has("FEET", "tabi"))
  )
    return false;
  const lower = pants || guardedLegs || skirt || tailSkirt;
  if (
    jacket &&
    !lower &&
    !(waistSkirt && has("FEET", "boots")) &&
    (belted || !(helmet || layers.some((l) => l.profile === "crown")))
  )
    return false;
  if (!lower && !belted && !waistSkirt && !jacket && !cloak && !hat && !shirtChain) {
    const cuff = plate && has("KEYSTONE", "bracelet");
    const headband = has("HEAD", "headband") && !layers.some((l) => l.slot === "CHEST");
    if (!cuff && !headband) return false;
  }
  const scarf = layers.some((l) => l.profile === "scarf");
  const chain = layers.some((l) => l.profile === "necklace");
  if (
    scarf &&
    (helmet ||
      (jacket && !hood) ||
      (strand && chain) ||
      (hood && plate && (strand || chain)))
  )
    return false;
  // The sleeve carries the cuff. A second chain sits below the strand
  // on the torso, while a scarf carries a single piece at its clasp.
  const stackedCuff = (jacket || armored) && has("KEYSTONE", "bracelet");
  const stackedChain =
    shirtChain ||
    ((jacket || plate || cloak) && strand) ||
    (scarf && (armored || jacket));
  const occupied = new Set<string>();
  for (const { slot, profile } of layers) {
    if (slot === "head" || slot === "beard") continue;
    if (!guardedLayers.has(profile)) return false;
    if (profile === "leather" && !jacket) return false;
    const region = contactRegions.get(profile);
    if (
      !region ||
      (slot === "HEAD" && (helmet || hood || profile === "hood")) ||
      (slot === "LEGS" && skirt)
    )
      continue;
    if (stackedCuff && profile === "bracelet") continue;
    if (stackedChain && profile === "necklace") continue;
    if (scarf && plate && profile === "beads") continue;
    if (occupied.has(region)) return false;
    occupied.add(region);
  }
  return true;
};

const starterAccessories = (layers: SpriteAppearance["layers"], anchor: string) =>
  layers.filter(
    ({ slot, profile }) =>
      slot !== "head" && profile !== anchor && !starterLayers.has(profile),
  );

// Keep the waist and neckline cuts local to a single pair. Full outfits
// and layered accessories have their own fitted variants.
export const starterPairFit = ({ body, layers }: SpriteAppearance) => {
  const anchor = layers.find(
    ({ slot, profile }) =>
      (slot === "CHEST" && profile === "leather") ||
      (slot === "WAIST" && profile === "belt") ||
      (slot === "FEET" && profile === "boots"),
  );
  if (!anchor) return;
  const pieces = starterAccessories(layers, anchor.profile);
  const [piece] = pieces;
  if (!piece || pieces.length !== 1) return;
  const { slot, profile } = piece;
  if (anchor.profile === "boots") {
    if (slot !== "LEGS") return;
    if (profile === "skirt") return "bootSkirt" as const;
    if (isFittedFoxTail(profile)) return "tailBoots" as const;
    return;
  }
  if (anchor.profile === "belt") {
    if (slot === "HEAD" && body === "female" && profile === longFoxEars)
      return "longBelt" as const;
    if (slot === "LEGS" && (profile === foxTailSkirt || profile === foxTailShorts))
      return "tailBelt" as const;
    return;
  }
  if (slot === "LEGS" && isFittedFoxTail(profile)) return "tailJacket" as const;
  if (slot !== "HEAD") return;
  if (raisedHoods.has(profile)) return "raisedHood" as const;
  if (profile === longFoxEars) return "longJacket" as const;
  if (profile === shortFoxEars || profile === "wide-hat")
    return body === "male" ? ("openCollar" as const) : ("closeSleeves" as const);
};

const fitsStarterSeparates = (appearance: SpriteAppearance) => {
  const { layers, body } = appearance;
  const has = (id: string) => layers.some(({ profile }) => profile === id);
  const leather = has("leather");
  const belt = has("belt");
  const band = has("headband");
  if (starterPairFit(appearance)) return true;
  if (leather || belt || band) {
    const anchor = leather ? "leather" : belt ? "belt" : "headband";
    const pieces = starterAccessories(layers, anchor);
    const [first, second] = pieces;
    // A fitted headpiece and a waist or tail piece occupy separate regions.
    if (pieces.length === 1 && first) {
      if (
        anchor === "headband" &&
        (first.profile === "crown" || foxTails.includes(first.profile))
      )
        return true;
      if (anchor === "belt") {
        // The long locks need the paired drape when worn with the female belt.
        if (body === "female" && first.profile === longFoxEars) return false;
        if (beltCuts.has(first.profile) || hasFittedFringe(first.profile)) return true;
      }
    }
    if (
      leather &&
      pieces.length === 1 &&
      (first?.profile === "skirt" ||
        first?.profile === "beads" ||
        first?.profile === "scarf" ||
        first?.profile === "sash" ||
        first?.profile === "plate" ||
        first?.profile === "hooded-cloak")
    )
      return true;
    if (pieces.length === 2 && first && second) {
      if (anchor === "headband") {
        if (clearsBand(first.profile, second.profile)) return true;
      } else if (layeredFits.has(layerKey(anchor, first.profile, second.profile)))
        return true;
    }
    const outfits = belt ? beltOutfits : bandOutfits;
    if (!leather && pieces.some(({ profile }) => outfits.has(profile))) {
      return (
        pieces.length <= 2 &&
        pieces.every((piece) => {
          const clear = outfits.get(piece.profile);
          return (
            !clear ||
            pieces.every((other) => other === piece || clear.includes(other.profile))
          );
        })
      );
    }
  }
  return layers.every(({ slot, profile }) => {
    if (
      slot === "head" ||
      starterLayers.has(profile) ||
      (slot && leatherSeparates.get(slot) === profile)
    )
      return true;
    if (!(leather || belt || band)) return false;
    if (profile === "crown") return !band;
    if (profile === "legarmour") return !has("tabi") && !has("footarmour");
    if (profile === "gloves") return true;
    if (profile === "armarmour" || profile === "bracelet") return !has("sash");
    if (profile === "beads" || profile === "sash") return !leather;
    return [
      "gem",
      "ring",
      "tabi",
      "footarmour",
      "piercing",
      "glasses",
      "necklace",
      "mask",
    ].includes(profile);
  });
};

const layeredLeatherOutfit = (head: "head-hard" | "head-soft") =>
  new Map([
    ...starterClothes(head),
    ...leatherSeparates,
    ["HAND_1", "armarmour"],
    ["HAND_2", "katana"],
    ["ITEM_1", "mask"],
    ["LEGS", "pants"],
  ]);

const layeredPlateOutfit = (head: "head-hard" | "head-soft") =>
  new Map([
    ...starterClothes(head),
    ["CHEST", "plate"],
    ["FEET", "boots"],
    ["HAND_1", "gloves"],
    ["HEAD", "helmet-horned"],
    ["ITEM_1", "shield"],
    ["LEGS", "legarmour"],
    ["WAIST", "sash"],
  ]);

const towerArcher = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["CHEST", "leather"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["hair", "hair-braid"],
  ["HAND", "bow"],
]);
const towerMystic = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["CHEST", "robe"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["BACK", "hooded-cloak"],
  ["hair", "hair-long"],
  ["HAND", "staff"],
]);
const akasumiGrunt = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "robe"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["FACE", "hood-sack"],
  ["HAND", "dagger"],
]);
const akasumiCaptain = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["CHEST", "robe"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["BACK", "hooded-cloak"],
  ["hair", "hair-long"],
  ["HAND", "fan"],
]);
const hyorinScout = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "leather"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["NECK", "scarf"],
  ["hair", "hair-short"],
  ["HAND", "sword"],
]);
const akikazeScout = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["shirt", "shirt"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "headband-tied"],
  ["hair", "hair-short"],
  ["HAND", "hammer"],
]);

const towerScout = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["shirt", "shirt-sleeveless"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["hair", "hair-ponytail"],
  ["HEAD", "kerchief"],
  ["HAND", "dagger"],
]);
const horizonCaptain = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "leather"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["BACK", "cloak"],
  ["beard", "beard-full"],
  ["hair", "hair-short"],
  ["HAND", "saber"],
]);
const akikazeCrossbow = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["CHEST", "leather"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "kerchief"],
  ["hair", "hair-braid"],
  ["HAND", "crossbow"],
]);
const hyorinCrossbow = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["shirt", "shirt"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "wide-hat"],
  ["hair", "hair-long"],
  ["HAND", "crossbow"],
]);
const horizonRunner = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["shirt", "shirt"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "kerchief"],
  ["hair", "hair-messy"],
  ["HAND", "club"],
]);
const horizonLookout = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["shirt", "shirt-sleeveless"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["HEAD", "wide-hat"],
  ["HAND", "axe"],
]);
const meiGuard = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "wind-robe"],
  ["feet", "sandals"],
  ["HEAD", "kerchief"],
  ["hair", "hair-short"],
  ["HAND", "scimitar"],
]);
const meiCaptain = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["CHEST", "wind-robe"],
  ["WAIST", "sash"],
  ["feet", "sandals"],
  ["hair", "hair-long"],
  ["NECK", "necklace"],
  ["HAND", "rapier"],
]);
const akasumiRunner = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["shirt", "shirt"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "kerchief"],
  ["hair", "hair-topknot"],
  ["HAND", "staff"],
]);

const towerKnight = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "chainmail"],
  ["legs", "pants"],
  ["ARMS", "armarmour"],
  ["SHINS", "legarmour"],
  ["feet", "boots"],
  ["HEAD", "helmet"],
  ["HAND", "sword"],
  ["OFFHAND", "shield"],
]);
const towerWarlord = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "chainmail"],
  ["legs", "pants"],
  ["SHINS", "legarmour"],
  ["feet", "boots"],
  ["BACK", "cloak"],
  ["HEAD", "helmet-horned"],
  ["HAND", "axe"],
]);
const akikazeGuard = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "leather"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "helmet"],
  ["HAND", "spear"],
]);
const akikazeCaptain = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["CHEST", "chainmail"],
  ["legs", "pants"],
  ["SHINS", "legarmour"],
  ["feet", "boots"],
  ["HEAD", "helmet-horned"],
  ["beard", "beard-long"],
  ["HAND", "axe"],
]);

const horizonScout = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["shirt", "shirt"],
  ["legs", "pants"],
  ["feet", "sandals"],
  ["bandana", "bandana"],
  ["hair", "hair-ponytail"],
  ["HAND", "dagger"],
]);
const hyorinCaptain = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["CHEST", "plate"],
  ["legs", "pants"],
  ["SHINS", "legarmour"],
  ["feet", "boots"],
  ["BACK", "hooded-cloak"],
  ["hair", "hair-long"],
  ["HAND", "katana"],
]);

const hyorinGuard = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["shirt", "shirt"],
  ["BACK", "cloak"],
  ["legs", "pants"],
  ["feet", "boots"],
  ["HEAD", "hood"],
  ["HAND", "spear"],
]);

const acolyteOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hair-topknot"],
  ["legs", "loose-training-trousers"],
  ["feet", "open-toe-training-sandals"],
  ["CHEST", "open-travel-kimono"],
  ["NECKLACE", "beads"],
  ["BELT", "sash"],
  ["HAND", "cloth-wrist-wraps"],
]);

const subakuCourtLayers = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["CHEST", "sleeved-segmented-cuirass"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "wrapped-forearm-plates"],
  ["SHINS", "legarmour"],
  ["hair", "hair-long"],
  ["HEAD", "pact-horns"],
  ["SASH", "hanging-side-sash"],
  ["BACK", "ragged-serpent-cloak"],
]);
const subakuPrinceOutfit = new Map([...subakuCourtLayers, ["HAND_1", "katana"]]);
const subakuPrincessOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["hair", "hair-long"],
  ["HEAD", "pact-horns"],
  ["CHEST", "open-travel-kimono"],
  ["SASH", "hanging-side-sash"],
  ["BACK", "ragged-serpent-cloak"],
  ["HAND_1", "fan"],
]);
const subakuGuardOutfit = new Map([...subakuCourtLayers, ["HAND_2", "shield"]]);
const subakuGeneralOutfit = new Map([
  ...subakuCourtLayers,
  ["NECK", "long-field-scarf"],
  ["HAND_1", "katana"],
  ["HAND_2", "katana"],
]);

const bansheeOutfit = new Map([
  ["body", "body"],
  ["head", "head-soft"],
  ["hair", "hairstyle-0f0698794a"],
  ["legs", "loose-training-trousers"],
  ["feet", "boots"],
  ["CHEST", "robe"],
  ["HEAD", "crown"],
  ["BACK", "plain-travel-cloak"],
  ["HAND", "gloves"],
]);

const frostWardenOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "pants"],
  ["CHEST", "close-segmented-armour"],
  ["ARMS", "armarmour"],
  ["LEGS", "legarmour"],
  ["FEET", "footarmour"],
  ["HAND", "gloves"],
  ["HEAD", "headwear-85d99e4047"],
  ["SHOULDERS", "field-shoulder-guards"],
]);

const severedDawnOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["CHEST", "plate"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "armarmour"],
  ["SHINS", "legarmour"],
  ["hair", "hair-long"],
  ["HEAD", "crown"],
  ["FACE", "smooth-face-mask"],
  ["NECK", "long-field-scarf"],
  ["BACK", "ragged-serpent-cloak"],
  ["HAND_1", "sword"],
]);

const godstormOutfit = new Map([
  ["body", "body"],
  ["head", "head-hard"],
  ["legs", "loose-training-trousers"],
  ["feet", "footarmour"],
  ["HAND", "gloves"],
  ["CHEST", "plate"],
  ["SHOULDERS", "field-shoulder-guards"],
  ["FOREARMS", "armarmour"],
  ["SHINS", "legarmour"],
  ["HEAD", "headwear-bb1602bcf7"],
  ["BACK", "ragged-serpent-cloak"],
  ["SASH", "ragged-guard-sash"],
  ["FACE", "mask"],
]);

const workshopOutfit = new Map([
  ["body", "body"],
  ["head", "head-round"],
  ["hair", "hair-pixie"],
  ["legs", "loose-field-trousers"],
  ["feet", "boots"],
  ["HAND", "fingerless-gloves"],
  ["CHEST", "court-coat"],
  ["NECK", "neck-wrap"],
  ["glasses", "glasses"],
  ["HEAD", "headwear-54ce832f68"],
]);

const archerEquipment = new Map([
  ["BACK", "archer-quiver"],
  ["HAND_1", "field-archer-bow"],
]);

const pairedEquipment = new Map([["HAND_1", "paired-katana"]]);

const patrolEquipment = new Map([["HAND_1", "patrol-leaf-spear"]]);

// The wardrobe and the fully equipped actor share garment cuts. Require
// the complete set of additional slots before using the equipped fit.
const uniformEquipment = new Map([
  [amethystOutfit, new Map([["HAND_1", "great-katana"]])],
  [specialistOutfit, pairedEquipment],
  [maskedCourierOutfit, pairedEquipment],
  [marauderOutfit, new Map([["HAND_1", "sword-arming"]])],
  [yamaOutfit, new Map([["HAND_1", "tide-trident"]])],
  [vanguardOutfit, new Map([["HAND_1", "cinder-sabre"]])],
  [dojigiriOutfit, new Map([["HAND_1", "great-katana"]])],
  [crownEchoOutfit, new Map([["HAND_1", "streamered-leaf-spear"]])],
  [flintOutfit, archerEquipment],
  [borealOutfit, archerEquipment],
  [thornOutfit, archerEquipment],
  [
    armsmasterOutfit,
    new Map([
      ["HAND_1", "axe"],
      ["HAND_2", "axe"],
      ["BACK", "back-polearm"],
    ]),
  ],
  [tenshiroOutfit, new Map([["BACK", "back-polearm"]])],
  [
    xerathOutfit,
    new Map([
      ["HAND_1", "cinder-sabre"],
      ["BACK", "back-polearm"],
    ]),
  ],
  [warriorMonkOutfit, new Map([["BACK", "back-mounted-staff"]])],
  [
    serpentCaptainOutfit,
    new Map([
      ["HAND_1", "serpent-broadsword"],
      ["HAND_2", "gem-rim-roundshield"],
    ]),
  ],
  [
    syndicateThiefOutfit,
    new Map([
      ["BACK", "backwear-a82035900a"],
      ["HAND_1", "katana"],
    ]),
  ],
  [
    violentOutlawOutfit,
    new Map([
      ["SHEATH", "hip-sheathed-knife"],
      ["HAND_1", "katana"],
    ]),
  ],
  [tempestMonkOutfit, patrolEquipment],
  [honorGuardOutfit, patrolEquipment],
  [
    serpentGuardOutfit,
    new Map([
      ["HAND_1", "patrol-leaf-spear"],
      ["HAND_2", "riveted-roundshield"],
    ]),
  ],
]);

const completeOutfits = {
  female: [
    specialistOutfit,
    horizonScout,
    hyorinCaptain,
    akikazeCrossbow,
    hyorinCrossbow,
    towerScout,
    towerArcher,
    towerMystic,
    akasumiCaptain,
    meiCaptain,
    new Map([
      ["body", "body"],
      ["head", "head-soft"],
      ["shirt", "shirt"],
      ["legs", "pants"],
      ["feet", "sandals"],
      ["HEAD", "hood"],
      ["HAND", "sickle"],
    ]),
    new Map([
      ["body", "body"],
      ["head", "head-soft"],
      ["shirt", "shirt"],
      ["legs", "pants"],
      ["feet", "sandals"],
      ["HEAD", "mask"],
      ["hair", "hair-ponytail"],
      ["HAND", "dagger"],
    ]),
    academyOutfit,
    veyraOutfit,
    yaraReedOutfit,
    ninjutsuSpecialistOutfit,
    mermaidJadeOutfit,
    moonShrineGuardianOutfit,
    nyraOutfit,
    miraOutfit,
    mizuOutfit,
    academyInstructorOutfit,
    ravenaOutfit,
    kazeOutfit,
    layeredPlateOutfit("head-soft"),
    layeredLeatherOutfit("head-soft"),
    subakuPrincessOutfit,
    bansheeOutfit,
    fieldCoatOutfit,
    hoodedFieldCoatOutfit,
    salvagerOutfit,
    pleiadesOutfit,
    snowOutfit,
    countessOutfit,
    peachSpiritOutfit,
    daybreakOutfit,
    threadDollOutfit,
    echoesOutfit,
    glasswrightOutfit,
    radiantOutfit,
    yokuboshiOutfit,
  ],
  male: [
    new Map([
      ["body", "body"],
      ["head", "head-hard"],
      ["legs", "loose-training-trousers"],
      ["feet", "boots"],
      ["HAND", "fingerless-gloves"],
      ["HEAD", "watch-coif"],
      ["FACE", "mask"],
      ["CHEST", "segmented-field-vest"],
      ["SASH", "ragged-guard-sash"],
      ["FOREARMS", "wrapped-forearm-plates"],
      ["SHINS", "bound-shin-guards"],
      ["HAND_1", "sickle"],
    ]),
    new Map([
      ["body", "body"],
      ["head", "head-soft"],
      ["hair", "hair-short"],
      ["legs", "field-wrap-trousers"],
      ["feet", "boots"],
      ["CHEST", "long-sleeved-field-wrap"],
      ["HEAD", "hood"],
      ["SHOULDERS", "field-shoulder-guards"],
      ["FOREARMS", "armarmour"],
      ["BELT", "field-sash-pouch"],
      ["SHINS", "bound-shin-guards"],
      ["ITEM_1", "scribe-kit"],
    ]),
    new Map([
      ["body", "body"],
      ["head", "head-hard"],
      ["legs", "loose-training-trousers"],
      ["feet", "footarmour"],
      ["HAND", "gloves"],
      ["CHEST", "plate"],
      ["SHOULDERS", "field-shoulder-guards"],
      ["FOREARMS", "armarmour"],
      ["SHINS", "legarmour"],
      ["HEAD", "headwear-6c7ff7217b"],
      ["SASH", "ragged-guard-sash"],
      ["FACE", "smooth-face-mask"],
      ["HAND_1", "bell-hammer"],
    ]),
    new Map([
      ["body", "body"],
      ["head", "head-soft"],
      ["HEAD", "watch-coif"],
      ["legs", "pants"],
      ["feet", "boots"],
      ["CHEST", "court-coat"],
      ["HAND", "gloves"],
      ["NECK", "neck-wrap"],
      ["FACE", "smooth-face-mask"],
      ["HAND_1", "resonance-fork"],
    ]),
    towerKnight,
    towerWarlord,
    akikazeGuard,
    akikazeCaptain,
    horizonRunner,
    horizonCaptain,
    horizonLookout,
    akasumiRunner,
    meiGuard,
    akasumiGrunt,
    hyorinScout,
    akikazeScout,
    new Map([
      ["body", "body"],
      ["head", "head-hard"],
      ["shirt", "shirt"],
      ["legs", "pants"],
      ["feet", "boots"],
      ["hair", "hair-short"],
      ["HAND", "dagger"],
    ]),
    hyorinGuard,
    new Map([
      ["body", "body"],
      ["head", "head-hard"],
      ["CHEST", "leather"],
      ["legs", "pants"],
      ["feet", "boots"],
      ["HEAD", "wide-hat"],
      ["HAND", "whip"],
    ]),
    sunaSeireiOutfit,
    wayfinderOutfit,
    oathkeeperOutfit,
    foundryWardenOutfit,
    crownLancerOutfit,
    thornAmbushCaptainOutfit,
    unmarkedStrayOutfit,
    subakuDemonPriestOutfit,
    cellarWardenOutfit,
    divineShishiOutfit,
    shishiOutfit,
    chuninOutlawOutfit,
    facelessStrayOutfit,
    thornBountyHunterOutfit,
    briggTuskOutfit,
    maskedChuninOutfit,
    facelessBladeOutfit,
    facelessShadowOutfit,
    fireGruntOutfit,
    furukiSpiritOutfit,
    unmarkedBladeOutfit,
    unmarkedShadowOutfit,
    waterGruntOutfit,
    winterCrowOutfit,
    anbuCoordinatorOutfit,
    crownTagwrightOutfit,
    sparrowAgentOutfit,
    vaultshadeGuardOutfit,
    shroudedTravellerOutfit,
    samuraiGuardOutfit,
    warCommanderOutfit,
    kaizenArakuroOutfit,
    motZoellaOutfit,
    waywardBladeOutfit,
    marauderOutfit,
    tenshiroOutfit,
    dojigiriOutfit,
    flintOutfit,
    crownEchoOutfit,
    tempestMonkOutfit,
    violentOutlawOutfit,
    syndicateThiefOutfit,
    warriorMonkOutfit,
    armsmasterOutfit,
    honorGuardOutfit,
    xerathOutfit,
    thornOutfit,
    yamaOutfit,
    serpentGuardOutfit,
    serpentCaptainOutfit,
    vanguardOutfit,
    borealOutfit,
    maskedCourierOutfit,
    bilgeCrewOutfit,
    forbiddenSorcererOutfit,
    wanderingSamuraiOutfit,
    sternCaptainOutfit,
    frostyPraiserOutfit,
    paleFangOutfit,
    crownRunnerOutfit,
    crownedCaptainOutfit,
    daigoOutfit,
    peteOutfit,
    sorinOutfit,
    anbuOutfit,
    layeredPlateOutfit("head-hard"),
    layeredLeatherOutfit("head-hard"),
    acolyteOutfit,
    subakuPrinceOutfit,
    subakuGuardOutfit,
    subakuGeneralOutfit,
    frostWardenOutfit,
    severedDawnOutfit,
    workshopOutfit,
    godstormOutfit,
    plateOutfit,
    windOutfit,
    examOutfit,
    sealwrightOutfit,
    rockveilOutfit,
    spiralScoutOutfit,
    spiralAdeptOutfit,
    fieldWrapOutfit,
    ghostOutfit,
    unmaskedCourtOutfit,
    maskedCourtOutfit,
    houndmasterOutfit,
    doormanOutfit,
    foundryOutfit,
    bellWatcherOutfit,
    stormEnforcerOutfit,
    subakuGruntOutfit,
    goroOutfit,
    sunPraiserOutfit,
    houseHeraldOutfit,
    curatorOutfit,
    cellarerOutfit,
    crownHeraldOutfit,
    lastWatchOutfit,
    crystalGuardianOutfit,
    zakkuOutfit,
    vulcanOutfit,
    wingedGuardOutfit,
    subakuLordOutfit,
    skyAbbotOutfit,
    gatemasterOutfit,
    skyglassOutfit,
    zombieVillagerOutfit,
    shipwrightOutfit,
    cooperOutfit,
    linenOutfit,
    jesterOutfit,
    sealbearerOutfit,
    keeperOutfit,
    clockworkOutfit,
    pulseOutfit,
    amethystOutfit,
    lostShinobiOutfit,
    tiedHeadbandOutfit,
    new Map(shipwrightOutfit).set("feet", "boots"),
  ],
};

// The pack straps and layered coats need extra clearance under the sash.
const toolFits = new Map([
  [
    "ragged-guard-sash",
    characterManifestReferenceValidator.parse(
      fitted["ragged-guard-sash"].withQuestTools,
    ),
  ],
  [
    "industrial-tank-pack",
    characterManifestReferenceValidator.parse(
      fitted["industrial-tank-pack"].withQuestTools,
    ),
  ],
  [
    "headband-tied",
    characterManifestReferenceValidator.parse(fitted["headband-tied"].withQuestTools),
  ],
]);
// Keep the lantern clear of the layered robe in idle. The longer hair sits inside the halo.
const radiantFits = new Map([
  ["body", characterManifestReferenceValidator.parse(fitted.body.withRadiantWheel)],
  [
    "ceremonial-wrap",
    characterManifestReferenceValidator.parse(
      fitted["ceremonial-wrap"].withRadiantWheel,
    ),
  ],
  [
    "loose-training-trousers",
    characterManifestReferenceValidator.parse(
      fitted["loose-training-trousers"].withRadiantWheel,
    ),
  ],
  [
    "hair-wavy",
    characterManifestReferenceValidator.parse(fitted["hair-wavy"].withRadiantWheel),
  ],
]);
// The mask, cuffs and short hems meet the metal joints only as a complete set.
const trialFits = new Map([
  [
    "gloves",
    characterManifestReferenceValidator.parse(fitted.gloves.withClockworkMask),
  ],
  [
    "smooth-face-mask",
    characterManifestReferenceValidator.parse(
      fitted["smooth-face-mask"].withClockworkMask,
    ),
  ],
  [
    "headband-tied",
    characterManifestReferenceValidator.parse(
      fitted["headband-tied"].withClockworkMask,
    ),
  ],
]);
const clockworkFits = new Map([
  ...trialFits,
  [
    "field-wrap-top",
    characterManifestReferenceValidator.parse(
      fitted["field-wrap-top"].withClockworkMask,
    ),
  ],
  [
    "panelled-field-trousers",
    characterManifestReferenceValidator.parse(
      fitted["panelled-field-trousers"].withClockworkMask,
    ),
  ],
  [
    "open-toe-training-sandals",
    characterManifestReferenceValidator.parse(
      fitted["open-toe-training-sandals"].withClockworkMask,
    ),
  ],
]);
// Both trial forms share the head and hands. Keep each suit's leg joints paired with its boots.
const pulseFits = new Map([
  ...trialFits,
  ["plate", characterManifestReferenceValidator.parse(fitted.plate.withPulsePlates)],
  [
    "footarmour",
    characterManifestReferenceValidator.parse(fitted.footarmour.withPulsePlates),
  ],
  [
    "long-field-scarf",
    characterManifestReferenceValidator.parse(
      fitted["long-field-scarf"].withPulsePlates,
    ),
  ],
  [
    "panelled-field-trousers",
    characterManifestReferenceValidator.parse(
      fitted["panelled-field-trousers"].withPulsePlates,
    ),
  ],
]);
const amethystFits = new Map([
  ...trialFits,
  ["plate", characterManifestReferenceValidator.parse(fitted.plate.withAmethystPlates)],
  [
    "footarmour",
    characterManifestReferenceValidator.parse(fitted.footarmour.withAmethystPlates),
  ],
  [
    "ragged-guard-sash",
    characterManifestReferenceValidator.parse(
      fitted["ragged-guard-sash"].withAmethystPlates,
    ),
  ],
  [
    "panelled-field-trousers",
    characterManifestReferenceValidator.parse(
      fitted["panelled-field-trousers"].withAmethystPlates,
    ),
  ],
]);
const mysticFits = new Map([["hooded-cloak", foldedCloak]]);
const tuckedKerchief = new Map([
  [
    "kerchief",
    characterManifestReferenceValidator.parse(fitted.kerchief.withTuckedHair),
  ],
]);
const narrowCloak = new Map([
  [
    "cloak",
    characterManifestReferenceValidator.parse(fitted.cloak.withNarrowShoulders),
  ],
]);
// The raised collar covers the scarf knot while leaving its tails visible.
const subakuCourtFits = new Map([
  [
    "ragged-serpent-cloak",
    characterManifestReferenceValidator.parse(
      fitted["ragged-serpent-cloak"].withRaisedCollar,
    ),
  ],
  [
    "pact-horns",
    characterManifestReferenceValidator.parse(fitted["pact-horns"].withLongHair),
  ],
]);
const workshopCoat = characterManifestReferenceValidator.parse(
  fitted["court-coat"].withWorkshopCoat,
);

/** Only the complete workshop outfit uses the shorter body and oversized head. */
export const usesWorkshopProportions = (coat?: CharacterManifestReference) =>
  coat?.sha256 === workshopCoat.sha256;

const openEyeHood = new Map([
  [
    "hood-sack",
    characterManifestReferenceValidator.parse(fitted["hood-sack"].withEyeOpenings),
  ],
]);
const facelessFits = new Map([
  [
    "rounded-hood",
    characterManifestReferenceValidator.parse(fitted["rounded-hood"].withSlitVisor),
  ],
  [
    "smooth-face-mask",
    characterManifestReferenceValidator.parse(fitted["smooth-face-mask"].withSlitVisor),
  ],
]);
const outfitFits = new Map([
  [facelessBladeOutfit, facelessFits],
  [facelessShadowOutfit, facelessFits],
  [facelessStrayOutfit, facelessFits],
  // The bracers replace both cuffs. The coat hem covers the trouser pouch.
  [
    flintOutfit,
    new Map([
      [
        "long-sleeved-field-coat",
        characterManifestReferenceValidator.parse(
          fitted["long-sleeved-field-coat"].withArcherGuards,
        ),
      ],
      [
        "loose-training-trousers",
        characterManifestReferenceValidator.parse(
          fitted["loose-training-trousers"].withArcherGuards,
        ),
      ],
      [
        "fingerless-gloves",
        characterManifestReferenceValidator.parse(
          fitted["fingerless-gloves"].withArcherGuards,
        ),
      ],
    ]),
  ],
  [
    unmarkedStrayOutfit,
    new Map([
      [
        "ragged-wrap-tunic",
        characterManifestReferenceValidator.parse(
          fitted["ragged-wrap-tunic"].withWristWraps,
        ),
      ],
    ]),
  ],
  // The flared mantle needs a steeper bow angle against the quiver.
  [
    borealOutfit,
    new Map([
      [
        "field-archer-bow",
        characterManifestReferenceValidator.parse(
          fitted["field-archer-bow"].withFrayedMantle,
        ),
      ],
    ]),
  ],
  [
    workshopOutfit,
    new Map([
      ["court-coat", workshopCoat],
      [
        "glasses",
        characterManifestReferenceValidator.parse(fitted.glasses.withWorkshopCoat),
      ],
    ]),
  ],
  // The tall breastplate closes the neck beneath the visor. The shorter
  // cloak collar leaves room for the helmet to turn.
  [
    godstormOutfit,
    new Map([
      [
        "plate",
        characterManifestReferenceValidator.parse(fitted.plate.withAmethystPlates),
      ],
      [
        "footarmour",
        characterManifestReferenceValidator.parse(fitted.footarmour.withAmethystPlates),
      ],
      [
        "ragged-serpent-cloak",
        characterManifestReferenceValidator.parse(
          fitted["ragged-serpent-cloak"].withBlossomWheel,
        ),
      ],
    ]),
  ],
  [
    severedDawnOutfit,
    new Map([
      [
        "hair-long",
        characterManifestReferenceValidator.parse(fitted["hair-long"].withFoldedHood),
      ],
      [
        "long-field-scarf",
        characterManifestReferenceValidator.parse(
          fitted["long-field-scarf"].underCloak,
        ),
      ],
      [
        "ragged-serpent-cloak",
        characterManifestReferenceValidator.parse(
          fitted["ragged-serpent-cloak"].withRaisedCollar,
        ),
      ],
    ]),
  ],
  [
    frostWardenOutfit,
    new Map([
      [
        "headwear-85d99e4047",
        characterManifestReferenceValidator.parse(
          fitted["headwear-85d99e4047"].withLowerVisor,
        ),
      ],
    ]),
  ],
  [
    bansheeOutfit,
    new Map([
      ["crown", characterManifestReferenceValidator.parse(fitted.crown.withWideHat)],
    ]),
  ],
  [subakuPrinceOutfit, subakuCourtFits],
  [subakuPrincessOutfit, subakuCourtFits],
  [subakuGuardOutfit, subakuCourtFits],
  [
    subakuGeneralOutfit,
    new Map(subakuCourtFits).set(
      "long-field-scarf",
      characterManifestReferenceValidator.parse(fitted["long-field-scarf"].underCloak),
    ),
  ],
  // The wraps replace the flared cuffs. The open skirt covers the trouser pouch.
  [
    acolyteOutfit,
    new Map([
      [
        "open-travel-kimono",
        characterManifestReferenceValidator.parse(
          fitted["open-travel-kimono"].withWristWraps,
        ),
      ],
      [
        "loose-training-trousers",
        characterManifestReferenceValidator.parse(
          fitted["loose-training-trousers"].underTravelKimono,
        ),
      ],
      ["sash", characterManifestReferenceValidator.parse(fitted.sash.overArmor)],
    ]),
  ],
  // Wing geometry belongs to the wing slot, independent of hair and dye choices.
  [
    wingedGuardOutfit,
    new Map([
      [
        "ragged-serpent-cloak",
        characterManifestReferenceValidator.parse(
          fitted["ragged-serpent-cloak"].withFoldedWings,
        ),
      ],
    ]),
  ],
  // The lowered collar leaves the jaw visible beneath the floral halo.
  [
    divineShishiOutfit,
    new Map([
      [
        "ragged-serpent-cloak",
        characterManifestReferenceValidator.parse(
          fitted["ragged-serpent-cloak"].withBlossomWheel,
        ),
      ],
    ]),
  ],
  [
    horizonScout,
    new Map([
      [
        "bandana",
        characterManifestReferenceValidator.parse(fitted.bandana.withPonytail),
      ],
    ]),
  ],
  [
    hyorinCaptain,
    new Map([
      [
        "hair-long",
        characterManifestReferenceValidator.parse(fitted["hair-long"].withFoldedHood),
      ],
      ["hooded-cloak", foldedCloak],
    ]),
  ],
  [towerWarlord, narrowCloak],
  [hyorinGuard, narrowCloak],
  [horizonCaptain, narrowCloak],
  [akikazeCrossbow, tuckedKerchief],
  [towerScout, tuckedKerchief],
  [horizonRunner, tuckedKerchief],
  [akasumiRunner, tuckedKerchief],
  [meiGuard, tuckedKerchief],
  [akasumiGrunt, openEyeHood],
  [dojigiriOutfit, openEyeHood],
  [towerMystic, mysticFits],
  [akasumiCaptain, mysticFits],
  [hyorinScout, new Map([["scarf", lowScarf]])],
  [
    akikazeScout,
    new Map([
      [
        "headband-tied",
        characterManifestReferenceValidator.parse(
          fitted["headband-tied"].withClockworkMask,
        ),
      ],
    ]),
  ],
  [pulseOutfit, pulseFits],
  [amethystOutfit, amethystFits],
  [clockworkOutfit, clockworkFits],
  [radiantOutfit, radiantFits],
  [
    yokuboshiOutfit,
    new Map([
      ...radiantFits,
      [
        "ceremonial-wrap",
        characterManifestReferenceValidator.parse(
          fitted["ceremonial-wrap"].withCeremonialPlate,
        ),
      ],
      [
        "close-segmented-armour",
        characterManifestReferenceValidator.parse(
          fitted["close-segmented-armour"].withCeremonialPlate,
        ),
      ],
    ]),
  ],
  [echoesOutfit, echoFits],
  [glasswrightOutfit, echoFits],
  [sealbearerOutfit, toolFits],
  [keeperOutfit, toolFits],
]);

type Lookup = (id: string) => CharacterManifestReference | null | undefined;

/** Standalone bundles have exact source references and need no extra media reads. */
export const fittedModelReferences = (
  appearance: SpriteAppearance,
  reference: Lookup,
) => {
  const outfit = fittedOutfit(appearance, reference);
  if (!outfit) return;
  for (const id of outfit.keys()) {
    const fit = fittings.get(id);
    if (fit && reference(id)?.sha256 !== fit.source) return;
  }
  return outfit;
};

/** The design editor labels its selected layer "preview" and omits the
 * garments it covers. Use the worn slots for fit selection, coverage and dyes.
 * A changed definition must still be rendered from the staff draft. */
export const resolveFittedDesignPreview = async (
  appearance: SpriteAppearance,
  reference: Lookup,
  drafts: ReadonlyMap<string, CharacterModelProfile>,
) => {
  const selected = appearance.layers.find((layer) => layer.slot === "preview");
  if (!selected || drafts.size !== 1 || appearance.layers.length === 1) return;
  const draft = drafts.get(selected.profile);
  const source = reference(selected.profile);
  if (!draft || draft.profile !== selected.profile || source?.format !== "model")
    return;
  const slot =
    draft.metadata.category === "head"
      ? "head"
      : Array.from(fittedSlots).find(([, ids]) => ids.includes(selected.profile))?.[0];
  if (!slot) return;
  // Standalone scenes never need the registration and wardrobe defaults.
  const { resolveSpriteAppearance, withSpriteEquipment } = await import(
    "@/libs/characterSprites/appearance"
  );
  const starter = resolveSpriteAppearance({
    gender: appearance.body === "female" ? "Female" : "Male",
  });
  const worn = withSpriteEquipment(
    starter,
    appearance.layers.map((layer) =>
      layer === selected ? { ...selected, slot } : layer,
    ),
  );
  const fitted = await resolveFittedModelReferences(worn, reference);
  if (!fitted) return;
  // Reuse the immutable source when the editor still has it cached.
  // Compare artwork rather than presentation so a poster edit keeps the fit.
  const lease = acquireCharacterModelProfile(selected.profile, source);
  try {
    // A draft can still be inspected when the optional comparison source is offline.
    const original = await lease.resource.catch(() => undefined);
    if (!original) return;
    const matches = await matchesFittedArtwork(
      draft,
      selected.color,
      [await fittedArtworkFingerprint(original)],
      original.metadata.defaultColor,
    );
    return matches ? { appearance: worn, references: fitted } : undefined;
  } finally {
    lease.release();
  }
};

// A second copy covers exactly the same surface, including both arms for
// guards. Held weapons have independent sockets and must retain both copies.
const sharedSurfaces = new Set([
  "mask",
  "necklace",
  "gem",
  "crown",
  "skirt",
  "armarmour",
  "piercing",
  "ring",
  "glasses",
  "beads",
  "bracelet",
  "gloves",
]);

const surfaceSlots = new Set<string>([...ItemSlots, "piercing", "glasses"]);
const surfaceOrder = (slot: string) =>
  slot === "piercing" || slot === "glasses" ? "" : slot;

/** Keep uniform fits intact. For overlapping copies in player equipment,
 * use the last dye in canonical inventory order over the wardrobe default.
 * Preserve the saved layers so removing an item reveals the underlying dye. */
export const resolveFittedOutfit = async (
  appearance: SpriteAppearance,
  reference: Lookup,
) => {
  const exact = await resolveFittedModelReferences(appearance, reference);
  if (exact) return { appearance, references: exact };
  if (!appearance.layers.some((layer) => layer.slot === "shirt")) return;
  const occupied = new Set<string>();
  const chosen = new Map<string, Layer>();
  let overlap = false;
  for (const layer of appearance.layers) {
    const { slot, profile, mirror } = layer;
    if (!slot || occupied.has(slot)) return;
    occupied.add(slot);
    if (!sharedSurfaces.has(profile)) continue;
    if (
      !surfaceSlots.has(slot) ||
      !fitsSlot(slot, profile) ||
      Boolean(mirror) !== (slot === "HAND_2")
    )
      return;
    const previous = chosen.get(profile);
    if (previous) {
      overlap = true;
      if (
        previous.slot &&
        surfaceOrder(previous.slot).localeCompare(surfaceOrder(slot)) > 0
      )
        continue;
    }
    chosen.set(profile, layer);
  }
  if (!overlap) return;
  const worn = {
    ...appearance,
    layers: appearance.layers.filter(
      (layer) => !chosen.has(layer.profile) || chosen.get(layer.profile) === layer,
    ),
  };
  const references = await resolveFittedModelReferences(worn, reference);
  if (references) return { appearance: worn, references };
};

const identitySlots = new Set([
  "body",
  "head",
  "shirt",
  "legs",
  "feet",
  "hair",
  "beard",
]);

/** A conflicting accessory must not replace the player's body or locomotion.
 * Resolve complete sets first, then retain compatible layers in dressing order.
 * Only the rendered view changes. Design previews need the authored rig. */
export const resolveWornOutfit = async (
  appearance: SpriteAppearance,
  reference: Lookup,
) => {
  const full = await resolveFittedOutfit(appearance, reference);
  if (full || appearance.layers.some(({ slot }) => slot === "preview")) return full;
  const base = appearance.layers.filter(({ slot }) => slot && identitySlots.has(slot));
  if (
    base.length === appearance.layers.length ||
    !base.some(({ slot, profile }) => slot === "body" && profile === "body") ||
    !base.some(({ slot, profile }) => slot === "shirt" && profile === "shirt") ||
    !base.some(({ slot }) => slot === "head")
  )
    return;
  let worn = await resolveFittedOutfit({ ...appearance, layers: base }, reference);
  if (!worn) return;
  for (const layer of appearance.layers) {
    if (layer.slot && identitySlots.has(layer.slot)) continue;
    const candidate = await resolveFittedOutfit(
      {
        ...appearance,
        layers: [...worn.appearance.layers, layer],
      },
      reference,
    );
    if (candidate) worn = candidate;
  }
  return worn;
};

/** Keep the whole outfit on one skeleton, including when a staff publication changes only a poster or an unused default dye. */
export const resolveFittedModelReferences = async (
  appearance: SpriteAppearance,
  reference: Lookup,
) => {
  const outfit = fittedOutfit(appearance, reference);
  if (!outfit) return;
  const checks: (() => Promise<boolean>)[] = [];
  for (const { profile, color } of appearance.layers) {
    const fit = fittings.get(profile);
    if (!fit) continue;
    const source = reference(profile);
    if (!source) return;
    if (source.sha256 === fit.source) continue;
    if (!fit.artwork || source.format !== "model") return;
    const artwork = fit.artwork;
    checks.push(() =>
      checkPublishedDye(profile, source, color, artwork, fit.defaultColor),
    );
  }
  if (!checks.length) return outfit;
  return (await Promise.all(checks.map((check) => check()))).every(Boolean)
    ? outfit
    : undefined;
};

const checkPublishedDye = async (
  id: string,
  source: CharacterManifestReference,
  color: string,
  artwork: readonly string[],
  defaultColor: string | undefined,
) => {
  const lease = acquireCharacterModelProfile(id, source);
  try {
    return await matchesFittedArtwork(
      await lease.resource,
      color,
      artwork,
      defaultColor,
    );
  } finally {
    lease.release();
  }
};

/** An explicit dye can override the published default only when the garment has that swatch. */
export const matchesFittedArtwork = async (
  model: CharacterModelProfile,
  color: string,
  artwork: readonly string[],
  defaultColor: string | undefined,
) => {
  if (
    model.metadata.defaultColor !== defaultColor &&
    !Object.hasOwn(model.metadata.materialPalette ?? {}, color)
  )
    return false;
  return artwork.includes(await fittedArtworkFingerprint(model));
};

const fingerprints = new WeakMap<CharacterModelProfile, Promise<string>>();

/** Bind a fit to both bodies, all detail levels, attachments, occlusion rules and palettes. */
export const fittedArtworkFingerprint = (model: CharacterModelProfile) => {
  const cached = fingerprints.get(model);
  if (cached) return cached;
  const {
    presentation: _presentation,
    metadata: { defaultColor: _defaultColor, ...metadata },
    ...profile
  } = model;
  const bytes = new TextEncoder().encode(canonicalJson({ ...profile, metadata }));
  const pending = crypto.subtle
    .digest("SHA-256", bytes)
    .then((hash) =>
      Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
    );
  fingerprints.set(model, pending);
  void pending.catch(() => fingerprints.delete(model));
  return pending;
};

// These public recipes deliberately omit inventory slots. Match the entire uniform
// so a preview or incomplete saved outfit cannot opt into the anonymous fit.
const anonymousUniforms = new Set([
  canonicalJson(anonymousSpriteAppearance()),
  canonicalJson(anonymousSpriteAppearance(true)),
]);

const extraLayer = /^extra-[a-f0-9]{8}-[a-f0-9]{3}$/;
/** Match stacked draft pieces to distinct inventory slots without changing the saved recipe.
 * A flexible piece such as a crown can move to KEYSTONE when a hood needs HEAD. */
const stackedOutfit = (appearance: SpriteAppearance) => {
  const assigned = new Map<string, Layer>();
  const layers = appearance.layers.filter(
    ({ slot }) =>
      slot &&
      (extraLayer.test(slot) ||
        wardrobeGroups.has(slot) ||
        playgroundAccessory.test(slot) ||
        slot === "weapon-right"),
  );
  const occupied = new Set(appearance.layers.map((layer) => layer.slot));
  if (
    occupied.size !== appearance.layers.length ||
    new Set(layers.map((layer) => layer.profile)).size !== layers.length
  )
    return;
  for (const { slot } of layers) {
    const group = slot && wardrobeGroups.get(slot);
    if (group && occupied.has(group)) return;
  }
  const place = (layer: Layer, visited: Set<string>): boolean => {
    for (const slot of ItemSlots) {
      // A stacked glove and guard can share the arms via a hand and an item
      // slot. Only mirrored pieces can occupy the second hand.
      if (
        visited.has(slot) ||
        occupied.has(slot) ||
        Boolean(layer.mirror) !== (slot === "HAND_2") ||
        !fitsSlot(slot, layer.profile)
      )
        continue;
      visited.add(slot);
      const current = assigned.get(slot);
      if (current && !place(current, visited)) continue;
      assigned.set(slot, layer);
      return true;
    }
    return false;
  };
  for (const layer of layers) {
    if (
      !layer.slot ||
      (!extraLayer.test(layer.slot) && !fitsSlot(layer.slot, layer.profile))
    )
      return;
    if (!place(layer, new Set())) return;
  }
  const slots = new Map([...assigned].map(([slot, layer]) => [layer, slot]));
  return {
    ...appearance,
    layers: appearance.layers.map((layer) => {
      const slot = slots.get(layer);
      return slot ? { ...layer, slot } : layer;
    }),
  };
};

/** Preserve exact uniform fits, then check independent hand sockets outside garment clearance. */
const fittedOutfit = (recipe: SpriteAppearance, reference: Lookup) => {
  const exact = fittedGarments(recipe, reference);
  if (exact || !recipe.layers.some(({ slot }) => slot === "shirt")) return exact;
  const sockets = new Map<string, CharacterManifestReference>();
  const layers: SpriteAppearance["layers"] = [];
  const occupied = new Set<string>();
  for (const layer of recipe.layers) {
    const { slot, profile, mirror } = layer;
    if (!slot || occupied.has(slot)) return;
    occupied.add(slot);
    const allowed = rigidSlots.get(profile);
    if (!allowed) {
      layers.push(layer);
      continue;
    }
    const group =
      slot === "HAND_2" ? "HAND_1" : /^ITEM_[1-6]$/.test(slot) ? "ITEM_1" : slot;
    const fit = fittings.get(profile);
    if (
      !allowed.includes(group) ||
      Boolean(mirror) !== (slot === "HAND_2") ||
      !fit ||
      !usesCanonicalHands(profile)
    )
      return;
    sockets.set(profile, fit.manifest);
  }
  if (!sockets.size) return;
  const outfit = fittedGarments({ ...recipe, layers }, reference);
  if (!outfit) return;
  for (const [profile, manifest] of sockets) outfit.set(profile, manifest);
  return outfit;
};

// These published traits use the fitted skin itself. A revised or recolored
// design keeps its authored surface and must load through the original rig.
const skinMarks = new Map([
  ["scar", "195d276397fc1a86ce888b222522f3654788bdd0cc31a401c73ed10564c11158"],
  ["tattoo", "da15ddbb9cf4a174b2fa94bc981ceef3deb79c16b2fb2657a8f4a8255fae8a29"],
]);
const fittedGarments = (recipe: SpriteAppearance, reference: Lookup) => {
  let source = recipe;
  for (const [id, digest] of skinMarks) {
    const mark = recipe.layers.find(({ slot }) => slot === id);
    if (!mark) continue;
    if (
      mark.profile !== id ||
      mark.color !== "black" ||
      mark.mirror ||
      mark.materialColors ||
      reference(id)?.sha256 !== digest
    )
      return;
    source = { ...source, layers: source.layers.filter((layer) => layer !== mark) };
  }
  const appearance = source.layers.some(({ slot }) => slot && extraLayer.test(slot))
    ? stackedOutfit(source)
    : source;
  if (!appearance) return;
  if (!appearance.layers[0]?.slot) {
    if (!anonymousUniforms.has(canonicalJson(appearance))) return;
    const uniform = new Map<string, CharacterManifestReference>();
    for (const { profile } of appearance.layers) {
      const shape = fittings.get(profile)?.manifest;
      if (!shape) return;
      uniform.set(profile, shape);
    }
    return uniform;
  }
  const matchedSet = completeOutfits[appearance.body].find((outfit) => {
    const extra =
      appearance.layers.length === outfit.size
        ? undefined
        : uniformEquipment.get(outfit);
    if (appearance.layers.length !== outfit.size + (extra?.size ?? 0)) return false;
    return appearance.layers.every(
      ({ slot, profile }) => slot && (outfit.get(slot) ?? extra?.get(slot)) === profile,
    );
  });
  // Keep replaced layers for dye and revision checks. Only geometry left
  // visible by the fitted manifests' replacement slots needs clearance.
  const coversHair = appearance.layers.some(({ profile }) =>
    headwear.includes(profile),
  );
  const replacesHair = appearance.layers.some(({ profile }) =>
    hasFittedFringe(profile),
  );
  const coversWrap =
    coversHair ||
    appearance.layers.some(
      ({ profile }) => profile === "crown" || profile === "headband",
    );
  const coversBeard = appearance.layers.some(({ profile }) => profile === "mask");
  // A visible wrap has its own clearance check. Keep its saved layer in
  // the manifest set without counting it as another overlapping garment.
  if (
    !matchedSet &&
    !coversWrap &&
    appearance.layers.some(({ slot }) => slot === "bandana") &&
    !fitsWardrobeBandana(appearance.layers)
  )
    return;
  const visibleLayers = appearance.layers.filter(
    ({ slot }) =>
      !(replacesHair && slot === "hair") &&
      slot !== "bandana" &&
      !(coversBeard && slot === "beard"),
  );
  const variants = matchedSet && outfitFits.get(matchedSet);
  const guarded = !matchedSet && fitsGuardedOutfit(visibleLayers);
  const separates = guarded || (!matchedSet && fitsStarterSeparates(appearance));
  const slots = new Set<string>();
  const accessories = new Set<string>();
  const result = new Map<string, CharacterManifestReference>();
  let head: string | undefined;
  for (const layer of appearance.layers) {
    const { profile, slot } = layer;
    if (
      !slot ||
      slots.has(slot) ||
      Boolean(layer.mirror) !==
        ((slot === "HAND_2" && (!!matchedSet || armGarment(profile))) ||
          (slot === "OFFHAND" && !!matchedSet))
    )
      return;
    const fit = fittings.get(profile);
    // A replacement fringe reads the published hair palette but never draws
    // the underlying locks. Uncovered hair still requires a fitted mesh.
    if (slot === "hair" && replacesHair && !matchedSet) {
      const hair = fit?.manifest ?? reference(profile);
      if (hair?.format !== "model" || hair.category !== "hair") return;
      slots.add(slot);
      result.set(profile, hair);
      continue;
    }
    if (!fit) return;
    slots.add(slot);
    result.set(profile, variants?.get(profile) ?? fit.manifest);
    if (matchedSet || (slot === "bandana" && profile === "bandana")) continue;
    if (slot === "head") {
      if (!bareHeads.has(profile)) return;
      head = profile;
    } else if (
      !fitsSlot(slot, profile) &&
      !(
        guarded &&
        slot === "CHEST" &&
        (profile === foxTailSkirt || profile === foxTailShorts)
      ) &&
      !(separates && leatherSeparates.get(slot) === profile)
    )
      return;
    if (profile !== "shirt" && profile !== "pants" && profile !== "sandals") {
      let location = contactRegions.get(profile) ?? profile;
      const fits = pairedFits.get(profile);
      if (fits) {
        const inner = appearance.layers.find((other) => fits.has(other.profile));
        if (inner) {
          // Only an accessory plate can sit over a top. A wardrobe top still
          // competes with the inventory chest slot.
          if (profile === "plate" && (wardrobeGroups.get(slot) ?? slot) === "CHEST")
            return;
          const shape = layerShape(
            visibleLayers,
            layer,
            inner,
            fits,
            starterLayers,
            layerClearance(profile, inner.profile),
            !guarded
              ? undefined
              : profile === "piercing" && inner.profile === "hood-horned"
                ? hoodEarringClearance
                : guardCuts.get(profile),
          );
          if (!shape) return;
          result.set(profile, shape);
          location = profile;
        }
      }
      const shapes = neckDrapes.get(profile);
      if (shapes) {
        const garment =
          (guarded &&
            appearance.layers.find(
              (l) => l.slot === "CHEST" && shapes.has(l.profile),
            )) ||
          appearance.layers.find((layer) => shapes.has(layer.profile));
        if (garment) {
          const shape = layerShape(
            visibleLayers,
            layer,
            garment,
            shapes,
            drapeBase,
            drapeClearance(profile, garment.profile),
            guarded ? guardDrapeClearance : undefined,
          );
          if (!shape) return;
          result.set(profile, shape);
          location = profile === "necklace" ? "pendant" : profile;
        }
      }
      if (
        separates &&
        profile === "belt" &&
        appearance.layers.some(({ profile }) => profile === "skirt")
      )
        location = "belt";
      if (accessories.has(location)) return;
      accessories.add(location);
    }
  }
  if (separates && starterPairFit(appearance) === "raisedHood") {
    for (const [hood, shape] of raisedHoods)
      if (result.has(hood)) result.set(hood, shape);
  }
  // The leather front closes over the loose chain. Pin the pendant to the
  // outside panel regardless of which slot supplied the jewelry.
  if (result.has("leather") && result.has("necklace"))
    result.set("necklace", pinnedPendant);
  if (matchedSet) return result;
  // A strand resting directly on the shirt needs the longer chain, too.
  if (
    result.get("necklace") === lowerPendant &&
    result.get("beads") === fittings.get("beads")?.manifest
  )
    result.set("necklace", strandPendant);
  if (separates && result.has("leather") && result.has("sash"))
    result.set("sash", jacketSash);
  // Headwear uses the complete scalp when the character has no hair layer.
  if (!slots.has("hair")) {
    if (!head) return;
    const bare = bareHeads.get(head);
    if (!bare) return;
    result.set(head, bare);
  }
  const beard = visibleLayers.find(({ slot }) => slot === "beard");
  if (beard) {
    const cut = beardFitFor(beard.profile, visibleLayers);
    if (
      visibleLayers.some(
        ({ slot, profile }) =>
          slot !== "head" &&
          slot !== "beard" &&
          slot !== "hair" &&
          !clearOfBeard.has(profile) &&
          profile !== cut?.headwear &&
          profile !== cut?.chest &&
          !(cut?.scarf && profile === "scarf") &&
          !cut?.jewelry.has(profile) &&
          !beardClearance.get(profile)?.has(beard.profile),
      )
    )
      return;
    const shape = openCollarBeards.get(beard.profile);
    if (!shape) return;
    result.set(beard.profile, shape);
    // The folded cloak needs the longer outer chain to clear the beads
    // when the neckline drops. A scarf on a shirt covers the short chain.
    if (cut?.chest === "hooded-cloak" && cut.jewelry.size === 2)
      result.set("necklace", outerPendant);
    if (cut?.scarf && result.get("necklace") === lowerPendant)
      result.set("necklace", strandPendant);
  }
  if (
    result.has("hooded-cloak") &&
    (rollsCloakRim(visibleLayers) ||
      (result.has("necklace") && (result.has("kitsune-armor") || result.has("robe"))))
  ) {
    result.set("hooded-cloak", raisedCloak);
  }
  if (
    result.has(longFoxEars) &&
    hoodFoldFor(result.get("hooded-cloak")) === "shoulders"
  ) {
    result.set(longFoxEars, tiedFoxEars);
  }
  // Leave the front rim open for a pendant or a scarf wrapped over a hood.
  const needsLowRim =
    result.has("hooded-cloak") &&
    ((result.has("necklace") && (result.has("mask") || result.has("piercing"))) ||
      result.get("scarf") === hoodScarf);
  // Check clearance against every visible layer, regardless of inventory slot.
  if (!replacesHair) {
    const hair = appearance.layers.find(({ slot }) => slot === "hair");
    if (hair) {
      if (!coversWrap && slots.has("bandana") && tuckedWrapHair.has(hair.profile))
        result.set("bandana", tuckedWrap);
      const ponytail = hair.profile === "hair-ponytail";
      if (
        !ponytail &&
        hasFittedHairline(hair.profile) &&
        visibleLayers.some(
          ({ slot, profile }) =>
            slot !== "hair" &&
            slot !== "head" &&
            slot !== "beard" &&
            !clearOfCollarHair.has(profile),
        )
      )
        return;
      // A plate or tail changes the shell. Never overwrite its shape with a hood fold.
      if (hasFittedHairline(hair.profile) && result.has("hooded-cloak")) {
        const cloak = result.get("hooded-cloak");
        const fold = hoodFoldFor(cloak);
        if (!fold) {
          if (cloak !== fittings.get("hooded-cloak")?.manifest) return;
          if (!needsLowRim) result.set("hooded-cloak", foldedCloak);
        }
      }
      const cut =
        hair.profile === "hair-long" &&
        (result.has("scarf") || result.has("hooded-cloak"))
          ? longHoodHair
          : (collarStyles.get(hair.profile) ?? starterHair.get(hair.profile));
      if (cut) result.set(hair.profile, cut);
      const tucked = ponytail ? tiedPonytail : layeredHair.get(hair.profile);
      if (
        tucked &&
        ((ponytail && (result.has("crown") || result.has("headband"))) ||
          appearance.layers.some(({ profile }) => tuckedHairLayers.has(profile)))
      ) {
        result.set(hair.profile, tucked);
        // Keep the drape selected for jewelry or a raised collar.
        if (
          !ponytail &&
          result.has("scarf") &&
          !result.has("necklace") &&
          !result.has("beads") &&
          result.get("scarf") === fittings.get("scarf")?.manifest
        )
          result.set("scarf", highScarf);
      }
    }
  }
  if (needsLowRim) {
    if (result.get("hooded-cloak") !== fittings.get("hooded-cloak")?.manifest) return;
    result.set("hooded-cloak", lowRimCloak);
  }
  // The jacket already pins the pendant. Keep the wide scarf outside the
  // hood instead of raising the hood to make room for a second clasp.
  if (
    guarded &&
    result.has("scarf") &&
    result.has("leather") &&
    result.has("hood-horned")
  ) {
    result.set("scarf", hoodScarf);
  } else if (result.has("scarf") && (result.has("necklace") || result.has("beads"))) {
    const hat = scarfHeadwear.find((id) => result.has(id));
    if (hat) {
      result.set("scarf", tuckedScarf);
      const hood = raisedHoods.get(hat);
      if (hood) result.set(hat, hood);
      for (const [jewel, shape] of scarfJewelry)
        if (result.has(jewel)) result.set(jewel, shape);
    }
  }
  const uniformShoe = uniformShoes.find((id) => result.has(id));
  if (
    uniformShoe &&
    appearance.layers.some(
      ({ profile }) =>
        footwear.includes(profile) ||
        (profile !== uniformShoe && uniformShoes.includes(profile)),
    )
  )
    return;
  // Only the fitted boots have a shorter shaft for shin guards and a matching skirt hem.
  if (
    (uniformShoe || result.has("boots")) &&
    appearance.layers.some(
      ({ slot, profile }) =>
        slot &&
        (wardrobeGroups.get(slot) ?? slot) === "LEGS" &&
        profile !== "pants" &&
        !(
          separates &&
          result.has("boots") &&
          (profile === "skirt" ||
            profile === "legarmour" ||
            profile === foxTailSkirt ||
            (isFittedFoxTail(profile) && starterPairFit(appearance) === "tailBoots"))
        ) &&
        profile !== "necklace",
    )
  )
    return;
  // The pouch sits against the fitted waistband.
  if (result.has("belt") && !result.has(foxTailPants) && !separates) return;
  if (accessories.has("neck") && collars.some((id) => result.has(id))) return;
  // The horned helmet leaves the temples open. The horned hood has
  // a fitted opening for frames. Other brims still cross the lenses.
  if (result.has("glasses") && (result.has("hood") || result.has("wide-hat"))) return;
  const tuckUnderHelmet =
    result.has("helmet-horned") && (result.has("piercing") || result.has("mask"));
  if (
    (tuckUnderHelmet && result.has("scarf")) ||
    (result.get("scarf") === collarScarf &&
      (scarfAccessories.some((id) => result.has(id)) ||
        result.has("hood") ||
        result.has("hood-horned")))
  )
    result.set("scarf", tuckedScarf);
  // Leave space below the mask, hanging jewelry and the wide hat’s chin strap.
  if (
    result.has("scarf") &&
    result.get("scarf") !== hoodScarf &&
    result.get("scarf") !== tuckedScarf &&
    (result.has("mask") ||
      result.has("piercing") ||
      result.has("wide-hat") ||
      (separates && result.has("leather")))
  )
    result.set("scarf", lowScarf);

  if (result.has("skirt") && result.has("loose-training-trousers")) return;
  if (["body", "head", "shirt", "legs", "feet"].every((slot) => slots.has(slot)))
    return result;
};
