import {
  type CharacterCatalog,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import { canonicalJson } from "@/utils/canonicalJson";
import { withAbortTimeout } from "@/utils/http";
import { textureImageUrl } from "@/utils/image";
import {
  CHARACTER_CONFIG_MAX_BYTES,
  characterMediaUrlValidator,
} from "@/validators/characterAsset";
import type { CharacterManifestReference } from "@/validators/characterManifest";

const fingerprints = new WeakMap<CharacterCatalog, Map<string, Promise<string>>>();
const downloads = new Map<
  string,
  { controller: AbortController; promise: Promise<unknown>; readers: number }
>();
/** Bind density variants to the exact gameplay artwork, independent of transport table and object-key order. */
export const characterArtworkFingerprint = (
  catalog: CharacterCatalog,
  profile: string,
) => {
  let held = fingerprints.get(catalog);
  if (!held) {
    held = new Map();
    fingerprints.set(catalog, held);
  }
  let value = held.get(profile);
  if (!value) {
    const { preview: _preview, map: _map, ...metadata } = catalog.designs[profile]!;
    const source = canonicalJson({
      metadata,
      variants: expandCharacterDesignVariants(catalog, profile),
    });
    value = crypto.subtle
      .digest("SHA-256", new TextEncoder().encode(source))
      .then((hash) =>
        Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join(""),
      );
    held.set(profile, value);
    const cache = held;
    void value.catch(() => cache.delete(profile));
  }
  return value;
};

const downloadJson = (
  url: string,
  signal: AbortSignal,
  compressed?: Pick<CharacterManifestReference, "url" | "sha256" | "bytes">,
) =>
  withAbortTimeout(
    async (downloadSignal) => {
      signal.throwIfAborted();
      characterMediaUrlValidator.parse(url);
      const response = await fetch(textureImageUrl(url, 0), {
        signal: downloadSignal,
        redirect: "error",
      });
      if (response.status !== 200 || !response.body)
        throw new Error("Could not load character media.");
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > CHARACTER_CONFIG_MAX_BYTES) {
            await reader.cancel();
            throw new Error("Character media manifest is too large.");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      signal.throwIfAborted();
      if (compressed) {
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        const digest = Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        if (bytes.length !== compressed.bytes || digest !== compressed.sha256)
          throw new Error("Character manifest does not match its published revision.");
      }
      const decoded = compressed ? await decompressManifest(bytes) : bytes;
      return JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(decoded),
      ) as unknown;
    },
    30_000,
    signal,
  );

/** Share immutable CDN requests; cancelling one renderer releases only its own subscription. */
export const readCharacterMediaJson = (
  url: string,
  signal: AbortSignal,
  compressed?: Pick<CharacterManifestReference, "url" | "sha256" | "bytes">,
): Promise<unknown> => {
  signal.throwIfAborted();
  const key = `${url}:${compressed?.sha256 ?? ""}:${compressed?.bytes ?? ""}`;
  let entry = downloads.get(key);
  if (!entry) {
    const controller = new AbortController();
    const promise = downloadJson(url, controller.signal, compressed).finally(() => {
      if (downloads.get(key)?.promise === promise) downloads.delete(key);
    });
    entry = { controller, promise, readers: 0 };
    downloads.set(key, entry);
  }
  const shared = entry;
  shared.readers++;
  return new Promise((resolve, reject) => {
    let finished = false;
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener("abort", abort);
      shared.readers--;
      if (!shared.readers) {
        if (downloads.get(key) === shared) downloads.delete(key);
        shared.controller.abort();
      }
      settle();
    };
    const abort = () => finish(() => reject(signal.reason));
    signal.addEventListener("abort", abort, { once: true });
    shared.promise.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );
    if (signal.aborted) abort();
  });
};

/** Bound decompression before parsing; the lazy fallback supports browsers without native gzip streams. */
const decompressManifest = async (bytes: Uint8Array<ArrayBuffer>) => {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const append = (chunk: Uint8Array) => {
    size += chunk.length;
    if (size > CHARACTER_CONFIG_MAX_BYTES)
      throw new Error("Character manifest expands beyond its size limit.");
    chunks.push(chunk);
  };
  if (typeof DecompressionStream === "undefined") {
    const { Gunzip } = await import("fflate");
    const decoder = new Gunzip(append);
    for (let offset = 0; offset < bytes.length; offset += 256)
      decoder.push(bytes.subarray(offset, offset + 256), offset + 256 >= bytes.length);
  } else {
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream("gzip"))
      .getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        append(value);
      }
    } finally {
      await reader.cancel();
    }
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
};
