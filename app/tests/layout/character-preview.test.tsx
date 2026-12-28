import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { Container } from "pixi.js";
import * as characterHooks from "@/hooks/characterSprites";
import { CharacterPreview } from "@/layout/CharacterPreview";
import * as previewAssets from "@/libs/characterSprites/previewAssets";
import type { LayeredCharacter } from "@/libs/rendering/primitives/character";
import * as character from "@/libs/rendering/primitives/character";
import type { GameFrame, GameRenderer } from "@/libs/rendering/runtime";
import * as runtime from "@/libs/rendering/runtime";
import { CHARACTER_PREVIEW_SETTLE_MS } from "@/libs/rendering/scenes/characterPreview";
import * as telemetry from "@/libs/rendering/telemetry";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";
import { defaultSpriteWardrobe } from "@/validators/spriteWardrobe";
import { characterCatalog } from "../setup/characterSprites";
import { deferred } from "../setup/deferred";

const draw = vi.fn(
  (..._input: Parameters<LayeredCharacter["render"]>): boolean => true,
);
const visualEffects = { ...DEFAULT_VISUAL_EFFECTS };
const disposals: ReturnType<typeof vi.fn>[] = [];
const loadCatalog = async () => characterCatalog;

let update: (frame: GameFrame) => boolean | undefined;
let createActor: Mock<typeof character.createLayeredCharacter>;
let invalidate: ReturnType<typeof vi.fn>;
let setAnimating: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.assign(visualEffects, DEFAULT_VISUAL_EFFECTS);
  vi.spyOn(characterHooks, "useCharacterCatalogLoader").mockReturnValue(loadCatalog);
  vi.spyOn(previewAssets, "loadCharacterPreviewCatalog").mockImplementation(
    async (base) => base,
  );
  vi.spyOn(telemetry, "reportRendererFailure").mockImplementation(() => {});
  draw.mockClear();
  draw.mockImplementation(() => true);
  disposals.length = 0;
  invalidate = vi.fn();
  setAnimating = vi.fn();
  vi.spyOn(runtime, "createGameRenderer").mockImplementation(async ({ mount }) => {
    const canvas = document.createElement("canvas");
    mount.appendChild(canvas);
    const stage = new Container();
    const cleanups = new Set<() => void>();
    let disposed = false;
    const dispose = vi.fn(() => {
      disposed = true;
      for (const cleanup of cleanups) cleanup();
      canvas.remove();
      if (!stage.destroyed) stage.destroy({ children: true });
    });
    disposals.push(dispose);
    return {
      canvas,
      stage,
      visualEffects,
      dispose,
      invalidate,
      setAnimating,
      characterCatalog,
      isDisposed: () => disposed,
      own: (cleanup: () => void) => cleanups.add(cleanup),
      disown: (cleanup: () => void) => cleanups.delete(cleanup),
      setUpdate: (callback: typeof update) => {
        update = callback;
      },
    } as unknown as GameRenderer;
  });
  createActor = vi
    .spyOn(character, "createLayeredCharacter")
    .mockImplementation(async () => ({
      sprite: new Container(),
      render: draw,
      durations: {},
      hasHeadgear: false,
      readyFor: () => true,
      subscribeLayers: () => () => {},
      layers: [],
    }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const rotateButton = (view: ReturnType<typeof render>) =>
  view.getByRole("button", { name: "Rotate character preview" }) as HTMLButtonElement;

describe("character preview", () => {
  it("settles a lost renderer and retries it without blocking character editing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const view = render(<CharacterPreview user={{}} allowHeadZoom />);
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    expect(
      (view.getByRole("button", { name: "Face" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    const create = runtime.createGameRenderer as Mock<
      typeof runtime.createGameRenderer
    >;
    create.mock.calls[0]![0].onError(new Error("WebGL context was not restored"));
    const retry = await view.findByRole("button", { name: "Retry preview" });
    expect(view.getByRole("status").textContent).toBe(
      "Character preview unavailable. You can continue editing.",
    );
    expect(view.getByRole("img").getAttribute("aria-busy")).toBe("false");
    expect(view.queryByRole("button", { name: "Face" })).toBeNull();
    expect(view.queryByRole("button", { name: "Rotate character preview" })).toBeNull();
    expect(disposals[0]).toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    expect(create).toHaveBeenCalledTimes(2);
    expect(view.queryByRole("button", { name: "Retry preview" })).toBeNull();
    expect(view.getByRole("status").textContent).toBe("Your ninja");
    expect(
      (view.getByRole("button", { name: "Face" }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it("uses the detailed compositor and recovers the gameplay figure if a detailed texture fails", async () => {
    vi.spyOn(previewAssets, "loadCharacterPreviewCatalog").mockResolvedValue({
      ...characterCatalog,
    });
    createActor.mockRejectedValueOnce(new Error("Detailed image unavailable"));
    const view = render(<CharacterPreview user={{}} />);
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    expect(
      (runtime.createGameRenderer as Mock<typeof runtime.createGameRenderer>).mock
        .calls[0]?.[0],
    ).toMatchObject({ characterResolution: "preview" });
    expect(createActor).toHaveBeenCalledTimes(2);
    expect(createActor.mock.lastCall?.[0].characterCatalog).toBe(characterCatalog);
    expect(view.getByRole("status").textContent).toBe("Your ninja");
  });

  it("freezes preview sprites without mutating the source frame or rebuilding the renderer", async () => {
    const view = render(<CharacterPreview user={{}} />);
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    // A new appearance holds the figure still until edits pause.
    await new Promise((resolve) =>
      setTimeout(resolve, CHARACTER_PREVIEW_SETTLE_MS + 50),
    );
    const frame = { now: 1000, delta: 0.1, reducedMotion: false };
    visualEffects.spriteAnimations = false;
    update(frame);
    expect(draw.mock.lastCall?.[0]).toEqual({ ...frame, reducedMotion: true });
    expect(frame.reducedMotion).toBe(false);
    // A frozen figure renders only when invalidated.
    expect(setAnimating).toHaveBeenLastCalledWith(false);
    visualEffects.spriteAnimations = true;
    update(frame);
    expect(draw.mock.lastCall?.[0]).toBe(frame);
    expect(setAnimating).toHaveBeenLastCalledWith(true);
    expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
  });

  it("skips presenting frames whose pose did not change", async () => {
    const view = render(<CharacterPreview user={{}} />);
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    draw.mockImplementation(() => false);
    expect(update({ now: 100, delta: 0.016, reducedMotion: false })).toBe(false);
    draw.mockImplementation(() => true);
    expect(update({ now: 300, delta: 0.016, reducedMotion: false })).toBe(true);
  });

  it("holds its facing over time and turns through six hex views without reloading or submitting a form", async () => {
    const submit = vi.fn();
    const view = render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <CharacterPreview user={{}} />
      </form>,
    );
    const button = rotateButton(view);
    expect(button.disabled).toBe(true);
    await waitFor(() => expect(button.disabled).toBe(false));

    update({ now: 100, delta: 0, reducedMotion: false });
    expect(draw.mock.lastCall?.[2]).toBe(2);
    update({ now: 10000, delta: 0.1, reducedMotion: false });
    expect(draw.mock.lastCall?.[2]).toBe(2);
    for (const direction of [3, 5, 0, 4, 1, 2] as const) {
      invalidate.mockClear();
      fireEvent.click(button);
      // A turn presents even when the figure is otherwise frozen.
      expect(invalidate).toHaveBeenCalled();
      update({ now: 11000, delta: 0.1, reducedMotion: true });
      expect(draw.mock.lastCall?.[2]).toBe(direction);
    }
    expect(submit).not.toHaveBeenCalled();
    expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
    expect(character.createLayeredCharacter).toHaveBeenCalledTimes(1);
  });

  it("keeps one renderer and the inspected facing across appearance changes", async () => {
    const view = render(<CharacterPreview user={{ gender: "Female" }} />);
    const button = rotateButton(view);
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(createActor.mock.lastCall?.[1].body).toBe("female");
    fireEvent.click(button);
    update({ now: 100, delta: 0, reducedMotion: false });
    expect(draw.mock.lastCall?.[2]).toBe(3);

    view.rerender(
      <CharacterPreview
        user={{
          gender: "Male",
          spriteWardrobe: {
            ...defaultSpriteWardrobe,
            accessories: { ...defaultSpriteWardrobe.accessories, glasses: true },
          },
        }}
      />,
    );
    await waitFor(() =>
      expect(character.createLayeredCharacter).toHaveBeenCalledTimes(2),
    );
    expect(createActor.mock.lastCall?.[1].body).toBe("male");
    // The previous figure keeps the preview usable while the next one loads.
    expect(view.getByRole("status").textContent).toBe("Your ninja");
    await waitFor(() => {
      update({ now: 20000, delta: 0, reducedMotion: false });
      expect(draw.mock.lastCall?.[2]).toBe(3);
    });
    expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
    expect(disposals[0]).not.toHaveBeenCalled();
    view.unmount();
    expect(disposals[0]).toHaveBeenCalledTimes(1);
  });

  it("shows only the latest appearance when an earlier one finishes loading last", async () => {
    let finishFirst = () => {};
    const first = { sprite: new Container(), render: vi.fn(() => true) };
    const second = { sprite: new Container(), render: vi.fn(() => true) };
    createActor
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = () =>
              resolve({
                ...first,
                durations: {},
                hasHeadgear: false,
                layers: [],
                readyFor: () => true,
                subscribeLayers: () => () => {},
              });
          }),
      )
      .mockImplementationOnce(async () => ({
        ...second,
        durations: {},
        hasHeadgear: false,
        readyFor: () => true,
        subscribeLayers: () => () => {},
        layers: [],
      }));
    const view = render(<CharacterPreview user={{}} />);
    await waitFor(() =>
      expect(character.createLayeredCharacter).toHaveBeenCalledTimes(1),
    );
    view.rerender(
      <CharacterPreview
        user={{
          spriteWardrobe: {
            ...defaultSpriteWardrobe,
            accessories: { ...defaultSpriteWardrobe.accessories, glasses: true },
          },
        }}
      />,
    );
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    finishFirst();
    await Promise.resolve();
    update({ now: 100, delta: 0, reducedMotion: false });
    expect(second.render).toHaveBeenCalled();
    expect(first.render).not.toHaveBeenCalled();
    expect(first.sprite.parent).toBeNull();
    expect(second.sprite.parent).not.toBeNull();
  });

  it("leaves a failed preview recoverable through the surrounding form without rotation", async () => {
    createActor.mockRejectedValueOnce(new Error("Atlas unavailable"));
    const view = render(<CharacterPreview user={{}} />);
    await waitFor(() =>
      expect(view.getByRole("status").textContent).toContain(
        "You can continue editing",
      ),
    );
    expect(view.queryByRole("button", { name: "Rotate character preview" })).toBeNull();
    expect(telemetry.reportRendererFailure).toHaveBeenCalledTimes(1);
    expect(view.getByRole("img").getAttribute("aria-busy")).toBe("false");
    // The renderer stays for the next appearance, which recovers the preview.
    expect(disposals[0]).not.toHaveBeenCalled();
    view.rerender(
      <CharacterPreview
        user={{
          spriteWardrobe: {
            ...defaultSpriteWardrobe,
            accessories: { ...defaultSpriteWardrobe.accessories, glasses: true },
          },
        }}
      />,
    );
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    expect(view.getByRole("status").textContent).toBe("Your ninja");
  });

  it("retries failed catalog loading after an appearance edit without rebuilding the renderer", async () => {
    const load = vi
      .fn(loadCatalog)
      .mockRejectedValueOnce(new Error("Catalog unavailable"));
    vi.spyOn(characterHooks, "useCharacterCatalogLoader").mockReturnValue(load);
    const view = render(<CharacterPreview user={{}} />);
    await waitFor(() =>
      expect(view.getByRole("status").textContent).toContain(
        "You can continue editing",
      ),
    );
    expect(view.queryByRole("button", { name: "Rotate character preview" })).toBeNull();
    view.rerender(
      <CharacterPreview
        user={{
          spriteWardrobe: {
            ...defaultSpriteWardrobe,
            accessories: { ...defaultSpriteWardrobe.accessories, glasses: true },
          },
        }}
      />,
    );
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    expect(load).toHaveBeenCalledTimes(2);
    expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
    expect(disposals[0]).not.toHaveBeenCalled();
  });

  it("ignores a catalog that finishes loading for an obsolete appearance", async () => {
    const held = deferred<typeof characterCatalog>();
    const load = vi.fn(loadCatalog).mockImplementationOnce(() => held.promise);
    vi.spyOn(characterHooks, "useCharacterCatalogLoader").mockReturnValue(load);
    const view = render(<CharacterPreview user={{ gender: "Male" }} />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    view.rerender(<CharacterPreview user={{ gender: "Female" }} />);
    await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
    held.resolve(characterCatalog);
    await Promise.resolve();
    expect(createActor).toHaveBeenCalledTimes(1);
    expect(createActor.mock.lastCall?.[1].body).toBe("female");
  });
});

it("scrubs an exact shared pose without rebuilding the renderer or loading detailed art for gameplay comparisons", async () => {
  const view = render(
    <CharacterPreview
      user={{}}
      animation="slash"
      resolution="gameplay"
      inspection={{ direction: 5, playing: false, frame: 2 }}
    />,
  );
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  expect(previewAssets.loadCharacterPreviewCatalog).not.toHaveBeenCalled();
  update({ now: 10000, delta: 0.016, reducedMotion: true });
  expect(draw.mock.lastCall?.[1]).toBe("slash");
  expect(draw.mock.lastCall?.[2]).toBe(5);
  expect(draw.mock.lastCall?.[0].reducedMotion).toBe(false);
  const elapsed = draw.mock.lastCall?.[5] ?? -1;
  expect(elapsed).toBeGreaterThan(0);
  view.rerender(
    <CharacterPreview
      user={{}}
      animation="slash"
      resolution="gameplay"
      inspection={{ direction: 5, playing: false, frame: 3 }}
    />,
  );
  update({ now: 10001, delta: 0.016, reducedMotion: true });
  expect(draw.mock.lastCall?.[5]).toBe(elapsed * 1.5);
  expect(createActor).toHaveBeenCalledTimes(1);
  expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
  expect(setAnimating).toHaveBeenLastCalledWith(false);
});

it("retries an unavailable appearance on the existing renderer", async () => {
  createActor.mockRejectedValueOnce(new Error("Atlas unavailable"));
  const view = render(<CharacterPreview user={{}} resolution="gameplay" />);
  const retry = await view.findByRole("button", { name: "Retry preview" });
  fireEvent.click(retry);
  await waitFor(() => expect(rotateButton(view).disabled).toBe(false));
  expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
  expect(view.getByRole("status").textContent).toBe("Your ninja");
});

it("holds the inspected frame when sprite animation is disabled", async () => {
  const view = render(
    <CharacterPreview
      user={{}}
      animation="slash"
      resolution="gameplay"
      inspection={{ direction: 3, playing: true, frame: 2, origin: 100 }}
    />,
  );
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  visualEffects.spriteAnimations = false;
  update({ now: 1000, delta: 0.016, reducedMotion: false });
  const held = draw.mock.lastCall?.[5];
  expect(held).toBeGreaterThan(0);
  update({ now: 1300, delta: 0.016, reducedMotion: false });
  expect(draw.mock.lastCall?.[5]).toBe(held);
  expect(setAnimating).toHaveBeenLastCalledWith(false);
  visualEffects.spriteAnimations = true;
  update({ now: 1400, delta: 0.016, reducedMotion: false });
  expect(setAnimating).toHaveBeenLastCalledWith(true);
  expect(createActor).toHaveBeenCalledTimes(1);
});

describe("bare character preview", () => {
  const renderBare = async () => {
    const view = render(<CharacterPreview user={{}} bare="large" className="w-20" />);
    const button = view.getByRole("button", {
      name: "Turn character",
    }) as HTMLButtonElement;
    await waitFor(() => expect(button.disabled).toBe(false));
    const facing = () => {
      update({ now: 100, delta: 0, reducedMotion: true });
      return draw.mock.lastCall?.[2];
    };
    return { view, button, facing, figure: view.getByRole("img").parentElement! };
  };

  it("turns with its button and the arrow keys, both ways", async () => {
    const { button, facing } = await renderBare();
    expect(facing()).toBe(2);
    fireEvent.click(button);
    const next = facing();
    expect(next).not.toBe(2);
    fireEvent.keyDown(button, { key: "ArrowRight" });
    const further = facing();
    fireEvent.keyDown(button, { key: "ArrowLeft" });
    expect(facing()).not.toBe(further);
    fireEvent.keyDown(button, { key: "ArrowUp" });
    fireEvent.keyDown(button, { key: "ArrowRight" });
    expect(facing()).toBe(further);
    // Touch devices keep it for keyboards and screen readers only.
    expect(button.className).toContain("not-any-pointer-fine:sr-only");
  });

  it("turns one facing per step of a sideways drag and stops with it", async () => {
    const { figure, facing } = await renderBare();
    const pointer = (type: "Down" | "Move" | "Up", clientX: number) =>
      fireEvent[`pointer${type}`](figure, { pointerId: 1, button: 0, clientX });
    expect(figure.className).toContain("touch-pan-y");
    pointer("Move", 100);
    expect(facing()).toBe(2);
    pointer("Down", 100);
    pointer("Move", 110);
    expect(facing()).toBe(2);
    pointer("Move", 125);
    const turned = facing();
    expect(turned).not.toBe(2);
    // Back over the same way turns back.
    pointer("Move", 98);
    expect(facing()).toBe(2);
    // Six steps are a full turn.
    pointer("Move", 98 + 6 * 24 + 5);
    expect(facing()).toBe(2);
    pointer("Up", 250);
    pointer("Move", 400);
    expect(facing()).toBe(2);
  });

  it("accepts a new drag after the first pointer loses capture", async () => {
    const { figure, facing } = await renderBare();
    const initial = facing();
    fireEvent.pointerDown(figure, { pointerId: 1, button: 0, clientX: 100 });
    fireEvent.lostPointerCapture(figure, { pointerId: 1 });
    fireEvent.pointerMove(figure, { pointerId: 1, clientX: 125 });
    expect(facing()).toBe(initial);
    fireEvent.pointerDown(figure, { pointerId: 2, button: 0, clientX: 200 });
    fireEvent.pointerMove(figure, { pointerId: 2, clientX: 225 });
    expect(facing()).not.toBe(initial);
  });
});
