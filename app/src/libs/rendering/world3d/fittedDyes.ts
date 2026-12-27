import { Color } from "three";
import type { FittedPart } from "@/libs/rendering/world3d/fittedClothing";
import type { SpriteAppearance, SpriteLayer } from "@/validators/characterSprites";

type Swatch = readonly [number, number, number];
export const steelSwatch: Swatch = [106, 112, 122];
const colors: Record<string, Swatch> = {
  red: [150, 60, 75],
  blue: [54, 91, 130],
  gold: [199, 165, 92],
  gray: steelSwatch,
  black: [39, 48, 59],
  brown: [107, 73, 57],
  green: [62, 105, 97],
  white: [218, 215, 207],
  orange: [188, 113, 65],
  purple: [119, 87, 117],
  silver: [174, 185, 192],
  yellow: [213, 184, 91],
  "guard-blue": [31, 58, 82],
  "guard-steel": [108, 118, 126],
  "guard-bronze": [121, 91, 60],
  "guard-binding": [53, 41, 33],
  "water-blue": [33, 93, 134],
  "water-deep": [24, 53, 80],
  "tide-ink": [22, 30, 43],
  ice: [101, 192, 216],
  frost: [237, 250, 255],
  "wayfinder-iron": [53, 62, 72],
  "wayfinder-brass": [158, 128, 82],
  "wayfinder-blue": [53, 158, 231],
  "wayfinder-leather": [97, 72, 47],
  "tide-steel": [56, 66, 82],
  "tide-brass": [151, 124, 75],
  "tide-azure": [42, 138, 238],
  "tide-glow": [53, 173, 255],
  "tide-leather": [97, 72, 47],
  ember: [255, 121, 29],
  "cinder-iron": [53, 56, 63],
  charcoal: [22, 25, 33],
  walnut: [110, 66, 48],
  vellum: [234, 222, 184],
  bronze: [199, 149, 89],
  "sea-glass": [44, 240, 234],
  silverice: [197, 236, 255],
  rime: [91, 170, 227],
  straw: [229, 166, 90],
  reed: [164, 98, 45],
  gilt: [236, 159, 53],
  obsidian: [61, 58, 75],
  "tide-gold": [172, 142, 85],
  "tide-dark": [34, 66, 85],
  "tide-light": [91, 144, 162],
  resonance: [48, 239, 242],
  jade: [33, 155, 108],
  frame: [29, 33, 48],
  midnight: [44, 53, 80],
  azure: [31, 105, 139],
  "crystal-blue": [97, 191, 239],
  "serpent-steel": [77, 87, 91],
  "scale-edge": [111, 129, 134],
  "serpent-iron": [53, 63, 66],
  lining: [31, 85, 66],
  blush: [247, 168, 181],
  brass: [224, 157, 72],
  rose: [209, 77, 83],
  wine: [107, 14, 39],
  "tide-blue": [34, 84, 119],
  "flame-core": [255, 198, 52],
  ivory: [238, 224, 211],
};

type DyeZone = keyof NonNullable<SpriteLayer["materialColors"]>;
type Accent = DyeZone | readonly [DyeZone, DyeZone] | null;
type Fabric = {
  zone: DyeZone;
  source: string;
  midpoint: Swatch;
  accents?: readonly Accent[];
};

// Mask red multiplies the primary dye. Green and blue carry optional accent zones.
// Midpoints preserve highlights and folds at the original painted brightness.
const dyeMask = (
  zone: DyeZone,
  midpoint: Swatch,
  accents?: readonly Accent[],
  source = "gray",
): Fabric => ({ zone, midpoint, source, accents });
const robeMask = dyeMask("cloth", [112, 54, 94], ["secondary", "leather"]);
const coatMask = dyeMask("cloth", [112, 91, 137], ["secondary", "trim"]);
const tunicMask = dyeMask("cloth", [112, 91, 137], ["leather", "secondary"]);
const clothLeatherMask = dyeMask("cloth", [112, 67, 86], ["leather", "secondary"]);
const armourMask = dyeMask("metal", [112, 54, 151], ["cloth", "trim"]);
const cloakMask = dyeMask("cloth", [112, 58, 151], ["secondary", "trim"]);
const trousersMask = dyeMask("cloth", [112, 144, 63], ["trim", "leather"]);
const clothMask = dyeMask("cloth", [112, 0, 0]);
const metalMask = dyeMask("metal", [112, 0, 0]);

