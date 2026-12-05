import { afterEach, expect, it, vi } from "bun:test";
import * as three from "three";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import { sessionRenderQuality } from "@/libs/rendering/renderQuality";
import * as diagnostics from "@/libs/rendering/telemetry";
import * as environments from "@/libs/rendering/world3d/environment";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { setRenderQuality, setVisualEffect } from "@/libs/visualEffects";
import { deferred } from "../../setup/deferred";

const globals = {
  ResizeObserver: globalThis.ResizeObserver,
  IntersectionObserver: globalThis.IntersectionObserver,
  matchMedia: globalThis.matchMedia,
};
const density = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  Object.assign(globalThis, globals);
  if (density) Object.defineProperty(window, "devicePixelRatio", density);
  sessionRenderQuality.clear();
  localStorage.clear();
});

/** Substitute only the GPU bridge; retain real cameras, controls, quality and scene ownership. */
const fixture = (presentation?: "portrait") => {
  const environment =
    deferred<
      Awaited<ReturnType<typeof environments.acquireWorldEnvironment>["resource"]>
    >();
  const releaseEnvironment = vi.fn();
  vi.spyOn(environments, "acquireWorldEnvironment").mockReturnValue({
    resource: environment.promise,
    release: releaseEnvironment,
  });
  localStorage.clear();
  sessionRenderQuality.clear();
  Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
  const densityListeners = new Set<() => void>();
  let resize = () => {},
    intersect = (_visible: boolean) => {};
  Object.assign(globalThis, {
    matchMedia: (query: string) => ({
      matches: false,
      addEventListener: (_type: string, callback: () => void) => {
        if (query.startsWith("(resolution:")) densityListeners.add(callback);
      },
      removeEventListener: (_type: string, callback: () => void) => {
        densityListeners.delete(callback);
      },
    }),
    ResizeObserver: class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        intersect = (visible) => callback([{ isIntersecting: visible }]);
      }
      observe() {}
      disconnect() {}
    },
  });
  const callbacks = new Set<FrameRequestCallback>();
  vi.spyOn(renderingFrames, "subscribe").mockImplementation((callback) => {
    callbacks.add(callback);
    return () => {
      callbacks.delete(callback);
    };
  });
  const canvas = document.createElement("canvas");
  let width = 300,
    height = 150,
    ratio = 1,
    lost = false;
  const gpu = {
    domElement: canvas,
    shadowMap: {},
    getContext: () => ({ isContextLost: () => lost }),
    getPixelRatio: () => ratio,
    getSize: (target: three.Vector2) => target.set(width, height),
    setDrawingBufferSize: vi.fn((w: number, h: number, r: number) => {
      width = w;
      height = h;
      ratio = r;
      canvas.width = Math.floor(w * r);
      canvas.height = Math.floor(h * r);
    }),
    render: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
  };
  vi.spyOn(three, "WebGLRenderer").mockImplementation((() => gpu) as never);
  const telemetry = {
    quality: vi.fn(),
    frame: vi.fn(),
    dispose: vi.fn(),
    isSoftware: false,
    contextLost: vi.fn(),
    contextRestored: vi.fn(),
  };
  vi.spyOn(diagnostics, "observeRenderer").mockReturnValue(telemetry);
  let measuredWidth = 200;
  const mount = document.createElement("div"),
    owner = new AbortController();
  Object.defineProperty(mount, "clientWidth", { get: () => measuredWidth });
  document.body.appendChild(mount);
  const onError = vi.fn();
  const game = createWorldScene({
    mount,
    signal: owner.signal,
    height: () => 100,
    presentation,
    onError,
  });
  cleanups.push(() => {
    owner.abort();
    mount.remove();
  });
  return {
    game,
    environment,
    releaseEnvironment,
    gpu,
    telemetry,
    callbacks,
    onError,
    intersect,
    densityListeners,
    changeDensity: (value: number) => {
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value });
      for (const listener of [...densityListeners]) listener();
    },
    resize: (nextWidth: number) => {
      measuredWidth = nextWidth;
      resize();
    },
    lose: () => {
      lost = true;
      canvas.dispatchEvent(new window.Event("webglcontextlost", { cancelable: true }));
    },
    restore: () => {
      lost = false;
      canvas.dispatchEvent(new window.Event("webglcontextrestored"));
    },
  };
};

it("updates reflected daylight with irradiance and releases it on scene disposal", async () => {
  const f = fixture();
  const texture = Object.assign(
    new three.CompressedCubeTexture(
      Array.from({ length: 6 }, () => ({ width: 64, height: 64 })),
    ),
    { isPMREMTexture: true },
  );
  cleanups.push(() => texture.dispose());
  f.environment.resolve(texture);
  await f.environment.promise;
  expect(f.game.scene.environment).toBe(texture);
  f.game.lighting.ambient.intensity = 2;
  f.game.renderNow();
  expect(f.game.scene.environmentIntensity).toBe(0.5);
  f.game.lighting.ambient.intensity = 0.2;
  f.game.renderNow();
  expect(f.game.scene.environmentIntensity).toBeCloseTo(0.05);
  f.game.dispose();
  f.game.dispose();
  expect(f.game.scene.environment).toBeNull();
  expect(f.releaseEnvironment).toHaveBeenCalledTimes(1);
});

