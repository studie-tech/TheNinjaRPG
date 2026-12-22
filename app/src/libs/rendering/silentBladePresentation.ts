import { ItemSlots, type SbSfx } from "@/drizzle/constants";
import { primaryBlade } from "@/libs/rendering/world3d/fittedCombatLoader";
import type { SbRegion } from "@/libs/silentBlade/content";
import type { SbLevel } from "@/libs/silentBlade/level";
import { SB_ROUND_SIGHT, type SbBlock, type SbCircle } from "@/libs/silentBlade/nav";
import { SB_SMOKE_SIGHT, type SbEvent } from "@/libs/silentBlade/sim";
import type { SpriteAppearance, SpriteLayer } from "@/validators/characterSprites";

/** Distance along unit (dx, dy). Sight uses smoke and the visible silhouette.
 * A body sweeps against the full block and stops its centre at the waterline. */
export const silentBladeRayReach = (
  blocks: readonly SbBlock[],
  circles: readonly SbCircle[],
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  range: number,
  bodyRadius = 0,
) => {
  let reach = range;
  const circle = (cx: number, cy: number, radius: number) => {
    const fx = ox - cx,
      fy = oy - cy;
    const b = fx * dx + fy * dy;
    const c = fx * fx + fy * fy - radius * radius;
    if (c <= 0) {
      reach = 0;
      return;
    }
    const disc = b * b - c;
    if (disc < 0) return;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t < reach) reach = t;
  };
  // Slab tests on scalars: this runs for every ray of every cone each frame.
  const box = (block: SbBlock, hw: number, hh: number) => {
    let low = 0,
      high = reach;
    let hit = true;
    if (Math.abs(dx) < 1e-9) {
      if (ox < block.x - hw || ox > block.x + hw) hit = false;
    } else {
      const t1 = (block.x - hw - ox) / dx,
        t2 = (block.x + hw - ox) / dx;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
    }
    if (Math.abs(dy) < 1e-9) {
      if (oy < block.y - hh || oy > block.y + hh) hit = false;
    } else {
      const t1 = (block.y - hh - oy) / dy,
        t2 = (block.y + hh - oy) / dy;
      low = Math.max(low, Math.min(t1, t2));
      high = Math.min(high, Math.max(t1, t2));
    }
    if (hit && low <= high && low < reach) reach = low;
  };
  for (const block of blocks) {
    if (block.round) {
      circle(
        block.x,
        block.y,
        bodyRadius ? block.hw + bodyRadius : block.hw * SB_ROUND_SIGHT,
      );
    } else if (bodyRadius) {
      // A body sweeping a box travels around rounded corners.
      box(block, block.hw + bodyRadius, block.hh);
      box(block, block.hw, block.hh + bodyRadius);
      for (const x of [block.x - block.hw, block.x + block.hw]) {
        circle(x, block.y - block.hh, bodyRadius);
        circle(x, block.y + block.hh, bodyRadius);
      }
    } else box(block, block.hw, block.hh);
  }
  for (const area of circles)
    circle(area.x, area.y, bodyRadius ? area.radius : area.radius * SB_SMOKE_SIGHT);
  return Math.max(0, reach);
};

/** Gloves and arm guards cover both arms even when they occupy a hand
 * in the inventory. Keep the garment and its dyes on the same actor. */
