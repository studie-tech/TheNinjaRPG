import { describe, expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import {
  acquireModelMedia,
  modelMediaRetainedBytes,
  readModelMedia,
} from "@/libs/rendering/world3d/modelMedia";

const fixture = () => {
  const json = JSON.stringify({
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [] }],
    nodes: [],
  });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4));
  const bytes = new Uint8Array(text.length + 20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, text.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(text, 20);
  const packed = gzipSync(bytes);
  return {
    bytes,
    packed,
    reference: {
      url: "https://uploadthing.b-cdn.net/f/world-model-transport-test",
      sha256: createHash("sha256").update(packed).digest("hex"),
      bytes: packed.length,
      decodedBytes: bytes.length,
    },
  };
};

describe("3D model delivery", () => {
  it("reserves decoded atlas pixels once across shared maps, including mipmaps", () => {
    const image = { width: 4096, height: 4096 };
    const map = new Texture();
    map.image = image;
    const duplicate = map.clone();
    const root = new Group();
    const material = new MeshStandardMaterial({ map, roughnessMap: duplicate });
    root.add(
      new Mesh(new BoxGeometry(), material),
      new Mesh(new BoxGeometry(), material),
    );
    const bytes = modelMediaRetainedBytes({ scenes: [root] }, 1024);
    expect(bytes).toBeCloseTo(4096 + 4096 * 4096 * 4 * (4 / 3), 5);
  });

  it("shares decoded immutable media between independent consumer leases", async () => {
    const source = fixture(),
      fetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = Object.assign(async (input: unknown) => {
      expect(input).toBe(source.reference.url);
      calls++;
      return new Response(source.packed);
    }, fetch);
    const a = acquireModelMedia(source.reference),
      b = acquireModelMedia(source.reference);
    try {
      a.release();
      const [one, two] = await Promise.all([a.resource, b.resource]);
      expect(one).toBe(two);
      expect(one.scene).toBeDefined();
      expect(calls).toBe(1);
    } finally {
      a.release();
      b.release();
      globalThis.fetch = fetch;
    }
  });

  it("reuses a crowd of small outfit pieces and evicts the oldest idle model", async () => {
    const source = fixture(),
      fetch = globalThis.fetch;
    const pieces = Array.from({ length: 96 }, (_, index) => ({
      ...source.reference,
      url: `${source.reference.url}-piece-${index}`,
    }));
    let calls = 0;
    globalThis.fetch = Object.assign(async () => {
      calls++;
      return new Response(source.packed);
    }, fetch);
    const load = async (references: typeof pieces) => {
      const leases = references.map(acquireModelMedia);
      try {
        await Promise.all(leases.map((lease) => lease.resource));
      } finally {
        for (const lease of leases) lease.release();
      }
    };
    try {
      // The byte lease ends when decoding finishes. Settle the first
      // piece before the parallel batch so both caches evict it first.
      await load(pieces.slice(0, 1));
      await load(pieces.slice(1));
      await load(pieces);
      expect(calls).toBe(pieces.length);
      await load([{ ...source.reference, url: `${source.reference.url}-extra` }]);
      await load(pieces.slice(1));
      expect(calls).toBe(pieces.length + 1);
      await load(pieces.slice(0, 1));
      expect(calls).toBe(pieces.length + 2);
    } finally {
      globalThis.fetch = fetch;
    }
  });

  it("rebuilds evicted textures from verified bytes and checks each revision", async () => {
    const source = fixture();
    source.reference.url += "-atlas";
    const original = globalThis.fetch;
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        Object.assign(async () => new Response(source.packed), original),
      );
    const loader = new GLTFLoader();
    const load = loader.parseAsync.bind(loader);
    const parse = vi
      .spyOn(GLTFLoader.prototype, "parseAsync")
      .mockImplementation(async (bytes, path) => {
        const model = await load(bytes, path);
        const map = new Texture();
        map.image = { width: 4096, height: 4096 };
        model.scene.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map })));
        return model;
      });
    try {
      const first = acquireModelMedia(source.reference);
      const model = await first.resource;
      first.release();
      const next = acquireModelMedia(source.reference);
      expect(await next.resource).not.toBe(model);
      next.release();
      expect(fetch).toHaveBeenCalledTimes(1);
      const changed = acquireModelMedia({
        ...source.reference,
        sha256: "0".repeat(64),
      });
      try {
        await expect(changed.resource).rejects.toThrow("published revision");
        expect(fetch).toHaveBeenCalledTimes(2);
      } finally {
        changed.release();
      }
    } finally {
      parse.mockRestore();
      fetch.mockRestore();
    }
  });

  it("shares recovery from a dropped connection between model consumers", async () => {
    const source = fixture(),
      fetch = globalThis.fetch;
    source.reference.url += "-connection-recovery";
    let calls = 0;
    globalThis.fetch = Object.assign(async () => {
      if (++calls === 1) throw new TypeError("Failed to fetch");
      return new Response(source.packed);
    }, fetch);
    const a = acquireModelMedia(source.reference),
      b = acquireModelMedia(source.reference);
    try {
      const [one, two] = await Promise.all([a.resource, b.resource]);
      expect(one).toBe(two);
      expect(one.scene).toBeDefined();
      expect(calls).toBe(2);
    } finally {
      a.release();
      b.release();
      globalThis.fetch = fetch;
    }
  });

  it("does not repeat missing media or cancelled requests", async () => {
    const source = fixture(),
      fetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = Object.assign(async () => {
      calls++;
      return new Response(null, { status: 404 });
    }, fetch);
    try {
      await expect(
        readModelMedia(source.reference, new AbortController().signal),
      ).rejects.toThrow("Could not load world media");
      expect(calls).toBe(1);
      const controller = new AbortController();
      globalThis.fetch = Object.assign(async () => {
        calls++;
        controller.abort(new DOMException("Cancelled", "AbortError"));
        throw controller.signal.reason;
      }, fetch);
      await expect(readModelMedia(source.reference, controller.signal)).rejects.toThrow(
        "Cancelled",
      );
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = fetch;
    }
  });

  it("rejects corrupted delivery and excess packed or decoded data before model parsing", async () => {
    const source = fixture(),
      fetch = globalThis.fetch;
    const signal = new AbortController().signal;
    globalThis.fetch = Object.assign(async () => new Response(source.packed), fetch);
    try {
      await expect(
        readModelMedia({ ...source.reference, sha256: "0".repeat(64) }, signal),
      ).rejects.toThrow("published revision");
      await expect(
        readModelMedia(
          { ...source.reference, bytes: source.packed.length - 1 },
          signal,
        ),
      ).rejects.toThrow("size limit");
      await expect(
        readModelMedia(
          { ...source.reference, decodedBytes: source.bytes.length - 1 },
          signal,
        ),
      ).rejects.toThrow("size limit");
      const decoded = await readModelMedia(source.reference, signal);
      expect(decoded).toEqual(source.bytes);
    } finally {
      globalThis.fetch = fetch;
    }
  });

  it("preserves decoding and size limits without native gzip streams", async () => {
    const source = fixture(),
      fetch = globalThis.fetch;
    const descriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      "DecompressionStream",
    );
    Object.defineProperty(globalThis, "DecompressionStream", {
      configurable: true,
      value: undefined,
    });
    globalThis.fetch = Object.assign(async () => new Response(source.packed), fetch);
    try {
      const signal = new AbortController().signal;
      expect(await readModelMedia(source.reference, signal)).toEqual(source.bytes);
      await expect(
        readModelMedia(
          { ...source.reference, decodedBytes: source.bytes.length - 1 },
          signal,
        ),
      ).rejects.toThrow("decoded size");
    } finally {
      globalThis.fetch = fetch;
      if (descriptor)
        Object.defineProperty(globalThis, "DecompressionStream", descriptor);
    }
  });
});
