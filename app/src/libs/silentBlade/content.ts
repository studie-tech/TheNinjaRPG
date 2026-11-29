/**
 * Silent Blade's rules and balance: the infiltrator, the outlaws who guard each camp, the
 * Shadow Den's techniques and what a contract pays.
 *
 * Like the simulation, everything here is exactly rounded arithmetic only: the server
 * replays runs with these numbers, so no `Math.pow`, `**`, trigonometry or randomness.
 */
import {
  SB_CONTRACTS_PER_REGION,
  SILENT_BLADE_REGION_NAMES,
  SILENT_BLADE_REGIONS,
} from "@/drizzle/constants";
import { tdDailyReward } from "@/libs/towerDefense/balance";
import { geometricCost } from "@/libs/towerDefense/rng";

/** Simulation ticks per second. */
export const SB_TPS = 20;
export const SB_TICK_SECONDS = 1 / SB_TPS;

export const SB_REGIONS = SILENT_BLADE_REGIONS;
export type SbRegion = (typeof SB_REGIONS)[number];
export const SB_CONTRACTS = SB_CONTRACTS_PER_REGION;

/** The infiltrator. */
export const SB_HERO = {
  /** Body radius, in units (one unit is one hex). */
  radius: 0.3,
  /** Walking speed, in units per second. */
  speed: 3,
  hearts: 3,
  smokes: 1,
  /** How close an unaware outlaw must be for a takedown, from body to body. */
  reach: 0.55,
  /** How long a takedown holds the infiltrator, in seconds. */
  takedownSeconds: 0.4,
  /** How long the infiltrator cannot be struck again after a hit, in seconds. */
  guardSeconds: 1.1,
} as const;

/** Walking speed in ponds, as a share of the usual. */
export const SB_WADE_SPEED = 0.6;
/** Wading splashes this often, and outlaws this close hear it. */
export const SB_SPLASH_SECONDS = 0.6;
export const SB_SPLASH_RADIUS = 3.2;
/** A takedown is heard this far away. */
export const SB_TAKEDOWN_NOISE = 3;
/** Inside a bush and standing still, an outlaw closer than this still notices you. */
export const SB_BUSH_SENSE = 1.1;
/** An alerted outlaw's shout reaches comrades this far away. */
export const SB_SHOUT_RADIUS = 7;

/** A smoke bomb's cloud. */
export const SB_SMOKE = { radius: 2.3, seconds: 4, stunSeconds: 2.5 } as const;

/** Thrown kunai. */
export const SB_KUNAI = {
  speed: 9,
  /** Farthest an alerted outlaw throws from. */
  range: 6.5,
  /** Delay before an outlaw's first throw once alerted, then between throws. */
  windupSeconds: 0.55,
  everySeconds: 1.15,
  lifeSeconds: 1.2,
} as const;

export const SB_GUARD_KINDS = ["watchman", "sentry", "hound", "captain"] as const;
export type SbGuardKind = (typeof SB_GUARD_KINDS)[number];

export interface SbGuardInfo {
  name: string;
  plural: string;
  /** How far the outlaw sees, in units. */
  range: number;
  /** Cosine of half the vision cone's angle. */
  cosHalf: number;
  /** Patrol speed, and chasing speed once alerted, in units per second. */
  speed: number;
  chase: number;
  /** How fast suspicion fills, relative to a watchman's. */
  keenness: number;
  /** Body radius, in units. */
  radius: number;
  /** Hounds bite up close instead of throwing kunai. */
  bites: boolean;
  /** Captains can only be taken down from behind, even when unaware. */
  fromBehind: boolean;
}

/**
 * Outlaws by kind. Cone angles are given as their half-angle's cosine: 0.79 is about 38
 * degrees either side, 0.87 about 30, 0.34 about 70.
 */
