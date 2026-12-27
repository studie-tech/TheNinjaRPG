import { Color, MathUtils, Vector3 } from "three";
import { WORLD_DAY_BRIGHTNESS, WORLD_NIGHT_BRIGHTNESS } from "@/drizzle/constants";
import type { createWorldScene } from "@/libs/rendering/world3d/scene";
import type { landscapeClimate } from "@/libs/rendering/world3d/winterLandscape";
import { worldSunlight } from "@/libs/rendering/worldSunlight";

const moonDirection = new Vector3(-1, 0.82, 0.48).normalize();
const daylight = new Color("#b5d4fb"),
  openShade = new Color("#9ab6ff"),
  snowShade = new Color("#bcbffa"),
  sandShade = new Color("#d0b8ee"),
  moonlight = new Color("#82a0e9"),
  sunKey = new Color("#ffe8c7"),
  lowSun = new Color("#ffb26a"),
  snowBounce = new Color("#9eaada"),
  sandBounce = new Color("#d3976d"),
  clearMoon = new Color("#b0d7ff"),
  moonKey = new Color("#a8caff"),
  noonBounce = new Color("#7d7367"),
  nightBounce = new Color("#596497");

/** Keep the sky, weather and shadows on one arc across travel and battlefields. */
export const outdoorSunlight = (date: Date | null = null, street = false) => {
  const sun = worldSunlight(date);
  // Lean the midday arc west without moving sunrise or sunset. Logical
  // north is -Z on the ground, and elevation is Three's Y axis.
  // The westward lean stretches afternoon shadows across the foreground.
  // Lift only that quadrant, keeping dawn, noon and sunset on the shared arc.
  const lift = street ? 0.65 * Math.max(0, sun.x * sun.y) : 0;
  const key = new Vector3(sun.x + 0.94 * sun.y, sun.z + 0.2 * sun.y + lift, -sun.y)
    .normalize()
    .lerp(moonDirection, 1 - sun.day)
    .normalize();
  return { x: key.x, y: -key.z, z: key.y, day: sun.day };
};

/** Tie the character rim, daylight and shadow filtering to the same outdoor key. */
export const prepareOutdoorLight = (
  game: ReturnType<typeof createWorldScene>,
  date: Date | null,
  closeView: boolean,
) => {
  const effects = game.visualEffects;
  const close = closeView && game.quality === "high" && effects.sunlight;
  const direction = outdoorSunlight(effects.dayNight ? date : null, close);
  game.scene.userData.characterSunlight =
    effects.sunlight && game.detail.materials === "detailed";
  game.scene.userData.characterDaylight = close && direction.day > 0;
  // Soften the close cast within the existing three-texel guard band.
  game.lighting.sun.shadow.radius = close ? 1 + 0.75 * direction.day : 1;
  return direction;
};

type Landscape = ReturnType<typeof landscapeClimate>;

const lowSunlight = (elevation: number) =>
  1 - MathUtils.smoothstep(elevation, 0.26, 0.78);

/** Warm occupied buildings in snow and bring lamps up as the sun drops. */
export const villageLightLevel = (
  direction: ReturnType<typeof outdoorSunlight>,
  climate: Landscape = "temperate",
) => {
  const winter = climate === "winter";
  const fill = (winter ? 0.45 : 0) + (winter ? 0.4 : 0.3) * lowSunlight(direction.z);
  return 1 - direction.day * (1 - fill);
};

/** Apply outdoor lighting using the scene's active quality and effects settings. */
export const lightOutdoorScene = (
  game: Pick<
    ReturnType<typeof createWorldScene>,
    "visualEffects" | "lighting" | "quality" | "setShadows"
  >,
  target: Vector3,
  direction: ReturnType<typeof outdoorSunlight>,
  weather = { sun: 1, ambient: 1 },
  brightness = WORLD_NIGHT_BRIGHTNESS +
    (WORLD_DAY_BRIGHTNESS - WORLD_NIGHT_BRIGHTNESS) * direction.day,
  climate?: Landscape,
) => {
  const { sun, ambient } = game.lighting;
  const effects = game.visualEffects;
  const dark = 1 - direction.day;
  ambient.color.copy(daylight).lerp(moonlight, dark);
  const bounce =
    climate === "winter" ? snowBounce : climate === "arid" ? sandBounce : noonBounce;
  ambient.groundColor.copy(bounce).lerp(nightBounce, dark);
  // Separate warm direct light from cool, open shade. Cloud cover and night
  // remove the colour contrast along with the direct light.
  const direct = effects.sunlight ? direction.day * weather.sun : 0;
  const shade =
    climate === "winter" ? snowShade : climate === "arid" ? sandShade : openShade;
  const golden = lowSunlight(direction.z);
  ambient.color.lerp(shade, direct * (0.44 + 0.48 * golden));
  ambient.intensity =
    (0.65 + brightness * 1.35) * weather.ambient * (1 - 0.44 * dark - 0.27 * direct);
  sun.color.copy(sunKey).lerp(lowSun, golden).lerp(moonKey, dark);
  sun.intensity = effects.sunlight
    ? (1.05 + direction.day * (3.4 + 0.88 * golden)) * weather.sun
    : 0;
  // A low sun reaches across the landscape. Keep blue sky fill in shade
  // while increasing the warm direct light on the exposed faces.
  if (game.quality === "high" && climate && direct > 0) {
    const clear = direct * direct;
    const gain = clear * (0.18 + 0.3 * golden);
    sun.intensity *= 1 + gain;
    sun.color.b /= 1 + gain;
    ambient.color.r *= 1 - clear * (climate === "arid" ? 0.23 : 0.14);
    if (climate === "arid") sun.color.g *= 1 + 0.12 * clear * golden;
    else ambient.color.g *= 1 - clear * (climate === "winter" ? 0.14 : 0.07);
  }
  // A cool directional key models the moon. Trade sky fill for it only
  // where it casts shadows, preserving readable paths on simpler presets.
  const moonShadows =
    game.quality === "high" || (climate !== undefined && game.quality !== "low");
  const shadows = effects.shadows && effects.sunlight;
  if (moonShadows && shadows && dark > 0) {
    const moon = dark * dark * weather.sun;
    ambient.intensity *= 1 - 0.36 * moon;
    sun.intensity += 1.21 * moon;
    sun.color.lerp(clearMoon, moon);
  }
  sun.target.position.copy(target);
  sun.position
    .set(direction.x, direction.z, -direction.y)
    .multiplyScalar(45)
    .add(target);
  game.setShadows(shadows && (direction.day > 0.02 || moonShadows));
};
