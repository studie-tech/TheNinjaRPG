import { afterEach, describe, expect, it, vi } from "bun:test";
import { ExtensionType, extensions, WebGLRenderer } from "pixi.js";
import { createFrameLoop } from "@/libs/rendering/frameLoop";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { destroyParkedRenderer } from "@/libs/rendering/rendererPool";
import { sessionRenderQuality } from "@/libs/rendering/renderQuality";
import type { GameFrame } from "@/libs/rendering/runtime";
import { createGameRenderer } from "@/libs/rendering/runtime";
import { farmPlotAt, farmPlotPosition } from "@/libs/rendering/scenes/farmLayout";
import type { RendererSurface } from "@/libs/rendering/telemetry";
import {
  readVisualSettingsKey,
  setRenderQuality,
  setVisualEffect,
} from "@/libs/visualEffects";
import { deferred } from "../../setup/deferred";

describe("renderer initialization failure", () => {
  afterEach(() => vi.restoreAllMocks());

  it("rejects with the initialization error when teardown of a partial renderer also throws", async () => {
    const cause = new Error("This browser does not support WebGL");
    vi.spyOn(WebGLRenderer.prototype, "init").mockImplementation(async function (
      this: WebGLRenderer,
    ) {
      Object.assign(this, { view: { canvas: document.createElement("canvas") } });
      throw cause;
    });
    vi.spyOn(WebGLRenderer.prototype, "destroy").mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined (reading 'destroy')");
    });
    const { matchMedia } = globalThis;
    // The initial density depends on the pointer type.
    globalThis.matchMedia = (() => ({
      matches: false,
    })) as unknown as typeof matchMedia;
    try {
      const start = createGameRenderer({
        surface: "travel",
        mount: document.createElement("div"),
        signal: new AbortController().signal,
        height: () => 100,
        onError: () => {},
      });
      await expect(start).rejects.toBe(cause);
    } finally {
      globalThis.matchMedia = matchMedia;
    }
  });
});

