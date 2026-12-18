import { describe, expect, it } from "bun:test";
import { getWorldWeather } from "@/libs/rendering/worldWeatherState";

describe("regional world weather", () => {
  it("shares a smooth live front across rain, snowy regions and desert sandstorms", () => {
    for (const [biome, kind] of [
      ["ground", "rain"],
      ["ocean", "rain"],
      ["snow", "snow"],
      ["ice", "snow"],
      ["dessert", "sandstorm"],
    ] as const) {
      expect(getWorldWeather(biome, 180_000)).toEqual({ kind, intensity: 0.7 });
      expect(getWorldWeather(biome, 540_000)).toEqual({ kind: "clouds", intensity: 1 });
      const before = getWorldWeather(biome, 120_000).intensity;
      expect(getWorldWeather(biome, 120_016).intensity - before).toBeGreaterThan(0);
      expect(getWorldWeather(biome, 120_016).intensity - before).toBeLessThan(0.001);
    }
    expect(getWorldWeather("default", 180_000).kind).toBe("clear");
    expect(getWorldWeather("ground", Number.NaN).kind).toBe("clear");
  });

  it("fades clouds in from the end of a front and out before the next", () => {
    const before = getWorldWeather("ground", 361_000);
    expect(before.kind).toBe("clouds");
    expect(before.intensity).toBeGreaterThan(0);
    expect(before.intensity).toBeLessThan(0.02);
    expect(getWorldWeather("ground", 719_000).kind).toBe("clouds");
    expect(getWorldWeather("ground", 719_000).intensity).toBeLessThan(0.02);
    expect(getWorldWeather("default", 540_000).kind).toBe("clear");
  });
});