export const silentBladeInfiltrator = (
  appearance: SpriteAppearance,
): SpriteAppearance => {
  const { layers } = appearance;
  let right: SpriteLayer | undefined, left: SpriteLayer | undefined;
  for (const layer of layers) {
    if (layer.slot === "HAND" || layer.slot === "OFFHAND") return appearance;
    if (layer.slot === "HAND_1") {
      if (right || layer.mirror) return appearance;
      right = layer;
    }
    if (layer.slot === "HAND_2") {
      if (left || !layer.mirror) return appearance;
      left = layer;
    }
  }
  // Keep the main grip whenever it has a measured cut. Otherwise move
  // a carried blade into the striking hand and keep the spare on the strap.
  if (right && !isArmGarment(right)) {
    if (primaryBlade(appearance, "ambush")) return appearance;
    const swapped = layers.map((layer) =>
      layer === right
        ? { ...right, slot: "HAND_2", mirror: true }
        : layer === left
          ? { ...left, slot: "HAND_1", mirror: false }
          : layer,
    );
    const dressed = { ...appearance, layers: swapped };
    if (left && !isArmGarment(left))
      return primaryBlade(dressed, "ambush") ? dressed : appearance;
    if (
      appearance.body !== "male" ||
      !["bow", "fan", "whip", "paired-daggers"].includes(right.profile)
    )
      return appearance;
    const armed = silentBladeInfiltrator(dressed);
    return armed === dressed ? appearance : armed;
  }
  // Use the player's own blade when the striking hand is free. A spare
  // on the longer strap can stay there while the infiltrator draws a knife.
  const carried = left && !isArmGarment(left) ? left : undefined;
  const drawn =
    carried &&
    (carried.profile === "dagger" ||
      carried.profile === "katana" ||
      carried.profile === "axe" ||
      (carried.profile === "sword" && appearance.body === "female"))
      ? carried
      : undefined;
  if (
    carried &&
    !drawn &&
    !(
      appearance.body === "male" &&
      ["sword", "bow", "fan", "whip", "paired-daggers"].includes(carried.profile)
    )
  )
    return appearance;
  const armed = [...layers];
  if (right) {
    // Only the scene copy needs a free weapon slot. Both garments also
    // fit an accessory slot, and all occupied slots keep their dyes.
    const slot = ItemSlots.find(
      (slot) =>
        slot.startsWith("ITEM_") && !layers.some((piece) => piece.slot === slot),
    );
    if (!slot) return appearance;
    armed[layers.indexOf(right)] = { ...right, slot };
  }
  if (drawn) armed[layers.indexOf(drawn)] = { ...drawn, slot: "HAND_1", mirror: false };
  else armed.push({ slot: "HAND_1", profile: "dagger", color: "silver" });
  return { ...appearance, layers: armed };
};
const isArmGarment = ({ profile }: SpriteLayer) =>
  profile === "armarmour" || profile === "gloves";

