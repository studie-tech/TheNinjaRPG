import { expect, it, vi } from "bun:test";
import { deflateSync } from "node:zlib";
import { acquireCharacterMedia } from "@/libs/characterSprites/characterMedia";
import { renderCharacterThumbnail } from "@/libs/characterSprites/thumbnail";
import { characterConfigValidator } from "@/validators/characterAsset";

it("composes painted gallery artwork in layer order without outlining it or downloading it twice", async () => {
  const image = `https://uploadthing.b-cdn.net/f/thumbnail-${crypto.randomUUID()}.bin`;
  const header = Buffer.alloc(22);
  header.write("CHR3");
  for (const offset of [4, 8, 12, 16]) header.writeUInt32LE(1, offset);
  header.writeUInt32LE(3, 4);
  header.writeUInt32LE(3, 8);
  header[20] = 64;
  header[21] = 1;
  const bytes = Buffer.concat([
    header,
    deflateSync(Buffer.from([1, 0, 100, 150, 200, 16, 0, 0, 1])),
  ]);
  const sheet = {
    image,
    z: 2,
    fourTone: { reference: 0.25, original: true, channels: "8" },
    layout: {
      cell: 32,
      columns: 1,
      cells: [{ x: 1, y: 1, trim: { x: 15, y: 15, width: 1, height: 1 } }],
      clips: { stand: [[0], [0], [0], [0]], walk: [[0], [0], [0], [0]] },
    },
  };
  const layers = [
    {
      ...sheet,
      travel: sheet,
      z: 1,
      fourTone: { ...sheet.fourTone, tints: { fur: [0, 0, 1] } },
    },
    { ...sheet, travel: sheet },
  ];
  const config = characterConfigValidator.parse({
    version: 2,
    category: "equipment",
    replacementSlots: [],
    defaultColor: "gray",
    defaultEyes: "blue",
    materialPalette: { blue: [0, 0, 1] },
    variants: { "male/gray/blue": layers, "female/gray/blue": layers },
  });
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response(bytes));
  const livePreview = acquireCharacterMedia(image, true);
  try {
    const result = await renderCharacterThumbnail(
      config,
      new AbortController().signal,
      "female",
    );
    expect(result.size).toBe(32);
    expect(
      [...result.pixels].filter((_, index) => index % 4 === 3 && result.pixels[index]),
    ).toHaveLength(1);
    const index =
      result.pixels.findIndex((value, index) => index % 4 === 3 && value > 0) - 3;
    expect([...result.pixels.slice(index, index + 4)]).toEqual([100, 150, 200, 255]);
    expect((await livePreview.resource).depth.byteLength).toBe(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    livePreview.release();
    fetcher.mockRestore();
  }
});
