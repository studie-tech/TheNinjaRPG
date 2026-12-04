import type { CsSfx } from "@/drizzle/constants";
import { CS_RUN_SECONDS, type CsJutsu } from "@/libs/chakraStorm/content";
import type { CsEvent } from "@/libs/chakraStorm/sim";
import type { TdElement } from "@/libs/towerDefense/content";

/**
 * The sun at a point of the run: `path` gives its progress from sunrise (0) to sunset
 * (1) at the start and end of the run. Low suns are warm; past sunset the day fades.
 */
export const chakraStormSun = (
  path: [number, number],
  seconds: number,
  endless: boolean,
) => {
  // A scouting run follows the sun across one afternoon; Undercover's days come and go.
  const share = endless
    ? Math.abs(((seconds / 1_200) % 2) - 1)
    : Math.min(1, seconds / CS_RUN_SECONDS);
  const progress = path[0] + (path[1] - path[0]) * share;
  const angle = Math.PI * Math.max(0.04, Math.min(0.96, progress));
  const x = Math.cos(angle),
    y = -Math.sin(angle) * 0.65,
    z = 0.28 + Math.sin(angle) * 0.8;
  const length = Math.hypot(x, y, z);
  const night = Math.max(0, Math.min(1, (progress - 1) * 4));
  return {
    x: x / length,
    y: y / length,
    z: z / length,
    day: 1 - night * 0.6,
    night,
    warmth: Math.max(0, 1 - Math.min(progress, 1 - progress) / 0.18),
  };
};

/**
 * Each jutsu's cast: its cue, volume, and the shortest gap between two of them. The hero's
 * own throws sit above the crowd's hits, so the player always hears what they fire.
 */
const CAST_SOUNDS: Record<CsJutsu, [CsSfx, number, number]> = {
  shuriken: ["throw", 0.26, 80],
  ember: ["fire", 0.32, 140],
  // Sickles never cast; the scene whirls them once a turn instead.
  gale: ["wind", 0.2, 400],
  thunder: ["lightning", 0.38, 140],
  tidal: ["splash", 0.42, 220],
  stonefang: ["earth", 0.34, 160],
  frost: ["ice", 0.32, 180],
  wisps: ["release", 0.26, 220],
};

/** Each element's hit: thrown steel bites, flames lick, bolts zap, water slaps, wind cuts. */
const HIT_SOUNDS: Record<TdElement, [CsSfx, number, number]> = {
  physical: ["impact", 0.13, 55],
  fire: ["fire", 0.09, 170],
  lightning: ["zap", 0.12, 90],
  water: ["splash", 0.08, 140],
  wind: ["scrape", 0.1, 75],
  earth: ["earth", 0.09, 190],
};

/**
 * The sound an event makes, as [cue, volume, shortest gap in ms between two of its kind],
 * or null for none. Crits ring like a blade, every element hits with its own sound, small
 * raiders pop and heavy ones thud, crystals chime and everything big booms; the audio
 * layer varies the pitch of each.
 */
export const eventSound = (event: CsEvent): [CsSfx, number, number] | null => {
  switch (event.type) {
    case "hit":
      return event.crit ? ["slash", 0.26, 90] : HIT_SOUNDS[event.element];
    case "kill":
      if (event.kind === "boss") return ["explosion", 0.85, 0];
      if (event.elite) return ["explosion", 0.5, 0];
      if (
        event.kind === "brute" ||
        event.kind === "veteran" ||
        event.kind === "juggernaut"
      )
        return ["heavy", 0.3, 110];
      return ["puff", 0.16, 50];
    case "cast":
      return CAST_SOUNDS[event.jutsu];
    case "chain":
      // Awakened thunder forks through the crowd with a second crack.
      return event.awakened ? ["lightning", 0.2, 220] : null;
    case "burst":
      return ["explosion", event.awakened ? 0.4 : 0.24, 110];
    case "bloom":
      return ["shatter", 0.3, 160];
    case "hurt":
      return ["hurt", 0.4, 350];
    case "pickup":
      if (event.kind === "scroll") return ["chime", 0.6, 0];
      if (event.kind === "onigiri") return ["heal", 0.45, 0];
      if (event.kind === "talisman") return ["whoosh", 0.55, 0];
      // Rarer crystals ring a touch louder than common ones.
      return ["crystal", event.value >= 2 ? 0.16 : 0.1, 60];
    case "level":
      return ["sparkle", 0.5, 0];
    case "awaken":
      return ["seal", 0.75, 0];
    case "revive":
      return ["heal", 0.75, 0];
    case "boss":
      return ["roar", 0.75, 0];
    case "bossWindup":
      return ["charge", 0.55, 0];
    case "bossBurst":
      return ["pulse", 0.45, 0];
    case "elite":
      // Elites can arrive in a pack; one rising charge announces them.
      return ["charge", 0.35, 1500];
    case "swarm":
      return ["roar", 0.45, 0];
    case "over":
      return event.won ? ["chime", 0.8, 0] : ["hurt", 0.6, 0];
    default:
      return null;
  }
};