export const SB_GUARD_INFO: Record<SbGuardKind, SbGuardInfo> = {
  watchman: {
    name: "Watchman",
    plural: "Watchmen",
    range: 5.4,
    cosHalf: 0.79,
    speed: 1.5,
    chase: 2.6,
    keenness: 1,
    radius: 0.32,
    bites: false,
    fromBehind: false,
  },
  sentry: {
    name: "Sentry",
    plural: "Sentries",
    range: 6.8,
    cosHalf: 0.87,
    speed: 0,
    chase: 2.4,
    keenness: 1,
    radius: 0.32,
    bites: false,
    fromBehind: false,
  },
  hound: {
    name: "Tracking hound",
    plural: "Tracking hounds",
    range: 3.2,
    cosHalf: 0.34,
    speed: 2.1,
    chase: 3.1,
    keenness: 1.25,
    radius: 0.3,
    bites: true,
    fromBehind: false,
  },
  captain: {
    name: "Captain",
    plural: "Captains",
    range: 6,
    cosHalf: 0.74,
    speed: 1.2,
    chase: 2.5,
    keenness: 1.5,
    radius: 0.38,
    bites: false,
    fromBehind: true,
  },
};

/** How a hound bites: from this close, this often. */
export const SB_BITE = { reach: 0.75, everySeconds: 0.9 } as const;

/**
 * Suspicion an outlaw gains per second while seeing the infiltrator, at the edge of its
 * sight and on top of that at point-blank range: a glimpse at the edge takes most of a
 * second to raise the alarm, a stroll in front of its nose a fraction of one.
 */
export const SB_SUSPICION = {
  edge: 1.7,
  near: 7,
  /** Shares of the rate while standing still, and while moving through a bush. */
  still: 0.65,
  bush: 0.5,
  /** Suspicion lost per second out of sight. */
  decay: 0.3,
  /** Seconds a suspicious outlaw waits out of sight before going to look. */
  lookAfterSeconds: 0.9,
} as const;

/** How long outlaws hunt and search before giving up, in seconds. */
export const SB_SEARCH = {
  /** An alerted outlaw that loses sight of you this long goes to search. */
  loseSeconds: 2.6,
  /** How long an outlaw looks around where it searches. */
  lookSeconds: 2.8,
} as const;

// Shadow Den techniques

export const SB_TRAINING = [
  "swiftness",
  "blend",
  "vitality",
  "smoke",
  "reach",
  "substitution",
] as const;
export type SbTraining = (typeof SB_TRAINING)[number];
export type SbTrainingLevels = Record<SbTraining, number>;

export interface SbTrainingInfo {
  name: string;
  summary: string;
  /** What each level adds, in words. */
  perLevel: string;
  max: number;
  /** Marks for the first level; each further level costs `growth` times more. */
  cost: number;
  growth: number;
}

export const SB_TRAINING_INFO: Record<SbTraining, SbTrainingInfo> = {
  swiftness: {
    name: "Light Feet",
    summary: "Move faster without a sound.",
    perLevel: "+5% walking speed",
    max: 4,
    cost: 60,
    growth: 1.9,
  },
  blend: {
    name: "Shadow Blend",
    summary: "Outlaws take longer to be sure they saw you.",
    perLevel: "-7% suspicion gained",
    max: 4,
    cost: 80,
    growth: 1.9,
  },
  vitality: {
    name: "Iron Body",
    summary: "Shrug off one more kunai before you are caught.",
    perLevel: "+1 heart",
    max: 2,
    cost: 150,
    growth: 2.4,
  },
  smoke: {
    name: "Smoke Pouch",
    summary: "Carry another smoke bomb into every contract.",
    perLevel: "+1 smoke bomb",
    max: 2,
    cost: 120,
    growth: 2.4,
  },
  reach: {
    name: "Long Reach",
    summary: "Strike an unaware outlaw from a little further away.",
    perLevel: "+10% takedown reach",
    max: 3,
    cost: 90,
    growth: 2,
  },
  substitution: {
    name: "Substitution",
    summary:
      "The blow that would catch you strikes a log instead, and pursuers lose you.",
    perLevel: "+1 escape per contract",
    max: 1,
    cost: 400,
    growth: 1,
  },
};