describe("renderer context loss", () => {
  const originals = {
    IntersectionObserver: globalThis.IntersectionObserver,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    matchMedia: globalThis.matchMedia,
    AbortController: globalThis.AbortController,
  };
  let frame: FrameRequestCallback | null = null;
  let lost = false;
  const games: { dispose: () => void }[] = [];
  afterEach(() => {
    // The frame loop is shared by the module; leaving a scene subscribed would starve the next.
    for (const game of games.splice(0)) game.dispose();
    destroyParkedRenderer();
    vi.restoreAllMocks();
    Object.assign(globalThis, originals);
    frame = null;
    lost = false;
    // Quality state persists per session and device; each test starts from a new device.
    sessionRenderQuality.clear();
    localStorage.clear();
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
  });
  /** Renderer size and density follow resize calls, as Pixi's do. */
  const resizeRenderer = () =>
    vi.spyOn(WebGLRenderer.prototype, "resize").mockImplementation(function (
      this: WebGLRenderer,
      width: number,
      height: number,
      resolution?: number,
    ) {
      for (const [key, value] of Object.entries({
        width,
        height,
        resolution: resolution ?? this.resolution,
      }))
        Object.defineProperty(this, key, { configurable: true, value });
    });
  const start = async (
    onError: (error: unknown) => void,
    {
      resolution = 1,
      backgroundAlpha = 0,
      beforeInit,
      height = () => 100,
    }: {
      resolution?: number;
      backgroundAlpha?: number;
      beforeInit?: () => Promise<void>;
      height?: () => number;
    } = {},
  ) => {
    let notifyResize = () => {};
    class NoopObserver {
      observe() {}
      disconnect() {}
    }
    Object.assign(globalThis, {
      IntersectionObserver: NoopObserver,
      ResizeObserver: class extends NoopObserver {
        constructor(callback: () => void) {
          super();
          notifyResize = callback;
        }
      },
      requestAnimationFrame: (callback: FrameRequestCallback) => {
        frame = callback;
        return 1;
      },
      cancelAnimationFrame: () => {
        frame = null;
      },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      // jsdom's canvas listeners only accept jsdom's own signals.
      AbortController: window.AbortController,
    });
    let canvas = document.createElement("canvas");
    const init = vi
      .spyOn(WebGLRenderer.prototype, "init")
      .mockImplementation(async function (this: WebGLRenderer) {
        await beforeInit?.();
        canvas = document.createElement("canvas");
        // Only what the runtime reads after initialization; a real GL context is unavailable here.
        const gl = { isContextLost: () => lost };
        for (const [key, value] of Object.entries({
          canvas,
          gl,
          context: {
            get isLost() {
              return lost;
            },
          },
          width: 100,
          height: 100,
          resolution,
          background: { color: 0, alpha: 0 },
        })) {
          Object.defineProperty(this, key, { configurable: true, value });
        }
        // A real init builds one pipe per pipe registered at that moment.
        const { config, renderPipes } = this as unknown as {
          config: { renderPipes: { name: string }[] };
          renderPipes: Record<string, unknown>;
        };
        for (const { name } of config.renderPipes) renderPipes[name] = {};
      });
    const destroy = vi
      .spyOn(WebGLRenderer.prototype, "destroy")
      .mockImplementation(() => {});
    const resize = resizeRenderer();
    const render = vi.spyOn(WebGLRenderer.prototype, "render");
    const create = async (surface: RendererSurface = "travel") => {
      const mount = document.createElement("div");
      const game = await createGameRenderer({
        surface,
        mount,
        signal: new window.AbortController().signal,
        height,
        backgroundAlpha,
        onError,
      });
      games.push(game);
      return { game, mount };
    };
    const { game, mount } = await create();
    return {
      game,
      mount,
      canvas,
      render,
      destroy,
      init,
      resize,
      create,
      notifyResize: () => notifyResize(),
    };
  };
  const runFrame = (now: number) => {
    const callback = frame;
    frame = null;
    callback?.(now);
  };

  it("refits to a mount whose height rule changed without a size change", async () => {
    const { resize } = await start(vi.fn());
    const observed: (() => void)[] = [];
    let observations = 0;
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) {
        observed.push(callback);
      }
      observe() {
        observations++;
      }
      unobserve() {}
      disconnect() {}
    } as never;
    let height = 100;
    const game = await createGameRenderer({
      surface: "character-preview",
      mount: document.createElement("div"),
      signal: new window.AbortController().signal,
      width: 100,
      height: () => height,
      onError: vi.fn(),
    });
    games.push(game);
    const notify = () => observed.at(-1)?.();
    resize.mockClear();
    // Observing again is what makes the browser report a box whose size did not change.
    game.fit();
    expect(observations).toBe(2);
    notify();
    expect(resize).not.toHaveBeenCalled();
    height = 240;
    game.fit();
    notify();
    expect(resize.mock.calls.at(-1)?.slice(0, 2)).toEqual([100, 240]);
    game.dispose();
    game.fit();
    expect(observations).toBe(3);
  });

  it("skips frames while the context is lost before its event arrives, then resumes on restore", async () => {
    const onError = vi.fn();
    const { canvas, render, destroy } = await start(onError);
    render.mockImplementation(() => {});
    lost = true;
    runFrame(16);
    expect(render).not.toHaveBeenCalled();
    expect(frame).toBeNull();
    lost = false;
    canvas.dispatchEvent(new window.Event("webglcontextrestored"));
    runFrame(32);
    expect(render).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it("keeps the scene when a GL call fails because the context was lost mid-frame", async () => {
    const onError = vi.fn();
    const { render, destroy } = await start(onError);
    render.mockImplementation(() => {
      lost = true;
      throw new TypeError(
        "Argument 1 ('shader') to shaderSource must be a WebGLShader",
      );
    });
    runFrame(16);
    expect(onError).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    expect(frame).toBeNull();
  });

  it("disposes an unrestored context and lets the host offer a fresh renderer", async () => {
    vi.useFakeTimers();
    try {
      const onError = vi.fn();
      const { game, canvas, destroy, create, init } = await start(onError);
      lost = true;
      canvas.dispatchEvent(new window.Event("webglcontextlost", { cancelable: true }));
      vi.advanceTimersByTime(10_000);
      expect(game.isDisposed()).toBe(true);
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0]![0].message).toBe("WebGL context was not restored");
      vi.advanceTimersByTime(60_000);
      expect(onError).toHaveBeenCalledTimes(1);
      lost = false;
      const next = await create();
      expect(init).toHaveBeenCalledTimes(2);
      expect(next.game.canvas).not.toBe(canvas);
      expect(next.game.isDisposed()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still reports frame failures while the context is live", async () => {
    const onError = vi.fn();
    const { render, destroy } = await start(onError);
    const failure = new Error("broken scene");
    render.mockImplementation(() => {
      throw failure;
    });
    runFrame(16);
    expect(onError).toHaveBeenCalledWith(failure);
    expect(destroy).toHaveBeenCalled();
  });

  it("hands a disposed renderer to the next scene of its surface", async () => {
    const { game, mount, canvas, init, destroy, resize, create } = await start(vi.fn());
    expect(mount.contains(canvas)).toBe(true);
    game.dispose();
    expect(mount.contains(canvas)).toBe(false);
    expect(destroy).not.toHaveBeenCalled();
    const next = await create();
    expect(init).toHaveBeenCalledTimes(1);
    expect(next.game.canvas).toBe(canvas);
    expect(next.mount.contains(canvas)).toBe(true);
    expect(resize).toHaveBeenCalledWith(1, 100, 1);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("hands a parked renderer to a scene of another surface", async () => {
    const { game, canvas, init, destroy, create } = await start(vi.fn());
    game.dispose();
    const combat = await create("combat");
    expect(init).toHaveBeenCalledTimes(1);
    expect(combat.game.canvas).toBe(canvas);
    combat.game.dispose();
    const travel = await create("travel");
    expect(init).toHaveBeenCalledTimes(1);
    expect(travel.game.canvas).toBe(canvas);
    expect(destroy).not.toHaveBeenCalled();
  });

  it("does not hand a parked renderer to a scene that loaded a display type after it initialized", async () => {
    const { game, canvas, init, destroy, create } = await start(vi.fn());
    game.dispose();
    // Pixi registers e.g. the text pipe only when a scene's code first loads Text.
    class LatePipe {
      static extension = { type: [ExtensionType.WebGLPipes], name: "latePipe" };
      destroy() {}
    }
    extensions.add(LatePipe);
    try {
      const combat = await create("combat");
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(init).toHaveBeenCalledTimes(2);
      expect(combat.game.canvas).not.toBe(canvas);
      combat.game.dispose();
      // The replacement has every pipe, so the next scene reuses it.
      const travel = await create("travel");
      expect(init).toHaveBeenCalledTimes(2);
      expect(travel.game.canvas).toBe(combat.game.canvas);
    } finally {
      extensions.remove(LatePipe);
    }
  });

  it("destroys a parked renderer when a scene needs another context type", async () => {
    const { game, canvas, init, destroy } = await start(vi.fn());
    game.dispose();
    const opaque = await createGameRenderer({
      surface: "combat",
      mount: document.createElement("div"),
      signal: new window.AbortController().signal,
      height: () => 100,
      background: 0,
      backgroundAlpha: 1,
      onError: vi.fn(),
    });
    games.push(opaque);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(init).toHaveBeenCalledTimes(2);
    expect(opaque.canvas).not.toBe(canvas);
  });

  for (const surface of ["combat", "travel"] as const) {
    it(`destroys a cancelled combat renderer while a ${surface} scene holds one`, async () => {
      const { game: initial, destroy, init, create } = await start(vi.fn());
      initial.dispose();
      const cancelled = new window.AbortController();
      const first = createGameRenderer({
        surface: "combat",
        mount: document.createElement("div"),
        signal: cancelled.signal,
        height: () => 100,
        background: 0,
        backgroundAlpha: 1,
        onError: vi.fn(),
      });
      // An opaque scene discards the initial transparent renderer.
      destroy.mockClear();
      const second = create(surface);
      cancelled.abort();
      await expect(first).rejects.toMatchObject({ name: "AbortError" });
      const { game } = await second;
      expect(init).toHaveBeenCalledTimes(3);
      expect(destroy).toHaveBeenCalledTimes(1);
      game.dispose();
      expect(destroy).toHaveBeenCalledTimes(1);
      await create(surface);
      expect(init).toHaveBeenCalledTimes(3);
    });
  }

  it("destroys a renderer released while the page is already hidden", async () => {
    const { game, destroy, init, create } = await start(vi.fn());
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    try {
      game.dispose();
    } finally {
      Reflect.deleteProperty(document, "hidden");
    }
    expect(destroy).toHaveBeenCalledTimes(1);
    await create();
    expect(init).toHaveBeenCalledTimes(2);
  });

  it("ignores a disposed scene's background update after its renderer is reused", async () => {
    const { game, create } = await start(vi.fn(), { backgroundAlpha: 1 });
    game.dispose();
    const next = await create();
    expect(next.game.renderer).toBe(game.renderer);
    next.game.setBackground(0x123456);
    const color = next.game.renderer.background.color;
    game.setBackground(0xabcdef);
    expect(next.game.renderer.background.color).toEqual(color);
  });

  it("never parks a preview renderer, whose canvas its caller restyles", async () => {
    const { init, destroy, create } = await start(vi.fn());
    const preview = await create("battlefield-preview");
    expect(init).toHaveBeenCalledTimes(2);
    preview.game.dispose();
    expect(destroy).toHaveBeenCalledTimes(1);
    await create("battlefield-preview");
    expect(init).toHaveBeenCalledTimes(3);
  });

  it("does not reuse a renderer that failed a frame or lost its context", async () => {
    const { render, init, destroy, create } = await start(vi.fn());
    render.mockImplementation(() => {
      throw new Error("broken scene");
    });
    runFrame(16);
    expect(destroy).toHaveBeenCalledTimes(1);
    render.mockImplementation(() => {});
    const second = await create();
    expect(init).toHaveBeenCalledTimes(2);
    lost = true;
    second.game.dispose();
    expect(destroy).toHaveBeenCalledTimes(2);
    lost = false;
    await create();
    expect(init).toHaveBeenCalledTimes(3);
  });

  it("destroys a parked renderer when its context is lost or the page is hidden", async () => {
    const { game, canvas, init, destroy, create } = await start(vi.fn());
    game.dispose();
    canvas.dispatchEvent(new window.Event("webglcontextlost"));
    expect(destroy).toHaveBeenCalledTimes(1);
    const second = await create();
    expect(init).toHaveBeenCalledTimes(2);
    second.game.dispose();
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    try {
      document.dispatchEvent(new window.Event("visibilitychange"));
    } finally {
      Reflect.deleteProperty(document, "hidden");
    }
    expect(destroy).toHaveBeenCalledTimes(2);
  });

  it("presents a continuous scene on every second refresh of a 120 Hz display", async () => {
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    const deltas: number[] = [];
    game.setUpdate((frame) => {
      deltas.push(frame.delta);
    });
    const refresh = 1000 / 120;
    // The first refreshes also teach the shared loop the display's interval.
    for (let tick = 1; tick <= 40; tick++) runFrame(1000 + tick * refresh);
    render.mockClear();
    deltas.length = 0;
    for (let tick = 41; tick <= 60; tick++) runFrame(1000 + tick * refresh);
    expect(render).toHaveBeenCalledTimes(10);
    for (const delta of deltas) expect(delta).toBeCloseTo(2 * refresh * 0.001, 5);
    // Invalidation never waits out a slower rate, but still respects the display cadence.
    game.setAnimating(true, 30);
    for (let tick = 61; tick <= 84; tick++) runFrame(1000 + tick * refresh);
    render.mockClear();
    for (let tick = 85; tick <= 108; tick++) runFrame(1000 + tick * refresh);
    expect(render).toHaveBeenCalledTimes(6);
  });

  it("keeps the previous frame when the scene reports no change until it is invalidated", async () => {
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    let changed = true;
    game.setUpdate(() => changed);
    runFrame(5000);
    expect(render).toHaveBeenCalledTimes(1);
    changed = false;
    runFrame(5100);
    runFrame(5200);
    expect(render).toHaveBeenCalledTimes(1);
    game.invalidate();
    runFrame(5300);
    expect(render).toHaveBeenCalledTimes(2);
    changed = true;
    runFrame(5400);
    expect(render).toHaveBeenCalledTimes(3);
  });

  it("redraws an on-demand scene after input unless its listener invalidates itself", async () => {
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    game.setAnimating(false);
    const redrawing = vi.fn(),
      selfInvalidating = vi.fn();
    game.listen("pointerdown", redrawing);
    game.listen("pointermove", selfInvalidating, { invalidate: false });
    runFrame(5000);
    render.mockClear();
    game.canvas.dispatchEvent(new window.Event("pointermove"));
    runFrame(5100);
    expect(selfInvalidating).toHaveBeenCalledTimes(1);
    expect(render).not.toHaveBeenCalled();
    game.canvas.dispatchEvent(new window.Event("pointerdown"));
    runFrame(5200);
    expect(redrawing).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("retains a paused scene without drawing invalidations and resumes its same canvas", async () => {
    let height = 100;
    const { game, canvas, render, init, mount, resize, notifyResize } = await start(
      vi.fn(),
      { height: () => height },
    );
    Object.defineProperty(mount, "clientWidth", { value: 100 });
    render.mockImplementation(() => {});
    const update = vi.fn((_frame: GameFrame) => game.setAnimating(true));
    game.setUpdate(update);
    runFrame(5000);
    expect(render).toHaveBeenCalledTimes(1);

    game.setPaused(true);
    game.invalidate();
    height = 240;
    notifyResize();
    runFrame(5100);
    expect(frame).toBeNull();
    expect(render).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(resize).not.toHaveBeenCalled();
    await game.afterFrame();

    game.setPaused(false);
    runFrame(5200);
    expect(render).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]?.[0]).toMatchObject({ delta: 0 });
    expect(resize).toHaveBeenCalledWith(100, 240, 1);
    expect(game.canvas).toBe(canvas);
    expect(mount.contains(canvas)).toBe(true);
    expect(init).toHaveBeenCalledTimes(1);
  });

  it("gives a reused renderer the density its surface settled on", async () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
    const { game, render, init, create } = await start(vi.fn(), { resolution: 2 });
    render.mockImplementation(() => {});
    game.setAnimating(true);
    let now = 1000;
    for (let i = 0; i < 400 && game.renderer.resolution === 2; i++) {
      now += 33;
      runFrame(now);
    }
    expect(game.renderer.resolution).toBe(1.5);
    const renderer = game.renderer;
    game.dispose();
    // The parked renderer is first sized at the base density, then at the remembered level.
    const next = await create();
    expect(next.game.renderer).toBe(renderer);
    expect(init).toHaveBeenCalledTimes(1);
    expect(next.game.renderer.resolution).toBe(1.5);
    expect(next.game.visualEffects.shadows).toBe(true);
  });

  it("lowers resolution under sustained slow frames unless the player chose high quality", async () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
    const { game, render } = await start(vi.fn(), { resolution: 2 });
    render.mockImplementation(() => {});
    const resize = resizeRenderer();
    game.setAnimating(true);
    let now = 1000;
    // Thirty frames a second against a sixty-frame request.
    for (let i = 0; i < 400 && game.renderer.resolution === 2; i++) {
      now += 33;
      runFrame(now);
    }
    expect(game.renderer.resolution).toBe(1.5);
    expect(resize).toHaveBeenLastCalledWith(100, 100, 1.5);
    // The next visit to the same surface in this session starts where this one settled.
    const next = await start(vi.fn(), { resolution: 2 });
    expect(next.game.renderer.resolution).toBe(1.5);
    next.game.dispose();
    setRenderQuality("high");
    expect(game.renderer.resolution).toBe(2);
    for (let i = 0; i < 400; i++) {
      now += 33;
      runFrame(now);
    }
    expect(game.renderer.resolution).toBe(2);
  });

  it.each(["high", "low"] as const)(
    "honors %s selected in another tab during renderer initialization",
    async (quality) => {
      Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        value: 2,
      });
      const initialized = deferred();
      const pending = start(vi.fn(), {
        resolution: 2,
        beforeInit: () => initialized.promise,
      });
      const value = JSON.stringify(quality);
      localStorage.setItem("worldRenderQuality", value);
      window.dispatchEvent(
        new window.StorageEvent("storage", {
          key: "worldRenderQuality",
          newValue: value,
        }),
      );
      initialized.resolve();
      const { game, render } = await pending;
      render.mockImplementation(() => {});
      // Explicit settings keep their density even under sustained slow frames.
      for (let i = 0; i < 400; i++) runFrame(1000 + i * 33);
      expect(game.renderer.resolution).toBe(quality === "high" ? 2 : 1);
      expect(game.visualEffects).toMatchObject({
        shadows: true,
        localLights: true,
        weather: true,
      });
    },
  );

  it("switches off effects the player has not chosen and keeps only steps that help", async () => {
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    resizeRenderer();
    game.setAnimating(true);
    let now = 1000;
    // Shadows are this scene's cost; local lights cost nothing measurable.
    for (let i = 0; i < 800; i++) {
      now += game.visualEffects.shadows ? 40 : 25;
      runFrame(now);
    }
    expect(game.visualEffects).toMatchObject({
      shadows: false,
      localLights: true,
      weather: true,
    });
    // Choosing shadows in settings wins and takes no other effect away instead.
    setVisualEffect("shadows", true);
    expect(game.visualEffects).toMatchObject({ shadows: true, localLights: true });
    for (let i = 0; i < 800; i++) {
      now += game.visualEffects.localLights ? 40 : 25;
      runFrame(now);
    }
    expect(game.visualEffects).toMatchObject({ shadows: true, localLights: false });
  });

  it("honors an effect choice through later updates when storage writes fail", async () => {
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    resizeRenderer();
    game.setAnimating(true);
    let now = 1000;
    for (let i = 0; i < 800; i++) {
      now += game.visualEffects.shadows ? 40 : 25;
      runFrame(now);
    }
    expect(game.visualEffects.shadows).toBe(false);
    vi.spyOn(window.Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    setVisualEffect("shadows", true);
    expect(game.visualEffects.shadows).toBe(true);
    setVisualEffect("weather", false);
    setRenderQuality("low");
    setRenderQuality("auto");
    for (let i = 0; i < 800; i++) {
      now += game.visualEffects.localLights ? 40 : 25;
      runFrame(now);
    }
    expect(game.visualEffects).toMatchObject({
      shadows: true,
      localLights: false,
      weather: false,
    });
  });

  it("keeps display density when lowering it does not help and tries effects instead", async () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
    const { game, render } = await start(vi.fn(), { resolution: 2 });
    render.mockImplementation(() => {});
    resizeRenderer();
    game.setAnimating(true);
    let now = 1000;
    for (let i = 0; i < 800; i++) {
      now += game.visualEffects.shadows ? 40 : 15;
      runFrame(now);
    }
    expect(game.renderer.resolution).toBe(2);
    expect(game.visualEffects.shadows).toBe(false);
  });

  it("learns once per session that a display capped at 30 Hz gains nothing from lower quality", async () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
    const first = await start(vi.fn(), { resolution: 2 });
    first.render.mockImplementation(() => {});
    resizeRenderer();
    first.game.setAnimating(true);
    let now = 1000;
    // Every step is tried, undone and kept out of the ladder: the frames never get faster.
    for (let i = 0; i < 1500; i++) {
      now += 1000 / 30;
      runFrame(now);
    }
    expect(first.game.renderer.resolution).toBe(2);
    expect(first.game.visualEffects).toMatchObject({
      shadows: true,
      localLights: true,
      weather: true,
    });
    first.game.dispose();
    const next = await start(vi.fn(), { resolution: 2 });
    next.render.mockImplementation(() => {});
    const resize = resizeRenderer();
    resize.mockClear();
    next.game.setAnimating(true);
    for (let i = 0; i < 1500; i++) {
      now += 1000 / 30;
      runFrame(now);
      expect(next.game.visualEffects.shadows).toBe(true);
    }
    expect(resize).not.toHaveBeenCalled();
  });

  it("applies an effect chosen in another tab while Auto has it off", async () => {
    setVisualEffect("shadows", true);
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    resizeRenderer();
    game.setAnimating(true);
    let now = 1000;
    for (let i = 0; i < 400 && game.visualEffects.localLights; i++) {
      now += game.visualEffects.localLights ? 40 : 25;
      runFrame(now);
    }
    expect(game.visualEffects.localLights).toBe(false);
    // The switch was already stored on, so only its choice marker changes in storage.
    const value = "true";
    localStorage.setItem("worldEffectChoice:localLights", value);
    window.dispatchEvent(
      new window.StorageEvent("storage", {
        key: "worldEffectChoice:localLights",
        newValue: value,
      }),
    );
    expect(game.visualEffects.localLights).toBe(true);
    expect(sessionRenderQuality.get("travel")?.settings).toBe(readVisualSettingsKey());
  });

  it("measures again when another tab changed settings while no scene was mounted", async () => {
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
    sessionRenderQuality.set("travel", {
      level: { resolution: 2, disabled: [] },
      patience: 5,
      resolutionFloor: 2,
      ineffectiveEffects: ["shadows", "localLights", "weather"],
      settings: readVisualSettingsKey(),
    });
    // Another tab turns wind off; this tab only receives the storage event.
    localStorage.setItem("showWorldWind", "false");
    window.dispatchEvent(
      new window.StorageEvent("storage", { key: "showWorldWind", newValue: "false" }),
    );
    const { game, render } = await start(vi.fn(), { resolution: 2 });
    render.mockImplementation(() => {});
    resizeRenderer();
    game.setAnimating(true);
    let now = 1000;
    for (let i = 0; i < 400 && game.renderer.resolution === 2; i++) {
      now += 1000 / 30;
      runFrame(now);
    }
    expect(game.renderer.resolution).toBe(1.5);
  });

  it("sleeps between the frames of a slow scene and wakes on a timer", async () => {
    const { game, render } = await start(vi.fn());
    render.mockImplementation(() => {});
    game.setAnimating(true, 5);
    runFrame(performance.now());
    expect(render).toHaveBeenCalledTimes(1);
    // No refresh is requested until the next frame is due.
    expect(frame).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 260));
    expect(frame).not.toBeNull();
    runFrame(performance.now());
    expect(render).toHaveBeenCalledTimes(2);
    game.setAnimating(true);
    expect(frame).not.toBeNull();
  });
});

