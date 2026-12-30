import { afterEach, expect, it, vi } from "bun:test";
import * as pixi from "pixi.js";
import { Container, Mesh, Texture } from "pixi.js";
import { bloodrightArt } from "@/libs/bloodrightArt";
import { BLOODRIGHT_PICTURES } from "@/libs/bloodrightLayout";
import { AMBIENT_FRAME_RATE, MAX_FRAME_RATE } from "@/libs/rendering/frameLoop";
import * as shadow from "@/libs/rendering/primitives/shadow";
import type { GameFrame, GameRenderer } from "@/libs/rendering/runtime";
import * as runtime from "@/libs/rendering/runtime";
import { createBloodrightScene } from "@/libs/rendering/scenes/bloodright";

afterEach(() => vi.restoreAllMocks());

const sceneOptions = () => ({
  mount: document.createElement("div"),
  signal: new AbortController().signal,
  onError: vi.fn(),
  frame: BLOODRIGHT_PICTURES.tall,
  art: bloodrightArt("example"),
  optionIds: ["a", "b", "c", "d", "e"],
  active: ["a", "b", "c", "d"],
});

it("falls back before allocating a renderer without highp fragment support", async () => {
  vi.spyOn(pixi, "getMaxFragmentPrecision").mockReturnValue("mediump");
  const createRenderer = vi
    .spyOn(runtime, "createGameRenderer")
    .mockRejectedValue(new Error("Unexpected renderer"));
  await expect(createBloodrightScene(sceneOptions())).rejects.toThrow("highp");
  expect(createRenderer).not.toHaveBeenCalled();
});

it("animates first-frame activations and finishes interrupted ones on still frames", async () => {
  vi.spyOn(pixi, "getMaxFragmentPrecision").mockReturnValue("highp");
  const stage = new Container();
  const render = vi.fn();
  const setAnimating = vi.fn();
  const invalidate = vi.fn();
  let update: (frame: GameFrame) => void = () => {};
  let dispose = () => {};
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(shadow, "createGlowTexture").mockReturnValue(new Texture());
  vi.spyOn(runtime, "createGameRenderer").mockResolvedValue({
    stage,
    renderer: { render },
    assets: { texture: async () => Texture.WHITE },
    visualEffects: { spriteAnimations: true },
    isDisposed: () => false,
    setResize: vi.fn(),
    setAnimating,
    invalidate,
    setUpdate: (callback: typeof update) => {
      update = callback;
    },
    own: (cleanup: () => void) => {
      dispose = cleanup;
    },
    dispose: () => dispose(),
  } as unknown as GameRenderer);
  const scene = await createBloodrightScene(sceneOptions());
  try {
    expect(setAnimating).toHaveBeenCalledWith(false);
    expect(invalidate).toHaveBeenCalledTimes(1);
    const emblem = stage.children[0]?.children.find(
      (child) => child instanceof Mesh && child.shader?.resources.emblem,
    ) as Mesh;
    const levels = emblem.shader!.resources.emblem.uniforms.uStages as Float32Array;
    const frame = (now: number, reducedMotion: boolean) =>
      update({ now, delta: 0, reducedMotion });
    // A fifth activation can reach the scene while its artwork loads.
    scene.setActive(["a", "b", "c", "d", "e"]);
    frame(8000, false);
    expect(levels[3 * 4]).toBe(1);
    expect(levels[4 * 4]).toBe(0);
    frame(9200, false);
    const full = emblem.shader!.resources.emblem.uniforms.uFull;
    expect(full).toBeGreaterThan(0);
    expect(full).toBeLessThan(1);
    scene.setActive([]);
    frame(9900, true);
    // The empty ring redraws on context restore and waits for interaction.
    render.mockClear();
    frame(10000, false);
    expect(render).toHaveBeenCalledTimes(1);
    expect(setAnimating.mock.calls.at(-1)?.[0]).toBe(false);
    invalidate.mockClear();
    scene.setPreview("a");
    expect(invalidate).toHaveBeenCalledTimes(1);
    frame(10010, false);
    expect(setAnimating).toHaveBeenLastCalledWith(true, MAX_FRAME_RATE);
    frame(10420, false);
    expect(setAnimating).toHaveBeenLastCalledWith(true, AMBIENT_FRAME_RATE);
    scene.setPreview(null);
    frame(10430, false);
    frame(10900, false);
    expect(setAnimating.mock.calls.at(-1)?.[0]).toBe(false);
    invalidate.mockClear();
    scene.setActive(["a"]);
    expect(invalidate).toHaveBeenCalledTimes(1);
    frame(11000, false);
    expect(setAnimating).toHaveBeenLastCalledWith(true, MAX_FRAME_RATE);
    expect(levels[0]).toBe(0);
    frame(11200, true);
    expect(levels[0]).toBe(1);
    expect(setAnimating.mock.calls.at(-1)?.[0]).toBe(false);
    // A context restore invalidates the frame without changing the active options.
    render.mockClear();
    frame(11210, true);
    expect(render).toHaveBeenCalledTimes(1);
    frame(11220, false);
    expect(levels[0]).toBe(1);

    // The final refund can interrupt a burst. A throttled frame advances little
    // particle time even when the entire fade has elapsed on the scene clock.
    scene.setActive(["a", "b", "c", "d", "e"]);
    frame(12000, false);
    frame(13200, false);
    const sparks = stage.children[0]?.children.find(
      (child) => child.label === "bloodright-sparks",
    );
    expect(sparks?.children.some((sprite) => sprite.visible)).toBe(true);
    scene.setActive([]);
    frame(13300, false);
    frame(13600, false);
    expect(setAnimating).toHaveBeenLastCalledWith(true, MAX_FRAME_RATE);
    expect(levels[0]).toBeGreaterThan(0);
    frame(14700, false);
    expect(setAnimating.mock.calls.at(-1)?.[0]).toBe(false);
    expect(levels[0]).toBe(0);
    expect(sparks?.children.some((sprite) => sprite.visible)).toBe(false);

    // Refunding one settled branch needs only the fade before ambient rendering resumes.
    scene.setActive(["a", "b", "c", "d"]);
    frame(15000, true);
    scene.setActive(["a", "b", "c"]);
    frame(16000, false);
    frame(16300, false);
    expect(setAnimating).toHaveBeenLastCalledWith(true, MAX_FRAME_RATE);
    expect(levels[3 * 4]).toBeGreaterThan(0);
    frame(17400, false);
    expect(levels[3 * 4]).toBe(0);
    expect(setAnimating).toHaveBeenLastCalledWith(true, AMBIENT_FRAME_RATE);
    render.mockClear();
    frame(17450, false);
    expect(render).not.toHaveBeenCalled();
  } finally {
    scene.dispose();
    stage.destroy({ children: true });
  }
});
