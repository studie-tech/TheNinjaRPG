import * as Sentry from "@sentry/nextjs";
import type { CombatBiome } from "@/drizzle/constants";
import { isNativeUserAgent } from "@/libs/native/userAgent";
import { MAX_FRAME_RATE } from "@/libs/rendering/frameLoop";
import { WORLD_LANDMARKS } from "@/libs/sector-map/landmarks";
import type { RenderQuality, WorldDetails } from "@/libs/visualEffects";

/** Page-load sampling: frame and device metrics stay bounded, failures are never sampled. */
export const RENDERER_METRICS_SAMPLE_RATE = 0.25;
/** Excludes shader compilation and first-texture stalls from frame percentiles. */
const FRAME_WARMUP_MS = 3_000;
/** Excludes the target reallocation that follows a quality change. */
const QUALITY_SETTLE_MS = 1_000;
const FRAME_WINDOW_MS = 20_000;
const MIN_WINDOW_FRAMES = 30;
// Bound repeated Auto adjustments and settings toggles across remounts of a surface.
const MAX_QUALITY_CHANGES = 6;
/** Shorter visits are dropped; a later visit to the same surface can still report. */
const FRAME_MIN_WINDOW_MS = 5_000;
/** One-millisecond buckets; the last holds every slower frame. */
const FRAME_BUCKETS = 256;
const CONTEXT_RESTORE_TIMEOUT_MS = 10_000;
const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|basic render/i;
const UNKNOWN_GPU: GpuIdentity = {
  gpu: "unknown",
  gpu_backend: "unknown",
  software: false,
};

/**
 * Reports renderer failures and aggregate GPU diagnostics. Attributes describe the device
 * class only; player identity is stripped from every `renderer.` metric before sending.
 */