/** What one level of each technique changes. */
export const SB_TRAINING_EFFECT = {
  swiftness: 0.05,
  blend: 0.07,
  vitality: 1,
  smoke: 1,
  reach: 0.12,
  substitution: 1,
} as const;

export const sbNoTraining = (): SbTrainingLevels => ({
  swiftness: 0,
  blend: 0,
  vitality: 0,
  smoke: 0,
  reach: 0,
  substitution: 0,
});

/** Marks for the next level of a technique, or null once it is mastered. */
export const sbTrainingCost = (id: SbTraining, levels: SbTrainingLevels) => {
  const info = SB_TRAINING_INFO[id];
  const level = levels[id] ?? 0;
  if (level >= info.max) return null;
  return geometricCost(info.cost, info.growth, level);
};

// Regions

export interface SbRegionInfo {
  name: string;
  /** Where in Seichi it lies, for the region card. */
  region: string;
  summary: string;
  /** The outlaw band holding the camps. */
  band: string;
  /** The terrain biome the camps stand on. */
  biome: "ground" | "dessert" | "snow";
  /** Where the sun stands, from 0 at sunrise to 1 at sunset; the camps are hit by day. */
  sun: number;
  /** Colour the light takes on as the sun lowers. */
  dusk: number;
  /** How the camps are built. */
  camp: SbCampPlan;
  /** The captain who holds the region's last contract. */
  captain: string;
}

/** What a region's camps hold, before the contract's own difficulty adds to them. */
export interface SbCampPlan {
  /** Huts, tents or stalls: solid blocks outlaws cannot see through. */
  huts: number;
  /** Crates and barrels: small blocks. */
  crates: number;
  trees: number;
  rocks: number;
  bushes: number;
  ponds: number;
  /** Share of outlaws that are hounds. */
  hounds: number;
  /** Share of outlaws that stand watch instead of patrolling. */
  sentries: number;
}

export const SB_REGION_INFO: Record<SbRegion, SbRegionInfo> = {
  horizon: {
    name: SILENT_BLADE_REGION_NAMES.horizon,
    region: "Horizon, the academy town",
    summary:
      "Bandits have taken over the farmsteads beyond the academy and hide a stolen supply ledger among the barns.",
    band: "Field bandits",
    biome: "ground",
    sun: 0.45,
    dusk: 0xffb27a,
    camp: {
      huts: 4,
      crates: 5,
      trees: 9,
      rocks: 3,
      bushes: 8,
      ponds: 2,
      hounds: 0,
      sentries: 0.25,
    },
    captain: "Old Kurogane",
  },
  akasumi: {
    name: SILENT_BLADE_REGION_NAMES.akasumi,
    region: "Akasumi, the forest village",
    summary:
      "Grave robbers camp between the forest shrines, guarding scrolls they dug out of the old altars.",
    band: "Shrine robbers",
    biome: "ground",
    sun: 0.3,
    dusk: 0xffc89a,
    camp: {
      huts: 2,
      crates: 3,
      trees: 20,
      rocks: 5,
      bushes: 10,
      ponds: 2,
      hounds: 0.1,
      sentries: 0.3,
    },
    captain: "Mother Hotaru",
  },
  akikaze: {
    name: SILENT_BLADE_REGION_NAMES.akikaze,
    region: "Akikaze, the canyon village",
    summary:
      "Deserters work a stolen quarry in the canyon and keep the village's survey maps under heavy guard.",
    band: "Quarry deserters",
    biome: "dessert",
    sun: 0.6,
    dusk: 0xff9a5a,
    camp: {
      huts: 4,
      crates: 8,
      trees: 3,
      rocks: 14,
      bushes: 5,
      ponds: 1,
      hounds: 0.15,
      sentries: 0.35,
    },
    captain: "Ganryu the Breaker",
  },
  hyorin: {
    name: SILENT_BLADE_REGION_NAMES.hyorin,
    region: "Hyorin, the mountain village",
    summary:
      "Smugglers winter in tents above the pass, their hounds sniffing the snow for anyone who follows them.",
    band: "Pass smugglers",
    biome: "snow",
    sun: 0.4,
    dusk: 0xffd2b0,
    camp: {
      huts: 4,
      crates: 5,
      trees: 12,
      rocks: 6,
      bushes: 6,
      ponds: 2,
      hounds: 0.3,
      sentries: 0.3,
    },
    captain: "Shirane of the Pass",
  },
  mei: {
    name: SILENT_BLADE_REGION_NAMES.mei,
    region: "the Syndicate's outlaw stronghold",
    summary:
      "The Syndicate trades stolen secrets in its own bazaar. Every stall is watched, and its captain trusts nobody.",
    band: "Syndicate enforcers",
    biome: "dessert",
    sun: 0.8,
    dusk: 0xff7a4a,
    camp: {
      huts: 6,
      crates: 9,
      trees: 4,
      rocks: 4,
      bushes: 5,
      ponds: 1,
      hounds: 0.2,
      sentries: 0.4,
    },
    captain: "Broker Sayo",
  },
};

