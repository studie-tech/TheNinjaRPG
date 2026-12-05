import {
  CompressedCubeTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  LinearSRGBColorSpace,
} from "three";
import reference from "@/drizzle/data/worldEnvironment.json";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import {
  readBoundedWorldMedia,
  readWorldMediaResource,
} from "@/libs/rendering/world3d/mediaResource";
import { withAbortTimeout } from "@/utils/http";

const size = 64,
  levels = 6,
  byteLength = 262080;
const held = new Map<string, CompressedCubeTexture>();
const environments = createLeaseCache({
  load: (key: string) =>
    withAbortTimeout(async (signal) => {
      const packed = await readWorldMediaResource(reference, signal);
      const raw = await readBoundedWorldMedia(
        new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip")),
        byteLength,
      );
      signal.throwIfAborted();
      const texture = decodeWorldEnvironment(raw);
      held.set(key, texture);
      return texture;
    }, 30_000),
  unload: async (key: string) => {
    held.get(key)?.dispose();
    held.delete(key);
  },
  bytes: () => byteLength,
  idleBudget: 0,
  idleLimit: 0,
  maxConcurrentLoads: 1,
});

/** Share one immutable prefiltered source; scenes release it even when cancelled during loading. */
export const acquireWorldEnvironment = () => environments.acquire(reference.sha256);

/** Decode six linear half-float cube faces and their roughness levels without GPU prefiltering. */
export const decodeWorldEnvironment = (bytes: Uint8Array) => {
  if (bytes.byteLength !== byteLength)
    throw new Error("World environment has invalid dimensions");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    data = new Uint16Array(byteLength / 2);
  for (let i = 0; i < data.length; i++) {
    const value = header.getUint16(i * 2, true);
    if (
      (value & 0x8000) !== 0 ||
      (value & 0x7c00) === 0x7c00 ||
      (i % 4 === 3 && value !== 0x3c00)
    )
      throw new Error("World environment contains invalid radiance");
    data[i] = value;
  }
  let offset = 0;
  const faces = Array.from({ length: 6 }, () => ({
    width: size,
    height: size,
    mipmaps: Array.from({ length: levels }, (_, level) => {
      const width = size >> level,
        count = width * width * 4,
        values = data.subarray(offset, offset + count);
      offset += count;
      return { data: values, width, height: width };
    }),
  }));
  // Three's cube container accepts raw RGBA mip data as well as block-compressed formats.
  const texture = new CompressedCubeTexture(faces, undefined, HalfFloatType);
  texture.colorSpace = LinearSRGBColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return Object.assign(texture, { isPMREMTexture: true });
};
