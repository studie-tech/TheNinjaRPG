import { expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import published from "@/libs/rendering/bakedVillageLightFields.json";
import bakedSources from "@/libs/rendering/bakedWorldSources.json";
import worldSources from "@/libs/rendering/worldAssetSources.json";
import { worldArtDirectory, worldArtFile } from "../../setup/worldArt";

it("preserves hidden RGB and independent window eligibility across opaque image decoding", () => {
  const packed = new Uint8Array([
    120, 80, 40, 255, 20, 60, 90, 255, 0, 0, 0, 255, 100, 100, 100, 255, 1, 2, 3, 255,
    4, 5, 6, 255, 240, 240, 240, 255, 8, 8, 8, 255,
  ]);
  expect(Array.from(unpackVillageLightField(packed, 2, 2))).toEqual([
    120, 80, 40, 0, 20, 60, 90, 100, 1, 2, 3, 240, 4, 5, 6, 8,
  ]);
  expect(() => unpackVillageLightField(packed.subarray(4), 2, 2)).toThrow();
});

it("matches published light pools to their authored source catalog", () => {
  expect(
    createHash("sha256")
      .update(JSON.stringify([bakedSources, worldSources]))
      .digest("hex"),
  ).toBe(published.catalog);
});

it.skipIf(!worldArtDirectory)("publishes a lossless complete pool", async () => {
  for (const field of Object.values(published.fields)) {
    const { data, info } = await sharp(readFileSync(worldArtFile(field.image)))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([field.width * 2, field.height]);
    const pixels = unpackVillageLightField(data, field.width, field.height);
    expect(createHash("sha256").update(pixels).digest("hex")).toBe(field.rgbaSha256);
    expect(
      pixels.some((n, i) => i % 4 < 3 && n > 0 && pixels[i - (i % 4) + 3] === 0),
    ).toBe(true);
  }
});

/** Opaque RGB tiles preserve both irradiance and eligibility through ordinary image decoding. */
const unpackVillageLightField = (packed: Uint8Array, width: number, height: number) => {
  if (packed.length !== width * 2 * height * 4)
    throw new Error("Invalid village light bake data");
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const target = (y * width + x) * 4;
      const color = (y * width * 2 + x) * 4;
      const eligibility = color + width * 4;
      pixels[target] = packed[color]!;
      pixels[target + 1] = packed[color + 1]!;
      pixels[target + 2] = packed[color + 2]!;
      pixels[target + 3] = packed[eligibility]!;
    }
  return pixels;
};