/** A contract's difficulty, 0 for the first contract up to 39 for the last captain. */
export const sbDifficulty = (region: SbRegion, index: number) =>
  SB_REGIONS.indexOf(region) * SB_CONTRACTS +
  Math.max(0, Math.min(SB_CONTRACTS - 1, index));
export const SB_MAX_DIFFICULTY = SB_REGIONS.length * SB_CONTRACTS - 1;

/**
 * How the outlaws of a contract at `difficulty` are stronger than the first camp's: they
 * walk a little faster, see a little further and are surer of what they saw. The
 * contract's camp shows all of it; nothing follows the player's own power.
 */
export const sbDifficultyScale = (difficulty: number) => ({
  speed: 1 + difficulty * 0.006,
  range: 1 + difficulty * 0.006,
  keenness: 1 + difficulty * 0.012,
});

/** Stars a contract can earn: cleared, never raising the alarm, and beating its par time. */
export const SB_STARS = ["cleared", "ghost", "swift"] as const;
export type SbStar = (typeof SB_STARS)[number];

/** Marks one star of a contract at `difficulty` is worth the first time it is earned. */
export const sbStarMarks = (difficulty: number) => 10 + difficulty * 3;
/** Share of a star's marks a replay earns once that star is already held. */
export const SB_REPEAT_SHARE = 0.25;
/** Marks per coin pouch picked up in a contract at `difficulty`. */
export const sbPouchMarks = (difficulty: number) => 4 + Math.floor(difficulty / 4);

/** The daily contract is played at a difficulty from this range, the day picks which. */
export const SB_DAILY_DIFFICULTIES = [10, 14, 18, 21, 24, 27, 30] as const;

// Heat and the elusive contract

/** Rules a heat level or the week's elusive contract lays on its camp. */
export const SB_MODIFIERS = [
  "keen",
  "jumpy",
  "drilled",
  "reinforced",
  "emptyPouch",
  "oneBreath",
  "thinBrush",
  "dawn",
] as const;
export type SbModifier = (typeof SB_MODIFIERS)[number];

export const SB_MODIFIER_INFO: Record<SbModifier, { name: string; summary: string }> = {
  keen: { name: "Keen Eyes", summary: "Outlaws see 20% further." },
  jumpy: { name: "Light Sleepers", summary: "Suspicion fills 35% faster." },
  drilled: { name: "Drilled Guards", summary: "Outlaws walk and chase 15% faster." },
  reinforced: { name: "Reinforcements", summary: "Two more outlaws stand guard." },
  emptyPouch: { name: "Empty Pouch", summary: "No smoke bombs." },
  oneBreath: {
    name: "One Breath",
    summary: "One hit ends the contract; Iron Body and Substitution do not help.",
  },
  thinBrush: { name: "Thin Brush", summary: "Bushes no longer hide you." },
  dawn: {
    name: "Dawn Deadline",
    summary: "The camp wakes at dawn: the contract fails at half again its par.",
  },
};

