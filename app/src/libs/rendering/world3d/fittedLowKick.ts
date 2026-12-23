import { MathUtils } from "three";
import {
  canBeltDagger,
  kunaiProfile,
  unarmedGuard,
} from "@/libs/rendering/world3d/fittedCombatLoader";
import steps from "@/libs/rendering/world3d/fittedKickSteps.json";
import { longFoxEars } from "@/libs/rendering/world3d/foxEquipment";
import {
  type GuardSpacing,
  sampleGuardSpacing,
} from "@/libs/rendering/world3d/guardSpacing";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";
import { facialHairStyleProfiles, hairStyleProfiles } from "@/validators/register";

export const kickContact = 146 / 240;
export const kickLength = 1.5;

type Steps = Record<CharacterModelDetail, readonly number[]> & {
  // The leading edge meets some guards before the toe finishes extending.
  contactFrame?: number;
  // A low guard can touch the top of the foot before the toe reaches it.
  sandalMm?: number;
  // Move the planted foot with the approach so the toe meets the guard from the side.
  lateralMm?: number;
  // Long reaches transfer weight onto the other foot before the strike.
  stepIn?: boolean;
  // Rotate around the supporting sole when the guard is below the straight kick.
  aim?: { degrees: number; soleMm: number };
  // The return follows the attacking surface, independent of the resting guard.
  counter?: GuardSpacing;
};
const reaches = {
  male: new Map<string, Steps>(Object.entries(steps.male.steps)),
  female: new Map<string, Steps>(Object.entries(steps.female.steps)),
};

/** Look up the counter pose for this body and low-kick target. */
export const kickCounter = (body: CharacterBody, target: KickTarget) =>
  reaches[body].get(target.profile)?.counter;

export type KickTarget = {
  id: string;
  profile: string;
  sandals: boolean;
  contact?: number;
};

// Replica mounts and the thrown blade use separate points on the belt.
const accessories = [
  "beads",
  "gem",
  "mask",
  "necklace",
  "ring",
  "shield",
  "scarf",
  "bow",
  "sickle",
  "weapon-f08fab6aa1",
];
const fieldLayers = new Map<string, readonly string[]>([
  ["body", ["body"]],
  ["shirt", ["shirt"]],
  ["legs", ["pants"]],
  ["feet", ["sandals", "boots"]],
  [
    "head",
    [
      "head-hard",
      "head-soft",
      "head-sharp",
      "head-elderly",
      "head-small",
      "head-round",
    ],
  ],
  ["hair", Object.values(hairStyleProfiles)],
  ["beard", Object.values(facialHairStyleProfiles)],
  ["glasses", ["glasses"]],
  ["piercing", ["piercing"]],
  ["bandana", ["bandana"]],
  ["scar", ["scar"]],
  ["tattoo", ["tattoo"]],
  ["THROWN", ["shuriken", kunaiProfile, "dagger"]],
  [
    "CHEST",
    ["shirt", "kitsune-armor", "plate", "leather", "necklace", "hooded-cloak", "robe"],
  ],
  ["WAIST", ["belt", "skirt", "sash"]],
  ["LEGS", ["pants", "legarmour", "skirt", "necklace"]],
  ["FEET", ["sandals", "boots", "footarmour", "tabi"]],
  [
    "HEAD",
    [
      "crown",
      "headband",
      "helmet-horned",
      "hood-horned",
      "mask",
      "necklace",
      "wide-hat",
      "hood",
      longFoxEars,
    ],
  ],
  ["HAND", ["gloves"]],
  ["HAND_1", ["gloves", "armarmour", "bow"]],
  [
    "HAND_2",
    [
      "gloves",
      "armarmour",
      "sword",
      "axe",
      "bow",
      "dagger",
      "katana",
      "paired-daggers",
      "fan",
      "whip",
      "hachiwara",
      "saber",
      "spear",
      "sickle",
      "flail",
      "club",
      "weapon-a40f5c2bc7",
    ],
  ],
  ["KEYSTONE", ["bracelet", "crown", "mask", "necklace", "piercing", "ring"]],
  ...Array.from({ length: 6 }, (_, i): [string, readonly string[]] => [
    `ITEM_${i + 1}`,
    accessories,
  ]),
]);

