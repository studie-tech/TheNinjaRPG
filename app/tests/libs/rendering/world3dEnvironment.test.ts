import { afterEach, expect, it, vi } from "bun:test";
import { gzipSync } from "node:zlib";
import type { CompressedTextureMipmap } from "three";
import { HalfFloatType, LinearSRGBColorSpace } from "three";
import {
  acquireWorldEnvironment,
  decodeWorldEnvironment,
} from "@/libs/rendering/world3d/environment";
import * as media from "@/libs/rendering/world3d/mediaResource";

afterEach(() => vi.restoreAllMocks());

/** A neutral half-float fixture retains an opaque alpha for every radiance sample. */
const radiance = () => {
  const values = new Uint16Array(262080 / 2);
  for (let i = 0; i < values.length; i++) values[i] = i % 4 === 3 ? 0x3c00 : 0x3800;
  return values;
};

it("retains every face and roughness level without a runtime prefilter", () => {
  const values = radiance();
  values[42320] = 0x3a00;
  const texture = decodeWorldEnvironment(new Uint8Array(values.buffer));
  expect(texture.type).toBe(HalfFloatType);
  expect(texture.colorSpace).toBe(LinearSRGBColorSpace);
  expect(texture.isPMREMTexture).toBe(true);
  expect(texture.generateMipmaps).toBe(false);
  expect(texture.image).toHaveLength(6);
  const faces = texture.image as ((typeof texture.image)[number] & {
    mipmaps: CompressedTextureMipmap[];
  })[];
  for (const image of faces) {
    expect(image.width).toBe(64);
    expect(image.height).toBe(64);
    expect(image.mipmaps.map((mip) => mip.width)).toEqual([64, 32, 16, 8, 4, 2]);
  }
  expect(faces[1]?.mipmaps[2]?.data[0]).toBe(0x3a00);
  expect(faces[0]?.mipmaps[0]?.data.buffer).toBe(faces[5]?.mipmaps[5]?.data.buffer);
  texture.dispose();
});

it("rejects truncated radiance, nonfinite or negative values, and invalid alpha", () => {
  expect(() => decodeWorldEnvironment(new Uint8Array(100))).toThrow("dimensions");
  for (const value of [0x7c00, 0x7e00, 0xb800, 0x0000]) {
    const values = radiance();
    values[value === 0 ? 3 : 0] = value;
    expect(() => decodeWorldEnvironment(new Uint8Array(values.buffer))).toThrow(
      "radiance",
    );
  }
});

it("shares the download and decoded source until the final scene releases it", async () => {
  const read = vi
    .spyOn(media, "readWorldMediaResource")
    .mockResolvedValue(new Uint8Array(gzipSync(new Uint8Array(radiance().buffer))));
  const first = acquireWorldEnvironment(),
    second = acquireWorldEnvironment();
  try {
    const [a, b] = await Promise.all([first.resource, second.resource]);
    expect(a).toBe(b);
    expect(read).toHaveBeenCalledTimes(1);
    const dispose = vi.fn();
    a.addEventListener("dispose", dispose);
    first.release();
    expect(dispose).not.toHaveBeenCalled();
    second.release();
    expect(dispose).toHaveBeenCalledTimes(1);
    second.release();
    expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    first.release();
    second.release();
  }
});

it("loads environment textures without native gzip streams", async () => {
  vi.spyOn(media, "readWorldMediaResource").mockResolvedValue(
    new Uint8Array(gzipSync(new Uint8Array(radiance().buffer))),
  );
  const native = globalThis.DecompressionStream;
  Object.defineProperty(globalThis, "DecompressionStream", { value: undefined });
  const lease = acquireWorldEnvironment();
  try {
    expect((await lease.resource).image).toHaveLength(6);
  } finally {
    lease.release();
    Object.defineProperty(globalThis, "DecompressionStream", { value: native });
  }
});
