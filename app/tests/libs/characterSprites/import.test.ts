import { describe, expect, it } from "bun:test";
import sharp from "sharp";
import {
  packCharacterTravel,
  validateCharacterAtlas,
} from "@/libs/characterSprites/import";
import { characterConfigValidator } from "@/validators/characterAsset";
import { characterAssets } from "../../setup/characterSprites";

describe("character imports", () => {
  it("retains bundled design and variant coverage", () => {
    expect(characterAssets.length).toBeGreaterThan(63);
    expect(
      characterAssets.reduce(
        (sum, asset) => sum + Object.keys(asset.characterConfig.variants).length,
        0,
      ),
    ).toBeGreaterThan(1566);
  });

  // Each design keeps its own validation budget as the catalog grows.
  for (const asset of characterAssets) {
    it(`validates variants and custom poses for ${asset.id}`, () => {
      expect(characterConfigValidator.safeParse(asset.characterConfig).success).toBe(
        true,
      );
    }, 30_000);
  }

  it("requires the configured default variant for both bodies", () => {
    const config = structuredClone(
      characterAssets.find((asset) => asset.id === "shirt")!.characterConfig,
    );
    delete config.variants["female/gray/blue"];
    expect(characterConfigValidator.safeParse(config).success).toBe(false);
  });

  it("packs declared movement poses without changing visible pixels or repeated idle frames", async () => {
    const width = 128,
      height = 64,
      source = Buffer.alloc(width * height * 4);
    const colours = [
      [31, 72, 118, 127],
      [67, 34, 189, 201],
    ];
    for (const [column, colour] of colours.entries())
      source.set(colour, (30 * width + column * 64 + 20) * 4);
    const bytes = await sharp(source, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    const layout = {
      cell: 64 as const,
      columns: 2,
      clips: {
        stand: [[0], [0], [0], [0]],
        idle: [
          [0, 0, 1],
          [0, 0, 1],
          [0, 0, 1],
          [0, 0, 1],
        ],
        walk: [
          [0, 1],
          [0, 1],
          [0, 1],
          [0, 1],
        ],
        slash: [[1], [1], [1], [1]],
      },
    };
    await validateCharacterAtlas(bytes, layout);
    const travel = await packCharacterTravel(bytes, layout);
    expect(travel).toBeDefined();
    await validateCharacterAtlas(travel!.bytes, travel!.layout);
    expect(travel!.layout.trim).toEqual({ x: 20, y: 30, width: 1, height: 1 });
    expect(Object.keys(travel!.layout.clips).sort()).toEqual(["idle", "stand", "walk"]);
    const pixels = await sharp(travel!.bytes)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const idle = travel!.layout.clips.idle![2]!;
    expect(idle[0]).toBe(idle[1]);
    expect(idle[1]).not.toBe(idle[2]);
    for (const [pose, colour] of colours.entries()) {
      const index = travel!.layout.clips.walk![2]![pose]!;
      const x = (index % travel!.layout.columns) * 3;
      const y = Math.floor(index / travel!.layout.columns) * 3;
      for (let dy = 0; dy < 3; dy++)
        for (let dx = 0; dx < 3; dx++) {
          const offset = ((y + dy) * pixels.info.width + x + dx) * 4;
          expect([...pixels.data.subarray(offset, offset + 4)]).toEqual(colour);
        }
    }
  });

  it("rejects images whose dimensions do not match the declared frame layout", async () => {
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 4, background: "transparent" },
    })
      .png()
      .toBuffer();
    await expect(
      validateCharacterAtlas(bytes, {
        cell: 64,
        columns: 1,
        clips: { stand: [[1], [1], [1], [1]] },
      }),
    ).rejects.toThrow("outside");
  });

  it("rejects incomplete pixel data even when its dimensions fit the layout", async () => {
    const bytes = await sharp({
      create: { width: 64, height: 64, channels: 4, background: "red" },
    })
      .png()
      .toBuffer();
    const layout = {
      cell: 64 as const,
      columns: 1,
      clips: { stand: [[0], [0], [0], [0]] },
    };
    await expect(validateCharacterAtlas(bytes, layout)).resolves.toBeUndefined();
    await expect(
      validateCharacterAtlas(bytes.subarray(0, 100), layout),
    ).rejects.toThrow();
  });
});
