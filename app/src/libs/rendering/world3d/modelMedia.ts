import { LoadingManager, type Material, Mesh, Texture } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createLeaseCache } from "@/libs/rendering/leaseCache";
import { preserveModelSkinWeights } from "@/libs/rendering/world3d/modelSkinWeights";
import { withAbortTimeout } from "@/utils/http";
import { textureImageUrl } from "@/utils/image";
import { characterMediaUrlValidator } from "@/validators/characterAsset";

const held = new Map<string, { model: GLTF; bytes: number }>();
const manager = new LoadingManager();
manager.setURLModifier((url) => {
  if (!url.startsWith("blob:") && !url.startsWith("data:"))
    throw new Error("World models must embed their resources");
  return url;
});
const loader = new GLTFLoader(manager)
  .setMeshoptDecoder(MeshoptDecoder)
  .register(preserveModelSkinWeights);

const models = createLeaseCache({
  load: (key: string) =>
    withAbortTimeout(async (signal) => {
      const reference = JSON.parse(key) as ModelMediaReference;
      const bytes = await readModelMedia(reference, signal);
      const model = await loader.parseAsync(bytes.buffer, "");
      if (signal.aborted) {
        disposeModel(model);
        signal.throwIfAborted();
      }
      // Reserve decoded buffers, scene objects and retained parser data, not just transfer size.
      const entry = { model, bytes: modelMediaRetainedBytes(model, bytes.byteLength) };
      held.set(key, entry);
      return entry;
    }, 30_000),
  unload: async (key: string) => {
    const entry = held.get(key);
    if (entry) disposeModel(entry.model);
    held.delete(key);
  },
  bytes: (entry) => entry.bytes,
  idleBudget: 32 * 1024 * 1024,
  idleLimit: 48,
});

/** Share immutable decoded models; consumers clone instances and retain a lease while using them. */
export const acquireModelMedia = (reference: ModelMediaReference) => {
  const lease = models.acquire(
    JSON.stringify({
      url: reference.url,
      sha256: reference.sha256,
      bytes: reference.bytes,
      decodedBytes: reference.decodedBytes,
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
  characterMediaUrlValidator.parse(reference.url);
  if (
    !Number.isSafeInteger(reference.bytes) ||
    reference.bytes <= 0 ||
    reference.bytes > 8 * 1024 * 1024 ||
    !Number.isSafeInteger(reference.decodedBytes) ||
    reference.decodedBytes < 20 ||
    reference.decodedBytes > 32 * 1024 * 1024 ||
    !/^[a-f0-9]{64}$/.test(reference.sha256)
  )
    throw new Error("Invalid world model reference");
  signal.throwIfAborted();
  const response = await fetch(textureImageUrl(reference.url, 0), {
    signal,
    redirect: "error",
  });
  if (response.status !== 200 || !response.body)
    throw new Error("Could not load world model");
  const packed = await readBounded(response.body, reference.bytes);
  const digest = await crypto.subtle.digest("SHA-256", packed);
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  if (packed.byteLength !== reference.bytes || hash !== reference.sha256)
    throw new Error("World model does not match its published revision");
  signal.throwIfAborted();
  let bytes: Uint8Array<ArrayBuffer>;
  if (typeof DecompressionStream !== "undefined") {
    bytes = await readBounded(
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

const readBounded = async (stream: ReadableStream<Uint8Array>, limit: number) => {
  let size = 0;
  const bounded = stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        size += chunk.length;
        if (size > limit) throw new Error("World model exceeds its size limit");
        controller.enqueue(chunk);
      },
    }),
  );
  return new Uint8Array(await new Response(bounded).arrayBuffer());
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
      texture.source.data instanceof ImageBitmap
    )
      images.add(texture.source.data);
    texture.dispose();
  }
  for (const image of images) image.close();
};

export type ModelMediaReference = {
  url: string;
  /** Digest and sizes describe immutable, raw gzip delivery and its decoded GLB. */
  sha256: string;
  bytes: number;
  decodedBytes: number;
};