const bracerMask = dyeMask("metal", [112, 54, 151], [["leather", "cloth"], "trim"]);
const bootMask = dyeMask("cloth", [112, 54, 0], ["secondary"]);
const forearmPlateMask = dyeMask("metal", [112, 54, 94], ["leather", "cloth"]);
const kneeMask = dyeMask("metal", [112, 68, 149], ["cloth", "trim"]);
const panelMask = dyeMask("cloth", [112, 118, 62], ["metal", ["secondary", "leather"]]);
const fabric: Record<FittedPart, Fabric> = {
  leggings: clothLeatherMask,
  "shirt-sleeveless": clothLeatherMask,
  chainmail: dyeMask("metal", [112, 67, 151], ["leather", "trim"]),
  "rugged-flak-jacket": dyeMask("cloth", [69, 110, 82], ["metal", "trim"], "original"),
  "tactical-cuirass": dyeMask("cloth", [70, 112, 83], ["metal", "trim"]),
  "scaled-serpent-cuirass": dyeMask("metal", [112, 76, 108], ["cloth", "trim"]),
  "scaled-serpent-tassets": dyeMask("metal", [112, 76, 108], ["cloth", "trim"]),
  "shoulders-4844969b1d": dyeMask("cloth", [112, 91, 96], ["leather", "secondary"]),
  "shoulders-41990342d7": dyeMask("cloth", [112, 91, 0], ["leather", null]),
  "shoulders-90ddb9d770": dyeMask("cloth", [112, 91, 96], ["leather", "secondary"]),
  "crystal-guardian-armor": dyeMask("cloth", [112, 151, 134], ["metal", "gem"]),
  "belt-double": dyeMask("cloth", [112, 67, 151], ["leather", "trim"]),
  "ceremonial-wrap": coatMask,
  "long-sleeved-field-coat": coatMask,
  "long-sleeved-field-wrap": coatMask,
  "open-travel-kimono": coatMask,
  "court-coat": coatMask,
  "court-tailcoat": coatMask,
  "celestial-wrap": coatMask,
  "tide-regalia": coatMask,
  "leather-work-apron": dyeMask("cloth", [112, 91, 137], ["leather", "trim"]),
  "cellar-apron": dyeMask("cloth", [112, 91, 137], ["leather", "trim"]),
  "close-segmented-armour": dyeMask("metal", [112, 91, 137], ["cloth", "trim"]),
  "open-travel-kimono-short": coatMask,
  "wrapped-forearm-plates": forearmPlateMask,
  "fingerless-gloves": dyeMask("leather", [112, 0, 0]),
  "gloves-564c192a68": clothLeatherMask,
  "cloth-wrist-wraps": dyeMask("cloth", [112, 148, 0], ["trim"]),
  "field-armguards": dyeMask("metal", [112, 54, 94], ["leather", "cloth"]),
  "gloves-9c4435c2dd": clothLeatherMask,
  "gloves-25562ed69d": clothLeatherMask,
  "gloves-5a49182cce": dyeMask("cloth", [112, 77, 0], ["secondary"]),
  "ragged-wrap-tunic": coatMask,
  "segmented-field-vest": dyeMask("cloth", [112, 91, 137], ["secondary", "leather"]),
  "tunic-43ca6c36b9": tunicMask,
  "wind-robe": dyeMask("cloth", [112, 91, 137], ["secondary", "gem"]),
  "tunic-08a834ade5": tunicMask,
  "spiral-scout-wrap": dyeMask("cloth", [112, 91, 137], ["secondary", "gem"]),
  "tunic-499b33e637": tunicMask,
  "single-shoulder-wrap": tunicMask,
  "tide-robe": coatMask,
  "edged-field-coat": coatMask,
  "cinder-mail": dyeMask("metal", [112, 91, 137], ["cloth", "gem"]),
  "tunic-97a397650b": tunicMask,
  "student-wrap-top": coatMask,
  "cooper-regalia": dyeMask("wood", [112, 91, 137], ["metal", "trim"]),
  "votive-cuirass": dyeMask("metal", [112, 91, 137], ["cloth", "trim"]),
  "linen-wrappings": dyeMask("cloth", [112, 91, 0], ["trim", null]),
  "brawler-wrap-tunic": coatMask,
  "ragged-guard-sash": dyeMask("cloth", [112, 151, 82], ["trim", "leather"]),
  "hanging-side-sash": dyeMask("cloth", [112, 151, 82], ["trim", "secondary"]),
  "left-lapped-pauldron": armourMask,
  "paired-serpent-pauldrons": armourMask,
  "field-sash-pouch": dyeMask("cloth", [112, 151, 82], ["trim", "leather"]),
  "ragged-serpent-cloak": cloakMask,
  "duelist-tails": cloakMask,
  "ranger-fringe": cloakMask,
  "crosswind-stole": cloakMask,
  "quill-mantle": armourMask,
  "road-shoulders": armourMask,
  "reef-pauldrons": armourMask,
  "plain-travel-cloak": cloakMask,
  "reef-mantle": cloakMask,
  cloak: cloakMask,
  "wind-mantle": cloakMask,
  "backwear-a82035900a": cloakMask,
  "training-wrap-trousers": trousersMask,
  "trousers-bb15e97355": trousersMask,
  "trousers-21e129b314": trousersMask,
  "trousers-8e1879c02a": clothLeatherMask,
  "shoes-eee79e3fc1": clothLeatherMask,
  "shoes-f30e45cd9d": clothLeatherMask,
  "shoes-731f9d5ace": clothLeatherMask,
  "tidebound-travel-coat": dyeMask("cloth", [112, 82, 144], ["secondary", "gem"]),
  "water-wrap-tunic": dyeMask("cloth", [112, 98, 142], ["secondary", "trim"]),
  "lapped-guard-cuirass": dyeMask("metal", [112, 75, 149], ["cloth", "trim"]),
  "tunic-aad010a02b": dyeMask("cloth", [112, 74, 130], ["leather", "secondary"]),
  "field-wrap-top": dyeMask("cloth", [112, 95, 126], ["secondary", "trim"]),
  "tunic-26461ceca3": dyeMask("cloth", [112, 74, 130], ["leather", "secondary"]),
  "loose-field-trousers": dyeMask("cloth", [112, 82, 150], ["secondary", "trim"]),
  "field-wrap-trousers": dyeMask("cloth", [112, 82, 150], ["secondary", "trim"]),
  "shoes-253094259c": dyeMask("cloth", [112, 67, 0], ["leather"]),
  "open-toe-training-sandals": dyeMask("cloth", [112, 67, 0], ["leather"]),
  "rounded-knee-greaves": kneeMask,
  "skyglass-greaves": kneeMask,
  "panelled-field-trousers": panelMask,
  "watch-greaves": panelMask,
  "loose-training-trousers": trousersMask,
  "shoes-9c8907d1e0": dyeMask("cloth", [112, 67, 0], ["leather"]),
  "bound-shin-guards": dyeMask("metal", [112, 67, 0], ["leather"]),
  "low-neck-wrap": clothMask,
  "neck-wrap": clothMask,
  "field-shoulder-guards": armourMask,
  "lacquer-pauldrons": armourMask,
  "flare-pauldrons": armourMask,
  "talon-pauldrons": armourMask,
  "watch-pauldrons": armourMask,
  "padded-forearm-plates": forearmPlateMask,
  "watch-bracers": forearmPlateMask,
  "sleeved-segmented-cuirass": dyeMask("cloth", [112, 151, 94], ["trim", "leather"]),
  "sleeved-segmented-cuirass-neutral": dyeMask(
    "cloth",
    [112, 151, 94],
    ["trim", "leather"],
  ),
  "draped-field-tabard": dyeMask("cloth", [112, 151, 94], ["trim", "leather"]),
  gloves: dyeMask("metal", [112, 0, 151], [null, "trim"]),
  ring: metalMask,
  bracelet: metalMask,
  gem: dyeMask("gem", [112, 0, 0]),
  beads: metalMask,
  necklace: metalMask,
  scarf: clothMask,
  "hooded-cloak": dyeMask("cloth", [112, 54, 0], ["secondary"]),
  shorts: dyeMask("cloth", [112, 70, 204], ["secondary", "leather"]),
  robe: robeMask,
  "pleiades-robe": robeMask,
  "clockwork-robe": robeMask,
  tabi: dyeMask("cloth", [112, 54, 94], ["secondary", "leather"]),
  skirt: dyeMask("cloth", [112, 54, 94], ["secondary", "leather"]),
  sash: clothMask,
  belt: clothMask,
  boots: bootMask,
  "glacier-boots": bootMask,
  footarmour: dyeMask("metal", [112, 0, 151], [null, "trim"]),
  legarmour: dyeMask("metal", [112, 54, 151], [["leather", "cloth"], "trim"]),
  "kitsune-armor": dyeMask("metal", [48, 31, 151], ["cloth", "trim"], "original"),
  plate: armourMask,
  leather: dyeMask("cloth", [112, 54, 151], ["secondary", ["trim", "metal"]]),
  armarmour: bracerMask,
  "glacier-bracers": bracerMask,
  shirt: dyeMask("top", [230, 32, 68], [["wraps", "secondary"], "leather"], "white"),
  pants: dyeMask("trousers", [27, 78, 25], ["secondary", "leather"], "black"),
  sandals: dyeMask("footwear", [36, 68, 0], ["secondary", null], "black"),
};

