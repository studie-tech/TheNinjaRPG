import type { CombatBiome } from "@/drizzle/constants";

/**
 * Shared server-corrected visual fronts fade smoothly; snow/ice and desert select their own
 * precipitation, and scattered clouds cross the sky between fronts.
 */
export const getWorldWeather = (biome: CombatBiome, now: number): WorldWeather => {
  if (!Number.isFinite(now) || biome === "default")
    return { kind: "clear", intensity: 0 };
  const front = Math.sin((now * Math.PI * 2) / 720_000);
  if (front < 0) return { kind: "clouds", intensity: Math.min(1, -front * 2) };
  const intensity = front ** 2 * 0.7;
  return {
    kind:
      intensity <= 0.001
        ? "clear"
        : biome === "dessert"
          ? "sandstorm"
          : biome === "snow" || biome === "ice"
            ? "snow"
            : "rain",
    intensity,
  };
};

export type WorldWeather = {
  kind: "clear" | "clouds" | "rain" | "snow" | "sandstorm";
  intensity: number;
};

/** A sky of one player's own, drawn in place of the world's. */
export type WorldSky = {
  /** How far the drawn clock runs behind the world's. */
  shiftMs: number;
  weather: WorldWeather;
};