it("keeps direct lighting usable on a failed environment download and ignores late completion", async () => {
  const report = vi
    .spyOn(diagnostics, "reportRendererFailure")
    .mockImplementation(() => {});
  const failed = fixture();
  failed.environment.reject(new Error("Environment unavailable"));
  await Promise.resolve();
  expect(report).toHaveBeenCalledTimes(1);
  failed.game.renderNow();
  expect(failed.gpu.render).toHaveBeenCalled();
  expect(failed.onError).not.toHaveBeenCalled();
  const late = fixture(),
    texture = Object.assign(
      new three.CompressedCubeTexture(
        Array.from({ length: 6 }, () => ({ width: 64, height: 64 })),
      ),
      { isPMREMTexture: true },
    );
  cleanups.push(() => texture.dispose());
  late.game.dispose();
  late.environment.resolve(texture);
  await late.environment.promise;
  expect(late.game.scene.environment).toBeNull();
  expect(late.releaseEnvironment).toHaveBeenCalledTimes(1);
});

it("keeps logical camera dimensions independent of density and applies live quality settings", () => {
  const f = fixture();
  expect(f.gpu.setDrawingBufferSize).toHaveBeenLastCalledWith(200, 100, 2);
  f.resize(400);
  expect(f.gpu.setDrawingBufferSize).toHaveBeenLastCalledWith(400, 100, 2);
  expect(f.game.canvas.width).toBe(800);
  expect(f.game.camera.right / f.game.camera.top).toBe(4);
  setRenderQuality("low");
  expect(f.gpu.setDrawingBufferSize).toHaveBeenLastCalledWith(400, 100, 1);
  expect(f.game.camera.right / f.game.camera.top).toBe(4);
  setVisualEffect("weather", false);
  expect(f.game.visualEffects.weather).toBe(false);
  expect(f.telemetry.quality).toHaveBeenLastCalledWith({
    quality: "low",
    quality_level: 0,
    quality_effects: "none",
  });
});

it("measures continuous presentation rather than manual captures and reuses the quality governor", () => {
  const f = fixture();
  for (let i = 0; i < 200; i++) f.game.renderNow();
  expect(f.gpu.getPixelRatio()).toBe(2);
  expect(f.telemetry.frame).not.toHaveBeenCalled();
  for (let i = 1; i < 300 && f.gpu.getPixelRatio() === 2; i++) {
    f.game.renderNow({ now: i * 50, startedAt: performance.now(), rate: 60 });
  }
  expect(f.gpu.getPixelRatio()).toBe(1.5);
  expect(f.telemetry.frame).toHaveBeenCalled();
  // An explicit choice stops further automatic density changes.
  setRenderQuality("high");
  for (let i = 300; i < 600; i++)
    f.game.renderNow({ now: i * 50, startedAt: performance.now(), rate: 60 });
  expect(f.gpu.getPixelRatio()).toBe(2);
});

it("suspends hidden and paused playback while retaining explicit editor captures and releasing subscriptions", () => {
  const f = fixture(),
    changed = vi.fn();
  f.game.setOnChange(changed);
  f.intersect(false);
  expect(f.game.isActive()).toBe(false);
  f.gpu.render.mockClear();
  f.game.renderNow({ now: 100, startedAt: performance.now(), rate: 60 });
  expect(f.gpu.render).not.toHaveBeenCalled();
  f.game.renderNow();
  expect(f.gpu.render).toHaveBeenCalledTimes(1);
  f.intersect(true);
  expect(f.game.isActive()).toBe(true);
  expect(changed).toHaveBeenCalled();
  f.game.setPaused(true);
  f.game.renderNow();
  expect(f.gpu.render).toHaveBeenCalledTimes(1);
  f.game.setPaused(false);
  f.lose();
  expect(f.telemetry.contextLost).toHaveBeenCalledTimes(1);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(f.game.isActive()).toBe(false);
  f.restore();
  expect(f.telemetry.contextRestored).toHaveBeenCalledTimes(1);
  expect(f.game.isActive()).toBe(true);
  f.game.dispose();
  f.game.dispose();
  expect(f.callbacks.size).toBe(0);
  expect(f.gpu.dispose).toHaveBeenCalledTimes(1);
  expect(f.telemetry.dispose).toHaveBeenCalledTimes(1);
});

it("retains detailed portrait density when gameplay quality is lowered", () => {
  const f = fixture("portrait");
  setRenderQuality("low");
  expect(f.gpu.getPixelRatio()).toBe(2);
  expect(f.game.canvas.width).toBe(400);
});

it("updates display density without a layout resize, rearms the watcher and releases it on disposal", () => {
  const f = fixture();
  setRenderQuality("high");
  const camera = f.game.camera.projectionMatrix.clone();
  f.changeDensity(1);
  expect(f.gpu.setDrawingBufferSize).toHaveBeenLastCalledWith(200, 100, 1);
  expect(f.game.canvas.width).toBe(200);
  expect(f.game.camera.projectionMatrix.equals(camera)).toBe(true);
  expect(f.densityListeners.size).toBe(1);
  f.changeDensity(2);
  expect(f.game.canvas.width).toBe(400);
  expect(f.densityListeners.size).toBe(1);
  f.game.dispose();
  expect(f.densityListeners.size).toBe(0);
  const calls = f.gpu.setDrawingBufferSize.mock.calls.length;
  f.changeDensity(1);
  expect(f.gpu.setDrawingBufferSize.mock.calls.length).toBe(calls);
});