export const createRendererDiagnostics = ({
  capture = Sentry.captureException,
  metrics = Sentry.metrics,
  random = Math.random,
}: RendererDiagnosticsDependencies = {}) => {
  const isSampled = random() < RENDERER_METRICS_SAMPLE_RATE;
  const reportedSurfaces = new Set<RendererSurface>();
  const slowSurfaces = new Set<RendererSurface>();
  const qualityChanges = new Map<RendererSurface, number>();
  let gpu = UNKNOWN_GPU;
  let isDeviceReported = false;

  const reportFailure = (error: unknown, failure: RendererFailure) => {
    guard(() =>
      capture(error, {
        tags: {
          source: "gameRenderer",
          surface: failure.surface,
          phase: failure.phase,
          gpu: gpu.gpu,
          gpu_backend: gpu.gpu_backend,
          gpu_software: gpu.software,
        },
      }),
    );
  };

  const observe = (
    surface: RendererSurface,
    renderer: ObservedRenderer,
    onContextFailure = (error: Error) =>
      reportFailure(error, { surface, phase: "context" }),
  ) => {
    let deviceGpu = UNKNOWN_GPU;
    guard(() => {
      const device = readDeviceProfile(renderer.gl);
      deviceGpu = device.identity;
      gpu = deviceGpu;
      if (isSampled && !isDeviceReported) {
        isDeviceReported = true;
        metrics.count("renderer.session", 1 / RENDERER_METRICS_SAMPLE_RATE, {
          attributes: {
            ...gpu,
            ...device.limits,
            ...clientAttributes(),
            sample_rate: RENDERER_METRICS_SAMPLE_RATE,
          },
        });
      }
    });
    // A baseline is representative. A later bad window must never enter those distributions.
    let isCollecting = isSampled && !slowSurfaces.has(surface);
    const intervals = new Uint16Array(isCollecting ? FRAME_BUCKETS : 0);
    const workloads = new Uint16Array(isCollecting ? FRAME_BUCKETS : 0);
    let warmup = FRAME_WARMUP_MS;
    let observed = 0,
      frames = 0,
      stalls = 0,
      peak = 0,
      maxWork = 0;
    let targetRate = MAX_FRAME_RATE;
    let peakScene: RendererFrameContext | undefined;
    let peakTriangles = 0,
      peakCalls = 0;
    let lostAt: number | null = null;
    let restoreTimer: ReturnType<typeof setTimeout> | null = null;
    let quality: (RendererQuality & { resolution: number }) | null = null;

    const resetFrames = () => {
      intervals.fill(0);
      workloads.fill(0);
      observed = frames = stalls = peak = maxWork = 0;
      peakScene = undefined;
    };

    const finishFrames = () => {
      if (
        observed < FRAME_MIN_WINDOW_MS ||
        frames < MIN_WINDOW_FRAMES ||
        slowSurfaces.has(surface)
      )
        return;
      const baseline = !reportedSurfaces.has(surface);
      const p50 = histogramPercentile(intervals, 0.5);
      const p95 = histogramPercentile(intervals, 0.95);
      // Allow 1.5 and 3 frame budgets respectively. A 120 Hz request on a
      // 60 Hz panel should still count as smooth play.
      const budget = 1000 / Math.min(targetRate, MAX_FRAME_RATE);
      const pacing =
        p50 >= 1.5 * budget
          ? "sustained"
          : p95 >= 3 * budget
            ? "uneven"
            : stalls >= 3
              ? "stalls"
              : "normal";
      const slow = pacing !== "normal";
      if (!baseline && !slow) return;
      reportedSurfaces.add(surface);
      if (slow) slowSurfaces.add(surface);
      guard(() => {
        const attributes = {
          ...deviceGpu,
          ...clientAttributes(),
          ...quality,
          surface,
          pacing,
          target_fps: targetRate,
          resolution: renderer.resolution,
          megapixels:
            Math.round((renderer.canvas.width * renderer.canvas.height) / 1e5) / 10,
          sample_rate: RENDERER_METRICS_SAMPLE_RATE,
        };
        const work95 = histogramPercentile(workloads, 0.95);
        if (baseline) {
          const options = { unit: "millisecond", attributes };
          metrics.distribution("renderer.frame.p50", p50, options);
          metrics.distribution("renderer.frame.p95", p95, options);
          metrics.distribution("renderer.frame.work.p95", work95, options);
        }
        if (slow) {
          // A single diagnostic per surface per sampled page, even across scene remounts.
          // Only the named landscape and workload at the longest interval leave the client.
          metrics.distribution("renderer.frame.slow", Math.round(peak), {
            unit: "millisecond",
            attributes: {
              ...attributes,
              window: baseline ? "initial" : "later",
              fps: Math.round((1000 * frames) / observed),
              frame_p50_ms: p50,
              work_p95_ms: work95,
              work_max_ms: Math.round(maxWork),
              stalls_100ms: stalls,
              frame_p95_ms: p95,
              ...peakAttributes(peakScene, peakTriangles, peakCalls),
            },
          });
        }
      });
    };
    const awaitRestore = () => {
      restoreTimer = setTimeout(() => {
        // Browsers may defer restoration until the tab returns, which the player cannot see.
        if (document.hidden) awaitRestore();
        else onContextFailure(new Error("WebGL context was not restored"));
      }, CONTEXT_RESTORE_TIMEOUT_MS);
    };
    const clearRestoreTimer = () => {
      if (restoreTimer !== null) clearTimeout(restoreTimer);
      restoreTimer = null;
    };

    return {
      /** Software rasterizers draw every pixel on the CPU; quality defaults start lower there. */
      isSoftware: deviceGpu.software,
      /**
       * Labels frame percentiles with the quality they were drawn at. A change restarts the
       * window, so one report never mixes levels or densities, and only the first few changes are reported.
       */
      quality: (next: RendererQuality) => {
        const previous = quality;
        quality = { ...next, resolution: renderer.resolution };
        if (
          !previous ||
          (previous.quality === next.quality &&
            previous.quality_level === next.quality_level &&
            previous.quality_effects === next.quality_effects &&
            previous.resolution === renderer.resolution)
        )
          return;
        if (isCollecting) {
          resetFrames();
          warmup = QUALITY_SETTLE_MS;
        }
        if (!isSampled) return;
        const changes = qualityChanges.get(surface) ?? 0;
        if (changes >= MAX_QUALITY_CHANGES) return;
        qualityChanges.set(surface, changes + 1);
        guard(() =>
          metrics.count("renderer.quality.change", 1 / RENDERER_METRICS_SAMPLE_RATE, {
            attributes: {
              ...deviceGpu,
              ...next,
              surface,
              resolution: renderer.resolution,
              direction:
                next.quality_level > previous.quality_level ||
                renderer.resolution < previous.resolution
                  ? "lower"
                  : "higher",
              sample_rate: RENDERER_METRICS_SAMPLE_RATE,
            },
          }),
        );
      },
      /** Let the hosts skip timing work entirely outside the sample. */
      get measuring() {
        return isCollecting;
      },
      /** Reuse the host's frame data. Only window boundaries build metric attributes. */
      frame: (
        interval: number,
        work: number,
        scene?: RendererFrameContext,
        triangles = 0,
        calls = 0,
      ) => {
        if (!isCollecting) return;
        const rate = scene?.rate ?? MAX_FRAME_RATE;
        if (rate !== targetRate) {
          targetRate = rate;
          resetFrames();
        }
        if (warmup > 0) {
          warmup -= interval;
          return;
        }
        intervals[Math.min(FRAME_BUCKETS - 1, Math.round(interval))]!++;
        workloads[Math.min(FRAME_BUCKETS - 1, Math.round(work))]!++;
        observed += interval;
        frames++;
        maxWork = Math.max(work, maxWork);
        if (interval >= 100) stalls++;
        if (interval > peak) {
          peak = interval;
          peakScene = scene;
          peakTriangles = triangles;
          peakCalls = calls;
        }
        if (observed >= FRAME_WINDOW_MS && frames >= MIN_WINDOW_FRAMES) {
          finishFrames();
          isCollecting = !slowSurfaces.has(surface);
          if (isCollecting) resetFrames();
        }
      },
      contextLost: () => {
        lostAt = performance.now();
        guard(() =>
          metrics.count("renderer.context.lost", 1, {
            attributes: { ...deviceGpu, surface, hidden: document.hidden },
          }),
        );
        clearRestoreTimer();
        awaitRestore();
      },
      contextRestored: () => {
        clearRestoreTimer();
        if (lostAt === null) return;
        const recovery = performance.now() - lostAt;
        lostAt = null;
        guard(() =>
          metrics.distribution("renderer.context.recovery", recovery, {
            unit: "millisecond",
            attributes: { ...deviceGpu, surface },
          }),
        );
      },
      dispose: () => {
        clearRestoreTimer();
        if (isCollecting) finishFrames();
        isCollecting = false;
      },
    };
  };

  return { observe, reportFailure };
};