/** How each region's outlaws dress: a crew of a few looks, and their captain. */
export const silentBladeOutlawLooks = (region: SbRegion) => {
  const look = (
    body: "male" | "female",
    skin: string,
    layers: [profile: string, color: string, slot: string][],
  ): SpriteAppearance => ({
    version: 1,
    body,
    layers: [
      { slot: "body", profile: "body", color: skin },
      {
        slot: "head",
        profile: body === "female" ? "head-soft" : "head-hard",
        color: skin,
        eyes: "brown",
      },
      ...layers.map(
        ([profile, color, slot]): SpriteLayer => ({
          profile,
          color,
          slot,
        }),
      ),
    ],
  });
  const crews: Record<
    SbRegion,
    { crew: SpriteAppearance[]; captain: SpriteAppearance }
  > = {
    horizon: {
      crew: [
        look("male", "light", [
          ["shirt", "brown", "shirt"],
          ["pants", "brown", "legs"],
          ["boots", "brown", "feet"],
          ["kerchief", "red", "HEAD"],
          ["hair-messy", "brown", "hair"],
          ["club", "brown", "HAND"],
        ]),
        look("female", "olive", [
          ["shirt", "white", "shirt"],
          ["pants", "gray", "legs"],
          ["sandals", "brown", "feet"],
          ["bandana", "red", "bandana"],
          ["hair-ponytail", "black", "hair"],
          ["dagger", "silver", "HAND"],
        ]),
        look("male", "olive", [
          ["shirt-sleeveless", "gray", "shirt"],
          ["pants", "brown", "legs"],
          ["sandals", "brown", "feet"],
          ["wide-hat", "yellow", "HEAD"],
          ["axe", "brown", "HAND"],
        ]),
      ],
      captain: look("male", "light", [
        ["leather", "brown", "CHEST"],
        ["pants", "black", "legs"],
        ["boots", "black", "feet"],
        ["cloak", "red", "BACK"],
        ["beard-full", "gray", "beard"],
        ["hair-short", "gray", "hair"],
        ["saber", "silver", "HAND"],
      ]),
    },
    akasumi: {
      crew: [
        look("male", "light", [
          ["robe", "green", "CHEST"],
          ["pants", "black", "legs"],
          ["sandals", "brown", "feet"],
          ["hood-sack", "brown", "FACE"],
          ["dagger", "silver", "HAND"],
        ]),
        look("female", "light", [
          ["shirt", "green", "shirt"],
          ["pants", "brown", "legs"],
          ["sandals", "brown", "feet"],
          ["hood", "green", "HEAD"],
          ["sickle", "silver", "HAND"],
        ]),
        look("male", "olive", [
          ["shirt", "brown", "shirt"],
          ["pants", "green", "legs"],
          ["boots", "brown", "feet"],
          ["kerchief", "green", "HEAD"],
          ["hair-topknot", "black", "hair"],
          ["staff", "brown", "HAND"],
        ]),
      ],
      captain: look("female", "light", [
        ["robe", "purple", "CHEST"],
        ["pants", "black", "legs"],
        ["sandals", "black", "feet"],
        ["hooded-cloak", "black", "BACK"],
        ["hair-long", "white", "hair"],
        ["fan", "red", "HAND"],
      ]),
    },
    akikaze: {
      crew: [
        look("male", "olive", [
          ["leather", "brown", "CHEST"],
          ["pants", "brown", "legs"],
          ["boots", "brown", "feet"],
          ["helmet", "gray", "HEAD"],
          ["spear", "brown", "HAND"],
        ]),
        look("male", "light", [
          ["shirt", "orange", "shirt"],
          ["pants", "brown", "legs"],
          ["boots", "brown", "feet"],
          ["headband-tied", "orange", "HEAD"],
          ["hair-short", "brown", "hair"],
          ["hammer", "brown", "HAND"],
        ]),
        look("female", "olive", [
          ["leather", "brown", "CHEST"],
          ["pants", "gray", "legs"],
          ["boots", "brown", "feet"],
          ["kerchief", "orange", "HEAD"],
          ["hair-braid", "brown", "hair"],
          ["crossbow", "brown", "HAND"],
        ]),
      ],
      captain: look("male", "olive", [
        ["chainmail", "gray", "CHEST"],
        ["pants", "black", "legs"],
        ["legarmour", "gray", "SHINS"],
        ["boots", "black", "feet"],
        ["helmet-horned", "gray", "HEAD"],
        ["beard-long", "black", "beard"],
        ["axe", "silver", "HAND"],
      ]),
    },
    hyorin: {
      crew: [
        look("male", "light", [
          ["shirt", "white", "shirt"],
          ["cloak", "white", "BACK"],
          ["pants", "gray", "legs"],
          ["boots", "brown", "feet"],
          ["hood", "white", "HEAD"],
          ["spear", "brown", "HAND"],
        ]),
        look("female", "light", [
          ["shirt", "blue", "shirt"],
          ["pants", "gray", "legs"],
          ["boots", "brown", "feet"],
          ["wide-hat", "white", "HEAD"],
          ["hair-long", "black", "hair"],
          ["crossbow", "brown", "HAND"],
        ]),
        look("male", "light", [
          ["leather", "gray", "CHEST"],
          ["pants", "gray", "legs"],
          ["boots", "black", "feet"],
          ["scarf", "blue", "NECK"],
          ["hair-short", "black", "hair"],
          ["sword", "silver", "HAND"],
        ]),
      ],
      captain: look("female", "light", [
        ["plate", "silver", "CHEST"],
        ["pants", "black", "legs"],
        ["legarmour", "silver", "SHINS"],
        ["boots", "black", "feet"],
        ["hooded-cloak", "white", "BACK"],
        ["hair-long", "white", "hair"],
        ["katana", "silver", "HAND"],
      ]),
    },
    mei: {
      crew: [
        look("male", "black", [
          ["wind-robe", "purple", "CHEST"],
          ["sandals", "brown", "feet"],
          ["kerchief", "purple", "HEAD"],
          ["hair-short", "black", "hair"],
          ["scimitar", "silver", "HAND"],
        ]),
        look("female", "olive", [
          ["shirt", "black", "shirt"],
          ["pants", "purple", "legs"],
          ["sandals", "brown", "feet"],
          ["mask", "black", "HEAD"],
          ["hair-ponytail", "black", "hair"],
          ["dagger", "gold", "HAND"],
        ]),
        look("male", "olive", [
          ["leather", "black", "CHEST"],
          ["pants", "black", "legs"],
          ["boots", "black", "feet"],
          ["wide-hat", "black", "HEAD"],
          ["whip", "brown", "HAND"],
        ]),
      ],
      captain: look("female", "black", [
        ["wind-robe", "gold", "CHEST"],
        ["sash", "red", "WAIST"],
        ["sandals", "gold", "feet"],
        ["hair-long", "black", "hair"],
        ["necklace", "gold", "NECK"],
        ["rapier", "gold", "HAND"],
      ]),
    },
  };
  return crews[region];
};

