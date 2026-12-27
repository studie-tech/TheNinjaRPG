import { afterEach, describe, expect, it, vi } from "bun:test";
import { Assets, BufferImageSource, Rectangle, Texture } from "pixi.js";
import {
  createSceneAssets,
  NEAREST_TEXTURE_UV_BIAS,
  stabilizeNearestTexture,
  textureGroundContact,
} from "@/libs/rendering/assets";
import { WOODLAND_DECORATIONS } from "@/libs/rendering/worldArt";
import { WORLD_ASSET_SOURCES } from "@/libs/rendering/worldAssetSources";
import { textureImageUrl } from "@/utils/image";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

describe("world sprite atlas ownership", () => {
  it("stabilizes nearest UVs without changing frame identity, trim, source bytes or linear sampling", () => {
    const source = new BufferImageSource({
      resource: new Uint8Array(8 * 8 * 4),
      width: 8,
      height: 8,
      scaleMode: "nearest",
    });
    const texture = new Texture({
      source,
      frame: new Rectangle(0.5, 1, 3.5, 4),
      orig: new Rectangle(0, 0, 8, 8),
      trim: new Rectangle(2, 1, 3.5, 4),
    });
    const metadata = JSON.stringify([texture.frame, texture.orig, texture.trim]);
    const pixels = source.resource;
    stabilizeNearestTexture(texture);
    expect(texture.uvs.x0).toBe(0.5 / 8 + NEAREST_TEXTURE_UV_BIAS);
    expect(texture.uvs.y2).toBe(5 / 8 + NEAREST_TEXTURE_UV_BIAS);
    const uvs = { ...texture.uvs };
    stabilizeNearestTexture(texture);
    expect(texture.uvs).toEqual(uvs);
    expect(JSON.stringify([texture.frame, texture.orig, texture.trim])).toBe(metadata);
    expect(source.resource).toBe(pixels);
    texture.destroy(true);
    const linear = new Texture({
      source: new BufferImageSource({
        resource: new Uint8Array(4),
        width: 1,
        height: 1,
        scaleMode: "linear",
      }),
    });
    const linearUvs = { ...linear.uvs };
    stabilizeNearestTexture(linear);
    expect(linear.uvs).toEqual(linearUvs);
    linear.destroy(true);
  });
  it("keeps a shared texture active under cache pressure until both scenes dispose", async () => {
    const resource = new Texture({
      source: new BufferImageSource({
        resource: new Uint8Array(4),
        width: 4096,
        height: 4096,
      }),
    });
    const load = vi.spyOn(Assets, "load").mockImplementation(async () => resource);
    const unload = vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
    const first = createSceneAssets(),
      second = createSceneAssets(),
      pressure = createSceneAssets();
    const path = "/world-shadows/active-lease.png",
      other = "/world-shadows/idle-pressure.png";
    try {
      await Promise.all([first.texture(path, 0), second.texture(path, 0)]);
      first.dispose();
      await pressure.texture(other, 0);
      pressure.dispose();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unload.mock.calls.map(([url]) => url)).not.toContain(path);
      expect(await second.texture(path, 0)).toBe(resource);
      expect(
        load.mock.calls.filter(
          ([input]) => (input as unknown as { src: string }).src === path,
        ),
      ).toHaveLength(1);
      second.dispose();
      expect(unload).toHaveBeenCalledWith(path);
    } finally {
      first.dispose();
      second.dispose();
      pressure.dispose();
      resource.destroy(true);
    }
  });
  it("samples fractional atlas cuts at integer texels and shares foot contact between views", () => {
    const pixels = new Uint8Array(16 * 16 * 4);
    for (let y = 2; y < 10; y++)
      for (let x = 3; x < 13; x++) pixels[(y * 16 + x) * 4 + 3] = 255;
    const original = new Texture({
      source: new BufferImageSource({ resource: pixels, width: 16, height: 16 }),
    });
    const first = new Texture({
      source: original.source,
      frame: new Rectangle(0.5, 0.5, 14, 14),
    });
    const second = new Texture({ source: original.source, frame: first.frame.clone() });
    const read = vi.fn(() => pixels);
    try {
      expect(textureGroundContact(first, read)).toEqual({ x: 7.5, y: 9.5 });
      expect(textureGroundContact(second, read)).toEqual({ x: 7.5, y: 9.5 });
      expect(read).toHaveBeenCalledTimes(1);
    } finally {
      first.destroy(false);
      second.destroy(false);
      original.destroy(true);
    }
  });

  it("uses the opaque bottom row for foot contact and ignores faint fringes below it", () => {
    const pixels = new Uint8Array(16 * 16 * 4);
    for (let y = 2; y < 9; y++)
      for (let x = 3; x < 13; x++) pixels[(y * 16 + x) * 4 + 3] = 255;
    pixels[(9 * 16 + 11) * 4 + 3] = 255;
    pixels[14 * 16 * 4 + 3] = 64;
    const original = new Texture({
      source: new BufferImageSource({ resource: pixels, width: 16, height: 16 }),
    });
    try {
      expect(textureGroundContact(original)).toEqual({ x: 11.5, y: 10 });
    } finally {
      original.destroy(true);
    }
  });

  it("resolves logical scenery keys to native Bunny textures regardless of requested width", async () => {
    const load = vi.spyOn(Assets, "load").mockImplementation(async () => Texture.WHITE);
    const assets = createSceneAssets();
    cleanups.push(() => assets.dispose());
    const source = WORLD_ASSET_SOURCES["/world-art/woodland-village.webp"]!;
    await assets.texture("/world-art/woodland-village.webp", 128);
    await assets.texture(source.material, 0, "nearest");
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ src: textureImageUrl(source.image, 0) }),
    );
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({
        src: `${textureImageUrl(source.material, 0)}#tnr-nearest`,
      }),
    );
  });
  it("routes native sources and renditions through the image CDN", async () => {
    const load = vi.spyOn(Assets, "load").mockImplementation(async () => Texture.WHITE);
    const assets = createSceneAssets();
    cleanups.push(() => assets.dispose());
    const image = "https://ui0arpl8sm.ufs.sh/f/native-material-source-test.png";
    await assets.texture(image, 0, "nearest");
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({
        src: "https://uploadthing.b-cdn.net/f/native-material-source-test.png#tnr-nearest",
      }),
    );
    await assets.texture(image, 64, "nearest");
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({
        src: "https://uploadthing.b-cdn.net/f/native-material-source-test.png?width=64#tnr-nearest",
      }),
    );
  });
  it("keeps woodland cutouts in separate frames of one shared atlas", () => {
    expect(new Set(WOODLAND_DECORATIONS.map((asset) => asset.filepath)).size).toBe(1);
    for (const [index, asset] of WOODLAND_DECORATIONS.entries()) {
      const frame = asset.frame!;
      expect(frame.x).toBeGreaterThanOrEqual(0);
      expect(frame.y).toBeGreaterThanOrEqual(0);
      expect(frame.x + frame.width).toBeLessThanOrEqual(1254);
      expect(frame.y + frame.height).toBeLessThanOrEqual(1254);
      for (const other of WOODLAND_DECORATIONS.slice(index + 1)) {
        const next = other.frame!;
        expect(
          frame.x + frame.width <= next.x ||
            next.x + next.width <= frame.x ||
            frame.y + frame.height <= next.y ||
            next.y + next.height <= frame.y,
        ).toBe(true);
      }
    }
  });
});