const skinTones: Record<string, Swatch> = {
  green: [99, 160, 119],
  blue: [97, 191, 239],
  ivory: [238, 224, 211],
  olive: [170, 147, 109],
  black: [113, 80, 63],
};
export type FittedDyes = Partial<
  Record<FittedPart, readonly (Swatch | undefined)[]>
> & {
  skin?: Swatch;
  eyes?: Swatch;
  glow?: Swatch;
  shadow?: true;
};

/** Resolve a saved dye key to a palette swatch when available. */
export const fittedSwatch = (key?: string | null): Swatch | undefined => {
  if (!key) return;
  if (Object.hasOwn(colors, key)) return colors[key];
  if (!/^#[a-f0-9]{6}$/.test(key)) return;
  const rgb = Number.parseInt(key.slice(1), 16);
  return [rgb >>> 16, (rgb >>> 8) & 255, rgb & 255];
};

/**
 * A dye name belongs to one design. Resolve its linear colour before combining
 * garments so e.g. two different trims called gold can coexist on the same actor.
 */
export const fittedMaterialColors = (
  layer: SpriteLayer,
  palette?: Record<string, readonly number[]>,
) => {
  if (
    !palette ||
    layer.slot === "hair" ||
    layer.slot === "beard" ||
    layer.slot === "body"
  )
    return layer;
  const resolve = (label: string) => {
    const rgb = Object.hasOwn(palette, label) ? palette[label] : undefined;
    if (!rgb || label === "original" || label === "prismatic") return label;
    const hex = new Color(rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0).getHex();
    const known = fittedSwatch(label);
    if (known && ((known[0] << 16) | (known[1] << 8) | known[2]) === hex) return label;
    return `#${hex.toString(16).padStart(6, "0")}`;
  };
  const color = layer.slot === "head" ? layer.color : resolve(layer.color);
  const paint = layer.materialColors;
  if (!paint) return color === layer.color ? layer : { ...layer, color };
  const materialColors = Object.fromEntries(
    Object.entries(paint).map(([zone, value]) => [zone, value && resolve(value)]),
  );
  return { ...layer, color, materialColors };
};
const isFittedPart = (id: string): id is FittedPart => Object.hasOwn(fabric, id);
const channels = (piece: FittedPart, layer: SpriteLayer) => {
  const { materialColors: overrides } = layer;
  const rule = fabric[piece];
  const primary =
    overrides?.[rule.zone] ??
    (piece === "cloth-wrist-wraps"
      ? overrides?.leather
      : rule.zone === "metal" || rule.zone === "leather"
        ? undefined
        : overrides?.cloth) ??
    layer.color;
  const tone = primary === rule.source ? undefined : fittedSwatch(primary);
  const result = [tone];
  for (const accent of rule.accents ?? []) {
    const value =
      typeof accent === "string"
        ? overrides?.[accent]
        : accent && (overrides?.[accent[0]] ?? overrides?.[accent[1]]);
    result.push(fittedSwatch(value));
  }
  return result;
};

/** Later appearance layers can override the default clothing with the same profile. */
export const wornFittedDyes = (appearance: SpriteAppearance) => {
  const dyes: FittedDyes = {};
  for (const layer of appearance.layers) {
    if (layer.profile === "shadow-body") {
      dyes.shadow = true;
      dyes.skin = [32, 35, 51];
    }
    if (layer.profile === "glowing-eyes")
      dyes.glow = fittedSwatch(layer.materialColors?.cloth ?? layer.color);
    if (layer.profile === "body" && Object.hasOwn(skinTones, layer.color))
      dyes.skin = skinTones[layer.color];
    if (
      layer.slot === "head" &&
      layer.profile !== "shadow-head" &&
      layer.eyes &&
      layer.eyes !== (appearance.body === "male" ? "red" : "blue")
    )
      dyes.eyes = fittedSwatch(layer.eyes);
  }
  if (
    appearance.layers.some(
      (layer) => layer.profile === "relay-helm" || layer.profile === "blade-helm",
    )
  )
    dyes.skin = [56, 62, 82];
  if (appearance.layers.some((layer) => layer.profile === "shoal-cowl"))
    dyes.skin = [25, 30, 44];
  // Exposed thighs on the shorts must match the final skin tone under sealed headgear.
  for (const layer of appearance.layers) {
    const piece = layer.profile;
    if (!isFittedPart(piece)) continue;
    const targets = channels(piece, layer);
    if (piece === "shorts") targets[2] = dyes.skin;
    if (targets.some(Boolean)) dyes[piece] = targets;
    else delete dyes[piece];
  }
  return dyes;
};

/** RGB masks store the primary dye and up to two independently coloured details.
 * Sample luminance before the first dye so overlapping edges retain their folds. */
export const dyeFittedPixels = (
  rgba: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  piece: FittedPart,
  targets: readonly (Swatch | undefined)[],
) => {
  const refs = fabric[piece].midpoint;
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i + 3]) continue;
    const red = rgba[i] ?? 0,
      green = rgba[i + 1] ?? 0,
      blue = rgba[i + 2] ?? 0;
    const brightness = (2 * red + 5 * green + blue) / 8;
    let r = red,
      g = green,
      b = blue;
    for (let c = 0; c < 3; c++) {
      const target = targets[c],
        mid = refs[c],
        coverage = mask[i + c];
      if (!target || !mid || !coverage) continue;
      const t = brightness / mid,
        shade = t < 1 ? 0.12 + 0.88 * t : Math.min(1.32, 1 + (t - 1) * 0.52),
        weight = coverage / 255;
      r += weight * (Math.min(255, target[0] * shade) - red);
      g += weight * (Math.min(255, target[1] * shade) - green);
      b += weight * (Math.min(255, target[2] * shade) - blue);
    }
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
  }
};

