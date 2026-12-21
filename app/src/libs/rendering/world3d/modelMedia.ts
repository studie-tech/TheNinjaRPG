import { LoadingManager, type Material, Mesh, Texture } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import {
  readBoundedWorldMedia,
  readWorldMediaResource,
  type WorldMediaReference,
} from "@/libs/rendering/world3d/mediaResource";
import { preserveModelSkinWeights } from "@/libs/rendering/world3d/modelSkinWeights";
import { createModelTexturePlugin } from "@/libs/rendering/world3d/modelTexturePlugin";
import {
  isSharedModelTexture,
  type ModelTextureReference,
} from "@/libs/rendering/world3d/modelTextures";
import { withAbortTimeout } from "@/utils/http";

const held = new Map<string, { model: GLTF; bytes: number; dispose: () => void }>();
const manager = new LoadingManager();
manager.setURLModifier((url) => {
  if (!url.startsWith("blob:") && !url.startsWith("data:"))
    throw new Error("World models must embed their resources");
  return url;
});
// Full outfits can exhaust the idle texture budget after a single change of
// zoom. Keep the much smaller verified GLBs independently of their bitmaps.
const sourceBudget = 5 * 1024 * 1024;
const sources = createLeaseCache({
  load: (key: string) =>
    withAbortTimeout(
      (signal) => readModelMedia(JSON.parse(key) as ModelMediaReference, signal),
      30_000,
    ),
  unload: async () => {},
  bytes: (bytes) => bytes.byteLength,
  idleBudget: sourceBudget,
  idleLimit: 96,
});

const models = createLeaseCache({
  load: (key: string) =>
    withAbortTimeout(async (signal) => {
      const reference = JSON.parse(key) as ModelMediaReference;
      const textures = createModelTexturePlugin(reference.textures ?? [], signal);
      const source = sources.acquire(key);
      let model: GLTF | undefined;
      try {
        const bytes = await source.resource;
        signal.throwIfAborted();
        model = await new GLTFLoader(manager)
          .setMeshoptDecoder(MeshoptDecoder)
          .register(preserveModelSkinWeights)
          .register(textures.register)
          .parseAsync(bytes.buffer, "");
        signal.throwIfAborted();
        const loaded = model;
        // Reserve decoded buffers, scene objects and retained parser data, not just transfer size.
        const entry = {
          model,
          bytes: modelMediaRetainedBytes(model, bytes.byteLength),
          dispose: () => textures.dispose(disposeModel(loaded)),
        };
        held.set(key, entry);
        return entry;
      } catch (error) {
        textures.dispose(model && disposeModel(model));
        throw error;
      } finally {
        source.release();
      }
    }, 30_000),
  unload: async (key: string) => {
    const entry = held.get(key);
    entry?.dispose();
    held.delete(key);
  },
  bytes: (entry) => entry.bytes,
  idleBudget: 32 * 1024 * 1024 - sourceBudget,
  // A varied crowd shares many small modular pieces. Keep a full outfit set
  // available for re-entry while decoded geometry and textures still fit.
  idleLimit: 96,
  maxConcurrentLoads: 4,
});

/** Share immutable decoded models; consumers clone instances and retain a lease while using them. */
export const acquireModelMedia = (reference: ModelMediaReference) => {
  const lease = models.acquire(
    JSON.stringify({
      url: reference.url,
      sha256: reference.sha256,
      bytes: reference.bytes,
      decodedBytes: reference.decodedBytes,
      textures: reference.textures
        ?.map((texture) => ({
          url: texture.url,
          sha256: texture.sha256,
          bytes: texture.bytes,
          width: texture.width,
          height: texture.height,
        }))
        .sort((a, b) => a.sha256.localeCompare(b.sha256)),
    }),
  );
  return {
    resource: lease.resource.then((entry) => entry.model),
    release: lease.release,
  };
};

/** Verify raw CDN bytes before decoding a bounded gzip model or animation bundle. */
export const readModelMedia = async (
  reference: ModelMediaReference,
  signal: AbortSignal,
) => {
  if (
    !Number.isSafeInteger(reference.decodedBytes) ||
    reference.decodedBytes < 20 ||
    reference.decodedBytes > 32 * 1024 * 1024
  )
    throw new Error("Invalid world model reference");
  const packed = await readWorldMediaResource(reference, signal);
  let bytes: Uint8Array<ArrayBuffer>;
  if (typeof DecompressionStream !== "undefined") {
    bytes = await readBoundedWorldMedia(
      new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip")),
      reference.decodedBytes,
    );
  } else {
    const { Gunzip } = await import("fflate");
    const chunks: Uint8Array[] = [];
    let size = 0;
    const decoder = new Gunzip((chunk) => {
      size += chunk.length;
      if (size > reference.decodedBytes)
        throw new Error("World model exceeds its decoded size");
      chunks.push(chunk);
    });
    for (let offset = 0; offset < packed.length; offset += 256)
      decoder.push(
        packed.subarray(offset, offset + 256),
        offset + 256 >= packed.length,
      );
    bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
  }
  signal.throwIfAborted();
  if (bytes.length !== reference.decodedBytes)
    throw new Error("World model decoded size does not match its reference");
  return bytes;
};

/** Count unique decoded bitmaps, including mipmaps, instead of treating compressed PNG bytes as VRAM. */
export const modelMediaRetainedBytes = (
  model: Pick<GLTF, "scenes">,
  decodedBytes: number,
) => {
  const images = new Map<object, number>();
  for (const texture of modelResources(model).textures) {
    const image = texture.source.data as
      | { width?: number; height?: number }
      | undefined;
    if (!image?.width || !image.height) continue;
    const bytes =
      image.width * image.height * 4 * (texture.generateMipmaps ? 4 / 3 : 1);
    images.set(image, Math.max(images.get(image) ?? 0, bytes));
  }
  return decodedBytes * 4 + [...images.values()].reduce((sum, bytes) => sum + bytes, 0);
};

const modelResources = (model: Pick<GLTF, "scenes">) => {
  const geometries = new Set<Mesh["geometry"]>(),
    materials = new Set<Material>(),
    textures = new Set<Texture>();
  for (const scene of model.scenes)
    scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      geometries.add(object.geometry);
      for (const material of Array.isArray(object.material)
        ? object.material
        : [object.material]) {
        materials.add(material);
        for (const value of Object.values(material))
          if (value instanceof Texture) textures.add(value);
      }
    });
  return { geometries, materials, textures };
};

const disposeModel = (model: GLTF) => {
  const { geometries, materials, textures } = modelResources(model);
  const images = new Set<ImageBitmap>();
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
  for (const texture of textures) {
    if (
      typeof ImageBitmap !== "undefined" &&
      !isSharedModelTexture(texture) &&
      texture.source.data instanceof ImageBitmap
    )
      images.add(texture.source.data);
    texture.dispose();
  }
  for (const image of images) image.close();
  return textures;
};

export type ModelMediaReference = WorldMediaReference & {
  /** Digest and sizes describe immutable, raw gzip delivery and its decoded GLB. */
  decodedBytes: number;
  textures?: readonly ModelTextureReference[];
};
