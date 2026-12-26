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
import { swapProperty } from "../../setup/browserGlobals";
import { glb } from "../../setup/nativeCharacterModel";

const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==",
    "base64",
  ),
);
const webp = Uint8Array.from(
  Buffer.from(
    "UklGRjoCAABXRUJQVlA4WAoAAAAgAAAAAAAAAAAASUNDUOABAAAAAAHgbGNtcwQgAABtbnRyUkdCIFhZWiAH4gADABQACQAOAB1hY3NwTVNGVAAAAABzYXdzY3RybAAAAAAAAAAAAAAAAAAA9tYAAQAAAADTLWhhbmR56b9WWj4BtoMjhVVG90+qAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAApkZXNjAAAA/AAAACRjcHJ0AAABIAAAACJ3dHB0AAABRAAAABRjaGFkAAABWAAAACxyWFlaAAABhAAAABRnWFlaAAABmAAAABRiWFlaAAABrAAAABRyVFJDAAABwAAAACBnVFJDAAABwAAAACBiVFJDAAABwAAAACBtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAYAAAAcAEMAQwAwAABYWVogAAAAAAAA9tYAAQAAAADTLXNmMzIAAAAAAAEMPwAABd3///MmAAAHkAAA/ZL///uh///9ogAAA9wAAMBxWFlaIAAAAAAAAG+gAAA48gAAA49YWVogAAAAAAAAYpYAALeJAAAY2lhZWiAAAAAAAAAkoAAAD4UAALbEcGFyYQAAAAAAAwAAAAJmaQAA8qcAAA1ZAAAT0AAACltWUDggNAAAABACAJ0BKgEAAQAAgAgloAJ0ugH4AfoAA8gA/v1Xs//rlrQT2z/1y7//us+eMXef/+6hAAA=",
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

const fixture = (
  name: string,
  offset = 0,
  clamp = false,
  uri?: string,
  compressed = false,
) => {
  const pixels = compressed ? webp : png;
  const image = {
    url: `https://uploadthing.b-cdn.net/f/world-image-${name}`,
    bytes: pixels.length,
    sha256: hash(pixels),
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
    ...(compressed
      ? {
          extensionsUsed: ["EXT_texture_webp"],
          extensionsRequired: ["EXT_texture_webp"],
        }
      : {}),
    images: [
      {
        uri: uri ?? `model-texture:${image.sha256}`,
        mimeType: compressed ? "image/webp" : "image/png",
      },
    ],
    textures: [
      {
        ...(compressed
          ? { extensions: { EXT_texture_webp: { source: 0 } } }
          : { source: 0 }),
        sampler: 0,
      },
    ],
    samplers: [{ wrapS: clamp ? 33071 : 10497 }],
  };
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
  const bytes = glb(definition, new Uint8Array(positions.buffer));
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
  it("resolves required WebP extensions through verified shared images and independent samplers", async () => {
    const a = fixture("webp-shared", 0, false, undefined, true),
      b = fixture("webp-shared", 0.02, true, undefined, true);
    let downloads = 0,
      decodes = 0;
    TextureLoader.prototype.loadAsync = async () => {
      decodes++;
      return decodedTexture();
    };
    globalThis.fetch = Object.assign(async (input: unknown) => {
      if (input === a.image.url) {
        downloads++;
        return new Response(webp);
      }
      if (input === a.reference.url) return new Response(a.packed);
      if (input === b.reference.url) return new Response(b.packed);
      throw new Error("Unexpected media request");
    }, originalFetch);
    const one = acquireModelMedia(a.reference),
      two = acquireModelMedia(b.reference);
    try {
      const [x, y] = await Promise.all([one.resource, two.resource]);
      expect(downloads).toBe(1);
      expect(decodes).toBe(1);
      expect(map(x.scene).source).toBe(map(y.scene).source);
      expect(map(x.scene).wrapS).not.toBe(map(y.scene).wrapS);
      expect(isSharedModelTexture(map(x.scene))).toBe(true);
    } finally {
      one.release();
      two.release();
    }
  });

  it("rejects WebP dimension mismatches, animation and invalid envelopes before decoding", async () => {
    let decodes = 0;
    TextureLoader.prototype.loadAsync = async () => {
      decodes++;
      return decodedTexture();
    };
    for (const [index, edit] of [
      (bytes: Uint8Array) => {
        bytes[24] = 1;
      },
      (bytes: Uint8Array) => {
        bytes[20] = (bytes[20] ?? 0) | 2;
      },
      (bytes: Uint8Array) => {
        bytes[21] = 1;
      },
      (bytes: Uint8Array) => {
        bytes[4] = 0;
      },
    ].entries()) {
      const bytes = new Uint8Array(webp);
      edit(bytes);
      globalThis.fetch = Object.assign(async () => new Response(bytes), originalFetch);
      const lease = acquireModelTexture({
        url: `https://uploadthing.b-cdn.net/f/world-invalid-webp-${index}`,
        sha256: hash(bytes),
        bytes: bytes.length,
        width: 1,
        height: 1,
      });
      try {
        await expect(lease.resource).rejects.toThrow("published dimensions");
      } finally {
        lease.release();
      }
    }
    expect(decodes).toBe(0);
  });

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

  it.each([true, false])(
    "preserves texture orientation with bitmap support set to %s",
    async (supported) => {
      const { image } = fixture(`bitmap-${supported}`);
      const bitmap = { width: 1, height: 1, close: () => {} };
      const restore = swapProperty(globalThis, "createImageBitmap", async () => {
        if (!supported) throw new Error("Unsupported format");
        return bitmap;
      });
      globalThis.fetch = Object.assign(async () => new Response(png), originalFetch);
      TextureLoader.prototype.loadAsync = async () => decodedTexture();
      const model = acquireModelTexture(image, true);
      const overlay = acquireModelTexture(image);
      try {
        const [surface, sprite] = await Promise.all([model.resource, overlay.resource]);
        expect(surface.flipY).toBeFalse();
        expect(surface.image === bitmap).toBe(supported);
        expect(sprite.flipY).toBeTrue();
        expect(sprite.image).not.toBe(bitmap);
      } finally {
        model.release();
        overlay.release();
        restore();
      }
    },
  );

  it("disposes only each model's sampler clones while another model retains the shared image", async () => {
    const input = fixture("shared-lifetime");
    TextureLoader.prototype.loadAsync = async () => decodedTexture();
    globalThis.fetch = Object.assign(async () => new Response(png), originalFetch);
    const one = createModelTexturePlugin([input.image], new AbortController().signal);
    const two = createModelTexturePlugin([input.image], new AbortController().signal);
    const [x, y] = await Promise.all([
      new GLTFLoader().register(one.register).parseAsync(input.bytes.buffer, ""),
      new GLTFLoader().register(two.register).parseAsync(input.bytes.buffer, ""),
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