const diagnostics = createRendererDiagnostics();
export const observeRenderer = diagnostics.observe;
export const reportRendererFailure = diagnostics.reportFailure;

/** Collapses browser renderer strings so equivalent devices aggregate together. */
export const parseGpuIdentity = (renderer: string): GpuIdentity => {
  const angle = /^ANGLE \([^,]+, (.+), ([^,]+)\)$/.exec(renderer);
  const gpu = (angle?.[1] ?? renderer)
    .replace(/^ANGLE Metal Renderer: /, "")
    .replace(/ \(0x[0-9a-f]+\)/gi, "")
    .replace(/ Direct3D.*$/, "")
    .trim()
    .slice(0, 80);
  return {
    gpu: gpu || "unknown",
    gpu_backend: renderer.includes("Metal Renderer")
      ? "Metal"
      : (angle?.[2] ?? "native"),
    software: SOFTWARE_GPU.test(renderer),
  };
};

/** Value at the given quantile of a one-millisecond histogram. */
export const histogramPercentile = (histogram: Uint16Array, quantile: number) => {
  let total = 0;
  for (const count of histogram) total += count;
  const target = Math.ceil(total * quantile);
  let seen = 0;
  for (const [bucket, count] of histogram.entries()) {
    seen += count;
    if (seen >= target && seen > 0) return bucket;
  }
  return 0;
};

const readDeviceProfile = (gl: WebGLRenderingContext) => {
  const reported = String(gl.getParameter(gl.RENDERER));
  // Firefox warns about the debug extension and already reports a sanitized RENDERER.
  const debug =
    reported === "WebKit WebGL" ? gl.getExtension("WEBGL_debug_renderer_info") : null;
  const highp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  return {
    identity: parseGpuIdentity(
      String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : reported),
    ),
    limits: {
      max_texture_size: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      max_texture_units: Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)),
      fragment_highp: (highp?.precision ?? 0) > 0,
    },
  };
};

/** Allowlist the renderer fields used for grouping. Never spread a scene snapshot into telemetry. */
const peakAttributes = (
  scene: RendererFrameContext | undefined,
  triangles: number,
  calls: number,
) => {
  if (!scene) return {};
  const { detail, sector, biome } = scene;
  return {
    peak_draw_calls: calls,
    peak_triangles: triangles,
    ...(detail && {
      reflections: detail.reflections,
      antialias: detail.antialias,
      scenery: detail.scenery,
      models: detail.models,
    }),
    ...(biome && {
      peak_biome: biome,
      peak_landmark:
        WORLD_LANDMARKS.find((site) => site.sector === sector)?.name ?? "wilderness",
      peak_view: scene.view,
    }),
  };
};

const clientAttributes = () => ({
  cpu_threads: Math.min(navigator.hardwareConcurrency || 0, 16),
  memory_gb: Math.min((navigator as { deviceMemory?: number }).deviceMemory ?? 0, 8),
  device_pixel_ratio: window.devicePixelRatio || 1,
  coarse_pointer: matchMedia("(pointer: coarse)").matches,
  native_shell: isNativeUserAgent(navigator.userAgent),
});

/** Diagnostics must never interrupt rendering or replace the original failure. */
const guard = (record: () => void) => {
  try {
    record();
  } catch {}
};

export type RendererSurface =
  | "battlefield-preview"
  | "bloodright"
  | "character-preview"
  | "chakra-storm"
  | "combat"
  | "farm"
  | "globe"
  | "home"
  | "sector-preview"
  | "silent-blade"
  | "tower-defense"
  | "travel";

type RendererFailure = {
  surface: RendererSurface;
  phase: "init" | "frame" | "context" | "generation";
};

type GpuIdentity = { gpu: string; gpu_backend: string; software: boolean };

/** Quality preference, adaptive level and the effects it has switched off (comma-separated). */
type RendererQuality = {
  quality: RenderQuality;
  quality_level: number;
  quality_effects: string;
};

/** The travel sector is resolved against the public landmark list and never sent as a coordinate. */
export type RendererFrameContext = {
  rate: number;
  detail?: WorldDetails;
  sector?: number;
  biome?: CombatBiome;
  view?: "third-person" | "overview";
};

type ObservedRenderer = {
  gl: WebGLRenderingContext;
  resolution: number;
  canvas: { width: number; height: number };
};

type RendererDiagnosticsDependencies = {
  capture?: (
    error: unknown,
    context: { tags: Record<string, string | boolean> },
  ) => unknown;
  metrics?: Pick<typeof Sentry.metrics, "count" | "distribution">;
  random?: () => number;
};
