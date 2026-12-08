import {
  type CharacterMedia,
  type CharacterMediaReply,
  type CharacterMediaRequest,
  decodeCharacterMedia,
} from "@/libs/characterSprites/characterMediaDecode";

/**
 * Decodes character artwork in a worker shared by every scene and preview, so the per-pixel
 * depth decode of a new outfit never blocks the page's frames. Where no worker can run,
 * including the server and Bun's test runner, and once the worker has failed, it decodes in
 * process. Invalid artwork rejects either way.
 */
export const decodeCharacterMediaOffThread = async (
  bytes: Uint8Array,
  transport: CharacterMediaTransport | null = sharedTransport(),
) => {
  if (transport?.isAvailable())
    try {
      return await transport.decode(bytes);
    } catch (error) {
      if (!(error instanceof WorkerUnavailableError)) throw error;
    }
  return decodeCharacterMedia(bytes);
};

/**
 * Requests to a decoding worker. The bytes are copied rather than transferred, so a request
 * the worker never answers can still be decoded in process. The first failure terminates
 * the worker and rejects every pending request as unavailable.
 */
export const createCharacterMediaTransport = (
  start: () => CharacterMediaWorkerLike,
) => {
  const pending = new Map<
    number,
    { resolve: (media: CharacterMedia) => void; reject: (error: unknown) => void }
  >();
  let worker: CharacterMediaWorkerLike | null = null;
  let isBroken = false;
  let nextId = 0;

  const abandon = () => {
    if (isBroken) return;
    isBroken = true;
    worker?.terminate();
    worker = null;
    for (const waiting of pending.values())
      waiting.reject(new WorkerUnavailableError("Character media worker stopped"));
    pending.clear();
  };

  const connect = () => {
    if (worker || isBroken) return worker;
    try {
      const started = start();
      started.onmessage = ({ data }) => {
        const waiting = pending.get(data.id);
        if (!waiting) return;
        pending.delete(data.id);
        if ("error" in data) waiting.reject(new Error(data.error));
        else waiting.resolve(data.media);
      };
      started.onerror = (event) => {
        event.preventDefault();
        abandon();
      };
      started.onmessageerror = abandon;
      worker = started;
    } catch {
      abandon();
    }
    return worker;
  };

  return {
    isAvailable: () => !isBroken,
    decode: (bytes: Uint8Array) => {
      const target = connect();
      if (!target)
        return Promise.reject<CharacterMedia>(
          new WorkerUnavailableError("Character media worker is unavailable"),
        );
      const id = ++nextId;
      return new Promise<CharacterMedia>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        target.postMessage({ id, bytes });
      });
    },
  };
};

/** The worker every scene shares, started on first use; null where none can run. */
const sharedTransport = () => {
  if (shared !== undefined) return shared;
  shared =
    typeof window === "undefined" ||
    typeof Worker === "undefined" ||
    process.env.NODE_ENV === "test"
      ? null
      : createCharacterMediaTransport(
          () =>
            new Worker(new URL("./characterMedia.worker.ts", import.meta.url), {
              type: "module",
              name: "character-media",
            }),
        );
  return shared;
};

let shared: CharacterMediaTransport | null | undefined;

/** Marks a request the worker never answered, which in-process decoding then serves. */
class WorkerUnavailableError extends Error {}

export type CharacterMediaTransport = ReturnType<typeof createCharacterMediaTransport>;

/** The parts of a `Worker` decoding uses. */
export type CharacterMediaWorkerLike = {
  postMessage: (message: CharacterMediaRequest) => void;
  terminate: () => void;
  onmessage: ((event: MessageEvent<CharacterMediaReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
};
