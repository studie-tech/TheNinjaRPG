import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { Sprite, WebGLRenderer } from "pixi.js";
import * as framing from "@/libs/characterSprites/previewFraming";
import { isGameSceneVisible } from "@/libs/gameSceneVisibility";
import * as character from "@/libs/rendering/primitives/character";
import { destroyParkedRenderer } from "@/libs/rendering/rendererPool";
import { createGameRenderer } from "@/libs/rendering/runtime";
import { createHomeFigureScene } from "@/libs/rendering/scenes/homeFigure";
import { swapProperty } from "../../setup/browserGlobals";

/** Tells the newest scene whether its mount is in view. */
let show: (isIntersecting: boolean) => void = () => undefined;
let init: { mock: { calls: unknown[] } };
/** Draws the next picture. */
let draw: (now: number) => void = () => undefined;
const renderActor = vi.fn((_frame: { reducedMotion: boolean }) => true);
const onError = vi.fn();
const games: { dispose: () => void }[] = [];
let restores: (() => void)[] = [];

beforeEach(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  restores = Object.entries({
    IntersectionObserver: class extends Observer {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        super();
        show = (isIntersecting) => callback([{ isIntersecting }]);
      }
    },
    ResizeObserver: Observer,
    requestAnimationFrame: (callback: typeof draw): number => {
      draw = callback;
      return 1;
    },
    cancelAnimationFrame: (): void => undefined,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    // jsdom's canvas listeners only accept jsdom's own signals.
    AbortController: window.AbortController,
  }).map(([key, value]) => swapProperty(globalThis, key, value));
  // Only what the runtime reads after initialization; a real GL context is unavailable here.
  init = vi.spyOn(WebGLRenderer.prototype, "init").mockImplementation(async function (
    this: WebGLRenderer,
  ) {
    for (const [key, value] of Object.entries({
      canvas: document.createElement("canvas"),
      gl: { isContextLost: () => false },
      context: { isLost: false },
      width: 100,
      height: 100,
      resolution: 1,
      background: { color: 0, alpha: 0 },
    }))
      Object.defineProperty(this, key, { configurable: true, value });
    const { config, renderPipes } = this as unknown as {
      config: { renderPipes: { name: string }[] };
      renderPipes: Record<string, unknown>;
    };
    for (const { name } of config.renderPipes) renderPipes[name] = {};
  });
  for (const method of ["destroy", "resize", "render"] as const)
    vi.spyOn(WebGLRenderer.prototype, method).mockImplementation(() => undefined);
  vi.spyOn(character, "createLayeredCharacter").mockResolvedValue({
    sprite: new Sprite(),
    render: renderActor,
  } as never);
  vi.spyOn(framing, "characterPreviewFraming").mockReturnValue({
    x: 0,
    y: 0,
    scale: 1,
  } as never);
});
afterEach(() => {
  for (const game of games.splice(0)) game.dispose();
  destroyParkedRenderer();
  vi.restoreAllMocks();
  localStorage.clear();
  for (const restore of restores) restore();
});

/** The figure at home, its mount in view. */
const showFigure = async () => {
  games.push(
    await createHomeFigureScene({
      mount: document.createElement("div"),
      signal: new window.AbortController().signal,
      onError,
      appearance: {} as never,
      catalog: Promise.resolve({} as never),
    }),
  );
  show(true);
};
const openFarm = async () => {
  const farm = await createGameRenderer({
    surface: "farm",
    mount: document.createElement("div"),
    signal: new window.AbortController().signal,
    height: () => 100,
    onError,
  });
  show(true);
  return farm;
};

it.each([true, false])(
  "moves its figure only with sprite animations on: %p",
  async (isOn) => {
    localStorage.setItem("showGameAnimations", String(isOn));
    await showFigure();
    draw(100);
    expect(renderActor.mock.lastCall![0].reducedMotion).toBe(!isOn);
  },
);

it("leaves the page's decoration running around it", async () => {
  await showFigure();
  expect(isGameSceneVisible()).toBe(false);
});

it("lets the farm's window reuse its renderer while it stands behind it", async () => {
  await showFigure();
  (await openFarm()).dispose();
  const built = init.mock.calls.length;
  games.push(await openFarm());
  expect(init.mock.calls.length).toBe(built);
  expect(isGameSceneVisible()).toBe(true);
});
