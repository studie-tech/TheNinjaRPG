import { afterEach, expect, it, vi } from "bun:test";
import * as three from "three";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import { sessionRenderQuality } from "@/libs/rendering/renderQuality";
import * as diagnostics from "@/libs/rendering/telemetry";
import * as environments from "@/libs/rendering/world3d/environment";
import { createWorldScene, startMinigameFrames } from "@/libs/rendering/world3d/scene";
import {
  setRenderQuality,
  setVisualEffect,
  setWorldDetail,
} from "@/libs/visualEffects";
import { swapProperty } from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";

const restores: (() => void)[] = [];
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  for (const restore of restores.splice(0).reverse()) restore();
  sessionRenderQuality.clear();
  localStorage.clear();
});

/** Substitute only the GPU bridge; retain real cameras, controls, quality and scene ownership. */
const fixture = (
  presentation?: "portrait",
  surface?: diagnostics.RendererSurface,
  preferences?: () => void,
  cores = 8,
) => {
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
  restores.push(swapProperty(navigator, "hardwareConcurrency", cores));
  preferences?.();
  restores.push(swapProperty(window, "devicePixelRatio", 2));
  const densityListeners = new Set<() => void>();
  let resize = () => {},
    intersect = (..._visible: boolean[]) => {};
  const globals = {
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
        intersect = (...states) =>
          callback(states.map((isIntersecting) => ({ isIntersecting })));
      }
      observe() {}
      disconnect() {}
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    restores.push(swapProperty(globalThis, key, value));
  }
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
  const renderer = vi
    .spyOn(three, "WebGLRenderer")
    .mockImplementation((() => gpu) as never);
  const telemetry = {
    measuring: true,
    quality: vi.fn(),
    frame: vi.fn(),
    dispose: vi.fn(),
    isSoftware: false,
    contextLost: vi.fn(),
    contextRestored: vi.fn(),
  };
  const observe = vi.spyOn(diagnostics, "observeRenderer").mockReturnValue(telemetry);
  let measuredWidth = 200;
  const mount = document.createElement("div"),
    owner = new AbortController();
  Object.defineProperty(mount, "clientWidth", { get: () => measuredWidth });
  document.body.appendChild(mount);
  const onError = vi.fn();
  const prepareFrame = vi.fn();
  const game = createWorldScene({
    prepareFrame,
    mount,
    signal: owner.signal,
    height: () => 100,
    presentation,
    surface,
    onError,
  });
  cleanups.push(() => {
    owner.abort();
    mount.remove();
  });
  return {
    game,
    prepareFrame,
    renderer,
    signal: owner.signal,
    owner,
    environment,
    releaseEnvironment,
    gpu,
    telemetry,
    failContext: observe.mock.calls.at(-1)?.[2],
    callbacks,
    onError,
    intersect,
    densityListeners,
    changeDensity: (value: number) => {
      restores.push(swapProperty(window, "devicePixelRatio", value));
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
  late.owner.abort();
  expect(late.releaseEnvironment).toHaveBeenCalledWith(late.signal);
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
  expect(f.game.modelPixelRatio).toBe(1);
  f.gpu.setDrawingBufferSize(400, 100, 0.7);
  expect(f.game.modelPixelRatio).toBeCloseTo(0.7);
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

it("scales the scene and model budget together without shrinking the camera or portrait", () => {
  const f = fixture();
  setWorldDetail("resolution", "threeQuarter");
  expect(f.game.canvas.width).toBe(150);
  expect(f.game.modelPixelRatio).toBe(0.75);
  f.changeDensity(0.6);
  expect(f.game.canvas.width).toBe(120);
  f.changeDensity(2);
  setWorldDetail("resolution", "half");
  setRenderQuality("high");
  expect(f.game.modelPixelRatio).toBe(0.5);
  expect(f.game.canvas.width).toBe(100);
  expect(f.game.camera.right / f.game.camera.top).toBe(2);
  f.resize(1);
  expect(f.game.canvas.width).toBe(1);
  f.resize(200);
  expect(f.game.canvas.width).toBe(100);
  setWorldDetail("resolution", "preset");
  expect(f.game.canvas.width).toBe(400);
  f.game.dispose();
  const pin = () => setWorldDetail("resolution", "half");
  const preview = fixture(undefined, "sector-preview", pin);
  expect(preview.game.canvas.width).toBe(100);
  preview.game.dispose();
  const portrait = fixture("portrait", undefined, pin);
  expect(portrait.game.canvas.width).toBe(400);
});

it("changes the world shadow budget on orthographic maps and preserves the portrait target", () => {
  const { game } = fixture();
  const { shadow } = game.lighting.sun;
  const full = new three.WebGLRenderTarget(2048, 2048);
  const release = vi.spyOn(full, "dispose");
  shadow.map = full;
  setRenderQuality("low");
  game.renderNow();
  expect(release).toHaveBeenCalledTimes(1);
  expect(shadow.map).toBeNull();
  expect(shadow.mapSize.toArray()).toEqual([1024, 1024]);
  setRenderQuality("high");
  game.renderNow();
  expect(shadow.mapSize.toArray()).toEqual([2048, 2048]);
  game.dispose();
  const portrait = fixture("portrait").game;
  setRenderQuality("low");
  portrait.renderNow();
  expect(portrait.lighting.sun.shadow.mapSize.toArray()).toEqual([512, 512]);
});

it("releases the current shadow target while disabled and refits when re-enabled", () => {
  const { game } = fixture(undefined, "combat", () => setRenderQuality("high"));
  const { shadow } = game.lighting.sun;
  const full = new three.WebGLRenderTarget(2048, 2048);
  const release = vi.spyOn(full, "dispose");
  shadow.map = full;
  game.setShadows(false);
  game.setShadows(false);
  setRenderQuality("low");
  game.renderNow();
  expect(release).toHaveBeenCalledTimes(1);
  expect(shadow.map).toBeNull();
  game.setShadows(true);
  game.renderNow();
  expect(game.lighting.sun.castShadow).toBeTrue();
  expect(shadow.mapSize.toArray()).toEqual([1024, 1024]);
  const small = new three.WebGLRenderTarget(1024, 1024);
  const dispose = vi.spyOn(small, "dispose");
  shadow.map = small;
  game.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(release).toHaveBeenCalledTimes(1);
});

it.each([2, 8])(
  "budgets Auto shadows independently of pinned scenery (%i cores)",
  (cores) => {
    const { game } = fixture(
      undefined,
      "travel",
      () => {
        setRenderQuality("auto");
        setVisualEffect("shadows", true);
        setWorldDetail("scenery", cores === 2 ? "dense" : "sparse");
      },
      cores,
    );
    const { shadow } = game.lighting.sun;
    game.renderNow();
    expect(shadow.mapSize.x).toBe(cores === 2 ? 1024 : 2048);
    setRenderQuality("high");
    game.renderNow();
    expect(shadow.mapSize.x).toBe(2048);
    setRenderQuality("auto");
    game.renderNow();
    expect(shadow.mapSize.x).toBe(cores === 2 ? 1024 : 2048);
  },
);

it("rejects slow world settings independently of the player and respects pinned choices", () => {
  const f = fixture();
  setWorldDetail("resolution", "native");
  setWorldDetail("materials", "detailed");
  setWorldDetail("models", "full");
  setVisualEffect("shadows", true);
  let frame = 0;
  const sample = () =>
    f.game.renderNow({ now: ++frame * 50, startedAt: performance.now(), rate: 60 });
  for (let i = 0; i < 160 && f.game.detail.scenery === "normal"; i++) sample();
  expect(f.game.detail).toMatchObject({
    scenery: "sparse",
    models: "full",
    materials: "detailed",
    sky: "simple",
  });
  expect(f.game.visualEffects.shadows).toBeTrue();
  expect(f.gpu.getPixelRatio()).toBe(2);
  for (let i = 0; i < 400; i++) sample();
  expect(sessionRenderQuality.get("travel")?.ineffectiveDetails).toEqual([
    "environment",
  ]);
  expect(f.game.detail.scenery).toBe("normal");
  expect(f.game.detail.models).toBe("full");
  expect(f.game.visualEffects.shadows).toBeTrue();
});

it.each(["travel", "combat"] as const)(
  "leaves camera changes between paced frames to the %s controller",
  (surface) => {
    const { game, callbacks, gpu } = fixture(undefined, surface, () =>
      setWorldDetail("frameRate", "30"),
    );
    const rate = Number(game.detail.frameRate);
    for (let i = 0; i < 120; i++) {
      const now = (i * 1000) / 120;
      game.camera.position.x += 0.1;
      game.controls.update();
      if (i % (120 / rate) === 0)
        game.renderNow({ now, startedAt: performance.now(), rate });
      for (const callback of callbacks) callback(now);
    }
    expect(gpu.render).toHaveBeenCalledTimes(30);
  },
);

it("redraws a static sector preview when its camera moves", () => {
  const { game, callbacks, gpu } = fixture(undefined, "sector-preview");
  game.renderNow();
  game.camera.position.x += 0.1;
  game.controls.update();
  for (const callback of callbacks) callback(10);
  expect(gpu.render).toHaveBeenCalledTimes(2);
});

it("excludes decorative 30 Hz frames from capped travel diagnostics", () => {
  const f = fixture();
  for (let i = 0; i < 5; i++)
    f.game.renderNow({
      now: i * 33,
      startedAt: performance.now(),
      rate: 30,
      activeMotion: i >= 3,
    });
  expect(f.telemetry.frame).toHaveBeenCalledTimes(1);
});

it("keeps full density on a 60 Hz screen with a faster frame target", () => {
  const f = fixture();
  setWorldDetail("frameRate", "120");
  expect(f.game.detail.frameRate).toBe("120");
  for (let i = 0; i < 600; i++)
    f.game.renderNow({ now: i * (1000 / 60), startedAt: performance.now(), rate: 120 });
  expect(f.gpu.getPixelRatio()).toBe(2);
  expect(f.telemetry.frame).toHaveBeenCalled();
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

it("presents one paced frame when playback resumes after pausing or leaving the viewport", () => {
  const { game, callbacks, gpu, intersect, signal, onError } = fixture(
    undefined,
    "tower-defense",
  );
  startMinigameFrames({
    game,
    signal,
    motion: matchMedia("(prefers-reduced-motion: reduce)"),
    onError,
    frameRate: () => 60,
    render: game.renderNow,
  });
  const present = (now: number) => {
    gpu.render.mockClear();
    for (const callback of [...callbacks]) {
      if (callbacks.has(callback)) callback(now);
    }
    return gpu.render.mock.calls.length;
  };
  game.setPaused(true);
  game.setPaused(false);
  const resumed = present(100);
  const running = present(120);
  intersect(false);
  intersect(true);
  expect([resumed, running, present(140)]).toEqual([1, 1, 1]);
  expect(onError).not.toHaveBeenCalled();
});

it("skips the fallback redraw when a room refreshes synchronously", () => {
  const { game, callbacks, gpu } = fixture(undefined, "home");
  game.setOnChange(game.renderNow);
  game.setPaused(true);
  game.setPaused(false);
  expect(gpu.render).toHaveBeenCalledTimes(1);
  expect(callbacks.size).toBe(0);
});

it("suspends hidden and paused playback while retaining explicit editor captures and releasing subscriptions", () => {
  const f = fixture(),
    changed = vi.fn();
  f.game.setOnChange(changed);
  f.intersect(true, false);
  expect(f.game.isActive()).toBe(false);
  f.gpu.render.mockClear();
  f.game.renderNow({ now: 100, startedAt: performance.now(), rate: 60 });
  expect(f.gpu.render).not.toHaveBeenCalled();
  f.game.renderNow();
  expect(f.gpu.render).toHaveBeenCalledTimes(1);
  f.intersect(false, true);
  expect(f.game.isActive()).toBe(true);
  expect(changed).toHaveBeenCalled();
  f.game.setPaused(true);
  f.game.renderNow();
  expect(f.gpu.render).toHaveBeenCalledTimes(1);
  f.game.setPaused(false);
  f.lose();
  expect(f.telemetry.contextLost).toHaveBeenCalledTimes(1);
  expect(f.onError).not.toHaveBeenCalled();
  expect(f.game.isActive()).toBe(false);
  expect(f.callbacks.size).toBe(0);
  f.restore();
  expect(f.callbacks.size).toBe(1);
  expect(f.onError).not.toHaveBeenCalled();
  expect(f.telemetry.contextRestored).toHaveBeenCalledTimes(1);
  expect(f.game.isActive()).toBe(true);
  f.game.dispose();
  f.game.dispose();
  expect(f.callbacks.size).toBe(0);
  expect(f.gpu.dispose).toHaveBeenCalledTimes(1);
  expect(f.telemetry.dispose).toHaveBeenCalledTimes(1);
});

it("routes only unrecovered context loss to the host's retry control", () => {
  const f = fixture();
  f.lose();
  const timeout = new Error("WebGL context was not restored");
  f.failContext?.(timeout);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(f.onError).toHaveBeenCalledWith(timeout);
});

it.each([
  ["combat", "low", "preset", false],
  ["combat", "auto", "preset", false],
  ["combat", "balanced", "preset", true],
  ["combat", "high", "preset", true],
  ["combat", "high", "off", false],
  ["combat", "low", "msaa", true],
  ["tower-defense", "low", "preset", false],
  ["chakra-storm", "high", "off", false],
  ["silent-blade", "auto", "preset", false],
  ["farm", "low", "msaa", true],
  ["farm", "low", "preset", false],
  ["home", "balanced", "preset", true],
  ["home", "balanced", "off", false],
] as const)(
  "requests %s canvas samples for %s with anti-aliasing set to %s",
  (surface, preset, choice, expected) => {
    const f = fixture(undefined, surface, () => {
      setRenderQuality(preset);
      setWorldDetail("antialias", choice);
    });
    expect(f.renderer).toHaveBeenCalledWith(
      expect.objectContaining({ antialias: expected }),
    );
    expect(f.game.detail.antialias).toBe(expected ? "msaa" : "off");
    setRenderQuality(expected ? "low" : "high");
    f.game.renderNow();
    expect(f.renderer).toHaveBeenCalledTimes(1);
    expect(f.onError).not.toHaveBeenCalled();
  },
);

it.each(["character-preview", "sector-preview", "battlefield-preview"] as const)(
  "keeps %s canvas sampling independent of gameplay preferences",
  (surface) => {
    const f = fixture(
      surface === "character-preview" ? "portrait" : undefined,
      surface,
      () => {
        setRenderQuality("low");
        setWorldDetail("antialias", "off");
      },
    );
    expect(f.renderer).toHaveBeenCalledWith(
      expect.objectContaining({ antialias: true }),
    );
  },
);

it("leaves third-person multisampling on its switchable scene target", () => {
  const f = fixture(undefined, "travel", () => setRenderQuality("high"));
  expect(f.game.detail.antialias).toBe("msaa");
  expect(f.renderer).toHaveBeenCalledWith(
    expect.objectContaining({ antialias: false }),
  );
});

it("limits the sector map buffer on Low and respects a pinned resolution", () => {
  const f = fixture(undefined, "sector-preview");
  setRenderQuality("low");
  expect(f.gpu.getPixelRatio()).toBe(1);
  expect(f.game.canvas.width).toBe(200);
  setWorldDetail("resolution", "native");
  expect(f.gpu.getPixelRatio()).toBe(2);
  expect(f.game.canvas.width).toBe(400);
});

it("preserves the portrait buffer when the host collapses during playback or pause", () => {
  const f = fixture("portrait");
  const width = f.game.canvas.width;
  const calls = f.gpu.setDrawingBufferSize.mock.calls.length;
  f.resize(0);
  expect(f.game.canvas.width).toBe(width);
  f.resize(200);
  expect(f.gpu.setDrawingBufferSize).toHaveBeenCalledTimes(calls);
  f.game.setPaused(true);
  f.resize(0);
  f.game.setPaused(false);
  expect(f.game.canvas.width).toBe(width);
  expect(f.gpu.setDrawingBufferSize).toHaveBeenCalledTimes(calls);
  f.resize(300);
  expect(f.game.canvas.width).toBeGreaterThan(width);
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

it("restores temporary sector visibility even if drawing a frame fails", () => {
  const f = fixture();
  const restore = vi.fn();
  f.game.setBeforeRender(vi.fn(), restore);
  const failure = new Error("Draw interrupted");
  f.gpu.render.mockImplementation(() => {
    throw failure;
  });
  f.game.renderNow();
  expect(f.onError).toHaveBeenCalledWith(failure);
  expect(f.game.scene.matrixWorldAutoUpdate).toBeTrue();
  expect(restore).toHaveBeenCalledTimes(1);
});

it("draws a newly posed resident facing the approach on the first preview frame", () => {
  const { game, gpu, prepareFrame } = fixture(undefined, "sector-preview");
  const actor = new three.Group();
  game.scene.add(actor);
  prepareFrame.mockImplementation(() => {
    actor.rotation.y = Math.PI / 2;
  });
  const forward = new three.Vector3(0, 0, 1);
  gpu.render.mockImplementation(() => {
    forward.transformDirection(actor.matrixWorld);
  });
  game.renderNow();
  expect(forward.x).toBeCloseTo(1);
});
