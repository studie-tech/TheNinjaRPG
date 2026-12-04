import type { TdSfx } from "@/drizzle/constants";
import type { TdSealArt, TdUltimate } from "@/libs/towerDefense/content";
import type { TdBossMove, TdEvent } from "@/libs/towerDefense/sim";

/**
 * The sound for a simulation event: cue, relative volume and minimum gap in ms. Sound
 * marks what the player did and what demands attention, plus the hero's own throws, the
 * shuriken that land and the ryo each kill pays; jutsu casts and small blasts stay silent
 * so a crowded wave stays calm.
 */
export const towerDefenseEventSound = (
  event: TdEvent,
): [TdSfx, number, number] | null => {
  switch (event.type) {
    case "throw":
      // Multishot throws several at once and fast throwers stream them; the gap keeps
      // each volley to one swish.
      return event.from === "hero" ? ["throw", 0.12, 70] : null;
    case "enemyShot":
      // Incoming darts are what the hero must react to; a volley keeps to one whoosh.
      return ["whoosh", 0.22, 150];
    case "hit":
      // Physical hits are thrown steel; the gap keeps a ricochet or volley to one bite.
      return event.element === "physical" && !event.shield
        ? ["impact", event.crit ? 0.16 : 0.09, 60]
        : null;
    case "kill":
      // A bounty clinks like picked-up ryo, softer and spaced so a cleared crowd jingles.
      return event.boss
        ? ["explosion", 0.9, 0]
        : event.ryo > 0
          ? ["coin", 0.25, 90]
          : null;
    case "art":
      return event.art === "fizzle"
        ? ["smoke", 0.4, 0]
        : [ART_SOUNDS[event.art], 0.75, 0];
    case "seal":
      return ["seal", 0.35, 0];
    case "ultimate":
      return [ULTIMATE_SOUNDS[event.ultimate], 0.85, 0];
    case "explosion":
      // A tag or bomber booms softer than a big blast; a cluster going off at once is one boom.
      if (event.radius >= 3.5) return ["explosion", 0.9, 0];
      // Mortar shells land often enough to stay part of the silent stream.
      if (event.cause === "tag") return ["explosion", 0.55, 120];
      return event.cause === "bomber" ? ["explosion", 0.45, 120] : null;
    case "heroHit":
      return ["hurt", 0.3, 900];
    case "substitution":
      // A timed substitution leaves the log to take the blow; a missed one only smokes.
      return event.perfect ? ["log", 0.8, 0] : ["smoke", 0.5, 0];
    case "blink":
      return ["pulse", 0.5, 0];
    case "bossMove":
      return [BOSS_MOVE_SOUNDS[event.move], 0.65, 1500];
    case "wave":
      return event.boss ? ["roar", 0.6, 0] : null;
    case "loot":
      return event.collected
        ? [event.kind === "ryo" || event.kind === "scroll" ? "coin" : "chime", 0.6, 0]
        : null;
    case "secondWind":
      return ["pulse", 0.9, 0];
    default:
      return null;
  }
};

const BOSS_MOVE_SOUNDS: Record<TdBossMove, TdSfx> = {
  slam: "charge",
  summon: "smoke",
  roar: "roar",
  charge: "whoosh",
  barrage: "clash",
  heal: "heal",
};

const ART_SOUNDS: Record<TdSealArt, TdSfx> = {
  dragon_flame: "fire",
  thunder_strike: "lightning",
  water_prison: "ice",
  cyclone: "whoosh",
  mystic_palm: "heal",
  earth_dome: "earth",
};

const ULTIMATE_SOUNDS: Record<TdUltimate, TdSfx> = {
  clones: "smoke",
  tempest: "whoosh",
  amaterasu: "fire",
  tsukuyomi: "shimmer",
  cataclysm: "charge",
};
