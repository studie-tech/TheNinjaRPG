import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import {
  ClampToEdgeWrapping,
  Mesh,
  MeshStandardMaterial,
  Texture,
  TextureLoader,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { createModelTexturePlugin } from "@/libs/rendering/world3d/modelTexturePlugin";
import {
  acquireModelTexture,
  isSharedModelTexture,
} from "@/libs/rendering/world3d/modelTextures";

const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const decodedTexture = () => {
  const image = document.createElement("img");
  image.width = 1;
  image.height = 1;
  return new Texture(image);
};
const originalFetch = globalThis.fetch;
const originalDecode = TextureLoader.prototype.loadAsync;
afterEach(() => {
  globalThis.fetch = originalFetch;
  TextureLoader.prototype.loadAsync = originalDecode;
});

const fixture = (name: string, offset = 0, clamp = false, uri?: string) => {
  const image = {
    url: `https://uploadthing.b-cdn.net/f/world-image-${name}`,
    bytes: png.length,
    sha256: hash(png),
    width: 1,
    height: 1,
  };
  const definition = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    buffers: [{ byteLength: 60 }],
    bufferViews: [
      { buffer: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 24 },
    ],
    accessors: [
      {
        bufferView: 0,
        count: 3,
        type: "VEC3",
        componentType: 5126,
        min: [offset, 0, 0],
        max: [offset + 1, 1, 0],
      },
      { bufferView: 1, count: 3, type: "VEC2", componentType: 5126 },
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    images: [{ uri: uri ?? `model-texture:${image.sha256}`, mimeType: "image/png" }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ wrapS: clamp ? 33071 : 10497 }],
  };
  const json = JSON.stringify(definition),
    text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4));
  const positions = new Float32Array([
    offset,
    0,
    0,
    offset + 1,
    0,
    0,
    offset,
    1,
    0,
    0,
    0,
    1,
    0,
    0,
    1,
  ]);
  const bytes = Buffer.alloc(28 + text.length + positions.byteLength);
  bytes.writeUInt32LE(0x46546c67, 0);
  bytes.writeUInt32LE(2, 4);
  bytes.writeUInt32LE(bytes.length, 8);
  bytes.writeUInt32LE(text.length, 12);
  bytes.writeUInt32LE(0x4e4f534a, 16);
  bytes.set(text, 20);
  bytes.writeUInt32LE(positions.byteLength, 20 + text.length);
  bytes.writeUInt32LE(0x004e4942, 24 + text.length);
  bytes.set(new Uint8Array(positions.buffer), 28 + text.length);
  const packed = gzipSync(bytes);
  return {
    bytes,
    packed,
    image,
    reference: {
      url: `https://uploadthing.b-cdn.net/f/world-model-${name}-${offset}`,
      sha256: hash(packed),
      bytes: packed.length,
      decodedBytes: bytes.length,
      textures: [image],
    },
  };
};

const map = (root: { children: unknown[] }) => {
  const mesh = root.children.find((child) => child instanceof Mesh);
  if (
    !(mesh instanceof Mesh) ||
    !(mesh.material instanceof MeshStandardMaterial) ||
    !mesh.material.map
  )
    throw new Error("Missing fixture texture");
  return mesh.material.map;
};

describe("3D shared model textures", () => {
  it("downloads and decodes once across independently fitted models without sharing sampler state", async () => {
    const a = fixture("shared-sampler"),
      b = fixture("shared-sampler", 0.02, true);
    let downloads = 0,
      decodes = 0;
    TextureLoader.prototype.loadAsync = async () => {
      decodes++;
      return decodedTexture();
    };
    globalThis.fetch = Object.assign(async (input: unknown) => {
      if (input === a.image.url) {
        downloads++;
        return new Response(png);
      }
      if (input === a.reference.url) return new Response(a.packed);
      if (input === b.reference.url) return new Response(b.packed);
      throw new Error("Unexpected media request");
    }, originalFetch);
    const one = acquireModelMedia(a.reference),
      two = acquireModelMedia(b.reference);
    try {
      const [x, y] = await Promise.all([one.resource, two.resource]);
      const left = map(x.scene),
        right = map(y.scene);
      expect(downloads).toBe(1);
      expect(decodes).toBe(1);
      expect(left).not.toBe(right);
      expect(left.source).toBe(right.source);
      expect(isSharedModelTexture(left)).toBe(true);
      expect(left.wrapS).not.toBe(right.wrapS);
      expect(right.wrapS).toBe(ClampToEdgeWrapping);
      expect(left.flipY).toBe(false);
      expect(right.flipY).toBe(false);
    } finally {
      one.release();
      two.release();
    }
  });

  it("disposes only each model's sampler clones while another model retains the shared image", async () => {
    const input = fixture("shared-lifetime");
    TextureLoader.prototype.loadAsync = async () => decodedTexture();
    globalThis.fetch = Object.assign(async () => new Response(png), originalFetch);
    const one = createModelTexturePlugin([input.image], new AbortController().signal);
    const two = createModelTexturePlugin([input.image], new AbortController().signal);
    const [x, y] = await Promise.all([
      new GLTFLoader()
        .register(one.register)
        .parseAsync(input.bytes.buffer as ArrayBuffer, ""),
      new GLTFLoader()
        .register(two.register)
        .parseAsync(input.bytes.buffer as ArrayBuffer, ""),
    ]);
    const left = map(x.scene),
      right = map(y.scene);
    let leftDisposals = 0,
      rightDisposals = 0;
    left.addEventListener("dispose", () => leftDisposals++);
    right.addEventListener("dispose", () => rightDisposals++);
    one.dispose();
    one.dispose();
    expect(leftDisposals).toBe(1);
    expect(rightDisposals).toBe(0);
    expect((right.image as HTMLImageElement).width).toBe(1);
    expect(right.source).toBe(left.source);
    two.dispose();
    expect(rightDisposals).toBe(1);
  });

  it("rejects undeclared images before requesting them or decoding any image", async () => {
    const input = fixture("undeclared", 0, false, "https://example.com/image.png");
    let requests = 0,
      decodes = 0;
    TextureLoader.prototype.loadAsync = async () => {
      decodes++;
      return decodedTexture();
    };
    globalThis.fetch = Object.assign(async () => {
      requests++;
      return new Response(input.packed);
    }, originalFetch);
    const lease = acquireModelMedia(input.reference);
    try {
      await expect(lease.resource).rejects.toThrow("undeclared image dependency");
    } finally {
      lease.release();
    }
    expect(requests).toBe(1);
    expect(decodes).toBe(0);
  });

  it("does not cache a failed image revision and rejects dimension mismatches before decode", async () => {
    const input = fixture("retry-image");
    let reads = 0,
      decodes = 0;
    globalThis.fetch = Object.assign(
      async () => new Response(++reads === 1 ? new Uint8Array(png.length) : png),
      originalFetch,
    );
    TextureLoader.prototype.loadAsync = async () => {
      decodes++;
      return decodedTexture();
    };
    const failed = acquireModelTexture(input.image);
    await expect(failed.resource).rejects.toThrow("published revision");
    failed.release();
    const retry = acquireModelTexture(input.image);
    await expect(retry.resource).resolves.toBeDefined();
    retry.release();
    expect(reads).toBe(2);
    expect(decodes).toBe(1);
    const mismatch = acquireModelTexture({ ...input.image, width: 2 });
    await expect(mismatch.resource).rejects.toThrow("published dimensions");
    mismatch.release();
    expect(decodes).toBe(1);
    expect(() => acquireModelTexture({ ...input.image, width: 8192 })).toThrow(
      "dimensions",
    );
  });
});
