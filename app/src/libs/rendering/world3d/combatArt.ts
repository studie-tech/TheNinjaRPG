import { ID_TWIN_KUNAI } from "@/drizzle/constants";

/** A family determines the silhouette. Pigment and scale vary independently by tag. */
export const combatArts = {
  fire: [0xff5921, 0.89],
  blade: [0x57aeff, 0.585],
  storm: [0x846aff, 0.6],
  frost: [0x5bddff, 0.82],
  tide: [0x00bffe, 0.76],
  void: [0xb65aff, 1.04],
  ward: [0xffad29, 1.05],
  heal: [0x35ffad, 0.82],
  hit: [0xffb344, 0.57],
  wind: [0xa6ffe8, 0.75],
  earth: [0xef9534, 0.77],
  mist: [0x968cff, 0.72],
  claw: [0xff3856, 0.64],
  charge: [0xffd350, 0.86],
  seal: [0xfd6052, 0.78],
  flight: [0x48cbff, 0.89],
  field: [0x72dfff, 0.76],
} as const;

export type ArtFamily = keyof typeof combatArts;
export type CombatArt = {
  family: ArtFamily;
  color: number;
  scale: number;
  flight?:
    | "bird"
    | "beetle"
    | "kunai"
    | "twin"
    | "senbon"
    | "hook"
    | "arrow"
    | "shot"
    | "blade"
    | "star"
    | "arc"
    | "stone"
    | "paper"
    | "bolt"
    | "fire";
};

const pigments: [RegExp, number][] = [
  [/safe|cure|heal/, 0x40ffac],
  [/poison|nettle|bilge/, 0x99ec38],
  [/black|shadow|despair/, 0x764fc4],
  [/orange|ember|burn|flame|hellfire|scorched/, 0xff6023],
  [/violet|purple|binding|hush/, 0xb359ff],
  [/red|blood|heart|heavy|bite/, 0xff294c],
  [/brown|silt|plank|stone|clay/, 0xd78e50],
  [/yellow|gold|seam/, 0xffcb29],
  [/green/, 0x48f88a],
  [/white|steel|bone|iron|arrow/, 0xcdeaff],
  [/rime|frost|(?:^| )ice|hail/, 0x59e7ff],
  [/blue|water|isonade|anim_iso/, 0x248bff],
  [/fire|paper|playing card/, 0xff5921],
  [/air orb/, 0x99ffe0],
];

// Strip and slice names represent single cells of one large, simultaneous attack.
const shapes: [RegExp, ArtFamily][] = [
  [
    / - (slice|strip) |lens - eruption|_s\d{3}|mark|omen|safe pane|chalk line|skyglass blast/,
    "field",
  ],
  [/claw|bite|fang|splatter/, "claw"],
  [/slash|cutting|strike arc|blade|crescent|the line splits/, "blade"],
  [/heal|cure|benedict|falling dew|mend.*works faster/, "heal"],
  [/bubble|ward|shield|guard|barricade|barrier|hull closes/, "ward"],
  [/lightning|electric|zap|thunder/, "storm"],
  [/fire|burn|flame|smoulder|scorched|explosion|dragon king/, "fire"],
  [/earth|stone|rock|hammer|plank/, "earth"],
  [/ice|snow|diamond|shatter|crystal|glass lancet|frost/, "frost"],
  [/wind|air orb|tornado/, "wind"],
  [/water|isonade|anim_iso|tide/, "tide"],
  [/smoke|dust|poison|skull|nettle|cloud/, "mist"],
  [/darkness|warp|wormhole|void|despair|absence|shadow|drain/, "void"],
  [/increaseelement|power|absorb|aura|spark|presence|magic|blood/, "charge"],
  [
    /scan|judgement|prison|holy|spell|seal|hush|hourglass|moe[ :]|mother of echoes|chain|lock|grasp|rune|skyglass/,
    "seal",
  ],
  [/impact|^hit$/, "hit"],
];

const flights: [RegExp, NonNullable<CombatArt["flight"]>][] = [
  [/shuriken/, "star"],
  [/arc|crescent/, "arc"],
  [/kunai/, "kunai"],
  [/senbon/, "senbon"],
  [/arrow/, "arrow"],
  [/hook/, "hook"],
  [/bone|shard/, "blade"],
  [/shot/, "shot"],
  [/clay bird/, "bird"],
  [/clay beetle/, "beetle"],
  [/stone|clay/, "stone"],
  [/paper|card/, "paper"],
  [/fire|flame/, "fire"],
];

/** Resolve once when the battle record appears, using the asset metadata already in the scene. */
export function resolveCombatArt(
  name: string,
  scale = 1,
  projectile = false,
  actionId?: string,
): CombatArt | undefined {
  const key = name.toLowerCase();
  if (!key || key === "blank animation") return;
  const family = projectile
    ? "flight"
    : shapes.find(([pattern]) => pattern.test(key))?.[1];
  if (!family) return;
  const color =
    pigments.find(([pattern]) => pattern.test(key))?.[1] ?? combatArts[family][0];
  if (projectile) {
    const shape = flights.find(([pattern]) => pattern.test(key))?.[1] ?? "bolt";
    // Held weapons have physical dimensions. Atlas padding must not turn a knife into a spear.
    const magic = shape === "fire" || shape === "arc" || shape === "bolt";
    const size =
      magic || shape === "stone"
        ? Math.min(
            1.15,
            Math.max(
              0.55,
              Math.sqrt(Math.max(0, scale)) * (/small/.test(key) ? 0.57 : 0.78),
            ),
          )
        : Math.min(1.1, Math.max(0.85, 0.9 + 0.08 * scale));
    return {
      family,
      color,
      scale: size,
      flight: shape === "kunai" && actionId === ID_TWIN_KUNAI ? "twin" : shape,
    };
  }
  // Atlas scales include transparent margins. Compress their range around a single hex.
  const size =
    family === "field"
      ? 1
      : Math.min(
          1.55,
          Math.max(
            0.4,
            Math.sqrt(Math.max(0, scale)) * (/small/.test(key) ? 0.66 : 0.88),
          ),
        );
  return { family, color, scale: size };
}
