import {
  type AdaptiveDetail,
  baseRenderResolution,
  createRenderQualityGovernor,
  INITIAL_HEALTHY_WINDOWS,
  initialRenderQualityLevel,
  MAX_RENDER_RESOLUTION,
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
  readWorldDetailChoices,
  subscribeChosenVisualEffects,
  subscribeRenderQuality,
  subscribeVisualEffects,
  subscribeWorldDetails,
  type VisualEffect,
  visualSettingsKey,
  type WorldDetails,
  worldDetails,
} from "@/libs/visualEffects";

const resolutionLimits: Record<WorldDetails["resolution"], number> = {
  half: 0.5,
  threeQuarter: 0.75,
  standard: 1,
  sharp: 1.5,
  native: MAX_RENDER_RESOLUTION,
};

/** Share measured quality, player choices and session history across rendering engines. */
export const createRendererQuality = (options: {
  surface: RendererSurface;
  renderer: { width: number; height: number; resolution: number };
  telemetry: Pick<ReturnType<typeof observeRenderer>, "quality" | "isSoftware">;
  isScene: boolean;
  adaptWorldDetail?: boolean;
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
  const choices = readWorldDetailChoices();
  const constrained =
    telemetry.isSoftware ||
    ((navigator as { deviceMemory?: number }).deviceMemory ?? Infinity) <= 2 ||
    navigator.hardwareConcurrency <= 2;
  let detail = worldDetails(quality, choices, constrained);
  const usesWorldResolution = isScene || options.surface === "sector-preview";
  const baseResolution = (width: number, height: number) => {
    if (options.resolution !== undefined) return options.resolution;
    const devicePixelRatio = window.devicePixelRatio || 1;
    const density =
      usesWorldResolution && choices.resolution
        ? Math.min(devicePixelRatio, resolutionLimits[choices.resolution])
        : baseRenderResolution({
            quality: usesWorldResolution ? quality : "high",
            width,
            height,
            devicePixelRatio,
            isTouch,
          });
    // Collapsed mounts can be a single CSS pixel. WebGL floors each axis.
    return Math.max(density, 1 / Math.max(1, Math.min(width, height)));
  };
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
  const ineffectiveDetails = new Set<AdaptiveDetail>(rejections?.ineffectiveDetails);
  const buildLadder = (base: number) => {
    const targets = new Set<AdaptiveDetail>();
    if (options.adaptWorldDetail && !constrained) {
      if (
        !choices.scenery ||
        !choices.materials ||
        !choices.contacts ||
        (options.surface === "travel" && !choices.sky)
      )
        targets.add("environment");
      if (!choices.models) targets.add("models");
      for (const target of ineffectiveDetails) targets.delete(target);
    }
    return renderQualityLevels(
      base,
      storedEffects,
      new Set([...chosenEffects, ...ineffectiveEffects]),
      choices.resolution ? base : resolutionFloor,
      targets,
    );
  };
  let ladder = adapts()
    ? buildLadder(baseResolution(renderer.width, renderer.height))
    : [];
  const governor = createRenderQualityGovernor({
    level: rejections
      ? matchingQualityLevel(ladder, rejections.level)
      : initialRenderQualityLevel(ladder, {
          software: telemetry.isSoftware,
          memory: (navigator as { deviceMemory?: number }).deviceMemory,
          cores: navigator.hardwareConcurrency,
        }),
    patience: rejections?.patience ?? INITIAL_HEALTHY_WINDOWS,
  });
  const qualityOwner = {};
  /** Removes the step the governor just undid from this surface's ladder. */
  const keepRejectedStep = () => {
    const kept = ladder[governor.level],
      undone = ladder[governor.level + 1];
    if (!kept || !undone) return;
    if (undone.resolution < kept.resolution) resolutionFloor = kept.resolution;
    for (const target of undone.reduced ?? [])
      if (!kept.reduced?.includes(target)) ineffectiveDetails.add(target);
    for (const effect of undone.disabled)
      if (!kept.disabled.includes(effect)) ineffectiveEffects.add(effect);
  };
  /** A settings change is a new scene to measure. */
  const forgetRejectedSteps = () => {
    resolutionFloor = 1;
    ineffectiveEffects.clear();
    ineffectiveDetails.clear();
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
        ineffectiveDetails: [...ineffectiveDetails],
        // The settings this renderer measured under, even if storage has changed since.
        settings: visualSettingsKey(quality, storedEffects, chosenEffects, choices),
      });
    }
    const limited = quality === "auto" && constrained;
    const isDetailReduced = limited || !!level.reduced?.includes("environment");
    const isModelReduced = limited || !!level.reduced?.includes("models");
    detail = worldDetails(quality, choices, isDetailReduced, isModelReduced);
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
      quality_effects:
        [...level.disabled, ...(level.reduced ?? [])].join(",") || "none",
    });
    if (isScene)
      publishRenderQualityStatus(
        qualityOwner,
        options.isVisible() && !disposed
          ? {
              isDetailReduced,
              isModelReduced,
              isResolutionReduced: level.resolution < base,
              disabled: level.disabled,
            }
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
    subscribeWorldDetails((patch) => {
      Object.assign(choices, patch);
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
    isConstrained: constrained,
    visualEffects,
    get detail() {
      return detail;
    },
    get mode() {
      return quality;
    },
    update: updateQuality,
    /** Only continuous presentation intervals measure whether a quality step bought speed. */
    sample: (
      interval: number,
      expected: number,
      fullRate: boolean,
      submittedTriangles?: number,
    ) => {
      if (disposed || !adapts()) return;
      const step = governor.sample(interval, expected, fullRate, submittedTriangles);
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