/** The sun for a region's hour, from 0 at sunrise to 1 at sunset: always daylight. */
export const silentBladeSun = (progress: number) => {
  const angle = Math.PI * Math.max(0.08, Math.min(0.92, progress));
  const x = Math.cos(angle),
    y = -Math.sin(angle) * 0.65,
    z = 0.28 + Math.sin(angle) * 0.8;
  const length = Math.hypot(x, y, z);
  return {
    x: x / length,
    y: y / length,
    z: z / length,
    day: 1,
    night: 0,
    warmth: Math.max(0, 1 - Math.min(progress, 1 - progress) / 0.22),
  };
};

/** The sound an event makes: cue, volume and the least gap between two of its kind. */
export const eventSound = (event: SbEvent): [SbSfx, number, number] | null => {
  switch (event.type) {
    case "strike":
      return ["slash", 0.5, 60];
    case "takedown":
      return ["thud", event.target ? 0.55 : 0.4, 80];
    case "suspect":
      return ["suspect", 0.25, 350];
    case "alert":
      return ["alert", 0.5, 300];
    case "body":
      return ["suspect", 0.35, 300];
    case "noise":
      return event.kind === "splash" ? ["splash", 0.18, 380] : null;
    case "throw":
      return ["throw", 0.35, 120];
    case "bite":
      return ["growl", 0.4, 400];
    case "hurt":
      return ["hurt", 0.5, 150];
    case "deflect":
      return ["clash", 0.25, 120];
    case "smoke":
      return ["smoke", 0.55, 100];
    case "substitute":
      return ["log", 0.6, 100];
    case "pouch":
      return ["coin", 0.45, 80];
    case "bush":
      return ["rustle", 0.22, 450];
    case "over":
      return event.won ? ["chime", 0.6, 0] : ["whoosh", 0.4, 0];
  }
};

/** A spot clear of blocks, bushes, ponds and patrol stops, near the camp's middle. */
export const silentBladeOpenSpot = (level: SbLevel, random: () => number) => {
  for (let attempt = 0; attempt < 40; attempt++) {
    const x = (random() * 2 - 1) * level.half * 0.5,
      y = (random() * 2 - 1) * level.half * 0.5;
    const clear =
      level.blocks.every(
        (block) =>
          Math.abs(block.x - x) > block.hw + 0.9 ||
          Math.abs(block.y - y) > block.hh + 0.9,
      ) &&
      [...level.bushes, ...level.ponds].every(
        (circle) =>
          (circle.x - x) * (circle.x - x) + (circle.y - y) * (circle.y - y) >
          (circle.radius + 0.8) * (circle.radius + 0.8),
      ) &&
      level.guards.every((guard) =>
        guard.route.every(
          (stop) => (stop.x - x) * (stop.x - x) + (stop.y - y) * (stop.y - y) > 1.2,
        ),
      ) &&
      (level.start.x - x) * (level.start.x - x) +
        (level.start.y - y) * (level.start.y - y) >
        9;
    if (clear) return { x, y };
  }
  return null;
};