/** What each modifier multiplies, adds, or the share of par the dawn deadline allows. */
export const SB_MODIFIER_EFFECT = {
  keen: 1.2,
  jumpy: 1.35,
  drilled: 1.15,
  reinforced: 2,
  dawn: 1.5,
} as const;

/** Heat levels each region opens once its captain falls. */
export const SB_HEAT_LEVELS = 5;

/**
 * The rules each region's heat levels add, one more per level, so heat 3 plays under the
 * first three. Each region leans on what its camps already make hard.
 */
export const SB_REGION_HEAT: Record<SbRegion, readonly SbModifier[]> = {
  horizon: ["keen", "emptyPouch", "jumpy", "drilled", "dawn"],
  akasumi: ["thinBrush", "jumpy", "keen", "oneBreath", "drilled"],
  akikaze: ["drilled", "reinforced", "emptyPouch", "keen", "oneBreath"],
  hyorin: ["jumpy", "thinBrush", "reinforced", "dawn", "oneBreath"],
  mei: ["reinforced", "keen", "dawn", "emptyPouch", "jumpy"],
};

/** The rules a region's heat level plays under. */
export const sbHeatModifiers = (region: SbRegion, heat: number) =>
  SB_REGION_HEAT[region].slice(0, Math.max(0, Math.min(SB_HEAT_LEVELS, heat)));

/** Difficulty each heat level adds to its region's captain's camp. */
export const SB_HEAT_DIFFICULTY_STEP = 3;

/** A heat level's difficulty: its region's captain's, raised a step for every level. */
export const sbHeatDifficulty = (region: SbRegion, heat: number) =>
  sbDifficulty(region, SB_CONTRACTS - 1) + heat * SB_HEAT_DIFFICULTY_STEP;

/** The week's elusive contract is played at one of these difficulties, the week picks which. */
export const SB_ELUSIVE_DIFFICULTIES = [30, 33, 36, 39] as const;
/** How many rules the elusive contract lays on its camp. */
export const SB_ELUSIVE_MODIFIERS = 2;
/** An elusive contract's stars are worth this many times a usual star. */
export const SB_ELUSIVE_STAR_SHARE = 3;
/** The elusive bounty pays this many daily Shadow Den reports. */
export const SB_ELUSIVE_BOUNTY_SHARE = 2;

/** What taking the week's elusive target pays a character of `level`. */
export const sbElusiveBounty = (level: number) => {
  const report = tdDailyReward(level);
  return {
    ryo: report.ryo * SB_ELUSIVE_BOUNTY_SHARE,
    prestige: report.prestige * SB_ELUSIVE_BOUNTY_SHARE,
    villageTokens: report.villageTokens * SB_ELUSIVE_BOUNTY_SHARE,
  };
};

/**
 * Village score points per star of a member's best clear of each daily contract, and of
 * the week's elusive contract.
 */
export const SB_VILLAGE_POINTS = { daily: 1, elusive: 2 } as const;

/**
 * What the week's leading villages win when the standings settle on Monday: tokens for
 * the village, and prestige and marks for each member who scored for it that week.
 */
export const SB_VILLAGE_PRIZE = {
  villageTokens: 3000,
  prestige: 300,
  marks: 200,
} as const;

/** The region a contract key such as `horizon-3` names, with its index from 0. */
export const parseSbContractKey = (key: string) => {
  const match = /^([a-z]+)-(\d)$/.exec(key);
  const region = match?.[1] as SbRegion | undefined;
  const index = Number(match?.[2]);
  if (!region || !SB_REGIONS.includes(region) || !(index >= 0 && index < SB_CONTRACTS))
    return null;
  return { region, index };
};

/** The region and level a heat key such as `heat-horizon-2` names. */
export const parseSbHeatKey = (key: string) => {
  const match = /^heat-([a-z]+)-(\d)$/.exec(key);
  const region = match?.[1] as SbRegion | undefined;
  const heat = Number(match?.[2]);
  if (!region || !SB_REGIONS.includes(region) || !(heat >= 1 && heat <= SB_HEAT_LEVELS))
    return null;
  return { region, heat };
};