/** The base mask stores skin and iris coverage in red and green. Blue selects a
 * replacement skin weight at clothing edges, split between cuffs and open toes. */
export const dyeFittedSkin = (
  rgba: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  { skin, eyes }: FittedDyes,
  shirt: boolean,
  sandals: boolean,
) => {
  const r = skin ? skin[0] / 246 : 1,
    g = skin ? skin[1] / 194 : 1,
    b = skin ? skin[2] / 167 : 1;
  for (let i = 0; i < rgba.length; i += 4) {
    let coverage = skin ? (mask[i] ?? 0) / 255 : 0;
    const edge = mask[i + 2] ?? 0;
    if (skin && edge) {
      if (shirt && edge < 128) coverage = (edge - 1) / 126;
      if (sandals && edge >= 128) coverage = (edge - 128) / 127;
    }
    const iris = eyes ? (mask[i + 1] ?? 0) / 255 : 0;
    if (!coverage && !iris) continue;
    const red = rgba[i] ?? 0,
      green = rgba[i + 1] ?? 0,
      blue = rgba[i + 2] ?? 0;
    let cr = red + coverage * (Math.min(255, red * r) - red),
      cg = green + coverage * (Math.min(255, green * g) - green),
      cb = blue + coverage * (Math.min(255, blue * b) - blue);
    if (iris && eyes) {
      const y = (2 * red + 5 * green + blue) / 8;
      const shade = Math.min(1.42, Math.max(0.18, (y - 22) / 68)),
        highlight = Math.max(0, y - 110) * 0.4;
      cr += iris * (Math.min(255, eyes[0] * shade + highlight) - red);
      cg += iris * (Math.min(255, eyes[1] * shade + highlight) - green);
      cb += iris * (Math.min(255, eyes[2] * shade + highlight) - blue);
    }
    rgba[i] = cr;
    rgba[i + 1] = cg;
    rgba[i + 2] = cb;
  }
};
