import { expect, it, vi } from "bun:test";
import type { FittedPaint } from "@/libs/rendering/world3d/fittedPaint";
import { createFittedPainter } from "@/libs/rendering/world3d/fittedPaintClient";
import { deferred } from "../../setup/deferred";

const image = () => ({ close: vi.fn() }) as unknown as ImageBitmap;
const fixture = () => {
  const body = image(),
    cloth = image(),
    mask = image();
  const data: FittedPaint = {
    base: { image: body },
    layers: [{ profile: "shirt", outer: false, image: cloth, mask }],
    marks: [],
    dyes: {},
  };
  const worker = { postMessage: vi.fn(), terminate: vi.fn() } as unknown as Worker;
  const handles: ImageBitmap[] = [];
  const start = vi.fn(() => worker);
  const paint = createFittedPainter(start, async () => {
    const handle = image();
    handles.push(handle);
    return handle;
  });
  return { body, cloth, mask, data, worker, handles, start, paint };
};
it("sends only private bitmap handles and skips superseded outfits in the queue", async () => {
  const { data, worker, start, handles, paint, body, cloth, mask } = fixture();
  const sent = deferred<void>();
  let transferred: Transferable[] = [];
  worker.postMessage = vi.fn(
    (_payload: unknown, transfer?: Transferable[] | StructuredSerializeOptions) => {
      if (Array.isArray(transfer)) transferred = transfer;
      sent.resolve();
    },
  );
  const queued = new AbortController();
  const first = paint(data, new AbortController().signal),
    next = paint(data, queued.signal);
  await sent.promise;
  queued.abort();
  expect(transferred).toEqual(handles);
  expect(handles.length).toBe(3);
  for (const original of [body, cloth, mask])
    expect(transferred.includes(original)).toBe(false);
  const result = image();
  worker.onmessage?.(new MessageEvent("message", { data: { image: result } }));
  expect(await first).toBe(result);
  expect(await next).toBeUndefined();
  expect(start).toHaveBeenCalledTimes(1);
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
});
it("delivers the worker indices with their own outfit and skips cancelled paint jobs", async () => {
  const { data, worker, paint } = fixture();
  const sent = deferred<void>();
  const accept = vi.fn();
  const prepare = vi.fn(() => ({ inputs: [], accept }));
  worker.postMessage = vi.fn(() => sent.resolve());
  const first = paint(data, new AbortController().signal, undefined, prepare);
  await sent.promise;
  const controller = new AbortController();
  const second = paint(data, controller.signal, undefined, prepare);
  controller.abort();
  const result = image();
  const cuts = [new Uint32Array([0, 1, 2])];
  worker.onmessage?.(new MessageEvent("message", { data: { image: result, cuts } }));
  expect(await first).toBe(result);
  expect(await second).toBeUndefined();
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(accept).toHaveBeenCalledTimes(1);
  expect(accept).toHaveBeenCalledWith(cuts);
});
it("releases private handles after a failed transfer and keeps the original layers for fallback", async () => {
  const { data, worker, start, paint, handles, body, cloth, mask } = fixture();
  worker.postMessage = vi.fn(() => {
    throw new Error("Cannot transfer");
  });
  const { signal } = new AbortController();
  expect(await paint(data, signal)).toBeUndefined();
  expect(await paint(data, signal)).toBeUndefined();
  expect(start).toHaveBeenCalledTimes(1);
  expect(worker.terminate).toHaveBeenCalledTimes(1);
  expect(handles.length).toBe(3);
  for (const handle of handles) expect(handle.close).toHaveBeenCalledTimes(1);
  for (const original of [body, cloth, mask])
    expect(original.close).not.toHaveBeenCalled();
});
it("cancels a partially copied outfit without disabling the painter", async () => {
  const { worker, data } = fixture();
  const cancel = new AbortController();
  const first = image();
  const paint = createFittedPainter(
    () => worker,
    async () => {
      cancel.abort();
      return first;
    },
  );
  expect(await paint(data, cancel.signal)).toBeUndefined();
  expect(first.close).toHaveBeenCalledTimes(1);
  expect(worker.postMessage).not.toHaveBeenCalled();
  expect(worker.terminate).not.toHaveBeenCalled();
});
it("continues queued actors when a superseded bitmap copy stalls and closes its late handle", async () => {
  const { data, worker } = fixture();
  const controller = new AbortController();
  const stalled = deferred<ImageBitmap>(),
    copying = deferred<void>(),
    sent = deferred<void>();
  let pause = true;
  const paint = createFittedPainter(
    () => worker,
    async () => {
      if (pause) {
        pause = false;
        copying.resolve();
        return stalled.promise;
      }
      return image();
    },
  );
  worker.postMessage = () => sent.resolve();
  const first = paint(data, controller.signal);
  await copying.promise;
  controller.abort();
  const second = paint(data, new AbortController().signal);
  await sent.promise;
  const replacement = image();
  worker.onmessage?.(new MessageEvent("message", { data: { image: replacement } }));
  expect(await first).toBeUndefined();
  expect(await second).toBe(replacement);
  const late = image();
  stalled.resolve(late);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(late.close).toHaveBeenCalledTimes(1);
});
it("retires the worker on cancellation during painting so an old reply cannot dress another actor", async () => {
  const original = fixture(),
    replacement = fixture();
  const firstSent = deferred<void>(),
    secondSent = deferred<void>();
  original.worker.postMessage = () => firstSent.resolve();
  replacement.worker.postMessage = () => secondSent.resolve();
  let starts = 0;
  const paint = createFittedPainter(
    () => (++starts === 1 ? original.worker : replacement.worker),
    async () => image(),
  );
  const controller = new AbortController();
  const a = paint(original.data, controller.signal);
  await firstSent.promise;
  const b = paint(replacement.data, new AbortController().signal);
  controller.abort();
  expect(await a).toBeUndefined();
  expect(original.worker.terminate).toHaveBeenCalledTimes(1);
  await secondSent.promise;
  const output = image();
  replacement.worker.onmessage?.(
    new MessageEvent("message", { data: { image: output } }),
  );
  expect(await b).toBe(output);
});

