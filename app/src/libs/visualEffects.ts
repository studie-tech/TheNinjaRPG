import { safeLocalStorageGetItem, safeLocalStorageSetItem } from "@/utils/storage";

/** Independent device preferences shared by settings and renderers. */
export const VISUAL_EFFECT_KEYS = {
  sunlight: "showWorldSunlight",
  dayNight: "showDayNightMapOverlays",
  localLights: "showWorldLocalLights",
  shadows: "showWorldShadows",
  weather: "showWorldWeather",
  wind: "showWorldWind",
  spriteAnimations: "showGameAnimations",
  wildlife: "showWorldWildlife",
} as const;

/** One independently persisted visual control. */
export type VisualEffect = keyof typeof VISUAL_EFFECT_KEYS;
/** Complete preference snapshot; each control retains its own stored choice. */
export type VisualEffects = Record<VisualEffect, boolean>;

/** New devices enable every effect; saved device preferences override individual choices. */
export const DEFAULT_VISUAL_EFFECTS: VisualEffects = {
  sunlight: true,
  dayNight: true,
  localLights: true,
  shadows: true,
  weather: true,
  wind: true,
  spriteAnimations: true,
  wildlife: true,
};

/** Keep playback controls and renderers on the same device motion preferences. */
export const canPlaySpriteAnimations = (
  effects: VisualEffects,
  reducedMotion: boolean,
) => effects.spriteAnimations && !reducedMotion;

/**
 * Materialize missing split choices from saved groups; explicit split preferences win.
 * New devices and malformed values default on. Persisting each split prevents later
 * day/night or sprite toggles from recoupling the migrated sibling choices.
 */
export const readVisualEffects = (): VisualEffects => {
  const effects = Object.fromEntries(
    Object.entries(VISUAL_EFFECT_KEYS).map(([effect, key]) => [
      effect,
      safeLocalStorageGetItem(key) !== "false",
    ]),
  ) as VisualEffects;
  for (const [effect, group] of [
    ["sunlight", "dayNight"],
    ["localLights", "dayNight"],
    ["weather", "spriteAnimations"],
    ["wind", "spriteAnimations"],
    ["wildlife", "spriteAnimations"],
  ] as const) {
    const key = VISUAL_EFFECT_KEYS[effect];
    if (safeLocalStorageGetItem(key) === null) {
      effects[effect] = effects[group];
      safeLocalStorageSetItem(key, JSON.stringify(effects[effect]));
    }
  }
  return effects;
};

/**
 * Publishes immediately to active scenes, including when browser storage is unavailable.
 * The effect becomes the player's own choice, which automatic quality never overrides.
 */
export const setVisualEffect = (effect: VisualEffect, enabled: boolean) => {
  // Save sibling choices before changing a key also used by a grouped preference.
  readVisualEffects();
  // Independent markers let tabs choose different effects without overwriting each other.
  safeLocalStorageSetItem(`${CHOSEN_VISUAL_EFFECT_PREFIX}${effect}`, "true");
  publish(VISUAL_EFFECT_KEYS[effect], JSON.stringify(enabled));
};

/**
 * Effects the player has set in settings on this device. Values materialized from defaults
 * or grouped preferences are not choices, so automatic quality may still lower them.
 */
export const readChosenVisualEffects = (): Set<VisualEffect> => {
  return new Set(
    (Object.keys(VISUAL_EFFECT_KEYS) as VisualEffect[]).filter(
      (effect) =>
        safeLocalStorageGetItem(`${CHOSEN_VISUAL_EFFECT_PREFIX}${effect}`) === "true",
    ),
  );
};

/**
 * Renderer detail on this device. Auto bounds canvas pixels and adapts resolution and
 * expensive effects to the measured frame rate; high keeps display density up to 2× and
 * never adapts. Balanced caps density at 1.5× and low at 1×.
 */
export const RENDER_QUALITIES = ["auto", "low", "balanced", "high"] as const;
export type RenderQuality = (typeof RENDER_QUALITIES)[number];

/** Reads the saved device quality preference, defaulting missing or malformed values to Auto. */
export const readRenderQuality = (): RenderQuality =>
  parseRenderQuality(safeLocalStorageGetItem(RENDER_QUALITY_KEY));

/** Publishes immediately to active scenes and open settings. */
export const setRenderQuality = (quality: RenderQuality) =>
  publish(RENDER_QUALITY_KEY, JSON.stringify(quality));

/** Each override stays independent when switching presets or opening a second tab. */
export const WORLD_DETAIL_OPTIONS = {
  frameRate: ["30", "60", "120"],
  models: ["distant", "medium", "full"],
  resolution: ["half", "threeQuarter", "standard", "sharp", "native"],
  scenery: ["sparse", "normal", "dense"],
  materials: ["simple", "detailed"],
  reflections: ["off", "planar"],
  bloom: ["off", "on"],
  antialias: ["off", "msaa"],
  grading: ["neutral", "cinematic"],
  contacts: ["off", "on"],
  sky: ["simple", "detailed"],
} as const;

export type WorldDetailKey = keyof typeof WORLD_DETAIL_OPTIONS;
export type WorldDetails = {
  [K in WorldDetailKey]: (typeof WORLD_DETAIL_OPTIONS)[K][number];
};
export type WorldDetailChoices = Partial<WorldDetails>;

const detailPrefix = "worldDetail:";
const detailKeys = Object.keys(WORLD_DETAIL_OPTIONS) as WorldDetailKey[];

