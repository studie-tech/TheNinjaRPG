import { expect, it } from "bun:test";
import {
  type CharacterMediaWorkerLike,
  createCharacterMediaTransport,
  decodeCharacterMediaOffThread,
} from "@/libs/characterSprites/characterMediaClient";
import {
  type CharacterMediaReply,
  type CharacterMediaRequest,
  decodeCharacterMedia,
  handleCharacterMediaRequest,
} from "@/libs/characterSprites/characterMediaDecode";

const artwork = () =>
  new Uint8Array(
    Buffer.from(
      "434852330200000002000000040000005a0000000200789c6364686868e0572c166111966264626601001b5e0274",
      "hex",
    ),
  );

/** A worker answering through the real request handler, transferring its buffers back. */
const fakeWorker = (options: { fail?: boolean } = {}) => {
  const worker: CharacterMediaWorkerLike & { requests: number; terminated: boolean } = {
    requests: 0,
    terminated: false,
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminate: () => {
      worker.terminated = true;
    },
    postMessage: (request: CharacterMediaRequest) => {
      worker.requests++;
      if (options.fail) {
        queueMicrotask(() =>
          worker.onerror?.({
            message: "worker crashed",
            preventDefault: () => {},
          } as ErrorEvent),
        );
        return;
      }
      // Structured cloning copies the request, as a real worker does.
      const copy = { ...request, bytes: request.bytes.slice() };
      void handleCharacterMediaRequest(copy).then(({ reply }) =>
        worker.onmessage?.({ data: reply } as MessageEvent<CharacterMediaReply>),
      );
    },
  };
  return worker;
};

it("decodes artwork in the worker exactly as in process", async () => {
  const worker = fakeWorker();
  const transport = createCharacterMediaTransport(() => worker);
  const decoded = await decodeCharacterMediaOffThread(artwork(), transport);
  expect(worker.requests).toBe(1);
  expect(decoded).toEqual(await decodeCharacterMedia(artwork()));
});

it("rejects invalid artwork from the worker without abandoning it", async () => {
  const worker = fakeWorker();
  const transport = createCharacterMediaTransport(() => worker);
  const broken = artwork();
  broken[0] = 0;
  await expect(decodeCharacterMediaOffThread(broken, transport)).rejects.toThrow(
    "Unsupported character artwork format",
  );
  expect(transport.isAvailable()).toBe(true);
});

it("decodes in process once the worker fails", async () => {
  const worker = fakeWorker({ fail: true });
  const transport = createCharacterMediaTransport(() => worker);
  const expected = await decodeCharacterMedia(artwork());
  expect(await decodeCharacterMediaOffThread(artwork(), transport)).toEqual(expected);
  expect(worker.terminated).toBe(true);
  expect(transport.isAvailable()).toBe(false);
  expect(await decodeCharacterMediaOffThread(artwork(), transport)).toEqual(expected);
  expect(worker.requests).toBe(1);
});