it("promotes a queued atlas in place and preserves the single active upload", async () => {
  const { data, worker, paint } = fixture();
  const { signal } = new AbortController();
  const first = deferred<void>();
  const order: number[] = [];
  const jobs: FittedPaint[] = Array.from({ length: 4 }, () => ({ ...data, marks: [] }));
  worker.postMessage = vi.fn(({ marks }: FittedPaint) => {
    order.push(jobs.findIndex((job) => job.marks === marks));
    if (order.length === 1) first.resolve();
    else
      queueMicrotask(() =>
        worker.onmessage?.(new MessageEvent("message", { data: { image: image() } })),
      );
  });
  const a = paint(jobs[0]!, signal);
  await first.promise;
  const shared = { initialUsers: 0 };
  const b = paint(jobs[1]!, signal, { initialUsers: 0 });
  const c = paint(jobs[2]!, signal, shared);
  const d = paint(jobs[3]!, signal);
  shared.initialUsers++;
  expect(order).toEqual([0]);
  worker.onmessage?.(new MessageEvent("message", { data: { image: image() } }));
  await Promise.all([a, b, c, d]);
  expect(order).toEqual([0, 2, 3, 1]);
});
it("advances an aged detail request before a newly arrived outfit", async () => {
  const { data, worker, paint } = fixture();
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  try {
    const { signal } = new AbortController();
    const first = deferred<void>();
    const older: FittedPaint = { ...data, marks: [] };
    const order: boolean[] = [];
    worker.postMessage = vi.fn(({ marks }: FittedPaint) => {
      order.push(marks === older.marks);
      if (order.length === 1) first.resolve();
      else
        queueMicrotask(() =>
          worker.onmessage?.(new MessageEvent("message", { data: { image: image() } })),
        );
    });
    const a = paint(data, signal);
    await first.promise;
    const b = paint(older, signal, { initialUsers: 0 });
    clock.mockReturnValue(3000);
    const c = paint(data, signal);
    worker.onmessage?.(new MessageEvent("message", { data: { image: image() } }));
    await Promise.all([a, b, c]);
    expect(order).toEqual([false, true, false]);
  } finally {
    clock.mockRestore();
  }
});