const parseDetail = <K extends WorldDetailKey>(key: K, value: string | null) =>
  WORLD_DETAIL_OPTIONS[key].find((item) => item === value) as
    | WorldDetails[K]
    | undefined;

/** Read explicit per-device overrides so unset options can follow the active preset. */
export const readWorldDetailChoices = (): WorldDetailChoices => {
  const values: WorldDetailChoices = {};
  for (const key of detailKeys) {
    const value = parseDetail(key, safeLocalStorageGetItem(detailPrefix + key));
    if (value) Object.assign(values, { [key]: value });
  }
  return values;
};

/** Publish a validated detail override or return the option to its preset. */
export const setWorldDetail = (key: WorldDetailKey, value: string) =>
  publish(detailPrefix + key, parseDetail(key, value) ?? "preset");

/** Observe device preference changes for individual graphics options. */
export const subscribeWorldDetails = (onChange: (choice: WorldDetailChoices) => void) =>
  subscribeStorage((storageKey, value) => {
    if (storageKey === null) {
      onChange(Object.fromEntries(detailKeys.map((key) => [key, undefined])));
      return;
    }
    if (!storageKey.startsWith(detailPrefix)) return;
    const key = detailKeys.find((name) => storageKey === detailPrefix + name);
    if (key) onChange({ [key]: parseDetail(key, value) });
  });

/** Presets describe ceilings. A saved override pins only the corresponding setting. */
export const worldDetails = (
  quality: RenderQuality,
  choices: WorldDetailChoices,
  constrained = false,
  reduceModels = constrained,
): WorldDetails => {
  const low = quality === "low" || (quality === "auto" && constrained);
  const high = quality === "high";
  return {
    frameRate: choices.frameRate ?? "60",
    models:
      choices.models ??
      (quality === "low" || (quality === "auto" && reduceModels) ? "medium" : "full"),
    resolution:
      choices.resolution ??
      (low ? "standard" : quality === "balanced" ? "sharp" : "native"),
    scenery: choices.scenery ?? (low ? "sparse" : high ? "dense" : "normal"),
    materials: choices.materials ?? (low ? "simple" : "detailed"),
    reflections: choices.reflections ?? (high ? "planar" : "off"),
    bloom: choices.bloom ?? (high ? "on" : "off"),
    antialias: choices.antialias ?? (high || quality === "balanced" ? "msaa" : "off"),
    grading: choices.grading ?? (high ? "cinematic" : "neutral"),
    contacts: choices.contacts ?? (low ? "off" : "on"),
    sky: choices.sky ?? (low ? "simple" : "detailed"),
  };
};

/**
 * Identifies a quality preference, effect switches and choices, for state measured under
 * them; the read form takes this device's current storage, however it was changed.
 */
export const visualSettingsKey = (
  quality: RenderQuality,
  effects: VisualEffects,
  chosen: ReadonlySet<VisualEffect>,
  detail: WorldDetailChoices = {},
) =>
  JSON.stringify([
    quality,
    effects,
    [...chosen].sort(),
    detailKeys.map((key) => detail[key]),
  ]);

/** Captures stored device preferences to validate the settings attached to session history. */
export const readVisualSettingsKey = () =>
  visualSettingsKey(
    readRenderQuality(),
    readVisualEffects(),
    readChosenVisualEffects(),
    readWorldDetailChoices(),
  );

/** Follows the player's effect choices from other tabs, which change no effect switch on their own. */
export const subscribeChosenVisualEffects = (onChange: () => void) =>
  subscribeStorage((key) => {
    if (key === null || key.startsWith(CHOSEN_VISUAL_EFFECT_PREFIX)) onChange();
  });

/** Follows quality changes from this and other tabs. */
export const subscribeRenderQuality = (onChange: (quality: RenderQuality) => void) =>
  subscribeStorage((key, value) => {
    if (key === null || key === RENDER_QUALITY_KEY) onChange(parseRenderQuality(value));
  });

/** Publishes effects and same-tab choices, so active scenes honor choices even when storage fails. */
export const subscribeVisualEffects = (
  onChange: (effect: VisualEffect, enabled: boolean, isChoice: boolean) => void,
) =>
  subscribeStorage((key, value, isLocal) => {
    for (const effect of Object.keys(VISUAL_EFFECT_KEYS) as VisualEffect[]) {
      if (key === null || key === VISUAL_EFFECT_KEYS[effect])
        onChange(effect, value !== "false", isLocal === true && key !== null);
    }
  });

const RENDER_QUALITY_KEY = "worldRenderQuality";
const CHOSEN_VISUAL_EFFECT_PREFIX = "worldEffectChoice:";

const parseRenderQuality = (value: string | null): RenderQuality => {
  try {
    const quality: unknown = value === null ? null : JSON.parse(value);
    return RENDER_QUALITIES.find((option) => option === quality) ?? "auto";
  } catch {
    return "auto";
  }
};

const publish = (key: string, value: string) => {
  safeLocalStorageSetItem(key, value);
  window.dispatchEvent(
    new window.CustomEvent("localStorageSync", { detail: { key, value } }),
  );
};

const subscribeStorage = (
  sync: (key: string | null, value: string | null, isLocal?: boolean) => void,
) => {
  const storage = (event: StorageEvent) => {
    if (event.storageArea === null || event.storageArea === window.localStorage)
      sync(event.key, event.newValue);
  };
  const local = (event: Event) => {
    const { key, value } = (event as CustomEvent<{ key: string; value: string }>)
      .detail;
    sync(key, value, true);
  };
  window.addEventListener("storage", storage);
  window.addEventListener("localStorageSync", local);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("localStorageSync", local);
  };
};
