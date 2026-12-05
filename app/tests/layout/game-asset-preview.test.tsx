import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as models from "@/hooks/characterModels";
import { GameAssetPreview } from "@/layout/GameAssetPreview";
import { nativeCharacterDesign } from "../setup/nativeCharacterDesign";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const asset = {
  id: "shirt",
  name: "Shirt",
  type: "CHARACTER" as const,
  image: "https://uploadthing.b-cdn.net/f/poster",
  frames: 1,
  speed: 1,
};
it("uses one clipped native thumbnail cell without creating a renderer or decoding pose tables", () => {
  const design = nativeCharacterDesign();
  const source = vi
    .spyOn(models, "useCharacterModelDesign")
    .mockReturnValue({ data: design, error: null, isPending: false } as ReturnType<
      typeof models.useCharacterModelDesign
    >);
  const view = render(<GameAssetPreview asset={asset} />);
  expect(source).toHaveBeenCalledWith("shirt", undefined);
  const image = view.getByRole("img", { name: "Shirt" });
  expect(image.getAttribute("viewBox")).toBe("128 0 128 128");
  expect(image.querySelector("clipPath rect")?.getAttribute("width")).toBe("128");
  expect(image.querySelector("image")?.getAttribute("href")).toBe(
    design.thumbnails.male.image,
  );
  expect(view.container.querySelector("canvas,foreignObject")).toBeNull();
});
it("keeps native loading and failure feedback visible without falling back to an obsolete sheet poster", () => {
  const source = vi
    .spyOn(models, "useCharacterModelDesign")
    .mockReturnValue({ data: undefined, error: null, isPending: true } as ReturnType<
      typeof models.useCharacterModelDesign
    >);
  const view = render(<GameAssetPreview asset={asset} />);
  expect(view.getByRole("status").textContent).toBe("Loading preview…");
  source.mockReturnValue({
    data: undefined,
    error: new Error("Offline"),
    isPending: false,
  } as ReturnType<typeof models.useCharacterModelDesign>);
  view.rerender(<GameAssetPreview asset={asset} />);
  expect(view.getByText("Preview unavailable")).toBeDefined();
  expect(view.queryByRole("img")).toBeNull();
});