describe("shared renderer frame loop", () => {
  it("uses one request for multiple canvases and cancels when the last leaves", () => {
    let callback: FrameRequestCallback = () => {};
    let requests = 0;
    const cancelled: number[] = [];
    const loop = createFrameLoop(
      (next) => {
        callback = next;
        return ++requests;
      },
      (id) => cancelled.push(id),
    );
    const frames: string[] = [];
    const leaveA = loop.subscribe(() => frames.push("a"));
    const leaveB = loop.subscribe(() => frames.push("b"));
    expect(requests).toBe(1);
    callback(16);
    expect(frames).toEqual(["a", "b"]);
    expect(requests).toBe(2);
    leaveA();
    callback(32);
    expect(frames).toEqual(["a", "b", "b"]);
    leaveB();
    expect(cancelled).toEqual([3]);
    leaveB();
    expect(cancelled).toHaveLength(1);
  });
  it("paces frames on whole refreshes of the measured display rate", () => {
    let callback: FrameRequestCallback = () => {};
    const loop = createFrameLoop(
      (next) => {
        callback = next;
        return 1;
      },
      () => {},
    );
    const leave = loop.subscribe(() => {});
    let now = 0;
    // Refreshes per presented frame with a 60 fps target: 60 and 90 Hz present every refresh,
    // 120 and 144 Hz every second one (60 and 72 fps), 240 Hz every fourth.
    for (const [hz, vsyncs] of [
      [60, 1],
      [90, 1],
      [120, 2],
      [144, 2],
      [240, 4],
    ] as const) {
      for (let tick = 0; tick < 30; tick++) {
        now += 1000 / hz;
        callback(now);
      }
      const interval = loop.minimumInterval(60);
      expect(interval).toBeLessThanOrEqual((vsyncs * 1000) / hz);
      expect(interval).toBeGreaterThan(((vsyncs - 1) * 1000) / hz);
    }
    leave();
  });
  it("does not invoke a canvas removed by an earlier subscriber", () => {
    let callback: FrameRequestCallback = () => {};
    const loop = createFrameLoop(
      (next) => {
        callback = next;
        return 1;
      },
      () => {},
    );
    let leaveB = () => {};
    const leaveA = loop.subscribe(() => leaveB());
    let count = 0;
    leaveB = loop.subscribe(() => count++);
    callback(16);
    expect(count).toBe(0);
    leaveA();
  });
});

