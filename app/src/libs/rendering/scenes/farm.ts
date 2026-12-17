import { Box3, Color, Plane, Vector3 } from "three";
import { FARM_PLOT_COLUMNS } from "@/drizzle/constants";
import { getLivePlotTiming } from "@/libs/farming";
import { MAX_FRAME_RATE, renderingFrames } from "@/libs/rendering/frameLoop";
import { farmLightingClock, nextFarmVisualAt } from "@/libs/rendering/scenes/farmClock";
import {
  FARM_CANVAS_MIN_HEIGHT,
  FARM_PLOT_SIZE,
  FARM_PLOT_SPACING,
  FARM_SOIL_HEIGHT,
  farmPlotAt,
  farmPlotPosition,
} from "@/libs/rendering/scenes/farmLayout";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { createWorldEffectParticles } from "@/libs/rendering/world3d/effectParticles";
import { createFarmCrops } from "@/libs/rendering/world3d/farmCrops";
import models from "@/libs/rendering/world3d/farmModels.json";
import { createFarmOverlay } from "@/libs/rendering/world3d/farmOverlay";
import { createFarmYard } from "@/libs/rendering/world3d/farmYard";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import type { FarmEffect, FarmVisualState } from "@/validators/farming";

/** Present authored growth stages on physical beds, waking only for input, visual deadlines or bounded effects. */
export const createFarmScene = async (options: {
  mount: HTMLElement;
  signal: AbortSignal;
  initialState: FarmVisualState;
  /** Local minus server time in milliseconds, subtracted from Date.now(). */
  getTimeDiff: () => number;
  showDayNight: () => boolean;
  onPlotClick: (slot: number) => void;
  /** A press on the field outside every plot. */
  onFieldClick?: () => void;
  onError: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  const owner = new AbortController(),
    signal = owner.signal;
  const game = createWorldScene({
    ...options,
    signal,
    surface: "farm",
    height: (width) => Math.max(FARM_CANVAS_MIN_HEIGHT, width * 0.55),
  });
  game.controls.enabled = false;
  game.canvas.style.touchAction = "auto";
  game.canvas.setAttribute(
    "aria-label",
    "Farm plots. Select a bed to plant, water or harvest.",
  );
  game.scene.fog = null;
  const motion = matchMedia("(prefers-reduced-motion: reduce)"),
    particles = createWorldEffectParticles(128);
  let overlay: ReturnType<typeof createFarmOverlay>;
  try {
    overlay = createFarmOverlay(options.mount);
  } catch (error) {
    particles.dispose();
    game.dispose();
    throw error;
  }
  const expandedAt = new Map<number, number>(),
    expansion = new Map<number, number>(),
    effects: { slot: number; kind: FarmEffect; at: number }[] = [];
  const point = new Vector3(),
    target = new Vector3(),
    plane = new Plane(new Vector3(0, 1, 0), -FARM_SOIL_HEIGHT),
    bounds = new Box3(),
    cameraOffset = new Vector3(0, 20, 20),
    background = new Color(),
    night = new Color("#172640"),
    day = new Color("#b9c9a1");
  let state = options.initialState,
    hovered: number | null = null,
    disposed = false,
    fitting = false,
    viewTotal = -1,
    presented = -Infinity,
    frameRate = 20;
  let wake: ReturnType<typeof setTimeout> | undefined,
    unsubscribe: (() => void) | undefined,
    yard: Awaited<ReturnType<typeof createFarmYard>> | undefined;
  let refresh = () => {};
  const crops = createFarmCrops(models, {
    signal,
    invalidate: () => refresh(),
    onError: (error) => {
      if (!signal.aborted)
        reportRendererFailure(error, { surface: "farm", phase: "init" });
    },
  });
  game.scene.add(crops.container, particles.container);
  const clock = () => new Date(Date.now() - options.getTimeDiff());
  const stop = () => {
    unsubscribe?.();
    unsubscribe = undefined;
    if (wake !== undefined) {
      clearTimeout(wake);
      wake = undefined;
    }
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stop();
    owner.abort();
    crops.dispose();
    yard?.dispose();
    particles.dispose();
    overlay.dispose();
    motion.removeEventListener("change", refresh);
    game.canvas.removeEventListener("pointermove", pointerMove);
    game.canvas.removeEventListener("pointerleave", pointerLeave);
    game.canvas.removeEventListener("pointerdown", pointerDown);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const pointerSlot = (event: PointerEvent) => {
    // A tall crop in the next row can project behind another bed’s status icon.
    const indicator = overlay.hit(event.offsetX, event.offsetY);
    if (indicator !== undefined) return indicator;
    const ray = game.rayAt(event),
      plant = crops.hit(ray);
    if (plant !== undefined) return plant;
    return ray.ray.intersectPlane(plane, point)
      ? farmPlotAt(point.x, point.z, state.totalPlots)
      : null;
  };
  const setHovered = (slot: number | null) => {
    if (hovered === slot) return;
    hovered = slot;
    game.canvas.style.cursor = slot === null ? "default" : "pointer";
    refresh();
  };
  const pointerMove = (event: PointerEvent) => setHovered(pointerSlot(event));
  const pointerLeave = () => setHovered(null);
  const pointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const slot = pointerSlot(event);
    setHovered(slot);
    if (slot === null) options.onFieldClick?.();
    else options.onPlotClick(slot);
  };
  try {
    yard = await createFarmYard(models.yard, signal);
    signal.throwIfAborted();
    game.scene.add(yard.container);
    const draw = (now: number, frame = false) => {
      if (disposed || !yard || fitting) return;
      if (!game.isActive()) {
        stop();
        return;
      }
      const startedAt = performance.now(),
        date = clock(),
        reduced = motion.matches || !game.visualEffects.spriteAnimations;
      const live = state.plots.map((plot) => ({
        ...plot,
        ...getLivePlotTiming(plot, date),
      }));
      if (viewTotal !== state.totalPlots) {
        viewTotal = state.totalPlots;
        fitting = true;
        const half =
          (Math.max(1, Math.ceil(viewTotal / FARM_PLOT_COLUMNS)) * FARM_PLOT_SPACING) /
          2;
        // Frame the interactive beds and tallest crop; peripheral scenery must not shrink phone targets.
        bounds.min.set(-5.3, -FARM_SOIL_HEIGHT, -half - 2.6);
        bounds.max.set(5.3, 2.8, half + 1.1);
        game.camera.zoom = 1;
        game.fit(bounds, cameraOffset);
        fitting = false;
      }
      expansion.clear();
      for (const [slot, at] of expandedAt) {
        const size = reduced ? 1 : Math.min(1, (now - at) / 400);
        if (size >= 1 || slot >= state.totalPlots) expandedAt.delete(slot);
        else expansion.set(slot, Math.max(0.01, size));
      }
      yard.render(state.totalPlots, expansion, hovered);
      crops.render(live, state.totalPlots);
      particles.begin(game.camera);
      for (let slot = 0; slot < state.totalPlots; slot++) {
        const at = farmPlotPosition(slot, state.totalPlots);
        point.set(at.x, 0.115, at.y);
        if (slot === (state.selectedPlotIndex ?? null) || slot === hovered)
          particles.groundSquare(
            point,
            FARM_PLOT_SIZE * 1.08,
            slot === state.selectedPlotIndex ? 0x4ade80 : 0xf8fafc,
            0.95,
          );
      }
      for (const plot of live)
        if (plot.isReady) {
          const at = farmPlotPosition(plot.slotIndex, state.totalPlots);
          point.set(at.x, 0.112, at.y);
          particles.groundSquare(
            point,
            FARM_PLOT_SIZE * 1.015,
            0xffd66b,
            reduced ? 0.7 : 0.65 + Math.sin(now / 400) * 0.2,
          );
        }
      for (let i = effects.length - 1; i >= 0; i--) {
        const effect = effects[i];
        if (!effect) continue;
        const age = (now - effect.at) / 1000;
        if (age >= 0.8 || reduced) {
          effects.splice(i, 1);
          continue;
        }
        const at = farmPlotPosition(effect.slot, state.totalPlots);
        point.set(at.x, 0.13, at.y);
        particles.disc(
          point,
          0.3 + age * 2.7,
          FARM_EFFECT_COLORS[effect.kind],
          0.8 - age,
        );
      }
      particles.commit();
      const lighting = farmLightingClock(date, options.showDayNight()),
        sun = worldSunlight(options.showDayNight() ? date : null);
      game.setShadows(
        game.visualEffects.shadows && game.visualEffects.sunlight && sun.day > 0.02,
      );
      game.lighting.sun.intensity = game.visualEffects.sunlight
        ? 0.1 + sun.day * 2.9
        : 0;
      // Beds remain distinguishable for planting at night without a per-plot light or extra pass.
      game.lighting.ambient.intensity = 1.1 + sun.day * 0.9;
      target.copy(game.controls.target);
      game.lighting.sun.target.position.copy(target);
      game.lighting.sun.position
        .copy(target)
        .add(point.set(sun.x * 35, sun.z * 35, -sun.y * 35));
      background.copy(night).lerp(day, sun.day);
      game.scene.background = background;
      const size = game.canvas.getBoundingClientRect();
      overlay.render(
        live,
        state.totalPlots,
        game.camera,
        size.width,
        size.height,
        crops.status,
      );
      const animating =
        lighting.isTransitioning ||
        (!reduced &&
          (effects.length > 0 ||
            expandedAt.size > 0 ||
            live.some((plot) => plot.isReady)));
      const rate =
        lighting.isTransitioning || effects.length || expandedAt.size
          ? MAX_FRAME_RATE
          : GLOW_FRAME_RATE;
      frameRate = rate;
      game.renderNow(frame ? { now, startedAt, rate } : undefined);
      if (animating && !unsubscribe)
        unsubscribe = renderingFrames.subscribe((time) => {
          if (!game.isActive()) {
            stop();
            return;
          }
          if (time - presented < renderingFrames.minimumInterval(frameRate)) return;
          presented = time;
          draw(time, true);
        });
      else if (!animating) {
        unsubscribe?.();
        unsubscribe = undefined;
      }
    };
    refresh = () => {
      if (disposed || fitting) return;
      stop();
      if (!game.isActive()) return;
      crops.sync(state.plots);
      draw(performance.now());
      const date = clock(),
        next = nextFarmVisualAt(state.plots, date, options.showDayNight());
      // Moving physical sunlight needs only a minute deadline between crop/lighting transitions.
      const at = Math.min(
        next ?? Infinity,
        options.showDayNight()
          ? (Math.floor(date.getTime() / 60_000) + 1) * 60_000
          : Infinity,
      );
      if (Number.isFinite(at))
        wake = setTimeout(refresh, Math.max(1, at - date.getTime()));
    };
    game.setOnChange(refresh);
    motion.addEventListener("change", refresh);
    game.canvas.addEventListener("pointermove", pointerMove);
    game.canvas.addEventListener("pointerleave", pointerLeave);
    game.canvas.addEventListener("pointerdown", pointerDown);
    refresh();
    return {
      dispose,
      refresh,
      updateState: (next: FarmVisualState) => {
        state = next;
        refresh();
      },
      expandGrid: (total: number, slot: number) => {
        if (slot < 0 || slot >= total) return;
        state = { ...state, totalPlots: Math.max(state.totalPlots, total) };
        expandedAt.set(slot, performance.now());
        refresh();
      },
      playEffect: (slot: number, kind: FarmEffect) => {
        if (
          slot < 0 ||
          slot >= state.totalPlots ||
          motion.matches ||
          !game.visualEffects.spriteAnimations
        )
          return;
        if (effects.length >= 32) effects.shift();
        effects.push({ slot, kind, at: performance.now() });
        refresh();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Ready-bed glow needs only slow cosmetic frames; unchanged growing fields have no frame subscription. */
const GLOW_FRAME_RATE = 20;
const FARM_EFFECT_COLORS: Record<FarmEffect, number> = {
  plant: 0x4ade80,
  water: 0x38bdf8,
  fertilize: 0xf59e0b,
  harvest: 0xfde047,
  expand: 0xa78bfa,
  level: 0xfbbf24,
};
