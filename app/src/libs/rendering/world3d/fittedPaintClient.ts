import type { prepareFittedSilhouettes } from "@/libs/rendering/world3d/characterSilhouette";
import {
  type FittedPaint,
  type FittedPaintResult,
  paintFittedAtlas,
} from "@/libs/rendering/world3d/fittedPaint";
import { withAbortTimeout } from "@/utils/http";

const canvas = (width: number, height: number) => {
  const result = document.createElement("canvas");
  result.width = width;
  result.height = height;
  return result;
};

type Prepare = () => ReturnType<typeof prepareFittedSilhouettes>;

// Sending a shared bitmap by value serializes its entire pixel buffer on the UI thread.
// Transfer a private handle instead. The source remains available to other actors.
type CopyBitmap = (source: FittedPaint["base"]["image"]) => Promise<ImageBitmap>;
const transferLayers = async (
  data: FittedPaint,
  signal: AbortSignal,
  bitmap: CopyBitmap,
) => {
  const handles: ImageBitmap[] = [];
  let started = performance.now();
  const copy = async (layer: FittedPaint["base"]) => {
    // Some devices synchronously copy pixels when creating a bitmap handle.
    if (performance.now() - started >= 6) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      started = performance.now();
    }
    signal.throwIfAborted();
    const image = await bitmap(layer.image);
    handles.push(image);
    signal.throwIfAborted();
    if (!layer.mask) return { ...layer, image };
    const mask = await bitmap(layer.mask);
    handles.push(mask);
    signal.throwIfAborted();
    return { ...layer, image, mask };
  };
  try {
    const base = await copy(data.base);
    const layers: FittedPaint["layers"] = [];
    for (const layer of data.layers) layers.push({ ...layer, ...(await copy(layer)) });
    return { payload: { ...data, base, layers }, handles };
  } catch (error) {
    for (const handle of handles) handle.close();
    throw error;
  }
};

/** Shared with a queued atlas so its next wearer can promote the work in place. */
export type PaintPriority = { initialUsers: number };

/** Queue one outfit at a time to limit peak memory from cloned atlas layers. */
export const createFittedPainter = (
  start: () => Worker,
  bitmap: CopyBitmap = (source) => createImageBitmap(source),
) => {
  let worker: Worker | null | undefined;
  const queued: {
    priority?: PaintPriority;
    queuedAt: number;
    paint: () => Promise<void>;
  }[] = [];
  let active = false;
  const drain = async () => {
    if (active) return;
    active = true;
    try {
      while (queued.length) {
        // Fresh outfits take priority over detail swaps. An old request still
        // advances during a steady stream of characters entering the scene.
        const first = queued[0];
        const index =
          first &&
          first.priority?.initialUsers === 0 &&
          performance.now() - first.queuedAt < 2500
            ? queued.findIndex((job) => job.priority?.initialUsers !== 0)
            : 0;
        const [job] = queued.splice(Math.max(0, index), 1);
        await job?.paint();
      }
    } finally {
      active = false;
    }
  };
  const run = async (data: FittedPaint, signal: AbortSignal, prepare?: Prepare) => {
    if (signal.aborted || worker === null) return;
    let posted = false;
    try {
      return await withAbortTimeout(
        (job) =>
          new Promise<ImageBitmap>((resolve, reject) => {
            job.addEventListener("abort", () => reject(job.reason), { once: true });
            void transferLayers(data, job, bitmap).then(({ payload, handles }) => {
              try {
                job.throwIfAborted();
                worker ??= start();
                const figures = prepare?.();
                worker.onmessage = ({ data }: MessageEvent<FittedPaintResult>) => {
                  if (!job.aborted && data.cuts) figures?.accept(data.cuts);
                  resolve(data.image);
                };
                worker.onerror = worker.onmessageerror = () =>
                  reject(new Error("Outfit worker unavailable"));
                // Shared geometry remains usable for contact samples and other outfits.
                worker.postMessage({ ...payload, figures: figures?.inputs }, handles);
                posted = true;
              } catch (error) {
                for (const handle of handles) handle.close();
                reject(error);
              }
            }, reject);
          }),
        15000,
        signal,
      );
    } catch {
      // A late reply from an abandoned paint must never satisfy the next request.
      if (signal.aborted && !posted) return;
      worker?.terminate();
      // Unsupported transfers fall back locally. A cancelled job can start a fresh worker.
      worker = signal.aborted ? undefined : null;
      return;
    } finally {
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.onmessageerror = null;
      }
    }
  };
  return (
    data: FittedPaint,
    signal: AbortSignal,
    priority?: PaintPriority,
    prepare?: Prepare,
  ) =>
    new Promise<ImageBitmap | undefined>((resolve, reject) => {
      queued.push({
        priority,
        queuedAt: performance.now(),
        paint: () => run(data, signal, prepare).then(resolve, reject),
      });
      void drain();
    });
};

const paintInWorker = createFittedPainter(
  () =>
    new Worker(new URL("./fittedPaint.worker.ts", import.meta.url), {
      type: "module",
      name: "character-paint",
    }),
);

/** Prepare the painted surface atlas with the caller's cancellation and scheduling policy. */
export const createFittedAtlas = async (
  data: FittedPaint,
  signal: AbortSignal,
  priority?: PaintPriority,
  prepare?: Prepare,
) => {
  if (
    typeof window !== "undefined" &&
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof ImageBitmap !== "undefined" &&
    typeof createImageBitmap !== "undefined" &&
    [data.base, ...data.layers].every(
      (x) =>
        x.image instanceof ImageBitmap && (!x.mask || x.mask instanceof ImageBitmap),
    )
  ) {
    const result = await paintInWorker(data, signal, priority, prepare);
    if (result) return result;
  }
  if (signal.aborted) return;
  const { width, height } = data.base.image;
  const result = canvas(width, height);
  paintFittedAtlas(result, data, canvas);
  return result;
};
