import { expect, it } from "bun:test";
import { DirectionalLight, HemisphereLight, Vector3 } from "three";
import { WORLD_DAY_SECONDS } from "@/drizzle/constants";
import {
  lightOutdoorScene,
  outdoorSunlight,
  villageLightLevel,
} from "@/libs/rendering/world3d/outdoorLight";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";

it("shortens afternoon casts in street view without rotating the sun or moving dawn", () => {
  const clock = (phase: number) => new Date(phase * WORLD_DAY_SECONDS * 1000);
  for (const phase of [0, 0.25, 0.5, 1]) {
    expect(outdoorSunlight(clock(phase), true)).toEqual(outdoorSunlight(clock(phase)));
  }
  const time = clock(0.84);
  const base = outdoorSunlight(time);
  const street = outdoorSunlight(time, true);
  expect(street.day).toBe(base.day);
  expect(Math.atan2(street.y, street.x)).toBeCloseTo(Math.atan2(base.y, base.x));
  const length = (sun: typeof base) => Math.hypot(sun.x, sun.y) / sun.z;
  expect(length(street)).toBeLessThan(length(base));
  expect(length(street)).toBeGreaterThan(length(base) * 0.7);
});

it("lights winter windows in daylight and brings the settlements up to the same level at night", () => {
  const noon = outdoorSunlight();
  const low = { ...noon, z: 0.31 };
  expect(villageLightLevel(noon, "winter")).toBeGreaterThan(villageLightLevel(noon));
  for (const climate of ["temperate", "arid", "winter"] as const) {
    expect(villageLightLevel(noon, climate)).toBeLessThan(
      villageLightLevel(low, climate),
    );
    expect(villageLightLevel(low, climate)).toBeLessThan(1);
    expect(villageLightLevel({ ...low, day: 0 }, climate)).toBe(1);
  }
});

it("separates daylight from open shade and clears the tint at night or without sun", () => {
  const sun = new DirectionalLight();
  const ambient = new HemisphereLight();
  const game = {
    quality: "high" as const,
    lighting: { sun, ambient },
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS, sunlight: true },
    setShadows: () => {},
  };
  const sample = (
    climate: "winter" | "arid" | "temperate",
    day = 1,
    direct = 1,
    quality: "low" | "balanced" | "high" = "high",
  ) => {
    lightOutdoorScene(
      { ...game, quality },
      new Vector3(),
      { ...outdoorSunlight(), day, z: 0.4 },
      { sun: direct, ambient: 1 },
      undefined,
      climate,
    );
    return {
      sky: ambient.color.getHex(),
      ground: ambient.groundColor.getHex(),
      key: sun.intensity,
      fill: ambient.intensity,
      blue: sun.intensity * sun.color.b,
    };
  };
  const snow = sample("winter");
  const sand = sample("arid");
  expect(snow.sky).not.toBe(sand.sky);
  expect(snow.ground).not.toBe(sand.ground);
  expect(sample("temperate").sky).not.toBe(snow.sky);
  expect(sample("arid", 1, 0).sky).toBe(sample("winter", 1, 0).sky);
  expect(sample("arid", 0)).toEqual(sample("winter", 0));
  const low = sample("arid", 1, 1, "low");
  expect(sample("arid", 1, 1, "balanced")).toEqual(low);
  expect(sand.key).toBeGreaterThan(low.key);
  expect(sand.blue).toBeCloseTo(low.blue);
  const moon = sample("arid", 0);
  const simple = sample("arid", 0, 1, "low");
  expect(moon.key).toBeGreaterThan(simple.key);
  expect(moon.fill).toBeLessThan(simple.fill);
  game.visualEffects.shadows = false;
  expect(sample("arid", 0)).toEqual(simple);
  expect(sample("winter", 1, 0)).toEqual(sample("winter", 1, 0, "low"));
  game.visualEffects.sunlight = false;
  expect(sample("arid").key).toBe(0);
  expect(sample("winter").sky).toBe(sample("arid").sky);
});