/** Match the target's outfit to a supported low-kick contact. */
export const kickTarget = (
  appearance: SpriteAppearance,
  id: string,
  profile: string,
): KickTarget | undefined => {
  const { body, layers } = appearance;
  const reach = reaches[body].get(profile);
  if (!reach) return;
  const outfit = new Map<string, string>();
  for (const { slot, profile, mirror } of layers) {
    if (
      !slot ||
      outfit.has(slot) ||
      (mirror && slot !== "HAND_2") ||
      !fieldLayers.get(slot)?.includes(profile)
    )
      return;
    outfit.set(slot, profile);
  }
  if (
    !unarmedGuard(appearance, "stowed") ||
    (outfit.get("THROWN") === "dagger" && !canBeltDagger(appearance)) ||
    // The robe hem and tabi share the same lower-leg cut.
    (outfit.get("FEET") === "tabi") !== (outfit.get("CHEST") === "robe") ||
    outfit.get("body") !== "body" ||
    outfit.get("shirt") !== "shirt" ||
    outfit.get("legs") !== "pants" ||
    !outfit.has("head") ||
    !outfit.has("feet")
  )
    return;
  // Equipment replaces the base shoe while preserving its underlying layer.
  const sandals = (outfit.get("FEET") ?? outfit.get("feet")) === "sandals";
  return {
    id,
    profile,
    sandals,
    ...(reach.contactFrame ? { contact: reach.contactFrame / 240 } : {}),
  };
};

/** Position the whole fighter over the planted sole. The amount of travel
 * depends on the guard silhouette at contact and the reach of the shoe. */
export const planKick = (
  body: CharacterBody,
  target: KickTarget,
  detail: CharacterModelDetail,
  cycle: number,
  distance: number,
) => {
  const reach = reaches[body].get(target.profile);
  if (
    !reach ||
    !Number.isFinite(cycle) ||
    !(Math.abs(distance - 4 / Math.sqrt(3)) < 1e-5)
  )
    return;
  const stride = sampleGuardSpacing(reach[detail], cycle - Math.floor(cycle));
  const advance = stride + (target.sandals ? (reach.sandalMm ?? 11) / 1000 : 0);
  const lateral = (reach.lateralMm ?? 0) / 1000;
  const angle = MathUtils.degToRad(reach.aim?.degrees ?? 0);
  const pivot = (reach.aim?.soleMm ?? 0) / 1000;
  const path = steps[body];
  const track = reach.stepIn ? path.stepMm : path.mm;
  return (seconds: number) => {
    const t = MathUtils.clamp(seconds, 0, kickLength);
    const frame = t * 30;
    const i = Math.min(track.length - 2, Math.floor(frame)),
      r = frame - i;
    const [x0 = 0, z0 = 0] = track[i] ?? [];
    const [x1 = 0, z1 = 0] = track[i + 1] ?? [];
    const weight = MathUtils.lerp(path.weight[i] ?? 0, path.weight[i + 1] ?? 0, r);
    const turn =
      MathUtils.smoothstep(t, 0, 0.35) *
      (1 - MathUtils.smoothstep(t, 0.95, kickLength));
    // Keep the near hand outside the belt through the turn. The controller
    // blends in from the live guard, so this track only handles the return.
    const extension =
      MathUtils.smoothstep(t, 0.34, 0.59) * (1 - MathUtils.smoothstep(t, 0.69, 0.97));
    const tuck = body === "male" ? 0.05 * extension : 0;
    const pitch = angle * extension;
    const step = reach.stepIn ? walkingStep(t) : undefined;
    return {
      step,
      x: MathUtils.lerp(x0, x1, r) / 1000 + lateral * weight,
      ...(pitch ? { pitch, lift: pivot * Math.sin(pitch) } : {}),
      z:
        MathUtils.lerp(z0, z1, r) / 1000 +
        advance * weight +
        (pitch ? pivot * (1 - Math.cos(pitch)) : 0),
      yaw: path.yaw * turn,
      guardWeight: MathUtils.smoothstep(t, 1, kickLength) + tuck,
    };
  };
};
// A step into range and a backing step on recovery. Leave the extended
// leg entirely to the kick and keep the original impact and action clocks.
const walkingStep = (seconds: number) => {
  const approach = seconds < kickContact;
  const time = approach ? seconds : kickLength - seconds;
  const peak = approach ? 0.185 : 0.235;
  const weight =
    (approach ? 0.66 : 0.79) *
    MathUtils.smoothstep(time, approach ? 0.028 : 0.012, peak) *
    (1 - MathUtils.smoothstep(time, peak, approach ? 0.32 : 0.44));
  if (weight > 0) return { phase: approach ? 0.76 : 0.84, offset: time - peak, weight };
};

export type KickPath = NonNullable<ReturnType<typeof planKick>>;
