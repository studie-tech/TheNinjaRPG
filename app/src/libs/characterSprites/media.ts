import {
  decompressWorldMedia,
  readWorldMediaResource,
  type WorldMediaReference,
} from "@/libs/rendering/world3d/mediaResource";
import { withAbortTimeout } from "@/utils/http";
import { CHARACTER_CONFIG_MAX_BYTES } from "@/validators/characterAsset";

const downloads = new Map<
  string,
  { controller: AbortController; promise: Promise<unknown>; readers: number }
>();

const downloadJson = (reference: WorldMediaReference, signal: AbortSignal) =>
  withAbortTimeout(
    async (downloadSignal) => {
      if (reference.bytes > CHARACTER_CONFIG_MAX_BYTES)
        throw new Error("Character media manifest is too large.");
      const bytes = await readWorldMediaResource(reference, downloadSignal);
      const decoded = await decompressWorldMedia(bytes, CHARACTER_CONFIG_MAX_BYTES);
      return JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(decoded),
      ) as unknown;
    },
    30_000,
    signal,
  );

/** Share immutable CDN requests; cancelling one renderer releases only its own subscription. */
export const readCharacterMediaJson = (
  reference: WorldMediaReference,
  signal: AbortSignal,
): Promise<unknown> => {
  signal.throwIfAborted();
  const key = `${reference.url}:${reference.sha256}:${reference.bytes}`;
  let entry = downloads.get(key);
  if (!entry) {
    const controller = new AbortController();
    const promise = downloadJson(reference, controller.signal).finally(() => {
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
