import {
  type CharacterCatalog,
  expandCharacterDesignVariants,
} from "@/libs/characterSprites/catalog";
import {
  decompressWorldMedia,
  readBoundedWorldMedia,
} from "@/libs/rendering/world3d/mediaResource";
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
      const bytes = await readBoundedWorldMedia(
        response.body,
        CHARACTER_CONFIG_MAX_BYTES,
        "Character media manifest is too large.",
      );
      signal.throwIfAborted();
      if (compressed) {
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        const digest = Array.from(new Uint8Array(hash), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join("");
        if (bytes.length !== compressed.bytes || digest !== compressed.sha256)
          throw new Error("Character manifest does not match its published revision.");
      }
      const decoded = compressed
        ? await decompressWorldMedia(bytes, CHARACTER_CONFIG_MAX_BYTES)
        : bytes;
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
