import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import { CharacterDepthThumbnail } from "@/layout/CharacterDepthThumbnail";
import { CharacterThumbnail } from "@/layout/CharacterThumbnail";
import * as thumbnail from "@/libs/characterSprites/thumbnail";
import { characterAssets } from "../setup/characterSprites";

const originalImageData = Object.getOwnPropertyDescriptor(globalThis, "ImageData");
const originalObserver = Object.getOwnPropertyDescriptor(
  globalThis,
  "IntersectionObserver",
);
beforeEach(() => {
  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    value: undefined,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  for (const [name, descriptor] of [
    ["ImageData", originalImageData],
    ["IntersectionObserver", originalObserver],
  ] as const) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

it.each([false, true])(
  "crops transparent overscan and requests the selected build (painted: %s)",
  async (painted) => {
    Object.defineProperty(globalThis, "ImageData", {
      configurable: true,
      value: class {
        constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number,
        ) {}
      },
    });
    const putImageData = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      putImageData,
    } as never);
    const pixels = new Uint8Array(8 * 8 * 4);
    pixels[(2 * 8 + 1) * 4 + 3] = 255;
    pixels[(6 * 8 + 4) * 4 + 3] = 255;
    const load = vi
      .spyOn(thumbnail, "renderCharacterThumbnail")
      .mockResolvedValue({ size: 8, pixels });
    const source = characterAssets[0]!.characterConfig;
    const config = painted
      ? {
          ...source,
          variants: Object.fromEntries(
            Object.entries(source.variants).map(([key, sheets]) => [
              key,
              sheets.map((sheet) => ({
                ...sheet,
                depth: undefined,
                fourTone: { reference: 0.25, original: true as const },
              })),
            ]),
          ),
        }
      : source;
    const view = render(
      painted ? (
        <CharacterThumbnail config={config} body="female" label="Slender outfit" />
      ) : (
        <CharacterDepthThumbnail config={config} body="female" label="Slender outfit" />
      ),
    );
    const canvas = view.getByRole("img", {
      name: "Slender outfit",
    }) as HTMLCanvasElement;
    await waitFor(() => expect(canvas.getAttribute("aria-busy")).toBe("false"));
    expect(load.mock.lastCall?.[2]).toBe("female");
    expect([canvas.width, canvas.height]).toEqual([8, 9]);
    expect(putImageData.mock.lastCall?.slice(1)).toEqual([1, 0]);
    expect(putImageData.mock.lastCall?.[0].data).toEqual(new Uint8ClampedArray(pixels));
  },
);

it("leaves an unreadable thumbnail as a recoverable text placeholder", async () => {
  vi.spyOn(thumbnail, "renderCharacterThumbnail").mockRejectedValue(
    new Error("Artwork unavailable"),
  );
  const view = render(
    <CharacterDepthThumbnail
      config={characterAssets[0]!.characterConfig}
      label="Outfit"
    />,
  );
  await waitFor(() => expect(view.getByText("Preview unavailable")).toBeTruthy());
});