describe("scene resource leases", () => {
  it("shares loads, protects active resources and evicts least recently released textures", async () => {
    const loaded: string[] = [];
    const unloaded: string[] = [];
    const cache = createLeaseCache({
      load: async (key) => {
        loaded.push(key);
        return 4;
      },
      unload: async (key) => {
        unloaded.push(key);
      },
      bytes: (size) => size,
      idleBudget: 4,
    });
    const a = cache.acquire("a");
    const shared = cache.acquire("a");
    const b = cache.acquire("b");
    await Promise.all([a.resource, shared.resource, b.resource]);
    expect(loaded).toEqual(["a", "b"]);
    a.release();
    b.release();
    expect(unloaded).toEqual([]);
    shared.release();
    shared.release();
    expect(unloaded).toEqual(["b"]);
  });
  it("releases a texture that finishes loading after its scene has gone away", async () => {
    let complete = (_size: number) => {};
    const unloaded: string[] = [];
    const cache = createLeaseCache({
      load: () =>
        new Promise<number>((resolve) => {
          complete = resolve;
        }),
      unload: async (key) => {
        unloaded.push(key);
      },
      bytes: (size) => size,
      idleBudget: 0,
    });
    const lease = cache.acquire("late");
    lease.release();
    await Promise.resolve();
    complete(100);
    await lease.resource;
    expect(unloaded).toEqual(["late"]);
  });
  it("waits for an old unload before reacquiring the same URL", async () => {
    let finishUnload = () => {};
    const events: string[] = [];
    const cache = createLeaseCache({
      load: async (key) => {
        events.push(`load ${key}`);
        return 4;
      },
      unload: () =>
        new Promise<void>((resolve) => {
          finishUnload = resolve;
        }),
      bytes: (size) => size,
      idleBudget: 0,
    });
    const first = cache.acquire("a");
    await first.resource;
    first.release();
    const second = cache.acquire("a");
    await Promise.resolve();
    expect(events).toEqual(["load a"]);
    finishUnload();
    await second.resource;
    expect(events).toEqual(["load a", "load a"]);
  });
});

describe("farm pointer coordinates", () => {
  it("picks every plot after each supported grid expansion", () => {
    for (let count = 1; count <= 25; count++) {
      for (let slot = 0; slot < count; slot++) {
        const { x, y } = farmPlotPosition(slot, count);
        expect(farmPlotAt(x, y, count)).toBe(slot);
      }
    }
  });
  it("rejects gaps, unpurchased slots and coordinates outside the farm", () => {
    const first = farmPlotPosition(0, 6);
    expect(farmPlotAt(first.x + 1, first.y, 6)).toBeNull();
    const empty = farmPlotPosition(9, 6);
    expect(farmPlotAt(empty.x, empty.y, 6)).toBeNull();
    expect(farmPlotAt(-100, -100, 6)).toBeNull();
  });
});
