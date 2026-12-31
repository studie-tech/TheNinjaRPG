import { afterEach, describe, expect, it, vi } from "bun:test";
import { Assets, BufferImageSource, Texture } from "pixi.js";
import { createSceneAssets } from "@/libs/rendering/assets";
import { WOODLAND_DECORATIONS } from "@/libs/rendering/worldArt";
import { WORLD_ASSET_SOURCES } from "@/libs/rendering/worldAssetSources";
import { textureImageUrl } from "@/utils/image";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

describe("world sprite atlas ownership", () => {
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
  it("resolves logical scenery keys to native Bunny textures regardless of requested width", async () => {
    const load = vi.spyOn(Assets, "load").mockImplementation(async () => Texture.WHITE);
    const assets = createSceneAssets();
    cleanups.push(() => assets.dispose());
    const source = WORLD_ASSET_SOURCES["/world-art/woodland-village.webp"]!;
    await assets.texture("/world-art/woodland-village.webp", 128);
    await assets.texture(source.material, 0);
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ src: textureImageUrl(source.image, 0) }),
    );
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({
        src: textureImageUrl(source.material, 0),
        data: { scaleMode: "linear" },
      }),
    );
  });
  it("routes native sources and renditions through the image CDN", async () => {
    const load = vi.spyOn(Assets, "load").mockImplementation(async () => Texture.WHITE);
    const assets = createSceneAssets();
    cleanups.push(() => assets.dispose());
    const image = "https://ui0arpl8sm.ufs.sh/f/native-material-source-test.png";
    await assets.texture(image, 0);
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({
        src: "https://uploadthing.b-cdn.net/f/native-material-source-test.png",
      }),
    );
    await assets.texture(image, 64);
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({
        src: "https://uploadthing.b-cdn.net/f/native-material-source-test.png?width=64",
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
