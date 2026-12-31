import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as modelHooks from "@/hooks/characterModels";
import { CharacterPreview } from "@/layout/CharacterPreview";
import * as telemetry from "@/libs/rendering/telemetry";
import * as modelScene from "@/libs/rendering/world3d/characterPreview";
import { deferred } from "../setup/deferred";

const controller = () => ({
  dispose: vi.fn(),
  show: vi.fn(
    async (
      ..._args: Parameters<
        Awaited<ReturnType<typeof modelScene.createCharacterModelPreviewScene>>["show"]
      >
    ) => ({ duration: 1.6 }),
  ),
  rotate: vi.fn(),
  setInspection: vi.fn(),
});
let scene: ReturnType<typeof controller>;
beforeEach(() => {
  scene = controller();
  vi.spyOn(modelHooks, "useCharacterModelSources").mockReturnValue(async () => ({}));
  vi.spyOn(modelScene, "createCharacterModelPreviewScene").mockImplementation(
    async ({ mount }) => {
      mount.appendChild(document.createElement("canvas"));
      return scene;
    },
  );
  vi.spyOn(telemetry, "reportRendererFailure").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("keeps a model renderer through gender, face-focus and facing edits without a sprite catalog", async () => {
  const view = render(<CharacterPreview user={{ gender: "Male" }} allowHeadZoom />);
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  expect(scene.show.mock.calls[0]?.[0]).toMatchObject({ body: "male" });
  expect(scene.show.mock.calls[0]?.[2]).toBe("body");
  fireEvent.click(view.getByRole("button", { name: "Rotate character preview" }));
  expect(scene.rotate).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getByRole("button", { name: "Face" }));
  await waitFor(() => expect(scene.show.mock.lastCall?.[2]).toBe("head"));
  view.rerender(<CharacterPreview user={{ gender: "Female" }} allowHeadZoom />);
  await waitFor(() =>
    expect(scene.show.mock.lastCall?.[0]).toMatchObject({ body: "female" }),
  );
  expect(modelScene.createCharacterModelPreviewScene).toHaveBeenCalledTimes(1);
  expect(scene.dispose).not.toHaveBeenCalled();
  view.unmount();
  expect(scene.dispose).toHaveBeenCalledTimes(1);
});

it("retains usable form controls and retries an unavailable model on the same renderer", async () => {
  const load = vi.fn(async (_refresh?: boolean) => ({}));
  vi.spyOn(modelHooks, "useCharacterModelSources").mockReturnValue(load);
  vi.spyOn(modelScene, "createCharacterModelPreviewScene").mockImplementation(
    async ({ sources }) => {
      scene.show.mockImplementation(async () => {
        await sources!();
        if (load.mock.calls.length === 1) throw new Error("Model unavailable");
        return { duration: 1.6 };
      });
      return scene;
    },
  );
  const view = render(<CharacterPreview user={{}} allowHeadZoom />);
  const retry = await view.findByRole("button", { name: "Retry preview" });
  expect(view.getByRole("img").getAttribute("aria-busy")).toBe("false");
  expect(view.queryByRole("button", { name: "Rotate character preview" })).toBeNull();
  expect(view.queryByRole("button", { name: "Face" })).toBeNull();
  expect(view.getByRole("status").textContent).toContain("You can continue editing");
  fireEvent.click(retry);
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  expect(scene.show).toHaveBeenCalledTimes(2);
  expect(load.mock.calls).toEqual([[false], [true]]);
  fireEvent.click(view.getByRole("button", { name: "Face" }));
  await waitFor(() => expect(load.mock.calls).toEqual([[false], [true], [false]]));
  expect(modelScene.createCharacterModelPreviewScene).toHaveBeenCalledTimes(1);
});

it("rebuilds a failed renderer on retry and restores preview controls", async () => {
  const view = render(<CharacterPreview user={{}} allowHeadZoom />);
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  const failedScene = scene;
  const failure = new Error("Graphics context lost");
  const factory = vi.spyOn(modelScene, "createCharacterModelPreviewScene");
  act(() => factory.mock.calls[0]?.[0].onError(failure));
  const retry = await view.findByRole("button", { name: "Retry preview" });
  expect(failedScene.dispose).toHaveBeenCalledTimes(1);
  expect(view.getByRole("img").getAttribute("aria-busy")).toBe("false");
  expect(view.queryByRole("button", { name: "Face" })).toBeNull();
  expect(view.queryByRole("button", { name: "Rotate character preview" })).toBeNull();
  scene = controller();
  const replacement = deferred<{ duration: number }>();
  scene.show.mockImplementationOnce(() => replacement.promise);
  fireEvent.click(retry);
  await waitFor(() => expect(scene.show).toHaveBeenCalledTimes(1));
  expect(view.getByRole("img").getAttribute("aria-busy")).toBe("true");
  expect(view.getByRole("status").textContent).toBe("Loading character preview…");
  expect(
    view
      .getByRole("button", { name: "Rotate character preview" })
      .hasAttribute("disabled"),
  ).toBe(true);
  await act(async () => replacement.resolve({ duration: 1.6 }));
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  expect(factory).toHaveBeenCalledTimes(2);
  expect(scene.show).toHaveBeenCalledTimes(1);
  expect(view.getByRole("button", { name: "Face" })).toBeDefined();
  fireEvent.click(view.getByRole("button", { name: "Rotate character preview" }));
  expect(scene.rotate).toHaveBeenCalledTimes(1);
});

it("keeps renderer callbacks live without reloading the current model", async () => {
  const duration = vi.fn();
  const view = render(<CharacterPreview user={{}} onAnimationDuration={duration} />);
  await waitFor(() => expect(duration).toHaveBeenCalledWith(1.6));
  view.rerender(<CharacterPreview user={{}} onAnimationDuration={() => {}} />);
  expect(scene.show).toHaveBeenCalledTimes(1);
  expect(modelScene.createCharacterModelPreviewScene).toHaveBeenCalledTimes(1);
});

it("does not replace the current model's readiness with a superseded appearance failure", async () => {
  const first = deferred<{ duration: number }>();
  scene.show.mockImplementationOnce(() => first.promise);
  const view = render(<CharacterPreview user={{ gender: "Male" }} />);
  await waitFor(() => expect(scene.show).toHaveBeenCalledTimes(1));
  view.rerender(<CharacterPreview user={{ gender: "Female" }} />);
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  first.reject(new Error("Obsolete model unavailable"));
  await Promise.resolve();
  expect(view.getByRole("status").textContent).toBe("Your ninja");
  expect(view.queryByRole("button", { name: "Retry preview" })).toBeNull();
  expect(telemetry.reportRendererFailure).not.toHaveBeenCalled();
});

it("rotates inside an editor form without submitting or rebuilding the preview", async () => {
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
  const button = view.getByRole("button", { name: "Rotate character preview" });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  for (let turn = 0; turn < 6; turn++) fireEvent.click(button);
  expect(scene.rotate).toHaveBeenCalledTimes(6);
  expect(submit).not.toHaveBeenCalled();
  expect(modelScene.createCharacterModelPreviewScene).toHaveBeenCalledTimes(1);
});
it("keeps inspection changes on the current renderer without reloading geometry", async () => {
  const view = render(
    <CharacterPreview
      user={{}}
      animation="slash"
      inspection={{ direction: 5, playing: false, time: 0.16 }}
    />,
  );
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  view.rerender(
    <CharacterPreview
      user={{}}
      animation="slash"
      inspection={{ direction: 3, playing: false, time: 0.24 }}
    />,
  );
  expect(scene.show).toHaveBeenCalledTimes(1);
  expect(scene.setInspection).toHaveBeenLastCalledWith({
    direction: 3,
    playing: false,
    time: 0.24,
  });
});

it("turns the inventory character with the button, arrow keys and sideways drags", async () => {
  const view = render(<CharacterPreview user={{}} bare="large" />);
  const button = view.getByRole("button", { name: "Turn character" });
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
  expect(button.className).toContain("not-any-pointer-fine:sr-only");
  fireEvent.click(button);
  fireEvent.keyDown(button, { key: "ArrowRight" });
  fireEvent.keyDown(button, { key: "ArrowLeft" });
  fireEvent.keyDown(button, { key: "ArrowUp" });
  expect(scene.rotate.mock.calls).toEqual([[1], [1], [-1]]);
  scene.rotate.mockClear();

  const figure = view.getByRole("img").parentElement!;
  const pointer = (type: "Down" | "Move" | "Up", clientX: number, pointerId = 1) =>
    fireEvent[`pointer${type}`](figure, { pointerId, button: 0, clientX });
  expect(figure.className).toContain("touch-pan-y");
  pointer("Move", 100);
  pointer("Down", 100);
  pointer("Move", 110);
  expect(scene.rotate).not.toHaveBeenCalled();
  pointer("Move", 125);
  pointer("Move", 98);
  pointer("Move", 250);
  pointer("Up", 250);
  pointer("Move", 400);
  expect(scene.rotate.mock.calls).toEqual([[1], [-1], [6]]);
  scene.rotate.mockClear();

  pointer("Down", 100);
  fireEvent.lostPointerCapture(figure, { pointerId: 1 });
  pointer("Move", 125);
  pointer("Down", 200, 2);
  pointer("Move", 225, 2);
  expect(scene.rotate.mock.calls).toEqual([[1]]);
  expect(scene.show).toHaveBeenCalledTimes(1);
});
