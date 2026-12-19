import { afterEach, expect, it, vi } from "bun:test";
import { Texture, TextureLoader } from "three";
import actorPortraits from "@/libs/rendering/world3d/actorPortraits.json";
import {
  acquireWorldTexture,
  loadWorldBillboard,
} from "@/libs/rendering/world3d/billboard";

afterEach(() => vi.restoreAllMocks());

it("shares a bounded image source across disposable portrait materials and releases the temporary blob URL", async () => {
  const image = document.createElement("img");
  image.width = 4;
  image.height = 8;
  const source = new Texture(image),
    sourceDispose = vi.fn();
  source.addEventListener("dispose", sourceDispose);
  const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { "content-type": "image/webp" },
    }),
  );
  const decode = vi
    .spyOn(TextureLoader.prototype, "loadAsync")
    .mockResolvedValue(source);
  const revoke = vi.spyOn(URL, "revokeObjectURL");
  const [a, b] = await Promise.all([
    loadWorldBillboard(
      "https://uploadthing.b-cdn.net/f/portrait-source-sharing",
      2,
      new AbortController().signal,
    ),
    loadWorldBillboard(
      "https://uploadthing.b-cdn.net/f/portrait-source-sharing",
      2,
      new AbortController().signal,
    ),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(decode).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledTimes(1);
  expect(a.sprite.scale.toArray()).toEqual([1, 2, 1]);
  expect(a.sprite.material).not.toBe(b.sprite.material);
  a.dispose();
  b.dispose();
  expect(sourceDispose).not.toHaveBeenCalled();
});

it("rejects unsupported origins and over-budget image transfers before decoding", async () => {
  expect(() => acquireWorldTexture("https://example.com/image.png")).toThrow(
    "media CDN",
  );
  const decode = vi.spyOn(TextureLoader.prototype, "loadAsync"),
    fetcher = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(new Uint8Array(8 * 1024 * 1024 + 1)));
  await expect(
    loadWorldBillboard(
      "https://uploadthing.b-cdn.net/f/portrait-transfer-budget",
      2,
      new AbortController().signal,
    ),
  ).rejects.toThrow("size limit");
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(decode).not.toHaveBeenCalled();
});

it("disposes an oversized decoded image rather than retaining it in the source cache", async () => {
  const image = document.createElement("img");
  image.width = image.height = 8192;
  const source = new Texture(image),
    dispose = vi.fn();
  source.addEventListener("dispose", dispose);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response(new Uint8Array([1, 2, 3])),
  );
  vi.spyOn(TextureLoader.prototype, "loadAsync").mockResolvedValue(source);
  await expect(
    loadWorldBillboard(
      "https://uploadthing.b-cdn.net/f/portrait-pixel-budget",
      2,
      new AbortController().signal,
    ),
  ).rejects.toThrow("pixel limit");
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("uses the registered CDN copy of each actor portrait and rejects other files on the same host", async () => {
  const fetcher = vi.spyOn(globalThis, "fetch").mockImplementation(
    async () =>
      new Response(new Uint8Array([1, 2, 3]), {
        headers: { "content-type": "image/webp" },
      }),
  );
  const image = document.createElement("img");
  image.width = image.height = 256;
  vi.spyOn(TextureLoader.prototype, "loadAsync").mockImplementation(
    async () => new Texture(image),
  );
  const signal = new AbortController().signal;
  for (const [source, copy] of Object.entries(actorPortraits)) {
    const portrait = await loadWorldBillboard(
      `${source}?width=128#portrait`,
      2,
      signal,
    );
    expect(fetcher).toHaveBeenLastCalledWith(
      `${copy}?width=256`,
      expect.objectContaining({ redirect: "error" }),
    );
    portrait.dispose();
  }
  await expect(
    loadWorldBillboard("https://bbenpyo9uu.ufs.sh/f/unregistered", 2, signal),
  ).rejects.toThrow("media CDN");
  expect(fetcher).toHaveBeenCalledTimes(Object.keys(actorPortraits).length);
});
