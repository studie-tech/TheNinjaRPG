import {
  baseRenderResolution,
  createRenderQualityGovernor,
  INITIAL_HEALTHY_WINDOWS,
  initialRenderQualityLevel,
  matchingQualityLevel,
  publishRenderQualityStatus,
  type QualityLevel,
  renderQualityLevels,
  sessionRenderQuality,
} from "@/libs/rendering/renderQuality";
import type { observeRenderer, RendererSurface } from "@/libs/rendering/telemetry";
import {
  readChosenVisualEffects,
  readRenderQuality,
  readVisualEffects,
  readVisualSettingsKey,
  subscribeChosenVisualEffects,
  subscribeRenderQuality,
  subscribeVisualEffects,
  type VisualEffect,
  visualSettingsKey,
} from "@/libs/visualEffects";

/** Share measured quality, player choices and session history across rendering engines. */
export const createRendererQuality = (options: {
  surface: RendererSurface;
  renderer: { width: number; height: number; resolution: number };
  telemetry: Pick<ReturnType<typeof observeRenderer>, "quality" | "isSoftware">;
  isScene: boolean;
  resolution?: number;
  isPaused: () => boolean;
  isVisible: () => boolean;
  resize: (width: number, height: number, resolution: number) => void;
  invalidate: () => void;
}) => {
  const { renderer, telemetry, isScene } = options;
  let quality = readRenderQuality(),
    disposed = false;
  const cleanups = new Set<() => void>();
  const isTouch = matchMedia("(pointer: coarse)").matches;
  const baseResolution = (width: number, height: number) =>
    options.resolution ??
    baseRenderResolution({
      quality: isScene ? quality : "high",
      width,
      height,
      devicePixelRatio: window.devicePixelRatio || 1,
      isTouch,
    });
  const storedEffects = readVisualEffects();
  /** Stored preferences less the effects automatic quality has switched off. */
  const visualEffects = { ...storedEffects };
  let chosenEffects = readChosenVisualEffects();
  const adapts = () =>
    isScene && options.resolution === undefined && quality === "auto";
  const remembered = sessionRenderQuality.get(options.surface);
  /**
   * Reductions shown to buy no speed on this surface (a slow display, scene work on the CPU):
   * the lowest density worth using and effects to keep. Later renderers of the surface reuse
   * them for the session unless the device settings have changed since, so they do not try
   * the same steps again.
   */
  const rejections =
    remembered?.settings === readVisualSettingsKey() ? remembered : null;
  let resolutionFloor = rejections?.resolutionFloor ?? 1;
  const ineffectiveEffects = new Set<VisualEffect>(rejections?.ineffectiveEffects);
  const buildLadder = (base: number) =>
    renderQualityLevels(
      base,
      storedEffects,
      new Set([...chosenEffects, ...ineffectiveEffects]),
      resolutionFloor,
    );
  let ladder = adapts()
    ? buildLadder(baseResolution(renderer.width, renderer.height))
    : [];
  const governor = createRenderQualityGovernor({
    level: remembered
      ? matchingQualityLevel(ladder, remembered.level)
      : initialRenderQualityLevel(ladder, {
          software: telemetry.isSoftware,
          memory: (navigator as { deviceMemory?: number }).deviceMemory,
          cores: navigator.hardwareConcurrency,
        }),
    patience: remembered?.patience ?? INITIAL_HEALTHY_WINDOWS,
  });
  const qualityOwner = {};
  /** Removes the step the governor just undid from this surface's ladder. */
  const keepRejectedStep = () => {
    const kept = ladder[governor.level],
      undone = ladder[governor.level + 1];
    if (!kept || !undone) return;
    if (undone.resolution < kept.resolution) resolutionFloor = kept.resolution;
    for (const effect of undone.disabled)
      if (!kept.disabled.includes(effect)) ineffectiveEffects.add(effect);
  };
  /** A settings change is a new scene to measure. */
  const forgetRejectedSteps = () => {
    resolutionFloor = 1;
    ineffectiveEffects.clear();
  };
  /**
   * Applies the quality level for this size and preference. A changed ladder (a resize, a
   * new preference or a settings change) keeps the most reduced level that is no lower
   * than the current one, so a player's own change never removes another effect.
   */
  const updateQuality = (
    // A resize or settings change interrupts the measurement window; a step already restarted it.
    isInterrupted = true,
    width = renderer.width,
    height = renderer.height,
  ) => {
    if (disposed || options.isPaused()) return;
    const base = baseResolution(width, height);
    let level: QualityLevel = { resolution: base, disabled: [] };
    if (adapts()) {
      const previous = ladder[governor.level];
      ladder = buildLadder(base);
      governor.setLevel(
        previous ? matchingQualityLevel(ladder, previous) : governor.level,
        ladder.length - 1,
        isInterrupted,
      );
      level = ladder[governor.level] ?? level;
      sessionRenderQuality.set(options.surface, {
        level,
        patience: governor.patience,
        resolutionFloor,
        ineffectiveEffects: [...ineffectiveEffects],
        // The settings this renderer measured under, even if storage has changed since.
        settings: visualSettingsKey(quality, storedEffects, chosenEffects),
      });
    }
    for (const effect of Object.keys(storedEffects) as VisualEffect[])
      visualEffects[effect] = storedEffects[effect] && !level.disabled.includes(effect);
    if (
      width !== renderer.width ||
      height !== renderer.height ||
      level.resolution !== renderer.resolution
    ) {
      options.resize(width, height, level.resolution);
    }
    telemetry.quality({
      quality,
      quality_level: adapts() ? governor.level : 0,
      quality_effects: level.disabled.join(",") || "none",
    });
    if (isScene)
      publishRenderQualityStatus(
        qualityOwner,
        options.isVisible() && !disposed
          ? { isResolutionReduced: level.resolution < base, disabled: level.disabled }
          : null,
      );
    options.invalidate();
  };
  cleanups.add(
    subscribeVisualEffects((effect, enabled, isChoice) => {
      storedEffects[effect] = enabled;
      // Local choices must also win when the browser cannot persist their marker.
      if (isChoice) chosenEffects.add(effect);
      forgetRejectedSteps();
      updateQuality();
    }),
  );
  cleanups.add(
    subscribeChosenVisualEffects(() => {
      chosenEffects = readChosenVisualEffects();
      forgetRejectedSteps();
      updateQuality();
    }),
  );
  cleanups.add(
    subscribeRenderQuality((next) => {
      if (next === quality) return;
      quality = next;
      forgetRejectedSteps();
      updateQuality();
    }),
  );
  return {
    visualEffects,
    get mode() {
      return quality;
    },
    update: updateQuality,
    /** Only continuous presentation intervals measure whether a quality step bought speed. */
    sample: (interval: number, expected: number, fullRate: boolean) => {
      if (disposed || !adapts()) return;
      const step = governor.sample(interval, expected, fullRate);
      if (step === "rejected") keepRejectedStep();
      if (step) updateQuality(false);
    },
    /** Remove this surface's visible reductions without changing the remembered quality. */
    dispose: () => {
      if (disposed) return;
      disposed = true;
      publishRenderQualityStatus(qualityOwner, null);
      for (const cleanup of cleanups) cleanup();
      cleanups.clear();
    },
  };
};
