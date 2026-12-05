import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as modelHooks from "@/hooks/characterModels";
import { CharacterPreview } from "@/layout/CharacterPreview";
import * as telemetry from "@/libs/rendering/telemetry";
import * as modelScene from "@/libs/rendering/world3d/characterPreview";
import { characterCatalog } from "../setup/characterSprites";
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
  expect(scene.show.mock.calls[0]?.[2]).toBeUndefined();
  fireEvent.click(view.getByRole("button", { name: "Rotate character preview" }));
  expect(scene.rotate).toHaveBeenCalledTimes(1);
  fireEvent.click(view.getByRole("button", { name: "Face" }));
  await waitFor(() => expect(scene.show.mock.lastCall?.[3]).toBe("head"));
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
  scene.show.mockRejectedValueOnce(new Error("Model unavailable"));
  const view = render(<CharacterPreview user={{}} />);
  const retry = await view.findByRole("button", { name: "Retry preview" });
  expect(view.getByRole("img").getAttribute("aria-busy")).toBe("false");
  expect(
    view
      .getByRole("button", { name: "Rotate character preview" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(view.getByRole("status").textContent).toContain("You can continue editing");
  fireEvent.click(retry);
  await waitFor(() => expect(view.getByRole("status").textContent).toBe("Your ninja"));
  expect(scene.show).toHaveBeenCalledTimes(2);
  expect(modelScene.createCharacterModelPreviewScene).toHaveBeenCalledTimes(1);
});

it("keeps native coverage independent of sheet drafts without reloading on catalog or callback changes", async () => {
  const duration = vi.fn();
  const view = render(
    <CharacterPreview
      user={{}}
      catalog={characterCatalog}
      onAnimationDuration={duration}
    />,
  );
  await waitFor(() => expect(duration).toHaveBeenCalledWith(1.6));
  expect(scene.show.mock.lastCall?.[2] === undefined).toBe(true);
  view.rerender(
    <CharacterPreview
      user={{}}
      catalog={{ ...characterCatalog }}
      onAnimationDuration={() => {}}
    />,
  );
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
